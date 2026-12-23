/**
 * Shared internal context passed from `GameEngine` to extracted `src/core/` gameplay modules.
 *
 * Keeping cross-module calls on `CoreContext` avoids circular imports and preserves dynamic
 * dispatch on `GameEngine` methods (such as `damagePlayer`, which `tournament/lab/metrics.ts`
 * wraps on the engine instance to track damage sources).
 */
import type { ResolvedBreedStats } from './breedStats';
import type { BunnyKickRuntimeState, HairballStormState } from './constants';
import type { CoreEvent, HitCause, MeleeContact } from './events';
import type { FurnitureSurfaceInfo } from './arena';
import type { SeesawEntity } from './maps/treehouse';
import type { SprinklerEntity } from '../maps/backyard';
import type { WaterParkRuntime } from '../maps/waterparkRuntime';
import type {
  ArenaMap,
  AutomaticFeederEntity,
  BombEntity,
  BreakableBoxEntity,
  CatBuffKind,
  DartProjectile,
  GameConfig,
  HairballEntity,
  KitchenItem,
  KitchenKind,
  MagicTomeEntity,
  PeePuddle,
  PlayerControlFrame,
  PlayerId,
  PlayerState,
  PushablePropEntity,
  ShadowCloneState,
  SpaceHeaterEntity,
  TeamId,
  TreatStickEntity,
  Vec2,
} from './types';

export interface SpringLaunchAimResult {
  angle: number;
  targetZ: number | null;
  distance: number;
  cone: number;
  delta: number;
}

export interface CoreContext {
  // Core world & match state
  config: GameConfig;
  arena: ArenaMap;
  playerCount: number;
  players: PlayerState[];
  kitchenItems: KitchenItem[];
  rackRestockTimers: Record<string, number>;
  rackRestockLeftById: Map<string, number>;
  darts: DartProjectile[];
  bombs: BombEntity[];
  treats: TreatStickEntity[];
  feeder: AutomaticFeederEntity | null;
  sprinklers: SprinklerEntity[];
  seesaws: SeesawEntity[];
  boxes: BreakableBoxEntity[];
  pushableProps: PushablePropEntity[];
  tomes: MagicTomeEntity[];
  hairballs: HairballEntity[];
  peePuddles: PeePuddle[];
  spaceHeaters: SpaceHeaterEntity[];
  shadowClones: ShadowCloneState[];
  readonly waterPark: WaterParkRuntime;

  simTime: number;
  winnerId: PlayerId | 'draw' | null;
  teams: (TeamId | null)[];
  teamWins: [number, number];
  winnerTeam: TeamId | null;
  lastHitBy: (PlayerId | null)[];
  furnitureSurfaces: FurnitureSurfaceInfo[];

  // Spawner & cooldown timers
  bombSpawnTimer: number;
  boxSpawnTimer: number;
  propSpawnTimer: number;
  springSpawnTimer: number;
  treehouseMegaSpringTimer: number;
  treatRefillTimer: number;
  feederPourParticleTimer: number;
  wallBumpCooldown: number[];
  koAnnounced: boolean[];

  // Per-ultimate runtime trackers
  stormState: (HairballStormState | null)[];
  peeStingTimer: number[];
  hissBlastDone: boolean[];
  rampageRoarDone: boolean[];
  rampageSlamDone: boolean[];
  yowlBeat1Done: boolean[];
  yowlRallyDone: boolean[];
  heaterPlaceDone: boolean[];
  heaterPulseTimer: number[];
  bunnyState: (BunnyKickRuntimeState | null)[];
  laserFlickVel: Vec2[];
  laserSteerAngle: number[];
  laserClickOnDone: boolean[];
  laserClickOffDone: boolean[];
  roombaBumpCooldown: number[][];

  // RNG, IDs & presentation event emission
  rand(): number;
  visualRand(): number;
  allocEntityId(): number;
  emit(ev: CoreEvent): void;
  triggerCombatHitstop(durationSec: number): void;

  // Team / stat / damage queries & cross-subsystem hooks
  isTeamMode(): boolean;
  areEnemies(a: PlayerState, b: PlayerState): boolean;
  areEnemyIds(a: PlayerId, b: PlayerId): boolean;
  getPlayerStats(p: PlayerState): ResolvedBreedStats;
  getEnergyStatScale(p: PlayerState): number;
  getEnergyPassiveSkillScale(p: PlayerState): number;
  canAffordDash(p: PlayerState): boolean;
  getZoomiesMultiplier(p: PlayerState): number;
  getEffectiveStatScale(p: PlayerState): number;
  getEffectiveSpeedScale(p: PlayerState): number;
  incomingDamage(p: PlayerState, rawDamage: number): number;
  extraFoodPlayers(): number;

  // Dynamic-dispatch gameplay hooks (kept on GameEngine for lab/metric compatibility)
  damagePlayer(
    target: PlayerState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    attacker?: PlayerState,
    contact?: MeleeContact
  ): void;
  damageShadowClone(
    clone: ShadowCloneState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    attacker?: PlayerState,
    contact?: MeleeContact
  ): void;
  recordMeleeImpact(attacker: PlayerState, target: PlayerState, contact: MeleeContact): void;
  findNearestLivingEnemy(source: PlayerState, fromPos?: Vec2): PlayerState | null;
  meleeRangeOf(p: PlayerState): number;
  meleeArcOf(p: PlayerState): number;
  isScratcherSwinger(p: PlayerState): boolean;
  swingsPan(p: PlayerState): boolean;
  swingsPillow(p: PlayerState): boolean;
  isMeleeInConeAndLOS(attacker: PlayerState, target: PlayerState): boolean;
  hasEnemyInMeleeStrikeZone(p: PlayerState, facing: number): boolean;
  shouldUseFullWhiffRecovery(p: PlayerState): boolean;
  startMeleeAttack(attacker: PlayerState): void;

  // Food / support / item / skill / map hooks
  stopHealing(p: PlayerState, silent?: boolean): void;
  tickHealPackExpiry(p: PlayerState, dt: number): void;
  shouldDeferMeleeForHealPack(p: PlayerState, frame: PlayerControlFrame): boolean;
  resolvePlayerHealing(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean;
  interruptRevive(reviver: PlayerState, byEnemy: boolean): void;
  resolvePlayerRevive(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean;
  getTreatTipPos(treat: TreatStickEntity): Vec2;
  resolvePlayerEating(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): { targetPos: Vec2; idealDist: number; kind: 'treat' | 'feeder' | 'can' } | null;
  grantTomeBuff(
    playerId: PlayerId,
    buff: CatBuffKind,
    opts?: {
      durationOverride?: number;
      bonusPctOverride?: number;
      silent?: boolean;
      skipBoatShare?: boolean;
    }
  ): void;
  breakBox(box: BreakableBoxEntity, attacker?: PlayerState): void;
  detonateBombById(bombId: number, detonator?: PlayerState): void;
  isCatOnPropSurface(cat: PlayerState, prop: PushablePropEntity): boolean;
  swatPushableProp(prop: PushablePropEntity, attacker: PlayerState): void;
  isNearFeeder(pt: Vec2, extraPad: number): boolean;
  addSkillMeter(p: PlayerState, amount: number, ignoreHeater?: boolean): void;
  updateSkill(p: PlayerState, frame: PlayerControlFrame, dt: number): { casting: boolean; jump: boolean };
  endSkill(p: PlayerState, suppressRoombaEndSound?: boolean): void;
  scarePee(p: PlayerState, isCast?: boolean): void;
  unhookLaser(o: PlayerState, mashed: boolean): void;
  updateLaserVictim(p: PlayerState, raw: PlayerControlFrame, dt: number): PlayerControlFrame | null;
  checkLaserCrash(p: PlayerState, vxBefore: number, vyBefore: number): void;

  // Projectiles & kitchen items hooks
  collidesWithSolidObstacle(pos: Vec2, radius: number, z?: number, launchZ?: number): boolean;
  clearAimState(p: PlayerState): void;
  armThrowMoveLock(p: PlayerState, angle: number): void;
  throwMoveLocked(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean;
  springInput(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number,
    blocked: boolean
  ): 'tap' | 'aim' | 'throw' | 'pack' | null;
  springLaunchAim(
    attacker: PlayerState,
    precision: boolean,
    range?: number,
    baseAngle?: number,
    powerShot?: boolean,
    charge?: number,
    isSpring?: boolean,
    lobToLowerAllies?: boolean,
    shotRadius?: number
  ): SpringLaunchAimResult;
  steerQuickThrow(
    shot: Pick<DartProjectile, 'angle' | 'pos' | 'z' | 'homingTurnedRad'>,
    owner: PlayerState | undefined,
    range: number,
    dt: number,
    rateScale?: number,
    coneRad?: number,
    maxBendRad?: number
  ): PlayerState | null;
  performDartAttack(
    attacker: PlayerState,
    precision: boolean,
    heading: number,
    powerShot: boolean,
    charge?: number
  ): void;
  tryPickUpKitchenItem(p: PlayerState, held: boolean, facing: number): boolean;
  startKitchenToss(p: PlayerState, precision: boolean, charge?: number): void;
  dishAim(
    p: PlayerState,
    precision: boolean,
    baseAngle?: number,
    kind?: KitchenKind,
    charge?: number
  ): { angle: number; range: number; targetDistance: number; targetHeight: number };

  // Treehouse ladder hooks
  tryStartLadderClimb(p: PlayerState, aim: Vec2): boolean;
  advanceLadderClimb(p: PlayerState, frame: PlayerControlFrame, dt: number): void;
  dropOffLadder(p: PlayerState): void;
}
