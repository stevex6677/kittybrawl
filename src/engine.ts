import { BATH, bathState, updateBath, slippery, slideOnTile, soakBath, waterCharge } from './core/maps/bathroom';
import { createSeededRng, deriveSeed, type RngFn } from './core/rng';
import {
  BACKYARD,
  backyardWetState,
  createSprinklersForArena,
  triggerSprinklerHit,
  updateBackyard,
  type SprinklerEntity,
} from './maps/backyard';
import {
  SNOW_BACKYARD,
  isCatOnSnow,
  snowBackyardState,
  updateSnowBackyard,
} from './core/maps/snowBackyard';
import {
  getDockForPos,
  getWaterElevation,
  getWhirlpoolRewardTier,
  WATERPARK,
  waterParkPlayerState,
  type FishSchoolEntity,
  type KayakEntity,
  type WaterFishEntity,
  type WaterSplashEvent,
  type WhirlpoolRuntimeState,
} from './maps/waterpark';
import { WaterParkRuntime } from './maps/waterparkRuntime';
import {
  TREEHOUSE,
  createSeesawsForArena,
  getSeesawSupportZ,
  bridgeAssistMove,
  canopyEdgeAssistMove,
  playerTreehouseState,
  type SeesawEntity,
} from './core/maps/treehouse';
import {
  CAN_EAT_DURATION, CAN_EAT_ENERGY,
  CAN_MAX_HP_HEAL,
  canMeleeItem, CARRY_SPEED, dishGuide, heldDish,
  kitchenItemsFor, nearestOpenedCan, PAN_DAMAGE, PAN_REACH_BONUS,
  PILLOW_ARC_BONUS_DEG, PILLOW_CARRY_SPEED, PILLOW_MELEE_DAMAGE, PILLOW_MELEE_KNOCKBACK_MULT,
  PILLOW_REACH_BONUS,
  placeAndOpenCatCan, resetKitchenItem,
} from './core/maps/kitchenItems';
import type { KitchenItem, KitchenKind } from './core/types';
import {
  ARENA_MAPS,
  BOUNDARY_HP_PERCENT_PER_SECOND,
  circleIntersectsRect,
  clampToFootprint,
  evalTunnelPos,
  evalTunnelTangent,
  evalTunnelZ,
  getElevationDamageMult,
  getElevationRangeMult,
  getSpringUphillDamageMult,
  onFootprint,
  outsideArena,
  FurnitureSurfaceInfo,
  getArenaSpawns,
  getArenaVariants,
  getFurnitureSurfaces,
  getJumpableSurfaceAt,
  WALL_THICKNESS,
  getNearestOpenEdgeDir,
  resolveCatRectCollision,
  resolveCircleRectCollision,
  segmentIntersectsRect,
} from './core/arena';
import { BREED_STATS, getBreedStats, ResolvedBreedStats } from './core/breedStats';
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
  PushablePropKind,
  ShadowCloneState,
  ShadowPoofEvent,
  ShieldBlockEvent,
  SlashEffect,
  SpaceHeaterEntity,
  TeamId,
  TreatStickEntity,
  Vec2,
  YowlWave,
} from './core/types';
import {
  BUNNY_KICK,
  HAIRBALL_STORM,
  isPlantedNow,
  ROOMBA_RIDE,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  LASER_POINTER,
  SKILL_METER_MAX,
  skillForBreed,
} from './core/skills';
import {
  AIM_MEMORY_TIME,
  ALLY_GROOM_BREAK_RANGE,
  ALLY_GROOM_HALF_ANGLE,
  ALLY_GROOM_MAX_Z_DIFF,
  ALLY_GROOM_RANGE,
  ALLY_LICK_DIST,
  ALLY_LICK_END_EXTRA,
  BOMB_RADIUS,
  BOX_RADIUS,
  BREAK_SKILL_GAIN,
  CAT_AIRBORNE_PAW_TUCK,
  CAT_BODY_HEIGHT,
  CAT_HEAD_COLLISION_OFFSET,
  CAT_HEAD_COLLISION_RADIUS,
  DART_CAT_HIT_EXTRA,
  DART_RADIUS,
  DEFAULT_PLAYER_BREEDS,
  DRY_FRICTION_SPEED,
  ENERGY_PENALTY_START_FRAC,
  FEEDER_BODY_RADIUS,
  FEEDER_BOWL_OFFSET,
  FEEDER_BOWL_RADIUS,
  FEEDER_BOWL_SOFT_RADIUS,
  FEEDER_DISPENSE_DURATION,
  FEEDER_EAT_EXTRA_REACH,
  FEEDER_EXTRA_PER_PLAYER,
  FEEDER_POUR_END,
  FEEDER_POUR_START,
  FEEDER_SOLID_HEIGHT,
  FOOD_SKILL_PER_ENERGY,
  IMMEDIATE_IMPULSE_FRAC,
  IMPULSE_SMOOTH_TAU,
  JUMP_CROUCH_DURATION,
  JUMP_LAND_DURATION,
  JUMP_LAND_STICK_TIME,
  JUMP_LEDGE_SNAP_MARGIN,
  JUMP_OVER_CAT_CLEARANCE,
  JUMP_SUPPORT_EDGE_PAD,
  KNOCKBACK_LOCK_DRAG,
  LOB_TO_ALLY_MIN_DROP,
  MAX_ENERGY,
  MAX_FLOOR_SPRINGS,
  MAX_SPRING_VZ,
  MAX_TOTAL_SPRINGS_IN_ARENA,
  MEGA_SHOT_BLAST_RADIUS,
  MEGA_SHOT_DAMAGE_MULT,
  MEGA_SHOT_KNOCKBACK_MULT,
  MEGA_SHOT_RADIUS_MULT,
  MEGA_SHOT_RANGE_MULT,
  MEGA_SHOT_SPEED_MULT,
  MEGA_SHOT_SPEND_FLASH_SEC,
  MEGA_SHOT_SPLASH_DAMAGE_FRAC,
  MEGA_SHOT_SPLASH_KNOCKBACK,
  MELEE_ACTIVE_DURATION,
  MELEE_CLASH_KNOCKBACK,
  MELEE_CLASH_KNOCKBACK_LOCK,
  MELEE_CLASH_WINDUP_GRACE,
  MELEE_COMBAT_WHIFF_ENEMY_RANGE,
  MELEE_HIT_ATTACKER_RECOIL,
  MELEE_HIT_KNOCKBACK_LOCK,
  MELEE_HIT_KNOCKBACK_MULT,
  MELEE_HIT_RECOVERY_DURATION,
  MELEE_HITSTOP_CLASH,
  MELEE_HITSTOP_HIT,
  MELEE_HITSTUN_DURATION,
  MELEE_INTERACT_NEARBY_RANGE,
  MELEE_INTERACT_WHIFF_RECOVERY_DURATION,
  MELEE_MAX_VERTICAL_DIFF,
  MELEE_STARTUP_DURATION,
  MELEE_WHIFF_RECOVERY_DURATION,
  NEUTRAL_FRAME,
  PAW_GROOM_HOLD_TIME,
  PLAYER_RADIUS,
  PUSHABLE_PROP_KINDS,
  PUSHABLE_PROP_RADIUS,
  REF_BRAKE_TAP_FREQ,
  REVIVE_BREAK_RANGE,
  REVIVE_CANCEL_COOLDOWN,
  REVIVE_DECAY_SECONDS,
  REVIVE_DURATION_2V2,
  REVIVE_DURATION_LARGE,
  REVIVE_ENTRY_GRACE,
  REVIVE_HELPER_RATE,
  REVIVE_INTERRUPT_COOLDOWN,
  REVIVE_MAX_Z_DIFF,
  REVIVE_RESTORE_FRAC,
  REVIVE_TRIGGER_RANGE,
  SECONDARY_HOMING_CONE_RAD,
  SECONDARY_HOMING_MAX_BEND_RAD,
  SECONDARY_HOMING_RATE_SCALE,
  SHOWER_BOX_CHANCE,
  SLEEPER_LICK_DIST,
  SPRING_AIM_DELAY,
  SPRING_CRUISE_HEIGHT,
  SPRING_FLOP_TIME,
  SPRING_HOMING_CONE_RAD,
  SPRING_HOMING_MAX_BEND_RAD,
  SPRING_MAX_CARRY,
  SPRING_PICKUP_EXTRA_REACH,
  SPRING_PICKUP_MAX_VERTICAL_DIFF,
  SPRING_RELEASE_MAX_TURN,
  SPRING_SPAWN_CHANCE,
  SPRING_SPAWN_INTERVAL,
  SPRING_START_COUNT,
  SPRING_VERTICAL_HALF_HEIGHT,
  START_ENERGY_FRAC,
  TAP_WINDOW_SEC,
  THROW_MOVE_LOCK_TIME,
  THROW_MOVE_LOCK_TURN,
  TOME_RADIUS,
  TREAT_EAT_EXTRA_REACH,
  TREAT_FLAVORS,
  TREAT_RADIUS,
  TREAT_REFILL_INTERVAL,
  TREAT_TIP_OFFSET,
  WALL_BUMP_MIN_SPEED,
  WELL_FED_FRAC,
  WELL_FED_SPEED,
  normalizeAngle,
  reverseControls,
  throwCharge,
  throwChargeRangeMult,
  type BunnyKickRuntimeState,
  type HairballStormState,
} from './core/constants';

import type { CoreContext } from './core/context';
import type { CoreEvent, HitCause, MeleeContact } from './core/events';
import {
  dishAim as dishAimCore,
  startKitchenToss as startKitchenTossCore,
  tryPickUpKitchenItem as tryPickUpKitchenItemCore,
  updateKitchenItems as updateKitchenItemsCore,
} from './core/maps/kitchenItemsRuntime';
import {
  advanceLadderClimb as advanceLadderClimbCore,
  dropOffLadder as dropOffLadderCore,
  spawnInitialTreehouseSprings as spawnInitialTreehouseSpringsCore,
  stepTreehouseSeesaws as stepTreehouseSeesawsCore,
  trySpawnCanopyBox as trySpawnCanopyBoxCore,
  trySpawnCanopySpring as trySpawnCanopySpringCore,
  tryStartLadderClimb as tryStartLadderClimbCore,
} from './core/maps/treehouseRuntime';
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
} from './core/ultRuntime';
import { CinematicsController } from './presentation/cinematics';
import { PresentationController } from './presentation/effects';
import type {
  DramaticFinishState,
  MeleeImpact,
  PreKoSlowMoState,
  RoundIntroState,
  SoundEvent,
  SoundHooks,
} from './presentation/types';
import {
  getPlayerAccentColor,
  getPlayerColor,
  getTeamMemberAccent,
  getTeamMemberColor,
} from './ui/players';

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
  BREAK_SKILL_GAIN,
  DEFAULT_PLAYER_BREEDS,
  ENERGY_PENALTY_START_FRAC,
  FOOD_SKILL_PER_ENERGY,
  JUMP_CROUCH_DURATION,
  JUMP_LAND_DURATION,
  MAX_ENERGY,
  MEGA_SHOT_BLAST_RADIUS,
  REVIVE_DURATION_2V2,
  REVIVE_DURATION_LARGE,
  REVIVE_RESTORE_FRAC,
  REVIVE_TRIGGER_RANGE,
  RULES_VERSION,
  SPRING_AIM_DELAY,
  SPRING_CRUISE_HEIGHT,
  SPRING_MAX_CARRY,
  SPRING_START_COUNT,
  THROW_AIM_MIN_RANGE_MULT,
  THROW_CHARGE_MAX_RANGE_MULT,
  THROW_CHARGE_SECONDS,
  THROW_MOVE_LOCK_TIME,
  WELL_FED_FRAC,
  WELL_FED_SPEED,
  throwCharge,
  throwChargeRangeMult,
} from './core/constants';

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
  public rackRestockTimers = new Map<string, number>();
  /** Plates still to restock in the current batch for each rack. */
  private rackRestockLeftById = new Map<string, number>();

  public rackRestockTimerOf(rackId: string): number | null {
    return this.rackRestockTimers.get(rackId) ?? null;
  }
  public darts: DartProjectile[] = [];
  public bombs: BombEntity[] = [];
  public treats: TreatStickEntity[] = [];
  public feeder: AutomaticFeederEntity | null = null;
  public sprinklers: SprinklerEntity[] = [];
  private waterPark: WaterParkRuntime;
  public get kayaks(): KayakEntity[] { return this.waterPark.kayaks; }
  public get waterFish(): WaterFishEntity[] { return this.waterPark.waterFish; }
  public get fishSchool(): FishSchoolEntity | null { return this.waterPark.fishSchool; }
  public get whirlpoolState(): WhirlpoolRuntimeState | null { return this.waterPark.whirlpoolState; }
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
  /** Pico's Zoomies Yowl ("老吴老吴") expanding vocal / rally shockwaves (visual) */
  public get yowlWaves(): YowlWave[] { return this.fx.yowlWaves; }
  /** Didi's active mini Space Heaters ("小太阳") warming Didi & allies in range */
  public spaceHeaters: SpaceHeaterEntity[] = [];
  /** Yolo's Shadow Clones: active AI decoys (identical 3D look & status bar, fragile real HP) */
  public shadowClones: ShadowCloneState[] = [];
  /** Dark smoke + gold spark bursts when Shadow Clones split or pop (visual) */
  public get shadowPoofs(): ShadowPoofEvent[] { return this.fx.shadowPoofs; }

  public simTime = 0;
  public paused = false;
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
  /** Per cat: Pico's Zoomies Yowl beat 1 ("老吴~") & beat 2 rally ("老吴——!!") already fired */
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
      get waterSplashes() { return self.fx.waterSplashes; },
      get foodNoticeEvents() { return self.fx.foodNoticeEvents; },
      get simTime() { return self.simTime; },
      get sounds() { return self.fx.sounds; },
      nextId: () => this.fx.nextId(),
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
        this.fx.spawnBurstParticles(origin, color, count, maxSpeed, z, radiusScale),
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
      get treatRefillTimer() { return self.treatRefillTimer; },
      set treatRefillTimer(v) { self.treatRefillTimer = v; },
      get feederPourParticleTimer() { return self.feederPourParticleTimer; },
      set feederPourParticleTimer(v) { self.feederPourParticleTimer = v; },
      get wallBumpCooldown() { return self.wallBumpCooldown; },
      set wallBumpCooldown(v) { self.wallBumpCooldown = v; },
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
      detonateBombById: (id) => self.detonateBombById(id),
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
      hitstunTimer: 0,
      knockbackLockTimer: 0,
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
      skillMeter: 0,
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
    const base = ARENA_MAPS.find((m) => m.id === mapId);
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
    opts?: { durationOverride?: number; silent?: boolean; skipBoatShare?: boolean }
  ): void {
    const p = this.players[id];
    if (!p || p.hp <= 0) return;

    if (buff === 'healing-pack') {
      // Timed reserve up to tomeHealPackAmount (50) lasting tomeHealPackDuration (40s);
      // instantly restores up to tomeHealPackInstant (20) HP on pickup from that total pool
      // and stores the rest in the carried backpack without overwriting Zoomies / Shield.
      const packCap = Math.max(1, this.config.tomeHealPackAmount);
      const packDur = Math.max(1, opts?.durationOverride ?? this.config.tomeHealPackDuration);
      const instantCap = Math.max(0, Math.min(packCap, this.config.tomeHealPackInstant));
      const missingHp = Math.max(0, p.maxHp - p.hp);
      const instantHeal = Math.min(instantCap, missingHp);
      if (instantHeal > 0) {
        p.hp = Math.min(p.maxHp, p.hp + instantHeal);
        if (p.hp >= p.maxHp && p.isHealing && p.healTargetId === null) {
          this.stopHealing(p, true);
        }
      }
      const remaining = Math.max(0, packCap - instantHeal);
      p.healPackMax = packCap;
      p.healPackRemaining = remaining;
      p.healPackDuration = remaining > 0.01 ? packDur : 0;
      p.healPackTimer = remaining > 0.01 ? packDur : 0;
    } else if (buff === 'mega-shot') {
      // Persistent free explosive cannon charges (default 3); never expires until fully spent.
      const cap = Math.max(1, Math.round(this.config.tomeMegaShotCharges));
      p.megaShotMax = cap;
      p.megaShotCharges = cap;
      p.megaShotSpendTimer = 0;
      p.megaShotSpendSlot = -1;
      p.emptySpringFlashTimer = 0;
    } else {
      const duration = Math.max(1, opts?.durationOverride ?? this.config.tomeBuffDuration);
      // Refresh the same effect without shortening a longer team rally or stacking bonuses.
      if (buff === 'zoomies') {
        if (duration >= p.zoomiesTimer) p.zoomiesTimer = p.zoomiesDuration = duration;
      } else if (duration >= p.shieldTimer) {
        p.shieldTimer = p.shieldDuration = duration;
        p.shieldBlockTimer = 0;
      }
    }

    this.emit({ type: 'tome-pickup', player: p, buff, silent: Boolean(opts?.silent) });

    // Water Park: triggering ANY buff item aboard a kayak shares the exact buff with your boatmate!
    this.waterPark.shareBuffWithBoatmate(p, buff, opts);
  }

  /** Test Mode helper: clears active timed buffs and Healing Pack reserve for a player. */
  public clearPlayerBuffs(id: PlayerId): void {
    const p = this.players[id];
    if (!p) return;
    p.zoomiesTimer = p.zoomiesDuration = 0;
    p.shieldTimer = p.shieldDuration = 0;
    p.shieldBlockTimer = 0;
    p.healPackRemaining = 0;
    p.healPackTimer = 0;
    p.healPackDuration = 0;
    p.megaShotCharges = 0;
    p.megaShotSpendTimer = 0;
    p.megaShotSpendSlot = -1;
    this.stopHealing(p);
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

  /** Food scales with surviving players, including bots but excluding decoys. */
  private extraFoodPlayers(): number {
    return Math.max(0, this.players.filter(p => p.hp > 0).length - 2);
  }

  /** Test Mode can also start a release while the bowl is full or already dispensing. */
  public triggerFeederDispense(): void {
    const f = this.feeder;
    if (!f || this.config.feederPortionAmount <= 0) return;
    const portion = this.config.feederPortionAmount + this.extraFoodPlayers() * FEEDER_EXTRA_PER_PLAYER;
    if (f.dispensePendingFood > 0) {
      f.amount = Math.min(f.maxAmount, f.amount + f.dispensePendingFood);
      f.dispensePendingFood = 0;
    }
    if (f.amount >= f.maxAmount - 0.01) {
      f.amount = Math.max(0, f.maxAmount - portion);
    }
    f.isFull = false;
    f.timer = Math.max(2, this.config.feederInterval);
    f.dispenseDuration = FEEDER_DISPENSE_DURATION;
    f.dispenseTimer = FEEDER_DISPENSE_DURATION;
    f.dispensePendingFood = portion;
    f.dispenseCount += 1;
    this.feederPourParticleTimer = 0;
    this.emit({ type: 'feeder-motor', pos: f.bowlPos });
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
    for (const p of this.players) {
      p.healPackMax = nextPackCap;
      if (p.healPackRemaining > nextPackCap) {
        p.healPackRemaining = nextPackCap;
      }
      if (p.healPackRemaining > 0.01) {
        p.healPackDuration = nextPackDur;
        if (p.healPackTimer > nextPackDur) p.healPackTimer = nextPackDur;
      }
      p.megaShotMax = nextMegaCap;
      if (p.megaShotCharges > nextMegaCap) {
        p.megaShotCharges = nextMegaCap;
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
    if (!this.arena.feeder) return null;
    const { pos: basePos, mirrorPos, facingAngle } = this.arena.feeder;
    const pos = mirrorPos && this.rand() < 0.5 ? mirrorPos : basePos;
    const interval = Math.max(2, this.config.feederInterval);
    const maxAmount = Math.max(10, this.config.feederMaxFood);
    return {
      pos: { x: pos.x, y: pos.y },
      facingAngle,
      bowlPos: {
        x: pos.x + Math.cos(facingAngle) * FEEDER_BOWL_OFFSET,
        y: pos.y + Math.sin(facingAngle) * FEEDER_BOWL_OFFSET,
      },
      bodyRadius: FEEDER_BODY_RADIUS,
      bowlRadius: FEEDER_BOWL_RADIUS,
      timer: interval,
      interval,
      amount: 0,
      maxAmount,
      dispenseTimer: 0,
      dispenseDuration: FEEDER_DISPENSE_DURATION,
      dispensePendingFood: 0,
      dispenseCount: 0,
      isFull: false,
      activeEaters: 0,
      emptyClinkTimer: 0,
      pulsePhase: 0,
    };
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
    this.rackRestockTimers.clear();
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
    // Reserve back counters, high corner crowns, sky sniper towers and treehouse canopy/seesaw-step surfaces for clean play.
    this.furnitureSurfaces = getFurnitureSurfaces(this.arena).filter(({ obs }) =>
      ![
        'sink', 'range', 'pantry', 'fridge', 'cat-tree-top', 'sky-perch', 'loft-deck',
        'treehouse-west', 'treehouse-north', 'treehouse-south', 'treehouse-east',
        'treehouse-corner-nw', 'treehouse-corner-ne', 'treehouse-corner-sw', 'treehouse-corner-se',
        'rope-bridge', 'stump-tier1', 'stump-tier2',
      ].includes(obs.prop ?? '')
    );
    this.bombSpawnTimer = this.config.bombSpawnInterval * 0.55;
    this.boxSpawnTimer = this.config.boxSpawnInterval * 0.7;
    this.propSpawnTimer = this.config.propSpawnInterval * 0.75;
    this.springSpawnTimer = SPRING_SPAWN_INTERVAL;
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
   * Momo's Roomba Ride ignores low-Energy penalties for both movement and attack damage.
   */
  public getEnergyStatScale(p: PlayerState): number {
    if (p.skillActive === 'roomba-ride') return 1;
    const minScale = Math.max(0.1, Math.min(1, this.config.energyMinPct / 100));
    const energyFrac = Math.max(0, Math.min(1, p.energy / Math.max(1, p.maxEnergy)));
    if (energyFrac >= ENERGY_PENALTY_START_FRAC) return 1;
    return minScale + (1 - minScale) * (energyFrac / ENERGY_PENALTY_START_FRAC);
  }

  /** Passive skill-meter rate factor: 1.0 at >= 70% Energy, scaling linearly to 0 at 0 Energy. */
  public getEnergyPassiveSkillScale(p: PlayerState): number {
    const energyFrac = Math.max(0, Math.min(1, p.energy / Math.max(1, p.maxEnergy)));
    if (energyFrac >= ENERGY_PENALTY_START_FRAC) return 1;
    return energyFrac / ENERGY_PENALTY_START_FRAC;
  }

  /** Whether the cat has enough Energy to trigger a Dash. */
  public canAffordDash(p: PlayerState): boolean {
    return this.config.dashEnergyCost <= 0 || p.energy >= this.config.dashEnergyCost;
  }

  /** Speed & attack multiplier bonus from Zoomies Fury (+30% by default). */
  public getZoomiesMultiplier(p: PlayerState): number {
    if (p.zoomiesTimer > 0) {
      return 1 + Math.max(0, this.config.tomeZoomiesBonusPct) / 100;
    }
    return 1;
  }

  /** Combined speed & attack multiplier (Energy * Zoomies Fury). */
  public getEffectiveStatScale(p: PlayerState): number {
    return this.getEnergyStatScale(p) * this.getZoomiesMultiplier(p);
  }

  /** Nine Lives and planted/grapple skill braces mitigate incoming damage only (knockback/CC still apply). */
  private incomingDamage(p: PlayerState, damage: number): number {
    let mult = 1;
    if (p.shieldTimer > 0) mult *= 0.5;
    if (p.skillActive === 'hairball-storm') mult *= HAIRBALL_STORM.damageTakenScale;
    if (p.skillActive === 'laser-pointer') mult *= LASER_POINTER.damageTakenScale;
    if (
      p.skillActive === 'bunny-kick' &&
      (p.bunnyKickPhase === 'kick' || p.bunnyKickPhase === 'launch')
    ) {
      mult *= BUNNY_KICK.kickDamageTakenScale;
    }
    return damage * mult;
  }

  /** World-space position of a treat stick's tear-open puree tip. */
  public getTreatTipPos(treat: TreatStickEntity): Vec2 {
    return {
      x: treat.pos.x + Math.cos(treat.angle) * TREAT_TIP_OFFSET,
      y: treat.pos.y + Math.sin(treat.angle) * TREAT_TIP_OFFSET,
    };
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
        }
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
          victim.boundaryDamageTotal += Math.max(0, before - victim.hp);
          if (!victim.hp && source && this.areEnemies(source, victim)) {
            victim.snowBackyard!.killedBy = source.id;
          }
        },
        onColdParticle: (cat) => this.emit({ type: 'snow-chill', player: cat }),
        onWarmSteam: (cat) => this.emit({ type: 'snow-warm', player: cat }),
      });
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

    // 3a. Treehouse Park Giant Seesaws (teamwork catapult physics!)
    stepTreehouseSeesawsCore(this.coreCtx, dt);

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
          p.knockbackLockTimer = 0;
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

  /**
   * Computes live tap frequency (Hz) from recent button press timestamps.
   * Responds on the very second tap to fast rhythms and decays smoothly when tapping stops.
   */
  private computeTapFrequency(timestamps: number[], now: number): number {
    while (timestamps.length > 0 && now - timestamps[0] > TAP_WINDOW_SEC) {
      timestamps.shift();
    }
    if (timestamps.length === 0) return 0;

    const lastTap = timestamps[timestamps.length - 1];
    const sinceLast = now - lastTap;

    if (timestamps.length === 1) {
      // Single starter tap: brief ~2.2 Hz pulse that fades after 0.25s
      if (sinceLast > 0.3) return 0;
      return 2.2 * (1 - sinceLast / 0.3);
    }

    // Measure over up to the last 4 taps for crisp response
    const recent = timestamps.slice(-4);
    const intervalsCount = recent.length - 1;
    const rawSpan = recent[recent.length - 1] - recent[0];
    const avgInterval = Math.max(0.065, rawSpan / intervalsCount);

    // Once user misses a beat of their current rhythm, decay frequency to 0 so momentum coasting takes over
    const grace = Math.min(0.48, Math.max(0.18, avgInterval * 1.2));
    if (sinceLast > grace) {
      const fade = Math.max(0, 1 - (sinceLast - grace) / 0.15);
      return (1 / avgInterval) * fade;
    }

    const effectiveSpan = Math.max(now - recent[0], intervalsCount * 0.065);
    return intervalsCount / effectiveSpan;
  }

  private updatePlayer(
    p: PlayerState,
    rawFrame: PlayerControlFrame,
    dt: number
  ): void {
    // Eliminated cats stay downed mid-round in multi-player brawls without moving or attacking
    if (p.hp <= 0) {
      p.springHoldTime = 0;
      p.springAim = null;
      this.clearAimState(p);
      p.skillChargeTimer = 0;
      p.skillPending = false;
      p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
      p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
      p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
      p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
      if (p.reviveTargetId !== null) {
        this.interruptRevive(p, false);
      }
      if (p.revivedById !== null) {
        const reviver = this.players[p.revivedById];
        if (!reviver || reviver.hp <= 0 || reviver.reviveTargetId !== p.id || this.winnerId !== null) {
          p.revivedById = null;
          p.reviveProgress = this.abandonedReviveProgress(p.reviveProgress, dt);
        }
      } else if (p.reviveProgress > 0) {
        p.reviveProgress = this.abandonedReviveProgress(p.reviveProgress, dt);
      }
      if (this.arena.waterpark && p.waterpark?.fellInWater) {
        this.waterPark.advanceKoFall(p, dt);
        return;
      }
      p.vel.x *= Math.exp(-10 * dt);
      p.vel.y *= Math.exp(-10 * dt);
      if (p.z > p.groundZ) {
        p.vz -= 1200 * dt;
        p.z = Math.max(p.groundZ, p.z + p.vz * dt);
        if (p.z <= p.groundZ) p.vz = 0;
      }
      return;
    }

    // Water Park: seated kayak controls, seat switching/swapping, and dock boarding
    if (this.arena.waterpark && p.waterpark) {
      const wpRes = this.waterPark.handlePlayerControl(p, rawFrame, dt);
      if (wpRes === 'handled') return;
      rawFrame = wpRes;
    }

    // Hissteria: every direction the player asks for is flipped (up <-> down, left <-> right)
    p.reversedTimer = Math.max(0, p.reversedTimer - dt);
    // Laser Pointer: a hooked cat's paws belong to the red dot (mashing buttons fights it)
    const chaseFrame = this.updateLaserVictim(p, rawFrame, dt);
    p.bunnyKickHitAge = Math.min(99, p.bunnyKickHitAge + dt);
    if (p.bunnyGrabbedBy !== null) {
      const grappler = this.players[p.bunnyGrabbedBy];
      const stillPinned =
        !!grappler &&
        grappler.hp > 0 &&
        grappler.skillActive === 'bunny-kick' &&
        (grappler.bunnyKickPhase === 'kick' || grappler.bunnyKickPhase === 'launch') &&
        grappler.bunnyKickTarget === p.id;
      if (!stillPinned || p.hp <= 0) p.bunnyGrabbedBy = null;
    }
    const grabbed = p.bunnyGrabbedBy !== null;
    let frame = grabbed
      ? NEUTRAL_FRAME
      : chaseFrame
        ? chaseFrame
        : p.reversedTimer > 0 && p.hp > 0
          ? reverseControls(rawFrame)
          : rawFrame;
    p.skillCastAge = Math.min(99, p.skillCastAge + dt);

    // Cooldowns & timers
    p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
    p.jumpCooldownTimer = Math.max(0, p.jumpCooldownTimer - dt);
    p.meleeCooldownTimer = Math.max(0, p.meleeCooldownTimer - dt);
    p.hitstunTimer = Math.max(0, p.hitstunTimer - dt);
    p.knockbackLockTimer = Math.max(0, p.knockbackLockTimer - dt);
    p.dartCooldownTimer = Math.max(0, p.dartCooldownTimer - dt);
    p.emptySpringFlashTimer = Math.max(0, p.emptySpringFlashTimer - dt);
    p.emptySpringNoticeCooldown = Math.max(0, p.emptySpringNoticeCooldown - dt);
    p.tunnelCooldown = Math.max(0, p.tunnelCooldown - dt);
    p.tunnelBoostTimer = Math.max(0, p.tunnelBoostTimer - dt);
    p.trampolineCooldown = Math.max(0, p.trampolineCooldown - dt);

    // Active plush cat-tunnel transit: zip smoothly along the curve, hidden from projectiles
    if (p.tunnelState) {
      this.advancePlayerTunnel(p, dt);
      return;
    }
    // Active Giant Seesaw lever swing (~0.17s): plank carries the slammer down & flings riders up smoothly
    if (p.treehouse?.onSeesawSwing) {
      return;
    }
    // Slow vine-ladder climb up to the canopy (Dash lets go)
    if (p.treehouse?.climb) {
      this.advanceLadderClimb(p, frame, dt);
      return;
    }
    // Treehouse canopy: keep walking along sky bridges and slide along deck edges unless the stick
    // clearly points off the side (then the cat hops down on purpose)
    if (
      this.arena.treehouse &&
      !p.isAi &&
      frame.directMoveVector &&
      p.jumpPhase !== 'airborne' &&
      Math.abs(p.z - p.groundZ) <= 2
    ) {
      const onBridge = bridgeAssistMove(this.arena, p.pos, p.z, frame.directMoveVector);
      const assisted = canopyEdgeAssistMove(this.arena, p.pos, p.z, onBridge ?? null, JUMP_SUPPORT_EDGE_PAD);
      if (assisted !== frame.directMoveVector) frame = { ...frame, directMoveVector: assisted };
    }

    // Advance melee strike lifecycle (windup -> active -> recover -> idle)
    if (p.meleePhase === 'windup') {
      p.meleePhaseTimer -= dt;
      if (p.meleePhaseTimer <= 0) {
        p.meleePhase = 'active';
        p.meleePhaseTimer = Math.max(0.001, MELEE_ACTIVE_DURATION + p.meleePhaseTimer);
      }
    } else if (p.meleePhase === 'active') {
      p.meleePhaseTimer -= dt;
      if (p.meleePhaseTimer <= 0) {
        const recDur = p.meleeHitDealt
          ? MELEE_HIT_RECOVERY_DURATION
          : this.shouldUseFullWhiffRecovery(p)
            ? MELEE_WHIFF_RECOVERY_DURATION
            : MELEE_INTERACT_WHIFF_RECOVERY_DURATION;
        p.meleePhase = 'recover';
        p.meleePhaseTimer = recDur;
        p.meleeCooldownTimer = Math.max(p.meleeCooldownTimer, recDur);
        p.dashTimer = 0;
        p.selfVel.x = 0;
        p.selfVel.y = 0;
        p.impulsePool.x = 0;
        p.impulsePool.y = 0;
      }
    } else if (p.meleePhase === 'recover') {
      p.meleePhaseTimer -= dt;
      if (p.meleePhaseTimer <= 0) {
        p.meleePhase = 'idle';
        p.meleePhaseTimer = 0;
      }
    }
    p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.shieldBlockTimer = Math.max(0, p.shieldBlockTimer - dt);
    p.zoomiesTimer = Math.max(0, p.zoomiesTimer - dt);
    p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    this.tickHealPackExpiry(p, dt);
    p.megaShotSpendTimer = Math.max(0, p.megaShotSpendTimer - dt);
    p.gestureBrakeAudioCooldown = Math.max(0, p.gestureBrakeAudioCooldown - dt);
    p.gestureStepDustTimer = Math.max(0, p.gestureStepDustTimer - dt);
    p.directStepAudioTimer = Math.max(0, p.directStepAudioTimer - dt);
    p.eatHoldGraceTimer = Math.max(0, p.eatHoldGraceTimer - dt);
    p.eatLickSoundTimer = Math.max(0, p.eatLickSoundTimer - dt);
    p.eatLickParticleTimer = Math.max(0, p.eatLickParticleTimer - dt);
    p.fullNoticeCooldown = Math.max(0, p.fullNoticeCooldown - dt);
    p.emptyNoticeCooldown = Math.max(0, p.emptyNoticeCooldown - dt);
    p.healSoundTimer = Math.max(0, p.healSoundTimer - dt);
    p.healParticleTimer = Math.max(0, p.healParticleTimer - dt);
    p.healNoticeCooldown = Math.max(0, p.healNoticeCooldown - dt);
    p.reviveGraceTimer = Math.max(0, p.reviveGraceTimer - dt);
    p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
    p.reviveSoundTimer = Math.max(0, p.reviveSoundTimer - dt);
    p.reviveParticleTimer = Math.max(0, p.reviveParticleTimer - dt);
    p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
    p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
    p.hairballImmuneTimer = Math.max(0, p.hairballImmuneTimer - dt);
    p.hairballSlowTimer = Math.max(0, p.hairballSlowTimer - dt);
    p.hairballHatTimer = Math.max(0, p.hairballHatTimer - dt);
    p.peeTimer = Math.min(99, p.peeTimer + dt);
    p.peeCooldown = Math.max(0, p.peeCooldown - dt);
    p.rangedLabel = rawFrame.rangedLabel;
    p.pawLabel = rawFrame.pawLabel;
    p.itemFollowThrough = Math.max(0, p.itemFollowThrough - dt);
    // Pickup precedes movement. Use the same turn as this frame's facing update,
    // even when the cat is still sliding in the opposite direction.
    const inputFacing = frame.aimVector
      ? Math.atan2(frame.aimVector.y, frame.aimVector.x)
      : frame.angularVelocity !== undefined && Math.abs(frame.angularVelocity) > 1e-4
        ? normalizeAngle(p.facingAngle + frame.angularVelocity * dt)
        : p.facingAngle;
    // A fresh Paw press takes the closest item in front before swipe or food logic.
    // Consume that press completely, even when both face buttons arrive together.
    if (frame.meleePressed && !p.kitchenItem && !chaseFrame && !frame.jumpPressed &&
        !frame.dashPressed && this.tryPickUpKitchenItem(p, !!frame.meleeHeld, inputFacing)) {
      frame = { ...frame, meleePressed: false, meleeHeld: false, dartPressed: false, dartHeld: false };
      p.springHoldTime = 0;
      p.springAim = null;
      this.clearAimState(p);
    } else if (p.kitchenItem && p.kitchenItem.kind === 'can' && p.kitchenItem.state === 'held') {
      // Holding a Cat Can: press or hold Paw to place & pop it open on the floor/surface for EVERYONE to share!
      // Holding Paw seamlessly flows into branch 0b eating on the exact same frame with zero pause.
      const can = p.kitchenItem;
      if (!rawFrame.meleeHeld) can.waitForRelease = false;
      const groundedCan =
        (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') &&
        Math.abs(p.z - p.groundZ) <= 8;
      const wantsOpen = frame.meleePressed || (!can.waitForRelease && frame.meleeHeld);
      if (
        wantsOpen &&
        groundedCan &&
        !chaseFrame &&
        p.hitstunTimer <= 0 &&
        p.dashTimer <= 0 &&
        !p.skillActive &&
        !frame.jumpPressed &&
        !frame.dashPressed
      ) {
        placeAndOpenCatCan(this.arena, can, p);
        this.emit({ type: 'can-pop-open', pos: can.pos, z: can.z, player: p, manualOpen: true });
        // Consume meleePressed so no claw swipe triggers, while keeping meleeHeld active for seamless eating!
        frame = { ...frame, meleePressed: false };
      } else {
        frame = { ...frame, meleePressed: false, meleeHeld: false };
      }
    } else if (p.kitchenItem && (!canMeleeItem(p.kitchenItem.kind) || p.kitchenItem.state === 'windup')) {
      // Both paws are occupied. Paw cannot attack or interrupt a dish aim.
      frame = { ...frame, meleePressed: false, meleeHeld: false };
    }
    p.pawHoldTimer = frame.meleeHeld ? p.pawHoldTimer + dt : 0;

    if (p.jumpPhase === 'land') {
      p.jumpLandTimer = Math.max(0, p.jumpLandTimer - dt);
      if (p.jumpLandTimer <= 0) {
        p.jumpPhase = 'grounded';
      }
    }

    // Cat skill: meter, hold-to-unleash, and the active skill itself (locks the cat in place)
    const skill = this.updateSkill(p, frame, dt);
    const casting = skill.casting;

    // Hold Paw = lick: eat a nearby treat / feeder bowl, otherwise groom-heal with a Healing Pack.
    // Walking near a downed teammate automatically licks to revive them (4s in 2v2, 6s in 3v3+)!
    const meleeRecovering = p.meleePhase === 'recover';
    // After swiping open a treat (or hitting a non-cat object), holding Paw seamlessly cancels
    // the hit-recovery pause straight into eating so players never stall before biting in.
    const canEatFromObjectRecover =
      meleeRecovering &&
      p.meleeHitDealt &&
      p.meleeHitTargets.length === 0 &&
      Boolean(frame.meleeHeld);
    let isHealing = false;
    let isReviving = false;
    let eatingTarget: ReturnType<GameEngine['resolvePlayerEating']> = null;
    if (casting || grabbed || (meleeRecovering && !canEatFromObjectRecover)) {
      this.stopHealing(p);
      if (p.reviveTargetId !== null) this.interruptRevive(p, grabbed);
      p.isEating = false;
      p.eatingTreatId = null;
      p.eatingFeeder = false;
    } else if (canEatFromObjectRecover) {
      this.stopHealing(p);
      if (p.reviveTargetId !== null) this.interruptRevive(p, false);
      eatingTarget = this.resolvePlayerEating(p, frame, dt);
      if (eatingTarget) {
        p.meleePhase = 'idle';
        p.meleePhaseTimer = 0;
      }
    } else if (p.reviveTargetId !== null) {
      isReviving = this.resolvePlayerRevive(p, frame, dt);
      if (!isReviving) {
        eatingTarget = this.resolvePlayerEating(p, frame, dt);
        if (!eatingTarget) isHealing = this.resolvePlayerHealing(p, frame, dt);
      }
    } else if (p.isHealing) {
      isHealing = this.resolvePlayerHealing(p, frame, dt);
    } else {
      eatingTarget = this.resolvePlayerEating(p, frame, dt);
      if (!eatingTarget) isHealing = this.resolvePlayerHealing(p, frame, dt);
      if (!eatingTarget && !isHealing) isReviving = this.resolvePlayerRevive(p, frame, dt);
    }
    const locked =
      isHealing ||
      isReviving ||
      casting ||
      grabbed ||
      p.meleePhase === 'recover' ||
      p.kitchenItem?.state === 'windup';
    // Linear Energy drain over time when alive and not actively eating
    if (!eatingTarget && this.config.energyDrainMinutes > 0) {
      const drainPerSec = MAX_ENERGY / (this.config.energyDrainMinutes * 60);
      p.energy = Math.max(0, p.energy - drainPerSec * dt);
    }

    // Combined Energy + Zoomies Fury speed & attack multiplier
    const ridingRoomba = p.skillActive === 'roomba-ride';
    const statScale = this.getEffectiveStatScale(p);
    const slowScale =
      (p.kitchenItem ? (p.kitchenItem.kind === 'pillow' ? PILLOW_CARRY_SPEED : p.kitchenItem.kind === 'can' ? 0.8 : CARRY_SPEED) : 1) *
      (p.tunnelBoostTimer > 0 ? 1.36 : 1) *
      (this.isWellFed(p) ? WELL_FED_SPEED : 1) *
      (p.hairballSlowTimer > 0 ? HAIRBALL_STORM.slowFactor : 1) *
      (p.peeSoakTimer > 0 ? SCARE_PEE.soakSlow : 1) *
      (p.skillActive === 'scratcher-rampage' ? SCRATCHER_RAMPAGE.walkSpeedScale : 1) *
      (p.laserHookedBy !== null ? LASER_POINTER.chaseSpeedScale : 1);
    // Momo's Roomba Ride runs at a fixed multiple of Max Speed (default 1.2x), unaffected by Energy or floor slows
    const breedStats = this.getPlayerStats(p);
    const breedSpeedMult = BREED_STATS[p.breed].speedMult;
    const roombaMult = Math.max(0.5, this.config.roombaSpeedMult);
    const baseMoveSpeed = ridingRoomba
      ? breedStats.maxSpeed * roombaMult
      : breedStats.maxSpeed * statScale * slowScale;
    const zoomiesScale = this.getZoomiesMultiplier(p);
    const effectiveDashSpeed = ridingRoomba
      ? this.config.dashSpeed * breedSpeedMult * roombaMult
      : this.config.dashSpeed * breedSpeedMult * zoomiesScale * slowScale;
    const effectiveTapImpulse = ridingRoomba
      ? this.config.tapImpulse * breedSpeedMult * roombaMult
      : this.config.tapImpulse * breedSpeedMult * statScale;

    // Holding/pressing Spring with 0 springs (and no held item) plants the paws so directional
    // aim keys never accidentally walk the cat off a high ledge — Jump, Dash, or Paw still break free.
    const emptySpringHold =
      !p.springs &&
      p.megaShotCharges <= 0 &&
      !p.kitchenItem &&
      Boolean(frame.dartPressed || frame.dartHeld) &&
      !locked &&
      !eatingTarget &&
      !chaseFrame &&
      p.skillActive !== 'scratcher-rampage' &&
      p.skillActive !== 'roomba-ride' &&
      !p.skillPending &&
      !frame.jumpPressed &&
      !frame.dashPressed &&
      !frame.meleePressed;

    // Facing direction changes from eating focus, stick/arrow input, OR gesture angular velocity
    // (locked onto the jump target during pre-jump crouch & ballistic flight so the cat aims realistically!)
    if (p.jumpPhase === 'crouch' || p.jumpPhase === 'airborne' || locked || emptySpringHold) {
      p.currentTurnRate = 0;
    } else if (eatingTarget) {
      const targetAngle = Math.atan2(
        eatingTarget.targetPos.y - p.pos.y,
        eatingTarget.targetPos.x - p.pos.x
      );
      const diff = normalizeAngle(targetAngle - p.facingAngle);
      p.facingAngle = normalizeAngle(
        p.facingAngle + diff * Math.min(1, dt * 16)
      );
      p.currentTurnRate = 0;
    } else if (frame.aimVector) {
      p.facingAngle = inputFacing;
      p.currentTurnRate = 0;
    } else if (
      frame.angularVelocity !== undefined &&
      Math.abs(frame.angularVelocity) > 1e-4
    ) {
      p.facingAngle = inputFacing;
      p.currentTurnRate = frame.angularVelocity;
    } else {
      p.currentTurnRate = 0;
    }

    // Trigger Jump: REAL CAT SEQUENCE
    // 1) Stop immediately & plant paws
    // 2) Crouch low, coil haunches, lock eyes on the exact target landing spot (0.20s)
    // 3) Spring along an exact parabolic arc straight onto the target surface & stick the landing!
    const jumpAimDir = frame.directMoveVector ?? {
      x: Math.cos(p.facingAngle),
      y: Math.sin(p.facingAngle),
    };
    // Treehouse Park: Jump at the foot of a vine ladder starts the slow climb to the canopy.
    if (
      this.arena.treehouse &&
      skill.jump &&
      !casting &&
      !p.skillActive &&
      p.kitchenItem?.state !== 'windup' &&
      p.bunnyGrabbedBy === null &&
      p.jumpCooldownTimer <= 0 &&
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') &&
      p.z <= 6 &&
      this.tryStartLadderClimb(p, jumpAimDir)
    ) {
      return;
    }
    const jumpTarget =
      !casting &&
      !meleeRecovering &&
      p.kitchenItem?.state !== 'windup' &&
      p.skillActive !== 'roomba-ride' &&
      skill.jump &&
      p.jumpCooldownTimer <= 0 &&
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land')
        ? this.computeCatJumpTarget(p, jumpAimDir.x, jumpAimDir.y)
        : null;
    // If a human player tried to jump straight onto a tall tier or sky tower, tell them clearly!
    if (
      !jumpTarget &&
      !p.isAi &&
      !casting &&
      skill.jump &&
      p.jumpCooldownTimer <= 0 &&
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') &&
      p.emptyNoticeCooldown <= 0
    ) {
      const ang = Math.atan2(jumpAimDir.y, jumpAimDir.x);
      let tooHighObs: typeof this.arena.obstacles[number] | undefined;
      for (let d = 24; d <= 104 && !tooHighObs; d += 16) {
        const probe = { x: p.pos.x + Math.cos(ang) * d, y: p.pos.y + Math.sin(ang) * d };
        tooHighObs = this.arena.obstacles.find(
          (obs) =>
            obs.jumpable &&
            obs.surfaceHeight !== undefined &&
            (obs.trampolineOnly ||
              ((this.arena.id === 'playground' || this.arena.id === 'treehouse') &&
                obs.surfaceHeight - p.z > 68)) &&
            onFootprint(probe, obs, 6)
        );
      }
      if (tooHighObs) {
        p.emptyNoticeCooldown = 0.85;
        this.emit({
          type: 'jump-blocked-high',
          player: p,
          reason: tooHighObs.trampolineOnly
            ? this.arena.treehouse
              ? 'seesaw'
              : 'trampoline'
            : 'step',
        });
      }
    }
    // A valid jump takes priority. Only a committed Dash can cancel a spring hold.
    // Never allow mid-catapult Dash on Treehouse seesaws (would overshoot past the treehouse deck!).
    const inSeesawCatapult = p.jumpPhase === 'airborne' && (p.treehouse?.catapultTimer ?? 0) > 0;
    const dash =
      !jumpTarget &&
      !locked &&
      !eatingTarget &&
      !inSeesawCatapult &&
      this.config.dashEnabled &&
      frame.dashPressed &&
      p.dashCooldownTimer <= 0 &&
      p.dashTimer <= 0 &&
      this.canAffordDash(p);
    const rangedBlocked = locked || !!eatingTarget || !!chaseFrame || p.skillActive === 'scratcher-rampage' ||
      p.skillPending || dash || !!frame.jumpPressed || skill.jump || frame.meleePressed;
    const pan = p.kitchenItem?.kind === 'pan';
    // springInput consumes the hold on release. Only a valid aimed throw can spend it.
    const charged = waterCharge(p) === 1;
    const heldThrowCharge = throwCharge(p);
    const spring = this.springInput(p, frame, dt, rangedBlocked || pan);
    // Manual snowball packing in Snowy Backyard: holding Spring with neutral stick on snow packs +1 every 0.55s up to 5!
    if (p.snowBackyard) {
      const sb = p.snowBackyard;
      if (spring === 'pack' && p.hitstunTimer <= 0 && p.springs < SNOW_BACKYARD.snowballMax) {
        const justStarted = !sb.packing;
        sb.packing = true;
        sb.packPhase += dt * 11.5;
        sb.packProgress += dt / SNOW_BACKYARD.packInterval;
        if (justStarted) {
          sb.packSoundTimer = 0.04;
          sb.packParticleTimer = 0.04;
        }
        sb.packSoundTimer -= dt;
        let packSound = false;
        if (sb.packSoundTimer <= 0) {
          sb.packSoundTimer = 0.27;
          packSound = true;
        }
        sb.packParticleTimer -= dt;
        let packParticle = false;
        if (sb.packParticleTimer <= 0) {
          sb.packParticleTimer = 0.13;
          packParticle = true;
        }
        if (packSound || packParticle) {
          this.emit({ type: 'snowball-pack-tick', player: p, sound: packSound, particle: packParticle });
        }
        if (sb.packProgress >= 1 - 1e-6) {
          sb.packProgress = Math.max(0, sb.packProgress - 1);
          p.springs = Math.min(SNOW_BACKYARD.snowballMax, p.springs + 1);
          p.emptySpringFlashTimer = 0;
          const maxed = p.springs >= SNOW_BACKYARD.snowballMax;
          if (maxed) {
            sb.packing = false;
            sb.packProgress = 0;
          }
          this.emit({
            type: 'snowball-pack-complete',
            player: p,
            maxed,
            maxCount: SNOW_BACKYARD.snowballMax,
          });
        }
      } else {
        sb.packing = false;
        sb.packProgress = 0;
        sb.packSoundTimer = 0;
        sb.packParticleTimer = 0;
      }
    }
    // A fresh action always wins over a buffered tap, including a new aim or a dash.
    if (p.bath && (rangedBlocked || p.kitchenItem || frame.dartPressed || p.springHoldTime > 0)) {
      p.bath.queuedTap = null;
    }
    if (pan && frame.dartPressed && !rangedBlocked) this.startKitchenToss(p, false);

    if (dash) {
      p.dashTimer = this.config.dashDuration;
      p.dashCooldownTimer = this.config.dashCooldown;
      if (this.config.dashEnergyCost > 0) {
        const spent = Math.min(p.energy, this.config.dashEnergyCost);
        p.energy -= spent;
        this.addSkillMeter(p, spent * this.config.dashSkillGainPerEnergy);
      }
      p.dashDir = {
        x: Math.cos(p.facingAngle),
        y: Math.sin(p.facingAngle),
      };
      this.emit({ type: 'dash', player: p });
    }

    // Jumps only fire when there is furniture to leap onto (or a ledge to hop down from)
    if (jumpTarget) {
      p.jumpPhase = 'crouch';
      p.jumpCrouchTimer = JUMP_CROUCH_DURATION;
      p.jumpLandTimer = 0;
      p.dashTimer = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;

      const target = jumpTarget;
      p.jumpTargetPos = target.pos;
      p.jumpTargetZ = target.z;
      p.jumpVaultHeight = target.vaultHeight;

      const tdx = target.pos.x - p.pos.x;
      const tdy = target.pos.y - p.pos.y;
      if (Math.hypot(tdx, tdy) > 4) {
        p.facingAngle = Math.atan2(tdy, tdx);
      }
    }

    // Advance pre-jump preparation crouch -> explosive exact parabolic liftoff!
    if (p.jumpPhase === 'crouch') {
      p.jumpCrouchTimer -= dt;
      if (p.jumpCrouchTimer <= 0) {
        p.jumpCrouchTimer = 0;
        p.jumpPhase = 'airborne';
        p.jumpCooldownTimer = this.config.jumpCooldown;

        // Solve exact realistic feline ballistic parabola from (pos, z0) -> (jumpTargetPos, z1)
        const gBase = Math.max(1000, this.config.jumpGravity);
        const z0 = p.z;
        const z1 = p.jumpTargetZ;
        const dist = Math.hypot(
          p.jumpTargetPos.x - p.pos.x,
          p.jumpTargetPos.y - p.pos.y
        );

        // Natural feline arc peak scaled to BOTH elevation difference and horizontal gap distance:
        // - Elevated -> elevated (e.g. sofa <-> coffee table, armchair <-> coffee table):
        //   cat springs UP and gracefully arcs over the gap instead of zipping flat across it.
        // - Floor <-> furniture: clean rim clearance scaled mildly with horizontal distance.
        // - Same-surface pounce: natural athletic hop height.
        const elevatedToElevated = z0 > 2 && z1 > 2 && dist > 36;
        const baseHopH = Math.max(18, Math.min(30, 14 + dist * 0.14));
        let zPeak: number;
        if (elevatedToElevated) {
          const gapArcLift = Math.max(24, Math.min(46, 14 + dist * 0.16));
          zPeak = Math.max(z0, z1) + gapArcLift;
        } else if (z1 > z0 + 2) {
          const rimClearance = Math.max(14, Math.min(30, 10 + dist * 0.1));
          zPeak = z1 + rimClearance;
        } else if (z1 < z0 - 2) {
          const hopClearance = Math.max(12, Math.min(26, 8 + dist * 0.1));
          zPeak = z0 + hopClearance;
        } else {
          zPeak = z0 + (dist > 16 ? baseHopH : Math.min(18, baseHopH));
        }
        // When vaulting over a low sofa/armchair backrest, arc cleanly above the backrest top!
        if (p.jumpVaultHeight > 0) {
          const vaultMargin = 14 + Math.max(0, (dist - 100) * 0.22);
          zPeak = Math.max(zPeak, p.jumpVaultHeight + vaultMargin);
        }

        const hUp = Math.max(4, zPeak - z0);
        const hDown = Math.max(4, zPeak - z1);
        const sumSqrt = Math.sqrt(2 * hUp) + Math.sqrt(2 * hDown);
        const naturalFlightT = sumSqrt / Math.sqrt(gBase);

        // Cap horizontal leap speed to authentic feline athleticism (~1.45x running speed)
        // so long sofa-to-table leaps always have readable, realistic airtime rather than teleporting.
        const maxHorizLeapSpeed = Math.max(340, baseMoveSpeed * 1.45);
        const minHorizFlightT = dist > 1 ? dist / maxHorizLeapSpeed : 0;
        const minBaseFlightT = dist > 36 ? 0.28 : 0.22;
        const flightT = Math.max(minBaseFlightT, naturalFlightT, minHorizFlightT);

        // Solve exact effective gravity so the cat reaches zPeak and lands on (jumpTargetPos, z1) at t = flightT
        const gEff = (sumSqrt / flightT) * (sumSqrt / flightT);
        const tUp = Math.sqrt((2 * hUp) / gEff);

        p.vz = gEff * tUp;
        p.jumpAirGravity = gEff;
        p.jumpAirDuration = flightT;
        p.jumpAirElapsed = 0;
        p.jumpAirVel = {
          x: (p.jumpTargetPos.x - p.pos.x) / flightT,
          y: (p.jumpTargetPos.y - p.pos.y) / flightT,
        };
        p.jumpLaunchBoost = { x: 0, y: 0 };

        this.emit({ type: 'jump', player: p, burst: true });
      }
    }

    // Record discrete Move & Brake button taps (Brake taps are gated by config.brakeEnabled)
    for (let i = 0; i < frame.moveTaps; i++) {
      p.moveTapTimestamps.push(this.simTime);
    }
    if (this.config.brakeEnabled) {
      for (let i = 0; i < frame.brakeTaps; i++) {
        p.brakeTapTimestamps.push(this.simTime);
      }
    } else if (p.brakeTapTimestamps.length > 0) {
      p.brakeTapTimestamps.length = 0;
    }

    const tapMoveFreq = this.computeTapFrequency(p.moveTapTimestamps, this.simTime);
    p.currentBrakeFreq = this.config.brakeEnabled
      ? this.computeTapFrequency(p.brakeTapTimestamps, this.simTime)
      : 0;

    // Tile speed only affects running. Jump trajectories and dash exit speed stay unchanged.
    const slick = slippery(this.arena, p);
    const effectiveMaxSpeed = slick ? baseMoveSpeed * BATH.tileSpeedScale : baseMoveSpeed;
    const gestureTargetSpeed =
      frame.gestureMoveSpeed !== undefined
        ? Math.min(Math.max(0, frame.gestureMoveSpeed) * statScale, effectiveMaxSpeed)
        : frame.gestureSpeedRatio !== undefined
          ? Math.min(1, Math.max(0, frame.gestureSpeedRatio)) * effectiveMaxSpeed
          : 0;
    const gestureSpeedRatio =
      effectiveMaxSpeed > 0
        ? Math.min(1, gestureTargetSpeed / effectiveMaxSpeed)
        : 0;

    if (
      frame.gestureStepFrequency !== undefined &&
      frame.gestureStepFrequency > 0 &&
      tapMoveFreq === 0
    ) {
      p.currentMoveFreq = frame.gestureStepFrequency;
    } else if (gestureSpeedRatio > 0 && tapMoveFreq === 0) {
      p.currentMoveFreq = gestureSpeedRatio * REF_BRAKE_TAP_FREQ;
    } else {
      p.currentMoveFreq = tapMoveFreq;
    }

    if (frame.gestureBrakeRatio !== undefined && frame.gestureBrakeRatio > 0.18) {
      p.currentBrakeFreq = Math.max(
        p.currentBrakeFreq,
        frame.gestureBrakeRatio * REF_BRAKE_TAP_FREQ
      );
    }

    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    if (p.bath) p.bath.sliding = false;
    const friction = Math.max(0.05, this.config.friction);

    // Plant the paws immediately so aiming from a narrow counter cannot walk the cat off it.
    const throwingDish = !pan && (p.kitchenItem?.state === 'windup' ||
      (heldDish(p) && (p.springHoldTime > 0 || spring === 'tap')));
    // Keep late-release ledge protection armed if a direction key is held during empty Spring press,
    // so releasing Spring a split second before the direction key won't walk the cat off a ledge.
    if (emptySpringHold && frame.directMoveVector) {
      this.armThrowMoveLock(
        p,
        Math.atan2(frame.directMoveVector.y, frame.directMoveVector.x)
      );
    }
    // A throw just happened and the stick is still held along it: stay put for a moment.
    const throwLocked = !emptySpringHold && this.throwMoveLocked(p, frame, dt);
    const groundMotionLocked =
      p.jumpPhase !== 'airborne' && (meleeRecovering || p.knockbackLockTimer > 0);
    if (casting || grabbed) {
      // The finale locks new inputs, but a leap committed during Rampage must reach its target.
      const finishLeap = !grabbed && p.skillActive === 'scratcher-rampage' && p.jumpPhase === 'airborne';
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.knockbackVel.x = 0;
      p.knockbackVel.y = 0;
      p.dashTimer = 0;
      p.vel.x = finishLeap ? p.jumpAirVel.x : 0;
      p.vel.y = finishLeap ? p.jumpAirVel.y : 0;
    } else if (isHealing || isReviving || throwingDish || throwLocked || emptySpringHold || groundMotionLocked || spring === 'aim' || spring === 'throw' || spring === 'pack') {
      // Aim, grooming, melee recovery, knockback bounce and post-throw grace stop voluntary movement, never external knockback.
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;

      const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
      if (kbSpeed > 0) {
        const kbDrag = slick
          ? BATH.knockDrag
          : p.knockbackLockTimer > 0
            ? KNOCKBACK_LOCK_DRAG
            : Math.max(4.5, friction * 2.4);
        const nextKb = Math.max(
          0,
          (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
        );
        const kbScale = nextKb / kbSpeed;
        p.knockbackVel.x *= kbScale;
        p.knockbackVel.y *= kbScale;
      }
      p.vel.x = p.knockbackVel.x;
      p.vel.y = p.knockbackVel.y;
    } else if (eatingTarget) {
      // Gently settle in front of the treat tip or feeder bowl rim while eating!
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;

      const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
      if (kbSpeed > 0) {
        const kbDrag = slick ? BATH.knockDrag : Math.max(4.5, friction * 2.4);
        const nextKb = Math.max(
          0,
          (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
        );
        const kbScale = nextKb / kbSpeed;
        p.knockbackVel.x *= kbScale;
        p.knockbackVel.y *= kbScale;
      }

      const dx = eatingTarget.targetPos.x - p.pos.x;
      const dy = eatingTarget.targetPos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      const idealDist = eatingTarget.idealDist;
      if (dist > 1) {
        const err = dist - idealDist;
        const pullSpeed = Math.max(-110, Math.min(130, err * 5.2));
        p.selfVel.x = (dx / dist) * pullSpeed;
        p.selfVel.y = (dy / dist) * pullSpeed;
      } else {
        p.selfVel.x = 0;
        p.selfVel.y = 0;
      }
      p.vel.x = p.selfVel.x + p.knockbackVel.x;
      p.vel.y = p.selfVel.y + p.knockbackVel.y;
    } else if (p.dashTimer > 0) {
      // Active Dash burst along dashDir
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vel.x = p.dashDir.x * effectiveDashSpeed;
      p.vel.y = p.dashDir.y * effectiveDashSpeed;
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
      p.knockbackVel.x = 0;
      p.knockbackVel.y = 0;

      // Dash trail particle
      this.emit({ type: 'dash-trail', player: p });

      if (p.dashTimer <= 0) {
        const momentum = slick ? BATH.dashMomentum : Math.max(0, Math.min(0.98, this.config.controlMomentum));
        if (frame.directMoveVector !== undefined) {
          if (momentum <= 0.001) {
            p.selfVel.x = 0;
            p.selfVel.y = 0;
          } else {
            const exitSpeed =
              Math.min(baseMoveSpeed * 0.75, effectiveDashSpeed * 0.45) *
              momentum;
            p.selfVel.x = p.dashDir.x * exitSpeed;
            p.selfVel.y = p.dashDir.y * exitSpeed;
          }
        } else {
          const exitSpeed = Math.min(
            baseMoveSpeed * 0.75,
            effectiveDashSpeed * 0.45
          );
          p.vel.x = p.dashDir.x * exitSpeed;
          p.vel.y = p.dashDir.y * exitSpeed;
        }
      }
    } else if (frame.directMoveVector !== undefined) {
      // -----------------------------------------------------------------------
      // Direct Directional Movement (Keyboard & Controller)
      // On dry ground, input immediately faces and moves at effectiveMaxSpeed (supports
      // 8-way diagonals on keyboard and 360° stick / 8-way D-pad on controller).
      // controlMomentum = 0 -> instant stop & instant direction change.
      // -----------------------------------------------------------------------
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;

      // Decay external knockback independently so melee/bomb hits still push cats
      const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
      if (kbSpeed > 0) {
        const kbDrag = slick ? BATH.knockDrag : Math.max(4.5, friction * 2.4);
        const nextKb = Math.max(
          0,
          (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
        );
        const kbScale = nextKb / kbSpeed;
        p.knockbackVel.x *= kbScale;
        p.knockbackVel.y *= kbScale;
      }

      const dir = frame.directMoveVector;
      const targetVx = dir ? dir.x * effectiveMaxSpeed : 0;
      const targetVy = dir ? dir.y * effectiveMaxSpeed : 0;
      const momentum = Math.max(0, Math.min(0.98, this.config.controlMomentum));

      if (p.jumpPhase === 'crouch') {
        // Stop completely while coiling & aiming before jumping!
        p.selfVel.x = 0;
        p.selfVel.y = 0;
      } else if (p.jumpPhase === 'airborne') {
        // Pure committed ballistic leap toward target spot (zero mid-air flying!)
        p.selfVel.x = p.jumpAirVel.x;
        p.selfVel.y = p.jumpAirVel.y;
      } else if (
        p.jumpPhase === 'land' &&
        p.jumpLandTimer > JUMP_LAND_DURATION - JUMP_LAND_STICK_TIME
      ) {
        // Brief padded paw-impact settle so the cat sticks its landing cleanly on the furniture!
        p.selfVel.x = 0;
        p.selfVel.y = 0;
      } else if (slick) {
        slideOnTile(p.selfVel, dir, effectiveMaxSpeed, dt);
        const speed = Math.hypot(p.selfVel.x, p.selfVel.y);
        const forward = dir && p.selfVel.x * dir.x + p.selfVel.y * dir.y > speed * 0.92;
        p.bath!.sliding = !forward && speed > 50;
      } else if (momentum <= 0.001) {
        p.selfVel.x = targetVx;
        p.selfVel.y = targetVy;
      } else {
        const blendRate = friction / Math.max(0.05, momentum);
        const alpha = 1 - Math.exp(-blendRate * dt);
        p.selfVel.x += (targetVx - p.selfVel.x) * alpha;
        p.selfVel.y += (targetVy - p.selfVel.y) * alpha;
        if (!dir && Math.hypot(p.selfVel.x, p.selfVel.y) < 1) {
          p.selfVel.x = 0;
          p.selfVel.y = 0;
        }
      }

      // Brake logic preserved for keyboard/controller when brakeEnabled is turned on
      if (this.config.brakeEnabled) {
        let selfSpeed = Math.hypot(p.selfVel.x, p.selfVel.y);
        if (frame.brakeTaps > 0 && selfSpeed > 0) {
          const brakeFreqFactor =
            0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
          const reduction =
            this.config.brakePower * brakeFreqFactor * frame.brakeTaps;
          const nextSpeed = Math.max(0, selfSpeed - reduction);
          const scale = nextSpeed / selfSpeed;
          p.selfVel.x *= scale;
          p.selfVel.y *= scale;
          selfSpeed = nextSpeed;

          this.emit({ type: 'brake', player: p, strong: true });
        } else if (p.currentBrakeFreq > 0.5 && selfSpeed > 0) {
          const extraDecel =
            this.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
          const nextSpeed = Math.max(0, selfSpeed - extraDecel);
          const scale = nextSpeed / selfSpeed;
          p.selfVel.x *= scale;
          p.selfVel.y *= scale;
        }
      }

      p.vel.x = p.selfVel.x + p.knockbackVel.x;
      p.vel.y = p.selfVel.y + p.knockbackVel.y;

      // Subtle paw dust & footsteps while running on a surface via keyboard/controller
      if (p.jumpPhase !== 'airborne' && dir && Math.hypot(p.selfVel.x, p.selfVel.y) > 40) {
        if (p.gestureStepDustTimer <= 0) {
          p.gestureStepDustTimer = 0.18;
          this.emit({ type: 'step-dust', player: p, groundedZ: true });
        }
        if (p.directStepAudioTimer <= 0) {
          p.directStepAudioTimer = 0.26;
          this.emit({ type: 'move-tap', player: p, freqRatio: 0.65 * statScale, dust: false });
        }
      } else {
        p.directStepAudioTimer = Math.min(p.directStepAudioTimer, 0.06);
      }
    } else {
      // -----------------------------------------------------------------------
      // Impulse + Ground Friction Movement Physics (Gesture Control & Bots)
      // Changing facingAngle NEVER rotates existing velocity; momentum only changes
      // via ground friction, forward Move impulses, braking, collisions, or knockback.
      // -----------------------------------------------------------------------
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.knockbackVel.x = 0;
      p.knockbackVel.y = 0;

      if (p.jumpPhase === 'airborne' && p.jumpAirDuration > 0) {
        p.vel.x = p.jumpAirVel.x;
        p.vel.y = p.jumpAirVel.y;
      } else {
        // 1. Continuous Ground Friction (always opposes current velocity vector)
        // Exact analytical step of dv/dt = -friction * (v + DRY_FRICTION_SPEED)
        let speed = Math.hypot(p.vel.x, p.vel.y);
        if (speed > 0) {
          const nextSpeed = Math.max(
            0,
            slick
              ? speed - effectiveMaxSpeed * BATH.tileFriction * dt
              : (speed + DRY_FRICTION_SPEED) * Math.exp(-friction * dt) - DRY_FRICTION_SPEED
          );
          const scale = nextSpeed / speed;
          p.vel.x *= scale;
          p.vel.y *= scale;
          speed = nextSpeed;
        }
      }

      let speed = Math.hypot(p.vel.x, p.vel.y);

      let activelyPushing = false;

      // 2. Discrete Move presses: cushioned stride impulse along facingAngle
      if (frame.moveTaps > 0) {
        activelyPushing = true;
        const totalImpulse = effectiveTapImpulse * frame.moveTaps;
        const immediate = totalImpulse * IMMEDIATE_IMPULSE_FRAC;
        const buffered = totalImpulse * (1 - IMMEDIATE_IMPULSE_FRAC);

        this.applyMoveDeltaVel(p, fx * immediate, fy * immediate, effectiveMaxSpeed);
        p.impulsePool.x += fx * buffered;
        p.impulsePool.y += fy * buffered;

        const projectedSpeed = Math.hypot(
          p.vel.x + p.impulsePool.x * 0.65,
          p.vel.y + p.impulsePool.y * 0.65
        );
        const pitchRatio = Math.min(
          1,
          projectedSpeed / Math.max(1, effectiveMaxSpeed)
        );
        this.emit({ type: 'move-tap', player: p, freqRatio: pitchRatio, dust: true });
      } else if (gestureTargetSpeed > 0.5) {
        // 3. Camera walking / practice bot cadence: smooth continuous impulse stream along facingAngle.
        // Matches ground friction so steady walking at step_frequency smoothly converges to
        // min(move_gain * step_frequency, effectiveMaxSpeed) without 2-Hz step lurch/stutter,
        // while turning or stopping still obeys pure directional momentum & ground friction.
        activelyPushing = true;
        const walkDeltaV = slick
          ? effectiveMaxSpeed * (BATH.tileFriction + (BATH.tileThrust - BATH.tileFriction) * gestureSpeedRatio) * dt
          : (gestureTargetSpeed + DRY_FRICTION_SPEED) * (1 - Math.exp(-friction * dt));
        this.applyMoveDeltaVel(p, fx * walkDeltaV, fy * walkDeltaV, effectiveMaxSpeed);

        if (p.gestureStepDustTimer <= 0) {
          p.gestureStepDustTimer = Math.max(
            0.12,
            0.34 - 0.2 * gestureSpeedRatio
          );
          this.emit({ type: 'step-dust', player: p, groundedZ: false });
        }
      }

      // Release buffered stride impulse smoothly into velocity
      const poolMag = Math.hypot(p.impulsePool.x, p.impulsePool.y);
      if (poolMag > 0.05) {
        const release = 1 - Math.exp(-dt / IMPULSE_SMOOTH_TAU);
        const addX = p.impulsePool.x * release;
        const addY = p.impulsePool.y * release;
        p.impulsePool.x -= addX;
        p.impulsePool.y -= addY;
        this.applyMoveDeltaVel(p, addX, addY, effectiveMaxSpeed);
      } else {
        p.impulsePool.x = 0;
        p.impulsePool.y = 0;
      }

      // Subtle paw-skid dust when actively pushing across existing high-speed momentum
      speed = Math.hypot(p.vel.x, p.vel.y);
      if (activelyPushing && speed > effectiveMaxSpeed * 0.42) {
        const velAngle = Math.atan2(p.vel.y, p.vel.x);
        const diff = Math.abs(normalizeAngle(p.facingAngle - velAngle));
        if (diff > 0.55) {
          this.emit({ type: 'paw-skid', player: p });
        }
      }

      // 4. Dedicated Brake button (tap-frequency scaled braking; gated by brakeEnabled)
      if (this.config.brakeEnabled && frame.brakeTaps > 0 && speed > 0) {
        const brakeFreqFactor =
          0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
        const reduction = this.config.brakePower * brakeFreqFactor * frame.brakeTaps;
        const nextSpeed = Math.max(0, speed - reduction);
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.impulsePool.x *= scale;
        p.impulsePool.y *= scale;
        speed = nextSpeed;

        this.emit({ type: 'brake', player: p, strong: true });
      }

      // Extra continuous brake drag while actively Squatting (gesture) or mashing Brake
      if (frame.gestureBrakeRatio !== undefined && frame.gestureBrakeRatio > 0.18 && speed > 0) {
        // Faster squat -> larger gestureBrakeRatio -> sharper braking deceleration
        const squatDecel =
          this.config.brakePower * (2.2 + 5.8 * frame.gestureBrakeRatio) * frame.gestureBrakeRatio * dt;
        const nextSpeed = Math.max(0, speed - squatDecel);
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.impulsePool.x *= scale;
        p.impulsePool.y *= scale;
        speed = nextSpeed;

        if (frame.gestureBrakeRatio > 0.35 && p.gestureBrakeAudioCooldown <= 0) {
          p.gestureBrakeAudioCooldown = 0.28;
          this.emit({ type: 'brake', player: p, strong: false });
        }
      } else if (this.config.brakeEnabled && p.currentBrakeFreq > 0.5 && speed > 0) {
        const extraDecel = this.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
        const nextSpeed = Math.max(0, speed - extraDecel);
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.impulsePool.x *= scale;
        p.impulsePool.y *= scale;
      }
    }

    // Exact midpoint ballistic vertical integration so targeted jumps hit their exact landing spot
    if (p.jumpPhase === 'airborne') {
      const g =
        p.jumpAirGravity > 0
          ? p.jumpAirGravity
          : Math.max(1000, this.config.jumpGravity);
      p.jumpAirElapsed += dt;
      p.z += p.vz * dt - 0.5 * g * dt * dt;
      p.vz -= g * dt;
    } else if (p.jumpPhase !== 'crouch') {
      p.jumpLaunchBoost.x = 0;
      p.jumpLaunchBoost.y = 0;
      p.jumpAirVel.x = 0;
      p.jumpAirVel.y = 0;
      p.jumpAirDuration = 0;
      p.jumpAirElapsed = 0;
      p.jumpAirGravity = 0;
      p.jumpVaultHeight = 0;
    }

    // Passive motion (sliding on wet tiles) has no walking stride. Keep the
    // actual velocity for collisions, the camera, and water trails.
    if (p.bath) {
      const move = frame.directMoveVector;
      const speed = Math.hypot(p.vel.x, p.vel.y);
      p.bath.coasting = slick && p.jumpPhase === 'grounded' && p.dashTimer <= 0 &&
        (!move || Math.hypot(move.x, move.y) < 0.01) && speed > 1;
      if (p.bath.coasting && speed > 50) p.bath.sliding = true;
    }

    // Integrate horizontal position
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;

    // Fiery amber speed trail embers while moving with Zoomies Fury
    if (p.zoomiesTimer > 0 && Math.hypot(p.vel.x, p.vel.y) > 85) {
      this.emit({ type: 'zoomies-trail', player: p, vel: p.vel, dt });
    }

    // Subtle powdery snow kicks beneath running paws on Snowy Backyard
    if (
      p.snowBackyard?.onSnow &&
      p.jumpPhase === 'grounded' &&
      Math.hypot(p.vel.x, p.vel.y) > 95
    ) {
      this.emit({ type: 'snow-kick', player: p, vel: p.vel, dt });
    }

    // Trigger Melee Attack windup (skipped while eating, self-healing, staggered by hitstun,
    // or standing still with a Healing Pack and no melee target nearby so holding Paw grooms cleanly!)
    if (
      !locked &&
      !eatingTarget &&
      frame.meleePressed &&
      p.meleeCooldownTimer <= 0 &&
      p.meleePhase === 'idle' &&
      p.hitstunTimer <= 0 &&
      !this.shouldDeferMeleeForHealPack(p, frame)
    ) {
      this.startMeleeAttack(p);
    }

    // Held items own the ranged button, including when spring ammo is empty or cooling down.
    if (p.kitchenItem) {
      if (heldDish(p) && (spring === 'tap' || spring === 'throw')) {
        this.startKitchenToss(p, spring === 'throw', heldThrowCharge);
      }
      return;
    }

    // Subtle golden-coral paw sparks while aiming a Mega Shot blast!
    if (p.megaShotCharges > 0 && p.springAim && !p.kitchenItem) {
      this.emit({ type: 'mega-aim-spark', player: p, dt });
    }

    // Keep one near-ready tap, with its original heading. Never auto-repeat a held aim.
    const hasAmmo = p.springs > 0 || p.megaShotCharges > 0;
    if (p.bath && spring === 'tap' && hasAmmo && p.dartCooldownTimer > 0 &&
        p.dartCooldownTimer <= BATH.tapBuffer) {
      p.bath.queuedTap = p.facingAngle;
    }
    const queued = p.bath?.queuedTap;
    // Trigger Toy Spring throw (uses Mega Shot explosive charge first, else consumes 1 carried spring)
    if (
      !locked &&
      !eatingTarget &&
      (spring === 'tap' || spring === 'throw' || queued != null) &&
      p.dartCooldownTimer <= (p.bath ? 1e-7 : 0)
    ) {
      if (hasAmmo) {
        if (p.bath) p.bath.queuedTap = null;
        this.performDartAttack(
          p,
          spring === 'throw',
          queued ?? p.facingAngle,
          charged && spring === 'throw',
          spring === 'throw' ? heldThrowCharge : 0
        );
        if (!p.bath || spring === 'throw') this.armThrowMoveLock(p, p.facingAngle);
      } else {
        p.emptySpringFlashTimer = p.bath ? BATH.emptyFlashTime : 0.42;
        if (p.emptySpringNoticeCooldown <= 0) {
          p.emptySpringNoticeCooldown = 0.75;
          // The bathroom uses the empty meter and a pulse at the water sources.
          this.emit({
            type: 'spring-empty',
            player: p,
            noticeKind: p.bath
              ? 'none'
              : p.snowBackyard
                ? isCatOnSnow(this.arena, p)
                  ? 'pack-hint'
                  : 'step-snow'
                : 'no-springs',
            rangedLabel: p.rangedLabel,
          });
        }
      }
    }
  }

  /**
   * Computes a realistic cat jump target landing spot (x, y, z) along the cat's aim direction:
   * - If facing a jumpable table/sofa/bed within reach (with no solid wall blocking the path),
   *   targets a comfortable landing spot cleanly inside that furniture's top surface.
   * - If on furniture facing off the edge, targets a clean floor spot just past the edge.
   * - Otherwise (open floor with no jumpable furniture ahead, or a hop across the same
   *   surface) returns null: cats only jump to change level, never hop on flat ground.
   */
  private computeCatJumpTarget(
    p: PlayerState,
    dirX: number,
    dirY: number
  ): { pos: Vec2; z: number; vaultHeight: number } | null {
    const baseAng = Math.atan2(dirY, dirX);
    // Floor jumps require walking right up close to the furniture rim (cat nose stops ~35px from edge);
    // furniture-to-furniture leaps allow bridging the ~94–112px gap when standing near the ledge.
    const maxReach = p.z > 2 ? 126 : 62;
    const step = 6;
    const isSolidBlocked = (pt: Vec2): boolean =>
      this.arena.obstacles.some(
        (obs) => !obs.jumpable && circleIntersectsRect(pt, p.radius, obs)
      );
    // Hard unvaultable obstacles (outer walls, TV console, bookcase, cat tree, lamps, boxes)
    const isHardBlocked = (pt: Vec2, radius: number): boolean =>
      this.arena.obstacles.some(
        (obs) =>
          !obs.jumpable &&
          obs.vaultHeight === undefined &&
          circleIntersectsRect(pt, radius, obs)
      );
    const maxVaultBarrierAt = (pt: Vec2, radius: number): number => {
      let maxH = 0;
      for (const obs of this.arena.obstacles) {
        if (
          !obs.jumpable &&
          obs.vaultHeight !== undefined &&
          circleIntersectsRect(pt, radius, obs)
        ) {
          if (obs.vaultHeight > maxH) maxH = obs.vaultHeight;
        }
      }
      return maxH;
    };
    const maxVaultAlongSegment = (from: Vec2, to: Vec2, radius: number): number => {
      let maxH = 0;
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const h = maxVaultBarrierAt(
          { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t },
          radius
        );
        if (h > maxH) maxH = h;
      }
      return maxH;
    };

    // Identify the jumpable furniture piece the cat is currently standing on (if any)
    const currentObs =
      p.z > 2
        ? this.arena.obstacles.find(
            (obs) =>
              obs.jumpable &&
              obs.surfaceHeight !== undefined &&
              Math.abs(obs.surfaceHeight - p.z) <= 2 &&
              onFootprint(p.pos, obs, JUMP_SUPPORT_EDGE_PAD)
          )
        : undefined;

    // 1. Scan along center ray and a forgiving cone for another jumpable furniture piece within reach
    for (const angOff of [0, -0.32, 0.32, -0.55, 0.55]) {
      const cx = Math.cos(baseAng + angOff);
      const cy = Math.sin(baseAng + angOff);
      let rayVaultH = 0;
      for (let d = 24; d <= maxReach; d += step) {
        const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
        // Never allow jumping through an unjumpable solid wall/TV/bookcase/backrest/lamp!
        if (isHardBlocked(probe, p.radius * 0.52)) {
          break;
        }
        const barrierH = maxVaultBarrierAt(probe, p.radius * 0.65);
        if (barrierH > rayVaultH) rayVaultH = barrierH;

        const hitObs = this.arena.obstacles.find(
          (obs) =>
            obs.jumpable &&
            !obs.trampolineOnly &&
            obs !== currentObs &&
            obs.surfaceHeight !== undefined &&
            ((this.arena.id !== 'playground' && this.arena.id !== 'treehouse') ||
              obs.surfaceHeight - p.z <= 68) &&
            onFootprint(probe, obs)
        );
        if (hitObs && hitObs.surfaceHeight !== undefined) {
          // Step comfortably past the rim (and cleanly clear of any armrests/backrests) inside the walkable surface
          const inset = Math.min(28, hitObs.w * 0.35, hitObs.h * 0.35);
          const rawX = probe.x + cx * 34;
          const rawY = probe.y + cy * 34;
          const landing = clampToFootprint({ x: rawX, y: rawY }, hitObs, inset);
          const zeroVel: Vec2 = { x: 0, y: 0 };
          for (let iter = 0; iter < 2; iter++) {
            for (const obs of this.arena.obstacles) {
              if (!obs.jumpable) {
                resolveCircleRectCollision(landing, zeroVel, p.radius + 2, obs);
              }
            }
          }
          const onHitObs = onFootprint(landing, hitObs, JUMP_SUPPORT_EDGE_PAD);
          if (onHitObs && !isSolidBlocked(landing)) {
            const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, landing, p.radius));
            return { pos: landing, z: hitObs.surfaceHeight, vaultHeight: vaultH };
          }
        }
      }
    }

    // 1b. Treehouse Park: smart seesaw Hammer End targeting!
    // ONLY from an elevated Tier-2 Slam Stump aiming toward the raised Hammer End -> lock cleanly onto the Hammer bullseye!
    // (Walking past or pressing Jump on flat ground never hops onto or triggers the seesaw.)
    if (this.arena.treehouse && this.seesaws.length > 0 && p.z >= TREEHOUSE.highSlamMinStartZ) {
      for (const s of this.seesaws) {
        const dxH = s.hammerPos.x - p.pos.x;
        const dyH = s.hammerPos.y - p.pos.y;
        const distH = Math.hypot(dxH, dyH);
        const angDiff = Math.abs(normalizeAngle(Math.atan2(dyH, dxH) - baseAng));
        if (distH >= 32 && distH <= 148 && angDiff <= 0.96) {
          return { pos: { x: s.hammerPos.x, y: s.hammerPos.y }, z: 0, vaultHeight: 0 };
        }
      }
    }

    // 2. If currently ON furniture and aiming off a nearby edge (or vaulting over a nearby sofa/armchair armrest).
    // Scans a forgiving fan so cats tucked near a backrest/armrest corner still leap smoothly over the armrest,
    // while aiming straight into a tall backrest remains strictly blocked on every ray.
    if (p.z > 2) {
      for (const angOff of [0, -0.35, 0.35, -0.65, 0.65]) {
        const cx = Math.cos(baseAng + angOff);
        const cy = Math.sin(baseAng + angOff);
        let rayVaultH = 0;
        for (let d = 20; d <= 124; d += step) {
          if (rayVaultH === 0 && d > 68) break;
          const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
          if (isHardBlocked(probe, p.radius * 0.52)) break;

          const barrierH = maxVaultBarrierAt(probe, p.radius);
          if (barrierH > 0) {
            if (barrierH > rayVaultH) rayVaultH = barrierH;
            // Still overlapping the armrest strip — keep scanning past it for clear floor on the other side
            continue;
          }

          const surfHere = getJumpableSurfaceAt(this.arena, probe, 2, p.z);
          if (surfHere === 0) {
            // Land comfortably past the furniture rim / armrest on the open floor so body & head never clip the edge
            const clearSteps = rayVaultH > 0 ? [32, 24, 16] : [38, 28];
            for (const extra of clearSteps) {
              const floorSpot: Vec2 = { x: probe.x + cx * extra, y: probe.y + cy * extra };
              const zeroVel: Vec2 = { x: 0, y: 0 };
              for (const obs of this.arena.obstacles) {
                if (!obs.jumpable) {
                  resolveCircleRectCollision(floorSpot, zeroVel, p.radius + 2, obs);
                }
              }
              if (
                !isSolidBlocked(floorSpot) &&
                getJumpableSurfaceAt(this.arena, floorSpot, p.radius, 12) === 0
              ) {
                const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, floorSpot, p.radius));
                return { pos: floorSpot, z: 0, vaultHeight: vaultH };
              }
            }
            if (!isSolidBlocked(probe) && getJumpableSurfaceAt(this.arena, probe, p.radius, 12) === 0) {
              const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, probe, p.radius));
              return { pos: probe, z: 0, vaultHeight: vaultH };
            }
          }
        }
      }
    }

    // 2b. Allow grounded cats to vault cleanly over a long Cat Tunnel midsection!
    if (p.z <= 2 && this.arena.tunnels && this.arena.tunnels.length > 0) {
      const cx = Math.cos(baseAng);
      const cy = Math.sin(baseAng);
      for (const tn of this.arena.tunnels) {
        let hitTubeDist = -1;
        for (let d = 20; d <= 72; d += 12) {
          const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
          for (let k = 1; k <= 11; k++) {
            const pt = evalTunnelPos(tn, k / 12);
            const tz = evalTunnelZ(tn, k / 12);
            if (tz < 30 && Math.hypot(probe.x - pt.x, probe.y - pt.y) <= tn.radius + 14) {
              hitTubeDist = d;
              break;
            }
          }
          if (hitTubeDist > 0) break;
        }
        if (hitTubeDist > 0) {
          const landDist = hitTubeDist + tn.radius * 2 + 34;
          const landing = { x: p.pos.x + cx * landDist, y: p.pos.y + cy * landDist };
          if (!isSolidBlocked(landing) && getJumpableSurfaceAt(this.arena, landing, p.radius) === 0) {
            return { pos: landing, z: 0, vaultHeight: tn.radius * 2.15 };
          }
        }
      }
    }

    // 3. No furniture to leap onto and no edge to hop down from: flat-ground jumps do nothing
    return null;
  }

  /**
   * Resolves landing on top of jumpable furniture (tables, sofas, beds) and
   * smooth gravity drop-off when walking or getting knocked off a furniture edge.
   */
  private resolvePlayerVerticalSupport(p: PlayerState, dt: number): void {
    // During an active Treehouse seesaw lever swing, updateTreehouseSeesaws drives p.z directly
    if (p.treehouse?.onSeesawSwing) return;

    // Find highest jumpable surface underneath the cat's center that the cat is above (or nearly above)
    let obsSupportZ = this.arena.waterpark && getDockForPos(this.arena, p.pos, 8) ? WATERPARK.dockHeight : 0;
    for (const obs of this.arena.obstacles) {
      if (!obs.jumpable || !obs.surfaceHeight) continue;
      if (onFootprint(p.pos, obs, JUMP_SUPPORT_EDGE_PAD)) {
        if (
          p.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN &&
          obs.surfaceHeight > obsSupportZ
        ) {
          obsSupportZ = obs.surfaceHeight;
        }
      }
    }

    // Treehouse Park: cats standing on the low grounded end of a seesaw plank ride cleanly ON TOP of the wood!
    const seesawZ =
      this.seesaws.length > 0 ? getSeesawSupportZ(this.seesaws, p.pos, p.z) : 0;
    const supportZ = Math.max(obsSupportZ, seesawZ);

    p.groundZ = supportZ;

    // During Coco's Bunny Kick pounce arc, updateBunnyKick drives p.z directly over furniture
    if (p.skillActive === 'bunny-kick' && p.bunnyKickPhase === 'pounce') return;

    if (p.jumpPhase === 'airborne') {
      // Land on supporting surface (floor or furniture top) while descending
      if (p.vz <= 0 && p.z <= supportZ) {
        const impactSpeed = Math.abs(p.vz);
        p.z = supportZ;
        p.vz = 0;
        p.jumpLaunchBoost.x = 0;
        p.jumpLaunchBoost.y = 0;
        p.jumpAirVel.x = 0;
        p.jumpAirVel.y = 0;
        p.jumpAirDuration = 0;
        p.jumpAirElapsed = 0;
        p.jumpAirGravity = 0;
        p.jumpVaultHeight = 0;
        p.jumpPhase = 'land';
        p.jumpLandTimer = JUMP_LAND_DURATION;
        if (impactSpeed > 70) {
          this.emit({ type: 'land', player: p, onFurniture: supportZ > 0, supportZ, burst: true });
        }
      }
    } else if (p.jumpPhase !== 'crouch') {
      // Grounded or finishing land: check if cat stepped/slid off a furniture edge!
      const smoothSeesawStep =
        this.seesaws.length > 0 &&
        obsSupportZ === 0 &&
        p.z - supportZ <= 30 &&
        (seesawZ > 0 ||
          (p.z <= 30 &&
            !this.arena.obstacles.some(
              (o) =>
                o.jumpable &&
                o.surfaceHeight !== undefined &&
                Math.abs(o.surfaceHeight - p.z) <= 6 &&
                onFootprint(p.pos, o, p.radius + 32)
            )));

      if (p.z > supportZ + 0.5 && !smoothSeesawStep) {
        p.jumpPhase = 'airborne';
        p.jumpAirDuration = 0;
        p.jumpAirElapsed = 0;
        p.jumpAirGravity = 0;
        p.jumpVaultHeight = 0;
        p.jumpTargetZ = 0;

        // Give a crisp, natural feline step-off hop away from the ledge rim so the cat clears
        // the sofa/table/armchair edge cleanly instead of dropping straight through the cushion!
        const edgeInset = Math.max(0, -JUMP_SUPPORT_EDGE_PAD);
        let outX = 0;
        let outY = 0;
        let bestDistSq = Infinity;
        for (const obs of this.arena.obstacles) {
          if (!obs.jumpable || !obs.surfaceHeight) continue;
          if (Math.abs(obs.surfaceHeight - p.z) > 6) continue;
          const edge = clampToFootprint(p.pos, obs, edgeInset);
          const dx = p.pos.x - edge.x;
          const dy = p.pos.y - edge.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1e-4 && dSq < bestDistSq && dSq <= (p.radius + 32) * (p.radius + 32)) {
            bestDistSq = dSq;
            const d = Math.sqrt(dSq);
            outX = dx / d;
            outY = dy / d;
          }
        }

        let airVx = p.selfVel.x * 0.75;
        let airVy = p.selfVel.y * 0.75;
        let hopVz = -this.config.jumpGravity * dt;

        if (outX !== 0 || outY !== 0) {
          // Verify the immediate step-off lane isn't blocked by a solid wall
          const probe = { x: p.pos.x + outX * 36, y: p.pos.y + outY * 36 };
          const wallBlocked = this.arena.obstacles.some(
            (obs) => !obs.jumpable && circleIntersectsRect(probe, p.radius * 0.85, obs)
          );
          if (!wallBlocked) {
            const minOutSpeed = 255;
            const curOut = (airVx + p.knockbackVel.x) * outX + (airVy + p.knockbackVel.y) * outY;
            if (curOut < minOutSpeed) {
              const boost = minOutSpeed - curOut;
              airVx += outX * boost;
              airVy += outY * boost;
            }
            // Small ~6px feline lip-clearance hop keeps paws above surfaceHeight until body clears the rim
            hopVz = 155;
          }
        }

        p.jumpAirVel = { x: airVx, y: airVy };
        p.vz = hopVz;
      } else {
        p.z = supportZ;
        p.vz = 0;
      }
    } else {
      // During brief pre-jump crouch, stay synced with current surface or start dropping if knocked off
      if (p.z > supportZ + 0.5) {
        p.jumpPhase = 'airborne';
        p.jumpCrouchTimer = 0;
        p.vz = 0;
      } else {
        p.z = supportZ;
      }
    }
  }

  /**
   * Advances a cat zipping through a plush playground tunnel along its quadratic Bezier curve.
   * On exit, pops the cat out the far mouth with a brief pounce speed boost.
   */
  private advancePlayerTunnel(p: PlayerState, dt: number): void {
    const ts = p.tunnelState;
    if (!ts) return;
    const tunnel = this.arena.tunnels?.find((t) => t.id === ts.tunnelId);
    if (!tunnel) {
      p.tunnelState = null;
      return;
    }

    ts.progress += dt / Math.max(0.15, ts.duration);
    const t = ts.fromEnd === 'a' ? Math.min(1, ts.progress) : Math.max(0, 1 - ts.progress);
    const pos = evalTunnelPos(tunnel, t);
    const curZ = evalTunnelZ(tunnel, t);
    const rawTan = evalTunnelTangent(tunnel, t);
    const dirX = ts.fromEnd === 'a' ? rawTan.x : -rawTan.x;
    const dirY = ts.fromEnd === 'a' ? rawTan.y : -rawTan.y;

    p.pos.x = pos.x;
    p.pos.y = pos.y;
    p.z = curZ;
    p.vz = 0;
    p.groundZ = curZ;
    p.vel.x = 0;
    p.vel.y = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.facingAngle = Math.atan2(dirY, dirX);
    p.isEating = false;
    this.stopHealing(p);

    if (ts.progress >= 1) {
      const exitMouth = ts.fromEnd === 'a' ? tunnel.b : tunnel.a;
      const exitZ = ts.fromEnd === 'a' ? (tunnel.bZ ?? 0) : (tunnel.aZ ?? 0);
      const exitPush = exitZ > 10 ? 28 : tunnel.radius * 0.72;
      p.pos.x = exitMouth.x + dirX * exitPush;
      p.pos.y = exitMouth.y + dirY * exitPush;
      // Keep an elevated loft exit neatly centered on its 2nd-tier deck so the cat sticks the landing!
      if (exitZ > 10) {
        const loft = this.arena.obstacles.find(
          (obs) =>
            obs.jumpable &&
            obs.surfaceHeight !== undefined &&
            Math.abs(obs.surfaceHeight - exitZ) <= 6 &&
            onFootprint(exitMouth, obs, 24)
        );
        if (loft) {
          const clamped = clampToFootprint(p.pos, loft, 22);
          p.pos.x = clamped.x;
          p.pos.y = clamped.y;
        }
      }
      const surfZ = getJumpableSurfaceAt(this.arena, p.pos, 6);
      p.z = Math.max(exitZ, surfZ);
      p.groundZ = surfZ;
      p.tunnelState = null;
      p.tunnelCooldown = 0.78;
      p.tunnelBoostTimer = 0.95;
      const exitSpeed = exitZ > 10 ? 130 : 250;
      p.selfVel.x = dirX * exitSpeed;
      p.selfVel.y = dirY * exitSpeed;
      p.vel.x = p.selfVel.x;
      p.vel.y = p.selfVel.y;
      this.emit({ type: 'tunnel-exit', pos: exitMouth, z: exitZ, player: p });
    }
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

  /**
   * Resolves Purr Playground's two signature terrains for an active player:
   * 1) Plush Cat Tunnels: soft side walls prevent sideways clipping; entering either mouth zips through.
   * 2) Bouncy Hammocks (Trampolines): stepping, jumping, or getting knocked onto a hammock launches
   *    the cat in a dramatic high arc (with smart assist onto nearby elevated cat tree perches!).
   */
  private resolvePlaygroundTerrains(p: PlayerState): void {
    if (p.hp <= 0 || p.tunnelState) return;

    // 1. Plush 3D Rising Cat Tunnels (Ground <-> 2nd-Tier Loft!)
    if (this.arena.tunnels && this.arena.tunnels.length > 0) {
      const canEnterTunnel =
        p.tunnelCooldown <= 0 &&
        p.jumpPhase !== 'airborne' &&
        !p.skillActive &&
        p.bunnyGrabbedBy === null &&
        !p.isEating &&
        !p.isHealing &&
        p.reviveTargetId === null;

      for (const tunnel of this.arena.tunnels) {
        const aZ = tunnel.aZ ?? 0;
        const bZ = tunnel.bZ ?? 0;
        if (canEnterTunnel) {
          const speed = Math.hypot(p.vel.x, p.vel.y);
          const moveX = speed > 18 ? p.vel.x / speed : Math.cos(p.facingAngle);
          const moveY = speed > 18 ? p.vel.y / speed : Math.sin(p.facingAngle);

          // Express cross-arena speed: zips all the way across in ~0.74s (Small) / ~0.85s (Large)!
          const transitDuration = this.arena.size === 'large' ? 0.85 : 0.74;

          // Check mouth A (matches mouth elevation aZ)
          const dA = Math.hypot(p.pos.x - tunnel.a.x, p.pos.y - tunnel.a.y);
          if (Math.abs(p.z - aZ) <= 22 && dA <= tunnel.radius + 16) {
            const tanA = evalTunnelTangent(tunnel, 0);
            if (moveX * tanA.x + moveY * tanA.y > 0.05) {
              p.tunnelState = { tunnelId: tunnel.id, fromEnd: 'a', progress: 0, duration: transitDuration };
              p.dashTimer = 0;
              p.springHoldTime = 0;
              p.springAim = null;
              this.clearAimState(p);
              this.emit({ type: 'tunnel-enter', pos: tunnel.a, z: aZ, player: p });
              return;
            }
          }

          // Check mouth B (matches mouth elevation bZ — e.g. elevated 2nd-tier loft!)
          const dB = Math.hypot(p.pos.x - tunnel.b.x, p.pos.y - tunnel.b.y);
          const reachB = bZ > 10 ? tunnel.radius + 24 : tunnel.radius + 16;
          if (Math.abs(p.z - bZ) <= 22 && dB <= reachB) {
            const tanB = evalTunnelTangent(tunnel, 1);
            if (moveX * -tanB.x + moveY * -tanB.y > 0.05) {
              p.tunnelState = { tunnelId: tunnel.id, fromEnd: 'b', progress: 0, duration: transitDuration };
              p.dashTimer = 0;
              p.springHoldTime = 0;
              p.springAim = null;
              this.clearAimState(p);
              this.emit({ type: 'tunnel-enter', pos: tunnel.b, z: bZ, player: p });
              return;
            }
          }
        }

        // Height-aware soft side push along the rising curved midsection:
        // grounded cats can walk right UNDER the high elevated portion where tz >= 36!
        const minDist = p.radius + tunnel.radius * 0.76;
        for (let k = 1; k <= 13; k++) {
          const t = 0.08 + (k / 14) * 0.84;
          const tz = evalTunnelZ(tunnel, t);
          if (p.z >= tz + 34 || p.z + 32 <= tz) continue;
          const pt = evalTunnelPos(tunnel, t);
          const dx = p.pos.x - pt.x;
          const dy = p.pos.y - pt.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1e-5 && dSq < minDist * minDist) {
            const d = Math.sqrt(dSq);
            const nx = dx / d;
            const ny = dy / d;
            const push = minDist - d;
            p.pos.x += nx * push;
            p.pos.y += ny * push;
            const vn = p.vel.x * nx + p.vel.y * ny;
            if (vn < 0) {
              p.vel.x -= vn * nx;
              p.vel.y -= vn * ny;
            }
          }
        }
      }
    }

    // 2. Bouncy Hammocks (Cat Trampolines)
    if (
      this.arena.trampolines &&
      this.arena.trampolines.length > 0 &&
      p.trampolineCooldown <= 0 &&
      !p.skillActive &&
      p.bunnyGrabbedBy === null
    ) {
      for (const tr of this.arena.trampolines) {
        const dist = Math.hypot(p.pos.x - tr.pos.x, p.pos.y - tr.pos.y);
        if (dist <= tr.radius * 0.88 && p.z <= tr.surfaceHeight + 16 && p.vz <= 40) {
          // Determine bounce heading: knockback > movement > facing
          const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
          const selfSpeed = Math.hypot(p.selfVel.x, p.selfVel.y);
          let dirX = Math.cos(p.facingAngle);
          let dirY = Math.sin(p.facingAngle);
          if (kbSpeed > 85) {
            dirX = p.knockbackVel.x / kbSpeed;
            dirY = p.knockbackVel.y / kbSpeed;
          } else if (selfSpeed > 30) {
            dirX = p.selfVel.x / selfSpeed;
            dirY = p.selfVel.y / selfSpeed;
          }

          const g = Math.max(1000, this.config.jumpGravity);
          const startZ = Math.max(p.z, tr.surfaceHeight + 2);
          let launchVz = tr.launchVz;
          let airVx = dirX * (kbSpeed > 85 ? Math.max(tr.launchSpeed, kbSpeed * 1.1) : tr.launchSpeed);
          let airVy = dirY * (kbSpeed > 85 ? Math.max(tr.launchSpeed, kbSpeed * 1.1) : tr.launchSpeed);
          let targetZ = 0;
          let airDuration = (launchVz + Math.sqrt(launchVz * launchVz + 2 * g * startZ)) / g;

          // Smart perch assist: strongly favors Trampoline-Only Sky Sniper Perches (h=136)
          // and elevated castles/trees along the bounce cone!
          if (kbSpeed <= 85) {
            const baseAng = Math.atan2(dirY, dirX);
            let bestLanding: { pos: Vec2; z: number; priority: number } | null = null;
            for (const angOff of [0, -0.22, 0.22, -0.42, 0.42, -0.58, 0.58]) {
              const cx = Math.cos(baseAng + angOff);
              const cy = Math.sin(baseAng + angOff);
              for (let d = 90; d <= 440; d += 18) {
                const probe = { x: tr.pos.x + cx * d, y: tr.pos.y + cy * d };
                const hitObs = this.arena.obstacles.find(
                  (obs) =>
                    obs.jumpable &&
                    obs.surfaceHeight !== undefined &&
                    obs.surfaceHeight >= 30 &&
                    onFootprint(probe, obs)
                );
                if (hitObs && hitObs.surfaceHeight !== undefined) {
                  const inset = Math.min(26, hitObs.w * 0.34, hitObs.h * 0.34);
                  const landing = clampToFootprint(
                    { x: probe.x + cx * 24, y: probe.y + cy * 24 },
                    hitObs,
                    inset
                  );
                  const prio = (hitObs.trampolineOnly ? 300 : hitObs.surfaceHeight) - Math.abs(angOff) * 80;
                  if (!bestLanding || prio > bestLanding.priority) {
                    bestLanding = { pos: landing, z: hitObs.surfaceHeight, priority: prio };
                  }
                  break;
                }
              }
            }
            if (bestLanding) {
              const apex = Math.max(startZ, bestLanding.z) + 86;
              launchVz = Math.sqrt(2 * g * (apex - startZ));
              const tUp = launchVz / g;
              const tDown = Math.sqrt(2 * Math.max(4, apex - bestLanding.z) / g);
              airDuration = Math.max(0.28, tUp + tDown);
              airVx = (bestLanding.pos.x - p.pos.x) / airDuration;
              airVy = (bestLanding.pos.y - p.pos.y) / airDuration;
              targetZ = bestLanding.z;
            }
          }

          p.z = startZ;
          p.vz = launchVz;
          p.jumpPhase = 'airborne';
          p.jumpCrouchTimer = 0;
          p.jumpLandTimer = 0;
          p.jumpAirGravity = g;
          p.jumpAirDuration = airDuration;
          p.jumpAirElapsed = 0;
          p.jumpTargetZ = targetZ;
          p.jumpVaultHeight = 0;
          p.jumpAirVel = { x: airVx, y: airVy };
          p.selfVel.x = airVx;
          p.selfVel.y = airVy;
          p.vel.x = airVx;
          p.vel.y = airVy;
          p.dashTimer = 0;
          p.isEating = false;
          this.stopHealing(p);
          p.trampolineCooldown = 0.4;
          p.facingAngle = Math.atan2(airVy, airVx);

          this.emit({
            type: 'trampoline-bounce',
            trampolineId: tr.id,
            pos: tr.pos,
            surfaceHeight: tr.surfaceHeight,
            player: p,
          });
          break;
        }
      }
    }
  }

  /** Expires a carried Healing Pack once its lifetime runs out before all HP is used. */
  private tickHealPackExpiry(p: PlayerState, dt: number): void {
    if (p.healPackRemaining <= 0.01) {
      p.healPackTimer = 0;
      p.healPackDuration = 0;
      return;
    }
    if (p.healPackTimer <= 0) return;
    p.healPackTimer = Math.max(0, p.healPackTimer - dt);
    if (p.healPackTimer <= 0) {
      p.healPackRemaining = 0;
      p.healPackDuration = 0;
      if (p.isHealing) {
        this.stopHealing(p, true);
      }
      this.emit({ type: 'heal-pack-expired', player: p });
    }
  }

  /** Step up to (or back off to) a comfortable licking distance from the cat being licked. */
  private settleToLick(p: PlayerState, licked: PlayerState, want: number, dt: number): void {
    const dx = licked.pos.x - p.pos.x;
    const dy = licked.pos.y - p.pos.y;
    const d = Math.hypot(dx, dy);
    const off = d - want;
    if (Math.abs(off) <= 3) return;
    const ux = d > 0.5 ? dx / d : Math.cos(p.facingAngle);
    const uy = d > 0.5 ? dy / d : Math.sin(p.facingAngle);
    const step = Math.sign(off) * Math.min(Math.abs(off), Math.min(115, 30 + Math.abs(off) * 9) * dt);
    const to = { x: p.pos.x + ux * step, y: p.pos.y + uy * step };
    if (outsideArena(this.arena, to) || this.collidesWithSolidObstacle(to, p.radius, p.z)) return;
    p.pos.x = to.x;
    p.pos.y = to.y;
  }

  /** Cleanly stops self-grooming or teammate-licking without wasting remaining pack charge. */
  private stopHealing(p: PlayerState, resetHold = false): void {
    p.isHealing = false;
    p.healTargetId = null;
    if (resetHold) p.pawHoldTimer = 0;
  }

  /** Checks whether `ally` is a valid living, injured teammate within grooming reach & LOS. */
  private isValidHealTeammate(
    healer: PlayerState,
    ally: PlayerState,
    maxRange: number,
    checkCone: boolean
  ): boolean {
    if (ally.id === healer.id || this.areEnemies(healer, ally)) return false;
    if (ally.hp <= 0 || ally.hp >= ally.maxHp - 0.01) return false;
    if (ally.tunnelState || ally.bunnyGrabbedBy !== null) return false;
    if (Math.abs(ally.z - healer.z) > ALLY_GROOM_MAX_Z_DIFF) return false;
    const dx = ally.pos.x - healer.pos.x;
    const dy = ally.pos.y - healer.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > maxRange) return false;
    if (checkCone && d > 8) {
      const ang = Math.atan2(dy, dx);
      if (Math.abs(normalizeAngle(ang - healer.facingAngle)) > ALLY_GROOM_HALF_ANGLE) {
        return false;
      }
    }
    if (
      this.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(healer.pos, ally.pos, obs)
      )
    ) {
      return false;
    }
    return true;
  }

  /** Finds the closest injured teammate in front of `healer` within ALLY_GROOM_RANGE & facing cone. */
  private findHealTeammateTarget(healer: PlayerState): PlayerState | null {
    let best: PlayerState | null = null;
    let bestDistSq = Infinity;
    for (const ally of this.players) {
      if (!this.isValidHealTeammate(healer, ally, ALLY_GROOM_RANGE, true)) continue;
      const dx = ally.pos.x - healer.pos.x;
      const dy = ally.pos.y - healer.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = ally;
      }
    }
    return best;
  }

  /**
   * Returns true when a stationary player holding Paw with an active Healing Pack should go
   * straight into grooming instead of triggering an empty-air melee whiff & 0.5s freeze.
   * Any enemy, clone, sealed treat, box, prop, or sprinkler nearby still triggers instant melee.
   */
  private shouldDeferMeleeForHealPack(p: PlayerState, frame: PlayerControlFrame): boolean {
    if (!frame.meleeHeld || p.healPackRemaining <= 0.01) return false;
    if (p.kitchenItem || p.skillActive || p.dashTimer > 0 || p.hurtFlashTimer > 0.04) return false;
    const grounded =
      p.jumpPhase !== 'crouch' &&
      p.jumpPhase !== 'airborne' &&
      Math.abs(p.z - p.groundZ) <= 6;
    if (!grounded) return false;
    const wantsMoveOrAction =
      Boolean(frame.directMoveVector) ||
      frame.moveTaps > 0 ||
      (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
      (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12) ||
      Boolean(frame.jumpPressed) ||
      Boolean(frame.dashPressed) ||
      Boolean(frame.dartPressed);
    if (wantsMoveOrAction) return false;

    const needsSelfHeal = p.hp < p.maxHp - 0.01;
    if (!needsSelfHeal && !this.findHealTeammateTarget(p)) return false;

    const reach = this.meleeRangeOf(p) + 45;
    for (const opp of this.players) {
      if (opp === p || opp.hp <= 0 || !this.areEnemies(p, opp)) continue;
      if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) - opp.radius <= reach) {
        return false;
      }
    }
    for (const clone of this.shadowClones) {
      if (!clone.alive || !this.areEnemyIds(p.id, clone.ownerId)) continue;
      if (
        Math.hypot(clone.state.pos.x - p.pos.x, clone.state.pos.y - p.pos.y) -
          clone.state.radius <=
        reach
      ) {
        return false;
      }
    }
    for (const treat of this.treats) {
      if (treat.opened) continue;
      if (Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y) - treat.radius <= reach) {
        return false;
      }
    }
    for (const box of this.boxes) {
      if (Math.abs(p.z - (box.z ?? 0)) > 48) continue;
      if (Math.hypot(box.pos.x - p.pos.x, box.pos.y - p.pos.y) - box.radius <= reach) {
        return false;
      }
    }
    for (const prop of this.pushableProps) {
      if (prop.state !== 'on-surface' || !this.isCatOnPropSurface(p, prop)) continue;
      if (Math.hypot(prop.pos.x - p.pos.x, prop.pos.y - p.pos.y) - prop.radius <= reach) {
        return false;
      }
    }
    if (this.sprinklers.length > 0 && p.z < 48) {
      for (const sp of this.sprinklers) {
        if (
          Math.hypot(sp.pos.x - p.pos.x, sp.pos.y - p.pos.y) - BACKYARD.sprinkler.turretRadius <=
          reach
        ) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Resolves Healing Pack grooming & gradual HP recovery (15 HP/s by default).
   * - Holding Paw (with no food in reach) while grounded with pack charge starts grooming:
   *   if an injured teammate is within range in front of the cat, licks the teammate;
   *   otherwise sits and grooms itself.
   * - Releasing Paw, moving, jumping, dashing, attacking, taking damage, target leaving reach,
   *   reaching max HP, or exhausting the pack stops grooming cleanly without wasting charge.
   */
  private resolvePlayerHealing(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): boolean {
    const grounded =
      p.jumpPhase !== 'crouch' &&
      p.jumpPhase !== 'airborne' &&
      Math.abs(p.z - p.groundZ) <= 6;

    const wantsMoveOrAction =
      Boolean(frame.directMoveVector) ||
      frame.moveTaps > 0 ||
      (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
      (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12) ||
      Boolean(frame.jumpPressed) ||
      Boolean(frame.dashPressed) ||
      p.dashTimer > 0 ||
      frame.meleePressed ||
      frame.dartPressed;

    if (p.isHealing) {
      // Releasing Paw, taking damage, leaving the ground, or performing any movement/action cancels grooming
      if (
        !frame.meleeHeld ||
        p.hp <= 0 ||
        !grounded ||
        p.hurtFlashTimer > 0.04 ||
        wantsMoveOrAction ||
        p.healPackRemaining <= 0.01
      ) {
        this.stopHealing(p, true);
        return false;
      }
      if (p.healTargetId !== null) {
        const ally = this.players[p.healTargetId];
        if (!ally || !this.isValidHealTeammate(p, ally, ALLY_GROOM_BREAK_RANGE, false)) {
          this.stopHealing(p, true);
          return false;
        }
      }
    } else {
      // Holding Paw with nothing to eat: groom only if there's a Healing Pack (silently ignored otherwise)
      if (!frame.meleeHeld || p.pawHoldTimer < PAW_GROOM_HOLD_TIME) return false;
      if (p.hp <= 0 || !grounded || p.dashTimer > 0 || p.hurtFlashTimer > 0.04 || wantsMoveOrAction) {
        return false;
      }
      if (p.healPackRemaining <= 0.01) return false;

      // Prioritize an injured teammate in front within grooming range & cone (even if healer is full HP!)
      const allyTarget = this.findHealTeammateTarget(p);
      if (!allyTarget && p.hp >= p.maxHp - 0.01) {
        p.hp = p.maxHp;
        if (p.healNoticeCooldown <= 0) {
          p.healNoticeCooldown = 1.25;
          this.emit({ type: 'heal-full-notice', player: p });
        }
        return false;
      }

      // Begin grooming (teammate or self)! Cancel any treat eating cleanly.
      p.isHealing = true;
      p.healTargetId = allyTarget ? allyTarget.id : null;
      p.isEating = false;
      p.eatingTreatId = null;
      p.eatingFeeder = false;
      p.eatHoldGraceTimer = 0;
      p.healPhase = 0;
      p.healGroomSide = p.healGroomSide === 1 ? -1 : 1;
      p.healSoundTimer = 0.06;
      p.healParticleTimer = 0.04;
    }

    const target = p.healTargetId !== null ? this.players[p.healTargetId] : p;
    if (!target) {
      this.stopHealing(p, true);
      return false;
    }

    // Keep facing the teammate smoothly while licking them
    if (target !== p) {
      const dx = target.pos.x - p.pos.x;
      const dy = target.pos.y - p.pos.y;
      if (Math.hypot(dx, dy) > 1) {
        const targetAngle = Math.atan2(dy, dx);
        const diff = normalizeAngle(targetAngle - p.facingAngle);
        p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * 16));
        // Sidle up to a teammate who is holding still; don't get dragged along by one on the move
        if (Math.hypot(target.vel.x, target.vel.y) < 40) {
          const end = Math.abs(Math.cos(targetAngle - target.facingAngle));
          this.settleToLick(p, target, ALLY_LICK_DIST + ALLY_LICK_END_EXTRA * end, dt);
        }
      }
    }

    // Active grooming HP restoration (default 15 HP/s, 1:1 from healer's healPackRemaining)
    const healRate = Math.max(1, this.config.tomeHealRate);
    const roomLeft = Math.max(0, target.maxHp - target.hp);
    const healed = Math.min(healRate * dt, roomLeft, p.healPackRemaining);
    target.hp = Math.min(target.maxHp, target.hp + healed);
    p.healPackRemaining = Math.max(0, p.healPackRemaining - healed);

    // Smooth grooming cadence (~2.8 beats/sec)
    p.healPhase += dt * 2.8;

    // Gentle rhythmic grooming lick + soothing purr chime & healing sparkles
    let healSound = false;
    if (p.healSoundTimer <= 0) {
      p.healSoundTimer = 0.36;
      healSound = true;
    }
    let healParticle = false;
    if (p.healParticleTimer <= 0) {
      p.healParticleTimer = 0.15;
      healParticle = true;
    }
    if (healSound || healParticle) {
      this.emit({ type: 'heal-lick', healer: p, target, sound: healSound, particle: healParticle });
    }

    // Auto-stop without wasting remaining charge when target HP hits max or pack runs out
    if (p.healPackRemaining <= 0.01) {
      p.healPackRemaining = 0;
      p.healPackTimer = 0;
      p.healPackDuration = 0;
      this.stopHealing(p, true);
      this.emit({ type: 'heal-finish', healer: p, target, reason: 'pack-used' });
    } else if (target.hp >= target.maxHp - 0.01) {
      target.hp = target.maxHp;
      this.stopHealing(p, true);
      this.emit({ type: 'heal-finish', healer: p, target, reason: 'full-hp' });
    }

    return p.isHealing;
  }

  /** Clears revive-target bookkeeping on a downed cat without firing an interrupt event. */
  private clearReviveOnDowned(ally: PlayerState): void {
    if (ally.revivedById !== null) {
      const reviver = this.players[ally.revivedById];
      if (reviver && reviver.reviveTargetId === ally.id) {
        reviver.reviveTargetId = null;
        reviver.reviveGraceTimer = 0;
      }
    }
    ally.revivedById = null;
    ally.reviveProgress = 0;
  }

  /**
   * Stops an active teammate revive.
   * When `attacked` is true (enemy hit/bump/pee/grab/hook), resets progress to 0, plays
   * interrupt audio + shattered-aura flash, and enforces a short lockout before re-engaging.
   */
  private interruptRevive(reviver: PlayerState, attacked: boolean): void {
    if (reviver.reviveTargetId === null) return;
    const ally = this.players[reviver.reviveTargetId];
    const hadProgress = Boolean(ally && ally.reviveProgress > 0.01);
    if (ally) {
      if (ally.revivedById === reviver.id) {
        // Another teammate licking the same cat takes over the revive
        const helper = this.players.find((o) => o.id !== reviver.id && o.hp > 0 && o.reviveTargetId === ally.id);
        ally.revivedById = helper ? helper.id : null;
      }
      if (attacked && hadProgress) {
        ally.reviveInterruptFlashTimer = 0.65;
        ally.reviveInterruptCount += 1;
      }
    }
    reviver.reviveTargetId = null;
    reviver.reviveGraceTimer = 0;
    reviver.reviveCooldownTimer = Math.max(
      reviver.reviveCooldownTimer,
      attacked ? REVIVE_INTERRUPT_COOLDOWN : REVIVE_CANCEL_COOLDOWN
    );
    if (attacked && hadProgress) {
      reviver.reviveInterruptCount += 1;
      const fxPos = ally ? ally.pos : reviver.pos;
      const fxZ = ally ? ally.z : reviver.z;
      this.emit({ type: 'revive-interrupt', pos: fxPos, z: fxZ, reviver });
    }
  }

  /** Checks whether `ally` is a downed teammate that `reviver` can lick to revive. */
  private isValidReviveTarget(
    reviver: PlayerState,
    ally: PlayerState,
    maxRange: number
  ): boolean {
    if (!this.isTeamMode() || this.winnerId !== null) return false;
    if (ally.id === reviver.id || this.areEnemies(reviver, ally)) return false;
    if (ally.hp > 0) return false;
    if (ally.waterpark?.fellInWater) return false;
    if (Math.abs(ally.z - reviver.z) > REVIVE_MAX_Z_DIFF) return false;
    const d = Math.hypot(ally.pos.x - reviver.pos.x, ally.pos.y - reviver.pos.y);
    if (d > maxRange) return false;
    if (
      this.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(reviver.pos, ally.pos, obs)
      )
    ) {
      return false;
    }
    return true;
  }

  /** Living teammate currently leading the revive of `ally`, if any. */
  private leadReviverOf(ally: PlayerState): PlayerState | null {
    const lead = ally.revivedById !== null ? this.players[ally.revivedById] : null;
    return lead && lead.hp > 0 && lead.reviveTargetId === ally.id ? lead : null;
  }

  /** Revive progress left on a downed cat nobody is licking drains away instead of resetting. */
  private abandonedReviveProgress(progress: number, dt: number): number {
    return this.winnerId === null ? Math.max(0, progress - dt / REVIVE_DECAY_SECONDS) : 0;
  }

  /** Finds the closest revivable downed teammate within `REVIVE_TRIGGER_RANGE`. */
  private findReviveTarget(reviver: PlayerState): PlayerState | null {
    if (!this.isTeamMode() || this.winnerId !== null) return null;
    let best: PlayerState | null = null;
    let bestDistSq = Infinity;
    for (const ally of this.players) {
      if (!this.isValidReviveTarget(reviver, ally, REVIVE_TRIGGER_RANGE)) continue;
      const dx = ally.pos.x - reviver.pos.x;
      const dy = ally.pos.y - reviver.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = ally;
      }
    }
    return best;
  }

  /** Solo revive channel duration (s) for 2v2 (team size <= 2) or 3v3+ (team size >= 3). */
  public reviveDurationFor(ally: PlayerState): number {
    if (ally.team === null) return REVIVE_DURATION_2V2;
    let teamSize = 0;
    for (const m of this.players) {
      if (m.team === ally.team) teamSize++;
    }
    return teamSize <= 2 ? REVIVE_DURATION_2V2 : REVIVE_DURATION_LARGE;
  }

  /** Finishes a revive: restores downed teammate at 50% HP & 50% Energy! */
  private completeTeammateRevive(reviver: PlayerState, ally: PlayerState): void {
    ally.hp = ally.maxHp * REVIVE_RESTORE_FRAC;
    ally.energy = ally.maxEnergy * REVIVE_RESTORE_FRAC;
    this.koAnnounced[ally.id] = false;

    if (ally.bath) ally.bath = bathState();
    if (ally.backyard) ally.backyard = backyardWetState();
    if (ally.snowBackyard) ally.snowBackyard = snowBackyardState();
    if (ally.waterpark) {
      ally.waterpark.killedBy = undefined;
    }

    ally.revivedById = null;
    ally.reviveProgress = 0;
    ally.reviveCompleteFlashTimer = 1.45;
    ally.reviveCompleteCount += 1;
    ally.invulnTimer = Math.max(ally.invulnTimer, 0.75);
    ally.hurtFlashTimer = 0;
    ally.hitstunTimer = 0;
    ally.knockbackLockTimer = 0;
    ally.meleePhase = 'idle';
    ally.meleePhaseTimer = 0;
    ally.jumpPhase = 'grounded';
    ally.vz = 0;
    ally.z = ally.groundZ;
    ally.vel.x = 0;
    ally.vel.y = 0;
    ally.selfVel.x = 0;
    ally.selfVel.y = 0;
    ally.knockbackVel.x = 0;
    ally.knockbackVel.y = 0;
    ally.reversedTimer = 0;
    ally.hairballSlowTimer = 0;
    ally.peeSoakTimer = 0;
    ally.laserDazeTimer = 0;
    ally.laserHookedBy = null;
    ally.bunnyGrabbedBy = null;

    for (const helper of this.players) {
      if (helper.id !== reviver.id && helper.reviveTargetId !== ally.id) continue;
      helper.reviveTargetId = null;
      helper.reviveGraceTimer = 0;
      helper.reviveSoundTimer = 0;
      helper.reviveParticleTimer = 0;
    }

    this.emit({ type: 'revive-complete', ally });
  }

  /**
   * Resolves automatic teammate revival:
   * - Walking near a downed teammate automatically triggers affectionate licking (no button hold needed).
   * - Continuous licking (6s in 2v2, 8s in 3v3+) revives the teammate with 50% HP and 50% Energy.
   * - Any attack on the reviving cat immediately interrupts the revive and resets progress.
   * - Deliberately moving away or pressing an action button (Jump/Dash/Attack) lets the player abort freely.
   */
  private resolvePlayerRevive(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): boolean {
    if (!this.isTeamMode() || this.winnerId !== null) {
      if (p.reviveTargetId !== null) this.interruptRevive(p, false);
      return false;
    }

    const grounded =
      p.jumpPhase !== 'crouch' &&
      p.jumpPhase !== 'airborne' &&
      Math.abs(p.z - p.groundZ) <= 6;

    const wantsAction =
      Boolean(frame.jumpPressed) ||
      Boolean(frame.dashPressed) ||
      p.dashTimer > 0 ||
      frame.meleePressed ||
      frame.dartPressed ||
      p.meleePhase !== 'idle' ||
      p.springHoldTime > 0 ||
      p.kitchenItem?.state === 'windup';

    const moveVec = frame.directMoveVector ?? null;
    const hasMoveInput =
      Boolean(moveVec) ||
      frame.moveTaps > 0 ||
      (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
      (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12);

    if (p.reviveTargetId !== null) {
      const ally = this.players[p.reviveTargetId];
      // Taking any damage / hitstun interrupts the revive!
      if (p.hp <= 0 || p.hurtFlashTimer > 0.04 || p.hitstunTimer > 0) {
        this.interruptRevive(p, true);
        return false;
      }
      if (
        !grounded ||
        wantsAction ||
        !ally ||
        !this.isValidReviveTarget(p, ally, REVIVE_BREAK_RANGE)
      ) {
        this.interruptRevive(p, false);
        return false;
      }

      // Allow deliberate movement away from the teammate after the brief entry grace
      if (p.reviveGraceTimer <= 0 && hasMoveInput) {
        let pushingTowardAlly = false;
        if (moveVec && frame.moveTaps === 0) {
          const dx = ally.pos.x - p.pos.x;
          const dy = ally.pos.y - p.pos.y;
          const d = Math.hypot(dx, dy);
          if (d > 1) {
            const dot = (moveVec.x * dx + moveVec.y * dy) / d;
            pushingTowardAlly = dot > 0.35;
          } else {
            pushingTowardAlly = true;
          }
        }
        if (!pushingTowardAlly) {
          this.interruptRevive(p, false);
          return false;
        }
      }
    } else {
      if (
        p.hp <= 0 ||
        !grounded ||
        wantsAction ||
        p.reviveCooldownTimer > 0 ||
        p.hurtFlashTimer > 0.04 ||
        p.hitstunTimer > 0 ||
        p.waterpark?.kayakId !== null && p.waterpark !== undefined
      ) {
        return false;
      }

      const ally = this.findReviveTarget(p);
      if (!ally) return false;

      const dx = ally.pos.x - p.pos.x;
      const dy = ally.pos.y - p.pos.y;
      const d = Math.hypot(dx, dy);

      // Auto-trigger when stopped near the downed teammate, OR walking right up toward them (<= 62px)
      let shouldEngage = !hasMoveInput;
      if (!shouldEngage && moveVec && d <= 62) {
        const dot = d > 1 ? (moveVec.x * dx + moveVec.y * dy) / d : 1;
        shouldEngage = dot > 0.2;
      }
      if (!shouldEngage) return false;

      // Begin automatic teammate revival!
      p.reviveTargetId = ally.id;
      if (!this.leadReviverOf(ally)) ally.revivedById = p.id;
      ally.reviveProgress = Math.max(0, ally.reviveProgress);
      p.reviveGraceTimer = REVIVE_ENTRY_GRACE;
      p.revivePhase = 0;
      p.reviveSoundTimer = 0.24;
      p.reviveParticleTimer = 0.05;
      p.isEating = false;
      p.eatingTreatId = null;
      p.eatingFeeder = false;
      p.eatingCan = false;
      this.stopHealing(p);
      this.emit({ type: 'revive-start', allyPos: ally.pos, reviver: p });
    }

    const ally = p.reviveTargetId !== null ? this.players[p.reviveTargetId] : null;
    if (!ally) {
      this.interruptRevive(p, false);
      return false;
    }

    // Smoothly turn toward the sleeping teammate and settle at a cozy side-by-side licking distance
    const dx = ally.pos.x - p.pos.x;
    const dy = ally.pos.y - p.pos.y;
    const distToAlly = Math.hypot(dx, dy);
    if (distToAlly > 1) {
      const targetAngle = Math.atan2(dy, dx);
      const diff = normalizeAngle(targetAngle - p.facingAngle);
      p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * 16));
    }
    this.settleToLick(p, ally, SLEEPER_LICK_DIST, dt);

    // Advance revive progress & cozy licking cadence (~2.7 licks/sec); helpers add REVIVE_HELPER_RATE each
    const lead = this.leadReviverOf(ally);
    if (!lead) ally.revivedById = p.id;
    const rate = lead && lead.id !== p.id ? REVIVE_HELPER_RATE : 1;
    ally.reviveProgress = Math.min(1, ally.reviveProgress + (dt / this.reviveDurationFor(ally)) * rate);
    p.revivePhase += dt * 2.7;

    // Rhythmic soothing lick + ascending harmonic chime & life sparkles
    let revSound = false;
    if (p.reviveSoundTimer <= 0) {
      // Gently accelerates slightly from 0.52s -> 0.36s as revival nears completion!
      p.reviveSoundTimer = 0.52 - ally.reviveProgress * 0.16;
      revSound = true;
    }
    let revParticle = false;
    if (p.reviveParticleTimer <= 0) {
      p.reviveParticleTimer = 0.14 - ally.reviveProgress * 0.05;
      revParticle = true;
    }
    if (revSound || revParticle) {
      this.emit({
        type: 'revive-tick',
        reviver: p,
        ally,
        progress: ally.reviveProgress,
        sound: revSound,
        particle: revParticle,
      });
    }

    if (ally.reviveProgress >= 1) {
      this.completeTeammateRevive(p, ally);
      return false;
    }

    return true;
  }

  /** Well-Fed cats (Energy at or above WELL_FED_FRAC) run faster. */
  private isWellFed(p: PlayerState): boolean {
    return p.energy >= p.maxEnergy * WELL_FED_FRAC;
  }

  /** Restores Energy from food, which also charges the skill meter; topping up past Well-Fed shows a notice. */
  private eatEnergy(p: PlayerState, amount: number): void {
    const wasFed = this.isWellFed(p);
    const before = p.energy;
    p.energy = Math.min(p.maxEnergy, p.energy + amount);
    this.addSkillMeter(p, (p.energy - before) * FOOD_SKILL_PER_ENERGY);
    if (wasFed || !this.isWellFed(p)) return;
    this.emit({ type: 'well-fed', player: p });
  }

  /**
   * Resolves continuous-melee eating of an opened cat treat stick or kibble from the automatic feeder bowl.
   * Returns target eating geometry for player alignment/facing, or null if not eating.
   */
  private resolvePlayerEating(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): { targetPos: Vec2; idealDist: number; kind: 'treat' | 'feeder' | 'can' } | null {
    const stopEating = (): null => {
      p.isEating = false;
      p.eatingTreatId = null;
      p.eatingFeeder = false;
      p.eatingCan = false;
      return null;
    };

    if (
      p.hp <= 0 ||
      p.jumpPhase === 'crouch' ||
      p.jumpPhase === 'airborne' ||
      frame.jumpPressed ||
      p.dashTimer > 0 ||
      frame.dashPressed ||
      frame.dartPressed ||
      frame.dartHeld ||
      p.hurtFlashTimer > 0.04
    ) {
      p.eatHoldGraceTimer = 0;
      return stopEating();
    }

    const meleeInputActive = Boolean(frame.meleeHeld || frame.meleePressed);
    if (!meleeInputActive && !(p.isEating && p.eatHoldGraceTimer > 0)) {
      return stopEating();
    }

    // 0. Eat a popped-open Cat Can lying on the floor or elevated surface (shared by ALL cats!).
    // Held Cat Cans can NEVER be eaten solo in-hand — pressing Paw drops & opens them into 'opened' first.
    const openCan = nearestOpenedCan(this.arena, this.kitchenItems, p);
    if (openCan) {
      const toCanX = openCan.pos.x - p.pos.x;
      const toCanY = openCan.pos.y - p.pos.y;
      const toCanDist = Math.hypot(toCanX, toCanY) || 1;
      const steerAway =
        frame.directMoveVector &&
        (frame.directMoveVector.x * toCanX + frame.directMoveVector.y * toCanY) / toCanDist < 0.25;
      const totalEnergy = CAN_EAT_ENERGY;
      const totalHp = CAN_MAX_HP_HEAL;
      const needsEnergy = p.energy < p.maxEnergy - 0.1;
      const needsHp = totalHp > 0 && p.hp < p.maxHp - 0.1;
      const needsFood = needsEnergy || needsHp;
      if (!steerAway && needsFood) {
        if (meleeInputActive) p.eatHoldGraceTimer = 0.2;
        p.isEating = true;
        p.eatingCan = true;
        p.eatingTreatId = null;
        p.eatingFeeder = false;
        p.eatPhase += dt * 4.4;

        const energyRoomFrac = needsEnergy ? Math.max(0, p.maxEnergy - p.energy) / Math.max(1, totalEnergy) : 0;
        const hpRoomFrac = needsHp ? Math.max(0, p.maxHp - p.hp) / Math.max(1, totalHp) : 0;
        const roomFrac = Math.max(energyRoomFrac, hpRoomFrac);
        const frac = Math.min(openCan.foodAmount, dt / CAN_EAT_DURATION, roomFrac);
        openCan.foodAmount = Math.max(0, openCan.foodAmount - frac);
        openCan.age = Math.max(0, openCan.age - dt * 0.6); // stays fresh while being eaten
        if (needsEnergy) {
          this.eatEnergy(p, frac * totalEnergy);
        }
        if (needsHp) {
          p.hp = Math.min(p.maxHp, p.hp + frac * totalHp);
        }

        let canSound = false;
        if (p.eatLickSoundTimer <= 0) {
          p.eatLickSoundTimer = 0.24;
          canSound = true;
        }
        let canParticle = false;
        if (p.eatLickParticleTimer <= 0) {
          p.eatLickParticleTimer = 0.18;
          canParticle = true;
        }
        if (canSound || canParticle) {
          this.emit({
            type: 'can-eat-tick',
            pos: openCan.pos,
            z: openCan.z,
            player: p,
            needsHp,
            sound: canSound,
            particle: canParticle,
          });
        }
        if (openCan.foodAmount <= 0.01) {
          openCan.foodAmount = 0;
          openCan.state = 'broken';
          openCan.age = 0;
          this.emit({ type: 'can-eat-finish', pos: openCan.pos, z: openCan.z, player: p });
          p.eatHoldGraceTimer = 0;
          return stopEating();
        }
        return { targetPos: openCan.pos, idealDist: p.radius + 18, kind: 'can' };
      }
    }

    if (p.z > 16) {
      p.eatHoldGraceTimer = 0;
      return stopEating();
    }

    // 1. Evaluate opened, non-empty treat sticks within eating reach
    const maxTreatDist = p.radius + TREAT_RADIUS + TREAT_EAT_EXTRA_REACH;
    let bestTreat: TreatStickEntity | null = null;
    let bestScore = Infinity;

    for (const treat of this.treats) {
      if (!treat.opened || treat.amount <= 0.01 || treat.openAnimTimer > 0.23) {
        continue;
      }
      const tip = this.getTreatTipPos(treat);
      const distCenter = Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y);
      const distTip = Math.hypot(tip.x - p.pos.x, tip.y - p.pos.y);
      const dist = Math.min(distCenter, distTip);
      if (dist > maxTreatDist) continue;

      const blocked = this.arena.obstacles.some((obs) =>
        segmentIntersectsRect(p.pos, tip, obs)
      );
      if (blocked) continue;

      const stickyBonus = p.eatingTreatId === treat.id ? -24 : 0;
      const score = dist + stickyBonus;
      if (score < bestScore) {
        bestScore = score;
        bestTreat = treat;
      }
    }

    // 2. Evaluate the Automatic Feeder bowl when it has accumulated kibble
    let pickFeeder = false;
    if (this.feeder && this.feeder.amount > 0.01) {
      const bowl = this.feeder.bowlPos;
      const maxBowlDist = p.radius + this.feeder.bowlRadius + FEEDER_EAT_EXTRA_REACH;
      const distBowl = Math.hypot(bowl.x - p.pos.x, bowl.y - p.pos.y);
      if (distBowl <= maxBowlDist) {
        const blocked = this.arena.obstacles.some((obs) =>
          segmentIntersectsRect(p.pos, bowl, obs)
        );
        if (!blocked) {
          const stickyBonus = p.eatingFeeder ? -24 : 0;
          const bowlScore = distBowl + stickyBonus;
          if (bowlScore < bestScore) {
            bestScore = bowlScore;
            bestTreat = null;
            pickFeeder = true;
          }
        }
      }
    }

    if (!bestTreat && !pickFeeder) {
      // If the cat pressed/held Melee right next to the empty feeder bowl, clearly indicate there is no food!
      if (this.feeder && meleeInputActive && this.feeder.amount <= 0.01 && p.emptyNoticeCooldown <= 0) {
        const bowl = this.feeder.bowlPos;
        const maxBowlDist = p.radius + this.feeder.bowlRadius + FEEDER_EAT_EXTRA_REACH;
        const distBowl = Math.hypot(bowl.x - p.pos.x, bowl.y - p.pos.y);
        if (distBowl <= maxBowlDist) {
          const blocked = this.arena.obstacles.some((obs) =>
            segmentIntersectsRect(p.pos, bowl, obs)
          );
          const oppInMelee = this.players.some(
            (opp) =>
              this.areEnemies(p, opp) &&
              opp.hp > 0 &&
              Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) - opp.radius <=
                this.config.meleeRange + 12
          );
          const sealedTreatNear = this.treats.some(
            (t) =>
              !t.opened &&
              Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) <= this.config.meleeRange + t.radius
          );
          const boxNear = this.boxes.some(
            (bx) =>
              Math.hypot(bx.pos.x - p.pos.x, bx.pos.y - p.pos.y) <= this.config.meleeRange + bx.radius
          );
          if (!blocked && !oppInMelee && !sealedTreatNear && !boxNear) {
            p.emptyNoticeCooldown = 1.25;
            this.feeder.emptyClinkTimer = 0.45;
            this.emit({ type: 'feeder-empty', pos: bowl, player: p });
          }
        }
      }
      return stopEating();
    }

    const targetPos = pickFeeder && this.feeder
      ? this.feeder.bowlPos
      : this.getTreatTipPos(bestTreat!);
    const toFoodX = targetPos.x - p.pos.x;
    const toFoodY = targetPos.y - p.pos.y;
    const toFoodDist = Math.hypot(toFoodX, toFoodY) || 1;

    // If the player is actively steering away from the food, let them move freely instead of locking into eating
    if (frame.directMoveVector) {
      const dot =
        (frame.directMoveVector.x * toFoodX + frame.directMoveVector.y * toFoodY) /
        toFoodDist;
      if (dot < 0.25) {
        p.eatHoldGraceTimer = 0;
        return stopEating();
      }
    }

    // If an enemy cat is right inside our melee strike cone on a fresh press,
    // prioritize combat swipe unless we are already locked into eating or clearly aiming at the food.
    if (frame.meleePressed && !p.isEating) {
      const arcRad = (this.config.meleeAngle * Math.PI) / 180;
      const angFood = Math.atan2(toFoodY, toFoodX);
      const foodDiff = Math.abs(normalizeAngle(angFood - p.facingAngle));
      for (const opponent of this.players) {
        if (!this.areEnemies(p, opponent) || opponent.hp <= 0) continue;
        const odx = opponent.pos.x - p.pos.x;
        const ody = opponent.pos.y - p.pos.y;
        const odist = Math.hypot(odx, ody);
        if (odist - opponent.radius <= this.config.meleeRange) {
          const angOpp = Math.atan2(ody, odx);
          const oppDiff = Math.abs(normalizeAngle(angOpp - p.facingAngle));
          const slack =
            odist > 1 ? Math.asin(Math.min(1, opponent.radius / odist)) : Math.PI;
          if (oppDiff <= arcRad * 0.5 + slack && oppDiff <= foodDiff + 0.15) {
            const blockedOpp = this.arena.obstacles.some((obs) =>
              segmentIntersectsRect(p.pos, opponent.pos, obs)
            );
            if (!blockedOpp) {
              return stopEating();
            }
          }
        }
      }
    }

    // If Energy is already full, don't waste the treat stick or bowl kibble!
    if (p.energy >= p.maxEnergy - 0.01) {
      p.energy = p.maxEnergy;
      p.eatHoldGraceTimer = 0;
      return stopEating();
    }

    // Active eating!
    if (meleeInputActive) {
      p.eatHoldGraceTimer = 0.2;
    }
    p.isEating = true;
    const eatRate = Math.max(1, this.config.treatEatRate);
    const desiredGain = eatRate * dt;
    const roomLeft = p.maxEnergy - p.energy;

    // Advance licking/munching cycle (~4 laps per second)
    p.eatPhase += dt * 4.0;

    if (pickFeeder && this.feeder) {
      p.eatingTreatId = null;
      p.eatingFeeder = true;
      this.feeder.activeEaters += 1;

      const consumed = Math.min(desiredGain, roomLeft, this.feeder.amount);
      this.eatEnergy(p, consumed);
      this.feeder.amount = Math.max(0, this.feeder.amount - consumed);

      // Rhythmic dry kibble crunch sound effect & crumbs
      let crunchSound = false;
      if (p.eatLickSoundTimer <= 0) {
        p.eatLickSoundTimer = 0.24;
        crunchSound = true;
      }
      let crunchParticle = false;
      if (p.eatLickParticleTimer <= 0) {
        p.eatLickParticleTimer = 0.2;
        crunchParticle = true;
      }
      if (crunchSound || crunchParticle) {
        this.emit({
          type: 'feeder-crunch',
          pos: targetPos,
          player: p,
          sound: crunchSound,
          particle: crunchParticle,
        });
      }

      if (this.feeder.amount <= 0.01) {
        this.feeder.amount = 0;
        p.emptyNoticeCooldown = 1.1;
        this.feeder.emptyClinkTimer = 0.35;
        this.emit({ type: 'feeder-finish', pos: targetPos, player: p });
        p.eatHoldGraceTimer = 0;
        p.isEating = false;
        p.eatingFeeder = false;
      }

      return { targetPos, idealDist: p.radius + 17, kind: 'feeder' };
    }

    // Treat stick eating
    const treat = bestTreat!;
    p.eatingTreatId = treat.id;
    p.eatingFeeder = false;
    treat.activeEaters += 1;

    // Exact 1:1 mapping: every 1 unit of food eaten from the stick restores 1 unit of Energy
    const consumed = Math.min(desiredGain, roomLeft, treat.amount);
    this.eatEnergy(p, consumed);
    treat.amount = Math.max(0, treat.amount - consumed);

    // Rhythmic wet licking sound effect & puree droplets
    let treatSound = false;
    if (p.eatLickSoundTimer <= 0) {
      p.eatLickSoundTimer = 0.25;
      treatSound = true;
    }
    let treatParticle = false;
    if (p.eatLickParticleTimer <= 0) {
      p.eatLickParticleTimer = 0.22;
      treatParticle = true;
    }
    if (treatSound || treatParticle) {
      this.emit({
        type: 'treat-lick',
        pos: targetPos,
        player: p,
        flavor: treat.flavor,
        sound: treatSound,
        particle: treatParticle,
      });
    }

    // Check if the treat stick was just licked completely clean
    if (treat.amount <= 0.01) {
      treat.amount = 0;
      this.emit({ type: 'treat-finish', pos: targetPos, player: p });
      p.eatHoldGraceTimer = 0;
      p.isEating = false;
      p.eatingTreatId = null;
    }

    return { targetPos, idealDist: p.radius + 11, kind: 'treat' };
  }

  /**
   * Adds self-propelled movement velocity along facing direction without allowing
   * normal movement to exceed `maxSpeedCap` (while preserving higher knockback speeds).
   */
  private applyMoveDeltaVel(
    p: PlayerState,
    dvx: number,
    dvy: number,
    maxSpeedCap = this.config.maxSpeed
  ): void {
    const preSpeed = Math.hypot(p.vel.x, p.vel.y);
    const capSpeed = Math.max(preSpeed, maxSpeedCap);
    p.vel.x += dvx;
    p.vel.y += dvy;
    const postSpeed = Math.hypot(p.vel.x, p.vel.y);
    if (postSpeed > capSpeed && postSpeed > 1e-5) {
      const scale = capSpeed / postSpeed;
      p.vel.x *= scale;
      p.vel.y *= scale;
    }
  }

  /**
   * Returns true if a missed melee swipe happened in genuine close-quarters combat (full 0.5s whiff penalty),
   * and false if the player was near an interactable object (pillow/can/cup/box/treat) or had no enemy close by
   * (light 0.15s recovery so missed pickups & prop swats never lock the cat in place).
   */
  private shouldUseFullWhiffRecovery(p: PlayerState): boolean {
    for (const item of this.kitchenItems) {
      if (item.state !== 'ready' || Math.abs(item.z - p.z) > 65) continue;
      const pt = item.rackAccess ?? item.pos;
      if (Math.hypot(pt.x - p.pos.x, pt.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
        return false;
      }
    }
    for (const prop of this.pushableProps) {
      if (prop.state !== 'on-surface' || Math.abs(prop.z - p.z) > 65) continue;
      if (Math.hypot(prop.pos.x - p.pos.x, prop.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
        return false;
      }
    }
    for (const box of this.boxes) {
      if (Math.abs((box.z ?? 0) - p.z) > 65) continue;
      if (Math.hypot(box.pos.x - p.pos.x, box.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
        return false;
      }
    }
    for (const treat of this.treats) {
      if (treat.opened || p.z > 40) continue;
      if (Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
        return false;
      }
    }
    for (const opp of this.players) {
      if (opp === p || opp.hp <= 0 || !this.areEnemies(p, opp)) continue;
      if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) <= MELEE_COMBAT_WHIFF_ENEMY_RANGE) {
        return true;
      }
    }
    for (const clone of this.shadowClones) {
      if (!clone.alive || !this.areEnemyIds(p.id, clone.ownerId)) continue;
      if (
        Math.hypot(clone.state.pos.x - p.pos.x, clone.state.pos.y - p.pos.y) <=
        MELEE_COMBAT_WHIFF_ENEMY_RANGE
      ) {
        return true;
      }
    }
    return false;
  }

  private hasEnemyInMeleeStrikeZone(p: PlayerState, facing: number): boolean {
    const range = this.meleeRangeOf(p);
    const halfArc = this.meleeArcOf(p) * 0.5;
    const check = (target: PlayerState): boolean => {
      const dx = target.pos.x - p.pos.x;
      const dy = target.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - target.radius > range) return false;
      const slack = dist > 1 ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
      if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - facing)) > halfArc + slack) return false;
      return !this.arena.obstacles.some((o) => !o.jumpable && segmentIntersectsRect(p.pos, target.pos, o));
    };
    for (const opp of this.players) {
      if (opp === p || opp.hp <= 0 || !this.areEnemies(p, opp)) continue;
      if (check(opp)) return true;
    }
    for (const clone of this.shadowClones) {
      if (!clone.alive || !this.areEnemyIds(p.id, clone.ownerId)) continue;
      if (check(clone.state)) return true;
    }
    return false;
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

  /** A giant Mocha swinging the cardboard scratcher (instead of a claw swipe) */
  private isScratcherSwinger(p: PlayerState): boolean {
    return p.skillActive === 'scratcher-rampage' && !isPlantedNow(p);
  }

  private swingsPan(p: PlayerState): boolean {
    return p.kitchenItem?.kind === 'pan' && p.kitchenItem.state === 'held' && !p.skillActive;
  }

  private swingsPillow(p: PlayerState): boolean {
    return p.kitchenItem?.kind === 'pillow' && p.kitchenItem.state === 'held' && !p.skillActive;
  }

  /** Melee reach (px): the scratcher reaches much further than claws */
  public meleeRangeOf(p: PlayerState): number {
    return this.isScratcherSwinger(p)
      ? Math.max(this.config.meleeRange, SCRATCHER_RAMPAGE.swingRange)
      : this.config.meleeRange + (this.swingsPan(p) ? PAN_REACH_BONUS : this.swingsPillow(p) ? PILLOW_REACH_BONUS : 0);
  }

  /** Full melee arc (radians) */
  public meleeArcOf(p: PlayerState): number {
    const deg = this.isScratcherSwinger(p)
      ? Math.max(this.config.meleeAngle, SCRATCHER_RAMPAGE.swingAngle)
      : this.config.meleeAngle + (this.swingsPillow(p) ? PILLOW_ARC_BONUS_DEG : 0);
    return (deg * Math.PI) / 180;
  }

  private startMeleeAttack(attacker: PlayerState): void {
    const scratcher = this.isScratcherSwinger(attacker);
    attacker.meleeCooldownTimer =
      this.config.meleeCooldown * (scratcher ? SCRATCHER_RAMPAGE.swingCooldownScale : 1);
    attacker.meleePhase = 'windup';
    attacker.meleePhaseTimer = this.swingsPan(attacker) || this.swingsPillow(attacker) ? 0.11 : MELEE_STARTUP_DURATION;
    attacker.meleeHitDealt = false;
    attacker.meleeHitTargets = [];
    const arcRad = this.meleeArcOf(attacker);
    const range = this.meleeRangeOf(attacker);

    const pillow = this.swingsPillow(attacker);
    this.emit({
      type: 'melee-swing',
      attacker,
      kind: scratcher ? 'scratcher' : pillow ? 'pillow' : this.swingsPan(attacker) ? 'pan' : 'claw',
      arcRad,
      range,
    });
  }

  private isMeleeInConeAndLOS(attacker: PlayerState, target: PlayerState): boolean {
    // Allow floor <-> sofa/table hits while letting a high mid-air leap evade a grounded swipe
    if (Math.abs(target.z - attacker.z) > MELEE_MAX_VERTICAL_DIFF) return false;
    const dx = target.pos.x - attacker.pos.x;
    const dy = target.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy);
    const range = this.meleeRangeOf(attacker);
    if (dist - target.radius > range) return false;

    const arcRad = this.meleeArcOf(attacker);
    const angToTarget = Math.atan2(dy, dx);
    // Angular width subtended by target's body radius so close-range slashes never whiff
    const bodyAngularSlack =
      dist > 1 ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
    const angleDiff = Math.abs(normalizeAngle(angToTarget - attacker.facingAngle));
    if (angleDiff > arcRad * 0.5 + bodyAngularSlack) return false;

    // Jumpable furniture (tables, sofas, beds) NEVER blocks melee so cats at different
    // heights (e.g. one on the table, one on the floor) can always hit each other!
    const blocked = this.arena.obstacles.some(
      (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, target.pos, obs)
    );
    return !blocked;
  }

  /** Fraction [0..1] of clear room behind `cat` along `(dirX, dirY)` over `dist` px (for corner pushback). */
  private knockbackClearanceFrac(
    cat: PlayerState,
    dirX: number,
    dirY: number,
    dist: number
  ): number {
    const samples = 4;
    let clear = 0;
    for (let i = 1; i <= samples; i++) {
      const d = (dist * i) / samples;
      const probe: Vec2 = { x: cat.pos.x + dirX * d, y: cat.pos.y + dirY * d };
      const blocked = this.arena.obstacles.some((obs) => {
        if (
          obs.passUnder &&
          obs.surfaceHeight !== undefined &&
          cat.z < obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN
        ) {
          return false;
        }
        if (
          obs.jumpable &&
          obs.surfaceHeight !== undefined &&
          cat.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN
        ) {
          return false;
        }
        return circleIntersectsRect(probe, cat.radius * 0.92, obs);
      });
      if (blocked) break;
      clear = i;
    }
    return clear / samples;
  }

  /** Strips velocity opposing the knockback direction so holding stick forward cannot absorb a melee bounce. */
  private clearInwardVelocityForKnockback(cat: PlayerState, kbDirX: number, kbDirY: number): void {
    cat.selfVel.x = 0;
    cat.selfVel.y = 0;
    cat.impulsePool.x = 0;
    cat.impulsePool.y = 0;
    cat.dashTimer = 0;
    if (cat.jumpPhase === 'crouch') {
      cat.jumpPhase = 'grounded';
      cat.jumpCrouchTimer = 0;
    }
    const kbDot = cat.knockbackVel.x * kbDirX + cat.knockbackVel.y * kbDirY;
    if (kbDot < 0) {
      cat.knockbackVel.x -= kbDirX * kbDot;
      cat.knockbackVel.y -= kbDirY * kbDot;
    }
    const velDot = cat.vel.x * kbDirX + cat.vel.y * kbDirY;
    if (velDot < 0) {
      cat.vel.x -= kbDirX * velDot;
      cat.vel.y -= kbDirY * velDot;
    }
  }

  private recordMeleeImpact(attacker: PlayerState, target: PlayerState, contact: MeleeContact): void {
    this.emit({
      type: 'melee-impact',
      attackerId: attacker.id,
      targetBreed: target.breed,
      targetPos: target.pos,
      targetZ: target.z,
      targetRadius: target.radius,
      contact,
      simTime: this.simTime,
    });
  }

  private applyMeleeHit(attacker: PlayerState, target: PlayerState): void {
    attacker.meleeHitDealt = true;
    if (!attacker.meleeHitTargets.includes(target.id)) {
      attacker.meleeHitTargets.push(target.id);
    }
    const scratcher = this.isScratcherSwinger(attacker);

    // A clean hit interrupts the opponent’s melee windup or whiff recovery.
    if (target.meleePhase === 'windup' || target.meleePhase === 'recover') {
      target.meleePhase = 'idle';
      target.meleePhaseTimer = 0;
    }
    target.hitstunTimer = Math.max(
      target.hitstunTimer,
      scratcher ? SCRATCHER_RAMPAGE.swingHitstun : MELEE_HITSTUN_DURATION
    );

    const dx = target.pos.x - attacker.pos.x;
    const dy = target.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy);
    const kbDirX = dist > 1 ? dx / dist : Math.cos(attacker.facingAngle);
    const kbDirY = dist > 1 ? dy / dist : Math.sin(attacker.facingAngle);
    const pillow = this.swingsPillow(attacker);
    const baseDmg = scratcher
      ? this.config.rampageSwingDamage
      : this.getPlayerStats(attacker).meleeDamage * (this.swingsPan(attacker) ? PAN_DAMAGE : pillow ? PILLOW_MELEE_DAMAGE : 1);
    const meleeDmg = baseDmg * this.getEffectiveStatScale(attacker);
    const kb = scratcher
      ? SCRATCHER_RAMPAGE.swingKnockback
      : this.config.meleeKnockback * (pillow ? PILLOW_MELEE_KNOCKBACK_MULT : MELEE_HIT_KNOCKBACK_MULT);
    const cause: HitCause = scratcher ? 'scratcher' : this.swingsPan(attacker) ? 'pan' : pillow ? 'pillow' : 'melee';

    // Lock victim voluntary movement briefly so melee hits reliably bounce both cats apart
    const targetPlanted = isPlantedNow(target);
    const targetKbScale = targetPlanted
      ? 0
      : target.skillActive === 'scratcher-rampage'
        ? SCRATCHER_RAMPAGE.knockbackTaken
        : target.skillActive === 'roomba-ride'
          ? ROOMBA_RIDE.knockbackTaken
          : 1;
    if (kb > 1 && targetKbScale > 0) {
      this.clearInwardVelocityForKnockback(target, kbDirX, kbDirY);
      target.knockbackLockTimer = Math.max(
        target.knockbackLockTimer,
        MELEE_HIT_KNOCKBACK_LOCK * Math.max(0.45, targetKbScale)
      );
    }

    this.damagePlayer(target, meleeDmg, kbDirX * kb, kbDirY * kb, cause, attacker, {
      nx: kbDirX, ny: kbDirY, claw: cause === 'melee',
    });

    // Corner pushback & light attacker recoil: if the victim is backed against a wall or resists
    // knockback, push the attacker back too so face-to-face brawls always reset spacing cleanly.
    if (kb > 1 && !isPlantedNow(attacker)) {
      const clearFrac = this.knockbackClearanceFrac(target, kbDirX, kbDirY, 105);
      const blockedFrac = Math.max(1 - clearFrac, 1 - targetKbScale);
      const recoilScale =
        attacker.skillActive === 'scratcher-rampage'
          ? SCRATCHER_RAMPAGE.knockbackTaken
          : attacker.skillActive === 'roomba-ride'
            ? ROOMBA_RIDE.knockbackTaken
            : 1;
      const recoilSpeed =
        Math.min(kb, MELEE_HIT_ATTACKER_RECOIL + kb * 0.72 * blockedFrac) * recoilScale;
      if (recoilSpeed > 1) {
        if (blockedFrac > 0.25) {
          this.clearInwardVelocityForKnockback(attacker, -kbDirX, -kbDirY);
          attacker.knockbackLockTimer = Math.max(
            attacker.knockbackLockTimer,
            MELEE_HIT_KNOCKBACK_LOCK * 0.85 * Math.max(0.45, recoilScale)
          );
        }
        attacker.vel.x -= kbDirX * recoilSpeed;
        attacker.vel.y -= kbDirY * recoilSpeed;
        attacker.knockbackVel.x -= kbDirX * recoilSpeed;
        attacker.knockbackVel.y -= kbDirY * recoilSpeed;
      }
    }

    if (pillow) {
      this.emit({ type: 'melee-hit-fx', target, kind: 'pillow', featherCount: 12 });
    }
    if (scratcher) {
      // BONK: cardboard shreds fly off the scratcher
      target.bonkedCount += 1;
      this.emit({ type: 'melee-hit-fx', target, kind: 'scratcher' });
    }
    this.triggerCombatHitstop(
      scratcher ? MELEE_HITSTOP_HIT * 2.2 : MELEE_HITSTOP_HIT
    );
  }

  private applyMeleeClash(p0: PlayerState, p1: PlayerState): void {
    // Consume both active/clashing swings and bounce both cats apart to cleanly reset neutral
    for (const p of [p0, p1]) {
      p.meleeHitDealt = true;
      p.meleePhase = 'idle';
      p.meleePhaseTimer = 0;
      p.meleeCooldownTimer = Math.min(p.meleeCooldownTimer, 0.3);
    }

    const dx = p1.pos.x - p0.pos.x;
    const dy = p1.pos.y - p0.pos.y;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 1 ? dx / dist : Math.cos(p0.facingAngle);
    const ny = dist > 1 ? dy / dist : Math.sin(p0.facingAngle);

    // Transfer blocked recoil to the other cat when one side is backed against a wall
    const clear0 = this.knockbackClearanceFrac(p0, -nx, -ny, 88);
    const clear1 = this.knockbackClearanceFrac(p1, nx, ny, 88);
    const kb0 = MELEE_CLASH_KNOCKBACK * (1 + (1 - clear1) * 0.55);
    const kb1 = MELEE_CLASH_KNOCKBACK * (1 + (1 - clear0) * 0.55);

    this.clearInwardVelocityForKnockback(p0, -nx, -ny);
    p0.knockbackLockTimer = Math.max(p0.knockbackLockTimer, MELEE_CLASH_KNOCKBACK_LOCK);
    p0.vel.x = -nx * kb0;
    p0.vel.y = -ny * kb0;
    p0.knockbackVel.x = -nx * kb0;
    p0.knockbackVel.y = -ny * kb0;

    this.clearInwardVelocityForKnockback(p1, nx, ny);
    p1.knockbackLockTimer = Math.max(p1.knockbackLockTimer, MELEE_CLASH_KNOCKBACK_LOCK);
    p1.vel.x = nx * kb1;
    p1.vel.y = ny * kb1;
    p1.knockbackVel.x = nx * kb1;
    p1.knockbackVel.y = ny * kb1;

    const mid: Vec2 = {
      x: (p0.pos.x + p1.pos.x) * 0.5,
      y: (p0.pos.y + p1.pos.y) * 0.5,
    };
    const midZ = (p0.z + p1.z) * 0.5 + 18;

    this.emit({ type: 'melee-clash', pos: mid, z: midZ });
    this.triggerCombatHitstop(MELEE_HITSTOP_CLASH);
  }

  private resolveMeleeCombat(): void {
    // 1. Active swipes tear open sealed treat sticks, swat sprinklers, and smash boxes/props
    for (const attacker of this.players) {
      if (attacker.meleePhase !== 'active') continue;
      const arcRad = this.meleeArcOf(attacker);
      const range = this.meleeRangeOf(attacker);

      for (const treat of this.treats) {
        if (treat.opened) continue;
        const tdx = treat.pos.x - attacker.pos.x;
        const tdy = treat.pos.y - attacker.pos.y;
        const tdist = Math.hypot(tdx, tdy);
        if (tdist - treat.radius <= range + 8) {
          const angToTreat = Math.atan2(tdy, tdx);
          const underfoot = tdist <= attacker.radius + treat.radius + 12;
          const treatSlack =
            tdist > 1 ? Math.asin(Math.min(1, (treat.radius + 6) / tdist)) : Math.PI;
          if (
            underfoot ||
            Math.abs(normalizeAngle(angToTreat - attacker.facingAngle)) <=
              arcRad * 0.5 + treatSlack
          ) {
            const blocked = this.arena.obstacles.some((obs) =>
              segmentIntersectsRect(attacker.pos, treat.pos, obs)
            );
            if (!blocked) {
              attacker.meleeHitDealt = true;
              treat.opened = true;
              treat.openAnimTimer = 0.28;
              const tip = this.getTreatTipPos(treat);
              this.emit({ type: 'treat-open', pos: tip, attacker });
            }
          }
        }
      }

      // Swat Backyard Lawn Sprinklers to immediately activate or reverse spin direction!
      if (this.sprinklers.length > 0 && attacker.z < 48) {
        for (const sp of this.sprinklers) {
          if (sp.hitCooldown > 0) continue;
          const sdx = sp.pos.x - attacker.pos.x;
          const sdy = sp.pos.y - attacker.pos.y;
          const sdist = Math.hypot(sdx, sdy);
          if (sdist - BACKYARD.sprinkler.turretRadius <= range + BACKYARD.sprinkler.meleeHitPad) {
            const angToSp = Math.atan2(sdy, sdx);
            const spSlack =
              sdist > 1
                ? Math.asin(Math.min(1, (BACKYARD.sprinkler.turretRadius + 8) / sdist))
                : Math.PI;
            if (Math.abs(normalizeAngle(angToSp - attacker.facingAngle)) <= arcRad * 0.5 + spSlack) {
              const blocked = this.arena.obstacles.some(
                (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, sp.pos, obs)
              );
              if (!blocked) {
                const outcome = triggerSprinklerHit(
                  this.arena,
                  sp,
                  attacker.id,
                  Math.cos(attacker.facingAngle),
                  Math.sin(attacker.facingAngle),
                  () => this.rand()
                );
                if (outcome) {
                  attacker.meleeHitDealt = true;
                  this.emit({ type: 'sprinkler-hit', pos: sp.pos, attacker, outcome, fromDart: false });
                }
              }
            }
          }
        }
      }

      // Break mystery boxes on melee swipe (both ground and elevated canopy boxes!)
      const brokenBoxes: BreakableBoxEntity[] = [];
      for (const box of this.boxes) {
        if (Math.abs(attacker.z - (box.z ?? 0)) > 48) continue;
        const bdx = box.pos.x - attacker.pos.x;
        const bdy = box.pos.y - attacker.pos.y;
        const bdist = Math.hypot(bdx, bdy);
        if (bdist - box.radius <= range + 10) {
          const angToBox = Math.atan2(bdy, bdx);
          const underfoot = bdist <= attacker.radius + box.radius + 10;
          const boxSlack =
            bdist > 1 ? Math.asin(Math.min(1, (box.radius + 6) / bdist)) : Math.PI;
          if (
            underfoot ||
            Math.abs(normalizeAngle(angToBox - attacker.facingAngle)) <=
              arcRad * 0.5 + boxSlack
          ) {
            const blocked = this.arena.obstacles.some(
              (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, box.pos, obs)
            );
            if (!blocked) {
              brokenBoxes.push(box);
            }
          }
        }
      }
      for (const box of brokenBoxes) {
        attacker.meleeHitDealt = true;
        this.breakBox(box, attacker);
      }

      // Swat pushable furniture props (water cup, TV remote, coffee mug) toward the edge!
      for (const prop of this.pushableProps) {
        if (prop.state !== 'on-surface' || prop.hitFlashTimer > 0) continue;
        // Cats must be up on the same table/sofa/bed to swat its props — no reaching up from the floor
        if (!this.isCatOnPropSurface(attacker, prop)) continue;
        const pdx = prop.pos.x - attacker.pos.x;
        const pdy = prop.pos.y - attacker.pos.y;
        const pdist = Math.hypot(pdx, pdy);
        if (pdist - prop.radius <= range + 24) {
          const angToProp = Math.atan2(pdy, pdx);
          // 360° hit whenever the cup/prop is directly underneath or right against the cat's body/paws!
          const underfoot = pdist <= attacker.radius + prop.radius + 14;
          const propHalfArc = Math.max(arcRad * 0.5, (95 * Math.PI) / 180);
          const propSlack =
            pdist > 1 ? Math.asin(Math.min(1, (prop.radius + 10) / pdist)) : Math.PI;
          if (
            underfoot ||
            Math.abs(normalizeAngle(angToProp - attacker.facingAngle)) <=
              propHalfArc + propSlack
          ) {
            const blocked = this.arena.obstacles.some(
              (obs) =>
                !obs.jumpable &&
                obs.vaultHeight === undefined &&
                segmentIntersectsRect(attacker.pos, prop.pos, obs)
            );
            if (!blocked) {
              attacker.meleeHitDealt = true;
              this.swatPushableProp(prop, attacker);
            }
          }
        }
      }
    }

    // 3. Active player swipes also strike enemy Shadow Clones (pops fragile decoys!)
    for (const attacker of this.players) {
      if (attacker.meleePhase !== 'active' || attacker.hp <= 0) continue;
      const scratcher = this.isScratcherSwinger(attacker);
      const pillow = this.swingsPillow(attacker);
      const baseDmg = scratcher
        ? this.config.rampageSwingDamage
        : this.getPlayerStats(attacker).meleeDamage * (this.swingsPan(attacker) ? PAN_DAMAGE : pillow ? PILLOW_MELEE_DAMAGE : 1);
      const meleeDmg = baseDmg * this.getEffectiveStatScale(attacker);
      const kb = scratcher
        ? SCRATCHER_RAMPAGE.swingKnockback
        : this.config.meleeKnockback * (pillow ? PILLOW_MELEE_KNOCKBACK_MULT : 1);
      for (const clone of this.shadowClones) {
        if (!clone.alive || !this.areEnemyIds(clone.ownerId, attacker.id)) continue;
        // Prevent a single 0.065s active melee window from multi-hitting the same clone across frames
        if (clone.state.hurtFlashTimer > 0.06) continue;
        if (!this.isMeleeInConeAndLOS(attacker, clone.state)) continue;
        const dx = clone.state.pos.x - attacker.pos.x;
        const dy = clone.state.pos.y - attacker.pos.y;
        const dist = Math.hypot(dx, dy);
        const nx = dist > 1 ? dx / dist : Math.cos(attacker.facingAngle);
        const ny = dist > 1 ? dy / dist : Math.sin(attacker.facingAngle);
        attacker.meleeHitDealt = true;
        const cause = scratcher ? 'scratcher' : this.swingsPan(attacker) ? 'pan' : pillow ? 'pillow' : 'melee';
        this.damageShadowClone(clone, meleeDmg, nx * kb, ny * kb, cause, attacker, {
          nx, ny, claw: cause === 'melee',
        });
        if (pillow) {
          this.emit({ type: 'melee-hit-fx', target: clone.state, kind: 'pillow', featherCount: 10 });
        }
      }
    }

    // 2. Symmetric cat-vs-cat melee hit / Claw Clash evaluation across all living pairs
    const n = this.players.length;
    for (let i = 0; i < n; i++) {
      const p0 = this.players[i];
      if (p0.hp <= 0) continue;
      for (let j = i + 1; j < n; j++) {
        const p1 = this.players[j];
        if (p1.hp <= 0 || !this.areEnemies(p0, p1)) continue;

        const p0InRange =
          !p0.meleeHitTargets.includes(p1.id) && this.isMeleeInConeAndLOS(p0, p1);
        const p1InRange =
          !p1.meleeHitTargets.includes(p0.id) && this.isMeleeInConeAndLOS(p1, p0);

        const p0ActiveHit = p0.meleePhase === 'active' && p0InRange;
        const p1ActiveHit = p1.meleePhase === 'active' && p1InRange;
        if (!p0ActiveHit && !p1ActiveHit) continue;

        const p0ClashReady =
          p0InRange &&
          (p0.meleePhase === 'active' ||
            (p0.meleePhase === 'windup' &&
              p0.meleePhaseTimer <= MELEE_CLASH_WINDUP_GRACE));
        const p1ClashReady =
          p1InRange &&
          (p1.meleePhase === 'active' ||
            (p1.meleePhase === 'windup' &&
              p1.meleePhaseTimer <= MELEE_CLASH_WINDUP_GRACE));

        // Claws can't clash with a cardboard scratcher: it just bonks straight through
        const scratcherInvolved = this.isScratcherSwinger(p0) || this.isScratcherSwinger(p1);
        if (scratcherInvolved) {
          if (p0ActiveHit) this.applyMeleeHit(p0, p1);
          if (p1ActiveHit) this.applyMeleeHit(p1, p0);
        } else if (p0ClashReady && p1ClashReady) {
          this.applyMeleeClash(p0, p1);
        } else if (p0ActiveHit) {
          this.applyMeleeHit(p0, p1);
        } else if (p1ActiveHit) {
          this.applyMeleeHit(p1, p0);
        }
      }
    }
  }

  /**
   * Line-of-sight for Toy Springs / Snowballs / Water Gun:
   * - Unjumpable solids block unless taller shooter/target clears `solidHeight`.
   * - Non-passUnder jumpable furniture (flowerbeds, tables, sofas) blocks when taller than
   *   both endpoints' spring cruise height (Option A: same-level ground shots bounce off cover,
   *   while high-ground shots clear shorter furniture and low-to-high shots still hit elevated cats).
   */
  private hasClearSpringLOS(from: Vec2, to: Vec2, fromZ = 0, toZ = fromZ): boolean {
    const maxZ = Math.max(fromZ, toZ);
    const springClearZ = maxZ + SPRING_CRUISE_HEIGHT;
    return !this.arena.obstacles.some((obs) => {
      if (!segmentIntersectsRect(from, to, obs)) return false;
      if (!obs.jumpable) {
        return !(obs.solidHeight !== undefined && maxZ > obs.solidHeight);
      }
      return (
        !obs.passUnder &&
        obs.surfaceHeight !== undefined &&
        obs.surfaceHeight > springClearZ
      );
    });
  }

  private isSpringAtCatHeight(dart: DartProjectile, cat: PlayerState): boolean {
    const catBottomZ =
      cat.jumpPhase === 'airborne' ? cat.z + CAT_AIRBORNE_PAW_TUCK : cat.z;
    const catTopZ = cat.z + CAT_BODY_HEIGHT;
    return (
      dart.z + SPRING_VERTICAL_HALF_HEIGHT >= catBottomZ &&
      dart.z - SPRING_VERTICAL_HALF_HEIGHT <= catTopZ
    );
  }

  /** Same axis tests for the guide and live physics, including diagonal corner hits. */
  private reflectSpring(
    pos: Vec2,
    dx: number,
    dy: number,
    radius: number,
    velocity: Vec2,
    z = 0,
    launchZ?: number,
    targetZ?: number
  ): void {
    const hitX = this.collidesWithSpringObstacle({ x: pos.x + dx, y: pos.y }, radius, z, launchZ, targetZ);
    const hitY = this.collidesWithSpringObstacle({ x: pos.x, y: pos.y + dy }, radius, z, launchZ, targetZ);
    if (hitX || !hitY) velocity.x *= -1;
    if (hitY || !hitX) velocity.y *= -1;
  }

  /** Dishes arc and shatter. Springs show their 3D dive/climb and first ricochet (Mega Shots detonate straight on impact). */
  public springGuide(p: PlayerState): (Vec2 & { z?: number; groundBurst?: boolean; bounce?: boolean })[] {
    if (!p.springAim || p.hp <= 0) return [];
    const dish = heldDish(p);
    if (dish) return dishGuide(this.arena, dish, p, this.players, this.dishAim(p, true, p.facingAngle, dish.kind, throwCharge(p)));
    const isMega = p.megaShotCharges > 0;
    const charge = waterCharge(p);
    const nonBathCharge = throwCharge(p);
    const powerShot = charge === 1;
    const snow = Boolean(p.snowBackyard);
    const rangeMult = (p.bath
      ? 1 + charge * (BATH.power.range - 1)
      : throwChargeRangeMult(nonBathCharge)) * (isMega ? MEGA_SHOT_RANGE_MULT : 1);
    const range = this.config.dartRange * rangeMult * getElevationRangeMult(p.z);
    const heading = Math.atan2(p.springAim.y, p.springAim.x);
    const shotRadius =
      DART_RADIUS *
      (p.bath ? 1 + charge * (BATH.power.width - 1) : snow ? 1.15 : 1) *
      (isMega ? MEGA_SHOT_RADIUS_MULT : 1);
    const aim = this.springLaunchAim(p, true, range, heading, powerShot, nonBathCharge, !p.bath, false, shotRadius);
    const angle = powerShot ? aim.angle : heading;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    const spawnOffset = p.radius + 8;
    const guideStartZ = p.z + SPRING_CRUISE_HEIGHT;
    const guideHasTarget = aim.targetZ !== null;
    const guideTargetZ = aim.targetZ ?? SPRING_CRUISE_HEIGHT;
    const steepElevation = !p.bath && guideHasTarget && Math.abs(guideTargetZ - guideStartZ) > 16;
    const offset =
      steepElevation && aim.distance < spawnOffset + 28
        ? aim.distance <= 14
          ? 2
          : Math.min(spawnOffset, Math.max(4, aim.distance * 0.45))
        : spawnOffset;
    const guideElevDist = guideHasTarget
      ? Math.max(4, aim.distance - offset)
      : Math.min(180, range);
    const radius = DART_RADIUS * 0.7 * (p.bath ? 1 + charge * (BATH.power.width - 1) : 1) * (isMega ? MEGA_SHOT_RADIUS_MULT : 1);
    const rawMuzzle = { x: p.pos.x + dir.x * offset, y: p.pos.y + dir.y * offset };
    const pos = this.collidesWithSpringObstacle(rawMuzzle, radius, guideStartZ, p.z, guideTargetZ)
      ? { x: p.pos.x + dir.x * 4, y: p.pos.y + dir.y * 4 }
      : rawMuzzle;
    const path: (Vec2 & { z?: number; groundBurst?: boolean; bounce?: boolean })[] = [
      p.bath ? { ...pos } : { ...pos, z: guideStartZ },
    ];
    const speed =
      this.config.dartSpeed *
      (p.bath ? BATH.jetSpeedScale : 1) *
      (isMega ? MEGA_SHOT_SPEED_MULT : 1);
    const step = Math.max(1, Math.min(5, speed / 180));
    let bounce = !isMega && !p.bath && !p.snowBackyard && Math.round(this.config.dartBounces) > 0;
    let hasBounced = false;
    let curZ = guideStartZ;
    let curVz = guideHasTarget
      ? Math.max(-MAX_SPRING_VZ, Math.min(MAX_SPRING_VZ, (guideTargetZ - guideStartZ) / Math.max(0.015, guideElevDist / Math.max(120, speed))))
      : 0;
    let traveled = 0;
    let lastSampledZ = curZ;
    let sinceSample = 0;
    for (let left = range; left > 0; left -= step) {
      const segLen = Math.min(step, left);
      const dx = dir.x * segLen;
      const dy = dir.y * segLen;
      const next = { x: pos.x + dx, y: pos.y + dy };
      if (p.bath && getJumpableSurfaceAt(this.arena, next, 4) >= p.z + SPRING_CRUISE_HEIGHT) break;
      let nextZ = curZ;
      let nextVz = curVz;
      const nextTraveled = traveled + segLen;
      if (!p.bath) {
        const targetZNow = hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ;
        const descending = !hasBounced && targetZNow < curZ - 2;
        const ignorePassUnderAbove = descending ? targetZNow + 12 : undefined;
        let surfaceHere = getJumpableSurfaceAt(
          this.arena,
          next,
          descending ? 0 : 4,
          curZ + 10,
          ignorePassUnderAbove
        );
        if (!hasBounced) {
          for (const obs of this.arena.obstacles) {
            if (
              !obs.jumpable &&
              obs.solidHeight !== undefined &&
              p.z > obs.solidHeight &&
              obs.solidHeight > surfaceHere &&
              onFootprint(next, obs, 4)
            ) {
              surfaceHere = obs.solidHeight;
            }
          }
        }
        const canClearSurface = curZ >= surfaceHere || (!hasBounced && targetZNow > surfaceHere);
        const effSurfaceHere = canClearSurface ? surfaceHere : 0;
        const minClearZ = effSurfaceHere + (descending && effSurfaceHere > 0 ? 6 : SPRING_CRUISE_HEIGHT);
        const remElev = guideElevDist - nextTraveled;
        const dtSeg = segLen / Math.max(120, speed);
        if (!hasBounced && nextTraveled <= guideElevDist + 24) {
          const desiredZ = Math.max(minClearZ, targetZNow);
          const effRem = remElev > 0 ? Math.max(4, remElev) : 4;
          const remTime = Math.max(dtSeg, effRem / Math.max(120, speed));
          const reqVz = Math.max(-MAX_SPRING_VZ, Math.min(MAX_SPRING_VZ, (desiredZ - curZ) / remTime));
          nextVz = Math.abs(reqVz) > 460 || remElev <= 10
            ? reqVz
            : curVz + (reqVz - curVz) * Math.min(1, dtSeg * 24);
          nextZ = curZ + nextVz * dtSeg;
          if ((curZ <= desiredZ && nextZ > desiredZ) || (curZ >= desiredZ && nextZ < desiredZ)) {
            nextZ = desiredZ;
            nextVz *= 0.25;
          }
          if (nextZ < minClearZ) {
            nextZ += (minClearZ - nextZ) * Math.min(1, dtSeg * 22);
            nextVz = (nextZ - curZ) / Math.max(1e-4, dtSeg);
          }
        } else {
          const holdTarget = !hasBounced && nextTraveled <= guideElevDist + 45;
          const desiredZ = holdTarget
            ? Math.max(minClearZ, targetZNow)
            : Math.max(minClearZ, SPRING_CRUISE_HEIGHT);
          const rate = curZ < minClearZ ? 20 : holdTarget ? 12 : 6;
          nextZ = curZ + (desiredZ - curZ) * Math.min(1, dtSeg * rate);
          nextVz = (nextZ - curZ) / Math.max(1e-4, dtSeg);
        }
      }
      const effZ = p.bath ? (hasBounced ? SPRING_CRUISE_HEIGHT : guideStartZ) : nextZ;
      const effLaunchZ = hasBounced ? undefined : p.z;
      const effTargetZ = hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ;
      if (this.collidesWithSpringObstacle(next, radius, effZ, effLaunchZ, effTargetZ)) {
        if (!bounce) break;
        path.push(p.bath ? { ...pos, bounce: true } : { ...pos, z: curZ, bounce: true });
        this.reflectSpring(pos, dx, dy, radius, dir, effZ, effLaunchZ, effTargetZ);
        bounce = false;
        hasBounced = true;
        lastSampledZ = curZ;
        sinceSample = 0;
      } else {
        pos.x += dx;
        pos.y += dy;
        traveled = nextTraveled;
        curZ = nextZ;
        curVz = nextVz;
        sinceSample += segLen;
        if (
          !p.bath &&
          ((sinceSample >= 20 && Math.abs(curZ - lastSampledZ) >= 3) ||
            (Math.abs(curZ - (hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ)) <= 1 &&
              Math.abs(lastSampledZ - curZ) > 1))
        ) {
          path.push({ ...pos, z: curZ });
          lastSampledZ = curZ;
          sinceSample = 0;
        }
      }
    }
    path.push(p.bath ? { ...pos } : { ...pos, z: curZ });
    return path;
  }

  /** Forget every trace of a held aim and of the post-throw movement protection. */
  private clearAimState(p: PlayerState): void {
    p.aimMemory = null;
    p.aimMemoryTimer = 0;
    p.throwMoveLockTimer = 0;
    p.throwMoveLockDir = null;
  }

  /**
   * After a throw the stick is still pointing where the cat just aimed, so walking along it
   * would undo the throw. Ignore that stick until it centres, turns, or the grace time runs out.
   */
  private armThrowMoveLock(p: PlayerState, angle: number): void {
    p.throwMoveLockTimer = p.bath ? BATH.aimedMoveLock : THROW_MOVE_LOCK_TIME;
    p.throwMoveLockDir = { x: Math.cos(angle), y: Math.sin(angle) };
  }

  private throwMoveLocked(p: PlayerState, frame: PlayerControlFrame, dt: number): boolean {
    if (p.throwMoveLockTimer <= 0) return false;
    // A jump or dash is always a deliberate move, never a leftover from the throw.
    if (frame.jumpPressed || frame.dashPressed) {
      p.throwMoveLockTimer = 0;
      p.throwMoveLockDir = null;
      return false;
    }
    const stick = frame.directMoveVector ?? frame.aimVector;
    const directed = !!stick && Math.hypot(stick.x, stick.y) > 0.01;
    const dir = p.throwMoveLockDir;
    const turn = directed && dir
      ? Math.abs(normalizeAngle(Math.atan2(stick!.y, stick!.x) - Math.atan2(dir.y, dir.x)))
      : Math.PI;
    // Centred or deliberately turned: hand movement straight back to the player.
    if (!directed || turn > THROW_MOVE_LOCK_TURN) {
      p.throwMoveLockTimer = 0;
      p.throwMoveLockDir = null;
      return false;
    }
    p.throwMoveLockTimer = Math.max(0, p.throwMoveLockTimer - dt);
    return true;
  }

  /** Only a fresh press can start aiming. After a cancel, holding cannot re-arm the throw. */
  private springInput(
    p: PlayerState, frame: PlayerControlFrame, dt: number, blocked: boolean
  ): 'tap' | 'aim' | 'throw' | 'pack' | null {
    const held = p.springHoldTime;
    p.springHoldTime = 0;
    p.springAim = null;
    p.aimMemoryTimer = Math.max(0, p.aimMemoryTimer - dt);
    if (blocked || (!frame.dartPressed && !held)) {
      p.aimMemory = null;
      return null;
    }

    const grounded = p.jumpPhase === 'grounded' || p.jumpPhase === 'land';
    const canPackSnow = Boolean(
      p.snowBackyard &&
        grounded &&
        p.dashTimer <= 0 &&
        p.skillActive !== 'roomba-ride' &&
        !p.kitchenItem &&
        p.springs < SNOW_BACKYARD.snowballMax &&
        isCatOnSnow(this.arena, p)
    );
    const hasRangedAmmo = p.springs > 0 || p.megaShotCharges > 0;
    if (
      !grounded ||
      p.dashTimer > 0 ||
      p.skillActive === 'roomba-ride' ||
      (!hasRangedAmmo && !heldDish(p) && !canPackSnow)
    ) {
      // Preserve quick shots during movement states where planting the paws is impossible.
      p.aimMemory = null;
      return frame.dartPressed ? 'tap' : null;
    }
    const aim = frame.aimVector;
    const directed = !!aim && Math.hypot(aim.x, aim.y) > 0.01;
    if (!frame.dartHeld) {
      // Releasing the stick a moment before the button still throws along the last aim.
      const dir = directed ? aim! : p.aimMemoryTimer > 0 ? p.aimMemory : null;
      p.aimMemory = null;
      p.aimMemoryTimer = 0;
      if (held < SPRING_AIM_DELAY) return 'tap';
      if (!dir || (!hasRangedAmmo && !heldDish(p))) return null;
      p.facingAngle = Math.atan2(dir.y, dir.x);
      return 'throw';
    }
    // While Spring is held the stick always aims; it never moves the cat.
    p.springHoldTime = held + dt;
    if (p.springHoldTime < SPRING_AIM_DELAY) return null;
    if (directed && (hasRangedAmmo || heldDish(p))) {
      p.aimMemory = aim;
      p.aimMemoryTimer = AIM_MEMORY_TIME;
      p.springAim = aim;
      return 'aim';
    }
    // Stick released: hide the aim trajectory immediately (zero visual linger delay),
    // keeping only a brief simultaneous-release grace in `aimMemoryTimer`.
    if (p.aimMemoryTimer <= 0) p.aimMemory = null;
    if (canPackSnow && !directed) {
      return 'pack';
    }
    return 'aim';
  }

  /** Sample targets only at launch, leaving the player's facing angle untouched. */
  private springLaunchAim(
    attacker: PlayerState, precision: boolean, range = this.config.dartRange,
    baseAngle = attacker.facingAngle, powerShot = false, charge = 0, isSpring = false,
    /** Cat Cans lobbed down from a high perch also home in on teammates waiting below to share it */
    lobToLowerAllies = false,
    shotRadius = DART_RADIUS
  ) {
    const degrees = precision ? this.config.dartPrecisionAssistAngle : this.config.dartAimAssistAngle;
    const springChargeCone = precision && isSpring && !powerShot ? 1 + 0.4 * charge : 1;
    const cone = Math.max(0, degrees) * Math.PI / 180 * (powerShot ? BATH.power.assist : springChargeCone);
    // Elevation still works for manual shots at cats on furniture when assist is disabled.
    let bestDiff = Math.max(cone, 0.45);
    let distance = Infinity;
    let delta = 0;
    let targetZ: number | null = null;
    let bestCandidate: PlayerState | null = null;
    const dish = attacker.kitchenItem !== null && attacker.kitchenItem.kind !== 'pan';
    const maxDistance = dish ? range + attacker.radius + 10 : precision ? range + attacker.radius + 8 : range * 1.15;
    const candidates = (precision || dish) && this.shadowClones.length
      ? [...this.players, ...this.shadowClones.filter(c => c.alive).map(c => c.state)]
      : this.players;
    for (const candidate of candidates) {
      if (candidate.hp <= 0 || candidate === attacker) continue;
      if (!this.areEnemies(attacker, candidate)) {
        const lowerTeammate =
          lobToLowerAllies &&
          this.players.includes(candidate) &&
          attacker.z - candidate.z > LOB_TO_ALLY_MIN_DROP;
        if (!lowerTeammate) continue;
      }
      const dx = candidate.pos.x - attacker.pos.x;
      const dy = candidate.pos.y - attacker.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDistance) continue;
      const directlyUnder = dist <= 4 && Math.abs(candidate.z - attacker.z) > 10;
      if (dist <= 4 && !directlyUnder) continue;
      const turn = directlyUnder ? 0 : normalizeAngle(Math.atan2(dy, dx) - baseAngle);
      const diff = Math.abs(turn);
      const clearLos = directlyUnder || this.hasClearSpringLOS(attacker.pos, candidate.pos, attacker.z, candidate.z);
      if (!clearLos) continue;
      // Prefer the closest alignment. Quick throws retain their wider tie tolerance.
      const tolerance = precision ? 0 : 0.05;
      if (diff > bestDiff || (diff >= bestDiff - tolerance && dist >= distance)) continue;
      bestDiff = diff;
      distance = dist;
      delta = turn;
      targetZ = candidate.z + SPRING_CRUISE_HEIGHT;
      bestCandidate = candidate;
    }

    let angle = baseAngle;
    if (cone > 0 && bestDiff <= cone) {
      // Limit the deviation from the guide and taper it off near the edge of the cone.
      const maxTurn = powerShot
        ? BATH.power.maxTurn
        : isSpring
          ? SPRING_RELEASE_MAX_TURN * (1 + charge)
          : SPRING_RELEASE_MAX_TURN;
      const correction = precision
        ? Math.sign(delta) * Math.min(bestDiff, maxTurn) * Math.min(1, 4 * (1 - bestDiff / cone))
        : delta;
      angle = normalizeAngle(angle + correction);
    }

    // Check which targets actually intersect the final launch ray (and targets directly underfoot
    // beneath a bridge/perch within 14px horizontally):
    // - If no cone/elevation target was locked, lock onto the closest ray/underfoot target.
    // - If the locked elevation candidate isn't even on the final ray (e.g. a distant canopy cat
    //   10° off-axis), prefer a closer enemy the ray will actually pass over!
    // - When locked onto a target on the ray, use closest-approach distance along the ray so
    //   steep off-center dives arrive at target height before exiting their hurtbox.
    const rayDirX = Math.cos(angle);
    const rayDirY = Math.sin(angle);
    let bestOnRay = false;
    let bestAlong = distance;
    if (bestCandidate) {
      const bdx = bestCandidate.pos.x - attacker.pos.x;
      const bdy = bestCandidate.pos.y - attacker.pos.y;
      const bAlong = bdx * rayDirX + bdy * rayDirY;
      const bPerp = Math.abs(bdx * -rayDirY + bdy * rayDirX);
      const bHitW = bestCandidate.radius + shotRadius + DART_CAT_HIT_EXTRA;
      const bUnderfoot = Math.hypot(bdx, bdy) <= 14 && Math.abs(bestCandidate.z - attacker.z) > 16;
      if (bUnderfoot || (bAlong >= -6 && bPerp <= bHitW)) {
        bestOnRay = true;
        bestAlong = Math.max(0, bAlong);
      }
    }

    let rayDistance = Infinity;
    let rayTargetZ: number | null = null;
    for (const candidate of candidates) {
      if (candidate.hp <= 0 || candidate === attacker) continue;
      if (!this.areEnemies(attacker, candidate)) {
        const lowerTeammate =
          lobToLowerAllies &&
          this.players.includes(candidate) &&
          attacker.z - candidate.z > LOB_TO_ALLY_MIN_DROP;
        if (!lowerTeammate) continue;
      }
      const dx = candidate.pos.x - attacker.pos.x;
      const dy = candidate.pos.y - attacker.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDistance) continue;
      const underfoot = dist <= 14 && Math.abs(candidate.z - attacker.z) > 16;
      if (!underfoot && !this.hasClearSpringLOS(attacker.pos, candidate.pos, attacker.z, candidate.z)) continue;
      const along = dx * rayDirX + dy * rayDirY;
      const perp = Math.abs(dx * -rayDirY + dy * rayDirX);
      const hitWidth = candidate.radius + shotRadius + DART_CAT_HIT_EXTRA;
      if (underfoot || (along >= -6 && perp <= hitWidth)) {
        const hitAlong = Math.max(0, along);
        if (hitAlong < rayDistance) {
          rayDistance = hitAlong;
          rayTargetZ = candidate.z + SPRING_CRUISE_HEIGHT;
        }
      }
    }

    if (rayTargetZ !== null && (targetZ === null || !bestOnRay)) {
      targetZ = rayTargetZ;
      distance = rayDistance;
    } else if (bestOnRay) {
      distance = bestAlong;
    }
    return { angle, targetZ, distance, cone, delta };
  }

  private performDartAttack(
    attacker: PlayerState, precision: boolean, heading: number, powerShot: boolean, charge = 0
  ): void {
    const useMega = attacker.megaShotCharges > 0;
    if (useMega) {
      attacker.megaShotCharges = Math.max(0, attacker.megaShotCharges - 1);
      attacker.megaShotSpendSlot = attacker.megaShotCharges;
      attacker.megaShotSpendTimer = MEGA_SHOT_SPEND_FLASH_SEC;
    } else {
      attacker.springs -= powerShot ? BATH.power.cost : 1;
    }
    const water = attacker.bath;
    const snow = Boolean(attacker.snowBackyard);
    const usesSpringTracking = !water;
    const rangeMult =
      (powerShot
        ? BATH.power.range
        : !water && precision
          ? throwChargeRangeMult(charge)
          : 1) * (useMega ? MEGA_SHOT_RANGE_MULT : 1);
    const range = this.config.dartRange * rangeMult * getElevationRangeMult(attacker.z);
    const damageScale =
      (water ? BATH.damageScale * (powerShot ? BATH.power.damage : 1) : 1) *
      (useMega ? MEGA_SHOT_DAMAGE_MULT : 1);
    // Ammo is limited (springs, water, snowballs), so shots have no cooldown by default
    attacker.dartCooldownTimer = this.config.dartCooldown * (water ? BATH.shotCooldownScale : 1);
    const speed =
      this.config.dartSpeed *
      (water ? BATH.jetSpeedScale : 1) *
      (useMega ? MEGA_SHOT_SPEED_MULT : 1);
    if (water) water.recoil = powerShot ? BATH.power.recoilTime : BATH.recoilTime;
    const count = useMega || water ? 1 : Math.max(1, Math.round(this.config.dartCount));
    const spreadRad = useMega ? 0 : (this.config.dartSpreadAngle * Math.PI) / 180;
    const spawnOffset = attacker.radius + 8;
    const dartRadius = DART_RADIUS * (powerShot ? BATH.power.width : snow ? 1.15 : 1) * (useMega ? MEGA_SHOT_RADIUS_MULT : 1);
    const aim = this.springLaunchAim(attacker, precision, range, heading, powerShot, charge, usesSpringTracking, false, dartRadius);
    if (powerShot && attacker.jumpPhase === 'grounded' && slippery(this.arena, attacker)) {
      attacker.knockbackVel.x -= Math.cos(aim.angle) * BATH.power.recoil;
      attacker.knockbackVel.y -= Math.sin(aim.angle) * BATH.power.recoil;
    }
    let aimBaseAngle = aim.angle;
    const startZ = attacker.z + SPRING_CRUISE_HEIGHT;
    let lockedTargetZ = aim.targetZ ?? SPRING_CRUISE_HEIGHT;
    let hasLockedTarget = aim.targetZ !== null;
    // When throwing sharply up/down at a close rival hugging our ledge or directly below a bridge,
    // pull the spawn point smoothly inward so the spring dives onto them instead of spawning past.
    const steepElevation = hasLockedTarget && Math.abs(lockedTargetZ - startZ) > 16;
    const effectiveSpawnOffset =
      steepElevation && aim.distance < spawnOffset + 28
        ? aim.distance <= 14
          ? 2
          : Math.min(spawnOffset, Math.max(4, aim.distance * 0.45))
        : spawnOffset;
    let elevationDist = hasLockedTarget
      ? Math.max(4, aim.distance - effectiveSpawnOffset)
      : Math.min(180, range);

    // Only quick throws can snap to a water balloon or breakable box.
    if (
      !precision && !hasLockedTarget &&
      aim.cone > 0 &&
      (this.bombs.length > 0 || this.boxes.length > 0)
    ) {
      const secondaryCone = Math.min(aim.cone, (14 * Math.PI) / 180);
      let bestTargetPos: Vec2 | null = null;
      let bestTargetZ = 0;
      let bestAng = secondaryCone;
      let bestDist = Infinity;
      for (const item of [...this.bombs, ...this.boxes]) {
        const itemZ = 'z' in item && typeof item.z === 'number' ? item.z : 0;
        const bdx = item.pos.x - attacker.pos.x;
        const bdy = item.pos.y - attacker.pos.y;
        const bDist = Math.hypot(bdx, bdy);
        if (bDist <= 8 || bDist > range) continue;
        if (!this.hasClearSpringLOS(attacker.pos, item.pos, attacker.z, itemZ)) continue;
        const bAng = Math.atan2(bdy, bdx);
        const diff = Math.abs(normalizeAngle(bAng - heading));
        if (diff <= bestAng && (diff < bestAng - 0.02 || bDist < bestDist)) {
          bestAng = diff;
          bestDist = bDist;
          bestTargetPos = item.pos;
          bestTargetZ = itemZ;
        }
      }
      if (bestTargetPos) {
        aimBaseAngle = Math.atan2(
          bestTargetPos.y - attacker.pos.y,
          bestTargetPos.x - attacker.pos.x
        );
        lockedTargetZ = bestTargetZ + SPRING_CRUISE_HEIGHT;
        elevationDist = Math.max(24, bestDist - spawnOffset);
        hasLockedTarget = true;
      }
    }

    const estTime = Math.max(
      0.015,
      elevationDist / Math.max(120, speed)
    );
    const initialVz = hasLockedTarget
      ? Math.max(-MAX_SPRING_VZ, Math.min(MAX_SPRING_VZ, (lockedTargetZ - startZ) / estTime))
      : 0;

    for (let i = 0; i < count; i++) {
      let angleOffset = 0;
      if (count === 1) {
        if (!precision && spreadRad > 0) {
          angleOffset = (this.rand() - 0.5) * spreadRad;
        }
      } else {
        angleOffset = -spreadRad / 2 + (spreadRad * i) / (count - 1);
      }

      const angle = normalizeAngle(aimBaseAngle + angleOffset);
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);

      const rawMuzzle = {
        x: attacker.pos.x + dirX * effectiveSpawnOffset,
        y: attacker.pos.y + dirY * effectiveSpawnOffset,
      };
      // Starting at the nozzle must not let a close shot skip the side of a cabinet.
      if (water && this.arena.obstacles.some(o =>
        (!o.jumpable || o.surfaceHeight! >= startZ) && segmentIntersectsRect(attacker.pos, rawMuzzle, o))) {
        this.emit({ type: 'dart-water-blocked', pos: rawMuzzle, z: startZ });
        continue;
      }
      // If a cat is pressed right up against a flowerbed/table, pull spawn back out of the obstacle
      // so the spring bounces cleanly off the exterior face instead of spawning inside it.
      const muzzleHitR = DART_RADIUS * 0.7 * (useMega ? MEGA_SHOT_RADIUS_MULT : 1);
      const muzzle =
        !water && this.collidesWithSpringObstacle(rawMuzzle, muzzleHitR, startZ, attacker.z, lockedTargetZ)
          ? { x: attacker.pos.x + dirX * 4, y: attacker.pos.y + dirY * 4 }
          : rawMuzzle;
      this.darts.push({
        id: this.nextEntityId++,
        ownerId: attacker.id,
        color: water ? '#49caff' : snow ? '#eef7ff' : attacker.color,
        pos: muzzle,
        z: startZ,
        launchZ: attacker.z,
        vz: initialVz,
        targetZ: lockedTargetZ,
        elevationDist,
        vel: {
          x: dirX * speed,
          y: dirY * speed,
        },
        angle,
        precision,
        charge: !water && precision ? charge : 0,
        homingTurnedRad: 0,
        distanceTraveled: 0,
        powerShot,
        megaShot: useMega || undefined,
        waterJet: water ? true : undefined,
        snowball: snow || undefined,
        maxRange: range,
        damage: this.getPlayerStats(attacker).springDamage * this.getEffectiveStatScale(attacker) * damageScale *
          getElevationDamageMult(attacker.z),
        radius: dartRadius,
        bouncesLeft: useMega || water || snow ? 0 : Math.max(0, Math.round(this.config.dartBounces)),
        hasBounced: false,
        sinceBounce: 99,
        stuckTimer: 0,
        grounded: false,
        collectible: !useMega && !water && !snow && i === 0,
        pickupDelay: 0,
        groundAge: 0,
        scatterVel: { x: 0, y: 0 },
        alive: true,
      });
    }

    const megaBurstPos = useMega
      ? {
          x: attacker.pos.x + Math.cos(aimBaseAngle) * effectiveSpawnOffset,
          y: attacker.pos.y + Math.sin(aimBaseAngle) * effectiveSpawnOffset,
        }
      : undefined;
    this.emit({
      type: 'dart-throw',
      attacker,
      powerShot,
      megaShot: useMega,
      megaBurstPos,
      startZ,
    });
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
    _attacker?: PlayerState,
    contact?: MeleeContact
  ): void {
    // Cats zipped safely inside a plush cat tunnel dodge incoming hits!
    if (target.tunnelState) return;
    // Any real hit knocks a climbing cat off its vine ladder.
    if (target.treehouse?.climb && damage > 0) this.dropOffLadder(target);
    // Attribute snow-cold KOs to recent enemy attackers & interrupt active snowball packing on hit.
    if (target.snowBackyard) {
      target.snowBackyard.packing = false;
      target.snowBackyard.packProgress = 0;
      if (_attacker && this.areEnemies(_attacker, target)) {
        target.snowBackyard.lastAttackerId = _attacker.id;
        target.snowBackyard.lastAttackerTimer = SNOW_BACKYARD.hitCreditWindow;
      }
    }
    // Water balloon splash breaks Coco out of a Bunny Kick grapple or short-circuits Momo's Roomba!
    if (target.skillActive === 'bunny-kick' && cause === 'balloon' && target.hp > 0) {
      this.endSkill(target);
    } else if (target.skillActive === 'roomba-ride' && cause === 'balloon' && target.hp > 0) {
      target.roombaZapCount += 1;
      this.emit({ type: 'roomba-end', player: target, zapped: true });
      this.endSkill(target, true);
    }
    // A cat mid-skill is planted: it still takes damage but can't be knocked around
    if (isPlantedNow(target)) {
      knockbackX = 0;
      knockbackY = 0;
    } else if (target.skillActive === 'scratcher-rampage') {
      // A giant Mocha barely budges
      knockbackX *= SCRATCHER_RAMPAGE.knockbackTaken;
      knockbackY *= SCRATCHER_RAMPAGE.knockbackTaken;
    } else if (target.skillActive === 'roomba-ride') {
      // Motorized Roomba chassis resists nearly half of incoming knockback
      knockbackX *= ROOMBA_RIDE.knockbackTaken;
      knockbackY *= ROOMBA_RIDE.knockbackTaken;
    }
    // Scaredy Pee: any hit scares Maki into peeing on the spot
    if (target.skillActive === 'scare-pee' && target.hp > 0) {
      this.scarePee(target);
    }
    if (target.shieldTimer > 0 && damage > 0) {
      target.shieldBlockTimer = 0.28;
      this.emit({ type: 'shield-block', target });
    }

    const hpBefore = target.hp;
    target.hp = Math.max(0, target.hp - this.incomingDamage(target, damage));
    if (contact && _attacker && target.hp < hpBefore) this.recordMeleeImpact(_attacker, target, contact);
    if (_attacker && this.areEnemies(_attacker, target)) {
      this.lastHitBy[target.id] = _attacker.id;
    }
    // Taking a hit from another cat snaps a hooked victim out of Hana's red dot trance
    if (cause !== 'laser-crash' && target.hp > 0) {
      if (target.laserHookedBy !== null) {
        const hunter = this.players[target.laserHookedBy];
        const remLaser =
          hunter && hunter.skillActive === 'laser-pointer'
            ? Math.max(LASER_POINTER.immuneTime, hunter.skillDuration - hunter.skillTimer + 0.1)
            : LASER_POINTER.immuneTime;
        this.unhookLaser(target, true);
        target.laserImmuneTimer = Math.max(target.laserImmuneTimer, remLaser);
      } else if (target.laserLostTimer > 0) {
        target.laserLostTimer = 0;
      }
    }
    if ((damage > 0 || Math.hypot(knockbackX, knockbackY) > 1) && target.meleePhase === 'recover') {
      target.meleePhase = 'idle';
      target.meleePhaseTimer = 0;
    }
    this.stopHealing(target, true);
    this.interruptRevive(target, true);
    target.hurtFlashTimer = 0.16;
    target.vel.x += knockbackX;
    target.vel.y += knockbackY;
    target.knockbackVel.x += knockbackX;
    target.knockbackVel.y += knockbackY;
    this.emit({
      type: 'hit-player',
      target,
      cause,
      hpFrac: target.hp / Math.max(1, target.maxHp),
      hasContact: Boolean(contact),
    });
  }

  private findNearestLivingEnemy(source: PlayerState, fromPos: Vec2 = source.pos): PlayerState | null {
    let best: PlayerState | null = null;
    let bestDistSq = Infinity;
    for (const cand of this.players) {
      if (!this.areEnemies(source, cand) || cand.hp <= 0) continue;
      const dx = cand.pos.x - fromPos.x;
      const dy = cand.pos.y - fromPos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = cand;
      }
    }
    return best;
  }

  private resolvePlayerPlayerCollision(): void {
    const n = this.players.length;
    for (let i = 0; i < n; i++) {
      const p0 = this.players[i];
      if (p0.hp <= 0 || p0.tunnelState) continue;
      if (p0.waterpark && p0.waterpark.kayakId !== null) continue;
      for (let j = i + 1; j < n; j++) {
        const p1 = this.players[j];
        if (p1.hp <= 0 || p1.tunnelState) continue;
        if (p1.waterpark && p1.waterpark.kayakId !== null) continue;
        // Cats locked in Coco's Bunny Kick grapple stay belly-to-belly without bouncing apart
        if (p0.bunnyGrabbedBy === p1.id || p1.bunnyGrabbedBy === p0.id) continue;
        // Cats separated vertically (e.g. jumping cleanly over each other) pass without colliding
        if (Math.abs(p0.z - p1.z) >= JUMP_OVER_CAT_CLEARANCE) continue;

        const dx = p1.pos.x - p0.pos.x;
        const dy = p1.pos.y - p0.pos.y;
        const minDist = p0.radius + p1.radius;
        const distSq = dx * dx + dy * dy;

        if (distSq > 0 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          // A cat mid-skill is planted, so the other cat takes the whole push
          const p0Planted = isPlantedNow(p0);
          const p1Planted = isPlantedNow(p1);
          // A giant Mocha shoulders the other cat aside; a cruising Roomba also holds heavier weight
          const p0Giant = !p0Planted && p0.skillActive === 'scratcher-rampage';
          const p1Giant = !p1Planted && p1.skillActive === 'scratcher-rampage';
          const p0Roomba = !p0Planted && p0.skillActive === 'roomba-ride';
          const p1Roomba = !p1Planted && p1.skillActive === 'roomba-ride';
          const w0 =
            p0Planted === p1Planted
              ? p0Giant !== p1Giant
                ? p0Giant
                  ? 0.15
                  : 0.85
                : p0Roomba !== p1Roomba
                  ? p0Roomba
                    ? 0.25
                    : 0.75
                  : 0.5
              : p0Planted
                ? 0
                : 1;
          const w1 = 1 - w0;

          p0.pos.x -= nx * overlap * w0;
          p0.pos.y -= ny * overlap * w0;
          p1.pos.x += nx * overlap * w1;
          p1.pos.y += ny * overlap * w1;

          // Elastic bump exchange along collision normal
          const relVx = p1.vel.x - p0.vel.x;
          const relVy = p1.vel.y - p0.vel.y;
          const sepVel = relVx * nx + relVy * ny;
          if (sepVel < 0) {
            const impulse = sepVel * 0.85 * 2;
            p0.vel.x += nx * impulse * w0;
            p0.vel.y += ny * impulse * w0;
            p1.vel.x -= nx * impulse * w1;
            p1.vel.y -= ny * impulse * w1;
          }

          // Roomba Bumper Bonk: colliding with an opponent while cruising pushes them aside (zero damage)
          const tryRoombaBump = (rider: PlayerState, opp: PlayerState, dirX: number, dirY: number) => {
            if (rider.skillActive !== 'roomba-ride' || isPlantedNow(rider) || opp.hp <= 0 || !this.areEnemies(rider, opp)) return;
            const speed = Math.hypot(rider.vel.x, rider.vel.y);
            if (speed < ROOMBA_RIDE.bumpMinSpeed) return;
            if ((this.roombaBumpCooldown[rider.id][opp.id] ?? 0) > 0) return;

            this.roombaBumpCooldown[rider.id][opp.id] = ROOMBA_RIDE.bumpCooldown;
            rider.roombaBumpCount += 1;
            rider.roombaBumpAge = 0;
            this.interruptRevive(opp, true);

            if (!isPlantedNow(opp)) {
              const kbScale =
                opp.skillActive === 'scratcher-rampage'
                  ? SCRATCHER_RAMPAGE.knockbackTaken
                  : opp.skillActive === 'roomba-ride'
                    ? ROOMBA_RIDE.knockbackTaken
                    : 1;
              const kb = ROOMBA_RIDE.bumpKnockback * kbScale;
              opp.vel.x += dirX * kb;
              opp.vel.y += dirY * kb;
              opp.knockbackVel.x += dirX * kb;
              opp.knockbackVel.y += dirY * kb;
            }
            const mid = { x: (rider.pos.x + opp.pos.x) * 0.5, y: (rider.pos.y + opp.pos.y) * 0.5 };
            this.emit({ type: 'roomba-bump', pos: mid, z: rider.z, rider, hitCat: true });
          };
          tryRoombaBump(p0, p1, nx, ny);
          tryRoombaBump(p1, p0, -nx, -ny);
        }
      }
    }
  }

  /**
   * Spring/Snowball obstacle collision:
   * - Includes all tall/solid unjumpable obstacles (`collidesWithSolidObstacle`).
   * - Also collides with non-passUnder jumpable furniture (flowerbeds, tables, sofas, stumps)
   *   when the projectile is below the furniture top (`obs.surfaceHeight > z`), UNLESS it is an
   *   upward lob intentionally aimed above that surface (`targetZ > obs.surfaceHeight`) or a
   *   high-ground shot launched from at or above that surface (`launchZ >= obs.surfaceHeight`).
   */
  private collidesWithSpringObstacle(
    pos: Vec2,
    radius: number,
    z = 0,
    launchZ?: number,
    targetZ?: number
  ): boolean {
    if (this.collidesWithSolidObstacle(pos, radius, z, launchZ)) return true;
    return this.arena.obstacles.some(
      (obs) =>
        obs.jumpable &&
        !obs.passUnder &&
        obs.surfaceHeight !== undefined &&
        obs.surfaceHeight > z &&
        !(launchZ !== undefined && launchZ >= obs.surfaceHeight) &&
        !(targetZ !== undefined && targetZ > obs.surfaceHeight) &&
        circleIntersectsRect(pos, radius, obs)
    );
  }

  /** Checks collision only against tall/solid unjumpable obstacles. */
  private collidesWithSolidObstacle(
    pos: Vec2,
    radius: number,
    z = 0,
    launchZ?: number
  ): boolean {
    if (
      this.arena.obstacles.some(
        (obs) =>
          !obs.jumpable &&
          !(obs.solidHeight !== undefined && (z > obs.solidHeight || (launchZ !== undefined && launchZ > obs.solidHeight))) &&
          circleIntersectsRect(pos, radius, obs)
      )
    ) {
      return true;
    }
    if (
      this.feeder &&
      !this.arena.waterpark &&
      z <= FEEDER_SOLID_HEIGHT &&
      !(launchZ !== undefined && launchZ > FEEDER_SOLID_HEIGHT)
    ) {
      const fdx = pos.x - this.feeder.pos.x;
      const fdy = pos.y - this.feeder.pos.y;
      const r = radius + this.feeder.bodyRadius;
      if (fdx * fdx + fdy * fdy < r * r) return true;
    }
    return false;
  }

  /**
   * Transitions a flying spring into a persistent collectible floor/tabletop toy.
   * When `scatterSpeed > 0`, it pops off the impact point in a short hop so hit cats
   * don't immediately re-absorb it on the exact impact frame.
   */
  private dropSpringToFloor(
    dart: DartProjectile,
    scatterAngle?: number,
    scatterSpeed = 0
  ): void {
    if (!dart.collectible) {
      dart.alive = false;
      return;
    }
    dart.grounded = true;
    dart.stuckTimer = SPRING_FLOP_TIME;
    dart.groundAge = 0;
    dart.vel.x = 0;
    dart.vel.y = 0;
    const surfZ = getJumpableSurfaceAt(this.arena, dart.pos, 0, dart.z + 10);
    if (scatterSpeed > 0) {
      const ang = scatterAngle ?? dart.angle + Math.PI;
      dart.scatterVel.x = Math.cos(ang) * scatterSpeed;
      dart.scatterVel.y = Math.sin(ang) * scatterSpeed;
      dart.z = Math.max(surfZ + 6, dart.z);
      dart.vz = 155;
      dart.pickupDelay = 0.3;
    } else {
      dart.scatterVel.x = 0;
      dart.scatterVel.y = 0;
      dart.z = surfZ;
      dart.vz = 0;
      dart.pickupDelay = 0.16;
      this.emit({ type: 'spring-flop', pos: dart.pos });
    }
  }

  /** Capped mid-flight tracking for springs, snowballs, water jets, and quick-thrown items. */
  private steerQuickThrow(
    shot: Pick<DartProjectile, 'angle' | 'pos' | 'z' | 'homingTurnedRad'>,
    owner: PlayerState | undefined, range: number, dt: number,
    rateScale = 1,
    coneRad = SPRING_HOMING_CONE_RAD,
    maxBendRad = SPRING_HOMING_MAX_BEND_RAD
  ): PlayerState | null {
    const rate = Math.max(0, this.config.dartHomingTurnRate) * rateScale * Math.PI / 180;
    const remaining = maxBendRad - shot.homingTurnedRad;
    if (!rate || remaining <= 0 || range <= 0) return null;

    let turn = Infinity;
    let bestCat: PlayerState | null = null;
    const consider = (cat: PlayerState) => {
      if (cat.hp <= 0 || (owner && !this.areEnemies(owner, cat))) return;
      if (cat.jumpPhase === 'airborne' && cat.z + CAT_AIRBORNE_PAW_TUCK > shot.z + SPRING_VERTICAL_HALF_HEIGHT + 4) return;
      const dx = cat.pos.x - shot.pos.x, dy = cat.pos.y - shot.pos.y;
      const distance = Math.hypot(dx, dy);
      if (distance <= 14 || distance > range) return;
      const diff = normalizeAngle(Math.atan2(dy, dx) - shot.angle);
      if (Math.abs(diff) <= coneRad && Math.abs(diff) < Math.abs(turn) &&
          this.hasClearSpringLOS(shot.pos, cat.pos, Math.max(0, shot.z - SPRING_CRUISE_HEIGHT), cat.z)) {
        turn = diff;
        bestCat = cat;
      }
    };
    for (const cat of this.players) consider(cat);
    for (const clone of this.shadowClones) if (clone.alive) consider(clone.state);
    if (!bestCat || !Number.isFinite(turn) || turn === 0) return null;

    const limit = Math.min(rate * dt, remaining);
    const delta = Math.max(-limit, Math.min(limit, turn));
    shot.angle = normalizeAngle(shot.angle + delta);
    shot.homingTurnedRad += Math.abs(delta);
    return bestCat;
  }

  /** Computes actual impact damage for a projectile, applying the low-to-high penalty for Toy Springs. */
  private effectiveDartDamage(dart: DartProjectile, targetZ: number): number {
    if (dart.waterJet || dart.snowball || dart.waterParkJet) return dart.damage;
    const launchZ = dart.launchZ ?? Math.max(0, dart.z - SPRING_CRUISE_HEIGHT);
    return dart.damage * getSpringUphillDamageMult(launchZ, targetZ);
  }

  /** Detonates an oversized Mega Shot projectile in an AOE shockwave (damaging/knocking back nearby enemies, clones, kayaks, boxes & bombs). */
  private detonateMegaShot(
    dart: DartProjectile,
    excludePlayerId: PlayerId | null = null,
    excludeBoatId: number | null = null
  ): void {
    const owner = this.players[dart.ownerId];
    const r = MEGA_SHOT_BLAST_RADIUS;
    const blastPos = { x: dart.pos.x, y: dart.pos.y };

    this.emit({ type: 'mega-blast', pos: blastPos, z: dart.z, radius: r, owner });
    if (dart.waterParkJet) {
      const z = this.arena.waterpark ? getWaterElevation(this.arena, blastPos, this.whirlpoolState) : 0;
      this.waterPark.spawnWaterSplash(blastPos, 54, 'jet-hit', z);
    }

    const handledInBoat = new Set<PlayerId>();
    if (excludePlayerId !== null) handledInBoat.add(excludePlayerId);

    // Water Park: push & splash nearby enemy kayaks inside the blast radius
    this.waterPark.handleMegaShotSplash(dart, blastPos, owner, r, excludeBoatId, handledInBoat);

    // Splash enemy cats inside the AOE shockwave (no self-damage or friendly fire!)
    for (const p of this.players) {
      if (p.hp <= 0 || p.tunnelState || handledInBoat.has(p.id)) continue;
      if (!this.areEnemyIds(dart.ownerId, p.id)) continue;
      if (this.arena.waterpark && p.waterpark && p.waterpark.kayakId !== null) continue;
      if (Math.abs(p.z - dart.z) > 68) continue;
      const dx = p.pos.x - blastPos.x;
      const dy = p.pos.y - blastPos.y;
      const dist = Math.hypot(dx, dy);
      const maxReach = r + p.radius;
      if (dist > maxReach) continue;
      const falloff = 0.5 + 0.5 * (1 - dist / maxReach);
      const nd = dist > 1e-3 ? dist : 1;
      const kb = MEGA_SHOT_SPLASH_KNOCKBACK * falloff;
      if (p.bath) {
        soakBath(p, 1, dart.ownerId);
      }
      this.damagePlayer(
        p,
        this.effectiveDartDamage(dart, p.z) * MEGA_SHOT_SPLASH_DAMAGE_FRAC * falloff,
        (dx / nd) * kb,
        (dy / nd) * kb,
        'spring',
        owner
      );
      if (p.bath && !p.hp) p.bath.killedBy = dart.ownerId;
      if (p.waterpark && !p.hp) p.waterpark.killedBy = dart.ownerId;
    }

    // Pop nearby enemy Shadow Clones
    for (const cl of this.shadowClones) {
      if (!cl.alive || !this.areEnemyIds(dart.ownerId, cl.ownerId)) continue;
      if (Math.abs(cl.state.z - dart.z) > 68) continue;
      const dx = cl.state.pos.x - blastPos.x;
      const dy = cl.state.pos.y - blastPos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > r + cl.state.radius) continue;
      const nd = dist > 1e-3 ? dist : 1;
      this.damageShadowClone(
        cl,
        this.effectiveDartDamage(dart, cl.state.z) * MEGA_SHOT_SPLASH_DAMAGE_FRAC,
        (dx / nd) * MEGA_SHOT_SPLASH_KNOCKBACK,
        (dy / nd) * MEGA_SHOT_SPLASH_KNOCKBACK,
        'spring',
        owner
      );
    }

    // Chain-detonate nearby water balloons & smash nearby mystery boxes at matching elevation!
    if (dart.z <= 58) {
      const blastBombs = this.bombs.filter(
        (b) => Math.hypot(b.pos.x - blastPos.x, b.pos.y - blastPos.y) <= r + b.radius
      );
      for (const b of blastBombs) {
        this.detonateBombById(b.id);
      }
    }
    const blastBoxes = this.boxes.filter(
      (box) =>
        Math.abs(dart.z - (box.z ?? 0)) <= 58 &&
        Math.hypot(box.pos.x - blastPos.x, box.pos.y - blastPos.y) <= r + box.radius
    );
    for (const box of blastBoxes) {
      this.breakBox(box, owner);
    }
  }

  private updateDarts(dt: number): void {
    for (const dart of this.darts) {
      if (!dart.alive) continue;
      dart.sinceBounce += dt;

      if (dart.grounded) {
        dart.groundAge += dt;
        dart.stuckTimer = Math.max(0, dart.stuckTimer - dt);
        dart.pickupDelay = Math.max(0, dart.pickupDelay - dt);

        // Short hop & slide when popped off an impact, clamped safely inside solid walls
        const scSpd = Math.hypot(dart.scatterVel.x, dart.scatterVel.y);
        if (scSpd > 1) {
          const nx = dart.pos.x + dart.scatterVel.x * dt;
          const ny = dart.pos.y + dart.scatterVel.y * dt;
          const hitR = dart.radius + 3;
          if (!this.collidesWithSolidObstacle({ x: nx, y: dart.pos.y }, hitR)) {
            dart.pos.x = nx;
          } else {
            dart.scatterVel.x *= -0.45;
          }
          if (!this.collidesWithSolidObstacle({ x: dart.pos.x, y: ny }, hitR)) {
            dart.pos.y = ny;
          } else {
            dart.scatterVel.y *= -0.45;
          }
          const damp = Math.exp(-7.5 * dt);
          dart.scatterVel.x *= damp;
          dart.scatterVel.y *= damp;
        } else {
          dart.scatterVel.x = 0;
          dart.scatterVel.y = 0;
        }

        // Settle vertically onto floor or furniture surface
        const surfZ = getJumpableSurfaceAt(this.arena, dart.pos, 0, dart.z + 10);
        if (dart.z > surfZ || dart.vz > 0) {
          dart.vz -= 980 * dt;
          dart.z += dart.vz * dt;
          if (dart.z <= surfZ) {
            dart.z = surfZ;
            dart.vz = 0;
            this.emit({ type: 'spring-flop', pos: dart.pos });
          }
        } else {
          dart.z = surfZ;
        }

        // Auto-pickup on touch for any alive cat carrying fewer than SPRING_MAX_CARRY
        if (dart.pickupDelay <= 0) {
          let picker: PlayerState | null = null;
          let bestDist = Infinity;
          for (const p of this.players) {
            if (p.hp <= 0 || p.springs >= SPRING_MAX_CARRY) continue;
            if (Math.abs(p.z - dart.z) > SPRING_PICKUP_MAX_VERTICAL_DIFF) continue;
            const extraReach =
              p.skillActive === 'roomba-ride' ? ROOMBA_RIDE.springSuctionBonus : 0;
            const d = Math.hypot(p.pos.x - dart.pos.x, p.pos.y - dart.pos.y);
            if (d <= p.radius + dart.radius + SPRING_PICKUP_EXTRA_REACH + extraReach && d < bestDist) {
              bestDist = d;
              picker = p;
            }
          }
          if (picker) {
            picker.springs = Math.min(SPRING_MAX_CARRY, picker.springs + 1);
            picker.emptySpringFlashTimer = 0;
            dart.alive = false;
            this.emit({ type: 'spring-pickup', pos: dart.pos, z: dart.z, picker });
          }
        }
        continue;
      }

      // Sub-step fast springs so they never tunnel through thin walls or players
      const subSteps = 3;
      const subDt = dt / subSteps;

      for (let s = 0; s < subSteps; s++) {
        const owner = this.players[dart.ownerId];
        const dartSpd = Math.hypot(dart.vel.x, dart.vel.y) || 1;

        const usesSpringTracking = !dart.waterParkJet && !dart.waterJet;
        let steeredCat: PlayerState | null = null;
        if (!dart.waterParkJet && !dart.hasBounced) {
          if (usesSpringTracking) {
            // Toy Springs and Snowballs share the exact same tracking on both quick and charged throws!
            const c = dart.precision ? Math.max(0, Math.min(1, dart.charge ?? 0)) : 0;
            steeredCat = this.steerQuickThrow(
              dart, owner, dart.maxRange, subDt,
              1 + 0.4 * c,
              SPRING_HOMING_CONE_RAD * (1 + 0.2 * c),
              SPRING_HOMING_MAX_BEND_RAD * (1 + 0.35 * c)
            );
          } else if (!dart.precision) {
            steeredCat = this.steerQuickThrow(
              dart, owner, dart.maxRange, subDt,
              SECONDARY_HOMING_RATE_SCALE,
              SECONDARY_HOMING_CONE_RAD,
              SECONDARY_HOMING_MAX_BEND_RAD
            );
          }
        }
        if (steeredCat) {
          dart.vel.x = Math.cos(dart.angle) * dartSpd;
          dart.vel.y = Math.sin(dart.angle) * dartSpd;
          if (steeredCat.jumpPhase !== 'airborne') {
            const dToCat = Math.hypot(steeredCat.pos.x - dart.pos.x, steeredCat.pos.y - dart.pos.y);
            dart.targetZ = steeredCat.z + SPRING_CRUISE_HEIGHT;
            dart.elevationDist = Math.min(dart.elevationDist, dart.distanceTraveled + Math.max(8, dToCat));
          }
        }

        const prevX = dart.pos.x;
        const prevY = dart.pos.y;
        const prevZ = dart.z;
        const stepX = dart.vel.x * subDt;
        const stepY = dart.vel.y * subDt;
        dart.pos.x += stepX;
        dart.pos.y += stepY;
        dart.distanceTraveled += Math.hypot(stepX, stepY);

        if (dart.distanceTraveled >= dart.maxRange) {
          if (dart.megaShot) {
            dart.alive = false;
            this.detonateMegaShot(dart);
          } else {
            this.dropSpringToFloor(dart);
            this.emit({
              type: 'spring-end-range',
              pos: dart.pos,
              z: dart.z,
              color: dart.color,
              snowball: Boolean(dart.snowball),
            });
          }
          break;
        }

        // Smooth 3D elevation: follow launch-locked target height (floor <-> sofa/table/high perch),
        // clear jumpable furniture (and short solids launched over from high ground) along the way,
        // dive cleanly below pass-under bridges/decks when targeting the ground, and NEVER chase mid-air jumps!
        const descending = !dart.hasBounced && dart.targetZ < dart.z - 2;
        const ignorePassUnderAbove = descending ? dart.targetZ + 12 : undefined;
        let surfaceHere = getJumpableSurfaceAt(
          this.arena,
          dart.pos,
          this.arena.bath ? 4 : descending ? 0 : 4,
          dart.z + 10,
          ignorePassUnderAbove
        );
        if (!dart.hasBounced && dart.launchZ !== undefined) {
          for (const obs of this.arena.obstacles) {
            if (
              !obs.jumpable &&
              obs.solidHeight !== undefined &&
              dart.launchZ > obs.solidHeight &&
              obs.solidHeight > surfaceHere &&
              onFootprint(dart.pos, obs, 4)
            ) {
              surfaceHere = obs.solidHeight;
            }
          }
          if (
            this.feeder &&
            !this.arena.waterpark &&
            dart.launchZ > FEEDER_SOLID_HEIGHT &&
            FEEDER_SOLID_HEIGHT > surfaceHere &&
            Math.hypot(dart.pos.x - this.feeder.pos.x, dart.pos.y - this.feeder.pos.y) <=
              this.feeder.bodyRadius + 4
          ) {
            surfaceHere = FEEDER_SOLID_HEIGHT;
          }
        }
        if (this.arena.bath && surfaceHere >= dart.z) {
          dart.alive = false;
          if (dart.megaShot) {
            this.detonateMegaShot(dart);
          } else {
            this.emit({
              type: 'water-jet-burst',
              pos: dart.pos,
              z: dart.z,
              color: dart.color,
              powerShot: Boolean(dart.powerShot),
              hitCat: false,
            });
          }
          break;
        }
        // Only lift over jumpable furniture when the spring is already above its top (e.g. leaving
        // high ground) or intentionally climbing up to an elevated target; flat ground shots below
        // a flowerbed/table height must collide & bounce instead of clipping through!
        const canClearSurface =
          dart.z >= surfaceHere || (!dart.hasBounced && dart.targetZ > surfaceHere);
        const effSurfaceHere = canClearSurface ? surfaceHere : 0;
        const minClearZ = effSurfaceHere + (descending && effSurfaceHere > 0 ? 6 : SPRING_CRUISE_HEIGHT);
        const remainingElevDist = dart.elevationDist - dart.distanceTraveled;

        if (!dart.hasBounced && dart.distanceTraveled <= dart.elevationDist + 24) {
          const desiredZ = Math.max(minClearZ, dart.targetZ);
          const effRemDist = remainingElevDist > 0 ? Math.max(4, remainingElevDist) : 4;
          const remTime = Math.max(subDt, effRemDist / Math.max(120, dartSpd));
          const reqVz = Math.max(
            -MAX_SPRING_VZ,
            Math.min(MAX_SPRING_VZ, (desiredZ - dart.z) / remTime)
          );
          if (Math.abs(reqVz) > 460 || remainingElevDist <= 10) {
            // Steep high-to-low / low-to-high shots need immediate vertical response so springs
            // clearing a high ledge dive cleanly into close enemies instead of sailing overhead.
            dart.vz = reqVz;
          } else {
            dart.vz += (reqVz - dart.vz) * Math.min(1, subDt * 24);
          }
          dart.z += dart.vz * subDt;
          // Prevent overshooting desiredZ and always lift smoothly over furniture tops
          if (
            (prevZ <= desiredZ && dart.z > desiredZ) ||
            (prevZ >= desiredZ && dart.z < desiredZ)
          ) {
            dart.z = desiredZ;
            dart.vz *= 0.25;
          }
          if (dart.z < minClearZ) {
            dart.z += (minClearZ - dart.z) * Math.min(1, subDt * 22);
            dart.vz = (dart.z - prevZ) / Math.max(1e-4, subDt);
          }
        } else {
          const holdTarget =
            !dart.hasBounced && dart.distanceTraveled <= dart.elevationDist + 45;
          const desiredZ = holdTarget
            ? Math.max(minClearZ, dart.targetZ)
            : Math.max(minClearZ, SPRING_CRUISE_HEIGHT);
          const rate = dart.z < minClearZ ? 20 : holdTarget ? 12 : 6;
          dart.z += (desiredZ - dart.z) * Math.min(1, subDt * rate);
          dart.vz = (dart.z - prevZ) / Math.max(1e-4, subDt);
        }

        // Hit a Backyard Lawn Sprinkler turret? Activate or reverse its spin and bounce the spring!
        if (this.sprinklers.length > 0 && dart.z < 52) {
          let hitSp = false;
          for (const sp of this.sprinklers) {
            const sdist = Math.hypot(sp.pos.x - dart.pos.x, sp.pos.y - dart.pos.y);
            if (sdist <= BACKYARD.sprinkler.turretRadius + dart.radius + BACKYARD.sprinkler.springHitPad) {
              const outcome = triggerSprinklerHit(this.arena, sp, dart.ownerId, dart.vel.x, dart.vel.y, () => this.rand());
              if (outcome) {
                this.emit({ type: 'sprinkler-hit', pos: sp.pos, outcome, fromDart: true });
              }
              const backAng = Math.atan2(dart.pos.y - sp.pos.y, dart.pos.x - sp.pos.x);
              this.dropSpringToFloor(dart, backAng, 130);
              hitSp = true;
              break;
            }
          }
          if (hitSp) break;
        }

        // Hit a tall/solid obstacle? Ricochet while bounces remain, otherwise flop to the surface
        const hitR = dart.radius * 0.7;
        if (dart.waterParkJet) {
          if (this.waterPark.handleWaterParkJetStep(dart, hitR)) break;
        } else if (
          this.collidesWithSpringObstacle(
            dart.pos,
            hitR,
            dart.z,
            dart.hasBounced ? undefined : dart.launchZ,
            dart.hasBounced ? undefined : dart.targetZ
          )
        ) {
          if (dart.megaShot) {
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            dart.alive = false;
            this.detonateMegaShot(dart);
          } else if (dart.bouncesLeft > 0) {
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            this.reflectSpring(
              dart.pos,
              stepX,
              stepY,
              hitR,
              dart.vel,
              dart.z,
              dart.hasBounced ? undefined : dart.launchZ,
              dart.hasBounced ? undefined : dart.targetZ
            );
            dart.angle = Math.atan2(dart.vel.y, dart.vel.x);
            dart.bouncesLeft -= 1;
            dart.hasBounced = true;
            dart.sinceBounce = 0;
            dart.targetZ = SPRING_CRUISE_HEIGHT;
            this.emit({ type: 'spring-bounce', pos: dart.pos, z: dart.z, burst: true });
          } else {
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            this.dropSpringToFloor(dart);
            this.emit({ type: 'spring-wall-stop', pos: dart.pos, z: dart.z, snowball: Boolean(dart.snowball) });
          }
          break;
        }

        // Hit a cat? 3D check (generous horizontal radius + vertical height overlap so jumps dodge!)
        // Living opponents always count; after a ricochet the thrower can bonk themself too.
        const victim = this.players.find(
          (p) =>
            p.hp > 0 &&
            !p.tunnelState &&
            !(dart.waterParkJet && p.waterpark && p.waterpark.kayakId !== null) &&
            (p.id === dart.ownerId ? dart.hasBounced : this.areEnemyIds(dart.ownerId, p.id)) &&
            Math.hypot(p.pos.x - dart.pos.x, p.pos.y - dart.pos.y) <=
              p.radius + dart.radius + DART_CAT_HIT_EXTRA &&
            this.isSpringAtCatHeight(dart, p)
        );
        if (victim) {
          dart.alive = false;
          const speed = Math.hypot(dart.vel.x, dart.vel.y) || 1;
          const hitVx = dart.vel.x / speed;
          const hitVy = dart.vel.y / speed;
          const impact =
            (victim.bath
              ? BATH.impact * (dart.powerShot ? BATH.power.impact : 1)
              : dart.waterParkJet
                ? 145
                : 210) * (dart.megaShot ? MEGA_SHOT_KNOCKBACK_MULT : 1);
          if (victim.bath) {
            soakBath(victim, dart.powerShot || dart.megaShot ? BATH.power.wet : 1, dart.ownerId);
            this.emit({
              type: 'water-jet-burst',
              pos: dart.pos,
              z: dart.z,
              color: dart.color,
              powerShot: Boolean(dart.powerShot),
              hitCat: true,
            });
          } else if (dart.snowball) {
            this.emit({ type: 'snowball-splat', pos: dart.pos, z: dart.z, size: 'hit' });
          } else if (dart.waterParkJet && victim.waterpark) {
            this.emit({
              type: 'water-jet-burst',
              pos: dart.pos,
              z: dart.z,
              color: dart.color,
              powerShot: Boolean(dart.powerShot),
              hitCat: true,
              waterPark: true,
            });
          }
          this.damagePlayer(
            victim,
            this.effectiveDartDamage(dart, victim.z),
            hitVx * impact,
            hitVy * impact,
            'spring',
            this.players[dart.ownerId]
          );
          if (victim.bath && !victim.hp) victim.bath.killedBy = dart.ownerId;
          if (victim.waterpark && !victim.hp) victim.waterpark.killedBy = dart.ownerId;
          if (dart.megaShot) {
            this.detonateMegaShot(dart, victim.id);
          }
          break;
        }

        // Hit an enemy Shadow Clone? Shatters the decoy & consumes the spring just like a real hit!
        const hitClone = this.shadowClones.find(
          (cl) =>
            cl.alive &&
            (cl.ownerId === dart.ownerId ? dart.hasBounced : this.areEnemyIds(dart.ownerId, cl.ownerId)) &&
            Math.hypot(cl.state.pos.x - dart.pos.x, cl.state.pos.y - dart.pos.y) <=
              cl.state.radius + dart.radius + DART_CAT_HIT_EXTRA &&
            this.isSpringAtCatHeight(dart, cl.state)
        );
        if (hitClone) {
          dart.alive = false;
          const speed = Math.hypot(dart.vel.x, dart.vel.y) || 1;
          const hitVx = dart.vel.x / speed;
          const hitVy = dart.vel.y / speed;
          this.damageShadowClone(
            hitClone,
            this.effectiveDartDamage(dart, hitClone.state.z),
            hitVx * 210,
            hitVy * 210,
            'spring',
            this.players[dart.ownerId]
          );
          if (dart.megaShot) {
            this.detonateMegaShot(dart);
          }
          break;
        }

        // Hit a floor water balloon? Pop it (springs cruising high over furniture fly cleanly above)
        if (dart.z <= 42) {
          const hitBomb = this.bombs.find(
            (b) =>
              Math.hypot(b.pos.x - dart.pos.x, b.pos.y - dart.pos.y) <=
              b.radius + dart.radius
          );
          if (hitBomb) {
            dart.alive = false;
            this.detonateBombById(hitBomb.id);
            if (dart.megaShot) {
              this.detonateMegaShot(dart);
            }
            break;
          }
        }

        // Hit a breakable mystery box (ground or elevated canopy)? Smash it open and drop the spring nearby
        const hitBox = this.boxes.find(
          (box) =>
            Math.abs(dart.z - (box.z ?? 0)) <= 42 &&
            Math.hypot(box.pos.x - dart.pos.x, box.pos.y - dart.pos.y) <=
              box.radius + dart.radius + 4
        );
        if (hitBox) {
          if (dart.megaShot) {
            dart.alive = false;
            this.breakBox(hitBox, this.players[dart.ownerId]);
            this.detonateMegaShot(dart);
          } else {
            const bounceAng = dart.angle + Math.PI + (this.rand() - 0.5) * 0.9;
            this.dropSpringToFloor(dart, bounceAng, 135);
            if (dart.snowball) {
              this.emit({ type: 'snowball-splat', pos: dart.pos, z: dart.z, size: 'box' });
            }
            this.breakBox(hitBox, this.players[dart.ownerId]);
          }
          break;
        }
      }
    }

    this.darts = this.darts.filter((d) => d.alive);

    // Periodic probabilistic floor Toy Spring spawner so missed/consumed springs stay replenished
    if (this.arena.bath || this.arena.snowBackyard || this.arena.waterpark) return;
    this.springSpawnTimer -= dt;
    if (this.springSpawnTimer <= 0) {
      this.springSpawnTimer = SPRING_SPAWN_INTERVAL;
      const floorSprings = this.darts.filter((d) => d.grounded && d.collectible).length;
      const carriedSprings = this.players.reduce((sum, p) => sum + (p.hp > 0 ? p.springs : 0), 0);
      const totalSprings = carriedSprings + this.darts.filter((d) => d.collectible).length;
      const extraTreehouseCap = this.arena.treehouse ? 6 : 0;
      const maxFloor = Math.max(MAX_FLOOR_SPRINGS, Math.ceil(this.players.length * 1.1)) + extraTreehouseCap;
      const maxTotal = Math.max(MAX_TOTAL_SPRINGS_IN_ARENA, this.players.length * 2 + 2) + extraTreehouseCap;
      if (
        floorSprings < maxFloor &&
        totalSprings < maxTotal &&
        this.rand() < SPRING_SPAWN_CHANCE
      ) {
        const canopyZ = this.arena.treehouse?.canopyZ ?? 0;
        const canopySprings = canopyZ > 0
          ? this.darts.filter((d) => d.grounded && d.collectible && d.z >= canopyZ - 20).length
          : 0;
        if (canopyZ > 0 && canopySprings < 4 && this.rand() < 0.5) {
          this.trySpawnCanopySpring();
        } else {
          this.trySpawnFloorSpring();
        }
      }
    }
  }

  private spawnInitialTreehouseSprings(): void {
    spawnInitialTreehouseSpringsCore(this.coreCtx);
  }

  private trySpawnCanopySpring(): DartProjectile | null {
    return trySpawnCanopySpringCore(this.coreCtx);
  }

  private trySpawnFloorSpring(): DartProjectile | null {
    const pad = 80;
    for (let attempt = 0; attempt < 45; attempt++) {
      const candidate: Vec2 = {
        x: pad + this.rand() * (this.arena.width - pad * 2),
        y: pad + this.rand() * (this.arena.height - pad * 2),
      };
      if (outsideArena(this.arena, candidate, 36)) continue;
      if (this.arena.obstacles.some((obs) => circleIntersectsRect(candidate, DART_RADIUS + 20, obs))) {
        continue;
      }
      if (this.isNearFeeder(candidate, DART_RADIUS + 24)) continue;
      if (this.players.some((p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 110)) {
        continue;
      }
      if (this.bombs.some((b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 65)) {
        continue;
      }
      if (this.darts.some((d) => d.grounded && Math.hypot(d.pos.x - candidate.x, d.pos.y - candidate.y) < 85)) {
        continue;
      }
      const ownerId: PlayerId = Math.floor(this.rand() * this.players.length);
      const spring: DartProjectile = {
        id: this.nextEntityId++,
        ownerId,
        color: this.players[ownerId].color,
        pos: candidate,
        z: 14,
        vz: 130,
        targetZ: 0,
        elevationDist: 0,
        vel: { x: 0, y: 0 },
        angle: this.visualRand() * Math.PI * 2,
        precision: false,
        homingTurnedRad: 0,
        distanceTraveled: 0,
        maxRange: this.config.dartRange,
        damage: this.config.dartDamage,
        radius: DART_RADIUS,
        bouncesLeft: 0,
        hasBounced: false,
        sinceBounce: 99,
        stuckTimer: SPRING_FLOP_TIME,
        grounded: true,
        collectible: true,
        pickupDelay: 0.25,
        groundAge: 0,
        scatterVel: { x: 0, y: 0 },
        alive: true,
      };
      this.darts.push(spring);
      this.emit({ type: 'spring-flop', pos: candidate, z: 12, spawnSparkle: true });
      return spring;
    }
    return null;
  }

  private updateBombs(dt: number): void {
    // Periodic bomb / sea mine spawner (sparse on Water Park!)
    const maxAllowed = this.arena.waterpark
      ? Math.min(
          this.config.maxBombs,
          this.arena.size === 'large' ? WATERPARK.mines.maxLarge : WATERPARK.mines.maxSmall
        )
      : this.config.maxBombs;
    const spawnInterval = this.arena.waterpark
      ? Math.max(WATERPARK.mines.spawnInterval, this.config.bombSpawnInterval)
      : this.config.bombSpawnInterval;
    if (maxAllowed > 0) {
      this.bombSpawnTimer -= dt;
      if (this.bombSpawnTimer <= 0) {
        this.bombSpawnTimer = spawnInterval;
        if (this.bombs.length < maxAllowed) {
          const spawned = this.trySpawnBomb();
          if (spawned) this.emit({ type: 'bomb-spawn', pos: spawned.pos });
        }
      }
    }

    for (const b of this.bombs) {
      b.spawnAnimTimer = Math.max(0, b.spawnAnimTimer - dt);
      b.pulsePhase += dt * 4.5;
    }

    // Check contact with floor water balloons (or floating Sea Mines vs Kayak hulls on Water Park!)
    const triggeredIds: number[] = [];
    for (const bomb of this.bombs) {
      if (this.arena.waterpark) {
        if (this.waterPark.isMineTriggeredByKayak(bomb)) {
          triggeredIds.push(bomb.id);
          continue;
        }
      } else {
        for (const p of this.players) {
          if (p.hp <= 0 || p.z >= 34) continue;
          const dist = Math.hypot(p.pos.x - bomb.pos.x, p.pos.y - bomb.pos.y);
          if (dist <= p.radius + bomb.radius) {
            triggeredIds.push(bomb.id);
            break;
          }
        }
      }
    }

    for (const id of triggeredIds) {
      this.detonateBombById(id);
    }
  }

  private detonateBombById(bombId: number): void {
    const index = this.bombs.findIndex((b) => b.id === bombId);
    if (index === -1) return;
    const [bomb] = this.bombs.splice(index, 1);
    if (!bomb) return;

    const blastRadius = this.config.bombBlastRadius;
    this.emit({ type: 'bomb-explode', pos: bomb.pos, radius: blastRadius });

    if (this.arena.waterpark) {
      this.waterPark.detonateMine(bomb, blastRadius);
    } else {
      // Damage & knockback players inside 3D splash dome (splashes floor & adjacent table/bed cats!)
      for (const p of this.players) {
        if (p.hp <= 0 || p.z > 76) continue;
        const dx = p.pos.x - bomb.pos.x;
        const dy = p.pos.y - bomb.pos.y;
        const dist = Math.hypot(dx, dy);
        const maxHitDist = blastRadius + p.radius;

        if (dist <= maxHitDist) {
          const innerCore = bomb.radius + p.radius + 14;
          const falloff =
            dist <= innerCore
              ? 1
              : Math.max(
                  0.55,
                  1 -
                    ((dist - innerCore) / Math.max(1, maxHitDist - innerCore)) *
                      0.45
                );
          const dmg = this.config.bombDamage * falloff;
          const nx = dist > 1 ? dx / dist : Math.cos(p.facingAngle + Math.PI);
          const ny = dist > 1 ? dy / dist : Math.sin(p.facingAngle + Math.PI);
          this.damagePlayer(p, dmg, nx * 420 * falloff, ny * 420 * falloff, 'balloon');
        }
      }
    }

    // Water balloon splash also shatters Shadow Clones inside the blast dome
    for (const clone of this.shadowClones) {
      if (!clone.alive) continue;
      const c = clone.state;
      if (c.z > 76) continue;
      const dx = c.pos.x - bomb.pos.x;
      const dy = c.pos.y - bomb.pos.y;
      const dist = Math.hypot(dx, dy);
      const maxHitDist = blastRadius + c.radius;
      if (dist <= maxHitDist) {
        const innerCore = bomb.radius + c.radius + 14;
        const falloff =
          dist <= innerCore
            ? 1
            : Math.max(0.55, 1 - ((dist - innerCore) / Math.max(1, maxHitDist - innerCore)) * 0.45);
        const nx = dist > 1 ? dx / dist : Math.cos(c.facingAngle + Math.PI);
        const ny = dist > 1 ? dy / dist : Math.sin(c.facingAngle + Math.PI);
        this.damageShadowClone(clone, this.config.bombDamage * falloff, nx * 420 * falloff, ny * 420 * falloff, 'balloon');
      }
    }

    // Sympathetic chain-detonation for bombs right next to this blast
    const chainIds = this.bombs
      .filter(
        (other) =>
          Math.hypot(other.pos.x - bomb.pos.x, other.pos.y - bomb.pos.y) <=
          blastRadius * 0.85
      )
      .map((other) => other.id);

    for (const cid of chainIds) {
      this.detonateBombById(cid);
    }
  }

  private trySpawnBomb(): BombEntity | null {
    const pad = 65;
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate: Vec2 = {
        x: pad + this.rand() * (this.arena.width - pad * 2),
        y: pad + this.rand() * (this.arena.height - pad * 2),
      };
      if (outsideArena(this.arena, candidate, 36)) continue;

      // Avoid obstacles
      const hitsObstacle = this.arena.obstacles.some((obs) =>
        circleIntersectsRect(candidate, BOMB_RADIUS + 14, obs)
      );
      if (hitsObstacle) continue;

      // Avoid spawning directly on top of players
      const nearPlayer = this.players.some(
        (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 115
      );
      if (nearPlayer) continue;

      // Avoid overlapping other bombs or treat sticks
      const nearBomb = this.bombs.some(
        (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS * 3.2
      );
      if (nearBomb) continue;
      const nearTreat = this.treats.some(
        (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < BOMB_RADIUS + TREAT_RADIUS + 26
      );
      if (nearTreat) continue;
      const nearBox = this.boxes.some(
        (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < BOMB_RADIUS + BOX_RADIUS + 26
      );
      if (nearBox) continue;
      if (this.isNearFeeder(candidate, BOMB_RADIUS + 34)) continue;
      if (this.arena.waterpark && !this.waterPark.isSpotClearForBomb(candidate)) continue;

      const bomb: BombEntity = {
        id: this.nextEntityId++,
        pos: candidate,
        radius: BOMB_RADIUS,
        spawnAnimTimer: 0.25,
        pulsePhase: this.visualRand() * Math.PI * 2,
      };
      this.bombs.push(bomb);
      return bomb;
    }
    return null;
  }

  private isNearFeeder(pt: Vec2, extraPad: number): boolean {
    if (this.feeder) {
      const distBody = Math.hypot(pt.x - this.feeder.pos.x, pt.y - this.feeder.pos.y);
      if (distBody < this.feeder.bodyRadius + extraPad) return true;
      const distBowl = Math.hypot(pt.x - this.feeder.bowlPos.x, pt.y - this.feeder.bowlPos.y);
      if (distBowl < this.feeder.bowlRadius + extraPad) return true;
    }
    // Keep floor boxes, treats, bombs and springs cleanly off playground hammocks & tunnels.
    if (this.arena.trampolines) {
      for (const tr of this.arena.trampolines) {
        if (Math.hypot(pt.x - tr.pos.x, pt.y - tr.pos.y) < tr.radius + extraPad) return true;
      }
    }
    if (this.arena.tunnels) {
      for (const tn of this.arena.tunnels) {
        for (let k = 0; k <= 14; k++) {
          const sample = evalTunnelPos(tn, k / 14);
          if (Math.hypot(pt.x - sample.x, pt.y - sample.y) < tn.radius + extraPad) return true;
        }
      }
    }
    if (this.seesaws.length > 0) {
      for (const s of this.seesaws) {
        if (
          Math.hypot(pt.x - s.config.pivot.x, pt.y - s.config.pivot.y) <
          s.config.armLength + s.config.padRadius + extraPad
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private restockTreats(initial: boolean): void {
    // Treehouse Park removes ground Cat Grass so canopy Cat Cans are the sole food/healing prize!
    if (this.arena.treehouse) return;
    const base = Math.round(this.config.maxTreats);
    if (base <= 0) return;
    const refill = Math.floor(this.extraFoodPlayers() / 2);
    const limit = base + refill;
    // When players are knocked out, leave existing sticks alone until eaten.
    const count = initial ? limit : Math.min(refill, limit - this.treats.length);
    for (let i = 0; i < count; i++) {
      const treat = this.trySpawnTreat();
      if (treat && !initial) this.emit({ type: 'treat-spawn', pos: treat.pos });
    }
  }

  private updateTreats(dt: number): void {
    for (const treat of this.treats) {
      treat.spawnAnimTimer = Math.max(0, treat.spawnAnimTimer - dt);
      treat.openAnimTimer = Math.max(0, treat.openAnimTimer - dt);
      treat.pulsePhase += dt * (treat.opened ? 3.8 : 2.6);
    }

    // Remove completely eaten treat sticks
    this.treats = this.treats.filter((t) => t.amount > 0.01);
    this.treatRefillTimer -= dt;
    if (this.treatRefillTimer <= 1e-9) {
      this.treatRefillTimer += TREAT_REFILL_INTERVAL;
      this.restockTreats(false);
    }
  }

  private updateFeeder(dt: number): void {
    const f = this.feeder;
    if (!f) return;

    f.emptyClinkTimer = Math.max(0, f.emptyClinkTimer - dt);
    f.pulsePhase += dt * (f.dispenseTimer > 0 ? 7.5 : f.amount > 0.01 ? 3.2 : 1.8);

    // 1. Active dispensing sequence: 2.0s mechanical turntable spin-up, then kibble pellets pour into the bowl
    if (f.dispenseTimer > 0) {
      const prevElapsed = f.dispenseDuration - f.dispenseTimer;
      f.dispenseTimer = Math.max(0, f.dispenseTimer - dt);
      const nextElapsed = f.dispenseDuration - f.dispenseTimer;

      // Trigger the kibble-clatter sound & sparkle right as the chute opens and pellets begin falling
      if (prevElapsed < FEEDER_POUR_START && nextElapsed >= FEEDER_POUR_START) {
        this.emit({ type: 'feeder-dispense', pos: f.bowlPos });
      }

      // Pour food continuously during the active cascade window [FEEDER_POUR_START .. FEEDER_POUR_END]
      const overlapStart = Math.max(prevElapsed, FEEDER_POUR_START);
      const overlapEnd = Math.min(nextElapsed, FEEDER_POUR_END);
      if (overlapEnd > overlapStart && f.dispensePendingFood > 0) {
        // Keep the portion fixed at motor start even if the player count changes mid-pour.
        const pourFraction = (overlapEnd - overlapStart) / (FEEDER_POUR_END - overlapStart);
        const addNow = f.dispensePendingFood * pourFraction;
        f.dispensePendingFood = Math.max(0, f.dispensePendingFood - addNow);
        f.amount = Math.min(f.maxAmount, f.amount + addNow);

        // Appetizing golden kibble sparkles while pouring into the bowl
        this.feederPourParticleTimer -= dt;
        if (this.feederPourParticleTimer <= 0) {
          this.feederPourParticleTimer = 0.09;
          this.emit({ type: 'feeder-pour-particle', pos: f.bowlPos });
        }
      }

      // Flush any rounding remainder when the dispense sequence completes
      if (f.dispenseTimer <= 0) {
        if (f.dispensePendingFood > 0) {
          f.amount = Math.min(f.maxAmount, f.amount + f.dispensePendingFood);
          f.dispensePendingFood = 0;
        }
        if (f.amount >= f.maxAmount - 0.01) {
          f.amount = f.maxAmount;
          f.isFull = true;
          f.timer = 0;
        }
      }
      return;
    }

    // 2. Countdown to next food release (pauses cleanly when bowl is at max capacity)
    const interval = Math.max(2, this.config.feederInterval);
    f.interval = interval;
    if (this.config.feederPortionAmount <= 0) return;

    if (f.amount >= f.maxAmount - 0.01) {
      f.amount = f.maxAmount;
      f.isFull = true;
      f.timer = 0;
      return;
    }

    if (f.isFull) {
      // Cat just ate from a full bowl: resume countdown for the next refill
      f.isFull = false;
      f.timer = interval;
    }

    f.timer -= dt;
    if (f.timer <= 1e-9) this.triggerFeederDispense();
  }

  private trySpawnTreat(): TreatStickEntity | null {
    const pad = 74;
    for (let attempt = 0; attempt < 45; attempt++) {
      const candidate: Vec2 = {
        x: pad + this.rand() * (this.arena.width - pad * 2),
        y: pad + this.rand() * (this.arena.height - pad * 2),
      };
      if (outsideArena(this.arena, candidate, 36)) continue;

      // Leave comfortable licking room around obstacles
      const hitsObstacle = this.arena.obstacles.some((obs) =>
        circleIntersectsRect(candidate, TREAT_RADIUS + 26, obs)
      );
      if (hitsObstacle) continue;

      // Avoid spawning right under a cat
      const nearPlayer = this.players.some(
        (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 95
      );
      if (nearPlayer) continue;

      // Avoid overlapping bombs
      const nearBomb = this.bombs.some(
        (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS + TREAT_RADIUS + 28
      );
      if (nearBomb) continue;

      // Spread treat sticks nicely across the floor
      const nearTreat = this.treats.some(
        (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < 110
      );
      if (nearTreat) continue;
      const nearBox = this.boxes.some(
        (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < BOX_RADIUS + TREAT_RADIUS + 30
      );
      if (nearBox) continue;
      if (this.isNearFeeder(candidate, TREAT_RADIUS + 46)) continue;
      if (this.arena.backyard) {
        // Cat grass sprouts naturally on the sunny lawn (below the wooden deck & clear of sprinkler bases)
        if (candidate.y < this.arena.backyard.deckDepth + 24) continue;
        if (
          this.sprinklers.some(
            (sp) => Math.hypot(sp.pos.x - candidate.x, sp.pos.y - candidate.y) < 62
          )
        ) {
          continue;
        }
      }

      const foodCapacity = Math.max(1, this.config.treatEnergyAmount);
      const treat: TreatStickEntity = {
        id: this.nextEntityId++,
        pos: candidate,
        angle: this.rand() * Math.PI * 2,
        radius: TREAT_RADIUS,
        flavor: TREAT_FLAVORS[Math.floor(this.visualRand() * TREAT_FLAVORS.length)],
        opened: Boolean(this.arena.backyard || this.arena.treehouse),
        amount: foodCapacity,
        maxAmount: foodCapacity,
        spawnAnimTimer: 0.28,
        openAnimTimer: 0,
        pulsePhase: this.visualRand() * Math.PI * 2,
        activeEaters: 0,
      };
      this.treats.push(treat);
      return treat;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Breakable Floor Mystery Boxes (Melee or Toy Spring breaks them)
  // ---------------------------------------------------------------------------

  private updateBreakableBoxes(dt: number): void {
    const rawMax = Math.max(0, Math.round(this.config.maxBreakableBoxes));
    const maxBoxes = this.arena.waterpark?.whirlpool
      ? rawMax > 0
        ? Math.min(rawMax + 1, this.arena.size === 'large' ? 5 : 4)
        : 0
      : this.arena.waterpark
        ? Math.min(rawMax, this.arena.size === 'large' ? WATERPARK.crates.maxLarge : WATERPARK.crates.maxSmall)
        : this.arena.treehouse && rawMax > 0
          ? rawMax + 2
          : rawMax;
    if (maxBoxes > 0) {
      this.boxSpawnTimer -= dt;
      if (this.boxSpawnTimer <= 0) {
        this.boxSpawnTimer = Math.max(
          2,
          this.arena.waterpark?.whirlpool
            ? 9.5
            : this.arena.waterpark
              ? WATERPARK.crates.spawnInterval
              : this.config.boxSpawnInterval
        );
        if (this.boxes.length < maxBoxes) {
          const canopyBoxes = this.arena.treehouse
            ? this.boxes.filter((b) => (b.z ?? 0) >= this.arena.treehouse!.canopyZ - 20).length
            : 0;
          if (this.arena.treehouse && canopyBoxes < 2 && this.rand() < 0.55) {
            this.trySpawnCanopyBox();
          } else {
            this.trySpawnBreakableBox();
          }
        }
      }
    }

    for (const box of this.boxes) {
      box.spawnAnimTimer = Math.max(0, box.spawnAnimTimer - dt);
      box.pulsePhase += dt * 2.8;
    }
  }

  private trySpawnCanopyBox(): BreakableBoxEntity | null {
    return trySpawnCanopyBoxCore(this.coreCtx);
  }

  /**
   * Fair opening layout: a mirrored pair on one flank (one box each side of the room) plus a
   * contested box on the center line, up on low central furniture when there is some.
   */
  private spawnOpeningBoxes(): void {
    const { width, height } = this.arena;
    const cx = width / 2;
    const add = (pos: Vec2, z?: number) => {
      this.boxes.push({
        id: this.nextEntityId++,
        pos,
        z,
        radius: BOX_RADIUS,
        angle: (this.visualRand() - 0.5) * 0.55,
        spawnAnimTimer: 0.3,
        pulsePhase: this.visualRand() * Math.PI * 2,
      });
    };

    const raised = this.furnitureSurfaces.filter(
      (s) => Math.abs(s.obs.x + s.obs.w / 2 - cx) < 30 && s.surfaceHeight <= 60
    );
    const surf = raised[Math.floor(this.rand() * raised.length)];
    // Middle of the furniture first, then beside whatever is already lying there
    const spot = surf
      ? [0, -70, 70, -110, 110]
          .map((dx) => ({ x: cx + dx, y: surf.obs.y + surf.obs.h / 2 }))
          .find((pos) => this.kitchenItems.every((k) => Math.hypot(k.home.x - pos.x, k.home.y - pos.y) > 44))
      : undefined;
    if (surf && spot) {
      add(spot, surf.surfaceHeight);
    } else {
      for (let attempt = 0; attempt < 60; attempt++) {
        const pos = { x: cx, y: 82 + this.rand() * (height - 164) };
        if (!this.isOpenBoxSpot(pos)) continue;
        add(pos);
        break;
      }
    }

    const topLane = this.rand() < 0.5;
    for (let attempt = 0; attempt < 90; attempt++) {
      // Prefer the chosen flank lane, then anywhere
      const y =
        attempt < 60
          ? topLane
            ? 82 + this.rand() * (height * 0.36 - 82)
            : height * 0.66 + this.rand() * (height * 0.34 - 82)
          : 82 + this.rand() * (height - 164);
      const left = { x: width * (0.16 + this.rand() * 0.22), y };
      const right = { x: width - left.x, y };
      if (!this.isOpenBoxSpot(left) || !this.isOpenBoxSpot(right)) continue;
      add(left);
      add(right);
      break;
    }
  }

  /** Whether a mystery box fits on the open floor here, clear of furniture, cats, hazards and other items. */
  private isOpenBoxSpot(pos: Vec2): boolean {
    const near = (other: Vec2, min: number) => Math.hypot(other.x - pos.x, other.y - pos.y) < min;
    return !(
      outsideArena(this.arena, pos, 36) ||
      this.arena.obstacles.some((obs) => circleIntersectsRect(pos, BOX_RADIUS + 26, obs)) ||
      this.players.some((p) => near(p.pos, 170)) ||
      this.bombs.some((b) => near(b.pos, BOMB_RADIUS + BOX_RADIUS + 30)) ||
      this.treats.some((t) => near(t.pos, TREAT_RADIUS + BOX_RADIUS + 30)) ||
      this.boxes.some((b) => near(b.pos, 125)) ||
      this.isNearFeeder(pos, BOX_RADIUS + 46)
    );
  }

  private trySpawnBreakableBox(): BreakableBoxEntity | null {
    const pad = 82;
    // Bathroom: the walk-in shower (NW / Red side) and the NE vanity-to-toilet nook (Blue side)
    // share an equal gamble chance so blind boxes stay ~50/50 fair across teams.
    const shower = this.arena.bath?.shower;
    const showerClear = BOX_RADIUS + 26 + 6;
    const bathGambleRoll = shower ? this.rand() : 1;
    const tryShower =
      !!shower &&
      bathGambleRoll < SHOWER_BOX_CHANCE &&
      !this.boxes.some(
        (bx) => bx.pos.x < shower.x + shower.w && bx.pos.y < shower.y + shower.h
      );
    const tryEastBathNook =
      !!shower &&
      !tryShower &&
      bathGambleRoll < SHOWER_BOX_CHANCE * 2 &&
      !this.boxes.some(
        (bx) => bx.pos.x > this.arena.width - 280 && bx.pos.y < 380
      );

    // Whirlpool Park: high-stakes mystery blind boxes spawn closer to the dangerous vortex center for bigger loot!
    const wh = this.arena.waterpark?.whirlpool;
    let whTargetTier: 1 | 2 | 3 | null = null;
    if (wh) {
      const tier3Count = this.boxes.filter((b) => (b.rewardTier ?? 1) === 3).length;
      const tier2Count = this.boxes.filter((b) => (b.rewardTier ?? 1) === 2).length;
      if (tier3Count < 1) {
        whTargetTier = 3;
      } else if (tier2Count < 2) {
        whTargetTier = 2;
      } else {
        const roll = this.rand();
        whTargetTier = roll < 0.38 ? 3 : roll < 0.8 ? 2 : 1;
      }
    }

    for (let attempt = 0; attempt < 55; attempt++) {
      let candidate: Vec2;
      if (tryShower && shower && attempt < 20) {
        candidate = {
          x: shower.x + showerClear + this.rand() * Math.max(0, shower.w - showerClear * 2),
          y: shower.y + showerClear + this.rand() * Math.max(0, shower.h - showerClear * 2),
        };
      } else if (tryEastBathNook && attempt < 20) {
        candidate = {
          x: this.arena.width - 260 + this.rand() * 170,
          y: 215 + this.rand() * 145,
        };
      } else if (wh && whTargetTier !== null && attempt < 36) {
        const ang = this.rand() * Math.PI * 2;
        let minR: number;
        let maxR: number;
        if (whTargetTier === 3) {
          // Dangerous steep inner throat right around the glowing vortex eye!
          minR = wh.eyeRadius + 40;
          maxR = Math.max(minR + 24, wh.innerRadius - 12);
        } else if (whTargetTier === 2) {
          // Swirling mid-funnel orbit band
          minR = wh.innerRadius + 24;
          maxR = Math.max(minR + 30, wh.midRadius + 22);
        } else {
          // Outer calm ring
          minR = wh.midRadius + 45;
          maxR = wh.outerRadius + 45;
        }
        const r = minR + this.rand() * (maxR - minR);
        candidate = {
          x: wh.center.x + Math.cos(ang) * r,
          y: wh.center.y + Math.sin(ang) * r,
        };
      } else {
        candidate = {
          x: pad + this.rand() * (this.arena.width - pad * 2),
          y: pad + this.rand() * (this.arena.height - pad * 2),
        };
      }
      if (outsideArena(this.arena, candidate, 36)) continue;

      const hitsObstacle = this.arena.obstacles.some((obs) =>
        circleIntersectsRect(candidate, BOX_RADIUS + 26, obs)
      );
      if (hitsObstacle) continue;

      const nearPlayer = this.players.some(
        (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 115
      );
      if (nearPlayer) continue;

      const nearBomb = this.bombs.some(
        (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS + BOX_RADIUS + 30
      );
      if (nearBomb) continue;

      const nearTreat = this.treats.some(
        (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < TREAT_RADIUS + BOX_RADIUS + 30
      );
      if (nearTreat) continue;

      const nearBox = this.boxes.some(
        (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < 125
      );
      if (nearBox) continue;

      const nearTome = this.tomes.some(
        (tm) => Math.hypot(tm.pos.x - candidate.x, tm.pos.y - candidate.y) < 75
      );
      if (nearTome) continue;
      if (this.isNearFeeder(candidate, BOX_RADIUS + 46)) continue;
      if (this.arena.waterpark && !this.waterPark.isSpotClearForBox(candidate, Boolean(wh && whTargetTier === 3))) continue;

      const rewardTier = wh ? getWhirlpoolRewardTier(this.arena, candidate) : undefined;
      const box: BreakableBoxEntity = {
        id: this.nextEntityId++,
        pos: candidate,
        radius: rewardTier === 3 ? BOX_RADIUS + 5 : rewardTier === 2 ? BOX_RADIUS + 2 : BOX_RADIUS,
        angle: (this.visualRand() - 0.5) * 0.55,
        spawnAnimTimer: 0.3,
        pulsePhase: this.visualRand() * Math.PI * 2,
        rewardTier,
      };
      this.boxes.push(box);
      return box;
    }
    return null;
  }

  private rollRandomBuff(): CatBuffKind {
    const buffs: readonly CatBuffKind[] = ['zoomies', 'nine-lives', 'healing-pack', 'mega-shot'];
    return buffs[Math.floor(this.rand() * buffs.length)];
  }

  /**
   * Rolls `tomeDropChancePct` and directly grants a random power-up buff to `recipient`
   * (skipping the intermediate floor-tome pickup step). Returns the granted buff or null if unlucky.
   */
  private tryGrantPropBuff(recipient?: PlayerState): CatBuffKind | null {
    if (!recipient || recipient.hp <= 0) return null;
    const chance = Math.max(0, Math.min(100, this.config.tomeDropChancePct));
    if (this.rand() * 100 >= chance) return null;
    const buff = this.rollRandomBuff();
    this.grantTomeBuff(recipient.id, buff);
    return buff;
  }

  private breakBox(box: BreakableBoxEntity, attacker?: PlayerState): void {
    const idx = this.boxes.findIndex((b) => b.id === box.id);
    if (idx === -1) return;
    this.boxes.splice(idx, 1);

    const tier = (box.rewardTier ?? 1) as 1 | 2 | 3;
    const zPos =
      box.z !== undefined
        ? box.z + 12
        : this.arena.waterpark
          ? getWaterElevation(this.arena, box.pos, this.whirlpoolState) + 12
          : 12;

    if (attacker && attacker.hp > 0) this.addSkillMeter(attacker, BREAK_SKILL_GAIN);

    let grantedBuff: CatBuffKind | null = null;
    if (tier >= 2 && attacker && attacker.hp > 0) {
      grantedBuff = this.waterPark.grantWhirlpoolTierBoxReward(attacker, tier as 2 | 3);
    } else {
      grantedBuff = this.tryGrantPropBuff(attacker);
    }

    this.emit({ type: 'box-break', pos: box.pos, z: zPos, tier, attacker, grantedBuff });
  }

  // ---------------------------------------------------------------------------
  // Pushable Furniture Props (Water Cup, TV Remote, Coffee Mug) + Anti-Corner Physics
  // ---------------------------------------------------------------------------

  private updatePushableProps(dt: number): void {
    const maxProps = Math.max(0, Math.round(this.config.maxPushableProps));
    if (maxProps > 0 && this.furnitureSurfaces.length > 0) {
      this.propSpawnTimer -= dt;
      if (this.propSpawnTimer <= 0) {
        this.propSpawnTimer = Math.max(2, this.config.propSpawnInterval);
        if (this.pushableProps.length < maxProps) {
          this.trySpawnPushableProp();
        }
      }
    }

    const toShatter: PushablePropEntity[] = [];

    for (const prop of this.pushableProps) {
      prop.spawnAnimTimer = Math.max(0, prop.spawnAnimTimer - dt);
      prop.hitFlashTimer = Math.max(0, prop.hitFlashTimer - dt);
      prop.pulsePhase += dt * 3.1;

      const surf = this.furnitureSurfaces.find(
        (s) => s.obstacleIndex === prop.surfaceIndex
      );

      if (prop.state === 'on-surface' && surf) {
        // Horizontal sliding across tabletop / sofa cushion
        prop.pos.x += prop.vel.x * dt;
        prop.pos.y += prop.vel.y * dt;

        const slideDrag = Math.exp(-3.1 * dt);
        prop.vel.x *= slideDrag;
        prop.vel.y *= slideDrag;
        if (Math.hypot(prop.vel.x, prop.vel.y) < 4) {
          prop.vel.x = 0;
          prop.vel.y = 0;
        }

        // Little vertical hop & spin when swatted
        if (prop.z > surf.surfaceHeight || Math.abs(prop.vz) > 1) {
          prop.z += prop.vz * dt;
          prop.vz -= 1100 * dt;
          if (prop.z <= surf.surfaceHeight) {
            prop.z = surf.surfaceHeight;
            prop.vz = Math.abs(prop.vz) > 95 ? -prop.vz * 0.22 : 0;
          }
        } else {
          prop.z = surf.surfaceHeight;
        }

        prop.angle = normalizeAngle(prop.angle + prop.spinRate * dt);
        prop.spinRate *= Math.exp(-5.0 * dt);
        prop.tiltX *= Math.exp(-8.0 * dt);
        prop.tiltZ *= Math.exp(-8.0 * dt);

        // Anti-corner elastic rebound & clearance margin against BLOCKED edges
        // (sofa/armchair backrests & armrests can NEVER trap or wedge a prop!)
        const edgeInfo = getNearestOpenEdgeDir(surf, prop.pos);
        const blockedMargin = 16;
        let hitBlocked = false;

        if (!surf.openWest && prop.pos.x < surf.playMinX + blockedMargin) {
          prop.pos.x = surf.playMinX + blockedMargin;
          if (prop.vel.x < 0) prop.vel.x = Math.abs(prop.vel.x) * 0.72 + 95;
          hitBlocked = true;
        }
        if (!surf.openEast && prop.pos.x > surf.playMaxX - blockedMargin) {
          prop.pos.x = surf.playMaxX - blockedMargin;
          if (prop.vel.x > 0) prop.vel.x = -Math.abs(prop.vel.x) * 0.72 - 95;
          hitBlocked = true;
        }
        if (!surf.openNorth && prop.pos.y < surf.playMinY + blockedMargin) {
          prop.pos.y = surf.playMinY + blockedMargin;
          if (prop.vel.y < 0) prop.vel.y = Math.abs(prop.vel.y) * 0.72 + 95;
          hitBlocked = true;
        }
        if (!surf.openSouth && prop.pos.y > surf.playMaxY - blockedMargin) {
          prop.pos.y = surf.playMaxY - blockedMargin;
          if (prop.vel.y > 0) prop.vel.y = -Math.abs(prop.vel.y) * 0.72 - 95;
          hitBlocked = true;
        }

        if (hitBlocked) {
          // Cushion bounce redirects prop toward the nearest open drop edge!
          prop.vel.x += edgeInfo.dir.x * 145;
          prop.vel.y += edgeInfo.dir.y * 145;
          prop.vz = Math.max(prop.vz, 75);
          this.emit({ type: 'prop-edge-nudge', pos: prop.pos, z: prop.z });
        }

        // Check if prop crossed an OPEN drop edge -> launch into tumble fall to floor!
        let dropDirX = 0;
        let dropDirY = 0;
        if (surf.obs.shape === 'ellipse' && !onFootprint(prop.pos, surf.obs, 2)) {
          dropDirX = edgeInfo.dir.x;
          dropDirY = edgeInfo.dir.y;
        } else if (surf.openNorth && prop.pos.y < surf.obs.y - 2) dropDirY = -1;
        else if (surf.openSouth && prop.pos.y > surf.obs.y + surf.obs.h + 2) dropDirY = 1;
        else if (surf.openWest && prop.pos.x < surf.obs.x - 2) dropDirX = -1;
        else if (surf.openEast && prop.pos.x > surf.obs.x + surf.obs.w + 2) dropDirX = 1;

        if (dropDirX !== 0 || dropDirY !== 0) {
          prop.state = 'falling';
          // Ensure enough outward horizontal carry so it clears the furniture rim & lands cleanly on open floor
          const outwardSpd = prop.vel.x * dropDirX + prop.vel.y * dropDirY;
          if (outwardSpd < 135) {
            const boost = 135 - outwardSpd;
            prop.vel.x += dropDirX * boost;
            prop.vel.y += dropDirY * boost;
          }
          prop.vz = Math.max(prop.vz, 65);
          if (Math.abs(prop.spinRate) < 5) {
            prop.spinRate = (this.visualRand() < 0.5 ? -1 : 1) * 9.5;
          }
        } else {
          prop.nearestEdgeDir = getNearestOpenEdgeDir(surf, prop.pos).dir;
        }
      } else {
        // Tumbling off the edge to the floor!
        const fallDrag = Math.exp(-2.6 * dt);
        prop.vel.x *= fallDrag;
        prop.vel.y *= fallDrag;
        prop.pos.x += prop.vel.x * dt;
        prop.pos.y += prop.vel.y * dt;

        // Keep falling prop cleanly inside outer walls & away from tall solid obstacles
        for (const obs of this.arena.obstacles) {
          if (obs.jumpable) continue;
          resolveCircleRectCollision(prop.pos, prop.vel, prop.radius, obs);
        }

        prop.vz -= 1380 * dt;
        prop.z += prop.vz * dt;
        prop.angle = normalizeAngle(prop.angle + prop.spinRate * dt);
        prop.tiltX += 8.8 * dt;
        prop.tiltZ += 6.4 * dt;

        if (prop.z <= 0) {
          prop.z = 0;
          toShatter.push(prop);
        }
      }
    }

    for (const prop of toShatter) {
      this.shatterPushableProp(prop);
    }
  }

  private trySpawnPushableProp(): PushablePropEntity | null {
    if (this.furnitureSurfaces.length === 0) return null;

    // Count existing props per surface to distribute nicely across coffee table, sofa & armchairs.
    // Pre-roll a per-surface random key so sorting is strictly transitive and never triggers
    // V8 TimSort order bias toward left-side surfaces pushed earlier in arena.obstacles.
    const surfaceCounts = this.furnitureSurfaces.map((surf) => ({
      surf,
      count: this.pushableProps.filter((p) => p.surfaceIndex === surf.obstacleIndex).length,
      jitter: this.rand(),
    }));

    // Prefer surfaces with fewer props; break ties favoring coffee-table/dining-table/picnic-table & sofa-main first
    const surfaceRank = (prop?: string) =>
      prop === 'coffee-table' || prop === 'dining-table' || prop === 'picnic-table'
        ? 0
        : prop === 'sofa-main'
          ? 1
          : 2;
    surfaceCounts.sort((a, b) => {
      if (a.count !== b.count) return a.count - b.count;
      const ra = surfaceRank(a.surf.obs.prop);
      const rb = surfaceRank(b.surf.obs.prop);
      if (ra !== rb) return ra - rb;
      return a.jitter - b.jitter;
    });

    // Pick a kind that keeps good visual variety (water cup, remote, coffee mug)
    const kinds = (this.arena.id === 'kitchen' || this.arena.id === 'playground' || this.arena.bath || this.arena.backyard || this.arena.treehouse)
      ? PUSHABLE_PROP_KINDS.filter(kind => kind !== 'remote')
      : PUSHABLE_PROP_KINDS;
    const kindCounts = new Map<PushablePropKind, number>();
    for (const k of kinds) kindCounts.set(k, 0);
    for (const p of this.pushableProps) {
      kindCounts.set(p.kind, (kindCounts.get(p.kind) ?? 0) + 1);
    }
    const minKindCount = Math.min(...kindCounts.values());
    const candidateKinds = kinds.filter(
      (k) => (kindCounts.get(k) ?? 0) === minKindCount
    );
    const kind = candidateKinds[Math.floor(this.rand() * candidateKinds.length)];

    for (const { surf } of surfaceCounts) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const candidate: Vec2 = {
          x: surf.spawnMinX + this.rand() * (surf.spawnMaxX - surf.spawnMinX),
          y: surf.spawnMinY + this.rand() * (surf.spawnMaxY - surf.spawnMinY),
        };

        if (surf.obs.shape === 'ellipse' && !onFootprint(candidate, surf.obs, -PUSHABLE_PROP_RADIUS)) continue;
        if (this.kitchenItems.some(item => Math.hypot(item.home.x - candidate.x, item.home.y - candidate.y) < 58)) continue;
        const nearProp = this.pushableProps.some(
          (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 58
        );
        if (nearProp) continue;
        const nearRaisedBox = this.boxes.some(
          (b) => b.z !== undefined && Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 64
        );
        if (nearRaisedBox) continue;

        const nearPlayer = this.players.some(
          (p) =>
            p.z > 20 &&
            Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 52
        );
        if (nearPlayer) continue;

        const edgeInfo = getNearestOpenEdgeDir(surf, candidate);
        const prop: PushablePropEntity = {
          id: this.nextEntityId++,
          kind,
          surfaceIndex: surf.obstacleIndex,
          pos: candidate,
          vel: { x: 0, y: 0 },
          z: surf.surfaceHeight,
          vz: 0,
          angle: this.visualRand() * Math.PI * 2,
          tiltX: 0,
          tiltZ: 0,
          spinRate: 0,
          radius: PUSHABLE_PROP_RADIUS,
          state: 'on-surface',
          swatCount: 0,
          lastSwattedBy: null,
          hitFlashTimer: 0,
          spawnAnimTimer: 0.3,
          pulsePhase: this.visualRand() * Math.PI * 2,
          nearestEdgeDir: edgeInfo.dir,
        };
        this.pushableProps.push(prop);
        return prop;
      }
    }
    return null;
  }

  /** True if the cat is standing (or hovering) on top of the furniture piece holding this prop */
  private isCatOnPropSurface(cat: PlayerState, prop: PushablePropEntity): boolean {
    const surf = this.furnitureSurfaces.find((s) => s.obstacleIndex === prop.surfaceIndex);
    if (!surf) return false;
    const obs = surf.obs;
    return (
      cat.z >= surf.surfaceHeight - 4 &&
      onFootprint(cat.pos, obs, JUMP_SUPPORT_EDGE_PAD)
    );
  }

  /** Whether pressing Jump right now while aiming along `dir` would actually launch a jump */
  public canCatJumpToward(cat: PlayerState, dir: Vec2): boolean {
    return this.computeCatJumpTarget(cat, dir.x, dir.y) !== null;
  }

  private swatPushableProp(prop: PushablePropEntity, attacker: PlayerState): void {
    const surf = this.furnitureSurfaces.find(
      (s) => s.obstacleIndex === prop.surfaceIndex
    );

    const pdx = prop.pos.x - attacker.pos.x;
    const pdy = prop.pos.y - attacker.pos.y;
    const pdist = Math.hypot(pdx, pdy) || 1;
    const fx = Math.cos(attacker.facingAngle);
    const fy = Math.sin(attacker.facingAngle);

    // When the prop sits directly beneath the cat's body, swat cleanly in the cat's facing direction
    // instead of letting a slightly-behind vector cancel out the facing direction.
    const underfoot = pdist < attacker.radius + prop.radius;
    let dirX = underfoot ? fx : (pdx / pdist) * 0.45 + fx * 0.55;
    let dirY = underfoot ? fy : (pdy / pdist) * 0.45 + fy * 0.55;
    const dirLen = Math.hypot(dirX, dirY) || 1;
    dirX /= dirLen;
    dirY /= dirLen;

    let swatSpeed = 335;

    if (surf) {
      const edgeInfo = getNearestOpenEdgeDir(surf, prop.pos);
      const pushesBlockedNorth = !surf.openNorth && dirY < -0.15;
      const pushesBlockedSouth = !surf.openSouth && dirY > 0.15;
      const pushesBlockedWest = !surf.openWest && dirX < -0.15;
      const pushesBlockedEast = !surf.openEast && dirX > 0.15;
      const pushesIntoBlocker =
        pushesBlockedNorth ||
        pushesBlockedSouth ||
        pushesBlockedWest ||
        pushesBlockedEast;

      const dotOpen = dirX * edgeInfo.dir.x + dirY * edgeInfo.dir.y;

      if (prop.swatCount >= 1) {
        // Anti-stuck guarantee: 2nd+ swat hooks cleanly toward the nearest open drop edge
        // with guaranteed velocity to slide off the furniture!
        dirX = dirX * 0.18 + edgeInfo.dir.x * 0.82;
        dirY = dirY * 0.18 + edgeInfo.dir.y * 0.82;
        const nLen = Math.hypot(dirX, dirY) || 1;
        dirX /= nLen;
        dirY /= nLen;
        swatSpeed = Math.max(350, edgeInfo.dist * 3.5 + 185);
      } else if (pushesIntoBlocker || dotOpen < -0.25) {
        // Cat paw-hook deflection: swatting from the front toward a backrest/armrest
        // flicks the item sideways/outward toward the open drop edge instead of wedging it!
        dirX = dirX * 0.25 + edgeInfo.dir.x * 0.75;
        dirY = dirY * 0.25 + edgeInfo.dir.y * 0.75;
        const nLen = Math.hypot(dirX, dirY) || 1;
        dirX /= nLen;
        dirY /= nLen;
        swatSpeed = Math.max(320, edgeInfo.dist * 2.8 + 150);
      } else if (dotOpen > 0.35) {
        // Gentle edge-snap assist when already swatting roughly toward an open edge
        dirX = dirX * 0.72 + edgeInfo.dir.x * 0.28;
        dirY = dirY * 0.72 + edgeInfo.dir.y * 0.28;
        const nLen = Math.hypot(dirX, dirY) || 1;
        dirX /= nLen;
        dirY /= nLen;
      }
    }

    prop.vel.x = dirX * swatSpeed;
    prop.vel.y = dirY * swatSpeed;
    prop.vz = 98;
    prop.spinRate = (this.visualRand() < 0.5 ? -1 : 1) * (8.5 + this.visualRand() * 5.5);
    prop.tiltX = (this.visualRand() - 0.5) * 0.5;
    prop.tiltZ = (this.visualRand() - 0.5) * 0.5;
    prop.hitFlashTimer = 0.18;
    prop.swatCount += 1;
    prop.lastSwattedBy = attacker.id;

    this.emit({ type: 'prop-push', pos: prop.pos, z: prop.z, attacker, kind: prop.kind });
  }

  private shatterPushableProp(prop: PushablePropEntity): void {
    const idx = this.pushableProps.findIndex((p) => p.id === prop.id);
    if (idx === -1) return;
    this.pushableProps.splice(idx, 1);

    // Ensure final floor shatter position is clear of any obstacles so a dropped tome is easily reachable
    const safePos = this.findSafeFloorPosNear(prop.pos, TOME_RADIUS + 8);

    const pusher = prop.lastSwattedBy !== null ? this.players[prop.lastSwattedBy] : undefined;
    if (pusher && pusher.hp > 0) this.addSkillMeter(pusher, BREAK_SKILL_GAIN);
    const grantedBuff = this.tryGrantPropBuff(pusher);

    this.emit({ type: 'prop-break', pos: safePos, kind: prop.kind, pusherId: pusher?.id, grantedBuff });
  }

  /** Pushes a floor position cleanly out of any arena obstacles so pickups are always reachable. */
  private findSafeFloorPosNear(origin: Vec2, radius: number): Vec2 {
    const pos: Vec2 = {
      x: Math.max(54, Math.min(this.arena.width - 54, origin.x)),
      y: Math.max(54, Math.min(this.arena.height - 54, origin.y)),
    };
    const dummyVel: Vec2 = { x: 0, y: 0 };
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const obs of this.arena.obstacles) {
        if (resolveCircleRectCollision(pos, dummyVel, radius, obs)) {
          moved = true;
        }
      }
      if (!moved) break;
    }
    return pos;
  }

  // ---------------------------------------------------------------------------
  // Meowgic Tome Power-Up Drops & Touch Pickups
  // ---------------------------------------------------------------------------

  private spawnTomeAt(origin: Vec2, groundZ = 0): MagicTomeEntity {
    const pos = groundZ <= 1 ? this.findSafeFloorPosNear(origin, TOME_RADIUS + 6) : { ...origin };
    const tome: MagicTomeEntity = {
      id: this.nextEntityId++,
      pos,
      vel: { x: 0, y: 0 },
      z: groundZ + 6,
      vz: 245,
      groundZ,
      radius: TOME_RADIUS,
      pickupDelay: 0.24,
      bobPhase: this.visualRand() * Math.PI * 2,
      spawnAnimTimer: 0.36,
    };
    this.tomes.push(tome);
    this.emit({ type: 'tome-spawn', pos, groundZ });
    return tome;
  }

  private updateTomes(dt: number): void {
    const pickedIds = new Set<number>();

    for (const tome of this.tomes) {
      tome.pickupDelay = Math.max(0, tome.pickupDelay - dt);
      tome.spawnAnimTimer = Math.max(0, tome.spawnAnimTimer - dt);
      tome.bobPhase += dt * 3.8;

      if (tome.z > tome.groundZ || Math.abs(tome.vz) > 1) {
        tome.z += tome.vz * dt;
        tome.vz -= 1050 * dt;
        if (tome.z <= tome.groundZ) {
          tome.z = tome.groundZ;
          tome.vz = Math.abs(tome.vz) > 110 ? -tome.vz * 0.28 : 0;
        }
      } else {
        tome.z = tome.groundZ;
      }

      if (tome.pickupDelay > 0) continue;

      // Check if either cat (or any occupied Water Park kayak!) touches the Meowgic Tome
      if (this.arena.waterpark) {
        const boatOccId = this.waterPark.tryBoatGrabTome(tome);
        if (boatOccId !== null) {
          const buff = this.rollRandomBuff();
          pickedIds.add(tome.id);
          this.grantTomeBuff(boatOccId, buff);
          continue;
        }
      }
      for (const p of this.players) {
        if (p.hp <= 0) continue;
        if (Math.abs(p.z - tome.z) > 46) continue;
        const dist = Math.hypot(p.pos.x - tome.pos.x, p.pos.y - tome.pos.y);
        if (dist <= p.radius + tome.radius + 4) {
          const buff = this.rollRandomBuff();

          pickedIds.add(tome.id);
          this.grantTomeBuff(p.id, buff);
          break;
        }
      }
    }

    if (pickedIds.size > 0) {
      this.tomes = this.tomes.filter((t) => !pickedIds.has(t.id));
    }
  }

  /** Returns the aim guide polyline for a seated Water Park Gunner OR Solo Captain. */
  public waterParkGunGuide(p: PlayerState) {
    return this.waterPark.gunGuide(p);
  }
}
