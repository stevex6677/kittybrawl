import { BATH, bathState, updateBath, waterCharge } from './maps/bathroom';
import { createSeededRng, deriveSeed, type RngFn } from './rng';
import {
  BACKYARD,
  backyardWetState,
  createSprinklersForArena,
  updateBackyard,
  type SprinklerEntity,
} from '../maps/backyard';
import {
  SNOW_BACKYARD,
  snowBackyardState,
  updateSnowBackyard,
} from './maps/snowBackyard';
import {
  WATERPARK,
  waterParkPlayerState,
  type FishSchoolEntity,
  type KayakEntity,
  type WaterFishEntity,
  type WaterSplashEvent,
  type WhirlpoolRuntimeState,
} from '../maps/waterpark';
import { WaterParkRuntime } from '../maps/waterparkRuntime';
import {
  TREEHOUSE,
  createSeesawsForArena,
  playerTreehouseState,
  type SeesawEntity,
} from './maps/treehouse';
import {
  PILLOW_WALL_SPLAT_BOUNCE,
  PILLOW_WALL_SPLAT_COOLDOWN,
  PILLOW_WALL_SPLAT_DAMAGE,
  PILLOW_WALL_SPLAT_MIN_SPEED,
  PILLOW_WALL_SPLAT_STUN,
  kitchenItemsFor,
  resetKitchenItem,
} from './maps/kitchenItems';
import type { KitchenItem, KitchenKind } from './types';
import {
  ARENA_MAPS,
  BOUNDARY_HP_PERCENT_PER_SECOND,
  outsideArena,
  FurnitureSurfaceInfo,
  getArenaSpawns,
  getArenaVariants,
  getFurnitureSurfaces,
  getJumpableSurfaceAt,
  normalizeArenaId,
  WALL_THICKNESS,
  resolveCatRectCollision,
} from './arena';
import { getBreedStats, ResolvedBreedStats } from './breedStats';
import {
  AiDifficulty,
  ArenaMap,
  ArenaSize,
  AutomaticFeederEntity,
  BombEntity,
  BreakableBoxEntity,
  BuffPickupEvent,
  CatBreed,
  CatBuffKind,
  ClashEffect,
  DartProjectile,
  ExplosionEffect,
  FoodNoticeEvent,
  GameConfig,
  HairballEntity,
  HairballSplat,
  HissWave,
  SlamWave,
  PeePuddle,
  MagicTomeEntity,
  MAX_PLAYERS,
  Particle,
  PlayerControlFrame,
  PlayerId,
  PlayerState,
  PropBreakEvent,
  PushablePropEntity,
  ShadowCloneState,
  ShadowPoofEvent,
  ShieldBlockEvent,
  SlashEffect,
  SpaceHeaterEntity,
  TeamId,
  TreatStickEntity,
  Vec2,
  YowlWave,
} from './types';
import {
  isPlantedNow,
  ROOMBA_RIDE,
  SKILL_METER_MAX,
  skillForBreed,
} from './skills';
import {
  BOX_RADIUS,
  CAT_HEAD_COLLISION_OFFSET,
  CAT_HEAD_COLLISION_RADIUS,
  SPRING_MAX_CARRY,
  DART_RADIUS,
  DEFAULT_PLAYER_BREEDS,
  FEEDER_BOWL_SOFT_RADIUS,
  JUMP_LEDGE_SNAP_MARGIN,
  NEUTRAL_FRAME,
  PILLOW_SPLAT_SKILL_GAIN,
  PLAYER_RADIUS,
  SKILL_START_METER,
  SPRING_HOMING_CONE_RAD,
  SPRING_HOMING_MAX_BEND_RAD,
  SPRING_SPAWN_INTERVAL,
  SPRING_START_COUNT,
  START_ENERGY_FRAC,
  TREAT_REFILL_INTERVAL,
  WALL_BUMP_MIN_SPEED,
  normalizeAngle,
  type BunnyKickRuntimeState,
  type HairballStormState,
} from './constants';

import {
  applyPlayerDamage as applyPlayerDamageCore,
  findNearestLivingEnemy as findNearestLivingEnemyCore,
  hasEnemyInMeleeStrikeZone as hasEnemyInMeleeStrikeZoneCore,
  incomingDamage as incomingDamageCore,
  isMeleeInConeAndLOS as isMeleeInConeAndLOSCore,
  isScratcherSwinger as isScratcherSwingerCore,
  meleeArcOf as meleeArcOfCore,
  meleeRangeOf as meleeRangeOfCore,
  recordMeleeImpact as recordMeleeImpactCore,
  resolveMeleeCombat as resolveMeleeCombatCore,
  shouldUseFullWhiffRecovery as shouldUseFullWhiffRecoveryCore,
  startMeleeAttack as startMeleeAttackCore,
  swingsPan as swingsPanCore,
  swingsPillow as swingsPillowCore,
} from './combat';
import type { CoreContext } from './context';
import {
  canAffordDash as canAffordDashCore,
  clearReviveOnDowned as clearReviveOnDownedCore,
  createFeeder as createFeederCore,
  getEffectiveSpeedScale as getEffectiveSpeedScaleCore,
  getEffectiveStatScale as getEffectiveStatScaleCore,
  getEnergyPassiveSkillScale as getEnergyPassiveSkillScaleCore,
  getEnergyStatScale as getEnergyStatScaleCore,
  getTreatTipPos as getTreatTipPosCore,
  getZoomiesMultiplier as getZoomiesMultiplierCore,
  interruptRevive as interruptReviveCore,
  resolvePlayerEating as resolvePlayerEatingCore,
  resolvePlayerHealing as resolvePlayerHealingCore,
  resolvePlayerRevive as resolvePlayerReviveCore,
  placeTreat as placeTreatCore,
  restockTreats as restockTreatsCore,
  reviveDurationFor as reviveDurationForCore,
  shouldDeferMeleeForHealPack as shouldDeferMeleeForHealPackCore,
  stopHealing as stopHealingCore,
  tickHealPackExpiry as tickHealPackExpiryCore,
  triggerFeederDispense as triggerFeederDispenseCore,
  updateFeeder as updateFeederCore,
  updateTreats as updateTreatsCore,
} from './foodAndSupport';
import {
  breakBox as breakBoxCore,
  clearPlayerBuffs as clearPlayerBuffsCore,
  detonateBombById as detonateBombByIdCore,
  grantTomeBuff as grantTomeBuffCore,
  isCatOnPropSurface as isCatOnPropSurfaceCore,
  isNearFeeder as isNearFeederCore,
  spawnInitialCatLoftLoot as spawnInitialCatLoftLootCore,
  spawnInitialKitchenHighLoot as spawnInitialKitchenHighLootCore,
  spawnInitialPlaygroundHighLoot as spawnInitialPlaygroundHighLootCore,
  spawnOpeningBoxes as spawnOpeningBoxesCore,
  spawnTomeAt as spawnTomeAtCore,
  swatPushableProp as swatPushablePropCore,
  trySpawnBomb as trySpawnBombCore,
  trySpawnBreakableBox as trySpawnBreakableBoxCore,
  trySpawnPushableProp as trySpawnPushablePropCore,
  updateBombs as updateBombsCore,
  updateBreakableBoxes as updateBreakableBoxesCore,
  updatePushableProps as updatePushablePropsCore,
  updateTomes as updateTomesCore,
} from './items';
import type { CoreEvent, HitCause, MeleeContact } from './events';
import {
  computeCatJumpTarget as computeCatJumpTargetCore,
  resolvePlayerPlayerCollision as resolvePlayerPlayerCollisionCore,
  resolvePlayerVerticalSupport as resolvePlayerVerticalSupportCore,
  resolvePlaygroundTerrains as resolvePlaygroundTerrainsCore,
  updatePlayer as updatePlayerCore,
} from './movement';
import {
  armThrowMoveLock as armThrowMoveLockCore,
  clearAimState as clearAimStateCore,
  collidesWithSolidObstacle as collidesWithSolidObstacleCore,
  detonateMegaShot as detonateMegaShotCore,
  effectiveDartDamage as effectiveDartDamageCore,
  performDartAttack as performDartAttackCore,
  springGuide as springGuideCore,
  springInput as springInputCore,
  springLaunchAim as springLaunchAimCore,
  steerQuickThrow as steerQuickThrowCore,
  throwMoveLocked as throwMoveLockedCore,
  updateDarts as updateDartsCore,
} from './projectiles';
import {
  dishAim as dishAimCore,
  startKitchenToss as startKitchenTossCore,
  tryPickUpKitchenItem as tryPickUpKitchenItemCore,
  updateKitchenItems as updateKitchenItemsCore,
} from './maps/kitchenItemsRuntime';
import {
  advanceLadderClimb as advanceLadderClimbCore,
  dropOffLadder as dropOffLadderCore,
  spawnInitialTreehouseSprings as spawnInitialTreehouseSpringsCore,
  stepTreehouseMegaSprings as stepTreehouseMegaSpringsCore,
  stepTreehouseSeesaws as stepTreehouseSeesawsCore,
  tryStartLadderClimb as tryStartLadderClimbCore,
} from './maps/treehouseRuntime';
import {
  addSkillMeter as addSkillMeterCore,
  applyPeePuddleDamage as applyPeePuddleDamageCore,
  applySpaceHeaterWarmth as applySpaceHeaterWarmthCore,
  checkLaserCrash as checkLaserCrashCore,
  damageShadowClone as damageShadowCloneCore,
  endSkill as endSkillCore,
  laserDotOnSolid as laserDotOnSolidCore,
  scarePee as scarePeeCore,
  unhookLaser as unhookLaserCore,
  updateHairballs as updateHairballsCore,
  updateLaserVictim as updateLaserVictimCore,
  updatePeePuddleTimers as updatePeePuddleTimersCore,
  updateShadowClones as updateShadowClonesCore,
  updateSkill as updateSkillCore,
  updateSpaceHeaterTimers as updateSpaceHeaterTimersCore,
} from './ultRuntime';
import { CinematicsController, type DramaticFinishState, type PreKoSlowMoState, type RoundIntroState } from './cinematics';
import { PresentationController } from '../presentation/effects';
import type { DirectEffect, MeleeImpact, SoundEvent, SoundHooks } from '../presentation/types';
import {
  getPlayerAccentColor,
  getPlayerColor,
  getTeamMemberAccent,
  getTeamMemberColor,
} from './playerColors';

export type {
  CoreEvent,
  DramaticFinishState,
  HitCause,
  MeleeContact,
  MeleeImpact,
  PreKoSlowMoState,
  RoundIntroState,
  SoundEvent,
  SoundHooks,
};

export {
  AIM_MEMORY_TIME,
  BOWLING_ARM_MIN_KB,
  BOWLING_COLLISION_DAMAGE,
  BOWLING_COLLISION_KNOCKBACK,
  BOWLING_MIN_SPEED,
  BOWLING_WINDOW,
  BREAK_SKILL_GAIN,
  CLAW_FOCUS_DAMAGE_SCALE,
  CLAW_FOCUS_WINDOW,
  CROWD_HIT_DAMAGE_BONUS,
  CROWD_HIT_KNOCKBACK_BONUS,
  DEFAULT_PLAYER_BREEDS,
  ENERGY_MIN_SPEED_SCALE,
  ENERGY_PENALTY_START_FRAC,
  FEEDER_HP_PER_FOOD,
  FOOD_SKILL_PER_ENERGY,
  HIGH_GROUND_DAMAGE_TAKEN_SCALE,
  HIGH_GROUND_DEFENSE_MIN_DZ,
  HIGH_GROUND_DEFENSE_MIN_Z,
  HIGH_GROUND_SPLASH_DAMAGE_FRAC,
  HIGH_GROUND_SPLASH_KNOCKBACK,
  HIGH_GROUND_SPLASH_MAX_RADIUS,
  HIGH_GROUND_SPLASH_MIN_DROP_Z,
  HIGH_GROUND_SPLASH_MIN_LAUNCH_Z,
  HIGH_GROUND_SPLASH_MIN_RADIUS,
  HIGH_GROUND_SPLASH_SKILL_GAIN,
  JUMP_CROUCH_DURATION,
  JUMP_LAND_DURATION,
  MAP_ITEM_HIT_SKILL_GAIN,
  MAP_MECHANIC_HIT_SKILL_GAIN,
  MAX_ENERGY,
  MEGA_SHOT_BLAST_RADIUS,
  PILLOW_SPLAT_SKILL_GAIN,
  PUSHABLE_PROP_IMPACT_DAMAGE,
  PUSHABLE_PROP_IMPACT_KNOCKBACK,
  PUSHABLE_PROP_IMPACT_MAX_Z,
  PUSHABLE_PROP_IMPACT_RADIUS,
  PUSHABLE_PROP_IMPACT_STUN,
  REVIVE_DURATION_2V2,
  REVIVE_DURATION_LARGE,
  REVIVE_RESTORE_FRAC,
  REVIVE_TRIGGER_RANGE,
  SPRING_AIM_DELAY,
  SPRING_CRUISE_HEIGHT,
  SPRING_MAX_CARRY,
  SPRING_START_COUNT,
  THROW_AIM_MIN_RANGE_MULT,
  THROW_CHARGE_MAX_RANGE_MULT,
  THROW_CHARGE_SECONDS,
  THROW_MOVE_LOCK_TIME,
  WELL_FED_DAMAGE_TAKEN_SCALE,
  WELL_FED_FRAC,
  WELL_FED_KNOCKBACK_TAKEN_SCALE,
  WELL_FED_SPEED,
  crowdHitMultipliers,
  getHighGroundSplashRadius,
  throwCharge,
  throwChargeRangeMult,
} from './constants';

export class GameEngine {
  public config: GameConfig;
  public arena: ArenaMap;
  public playerCount = 2;
  public players: PlayerState[] = [];
  public kitchenItems: KitchenItem[] = [];
  /** Seconds elapsed since each playground trampoline's last bounce (drives elastic 3D rebound). */
  private fx: PresentationController;
  private cinematics: CinematicsController;
  private readonly coreCtx: CoreContext;

  /** Seconds elapsed since each playground trampoline's last bounce (drives elastic 3D rebound). */
  public get trampolineBounceAge(): Map<string, number> { return this.fx.trampolineBounceAge; }
  /** Seconds until the next plate restocks on each counter rack (keyed by rackId). */
  public rackRestockTimers: Record<string, number> = {};
  /** Plates still to restock in the current batch for each rack. */
  private rackRestockLeftById = new Map<string, number>();

  public rackRestockTimerOf(rackId: string): number | null {
    return this.rackRestockTimers[rackId] ?? null;
  }
  public darts: DartProjectile[] = [];
  public bombs: BombEntity[] = [];
  public treats: TreatStickEntity[] = [];
  public feeder: AutomaticFeederEntity | null = null;
  public sprinklers: SprinklerEntity[] = [];
  private waterPark: WaterParkRuntime;
  // The setters are for the phone game view, which fills in the state it was sent
  public get kayaks(): KayakEntity[] { return this.waterPark.kayaks; }
  public set kayaks(v: KayakEntity[]) { this.waterPark.kayaks = v; }
  public get waterFish(): WaterFishEntity[] { return this.waterPark.waterFish; }
  public set waterFish(v: WaterFishEntity[]) { this.waterPark.waterFish = v; }
  public get fishSchool(): FishSchoolEntity | null { return this.waterPark.fishSchool; }
  public set fishSchool(v: FishSchoolEntity | null) { this.waterPark.fishSchool = v; }
  public get whirlpoolState(): WhirlpoolRuntimeState | null { return this.waterPark.whirlpoolState; }
  public set whirlpoolState(v: WhirlpoolRuntimeState | null) { this.waterPark.whirlpoolState = v; }
  public get waterSplashes(): WaterSplashEvent[] { return this.fx.waterSplashes; }
  public seesaws: SeesawEntity[] = [];
  public boxes: BreakableBoxEntity[] = [];
  public pushableProps: PushablePropEntity[] = [];
  public tomes: MagicTomeEntity[] = [];
  public get buffPickupEvents(): BuffPickupEvent[] { return this.fx.buffPickupEvents; }
  public get propBreakEvents(): PropBreakEvent[] { return this.fx.propBreakEvents; }
  public get shieldBlockEvents(): ShieldBlockEvent[] { return this.fx.shieldBlockEvents; }
  public get foodNoticeEvents(): FoodNoticeEvent[] { return this.fx.foodNoticeEvents; }
  public get slashes(): SlashEffect[] { return this.fx.slashes; }
  public get meleeImpacts(): MeleeImpact[] { return this.fx.meleeImpacts; }
  public get clashes(): ClashEffect[] { return this.fx.clashes; }
  public get explosions(): ExplosionEffect[] { return this.fx.explosions; }
  public get particles(): Particle[] { return this.fx.particles; }
  /** Milky's Hairball Storm: falling hairballs and the splats they leave */
  public hairballs: HairballEntity[] = [];
  public get hairballSplats(): HairballSplat[] { return this.fx.hairballSplats; }
  /** Maki's Scaredy Pee puddles */
  public peePuddles: PeePuddle[] = [];
  /** Maodie's Hissteria sound-wave cones (visual) */
  public get hissWaves(): HissWave[] { return this.fx.hissWaves; }
  /** Mocha's Scratcher Rampage finale shockwaves (visual) */
  public get slamWaves(): SlamWave[] { return this.fx.slamWaves; }
  /** Pico's Zoomies Yowl expanding vocal / rally shockwaves (visual) */
  public get yowlWaves(): YowlWave[] { return this.fx.yowlWaves; }
  /** Didi's active mini Space Heaters warming Didi & allies in range */
  public spaceHeaters: SpaceHeaterEntity[] = [];
  /** Yolo's Shadow Clones: active AI decoys (identical 3D look & status bar, fragile real HP) */
  public shadowClones: ShadowCloneState[] = [];
  /** Dark smoke + gold spark bursts when Shadow Clones split or pop (visual) */
  public get shadowPoofs(): ShadowPoofEvent[] { return this.fx.shadowPoofs; }

  public simTime = 0;
  public paused = false;
  /** Balloons, boxes, knockable props and springs keep appearing by themselves (off during tutorial lessons). */
  public autoSpawns = true;
  /** Read-only tap on gameplay events, used by the tutorial to see what the player just did. */
  public onEvent: ((ev: CoreEvent) => void) | null = null;
  /** Second read-only tap: streams the same events to phones showing the game view. */
  public onViewEvent: ((ev: CoreEvent | DirectEffect) => void) | null = null;
  public winnerId: PlayerId | 'draw' | null = null;
  /**
   * Team Battle: side per player slot (0 = Red, 1 = Blue), or all `null` for free-for-all.
   * Survives round resets; set by the lobby before a match.
   */
  public teams: (TeamId | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  /** Team Battle: rounds won per side [Red, Blue] this match. */
  public teamWins: [number, number] = [0, 0];
  /** Team Battle: side that won the last round (null while playing / draw / FFA). */
  public winnerTeam: TeamId | null = null;
  /** Remaining combat impact freeze-frame time (s); freezes simulation & 3D pose briefly on hits/clashes */
  public hitstopTimer = 0;
  /** Target round wins to clinch the match (synced by FrontEnd; 0 disables match-win cinematics e.g. Test Mode) */
  public roundsToWin = 5;
  /** Simulation & 3D animation time-scale (1.0 normal, < 1.0 during dramatic slow-motion) */
  public timeScale = 1;
  /** Active post-KO dramatic finish sequence (match wins get full cinematic slow-mo + winner spotlight) */
  public get dramaticFinish(): DramaticFinishState | null { return this.cinematics.dramaticFinish; }
  public set dramaticFinish(v: DramaticFinishState | null) { this.cinematics.dramaticFinish = v; }
  /** Active pre-round player spotlight roll-call + 3-2-1 panoramic pull-out intro */
  public get roundIntro(): RoundIntroState | null { return this.cinematics.roundIntro; }
  public set roundIntro(v: RoundIntroState | null) { this.cinematics.roundIntro = v; }
  /** True if the current round ran (or is running) the pre-round spotlight + 3-2-1 intro. */
  public get roundIntroPlayed(): boolean { return this.cinematics.roundIntroPlayed; }
  public set roundIntroPlayed(v: boolean) { this.cinematics.roundIntroPlayed = v; }
  /** When true, unpaused non-silent round resets play the spotlight & 3-2-1 intro (disabled in Test Mode / scripts). */
  public get roundIntroEnabled(): boolean { return this.cinematics.roundIntroEnabled; }
  public set roundIntroEnabled(v: boolean) { this.cinematics.roundIntroEnabled = v; }
  /** Active pre-impact slow-mo right before a match-point lethal blow connects */
  public get preKoSlowMo(): PreKoSlowMoState | null { return this.cinematics.preKoSlowMo; }
  public set preKoSlowMo(v: PreKoSlowMoState | null) { this.cinematics.preKoSlowMo = v; }
  private lastHitBy: (PlayerId | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  /** Cosmetic cat breed per player slot (P1..P10); survives round resets */
  public breeds: CatBreed[] = [...DEFAULT_PLAYER_BREEDS];
  /** AI difficulty per player slot (null = human); survives round resets */
  public aiPlayers: (AiDifficulty | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);

  private bombSpawnTimer = 0;
  private boxSpawnTimer = 0;
  private propSpawnTimer = 0;
  private springSpawnTimer = 0;
  private treehouseMegaSpringTimer = 0;
  private treatRefillTimer = TREAT_REFILL_INTERVAL;
  private feederPourParticleTimer = 0;
  private furnitureSurfaces: FurnitureSurfaceInfo[] = [];
  private nextEntityId = 1;
  private randomArenaSize: ArenaSize | null = null;
  private randomArenaBag: string[] = [];
  private wallBumpCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private stormState: (HairballStormState | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  /** Per cat: time until the next visible "sting" pulse while standing in pee */
  private peeStingTimer: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  /** Per cat: whether the current Hissteria cast already went off */
  private hissBlastDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Per cat: Scratcher Rampage roar / finale slam already happened this cast */
  private rampageRoarDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private rampageSlamDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Per cat: Pico's Zoomies Yowl beat 1 & beat 2 rally already fired */
  private yowlBeat1Done: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private yowlRallyDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Per cat: Didi's Space Heater switch-on click already fired this cast */
  private heaterPlaceDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Per cat: countdown until next cozy warmth pulse while inside a friendly Space Heater */
  private heaterPulseTimer: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  /** Per cat: live trajectory & kick-tick state for Coco's Bunny Kick */
  private bunnyState: (BunnyKickRuntimeState | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  /** Per cat: Laser Pointer flick burst velocity, gesture steering heading, click on/off fired */
  private laserFlickVel: Vec2[] = Array.from({ length: MAX_PLAYERS }, () => ({ x: 0, y: 0 }));
  private laserSteerAngle: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private laserClickOnDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private laserClickOffDone: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Per rider -> opponent cooldown (s) between Roomba bumper rams */
  private roombaBumpCooldown: number[][] = Array.from({ length: MAX_PLAYERS }, () =>
    Array.from({ length: MAX_PLAYERS }, () => 0)
  );
  /** Buffers rising-edge button presses received during hitstop so no input is ever dropped */
  private hitstopInputBuffer: { dash: boolean; jump: boolean; melee: boolean; dart: boolean }[] =
    Array.from({ length: MAX_PLAYERS }, () => ({
      dash: false,
      jump: false,
      melee: false,
      dart: false,
    }));
  /** Tracks which players have already triggered their elimination KO sound/cleanup this round */
  private koAnnounced: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  /** Scoped gameplay RNG (defaults to Math.random; seeded deterministically for tournament matches/replays). */
  private rng: RngFn = Math.random;

  public setRng(fn: RngFn, visualFn?: RngFn): void {
    this.rng = fn;
    this.fx.setVisualRng(visualFn ?? Math.random);
  }

  public setVisualRng(fn: RngFn): void {
    this.fx.setVisualRng(fn);
  }

  public setSeed(seed: number): void {
    this.rng = createSeededRng(seed);
    this.fx.setVisualRng(createSeededRng(deriveSeed(seed, 'visual')));
  }

  private rand(): number {
    return this.rng();
  }

  private visualRand(): number {
    return this.fx.visualRand();
  }

  private emit(ev: CoreEvent): void {
    this.fx.emit(ev);
    this.onEvent?.(ev);
    this.onViewEvent?.(ev);
  }

  /** Phone game view: shows the effects of an event that happened on the big screen. */
  public playRemoteEvent(ev: CoreEvent | DirectEffect): void {
    if (ev.type.startsWith('fx-')) this.fx.playDirect(ev as DirectEffect);
    else this.fx.emit(ev as CoreEvent);
  }

  private directEffect(ev: DirectEffect): void {
    this.fx.playDirect(ev);
    this.onViewEvent?.(ev);
  }

  /** Phone game view: ages particles, slashes and waves without simulating the match. */
  public stepRemoteEffects(dt: number): void {
    this.fx.update(dt, {
      arenaWidth: this.arena.width,
      simTime: this.simTime,
      players: this.players,
      shadowClones: this.shadowClones,
    });
  }

  /**
   * Triggers a brief combat impact freeze-frame (hitstop) only when at most 2 living
   * cats remain (1v1 duels or final 1v1 clutches), keeping 3+ cat brawls smooth.
   */
  private triggerCombatHitstop(durationSec: number): void {
    let alive = 0;
    for (const p of this.players) {
      if (p.hp > 0 && ++alive > 2) return;
    }
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
  }

  constructor(config: GameConfig, sounds: SoundHooks = {}, initialPlayerCount = 2) {
    this.config = config;
    this.arena = ARENA_MAPS[0];
    this.playerCount = Math.max(2, Math.min(MAX_PLAYERS, Math.round(initialPlayerCount)));
    const self = this;
    this.fx = new PresentationController(sounds, () => self.arena.width);
    this.cinematics = new CinematicsController({
      get arena() { return self.arena; },
      get config() { return self.config; },
      get players() { return self.players; },
      get darts() { return self.darts; },
      get winnerId() { return self.winnerId; },
      get winnerTeam() { return self.winnerTeam; },
      get teamWins() { return self.teamWins; },
      get roundsToWin() { return self.roundsToWin; },
      get lastHitBy() { return self.lastHitBy; },
      get hitstopTimer() { return self.hitstopTimer; },
      set hitstopTimer(v: number) { self.hitstopTimer = v; },
      get timeScale() { return self.timeScale; },
      set timeScale(v: number) { self.timeScale = v; },
      isTeamMode: () => this.isTeamMode(),
      areEnemies: (a, b) => this.areEnemies(a, b),
      isScratcherSwinger: (p) => this.isScratcherSwinger(p),
      swingsPan: (p) => this.swingsPan(p),
      swingsPillow: (p) => this.swingsPillow(p),
      getPlayerStats: (p) => this.getPlayerStats(p),
      getEffectiveStatScale: (p) => this.getEffectiveStatScale(p),
      meleeRangeOf: (p) => this.meleeRangeOf(p),
      meleeArcOf: (p) => this.meleeArcOf(p),
      incomingDamage: (p, dmg) => this.incomingDamage(p, dmg),
      effectiveDartDamage: (dart, targetZ) => this.effectiveDartDamage(dart, targetZ),
      collidesWithSolidObstacle: (pos, radius) => this.collidesWithSolidObstacle(pos, radius),
      stepIntroParticles: (dt) => this.fx.stepIntroParticles(dt),
      emit: (ev) => this.emit(ev),
    });
    this.waterPark = new WaterParkRuntime({
      get arena() { return self.arena; },
      get config() { return self.config; },
      get players() { return self.players; },
      get darts() { return self.darts; },
      get bombs() { return self.bombs; },
      get boxes() { return self.boxes; },
      get simTime() { return self.simTime; },
      sound: (name, ...args) => this.directEffect({ type: 'fx-sound', name, args }),
      addSplash: (splash) => this.directEffect({ type: 'fx-splash', splash }),
      addNotice: (notice) => this.directEffect({ type: 'fx-notice', notice }),
      nextId: () => this.fx.nextId(),
      allocEntityId: () => this.nextEntityId++,
      rand: () => this.rand(),
      visualRand: () => this.visualRand(),
      soundAt: (pos, player) => this.fx.soundAt(pos, player),
      areEnemies: (a, b) => this.areEnemies(a, b),
      areEnemyIds: (a, b) => this.areEnemyIds(a, b),
      canAffordDash: (p) => this.canAffordDash(p),
      getZoomiesMultiplier: (p) => this.getZoomiesMultiplier(p),
      getEffectiveStatScale: (p) => this.getEffectiveStatScale(p),
      extraFoodPlayers: () => this.extraFoodPlayers(),
      collidesWithSolidObstacle: (pos, radius) => this.collidesWithSolidObstacle(pos, radius),
      tickHealPackExpiry: (p, dt) => this.tickHealPackExpiry(p, dt),
      stopHealing: (p, resetHold) => this.stopHealing(p, resetHold),
      grantTomeBuff: (pid, buff, opts) => this.grantTomeBuff(pid, buff, opts),
      breakBox: (box, attacker) => this.breakBox(box, attacker),
      detonateMegaShot: (dart, exPid, exBoat) => this.detonateMegaShot(dart, exPid, exBoat),
      damagePlayer: (t, dmg, kx, ky, cause, atk, contact) =>
        this.damagePlayer(t, dmg, kx, ky, cause, atk, contact),
      spawnBurstParticles: (origin, color, count, maxSpeed, z, radiusScale) =>
        this.directEffect({ type: 'fx-burst', origin, color, count, maxSpeed, z, radiusScale }),
    });
    this.coreCtx = {
      get config() { return self.config; },
      set config(v) { self.config = v; },
      get arena() { return self.arena; },
      set arena(v) { self.arena = v; },
      get playerCount() { return self.playerCount; },
      set playerCount(v) { self.playerCount = v; },
      get players() { return self.players; },
      set players(v) { self.players = v; },
      get kitchenItems() { return self.kitchenItems; },
      set kitchenItems(v) { self.kitchenItems = v; },
      get rackRestockTimers() { return self.rackRestockTimers; },
      set rackRestockTimers(v) { self.rackRestockTimers = v; },
      get rackRestockLeftById() { return self.rackRestockLeftById; },
      set rackRestockLeftById(v) { self.rackRestockLeftById = v; },
      get darts() { return self.darts; },
      set darts(v) { self.darts = v; },
      get bombs() { return self.bombs; },
      set bombs(v) { self.bombs = v; },
      get treats() { return self.treats; },
      set treats(v) { self.treats = v; },
      get feeder() { return self.feeder; },
      set feeder(v) { self.feeder = v; },
      get sprinklers() { return self.sprinklers; },
      set sprinklers(v) { self.sprinklers = v; },
      get seesaws() { return self.seesaws; },
      set seesaws(v) { self.seesaws = v; },
      get boxes() { return self.boxes; },
      set boxes(v) { self.boxes = v; },
      get pushableProps() { return self.pushableProps; },
      set pushableProps(v) { self.pushableProps = v; },
      get tomes() { return self.tomes; },
      set tomes(v) { self.tomes = v; },
      get hairballs() { return self.hairballs; },
      set hairballs(v) { self.hairballs = v; },
      get peePuddles() { return self.peePuddles; },
      set peePuddles(v) { self.peePuddles = v; },
      get spaceHeaters() { return self.spaceHeaters; },
      set spaceHeaters(v) { self.spaceHeaters = v; },
      get shadowClones() { return self.shadowClones; },
      set shadowClones(v) { self.shadowClones = v; },
      get waterPark() { return self.waterPark; },
      get simTime() { return self.simTime; },
      set simTime(v) { self.simTime = v; },
      get winnerId() { return self.winnerId; },
      set winnerId(v) { self.winnerId = v; },
      get teams() { return self.teams; },
      set teams(v) { self.teams = v; },
      get teamWins() { return self.teamWins; },
      set teamWins(v) { self.teamWins = v; },
      get winnerTeam() { return self.winnerTeam; },
      set winnerTeam(v) { self.winnerTeam = v; },
      get lastHitBy() { return self.lastHitBy; },
      set lastHitBy(v) { self.lastHitBy = v; },
      get furnitureSurfaces() { return self.furnitureSurfaces; },
      set furnitureSurfaces(v) { self.furnitureSurfaces = v; },
      get bombSpawnTimer() { return self.bombSpawnTimer; },
      set bombSpawnTimer(v) { self.bombSpawnTimer = v; },
      get boxSpawnTimer() { return self.boxSpawnTimer; },
      set boxSpawnTimer(v) { self.boxSpawnTimer = v; },
      get propSpawnTimer() { return self.propSpawnTimer; },
      set propSpawnTimer(v) { self.propSpawnTimer = v; },
      get springSpawnTimer() { return self.springSpawnTimer; },
      set springSpawnTimer(v) { self.springSpawnTimer = v; },
      get treehouseMegaSpringTimer() { return self.treehouseMegaSpringTimer; },
      set treehouseMegaSpringTimer(v) { self.treehouseMegaSpringTimer = v; },
      get treatRefillTimer() { return self.treatRefillTimer; },
      set treatRefillTimer(v) { self.treatRefillTimer = v; },
      get feederPourParticleTimer() { return self.feederPourParticleTimer; },
      set feederPourParticleTimer(v) { self.feederPourParticleTimer = v; },
      get wallBumpCooldown() { return self.wallBumpCooldown; },
      set wallBumpCooldown(v) { self.wallBumpCooldown = v; },
      get koAnnounced() { return self.koAnnounced; },
      set koAnnounced(v) { self.koAnnounced = v; },
      get stormState() { return self.stormState; },
      set stormState(v) { self.stormState = v; },
      get peeStingTimer() { return self.peeStingTimer; },
      set peeStingTimer(v) { self.peeStingTimer = v; },
      get hissBlastDone() { return self.hissBlastDone; },
      set hissBlastDone(v) { self.hissBlastDone = v; },
      get rampageRoarDone() { return self.rampageRoarDone; },
      set rampageRoarDone(v) { self.rampageRoarDone = v; },
      get rampageSlamDone() { return self.rampageSlamDone; },
      set rampageSlamDone(v) { self.rampageSlamDone = v; },
      get yowlBeat1Done() { return self.yowlBeat1Done; },
      set yowlBeat1Done(v) { self.yowlBeat1Done = v; },
      get yowlRallyDone() { return self.yowlRallyDone; },
      set yowlRallyDone(v) { self.yowlRallyDone = v; },
      get heaterPlaceDone() { return self.heaterPlaceDone; },
      set heaterPlaceDone(v) { self.heaterPlaceDone = v; },
      get heaterPulseTimer() { return self.heaterPulseTimer; },
      set heaterPulseTimer(v) { self.heaterPulseTimer = v; },
      get bunnyState() { return self.bunnyState; },
      set bunnyState(v) { self.bunnyState = v; },
      get laserFlickVel() { return self.laserFlickVel; },
      set laserFlickVel(v) { self.laserFlickVel = v; },
      get laserSteerAngle() { return self.laserSteerAngle; },
      set laserSteerAngle(v) { self.laserSteerAngle = v; },
      get laserClickOnDone() { return self.laserClickOnDone; },
      set laserClickOnDone(v) { self.laserClickOnDone = v; },
      get laserClickOffDone() { return self.laserClickOffDone; },
      set laserClickOffDone(v) { self.laserClickOffDone = v; },
      get roombaBumpCooldown() { return self.roombaBumpCooldown; },
      set roombaBumpCooldown(v) { self.roombaBumpCooldown = v; },
      rand: () => self.rand(),
      visualRand: () => self.visualRand(),
      allocEntityId: () => self.nextEntityId++,
      emit: (ev) => self.emit(ev),
      triggerCombatHitstop: (d) => self.triggerCombatHitstop(d),
      isTeamMode: () => self.isTeamMode(),
      areEnemies: (a, b) => self.areEnemies(a, b),
      areEnemyIds: (a, b) => self.areEnemyIds(a, b),
      getPlayerStats: (p) => self.getPlayerStats(p),
      getEnergyStatScale: (p) => self.getEnergyStatScale(p),
      getEnergyPassiveSkillScale: (p) => self.getEnergyPassiveSkillScale(p),
      canAffordDash: (p) => self.canAffordDash(p),
      getZoomiesMultiplier: (p) => self.getZoomiesMultiplier(p),
      getEffectiveStatScale: (p) => self.getEffectiveStatScale(p),
      getEffectiveSpeedScale: (p) => self.getEffectiveSpeedScale(p),
      incomingDamage: (p, dmg) => self.incomingDamage(p, dmg),
      extraFoodPlayers: () => self.extraFoodPlayers(),
      damagePlayer: (t, dmg, kx, ky, cause, atk, contact) =>
        self.damagePlayer(t, dmg, kx, ky, cause, atk, contact),
      damageShadowClone: (cl, dmg, kx, ky, cause, atk, contact) =>
        self.damageShadowClone(cl, dmg, kx, ky, cause, atk, contact),
      recordMeleeImpact: (atk, t, contact) => self.recordMeleeImpact(atk, t, contact),
      findNearestLivingEnemy: (s, from) => self.findNearestLivingEnemy(s, from),
      meleeRangeOf: (p) => self.meleeRangeOf(p),
      meleeArcOf: (p) => self.meleeArcOf(p),
      isScratcherSwinger: (p) => self.isScratcherSwinger(p),
      swingsPan: (p) => self.swingsPan(p),
      swingsPillow: (p) => self.swingsPillow(p),
      isMeleeInConeAndLOS: (a, t) => self.isMeleeInConeAndLOS(a, t),
      hasEnemyInMeleeStrikeZone: (p, f) => self.hasEnemyInMeleeStrikeZone(p, f),
      shouldUseFullWhiffRecovery: (p) => self.shouldUseFullWhiffRecovery(p),
      startMeleeAttack: (a) => self.startMeleeAttack(a),
      stopHealing: (p, silent) => self.stopHealing(p, silent),
      tickHealPackExpiry: (p, dt) => self.tickHealPackExpiry(p, dt),
      shouldDeferMeleeForHealPack: (p, f) => self.shouldDeferMeleeForHealPack(p, f),
      resolvePlayerHealing: (p, f, dt) => self.resolvePlayerHealing(p, f, dt),
      interruptRevive: (r, byEnemy) => self.interruptRevive(r, byEnemy),
      resolvePlayerRevive: (p, f, dt) => self.resolvePlayerRevive(p, f, dt),
      getTreatTipPos: (t) => self.getTreatTipPos(t),
      resolvePlayerEating: (p, f, dt) => self.resolvePlayerEating(p, f, dt),
      grantTomeBuff: (pid, buff, opts) => self.grantTomeBuff(pid, buff, opts),
      breakBox: (box, atk) => self.breakBox(box, atk),
      detonateBombById: (id, detonator) => self.detonateBombById(id, detonator),
      isCatOnPropSurface: (cat, prop) => self.isCatOnPropSurface(cat, prop),
      swatPushableProp: (prop, atk) => self.swatPushableProp(prop, atk),
      isNearFeeder: (pt, pad) => self.isNearFeeder(pt, pad),
      addSkillMeter: (p, amt, ig) => self.addSkillMeter(p, amt, ig),
      updateSkill: (p, f, dt) => self.updateSkill(p, f, dt),
      endSkill: (p, sup) => self.endSkill(p, sup),
      scarePee: (p, isCast) => self.scarePee(p, isCast),
      unhookLaser: (o, mashed) => self.unhookLaser(o, mashed),
      updateLaserVictim: (p, raw, dt) => self.updateLaserVictim(p, raw, dt),
      checkLaserCrash: (p, vx, vy) => self.checkLaserCrash(p, vx, vy),
      collidesWithSolidObstacle: (pos, r, z, lz) => self.collidesWithSolidObstacle(pos, r, z, lz),
      clearAimState: (p) => self.clearAimState(p),
      armThrowMoveLock: (p, ang) => self.armThrowMoveLock(p, ang),
      throwMoveLocked: (p, f, dt) => self.throwMoveLocked(p, f, dt),
      springInput: (p, f, dt, blocked) => self.springInput(p, f, dt, blocked),
      springLaunchAim: (a, pr, r, ba, ps, c, isS, lta, sr) =>
        self.springLaunchAim(a, pr, r, ba, ps, c, isS, lta, sr),
      steerQuickThrow: (s, o, r, dt, rs, cr, mb) =>
        self.steerQuickThrow(s, o, r, dt, rs, cr, mb),
      performDartAttack: (a, pr, h, ps, c) => self.performDartAttack(a, pr, h, ps, c),
      tryPickUpKitchenItem: (p, held, facing) => self.tryPickUpKitchenItem(p, held, facing),
      startKitchenToss: (p, pr, c) => self.startKitchenToss(p, pr, c),
      dishAim: (p, pr, ba, k, c) => self.dishAim(p, pr, ba, k, c),
      tryStartLadderClimb: (p, aim) => self.tryStartLadderClimb(p, aim),
      advanceLadderClimb: (p, f, dt) => self.advanceLadderClimb(p, f, dt),
      dropOffLadder: (p) => self.dropOffLadder(p),
    };
    this.resetRound(true, true);
  }

  private createPlayer(
    id: PlayerId,
    wins: number,
    spawnPos: Vec2,
    spawnFacing: number
  ): PlayerState {
    const breed = this.breeds[id] ?? DEFAULT_PLAYER_BREEDS[id % DEFAULT_PLAYER_BREEDS.length];
    const stats = getBreedStats(breed, this.config);
    const team = this.isTeamMode() ? (this.teams[id] ?? null) : null;
    let memberIdx = 0;
    if (team !== null) {
      for (let i = 0; i < id; i++) if (this.teams[i] === team) memberIdx++;
    }
    return {
      id,
      name: `Player ${id + 1}`,
      isAi: (this.aiPlayers[id] ?? null) !== null,
      aiDifficulty: this.aiPlayers[id] ?? null,
      team,
      breed,
      color: team === null ? getPlayerColor(id) : getTeamMemberColor(team, memberIdx),
      accentColor: team === null ? getPlayerAccentColor(id) : getTeamMemberAccent(team, memberIdx),
      pos: { x: spawnPos.x, y: spawnPos.y },
      vel: { x: 0, y: 0 },
      selfVel: { x: 0, y: 0 },
      knockbackVel: { x: 0, y: 0 },
      impulsePool: { x: 0, y: 0 },
      z: this.arena.waterpark ? WATERPARK.dockHeight : 0,
      vz: 0,
      groundZ: this.arena.waterpark ? WATERPARK.dockHeight : 0,
      jumpPhase: 'grounded',
      jumpCrouchTimer: 0,
      jumpLandTimer: 0,
      jumpCooldownTimer: 0,
      jumpLaunchBoost: { x: 0, y: 0 },
      jumpAirVel: { x: 0, y: 0 },
      pendingJumpVz: 0,
      jumpTargetPos: { x: spawnPos.x, y: spawnPos.y },
      jumpTargetZ: 0,
      jumpAirDuration: 0,
      jumpAirElapsed: 0,
      jumpAirGravity: 0,
      jumpVaultHeight: 0,
      radius: PLAYER_RADIUS,
      facingAngle: spawnFacing,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      energy: stats.maxEnergy * START_ENERGY_FRAC,
      maxEnergy: stats.maxEnergy,
      wins,
      isEating: false,
      eatingTreatId: null,
      eatingFeeder: false,
      eatingCan: false,
      tunnelState: null,
      tunnelCooldown: 0,
      tunnelBoostTimer: 0,
      trampolineCooldown: 0,
      eatPhase: 0,
      eatHoldGraceTimer: 0,
      eatLickSoundTimer: 0,
      eatLickParticleTimer: 0,
      fullNoticeCooldown: 0,
      emptyNoticeCooldown: 0,
      moveTapTimestamps: [],
      brakeTapTimestamps: [],
      currentMoveFreq: 0,
      currentBrakeFreq: 0,
      currentTurnRate: 0,
      gestureBrakeAudioCooldown: 0,
      gestureStepDustTimer: 0,
      directStepAudioTimer: 0,
      dashTimer: 0,
      dashCooldownTimer: 0,
      dashDir: {
        x: Math.cos(spawnFacing),
        y: Math.sin(spawnFacing),
      },
      meleeCooldownTimer: 0,
      meleePhase: 'idle',
      meleePhaseTimer: 0,
      meleeHitDealt: false,
      meleeHitTargets: [],
      recentClawHits: [],
      bowlingTimer: 0,
      bowlingAttackerId: null,
      bowlingHitIds: [],
      hitstunTimer: 0,
      stunTimer: 0,
      knockbackLockTimer: 0,
      pillowKnockbackTimer: 0,
      pillowKnockbackAttackerId: null,
      pillowWallSplatCooldown: 0,
      pillowWallSplatCount: 0,
      dartCooldownTimer: 0,
      springHoldTime: 0,
      springAim: null,
      aimMemory: null,
      aimMemoryTimer: 0,
      throwMoveLockTimer: 0,
      throwMoveLockDir: null,
      bath: this.arena.bath ? bathState() : undefined,
      backyard: this.arena.backyard ? backyardWetState() : undefined,
      snowBackyard: this.arena.snowBackyard ? snowBackyardState() : undefined,
      waterpark: this.arena.waterpark ? waterParkPlayerState() : undefined,
      treehouse: this.arena.treehouse ? playerTreehouseState() : undefined,
      springs: this.arena.bath
        ? BATH.capacity
        : this.arena.snowBackyard
          ? SNOW_BACKYARD.snowballStart
          : this.arena.waterpark
            ? 0
            : SPRING_START_COUNT,
      emptySpringFlashTimer: 0,
      emptySpringNoticeCooldown: 0,
      hurtFlashTimer: 0,
      invulnTimer: 0,
      zoomiesTimer: 0,
      zoomiesDuration: 0,
      zoomiesBonusPct: 0,
      shieldTimer: 0,
      shieldDuration: 0,
      shieldBlockTimer: 0,
      healPackRemaining: 0,
      healPackMax: this.config.tomeHealPackAmount,
      healPackTimer: 0,
      healPackDuration: 0,
      megaShotCharges: 0,
      megaShotMax: Math.max(1, Math.round(this.config.tomeMegaShotCharges)),
      megaShotSpendTimer: 0,
      megaShotSpendSlot: -1,
      isHealing: false,
      healTargetId: null,
      healPhase: 0,
      healGroomSide: id % 2 === 0 ? 1 : -1,
      healSoundTimer: 0,
      healParticleTimer: 0,
      healNoticeCooldown: 0,
      pawHoldTimer: 0,
      reviveTargetId: null,
      reviveProgress: 0,
      revivedById: null,
      revivePhase: 0,
      reviveGraceTimer: 0,
      reviveCooldownTimer: 0,
      reviveSoundTimer: 0,
      reviveParticleTimer: 0,
      reviveInterruptFlashTimer: 0,
      reviveCompleteFlashTimer: 0,
      reviveInterruptCount: 0,
      reviveCompleteCount: 0,
      kitchenItem: null,
      itemFollowThrough: 0,
      skillMeter:
        !this.arena.waterpark && this.config.skillsEnabled && skillForBreed(breed)
          ? SKILL_START_METER
          : 0,
      skillChargeTimer: 0,
      skillPending: false,
      skillActive: null,
      skillTimer: 0,
      skillDuration: 0,
      skillHeaveCount: 0,
      skillHeaveAge: 99,
      skillDamageDealt: Array.from({ length: MAX_PLAYERS }, () => 0),
      hairballImmuneTimer: 0,
      hairballSlowTimer: 0,
      shadowSmokeSlowTimer: 0,
      hairballHatTimer: 0,
      peeTimer: 99,
      peeCount: 0,
      peeCooldown: 0,
      peeSoakTimer: 0,
      peeDamageTotal: 0,
      boundaryDamageTotal: 0,
      reversedTimer: 0,
      reversedDuration: 0,
      hissedCount: 0,
      bonkedCount: 0,
      laserDot: { x: 0, y: 0 },
      laserDotVel: { x: 0, y: 0 },
      laserDotZ: 0,
      laserFlickCooldown: 0,
      laserFlickCount: 0,
      laserHookedBy: null,
      laserStruggle: 0,
      laserImmuneTimer: 0,
      laserDazeTimer: 0,
      laserRunUp: 0,
      laserPounceT: -1,
      laserPounceRest: 0,
      laserLostTimer: 0,
      laserHookCount: 0,
      laserFreeCount: 0,
      laserCrashCount: 0,
      laserPounceCount: 0,
      bunnyKickPhase: 'none',
      bunnyKickPhaseTimer: 0,
      bunnyKickTarget: null,
      bunnyKickCount: 0,
      bunnyKickLaunchCount: 0,
      bunnyKickWhiffCount: 0,
      bunnyGrabbedBy: null,
      bunnyKickHitAge: 99,
      heaterWarmTimer: 0,
      heaterPulseCount: 0,
      heaterHealedTotal: 0,
      roombaBumpCount: 0,
      roombaBumpAge: 99,
      roombaZapCount: 0,
      lastSkillCast: null,
      skillCastAge: 99,
    };
  }

  /**
   * Team Battle setup: one side per slot (0 = Red, 1 = Blue). Pass `null` (or all-null) for
   * free-for-all. Takes effect on the next `resetRound` / `setPlayerCount`.
   */
  public setTeams(teams: (TeamId | null)[] | null): void {
    this.teams = Array.from({ length: MAX_PLAYERS }, (_, i) => teams?.[i] ?? null);
  }

  /** True when the active players are split into Red vs Blue (both sides populated). */
  public isTeamMode(): boolean {
    let red = false;
    let blue = false;
    for (let i = 0; i < this.playerCount; i++) {
      if (this.teams[i] === 0) red = true;
      else if (this.teams[i] === 1) blue = true;
    }
    return red && blue;
  }

  public setPlayerCount(count: number, resetScores = true): void {
    // The test sandbox can run solo. The match lobby still requires two players.
    const clamped = Math.max(1, Math.min(MAX_PLAYERS, Math.round(count)));
    if (this.playerCount === clamped && this.players.length === clamped && !resetScores) return;
    this.playerCount = clamped;
    this.resetRound(resetScores);
  }

  public setArena(mapId: string, size: ArenaSize = 'small', resetScores = false): void {
    const resolvedId = normalizeArenaId(mapId);
    const base = ARENA_MAPS.find((m) => m.id === resolvedId);
    const found = base && getArenaVariants(base).find(m => m.size === size);
    if (found) {
      this.arena = found;
      this.resetRound(resetScores);
    }
  }

  /** Enables or disables rolling a fresh random arena of the chosen size on every nextRound(). */
  public setRandomArenaRotation(size: ArenaSize | null): void {
    this.randomArenaSize = size;
    this.randomArenaBag = [];
  }

  /** Draws the next non-repeating random arena of the requested size from a shuffled bag. */
  public pickNextRandomArena(size: ArenaSize): ArenaMap {
    if (this.randomArenaBag.length === 0) {
      const ids = ARENA_MAPS.map((m) => m.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(this.rand() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      // Avoid playing the exact same map back-to-back across bag refills
      if (ids.length > 1 && ids[ids.length - 1] === this.arena.id) {
        [ids[0], ids[ids.length - 1]] = [ids[ids.length - 1], ids[0]];
      }
      this.randomArenaBag = ids;
    }
    const nextId = this.randomArenaBag.pop() ?? ARENA_MAPS[0].id;
    const base = ARENA_MAPS.find((m) => m.id === nextId) ?? ARENA_MAPS[0];
    return getArenaVariants(base).find((m) => m.size === size) ?? base;
  }

  /** Starts the next round, rotating to a new random arena when Random Map mode is active. */
  public nextRound(resetScores = false): void {
    if (this.randomArenaSize !== null) {
      const next = this.pickNextRandomArena(this.randomArenaSize);
      this.setArena(next.id, next.size, resetScores);
      return;
    }
    this.resetRound(resetScores);
  }

  /** Resolved combat/movement stats for a player or breed under the current GameConfig. */
  public getPlayerStats(pOrBreed: PlayerState | CatBreed): ResolvedBreedStats {
    const breed = typeof pOrBreed === 'string' ? pOrBreed : pOrBreed.breed;
    return getBreedStats(breed, this.config);
  }

  public setBreed(id: PlayerId, breed: CatBreed): void {
    if (id < 0 || id >= MAX_PLAYERS) return;
    this.breeds[id] = breed;
    const p = this.players[id];
    if (p) {
      const nextStats = getBreedStats(breed, this.config);
      if (p.breed !== breed) {
        if (p.skillActive) this.endSkill(p, true);
        p.skillChargeTimer = 0;
        p.skillPending = false;
        p.springHoldTime = 0;
        p.springAim = null;
        this.clearAimState(p);
        p.peeTimer = 99;
        p.peeCooldown = 0;
        if (!skillForBreed(breed)) p.skillMeter = 0;
        const hpFrac = p.maxHp > 0 ? p.hp / p.maxHp : 1;
        const enFrac = p.maxEnergy > 0 ? p.energy / p.maxEnergy : 1;
        p.maxHp = nextStats.maxHp;
        p.maxEnergy = nextStats.maxEnergy;
        p.hp = Math.min(nextStats.maxHp, hpFrac * nextStats.maxHp);
        p.energy = Math.min(nextStats.maxEnergy, enFrac * nextStats.maxEnergy);
      } else {
        p.maxHp = nextStats.maxHp;
        p.maxEnergy = nextStats.maxEnergy;
      }
      p.breed = breed;
    }
  }

  /** Guarantees every active player slot (0..playerCount-1) has a distinct cat breed. */
  private ensureUniqueActiveBreeds(): void {
    const used = new Set<CatBreed>();
    for (let id = 0; id < this.playerCount; id++) {
      let breed = this.breeds[id] ?? DEFAULT_PLAYER_BREEDS[id % DEFAULT_PLAYER_BREEDS.length];
      if (used.has(breed)) {
        breed = DEFAULT_PLAYER_BREEDS.find((b) => !used.has(b)) ?? breed;
      }
      this.breeds[id] = breed;
      used.add(breed);
    }
  }

  /** Test Mode helper: switches a player's cat breed live mid-round with a brief sparkle burst.
   *  When the breed is already taken, trade cats with its current owner. */
  public swapPlayerBreed(id: PlayerId, breed: CatBreed): boolean {
    if (id < 0 || id >= this.players.length) return false;
    const owner = this.players.find(other => other.id !== id && other.breed === breed);
    if (owner) this.setBreed(owner.id, this.players[id].breed);
    const p = this.players[id];
    const changed = this.breeds[id] !== breed || (p !== undefined && p.breed !== breed);
    this.setBreed(id, breed);
    if (changed && p) {
      this.emit({ type: 'breed-swap', player: p });
    }
    return true;
  }

  public setPlayerAi(id: PlayerId, difficulty: AiDifficulty | null): void {
    if (id < 0 || id >= MAX_PLAYERS) return;
    this.aiPlayers[id] = difficulty;
    if (this.players[id]) {
      this.players[id].isAi = difficulty !== null;
      this.players[id].aiDifficulty = difficulty;
    }
  }

  /** Test Mode helper: sets a player's HP within [0, p.maxHp]. */
  public setPlayerHp(id: PlayerId, hp: number): void {
    const p = this.players[id];
    if (!p) return;
    const clamped = Math.max(0, Math.min(p.maxHp, hp));
    if (p.bath && p.hp <= 0 && clamped > 0) {
      p.bath = bathState();
      p.springs = BATH.capacity;
      this.koAnnounced[id] = false;
    }
    if (p.backyard && p.hp <= 0 && clamped > 0) {
      p.backyard = backyardWetState();
      this.koAnnounced[id] = false;
    }
    if (p.snowBackyard && p.hp <= 0 && clamped > 0) {
      p.snowBackyard = snowBackyardState();
      p.springs = SNOW_BACKYARD.snowballStart;
      this.koAnnounced[id] = false;
    }
    p.hp = clamped;
    if (clamped > 0) {
      this.koAnnounced[id] = false;
      this.clearReviveOnDowned(p);
    }
    if (clamped <= 0) {
      this.interruptRevive(p, false);
    }
    if (clamped <= 0 || (clamped >= p.maxHp && p.healTargetId === null)) {
      this.stopHealing(p);
    }
  }

  /** Test Mode helper: sets a player's Energy within [0, p.maxEnergy]. */
  public setPlayerEnergy(id: PlayerId, energy: number): void {
    const p = this.players[id];
    if (!p) return;
    p.energy = Math.max(0, Math.min(p.maxEnergy, energy));
  }

  /** Grants a specific Meowgic Tome buff to a player (used by arena pickups, Test Mode, and Pico's team skill). */
  public grantTomeBuff(
    id: PlayerId,
    buff: CatBuffKind,
    opts?: {
      durationOverride?: number;
      bonusPctOverride?: number;
      silent?: boolean;
      skipBoatShare?: boolean;
    }
  ): void {
    grantTomeBuffCore(this.coreCtx, id, buff, opts);
  }

  /** Test Mode helper: clears active timed buffs and Healing Pack reserve for a player. */
  public clearPlayerBuffs(id: PlayerId): void {
    clearPlayerBuffsCore(this.coreCtx, id);
  }

  /** Test Mode helper: sets score to match point (4-4) and drops enemies to 1-hit HP so the player can test Pre-KO slow-mo & finish live. */
  public setupMatchPointTest(winnerPid: PlayerId, targetWins = 5): void {
    if (this.players.length < 2) return;
    if (this.winnerId !== null) this.resetRound(false);
    this.roundsToWin = targetWins;
    this.cinematics.clearPreKoSlowMo();
    const preWins = Math.max(0, targetWins - 1);
    if (this.isTeamMode()) {
      this.teamWins = [preWins, preWins];
      for (const p of this.players) p.wins = preWins;
    } else {
      for (const p of this.players) p.wins = preWins;
    }
    const champ = this.players[winnerPid] ?? this.players[0];
    for (const p of this.players) {
      if (this.areEnemies(champ, p)) {
        p.hp = Math.min(p.maxHp, 5);
      } else {
        p.hp = p.maxHp;
      }
    }
  }

  /** Test Mode helper: immediately launches a real 5th-round championship-winning melee attack so windup, contact, slow-mo launch, spotlight, and victory music play in true sequence. */
  public triggerMatchFinishTest(winnerPid: PlayerId, targetWins = 5): void {
    if (this.players.length < 2) return;
    this.setupMatchPointTest(winnerPid, targetWins);
    const champ = this.players[winnerPid] ?? this.players[0];
    const enemies = this.players.filter((p) => this.areEnemies(champ, p) && p.hp > 0);
    if (enemies.length === 0) return;
    const victim = enemies[enemies.length - 1];
    // Eliminate any extra enemies silently first so `victim` is the decisive final KO
    for (let i = 0; i < enemies.length - 1; i++) {
      enemies[i].hp = 0;
      this.koAnnounced[enemies[i].id] = true;
    }
    // Clear defensive invulnerabilities on the dummy target so the real melee blow is guaranteed lethal
    victim.tunnelState = null;
    victim.shieldTimer = 0;
    victim.vel.x = 0;
    victim.vel.y = 0;
    victim.selfVel.x = 0;
    victim.selfVel.y = 0;
    victim.knockbackVel.x = 0;
    victim.knockbackVel.y = 0;
    // Position winner cleanly inside melee striking distance facing the victim (biasing toward arena center so no wall blocks LOS)
    const cx = this.arena.width * 0.5;
    const cy = this.arena.height * 0.5;
    const toVictimX = victim.pos.x - champ.pos.x;
    const toVictimY = victim.pos.y - champ.pos.y;
    const toCenterX = cx - victim.pos.x;
    const toCenterY = cy - victim.pos.y;
    const strikeDist = Math.min(54, Math.max(38, this.meleeRangeOf(champ) * 0.68));
    const margin = WALL_THICKNESS + champ.radius + 70;
    victim.pos.x = Math.max(margin, Math.min(this.arena.width - margin, victim.pos.x));
    victim.pos.y = Math.max(margin, Math.min(this.arena.height - margin, victim.pos.y));
    const dirLen = Math.hypot(toVictimX, toVictimY);
    const cenLen = Math.hypot(toCenterX, toCenterY);
    // Stand on the arena-center side of victim when close to an edge, otherwise keep current approach angle
    const useCenterDir =
      cenLen > 1 &&
      (dirLen <= 1 ||
        victim.pos.x < margin + 40 ||
        victim.pos.x > this.arena.width - margin - 40 ||
        victim.pos.y < margin + 40 ||
        victim.pos.y > this.arena.height - margin - 40);
    const nx = useCenterDir ? -toCenterX / cenLen : toVictimX / dirLen;
    const ny = useCenterDir ? -toCenterY / cenLen : toVictimY / dirLen;
    champ.pos.x = victim.pos.x - nx * strikeDist;
    champ.pos.y = victim.pos.y - ny * strikeDist;
    champ.z = victim.z;
    champ.groundZ = victim.groundZ;
    champ.vel.x = 0;
    champ.vel.y = 0;
    champ.selfVel.x = 0;
    champ.selfVel.y = 0;
    champ.facingAngle = Math.atan2(victim.pos.y - champ.pos.y, victim.pos.x - champ.pos.x);
    champ.meleeCooldownTimer = 0;
    champ.meleePhase = 'idle';
    champ.meleePhaseTimer = 0;
    this.startMeleeAttack(champ);
  }

  /** Test Mode helper: fills the selected cat's skill meter (if its breed has a skill). */
  public fillSkillMeter(id: PlayerId): void {
    if (this.arena.waterpark) return;
    const p = this.players[id];
    if (!p || p.skillActive) return;
    this.addSkillMeter(p, SKILL_METER_MAX, true);
  }

  /** Test Mode helper: spawns a physical Meowgic Tome in front of the selected player. */
  public spawnTomeNearPlayer(id: PlayerId): void {
    const p = this.players[id];
    if (!p) return;
    const dist = 72;
    const target: Vec2 = {
      x: p.pos.x + Math.cos(p.facingAngle) * dist,
      y: p.pos.y + Math.sin(p.facingAngle) * dist,
    };
    this.spawnTomeAt(target, p.groundZ);
  }

  /** Tutorial helper: empties the room of every loose item (furniture and the feeder stay). */
  public clearLooseItems(): void {
    this.bombs = [];
    this.boxes = [];
    this.treats = [];
    this.pushableProps = [];
    this.tomes = [];
    this.darts = [];
    this.kitchenItems = [];
  }

  /** Tutorial helper: puts a sealed treat stick on the floor. */
  public placeTreat(pos: Vec2): void {
    placeTreatCore(this.coreCtx, { ...pos });
    this.emit({ type: 'treat-spawn', pos });
  }

  /** Tutorial helper: puts a mystery box on the floor. */
  public placeBox(pos: Vec2): void {
    this.boxes.push({
      id: this.nextEntityId++,
      pos: { ...pos },
      radius: BOX_RADIUS,
      angle: 0.2,
      spawnAnimTimer: 0.3,
      pulsePhase: 0,
    });
  }

  /** Food scales with surviving players, including bots but excluding decoys. */
  private extraFoodPlayers(): number {
    return Math.max(0, this.players.filter(p => p.hp > 0).length - 2);
  }

  /** Test Mode can also start a release while the bowl is full or already dispensing. */
  public triggerFeederDispense(): void {
    triggerFeederDispenseCore(this.coreCtx);
  }

  public updateConfig(next: GameConfig): void {
    this.config = next;
    // Scale live HP proportionally if each cat's maxHp changed mid-round
    for (const p of this.players) {
      const nextStats = getBreedStats(p.breed, next);
      if (p.maxHp > 0 && nextStats.maxHp !== p.maxHp) {
        p.hp = Math.min(nextStats.maxHp, (p.hp / p.maxHp) * nextStats.maxHp);
      }
      p.maxHp = nextStats.maxHp;
      p.maxEnergy = nextStats.maxEnergy;
      p.energy = Math.min(nextStats.maxEnergy, p.energy);
    }
    // Keep Healing Pack & Mega Shot capacities and timers in sync if changed mid-round
    const nextPackCap = Math.max(1, next.tomeHealPackAmount);
    const nextPackDur = Math.max(1, next.tomeHealPackDuration);
    const nextMegaCap = Math.max(1, Math.round(next.tomeMegaShotCharges));
    const standardSlots = !this.arena.bath && !this.arena.snowBackyard && !this.arena.waterpark;
    for (const p of this.players) {
      p.healPackMax = nextPackCap;
      if (p.healPackRemaining > nextPackCap) {
        p.healPackRemaining = nextPackCap;
      }
      if (p.healPackRemaining > 0.01) {
        p.healPackDuration = nextPackDur;
        if (p.healPackTimer > nextPackDur) p.healPackTimer = nextPackDur;
      }
      p.megaShotMax = standardSlots ? Math.max(SPRING_MAX_CARRY, nextMegaCap) : nextMegaCap;
      if (p.megaShotCharges > p.megaShotMax) {
        p.megaShotCharges = p.megaShotMax;
      }
      if (standardSlots && p.megaShotCharges > 0) {
        p.springs = Math.min(p.springs, Math.max(0, SPRING_MAX_CARRY - p.megaShotCharges));
      }
    }
    // Update untouched treat sticks to the newly configured 1:1 food amount
    for (const treat of this.treats) {
      if (!treat.opened && Math.abs(treat.amount - treat.maxAmount) < 1e-3) {
        treat.amount = next.treatEnergyAmount;
        treat.maxAmount = next.treatEnergyAmount;
      }
    }
    // Sync automatic feeder capacity & countdown interval cleanly mid-round
    if (this.feeder) {
      const nextInterval = Math.max(2, next.feederInterval);
      const nextMax = Math.max(10, next.feederMaxFood);
      this.feeder.interval = nextInterval;
      this.feeder.maxAmount = nextMax;
      this.feeder.amount = Math.min(this.feeder.amount, nextMax);
      if (this.feeder.amount >= nextMax - 0.01) {
        this.feeder.isFull = true;
        this.feeder.timer = 0;
      } else {
        if (this.feeder.isFull) {
          this.feeder.isFull = false;
          this.feeder.timer = nextInterval;
        } else {
          this.feeder.timer = Math.min(this.feeder.timer, nextInterval);
        }
      }
    }
  }

  private createFeeder(): AutomaticFeederEntity | null {
    return createFeederCore(this.coreCtx);
  }

  public resetRound(resetScores = false, silent = false): void {
    this.ensureUniqueActiveBreeds();
    const prevWins = this.players.map((p) => (resetScores ? 0 : p.wins));
    if (resetScores) this.teamWins = [0, 0];
    this.winnerTeam = null;
    const { spawns, facing } = this.getRoundSpawns();
    this.players = Array.from({ length: this.playerCount }, (_, id) =>
      this.createPlayer(id, prevWins[id] ?? 0, spawns[id], facing[id])
    );
    this.darts = [];
    this.bombs = [];
    this.treats = [];
    this.feeder = this.createFeeder();
    this.sprinklers = createSprinklersForArena(this.arena, () => this.rand());
    this.fx.reset();
    this.waterPark.resetRound();
    this.seesaws = createSeesawsForArena(this.arena);
    this.feederPourParticleTimer = 0;
    this.boxes = [];
    this.pushableProps = [];
    this.kitchenItems = kitchenItemsFor(this.arena);
    this.rackRestockLeftById.clear();
    this.rackRestockTimers = {};
    this.tomes = [];
    this.hairballs = [];
    this.peePuddles = [];
    this.peeStingTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.hissBlastDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.rampageRoarDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.rampageSlamDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.yowlBeat1Done = Array.from({ length: MAX_PLAYERS }, () => false);
    this.yowlRallyDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.spaceHeaters = [];
    this.heaterPlaceDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.heaterPulseTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.shadowClones = [];
    this.stormState = Array.from({ length: MAX_PLAYERS }, () => null);
    this.bunnyState = Array.from({ length: MAX_PLAYERS }, () => null);
    this.laserFlickVel = Array.from({ length: MAX_PLAYERS }, () => ({ x: 0, y: 0 }));
    this.laserSteerAngle = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.laserClickOnDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.laserClickOffDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.roombaBumpCooldown = Array.from({ length: MAX_PLAYERS }, () =>
      Array.from({ length: MAX_PLAYERS }, () => 0)
    );
    this.koAnnounced = Array.from({ length: MAX_PLAYERS }, () => false);
    this.winnerId = null;
    this.hitstopTimer = 0;
    this.cinematics.reset();
    this.lastHitBy = Array.from({ length: MAX_PLAYERS }, () => null);
    this.hitstopInputBuffer = Array.from({ length: MAX_PLAYERS }, () => ({
      dash: false,
      jump: false,
      melee: false,
      dart: false,
    }));
    this.simTime = 0;
    // Reserve back counters and treehouse canopy/seesaw-step surfaces for clean play.
    // Kitchen pantry/fridge and Purr Playground high perches stay registered so their knockable props work natively.
    this.furnitureSurfaces = getFurnitureSurfaces(this.arena).filter(({ obs }) =>
      ![
        'sink', 'range',
        'treehouse-west', 'treehouse-north', 'treehouse-south', 'treehouse-east',
        'treehouse-corner-nw', 'treehouse-corner-ne', 'treehouse-corner-sw', 'treehouse-corner-se',
        'rope-bridge', 'stump-tier1', 'stump-tier2',
      ].includes(obs.prop ?? '')
    );
    this.bombSpawnTimer = this.config.bombSpawnInterval * 0.55;
    this.boxSpawnTimer = this.config.boxSpawnInterval * 0.7;
    this.propSpawnTimer = this.config.propSpawnInterval * 0.75;
    this.springSpawnTimer = SPRING_SPAWN_INTERVAL;
    this.treehouseMegaSpringTimer = 0;
    this.wallBumpCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);

    // Spawn 1 initial water balloon / sparse sea mine on the map so hazards exist right away without clutter
    const maxMines = this.arena.waterpark
      ? Math.min(
          this.config.maxBombs,
          this.arena.size === 'large' ? WATERPARK.mines.maxLarge : WATERPARK.mines.maxSmall
        )
      : this.config.maxBombs;
    const initialCount = Math.min(1, maxMines);
    for (let i = 0; i < initialCount; i++) {
      this.trySpawnBomb();
    }
    this.treatRefillTimer = TREAT_REFILL_INTERVAL;
    if (this.arena.waterpark) {
      this.waterPark.restockWaterFish(true);
    } else {
      this.restockTreats(true);
    }
    // Spawn initial breakable floor boxes (or tiered floating mystery blind boxes on Whirlpool Park!)
    const maxBoxesCap = this.arena.waterpark?.whirlpool
      ? Math.min(this.config.maxBreakableBoxes + 1, this.arena.size === 'large' ? 5 : 4)
      : this.arena.waterpark
        ? Math.min(
            this.config.maxBreakableBoxes,
            this.arena.size === 'large' ? WATERPARK.crates.maxLarge : WATERPARK.crates.maxSmall
          )
        : this.config.maxBreakableBoxes;
    const initialBoxCount = Math.min(
      this.arena.waterpark?.whirlpool ? 3 : this.furnitureSurfaces.length > 0 ? 1 : 2,
      maxBoxesCap
    );
    if (this.arena.waterpark || initialBoxCount === 0) {
      for (let i = 0; i < initialBoxCount; i++) {
        this.trySpawnBreakableBox();
      }
    } else {
      this.spawnOpeningBoxes();
    }
    if (this.furnitureSurfaces.length > 0 && !this.arena.waterpark) {
      const initialPropCount = Math.min(2, this.config.maxPushableProps);
      for (let i = 0; i < initialPropCount; i++) {
        this.trySpawnPushableProp();
      }
    }
    spawnInitialCatLoftLootCore(this.coreCtx);
    spawnInitialKitchenHighLootCore(this.coreCtx);
    spawnInitialPlaygroundHighLootCore(this.coreCtx);
    if (this.arena.treehouse) {
      this.spawnInitialTreehouseSprings();
    }
    if (!silent && !this.paused) {
      if (this.roundIntroEnabled) {
        this.startRoundIntro();
      } else {
        this.emit({ type: 'round-start' });
      }
    }
  }

  /** Starts the pre-round player spotlight roll-call followed by a 3-2-1 pull-out countdown. */
  public startRoundIntro(): void {
    this.cinematics.startRoundIntro();
  }

  /** Cancels any active pre-round intro so gameplay resumes immediately (used by Test Mode). */
  public cancelRoundIntro(): void {
    this.cinematics.cancelRoundIntro();
  }

  /** True while the pre-round spotlight or 3-2-1 countdown is freezing combat inputs & timers. */
  public isRoundIntroBlocking(): boolean {
    return this.cinematics.isRoundIntroBlocking();
  }

  /**
   * Piecewise-linear speed & attack multiplier driven by the cat's Energy (0..maxEnergy).
   * At or above 70% Energy => 1.0 (100%, full feel). Below 70% => drops linearly down to
   * energyMinPct / 100 (default 0.40) at 0 Energy, synced with the overhead energy bar reveal.
   * Momo's Vacuum Ride ignores low-Energy penalties for both movement and attack damage.
   */
  public getEnergyStatScale(p: PlayerState): number {
    return getEnergyStatScaleCore(this.coreCtx, p);
  }

  public getEnergyPassiveSkillScale(p: PlayerState): number {
    return getEnergyPassiveSkillScaleCore(p);
  }

  public canAffordDash(p: PlayerState): boolean {
    return canAffordDashCore(this.coreCtx, p);
  }

  public getZoomiesMultiplier(p: PlayerState): number {
    return getZoomiesMultiplierCore(this.coreCtx, p);
  }

  public getEffectiveStatScale(p: PlayerState): number {
    return getEffectiveStatScaleCore(this.coreCtx, p);
  }

  public getEffectiveSpeedScale(p: PlayerState): number {
    return getEffectiveSpeedScaleCore(this.coreCtx, p);
  }

  private incomingDamage(p: PlayerState, damage: number): number {
    return incomingDamageCore(p, damage);
  }

  /** World-space position of a treat stick's tear-open puree tip. */
  public getTreatTipPos(treat: TreatStickEntity): Vec2 {
    return getTreatTipPosCore(treat);
  }

  public step(dt: number, frames: PlayerControlFrame[]): void {
    if (this.paused) return;

    if (this.cinematics.updateRoundIntro(dt)) return;

    const count = this.players.length;

    // Brief combat hitstop freeze-frame: buffer any rising-edge presses so zero inputs are dropped
    if (this.hitstopTimer > 0) {
      for (let pid = 0; pid < count; pid++) {
        const f = frames[pid];
        if (!f) continue;
        const buf = this.hitstopInputBuffer[pid];
        if (f.dashPressed) buf.dash = true;
        if (f.jumpPressed) buf.jump = true;
        if (f.meleePressed) buf.melee = true;
        if (f.dartPressed) buf.dart = true;
      }
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      if (this.dramaticFinish) {
        this.dramaticFinish.elapsed += dt;
        this.timeScale = 0;
      }
      return;
    }

    // Update dramatic slow-mo / finish timeline (driven by real-time `dt`)
    this.cinematics.updateTimeScale(dt);

    const simDt = dt * this.timeScale;

    // Merge any inputs buffered during hitstop into this frame
    const effectiveFrames: PlayerControlFrame[] = Array.from({ length: count }, (_, pid) => {
      const f = frames[pid] ?? NEUTRAL_FRAME;
      const buf = this.hitstopInputBuffer[pid];
      if (buf && (buf.dash || buf.jump || buf.melee || buf.dart)) {
        const merged: PlayerControlFrame = {
          ...f,
          dashPressed: f.dashPressed || buf.dash,
          jumpPressed: f.jumpPressed || buf.jump,
          meleePressed: f.meleePressed || buf.melee,
          dartPressed: f.dartPressed || buf.dart,
        };
        buf.dash = false;
        buf.jump = false;
        buf.melee = false;
        buf.dart = false;
        return merged;
      }
      return f;
    });

    this.simTime += simDt;

    // Keep visual effects animating even after KO
    this.fx.update(simDt, {
      arenaWidth: this.arena.width,
      simTime: this.simTime,
      players: this.players,
      shadowClones: this.shadowClones,
    });
    // Hairballs already in the air still land after a KO (they just can't hurt anyone)
    this.updateHairballs(simDt);
    this.updatePeePuddleTimers(simDt);
    this.updateSpaceHeaterTimers(simDt);

    if (this.winnerId !== null) {
      // Let the final impact finish scattering ceramic fragments, pillow feathers, or KO water splashes.
      for (const item of this.kitchenItems) {
        if (item.state === 'broken') item.age += simDt;
        if (item.puffAge !== undefined) item.puffAge += simDt;
      }
      const df = this.dramaticFinish?.isMatchWin ? this.dramaticFinish : null;
      const victim = df ? this.players[df.victimId] : undefined;
      if (df) df.activelyGroomingIds = [];
      for (const p of this.players) {
        // Let the final blow's red hurt flash fade so the sleeping cat looks just like any other KO
        p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - simDt);
        if (p.hp <= 0) {
          if (this.arena.waterpark && p.waterpark?.fellInWater) {
            this.waterPark.advanceKoFall(p, simDt);
          } else if (p.z > p.groundZ || p.vz > 0) {
            // Settle gently onto the floor so the KO'd cat curls right up asleep on the spot
            p.vz -= 980 * simDt;
            p.z += p.vz * simDt;
            if (p.z <= p.groundZ) {
              p.z = p.groundZ;
              p.vz = 0;
            }
          }
        } else {
          // Let the victorious cat smoothly finish its follow-through swing
          if (p.meleePhase === 'windup' || p.meleePhase === 'active' || p.meleePhase === 'recover') {
            p.meleePhaseTimer -= simDt;
            if (p.meleePhaseTimer <= 0) {
              p.meleePhase = 'idle';
              p.meleePhaseTimer = 0;
            }
          }

          // Nearby winning cat(s): during celebration, pad over beside the sleeping defeated cat & lick it!
          const groomSpot = df?.groomSpots[p.id];
          if (df && df.phase === 'celebrate' && victim && groomSpot && df.groomingWinnerIds.includes(p.id)) {
            const sx = groomSpot.x - p.pos.x;
            const sy = groomSpot.y - p.pos.y;
            const spotDist = Math.hypot(sx, sy);
            const walking = spotDist > 5;
            // Head where it's walking, then turn to face the sleeping cat once beside it
            const lookX = walking ? sx : victim.pos.x - p.pos.x;
            const lookY = walking ? sy : victim.pos.y - p.pos.y;
            if (Math.hypot(lookX, lookY) > 1) {
              const diff = normalizeAngle(Math.atan2(lookY, lookX) - p.facingAngle);
              p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, simDt * 12));
            }
            if (walking) {
              const stepSpeed = Math.min(185, 60 + spotDist * 4.5);
              const step = Math.min(spotDist, stepSpeed * simDt);
              p.vel.x = (sx / spotDist) * stepSpeed;
              p.vel.y = (sy / spotDist) * stepSpeed;
              p.pos.x += (sx / spotDist) * step;
              p.pos.y += (sy / spotDist) * step;
            } else {
              p.vel.x = 0;
              p.vel.y = 0;
              p.selfVel.x = 0;
              p.selfVel.y = 0;
              p.knockbackVel.x = 0;
              p.knockbackVel.y = 0;
              const prevBeat = Math.floor(p.healPhase);
              p.healPhase += simDt * 2.4;
              if (Math.floor(p.healPhase) > prevBeat) {
                this.emit({ type: 'victory-groom-lick', player: p });
              }
              df.activelyGroomingIds.push(p.id);
            }
          } else {
            const damp = Math.exp(-7.5 * simDt);
            p.vel.x *= damp;
            p.vel.y *= damp;
            p.selfVel.x *= damp;
            p.selfVel.y *= damp;
            p.knockbackVel.x *= damp;
            p.knockbackVel.y *= damp;
          }

          if (p.z > p.groundZ || p.vz > 0) {
            p.vz -= 980 * simDt;
            p.z += p.vz * simDt;
            if (p.z <= p.groundZ) {
              p.z = p.groundZ;
              p.vz = 0;
            }
          }
        }
      }
      return;
    }

    dt = simDt;

    // `resetRound` restarts the timers once spawning is back on
    if (!this.autoSpawns) {
      this.bombSpawnTimer = this.boxSpawnTimer = this.propSpawnTimer = this.springSpawnTimer = Infinity;
    }

    // Reset per-frame eater counters on treat sticks & automatic feeder before updating players
    for (const treat of this.treats) {
      treat.activeEaters = 0;
    }
    if (this.feeder) this.feeder.activeEaters = 0;
    if (this.arena.waterpark) {
      this.waterPark.clearDriverInputs();
    }

    // 1. Update players (input, physics, eating, attack windups & spring throws)
    for (let pid = 0; pid < count; pid++) {
      this.updatePlayer(this.players[pid], effectiveFrames[pid], dt);
    }

    if (this.arena.waterpark) {
      this.waterPark.updateKayaks(dt);
    }

    if (this.arena.bath) {
      updateBath(
        this.arena,
        this.players,
        dt,
        (victim, source, amount) => {
          if (source && this.areEnemies(source, victim)) {
            // Continuous damage uses Nine Lives mitigation without triggering a new impact each frame.
            const before = victim.hp;
            victim.hp = Math.max(0, victim.hp - this.incomingDamage(victim, amount));
            victim.boundaryDamageTotal += Math.max(0, before - victim.hp);
            if (!victim.hp) victim.bath!.killedBy = source.id;
          }
        },
        {
          onRefill: (p) => this.emit({ type: 'water-refill', player: p }),
          onFluff: (p) => this.emit({ type: 'dryer-fluff', player: p }),
        },
        this.simTime
      );
      // Refilling the second cell while already aiming can also complete a charge.
      for (const p of this.players) {
        const bath = p.bath!;
        if (p.hp <= 0 || waterCharge(p) < 1) bath.powerReadyAt = null;
        else if (bath.powerReadyAt === null) {
          bath.powerReadyAt = this.simTime;
          this.emit({ type: 'water-ready', player: p });
        }
      }
    }

    if (this.arena.backyard) {
      updateBackyard(this.arena, this.sprinklers, this.players, dt, {
        onSprinklerWarn: (sp) => this.emit({ type: 'sprinkler-warn', pos: sp.pos }),
        onSprinklerStart: (sp) => this.emit({ type: 'sprinkler-start', pos: sp.pos }),
        onCatSoaked: (cat) => this.emit({ type: 'sprinkler-soak', player: cat }),
        onCatDriedStep: (cat, finished) => {
          if (finished) this.emit({ type: 'bbq-dry-finish', player: cat });
        },
        damageWet: (victim, source, amount) => {
          const before = victim.hp;
          victim.hp = Math.max(0, victim.hp - this.incomingDamage(victim, amount));
          // Record continuous wet DoT as environmental drain so it never spams per-frame combat hit text/bubbles.
          victim.boundaryDamageTotal += Math.max(0, before - victim.hp);
          if (!victim.hp && source && this.areEnemies(source, victim)) {
            victim.backyard!.killedBy = source.id;
          }
        },
      }, () => this.rand());
    }

    if (this.arena.snowBackyard) {
      updateSnowBackyard(this.arena, this.players, this.spaceHeaters, dt, {
        damageCold: (victim, source, amount) => {
          const before = victim.hp;
          victim.hp = Math.max(0, victim.hp - this.incomingDamage(victim, amount));
          // Record continuous snow-cold DoT as environmental drain so it never spams per-frame combat hit bubbles.
          victim.boundaryDamageTotal += Math.max(0, before - victim.hp);
          if (!victim.hp && source && this.areEnemies(source, victim)) {
            victim.snowBackyard!.killedBy = source.id;
          }
        },
        onColdParticle: (cat) => this.emit({ type: 'snow-chill', player: cat }),
        onWarmSteam: (cat) => this.emit({ type: 'snow-warm', player: cat }),
      }, this.simTime);
    }

    // 2. Player vs Player body collision
    this.resolvePlayerPlayerCollision();

    // 3. Player vs Arena Obstacle collisions (height-aware for jumpable furniture)
    for (const p of this.players) {
      if (p.hp <= 0) continue;
      if (p.tunnelState || p.treehouse?.onSeesawSwing || p.treehouse?.climb) {
        // Cats zipping inside a plush tunnel, riding a seesaw lever swing or climbing a vine ladder are driven directly by the mechanism
        continue;
      }
      if (this.waterPark.handlePlayerObstacleCollision(p)) {
        continue;
      }
      this.wallBumpCooldown[p.id] = Math.max(0, this.wallBumpCooldown[p.id] - dt);
      const vx = p.vel.x;
      const vy = p.vel.y;
      const useHeadCollider =
        p.skillActive !== 'scratcher-rampage' && p.skillActive !== 'roomba-ride';
      const headScale = p.radius / PLAYER_RADIUS;
      const headOffset = useHeadCollider ? CAT_HEAD_COLLISION_OFFSET * headScale : 0;
      const headRadius = useHeadCollider ? CAT_HEAD_COLLISION_RADIUS * headScale : 0;
      let bumped = false;
      let bumpedSolid = false;
      for (let pass = 0; pass < 2; pass++) {
        let passHit = false;
        for (const obs of this.arena.obstacles) {
          // Cats high enough to clear a jumpable furniture piece—or mid-vault onto a verified
          // jumpable target / over a low sofa or armchair backrest—pass smoothly without snagging
          const vaultingOntoJumpable =
            p.jumpPhase === 'airborne' &&
            p.jumpAirDuration > 0 &&
            p.jumpTargetZ > 0 &&
            obs.jumpable;
          const clearingVaultBarrier =
            obs.vaultHeight !== undefined &&
            p.jumpPhase === 'airborne' &&
            p.jumpAirDuration > 0 &&
            p.jumpVaultHeight >= obs.vaultHeight;
          const underPassBridge =
            Boolean(obs.passUnder) &&
            obs.surfaceHeight !== undefined &&
            p.z < obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN;
          if (
            vaultingOntoJumpable ||
            clearingVaultBarrier ||
            underPassBridge ||
            (obs.jumpable &&
              obs.surfaceHeight !== undefined &&
              p.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN)
          ) {
            continue;
          }
          if (
            resolveCatRectCollision(
              p.pos,
              p.vel,
              p.radius,
              p.facingAngle,
              headOffset,
              headRadius,
              obs
            )
          ) {
            bumped = true;
            passHit = true;
            if (!obs.jumpable) bumpedSolid = true;
          }
        }
        if (!passHit) break;
      }
      if (bumped) {
        if (Math.abs(p.vel.x) < 1e-3) {
          p.knockbackVel.x = 0;
          p.selfVel.x = 0;
          if (bumpedSolid) {
            p.jumpLaunchBoost.x = 0;
            p.jumpAirVel.x = 0;
          }
        }
        if (Math.abs(p.vel.y) < 1e-3) {
          p.knockbackVel.y = 0;
          p.selfVel.y = 0;
          if (bumpedSolid) {
            p.jumpLaunchBoost.y = 0;
            p.jumpAirVel.y = 0;
          }
        }
      }
      if (bumped && p.laserHookedBy !== null) this.checkLaserCrash(p, vx, vy);
      if (
        bumpedSolid &&
        !outsideArena(this.arena, p.pos) &&
        p.pillowKnockbackTimer > 0 &&
        p.pillowWallSplatCooldown <= 0 &&
        p.hp > 0
      ) {
        const dvx = p.vel.x - vx;
        const dvy = p.vel.y - vy;
        const impactSpeed = Math.hypot(dvx, dvy);
        if (impactSpeed >= PILLOW_WALL_SPLAT_MIN_SPEED) {
          const nx = dvx / impactSpeed;
          const ny = dvy / impactSpeed;
          const attacker =
            p.pillowKnockbackAttackerId !== null
              ? this.players[p.pillowKnockbackAttackerId]
              : undefined;
          p.pillowKnockbackTimer = 0;
          p.pillowKnockbackAttackerId = null;
          p.knockbackLockTimer = 0;
          p.pillowWallSplatCooldown = PILLOW_WALL_SPLAT_COOLDOWN;
          p.pillowWallSplatCount += 1;
          p.stunTimer = Math.max(p.stunTimer, PILLOW_WALL_SPLAT_STUN);
          p.hitstunTimer = Math.max(p.hitstunTimer, PILLOW_WALL_SPLAT_STUN);
          p.vel.x = 0;
          p.vel.y = 0;
          p.knockbackVel.x = 0;
          p.knockbackVel.y = 0;
          p.selfVel.x = 0;
          p.selfVel.y = 0;
          p.dashTimer = 0;
          this.damagePlayer(
            p,
            PILLOW_WALL_SPLAT_DAMAGE,
            nx * PILLOW_WALL_SPLAT_BOUNCE,
            ny * PILLOW_WALL_SPLAT_BOUNCE,
            'pillow',
            attacker
          );
          if (attacker && attacker.hp > 0 && this.areEnemies(attacker, p)) {
            this.addSkillMeter(attacker, PILLOW_SPLAT_SKILL_GAIN);
          }
          const wallPos = { x: p.pos.x - nx * p.radius, y: p.pos.y - ny * p.radius };
          this.emit({ type: 'pillow-wall-splat', victim: p, wallPos, impactSpeed });
        }
      }
      if (bumped && this.wallBumpCooldown[p.id] <= 0) {
        // Speed lost into the wall = how hard the cat hit it
        const impactSpeed = Math.hypot(vx - p.vel.x, vy - p.vel.y);
        if (impactSpeed >= WALL_BUMP_MIN_SPEED) {
          this.wallBumpCooldown[p.id] = 0.35;
          this.emit({ type: 'wall-bump', player: p, impactSpeed });
          if (p.skillActive === 'roomba-ride') {
            p.roombaBumpAge = 0;
          }
        }
      }

      // Solid fulcrum log collision for Treehouse Park Giant Seesaws (cats walk around the central axle instead of clipping through it!)
      if (this.seesaws.length > 0 && p.z < TREEHOUSE.seesawPivotY + 8 && !p.treehouse?.onSeesawSwing) {
        const fulcR = TREEHOUSE.seesawFulcrumRadius;
        for (const s of this.seesaws) {
          const fdx = p.pos.x - s.config.pivot.x;
          const fdy = p.pos.y - s.config.pivot.y;
          const minDist = p.radius + fulcR;
          const distSq = fdx * fdx + fdy * fdy;
          if (distSq > 1e-6 && distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = fdx / dist;
            const ny = fdy / dist;
            const overlap = minDist - dist;
            p.pos.x += nx * overlap;
            p.pos.y += ny * overlap;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) {
              p.vel.x -= vn * nx;
              p.vel.y -= vn * ny;
            }
          }
        }
      }

      // Resolve vertical landing / drop-off after horizontal movement & wall clamping
      this.resolvePlayerVerticalSupport(p, dt);

      // Playground signature terrains: Plush Cat Tunnels & Bouncy Hammocks
      this.resolvePlaygroundTerrains(p);

      // Solid collision with Automatic Feeder tower body (cats walk around it; high jumps clear it)
      if (this.feeder && p.z < 60) {
        const feeder = this.feeder;
        const resolveFeederCircle = (cx: number, cy: number, r: number): { dx: number; dy: number } => {
          const fdx = cx - feeder.pos.x;
          const fdy = cy - feeder.pos.y;
          const minFDist = r + feeder.bodyRadius;
          const fDistSq = fdx * fdx + fdy * fdy;
          if (fDistSq > 1e-6 && fDistSq < minFDist * minFDist) {
            const dist = Math.sqrt(fDistSq);
            const nx = fdx / dist;
            const ny = fdy / dist;
            const overlap = minFDist - dist;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) {
              p.vel.x -= vn * nx;
              p.vel.y -= vn * ny;
            }
            return { dx: nx * overlap, dy: ny * overlap };
          }
          return { dx: 0, dy: 0 };
        };
        const bodyPush = resolveFeederCircle(p.pos.x, p.pos.y, p.radius);
        p.pos.x += bodyPush.dx;
        p.pos.y += bodyPush.dy;
        if (headOffset > 0 && headRadius > 0) {
          const headPush = resolveFeederCircle(
            p.pos.x + Math.cos(p.facingAngle) * headOffset,
            p.pos.y + Math.sin(p.facingAngle) * headOffset,
            headRadius
          );
          p.pos.x += headPush.dx;
          p.pos.y += headPush.dy;
        }
      }
      // Solid hub collision with Backyard Lawn Sprinkler turrets (jumping clears the low hub cleanly)
      if (this.sprinklers.length > 0 && p.z < BACKYARD.sprinkler.turretHeight) {
        const spRad = BACKYARD.sprinkler.turretRadius;
        for (const sp of this.sprinklers) {
          const sdx = p.pos.x - sp.pos.x;
          const sdy = p.pos.y - sp.pos.y;
          const minDist = p.radius + spRad;
          const distSq = sdx * sdx + sdy * sdy;
          if (distSq > 1e-6 && distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = sdx / dist;
            const ny = sdy / dist;
            const overlap = minDist - dist;
            p.pos.x += nx * overlap;
            p.pos.y += ny * overlap;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) {
              p.vel.x -= vn * nx;
              p.vel.y -= vn * ny;
            }
          }
        }
      }
      // Soft low rim collision with the feeder's food bowl so grounded cats stand around the bowl instead of inside the kibble
      if (this.feeder && p.z < 12) {
        const bdx = p.pos.x - this.feeder.bowlPos.x;
        const bdy = p.pos.y - this.feeder.bowlPos.y;
        const minBDist = p.radius + FEEDER_BOWL_SOFT_RADIUS;
        const bDistSq = bdx * bdx + bdy * bdy;
        if (bDistSq > 1e-6 && bDistSq < minBDist * minBDist) {
          const dist = Math.sqrt(bDistSq);
          const nx = bdx / dist;
          const ny = bdy / dist;
          const overlap = minBDist - dist;
          p.pos.x += nx * overlap;
          p.pos.y += ny * overlap;
          const vn = p.vel.x * nx + p.vel.y * ny;
          if (vn < 0) {
            p.vel.x -= vn * nx;
            p.vel.y -= vn * ny;
          }
        }
      }

      // Soft collision with intact mystery boxes (ground or elevated Treehouse canopy!)
      // Momo cruising on his Roomba smashes right through them!
      {
        const roombaCruising =
          p.skillActive === 'roomba-ride' &&
          !isPlantedNow(p) &&
          Math.hypot(p.vel.x, p.vel.y) >= ROOMBA_RIDE.bumpMinSpeed;
        for (const box of [...this.boxes]) {
          if (Math.abs(p.z - (box.z ?? 0)) > 36) continue;
          const bdx = p.pos.x - box.pos.x;
          const bdy = p.pos.y - box.pos.y;
          const minDist = p.radius + box.radius;
          const distSq = bdx * bdx + bdy * bdy;
          if (distSq > 1e-6 && distSq < minDist * minDist) {
            if (roombaCruising) {
              p.roombaBumpAge = 0;
              this.emit({ type: 'roomba-bump', pos: box.pos, z: p.z, rider: p, hitCat: false });
              this.breakBox(box, p);
              continue;
            }
            const dist = Math.sqrt(distSq);
            const nx = bdx / dist;
            const ny = bdy / dist;
            const overlap = minDist - dist;
            p.pos.x += nx * overlap;
            p.pos.y += ny * overlap;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) {
              p.vel.x -= vn * nx;
              p.vel.y -= vn * ny;
            }
          }
        }
      }
    }

    // 3a. Treehouse Park Giant Seesaws & randomized North/South canopy Mega Springs
    stepTreehouseSeesawsCore(this.coreCtx, dt);
    stepTreehouseMegaSpringsCore(this.coreCtx, dt);

    // 3b. Update Yolo's Shadow Clones (flanking AI, attacks, physics & collision)
    this.updateShadowClones(dt);

    // 3c. Symmetric melee combat resolution (evaluated after BOTH players & clones moved)
    this.resolveMeleeCombat();

    // 4. Update toy springs & check hits
    this.updateDarts(dt);
    this.updateKitchenItems(dt);

    // 5. Update bombs & check contact explosions
    this.updateBombs(dt);

    // 5b. Update cat treat sticks and automatic feeder (or Fish School & Surface Fish on Water Park)
    if (this.arena.waterpark) {
      this.waterPark.updateFish(dt, effectiveFrames);
    } else {
      this.updateTreats(dt);
      this.updateFeeder(dt);
    }

    // 5c. Update breakable floor boxes, pushable furniture props & Meowgic Tomes
    this.updateBreakableBoxes(dt);
    this.updatePushableProps(dt);
    this.updateTomes(dt);

    // 5d. Maki's pee puddles sting opponents standing in them
    this.applyPeePuddleDamage(dt);

    // 5e. Didi's Space Heaters restore HP & Energy to Didi and allies inside their warm circle
    this.applySpaceHeaterWarmth(dt);

    // Environmental drain follows the cat centre, including during jumps.
    // No hitstun, knockback or combat invulnerability ticks at the boundary.
    for (const p of this.players) {
      if (p.hp <= 0 || !outsideArena(this.arena, p.pos)) continue;
      const loss = Math.min(p.hp, p.maxHp * (BOUNDARY_HP_PERCENT_PER_SECOND / 100) * dt);
      p.hp -= loss;
      p.boundaryDamageTotal += loss;
    }

    // 6. Check eliminations & Last Cat Standing win condition (supports 2..10 players)
    const newlyKoIds: PlayerId[] = [];
    for (const p of this.players) {
      if (p.hp <= 0) {
        p.hp = 0;
        if (!this.koAnnounced[p.id]) {
          this.koAnnounced[p.id] = true;
          newlyKoIds.push(p.id);
          const wetKO =
            p.bath?.killedBy ??
            p.backyard?.killedBy ??
            p.snowBackyard?.killedBy ??
            p.waterpark?.killedBy;
          if (p.bath) p.bath = bathState();
          if (p.backyard) p.backyard = backyardWetState();
          if (p.snowBackyard) p.snowBackyard = snowBackyardState();
          this.waterPark.handlePlayerKo(p);
          if (p.kitchenItem) {
            if (p.kitchenItem.kind === 'can' && p.kitchenItem.foodAmount > 0.12 && !outsideArena(this.arena, p.pos)) {
              const can = p.kitchenItem;
              can.owner = null;
              can.state = 'opened';
              can.pos = { x: p.pos.x, y: p.pos.y };
              can.z = getJumpableSurfaceAt(this.arena, can.pos, 0, p.z + 10);
              can.age = 0;
            } else {
              resetKitchenItem(p.kitchenItem);
            }
            p.kitchenItem = null;
          }
          p.tunnelState = null;
          p.eatingCan = false;
          if (p.skillActive) this.endSkill(p);
          p.meleePhase = 'idle';
          p.meleePhaseTimer = 0;
          p.stunTimer = 0;
          p.knockbackLockTimer = 0;
          p.pillowKnockbackTimer = 0;
          p.pillowKnockbackAttackerId = null;
          p.pillowWallSplatCooldown = 0;
          p.isEating = false;
          this.stopHealing(p);
          this.interruptRevive(p, true);
          this.clearReviveOnDowned(p);
          p.bunnyGrabbedBy = null;
          p.laserHookedBy = null;
          p.vel.x = 0;
          p.vel.y = 0;
          p.selfVel.x = 0;
          p.selfVel.y = 0;
          p.knockbackVel.x = 0;
          p.knockbackVel.y = 0;
          this.emit({ type: 'ko', player: p, attackerId: wetKO, wetKO: wetKO !== undefined });
        }
      }
    }

    const alivePlayers = this.players.filter((p) => p.hp > 0);
    if (this.isTeamMode()) {
      // Team Battle: the round ends when only one side (or nobody) is left standing
      const aliveTeams = new Set(alivePlayers.map((p) => p.team));
      if (aliveTeams.size <= 1) {
        for (const p of this.players) {
          if (p.skillActive) this.endSkill(p);
          if (p.reviveTargetId !== null) this.interruptRevive(p, false);
          this.clearReviveOnDowned(p);
        }
        if (alivePlayers.length > 0) {
          const team = alivePlayers[0].team as TeamId;
          this.winnerTeam = team;
          this.teamWins[team] += 1;
          // Every member shares the team score so per-cat `wins` == team wins
          for (const p of this.players) if (p.team === team) p.wins += 1;
          this.winnerId = alivePlayers[0].id;
        } else {
          this.winnerTeam = null;
          this.winnerId = 'draw';
        }
        const isMatchWin =
          this.roundsToWin > 0 &&
          this.winnerId !== 'draw' &&
          this.winnerTeam !== null &&
          this.teamWins[this.winnerTeam] >= this.roundsToWin;
        if (isMatchWin) {
          this.cinematics.beginDramaticFinish(newlyKoIds);
        } else {
          this.cinematics.clearNonMatchFinishState();
        }
        this.emit({ type: 'round-over', winner: this.winnerId, isMatchWin });
      }
      return;
    }
    if (alivePlayers.length === 1 && this.playerCount === 1) return;
    if (alivePlayers.length <= 1) {
      for (const p of this.players) {
        if (p.skillActive) this.endSkill(p);
      }
      if (alivePlayers.length === 1) {
        this.winnerId = alivePlayers[0].id;
        alivePlayers[0].wins += 1;
      } else {
        this.winnerId = 'draw';
      }
      const isMatchWin =
        this.roundsToWin > 0 &&
        this.winnerId !== 'draw' &&
        this.players[this.winnerId].wins >= this.roundsToWin;
      if (isMatchWin) {
        this.cinematics.beginDramaticFinish(newlyKoIds);
      } else {
        this.cinematics.clearNonMatchFinishState();
      }
      this.emit({ type: 'round-over', winner: this.winnerId, isMatchWin });
    }
  }

  /**
   * Spawn points for this round. Free-for-all uses the arena's spread-out spawn order;
   * Team Battle puts Red on the left half and Blue on the right half, facing the center.
   */
  private getRoundSpawns(): { spawns: Vec2[]; facing: number[] } {
    const base = getArenaSpawns(this.arena, this.playerCount);
    if (!this.isTeamMode()) return base;
    const pool = getArenaSpawns(this.arena, MAX_PLAYERS).spawns;
    const byX = [...pool].sort((a, b) => a.x - b.x);
    const red: PlayerId[] = [];
    const blue: PlayerId[] = [];
    for (let id = 0; id < this.playerCount; id++) (this.teams[id] === 1 ? blue : red).push(id);
    const spawns: Vec2[] = new Array(this.playerCount);
    const facing: number[] = new Array(this.playerCount);
    const cx = this.arena.width * 0.5;
    const cy = this.arena.height * 0.5;
    const place = (ids: PlayerId[], pts: Vec2[]) => {
      // Spread teammates top-to-bottom; for equal-Y spawns (e.g. Snowy Backyard 5v5),
      // break ties symmetrically by distance from center so Red and Blue mirror cleanly.
      const sorted = [...pts].sort(
        (a, b) => a.y - b.y || Math.abs(b.x - cx) - Math.abs(a.x - cx)
      );
      ids.forEach((id, i) => {
        const pt = sorted[i] ?? base.spawns[id];
        spawns[id] = { x: pt.x, y: pt.y };
        facing[id] = Math.atan2(cy - pt.y, cx - pt.x);
      });
    };
    place(red, byX.slice(0, red.length));
    place(blue, byX.slice(byX.length - blue.length));
    return { spawns, facing };
  }

  private updatePlayer(p: PlayerState, rawFrame: PlayerControlFrame, dt: number): void {
    updatePlayerCore(this.coreCtx, p, rawFrame, dt);
  }

  private computeCatJumpTarget(p: PlayerState, dirX: number, dirY: number) {
    return computeCatJumpTargetCore(this.coreCtx, p, dirX, dirY);
  }

  private resolvePlayerVerticalSupport(p: PlayerState, dt: number): void {
    resolvePlayerVerticalSupportCore(this.coreCtx, p, dt);
  }

  private tryStartLadderClimb(p: PlayerState, aim: Vec2): boolean {
    return tryStartLadderClimbCore(this.coreCtx, p, aim);
  }

  private advanceLadderClimb(p: PlayerState, frame: PlayerControlFrame, dt: number): void {
    advanceLadderClimbCore(this.coreCtx, p, frame, dt);
  }

  private dropOffLadder(p: PlayerState): void {
    dropOffLadderCore(this.coreCtx, p);
  }

  private resolvePlaygroundTerrains(p: PlayerState): void {
    resolvePlaygroundTerrainsCore(this.coreCtx, p);
  }

  private tickHealPackExpiry(p: PlayerState, dt: number): void {
    tickHealPackExpiryCore(this.coreCtx, p, dt);
  }

  private stopHealing(p: PlayerState, resetHold = false): void {
    stopHealingCore(p, resetHold);
  }

  private shouldDeferMeleeForHealPack(p: PlayerState, frame: PlayerControlFrame): boolean {
    return shouldDeferMeleeForHealPackCore(this.coreCtx, p, frame);
  }

  private resolvePlayerHealing(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean {
    return resolvePlayerHealingCore(this.coreCtx, p, frame, dt);
  }

  private clearReviveOnDowned(ally: PlayerState): void {
    clearReviveOnDownedCore(this.coreCtx, ally);
  }

  private interruptRevive(reviver: PlayerState, attacked: boolean): void {
    interruptReviveCore(this.coreCtx, reviver, attacked);
  }

  public reviveDurationFor(ally: PlayerState): number {
    return reviveDurationForCore(this.coreCtx, ally);
  }

  private resolvePlayerRevive(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean {
    return resolvePlayerReviveCore(this.coreCtx, p, frame, dt);
  }

  private resolvePlayerEating(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): { targetPos: Vec2; idealDist: number; kind: 'treat' | 'feeder' | 'can' } | null {
    return resolvePlayerEatingCore(this.coreCtx, p, frame, dt);
  }

  /**
   * Returns true if a missed melee swipe happened in genuine close-quarters combat (full 0.5s whiff penalty),
   * and false if the player was near an interactable object (pillow/can/cup/box/treat) or had no enemy close by
   * (light 0.15s recovery so missed pickups & prop swats never lock the cat in place).
   */
  private shouldUseFullWhiffRecovery(p: PlayerState): boolean {
    return shouldUseFullWhiffRecoveryCore(this.coreCtx, p);
  }

  private hasEnemyInMeleeStrikeZone(p: PlayerState, facing: number): boolean {
    return hasEnemyInMeleeStrikeZoneCore(this.coreCtx, p, facing);
  }

  private tryPickUpKitchenItem(p: PlayerState, held: boolean, facing: number): boolean {
    return tryPickUpKitchenItemCore(this.coreCtx, p, held, facing);
  }

  private startKitchenToss(p: PlayerState, precision: boolean, charge = 0): void {
    startKitchenTossCore(p, precision, charge);
  }

  private dishAim(
    p: PlayerState,
    precision: boolean,
    baseAngle = p.facingAngle,
    kind: KitchenKind = p.kitchenItem?.kind ?? 'plate',
    charge = 0
  ) {
    return dishAimCore(this.coreCtx, p, precision, baseAngle, kind, charge);
  }

  private updateKitchenItems(dt: number): void {
    updateKitchenItemsCore(this.coreCtx, dt);
  }

  private isScratcherSwinger(p: PlayerState): boolean {
    return isScratcherSwingerCore(p);
  }

  private swingsPan(p: PlayerState): boolean {
    return swingsPanCore(p);
  }

  private swingsPillow(p: PlayerState): boolean {
    return swingsPillowCore(p);
  }

  /** Melee reach (px): the scratcher reaches much further than claws */
  public meleeRangeOf(p: PlayerState): number {
    return meleeRangeOfCore(this.coreCtx, p);
  }

  /** Full melee arc (radians) */
  public meleeArcOf(p: PlayerState): number {
    return meleeArcOfCore(this.coreCtx, p);
  }

  private startMeleeAttack(attacker: PlayerState): void {
    startMeleeAttackCore(this.coreCtx, attacker);
  }

  private isMeleeInConeAndLOS(attacker: PlayerState, target: PlayerState): boolean {
    return isMeleeInConeAndLOSCore(this.coreCtx, attacker, target);
  }

  private recordMeleeImpact(attacker: PlayerState, target: PlayerState, contact: MeleeContact): void {
    recordMeleeImpactCore(this.coreCtx, attacker, target, contact);
  }

  private resolveMeleeCombat(): void {
    resolveMeleeCombatCore(this.coreCtx);
  }

  /** Dishes arc and shatter. Springs show their 3D dive/climb and first ricochet (Mega Shots detonate straight on impact). */
  public springGuide(p: PlayerState): (Vec2 & { z?: number; groundBurst?: boolean; bounce?: boolean })[] {
    return springGuideCore(this.coreCtx, p);
  }

  private clearAimState(p: PlayerState): void {
    clearAimStateCore(p);
  }

  private armThrowMoveLock(p: PlayerState, angle: number): void {
    armThrowMoveLockCore(p, angle);
  }

  private throwMoveLocked(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean {
    return throwMoveLockedCore(p, frame, dt);
  }

  private springInput(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number,
    blocked: boolean
  ): 'tap' | 'aim' | 'throw' | 'pack' | null {
    return springInputCore(this.coreCtx, p, frame, dt, blocked);
  }

  private springLaunchAim(
    attacker: PlayerState,
    precision: boolean,
    range?: number,
    baseAngle = attacker.facingAngle,
    powerShot = false,
    charge = 0,
    includeSprings = true,
    lobToAlly = false,
    shotRadius = DART_RADIUS
  ) {
    return springLaunchAimCore(
      this.coreCtx,
      attacker,
      precision,
      range,
      baseAngle,
      powerShot,
      charge,
      includeSprings,
      lobToAlly,
      shotRadius
    );
  }

  private performDartAttack(
    attacker: PlayerState,
    precision: boolean,
    heading = attacker.facingAngle,
    powerShot = false,
    charge = 0
  ): void {
    performDartAttackCore(this.coreCtx, attacker, precision, heading, powerShot, charge);
  }

  // ---------------------------------------------------------------------------
  // Team relations & Cat ultimate skills (delegated to src/core/ultRuntime.ts)
  // ---------------------------------------------------------------------------

  /** Whether `b` is on the other side from `a` (different cat in FFA, other team in Team Battle) */
  public areEnemies(a: PlayerState, b: PlayerState): boolean {
    return this.areEnemyIds(a.id, b.id);
  }

  /** Id-based variant of `areEnemies` (for owned entities: springs, hairballs, puddles, clones). */
  public areEnemyIds(a: PlayerId, b: PlayerId): boolean {
    if (a === b) return false;
    const ta = this.players[a]?.team ?? null;
    const tb = this.players[b]?.team ?? null;
    if (ta !== null && tb !== null) return ta !== tb;
    return true;
  }

  private addSkillMeter(p: PlayerState, amount: number, ignoreHeater = false): void {
    addSkillMeterCore(this.coreCtx, p, amount, ignoreHeater);
  }

  private updateSkill(p: PlayerState, frame: PlayerControlFrame, dt: number): { casting: boolean; jump: boolean } {
    return updateSkillCore(this.coreCtx, p, frame, dt);
  }

  private endSkill(p: PlayerState, suppressRoombaEndSound = false): void {
    endSkillCore(this.coreCtx, p, suppressRoombaEndSound);
  }

  private updateHairballs(dt: number): void {
    updateHairballsCore(this.coreCtx, dt);
  }

  private damageShadowClone(
    clone: ShadowCloneState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    attacker?: PlayerState,
    contact?: MeleeContact
  ): void {
    damageShadowCloneCore(this.coreCtx, clone, damage, knockbackX, knockbackY, cause, attacker, contact);
  }

  private updateShadowClones(dt: number): void {
    updateShadowClonesCore(this.coreCtx, dt);
  }

  private updateSpaceHeaterTimers(dt: number): void {
    updateSpaceHeaterTimersCore(this.coreCtx, dt);
  }

  private applySpaceHeaterWarmth(dt: number): void {
    applySpaceHeaterWarmthCore(this.coreCtx, dt);
  }

  /** Whether the dot is up on a wall / solid furniture face, where no cat can actually reach it */
  public laserDotOnSolid(pt: Vec2): boolean {
    return laserDotOnSolidCore(this.coreCtx, pt);
  }

  private unhookLaser(o: PlayerState, mashed: boolean): void {
    unhookLaserCore(this.coreCtx, o, mashed);
  }

  private updateLaserVictim(p: PlayerState, raw: PlayerControlFrame, dt: number): PlayerControlFrame | null {
    return updateLaserVictimCore(this.coreCtx, p, raw, dt);
  }

  private checkLaserCrash(p: PlayerState, vxBefore: number, vyBefore: number): void {
    checkLaserCrashCore(this.coreCtx, p, vxBefore, vyBefore);
  }

  private scarePee(p: PlayerState, isCast = false): void {
    scarePeeCore(this.coreCtx, p, isCast);
  }

  private updatePeePuddleTimers(dt: number): void {
    updatePeePuddleTimersCore(this.coreCtx, dt);
  }

  private applyPeePuddleDamage(dt: number): void {
    applyPeePuddleDamageCore(this.coreCtx, dt);
  }

  private damagePlayer(
    target: PlayerState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    attacker?: PlayerState,
    contact?: MeleeContact
  ): void {
    applyPlayerDamageCore(this.coreCtx, target, damage, knockbackX, knockbackY, cause, attacker, contact);
  }

  private findNearestLivingEnemy(source: PlayerState, fromPos: Vec2 = source.pos): PlayerState | null {
    return findNearestLivingEnemyCore(this.coreCtx, source, fromPos);
  }

  private resolvePlayerPlayerCollision(): void {
    resolvePlayerPlayerCollisionCore(this.coreCtx);
  }

  private collidesWithSolidObstacle(
    pos: Vec2,
    radius: number,
    z = 0,
    launchZ?: number
  ): boolean {
    return collidesWithSolidObstacleCore(this.coreCtx, pos, radius, z, launchZ);
  }

  private steerQuickThrow(
    shot: Pick<DartProjectile, 'pos' | 'z' | 'angle' | 'homingTurnedRad'>,
    owner: PlayerState | undefined,
    range: number,
    dt: number,
    rateScale = 1,
    coneRad = SPRING_HOMING_CONE_RAD,
    maxBendRad = SPRING_HOMING_MAX_BEND_RAD
  ): PlayerState | null {
    if (!owner) return null;
    return steerQuickThrowCore(this.coreCtx, shot, owner, range, dt, rateScale, coneRad, maxBendRad);
  }

  private effectiveDartDamage(dart: DartProjectile, targetZ: number): number {
    return effectiveDartDamageCore(dart, targetZ);
  }

  private detonateMegaShot(
    dart: DartProjectile,
    excludePlayerId: PlayerId | null = null,
    excludeBoatId: number | null = null
  ): void {
    detonateMegaShotCore(this.coreCtx, dart, excludePlayerId, excludeBoatId);
  }

  private updateDarts(dt: number): void {
    updateDartsCore(this.coreCtx, dt);
  }

  private spawnInitialTreehouseSprings(): void {
    spawnInitialTreehouseSpringsCore(this.coreCtx);
  }


  private updateBombs(dt: number): void {
    updateBombsCore(this.coreCtx, dt);
  }

  private detonateBombById(bombId: number, detonator?: PlayerState): void {
    detonateBombByIdCore(this.coreCtx, bombId, detonator);
  }

  private trySpawnBomb(): BombEntity | null {
    return trySpawnBombCore(this.coreCtx);
  }

  private isNearFeeder(pt: Vec2, extraPad: number): boolean {
    return isNearFeederCore(this.coreCtx, pt, extraPad);
  }

  private restockTreats(initial: boolean): void {
    restockTreatsCore(this.coreCtx, initial);
  }

  private updateTreats(dt: number): void {
    updateTreatsCore(this.coreCtx, dt);
  }

  private updateFeeder(dt: number): void {
    updateFeederCore(this.coreCtx, dt);
  }

  private updateBreakableBoxes(dt: number): void {
    updateBreakableBoxesCore(this.coreCtx, dt);
  }

  private spawnOpeningBoxes(): void {
    spawnOpeningBoxesCore(this.coreCtx);
  }

  private trySpawnBreakableBox(): BreakableBoxEntity | null {
    return trySpawnBreakableBoxCore(this.coreCtx);
  }

  private breakBox(box: BreakableBoxEntity, attacker?: PlayerState): void {
    breakBoxCore(this.coreCtx, box, attacker);
  }

  private updatePushableProps(dt: number): void {
    updatePushablePropsCore(this.coreCtx, dt);
  }

  private trySpawnPushableProp(): PushablePropEntity | null {
    return trySpawnPushablePropCore(this.coreCtx);
  }

  private isCatOnPropSurface(cat: PlayerState, prop: PushablePropEntity): boolean {
    return isCatOnPropSurfaceCore(this.coreCtx, cat, prop);
  }

  /** Whether pressing Jump right now while aiming along `dir` would actually launch a jump */
  public canCatJumpToward(cat: PlayerState, dir: Vec2): boolean {
    return this.computeCatJumpTarget(cat, dir.x, dir.y) !== null;
  }

  private swatPushableProp(prop: PushablePropEntity, attacker: PlayerState): void {
    swatPushablePropCore(this.coreCtx, prop, attacker);
  }

  private spawnTomeAt(origin: Vec2, groundZ = 0): MagicTomeEntity {
    return spawnTomeAtCore(this.coreCtx, origin, groundZ);
  }

  private updateTomes(dt: number): void {
    updateTomesCore(this.coreCtx, dt);
  }

  /** Returns the aim guide polyline for a seated Water Park Gunner OR Solo Captain. */
  public waterParkGunGuide(p: PlayerState) {
    return this.waterPark.gunGuide(p);
  }
}
