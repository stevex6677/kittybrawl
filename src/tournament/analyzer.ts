import type { CatBreed, PlayerControlFrame, PlayerId, PlayerState, TeamId } from '../types';
import { WELL_FED_FRAC, type GameEngine } from '../engine';
import {
  ENERGY_PENALTY_START_FRAC,
  MELEE_MAX_UPWARD_VERTICAL_DIFF,
  MELEE_MAX_VERTICAL_DIFF,
} from '../core/constants';
import { BOUNDARY_HP_PERCENT_PER_SECOND, normalizeArenaId, outsideArena } from '../core/arena';
import type { CoreEvent } from '../core/events';
import { slippery } from '../core/maps/bathroom';
import { isOnSnowBackyardDeck } from '../core/maps/snowBackyard';
import { createReplayEngine, decodeControlFrame } from './replayCodec';
import type { MatchEndReason, MatchSummary, ReplayDebugTraceEntry, ReplayFile } from './types';

interface EventEmitterLike {
  fx: { emit: (ev: CoreEvent) => void };
}

/** Wraps `engine.fx.emit` non-invasively to observe CoreEvents during deterministic replay re-simulation. */
function hookEngineEvents(engine: GameEngine, onEvent: (ev: CoreEvent) => void): void {
  const fx = (engine as unknown as EventEmitterLike).fx;
  if (!fx || typeof fx.emit !== 'function') return;
  const orig = fx.emit.bind(fx);
  fx.emit = (ev: CoreEvent) => {
    orig(ev);
    onEvent(ev);
  };
}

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
  firstPickGames: number;
  firstPickWins: number;
  firstPickWinPct: number;
  secondPickGames: number;
  secondPickWins: number;
  secondPickWinPct: number;
  avgDurationSec: number;
  avgHpPct: number;
  avgAlive: number;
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
  /** Game-level opportunities where this breed was not banned. */
  unbannedOpportunities: number;
  /** Game-level appearances picked by this team. */
  picks: number;
  /** picks / unbannedOpportunities (%). */
  pickRatePct: number;
  /** Unique drafts where this breed was not banned. */
  draftsUnbanned: number;
  /** Unique drafts where this breed was unbanned and still available on at least one of our turns. */
  draftsAvailable: number;
  /** Unique drafts where this team picked this breed. */
  draftPicks: number;
  /** True draft priority: draftPicks / draftsAvailable (%). */
  availPickRatePct: number;
  /** Game appearances where this breed was the #1 overall pick (step 0). */
  firstPickCount: number;
  /** Unique drafts where this breed was the #1 overall pick (step 0). */
  firstPickDrafts: number;
  /** Wins in games where this breed was #1 overall pick. */
  firstPickWins: number;
  /** Win rate in games where this breed was #1 overall pick (%). */
  firstPickWinPct: number;
  stepCounts: [number, number, number];
  wins: number;
  winPct: number;
  avgHpLeftPct: number;
}

export interface DraftSummaryRow {
  draftIndex: number;
  firstPickAgent: string;
  bannedBreeds: CatBreed[];
  teamAgent: string;
  oppAgent: string;
  teamBreeds: CatBreed[];
  oppBreeds: CatBreed[];
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  byMap: Record<string, { wins: number; games: number }>;
}

export interface CompMetrics {
  comp: string;
  breeds: CatBreed[];
  picks: number;
  wins: number;
  winPct: number;
}

export interface FirstPickConsequence {
  firstPickBreed: CatBreed;
  drafts: number;
  games: number;
  wins: number;
  winPct: number;
  topOppResponses: {
    oppPair: string;
    drafts: number;
    games: number;
    wins: number;
    winPct: number;
  }[];
}

export interface BpAnalysisReport {
  focusTeam: string | null;
  totalMatches: number;
  totalDrafts: number;
  whenBannedFilter: CatBreed | null;
  vsBreedFilter: CatBreed | null;
  breeds: BreedDraftMetrics[];
  byMapTopPicks: Record<string, { breed: CatBreed; picks: number; wins: number; winPct: number }[]>;
  topComps: CompMetrics[];
  firstPickConsequences: FirstPickConsequence[];
  drafts: DraftSummaryRow[];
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
  | 'prop_stun'
  | 'pillow_wall_splat'
  | 'can_bonk'
  | 'mega_spring_pickup'
  | 'ladder_climb'
  | 'ladder_complete'
  | 'ladder_drop'
  | 'heal_pack_expired'
  | 'seesaw_launch'
  | 'can_open'
  | 'bath_soaked'
  | 'bath_fluff'
  | 'snow_chilled'
  | 'debug_trace'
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
  skillRemaining: number;
  dashCd: number;
  meleePhase: string;
  reviveCd: number;
  healPackRemaining: number;
  healPackTimer: number;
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
  /** Active AI debug trace annotation (present only when replay was recorded with `--trace`). */
  trace?: {
    task?: string;
    targetId?: PlayerId | null;
    note?: string;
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
  avgDamageDealt: number;
  avgDamageTakenTotal: number;
  /** Disjoint environmental damage per game (no double-counting wet/cold into boundary!). */
  avgDamageTakenEnv: {
    boundary: number;
    pee: number;
    cold: number;
    wet: number;
  };
  highGroundPct: number;
  veryHighPct: number;
  canopyPct: number;
  catLoftReachPct: number;
  kitchenCounterPct: number;
  kitchenPerchPct: number;
  kitchenPerchReachPct: number;
  canopyReachPct: number;
  avgMeleeSwingsPerGame: number;
  meleeSwingsByKind: {
    claw: number;
    pan: number;
    pillow: number;
    scratcher: number;
  };
  meleeHitsPerGame: number;
  meleeHitRatePct: number;
  meleeCombatWhiffsPerGame: number;
  meleeCombatWhiffRatePct: number;
  avgShotsFiredPerGame: number;
  shotsNormalPerGame: number;
  shotsPowerPerGame: number;
  shotsMegaPerGame: number;
  projectileMetrics: {
    springHitRatePct: number;
    normalSpringHitRatePct: number;
    powerShotHitRatePct: number;
    megaShotHitRatePct: number;
    pillowThrowHitRatePct: number;
    dishHitRatePct: number;
  };
  patchMetrics: {
    dashPunishInflictedPerGame: number;
    dashPunishTakenPerGame: number;
    highToLowMeleeHitsPerGame: number;
    lowToHighMeleeBlockedPerGame: number;
    shieldBlocksPerGame: number;
  };
  megaSpringPickupsPerGame: number;
  normalSpringPickupsPerGame: number;
  avgDashesPerGame: number;
  avgJumpsPerGame: number;
  hitsTakenByCausePerGame: Record<string, number>;
  hitsLandedByCausePerGame: Record<string, number>;
  /** Exact HP lost per cause per game (combat causes + disjoint env causes). */
  damageTakenByCausePerGame: Record<string, number>;
  /** Exact HP inflicted per cause per game. */
  damageLandedByCausePerGame: Record<string, number>;
  /** Percentage of games where this team scored the match's very first KO. */
  firstBloodRatePct: number;
  /** Win rate in games where this team scored the first KO (%). */
  firstBloodWinPct: number;
  /** Win rate in games where the opponent scored the first KO (%). */
  firstBloodLossWinPct: number;
  /** Average deaths occurring before t = 10.0s per game. */
  earlyKoBefore10sPerGame: number;
  /** Total deaths across analyzed replays while holding skillMeter >= 85% without casting ult. */
  ultDeniedDeathsTotal: number;
  /** Per-breed mortality diagnostics (catches squishy/early-death traps). */
  deathsByBreed: Record<
    string,
    { deaths: number; earlyDeaths: number; ultDenied: number; firstBloodVictim: number }
  >;
  avgEnergyPct: number;
  lowEnergyTimePct: number;
  zoomiesTimePct: number;
  shieldTimePct: number;
  avgTeamSpreadPx: number;
  isolated1v2RatePct: number;
  revivesAttempted: number;
  revivesCompleted: number;
  revivesInterrupted: number;
  /** Interrupted revives caused by enemy damage/hitstun/KO. */
  revivesInterruptedByHit: number;
  /** Interrupted revives caused by the reviver moving/acting away (incl. accidental auto-revive cancel). */
  revivesCancelledByMove: number;
  /** Move-cancelled revives at <15% progress (accidental walk-past 0.35s entry-grace triggers). */
  revivesCancelledEarly: number;
  /** Move-cancelled revives at >=50% progress (costly late aborts). */
  revivesCancelledLate: number;
  reviveSuccessPct: number;
  /** Eating sessions worth at least 5 Energy */
  mealsPerGame: number;
  /** Share of alive time with the Well-Fed speed bonus */
  wellFedPct: number;
  feederEatSecPerGame: number;
  treatEatSecPerGame: number;
  canEatSecPerGame: number;
  healPackSecPerGame: number;
  healPackExpiredTotal: number;
  /** Expired Healing Packs where holder (<85% HP) or an alive ally (<80% HP) needed healing while held. */
  healPackExpiredNeedy: number;
  /** Expired Healing Packs where the whole team stayed healthy (>85% self / >80% allies) throughout. */
  healPackExpiredFullTeam: number;
  spaceHeaterSecPerGame: number;
  avgSkillCastsPerGame: number;
  ultCastsBySkill: Record<string, number>;
  ultMetrics: {
    laserHooked: number;
    laserCrashes: number;
    laserCrashRatePct: number;
    bunnyGrabs: number;
    bunnyWhiffs: number;
    bunnyGrabRatePct: number;
    hissBlasts: number;
    hissHits: number;
    rampageSlams: number;
    rampageSlamHits: number;
    roombaZapped: number;
  };
  kitchenItemsPickedPerGame: number;
  itemPickupsPerGame: {
    pan: number;
    plate: number;
    bowl: number;
    pillow: number;
    can: number;
  };
  rackPlatePickupsPerGame: number;
  itemThrowsPerGame: {
    pan: number;
    plate: number;
    bowl: number;
    pillow: number;
    can: number;
  };
  pillowWallSplatsInflictedPerGame: number;
  pillowWallSplatsTakenPerGame: number;
  boxesBrokenPerGame: number;
  highPerchBoxesBrokenPerGame: number;
  showerBoxesBrokenPerGame: number;
  propsBrokenPerGame: number;
  propStunHitsInflictedPerGame: number;
  cansOpenedPerGame: number;
  seesawLaunchesPerGame: number;
  bathroom: {
    games: number;
    avgWetness: number;
    wet2PlusTimePct: number;
    wet3TimePct: number;
    refillTimePct: number;
    refillsPerGame: number;
    powerShotsPerGame: number;
    dryerTimePct: number;
    fluffsPerGame: number;
    matTimePct: number;
    slipperyTimePct: number;
    showerTimePct: number;
  };
  snowBackyard: {
    games: number;
    snowTimePct: number;
    chilledTimePct: number;
    grillTimePct: number;
    deckTimePct: number;
    furnitureTimePct: number;
    inHeaterTimePct: number;
    snowballsPackedPerGame: number;
    snowballsPackedInHeaterPerGame: number;
  };
  treehouse: {
    games: number;
    canopyReachPct: number;
    canopyTimePct: number;
    seesawLaunchesPerGame: number;
    seesawLowSlamsPerGame: number;
    seesawWaveHitsPerGame: number;
    seesawWaveStunsPerGame: number;
    seesawShieldsGrantedPerGame: number;
    ladderStartsPerGame: number;
    ladderCompletesPerGame: number;
    ladderDropsPerGame: number;
    canopyMegaSpringsPerGame: number;
    canopyBoxesPerGame: number;
    canopyFallsPerGame: number;
  };
}

export interface ProfileReport {
  replaysAnalyzed: number;
  teams: TeamBehaviorProfile[];
  byMap?: Record<string, TeamBehaviorProfile[]>;
}

export interface ProfileOptions {
  focusTeam?: string;
  byMap?: boolean;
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

    if (filter.maps && filter.maps.length > 0) {
      const targetMaps = filter.maps.map(normalizeArenaId);
      if (!targetMaps.includes(normalizeArenaId(s.mapId))) {
        return false;
      }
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
  firstPickGames: number;
  firstPickWins: number;
  secondPickGames: number;
  secondPickWins: number;
  durationSum: number;
  hpSum: number;
  aliveSum: number;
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
    firstPickGames: 0,
    firstPickWins: 0,
    secondPickGames: 0,
    secondPickWins: 0,
    durationSum: 0,
    hpSum: 0,
    aliveSum: 0,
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
  acc.aliveSum += t.aliveCount;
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

  const isFirst = summary.draft.firstPickTeam === teamIdx;
  if (isFirst) acc.firstPickGames++;
  else acc.secondPickGames++;

  if (summary.winnerTeam === null) {
    acc.draws++;
  } else if (summary.winnerTeam === teamIdx) {
    acc.wins++;
    if (isFirst) acc.firstPickWins++;
    else acc.secondPickWins++;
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
    firstPickGames: acc.firstPickGames,
    firstPickWins: acc.firstPickWins,
    firstPickWinPct: pct(acc.firstPickWins, acc.firstPickGames),
    secondPickGames: acc.secondPickGames,
    secondPickWins: acc.secondPickWins,
    secondPickWinPct: pct(acc.secondPickWins, acc.secondPickGames),
    avgDurationSec: g > 0 ? round1(acc.durationSum / g) : 0,
    avgHpPct: g > 0 ? round1((100 * acc.hpSum) / g) : 0,
    avgAlive: g > 0 ? round2(acc.aliveSum / g) : 0,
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
      addSplit(getOrInit(byMap, normalizeArenaId(s.mapId)), s, tid);
      addSplit(tid === 0 ? red : blue, s, tid);
      addSplit(s.draft.firstPickTeam === tid ? first : second, s, tid);
      addSplit(getOrInit(byOpponent, oppId), s, tid);
    } else {
      // Aggregate from Red's perspective for side/pick fairness when no focusTeam is given
      addSplit(overall, s, 0);
      addSplit(getOrInit(byMap, normalizeArenaId(s.mapId)), s, 0);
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
      draftsUnbanned: number;
      draftsAvailable: number;
      draftPicks: number;
      firstPick: number;
      firstPickDrafts: number;
      firstPickWins: number;
      steps: [number, number, number];
      wins: number;
      hpSum: number;
    }
  >();
  const mapBreed = new Map<string, Map<CatBreed, { picks: number; wins: number }>>();
  const compMap = new Map<string, { breeds: CatBreed[]; picks: number; wins: number }>();

  interface MutableDraftRow {
    draftIndex: number;
    firstPickAgent: string;
    bannedBreeds: CatBreed[];
    teamAgent: string;
    oppAgent: string;
    teamBreeds: CatBreed[];
    oppBreeds: CatBreed[];
    games: number;
    wins: number;
    losses: number;
    draws: number;
    byMap: Record<string, { wins: number; games: number }>;
  }
  const draftMap = new Map<string, MutableDraftRow>();
  const countedDraftKeys = new Set<string>();

  const ensureBreed = (b: CatBreed) => {
    let cur = breedMap.get(b);
    if (!cur) {
      cur = {
        unbanned: 0,
        picks: 0,
        draftsUnbanned: 0,
        draftsAvailable: 0,
        draftPicks: 0,
        firstPick: 0,
        firstPickDrafts: 0,
        firstPickWins: 0,
        steps: [0, 0, 0],
        wins: 0,
        hpSum: 0,
      };
      breedMap.set(b, cur);
    }
    return cur;
  };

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
      const teamAgent = s.teams[tid].agentId;
      const oppAgent = s.teams[oppIdx].agentId;
      const firstPickAgent = s.teams[s.draft.firstPickTeam].agentId;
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
      const lost = s.winnerTeam !== null && s.winnerTeam !== tid;

      // Build canonical side-independent draft key (same draft plays 6 maps x Red/Blue swap = 12 games)
      const stepSig = s.draft.steps
        .map((st) => `${s.teams[st.team].agentId}:${st.breed}`)
        .join(',');
      const banSig = [...s.draft.bannedBreeds].sort().join(',');
      const draftKey = `${teamAgent}|${oppAgent}|fp=${firstPickAgent}|ban=${banSig}|${stepSig}`;

      let dr = draftMap.get(draftKey);
      if (!dr) {
        dr = {
          draftIndex: draftMap.size + 1,
          firstPickAgent,
          bannedBreeds: [...s.draft.bannedBreeds],
          teamAgent,
          oppAgent,
          teamBreeds: [...s.draft.teamBreeds[tid]],
          oppBreeds: [...s.draft.teamBreeds[oppIdx]],
          games: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          byMap: {},
        };
        draftMap.set(draftKey, dr);
      }
      dr.games++;
      if (won) dr.wins++;
      else if (lost) dr.losses++;
      else dr.draws++;
      const mapKey = normalizeArenaId(s.mapId);
      const mapBucket = dr.byMap[mapKey] ?? { wins: 0, games: 0 };
      mapBucket.games++;
      if (won) mapBucket.wins++;
      dr.byMap[mapKey] = mapBucket;

      const bannedSet = new Set(s.draft.bannedBreeds);
      const isNewDraftForBreedCount = !countedDraftKeys.has(draftKey);
      if (isNewDraftForBreedCount) {
        countedDraftKeys.add(draftKey);
        // Determine which breeds were actually available on at least one of this team's draft turns
        const firstOurStep = teamSteps[0]?.step ?? 0;
        const oppTakenBeforeOurFirst = new Set<CatBreed>();
        for (const st of s.draft.steps) {
          if (st.step < firstOurStep) oppTakenBeforeOurFirst.add(st.breed);
        }
        const teamPickedSet = new Set(
          teamSteps.filter((st) => !(options.vsBreed && st.step <= oppPickStep)).map((st) => st.breed)
        );
        for (const b of allKnownBreeds) {
          if (bannedSet.has(b)) continue;
          const bm = ensureBreed(b);
          bm.draftsUnbanned++;
          // Available if we picked it OR opponent hadn't taken it before our earliest eligible pick
          if (teamPickedSet.has(b) || !oppTakenBeforeOurFirst.has(b)) {
            bm.draftsAvailable++;
          }
          if (teamPickedSet.has(b)) bm.draftPicks++;
        }
        if (teamSteps[0]?.step === 0) {
          ensureBreed(teamSteps[0].breed).firstPickDrafts++;
        }
      }

      for (const b of allKnownBreeds) {
        if (!bannedSet.has(b)) {
          ensureBreed(b).unbanned++;
        }
      }

      teamSteps.forEach((st, localOrder) => {
        if (options.vsBreed && st.step <= oppPickStep) return;
        const bm = ensureBreed(st.breed);
        bm.picks++;
        if (st.step === 0) {
          bm.firstPick++;
          if (won) bm.firstPickWins++;
        }
        if (localOrder >= 0 && localOrder < 3) bm.steps[localOrder]++;
        if (won) bm.wins++;
        const catStat = s.cats.find((c) => c.team === tid && c.breed === st.breed);
        if (catStat && catStat.maxHp > 0) {
          bm.hpSum += Math.max(0, catStat.finalHp) / catStat.maxHp;
        }

        let perMap = mapBreed.get(mapKey);
        if (!perMap) {
          perMap = new Map();
          mapBreed.set(mapKey, perMap);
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
      draftsUnbanned: b.draftsUnbanned,
      draftsAvailable: b.draftsAvailable,
      draftPicks: b.draftPicks,
      availPickRatePct: pct(b.draftPicks, b.draftsAvailable),
      firstPickCount: b.firstPick,
      firstPickDrafts: b.firstPickDrafts,
      firstPickWins: b.firstPickWins,
      firstPickWinPct: pct(b.firstPickWins, b.firstPick),
      stepCounts: b.steps,
      wins: b.wins,
      winPct: pct(b.wins, b.picks),
      avgHpLeftPct: b.picks > 0 ? round1((100 * b.hpSum) / b.picks) : 0,
    }))
    .sort((a, b) => b.picks - a.picks || b.availPickRatePct - a.availPickRatePct || b.winPct - a.winPct);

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

  const drafts: DraftSummaryRow[] = [...draftMap.values()].map((d) => ({
    ...d,
    winPct: pct(d.wins, d.games),
  }));

  // First-Pick Consequence table: when this team picks 1st, what 2-3 pair does opponent take & what's our WR?
  const fpMap = new Map<
    CatBreed,
    {
      drafts: number;
      games: number;
      wins: number;
      responses: Map<string, { drafts: number; games: number; wins: number }>;
    }
  >();
  for (const d of drafts) {
    if (d.firstPickAgent !== d.teamAgent || d.teamBreeds.length === 0) continue;
    const fpBreed = d.teamBreeds[0];
    let entry = fpMap.get(fpBreed);
    if (!entry) {
      entry = { drafts: 0, games: 0, wins: 0, responses: new Map() };
      fpMap.set(fpBreed, entry);
    }
    entry.drafts++;
    entry.games += d.games;
    entry.wins += d.wins;
    const oppPair = [...d.oppBreeds.slice(0, 2)].sort().join('+');
    if (oppPair) {
      const resp = entry.responses.get(oppPair) ?? { drafts: 0, games: 0, wins: 0 };
      resp.drafts++;
      resp.games += d.games;
      resp.wins += d.wins;
      entry.responses.set(oppPair, resp);
    }
  }
  const firstPickConsequences: FirstPickConsequence[] = [...fpMap.entries()]
    .map(([firstPickBreed, e]) => ({
      firstPickBreed,
      drafts: e.drafts,
      games: e.games,
      wins: e.wins,
      winPct: pct(e.wins, e.games),
      topOppResponses: [...e.responses.entries()]
        .map(([oppPair, r]) => ({
          oppPair,
          drafts: r.drafts,
          games: r.games,
          wins: r.wins,
          winPct: pct(r.wins, r.games),
        }))
        .sort((a, b) => b.drafts - a.drafts || a.winPct - b.winPct)
        .slice(0, 5),
    }))
    .sort((a, b) => b.drafts - a.drafts || b.winPct - a.winPct);

  return {
    focusTeam: options.team ?? null,
    totalMatches: usedMatches,
    totalDrafts: drafts.length,
    whenBannedFilter: options.whenBanned ?? null,
    vsBreedFilter: options.vsBreed ?? null,
    breeds,
    byMapTopPicks,
    topComps,
    firstPickConsequences,
    drafts,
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
 * Pass `compact: true` to fold repetitive environmental pulses (`snow_chilled` / `bath_soaked`)
 * per cat into concise range summaries so long snow/bath timelines stay readable.
 */
export function extractReplayTimeline(
  replay: ReplayFile,
  options: { checkpointIntervalSec?: number; compact?: boolean; includeTraces?: boolean } = {}
): TimelineReport {
  const engine = createReplayEngine(replay);
  const checkpointSec = options.checkpointIntervalSec ?? 15;
  const checkpointTicks = checkpointSec > 0 ? Math.max(1, Math.round(checkpointSec / replay.dt)) : 0;
  const includeTraces = Boolean(options.includeTraces);
  const debugTraces: readonly ReplayDebugTraceEntry[] = replay.debugTraces ?? [];
  let traceCursor = 0;
  const activeTrace: ({ task?: string; targetId?: PlayerId | null; note?: string } | null)[] = Array.from(
    { length: 6 },
    () => null
  );
  const fmtTrace = (pid: PlayerId): string => {
    const tr = activeTrace[pid];
    if (!tr) return '';
    const parts: string[] = [];
    if (tr.task) parts.push(`task=${tr.task}`);
    if (tr.targetId !== undefined && tr.targetId !== null) parts.push(`tgt=#${tr.targetId}`);
    if (tr.note) parts.push(tr.note);
    return parts.length > 0 ? ` [${parts.join(' ')}]` : '';
  };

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
  const prevClimb = engine.players.map((p) => Boolean(p.treehouse?.climb));
  const prevCanOpened = new Set<number>();

  const seenBuffs = new Set<number>();
  const seenProps = new Set<number>();
  const reviveHitInterruptedThisTick = new Set<PlayerId>();

  let curTickForEvents = 0;
  hookEngineEvents(engine, (ev) => {
    const tEv = round2(curTickForEvents * replay.dt);
    switch (ev.type) {
      case 'revive-interrupt': {
        reviveHitInterruptedThisTick.add(ev.reviver.id);
        break;
      }
      case 'pillow-wall-splat': {
        const vp = engine.players[ev.victim.id];
        events.push({
          t: tEv,
          tick: curTickForEvents,
          kind: 'pillow_wall_splat',
          summary: `WALL SPLAT ${vp ? catLabel(vp) : `#${ev.victim.id}`} slammed wall (spd=${Math.round(ev.impactSpeed)})`,
          data: { victimId: ev.victim.id, impactSpeed: Math.round(ev.impactSpeed) },
        });
        break;
      }
      case 'prop-break': {
        if ((ev.hitCount ?? 0) > 0) {
          const pusher = ev.pusherId !== undefined ? engine.players[ev.pusherId] : null;
          events.push({
            t: tEv,
            tick: curTickForEvents,
            kind: 'prop_stun',
            summary: `PROP STUN ${pusher ? catLabel(pusher) : 'env'} knocked ${ev.kind} onto ${ev.hitCount} ground cat(s)`,
            data: { pusherId: ev.pusherId ?? null, kind: ev.kind, hitCount: ev.hitCount },
          });
        }
        break;
      }
      case 'can-bonk': {
        events.push({
          t: tEv,
          tick: curTickForEvents,
          kind: 'can_bonk',
          summary: `CAN BONK direct Cat Can impact at (${Math.round(ev.pos.x)},${Math.round(ev.pos.y)},z=${Math.round(ev.z)})`,
          data: { pos: { x: Math.round(ev.pos.x), y: Math.round(ev.pos.y) }, z: Math.round(ev.z) },
        });
        break;
      }
      case 'spring-pickup': {
        if (ev.megaShot) {
          const pk = engine.players[ev.picker.id];
          events.push({
            t: tEv,
            tick: curTickForEvents,
            kind: 'mega_spring_pickup',
            summary: `MEGA SPRING ${pk ? catLabel(pk) : `#${ev.picker.id}`} picked up Mega Spring at z=${Math.round(ev.z)}`,
            data: { playerId: ev.picker.id, z: Math.round(ev.z) },
          });
        }
        break;
      }
      case 'heal-pack-expired': {
        const pl = engine.players[ev.player.id];
        events.push({
          t: tEv,
          tick: curTickForEvents,
          kind: 'heal_pack_expired',
          summary: `HEAL EXPIRED ${pl ? catLabel(pl) : `#${ev.player.id}`} let Healing Pack expire unused${fmtTrace(ev.player.id)}`,
          data: { playerId: ev.player.id },
        });
        break;
      }
    }
  });

  for (let tick = 0; tick < replay.frames.length; tick++) {
    curTickForEvents = tick + 1;
    reviveHitInterruptedThisTick.clear();
    while (traceCursor < debugTraces.length && debugTraces[traceCursor].tick <= curTickForEvents) {
      const tr = debugTraces[traceCursor++];
      const isEmpty = !tr.task && tr.targetId === undefined && !tr.note;
      activeTrace[tr.playerId] = isEmpty
        ? null
        : {
            ...(tr.task ? { task: tr.task } : {}),
            ...(tr.targetId !== undefined ? { targetId: tr.targetId } : {}),
            ...(tr.note ? { note: tr.note } : {}),
          };
      if (includeTraces && !isEmpty) {
        const tp = engine.players[tr.playerId];
        events.push({
          t: round2(curTickForEvents * replay.dt),
          tick: curTickForEvents,
          kind: 'debug_trace',
          summary: `TRACE ${tp ? catLabel(tp) : `#${tr.playerId}`}${fmtTrace(tr.playerId)}`,
          data: { playerId: tr.playerId, ...activeTrace[tr.playerId] },
        });
      }
    }
    const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
    engine.step(replay.dt, frames);
    const t = round2((tick + 1) * replay.dt);
    const revivers = reviversOf(engine);
    const names = (ids: PlayerId[]) => ids.map((id) => catLabel(engine.players[id])).join(' + ');

    // Per-cat transitions
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      const alive = p.hp > 0;

      // KO event (check snow-cold / bath-wet BEFORE boundaryDamageTotal since engine accumulates both there!)
      if (prevAlive[i] && !alive) {
        let cause = 'combat';
        const envDelta = p.boundaryDamageTotal > prevBoundaryDmg[i] + 0.01;
        if (p.snowBackyard && p.snowBackyard.killedBy !== undefined) cause = 'snow-cold';
        else if (p.snowBackyard?.chilled && p.snowBackyard.coldExposure >= 1 && envDelta) cause = 'snow-cold';
        else if (p.bath && (p.bath.killedBy !== undefined || (p.bath.wet > 0 && envDelta))) cause = 'bath-wet';
        else if (envDelta && outsideArena(engine.arena, p.pos)) cause = 'boundary';
        else if (p.peeDamageTotal > prevPeeDmg[i] + 0.01) cause = 'pee';

        const rAlive = engine.players.filter((x) => x.team === 0 && x.hp > 0).length;
        const bAlive = engine.players.filter((x) => x.team === 1 && x.hp > 0).length;
        events.push({
          t,
          tick: tick + 1,
          kind: 'ko',
          summary: `KO ${catLabel(p)} (${cause}) at (${Math.round(p.pos.x)},${Math.round(p.pos.y)},z=${Math.round(p.z)}) -> alive R:${rAlive} B:${bAlive}${fmtTrace(p.id)}`,
          data: { playerId: p.id, team: p.team, breed: p.breed, cause, redAlive: rAlive, blueAlive: bAlive },
        });
      }

      // Treehouse vine-ladder transitions
      const climbingNow = alive && Boolean(p.treehouse?.climb);
      if (climbingNow && !prevClimb[i]) {
        events.push({
          t,
          tick: tick + 1,
          kind: 'ladder_climb',
          summary: `LADDER START ${catLabel(p)} started climbing vine ladder`,
          data: { playerId: p.id },
        });
      } else if (!climbingNow && prevClimb[i]) {
        if (alive && p.z >= 140) {
          events.push({
            t,
            tick: tick + 1,
            kind: 'ladder_complete',
            summary: `LADDER TOP ${catLabel(p)} reached canopy via vine ladder`,
            data: { playerId: p.id },
          });
        } else {
          events.push({
            t,
            tick: tick + 1,
            kind: 'ladder_drop',
            summary: `LADDER DROP ${catLabel(p)} dropped/knocked off vine ladder (z=${Math.round(p.z)})`,
            data: { playerId: p.id, z: Math.round(p.z) },
          });
        }
      }
      prevClimb[i] = climbingNow;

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
        const byHit = prevLickers.some((lid) => {
          if (reviveHitInterruptedThisTick.has(lid)) return true;
          const lp = engine.players[lid];
          return Boolean(lp && (lp.hp <= 0 || lp.hurtFlashTimer > 0.04 || lp.hitstunTimer > 0));
        });
        const reason = byHit ? 'attacked' : 'cancelled';
        const verb = byHit ? 'REVIVE INTERRUPTED (hit)' : 'REVIVE CANCELLED (move)';
        events.push({
          t,
          tick: tick + 1,
          kind: 'revive_interrupt',
          summary: `${verb} ${names(prevLickers)} on ${catLabel(p)} (progress ${Math.round(prog * 100)}%)${prevLickers[0] !== undefined ? fmtTrace(prevLickers[0]) : ''}`,
          data: {
            reviverId: prevLickers[0],
            reviverIds: prevLickers,
            targetId: p.id,
            progress: round2(prog),
            reason,
          },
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

  const finalEvents = options.compact ? compactTimelineEnvPulses(events) : events;

  return {
    matchId: replay.matchId,
    mapId: replay.mapId,
    mapName: replay.mapName,
    seed: replay.seed,
    teams: replay.teams,
    draft: replay.draft,
    summary: replay.summary,
    events: finalEvents,
  };
}

/**
 * Folds repeated `snow_chilled` / `bath_soaked` pulses for the same cat inside a short window
 * into a single readable range line (preserving all combat, KO, revive, ult, buff, and checkpoint events).
 */
function compactTimelineEnvPulses(events: readonly TimelineEvent[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const openGroup = new Map<
    string,
    {
      index: number;
      firstT: number;
      lastT: number;
      count: number;
      firstHp: number | null;
      lastHp: number | null;
      kind: TimelineEventKind;
      label: string;
    }
  >();

  for (const ev of events) {
    if (ev.kind === 'snow_chilled' || ev.kind === 'bath_soaked') {
      const pid = ev.data?.playerId;
      const key = `${ev.kind}:${pid}`;
      const existing = openGroup.get(key);
      const hp = typeof ev.data?.hp === 'number' ? ev.data.hp : null;
      if (existing && ev.t - existing.lastT <= 8.0) {
        existing.lastT = ev.t;
        existing.count++;
        if (hp !== null) existing.lastHp = hp;
        const hpSuffix =
          existing.firstHp !== null && existing.lastHp !== null
            ? `, HP ${Math.round(existing.firstHp)}->${Math.round(existing.lastHp)}`
            : '';
        const prefix = ev.kind === 'snow_chilled' ? 'CHILLED' : 'SOAKED';
        out[existing.index] = {
          ...out[existing.index],
          summary: `${prefix} ${existing.label} x${existing.count} (${existing.firstT.toFixed(1)}s..${existing.lastT.toFixed(1)}s${hpSuffix})`,
          data: {
            ...out[existing.index].data,
            count: existing.count,
            endT: existing.lastT,
            endHp: existing.lastHp,
          },
        };
        continue;
      }
      // Extract cat label (second token in summary, e.g. "CHILLED B#1:pico ...")
      const label = ev.summary.split(/\s+/)[1] ?? `#${pid}`;
      openGroup.set(key, {
        index: out.length,
        firstT: ev.t,
        lastT: ev.t,
        count: 1,
        firstHp: hp,
        lastHp: hp,
        kind: ev.kind,
        label,
      });
      out.push(ev);
      continue;
    }
    if (ev.kind === 'ko' || ev.kind === 'revive_complete') {
      const pid = ev.kind === 'ko' ? ev.data?.playerId : ev.data?.targetId;
      openGroup.delete(`snow_chilled:${pid}`);
      openGroup.delete(`bath_soaked:${pid}`);
    }
    out.push(ev);
  }
  return out;
}

/**
 * Re-simulates a ReplayFile and samples detailed per-cat state snapshots within `[fromSec, toSec]`
 * (or at explicit timestamps `timesSec`).
 */
export function inspectReplayWindow(
  replay: ReplayFile,
  options: {
    fromSec?: number;
    toSec?: number;
    stepSec?: number;
    timesSec?: readonly number[];
    catIds?: readonly number[];
  } = {}
): InspectReport {
  const totalSec = replay.frames.length * replay.dt;
  const explicitTicks =
    options.timesSec && options.timesSec.length > 0
      ? new Set(
          options.timesSec
            .filter((t) => Number.isFinite(t))
            .map((t) => Math.max(1, Math.min(replay.frames.length, Math.round(t / replay.dt))))
        )
      : null;

  const fromSec = explicitTicks
    ? Math.max(0, Math.min(...options.timesSec!))
    : Math.max(0, options.fromSec ?? 0);
  const toSec = explicitTicks
    ? Math.min(totalSec, Math.max(...options.timesSec!))
    : Math.min(totalSec, options.toSec ?? Math.min(totalSec, fromSec + 10));
  const stepSec = Math.max(replay.dt, options.stepSec ?? 0.5);

  const fromTick = Math.max(0, Math.floor(fromSec / replay.dt));
  const toTick = explicitTicks
    ? Math.max(...explicitTicks)
    : Math.min(replay.frames.length, Math.ceil(toSec / replay.dt));
  const stepTicks = Math.max(1, Math.round(stepSec / replay.dt));
  const catFilter = options.catIds && options.catIds.length > 0 ? new Set(options.catIds) : null;

  const engine = createReplayEngine(replay);
  const samples: InspectFrameSample[] = [];
  const debugTraces: readonly ReplayDebugTraceEntry[] = replay.debugTraces ?? [];
  let traceCursor = 0;
  const activeTrace: ({ task?: string; targetId?: PlayerId | null; note?: string } | null)[] = Array.from(
    { length: 6 },
    () => null
  );

  for (let tick = 0; tick < toTick; tick++) {
    const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
    engine.step(replay.dt, frames);

    const curTick = tick + 1;
    while (traceCursor < debugTraces.length && debugTraces[traceCursor].tick <= curTick) {
      const tr = debugTraces[traceCursor++];
      const isEmpty = !tr.task && tr.targetId === undefined && !tr.note;
      activeTrace[tr.playerId] = isEmpty
        ? null
        : {
            ...(tr.task ? { task: tr.task } : {}),
            ...(tr.targetId !== undefined ? { targetId: tr.targetId } : {}),
            ...(tr.note ? { note: tr.note } : {}),
          };
    }
    if (explicitTicks) {
      if (!explicitTicks.has(curTick)) continue;
    } else {
      if (curTick < fromTick) continue;
      if ((curTick - fromTick) % stepTicks !== 0 && curTick !== toTick) continue;
    }

    const cats: InspectedCatSnapshot[] = [];
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      if (catFilter && !catFilter.has(p.id)) continue;

      const buffs: string[] = [];
      if (p.zoomiesTimer > 0) buffs.push(`zoomies(${round1(p.zoomiesTimer)}s)`);
      if (p.shieldTimer > 0) buffs.push(`shield(${round1(p.shieldTimer)}s)`);
      if (p.healPackRemaining > 0) {
        const tStr = p.healPackTimer > 0 ? `,${round1(p.healPackTimer)}s` : '';
        buffs.push(`healPack(${Math.round(p.healPackRemaining)}hp${tStr})`);
      }
      if (p.megaShotCharges > 0) buffs.push(`mega(${p.megaShotCharges})`);

      const status: string[] = [];
      if (p.isEating) status.push(p.eatingCan ? 'eatingCan' : 'eating');
      if (p.isHealing) status.push(p.healTargetId !== null ? `healAlly#${p.healTargetId}` : 'selfHeal');
      if (p.reviveTargetId !== null) status.push(`reviving#${p.reviveTargetId}`);
      if (p.revivedById !== null) status.push(`beingRevived(${Math.round(p.reviveProgress * 100)}%)`);
      if (p.reversedTimer > 0) status.push(`reversed(${round1(p.reversedTimer)}s)`);
      if (p.laserHookedBy !== null) status.push(`laserHooked`);
      if (p.bunnyGrabbedBy !== null) status.push(`bunnyGrabbed`);
      if (p.stunTimer > 0) status.push(`stun(${round1(p.stunTimer)}s)`);
      if (p.hitstunTimer > 0) status.push('hitstun');
      if (p.tunnelState) status.push(`tunnel(${p.tunnelState.tunnelId})`);
      if (p.treehouse?.climb) status.push(`ladder(${Math.round(p.treehouse.climb.progress * 100)}%)`);

      const f = frames[i];
      const skillRem =
        p.skillActive && p.skillDuration > 0 ? round1(Math.max(0, p.skillDuration - p.skillTimer)) : 0;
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
        skillRemaining: skillRem,
        dashCd: round2(Math.max(0, p.dashCooldownTimer)),
        meleePhase: p.meleePhase,
        reviveCd: round2(Math.max(0, p.reviveCooldownTimer)),
        healPackRemaining: round1(Math.max(0, p.healPackRemaining)),
        healPackTimer: round1(Math.max(0, p.healPackTimer)),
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
        ...(activeTrace[p.id] ? { trace: { ...activeTrace[p.id]! } } : {}),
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

export interface ProfileTeamAcc {
  games: number;
  wins: number;
  dmgDealt: number;
  dmgTotal: number;
  dmgBoundary: number;
  dmgPee: number;
  dmgCold: number;
  dmgWet: number;
  aliveTicks: number;
  highTicks: number;
  veryHighTicks: number;
  kitchenCounterTicks: number;
  kitchenPerchTicks: number;
  canopyTicks: number;
  livingRoomGames: number;
  livingRoomLoftReached: number;
  kitchenGames: number;
  kitchenAliveTicks: number;
  kitchenPerchReached: number;
  treehouseGames: number;
  treehouseAliveTicks: number;
  treehouseCanopyReached: number;
  meleeSwingsByKind: { claw: number; pan: number; pillow: number; scratcher: number };
  meleeHits: number;
  meleeCombatWhiffs: number;
  shotsNormal: number;
  shotsPower: number;
  shotsMega: number;
  springHitsNormal: number;
  springHitsPower: number;
  springHitsMega: number;
  pillowThrownHits: number;
  dishHits: number;
  dashPunishInflicted: number;
  dashPunishTaken: number;
  highToLowMeleeHits: number;
  lowToHighMeleeBlocked: number;
  shieldBlocks: number;
  megaSpringPickups: number;
  normalSpringPickups: number;
  dashes: number;
  jumps: number;
  hitsTakenByCause: Record<string, number>;
  hitsLandedByCause: Record<string, number>;
  damageTakenByCause: Record<string, number>;
  damageLandedByCause: Record<string, number>;
  firstBloodGames: number;
  firstBloodWins: number;
  firstBloodLostGames: number;
  firstBloodLostWins: number;
  earlyKoBefore10s: number;
  ultDeniedDeaths: number;
  deathsByBreed: Record<
    string,
    { deaths: number; earlyDeaths: number; ultDenied: number; firstBloodVictim: number }
  >;
  energyFracSum: number;
  lowEnergyTicks: number;
  zoomiesTicks: number;
  shieldTicks: number;
  teamSpreadSum: number;
  teamSpreadSamples: number;
  isolatedBrawlTicks: number;
  totalBrawlTicks: number;
  revAttempt: number;
  revDone: number;
  revInt: number;
  revIntByHit: number;
  revIntByCancel: number;
  revIntCancelEarly: number;
  revIntCancelLate: number;
  meals: number;
  wellFedTicks: number;
  feederEatTicks: number;
  treatEatTicks: number;
  canEatTicks: number;
  healPackTicks: number;
  healPackExpired: number;
  healPackExpiredNeedy: number;
  healPackExpiredFullTeam: number;
  spaceHeaterTicks: number;
  ults: number;
  ultCastsBySkill: Record<string, number>;
  laserHooked: number;
  laserCrashes: number;
  bunnyGrabs: number;
  bunnyWhiffs: number;
  hissBlasts: number;
  hissHits: number;
  rampageSlams: number;
  rampageSlamHits: number;
  roombaZapped: number;
  kitchenPicks: number;
  itemPickups: { pan: number; plate: number; bowl: number; pillow: number; can: number };
  rackPlatePickups: number;
  itemThrows: { pan: number; plate: number; bowl: number; pillow: number; can: number };
  pillowWallSplatsInflicted: number;
  pillowWallSplatsTaken: number;
  boxesBroken: number;
  highPerchBoxesBroken: number;
  showerBoxesBroken: number;
  propsBroken: number;
  propStunHitsInflicted: number;
  cansOpened: number;
  seesawLaunches: number;
  seesawLowSlams: number;
  seesawWaveHits: number;
  seesawWaveStuns: number;
  seesawShieldsGranted: number;
  ladderStarts: number;
  ladderCompletes: number;
  ladderDrops: number;
  canopyMegaSprings: number;
  canopyBoxes: number;
  canopyFalls: number;
  bathGames: number;
  bathAliveTicks: number;
  bathWetSum: number;
  bathWet2PlusTicks: number;
  bathWet3Ticks: number;
  bathRefillTicks: number;
  bathRefills: number;
  bathPowerShots: number;
  bathDryerTicks: number;
  bathFluffs: number;
  bathMatTicks: number;
  bathSlipperyTicks: number;
  bathShowerTicks: number;
  snowGames: number;
  snowAliveTicks: number;
  snowOnTicks: number;
  snowChilledTicks: number;
  snowGrillTicks: number;
  snowDeckTicks: number;
  snowFurnitureTicks: number;
  snowInHeaterTicks: number;
  snowPacked: number;
  snowPackedInHeater: number;
}

/** Plain JSON-serializable single-replay telemetry accumulator (for caching & worker fan-out). */
export interface ReplayProfileAccEntry {
  mapId: string;
  teams: Record<string, ProfileTeamAcc>;
}

function makeProfileAcc(): ProfileTeamAcc {
  return {
    games: 0,
    wins: 0,
    dmgDealt: 0,
    dmgTotal: 0,
    dmgBoundary: 0,
    dmgPee: 0,
    dmgCold: 0,
    dmgWet: 0,
    aliveTicks: 0,
    highTicks: 0,
    veryHighTicks: 0,
    kitchenCounterTicks: 0,
    kitchenPerchTicks: 0,
    canopyTicks: 0,
    livingRoomGames: 0,
    livingRoomLoftReached: 0,
    kitchenGames: 0,
    kitchenAliveTicks: 0,
    kitchenPerchReached: 0,
    treehouseGames: 0,
    treehouseAliveTicks: 0,
    treehouseCanopyReached: 0,
    meleeSwingsByKind: { claw: 0, pan: 0, pillow: 0, scratcher: 0 },
    meleeHits: 0,
    meleeCombatWhiffs: 0,
    shotsNormal: 0,
    shotsPower: 0,
    shotsMega: 0,
    springHitsNormal: 0,
    springHitsPower: 0,
    springHitsMega: 0,
    pillowThrownHits: 0,
    dishHits: 0,
    dashPunishInflicted: 0,
    dashPunishTaken: 0,
    highToLowMeleeHits: 0,
    lowToHighMeleeBlocked: 0,
    shieldBlocks: 0,
    megaSpringPickups: 0,
    normalSpringPickups: 0,
    dashes: 0,
    jumps: 0,
    hitsTakenByCause: {},
    hitsLandedByCause: {},
    damageTakenByCause: {},
    damageLandedByCause: {},
    firstBloodGames: 0,
    firstBloodWins: 0,
    firstBloodLostGames: 0,
    firstBloodLostWins: 0,
    earlyKoBefore10s: 0,
    ultDeniedDeaths: 0,
    deathsByBreed: {},
    energyFracSum: 0,
    lowEnergyTicks: 0,
    zoomiesTicks: 0,
    shieldTicks: 0,
    teamSpreadSum: 0,
    teamSpreadSamples: 0,
    isolatedBrawlTicks: 0,
    totalBrawlTicks: 0,
    revAttempt: 0,
    revDone: 0,
    revInt: 0,
    revIntByHit: 0,
    revIntByCancel: 0,
    revIntCancelEarly: 0,
    revIntCancelLate: 0,
    meals: 0,
    wellFedTicks: 0,
    feederEatTicks: 0,
    treatEatTicks: 0,
    canEatTicks: 0,
    healPackTicks: 0,
    healPackExpired: 0,
    healPackExpiredNeedy: 0,
    healPackExpiredFullTeam: 0,
    spaceHeaterTicks: 0,
    ults: 0,
    ultCastsBySkill: {},
    laserHooked: 0,
    laserCrashes: 0,
    bunnyGrabs: 0,
    bunnyWhiffs: 0,
    hissBlasts: 0,
    hissHits: 0,
    rampageSlams: 0,
    rampageSlamHits: 0,
    roombaZapped: 0,
    kitchenPicks: 0,
    itemPickups: { pan: 0, plate: 0, bowl: 0, pillow: 0, can: 0 },
    rackPlatePickups: 0,
    itemThrows: { pan: 0, plate: 0, bowl: 0, pillow: 0, can: 0 },
    pillowWallSplatsInflicted: 0,
    pillowWallSplatsTaken: 0,
    boxesBroken: 0,
    highPerchBoxesBroken: 0,
    showerBoxesBroken: 0,
    propsBroken: 0,
    propStunHitsInflicted: 0,
    cansOpened: 0,
    seesawLaunches: 0,
    seesawLowSlams: 0,
    seesawWaveHits: 0,
    seesawWaveStuns: 0,
    seesawShieldsGranted: 0,
    ladderStarts: 0,
    ladderCompletes: 0,
    ladderDrops: 0,
    canopyMegaSprings: 0,
    canopyBoxes: 0,
    canopyFalls: 0,
    bathGames: 0,
    bathAliveTicks: 0,
    bathWetSum: 0,
    bathWet2PlusTicks: 0,
    bathWet3Ticks: 0,
    bathRefillTicks: 0,
    bathRefills: 0,
    bathPowerShots: 0,
    bathDryerTicks: 0,
    bathFluffs: 0,
    bathMatTicks: 0,
    bathSlipperyTicks: 0,
    bathShowerTicks: 0,
    snowGames: 0,
    snowAliveTicks: 0,
    snowOnTicks: 0,
    snowChilledTicks: 0,
    snowGrillTicks: 0,
    snowDeckTicks: 0,
    snowFurnitureTicks: 0,
    snowInHeaterTicks: 0,
    snowPacked: 0,
    snowPackedInHeater: 0,
  };
}

function addRecordNumbers(dst: Record<string, number>, src: Record<string, number>): void {
  for (const [k, v] of Object.entries(src)) {
    dst[k] = (dst[k] ?? 0) + v;
  }
}

function mergeIntoProfileAcc(dst: ProfileTeamAcc, src: ProfileTeamAcc): void {
  dst.games += src.games;
  dst.wins += src.wins;
  dst.dmgDealt += src.dmgDealt;
  dst.dmgTotal += src.dmgTotal;
  dst.dmgBoundary += src.dmgBoundary;
  dst.dmgPee += src.dmgPee;
  dst.dmgCold += src.dmgCold;
  dst.dmgWet += src.dmgWet;
  dst.aliveTicks += src.aliveTicks;
  dst.highTicks += src.highTicks;
  dst.veryHighTicks += src.veryHighTicks;
  dst.kitchenCounterTicks += src.kitchenCounterTicks;
  dst.kitchenPerchTicks += src.kitchenPerchTicks;
  dst.canopyTicks += src.canopyTicks;
  dst.livingRoomGames += src.livingRoomGames;
  dst.livingRoomLoftReached += src.livingRoomLoftReached;
  dst.kitchenGames += src.kitchenGames;
  dst.kitchenAliveTicks += src.kitchenAliveTicks;
  dst.kitchenPerchReached += src.kitchenPerchReached;
  dst.treehouseGames += src.treehouseGames;
  dst.treehouseAliveTicks += src.treehouseAliveTicks;
  dst.treehouseCanopyReached += src.treehouseCanopyReached;
  dst.meleeSwingsByKind.claw += src.meleeSwingsByKind.claw;
  dst.meleeSwingsByKind.pan += src.meleeSwingsByKind.pan;
  dst.meleeSwingsByKind.pillow += src.meleeSwingsByKind.pillow;
  dst.meleeSwingsByKind.scratcher += src.meleeSwingsByKind.scratcher;
  dst.meleeHits += src.meleeHits;
  dst.meleeCombatWhiffs += src.meleeCombatWhiffs;
  dst.shotsNormal += src.shotsNormal;
  dst.shotsPower += src.shotsPower;
  dst.shotsMega += src.shotsMega;
  dst.springHitsNormal += src.springHitsNormal ?? 0;
  dst.springHitsPower += src.springHitsPower ?? 0;
  dst.springHitsMega += src.springHitsMega ?? 0;
  dst.pillowThrownHits += src.pillowThrownHits ?? 0;
  dst.dishHits += src.dishHits ?? 0;
  dst.dashPunishInflicted += src.dashPunishInflicted ?? 0;
  dst.dashPunishTaken += src.dashPunishTaken ?? 0;
  dst.highToLowMeleeHits += src.highToLowMeleeHits ?? 0;
  dst.lowToHighMeleeBlocked += src.lowToHighMeleeBlocked ?? 0;
  dst.shieldBlocks += src.shieldBlocks ?? 0;
  dst.megaSpringPickups += src.megaSpringPickups;
  dst.normalSpringPickups += src.normalSpringPickups;
  dst.dashes += src.dashes;
  dst.jumps += src.jumps;
  addRecordNumbers(dst.hitsTakenByCause, src.hitsTakenByCause);
  addRecordNumbers(dst.hitsLandedByCause, src.hitsLandedByCause);
  addRecordNumbers(dst.damageTakenByCause, src.damageTakenByCause);
  addRecordNumbers(dst.damageLandedByCause, src.damageLandedByCause);
  dst.firstBloodGames += src.firstBloodGames;
  dst.firstBloodWins += src.firstBloodWins;
  dst.firstBloodLostGames += src.firstBloodLostGames;
  dst.firstBloodLostWins += src.firstBloodLostWins;
  dst.earlyKoBefore10s += src.earlyKoBefore10s;
  dst.ultDeniedDeaths += src.ultDeniedDeaths;
  for (const [b, s] of Object.entries(src.deathsByBreed)) {
    const cur = dst.deathsByBreed[b] ?? {
      deaths: 0,
      earlyDeaths: 0,
      ultDenied: 0,
      firstBloodVictim: 0,
    };
    cur.deaths += s.deaths;
    cur.earlyDeaths += s.earlyDeaths;
    cur.ultDenied += s.ultDenied;
    cur.firstBloodVictim += s.firstBloodVictim;
    dst.deathsByBreed[b] = cur;
  }
  dst.energyFracSum += src.energyFracSum;
  dst.lowEnergyTicks += src.lowEnergyTicks;
  dst.zoomiesTicks += src.zoomiesTicks;
  dst.shieldTicks += src.shieldTicks;
  dst.teamSpreadSum += src.teamSpreadSum;
  dst.teamSpreadSamples += src.teamSpreadSamples;
  dst.isolatedBrawlTicks += src.isolatedBrawlTicks;
  dst.totalBrawlTicks += src.totalBrawlTicks;
  dst.revAttempt += src.revAttempt;
  dst.revDone += src.revDone;
  dst.revInt += src.revInt;
  dst.revIntByHit += src.revIntByHit;
  dst.revIntByCancel += src.revIntByCancel;
  dst.revIntCancelEarly += src.revIntCancelEarly ?? 0;
  dst.revIntCancelLate += src.revIntCancelLate ?? 0;
  dst.meals += src.meals;
  dst.wellFedTicks += src.wellFedTicks;
  dst.feederEatTicks += src.feederEatTicks;
  dst.treatEatTicks += src.treatEatTicks;
  dst.canEatTicks += src.canEatTicks;
  dst.healPackTicks += src.healPackTicks;
  dst.healPackExpired += src.healPackExpired;
  dst.healPackExpiredNeedy += src.healPackExpiredNeedy ?? 0;
  dst.healPackExpiredFullTeam += src.healPackExpiredFullTeam ?? 0;
  dst.spaceHeaterTicks += src.spaceHeaterTicks;
  dst.ults += src.ults;
  addRecordNumbers(dst.ultCastsBySkill, src.ultCastsBySkill);
  dst.laserHooked += src.laserHooked;
  dst.laserCrashes += src.laserCrashes;
  dst.bunnyGrabs += src.bunnyGrabs;
  dst.bunnyWhiffs += src.bunnyWhiffs;
  dst.hissBlasts += src.hissBlasts;
  dst.hissHits += src.hissHits;
  dst.rampageSlams += src.rampageSlams;
  dst.rampageSlamHits += src.rampageSlamHits;
  dst.roombaZapped += src.roombaZapped;
  dst.kitchenPicks += src.kitchenPicks;
  dst.itemPickups.pan += src.itemPickups.pan;
  dst.itemPickups.plate += src.itemPickups.plate;
  dst.itemPickups.bowl += src.itemPickups.bowl;
  dst.itemPickups.pillow += src.itemPickups.pillow;
  dst.itemPickups.can += src.itemPickups.can;
  dst.rackPlatePickups += src.rackPlatePickups;
  dst.itemThrows.pan += src.itemThrows.pan;
  dst.itemThrows.plate += src.itemThrows.plate;
  dst.itemThrows.bowl += src.itemThrows.bowl;
  dst.itemThrows.pillow += src.itemThrows.pillow;
  dst.itemThrows.can += src.itemThrows.can;
  dst.pillowWallSplatsInflicted += src.pillowWallSplatsInflicted;
  dst.pillowWallSplatsTaken += src.pillowWallSplatsTaken;
  dst.boxesBroken += src.boxesBroken;
  dst.highPerchBoxesBroken += src.highPerchBoxesBroken;
  dst.showerBoxesBroken += src.showerBoxesBroken;
  dst.propsBroken += src.propsBroken;
  dst.propStunHitsInflicted += src.propStunHitsInflicted;
  dst.cansOpened += src.cansOpened;
  dst.seesawLaunches += src.seesawLaunches;
  dst.seesawLowSlams += src.seesawLowSlams;
  dst.seesawWaveHits += src.seesawWaveHits;
  dst.seesawWaveStuns += src.seesawWaveStuns ?? 0;
  dst.seesawShieldsGranted += src.seesawShieldsGranted ?? 0;
  dst.ladderStarts += src.ladderStarts;
  dst.ladderCompletes += src.ladderCompletes;
  dst.ladderDrops += src.ladderDrops;
  dst.canopyMegaSprings += src.canopyMegaSprings;
  dst.canopyBoxes += src.canopyBoxes;
  dst.canopyFalls += src.canopyFalls;
  dst.bathGames += src.bathGames;
  dst.bathAliveTicks += src.bathAliveTicks;
  dst.bathWetSum += src.bathWetSum;
  dst.bathWet2PlusTicks += src.bathWet2PlusTicks ?? 0;
  dst.bathWet3Ticks += src.bathWet3Ticks ?? 0;
  dst.bathRefillTicks += src.bathRefillTicks;
  dst.bathRefills += src.bathRefills;
  dst.bathPowerShots += src.bathPowerShots;
  dst.bathDryerTicks += src.bathDryerTicks;
  dst.bathFluffs += src.bathFluffs;
  dst.bathMatTicks += src.bathMatTicks;
  dst.bathSlipperyTicks += src.bathSlipperyTicks;
  dst.bathShowerTicks += src.bathShowerTicks;
  dst.snowGames += src.snowGames;
  dst.snowAliveTicks += src.snowAliveTicks;
  dst.snowOnTicks += src.snowOnTicks;
  dst.snowChilledTicks += src.snowChilledTicks;
  dst.snowGrillTicks += src.snowGrillTicks;
  dst.snowDeckTicks += src.snowDeckTicks;
  dst.snowFurnitureTicks += src.snowFurnitureTicks;
  dst.snowInHeaterTicks += src.snowInHeaterTicks;
  dst.snowPacked += src.snowPacked;
  dst.snowPackedInHeater += src.snowPackedInHeater;
}

/**
 * Re-simulates a single ReplayFile with full CoreEvent instrumentation and returns a plain
 * JSON-serializable accumulator suitable for on-disk caching or parallel worker fan-out.
 */
export function extractSingleReplayProfileAcc(replay: ReplayFile): ReplayProfileAccEntry {
  const engine = createReplayEngine(replay);
  const mapId = normalizeArenaId(replay.mapId);
  const teamIds: [string, string] = [replay.teams[0].id, replay.teams[1].id];
  const perTeam: Record<string, ProfileTeamAcc> = {};
  const accForTeam = (id: string): ProfileTeamAcc => {
    let a = perTeam[id];
    if (!a) {
      a = makeProfileAcc();
      perTeam[id] = a;
    }
    return a;
  };
  const teamOf = (playerId: number): string | null => {
    const p = engine.players[playerId];
    return p ? teamIds[(p.team ?? 0) as TeamId] : null;
  };

  for (const tid of [0, 1] as const) {
    const acc = accForTeam(teamIds[tid]);
    acc.games++;
    if (replay.summary.winnerTeam === tid) acc.wins++;
    acc.dmgDealt += replay.summary.teams[tid].totalDamageDealt;
    acc.dmgTotal += replay.summary.teams[tid].totalDamageTaken;
    acc.ults += replay.summary.teams[tid].totalSkillsCast;
    if (mapId === 'living-room') acc.livingRoomGames++;
    if (mapId === 'kitchen') acc.kitchenGames++;
    if (engine.arena.bath) acc.bathGames++;
    if (engine.arena.snowBackyard) acc.snowGames++;
    if (engine.arena.treehouse) acc.treehouseGames++;
  }

  const reachedLoft = new Set<string>();
  const reachedKitchenPerch = new Set<string>();
  const reachedCanopy = new Set<string>();
  const liveHp = engine.players.map((p) => p.hp);
  const reviveHitInterruptedThisTick = new Set<PlayerId>();
  const dashedThisTick = Array.from({ length: 6 }, () => false);
  const prevDashRem = engine.players.map((p) => p.dashTimer);
  const hadNeedyHealWindow = Array.from({ length: 6 }, () => false);
  const prevHealRem = engine.players.map((p) => p.healPackRemaining);
  let pendingWaterHitPowerShot: boolean | null = null;
  let inMegaBlastThisTick = false;
  let prevAliveMegaDarts = new Map<number, { pos: { x: number; y: number } }>();
  let activeSeesawSlamTeam: TeamId | null = null;
  let inSeesawShieldWindow = false;

  hookEngineEvents(engine, (ev) => {
    switch (ev.type) {
      case 'revive-interrupt': {
        reviveHitInterruptedThisTick.add(ev.reviver.id);
        break;
      }
      case 'dash': {
        if (ev.player.id >= 0 && ev.player.id < 6) dashedThisTick[ev.player.id] = true;
        break;
      }
      case 'water-jet-burst': {
        if (ev.hitCat) pendingWaterHitPowerShot = ev.powerShot;
        break;
      }
      case 'mega-blast': {
        inMegaBlastThisTick = true;
        break;
      }
      case 'shield-block': {
        accForTeam(teamIds[(ev.target.team ?? 0) as TeamId]).shieldBlocks++;
        break;
      }
      case 'melee-swing': {
        if (ev.cloneId !== undefined) break;
        const attTid = (ev.attacker.team ?? 0) as TeamId;
        const a = accForTeam(teamIds[attTid]);
        a.meleeSwingsByKind[ev.kind] = (a.meleeSwingsByKind[ev.kind] ?? 0) + 1;
        // Detect swings horizontally in range & arc against a higher enemy blocked by 34px upward height protection
        const halfArc = ev.arcRad * 0.5;
        let blockedByHeight = false;
        for (const opp of engine.players) {
          if (opp.hp <= 0 || opp.team === attTid) continue;
          const zDiff = opp.z - ev.attacker.z;
          if (zDiff <= MELEE_MAX_UPWARD_VERTICAL_DIFF || zDiff > MELEE_MAX_VERTICAL_DIFF) continue;
          const dx = opp.pos.x - ev.attacker.pos.x;
          const dy = opp.pos.y - ev.attacker.pos.y;
          const d = Math.hypot(dx, dy);
          if (d - opp.radius > ev.range) continue;
          const ang = Math.atan2(dy, dx);
          let diff = ang - ev.attacker.facingAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const slack = d > 1 ? Math.asin(Math.min(1, opp.radius / d)) : Math.PI;
          if (Math.abs(diff) <= halfArc + slack) {
            blockedByHeight = true;
            break;
          }
        }
        if (blockedByHeight) a.lowToHighMeleeBlocked++;
        break;
      }
      case 'melee-impact': {
        const id = teamOf(ev.attackerId);
        if (id) {
          const a = accForTeam(id);
          a.meleeHits++;
          const att = engine.players[ev.attackerId];
          if (att && att.z - ev.targetZ >= 25) {
            a.highToLowMeleeHits++;
          }
        }
        break;
      }
      case 'dart-throw': {
        const a = accForTeam(teamIds[(ev.attacker.team ?? 0) as TeamId]);
        if (ev.megaShot) a.shotsMega++;
        else if (ev.powerShot) {
          a.shotsPower++;
          if (engine.arena.bath) a.bathPowerShots++;
        } else {
          a.shotsNormal++;
        }
        break;
      }
      case 'spring-pickup': {
        const a = accForTeam(teamIds[(ev.picker.team ?? 0) as TeamId]);
        const canopyZ = engine.arena.treehouse?.canopyZ ?? 166;
        if (ev.megaShot) {
          a.megaSpringPickups++;
          if (engine.arena.treehouse && ev.z >= canopyZ - 28) a.canopyMegaSprings++;
        } else {
          a.normalSpringPickups++;
        }
        break;
      }
      case 'hit-player': {
        if (ev.isClone) break;
        const victimTid = (ev.target.team ?? 0) as TeamId;
        const victimId = teamIds[victimTid];
        const attackerId = teamIds[victimTid === 0 ? 1 : 0];
        const vp = engine.players[ev.target.id];
        const hpNow = vp ? Math.max(0, vp.hp) : 0;
        const prev = liveHp[ev.target.id] ?? hpNow;
        const dealtHp = Math.max(0, prev - hpNow);
        liveHp[ev.target.id] = hpNow;

        const va = accForTeam(victimId);
        va.hitsTakenByCause[ev.cause] = (va.hitsTakenByCause[ev.cause] ?? 0) + 1;
        if (dealtHp > 0) {
          va.damageTakenByCause[ev.cause] = (va.damageTakenByCause[ev.cause] ?? 0) + dealtHp;
        }
        if (ev.cause !== 'balloon') {
          const aa = accForTeam(attackerId);
          aa.hitsLandedByCause[ev.cause] = (aa.hitsLandedByCause[ev.cause] ?? 0) + 1;
          if (dealtHp > 0) {
            aa.damageLandedByCause[ev.cause] = (aa.damageLandedByCause[ev.cause] ?? 0) + dealtHp;
          }
          if (ev.cause === 'spring') {
            // Classify normal vs powerShot vs megaShot spring hit
            if (pendingWaterHitPowerShot !== null) {
              if (pendingWaterHitPowerShot) aa.springHitsPower++;
              else aa.springHitsNormal++;
              pendingWaterHitPowerShot = null;
            } else {
              let isMegaDirect = inMegaBlastThisTick;
              if (!isMegaDirect && prevAliveMegaDarts.size > 0) {
                for (const d of engine.darts) {
                  if (d.megaShot && !d.alive && prevAliveMegaDarts.has(d.id)) {
                    const prevM = prevAliveMegaDarts.get(d.id)!;
                    if (Math.hypot(prevM.pos.x - ev.target.pos.x, prevM.pos.y - ev.target.pos.y) < 160) {
                      isMegaDirect = true;
                      break;
                    }
                  }
                }
              }
              if (isMegaDirect) aa.springHitsMega++;
              else aa.springHitsNormal++;
            }
            // Detect 1.5x Anti-Dash Spring Punish (victim was dashing when hit, dashTimer got interrupted to 0)
            const tidIdx = ev.target.id;
            const wasDashing =
              tidIdx >= 0 &&
              tidIdx < 6 &&
              (dashedThisTick[tidIdx] || prevDashRem[tidIdx] > replay.dt + 1e-6);
            if (wasDashing && vp && vp.dashTimer <= 0) {
              aa.dashPunishInflicted++;
              va.dashPunishTaken++;
              dashedThisTick[tidIdx] = false;
              prevDashRem[tidIdx] = 0;
            }
          } else {
            // Non-spring hit clears dash state via knockback
            if (ev.target.id >= 0 && ev.target.id < 6) {
              dashedThisTick[ev.target.id] = false;
              prevDashRem[ev.target.id] = 0;
            }
            if (ev.cause === 'pillow' && !ev.hasContact) {
              aa.pillowThrownHits++;
            } else if (ev.cause === 'dish') {
              aa.dishHits++;
            }
          }
        }
        break;
      }
      case 'item-pickup': {
        const a = accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]);
        const pl = engine.players[ev.player.id];
        const isRack = Boolean(pl?.kitchenItem?.rackAccess);
        a.kitchenPicks++;
        a.itemPickups[ev.kind] = (a.itemPickups[ev.kind] ?? 0) + 1;
        if (isRack) a.rackPlatePickups++;
        break;
      }
      case 'item-throw': {
        const a = accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]);
        a.itemThrows[ev.kind] = (a.itemThrows[ev.kind] ?? 0) + 1;
        break;
      }
      case 'pillow-wall-splat': {
        const victimTid = (ev.victim.team ?? 0) as TeamId;
        accForTeam(teamIds[victimTid]).pillowWallSplatsTaken++;
        accForTeam(teamIds[victimTid === 0 ? 1 : 0]).pillowWallSplatsInflicted++;
        break;
      }
      case 'can-pop-open': {
        if (ev.player) {
          accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).cansOpened++;
        }
        break;
      }
      case 'box-break': {
        if (ev.attacker) {
          const a = accForTeam(teamIds[(ev.attacker.team ?? 0) as TeamId]);
          const sh = engine.arena.bath?.shower;
          const inShower = Boolean(
            sh &&
              ev.pos.x >= sh.x &&
              ev.pos.x <= sh.x + sh.w &&
              ev.pos.y >= sh.y &&
              ev.pos.y <= sh.y + sh.h
          );
          const highPerch =
            (mapId === 'living-room' && ev.z >= 85) ||
            (mapId === 'kitchen' && ev.z >= 165) ||
            (mapId === 'treehouse' && ev.z >= 145);
          a.boxesBroken++;
          if (highPerch) a.highPerchBoxesBroken++;
          if (mapId === 'treehouse' && ev.z >= 145) a.canopyBoxes++;
          if (inShower) a.showerBoxesBroken++;
        }
        break;
      }
      case 'prop-break': {
        if (ev.pusherId !== undefined) {
          const id = teamOf(ev.pusherId);
          if (id) {
            const a = accForTeam(id);
            a.propsBroken++;
            if ((ev.hitCount ?? 0) > 0) a.propStunHitsInflicted += ev.hitCount!;
          }
        }
        break;
      }
      case 'seesaw-slam': {
        const sTid = (ev.slammer.team ?? 0) as TeamId;
        activeSeesawSlamTeam = sTid;
        const a = accForTeam(teamIds[sTid]);
        if (ev.highPower) a.seesawLaunches++;
        else a.seesawLowSlams++;
        break;
      }
      case 'seesaw-slam-hit': {
        if (activeSeesawSlamTeam !== null) {
          accForTeam(teamIds[activeSeesawSlamTeam]).seesawWaveStuns++;
        }
        break;
      }
      case 'seesaw-slam-wave': {
        inSeesawShieldWindow = true;
        if (ev.hit) {
          const id = teamOf(ev.ownerId);
          if (id) accForTeam(id).seesawWaveHits++;
        }
        break;
      }
      case 'tome-pickup': {
        if (inSeesawShieldWindow && ev.buff === 'nine-lives') {
          accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).seesawShieldsGranted++;
        }
        break;
      }
      case 'water-refill': {
        accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).bathRefills++;
        break;
      }
      case 'dryer-fluff': {
        accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).bathFluffs++;
        break;
      }
      case 'snowball-pack-complete': {
        const a = accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]);
        const pl = engine.players[ev.player.id];
        const inHeater = Boolean(
          pl &&
            engine.spaceHeaters.some((h) => {
              const own = engine.players[h.ownerId];
              return own && own.team === pl.team && Math.hypot(pl.pos.x - h.pos.x, pl.pos.y - h.pos.y) <= h.radius;
            })
        );
        a.snowPacked++;
        if (inHeater) a.snowPackedInHeater++;
        break;
      }
      case 'heal-pack-expired': {
        const pid = ev.player.id;
        const a = accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]);
        a.healPackExpired++;
        if (pid >= 0 && pid < 6 && hadNeedyHealWindow[pid]) {
          a.healPackExpiredNeedy++;
        } else {
          a.healPackExpiredFullTeam++;
        }
        if (pid >= 0 && pid < 6) hadNeedyHealWindow[pid] = false;
        break;
      }
      case 'laser-hooked': {
        accForTeam(teamIds[(ev.victim.team ?? 0) === 0 ? 1 : 0]).laserHooked++;
        break;
      }
      case 'laser-crash': {
        accForTeam(teamIds[(ev.victim.team ?? 0) === 0 ? 1 : 0]).laserCrashes++;
        break;
      }
      case 'bunny-grab': {
        accForTeam(teamIds[(ev.caster.team ?? 0) as TeamId]).bunnyGrabs++;
        break;
      }
      case 'bunny-whiff': {
        accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).bunnyWhiffs++;
        break;
      }
      case 'hiss-blast': {
        const a = accForTeam(teamIds[(ev.caster.team ?? 0) as TeamId]);
        a.hissBlasts++;
        if (ev.hit) a.hissHits++;
        break;
      }
      case 'rampage-slam': {
        const a = accForTeam(teamIds[(ev.caster.team ?? 0) as TeamId]);
        a.rampageSlams++;
        if (ev.hit) a.rampageSlamHits++;
        break;
      }
      case 'roomba-end': {
        if (ev.zapped) {
          accForTeam(teamIds[(ev.player.team ?? 0) as TeamId]).roombaZapped++;
        }
        break;
      }
    }
  });

  const prevAlive = engine.players.map((p) => p.hp > 0);
  const prevSkillMeter = engine.players.map((p) => p.skillMeter);
  const prevSkillActive = engine.players.map((p) => p.skillActive);
  const prevMeleePhase = engine.players.map((p) => p.meleePhase);
  const prevDash = engine.players.map((p) => p.dashTimer);
  const prevJump = engine.players.map((p) => p.jumpPhase);
  const prevClimb = engine.players.map((p) => Boolean(p.treehouse?.climb));
  const prevZ = engine.players.map((p) => p.z);
  const prevEnvAccum = engine.players.map((p) => p.boundaryDamageTotal);
  const prevPeeAccum = engine.players.map((p) => p.peeDamageTotal);
  let prevRevivers = reviversOf(engine);
  const prevRevProgress = engine.players.map((p) => p.reviveProgress);
  const prevRevDone = engine.players.map((p) => p.reviveCompleteCount);
  const mealStart = engine.players.map((p): number | null => (p.isEating ? p.energy : null));
  let firstBloodRecorded = false;

  for (let tick = 0; tick < replay.frames.length; tick++) {
    reviveHitInterruptedThisTick.clear();
    dashedThisTick.fill(false);
    pendingWaterHitPowerShot = null;
    inMegaBlastThisTick = false;
    activeSeesawSlamTeam = null;
    inSeesawShieldWindow = false;
    prevAliveMegaDarts = new Map();
    for (const d of engine.darts) {
      if (d.alive && d.megaShot) {
        prevAliveMegaDarts.set(d.id, { pos: { x: d.pos.x, y: d.pos.y } });
      }
    }
    for (let i = 0; i < engine.players.length; i++) {
      liveHp[i] = Math.max(0, engine.players[i].hp);
      prevDashRem[i] = engine.players[i].dashTimer;
    }
    const frames = replay.frames[tick].map((c) => decodeControlFrame(c));
    engine.step(replay.dt, frames);
    const tSec = (tick + 1) * replay.dt;
    const revivers = reviversOf(engine);

    // Team spread & isolated 1v2 sampling at 10Hz
    if (tick % 6 === 0) {
      const aliveByTeam: [PlayerState[], PlayerState[]] = [[], []];
      for (const pl of engine.players) {
        if (pl.hp > 0) aliveByTeam[(pl.team ?? 0) as TeamId].push(pl);
      }
      for (const tid of [0, 1] as const) {
        const a = accForTeam(teamIds[tid]);
        const mates = aliveByTeam[tid];
        const foes = aliveByTeam[tid === 0 ? 1 : 0];
        if (mates.length >= 2) {
          let pairSum = 0;
          let pairs = 0;
          for (let i = 0; i < mates.length; i++) {
            for (let j = i + 1; j < mates.length; j++) {
              pairSum += Math.hypot(mates[i].pos.x - mates[j].pos.x, mates[i].pos.y - mates[j].pos.y);
              pairs++;
            }
          }
          a.teamSpreadSum += pairSum / pairs;
          a.teamSpreadSamples++;
        }
        for (const m of mates) {
          const closeFoes = foes.filter((f) => Math.hypot(f.pos.x - m.pos.x, f.pos.y - m.pos.y) < 280).length;
          if (closeFoes > 0) {
            a.totalBrawlTicks++;
            const closeAllies = mates.filter(
              (o) => o.id !== m.id && Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y) < 340
            ).length;
            if (closeFoes >= 2 && closeAllies === 0 && mates.length >= 2) {
              a.isolatedBrawlTicks++;
            }
          }
        }
      }
    }

    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      const tid = (p.team ?? 0) as TeamId;
      const id = teamIds[tid];
      const oppTid: TeamId = tid === 0 ? 1 : 0;
      const acc = accForTeam(id);

      // Death / First-Blood / Early-KO / Ult-Denied attribution
      const aliveNow = p.hp > 0;
      if (prevAlive[i] && !aliveNow) {
        const bStat = acc.deathsByBreed[p.breed] ?? {
          deaths: 0,
          earlyDeaths: 0,
          ultDenied: 0,
          firstBloodVictim: 0,
        };
        bStat.deaths++;
        if (tSec < 10.0) {
          acc.earlyKoBefore10s++;
          bStat.earlyDeaths++;
        }
        if (prevSkillMeter[i] >= 85 && prevSkillActive[i] === null) {
          acc.ultDeniedDeaths++;
          bStat.ultDenied++;
        }
        if (!firstBloodRecorded) {
          firstBloodRecorded = true;
          bStat.firstBloodVictim++;
          const killerAcc = accForTeam(teamIds[oppTid]);
          killerAcc.firstBloodGames++;
          if (replay.summary.winnerTeam === oppTid) killerAcc.firstBloodWins++;
          acc.firstBloodLostGames++;
          if (replay.summary.winnerTeam === tid) acc.firstBloodLostWins++;
        }
        acc.deathsByBreed[p.breed] = bStat;
      }

      // Disjoint environmental damage split from p.boundaryDamageTotal & peeDamageTotal deltas
      const envDelta = Math.max(0, p.boundaryDamageTotal - prevEnvAccum[i]);
      prevEnvAccum[i] = p.boundaryDamageTotal;
      if (envDelta > 0) {
        if (engine.arena.bath) {
          acc.dmgWet += envDelta;
          acc.damageTakenByCause.wet = (acc.damageTakenByCause.wet ?? 0) + envDelta;
        } else if (engine.arena.snowBackyard) {
          if (outsideArena(engine.arena, p.pos)) {
            const oobEst = Math.min(envDelta, p.maxHp * (BOUNDARY_HP_PERCENT_PER_SECOND / 100) * replay.dt);
            const coldPart = Math.max(0, envDelta - oobEst);
            acc.dmgBoundary += oobEst;
            acc.dmgCold += coldPart;
            if (oobEst > 0) acc.damageTakenByCause.boundary = (acc.damageTakenByCause.boundary ?? 0) + oobEst;
            if (coldPart > 0) acc.damageTakenByCause.cold = (acc.damageTakenByCause.cold ?? 0) + coldPart;
          } else {
            acc.dmgCold += envDelta;
            acc.damageTakenByCause.cold = (acc.damageTakenByCause.cold ?? 0) + envDelta;
          }
        } else {
          acc.dmgBoundary += envDelta;
          acc.damageTakenByCause.boundary = (acc.damageTakenByCause.boundary ?? 0) + envDelta;
        }
      }
      const peeDelta = Math.max(0, p.peeDamageTotal - prevPeeAccum[i]);
      prevPeeAccum[i] = p.peeDamageTotal;
      if (peeDelta > 0) {
        acc.dmgPee += peeDelta;
        acc.damageTakenByCause.pee = (acc.damageTakenByCause.pee ?? 0) + peeDelta;
      }

      let finishedMeal = false;
      if (p.isEating && mealStart[i] === null) mealStart[i] = p.energy;
      if (!p.isEating && mealStart[i] !== null) {
        if (p.energy - mealStart[i]! >= MEAL_MIN_ENERGY) finishedMeal = true;
        mealStart[i] = null;
      }

      // Revives are counted per downed cat: split interrupted revives into hit-interrupted vs move/action-cancelled
      if (p.reviveCompleteCount > prevRevDone[i]) {
        acc.revDone++;
      } else if (!aliveNow && prevRevivers[i].length === 0 && revivers[i].length > 0) {
        acc.revAttempt++;
      } else if (!aliveNow && prevRevivers[i].length > 0 && revivers[i].length === 0) {
        acc.revInt++;
        const byHit = prevRevivers[i].some((lid) => {
          if (reviveHitInterruptedThisTick.has(lid)) return true;
          const lp = engine.players[lid];
          return Boolean(lp && (lp.hp <= 0 || lp.hurtFlashTimer > 0.04 || lp.hitstunTimer > 0));
        });
        if (byHit) acc.revIntByHit++;
        else {
          acc.revIntByCancel++;
          const prog = Math.max(p.reviveProgress, prevRevProgress[i] ?? 0);
          if (prog < 0.15) acc.revIntCancelEarly++;
          else if (prog >= 0.5) acc.revIntCancelLate++;
        }
      }

      if (finishedMeal) acc.meals++;

      if (aliveNow) {
        const ef = p.energy / Math.max(1, p.maxEnergy);
        acc.aliveTicks++;
        acc.energyFracSum += ef;
        if (ef < ENERGY_PENALTY_START_FRAC) acc.lowEnergyTicks++;
        if (isWellFed(p)) acc.wellFedTicks++;
        if (p.zoomiesTimer > 0) acc.zoomiesTicks++;
        if (p.shieldTimer > 0) acc.shieldTicks++;

        if (p.z >= 35) acc.highTicks++;
        if (p.z >= 85) {
          acc.veryHighTicks++;
          if (mapId === 'living-room') reachedLoft.add(id);
        }
        if (mapId === 'kitchen') {
          acc.kitchenAliveTicks++;
          if (p.z >= 60) acc.kitchenCounterTicks++;
          if (p.z >= 160) {
            acc.kitchenPerchTicks++;
            reachedKitchenPerch.add(id);
          }
        }
        if (engine.arena.treehouse) {
          acc.treehouseAliveTicks++;
          if (p.z >= 140) {
            acc.canopyTicks++;
            reachedCanopy.add(id);
          }
        }

        if (p.meleePhase === 'recover' && prevMeleePhase[i] !== 'recover' && p.meleePhaseTimer > 0.25) {
          acc.meleeCombatWhiffs++;
        }
        if (p.dashTimer > 0 && prevDash[i] <= 0) acc.dashes++;
        if (p.jumpPhase === 'airborne' && prevJump[i] !== 'airborne') acc.jumps++;
        if (p.skillActive && prevSkillActive[i] === null) {
          acc.ultCastsBySkill[p.skillActive] = (acc.ultCastsBySkill[p.skillActive] ?? 0) + 1;
        }

        if (p.isEating) {
          if (p.eatingCan) acc.canEatTicks++;
          else if (
            engine.feeder &&
            Math.hypot(p.pos.x - engine.feeder.bowlPos.x, p.pos.y - engine.feeder.bowlPos.y) < 95
          ) {
            acc.feederEatTicks++;
          } else {
            acc.treatEatTicks++;
          }
        }
        if (p.isHealing) acc.healPackTicks++;
        if (p.healPackRemaining > 0.01) {
          if (prevHealRem[i] <= 0.01) hadNeedyHealWindow[i] = false;
          if (!hadNeedyHealWindow[i]) {
            const selfNeedy = p.hp < p.maxHp * 0.85;
            const allyNeedy = engine.players.some(
              (o) => o.id !== p.id && o.team === p.team && o.hp > 0 && o.hp < o.maxHp * 0.8
            );
            if (selfNeedy || allyNeedy) hadNeedyHealWindow[i] = true;
          }
        } else if (prevHealRem[i] > 0.01) {
          hadNeedyHealWindow[i] = false;
        }
        prevHealRem[i] = p.healPackRemaining;

        const inMyHeater = engine.spaceHeaters.some((h) => {
          const own = engine.players[h.ownerId];
          return own && own.team === p.team && Math.hypot(p.pos.x - h.pos.x, p.pos.y - h.pos.y) <= h.radius;
        });
        if (inMyHeater) acc.spaceHeaterTicks++;

        // Treehouse ladder & canopy fall tracking
        const climbingNow = Boolean(p.treehouse?.climb);
        if (climbingNow && !prevClimb[i]) acc.ladderStarts++;
        if (!climbingNow && prevClimb[i]) {
          if (p.z >= 140) acc.ladderCompletes++;
          else acc.ladderDrops++;
        }
        if (engine.arena.treehouse && prevZ[i] >= 140 && p.z < 140 && p.jumpPhase === 'airborne') {
          acc.canopyFalls++;
        }

        if (p.bath) {
          acc.bathAliveTicks++;
          acc.bathWetSum += p.bath.wet;
          if (p.bath.wet >= 2) acc.bathWet2PlusTicks++;
          if (p.bath.wet >= 3) acc.bathWet3Ticks++;
          if (p.bath.refill > 0) acc.bathRefillTicks++;
          if (p.bath.nearDryer) acc.bathDryerTicks++;
          if (p.z <= 1) {
            if (slippery(engine.arena, p)) acc.bathSlipperyTicks++;
            else acc.bathMatTicks++;
          }
          const sh = engine.arena.bath?.shower;
          if (sh && p.pos.x >= sh.x && p.pos.x <= sh.x + sh.w && p.pos.y >= sh.y && p.pos.y <= sh.y + sh.h) {
            acc.bathShowerTicks++;
          }
        }

        if (p.snowBackyard) {
          acc.snowAliveTicks++;
          if (p.snowBackyard.onSnow) acc.snowOnTicks++;
          if (p.snowBackyard.nearGrill) acc.snowGrillTicks++;
          if (p.snowBackyard.chilled) acc.snowChilledTicks++;
          if (isOnSnowBackyardDeck(engine.arena, p.pos) && p.z <= 5) acc.snowDeckTicks++;
          if (p.z > 5) acc.snowFurnitureTicks++;
          if (inMyHeater) acc.snowInHeaterTicks++;
        }
      }

      prevAlive[i] = aliveNow;
      prevSkillMeter[i] = p.skillMeter;
      prevSkillActive[i] = p.skillActive;
      prevClimb[i] = aliveNow && Boolean(p.treehouse?.climb);
      prevMeleePhase[i] = p.meleePhase;
      prevDash[i] = p.dashTimer;
      prevJump[i] = p.jumpPhase;
      prevRevProgress[i] = p.reviveProgress;
      prevRevDone[i] = p.reviveCompleteCount;
      prevZ[i] = p.z;
    }

    prevRevivers = revivers;
  }

  for (const id of reachedLoft) accForTeam(id).livingRoomLoftReached++;
  for (const id of reachedKitchenPerch) accForTeam(id).kitchenPerchReached++;
  for (const id of reachedCanopy) accForTeam(id).treehouseCanopyReached++;

  return { mapId, teams: perTeam };
}

/** Merges pre-extracted single-replay accumulators (from cache or worker threads) into a ProfileReport. */
export function mergeReplayProfileAccs(
  entries: readonly ReplayProfileAccEntry[],
  optionsOrFocusTeam?: string | ProfileOptions
): ProfileReport {
  const opts: ProfileOptions =
    typeof optionsOrFocusTeam === 'string'
      ? { focusTeam: optionsOrFocusTeam }
      : (optionsOrFocusTeam ?? {});
  const focusTeam = opts.focusTeam;
  const includeByMap = Boolean(opts.byMap);

  const accByTeam = new Map<string, ProfileTeamAcc>();
  const accByMap = new Map<string, Map<string, ProfileTeamAcc>>();

  const getAcc = (map: Map<string, ProfileTeamAcc>, id: string): ProfileTeamAcc => {
    let a = map.get(id);
    if (!a) {
      a = makeProfileAcc();
      map.set(id, a);
    }
    return a;
  };
  const getMapBucket = (mapId: string): Map<string, ProfileTeamAcc> => {
    let m = accByMap.get(mapId);
    if (!m) {
      m = new Map();
      accByMap.set(mapId, m);
    }
    return m;
  };

  for (const entry of entries) {
    for (const [id, src] of Object.entries(entry.teams)) {
      if (focusTeam && id !== focusTeam) continue;
      mergeIntoProfileAcc(getAcc(accByTeam, id), src);
      if (includeByMap) {
        mergeIntoProfileAcc(getAcc(getMapBucket(normalizeArenaId(entry.mapId)), id), src);
      }
    }
  }

  const finalizeMap = (map: Map<string, ProfileTeamAcc>): TeamBehaviorProfile[] =>
    [...map.entries()]
      .map(([agentId, a]) => {
        const g = Math.max(1, a.games);
        const bg = Math.max(1, a.bathGames);
        const sg = Math.max(1, a.snowGames);
        const tg = Math.max(1, a.treehouseGames);
        const totalSwings =
          a.meleeSwingsByKind.claw +
          a.meleeSwingsByKind.pan +
          a.meleeSwingsByKind.pillow +
          a.meleeSwingsByKind.scratcher;
        const totalShots = a.shotsNormal + a.shotsPower + a.shotsMega;
        const scaleObj = (obj: Record<string, number>, decimals: 1 | 2 = 2): Record<string, number> =>
          Object.fromEntries(
            Object.entries(obj)
              .map(([k, v]) => [k, decimals === 1 ? round1(v / g) : round2(v / g)] as const)
              .sort((x, y) => y[1] - x[1])
          );

        return {
          agentId,
          games: a.games,
          wins: a.wins,
          winPct: pct(a.wins, a.games),
          avgDamageDealt: round1(a.dmgDealt / g),
          avgDamageTakenTotal: round1(a.dmgTotal / g),
          avgDamageTakenEnv: {
            boundary: round1(a.dmgBoundary / g),
            pee: round1(a.dmgPee / g),
            cold: round1(a.dmgCold / g),
            wet: round1(a.dmgWet / g),
          },
          highGroundPct: pct(a.highTicks, a.aliveTicks),
          veryHighPct: pct(a.veryHighTicks, a.aliveTicks),
          canopyPct: pct(a.canopyTicks, a.aliveTicks),
          catLoftReachPct: pct(a.livingRoomLoftReached, a.livingRoomGames),
          kitchenCounterPct: pct(a.kitchenCounterTicks, a.kitchenAliveTicks),
          kitchenPerchPct: pct(a.kitchenPerchTicks, a.kitchenAliveTicks),
          kitchenPerchReachPct: pct(a.kitchenPerchReached, a.kitchenGames),
          canopyReachPct: pct(a.treehouseCanopyReached, a.treehouseGames),
          avgMeleeSwingsPerGame: round1(totalSwings / g),
          meleeSwingsByKind: {
            claw: round2(a.meleeSwingsByKind.claw / g),
            pan: round2(a.meleeSwingsByKind.pan / g),
            pillow: round2(a.meleeSwingsByKind.pillow / g),
            scratcher: round2(a.meleeSwingsByKind.scratcher / g),
          },
          meleeHitsPerGame: round1(a.meleeHits / g),
          meleeHitRatePct: pct(a.meleeHits, totalSwings),
          meleeCombatWhiffsPerGame: round2(a.meleeCombatWhiffs / g),
          meleeCombatWhiffRatePct: pct(a.meleeCombatWhiffs, totalSwings),
          avgShotsFiredPerGame: round1(totalShots / g),
          shotsNormalPerGame: round1(a.shotsNormal / g),
          shotsPowerPerGame: round2(a.shotsPower / g),
          shotsMegaPerGame: round2(a.shotsMega / g),
          projectileMetrics: {
            springHitRatePct: pct(a.springHitsNormal + a.springHitsPower + a.springHitsMega, totalShots),
            normalSpringHitRatePct: pct(a.springHitsNormal, a.shotsNormal),
            powerShotHitRatePct: pct(a.springHitsPower, a.shotsPower),
            megaShotHitRatePct: pct(a.springHitsMega, a.shotsMega),
            pillowThrowHitRatePct: pct(a.pillowThrownHits, a.itemThrows.pillow),
            dishHitRatePct: pct(a.dishHits, a.itemThrows.plate + a.itemThrows.bowl),
          },
          patchMetrics: {
            dashPunishInflictedPerGame: round2(a.dashPunishInflicted / g),
            dashPunishTakenPerGame: round2(a.dashPunishTaken / g),
            highToLowMeleeHitsPerGame: round2(a.highToLowMeleeHits / g),
            lowToHighMeleeBlockedPerGame: round2(a.lowToHighMeleeBlocked / g),
            shieldBlocksPerGame: round2(a.shieldBlocks / g),
          },
          megaSpringPickupsPerGame: round2(a.megaSpringPickups / g),
          normalSpringPickupsPerGame: round2(a.normalSpringPickups / g),
          avgDashesPerGame: round1(a.dashes / g),
          avgJumpsPerGame: round1(a.jumps / g),
          hitsTakenByCausePerGame: scaleObj(a.hitsTakenByCause, 2),
          hitsLandedByCausePerGame: scaleObj(a.hitsLandedByCause, 2),
          damageTakenByCausePerGame: scaleObj(a.damageTakenByCause, 1),
          damageLandedByCausePerGame: scaleObj(a.damageLandedByCause, 1),
          firstBloodRatePct: pct(a.firstBloodGames, a.firstBloodGames + a.firstBloodLostGames),
          firstBloodWinPct: pct(a.firstBloodWins, a.firstBloodGames),
          firstBloodLossWinPct: pct(a.firstBloodLostWins, a.firstBloodLostGames),
          earlyKoBefore10sPerGame: round2(a.earlyKoBefore10s / g),
          ultDeniedDeathsTotal: a.ultDeniedDeaths,
          deathsByBreed: Object.fromEntries(
            Object.entries(a.deathsByBreed).sort(
              (x, y) => y[1].earlyDeaths - x[1].earlyDeaths || y[1].deaths - x[1].deaths
            )
          ),
          avgEnergyPct: pct(a.energyFracSum, a.aliveTicks),
          lowEnergyTimePct: pct(a.lowEnergyTicks, a.aliveTicks),
          zoomiesTimePct: pct(a.zoomiesTicks, a.aliveTicks),
          shieldTimePct: pct(a.shieldTicks, a.aliveTicks),
          avgTeamSpreadPx: a.teamSpreadSamples > 0 ? Math.round(a.teamSpreadSum / a.teamSpreadSamples) : 0,
          isolated1v2RatePct: pct(a.isolatedBrawlTicks, a.totalBrawlTicks),
          revivesAttempted: a.revAttempt,
          revivesCompleted: a.revDone,
          revivesInterrupted: a.revInt,
          revivesInterruptedByHit: a.revIntByHit,
          revivesCancelledByMove: a.revIntByCancel,
          revivesCancelledEarly: a.revIntCancelEarly,
          revivesCancelledLate: a.revIntCancelLate,
          reviveSuccessPct: pct(a.revDone, a.revAttempt),
          mealsPerGame: round2(a.meals / g),
          wellFedPct: pct(a.wellFedTicks, a.aliveTicks),
          feederEatSecPerGame: round2(a.feederEatTicks / 60 / g),
          treatEatSecPerGame: round2(a.treatEatTicks / 60 / g),
          canEatSecPerGame: round2(a.canEatTicks / 60 / g),
          healPackSecPerGame: round2(a.healPackTicks / 60 / g),
          healPackExpiredTotal: a.healPackExpired,
          healPackExpiredNeedy: a.healPackExpiredNeedy,
          healPackExpiredFullTeam: a.healPackExpiredFullTeam,
          spaceHeaterSecPerGame: round2(a.spaceHeaterTicks / 60 / g),
          avgSkillCastsPerGame: round2(a.ults / g),
          ultCastsBySkill: a.ultCastsBySkill,
          ultMetrics: {
            laserHooked: a.laserHooked,
            laserCrashes: a.laserCrashes,
            laserCrashRatePct: pct(a.laserCrashes, a.laserHooked),
            bunnyGrabs: a.bunnyGrabs,
            bunnyWhiffs: a.bunnyWhiffs,
            bunnyGrabRatePct: pct(a.bunnyGrabs, a.bunnyGrabs + a.bunnyWhiffs),
            hissBlasts: a.hissBlasts,
            hissHits: a.hissHits,
            rampageSlams: a.rampageSlams,
            rampageSlamHits: a.rampageSlamHits,
            roombaZapped: a.roombaZapped,
          },
          kitchenItemsPickedPerGame: round2(a.kitchenPicks / g),
          itemPickupsPerGame: {
            pan: round2(a.itemPickups.pan / g),
            plate: round2(a.itemPickups.plate / g),
            bowl: round2(a.itemPickups.bowl / g),
            pillow: round2(a.itemPickups.pillow / g),
            can: round2(a.itemPickups.can / g),
          },
          rackPlatePickupsPerGame: round2(a.rackPlatePickups / g),
          itemThrowsPerGame: {
            pan: round2(a.itemThrows.pan / g),
            plate: round2(a.itemThrows.plate / g),
            bowl: round2(a.itemThrows.bowl / g),
            pillow: round2(a.itemThrows.pillow / g),
            can: round2(a.itemThrows.can / g),
          },
          pillowWallSplatsInflictedPerGame: round2(a.pillowWallSplatsInflicted / g),
          pillowWallSplatsTakenPerGame: round2(a.pillowWallSplatsTaken / g),
          boxesBrokenPerGame: round2(a.boxesBroken / g),
          highPerchBoxesBrokenPerGame: round2(a.highPerchBoxesBroken / g),
          showerBoxesBrokenPerGame: round2(a.showerBoxesBroken / g),
          propsBrokenPerGame: round2(a.propsBroken / g),
          propStunHitsInflictedPerGame: round2(a.propStunHitsInflicted / g),
          cansOpenedPerGame: round2(a.cansOpened / g),
          seesawLaunchesPerGame: round2(a.seesawLaunches / g),
          bathroom: {
            games: a.bathGames,
            avgWetness: a.bathAliveTicks > 0 ? round2(a.bathWetSum / a.bathAliveTicks) : 0,
            wet2PlusTimePct: pct(a.bathWet2PlusTicks, a.bathAliveTicks),
            wet3TimePct: pct(a.bathWet3Ticks, a.bathAliveTicks),
            refillTimePct: pct(a.bathRefillTicks, a.bathAliveTicks),
            refillsPerGame: a.bathGames > 0 ? round2(a.bathRefills / bg) : 0,
            powerShotsPerGame: a.bathGames > 0 ? round2(a.bathPowerShots / bg) : 0,
            dryerTimePct: pct(a.bathDryerTicks, a.bathAliveTicks),
            fluffsPerGame: a.bathGames > 0 ? round2(a.bathFluffs / bg) : 0,
            matTimePct: pct(a.bathMatTicks, a.bathAliveTicks),
            slipperyTimePct: pct(a.bathSlipperyTicks, a.bathAliveTicks),
            showerTimePct: pct(a.bathShowerTicks, a.bathAliveTicks),
          },
          snowBackyard: {
            games: a.snowGames,
            snowTimePct: pct(a.snowOnTicks, a.snowAliveTicks),
            chilledTimePct: pct(a.snowChilledTicks, a.snowAliveTicks),
            grillTimePct: pct(a.snowGrillTicks, a.snowAliveTicks),
            deckTimePct: pct(a.snowDeckTicks, a.snowAliveTicks),
            furnitureTimePct: pct(a.snowFurnitureTicks, a.snowAliveTicks),
            inHeaterTimePct: pct(a.snowInHeaterTicks, a.snowAliveTicks),
            snowballsPackedPerGame: a.snowGames > 0 ? round2(a.snowPacked / sg) : 0,
            snowballsPackedInHeaterPerGame: a.snowGames > 0 ? round2(a.snowPackedInHeater / sg) : 0,
          },
          treehouse: {
            games: a.treehouseGames,
            canopyReachPct: pct(a.treehouseCanopyReached, a.treehouseGames),
            canopyTimePct: pct(a.canopyTicks, a.treehouseAliveTicks),
            seesawLaunchesPerGame: a.treehouseGames > 0 ? round2(a.seesawLaunches / tg) : 0,
            seesawLowSlamsPerGame: a.treehouseGames > 0 ? round2(a.seesawLowSlams / tg) : 0,
            seesawWaveHitsPerGame: a.treehouseGames > 0 ? round2(a.seesawWaveHits / tg) : 0,
            seesawWaveStunsPerGame: a.treehouseGames > 0 ? round2(a.seesawWaveStuns / tg) : 0,
            seesawShieldsGrantedPerGame: a.treehouseGames > 0 ? round2(a.seesawShieldsGranted / tg) : 0,
            ladderStartsPerGame: a.treehouseGames > 0 ? round2(a.ladderStarts / tg) : 0,
            ladderCompletesPerGame: a.treehouseGames > 0 ? round2(a.ladderCompletes / tg) : 0,
            ladderDropsPerGame: a.treehouseGames > 0 ? round2(a.ladderDrops / tg) : 0,
            canopyMegaSpringsPerGame: a.treehouseGames > 0 ? round2(a.canopyMegaSprings / tg) : 0,
            canopyBoxesPerGame: a.treehouseGames > 0 ? round2(a.canopyBoxes / tg) : 0,
            canopyFallsPerGame: a.treehouseGames > 0 ? round2(a.canopyFalls / tg) : 0,
          },
        };
      })
      .sort((a, b) => b.winPct - a.winPct || b.games - a.games);

  const report: ProfileReport = {
    replaysAnalyzed: entries.length,
    teams: finalizeMap(accByTeam),
  };
  if (includeByMap) {
    report.byMap = Object.fromEntries(
      [...accByMap.entries()].map(([mapId, mapAcc]) => [mapId, finalizeMap(mapAcc)])
    );
  }
  return report;
}

/**
 * Re-simulates a batch of ReplayFiles with full CoreEvent instrumentation to extract deep
 * combat, economy, ultimate, and map-mechanic telemetry per team (optionally split by map).
 */
export function profileReplays(
  replays: readonly ReplayFile[],
  optionsOrFocusTeam?: string | ProfileOptions
): ProfileReport {
  return mergeReplayProfileAccs(
    replays.map((r) => extractSingleReplayProfileAcc(r)),
    optionsOrFocusTeam
  );
}
