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

/** Default 3-map tournament pool (Courtyard / Living Room, Purr Playground, Treehouse Park). */
export const DEFAULT_TOURNAMENT_MAPS = ['courtyard', 'playground', 'treehouse'] as const;
export type TournamentMapId = (typeof DEFAULT_TOURNAMENT_MAPS)[number] | string;

/** Fixed simulation step rate (60 Hz). */
export const TOURNAMENT_DT = 1 / 60;

/** Number of breeds randomly banned before each 3v3 snake draft. */
export const DEFAULT_BAN_COUNT = 3;

/** Snake draft pick order as 0 (first-pick team) or 1 (second-pick team): A-B-B-A-A-B. */
export const SNAKE_DRAFT_ORDER: readonly (0 | 1)[] = [0, 1, 1, 0, 0, 1] as const;

/** Default per-match time limit in seconds before tie-break scoring. */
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
  readonly mapId: string;
  readonly arenaSize: ArenaSize;
  readonly arena: Readonly<ArenaMap>;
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
  readonly knockbackLockTimer: number;
  readonly dartCooldownTimer: number;
  readonly springHoldTime: number;
  readonly invulnTimer: number;
  readonly zoomiesTimer: number;
  readonly shieldTimer: number;
  readonly healPackRemaining: number;
  readonly healPackMax: number;
  readonly healPackTimer: number;
  readonly healPackDuration: number;
  readonly megaShotCharges: number;
  readonly megaShotMax: number;
  readonly isEating: boolean;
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

/** Partial control frame returned per cat; omitted fields default safely to neutral/false. */
export type PartialControlFrame = Partial<PlayerControlFrame>;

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
  /** Record full replay frames (default true). */
  recordReplay?: boolean;
  /** Optional GameConfig overrides. */
  configOverrides?: Partial<GameConfig>;
  /** Consecutive errors/timeouts before forfeiting a team (default 60 ticks = 1s). */
  maxConsecutiveFaults?: number;
  /** Soft single-tick budget in ms (logged as warning if exceeded, default 50ms). */
  tickTimeLimitMs?: number;
}
