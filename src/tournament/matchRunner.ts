import { ARENA_MAPS, getArenaVariants, normalizeArenaId } from '../arena';
import { DEFAULT_CONFIG } from '../core/config';
import { GameEngine } from '../engine';
import { createSeededRng, deriveSeed } from '../rng';
import type { ArenaMap, CatBreed, GameConfig, PlayerControlFrame, TeamId } from '../types';
import {
  buildTeamObservation,
  cloneArenaSnapshot,
  cloneConfigSnapshot,
  neutralControlFrame,
  sanitizeControlFrame,
} from './observation';
import { decodeControlFrame, encodeControlFrame } from './replayCodec';
import {
  ALL_BREEDS,
  DEFAULT_ARENA_SIZE,
  DEFAULT_BAN_COUNT,
  DEFAULT_MAX_MATCH_SECONDS,
  DEFAULT_TOURNAMENT_MAPS,
  SNAKE_DRAFT_ORDER,
  TEAM_SLOTS,
  TOURNAMENT_DT,
  type CatDebugTrace,
  type CatMatchStats,
  type CompactFrame,
  type DraftRecord,
  type DraftState,
  type DraftStepRecord,
  type MatchEndReason,
  type MatchOptions,
  type MatchSummary,
  type PairedSeriesResult,
  type ReplayDebugTraceEntry,
  type ReplayFile,
  type SeriesGameEntry,
  type SeriesOptions,
  type SeriesResult,
  type TeamAgent,
  type TeamAgentFactory,
  type TeamMatchStats,
} from './types';

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function resolveArenaMap(mapId: string, arenaSize: 'small' | 'large'): ArenaMap {
  const resolvedId = normalizeArenaId(mapId);
  const base = ARENA_MAPS.find((m) => m.id === resolvedId) ?? ARENA_MAPS[0];
  return getArenaVariants(base).find((m) => m.size === arenaSize) ?? base;
}

export interface RunMatchResult {
  summary: MatchSummary;
  replay: ReplayFile | null;
}

/**
 * Optional interface for internal sparring partners (like builtin Difficult AI) that
 * need raw GameEngine access. Regular tournament entries MUST implement TeamAgent only.
 */
export interface InternalEngineAgent extends TeamAgent {
  readonly __internalEngineAdapter: true;
  decideWithEngine(engine: GameEngine, team: TeamId, dt: number): Record<number, PlayerControlFrame>;
}

function isInternalEngineAgent(agent: TeamAgent): agent is InternalEngineAgent {
  return (agent as Partial<InternalEngineAgent>).__internalEngineAdapter === true;
}

/** Swaps team indices 0 <-> 1 in a DraftRecord when the same drafted lineups swap Red/Blue sides. */
export function swapDraftTeams(draft: DraftRecord): DraftRecord {
  return {
    banCount: draft.banCount,
    bannedBreeds: [...draft.bannedBreeds],
    firstPickTeam: draft.firstPickTeam === 0 ? 1 : 0,
    pickOrder: draft.pickOrder.map((t) => (t === 0 ? 1 : 0)),
    steps: draft.steps.map((s) => ({ ...s, team: s.team === 0 ? 1 : 0 })),
    teamBreeds: [[...draft.teamBreeds[1]], [...draft.teamBreeds[0]]],
  };
}

/**
 * Builds a valid synthetic DraftRecord from explicit 3v3 breed lineups (used by `--fixed-drafts`
 * and micro-drills to evaluate pure in-game micro/map execution without BP variance).
 */
export function buildFixedDraftRecord(
  team0Breeds: readonly CatBreed[],
  team1Breeds: readonly CatBreed[],
  firstPickTeam: TeamId = 0,
  reasonLabel = 'Fixed draft (--fixed-drafts)'
): DraftRecord {
  if (team0Breeds.length !== 3 || team1Breeds.length !== 3) {
    throw new Error(`Fixed draft requires exactly 3 breeds per team (got ${team0Breeds.length} vs ${team1Breeds.length}).`);
  }
  const allPicked = [...team0Breeds, ...team1Breeds];
  for (const b of allPicked) {
    if (!ALL_BREEDS.includes(b)) {
      throw new Error(`Unknown breed "${String(b)}" in fixed draft. Valid: ${ALL_BREEDS.join(', ')}`);
    }
  }
  const uniq = new Set(allPicked);
  if (uniq.size !== 6) {
    throw new Error(`Fixed draft requires 6 unique breeds across both teams (got [${allPicked.join(', ')}]).`);
  }
  const remaining = ALL_BREEDS.filter((b) => !uniq.has(b));
  const bannedBreeds = remaining.slice(0, DEFAULT_BAN_COUNT);
  const secondPickTeam: TeamId = firstPickTeam === 0 ? 1 : 0;
  const pickOrder: TeamId[] = SNAKE_DRAFT_ORDER.map((idx) => (idx === 0 ? firstPickTeam : secondPickTeam));
  const cursors: [number, number] = [0, 0];
  const teamPools: [readonly CatBreed[], readonly CatBreed[]] = [team0Breeds, team1Breeds];
  const steps: DraftStepRecord[] = pickOrder.map((team, step) => {
    const breed = teamPools[team][cursors[team]++];
    return {
      step,
      team,
      breed,
      reason: reasonLabel,
      valid: true,
      elapsedMs: 0,
    };
  });
  return {
    banCount: bannedBreeds.length,
    bannedBreeds,
    firstPickTeam,
    pickOrder,
    steps,
    teamBreeds: [[...team0Breeds], [...team1Breeds]],
  };
}

function sanitizeDebugTrace(
  raw: CatDebugTrace | string | undefined
): { task?: string; targetId?: number | null; note?: string } | null {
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
  const out: { task?: string; targetId?: number | null; note?: string } = {};
  if (task) out.task = task;
  if (targetId !== undefined) out.targetId = targetId;
  if (note) out.note = note;
  return out;
}

/**
 * Runs the 3-ban + 6-pick Snake Draft phase for either a single map or a full multi-map series.
 */
export function runTournamentDraft(
  team0Agent: TeamAgent,
  team1Agent: TeamAgent,
  options: {
    mapId: string;
    mapPool: readonly string[];
    arenaSize: 'small' | 'large';
    seed: number;
    banCount?: number;
    firstPickTeam?: TeamId;
  }
): { draft: DraftRecord; violations: string[] } {
  const draftRng = createSeededRng(deriveSeed(options.seed, 'draft'));
  const banCount = Math.max(0, Math.min(4, options.banCount ?? DEFAULT_BAN_COUNT));
  const pool = options.mapPool.length > 0 ? [...options.mapPool] : [...DEFAULT_TOURNAMENT_MAPS];

  const arenas: Record<string, Readonly<ArenaMap>> = {};
  for (const m of pool) {
    arenas[m] = cloneArenaSnapshot(resolveArenaMap(m, options.arenaSize));
  }
  const primaryArena =
    arenas[options.mapId] ?? arenas[pool[0]] ?? cloneArenaSnapshot(resolveArenaMap(DEFAULT_TOURNAMENT_MAPS[0], options.arenaSize));

  const violations: string[] = [];

  // 1. Randomly ban `banCount` breeds
  const shuffledBreeds = shuffleWithRng(ALL_BREEDS, draftRng);
  const bannedBreeds = shuffledBreeds.slice(0, banCount);
  const available: CatBreed[] = ALL_BREEDS.filter((b) => !bannedBreeds.includes(b));

  // 2. Coin-flip (or explicit) first pick team & expand Snake Draft order A-B-B-A-A-B
  const firstPickTeam: TeamId =
    options.firstPickTeam !== undefined ? options.firstPickTeam : draftRng() < 0.5 ? 0 : 1;
  const secondPickTeam: TeamId = firstPickTeam === 0 ? 1 : 0;
  const pickOrder: TeamId[] = SNAKE_DRAFT_ORDER.map((idx) => (idx === 0 ? firstPickTeam : secondPickTeam));

  const teamBreeds: [CatBreed[], CatBreed[]] = [[], []];
  const agents: [TeamAgent, TeamAgent] = [team0Agent, team1Agent];
  const draftSteps: DraftStepRecord[] = [];

  for (let step = 0; step < pickOrder.length; step++) {
    const team = pickOrder[step];
    const enemyTeam: TeamId = team === 0 ? 1 : 0;
    const agent = agents[team];
    const state: DraftState = {
      mapId: options.mapId,
      mapPool: [...pool],
      arenaSize: options.arenaSize,
      arena: primaryArena,
      arenas,
      myTeam: team,
      firstPickTeam,
      bannedBreeds: [...bannedBreeds],
      myPicks: [...teamBreeds[team]],
      enemyPicks: [...teamBreeds[enemyTeam]],
      availableBreeds: [...available],
      pickIndex: step,
      pickOrder: [...pickOrder],
      history: [...draftSteps],
    };

    const t0 = nowMs();
    let chosen: CatBreed | null = null;
    let reason: string | undefined;
    let valid = true;
    let fallbackUsed = false;
    let errorMsg: string | undefined;

    try {
      const res = agent.pickCat(state);
      if (typeof res === 'string') {
        chosen = res;
      } else if (res && typeof res === 'object' && typeof res.breed === 'string') {
        chosen = res.breed;
        if (typeof res.reason === 'string') reason = res.reason.slice(0, 160);
      } else {
        valid = false;
        errorMsg = 'pickCat returned invalid shape';
      }
    } catch (err) {
      valid = false;
      errorMsg = err instanceof Error ? err.message : String(err);
    }
    const elapsedMs = nowMs() - t0;

    if (!chosen || !available.includes(chosen)) {
      valid = false;
      fallbackUsed = true;
      errorMsg = errorMsg ?? `invalid or unavailable breed "${String(chosen)}"`;
      chosen = available[0];
      violations.push(`[Draft step ${step + 1}] Team ${team} (${agent.id}): ${errorMsg}; fallback -> ${chosen}`);
    }

    const idx = available.indexOf(chosen);
    if (idx >= 0) available.splice(idx, 1);
    teamBreeds[team].push(chosen);

    draftSteps.push({
      step,
      team,
      breed: chosen,
      reason,
      valid,
      fallbackUsed: fallbackUsed || undefined,
      error: errorMsg,
      elapsedMs: Math.round(elapsedMs * 100) / 100,
    });
  }

  return {
    draft: {
      banCount,
      bannedBreeds,
      firstPickTeam,
      pickOrder,
      steps: draftSteps,
      teamBreeds: [[...teamBreeds[0]], [...teamBreeds[1]]],
    },
    violations,
  };
}

/**
 * Runs a complete deterministic 3v3 tournament match:
 *   1. Pick map (random from pool or explicit)
 *   2. Randomly ban 3 breeds from the 10-cat roster
 *   3. Coin-flip first pick -> Snake Draft (A-B-B-A-A-B) until 3v3 (6 unique cats)
 *   4. Simulate at fixed 60 Hz with seeded RNG, isolated observations, and replay recording
 */
export function runTournamentMatch(
  team0Agent: TeamAgent,
  team1Agent: TeamAgent,
  options: MatchOptions = {}
): RunMatchResult {
  const seed = (options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)) >>> 0;
  const draftRng = createSeededRng(deriveSeed(seed, 'draft'));
  const simSeed = deriveSeed(seed, 'sim');

  const mapPool = (options.mapPool && options.mapPool.length > 0 ? options.mapPool : DEFAULT_TOURNAMENT_MAPS).map(
    normalizeArenaId
  );
  const arenaSize = options.arenaSize ?? DEFAULT_ARENA_SIZE;
  const maxSeconds = options.maxSeconds ?? DEFAULT_MAX_MATCH_SECONDS;
  const banCount = Math.max(0, Math.min(4, options.banCount ?? DEFAULT_BAN_COUNT));
  const recordReplay = options.recordReplay ?? true;
  const recordDebugTraces = Boolean(options.recordDebugTraces && recordReplay);
  const maxConsecutiveFaults = options.maxConsecutiveFaults ?? 60;
  const tickTimeLimitMs = options.tickTimeLimitMs ?? 50;

  const mapId =
    options.mapId && options.mapId !== 'random'
      ? normalizeArenaId(options.mapId)
      : mapPool[Math.floor(draftRng() * mapPool.length)] ?? DEFAULT_TOURNAMENT_MAPS[0];

  const agents: [TeamAgent, TeamAgent] = [team0Agent, team1Agent];
  let draftRecord: DraftRecord;
  const violations: string[] = [];

  if (options.fixedDraft) {
    draftRecord = structuredClone(options.fixedDraft);
  } else {
    const drafted = runTournamentDraft(team0Agent, team1Agent, {
      mapId,
      mapPool: [mapId],
      arenaSize,
      seed,
      banCount,
      firstPickTeam: options.firstPickTeam,
    });
    draftRecord = drafted.draft;
    violations.push(...drafted.violations);
  }

  const teamBreeds: [CatBreed[], CatBreed[]] = [
    [...draftRecord.teamBreeds[0]],
    [...draftRecord.teamBreeds[1]],
  ];

  // 3. Configure deterministic GameEngine
  const config: GameConfig = { ...DEFAULT_CONFIG, ...(options.configOverrides ?? {}) };
  const engine = new GameEngine(config, {}, 6);
  engine.roundsToWin = 1;
  engine.roundIntroEnabled = false;
  engine.setTeams([0, 1, 0, 1, 0, 1]);

  for (let i = 0; i < 3; i++) {
    engine.setBreed(TEAM_SLOTS[0][i], teamBreeds[0][i]);
    engine.setBreed(TEAM_SLOTS[1][i], teamBreeds[1][i]);
  }

  engine.setPlayerCount(6, true);
  // Seed right before setArena so initial map spawns are 100% deterministic even on a reused engine
  engine.setSeed(simSeed);
  engine.setArena(mapId, arenaSize, true);
  engine.paused = false;

  for (const team of [0, 1] as const) {
    for (const slot of TEAM_SLOTS[team]) {
      engine.setPlayerAi(slot, 'difficult');
    }
  }

  const createdAt = new Date().toISOString();
  const matchId = `${mapId}_${seed.toString(16).padStart(8, '0')}`;
  const cachedArena = cloneArenaSnapshot(engine.arena);
  const cachedConfig = cloneConfigSnapshot(engine.config);

  // Notify agents of match start
  for (const team of [0, 1] as const) {
    const enemy: TeamId = team === 0 ? 1 : 0;
    try {
      agents[team].onMatchStart?.({
        matchId,
        seed,
        mapId,
        arenaSize,
        arena: cachedArena,
        myTeam: team,
        mySlots: [...TEAM_SLOTS[team]],
        enemySlots: [...TEAM_SLOTS[enemy]],
        myBreeds: [...teamBreeds[team]],
        enemyBreeds: [...teamBreeds[enemy]],
        draft: structuredClone(draftRecord),
      });
    } catch (err) {
      violations.push(
        `[onMatchStart] Team ${team} (${agents[team].id}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Telemetry accumulators
  const prevHp = engine.players.map((p) => p.hp);
  const prevReviveDone = engine.players.map((p) => p.reviveCompleteCount);
  const prevReviveTarget = engine.players.map((p) => p.reviveTargetId);
  const prevSkillActive = engine.players.map((p) => p.skillActive);
  const prevHeaterTotal = engine.players.map((p) => p.heaterHealedTotal);
  const damageTaken = Array.from({ length: 6 }, () => 0);
  const healingDone = Array.from({ length: 6 }, () => 0);
  const skillsCast = Array.from({ length: 6 }, () => 0);
  const revivesDone = Array.from({ length: 6 }, () => 0);
  const boxesBroken = Array.from({ length: 6 }, () => 0);
  const tomesPicked = Array.from({ length: 6 }, () => 0);
  const koCount = Array.from({ length: 6 }, () => 0);
  const seenBoxEvents = new Set<number>();
  const seenBuffEvents = new Set<number>();

  const decisionTotalMs: [number, number] = [0, 0];
  const decisionMaxMs: [number, number] = [0, 0];
  const decisionCalls: [number, number] = [0, 0];
  const faultCount: [number, number] = [0, 0];
  const consecutiveFaults: [number, number] = [0, 0];

  const recordedFrames: CompactFrame[][] = [];
  const recordedDebugTraces: ReplayDebugTraceEntry[] = [];
  const lastTraceKey = Array.from({ length: 6 }, () => '');
  const maxTicks = Math.ceil(maxSeconds / TOURNAMENT_DT);
  let ticks = 0;
  let forfeitedTeam: TeamId | null = null;

  // 4. Main fixed-timestep simulation loop
  while (engine.winnerId === null && ticks < maxTicks) {
    const rawFrames: PlayerControlFrame[] = Array.from({ length: 6 }, () => neutralControlFrame());

    for (const team of [0, 1] as const) {
      const agent = agents[team];
      const t0 = nowMs();
      let faulted = false;
      try {
        if (isInternalEngineAgent(agent)) {
          const out = agent.decideWithEngine(engine, team, TOURNAMENT_DT);
          for (const slot of TEAM_SLOTS[team]) {
            rawFrames[slot] = sanitizeControlFrame(out[slot]);
          }
        } else {
          const obs = buildTeamObservation(
            engine,
            team,
            ticks,
            TOURNAMENT_DT,
            maxSeconds,
            cachedArena,
            cachedConfig,
            seed ^ (team * 0x9e3779b1)
          );
          const out = agent.decide(obs, TOURNAMENT_DT);
          for (const slot of TEAM_SLOTS[team]) {
            const rawSlotFrame = out?.[slot];
            rawFrames[slot] = sanitizeControlFrame(rawSlotFrame);
            if (recordDebugTraces) {
              const tr = sanitizeDebugTrace(rawSlotFrame?.debug);
              const key = tr ? `${tr.task ?? ''}|${tr.targetId ?? ''}|${tr.note ?? ''}` : '';
              if (key !== lastTraceKey[slot]) {
                lastTraceKey[slot] = key;
                recordedDebugTraces.push(
                  tr
                    ? { tick: ticks + 1, playerId: slot, ...tr }
                    : { tick: ticks + 1, playerId: slot, task: '' }
                );
              }
            }
          }
        }
      } catch (err) {
        faulted = true;
        faultCount[team]++;
        consecutiveFaults[team]++;
        if (faultCount[team] <= 5) {
          violations.push(
            `[Tick ${ticks}] Team ${team} (${agent.id}) threw: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      const elapsed = nowMs() - t0;
      decisionTotalMs[team] += elapsed;
      decisionCalls[team]++;
      if (elapsed > decisionMaxMs[team]) decisionMaxMs[team] = elapsed;

      if (!faulted && elapsed > tickTimeLimitMs) {
        faultCount[team]++;
        consecutiveFaults[team]++;
        if (faultCount[team] <= 5) {
          violations.push(
            `[Tick ${ticks}] Team ${team} (${agent.id}) exceeded ${tickTimeLimitMs}ms budget (${elapsed.toFixed(1)}ms)`
          );
        }
      } else if (!faulted) {
        consecutiveFaults[team] = 0;
      }

      if (consecutiveFaults[team] >= maxConsecutiveFaults) {
        forfeitedTeam = team;
        violations.push(
          `[Tick ${ticks}] Team ${team} (${agent.id}) forfeited after ${maxConsecutiveFaults} consecutive faults`
        );
        break;
      }
    }

    if (forfeitedTeam !== null) break;

    // Encode -> decode so the engine receives the exact same quantized inputs that the replay stores!
    // This guarantees 100% bit-for-bit identical deterministic replay.
    const compactTick = rawFrames.map((f) => encodeControlFrame(f));
    const replaySafeFrames = compactTick.map((c) => decodeControlFrame(c));
    if (recordReplay) recordedFrames.push(compactTick);

    engine.step(TOURNAMENT_DT, replaySafeFrames);
    ticks++;

    // Update telemetry deltas
    for (let i = 0; i < 6; i++) {
      // A finished revive counts for every teammate that was licking the cat
      if (engine.players[i].reviveCompleteCount > prevReviveDone[i]) {
        for (let j = 0; j < 6; j++) if (prevReviveTarget[j] === i) revivesDone[j]++;
      }
    }
    for (let i = 0; i < 6; i++) {
      const p = engine.players[i];
      const deltaHp = p.hp - prevHp[i];
      if (deltaHp < -0.01) {
        damageTaken[i] += -deltaHp;
      } else if (deltaHp > 0.01 && prevHp[i] > 0) {
        // Credit healing to healTarget's healer if someone is licking this cat, else self
        const healer = engine.players.find((o) => o.isHealing && o.healTargetId === p.id);
        healingDone[healer ? healer.id : i] += deltaHp;
      }
      if (prevHp[i] > 0 && p.hp <= 0) {
        koCount[i]++;
      }
      if (p.heaterHealedTotal > prevHeaterTotal[i]) {
        // Attribute space-heater healing to the caster Didi if present on same team
        const didi = engine.players.find((o) => o.team === p.team && o.breed === 'didi');
        if (didi && didi.id !== i) {
          const heaterGain = p.heaterHealedTotal - prevHeaterTotal[i];
          healingDone[didi.id] += heaterGain;
          healingDone[i] = Math.max(0, healingDone[i] - heaterGain);
        }
      }
      if (p.skillActive !== null && prevSkillActive[i] === null) {
        skillsCast[i]++;
      }
      prevHp[i] = p.hp;
      prevReviveDone[i] = p.reviveCompleteCount;
      prevReviveTarget[i] = p.reviveTargetId;
      prevSkillActive[i] = p.skillActive;
      prevHeaterTotal[i] = p.heaterHealedTotal;
    }

    for (const ev of engine.propBreakEvents) {
      if (!seenBoxEvents.has(ev.id)) {
        seenBoxEvents.add(ev.id);
        if (ev.playerId !== undefined && ev.playerId >= 0 && ev.playerId < 6) {
          boxesBroken[ev.playerId]++;
        }
      }
    }
    for (const ev of engine.buffPickupEvents) {
      if (!seenBuffEvents.has(ev.id)) {
        seenBuffEvents.add(ev.id);
        if (ev.playerId >= 0 && ev.playerId < 6) {
          tomesPicked[ev.playerId]++;
        }
      }
    }
  }

  // Compute damage dealt approximation per team (enemy damage taken) & per-cat stats
  const teamDamageTaken: [number, number] = [0, 0];
  for (let i = 0; i < 6; i++) {
    const t = (engine.players[i].team ?? 0) as TeamId;
    teamDamageTaken[t] += damageTaken[i];
  }

  const catStats: CatMatchStats[] = engine.players.map((p, i) => {
    const team = (p.team ?? 0) as TeamId;
    return {
      playerId: p.id,
      team,
      breed: p.breed,
      finalHp: Math.round(Math.max(0, p.hp) * 10) / 10,
      maxHp: p.maxHp,
      alive: p.hp > 0,
      // Per-team damage dealt is exact; individual share shown cleanly at team level
      damageDealt: 0,
      damageTaken: Math.round(damageTaken[i] * 10) / 10,
      healingDone: Math.round(healingDone[i] * 10) / 10,
      revivesCompleted: revivesDone[i],
      skillsCast: skillsCast[i],
      boxesBroken: boxesBroken[i],
      tomesPicked: tomesPicked[i],
      koCount: koCount[i],
    };
  });

  const buildTeamStats = (team: TeamId): TeamMatchStats => {
    const enemy: TeamId = team === 0 ? 1 : 0;
    const mine = catStats.filter((c) => c.team === team);
    const aliveCount = mine.filter((c) => c.alive).length;
    const hpFrac =
      mine.reduce((sum, c) => sum + (c.maxHp > 0 ? Math.max(0, c.finalHp) / c.maxHp : 0), 0) / 3;
    return {
      team,
      agentId: agents[team].id,
      agentName: agents[team].name,
      aliveCount,
      remainingHpFraction: Math.round(hpFrac * 1000) / 1000,
      totalDamageDealt: Math.round(teamDamageTaken[enemy] * 10) / 10,
      totalDamageTaken: Math.round(teamDamageTaken[team] * 10) / 10,
      totalHealingDone: Math.round(mine.reduce((s, c) => s + c.healingDone, 0) * 10) / 10,
      // Counted on the revived cats: a revive done by two lickers is still one revive
      totalRevivesCompleted: engine.players.reduce((s, p) => s + ((p.team ?? 0) === team ? p.reviveCompleteCount : 0), 0),
      totalSkillsCast: mine.reduce((s, c) => s + c.skillsCast, 0),
      totalBoxesBroken: mine.reduce((s, c) => s + c.boxesBroken, 0),
      totalTomesPicked: mine.reduce((s, c) => s + c.tomesPicked, 0),
      avgDecisionMs:
        decisionCalls[team] > 0
          ? Math.round((decisionTotalMs[team] / decisionCalls[team]) * 1000) / 1000
          : 0,
      maxDecisionMs: Math.round(decisionMaxMs[team] * 100) / 100,
      faultCount: faultCount[team],
    };
  };

  const teamStats: [TeamMatchStats, TeamMatchStats] = [buildTeamStats(0), buildTeamStats(1)];

  // 5. Judge match winner
  let winnerTeam: TeamId | null = null;
  let reason: MatchEndReason = 'draw';

  if (forfeitedTeam !== null) {
    winnerTeam = forfeitedTeam === 0 ? 1 : 0;
    reason = 'forfeit';
  } else if (engine.winnerId === 'draw') {
    winnerTeam = null;
    reason = 'draw';
  } else if (engine.winnerTeam !== null) {
    winnerTeam = engine.winnerTeam;
    reason = 'ko';
  } else if (engine.winnerId !== null) {
    const wp = engine.players[engine.winnerId];
    winnerTeam = (wp?.team ?? null) as TeamId | null;
    reason = 'ko';
  } else {
    // Timeout tie-break: 1) living cats, 2) remaining HP fraction (> 1% margin), 3) damage dealt
    reason = 'timeout';
    if (teamStats[0].aliveCount !== teamStats[1].aliveCount) {
      winnerTeam = teamStats[0].aliveCount > teamStats[1].aliveCount ? 0 : 1;
    } else if (Math.abs(teamStats[0].remainingHpFraction - teamStats[1].remainingHpFraction) >= 0.01) {
      winnerTeam =
        teamStats[0].remainingHpFraction > teamStats[1].remainingHpFraction ? 0 : 1;
    } else if (Math.abs(teamStats[0].totalDamageDealt - teamStats[1].totalDamageDealt) >= 1) {
      winnerTeam = teamStats[0].totalDamageDealt > teamStats[1].totalDamageDealt ? 0 : 1;
    } else {
      winnerTeam = null;
    }
  }

  const summary: MatchSummary = {
    matchId,
    createdAt,
    seed,
    simSeed,
    mapId,
    mapName: engine.arena.name,
    arenaSize,
    maxSeconds,
    winnerTeam,
    winnerAgentId: winnerTeam !== null ? agents[winnerTeam].id : null,
    reason,
    durationSec: Math.round(ticks * TOURNAMENT_DT * 100) / 100,
    ticks,
    draft: draftRecord,
    teams: teamStats,
    cats: catStats,
    violations,
  };

  for (const team of [0, 1] as const) {
    try {
      agents[team].onMatchEnd?.(structuredClone(summary));
    } catch {
      // Ignore cleanup errors
    }
  }

  const replay: ReplayFile | null = recordReplay
    ? {
        version: 1,
        matchId,
        createdAt,
        seed,
        simSeed,
        mapId,
        mapName: engine.arena.name,
        arenaSize,
        dt: TOURNAMENT_DT,
        maxSeconds,
        config,
        teams: [
          {
            team: 0,
            id: team0Agent.id,
            name: team0Agent.name,
            slots: [...TEAM_SLOTS[0]],
            breeds: [...teamBreeds[0]],
          },
          {
            team: 1,
            id: team1Agent.id,
            name: team1Agent.name,
            slots: [...TEAM_SLOTS[1]],
            breeds: [...teamBreeds[1]],
          },
        ],
        draft: draftRecord,
        summary,
        frames: recordedFrames,
        ...(recordedDebugTraces.length > 0 ? { debugTraces: recordedDebugTraces } : {}),
      }
    : null;

  return { summary, replay };
}

/**
 * Runs a single fixed-draft multi-map series:
 *   1. Run ONE 3-ban + 6-pick Snake Draft for the entire `mapPool`.
 *   2. Play every map in `mapPool` with those exact fixed lineups, swapping Red/Blue on each map
 *      (when `swapSides` is true, 6 maps x 2 sides = 12 games per draft).
 */
export function runTournamentSeries(
  entryAFactory: TeamAgentFactory,
  entryBFactory: TeamAgentFactory,
  options: SeriesOptions = {}
): SeriesResult {
  const seed = (options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)) >>> 0;
  const mapPool = (
    options.mapPool && options.mapPool.length > 0 ? [...options.mapPool] : [...DEFAULT_TOURNAMENT_MAPS]
  ).map(normalizeArenaId);
  const arenaSize = options.arenaSize ?? DEFAULT_ARENA_SIZE;
  const swapSides = options.swapSides ?? true;
  const firstPickEntry: 0 | 1 =
    options.firstPickEntry !== undefined
      ? options.firstPickEntry
      : createSeededRng(deriveSeed(seed, 'first'))() < 0.5
        ? 0
        : 1;

  let draft: DraftRecord;
  let draftViolations: string[] = [];
  if (options.fixedDraft) {
    draft = structuredClone(options.fixedDraft);
  } else {
    const draftAgentA = entryAFactory();
    const draftAgentB = entryBFactory();
    const drafted = runTournamentDraft(draftAgentA, draftAgentB, {
      mapId: mapPool.length === 1 ? mapPool[0] : 'series',
      mapPool,
      arenaSize,
      seed,
      banCount: options.banCount,
      firstPickTeam: firstPickEntry,
    });
    draft = drafted.draft;
    draftViolations = drafted.violations;
  }

  const swappedDraft = swapDraftTeams(draft);
  const games: SeriesGameEntry[] = [];
  const wins: [number, number] = [0, 0];
  let draws = 0;

  for (const mapId of mapPool) {
    const mapSeed = deriveSeed(seed, `map:${mapId}`);
    const sides = swapSides ? [false, true] : [false];

    for (const swapped of sides) {
      const redEntry: 0 | 1 = swapped ? 1 : 0;
      const blueEntry: 0 | 1 = swapped ? 0 : 1;
      const redAgent = (swapped ? entryBFactory : entryAFactory)();
      const blueAgent = (swapped ? entryAFactory : entryBFactory)();

      const { summary, replay } = runTournamentMatch(redAgent, blueAgent, {
        mapId,
        mapPool,
        arenaSize,
        seed: mapSeed,
        maxSeconds: options.maxSeconds,
        fixedDraft: swapped ? swappedDraft : draft,
        recordReplay: options.recordReplay ?? false,
        recordDebugTraces: options.recordDebugTraces ?? false,
        configOverrides: options.configOverrides,
        maxConsecutiveFaults: options.maxConsecutiveFaults,
        tickTimeLimitMs: options.tickTimeLimitMs,
      });

      if (draftViolations.length > 0 && games.length === 0) {
        summary.violations.unshift(...draftViolations);
      }

      if (summary.winnerTeam === 0) {
        wins[redEntry]++;
      } else if (summary.winnerTeam === 1) {
        wins[blueEntry]++;
      } else {
        draws++;
      }

      games.push({
        mapId,
        swapped,
        redEntry,
        blueEntry,
        summary,
        replay,
      });
    }
  }

  return {
    seed,
    mapPool,
    firstPickEntry,
    draft,
    entryBreeds: [[...draft.teamBreeds[0]], [...draft.teamBreeds[1]]],
    games,
    wins,
    draws,
  };
}

/**
 * Plan A paired series:
 *   - Sub-series 1: Entry A picks first (new 3 bans) -> plays all 6 maps x Red/Blue swapped (12 games)
 *   - Sub-series 2: Entry B picks first (new 3 bans) -> plays all 6 maps x Red/Blue swapped (12 games)
 * Total: 24 games with complete symmetry across maps, Red/Blue sides, and first-pick advantage.
 */
export function runPairedTournamentSeries(
  entryAFactory: TeamAgentFactory,
  entryBFactory: TeamAgentFactory,
  options: Omit<SeriesOptions, 'firstPickEntry'> = {}
): PairedSeriesResult {
  const seed = (options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)) >>> 0;
  const s0 = runTournamentSeries(entryAFactory, entryBFactory, {
    ...options,
    seed: deriveSeed(seed, 'pair:0'),
    firstPickEntry: 0,
    fixedDraft: options.fixedDraft,
  });
  const s1 = runTournamentSeries(entryAFactory, entryBFactory, {
    ...options,
    seed: deriveSeed(seed, 'pair:1'),
    firstPickEntry: 1,
    // When fixedDraft is set, swap lineups between Entry A and Entry B in sub-series 2 for 100% comp symmetry!
    fixedDraft: options.fixedDraft ? swapDraftTeams(options.fixedDraft) : undefined,
  });

  return {
    seed,
    mapPool: [...s0.mapPool],
    series: [s0, s1],
    wins: [s0.wins[0] + s1.wins[0], s0.wins[1] + s1.wins[1]],
    draws: s0.draws + s1.draws,
    totalGames: s0.games.length + s1.games.length,
  };
}
