import { getJumpableSurfaceAt, normalizeArenaId } from '../core/arena';
import { DEFAULT_CONFIG } from '../core/config';
import { GameEngine } from '../engine';
import { deriveSeed } from '../rng';
import type { ArenaSize, CatBreed, GameConfig, PlayerControlFrame, PlayerId, TeamId, Vec2 } from '../types';
import { extractReplayTimeline, type TimelineEvent } from './analyzer';
import { buildFixedDraftRecord, type InternalEngineAgent } from './matchRunner';
import {
  buildTeamObservation,
  cloneArenaSnapshot,
  cloneConfigSnapshot,
  neutralControlFrame,
  sanitizeControlFrame,
} from './observation';
import { createReplayEngine, decodeControlFrame, encodeControlFrame } from './replayCodec';
import {
  DEFAULT_ARENA_SIZE,
  TEAM_SLOTS,
  TOURNAMENT_DT,
  type CatDebugTrace,
  type CatMatchStats,
  type CompactFrame,
  type MatchEndReason,
  type MatchSummary,
  type ReplayDebugTraceEntry,
  type ReplayFile,
  type TeamAgent,
  type TeamMatchStats,
} from './types';

function isInternalAgent(agent: TeamAgent): agent is InternalEngineAgent {
  return (agent as Partial<InternalEngineAgent>).__internalEngineAdapter === true;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sanitizeTrace(
  raw: CatDebugTrace | string | undefined
): { task?: string; targetId?: PlayerId | null; note?: string } | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') {
    const t = raw.trim().slice(0, 96);
    return t ? { task: t } : null;
  }
  if (typeof raw !== 'object') return null;
  const task = typeof raw.task === 'string' ? raw.task.trim().slice(0, 48) : undefined;
  const targetId =
    raw.targetId === null
      ? null
      : typeof raw.targetId === 'number' && Number.isInteger(raw.targetId) && raw.targetId >= 0 && raw.targetId < 256
        ? raw.targetId
        : undefined;
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 96) : undefined;
  if (!task && targetId === undefined && !note) return null;
  const out: { task?: string; targetId?: PlayerId | null; note?: string } = {};
  if (task) out.task = task;
  if (targetId !== undefined) out.targetId = targetId;
  if (note) out.note = note;
  return out;
}

export interface DrillCatEndState {
  id: PlayerId;
  team: TeamId;
  breed: CatBreed;
  alive: boolean;
  hp: number;
  maxHp: number;
  hpPct: number;
  pos: Vec2;
  z: number;
  skillMeter: number;
}

export interface DrillSegmentTeamOutcome {
  team: TeamId;
  agentId: string;
  aliveStart: number;
  aliveEnd: number;
  hpPctStart: number;
  hpPctEnd: number;
  hpDeltaPct: number;
  damageDealt: number;
  damageTaken: number;
  healingDone: number;
  kosInflicted: number;
  deathsSuffered: number;
  revivesCompleted: number;
  skillsCast: number;
}

export interface DrillBranchOutcome {
  durationSec: number;
  ticksSimulated: number;
  endedEarly: boolean;
  winnerTeam: TeamId | null;
  winnerAgentId: string | null;
  reason: MatchEndReason | 'window-end';
  teams: [DrillSegmentTeamOutcome, DrillSegmentTeamOutcome];
  endCats: DrillCatEndState[];
  events: TimelineEvent[];
}

export interface ReplayForkOptions {
  /** Timestamp in seconds to fork from (0 = start of match). */
  forkAtSec: number;
  /** Duration in seconds to simulate after the fork point (default 15; <=0 runs to match end). */
  durationSec?: number;
  /** Live agent controlling Red (team 0) from fork point onward. */
  redAgent: TeamAgent;
  /** Live agent controlling Blue (team 1) from fork point onward. */
  blueAgent: TeamAgent;
  /** Build a full playable ReplayFile combining original prefix + forked suffix (default false). */
  recordReplay?: boolean;
  /** Record sparse per-cat `frame.debug` annotations during the forked segment (default false). */
  recordDebugTraces?: boolean;
}

export interface ReplayForkResult {
  mapId: string;
  mapName: string;
  seed: number;
  forkAtSec: number;
  forkTick: number;
  durationSec: number;
  redAgentId: string;
  blueAgentId: string;
  originalRedId: string;
  originalBlueId: string;
  startCats: DrillCatEndState[];
  original: DrillBranchOutcome;
  forked: DrillBranchOutcome;
  forkedReplay: ReplayFile | null;
}

export interface ScenarioCatOverride {
  slot: PlayerId;
  pos?: Vec2;
  z?: number;
  hp?: number;
  hpFrac?: number;
  energy?: number;
  energyFrac?: number;
  springs?: number;
  skillMeter?: number;
  megaShotCharges?: number;
  healPackRemaining?: number;
  healPackTimer?: number;
  wet?: number;
  coldExposure?: number;
  reviveProgress?: number;
}

export interface CustomScenarioSpec {
  name?: string;
  mapId: string;
  arenaSize?: ArenaSize;
  seed?: number;
  durationSec?: number;
  redBreeds: readonly [CatBreed, CatBreed, CatBreed];
  blueBreeds: readonly [CatBreed, CatBreed, CatBreed];
  catOverrides?: readonly ScenarioCatOverride[];
  configOverrides?: Partial<GameConfig>;
  recordReplay?: boolean;
  recordDebugTraces?: boolean;
}

export interface CustomScenarioResult {
  name: string;
  mapId: string;
  mapName: string;
  seed: number;
  redAgentId: string;
  blueAgentId: string;
  startCats: DrillCatEndState[];
  outcome: DrillBranchOutcome;
  replay: ReplayFile | null;
}

function snapshotCats(engine: GameEngine): DrillCatEndState[] {
  return engine.players.map((p) => ({
    id: p.id,
    team: (p.team ?? 0) as TeamId,
    breed: p.breed,
    alive: p.hp > 0,
    hp: round1(Math.max(0, p.hp)),
    maxHp: p.maxHp,
    hpPct: p.maxHp > 0 ? round1((100 * Math.max(0, p.hp)) / p.maxHp) : 0,
    pos: { x: Math.round(p.pos.x), y: Math.round(p.pos.y) },
    z: Math.round(p.z),
    skillMeter: Math.round(p.skillMeter),
  }));
}

function teamHpFraction(cats: readonly DrillCatEndState[], team: TeamId): number {
  const mine = cats.filter((c) => c.team === team);
  if (mine.length === 0) return 0;
  return mine.reduce((s, c) => s + (c.maxHp > 0 ? Math.max(0, c.hp) / c.maxHp : 0), 0) / mine.length;
}

function buildBranchOutcome(
  engine: GameEngine,
  startCats: readonly DrillCatEndState[],
  agentIds: [string, string],
  ticksSimulated: number,
  dt: number,
  damageTaken: readonly number[],
  healingDone: readonly number[],
  deaths: readonly number[],
  revives: readonly number[],
  skillsCast: readonly number[],
  events: TimelineEvent[]
): DrillBranchOutcome {
  const endCats = snapshotCats(engine);
  const teamDmgTaken: [number, number] = [0, 0];
  const teamHeal: [number, number] = [0, 0];
  const teamDeaths: [number, number] = [0, 0];
  const teamRevs: [number, number] = [0, 0];
  const teamSkills: [number, number] = [0, 0];

  for (let i = 0; i < 6; i++) {
    const tid = (engine.players[i].team ?? 0) as TeamId;
    teamDmgTaken[tid] += damageTaken[i];
    teamHeal[tid] += healingDone[i];
    teamDeaths[tid] += deaths[i];
    teamRevs[tid] += revives[i];
    teamSkills[tid] += skillsCast[i];
  }

  const mkTeam = (tid: TeamId): DrillSegmentTeamOutcome => {
    const opp: TeamId = tid === 0 ? 1 : 0;
    const hpStart = round1(teamHpFraction(startCats, tid) * 100);
    const hpEnd = round1(teamHpFraction(endCats, tid) * 100);
    return {
      team: tid,
      agentId: agentIds[tid],
      aliveStart: startCats.filter((c) => c.team === tid && c.alive).length,
      aliveEnd: endCats.filter((c) => c.team === tid && c.alive).length,
      hpPctStart: hpStart,
      hpPctEnd: hpEnd,
      hpDeltaPct: round1(hpEnd - hpStart),
      damageDealt: round1(teamDmgTaken[opp]),
      damageTaken: round1(teamDmgTaken[tid]),
      healingDone: round1(teamHeal[tid]),
      kosInflicted: teamDeaths[opp],
      deathsSuffered: teamDeaths[tid],
      revivesCompleted: teamRevs[tid],
      skillsCast: teamSkills[tid],
    };
  };

  let winnerTeam: TeamId | null = null;
  let reason: MatchEndReason | 'window-end' = 'window-end';
  let endedEarly = false;
  if (engine.winnerId === 'draw') {
    reason = 'draw';
    endedEarly = true;
  } else if (engine.winnerTeam !== null) {
    winnerTeam = engine.winnerTeam;
    reason = 'ko';
    endedEarly = true;
  } else if (engine.winnerId !== null) {
    const wp = engine.players[engine.winnerId];
    winnerTeam = (wp?.team ?? null) as TeamId | null;
    reason = 'ko';
    endedEarly = true;
  }

  return {
    durationSec: round2(ticksSimulated * dt),
    ticksSimulated,
    endedEarly,
    winnerTeam,
    winnerAgentId: winnerTeam !== null ? agentIds[winnerTeam] : null,
    reason,
    teams: [mkTeam(0), mkTeam(1)],
    endCats,
    events,
  };
}

function buildSummaryFromEngine(
  engine: GameEngine,
  replayBase: Pick<ReplayFile, 'matchId' | 'seed' | 'simSeed' | 'mapId' | 'mapName' | 'arenaSize' | 'maxSeconds' | 'draft'>,
  agents: [TeamAgent, TeamAgent],
  ticks: number,
  dt: number,
  decisionAvgMs: [number, number],
  decisionMaxMs: [number, number]
): MatchSummary {
  const catStats: CatMatchStats[] = engine.players.map((p) => ({
    playerId: p.id,
    team: (p.team ?? 0) as TeamId,
    breed: p.breed,
    finalHp: round1(Math.max(0, p.hp)),
    maxHp: p.maxHp,
    alive: p.hp > 0,
    damageDealt: 0,
    damageTaken: 0,
    healingDone: 0,
    revivesCompleted: 0,
    skillsCast: 0,
    boxesBroken: 0,
    tomesPicked: 0,
    koCount: p.hp <= 0 ? 1 : 0,
  }));
  const mkTeamStats = (tid: TeamId): TeamMatchStats => {
    const mine = catStats.filter((c) => c.team === tid);
    const aliveCount = mine.filter((c) => c.alive).length;
    const hpFrac =
      mine.reduce((s, c) => s + (c.maxHp > 0 ? Math.max(0, c.finalHp) / c.maxHp : 0), 0) / 3;
    return {
      team: tid,
      agentId: agents[tid].id,
      agentName: agents[tid].name,
      aliveCount,
      remainingHpFraction: Math.round(hpFrac * 1000) / 1000,
      totalDamageDealt: 0,
      totalDamageTaken: 0,
      totalHealingDone: 0,
      totalRevivesCompleted: engine.players.reduce((s, p) => s + ((p.team ?? 0) === tid ? p.reviveCompleteCount : 0), 0),
      totalSkillsCast: 0,
      totalBoxesBroken: 0,
      totalTomesPicked: 0,
      avgDecisionMs: round2(decisionAvgMs[tid]),
      maxDecisionMs: round2(decisionMaxMs[tid]),
      faultCount: 0,
    };
  };
  const teams: [TeamMatchStats, TeamMatchStats] = [mkTeamStats(0), mkTeamStats(1)];
  let winnerTeam: TeamId | null = null;
  let reason: MatchEndReason = 'timeout';
  if (engine.winnerId === 'draw') {
    reason = 'draw';
  } else if (engine.winnerTeam !== null) {
    winnerTeam = engine.winnerTeam;
    reason = 'ko';
  } else if (engine.winnerId !== null) {
    winnerTeam = (engine.players[engine.winnerId]?.team ?? null) as TeamId | null;
    reason = 'ko';
  } else if (teams[0].aliveCount !== teams[1].aliveCount) {
    winnerTeam = teams[0].aliveCount > teams[1].aliveCount ? 0 : 1;
  } else if (Math.abs(teams[0].remainingHpFraction - teams[1].remainingHpFraction) >= 0.01) {
    winnerTeam = teams[0].remainingHpFraction > teams[1].remainingHpFraction ? 0 : 1;
  }
  return {
    matchId: replayBase.matchId,
    createdAt: new Date().toISOString(),
    seed: replayBase.seed,
    simSeed: replayBase.simSeed,
    mapId: replayBase.mapId,
    mapName: replayBase.mapName,
    arenaSize: replayBase.arenaSize,
    maxSeconds: replayBase.maxSeconds,
    winnerTeam,
    winnerAgentId: winnerTeam !== null ? agents[winnerTeam].id : null,
    reason,
    durationSec: round2(ticks * dt),
    ticks,
    draft: structuredClone(replayBase.draft),
    teams,
    cats: catStats,
    violations: [],
  };
}

/**
 * Forks an existing ReplayFile at exact timestamp `forkAtSec` (re-stepping 0..forkTick bit-for-bit
 * so RNG, positions, cooldowns, projectiles, and buffs match identically), then hands control to
 * live bots for `durationSec` and compares ORIGINAL vs FORKED outcomes side-by-side!
 */
export function runReplayForkDrill(
  replay: ReplayFile,
  options: ReplayForkOptions
): ReplayForkResult {
  const dt = replay.dt || TOURNAMENT_DT;
  const totalTicks = replay.frames.length;
  const forkTick = Math.max(0, Math.min(totalTicks, Math.round(options.forkAtSec / dt)));
  const forkAtSec = round2(forkTick * dt);
  const maxMatchTicks = Math.ceil(replay.maxSeconds / dt);
  const windowTicks =
    options.durationSec !== undefined && options.durationSec > 0
      ? Math.max(1, Math.round(options.durationSec / dt))
      : Math.max(1, maxMatchTicks - forkTick);
  const endTickLimit = Math.min(maxMatchTicks, forkTick + windowTicks);

  // 1. Re-simulate ORIGINAL branch across [forkTick, min(totalTicks, endTickLimit)]
  const origEngine = createReplayEngine(replay);
  for (let t = 0; t < forkTick; t++) {
    origEngine.step(dt, replay.frames[t].map((c) => decodeControlFrame(c)));
  }
  const startCats = snapshotCats(origEngine);

  const origDmgTaken = Array.from({ length: 6 }, () => 0);
  const origHeal = Array.from({ length: 6 }, () => 0);
  const origDeaths = Array.from({ length: 6 }, () => 0);
  const origRevs = Array.from({ length: 6 }, () => 0);
  const origSkills = Array.from({ length: 6 }, () => 0);
  const origPrevHp = origEngine.players.map((p) => p.hp);
  const origPrevRev = origEngine.players.map((p) => p.reviveCompleteCount);
  const origPrevSkill = origEngine.players.map((p) => p.skillActive);

  let origSegTicks = 0;
  const origStopTick = Math.min(totalTicks, endTickLimit);
  for (let t = forkTick; t < origStopTick && origEngine.winnerId === null; t++) {
    origEngine.step(dt, replay.frames[t].map((c) => decodeControlFrame(c)));
    origSegTicks++;
    for (let i = 0; i < 6; i++) {
      const p = origEngine.players[i];
      const dHp = p.hp - origPrevHp[i];
      if (dHp < -0.01) origDmgTaken[i] += -dHp;
      else if (dHp > 0.01 && origPrevHp[i] > 0) origHeal[i] += dHp;
      if (origPrevHp[i] > 0 && p.hp <= 0) origDeaths[i]++;
      if (p.reviveCompleteCount > origPrevRev[i]) origRevs[i]++;
      if (p.skillActive !== null && origPrevSkill[i] === null) origSkills[i]++;
      origPrevHp[i] = p.hp;
      origPrevRev[i] = p.reviveCompleteCount;
      origPrevSkill[i] = p.skillActive;
    }
  }

  const origTimeline = extractReplayTimeline(replay, { checkpointIntervalSec: 0, compact: true });
  const origWindowEndSec = round2((forkTick + origSegTicks) * dt);
  const origSegEvents = origTimeline.events.filter(
    (e) => e.tick >= forkTick && e.tick <= forkTick + origSegTicks && e.kind !== 'match_start' && e.kind !== 'match_end'
  );
  const original = buildBranchOutcome(
    origEngine,
    startCats,
    [replay.teams[0].id, replay.teams[1].id],
    origSegTicks,
    dt,
    origDmgTaken,
    origHeal,
    origDeaths,
    origRevs,
    origSkills,
    origSegEvents
  );

  // 2. Rewind & simulate FORKED branch with live agents from forkTick onward
  const forkEngine = createReplayEngine(replay);
  for (let t = 0; t < forkTick; t++) {
    forkEngine.step(dt, replay.frames[t].map((c) => decodeControlFrame(c)));
  }

  const agents: [TeamAgent, TeamAgent] = [options.redAgent, options.blueAgent];
  const cachedArena = cloneArenaSnapshot(forkEngine.arena);
  const cachedConfig = cloneConfigSnapshot(forkEngine.config);
  const forkedMatchId = `${replay.matchId}_fork_${Math.round(forkAtSec * 10)}`;

  for (const team of [0, 1] as const) {
    const enemy: TeamId = team === 0 ? 1 : 0;
    agents[team].onMatchStart?.({
      matchId: forkedMatchId,
      seed: replay.seed,
      mapId: replay.mapId,
      arenaSize: replay.arenaSize,
      arena: cachedArena,
      myTeam: team,
      mySlots: [...TEAM_SLOTS[team]],
      enemySlots: [...TEAM_SLOTS[enemy]],
      myBreeds: [...replay.teams[team].breeds],
      enemyBreeds: [...replay.teams[enemy].breeds],
      draft: structuredClone(replay.draft),
    });
  }

  const forkDmgTaken = Array.from({ length: 6 }, () => 0);
  const forkHeal = Array.from({ length: 6 }, () => 0);
  const forkDeaths = Array.from({ length: 6 }, () => 0);
  const forkRevs = Array.from({ length: 6 }, () => 0);
  const forkSkills = Array.from({ length: 6 }, () => 0);
  const forkPrevHp = forkEngine.players.map((p) => p.hp);
  const forkPrevRev = forkEngine.players.map((p) => p.reviveCompleteCount);
  const forkPrevSkill = forkEngine.players.map((p) => p.skillActive);
  const decTotalMs: [number, number] = [0, 0];
  const decMaxMs: [number, number] = [0, 0];
  const decCalls: [number, number] = [0, 0];

  const forkedSuffixFrames: CompactFrame[][] = [];
  const forkedTraces: ReplayDebugTraceEntry[] = [];
  const lastTraceKey = Array.from({ length: 6 }, () => '');
  const wantTraces = Boolean(options.recordDebugTraces);

  let forkSegTicks = 0;
  for (let tick = forkTick; tick < endTickLimit && forkEngine.winnerId === null; tick++) {
    const rawFrames: PlayerControlFrame[] = Array.from({ length: 6 }, () => neutralControlFrame());
    for (const team of [0, 1] as const) {
      const agent = agents[team];
      const t0 = nowMs();
      if (isInternalAgent(agent)) {
        const out = agent.decideWithEngine(forkEngine, team, dt);
        for (const slot of TEAM_SLOTS[team]) {
          rawFrames[slot] = sanitizeControlFrame(out[slot]);
        }
      } else {
        const obs = buildTeamObservation(
          forkEngine,
          team,
          tick,
          dt,
          replay.maxSeconds,
          cachedArena,
          cachedConfig,
          replay.seed ^ (team * 0x9e3779b1)
        );
        const out = agent.decide(obs, dt);
        for (const slot of TEAM_SLOTS[team]) {
          const rawSlot = out?.[slot];
          rawFrames[slot] = sanitizeControlFrame(rawSlot);
          if (wantTraces) {
            const tr = sanitizeTrace(rawSlot?.debug);
            const key = tr ? `${tr.task ?? ''}|${tr.targetId ?? ''}|${tr.note ?? ''}` : '';
            if (key !== lastTraceKey[slot]) {
              lastTraceKey[slot] = key;
              forkedTraces.push(
                tr ? { tick: tick + 1, playerId: slot, ...tr } : { tick: tick + 1, playerId: slot, task: '' }
              );
            }
          }
        }
      }
      const elapsed = nowMs() - t0;
      decTotalMs[team] += elapsed;
      decCalls[team]++;
      if (elapsed > decMaxMs[team]) decMaxMs[team] = elapsed;
    }

    const compactTick = rawFrames.map((f) => encodeControlFrame(f));
    const safeFrames = compactTick.map((c) => decodeControlFrame(c));
    forkedSuffixFrames.push(compactTick);

    forkEngine.step(dt, safeFrames);
    forkSegTicks++;

    for (let i = 0; i < 6; i++) {
      const p = forkEngine.players[i];
      const dHp = p.hp - forkPrevHp[i];
      if (dHp < -0.01) forkDmgTaken[i] += -dHp;
      else if (dHp > 0.01 && forkPrevHp[i] > 0) forkHeal[i] += dHp;
      if (forkPrevHp[i] > 0 && p.hp <= 0) forkDeaths[i]++;
      if (p.reviveCompleteCount > forkPrevRev[i]) forkRevs[i]++;
      if (p.skillActive !== null && forkPrevSkill[i] === null) forkSkills[i]++;
      forkPrevHp[i] = p.hp;
      forkPrevRev[i] = p.reviveCompleteCount;
      forkPrevSkill[i] = p.skillActive;
    }
  }

  const combinedFrames = [...replay.frames.slice(0, forkTick), ...forkedSuffixFrames];
  const combinedTraces = [
    ...(replay.debugTraces ?? []).filter((tr) => tr.tick <= forkTick),
    ...forkedTraces,
  ];
  const forkedSummary = buildSummaryFromEngine(
    forkEngine,
    { ...replay, matchId: forkedMatchId },
    agents,
    combinedFrames.length,
    dt,
    [decCalls[0] > 0 ? decTotalMs[0] / decCalls[0] : 0, decCalls[1] > 0 ? decTotalMs[1] / decCalls[1] : 0],
    decMaxMs
  );
  const fullForkedReplay: ReplayFile = {
    version: 1,
    matchId: forkedMatchId,
    createdAt: new Date().toISOString(),
    seed: replay.seed,
    simSeed: replay.simSeed,
    mapId: replay.mapId,
    mapName: replay.mapName,
    arenaSize: replay.arenaSize,
    dt,
    maxSeconds: replay.maxSeconds,
    config: structuredClone(replay.config),
    teams: [
      { ...replay.teams[0], id: agents[0].id, name: agents[0].name },
      { ...replay.teams[1], id: agents[1].id, name: agents[1].name },
    ],
    draft: structuredClone(replay.draft),
    summary: forkedSummary,
    frames: combinedFrames,
    ...(combinedTraces.length > 0 ? { debugTraces: combinedTraces } : {}),
  };

  const forkTimeline = extractReplayTimeline(fullForkedReplay, {
    checkpointIntervalSec: 0,
    compact: true,
    includeTraces: false,
  });
  const forkSegEvents = forkTimeline.events.filter(
    (e) => e.tick >= forkTick && e.kind !== 'match_start' && e.kind !== 'match_end'
  );

  const forked = buildBranchOutcome(
    forkEngine,
    startCats,
    [agents[0].id, agents[1].id],
    forkSegTicks,
    dt,
    forkDmgTaken,
    forkHeal,
    forkDeaths,
    forkRevs,
    forkSkills,
    forkSegEvents
  );

  return {
    mapId: replay.mapId,
    mapName: replay.mapName,
    seed: replay.seed,
    forkAtSec,
    forkTick,
    durationSec: round2(Math.max(origWindowEndSec - forkAtSec, forked.durationSec)),
    redAgentId: agents[0].id,
    blueAgentId: agents[1].id,
    originalRedId: replay.teams[0].id,
    originalBlueId: replay.teams[1].id,
    startCats,
    original,
    forked,
    forkedReplay: options.recordReplay ? fullForkedReplay : null,
  };
}

/**
 * Runs a deterministic custom micro-scenario drill (explicit map, breeds, and optional per-cat
 * position/HP/energy/ult/status overrides) for `durationSec` to rapidly test targeted tactics.
 */
export function runCustomScenarioDrill(
  redAgent: TeamAgent,
  blueAgent: TeamAgent,
  spec: CustomScenarioSpec
): CustomScenarioResult {
  const mapId = normalizeArenaId(spec.mapId);
  const arenaSize = spec.arenaSize ?? DEFAULT_ARENA_SIZE;
  const seed = (spec.seed ?? 20261223) >>> 0;
  const simSeed = deriveSeed(seed, 'sim');
  const durationSec = Math.max(1, spec.durationSec ?? 15);
  const maxTicks = Math.ceil(durationSec / TOURNAMENT_DT);
  const draft = buildFixedDraftRecord(spec.redBreeds, spec.blueBreeds, 0, `Micro-drill (${spec.name ?? mapId})`);
  const config: GameConfig = { ...DEFAULT_CONFIG, ...(spec.configOverrides ?? {}) };

  const engine = new GameEngine(config, {}, 6);
  engine.roundsToWin = 1;
  engine.roundIntroEnabled = false;
  engine.setTeams([0, 1, 0, 1, 0, 1]);
  for (let i = 0; i < 3; i++) {
    engine.setBreed(TEAM_SLOTS[0][i], spec.redBreeds[i]);
    engine.setBreed(TEAM_SLOTS[1][i], spec.blueBreeds[i]);
  }
  engine.setPlayerCount(6, true);
  engine.setSeed(simSeed);
  engine.setArena(mapId, arenaSize, true);
  engine.paused = false;
  for (const slot of [0, 1, 2, 3, 4, 5]) engine.setPlayerAi(slot, 'difficult');

  // Apply custom per-cat starting overrides
  for (const ov of spec.catOverrides ?? []) {
    const p = engine.players[ov.slot];
    if (!p) continue;
    if (ov.pos) {
      p.pos.x = ov.pos.x;
      p.pos.y = ov.pos.y;
      const surfZ = getJumpableSurfaceAt(engine.arena, p.pos, 2);
      p.groundZ = surfZ;
      if (ov.z === undefined) p.z = surfZ;
    }
    if (ov.z !== undefined) {
      p.z = ov.z;
      p.groundZ = Math.min(p.z, getJumpableSurfaceAt(engine.arena, p.pos, 2));
    }
    if (ov.hp !== undefined) p.hp = Math.max(0, Math.min(p.maxHp, ov.hp));
    else if (ov.hpFrac !== undefined) p.hp = Math.max(0, Math.min(p.maxHp, p.maxHp * ov.hpFrac));
    if (ov.energy !== undefined) p.energy = Math.max(0, Math.min(p.maxEnergy, ov.energy));
    else if (ov.energyFrac !== undefined) p.energy = Math.max(0, Math.min(p.maxEnergy, p.maxEnergy * ov.energyFrac));
    if (ov.springs !== undefined) p.springs = Math.max(0, Math.floor(ov.springs));
    if (ov.skillMeter !== undefined) p.skillMeter = Math.max(0, Math.min(100, ov.skillMeter));
    if (ov.megaShotCharges !== undefined) p.megaShotCharges = Math.max(0, Math.floor(ov.megaShotCharges));
    if (ov.healPackRemaining !== undefined) {
      p.healPackRemaining = Math.max(0, ov.healPackRemaining);
      p.healPackMax = Math.max(p.healPackMax, p.healPackRemaining);
      p.healPackTimer = ov.healPackTimer ?? (p.healPackRemaining > 0 ? 40 : 0);
      p.healPackDuration = Math.max(p.healPackDuration, p.healPackTimer);
    }
    if (ov.wet !== undefined && p.bath) {
      p.bath.wet = Math.max(0, Math.min(3, Math.floor(ov.wet)));
    }
    if (ov.coldExposure !== undefined && p.snowBackyard) {
      p.snowBackyard.coldExposure = Math.max(0, ov.coldExposure);
      p.snowBackyard.chilled = p.snowBackyard.coldExposure >= 1;
    }
    if (ov.reviveProgress !== undefined && p.hp <= 0) {
      p.reviveProgress = Math.max(0, Math.min(0.99, ov.reviveProgress));
    }
  }

  const startCats = snapshotCats(engine);
  const agents: [TeamAgent, TeamAgent] = [redAgent, blueAgent];
  const cachedArena = cloneArenaSnapshot(engine.arena);
  const cachedConfig = cloneConfigSnapshot(engine.config);
  const matchId = `drill_${mapId}_${seed.toString(16).padStart(8, '0')}`;

  for (const team of [0, 1] as const) {
    const enemy: TeamId = team === 0 ? 1 : 0;
    agents[team].onMatchStart?.({
      matchId,
      seed,
      mapId,
      arenaSize,
      arena: cachedArena,
      myTeam: team,
      mySlots: [...TEAM_SLOTS[team]],
      enemySlots: [...TEAM_SLOTS[enemy]],
      myBreeds: [...draft.teamBreeds[team]],
      enemyBreeds: [...draft.teamBreeds[enemy]],
      draft: structuredClone(draft),
    });
  }

  const dmgTaken = Array.from({ length: 6 }, () => 0);
  const healDone = Array.from({ length: 6 }, () => 0);
  const deaths = Array.from({ length: 6 }, () => 0);
  const revs = Array.from({ length: 6 }, () => 0);
  const skills = Array.from({ length: 6 }, () => 0);
  const prevHp = engine.players.map((p) => p.hp);
  const prevRev = engine.players.map((p) => p.reviveCompleteCount);
  const prevSkill = engine.players.map((p) => p.skillActive);
  const decTotalMs: [number, number] = [0, 0];
  const decMaxMs: [number, number] = [0, 0];
  const decCalls: [number, number] = [0, 0];

  const framesRecorded: CompactFrame[][] = [];
  const tracesRecorded: ReplayDebugTraceEntry[] = [];
  const lastTraceKey = Array.from({ length: 6 }, () => '');
  const wantTraces = Boolean(spec.recordDebugTraces);

  let ticks = 0;
  while (engine.winnerId === null && ticks < maxTicks) {
    const rawFrames: PlayerControlFrame[] = Array.from({ length: 6 }, () => neutralControlFrame());
    for (const team of [0, 1] as const) {
      const agent = agents[team];
      const t0 = nowMs();
      if (isInternalAgent(agent)) {
        const out = agent.decideWithEngine(engine, team, TOURNAMENT_DT);
        for (const slot of TEAM_SLOTS[team]) rawFrames[slot] = sanitizeControlFrame(out[slot]);
      } else {
        const obs = buildTeamObservation(
          engine,
          team,
          ticks,
          TOURNAMENT_DT,
          durationSec,
          cachedArena,
          cachedConfig,
          seed ^ (team * 0x9e3779b1)
        );
        const out = agent.decide(obs, TOURNAMENT_DT);
        for (const slot of TEAM_SLOTS[team]) {
          const rawSlot = out?.[slot];
          rawFrames[slot] = sanitizeControlFrame(rawSlot);
          if (wantTraces) {
            const tr = sanitizeTrace(rawSlot?.debug);
            const key = tr ? `${tr.task ?? ''}|${tr.targetId ?? ''}|${tr.note ?? ''}` : '';
            if (key !== lastTraceKey[slot]) {
              lastTraceKey[slot] = key;
              tracesRecorded.push(
                tr ? { tick: ticks + 1, playerId: slot, ...tr } : { tick: ticks + 1, playerId: slot, task: '' }
              );
            }
          }
        }
      }
      const elapsed = nowMs() - t0;
      decTotalMs[team] += elapsed;
      decCalls[team]++;
      if (elapsed > decMaxMs[team]) decMaxMs[team] = elapsed;
    }

    const compactTick = rawFrames.map((f) => encodeControlFrame(f));
    framesRecorded.push(compactTick);
    engine.step(TOURNAMENT_DT, compactTick.map((c) => decodeControlFrame(c)));
    ticks++;

    for (let i = 0; i < 6; i++) {
      const p = engine.players[i];
      const dHp = p.hp - prevHp[i];
      if (dHp < -0.01) dmgTaken[i] += -dHp;
      else if (dHp > 0.01 && prevHp[i] > 0) healDone[i] += dHp;
      if (prevHp[i] > 0 && p.hp <= 0) deaths[i]++;
      if (p.reviveCompleteCount > prevRev[i]) revs[i]++;
      if (p.skillActive !== null && prevSkill[i] === null) skills[i]++;
      prevHp[i] = p.hp;
      prevRev[i] = p.reviveCompleteCount;
      prevSkill[i] = p.skillActive;
    }
  }

  const summary = buildSummaryFromEngine(
    engine,
    {
      matchId,
      seed,
      simSeed,
      mapId,
      mapName: engine.arena.name,
      arenaSize,
      maxSeconds: durationSec,
      draft,
    },
    agents,
    ticks,
    TOURNAMENT_DT,
    [decCalls[0] > 0 ? decTotalMs[0] / decCalls[0] : 0, decCalls[1] > 0 ? decTotalMs[1] / decCalls[1] : 0],
    decMaxMs
  );

  // Note: custom catOverrides start from modified state, so only emit standard ReplayFile when no overrides or requested
  const replay: ReplayFile | null = spec.recordReplay
    ? {
        version: 1,
        matchId,
        createdAt: new Date().toISOString(),
        seed,
        simSeed,
        mapId,
        mapName: engine.arena.name,
        arenaSize,
        dt: TOURNAMENT_DT,
        maxSeconds: durationSec,
        config,
        teams: [
          { team: 0, id: agents[0].id, name: agents[0].name, slots: [...TEAM_SLOTS[0]], breeds: [...spec.redBreeds] },
          { team: 1, id: agents[1].id, name: agents[1].name, slots: [...TEAM_SLOTS[1]], breeds: [...spec.blueBreeds] },
        ],
        draft,
        summary,
        frames: framesRecorded,
        ...(tracesRecorded.length > 0 ? { debugTraces: tracesRecorded } : {}),
      }
    : null;

  const events: TimelineEvent[] =
    replay && (!spec.catOverrides || spec.catOverrides.length === 0)
      ? extractReplayTimeline(replay, { checkpointIntervalSec: 0, compact: true }).events.filter(
          (e) => e.kind !== 'match_start' && e.kind !== 'match_end'
        )
      : [];

  return {
    name: spec.name ?? `${mapId} micro-drill`,
    mapId,
    mapName: engine.arena.name,
    seed,
    redAgentId: agents[0].id,
    blueAgentId: agents[1].id,
    startCats,
    outcome: buildBranchOutcome(
      engine,
      startCats,
      [agents[0].id, agents[1].id],
      ticks,
      TOURNAMENT_DT,
      dmgTaken,
      healDone,
      deaths,
      revs,
      skills,
      events
    ),
    replay,
  };
}
