import type { CatBreed, PlayerControlFrame, PlayerId, PlayerState, TeamId } from '../types';
import { WELL_FED_FRAC, type GameEngine } from '../engine';
import { createReplayEngine, decodeControlFrame } from './replayCodec';
import type { MatchEndReason, MatchSummary, ReplayFile } from './types';

/** Ids of the teammates licking each cat, indexed by the downed cat's id (several may lick one cat). */
function reviversOf(engine: GameEngine): PlayerId[][] {
  return engine.players.map((target) => engine.players.filter((p) => p.reviveTargetId === target.id).map((p) => p.id));
}

const isWellFed = (p: PlayerState) => p.hp > 0 && p.energy >= p.maxEnergy * WELL_FED_FRAC;

/** Energy gained in one eating session that counts as a meal in timelines and team stats */
const MEAL_MIN_ENERGY = 5;

/** Normalized match record consumed by all aggregate analyzer queries. */
export interface AnalyzableMatch {
  gameIndex: number;
  summary: MatchSummary;
  replayFile: string | null;
}

export interface MatchFilter {
  team?: string;
  vs?: string;
  maps?: readonly string[];
  winner?: string;
  result?: 'win' | 'loss' | 'draw';
  reason?: MatchEndReason;
  side?: 'red' | 'blue';
  pick?: 'first' | 'second';
  breed?: CatBreed;
  enemyBreed?: CatBreed;
}

export interface GameListRow {
  gameIndex: number;
  matchId: string;
  mapId: string;
  seed: number;
  redId: string;
  blueId: string;
  redBreeds: CatBreed[];
  blueBreeds: CatBreed[];
  firstPickTeam: TeamId;
  winnerAgentId: string | null;
  winnerSide: 'RED' | 'BLUE' | 'DRAW';
  reason: MatchEndReason;
  durationSec: number;
  redAlive: number;
  blueAlive: number;
  redHpPct: number;
  blueHpPct: number;
  redDamage: number;
  blueDamage: number;
  redHeal: number;
  blueHeal: number;
  redRevives: number;
  blueRevives: number;
  redUlts: number;
  blueUlts: number;
  replayFile: string | null;
}

export interface SplitStats {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  avgDurationSec: number;
  avgHpPct: number;
  avgDamageDealt: number;
  avgDamageTaken: number;
  avgHealingDone: number;
  avgRevives: number;
  avgUlts: number;
  avgBoxes: number;
  avgTomes: number;
  koWins: number;
  timeoutWins: number;
  koLosses: number;
  timeoutLosses: number;
  avgDecisionMs: number;
  maxDecisionMs: number;
  totalFaults: number;
}

export interface StatsReport {
  focusTeam: string | null;
  totalMatches: number;
  overall: SplitStats;
  byMap: Record<string, SplitStats>;
  bySide: { red: SplitStats; blue: SplitStats };
  byPickOrder: { first: SplitStats; second: SplitStats };
  byOpponent: Record<string, SplitStats>;
  byTeam: Record<string, SplitStats>;
}

export interface BreedDraftMetrics {
  breed: CatBreed;
  unbannedOpportunities: number;
  picks: number;
  pickRatePct: number;
  firstPickCount: number;
  stepCounts: [number, number, number];
  wins: number;
  winPct: number;
  avgHpLeftPct: number;
}

export interface CompMetrics {
  comp: string;
  breeds: CatBreed[];
  picks: number;
  wins: number;
  winPct: number;
}

export interface BpAnalysisReport {
  focusTeam: string | null;
  totalMatches: number;
  whenBannedFilter: CatBreed | null;
  vsBreedFilter: CatBreed | null;
  breeds: BreedDraftMetrics[];
  byMapTopPicks: Record<string, { breed: CatBreed; picks: number; wins: number; winPct: number }[]>;
  topComps: CompMetrics[];
}

export type TimelineEventKind =
  | 'match_start'
  | 'ko'
  | 'revive_start'
  | 'revive_assist'
  | 'revive_interrupt'
  | 'revive_complete'
  | 'meal'
  | 'well_fed'
  | 'skill_cast'
  | 'tome_pickup'
  | 'box_break'
  | 'seesaw_launch'
  | 'can_open'
  | 'bath_soaked'
  | 'bath_fluff'
  | 'snow_chilled'
  | 'checkpoint'
  | 'match_end';

export interface TimelineEvent {
  t: number;
  tick: number;
  kind: TimelineEventKind;
  summary: string;
  data?: Record<string, unknown>;
}

export interface TimelineReport {
  matchId: string;
  mapId: string;
  mapName: string;
  seed: number;
  teams: ReplayFile['teams'];
  draft: ReplayFile['draft'];
  summary: MatchSummary;
  events: TimelineEvent[];
}

export interface InspectedCatSnapshot {
  id: PlayerId;
  team: TeamId;
  breed: CatBreed;
  alive: boolean;
  pos: { x: number; y: number };
  z: number;
  vel: { x: number; y: number };
  hp: number;
  maxHp: number;
  energy: number;
  springs: number;
  skillMeter: number;
  skillActive: string | null;
  buffs: string[];
  status: string[];
  holding: string | null;
  bath?: { wet: number; nearDryer: boolean; sliding: boolean };
  snow?: { onSnow: boolean; nearGrill: boolean; chilled: boolean; coldExposure: number; packing: boolean };
  input: {
    move: { x: number; y: number } | null;
    aim: { x: number; y: number } | null;
    buttons: string[];
  };
}

export interface InspectFrameSample {
  t: number;
  tick: number;
  cats: InspectedCatSnapshot[];
}

export interface InspectReport {
  matchId: string;
  mapId: string;
  mapName: string;
  fromSec: number;
  toSec: number;
  stepSec: number;
  teams: ReplayFile['teams'];
  samples: InspectFrameSample[];
}

export interface TeamBehaviorProfile {
  agentId: string;
  games: number;
  wins: number;
  winPct: number;
  avgDamageTakenTotal: number;
  avgDamageTakenEnv: {
    boundary: number;
    pee: number;
    cold: number;
    wet: number;
  };
  highGroundPct: number;
  canopyPct: number;
  avgMeleeSwingsPerGame: number;
  avgShotsFiredPerGame: number;
  avgDashesPerGame: number;
  avgJumpsPerGame: number;
  revivesAttempted: number;
  revivesCompleted: number;
  revivesInterrupted: number;
  /** Eating sessions worth at least 5 Energy */
  mealsPerGame: number;
  /** Share of alive time with the Well-Fed speed bonus */
  wellFedPct: number;
  avgSkillCastsPerGame: number;
  kitchenItemsPickedPerGame: number;
  cansOpenedPerGame: number;
  seesawLaunchesPerGame: number;
  bathroom: {
    games: number;
    avgWetness: number;
    refillTimePct: number;
    dryerTimePct: number;
    fluffsPerGame: number;
  };
  snowBackyard: {
    games: number;
    snowTimePct: number;
    chilledTimePct: number;
    grillTimePct: number;
    snowballsPackedPerGame: number;
  };
}

export interface ProfileReport {
  replaysAnalyzed: number;
  teams: TeamBehaviorProfile[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pct(num: number, den: number): number {
  return den > 0 ? round1((100 * num) / den) : 0;
}

function teamIdxOf(summary: MatchSummary, agentId: string): TeamId | null {
  if (summary.teams[0].agentId === agentId) return 0;
  if (summary.teams[1].agentId === agentId) return 1;
  return null;
}

export function filterMatches(
  matches: readonly AnalyzableMatch[],
  filter: MatchFilter
): AnalyzableMatch[] {
  return matches.filter((m) => {
    const s = m.summary;
    const redId = s.teams[0].agentId;
    const blueId = s.teams[1].agentId;

    if (filter.maps && filter.maps.length > 0 && !filter.maps.includes(s.mapId)) {
      return false;
    }

    if (filter.reason && s.reason !== filter.reason) {
      return false;
    }

    if (filter.winner) {
      if (filter.winner === 'draw') {
        if (s.winnerAgentId !== null) return false;
      } else if (s.winnerAgentId !== filter.winner) {
        return false;
      }
    }

    if (filter.team) {
      const idx = teamIdxOf(s, filter.team);
      if (idx === null) return false;
      const oppIdx: TeamId = idx === 0 ? 1 : 0;

      if (filter.vs && s.teams[oppIdx].agentId !== filter.vs) return false;
      if (filter.side === 'red' && idx !== 0) return false;
      if (filter.side === 'blue' && idx !== 1) return false;
      if (filter.pick === 'first' && s.draft.firstPickTeam !== idx) return false;
      if (filter.pick === 'second' && s.draft.firstPickTeam === idx) return false;

      if (filter.result) {
        const res =
          s.winnerTeam === null ? 'draw' : s.winnerTeam === idx ? 'win' : 'loss';
        if (res !== filter.result) return false;
      }

      if (filter.breed && !s.draft.teamBreeds[idx].includes(filter.breed)) return false;
      if (filter.enemyBreed && !s.draft.teamBreeds[oppIdx].includes(filter.enemyBreed)) {
        return false;
      }
    } else {
      if (filter.vs && redId !== filter.vs && blueId !== filter.vs) return false;
      if (
        filter.breed &&
        !s.draft.teamBreeds[0].includes(filter.breed) &&
        !s.draft.teamBreeds[1].includes(filter.breed)
      ) {
        return false;
      }
    }

    return true;
  });
}

export function listGames(
  matches: readonly AnalyzableMatch[],
  options: {
    sort?: 'game' | 'duration' | 'hp' | 'damage' | 'revives' | 'ults';
    desc?: boolean;
    limit?: number;
  } = {}
): GameListRow[] {
  const rows: GameListRow[] = matches.map((m) => {
    const s = m.summary;
    const t0 = s.teams[0];
    const t1 = s.teams[1];
    return {
      gameIndex: m.gameIndex,
      matchId: s.matchId,
      mapId: s.mapId,
      seed: s.seed,
      redId: t0.agentId,
      blueId: t1.agentId,
      redBreeds: [...s.draft.teamBreeds[0]],
      blueBreeds: [...s.draft.teamBreeds[1]],
      firstPickTeam: s.draft.firstPickTeam,
      winnerAgentId: s.winnerAgentId,
      winnerSide: s.winnerTeam === 0 ? 'RED' : s.winnerTeam === 1 ? 'BLUE' : 'DRAW',
      reason: s.reason,
      durationSec: s.durationSec,
      redAlive: t0.aliveCount,
      blueAlive: t1.aliveCount,
      redHpPct: Math.round(t0.remainingHpFraction * 100),
      blueHpPct: Math.round(t1.remainingHpFraction * 100),
      redDamage: Math.round(t0.totalDamageDealt),
      blueDamage: Math.round(t1.totalDamageDealt),
      redHeal: Math.round(t0.totalHealingDone),
      blueHeal: Math.round(t1.totalHealingDone),
      redRevives: t0.totalRevivesCompleted,
      blueRevives: t1.totalRevivesCompleted,
      redUlts: t0.totalSkillsCast,
      blueUlts: t1.totalSkillsCast,
      replayFile: m.replayFile,
    };
  });

  const dir = options.desc ? -1 : 1;
  const sortKey = options.sort ?? 'game';
  rows.sort((a, b) => {
    switch (sortKey) {
      case 'duration':
        return (a.durationSec - b.durationSec) * dir;
      case 'hp':
        return (Math.abs(a.redHpPct - a.blueHpPct) - Math.abs(b.redHpPct - b.blueHpPct)) * dir;
      case 'damage':
        return (a.redDamage + a.blueDamage - (b.redDamage + b.blueDamage)) * dir;
      case 'revives':
        return (a.redRevives + a.blueRevives - (b.redRevives + b.blueRevives)) * dir;
      case 'ults':
        return (a.redUlts + a.blueUlts - (b.redUlts + b.blueUlts)) * dir;
      default:
        return (a.gameIndex - b.gameIndex) * dir;
    }
  });

  return options.limit && options.limit > 0 ? rows.slice(0, options.limit) : rows;
}

interface MutableSplit {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  durationSum: number;
  hpSum: number;
  dmgDealtSum: number;
  dmgTakenSum: number;
  healSum: number;
  revSum: number;
  ultSum: number;
  boxSum: number;
  tomeSum: number;
  koWins: number;
  timeoutWins: number;
  koLosses: number;
  timeoutLosses: number;
  decMsSum: number;
  maxDecMs: number;
  faults: number;
}

function emptySplit(): MutableSplit {
  return {
    games: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    durationSum: 0,
    hpSum: 0,
    dmgDealtSum: 0,
    dmgTakenSum: 0,
    healSum: 0,
    revSum: 0,
    ultSum: 0,
    boxSum: 0,
    tomeSum: 0,
    koWins: 0,
    timeoutWins: 0,
    koLosses: 0,
    timeoutLosses: 0,
    decMsSum: 0,
    maxDecMs: 0,
    faults: 0,
  };
}

function addSplit(acc: MutableSplit, summary: MatchSummary, teamIdx: TeamId): void {
  const t = summary.teams[teamIdx];
  acc.games++;
  acc.durationSum += summary.durationSec;
  acc.hpSum += t.remainingHpFraction;
  acc.dmgDealtSum += t.totalDamageDealt;
  acc.dmgTakenSum += t.totalDamageTaken;
  acc.healSum += t.totalHealingDone;
  acc.revSum += t.totalRevivesCompleted;
  acc.ultSum += t.totalSkillsCast;
  acc.boxSum += t.totalBoxesBroken;
  acc.tomeSum += t.totalTomesPicked;
  acc.decMsSum += t.avgDecisionMs;
  if (t.maxDecisionMs > acc.maxDecMs) acc.maxDecMs = t.maxDecisionMs;
  acc.faults += t.faultCount;

  if (summary.winnerTeam === null) {
    acc.draws++;
  } else if (summary.winnerTeam === teamIdx) {
    acc.wins++;
    if (summary.reason === 'ko') acc.koWins++;
    else if (summary.reason === 'timeout') acc.timeoutWins++;
  } else {
    acc.losses++;
    if (summary.reason === 'ko') acc.koLosses++;
    else if (summary.reason === 'timeout') acc.timeoutLosses++;
  }
}

function finalizeSplit(acc: MutableSplit): SplitStats {
  const g = acc.games;
  return {
    games: g,
    wins: acc.wins,
    losses: acc.losses,
    draws: acc.draws,
    winPct: pct(acc.wins, g),
    avgDurationSec: g > 0 ? round1(acc.durationSum / g) : 0,
    avgHpPct: g > 0 ? round1((100 * acc.hpSum) / g) : 0,
    avgDamageDealt: g > 0 ? round1(acc.dmgDealtSum / g) : 0,
    avgDamageTaken: g > 0 ? round1(acc.dmgTakenSum / g) : 0,
    avgHealingDone: g > 0 ? round1(acc.healSum / g) : 0,
    avgRevives: g > 0 ? round2(acc.revSum / g) : 0,
    avgUlts: g > 0 ? round2(acc.ultSum / g) : 0,
    avgBoxes: g > 0 ? round2(acc.boxSum / g) : 0,
    avgTomes: g > 0 ? round2(acc.tomeSum / g) : 0,
    koWins: acc.koWins,
    timeoutWins: acc.timeoutWins,
    koLosses: acc.koLosses,
    timeoutLosses: acc.timeoutLosses,
    avgDecisionMs: g > 0 ? round2(acc.decMsSum / g) : 0,
    maxDecisionMs: round2(acc.maxDecMs),
    totalFaults: acc.faults,
  };
}

export function computeStats(
  matches: readonly AnalyzableMatch[],
  focusTeam?: string
): StatsReport {
  const overall = emptySplit();
  const byMap = new Map<string, MutableSplit>();
  const red = emptySplit();
  const blue = emptySplit();
  const first = emptySplit();
  const second = emptySplit();
  const byOpponent = new Map<string, MutableSplit>();
  const byTeam = new Map<string, MutableSplit>();

  const getOrInit = (map: Map<string, MutableSplit>, key: string): MutableSplit => {
    let cur = map.get(key);
    if (!cur) {
      cur = emptySplit();
      map.set(key, cur);
    }
    return cur;
  };

  for (const m of matches) {
    const s = m.summary;
    for (const tid of [0, 1] as const) {
      const aid = s.teams[tid].agentId;
      addSplit(getOrInit(byTeam, aid), s, tid);
    }

    if (focusTeam) {
      const tid = teamIdxOf(s, focusTeam);
      if (tid === null) continue;
      const oppId = s.teams[tid === 0 ? 1 : 0].agentId;
      addSplit(overall, s, tid);
      addSplit(getOrInit(byMap, s.mapId), s, tid);
      addSplit(tid === 0 ? red : blue, s, tid);
      addSplit(s.draft.firstPickTeam === tid ? first : second, s, tid);
      addSplit(getOrInit(byOpponent, oppId), s, tid);
    } else {
      // Aggregate from Red's perspective for side/pick fairness when no focusTeam is given
      addSplit(overall, s, 0);
      addSplit(getOrInit(byMap, s.mapId), s, 0);
      addSplit(red, s, 0);
      addSplit(blue, s, 1);
      addSplit(first, s, s.draft.firstPickTeam);
      addSplit(second, s, s.draft.firstPickTeam === 0 ? 1 : 0);
    }
  }

  return {
    focusTeam: focusTeam ?? null,
    totalMatches: matches.length,
    overall: finalizeSplit(overall),
    byMap: Object.fromEntries([...byMap.entries()].map(([k, v]) => [k, finalizeSplit(v)])),
    bySide: { red: finalizeSplit(red), blue: finalizeSplit(blue) },
    byPickOrder: { first: finalizeSplit(first), second: finalizeSplit(second) },
    byOpponent: Object.fromEntries([...byOpponent.entries()].map(([k, v]) => [k, finalizeSplit(v)])),
    byTeam: Object.fromEntries([...byTeam.entries()].map(([k, v]) => [k, finalizeSplit(v)])),
  };
}

export function computeBpAnalysis(
  matches: readonly AnalyzableMatch[],
  options: {
    team?: string;
    whenBanned?: CatBreed;
    vsBreed?: CatBreed;
  } = {}
): BpAnalysisReport {
  const breedMap = new Map<
    CatBreed,
    {
      unbanned: number;
      picks: number;
      firstPick: number;
      steps: [number, number, number];
      wins: number;
      hpSum: number;
    }
  >();
  const mapBreed = new Map<string, Map<CatBreed, { picks: number; wins: number }>>();
  const compMap = new Map<string, { breeds: CatBreed[]; picks: number; wins: number }>();

  const ensureBreed = (b: CatBreed) => {
    let cur = breedMap.get(b);
    if (!cur) {
      cur = { unbanned: 0, picks: 0, firstPick: 0, steps: [0, 0, 0], wins: 0, hpSum: 0 };
      breedMap.set(b, cur);
    }
    return cur;
  };

  let usedMatches = 0;

  for (const m of matches) {
    const s = m.summary;
    if (options.whenBanned && !s.draft.bannedBreeds.includes(options.whenBanned)) {
      continue;
    }

    const teamIndices: TeamId[] = options.team
      ? (() => {
          const idx = teamIdxOf(s, options.team);
          return idx === null ? [] : [idx];
        })()
      : [0, 1];

    if (teamIndices.length === 0) continue;

    let countedThisMatch = false;

    for (const tid of teamIndices) {
      const oppIdx: TeamId = tid === 0 ? 1 : 0;
      const teamSteps = s.draft.steps.filter((st) => st.team === tid);

      // If filtering by --vs-breed, only count picks made AFTER opponent already picked vsBreed
      let oppPickStep = -1;
      if (options.vsBreed) {
        const found = s.draft.steps.find(
          (st) => st.team === oppIdx && st.breed === options.vsBreed
        );
        if (!found) continue;
        oppPickStep = found.step;
      }

      countedThisMatch = true;
      const won = s.winnerTeam === tid;

      // Count unbanned opportunities for all breeds available to this team
      const bannedSet = new Set(s.draft.bannedBreeds);
      const pickedBefore = new Set<CatBreed>();
      for (const st of s.draft.steps) {
        if (st.team !== tid) pickedBefore.add(st.breed);
      }

      // A breed was unbanned in this game if not in bannedBreeds
      const allKnownBreeds: CatBreed[] = [
        'milky',
        'maki',
        'maodie',
        'hana',
        'mocha',
        'coco',
        'pico',
        'didi',
        'yolo',
        'momo',
      ];
      for (const b of allKnownBreeds) {
        if (!bannedSet.has(b)) {
          ensureBreed(b).unbanned++;
        }
      }

      teamSteps.forEach((st, localOrder) => {
        if (options.vsBreed && st.step <= oppPickStep) return;
        const bm = ensureBreed(st.breed);
        bm.picks++;
        if (st.step === 0) bm.firstPick++;
        if (localOrder >= 0 && localOrder < 3) bm.steps[localOrder]++;
        if (won) bm.wins++;
        const catStat = s.cats.find((c) => c.team === tid && c.breed === st.breed);
        if (catStat && catStat.maxHp > 0) {
          bm.hpSum += Math.max(0, catStat.finalHp) / catStat.maxHp;
        }

        let perMap = mapBreed.get(s.mapId);
        if (!perMap) {
          perMap = new Map();
          mapBreed.set(s.mapId, perMap);
        }
        const mb = perMap.get(st.breed) ?? { picks: 0, wins: 0 };
        mb.picks++;
        if (won) mb.wins++;
        perMap.set(st.breed, mb);
      });

      const sortedBreeds = [...s.draft.teamBreeds[tid]].sort();
      const compKey = sortedBreeds.join(' + ');
      const cm = compMap.get(compKey) ?? { breeds: sortedBreeds, picks: 0, wins: 0 };
      cm.picks++;
      if (won) cm.wins++;
      compMap.set(compKey, cm);
    }

    if (countedThisMatch) usedMatches++;
  }

  const breeds: BreedDraftMetrics[] = [...breedMap.entries()]
    .map(([breed, b]) => ({
      breed,
      unbannedOpportunities: b.unbanned,
      picks: b.picks,
      pickRatePct: pct(b.picks, b.unbanned),
      firstPickCount: b.firstPick,
      stepCounts: b.steps,
      wins: b.wins,
      winPct: pct(b.wins, b.picks),
      avgHpLeftPct: b.picks > 0 ? round1((100 * b.hpSum) / b.picks) : 0,
    }))
    .sort((a, b) => b.picks - a.picks || b.winPct - a.winPct);

  const byMapTopPicks: BpAnalysisReport['byMapTopPicks'] = {};
  for (const [mapId, m] of mapBreed.entries()) {
    byMapTopPicks[mapId] = [...m.entries()]
      .map(([breed, st]) => ({
        breed,
        picks: st.picks,
        wins: st.wins,
        winPct: pct(st.wins, st.picks),
      }))
      .sort((a, b) => b.picks - a.picks || b.winPct - a.winPct);
  }

  const topComps: CompMetrics[] = [...compMap.values()]
    .map((c) => ({
      comp: c.breeds.join(' + '),
      breeds: c.breeds,
      picks: c.picks,
      wins: c.wins,
      winPct: pct(c.wins, c.picks),
    }))
    .sort((a, b) => b.picks - a.picks || b.winPct - a.winPct)
    .slice(0, 12);

  return {
    focusTeam: options.team ?? null,
    totalMatches: usedMatches,
    whenBannedFilter: options.whenBanned ?? null,
    vsBreedFilter: options.vsBreed ?? null,
    breeds,
    byMapTopPicks,
    topComps,
  };
}

function catLabel(p: PlayerState): string {
  const side = p.team === 0 ? 'R' : 'B';
  return `${side}#${p.id}:${p.breed}`;
}

function formatInputButtons(f: PlayerControlFrame): string[] {
  const out: string[] = [];
  if (f.meleePressed) out.push('melee');
  if (f.meleeHeld) out.push('meleeHold');
  if (f.dartPressed) out.push('spring');
  if (f.dartHeld) out.push('springHold');
  if (f.dashPressed) out.push('dash');
  if (f.jumpPressed) out.push('jump');
  if (f.jumpHeld) out.push('jumpHold');
  return out;
}

/**
 * Deterministically re-simulates a ReplayFile and extracts a readable tactical event timeline.
 */
export function extractReplayTimeline(
  replay: ReplayFile,
  options: { checkpointIntervalSec?: number } = {}
): TimelineReport {
  const engine = createReplayEngine(replay);
  const checkpointSec = options.checkpointIntervalSec ?? 15;
  const checkpointTicks = checkpointSec > 0 ? Math.max(1, Math.round(checkpointSec / replay.dt)) : 0;

  const events: TimelineEvent[] = [];

  const feederInfo = engine.feeder
    ? `feeder@(${Math.round(engine.feeder.pos.x)},${Math.round(engine.feeder.pos.y)})`
    : 'no-feeder';
  events.push({
    t: 0,
    tick: 0,
    kind: 'match_start',
    summary: `START ${replay.mapName} (${replay.mapId}) | RED=${replay.teams[0].id} [${replay.teams[0].breeds.join(',')}] vs BLUE=${replay.teams[1].id} [${replay.teams[1].breeds.join(',')}] | banned=[${replay.draft.bannedBreeds.join(',')}] | ${feederInfo}`,
    data: {
      feederPos: engine.feeder ? { ...engine.feeder.pos } : null,
      bannedBreeds: replay.draft.bannedBreeds,
    },
  });

  const prevAlive = engine.players.map((p) => p.hp > 0);
  const prevSkill = engine.players.map((p) => p.skillActive);
  let prevRevivers = reviversOf(engine);
  const prevReviveProgress = engine.players.map((p) => p.reviveProgress);
  const prevReviveComplete = engine.players.map((p) => p.reviveCompleteCount);
  const prevWellFed = engine.players.map(isWellFed);
  const mealStartEnergy = engine.players.map((p): number | null => (p.isEating ? p.energy : null));
  const prevBoundaryDmg = engine.players.map((p) => p.boundaryDamageTotal);
  const prevPeeDmg = engine.players.map((p) => p.peeDamageTotal);
  const prevWet = engine.players.map((p) => p.bath?.wet ?? 0);
  const prevFluff = engine.players.map((p) => p.bath?.fluff ?? 0);
  const prevChilled = engine.players.map((p) => p.snowBackyard?.chilled ?? false);
  const prevSeesawSlamAge = engine.seesaws.map((s) => s.lastSlamAge);
  const prevCanOpened = new Set<number>();

  const seenBuffs = new Set<number>();
  const seenProps = new Set<number>();

  for (let tick = 0; tick < replay.frames.length; tick++) {
    const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
    engine.step(replay.dt, frames);
    const t = round2((tick + 1) * replay.dt);
    const revivers = reviversOf(engine);
    const names = (ids: PlayerId[]) => ids.map((id) => catLabel(engine.players[id])).join(' + ');

    // Per-cat transitions
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      const alive = p.hp > 0;

      // KO event
      if (prevAlive[i] && !alive) {
        let cause = 'combat';
        if (p.boundaryDamageTotal > prevBoundaryDmg[i] + 0.01) cause = 'boundary';
        else if (p.snowBackyard?.chilled && p.snowBackyard.coldExposure >= 1) cause = 'snow-cold';
        else if (p.bath && p.bath.wet > 0 && p.hurtFlashTimer <= 0) cause = 'bath-wet';
        else if (p.peeDamageTotal > prevPeeDmg[i] + 0.01) cause = 'pee';

        const rAlive = engine.players.filter((x) => x.team === 0 && x.hp > 0).length;
        const bAlive = engine.players.filter((x) => x.team === 1 && x.hp > 0).length;
        events.push({
          t,
          tick: tick + 1,
          kind: 'ko',
          summary: `KO ${catLabel(p)} (${cause}) at (${Math.round(p.pos.x)},${Math.round(p.pos.y)},z=${Math.round(p.z)}) -> alive R:${rAlive} B:${bAlive}`,
          data: { playerId: p.id, team: p.team, breed: p.breed, cause, redAlive: rAlive, blueAlive: bAlive },
        });
      }

      // Skill cast
      if (p.skillActive !== null && prevSkill[i] === null) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'skill_cast',
          summary: `ULT ${catLabel(p)} cast ${p.skillActive} at (${Math.round(p.pos.x)},${Math.round(p.pos.y)},z=${Math.round(p.z)})`,
          data: { playerId: p.id, breed: p.breed, skill: p.skillActive },
        });
      }

      // Revive lifecycle, followed per downed cat since several teammates can lick the same cat
      const lickers = revivers[i];
      const prevLickers = prevRevivers[i];
      if (p.reviveCompleteCount > prevReviveComplete[i]) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'revive_complete',
          summary: `REVIVE DONE ${prevLickers.length ? names(prevLickers) : 'teammate'} revived ${catLabel(p)}`,
          data: { reviverId: prevLickers[0] ?? null, reviverIds: prevLickers, targetId: p.id },
        });
      } else if (!alive && prevLickers.length === 0 && lickers.length > 0) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'revive_start',
          summary: `REVIVE START ${names(lickers)} -> ${catLabel(p)}`,
          data: { reviverId: lickers[0], reviverIds: lickers, targetId: p.id },
        });
      } else if (!alive && prevLickers.length > 0 && lickers.length === 0) {
        const prog = Math.max(p.reviveProgress, prevReviveProgress[i] ?? 0);
        events.push({
          t,
          tick: tick + 1,
          kind: 'revive_interrupt',
          summary: `REVIVE INTERRUPTED ${names(prevLickers)} on ${catLabel(p)} (progress ${Math.round(prog * 100)}%)`,
          data: { reviverId: prevLickers[0], reviverIds: prevLickers, targetId: p.id, progress: round2(prog) },
        });
      } else if (!alive && prevLickers.length > 0) {
        const joined = lickers.filter((id) => !prevLickers.includes(id));
        if (joined.length > 0) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'revive_assist',
            summary: `REVIVE ASSIST ${names(joined)} joins on ${catLabel(p)} (progress ${Math.round(p.reviveProgress * 100)}%)`,
            data: { reviverId: joined[0], reviverIds: lickers, targetId: p.id, progress: round2(p.reviveProgress) },
          });
        }
      }

      // Meals and the Well-Fed speed bonus
      if (p.isEating && mealStartEnergy[i] === null) mealStartEnergy[i] = p.energy;
      if (!p.isEating && mealStartEnergy[i] !== null) {
        const gain = p.energy - mealStartEnergy[i]!;
        if (gain >= MEAL_MIN_ENERGY) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'meal',
            summary: `MEAL ${catLabel(p)} ate +${Math.round(gain)} Energy (now ${Math.round((p.energy / p.maxEnergy) * 100)}%)`,
            data: { playerId: p.id, energyGained: round2(gain), energyPct: round2(p.energy / p.maxEnergy) },
          });
        }
        mealStartEnergy[i] = null;
      }
      const wellFed = isWellFed(p);
      if (wellFed && !prevWellFed[i] && prevAlive[i]) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'well_fed',
          summary: `WELL FED ${catLabel(p)} reached ${Math.round(WELL_FED_FRAC * 100)}% Energy (speed bonus)`,
          data: { playerId: p.id },
        });
      }
      prevWellFed[i] = wellFed;

      // Bathroom wetness milestones
      if (p.bath) {
        if (p.bath.wet >= 3 && prevWet[i] < 3) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'bath_soaked',
            summary: `SOAKED ${catLabel(p)} hit 3/3 wetness`,
            data: { playerId: p.id, wet: p.bath.wet },
          });
        }
        if (p.bath.fluff > 0.4 && prevFluff[i] <= 0.1) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'bath_fluff',
            summary: `DRYER FLUFF ${catLabel(p)} dried off completely`,
            data: { playerId: p.id },
          });
        }
        prevWet[i] = p.bath.wet;
        prevFluff[i] = p.bath.fluff;
      }

      // Snow chill entry
      if (p.snowBackyard) {
        if (p.snowBackyard.chilled && !prevChilled[i]) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'snow_chilled',
            summary: `CHILLED ${catLabel(p)} started taking snow cold damage (HP ${Math.round(p.hp)}/${p.maxHp})`,
            data: { playerId: p.id, hp: round1(p.hp) },
          });
        }
        prevChilled[i] = p.snowBackyard.chilled;
      }

      prevAlive[i] = alive;
      prevSkill[i] = p.skillActive;
      prevReviveProgress[i] = p.reviveProgress;
      prevReviveComplete[i] = p.reviveCompleteCount;
      prevBoundaryDmg[i] = p.boundaryDamageTotal;
      prevPeeDmg[i] = p.peeDamageTotal;
    }

    prevRevivers = revivers;

    // Tome pickups
    for (const ev of engine.buffPickupEvents) {
      if (seenBuffs.has(ev.id)) continue;
      seenBuffs.add(ev.id);
      const p = engine.players[ev.playerId];
      if (p) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'tome_pickup',
          summary: `BUFF ${catLabel(p)} picked up ${ev.buff}`,
          data: { playerId: ev.playerId, buff: ev.buff },
        });
      }
    }

    // Box / prop breaks
    for (const ev of engine.propBreakEvents) {
      if (seenProps.has(ev.id)) continue;
      seenProps.add(ev.id);
      const p = ev.playerId !== undefined ? engine.players[ev.playerId] : null;
      const outcome = ev.grantedBuff ? `-> ${ev.grantedBuff}` : ev.droppedTome ? '-> tome' : '-> empty';
      events.push({
        t,
        tick: tick + 1,
        kind: 'box_break',
        summary: `BREAK ${p ? catLabel(p) : 'env'} broke ${ev.kind} ${outcome}`,
        data: { playerId: ev.playerId ?? null, kind: ev.kind, grantedBuff: ev.grantedBuff },
      });
    }

    // Treehouse seesaw high launches
    for (let sIdx = 0; sIdx < engine.seesaws.length; sIdx++) {
      const sw = engine.seesaws[sIdx];
      if (sw.lastSlamKind === 'high' && sw.lastSlamAge < prevSeesawSlamAge[sIdx]) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'seesaw_launch',
          summary: `SEESAW HIGH LAUNCH on ${sw.id}`,
          data: { seesawId: sw.id },
        });
      }
      prevSeesawSlamAge[sIdx] = sw.lastSlamAge;
    }

    // Cat Cans opened
    for (let kiIdx = 0; kiIdx < engine.kitchenItems.length; kiIdx++) {
      const ki = engine.kitchenItems[kiIdx];
      if (ki.kind === 'can' && ki.state === 'opened' && !prevCanOpened.has(kiIdx)) {
        prevCanOpened.add(kiIdx);
        events.push({
          t,
          tick: tick + 1,
          kind: 'can_open',
          summary: `CAN OPENED at (${Math.round(ki.pos.x)},${Math.round(ki.pos.y)},z=${Math.round(ki.z)})`,
          data: { pos: { x: Math.round(ki.pos.x), y: Math.round(ki.pos.y) }, z: Math.round(ki.z) },
        });
      } else if (ki.state !== 'opened') {
        prevCanOpened.delete(kiIdx);
      }
    }

    // Periodic checkpoint
    if (checkpointTicks > 0 && (tick + 1) % checkpointTicks === 0 && tick + 1 < replay.frames.length) {
      const parts = engine.players.map((p) => {
        if (p.hp <= 0) return `${catLabel(p)}=KO`;
        const hpP = Math.round((100 * p.hp) / Math.max(1, p.maxHp));
        return `${catLabel(p)}=${hpP}%hp/z${Math.round(p.z)}/s${p.springs}/u${Math.round(p.skillMeter)}`;
      });
      events.push({
        t,
        tick: tick + 1,
        kind: 'checkpoint',
        summary: `STATUS ${parts.join(' | ')}`,
      });
    }
  }

  const s = replay.summary;
  const winStr =
    s.winnerTeam === null
      ? 'DRAW'
      : `${s.winnerTeam === 0 ? 'RED' : 'BLUE'}(${s.winnerAgentId})`;
  events.push({
    t: s.durationSec,
    tick: replay.frames.length,
    kind: 'match_end',
    summary: `END ${winStr} via ${s.reason} in ${s.durationSec}s | RED ${s.teams[0].aliveCount}/3 (${Math.round(s.teams[0].remainingHpFraction * 100)}% HP, ${Math.round(s.teams[0].totalDamageDealt)} dmg) vs BLUE ${s.teams[1].aliveCount}/3 (${Math.round(s.teams[1].remainingHpFraction * 100)}% HP, ${Math.round(s.teams[1].totalDamageDealt)} dmg)`,
  });

  return {
    matchId: replay.matchId,
    mapId: replay.mapId,
    mapName: replay.mapName,
    seed: replay.seed,
    teams: replay.teams,
    draft: replay.draft,
    summary: replay.summary,
    events,
  };
}

/**
 * Re-simulates a ReplayFile and samples detailed per-cat state snapshots within `[fromSec, toSec]`.
 */
export function inspectReplayWindow(
  replay: ReplayFile,
  options: {
    fromSec?: number;
    toSec?: number;
    stepSec?: number;
    catIds?: readonly number[];
  } = {}
): InspectReport {
  const totalSec = replay.frames.length * replay.dt;
  const fromSec = Math.max(0, options.fromSec ?? 0);
  const toSec = Math.min(totalSec, options.toSec ?? Math.min(totalSec, fromSec + 10));
  const stepSec = Math.max(replay.dt, options.stepSec ?? 0.5);

  const fromTick = Math.max(0, Math.floor(fromSec / replay.dt));
  const toTick = Math.min(replay.frames.length, Math.ceil(toSec / replay.dt));
  const stepTicks = Math.max(1, Math.round(stepSec / replay.dt));
  const catFilter = options.catIds && options.catIds.length > 0 ? new Set(options.catIds) : null;

  const engine = createReplayEngine(replay);
  const samples: InspectFrameSample[] = [];

  for (let tick = 0; tick < toTick; tick++) {
    const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
    engine.step(replay.dt, frames);

    const curTick = tick + 1;
    if (curTick < fromTick) continue;
    if ((curTick - fromTick) % stepTicks !== 0 && curTick !== toTick) continue;

    const cats: InspectedCatSnapshot[] = [];
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      if (catFilter && !catFilter.has(p.id)) continue;

      const buffs: string[] = [];
      if (p.zoomiesTimer > 0) buffs.push(`zoomies(${round1(p.zoomiesTimer)}s)`);
      if (p.shieldTimer > 0) buffs.push(`shield(${round1(p.shieldTimer)}s)`);
      if (p.healPackRemaining > 0) buffs.push(`healPack(${Math.round(p.healPackRemaining)}hp)`);
      if (p.megaShotCharges > 0) buffs.push(`mega(${p.megaShotCharges})`);

      const status: string[] = [];
      if (p.isEating) status.push(p.eatingCan ? 'eatingCan' : 'eating');
      if (p.isHealing) status.push(p.healTargetId !== null ? `healAlly#${p.healTargetId}` : 'selfHeal');
      if (p.reviveTargetId !== null) status.push(`reviving#${p.reviveTargetId}`);
      if (p.revivedById !== null) status.push(`beingRevived(${Math.round(p.reviveProgress * 100)}%)`);
      if (p.reversedTimer > 0) status.push(`reversed(${round1(p.reversedTimer)}s)`);
      if (p.laserHookedBy !== null) status.push(`laserHooked`);
      if (p.bunnyGrabbedBy !== null) status.push(`bunnyGrabbed`);
      if (p.hitstunTimer > 0) status.push('hitstun');
      if (p.tunnelState) status.push(`tunnel(${p.tunnelState.tunnelId})`);
      if (p.treehouse?.climb) status.push(`ladder(${Math.round(p.treehouse.climb.progress * 100)}%)`);

      const f = frames[i];
      cats.push({
        id: p.id,
        team: (p.team ?? 0) as TeamId,
        breed: p.breed,
        alive: p.hp > 0,
        pos: { x: Math.round(p.pos.x), y: Math.round(p.pos.y) },
        z: Math.round(p.z),
        vel: { x: Math.round(p.vel.x), y: Math.round(p.vel.y) },
        hp: round1(Math.max(0, p.hp)),
        maxHp: p.maxHp,
        energy: round1(p.energy),
        springs: p.springs,
        skillMeter: round1(p.skillMeter),
        skillActive: p.skillActive,
        buffs,
        status,
        holding: p.kitchenItem ? p.kitchenItem.kind : null,
        bath: p.bath
          ? { wet: p.bath.wet, nearDryer: p.bath.nearDryer, sliding: p.bath.sliding }
          : undefined,
        snow: p.snowBackyard
          ? {
              onSnow: p.snowBackyard.onSnow,
              nearGrill: p.snowBackyard.nearGrill,
              chilled: p.snowBackyard.chilled,
              coldExposure: round2(p.snowBackyard.coldExposure),
              packing: p.snowBackyard.packing,
            }
          : undefined,
        input: {
          move: f.directMoveVector
            ? { x: round2(f.directMoveVector.x), y: round2(f.directMoveVector.y) }
            : null,
          aim: f.aimVector ? { x: round2(f.aimVector.x), y: round2(f.aimVector.y) } : null,
          buttons: formatInputButtons(f),
        },
      });
    }

    samples.push({ t: round2(curTick * replay.dt), tick: curTick, cats });
  }

  return {
    matchId: replay.matchId,
    mapId: replay.mapId,
    mapName: replay.mapName,
    fromSec: round2(fromSec),
    toSec: round2(toSec),
    stepSec: round2(stepSec),
    teams: replay.teams,
    samples,
  };
}

/**
 * Re-simulates a batch of ReplayFiles to extract deeper behavioral telemetry per team.
 */
export function profileReplays(
  replays: readonly ReplayFile[],
  focusTeam?: string
): ProfileReport {
  interface Acc {
    games: number;
    wins: number;
    dmgTotal: number;
    dmgBoundary: number;
    dmgPee: number;
    dmgCold: number;
    dmgWet: number;
    aliveTicks: number;
    highTicks: number;
    canopyTicks: number;
    meleeSwings: number;
    shotsFired: number;
    dashes: number;
    jumps: number;
    revAttempt: number;
    revDone: number;
    revInt: number;
    meals: number;
    wellFedTicks: number;
    ults: number;
    kitchenPicks: number;
    cansOpened: number;
    seesawLaunches: number;
    bathGames: number;
    bathAliveTicks: number;
    bathWetSum: number;
    bathRefillTicks: number;
    bathDryerTicks: number;
    bathFluffs: number;
    snowGames: number;
    snowAliveTicks: number;
    snowOnTicks: number;
    snowChilledTicks: number;
    snowGrillTicks: number;
    snowPacked: number;
  }

  const accByTeam = new Map<string, Acc>();
  const getAcc = (id: string): Acc => {
    let a = accByTeam.get(id);
    if (!a) {
      a = {
        games: 0,
        wins: 0,
        dmgTotal: 0,
        dmgBoundary: 0,
        dmgPee: 0,
        dmgCold: 0,
        dmgWet: 0,
        aliveTicks: 0,
        highTicks: 0,
        canopyTicks: 0,
        meleeSwings: 0,
        shotsFired: 0,
        dashes: 0,
        jumps: 0,
        revAttempt: 0,
        revDone: 0,
        revInt: 0,
        meals: 0,
        wellFedTicks: 0,
        ults: 0,
        kitchenPicks: 0,
        cansOpened: 0,
        seesawLaunches: 0,
        bathGames: 0,
        bathAliveTicks: 0,
        bathWetSum: 0,
        bathRefillTicks: 0,
        bathDryerTicks: 0,
        bathFluffs: 0,
        snowGames: 0,
        snowAliveTicks: 0,
        snowOnTicks: 0,
        snowChilledTicks: 0,
        snowGrillTicks: 0,
        snowPacked: 0,
      };
      accByTeam.set(id, a);
    }
    return a;
  };

  for (const replay of replays) {
    const engine = createReplayEngine(replay);
    const teamIds: [string, string] = [replay.teams[0].id, replay.teams[1].id];

    for (const tid of [0, 1] as const) {
      const id = teamIds[tid];
      if (focusTeam && id !== focusTeam) continue;
      const acc = getAcc(id);
      acc.games++;
      if (replay.summary.winnerTeam === tid) acc.wins++;
      acc.dmgTotal += replay.summary.teams[tid].totalDamageTaken;
      acc.ults += replay.summary.teams[tid].totalSkillsCast;
      if (engine.arena.bath) acc.bathGames++;
      if (engine.arena.snowBackyard) acc.snowGames++;
    }

    const prevMeleePhase = engine.players.map((p) => p.meleePhase);
    const prevDash = engine.players.map((p) => p.dashTimer);
    const prevJump = engine.players.map((p) => p.jumpPhase);
    const prevSprings = engine.players.map((p) => p.springs);
    const prevMega = engine.players.map((p) => p.megaShotCharges);
    let prevRevivers = reviversOf(engine);
    const prevRevDone = engine.players.map((p) => p.reviveCompleteCount);
    const mealStart = engine.players.map((p): number | null => (p.isEating ? p.energy : null));
    const prevHeld = engine.players.map((p) => p.kitchenItem !== null);
    const prevFluff = engine.players.map((p) => p.bath?.fluff ?? 0);
    const prevPackProgress = engine.players.map((p) => p.snowBackyard?.packProgress ?? 0);
    const prevSeesawSlamAge = engine.seesaws.map((s) => s.lastSlamAge);
    const openedCans = new Set<number>();

    const bathWetRates = [0, 0.003, 0.006, 0.012];

    for (let tick = 0; tick < replay.frames.length; tick++) {
      const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
      engine.step(replay.dt, frames);
      const revivers = reviversOf(engine);

      for (let i = 0; i < engine.players.length; i++) {
        const p = engine.players[i];
        const tid = (p.team ?? 0) as TeamId;
        const id = teamIds[tid];
        if (focusTeam && id !== focusTeam) continue;
        const acc = getAcc(id);

        // Revives are counted per downed cat: extra teammates joining a lick are not new attempts
        if (p.reviveCompleteCount > prevRevDone[i]) acc.revDone++;
        else if (p.hp <= 0 && prevRevivers[i].length === 0 && revivers[i].length > 0) acc.revAttempt++;
        else if (p.hp <= 0 && prevRevivers[i].length > 0 && revivers[i].length === 0) acc.revInt++;

        if (p.isEating && mealStart[i] === null) mealStart[i] = p.energy;
        if (!p.isEating && mealStart[i] !== null) {
          if (p.energy - mealStart[i]! >= MEAL_MIN_ENERGY) acc.meals++;
          mealStart[i] = null;
        }

        if (p.hp > 0) {
          if (isWellFed(p)) acc.wellFedTicks++;
          acc.aliveTicks++;
          if (p.z >= 35) acc.highTicks++;
          if (p.z >= 140) acc.canopyTicks++;

          if (p.meleePhase === 'windup' && prevMeleePhase[i] !== 'windup') acc.meleeSwings++;
          if (p.dashTimer > 0 && prevDash[i] <= 0) acc.dashes++;
          if (p.jumpPhase === 'airborne' && prevJump[i] !== 'airborne') acc.jumps++;
          if (p.springs < prevSprings[i] || p.megaShotCharges < prevMega[i]) acc.shotsFired++;
          if (p.kitchenItem !== null && !prevHeld[i]) acc.kitchenPicks++;

          if (p.bath) {
            acc.bathAliveTicks++;
            acc.bathWetSum += p.bath.wet;
            if (p.bath.refill > 0) acc.bathRefillTicks++;
            if (p.bath.nearDryer) acc.bathDryerTicks++;
            if (p.bath.fluff > 0.4 && prevFluff[i] <= 0.1) acc.bathFluffs++;
            const rate = bathWetRates[Math.min(3, Math.max(0, p.bath.wet))] ?? 0;
            acc.dmgWet += p.maxHp * rate * replay.dt;
          }

          if (p.snowBackyard) {
            acc.snowAliveTicks++;
            if (p.snowBackyard.onSnow) acc.snowOnTicks++;
            if (p.snowBackyard.nearGrill) acc.snowGrillTicks++;
            if (p.snowBackyard.chilled) {
              acc.snowChilledTicks++;
              acc.dmgCold += p.maxHp * 0.025 * replay.dt;
            }
            if (p.springs > prevSprings[i] && prevPackProgress[i] > 0.5) {
              acc.snowPacked++;
            }
          }
        }

        prevMeleePhase[i] = p.meleePhase;
        prevDash[i] = p.dashTimer;
        prevJump[i] = p.jumpPhase;
        prevSprings[i] = p.springs;
        prevMega[i] = p.megaShotCharges;
        prevRevDone[i] = p.reviveCompleteCount;
        prevHeld[i] = p.kitchenItem !== null;
        prevFluff[i] = p.bath?.fluff ?? 0;
        prevPackProgress[i] = p.snowBackyard?.packProgress ?? 0;
      }

      prevRevivers = revivers;

      // Attribute seesaw high launches to nearest slammer's team
      for (let sIdx = 0; sIdx < engine.seesaws.length; sIdx++) {
        const sw = engine.seesaws[sIdx];
        if (sw.lastSlamKind === 'high' && sw.lastSlamAge < prevSeesawSlamAge[sIdx]) {
          let bestP: PlayerState | null = null;
          let bestD = Infinity;
          for (const p of engine.players) {
            const d = Math.hypot(p.pos.x - sw.hammerPos.x, p.pos.y - sw.hammerPos.y);
            if (d < bestD) {
              bestD = d;
              bestP = p;
            }
          }
          if (bestP) {
            const id = teamIds[(bestP.team ?? 0) as TeamId];
            if (!focusTeam || id === focusTeam) getAcc(id).seesawLaunches++;
          }
        }
        prevSeesawSlamAge[sIdx] = sw.lastSlamAge;
      }

      // Track opened cans attributed to opener (nearest alive cat)
      for (let kIdx = 0; kIdx < engine.kitchenItems.length; kIdx++) {
        const ki = engine.kitchenItems[kIdx];
        if (ki.kind === 'can' && ki.state === 'opened' && !openedCans.has(kIdx)) {
          openedCans.add(kIdx);
          const owner = ki.owner !== null ? engine.players[ki.owner] : null;
          if (owner) {
            const id = teamIds[(owner.team ?? 0) as TeamId];
            if (!focusTeam || id === focusTeam) getAcc(id).cansOpened++;
          }
        } else if (ki.state !== 'opened') {
          openedCans.delete(kIdx);
        }
      }
    }

    // End-of-game cumulative boundary & pee totals
    for (const p of engine.players) {
      const id = teamIds[(p.team ?? 0) as TeamId];
      if (focusTeam && id !== focusTeam) continue;
      const acc = getAcc(id);
      acc.dmgBoundary += p.boundaryDamageTotal;
      acc.dmgPee += p.peeDamageTotal;
    }
  }

  const teams: TeamBehaviorProfile[] = [...accByTeam.entries()]
    .map(([agentId, a]) => {
      const g = Math.max(1, a.games);
      const bg = Math.max(1, a.bathGames);
      const sg = Math.max(1, a.snowGames);
      return {
        agentId,
        games: a.games,
        wins: a.wins,
        winPct: pct(a.wins, a.games),
        avgDamageTakenTotal: round1(a.dmgTotal / g),
        avgDamageTakenEnv: {
          boundary: round1(a.dmgBoundary / g),
          pee: round1(a.dmgPee / g),
          cold: round1(a.dmgCold / g),
          wet: round1(a.dmgWet / g),
        },
        highGroundPct: pct(a.highTicks, a.aliveTicks),
        canopyPct: pct(a.canopyTicks, a.aliveTicks),
        avgMeleeSwingsPerGame: round1(a.meleeSwings / g),
        avgShotsFiredPerGame: round1(a.shotsFired / g),
        avgDashesPerGame: round1(a.dashes / g),
        avgJumpsPerGame: round1(a.jumps / g),
        revivesAttempted: a.revAttempt,
        revivesCompleted: a.revDone,
        revivesInterrupted: a.revInt,
        mealsPerGame: round2(a.meals / g),
        wellFedPct: pct(a.wellFedTicks, a.aliveTicks),
        avgSkillCastsPerGame: round2(a.ults / g),
        kitchenItemsPickedPerGame: round2(a.kitchenPicks / g),
        cansOpenedPerGame: round2(a.cansOpened / g),
        seesawLaunchesPerGame: round2(a.seesawLaunches / g),
        bathroom: {
          games: a.bathGames,
          avgWetness: a.bathAliveTicks > 0 ? round2(a.bathWetSum / a.bathAliveTicks) : 0,
          refillTimePct: pct(a.bathRefillTicks, a.bathAliveTicks),
          dryerTimePct: pct(a.bathDryerTicks, a.bathAliveTicks),
          fluffsPerGame: a.bathGames > 0 ? round2(a.bathFluffs / bg) : 0,
        },
        snowBackyard: {
          games: a.snowGames,
          snowTimePct: pct(a.snowOnTicks, a.snowAliveTicks),
          chilledTimePct: pct(a.snowChilledTicks, a.snowAliveTicks),
          grillTimePct: pct(a.snowGrillTicks, a.snowAliveTicks),
          snowballsPackedPerGame: a.snowGames > 0 ? round2(a.snowPacked / sg) : 0,
        },
      };
    })
    .sort((a, b) => b.winPct - a.winPct || b.games - a.games);

  return { replaysAnalyzed: replays.length, teams };
}
