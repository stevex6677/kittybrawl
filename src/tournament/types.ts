import type {
  ArenaMap,
  ArenaSize,
  AutomaticFeederEntity,
  BombEntity,
  BreakableBoxEntity,
  BunnyKickPhase,
  CatBreed,
  CatSkillKind,
  DartProjectile,
  GameConfig,
  HairballEntity,
  HissWave,
  KitchenItem,
  MagicTomeEntity,
  PeePuddle,
  PlayerControlFrame,
  PlayerId,
  PlayerTunnelState,
  PushablePropEntity,
  SlamWave,
  SpaceHeaterEntity,
  TeamId,
  TreatStickEntity,
  Vec2,
  YowlWave,
} from '../types';
import type { SeesawEntity, PlayerTreehouseState } from '../treehouse';

export type {
  ArenaMap,
  ArenaSize,
  CatBreed,
  CatSkillKind,
  GameConfig,
  PlayerControlFrame,
  PlayerId,
  TeamId,
  Vec2,
};

/** All 10 playable cat breeds in Kitty Brawl. */
export const ALL_BREEDS: readonly CatBreed[] = [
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
] as const;

/** Default 6-map tournament pool (Living Room, Bedroom, Kitchen, Bathroom, Snowy Backyard, Treehouse Park). */
export const DEFAULT_TOURNAMENT_MAPS = [
  'living-room',
  'bedroom',
  'kitchen',
  'bathroom',
  'snow-backyard',
  'treehouse',
] as const;
export type TournamentMapId = (typeof DEFAULT_TOURNAMENT_MAPS)[number] | string;

/** Fixed simulation step rate (60 Hz). */
export const TOURNAMENT_DT = 1 / 60;

/** Number of breeds randomly banned before each 3v3 snake draft. */
export const DEFAULT_BAN_COUNT = 3;

/** Snake draft pick order as 0 (first-pick team) or 1 (second-pick team): A-B-B-A-A-B. */
export const SNAKE_DRAFT_ORDER: readonly (0 | 1)[] = [0, 1, 1, 0, 0, 1] as const;

/** Default per-match time limit in seconds before tie-break scoring (tournament only). */
export const DEFAULT_MAX_MATCH_SECONDS = 90;

/** Default arena size for 3v3 matches. */
export const DEFAULT_ARENA_SIZE: ArenaSize = 'large';

/** Player slot mapping: Red (team 0) = slots 0, 2, 4; Blue (team 1) = slots 1, 3, 5. */
export const TEAM_SLOTS: Readonly<Record<TeamId, readonly PlayerId[]>> = {
  0: [0, 2, 4],
  1: [1, 3, 5],
} as const;

export interface DraftStepRecord {
  step: number;
  team: TeamId;
  breed: CatBreed;
  reason?: string;
  valid: boolean;
  fallbackUsed?: boolean;
  error?: string;
  elapsedMs: number;
}

export interface DraftState {
  /**
   * `'series'` when drafting a single fixed lineup for the entire `mapPool`,
   * or a specific map ID when drafting for a single-map match.
   */
  readonly mapId: string;
  /** All map IDs that this drafted lineup will play (all 6 maps in series mode, or `[mapId]` in single-map mode). */
  readonly mapPool: readonly string[];
  readonly arenaSize: ArenaSize;
  /** Primary arena snapshot (first map in `mapPool` during series draft, or the single map). */
  readonly arena: Readonly<ArenaMap>;
  /** Read-only ArenaMap snapshots for every map in `mapPool`, keyed by map ID. */
  readonly arenas: Readonly<Record<string, Readonly<ArenaMap>>>;
  readonly myTeam: TeamId;
  readonly firstPickTeam: TeamId;
  readonly bannedBreeds: readonly CatBreed[];
  readonly myPicks: readonly CatBreed[];
  readonly enemyPicks: readonly CatBreed[];
  readonly availableBreeds: readonly CatBreed[];
  /** 0..5 index in the 6-pick snake draft. */
  readonly pickIndex: number;
  /** TeamId sequence of length 6 (e.g. [0,1,1,0,0,1] or [1,0,0,1,1,0]). */
  readonly pickOrder: readonly TeamId[];
  readonly history: readonly DraftStepRecord[];
}

export interface DraftPickResult {
  breed: CatBreed;
  reason?: string;
}

/** Public, read-only Bubble Bathroom per-cat wetness & traction state. */
export interface ObservedBathState {
  /** Current wetness droplet stacks (0..3). */
  readonly wet: number;
  /** Seconds remaining before the current droplet dries on its own. */
  readonly remaining: number;
  /** Fractional progress [0..1] toward refilling the next water shot at a refill ring. */
  readonly refill: number;
  /** Fractional progress [0..1] toward shedding a droplet under a hair dryer. */
  readonly drying: number;
  readonly sliding: boolean;
  readonly coasting: boolean;
  readonly nearDryer: boolean;
  readonly fluff: number;
  readonly recoil: number;
}

/** Public, read-only Snowy Backyard per-cat cold exposure & snowball crafting state. */
export interface ObservedSnowBackyardState {
  /** True when paws are standing on ground snow (cold exposure + can pack snowballs). */
  readonly onSnow: boolean;
  /** True when inside the outdoor BBQ grill's warm heat circle. */
  readonly nearGrill: boolean;
  /** Continuous seconds spent on ground snow (builds toward frost tiers 1..3; decays when warming up). */
  readonly coldExposure: number;
  /** Frost tier 0..3 (increases cold HP drain on snow & slows movement). */
  readonly frostLevel: number;
  /** True once coldExposure >= SNOW_BACKYARD.graceTime and cold HP drain is active on snow. */
  readonly chilled: boolean;
  /** True while actively holding Spring (neutral stick) on snow to pack snowballs. */
  readonly packing: boolean;
  /** 0..1 progress toward crafting the next snowball. */
  readonly packProgress: number;
}

/**
 * Public, read-only view of a cat in the arena.
 * Enemy Yolo shadow clones are serialized with the exact same structure and mirrored
 * status bars as real Yolo so no hidden information is leaked to competitors.
 */
export interface ObservedCat {
  /** Stable identifier for this observed entity within the observation. */
  readonly id: PlayerId;
  readonly team: TeamId;
  readonly breed: CatBreed;
  readonly alive: boolean;
  readonly pos: Readonly<Vec2>;
  readonly vel: Readonly<Vec2>;
  readonly z: number;
  readonly vz: number;
  readonly groundZ: number;
  readonly radius: number;
  readonly facingAngle: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly energy: number;
  readonly maxEnergy: number;
  readonly springs: number;
  readonly jumpPhase: 'grounded' | 'crouch' | 'airborne' | 'land';
  readonly jumpCooldownTimer: number;
  readonly dashTimer: number;
  readonly dashCooldownTimer: number;
  readonly meleePhase: 'idle' | 'windup' | 'active' | 'recover';
  readonly meleePhaseTimer: number;
  readonly meleeCooldownTimer: number;
  readonly hitstunTimer: number;
  readonly stunTimer: number;
  readonly knockbackLockTimer: number;
  readonly dartCooldownTimer: number;
  readonly springHoldTime: number;
  readonly invulnTimer: number;
  readonly zoomiesTimer: number;
  readonly zoomiesBonusPct: number;
  readonly shieldTimer: number;
  readonly healPackRemaining: number;
  readonly healPackMax: number;
  readonly healPackTimer: number;
  readonly healPackDuration: number;
  readonly megaShotCharges: number;
  readonly megaShotMax: number;
  readonly isEating: boolean;
  readonly eatingCan: boolean;
  readonly isHealing: boolean;
  readonly healTargetId: PlayerId | null;
  readonly reviveTargetId: PlayerId | null;
  readonly reviveProgress: number;
  readonly revivedById: PlayerId | null;
  readonly skillMeter: number;
  readonly skillActive: CatSkillKind | null;
  readonly skillTimer: number;
  readonly skillDuration: number;
  readonly reversedTimer: number;
  readonly peeSoakTimer: number;
  readonly hairballSlowTimer: number;
  readonly shadowSmokeSlowTimer: number;
  readonly laserDot: Readonly<Vec2> | null;
  readonly laserDotZ: number | null;
  readonly laserHookedBy: PlayerId | null;
  readonly laserStruggle: number;
  readonly laserDazeTimer: number;
  readonly bunnyKickPhase: BunnyKickPhase;
  readonly bunnyKickTarget: PlayerId | null;
  readonly bunnyGrabbedBy: PlayerId | null;
  readonly tunnelState: Readonly<PlayerTunnelState> | null;
  readonly tunnelCooldown: number;
  readonly trampolineCooldown: number;
  readonly holdingKitchenItem: {
    readonly kind: KitchenItem['kind'];
    readonly foodAmount: number;
    readonly state: KitchenItem['state'];
  } | null;
  readonly bath?: ObservedBathState;
  readonly snowBackyard?: ObservedSnowBackyardState;
  readonly treehouse?: Readonly<PlayerTreehouseState>;
}

/** Read-only per-tick arena snapshot provided to a TeamAgent. */
export interface TeamObservation {
  readonly tick: number;
  readonly simTime: number;
  readonly dt: number;
  readonly maxSeconds: number;
  readonly mapId: string;
  readonly arenaSize: ArenaSize;
  readonly arena: Readonly<ArenaMap>;
  readonly config: Readonly<GameConfig>;
  readonly myTeam: TeamId;
  readonly myCats: readonly ObservedCat[];
  /** Visible opposing cats (includes disguised enemy Yolo shadow clones when active). */
  readonly enemyCats: readonly ObservedCat[];
  readonly darts: readonly Readonly<DartProjectile>[];
  readonly bombs: readonly Readonly<BombEntity>[];
  readonly treats: readonly Readonly<TreatStickEntity>[];
  /** Live automatic feeder state (use `feeder.pos`/`feeder.bowlPos` rather than `arena.feeder.pos` on maps with `mirrorPos`). */
  readonly feeder: Readonly<AutomaticFeederEntity> | null;
  readonly boxes: readonly Readonly<BreakableBoxEntity>[];
  readonly pushableProps: readonly Readonly<PushablePropEntity>[];
  readonly tomes: readonly Readonly<MagicTomeEntity>[];
  readonly kitchenItems: readonly Readonly<KitchenItem>[];
  readonly seesaws: readonly Readonly<SeesawEntity>[];
  readonly hairballs: readonly Readonly<HairballEntity>[];
  readonly peePuddles: readonly Readonly<PeePuddle>[];
  readonly spaceHeaters: readonly Readonly<SpaceHeaterEntity>[];
  readonly hissWaves: readonly Readonly<HissWave>[];
  readonly slamWaves: readonly Readonly<SlamWave>[];
  readonly yowlWaves: readonly Readonly<YowlWave>[];
}

/** Optional lightweight per-cat decision metadata for local debugging (`--trace`). */
export interface CatDebugTrace {
  /** Short task/state tag (e.g. 'bath-dry', 'revive', 'combat:kite'). */
  task?: string;
  /** Optional focused target slot/entity ID. */
  targetId?: PlayerId | null;
  /** Optional short diagnostic note (e.g. 'wet=3', 'hp<45%'). */
  note?: string;
}

/**
 * Partial control frame returned per cat; omitted fields default safely to neutral/false.
 * Optional `debug` metadata is stripped before GameEngine physics (zero determinism impact)
 * and only recorded in replays when `recordDebugTraces` (`--trace`) is enabled.
 */
export type PartialControlFrame = Partial<PlayerControlFrame> & {
  debug?: CatDebugTrace | string;
};

/** Sparse change-only debug trace entry stored in replay JSON when `--trace` is enabled. */
export interface ReplayDebugTraceEntry {
  /** 1-indexed simulation tick matching `inspect` / `timeline` ticks. */
  tick: number;
  playerId: PlayerId;
  task?: string;
  targetId?: PlayerId | null;
  note?: string;
}

/** Map from player slot ID (matching myCats[i].id) to control frame for this tick. */
export type TeamControlOutput = Record<PlayerId, PartialControlFrame>;

export interface MatchStartInfo {
  readonly matchId: string;
  readonly seed: number;
  readonly mapId: string;
  readonly arenaSize: ArenaSize;
  readonly arena: Readonly<ArenaMap>;
  readonly myTeam: TeamId;
  readonly mySlots: readonly PlayerId[];
  readonly enemySlots: readonly PlayerId[];
  readonly myBreeds: readonly CatBreed[];
  readonly enemyBreeds: readonly CatBreed[];
  readonly draft: DraftRecord;
}

export interface CatMatchStats {
  playerId: PlayerId;
  team: TeamId;
  breed: CatBreed;
  finalHp: number;
  maxHp: number;
  alive: boolean;
  damageDealt: number;
  damageTaken: number;
  healingDone: number;
  /** Revives this cat helped finish (every teammate licking at the end gets one) */
  revivesCompleted: number;
  skillsCast: number;
  boxesBroken: number;
  tomesPicked: number;
  koCount: number;
}

export interface TeamMatchStats {
  team: TeamId;
  agentId: string;
  agentName: string;
  aliveCount: number;
  remainingHpFraction: number;
  totalDamageDealt: number;
  totalDamageTaken: number;
  totalHealingDone: number;
  totalRevivesCompleted: number;
  totalSkillsCast: number;
  totalBoxesBroken: number;
  totalTomesPicked: number;
  avgDecisionMs: number;
  maxDecisionMs: number;
  faultCount: number;
}

export interface DraftRecord {
  banCount: number;
  bannedBreeds: CatBreed[];
  firstPickTeam: TeamId;
  pickOrder: TeamId[];
  steps: DraftStepRecord[];
  teamBreeds: [CatBreed[], CatBreed[]];
}

export type MatchEndReason = 'ko' | 'timeout' | 'draw' | 'forfeit';

export interface MatchSummary {
  matchId: string;
  createdAt: string;
  seed: number;
  simSeed: number;
  mapId: string;
  mapName: string;
  arenaSize: ArenaSize;
  maxSeconds: number;
  winnerTeam: TeamId | null;
  winnerAgentId: string | null;
  reason: MatchEndReason;
  durationSec: number;
  ticks: number;
  draft: DraftRecord;
  teams: [TeamMatchStats, TeamMatchStats];
  cats: CatMatchStats[];
  violations: string[];
}

/**
 * Compact per-cat control frame tuple stored in replay files:
 * [flags, aimX, aimY, dirX, dirY, rawX, rawY]
 * Omitting trailing defaults keeps full 90s 3v3 replays under ~600 KB.
 */
export type CompactFrame =
  | [number]
  | [number, number, number]
  | [number, number, number, number, number]
  | [number, number, number, number, number, number, number];

export interface ReplayTeamMeta {
  team: TeamId;
  id: string;
  name: string;
  slots: PlayerId[];
  breeds: CatBreed[];
}

export interface ReplayFile {
  version: 1;
  matchId: string;
  createdAt: string;
  seed: number;
  simSeed: number;
  mapId: string;
  mapName: string;
  arenaSize: ArenaSize;
  dt: number;
  maxSeconds: number;
  config: GameConfig;
  teams: [ReplayTeamMeta, ReplayTeamMeta];
  draft: DraftRecord;
  summary: MatchSummary;
  /** Indexed by [tick][playerId] (6 players per tick). */
  frames: CompactFrame[][];
  /**
   * Optional sparse change-only AI debug trace recorded only when `--trace` / `recordDebugTraces`
   * is enabled (omitted in official tournament replays; ignored by GameEngine).
   */
  debugTraces?: ReplayDebugTraceEntry[];
}

/**
 * Interface every competing 3v3 AI entry implements.
 */
export interface TeamAgent {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  pickCat(state: DraftState): CatBreed | DraftPickResult;
  onMatchStart?(info: MatchStartInfo): void;
  decide(obs: TeamObservation, dt: number): TeamControlOutput;
  onMatchEnd?(summary: MatchSummary): void;
}

/** Factory exported by each entry module (`tournament/entries/<id>/index.ts`). */
export type TeamAgentFactory = () => TeamAgent;

export interface MatchOptions {
  mapId?: string | 'random';
  mapPool?: readonly string[];
  arenaSize?: ArenaSize;
  seed?: number;
  maxSeconds?: number;
  banCount?: number;
  /** Optional explicit first-pick team (otherwise chosen deterministically from seed). */
  firstPickTeam?: TeamId;
  /**
   * Optional pre-completed DraftRecord (used by series matches where one draft
   * is played across all maps and Red/Blue swaps without re-drafting).
   */
  fixedDraft?: DraftRecord;
  /** Record full replay frames (default true). */
  recordReplay?: boolean;
  /**
   * Record sparse per-cat `frame.debug` annotations into `replay.debugTraces` (default false).
   * Requires `recordReplay !== false`. Never affects simulation physics or determinism.
   */
  recordDebugTraces?: boolean;
  /** Optional GameConfig overrides. */
  configOverrides?: Partial<GameConfig>;
  /** Consecutive errors/timeouts before forfeiting a team (default 60 ticks = 1s). */
  maxConsecutiveFaults?: number;
  /** Soft single-tick budget in ms (logged as warning if exceeded, default 50ms). */
  tickTimeLimitMs?: number;
}

export interface SeriesOptions {
  mapPool?: readonly string[];
  arenaSize?: ArenaSize;
  seed?: number;
  maxSeconds?: number;
  banCount?: number;
  /** Which entry (0 = Entry A, 1 = Entry B) gets first pick in this draft. */
  firstPickEntry?: 0 | 1;
  /** Play both Red and Blue sides on every map with the same drafted lineup (default true -> 12 games for 6 maps). */
  swapSides?: boolean;
  /** Optional fixed DraftRecord (skips snake draft; used by `--fixed-drafts` micro benchmarks). */
  fixedDraft?: DraftRecord;
  /** Record full replay frames for every game in the series (default false). */
  recordReplay?: boolean;
  /** Record sparse per-cat `frame.debug` annotations into saved replays (default false). */
  recordDebugTraces?: boolean;
  /** Optional GameConfig overrides. */
  configOverrides?: Partial<GameConfig>;
  maxConsecutiveFaults?: number;
  tickTimeLimitMs?: number;
}

export interface SeriesGameEntry {
  mapId: string;
  swapped: boolean;
  redEntry: 0 | 1;
  blueEntry: 0 | 1;
  summary: MatchSummary;
  replay: ReplayFile | null;
}

export interface SeriesResult {
  seed: number;
  mapPool: string[];
  firstPickEntry: 0 | 1;
  draft: DraftRecord;
  entryBreeds: [CatBreed[], CatBreed[]];
  games: SeriesGameEntry[];
  wins: [number, number];
  draws: number;
}

export interface FixedDraftSpec {
  id: string;
  label: string;
  teamA: readonly [CatBreed, CatBreed, CatBreed];
  teamB: readonly [CatBreed, CatBreed, CatBreed];
}

/** Curated balanced 6-unique-breed matchups for `--fixed-drafts` micro benchmarking (zero BP noise). */
export const PRESET_FIXED_DRAFTS: readonly FixedDraftSpec[] = [
  {
    id: 'meta-core',
    label: 'Mocha/Didi/Yolo vs Maki/Hana/Coco',
    teamA: ['mocha', 'didi', 'yolo'],
    teamB: ['maki', 'hana', 'coco'],
  },
  {
    id: 'sustain-vs-dive',
    label: 'Didi/Coco/Milky vs Mocha/Yolo/Momo',
    teamA: ['didi', 'coco', 'milky'],
    teamB: ['mocha', 'yolo', 'momo'],
  },
  {
    id: 'brawl-vs-control',
    label: 'Mocha/Maki/Pico vs Didi/Hana/Maodie',
    teamA: ['mocha', 'maki', 'pico'],
    teamB: ['didi', 'hana', 'maodie'],
  },
  {
    id: 'tempo-skirmish',
    label: 'Maki/Yolo/Milky vs Coco/Hana/Pico',
    teamA: ['maki', 'yolo', 'milky'],
    teamB: ['coco', 'hana', 'pico'],
  },
] as const;

export interface PairedSeriesResult {
  seed: number;
  mapPool: string[];
  /** [Entry A first-pick series (12 games), Entry B first-pick series (12 games)] */
  series: [SeriesResult, SeriesResult];
  wins: [number, number];
  draws: number;
  totalGames: number;
}
