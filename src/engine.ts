import { BATH, bathState, updateBath, slippery, slideOnTile, soakBath, waterCharge } from './bathroom';
import { createSeededRng, deriveSeed, type RngFn } from './rng';
import {
  BACKYARD,
  backyardWetState,
  createSprinklersForArena,
  triggerSprinklerHit,
  updateBackyard,
  type SprinklerEntity,
} from './backyard';
import {
  SNOW_BACKYARD,
  isCatOnSnow,
  snowBackyardState,
  updateSnowBackyard,
} from './snowBackyard';
import {
  applyKayakImpulseAtPoint,
  clampCatToDock,
  clampGunRelAngle,
  createInitialFishSchool,
  createInitialWhirlpoolState,
  createKayaksForArena,
  distributeBoatEnergy,
  evaluateWhirlpoolSurface,
  getDockDisembarkPos,
  getDockForPos,
  getKayakGunHalfArc,
  getNearestBoardableKayak,
  getNearestDockForKayak,
  getWaterElevation,
  getWhirlpoolRewardTier,
  isAngleInGunArc,
  isInWaterfallPool,
  isOnDock,
  isOpenLakeSpot,
  isPointInKayakHull,
  isSoloKayak,
  isTandemKayak,
  kayakGunMuzzleWorldPos,
  kayakHullClosestPoint,
  kayakSeatWorldPos,
  resolveKayakDuckCollisions,
  resolveKayakEnvironmentCollisions,
  resolveKayakKayakCollisions,
  sampleWaterCurrent,
  stepWhirlpoolState,
  triggerDuckSquash,
  WATERPARK,
  waterParkGunCharge,
  waterParkPlayerState,
  waterParkShotBlocked,
  type FishSchoolEntity,
  type KayakEntity,
  type WaterFishEntity,
  type WaterSplashEvent,
  type WhirlpoolRuntimeState,
} from './waterpark';
import {
  TREEHOUSE,
  createSeesawsForArena,
  getSeesawSupportZ,
  ladderClimbZ,
  bridgeAssistMove,
  canopyEdgeAssistMove,
  ladderNear,
  playerTreehouseState,
  updateTreehouseSeesaws,
  type SeesawEntity,
} from './treehouse';
import {
  CAN_DAMAGE_MULT, CAN_EAT_DURATION, CAN_EAT_ENERGY,
  CAN_KNOCKBACK, CAN_MAX_HP_HEAL, CAN_OPENED_LIFETIME, CAN_REFILL_TIME,
  canMeleeItem, CARRY_SPEED, DISH_DAMAGE_MULT, DISH_REFILL_TIME, RACK_RESTOCK_INTERVAL, dishGuide, flyKitchenItem, heldDish,
  itemFlightTime, itemImpactRadius, itemRangeMult, kitchenItemsFor, nearestKitchenItem, nearestOpenedCan, PAN_DAMAGE, PAN_REACH_BONUS,
  PILLOW_ARC_BONUS_DEG, PILLOW_CARRY_SPEED, PILLOW_IMPACT_RADIUS, PILLOW_MELEE_DAMAGE, PILLOW_MELEE_KNOCKBACK_MULT,
  PILLOW_REACH_BONUS, PILLOW_RETURN_TIME, PILLOW_THROW_DAMAGE_MULT, PILLOW_THROW_KNOCKBACK,
  placeAndOpenCatCan, releaseKitchenItem, resetKitchenItem, shardFraction, TOSS_WINDUP, touchesDish,
} from './kitchenItems';
import type { KitchenItem, KitchenKind } from './types';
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
} from './arena';
import { BREED_STATS, getBreedStats, ResolvedBreedStats } from './breedStats';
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
  TreatFlavor,
  TreatStickEntity,
  Vec2,
  YowlWave,
} from './types';
import {
  BUNNY_KICK,
  HAIRBALL_HEAVE_TIMES,
  HAIRBALL_STORM,
  hairballRainEnvelope,
  HISSTERIA,
  isPlantedNow,
  isSkillImmuneToLaser,
  peePuddleSize,
  ROOMBA_RIDE,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  SHADOW_CLONES,
  rampageBeats,
  LASER_POINTER,
  laserBeats,
  pounceBeats,
  SPACE_HEATER,
  SKILL_METER_MAX,
  skillForBreed,
  ZOOMIES_YOWL,
} from './skills';

/** Where a sound happens: `x` is 0 (left edge) .. 1 (right edge) of the arena, used for stereo panning. */
export interface SoundEvent {
  x: number;
  playerId?: PlayerId;
  breed?: CatBreed;
}

export type HitCause =
  | 'can'
  | 'dish'
  | 'pan'
  | 'pillow'
  | 'melee'
  | 'spring'
  | 'balloon'
  | 'hairball'
  | 'hiss'
  | 'scratcher'
  | 'slam'
  | 'bunny-kick'
  | 'laser-crash'
  | 'shadow-clone';

// Only direct strikes carry contact data. Thrown pillows share a damage cause with swings.
interface MeleeContact {
  nx: number;
  ny: number;
  claw: boolean;
}

/** Contact at damage time, before knockback separates the cats. */
export interface MeleeImpact extends MeleeContact {
  attackerId: PlayerId;
  breed: CatBreed;
  pos: Vec2;
  z: number;
  time: number;
}

export interface SoundHooks {
  onMoveTap?: (freqRatio: number, ev: SoundEvent) => void;
  onBrake?: (ev: SoundEvent) => void;
  onDash?: (ev: SoundEvent) => void;
  onJump?: (ev: SoundEvent) => void;
  onLand?: (ev: SoundEvent, onFurniture: boolean) => void;
  onMelee?: (ev: SoundEvent) => void;
  onMeleeClash?: (ev: SoundEvent) => void;
  onItemMelee?: (ev: SoundEvent, kind: 'pan' | 'pillow') => void;
  onItemPickup?: (ev: SoundEvent, kind: KitchenKind) => void;
  onItemThrow?: (ev: SoundEvent, kind: KitchenKind) => void;
  onDartThrow?: (ev: SoundEvent, powerShot?: boolean) => void;
  onWaterReady?: (ev: SoundEvent) => void;
  onWaterRefill?: (ev: SoundEvent) => void;
  onDryerFluff?: (ev: SoundEvent) => void;
  onSpringBounce?: (ev: SoundEvent) => void;
  /** A spent spring drops to the floor */
  onSpringFlop?: (ev: SoundEvent) => void;
  /** A cat scoops a landed toy spring off the floor */
  onSpringPickup?: (ev: SoundEvent) => void;
  /** A cat tries to throw a toy spring while carrying 0 */
  onSpringEmpty?: (ev: SoundEvent) => void;
  /** `hpFrac` is the victim's remaining HP fraction after the hit */
  onHitPlayer?: (ev: SoundEvent, cause: HitCause, hpFrac: number) => void;
  onBombSpawn?: (ev: SoundEvent) => void;
  onBombExplode?: (ev: SoundEvent) => void;
  onTreatSpawn?: (ev: SoundEvent) => void;
  onTreatOpen?: (ev: SoundEvent) => void;
  onTreatLick?: (ev: SoundEvent) => void;
  onTreatFinish?: (ev: SoundEvent) => void;
  onFeederMotor?: (ev: SoundEvent) => void;
  onFeederDispense?: (ev: SoundEvent) => void;
  onFeederCrunch?: (ev: SoundEvent) => void;
  onFeederEmpty?: (ev: SoundEvent) => void;
  onBoxBreak?: (ev: SoundEvent) => void;
  onPropPush?: (ev: SoundEvent, kind: PushablePropKind) => void;
  onPropBreak?: (ev: SoundEvent, kind: PushablePropKind) => void;
  onTomeSpawn?: (ev: SoundEvent) => void;
  onTomePickup?: (ev: SoundEvent, buff: CatBuffKind) => void;
  /** Punchy shockwave boom when a Mega Shot projectile detonates */
  onMegaBlast?: (ev: SoundEvent) => void;
  onHealLick?: (ev: SoundEvent) => void;
  onHealFinish?: (ev: SoundEvent) => void;
  /** Teammate began licking a downed ally to revive them */
  onReviveStart?: (ev: SoundEvent) => void;
  /** Rhythmic lick + rising harmonic chime while reviving (`progress` in 0..1) */
  onReviveTick?: (ev: SoundEvent, progress: number) => void;
  /** An enemy attack interrupted an active teammate revive */
  onReviveInterrupt?: (ev: SoundEvent) => void;
  /** Downed teammate finished reviving and hopped back into the fight */
  onReviveComplete?: (ev: SoundEvent) => void;
  onShieldBlock?: (ev: SoundEvent) => void;
  /** A cat unleashed its skill */
  onSkillStart?: (ev: SoundEvent) => void;
  /** The skill meter just became full */
  onSkillReady?: (ev: SoundEvent) => void;
  /** Milky begins hunching & gagging at Hairball Storm cast start */
  onHairballStart?: (ev: SoundEvent) => void;
  /** Milky heaves a hairball up (`mega` = the final big one) */
  onHairballHeave?: (ev: SoundEvent, mega: boolean) => void;
  /** A falling hairball landed; `hit` = it struck a cat */
  onHairballLand?: (ev: SoundEvent, mega: boolean, hit: boolean) => void;
  /** Maki jumps out of his fur and pees (`isCast` = dramatic initial ultimate cast vs mid-aura hit) */
  onScarePee?: (ev: SoundEvent, isCast?: boolean) => void;
  /** A cat stung by a pee puddle (fires every sting pulse while it stands in one) */
  onPeeSquelch?: (ev: SoundEvent) => void;
  /** Maodie's big hiss goes off (`hit` = it caught someone) */
  onHiss?: (ev: SoundEvent, hit: boolean) => void;
  /** A hissed cat's controls just got scrambled */
  onConfused?: (ev: SoundEvent) => void;
  /** Mocha rears up and begins growing giant, pulling out the giant scratcher */
  onRampageStart?: (ev: SoundEvent) => void;
  /** Mocha unleashes his giant kaiju-cat roar mid-growth */
  onRampageRoar?: (ev: SoundEvent) => void;
  /** A giant Mocha swings the cardboard scratcher */
  onScratcherSwing?: (ev: SoundEvent) => void;
  /** The finale ground slam lands (`hit` = it caught someone) and the scratcher snaps */
  onRampageSlam?: (ev: SoundEvent, hit: boolean) => void;
  /** Hana sits up with a sly chirp and draws her laser pointer */
  onLaserStart?: (ev: SoundEvent) => void;
  /** Hana's laser pointer clicks on (`on`) or off */
  onLaserClick?: (ev: SoundEvent, on: boolean) => void;
  /** A cat locks onto the red dot (hunting chatter) */
  onLaserHooked?: (ev: SoundEvent) => void;
  /** A hooked cat mashes free of the dot */
  onLaserFree?: (ev: SoundEvent) => void;
  /** A hooked cat sprints face-first into a wall / furniture */
  onLaserCrash?: (ev: SoundEvent) => void;
  /** A hooked cat slaps both paws down on the dot */
  onLaserPounce?: (ev: SoundEvent) => void;
  /** Hana flicks the dot */
  onLaserFlick?: (ev: SoundEvent) => void;
  /** Coco crouches and wiggles her butt before pouncing */
  onBunnyWiggle?: (ev: SoundEvent) => void;
  /** Coco springs through the air toward her target */
  onBunnyPounce?: (ev: SoundEvent) => void;
  /** Coco latches onto an opponent and rolls them onto the floor */
  onBunnyGrab?: (ev: SoundEvent) => void;
  /** One rapid hind-leg rabbit kick lands (`kickIndex` = 0..5) */
  onBunnyKickHit?: (ev: SoundEvent, kickIndex: number) => void;
  /** The finale double-leg springboard shove sends the victim flying */
  onBunnyLaunch?: (ev: SoundEvent) => void;
  /** Coco missed and flops onto her back kicking empty air */
  onBunnyWhiff?: (ev: SoundEvent) => void;
  /**
   * Pico's "老吴老吴" Zoomies Yowl battle cry & team rally SFX.
   * Fires on beat 1 (`yowl1`, "老吴~") and beat 2 (`rally`, "老吴——!!" team Zoomies burst).
   */
  onZoomiesYowl?: (ev: SoundEvent, phase: 'yowl1' | 'rally') => void;
  /** Didi shivers in the cold right as she reaches down to deploy her Space Heater */
  onSpaceHeaterCast?: (ev: SoundEvent) => void;
  /** Didi sets down and switches ON her red-glowing mini Space Heater ("小太阳") */
  onSpaceHeaterPlace?: (ev: SoundEvent) => void;
  /** Gentle warm recovery chime while basking inside a friendly Space Heater circle */
  onSpaceHeaterPulse?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler warning telegraph click */
  onSprinklerWarn?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler starts spraying */
  onSprinklerStart?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler struck by paw or toy spring (activated or reversed) */
  onSprinklerHit?: (ev: SoundEvent, outcome: 'activated' | 'reversed') => void;
  /** Cat soaked to max wetness by the lawn sprinkler */
  onSprinklerSoak?: (ev: SoundEvent) => void;
  /** Wet cat finishes drying off by the BBQ grill (fluff!) */
  onBbqDryFinish?: (ev: SoundEvent) => void;
  /** Cat scoops snow to pack a snowball (completed = true when +1 snowball finishes) */
  onSnowballPack?: (ev: SoundEvent, completed: boolean) => void;
  /** Packed snowball shatters/splats into snow powder on impact or end of range */
  onSnowballSplat?: (ev: SoundEvent) => void;
  /** Cat shivers from prolonged snow cold exposure */
  onSnowChill?: (ev: SoundEvent) => void;
  /** Chilled cat warms up near the BBQ grill, deck, or Didi's space heater */
  onSnowWarm?: (ev: SoundEvent) => void;
  /** Water Park kayak paddle blade dipping into the lake */
  onPaddleStroke?: (ev: SoundEvent) => void;
  /** Cat hopping onto or off a Water Park kayak at a dock */
  onBoatBoard?: (ev: SoundEvent, disembark: boolean) => void;
  /** Single or tandem seat swap on a Water Park kayak */
  onBoatSwap?: (ev: SoundEvent) => void;
  /** Water Park kayak hull bump against another boat, reef, or dock */
  onKayakBump?: (ev: SoundEvent, impactSpeed: number) => void;
  /** Water splash from water-jet hull impact or KO splashdown */
  onWaterSplash?: (ev: SoundEvent, big: boolean) => void;
  /** Eating a fish or fish school directly from a Water Park kayak */
  onFishEat?: (ev: SoundEvent) => void;
  /** Automatic Fish School leaping to the surface */
  onFishSchoolSpawn?: (ev: SoundEvent) => void;
  /** Yolo's Shadow Clones: lights dim and black cat splits into 3 in dark smoke */
  onShadowClonesStart?: (ev: SoundEvent) => void;
  /** A Shadow Clone shatters/pops into dark smoke when struck */
  onShadowClonePop?: (ev: SoundEvent) => void;
  /** Momo summons the robot vacuum with a cheerful startup chime & motor spin-up */
  onRoombaStart?: (ev: SoundEvent) => void;
  /** Momo's Roomba bumper rams an opponent or smashes a floor box */
  onRoombaBump?: (ev: SoundEvent, hitCat: boolean) => void;
  /** Momo's Roomba powers down normally (`zapped = false`) or short-circuits from a water balloon (`zapped = true`) */
  onRoombaEnd?: (ev: SoundEvent, zapped: boolean) => void;
  /** A cat bounced high off a playground hammock / trampoline */
  onTrampolineBounce?: (ev: SoundEvent) => void;
  /** A cat zipped into a plush playground tunnel */
  onTunnelEnter?: (ev: SoundEvent) => void;
  /** A cat popped out the far end of a plush playground tunnel */
  onTunnelExit?: (ev: SoundEvent) => void;
  /** Heavy metallic bonk when a thrown cat can strikes an enemy */
  onCanBonk?: (ev: SoundEvent) => void;
  /** A missed cat can popped its lid open on the floor for anyone to eat */
  onCanPopOpen?: (ev: SoundEvent) => void;
  /** Treehouse Park giant seesaw slammed (`highPower` = full Tier-2 stump drop catapult) */
  onSeesawSlam?: (ev: SoundEvent, highPower: boolean) => void;
  /** Treehouse Park ground-level seesaw tap hint ("drop from stump") */
  onSeesawHint?: (ev: SoundEvent) => void;
  /** A cat slammed into furniture fast; `impactSpeed` in px/s */
  onWallBump?: (ev: SoundEvent, impactSpeed: number) => void;
  /** A cat's HP hit 0 */
  onKO?: (ev: SoundEvent, attackerId?: PlayerId, wetKO?: boolean) => void;
  /** Brief dramatic slow-mo right before a match-point finishing blow lands */
  onDramaticPreSlowMo?: (ev: SoundEvent) => void;
  /** Heavy dramatic impact boom on a round-ending or match-winning KO */
  onDramaticFinish?: (ev: SoundEvent, isMatchWin: boolean) => void;
  /** Winner spotlight beat (confetti pop + victory cheer) after a match-winning slow-mo */
  onVictorySpotlight?: (ev: SoundEvent) => void;
  /** Pre-round camera spotlight locking onto a human player (P1, P2, ...) */
  onIntroSpotlight?: (ev: SoundEvent, index: number, total: number) => void;
  /** Pre-round countdown beat: 3, 2, 1, or 0 for GO! */
  onIntroCountdown?: (num: number) => void;
  onRoundStart?: () => void;
  onRoundOver?: (winner: PlayerId | 'draw', isMatchWin?: boolean) => void;
}

export interface RoundIntroState {
  /** Ordered player IDs to spotlight one-by-one before the countdown (human players). */
  focusPlayerIds: PlayerId[];
  /** Real-time seconds spent focusing each player (1.0s). */
  perPlayerSec: number;
  /** Real-time seconds spent pulling out to full arena with 3-2-1 countdown (3.0s). */
  countdownSec: number;
  /** Real-time seconds the "GO!" flash remains visible once combat unlocks (0.75s). */
  goBannerSec: number;
  /** Unscaled real-time seconds elapsed since the intro started. */
  elapsed: number;
  phase: 'spotlight' | 'countdown' | 'go';
  /** Index into `focusPlayerIds` currently being spotlighted (-1 during countdown/go). */
  currentIndex: number;
  /** Active countdown numeral (3, 2, 1) during 'countdown', or 0 otherwise. */
  countdownNumber: number;
  lastSpotlightSoundIdx: number;
  lastCountdownSoundNum: number;
}

export interface DramaticFinishState {
  isMatchWin: boolean;
  /** Unscaled real-time seconds elapsed since the decisive KO */
  elapsed: number;
  phase: 'hitstop' | 'slowmo' | 'celebrate';
  impactPos: Vec2;
  impactZ: number;
  victimId: PlayerId;
  killerId: PlayerId | null;
  winnerId: PlayerId | 'draw';
  winnerTeam: TeamId | null;
  /** Winning cat(s) close enough to the defeated sleeping cat to lie down beside it and lick it */
  groomingWinnerIds: PlayerId[];
  /** Subset of `groomingWinnerIds` currently arrived beside the sleeping cat and actively licking */
  activelyGroomingIds: PlayerId[];
  /**
   * Where each grooming winner settles to lick: behind / beside the sleeping cat (never in front),
   * so the curled-up sleeper's face toward the camera stays in view.
   */
  groomSpots: Partial<Record<PlayerId, Vec2>>;
  /** Unscaled real-time seconds from KO until the Match Results screen opens */
  resultsDelaySec: number;
  spotlightFired: boolean;
}

export interface PreKoSlowMoState {
  active: boolean;
  /** Remaining unscaled real-time seconds for this pre-impact slow-mo window */
  timer: number;
  focusPos: Vec2;
  victimId: PlayerId;
  attackerId: PlayerId;
}

/**
 * Version of the gameplay rules. Bump it whenever a change to the simulation makes recorded replays
 * play out differently (settings changes don't count: replays carry their own config). Replays store
 * it, so the replay library can flag ones recorded under older rules.
 * 2: Well-Fed speed, opening boxes, skill charge from boxes and food, faster shared revives.
 * 3: Visual/presentation effects use an independent RNG stream so VFX no longer alter match outcomes.
 */
export const RULES_VERSION = 3;

/** Only bumps faster than this (px/s into the wall) make a sound */
const WALL_BUMP_MIN_SPEED = 230;

/** Snappy feline jump timing & physics constants */
export const JUMP_CROUCH_DURATION = 0.06;
export const JUMP_LAND_DURATION = 0.12;
const JUMP_LAND_STICK_TIME = 0.025;
const JUMP_LEDGE_SNAP_MARGIN = 10;
/**
 * Inset (negative pad) from jumpable furniture AABB edges so cats' paws stay on the
 * beveled cushion/tabletop rim instead of hovering in mid-air past the edge.
 */
const JUMP_SUPPORT_EDGE_PAD = -10;
const JUMP_OVER_CAT_CLEARANCE = 34;

const PLAYER_RADIUS = 22;
/**
 * Forward head/snout collision circle for quadruped cats (world units).
 * Cat torso/flanks fit within PLAYER_RADIUS (22), while the snout extends ~36–39 units ahead
 * along `facingAngle`. Checking this narrower forward circle stops noses from clipping into
 * sofa armrests, backrests, furniture edges, and walls without widening lateral corridor width.
 */
const CAT_HEAD_COLLISION_OFFSET = 18;
const CAT_HEAD_COLLISION_RADIUS = 17;
const BOMB_RADIUS = 20;
const TREAT_RADIUS = 17;
const BOX_RADIUS = 19;
/** Chance (per bathroom box spawn) to place the box inside the walk-in shower stall (NW / Red side),
 *  balanced by an equal chance in the NE vanity-to-toilet nook (Blue side). */
const SHOWER_BOX_CHANCE = 0.15;
const PUSHABLE_PROP_RADIUS = 13;
const TOME_RADIUS = 16;
const PUSHABLE_PROP_KINDS: PushablePropKind[] = ['water-cup', 'remote', 'coffee-mug'];
const TREAT_REFILL_INTERVAL = 30;
const FEEDER_EXTRA_PER_PLAYER = 10;
const TREAT_TIP_OFFSET = 14;
const TREAT_EAT_EXTRA_REACH = 40;
const TREAT_FLAVORS: TreatFlavor[] = ['salmon', 'tuna', 'chicken'];
const FEEDER_BODY_RADIUS = 20;
const FEEDER_BOWL_RADIUS = 21;
const FEEDER_BOWL_OFFSET = 36;
const FEEDER_BOWL_SOFT_RADIUS = 11;
const FEEDER_EAT_EXTRA_REACH = 38;
const FEEDER_DISPENSE_DURATION = 3.8;
const FEEDER_POUR_START = 2.0;
const FEEDER_POUR_END = 3.5;
export const MAX_ENERGY = 100;
/** Energy fraction below which low-energy stat penalties, passive skill slowdown, and the overhead energy bar kick in. */
export const ENERGY_PENALTY_START_FRAC = 0.7;
/** Toy Springs each cat starts a round carrying */
export const SPRING_START_COUNT = 1;
/** Maximum Toy Springs a cat can carry at once */
export const SPRING_MAX_CARRY = 3;
const SPRING_PICKUP_EXTRA_REACH = 14;
/** A Cat Can thrown from at least this much higher up auto-targets teammates below (to share it). */
const LOB_TO_ALLY_MIN_DROP = 40;
const SPRING_PICKUP_MAX_VERTICAL_DIFF = 34;
const SPRING_SPAWN_INTERVAL = 7;
const SPRING_SPAWN_CHANCE = 0.65;
const MAX_FLOOR_SPRINGS = 3;
const MAX_TOTAL_SPRINGS_IN_ARENA = 6;
export const SPRING_AIM_DELAY = 0.16;
/** Seconds after entering aim mode to reach full throw charge (springs, snowballs, dishes, pillows & cans). */
export const THROW_CHARGE_SECONDS = 0.65;
/** Immediate range bonus as soon as a held/aimed throw begins (vs 1.0x quick tap). */
export const THROW_AIM_MIN_RANGE_MULT = 1.12;
/** Full-charge range multiplier for held throws (+45% reach over a quick tap). */
export const THROW_CHARGE_MAX_RANGE_MULT = 1.45;
/** Brief simultaneous-release grace so releasing stick and button together still throws (trajectory hides immediately). */
export const AIM_MEMORY_TIME = 0.06;
/** How long the still-held stick stays ignored after a throw. */
export const THROW_MOVE_LOCK_TIME = 0.4;
/** Stick deflection (rad) that counts as a deliberate direction change after a throw. */
const THROW_MOVE_LOCK_TURN = (25 * Math.PI) / 180;
/** Maximum one-time deviation from the manual guide when releasing a held throw. */
const SPRING_RELEASE_MAX_TURN = (6 * Math.PI) / 180;
const DART_RADIUS = 7;
/** Generous extra horizontal hit radius against cats ("favor the shooter") while wall collision stays tight */
const DART_CAT_HIT_EXTRA = 4;
/** Vertical top height of the Automatic Feeder / BBQ Grill body for elevated spring clearance */
const FEEDER_SOLID_HEIGHT = 54;
/** Nominal cruising height of a toy spring above the floor or furniture surface */
export const SPRING_CRUISE_HEIGHT = 16;
/** Generous vertical speed ceiling so high-ground shots can dive steeply into close enemies */
const MAX_SPRING_VZ = 14000;
/** Vertical half-thickness of a flying spring for 3D cat hit detection */
const SPRING_VERTICAL_HALF_HEIGHT = 5;
/** Vertical height of a cat's body hurtbox above p.z (matches JUMP_OVER_CAT_CLEARANCE) */
const CAT_BODY_HEIGHT = 34;
/** Airborne cats tuck their paws slightly so well-timed jumps cleanly clear floor-level springs */
const CAT_AIRBORNE_PAW_TUCK = 4;
/** Mid-flight homing forward half-cone for Toy Springs */
const SPRING_HOMING_CONE_RAD = (34 * Math.PI) / 180;
/** AOE shockwave radius (px) when an oversized Mega Shot projectile detonates. */
export const MEGA_SHOT_BLAST_RADIUS = 108;
/** Projectile speed multiplier for Mega Shot cannon blasts. */
const MEGA_SHOT_SPEED_MULT = 1.18;
/** Range multiplier for Mega Shot cannon blasts. */
const MEGA_SHOT_RANGE_MULT = 1.15;
/** Direct-hit damage multiplier for Mega Shot projectiles. */
const MEGA_SHOT_DAMAGE_MULT = 1.45;
/** Hitbox & visual radius multiplier for Mega Shot projectiles. */
const MEGA_SHOT_RADIUS_MULT = 1.75;
/** Direct-hit knockback / kayak impulse multiplier for Mega Shot projectiles. */
const MEGA_SHOT_KNOCKBACK_MULT = 1.45;
/** Splash damage fraction (of direct damage) at the blast center for nearby enemies. */
const MEGA_SHOT_SPLASH_DAMAGE_FRAC = 0.72;
/** Outward radial knockback applied by the Mega Shot AOE shockwave. */
const MEGA_SHOT_SPLASH_KNOCKBACK = 340;
/** Duration (s) of the HUD "spent slot" flash after firing a Mega Shot charge. */
const MEGA_SHOT_SPEND_FLASH_SEC = 0.28;
/** Cap total mid-flight curve for Toy Springs */
const SPRING_HOMING_MAX_BEND_RAD = (32 * Math.PI) / 180;
/** Lighter homing envelope for quick-thrown snowballs, water jets & kitchen items */
const SECONDARY_HOMING_CONE_RAD = (28 * Math.PI) / 180;
const SECONDARY_HOMING_MAX_BEND_RAD = (20 * Math.PI) / 180;
const SECONDARY_HOMING_RATE_SCALE = 0.625;

/** 0..1 throw charge level for non-bathroom held throws (0 before aim delay, 1 at full charge). */
export function throwCharge(p: PlayerState): number {
  if (p.bath || p.springHoldTime < SPRING_AIM_DELAY) return 0;
  return Math.min(1, (p.springHoldTime - SPRING_AIM_DELAY) / THROW_CHARGE_SECONDS);
}

/** Range multiplier for a held/charged throw (1.12x right on aim -> 1.45x at full charge). */
export function throwChargeRangeMult(charge: number): number {
  const c = Math.max(0, Math.min(1, charge));
  return THROW_AIM_MIN_RANGE_MULT + (THROW_CHARGE_MAX_RANGE_MULT - THROW_AIM_MIN_RANGE_MULT) * c;
}
/** Spent springs lie on the floor wobbling for this long before vanishing */
const SPRING_FLOP_TIME = 0.55;
/** Brief paw-cock windup before melee hitbox becomes active (aligns with 3D scratch animation) */
const MELEE_STARTUP_DURATION = 0.045;
/** Active swipe window during which melee hits opponents, opens treats, and swats props/boxes */
const MELEE_ACTIVE_DURATION = 0.065;
/** Full motionless follow-through freeze after a combat whiffed melee swipe (punishes careless swings near enemies) */
const MELEE_WHIFF_RECOVERY_DURATION = 0.5;
/** Light recovery when whiffing outside close combat or while interacting with nearby items/props/boxes/treats */
const MELEE_INTERACT_WHIFF_RECOVERY_DURATION = 0.15;
/** Enemy proximity (px) within which an open-space melee whiff incurs full combat whiff recovery */
const MELEE_COMBAT_WHIFF_ENEMY_RANGE = 220;
/** Distance (px) to a nearby pickup/prop/box/treat that softens a missed swipe to light interaction recovery */
const MELEE_INTERACT_NEARBY_RANGE = 135;
/** Brief follow-through pause after a melee swipe connects (enemy, clone, treat, box, or prop) */
const MELEE_HIT_RECOVERY_DURATION = 0.14;
/** If opponent's counter-swing is within this much time of becoming active, trigger a Claw Clash */
const MELEE_CLASH_WINDUP_GRACE = 0.05;
/** Brief stagger applied on a clean melee hit (interrupts opponent's melee windup/recovery) */
const MELEE_HITSTUN_DURATION = 0.16;
/** Knockback multiplier on bare-paw/pan melee hits so hits cleanly bounce opponents out of melee reach */
const MELEE_HIT_KNOCKBACK_MULT = 1.6;
/** Duration (s) voluntary movement is locked after a melee hit so knockback cleanly resets spacing */
const MELEE_HIT_KNOCKBACK_LOCK = 0.24;
/** Subtle attacker step-back recoil on a melee hit (plus corner pushback when target is against a wall) */
const MELEE_HIT_ATTACKER_RECOIL = 110;
/** Duration (s) voluntary movement is locked on both cats after a Claw Clash bounce */
const MELEE_CLASH_KNOCKBACK_LOCK = 0.22;
/** Knockback damping rate (1/s) while knockbackLockTimer is active so bounce distance reliably clears melee reach */
const KNOCKBACK_LOCK_DRAG = 3.8;
/** Micro freeze-frame duration on a clean melee hit (s) */
const MELEE_HITSTOP_HIT = 0.038;
/** Freeze-frame duration on a simultaneous Claw Clash (s) */
const MELEE_HITSTOP_CLASH = 0.055;
/** Symmetric recoil speed applied to both cats on a Claw Clash (px/s) */
const MELEE_CLASH_KNOCKBACK = 440;
/** Max vertical gap for melee hits (allows floor <-> sofa/table while letting high leaps evade) */
const MELEE_MAX_VERTICAL_DIFF = 56;
const TAP_WINDOW_SEC = 1.1;
/** Reference cadence (Hz) used solely to normalize Brake tap-frequency feel & loaf animation */
const REF_BRAKE_TAP_FREQ = 7.5;
/**
 * Smooth stride-push delivery for discrete Move taps:
 * 22% applies on frame 1 for crisp zero-latency onset; 78% releases exponentially over ~110ms
 * so rhythmic tapping glides smoothly instead of stuttering with harsh 1-frame velocity jumps.
 */
const IMMEDIATE_IMPULSE_FRAC = 0.22;
const IMPULSE_SMOOTH_TAU = 0.11;
/**
 * Gentle dry-friction speed offset (px/s) paired with linear drag: dv/dt = -friction * (v + DRY_FRICTION_SPEED).
 * Ensures cruising speed scales linearly with tap/step frequency while bringing slides to a clean full stop.
 */
const DRY_FRICTION_SPEED = 9;
/** Hold Paw this long (with no food nearby and a Healing Pack) to start grooming */
const PAW_GROOM_HOLD_TIME = 0.08;
/** Max center-to-center distance (px) to start licking an injured teammate */
const ALLY_GROOM_RANGE = 96;
/** Slightly wider break distance (px) while already licking a teammate */
const ALLY_GROOM_BREAK_RANGE = 112;
/** Half-angle (rad) of the front facing cone for starting teammate licking (±65°) */
const ALLY_GROOM_HALF_ANGLE = (65 * Math.PI) / 180;
/** Max vertical elevation difference (px) allowed when licking a teammate */
const ALLY_GROOM_MAX_Z_DIFF = 38;
/** Seconds of uninterrupted licking required to revive a downed teammate in 2v2 (team size <= 2) */
export const REVIVE_DURATION_2V2 = 4;
/** Seconds of licking required to revive a downed teammate in 3v3+ (team size >= 3) */
export const REVIVE_DURATION_LARGE = 3.5;
/** Each extra teammate licking the same downed cat adds this much revive speed */
const REVIVE_HELPER_RATE = 0.6;
/** Revive progress nobody is working on drains away over this many seconds */
const REVIVE_DECAY_SECONDS = 6;
/** Max center-to-center distance (px) to auto-start licking a downed teammate */
export const REVIVE_TRIGGER_RANGE = 82;
/** Slightly wider break distance (px) while already reviving a downed teammate */
const REVIVE_BREAK_RANGE = 106;
/** Licking distance (px) from a curled-up sleeping cat: head over its back, front paws just short of it */
const SLEEPER_LICK_DIST = 57;
/** Same for a teammate who is up: beside it, plus extra at its head or rump end (a cat is longer than wide) */
const ALLY_LICK_DIST = 54;
const ALLY_LICK_END_EXTRA = 10;
/** Max vertical elevation difference (px) allowed when reviving a downed teammate */
const REVIVE_MAX_Z_DIFF = 38;
/** Entry grace (s) so residual approach stick input doesn't immediately cancel revive */
const REVIVE_ENTRY_GRACE = 0.35;
/** Lockout (s) after being interrupted by an attack before auto-revive can re-engage */
const REVIVE_INTERRUPT_COOLDOWN = 0.85;
/** Short lockout (s) after voluntarily walking away from a downed teammate */
const REVIVE_CANCEL_COOLDOWN = 0.45;
/** HP & Energy fraction restored upon completing a teammate revive */
export const REVIVE_RESTORE_FRAC = 0.5;

/** Cats start each round a little peckish, so a bite of the nearby treat sticks is worth it */
const START_ENERGY_FRAC = 0.85;
/** At or above this Energy fraction a cat is Well-Fed and runs WELL_FED_SPEED times faster */
export const WELL_FED_FRAC = 0.9;
export const WELL_FED_SPEED = 1.1;
/** Skill meter gained per unit of Energy eaten */
export const FOOD_SKILL_PER_ENERGY = 0.4;
/** Skill meter gained for breaking a mystery box or knocking a prop off furniture */
export const BREAK_SKILL_GAIN = 25;

/** Per-cast scheduler for Milky's Hairball Storm */
interface HairballStormState {
  heaveIdx: number;
  megaDone: boolean;
  ambientAcc: number;
  /** Next aimed drop wave time */
  nextAimedAt: number;
  /** Recent impact spots, so the random rain spreads out */
  recent: { x: number; y: number; t: number }[];
}

/** Per-cast trajectory & kick scheduler for Coco's Bunny Kick */
interface BunnyKickRuntimeState {
  startPos: Vec2;
  startZ: number;
  aimPos: Vec2;
  aimZ: number;
  kicksDone: number;
  kickDur: number;
  launchFired: boolean;
  reboundDir: Vec2;
  whiffWhooshesDone: number;
}

/** A cat that has no say in what it does (grappled, dazed, looking for the vanished dot) */
const NEUTRAL_FRAME: PlayerControlFrame = {
  aimVector: null,
  directMoveVector: null,
  moveTaps: 0,
  brakeTaps: 0,
  dashPressed: false,
  jumpPressed: false,
  meleePressed: false,
  meleeHeld: false,
  dartPressed: false,
  dartHeld: false,
};

const flipVec = (v: Vec2 | null | undefined): Vec2 | null | undefined =>
  v ? { x: -v.x, y: -v.y } : v;

/** Mirror every directional input (keyboard, stick, D-pad and turn rate). */
function reverseControls(frame: PlayerControlFrame): PlayerControlFrame {
  return {
    ...frame,
    aimVector: flipVec(frame.aimVector) ?? null,
    directMoveVector: flipVec(frame.directMoveVector),
    angularVelocity: frame.angularVelocity !== undefined ? -frame.angularVelocity : undefined,
  };
}

function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

import {
  getPlayerAccentColor,
  getPlayerColor,
  getTeamMemberAccent,
  getTeamMemberColor,
} from './ui/players';

export const DEFAULT_PLAYER_BREEDS: readonly CatBreed[] = [
  'milky',
  'coco',
  'maki',
  'maodie',
  'hana',
  'mocha',
  'pico',
  'didi',
  'yolo',
  'momo',
];

export class GameEngine {
  public config: GameConfig;
  public arena: ArenaMap;
  public playerCount = 2;
  public players: PlayerState[] = [];
  public kitchenItems: KitchenItem[] = [];
  /** Seconds elapsed since each playground trampoline's last bounce (drives elastic 3D rebound). */
  public trampolineBounceAge = new Map<string, number>();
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
  public kayaks: KayakEntity[] = [];
  public waterFish: WaterFishEntity[] = [];
  public fishSchool: FishSchoolEntity | null = null;
  public whirlpoolState: WhirlpoolRuntimeState | null = null;
  public waterSplashes: WaterSplashEvent[] = [];
  public seesaws: SeesawEntity[] = [];
  public boxes: BreakableBoxEntity[] = [];
  public pushableProps: PushablePropEntity[] = [];
  public tomes: MagicTomeEntity[] = [];
  public buffPickupEvents: BuffPickupEvent[] = [];
  public propBreakEvents: PropBreakEvent[] = [];
  public shieldBlockEvents: ShieldBlockEvent[] = [];
  public foodNoticeEvents: FoodNoticeEvent[] = [];
  public slashes: SlashEffect[] = [];
  public meleeImpacts: MeleeImpact[] = [];
  public clashes: ClashEffect[] = [];
  public explosions: ExplosionEffect[] = [];
  public particles: Particle[] = [];
  /** Milky's Hairball Storm: falling hairballs and the splats they leave */
  public hairballs: HairballEntity[] = [];
  public hairballSplats: HairballSplat[] = [];
  /** Maki's Scaredy Pee puddles */
  public peePuddles: PeePuddle[] = [];
  /** Maodie's Hissteria sound-wave cones (visual) */
  public hissWaves: HissWave[] = [];
  /** Mocha's Scratcher Rampage finale shockwaves (visual) */
  public slamWaves: SlamWave[] = [];
  /** Pico's Zoomies Yowl ("老吴老吴") expanding vocal / rally shockwaves (visual) */
  public yowlWaves: YowlWave[] = [];
  /** Didi's active mini Space Heaters ("小太阳") warming Didi & allies in range */
  public spaceHeaters: SpaceHeaterEntity[] = [];
  /** Yolo's Shadow Clones: active AI decoys (identical 3D look & status bar, fragile real HP) */
  public shadowClones: ShadowCloneState[] = [];
  /** Dark smoke + gold spark bursts when Shadow Clones split or pop (visual) */
  public shadowPoofs: ShadowPoofEvent[] = [];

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
  public dramaticFinish: DramaticFinishState | null = null;
  /** Active pre-round player spotlight roll-call + 3-2-1 panoramic pull-out intro */
  public roundIntro: RoundIntroState | null = null;
  /** True if the current round ran (or is running) the pre-round spotlight + 3-2-1 intro. */
  public roundIntroPlayed = false;
  /** When true, unpaused non-silent round resets play the spotlight & 3-2-1 intro (disabled in Test Mode / scripts). */
  public roundIntroEnabled = false;
  /** Active pre-impact slow-mo right before a match-point lethal blow connects */
  public preKoSlowMo: PreKoSlowMoState | null = null;
  private preKoSlowMoCooldown = 0;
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
  private waterFishRefillTimer = WATERPARK.fish.surfaceRefillInterval;
  private kayakDriverInput = new Map<number, { moveX: number; moveY: number; aimCharging: boolean }>();
  private feederPourParticleTimer = 0;
  private furnitureSurfaces: FurnitureSurfaceInfo[] = [];
  private nextEntityId = 1;
  private randomArenaSize: ArenaSize | null = null;
  private randomArenaBag: string[] = [];
  private sounds: SoundHooks;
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
  /** Separate presentation RNG for particles and cosmetic phases/angles so visuals never affect gameplay. */
  private visualRng: RngFn = Math.random;

  public setRng(fn: RngFn, visualFn?: RngFn): void {
    this.rng = fn;
    this.visualRng = visualFn ?? Math.random;
  }

  public setVisualRng(fn: RngFn): void {
    this.visualRng = fn;
  }

  public setSeed(seed: number): void {
    this.rng = createSeededRng(seed);
    this.visualRng = createSeededRng(deriveSeed(seed, 'visual'));
  }

  private rand(): number {
    return this.rng();
  }

  private visualRand(): number {
    return this.visualRng();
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
    this.sounds = sounds;
    this.arena = ARENA_MAPS[0];
    this.playerCount = Math.max(2, Math.min(MAX_PLAYERS, Math.round(initialPlayerCount)));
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
      this.spawnBurstParticles(p.pos, p.color, 14, 210, p.z + 20);
      this.spawnBurstParticles(p.pos, p.accentColor, 10, 175, p.z + 24);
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

    if (!opts?.silent) {
      this.sounds.onTomePickup?.(this.soundAt(p.pos, p), buff);
    }

    if (buff === 'zoomies') {
      this.spawnBurstParticles(p.pos, '#ff9f1c', 18, 250, p.z + 18);
      this.spawnBurstParticles(p.pos, '#ffe066', 14, 210, p.z + 20);
    } else if (buff === 'nine-lives') {
      this.spawnBurstParticles(p.pos, '#64dfdf', 18, 240, p.z + 18);
      this.spawnBurstParticles(p.pos, '#ffffff', 12, 200, p.z + 20);
    } else if (buff === 'mega-shot') {
      this.spawnBurstParticles(p.pos, '#ff6b35', 18, 265, p.z + 18);
      this.spawnBurstParticles(p.pos, '#ffd166', 16, 235, p.z + 20);
      this.spawnBurstParticles(p.pos, '#fff3c4', 10, 195, p.z + 22);
    } else {
      this.spawnBurstParticles(p.pos, '#34d399', 18, 235, p.z + 18);
      this.spawnBurstParticles(p.pos, '#d1fae5', 14, 195, p.z + 20);
    }

    if (!opts?.silent) {
      this.buffPickupEvents.push({
        id: this.nextEntityId++,
        playerId: p.id,
        buff,
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        timer: 0,
        duration: 0.85,
      });
    }

    // Water Park: triggering ANY buff item aboard a kayak shares the exact buff with your boatmate!
    if (this.arena.waterpark && !opts?.skipBoatShare && p.waterpark && p.waterpark.kayakId !== null) {
      const boat = this.kayaks.find((k) => k.id === p.waterpark!.kayakId);
      if (boat) {
        const partnerId =
          boat.driverId === p.id ? boat.gunnerId : boat.gunnerId === p.id ? boat.driverId : null;
        if (partnerId !== null && partnerId !== p.id) {
          const partner = this.players[partnerId];
          if (partner && partner.hp > 0) {
            this.grantTomeBuff(partnerId, buff, { ...opts, skipBoatShare: true });
          }
        }
      }
    }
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
    this.preKoSlowMo = null;
    this.preKoSlowMoCooldown = 0;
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
    this.sounds.onFeederMotor?.(this.soundAt(f.bowlPos));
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
    this.kayaks = createKayaksForArena(this.arena, this.players);
    this.waterFish = [];
    this.waterSplashes = [];
    this.kayakDriverInput.clear();
    this.fishSchool = this.arena.waterpark
      ? createInitialFishSchool(
          this.arena,
          Math.max(8, this.config.feederInterval),
          Math.max(40, this.config.feederMaxFood),
          () => this.rand()
        )
      : null;
    this.whirlpoolState = createInitialWhirlpoolState(this.arena, () => this.rand());
    this.waterFishRefillTimer = WATERPARK.fish.surfaceRefillInterval;
    this.seesaws = createSeesawsForArena(this.arena);
    this.feederPourParticleTimer = 0;
    this.boxes = [];
    this.pushableProps = [];
    this.kitchenItems = kitchenItemsFor(this.arena);
    this.rackRestockLeftById.clear();
    this.rackRestockTimers.clear();
    this.trampolineBounceAge.clear();
    this.tomes = [];
    this.buffPickupEvents = [];
    this.propBreakEvents = [];
    this.shieldBlockEvents = [];
    this.foodNoticeEvents = [];
    this.slashes = [];
    this.meleeImpacts = [];
    this.clashes = [];
    this.explosions = [];
    this.particles = [];
    this.hairballs = [];
    this.hairballSplats = [];
    this.peePuddles = [];
    this.peeStingTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.hissWaves = [];
    this.hissBlastDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.slamWaves = [];
    this.rampageRoarDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.rampageSlamDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.yowlWaves = [];
    this.yowlBeat1Done = Array.from({ length: MAX_PLAYERS }, () => false);
    this.yowlRallyDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.spaceHeaters = [];
    this.heaterPlaceDone = Array.from({ length: MAX_PLAYERS }, () => false);
    this.heaterPulseTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.shadowClones = [];
    this.shadowPoofs = [];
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
    this.timeScale = 1;
    this.dramaticFinish = null;
    this.roundIntro = null;
    this.roundIntroPlayed = false;
    this.preKoSlowMo = null;
    this.preKoSlowMoCooldown = 0;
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
      this.restockWaterFish(true);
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
        this.sounds.onRoundStart?.();
      }
    }
  }

  /** Starts the pre-round player spotlight roll-call (1s per human player) followed by a 3-2-1 pull-out countdown. */
  public startRoundIntro(): void {
    const humans = this.players.filter((p) => !p.isAi).map((p) => p.id);
    const hasSpotlights = humans.length > 0;
    const intro: RoundIntroState = {
      focusPlayerIds: humans,
      perPlayerSec: 1.2,
      countdownSec: 3.0,
      goBannerSec: 0.75,
      elapsed: 0,
      phase: hasSpotlights ? 'spotlight' : 'countdown',
      currentIndex: hasSpotlights ? 0 : -1,
      countdownNumber: hasSpotlights ? 0 : 3,
      lastSpotlightSoundIdx: -1,
      lastCountdownSoundNum: 4,
    };
    this.roundIntro = intro;
    this.roundIntroPlayed = true;
    if (hasSpotlights) {
      this.triggerIntroSpotlightCue(intro, 0);
    } else {
      intro.lastCountdownSoundNum = 3;
      this.sounds.onIntroCountdown?.(3);
    }
  }

  /** Cancels any active pre-round intro so gameplay resumes immediately (used by Test Mode). */
  public cancelRoundIntro(): void {
    this.roundIntro = null;
  }

  /** True while the pre-round spotlight or 3-2-1 countdown is freezing combat inputs & timers. */
  public isRoundIntroBlocking(): boolean {
    return this.roundIntro !== null && this.roundIntro.phase !== 'go';
  }

  private triggerIntroSpotlightCue(intro: RoundIntroState, idx: number): void {
    intro.lastSpotlightSoundIdx = idx;
    const pid = intro.focusPlayerIds[idx];
    const p = this.players[pid];
    if (!p) return;
    const burstColor = p.team === 0 ? '#ff6b72' : p.team === 1 ? '#57b3ff' : p.color;
    this.spawnBurstParticles(p.pos, burstColor, 10, 125, p.z + 18);
    this.spawnBurstParticles(p.pos, '#fff3b0', 6, 95, p.z + 24);
    this.sounds.onIntroSpotlight?.(this.soundAt(p.pos, p), idx, intro.focusPlayerIds.length);
  }

  private stepIntroParticles(dt: number): void {
    for (const pt of this.particles) {
      pt.timer += dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 0.92;
      pt.vel.y *= 0.92;
    }
    this.particles = this.particles.filter((pt) => pt.timer < pt.duration);
  }

  /** Advances the pre-round intro; returns true while gameplay physics/AI should remain frozen. */
  private updateRoundIntro(dt: number): boolean {
    const intro = this.roundIntro;
    if (!intro) return false;

    intro.elapsed += dt;
    const spotlightTotal = intro.focusPlayerIds.length * intro.perPlayerSec;

    if (intro.elapsed < spotlightTotal) {
      intro.phase = 'spotlight';
      const idx = Math.min(
        intro.focusPlayerIds.length - 1,
        Math.floor(intro.elapsed / intro.perPlayerSec)
      );
      intro.currentIndex = idx;
      intro.countdownNumber = 0;
      if (idx !== intro.lastSpotlightSoundIdx) {
        this.triggerIntroSpotlightCue(intro, idx);
      }
      this.stepIntroParticles(dt);
      return true;
    }

    const cdElapsed = intro.elapsed - spotlightTotal;
    if (cdElapsed < intro.countdownSec) {
      intro.phase = 'countdown';
      intro.currentIndex = -1;
      const num = Math.max(1, 3 - Math.floor(cdElapsed));
      intro.countdownNumber = num;
      if (num !== intro.lastCountdownSoundNum) {
        intro.lastCountdownSoundNum = num;
        this.sounds.onIntroCountdown?.(num);
      }
      this.stepIntroParticles(dt);
      return true;
    }

    const goElapsed = cdElapsed - intro.countdownSec;
    if (goElapsed < intro.goBannerSec) {
      if (intro.phase !== 'go') {
        intro.phase = 'go';
        intro.currentIndex = -1;
        intro.countdownNumber = 0;
        intro.lastCountdownSoundNum = 0;
        this.sounds.onIntroCountdown?.(0);
        this.sounds.onRoundStart?.();
      }
      return false;
    }

    this.roundIntro = null;
    return false;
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

  /** Sound position/identity for a world point, optionally tied to a cat */
  private soundAt(pos: Vec2, player?: PlayerState): SoundEvent {
    return {
      x: Math.min(1, Math.max(0, pos.x / Math.max(1, this.arena.width))),
      playerId: player?.id,
      breed: player?.breed,
    };
  }

  public step(dt: number, frames: PlayerControlFrame[]): void {
    if (this.paused) return;

    if (this.updateRoundIntro(dt)) return;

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

    // Update dramatic slow-mo / finish timeline (only active on match-winning KOs, driven by real-time `dt`)
    if (this.winnerId !== null) {
      this.preKoSlowMo = null;
      if (this.dramaticFinish?.isMatchWin) {
        const df = this.dramaticFinish;
        df.elapsed += dt;
        if (df.elapsed < 0.18) {
          df.phase = 'hitstop';
          this.timeScale = 0.08;
        } else if (df.elapsed < 1.25) {
          df.phase = 'slowmo';
          if (df.elapsed < 0.85) {
            this.timeScale = 0.18;
          } else {
            const t = (df.elapsed - 0.85) / (1.25 - 0.85);
            this.timeScale = 0.18 + t * t * 0.82;
          }
        } else {
          df.phase = 'celebrate';
          this.timeScale = 1;
          if (!df.spotlightFired) {
            df.spotlightFired = true;
            const spotPlayer =
              df.winnerId !== 'draw' ? this.players[df.winnerId] : undefined;
            if (spotPlayer) {
              this.sounds.onVictorySpotlight?.(this.soundAt(spotPlayer.pos, spotPlayer));
            }
          }
        }
      } else {
        this.timeScale = 1;
      }
    } else {
      this.preKoSlowMoCooldown = Math.max(0, this.preKoSlowMoCooldown - dt);
      if (this.preKoSlowMo?.active) {
        this.preKoSlowMo.timer -= dt;
        const victim = this.players[this.preKoSlowMo.victimId];
        const attacker = this.players[this.preKoSlowMo.attackerId];
        if (!victim || victim.hp <= 0 || !attacker || attacker.hp <= 0 || this.preKoSlowMo.timer <= 0) {
          this.preKoSlowMo = null;
          this.preKoSlowMoCooldown = 5.5;
        } else {
          this.preKoSlowMo.focusPos = {
            x: (victim.pos.x + attacker.pos.x) * 0.5,
            y: (victim.pos.y + attacker.pos.y) * 0.5,
          };
          this.timeScale = 0.22;
        }
      } else {
        if (this.preKoSlowMoCooldown <= 0 && this.tryTriggerPreKoSlowMo()) {
          this.timeScale = 0.22;
        } else {
          this.timeScale = Math.min(1, this.timeScale + dt * 6.0);
        }
      }
    }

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

    // Advance playground trampoline rebound timers (kept running even after KO so animations finish)
    for (const [id, age] of this.trampolineBounceAge) {
      this.trampolineBounceAge.set(id, age + simDt);
    }

    // Keep visual effects animating even after KO
    this.updateVisualEffects(simDt);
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
            this.advanceWaterParkKoFall(p, simDt);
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
                this.sounds.onHealLick?.(this.soundAt(p.pos, p));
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
      this.kayakDriverInput.clear();
    }

    // 1. Update players (input, physics, eating, attack windups & spring throws)
    for (let pid = 0; pid < count; pid++) {
      this.updatePlayer(this.players[pid], effectiveFrames[pid], dt);
    }

    if (this.arena.waterpark) {
      this.updateWaterParkKayaks(dt);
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
          onRefill: (p) => this.sounds.onWaterRefill?.(this.soundAt(p.pos, p)),
          onFluff: (p) => this.sounds.onDryerFluff?.(this.soundAt(p.pos, p)),
        }
      );
      // Refilling the second cell while already aiming can also complete a charge.
      for (const p of this.players) {
        const bath = p.bath!;
        if (p.hp <= 0 || waterCharge(p) < 1) bath.powerReadyAt = null;
        else if (bath.powerReadyAt === null) {
          bath.powerReadyAt = this.simTime;
          this.sounds.onWaterReady?.(this.soundAt(p.pos, p));
        }
      }
    }

    if (this.arena.backyard) {
      updateBackyard(this.arena, this.sprinklers, this.players, dt, {
        onSprinklerWarn: (sp) => {
          this.sounds.onSprinklerWarn?.(this.soundAt(sp.pos));
        },
        onSprinklerStart: (sp) => {
          this.sounds.onSprinklerStart?.(this.soundAt(sp.pos));
          this.spawnBurstParticles(sp.pos, '#6ee7ff', 14, 180, 18);
        },
        onCatSoaked: (cat) => {
          this.sounds.onSprinklerSoak?.(this.soundAt(cat.pos, cat));
          this.spawnBurstParticles(cat.pos, '#38bdf8', 8, 175, cat.z + 20);
        },
        onCatDriedStep: (cat, finished) => {
          if (finished) {
            this.sounds.onBbqDryFinish?.(this.soundAt(cat.pos, cat));
            this.spawnBurstParticles(cat.pos, '#ffe699', 8, 145, cat.z + 22);
          }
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
        onColdParticle: (cat) => {
          this.sounds.onSnowChill?.(this.soundAt(cat.pos, cat));
          this.particles.push({
            pos: {
              x: cat.pos.x + (this.visualRand() - 0.5) * 26,
              y: cat.pos.y + (this.visualRand() - 0.5) * 26,
            },
            z: cat.z + 10 + this.visualRand() * 14,
            vel: {
              x: (this.visualRand() - 0.5) * 24,
              y: (this.visualRand() - 0.5) * 24,
            },
            radius: 2.2 + this.visualRand() * 1.6,
            color: this.visualRand() < 0.55 ? '#bae6fd' : '#ffffff',
            alpha: 0.78,
            timer: 0,
            duration: 0.36,
          });
        },
        onWarmSteam: (cat) => {
          this.sounds.onSnowWarm?.(this.soundAt(cat.pos, cat));
          for (let i = 0; i < 3; i++) {
            this.particles.push({
              pos: {
                x: cat.pos.x + (this.visualRand() - 0.5) * 20,
                y: cat.pos.y + (this.visualRand() - 0.5) * 20,
              },
              z: cat.z + 16 + this.visualRand() * 10,
              vel: {
                x: (this.visualRand() - 0.5) * 16,
                y: (this.visualRand() - 0.5) * 16,
              },
              radius: 3.4 + this.visualRand() * 2.0,
              color: '#fff6e5',
              alpha: 0.52,
              timer: 0,
              duration: 0.45,
            });
          }
        },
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
      if (this.arena.waterpark && p.waterpark) {
        if (p.waterpark.kayakId !== null) {
          // Seated cats ride inside the kayak hull (kayak resolves all reef/buoy/dock collisions).
          continue;
        }
        // On-foot cats on Water Park stay safely on their wooden starting dock (never walk on deep water).
        const dock =
          getDockForPos(this.arena, p.pos, 48) ??
          this.arena.waterpark.docks[p.pos.x < this.arena.width * 0.5 ? 0 : 1];
        clampCatToDock(dock, p.pos, p.vel, p.radius);
        p.groundZ = dock.surfaceHeight;
        p.z = dock.surfaceHeight;
        p.vz = 0;
        p.jumpPhase = 'grounded';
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
          this.sounds.onWallBump?.(this.soundAt(p.pos, p), impactSpeed);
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
              this.sounds.onRoombaBump?.(this.soundAt(box.pos, p), false);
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
    if (this.arena.treehouse && this.seesaws.length > 0) {
      updateTreehouseSeesaws(this.arena, this.seesaws, this.players, dt, {
        jumpGravity: this.config.jumpGravity,
        onSeesawSlam: (seesaw, slammer, riders, highPower) => {
          this.sounds.onSeesawSlam?.(this.soundAt(seesaw.config.pivot, slammer), highPower);
          if (highPower) {
            this.spawnBurstParticles(seesaw.hammerPos, '#d8a463', 10, 155, 8);
            this.spawnBurstParticles(seesaw.launchPos, '#a7e86b', 14, 195, 16);
            this.spawnBurstParticles(seesaw.launchPos, '#ffe885', 10, 160, 20);
            for (const r of riders) {
              this.spawnBurstParticles(r.pos, '#fff7cc', 8, 140, 16);
            }
            // Teamwork launch payoff: knockback shockwave around the Hammer End + brief Nine Lives Shield for grounded teammates!
            const launchedAlly = riders.some((r) => !this.areEnemies(slammer, r));
            if (launchedAlly) {
              const launchedIds = new Set(riders.map((r) => r.id));
              const center = { x: seesaw.hammerPos.x, y: seesaw.hammerPos.y };
              const radius = TREEHOUSE.slamWaveRadius;
              let waveHit = false;
              for (const target of this.players) {
                if (
                  target.hp <= 0 ||
                  !this.areEnemies(slammer, target) ||
                  launchedIds.has(target.id) ||
                  target.tunnelState ||
                  target.jumpPhase === 'airborne' ||
                  target.z > 75
                ) {
                  continue;
                }
                const dx = target.pos.x - center.x;
                const dy = target.pos.y - center.y;
                const d = Math.hypot(dx, dy);
                if (d - target.radius > radius) continue;
                if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(center, target.pos, obs))) continue;
                waveHit = true;
                const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
                const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
                const falloff = 1 - 0.35 * Math.min(1, d / radius);
                const kb = TREEHOUSE.slamWaveKnockback * falloff;
                target.knockbackVel.x += dirX * kb;
                target.knockbackVel.y += dirY * kb;
                target.hitstunTimer = Math.max(target.hitstunTimer, TREEHOUSE.slamWaveHitstun);
                target.knockbackLockTimer = Math.max(target.knockbackLockTimer, 0.28);
                target.isEating = false;
                target.isHealing = false;
                if (target.reviveTargetId !== null) this.interruptRevive(target, true);
                this.spawnBurstParticles(target.pos, '#ffe082', 8, 150, target.z + 12);
              }
              for (const clone of this.shadowClones) {
                if (!clone.alive || !this.areEnemyIds(slammer.id, clone.ownerId)) continue;
                const c = clone.state;
                if (c.z > 75) continue;
                const dx = c.pos.x - center.x;
                const dy = c.pos.y - center.y;
                const d = Math.hypot(dx, dy);
                if (d - c.radius > radius) continue;
                waveHit = true;
                const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
                const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
                const falloff = 1 - 0.35 * Math.min(1, d / radius);
                c.knockbackVel.x += dirX * TREEHOUSE.slamWaveKnockback * falloff;
                c.knockbackVel.y += dirY * TREEHOUSE.slamWaveKnockback * falloff;
                c.hitstunTimer = Math.max(c.hitstunTimer, TREEHOUSE.slamWaveHitstun);
              }
              this.slamWaves.push({
                id: this.nextEntityId++,
                ownerId: slammer.id,
                pos: center,
                z: 8,
                angle: seesaw.config.angle,
                radius,
                timer: 0,
                duration: 0.65,
                hit: waveHit,
              });
              for (const ally of this.players) {
                if (ally.hp <= 0 || this.areEnemies(slammer, ally)) continue;
                if (launchedIds.has(ally.id) || ally.z >= 90) continue;
                this.grantTomeBuff(ally.id, 'nine-lives', {
                  durationOverride: TREEHOUSE.slamShieldDuration,
                  silent: ally.id !== slammer.id,
                });
              }
            }
          } else {
            this.spawnBurstParticles(seesaw.hammerPos, '#d8a463', 5, 95, 8);
            this.spawnBurstParticles(seesaw.launchPos, '#bce88b', 6, 105, 10);
          }
        },
        onLowSlamHint: (slammer) => {
          if (!slammer.isAi && slammer.emptyNoticeCooldown <= 0) {
            slammer.emptyNoticeCooldown = 1.1;
            this.sounds.onSeesawHint?.(this.soundAt(slammer.pos, slammer));
            this.foodNoticeEvents.push({
              id: this.nextEntityId++,
              playerId: slammer.id,
              pos: { x: slammer.pos.x, y: slammer.pos.y },
              z: slammer.z,
              text: 'DROP FROM STUMP!',
              kind: 'empty',
              timer: 0,
              duration: 1.05,
            });
          }
        },
      });
    }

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
      this.updateWaterParkFish(dt, effectiveFrames);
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
          if (this.arena.waterpark && p.waterpark) {
            const wp = p.waterpark;
            wp.gunHoldTime = 0;
            wp.gunReadyAt = null;
            wp.eatingFish = false;
            wp.aimingGun = false;
            wp.disembarkHoldTimer = 0;
            wp.jumpHoldStartedNearDock = false;
            wp.idleGroomTimer = 0;
            if (wp.kayakId !== null) {
              const boat = this.kayaks.find((k) => k.id === wp.kayakId);
              if (boat) {
                if (boat.driverId === p.id) boat.driverId = null;
                if (boat.gunnerId === p.id) {
                  boat.gunnerId = null;
                  boat.gunCharge = 0;
                }
                if (boat.driverId === null && boat.gunnerId === null) {
                  boat.team = null;
                } else {
                  this.normalizeSoloBoatCaptain(boat);
                }
                const rightX = -Math.sin(boat.angle);
                const rightY = Math.cos(boat.angle);
                const side = p.id % 2 === 0 ? 1 : -1;
                wp.fellInWater = true;
                wp.fallTimer = 0;
                wp.fallSplashed = false;
                wp.fallVel = {
                  x: rightX * side * 132 + boat.vel.x * 0.35,
                  y: rightY * side * 132 + boat.vel.y * 0.35,
                };
                p.z = Math.max(p.z, boat.z + WATERPARK.kayak.seatZ + 4);
                p.vz = 195;
                p.groundZ = getWaterElevation(this.arena, p.pos, this.whirlpoolState);
              }
              wp.kayakId = null;
              wp.seat = null;
            }
          }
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
          this.sounds.onKO?.(this.soundAt(p.pos, p), wetKO, wetKO !== undefined);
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
          this.beginDramaticFinish(newlyKoIds);
        } else {
          this.clearNonMatchFinishState();
        }
        this.sounds.onRoundOver?.(this.winnerId, isMatchWin);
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
        this.beginDramaticFinish(newlyKoIds);
      } else {
        this.clearNonMatchFinishState();
      }
      this.sounds.onRoundOver?.(this.winnerId, isMatchWin);
    }
  }

  /** Normal round KOs stay snappy with no slow-mo or camera zoom. */
  private clearNonMatchFinishState(): void {
    this.preKoSlowMo = null;
    this.dramaticFinish = null;
    this.timeScale = 1;
  }

  /** Checks whether `attacker`'s side is one round away from winning the whole match. */
  private isOnMatchPoint(attacker: PlayerState): boolean {
    if (this.roundsToWin <= 0) return false;
    if (this.isTeamMode()) {
      const team = attacker.team;
      return team !== null && this.teamWins[team] >= this.roundsToWin - 1;
    }
    return attacker.wins >= this.roundsToWin - 1;
  }

  /**
   * Tekken/Smash-style pre-impact slow-motion right before a match-point finishing blow lands.
   * Only triggers when a match-point side is about to eliminate the LAST surviving opponent.
   */
  private tryTriggerPreKoSlowMo(): boolean {
    if (this.roundsToWin <= 0 || this.winnerId !== null) return false;
    const alive = this.players.filter((p) => p.hp > 0);
    if (alive.length < 2) return false;

    const isLastLivingEnemy = (attacker: PlayerState, victim: PlayerState): boolean => {
      if (!this.areEnemies(attacker, victim) || victim.hp <= 0) return false;
      for (const other of alive) {
        if (other.id !== victim.id && this.areEnemies(attacker, other)) return false;
      }
      return true;
    };

    // 1. Imminent lethal melee windup from a match-point cat against the final opponent
    for (const attacker of alive) {
      if (!this.isOnMatchPoint(attacker)) continue;
      if (attacker.meleePhase !== 'windup' || attacker.meleePhaseTimer <= 0.012) continue;
      const scratcher = this.isScratcherSwinger(attacker);
      const baseDmg = scratcher
        ? this.config.rampageSwingDamage
        : this.getPlayerStats(attacker).meleeDamage *
          (this.swingsPan(attacker) ? PAN_DAMAGE : this.swingsPillow(attacker) ? PILLOW_MELEE_DAMAGE : 1);
      const approxDmg = baseDmg * this.getEffectiveStatScale(attacker);
      const range = this.meleeRangeOf(attacker) + 48;
      const halfArc = this.meleeArcOf(attacker) * 0.55;

      for (const victim of alive) {
        if (!isLastLivingEnemy(attacker, victim)) continue;
        if (victim.tunnelState) continue;
        const effDmg = this.incomingDamage(victim, approxDmg);
        if (victim.hp > effDmg * 1.18) continue;
        if (Math.abs(victim.z - attacker.z) > MELEE_MAX_VERTICAL_DIFF + 14) continue;
        const dx = victim.pos.x - attacker.pos.x;
        const dy = victim.pos.y - attacker.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist - victim.radius > range) continue;
        const angDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - attacker.facingAngle));
        const slack = dist > 1 ? Math.asin(Math.min(1, victim.radius / dist)) : Math.PI;
        if (angDiff > halfArc + slack) continue;

        const focusPos = {
          x: (attacker.pos.x + victim.pos.x) * 0.5,
          y: (attacker.pos.y + victim.pos.y) * 0.5,
        };
        this.preKoSlowMo = {
          active: true,
          timer: 0.42,
          focusPos,
          victimId: victim.id,
          attackerId: attacker.id,
        };
        this.sounds.onDramaticPreSlowMo?.(this.soundAt(focusPos, attacker));
        return true;
      }
    }

    // 2. Incoming lethal Toy Spring / Water Shot / Snowball right about to strike the final opponent
    for (const dart of this.darts) {
      const attacker = this.players[dart.ownerId];
      if (!attacker || !this.isOnMatchPoint(attacker)) continue;
      const speed = Math.hypot(dart.vel.x, dart.vel.y);
      if (speed < 180) continue;
      const dirX = dart.vel.x / speed;
      const dirY = dart.vel.y / speed;

      for (const victim of alive) {
        if (!isLastLivingEnemy(attacker, victim)) continue;
        if (victim.tunnelState) continue;
        const estDmg = this.effectiveDartDamage(dart, victim.z);
        if (victim.hp > this.incomingDamage(victim, estDmg) * 1.2) continue;
        const rx = victim.pos.x - dart.pos.x;
        const ry = victim.pos.y - dart.pos.y;
        const along = rx * dirX + ry * dirY;
        if (along < 12 || along > 145) continue;
        const perp = Math.abs(rx * -dirY + ry * dirX);
        if (perp > victim.radius + dart.radius + 22) continue;

        const focusPos = {
          x: (dart.pos.x + victim.pos.x) * 0.5,
          y: (dart.pos.y + victim.pos.y) * 0.5,
        };
        this.preKoSlowMo = {
          active: true,
          timer: 0.38,
          focusPos,
          victimId: victim.id,
          attackerId: attacker.id,
        };
        this.sounds.onDramaticPreSlowMo?.(this.soundAt(focusPos, attacker));
        return true;
      }
    }

    return false;
  }

  /** Kicks off the post-KO dramatic finish (slow-mo impact + cozy sleeping KO & winner licking spotlight for match wins). */
  private beginDramaticFinish(newlyKoIds: PlayerId[]): void {
    this.preKoSlowMo = null;
    if (this.winnerId === null) return;
    const victimId =
      newlyKoIds[newlyKoIds.length - 1] ??
      this.players.find((p) => p.hp <= 0)?.id ??
      0;
    const victim = this.players[victimId];
    const killerId =
      this.lastHitBy[victimId] ??
      (this.winnerId !== 'draw' ? this.winnerId : null);
    const impactPos = victim
      ? { x: victim.pos.x, y: victim.pos.y }
      : { x: this.arena.width * 0.5, y: this.arena.height * 0.5 };
    const impactZ = victim ? victim.z + 20 : 20;

    // Defeated cat stays put and curls right up into a sleeping circle (no launching/flying!)
    if (victim && !victim.waterpark?.fellInWater) {
      victim.vel.x = 0;
      victim.vel.y = 0;
      victim.selfVel.x = 0;
      victim.selfVel.y = 0;
      victim.knockbackVel.x = 0;
      victim.knockbackVel.y = 0;
      // Celebratory gold + winner-colored impact spark burst!
      this.spawnBurstParticles(impactPos, '#ffd166', 22, 300, impactZ);
      this.spawnBurstParticles(impactPos, '#ffffff', 14, 240, impactZ + 6);
      if (killerId !== null && this.players[killerId]) {
        this.spawnBurstParticles(impactPos, this.players[killerId].color, 16, 260, impactZ);
      }
    }

    // Find winning cat(s) close beside the defeated cat so they pad over and lick it during celebration.
    // The sleeper curls up with its face toward the camera (screen-down, +y), so groomers take spots
    // behind or beside it and never block that face.
    const groomingWinnerIds: PlayerId[] = [];
    const groomSpots: Partial<Record<PlayerId, Vec2>> = {};
    if (victim && !victim.waterpark?.fellInWater && this.winnerId !== 'draw') {
      const GROOM_NEAR_RANGE = 175;
      const candidates = this.players
        .filter((p) => {
          if (p.hp <= 0) return false;
          const onWinningSide = this.isTeamMode()
            ? p.team === this.winnerTeam
            : p.id === this.winnerId;
          if (!onWinningSide) return false;
          if (p.waterpark && p.waterpark.kayakId !== null) return false;
          if (Math.abs(p.z - victim.z) > 55) return false;
          return Math.hypot(p.pos.x - victim.pos.x, p.pos.y - victim.pos.y) <= GROOM_NEAR_RANGE;
        })
        .sort(
          (a, b) =>
            Math.hypot(a.pos.x - victim.pos.x, a.pos.y - victim.pos.y) -
            Math.hypot(b.pos.x - victim.pos.x, b.pos.y - victim.pos.y)
        );
      // Behind-left, behind-right, straight behind, then the two flanks (screen-up is -y)
      const slotDirs: Vec2[] = [
        { x: -0.8, y: -0.6 },
        { x: 0.8, y: -0.6 },
        { x: 0, y: -1 },
        { x: -1, y: 0.1 },
        { x: 1, y: 0.1 },
      ];
      const pad = WALL_THICKNESS + PLAYER_RADIUS + 4;
      const free = slotDirs
        .map((d) => ({ x: victim.pos.x + d.x * SLEEPER_LICK_DIST, y: victim.pos.y + d.y * SLEEPER_LICK_DIST }))
        .filter(
          (spot) =>
            spot.x > pad &&
            spot.x < this.arena.width - pad &&
            spot.y > pad &&
            spot.y < this.arena.height - pad &&
            !this.collidesWithSolidObstacle(spot, PLAYER_RADIUS)
        );
      for (const p of candidates) {
        if (free.length === 0) break;
        let best = 0;
        for (let i = 1; i < free.length; i++) {
          if (
            Math.hypot(free[i].x - p.pos.x, free[i].y - p.pos.y) <
            Math.hypot(free[best].x - p.pos.x, free[best].y - p.pos.y)
          ) {
            best = i;
          }
        }
        groomSpots[p.id] = free.splice(best, 1)[0];
        groomingWinnerIds.push(p.id);
      }
    }

    this.hitstopTimer = Math.max(this.hitstopTimer, 0.18);
    this.timeScale = 0;
    this.dramaticFinish = {
      isMatchWin: true,
      elapsed: 0,
      phase: 'hitstop',
      impactPos,
      impactZ,
      victimId,
      killerId,
      winnerId: this.winnerId,
      winnerTeam: this.winnerTeam,
      groomingWinnerIds,
      activelyGroomingIds: [],
      groomSpots,
      // Linger a little longer when a winner pads over to lick the sleeper, so the moment reads
      resultsDelaySec: groomingWinnerIds.length > 0 ? 5.4 : 3.95,
      spotlightFired: false,
    };

    this.sounds.onDramaticFinish?.(this.soundAt(impactPos, victim), true);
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
        this.advanceWaterParkKoFall(p, dt);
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
      p.waterpark.boardCooldown = Math.max(0, p.waterpark.boardCooldown - dt);
      p.waterpark.fishEatTimer = Math.max(0, p.waterpark.fishEatTimer - dt);
      p.waterpark.seatHopTimer = Math.max(0, p.waterpark.seatHopTimer - dt);
      if (p.waterpark.kayakId !== null) {
        const boat = this.kayaks.find((k) => k.id === p.waterpark!.kayakId);
        if (boat) {
          this.updateWaterParkPlayerInBoat(p, boat, rawFrame, dt);
          return;
        }
        p.waterpark.kayakId = null;
        p.waterpark.seat = null;
      } else {
        // On the wooden starting dock: Jump (or Paw near a boat) boards a kayak!
        if (p.waterpark.boardCooldown <= 0 && (rawFrame.jumpPressed || rawFrame.meleePressed)) {
          const boardable = getNearestBoardableKayak(p, this.kayaks, this.players);
          if (boardable) {
            this.boardKayak(p, boardable);
            return;
          }
        }
        // Disable toy springs on dock (Water Park uses boat-mounted high-pressure water cannons).
        rawFrame = { ...rawFrame, dartPressed: false, dartHeld: false, jumpPressed: false, jumpHeld: false };
      }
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
        this.sounds.onCanPopOpen?.(this.soundAt(can.pos, p));
        this.spawnBurstParticles(can.pos, '#ffad96', 10, 115, can.z + 8);
        this.spawnBurstParticles(can.pos, '#ffe680', 7, 90, can.z + 10);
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
        this.sounds.onSpringEmpty?.(this.soundAt(p.pos, p));
        this.foodNoticeEvents.push({
          id: this.nextEntityId++,
          playerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          text: tooHighObs.trampolineOnly
            ? this.arena.treehouse
              ? 'USE SEESAW!'
              : 'USE TRAMPOLINE!'
            : 'TOO HIGH · USE STEP',
          kind: 'empty',
          timer: 0,
          duration: 0.9,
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
        if (sb.packSoundTimer <= 0) {
          sb.packSoundTimer = 0.27;
          this.sounds.onSnowballPack?.(this.soundAt(p.pos, p), false);
        }
        sb.packParticleTimer -= dt;
        if (sb.packParticleTimer <= 0) {
          sb.packParticleTimer = 0.13;
          const pFx = Math.cos(p.facingAngle);
          const pFy = Math.sin(p.facingAngle);
          this.particles.push({
            pos: {
              x: p.pos.x + pFx * 16 + (this.visualRand() - 0.5) * 14,
              y: p.pos.y + pFy * 16 + (this.visualRand() - 0.5) * 14,
            },
            z: p.z + 5 + this.visualRand() * 8,
            vel: {
              x: (this.visualRand() - 0.5) * 75,
              y: (this.visualRand() - 0.5) * 75,
            },
            radius: 2.5 + this.visualRand() * 1.8,
            color: this.visualRand() < 0.7 ? '#ffffff' : '#dbeafe',
            alpha: 0.85,
            timer: 0,
            duration: 0.26,
          });
        }
        if (sb.packProgress >= 1 - 1e-6) {
          sb.packProgress = Math.max(0, sb.packProgress - 1);
          p.springs = Math.min(SNOW_BACKYARD.snowballMax, p.springs + 1);
          p.emptySpringFlashTimer = 0;
          this.sounds.onSnowballPack?.(this.soundAt(p.pos, p), true);
          const pFx = Math.cos(p.facingAngle);
          const pFy = Math.sin(p.facingAngle);
          this.spawnBurstParticles(
            { x: p.pos.x + pFx * 15, y: p.pos.y + pFy * 15 },
            '#ffffff',
            8,
            135,
            p.z + 10
          );
          if (p.springs >= SNOW_BACKYARD.snowballMax) {
            sb.packing = false;
            sb.packProgress = 0;
            this.foodNoticeEvents.push({
              id: this.nextEntityId++,
              playerId: p.id,
              pos: { x: p.pos.x, y: p.pos.y },
              z: p.z,
              text: `MAX ${SNOW_BACKYARD.snowballMax}!`,
              kind: 'finished',
              timer: 0,
              duration: 0.8,
            });
          }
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
      this.sounds.onDash?.(this.soundAt(p.pos, p));
      this.spawnBurstParticles(p.pos, p.accentColor, 10, 180, p.z);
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

        this.sounds.onJump?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#f5ebe0', 7, 115, p.z);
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
      this.particles.push({
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        vel: { x: 0, y: 0 },
        radius: p.radius * 0.78,
        color: p.color,
        alpha: 0.4,
        timer: 0,
        duration: 0.16,
      });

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

          this.sounds.onBrake?.(this.soundAt(p.pos, p));
          this.spawnBurstParticles(p.pos, '#ffe66d', 5, 95);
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
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.85,
              y: p.pos.y - fy * p.radius * 0.85,
            },
            z: p.z,
            vel: {
              x: -fx * 45 + (this.visualRand() - 0.5) * 26,
              y: -fy * 45 + (this.visualRand() - 0.5) * 26,
            },
            radius: 3.5,
            color: p.accentColor,
            alpha: 0.55,
            timer: 0,
            duration: 0.2,
          });
        }
        if (p.directStepAudioTimer <= 0) {
          p.directStepAudioTimer = 0.26;
          this.sounds.onMoveTap?.(0.65 * statScale, this.soundAt(p.pos, p));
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
        this.sounds.onMoveTap?.(pitchRatio, this.soundAt(p.pos, p));

        this.particles.push({
          pos: {
            x: p.pos.x - fx * p.radius * 0.85,
            y: p.pos.y - fy * p.radius * 0.85,
          },
          vel: {
            x: -fx * 55 + (this.visualRand() - 0.5) * 30,
            y: -fy * 55 + (this.visualRand() - 0.5) * 30,
          },
          radius: 4,
          color: p.accentColor,
          alpha: 0.65,
          timer: 0,
          duration: 0.22,
        });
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
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.85,
              y: p.pos.y - fy * p.radius * 0.85,
            },
            vel: {
              x: -fx * 45 + (this.visualRand() - 0.5) * 26,
              y: -fy * 45 + (this.visualRand() - 0.5) * 26,
            },
            radius: 3.5,
            color: p.accentColor,
            alpha: 0.55,
            timer: 0,
            duration: 0.2,
          });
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
        if (diff > 0.55 && this.visualRand() < 0.42) {
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.7,
              y: p.pos.y - fy * p.radius * 0.7,
            },
            vel: {
              x: (this.visualRand() - 0.5) * 35,
              y: (this.visualRand() - 0.5) * 35,
            },
            radius: 3.5 + this.visualRand() * 2.5,
            color: '#d8e2dc',
            alpha: 0.5,
            timer: 0,
            duration: 0.28,
          });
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

        this.sounds.onBrake?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#ffe66d', 5, 95);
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
          this.sounds.onBrake?.(this.soundAt(p.pos, p));
          this.spawnBurstParticles(p.pos, '#ffe66d', 4, 85);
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
    if (
      p.zoomiesTimer > 0 &&
      Math.hypot(p.vel.x, p.vel.y) > 85 &&
      this.visualRand() < Math.min(0.65, dt * 26)
    ) {
      this.particles.push({
        pos: {
          x: p.pos.x - fx * p.radius * 0.7 + (this.visualRand() - 0.5) * 14,
          y: p.pos.y - fy * p.radius * 0.7 + (this.visualRand() - 0.5) * 14,
        },
        z: p.z + 8 + this.visualRand() * 14,
        vel: {
          x: -p.vel.x * 0.18 + (this.visualRand() - 0.5) * 35,
          y: -p.vel.y * 0.18 + (this.visualRand() - 0.5) * 35,
        },
        radius: 2.8 + this.visualRand() * 2.4,
        color: this.visualRand() < 0.55 ? '#ff9f1c' : '#ffe066',
        alpha: 0.78,
        timer: 0,
        duration: 0.24,
      });
    }

    // Subtle powdery snow kicks beneath running paws on Snowy Backyard
    if (
      p.snowBackyard?.onSnow &&
      p.jumpPhase === 'grounded' &&
      Math.hypot(p.vel.x, p.vel.y) > 95 &&
      this.visualRand() < Math.min(0.45, dt * 16)
    ) {
      this.particles.push({
        pos: {
          x: p.pos.x - fx * p.radius * 0.65 + (this.visualRand() - 0.5) * 14,
          y: p.pos.y - fy * p.radius * 0.65 + (this.visualRand() - 0.5) * 14,
        },
        z: p.z + 3 + this.visualRand() * 6,
        vel: {
          x: -p.vel.x * 0.14 + (this.visualRand() - 0.5) * 32,
          y: -p.vel.y * 0.14 + (this.visualRand() - 0.5) * 32,
        },
        radius: 2.2 + this.visualRand() * 1.8,
        color: this.visualRand() < 0.72 ? '#ffffff' : '#dbeafe',
        alpha: 0.72,
        timer: 0,
        duration: 0.24,
      });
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
    if (p.megaShotCharges > 0 && p.springAim && !p.kitchenItem && this.visualRand() < dt * 11) {
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      this.particles.push({
        pos: {
          x: p.pos.x + fx * (p.radius + 5) + (this.visualRand() - 0.5) * 10,
          y: p.pos.y + fy * (p.radius + 5) + (this.visualRand() - 0.5) * 10,
        },
        z: p.z + 15 + this.visualRand() * 8,
        vel: {
          x: fx * (25 + this.visualRand() * 35) + (this.visualRand() - 0.5) * 40,
          y: fy * (25 + this.visualRand() * 35) + (this.visualRand() - 0.5) * 40,
        },
        radius: 2.3 + this.visualRand() * 1.5,
        color: this.visualRand() < 0.55 ? '#ffd166' : '#ff6b35',
        alpha: 0.92,
        timer: 0,
        duration: 0.25,
      });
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
          this.sounds.onSpringEmpty?.(this.soundAt(p.pos, p));
          // The bathroom uses the empty meter and a pulse at the water sources.
          if (!p.bath) this.foodNoticeEvents.push({
            id: this.nextEntityId++,
            playerId: p.id,
            pos: { x: p.pos.x, y: p.pos.y },
            z: p.z,
            text: p.snowBackyard
              ? isCatOnSnow(this.arena, p)
                ? `HOLD ${p.rangedLabel ?? 'SPRING'} TO PACK`
                : 'STEP IN SNOW'
              : 'NO SPRINGS',
            kind: 'empty',
            timer: 0,
            duration: 0.85,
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
          this.sounds.onLand?.(this.soundAt(p.pos, p), supportZ > 0);
          this.spawnBurstParticles(p.pos, '#f5ebe0', 6, 105, supportZ);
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
      this.sounds.onTunnelExit?.(this.soundAt(p.pos, p));
      this.spawnBurstParticles(exitMouth, '#ffe896', 10, 155, exitZ + 10);
      this.spawnBurstParticles(exitMouth, '#ffffff', 6, 110, exitZ + 8);
    }
  }

  /** Starts a vine-ladder climb if `p` stands at a free ladder foot and isn't aiming away from it. */
  private tryStartLadderClimb(p: PlayerState, aim: Vec2): boolean {
    const ladder = ladderNear(this.arena, p.pos);
    if (!ladder || !p.treehouse) return false;
    if (this.players.some((o) => o !== p && o.hp > 0 && o.treehouse?.climb?.ladderId === ladder.id)) return false;
    const tx = ladder.hang.x - p.pos.x;
    const ty = ladder.hang.y - p.pos.y;
    const td = Math.hypot(tx, ty);
    const ad = Math.hypot(aim.x, aim.y);
    if (td > 1 && ad > 1e-3 && (aim.x * tx + aim.y * ty) / (td * ad) < -0.3) return false;

    p.treehouse.climb = { ladderId: ladder.id, progress: 0, startPos: { x: p.pos.x, y: p.pos.y } };
    p.jumpCooldownTimer = this.config.jumpCooldown;
    p.dashTimer = 0;
    p.springHoldTime = 0;
    p.springAim = null;
    p.isEating = false;
    p.eatingCan = false;
    this.stopHealing(p);
    this.clearAimState(p);
    this.sounds.onJump?.(this.soundAt(p.pos, p));
    return true;
  }

  /** Advances a slow vine-ladder climb; Dash lets go, finishing steps the cat onto the canopy deck. */
  private advanceLadderClimb(p: PlayerState, frame: PlayerControlFrame, dt: number): void {
    const th = p.treehouse!;
    const climb = th.climb!;
    const ladder = this.arena.treehouse?.ladders.find((l) => l.id === climb.ladderId);
    if (!ladder) {
      th.climb = null;
      return;
    }
    if (frame.dashPressed) {
      this.dropOffLadder(p);
      return;
    }
    climb.progress = Math.min(1, climb.progress + dt / TREEHOUSE.ladderClimbTime);
    const mount = Math.min(1, climb.progress / TREEHOUSE.ladderMountFrac);
    // Last stretch: front paws already on the deck, the cat hauls itself over the lip to the landing spot
    const over = Math.max(0, (climb.progress - (1 - TREEHOUSE.ladderDismountFrac)) / TREEHOUSE.ladderDismountFrac);
    p.pos.x = climb.startPos.x + (ladder.hang.x - climb.startPos.x) * mount + (ladder.top.x - ladder.hang.x) * over;
    p.pos.y = climb.startPos.y + (ladder.hang.y - climb.startPos.y) * mount + (ladder.top.y - ladder.hang.y) * over;
    p.z = ladderClimbZ(ladder, climb.progress);
    p.groundZ = p.z;
    p.vz = 0;
    p.jumpPhase = 'grounded';
    p.vel.x = p.vel.y = 0;
    p.selfVel.x = p.selfVel.y = 0;
    p.knockbackVel.x = p.knockbackVel.y = 0;
    p.facingAngle = ladder.faceAngle;
    p.isEating = false;
    this.stopHealing(p);

    if (climb.progress >= 1) {
      th.climb = null;
      p.pos.x = ladder.top.x;
      p.pos.y = ladder.top.y;
      p.z = ladder.topZ;
      p.groundZ = ladder.topZ;
      p.jumpPhase = 'land';
      p.jumpLandTimer = JUMP_LAND_DURATION;
      th.wasAirborne = false;
      th.airborneFromZ = ladder.topZ;
      th.peakZ = ladder.topZ;
      this.sounds.onLand?.(this.soundAt(p.pos, p), true);
      this.spawnBurstParticles(p.pos, '#b7e48a', 8, 120, ladder.topZ + 6);
    }
  }

  /** Lets go of (or gets knocked off) a vine ladder: the cat drops back to the meadow below. */
  private dropOffLadder(p: PlayerState): void {
    const th = p.treehouse;
    const climb = th?.climb;
    if (!th || !climb) return;
    const ladder = this.arena.treehouse?.ladders.find((l) => l.id === climb.ladderId);
    th.climb = null;
    const away = (ladder?.faceAngle ?? p.facingAngle) + Math.PI;
    const push = TREEHOUSE.ladderDropPush;
    p.jumpPhase = 'airborne';
    p.vz = 0;
    p.groundZ = 0;
    p.jumpAirDuration = 0;
    p.jumpAirElapsed = 0;
    p.jumpAirGravity = 0;
    p.jumpVaultHeight = 0;
    p.jumpAirVel = { x: 0, y: 0 };
    p.selfVel.x = Math.cos(away) * push;
    p.selfVel.y = Math.sin(away) * push;
    p.vel.x = p.selfVel.x;
    p.vel.y = p.selfVel.y;
    th.wasAirborne = true;
    th.airborneFromZ = 0;
    th.peakZ = p.z;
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
              this.sounds.onTunnelEnter?.(this.soundAt(tunnel.a, p));
              this.spawnBurstParticles(tunnel.a, '#fff2d0', 8, 125, aZ + 8);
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
              this.sounds.onTunnelEnter?.(this.soundAt(tunnel.b, p));
              this.spawnBurstParticles(tunnel.b, '#fff2d0', 8, 125, bZ + 8);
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

          this.trampolineBounceAge.set(tr.id, 0);
          this.sounds.onTrampolineBounce?.(this.soundAt(tr.pos, p));
          this.spawnBurstParticles(tr.pos, '#ffe66d', 12, 175, tr.surfaceHeight + 6);
          this.spawnBurstParticles(tr.pos, '#ffffff', 8, 125, tr.surfaceHeight + 8);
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
      this.spawnBurstParticles(p.pos, '#d1fae5', 8, 120, p.z + 18);
      this.foodNoticeEvents.push({
        id: this.nextEntityId++,
        playerId: p.id,
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        text: 'PACK EXPIRED!',
        kind: 'empty',
        timer: 0,
        duration: 1.0,
      });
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
          this.foodNoticeEvents.push({
            id: this.nextEntityId++,
            playerId: p.id,
            pos: { x: p.pos.x, y: p.pos.y },
            z: p.z,
            text: 'FULL HP!',
            kind: 'finished',
            timer: 0,
            duration: 0.9,
          });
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

    // Gentle rhythmic grooming lick + soothing purr chime
    if (p.healSoundTimer <= 0) {
      p.healSoundTimer = 0.36;
      this.sounds.onHealLick?.(this.soundAt(p.pos, p));
    }

    // Soft rising emerald-mint & warm blush healing sparkles around the healed cat
    if (p.healParticleTimer <= 0) {
      p.healParticleTimer = 0.15;
      const healColors = ['#34d399', '#6ee7b7', '#a7f3d0', '#fbcfe8'];
      const ang = this.visualRand() * Math.PI * 2;
      const rad = 8 + this.visualRand() * 14;
      this.particles.push({
        pos: {
          x: target.pos.x + Math.cos(ang) * rad,
          y: target.pos.y + Math.sin(ang) * rad,
        },
        z: target.z + 10 + this.visualRand() * 18,
        vel: {
          x: Math.cos(ang) * 18 + (this.visualRand() - 0.5) * 16,
          y: Math.sin(ang) * 18 + (this.visualRand() - 0.5) * 16,
        },
        radius: 2.6 + this.visualRand() * 2.1,
        color: healColors[Math.floor(this.visualRand() * healColors.length)],
        alpha: 0.9,
        timer: 0,
        duration: 0.42 + this.visualRand() * 0.2,
      });
      // When licking a teammate, emit an extra soft sparkle bridging healer -> teammate
      if (target !== p) {
        const mix = 0.35 + this.visualRand() * 0.35;
        this.particles.push({
          pos: {
            x: p.pos.x + (target.pos.x - p.pos.x) * mix + (this.visualRand() - 0.5) * 8,
            y: p.pos.y + (target.pos.y - p.pos.y) * mix + (this.visualRand() - 0.5) * 8,
          },
          z: p.z + (target.z - p.z) * mix + 14 + this.visualRand() * 8,
          vel: {
            x: (target.pos.x - p.pos.x) * 0.55 + (this.visualRand() - 0.5) * 14,
            y: (target.pos.y - p.pos.y) * 0.55 + (this.visualRand() - 0.5) * 14,
          },
          radius: 2.4 + this.visualRand() * 1.6,
          color: this.visualRand() < 0.45 ? '#fbcfe8' : '#6ee7b7',
          alpha: 0.88,
          timer: 0,
          duration: 0.36 + this.visualRand() * 0.16,
        });
      }
    }

    // Auto-stop without wasting remaining charge when target HP hits max or pack runs out
    if (p.healPackRemaining <= 0.01) {
      p.healPackRemaining = 0;
      p.healPackTimer = 0;
      p.healPackDuration = 0;
      this.stopHealing(p, true);
      this.sounds.onHealFinish?.(this.soundAt(p.pos, p));
      this.spawnBurstParticles(target.pos, '#34d399', 12, 165, target.z + 18);
      this.spawnBurstParticles(target.pos, '#d1fae5', 8, 125, target.z + 20);
      this.foodNoticeEvents.push({
        id: this.nextEntityId++,
        playerId: p.id,
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        text: 'PACK USED!',
        kind: 'finished',
        timer: 0,
        duration: 1.0,
      });
    } else if (target.hp >= target.maxHp - 0.01) {
      target.hp = target.maxHp;
      this.stopHealing(p, true);
      this.sounds.onHealFinish?.(this.soundAt(target.pos, target));
      this.spawnBurstParticles(target.pos, '#6ee7b7', 10, 155, target.z + 18);
      this.foodNoticeEvents.push({
        id: this.nextEntityId++,
        playerId: target.id,
        pos: { x: target.pos.x, y: target.pos.y },
        z: target.z,
        text: 'FULL HP!',
        kind: 'finished',
        timer: 0,
        duration: 0.95,
      });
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
      this.sounds.onReviveInterrupt?.(this.soundAt(fxPos, reviver));
      this.spawnBurstParticles(fxPos, '#ff6b6b', 12, 180, fxZ + 14);
      this.spawnBurstParticles(fxPos, '#ffd166', 8, 130, fxZ + 16);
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

    this.sounds.onReviveComplete?.(this.soundAt(ally.pos, ally));
    this.spawnBurstParticles(ally.pos, '#fde047', 16, 210, ally.z + 18);
    this.spawnBurstParticles(ally.pos, '#6ee7b7', 14, 175, ally.z + 20);
    this.spawnBurstParticles(ally.pos, '#ffffff', 10, 145, ally.z + 24);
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
      this.sounds.onReviveStart?.(this.soundAt(ally.pos, p));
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

    // Rhythmic soothing lick + ascending harmonic chime audio cue
    if (p.reviveSoundTimer <= 0) {
      // Gently accelerates slightly from 0.52s -> 0.36s as revival nears completion!
      p.reviveSoundTimer = 0.52 - ally.reviveProgress * 0.16;
      this.sounds.onReviveTick?.(this.soundAt(ally.pos, p), ally.reviveProgress);
    }

    // Soft rising mint-to-golden life sparkles flowing from reviver to downed teammate
    if (p.reviveParticleTimer <= 0) {
      p.reviveParticleTimer = 0.14 - ally.reviveProgress * 0.05;
      const prog = ally.reviveProgress;
      const palette =
        prog < 0.4
          ? ['#6ee7b7', '#a7f3d0', '#fbcfe8']
          : prog < 0.8
            ? ['#fde047', '#fbbf24', '#6ee7b7']
            : ['#ffffff', '#fef08a', '#fde047'];
      const ang = this.visualRand() * Math.PI * 2;
      const rad = 12 + this.visualRand() * 20;
      this.particles.push({
        pos: {
          x: ally.pos.x + Math.cos(ang) * rad,
          y: ally.pos.y + Math.sin(ang) * rad,
        },
        z: ally.z + 8 + this.visualRand() * (14 + prog * 18),
        vel: {
          x: Math.cos(ang) * 14 + (this.visualRand() - 0.5) * 14,
          y: Math.sin(ang) * 14 + (this.visualRand() - 0.5) * 14,
        },
        radius: 2.3 + this.visualRand() * (1.8 + prog * 1.1),
        color: palette[Math.floor(this.visualRand() * palette.length)],
        alpha: 0.92,
        timer: 0,
        duration: 0.45 + this.visualRand() * 0.25,
      });
      // Soft bridging sparkle between the licking cat and the sleeping teammate
      const mix = 0.3 + this.visualRand() * 0.45;
      this.particles.push({
        pos: {
          x: p.pos.x + (ally.pos.x - p.pos.x) * mix + (this.visualRand() - 0.5) * 8,
          y: p.pos.y + (ally.pos.y - p.pos.y) * mix + (this.visualRand() - 0.5) * 8,
        },
        z: p.z + (ally.z - p.z) * mix + 12 + this.visualRand() * 8,
        vel: {
          x: (ally.pos.x - p.pos.x) * 0.55 + (this.visualRand() - 0.5) * 12,
          y: (ally.pos.y - p.pos.y) * 0.55 + (this.visualRand() - 0.5) * 12,
        },
        radius: 2.2 + this.visualRand() * 1.4,
        color: prog > 0.5 ? '#fef08a' : '#fbcfe8',
        alpha: 0.88,
        timer: 0,
        duration: 0.34 + this.visualRand() * 0.16,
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
    this.spawnBurstParticles(p.pos, '#ffd166', 14, 210, p.z + 18);
    this.foodNoticeEvents.push({
      id: this.nextEntityId++,
      playerId: p.id,
      pos: { x: p.pos.x, y: p.pos.y },
      z: p.z,
      text: 'WELL FED!',
      kind: 'finished',
      timer: 0,
      duration: 1.0,
    });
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

        if (p.eatLickSoundTimer <= 0) {
          p.eatLickSoundTimer = 0.24;
          this.sounds.onTreatLick?.(this.soundAt(openCan.pos, p));
        }
        if (p.eatLickParticleTimer <= 0) {
          p.eatLickParticleTimer = 0.18;
          this.particles.push({
            pos: {
              x: openCan.pos.x + (this.visualRand() - 0.5) * 12,
              y: openCan.pos.y + (this.visualRand() - 0.5) * 12,
            },
            z: openCan.z + 8,
            vel: { x: (this.visualRand() - 0.5) * 44, y: (this.visualRand() - 0.5) * 44 },
            radius: 2.7 + this.visualRand() * 1.6,
            color: needsHp && this.visualRand() < 0.45 ? '#7ef0a8' : this.visualRand() < 0.5 ? '#ff9f89' : '#ffe082',
            alpha: 0.88,
            timer: 0,
            duration: 0.28,
          });
        }
        if (openCan.foodAmount <= 0.01) {
          openCan.foodAmount = 0;
          openCan.state = 'broken';
          openCan.age = 0;
          this.sounds.onTreatFinish?.(this.soundAt(openCan.pos, p));
          this.spawnBurstParticles(openCan.pos, '#ffad96', 10, 145, openCan.z + 8);
          this.spawnBurstParticles(openCan.pos, '#ffd166', 8, 120, openCan.z + 10);
          this.foodNoticeEvents.push({
            id: this.nextEntityId++,
            playerId: p.id,
            pos: { x: openCan.pos.x, y: openCan.pos.y },
            z: openCan.z,
            text: 'YUM!',
            kind: 'finished',
            timer: 0,
            duration: 1.0,
          });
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
            this.sounds.onFeederEmpty?.(this.soundAt(bowl, p));
            this.foodNoticeEvents.push({
              id: this.nextEntityId++,
              playerId: p.id,
              pos: { x: bowl.x, y: bowl.y },
              text: 'NO FOOD!',
              kind: 'empty',
              timer: 0,
              duration: 1.0,
            });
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

      // Rhythmic dry kibble crunch sound effect
      if (p.eatLickSoundTimer <= 0) {
        p.eatLickSoundTimer = 0.24;
        this.sounds.onFeederCrunch?.(this.soundAt(targetPos, p));
      }

      // Crunchy golden-brown kibble crumbs & happy sparkles while munching
      if (p.eatLickParticleTimer <= 0) {
        p.eatLickParticleTimer = 0.2;
        const crumbColors = ['#c9883a', '#9c5d26', '#e6b15c', '#fff3b0'];
        this.particles.push({
          pos: {
            x: targetPos.x + (this.visualRand() - 0.5) * 14,
            y: targetPos.y + (this.visualRand() - 0.5) * 14,
          },
          z: 8,
          vel: {
            x: (this.visualRand() - 0.5) * 56,
            y: (this.visualRand() - 0.5) * 56,
          },
          radius: 2.3 + this.visualRand() * 1.6,
          color: crumbColors[Math.floor(this.visualRand() * crumbColors.length)],
          alpha: 0.85,
          timer: 0,
          duration: 0.26 + this.visualRand() * 0.14,
        });
      }

      if (this.feeder.amount <= 0.01) {
        this.feeder.amount = 0;
        this.sounds.onTreatFinish?.(this.soundAt(targetPos, p));
        this.spawnBurstParticles(targetPos, '#ffe66d', 10, 145, 8);
        p.emptyNoticeCooldown = 1.1;
        this.feeder.emptyClinkTimer = 0.35;
        this.foodNoticeEvents.push({
          id: this.nextEntityId++,
          playerId: p.id,
          pos: { x: targetPos.x, y: targetPos.y },
          text: 'NO FOOD LEFT!',
          kind: 'finished',
          timer: 0,
          duration: 1.05,
        });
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

    // Rhythmic wet licking sound effect
    if (p.eatLickSoundTimer <= 0) {
      p.eatLickSoundTimer = 0.25;
      this.sounds.onTreatLick?.(this.soundAt(targetPos, p));
    }

    // Tiny creamy puree droplets & happy golden sparkles while licking
    if (p.eatLickParticleTimer <= 0) {
      p.eatLickParticleTimer = 0.22;
      const pureeColor =
        treat.flavor === 'salmon'
          ? '#ffab91'
          : treat.flavor === 'tuna'
            ? '#f8a5a0'
            : '#ffe082';
      this.particles.push({
        pos: {
          x: targetPos.x + (this.visualRand() - 0.5) * 10,
          y: targetPos.y + (this.visualRand() - 0.5) * 10,
        },
        vel: {
          x: (this.visualRand() - 0.5) * 48,
          y: (this.visualRand() - 0.5) * 48,
        },
        radius: 2.6 + this.visualRand() * 1.8,
        color: this.visualRand() < 0.65 ? pureeColor : '#fff3b0',
        alpha: 0.85,
        timer: 0,
        duration: 0.28 + this.visualRand() * 0.14,
      });
    }

    // Check if the treat stick was just licked completely clean
    if (treat.amount <= 0.01) {
      treat.amount = 0;
      this.sounds.onTreatFinish?.(this.soundAt(targetPos, p));
      this.spawnBurstParticles(targetPos, '#ffe66d', 12, 160);
      this.spawnBurstParticles(targetPos, '#ffb3c6', 8, 120);
      this.foodNoticeEvents.push({
        id: this.nextEntityId++,
        playerId: p.id,
        pos: { x: targetPos.x, y: targetPos.y },
        text: 'ALL GONE!',
        kind: 'finished',
        timer: 0,
        duration: 1.0,
      });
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
    if (!this.kitchenItems.length || p.itemFollowThrough > 0 || p.meleePhase !== 'idle' ||
        p.hitstunTimer > 0 || p.skillActive || p.skillPending || p.dashTimer > 0 ||
        p.jumpPhase === 'airborne' || p.jumpPhase === 'crouch') return false;
    const strictCombatCone = this.hasEnemyInMeleeStrikeZone(p, facing);
    const item = nearestKitchenItem(this.arena, this.kitchenItems, p, facing, strictCombatCone);
    if (!item) return false;
    // After a northward jump, face back into the kitchen for a tap throw.
    if (item.rackAccess && Math.sin(p.facingAngle) < -0.5) p.facingAngle = Math.PI / 2;
    if (item.kind === 'can') item.waitForRelease = held;
    p.kitchenItem = item;
    item.owner = p.id;
    item.state = 'held';
    item.age = 0;
    this.sounds.onItemPickup?.(this.soundAt(item.pos, p), item.kind);
    this.spawnBurstParticles(item.pos, '#ffe296', 6, 78, item.z + 8);
    return true;
  }

  private startKitchenToss(p: PlayerState, precision: boolean, charge = 0): void {
    const item = p.kitchenItem;
    if (!item || item.state !== 'held' || p.meleePhase !== 'idle' || p.hitstunTimer > 0 ||
        p.skillActive || p.dashTimer > 0 || p.jumpPhase === 'airborne' || p.jumpPhase === 'crouch') return;
    item.state = 'windup';
    item.angle = p.facingAngle;
    item.precision = precision;
    item.charge = precision ? charge : 0;
    item.age = 0;
  }

  private dishAim(
    p: PlayerState, precision: boolean, baseAngle = p.facingAngle,
    kind: KitchenKind = p.kitchenItem?.kind ?? 'plate', charge = 0
  ) {
    const chargeMult = precision ? throwChargeRangeMult(charge) : 1;
    const range = this.config.dartRange * itemRangeMult(kind) * chargeMult * getElevationRangeMult(p.z);
    const impactRadius = kind === 'can' ? 48 : itemImpactRadius(kind);
    const aim = this.springLaunchAim(
      p,
      precision,
      range,
      baseAngle,
      false,
      0,
      false,
      kind === 'can' && this.config.canLobToAllyEnabled
    );
    if (aim.targetZ !== null) {
      const offset = baseAngle + aim.delta - aim.angle;
      const along = aim.distance * Math.cos(offset);
      const lateral = Math.abs(aim.distance * Math.sin(offset));
      // Only shorten the arc for a cat inside the impact corridor.
      if (along > 0 && along <= range && lateral < impactRadius) {
        return { angle: aim.angle, range, targetDistance: along, targetHeight: aim.targetZ - SPRING_CRUISE_HEIGHT };
      }
    }
    // No target: anything lobbed from a high perch (can, plate, bowl, pillow) arcs down onto whatever
    // is below the end of the throw (and stays inside the arena) instead of sailing flat at perch
    // height and then falling far past its range. Cat Cans are also clamped inside arena bounds on
    // ground throws so open-edge arenas never waste a tossed can out of bounds.
    let targetDistance = range;
    let targetHeight = p.z;
    if (p.z > 20 || kind === 'can') {
      const dirX = Math.cos(aim.angle);
      const dirY = Math.sin(aim.angle);
      const margin = WALL_THICKNESS + 30;
      const edgeX = dirX > 1e-6 ? (this.arena.width - margin - p.pos.x) / dirX : dirX < -1e-6 ? (margin - p.pos.x) / dirX : Infinity;
      const edgeY = dirY > 1e-6 ? (this.arena.height - margin - p.pos.y) / dirY : dirY < -1e-6 ? (margin - p.pos.y) / dirY : Infinity;
      const maxInside = Math.max(0, Math.min(range, edgeX, edgeY));
      targetDistance = maxInside > 0 ? Math.max(Math.min(40, maxInside), maxInside) : 0;
      if (p.z > 20) {
        const landing = { x: p.pos.x + dirX * targetDistance, y: p.pos.y + dirY * targetDistance };
        const ground = getJumpableSurfaceAt(this.arena, landing, 0, p.z + 6);
        // launchItem aims 27 above targetHeight (cat-body height); with no cat there, aim at the floor itself.
        if (ground < p.z - 10) targetHeight = ground - 20;
      }
    }
    return { angle: aim.angle, range, targetHeight, targetDistance };
  }

  private scatterDishShards(item: KitchenItem, owner: PlayerState, damage: number): void {
    const hit = (cat: PlayerState, clone?: ShadowCloneState) => {
      if (!this.areEnemies(owner, cat)) return;
      const fraction = shardFraction(this.arena, item, cat);
      if (fraction <= 0) return;
      const dx = cat.pos.x - item.pos.x, dy = cat.pos.y - item.pos.y;
      const kick = 165 * fraction / Math.max(1, Math.hypot(dx, dy));
      if (clone) this.damageShadowClone(clone, damage * fraction, dx * kick, dy * kick, 'dish', owner);
      else this.damagePlayer(cat, damage * fraction, dx * kick, dy * kick, 'dish', owner);
    };
    for (const cat of this.players) hit(cat);
    for (const clone of this.shadowClones) if (clone.alive) hit(clone.state, clone);
  }

  private spawnFeatherBurst(pos: Vec2, z: number, count = 12): void {
    this.spawnBurstParticles(pos, '#fffdf7', count, 185, z + 18);
    this.spawnBurstParticles(pos, '#ffe7c7', Math.ceil(count * 0.6), 140, z + 14);
  }

  /** Wide fluffy pillow impact: low damage, huge knockback across PILLOW_IMPACT_RADIUS. */
  private pillowWhump(
    item: KitchenItem,
    owner: PlayerState,
    damage: number,
    alreadyHitIds: Set<number>,
    alreadyHitCloneIds: Set<number>
  ): void {
    const fwdX = Math.cos(item.angle);
    const fwdY = Math.sin(item.angle);
    const applySplash = (cat: PlayerState, clone?: ShadowCloneState) => {
      if (!this.areEnemies(owner, cat)) return;
      if (clone ? alreadyHitCloneIds.has(clone.id) : alreadyHitIds.has(cat.id)) return;
      const fraction = shardFraction(this.arena, item, cat);
      if (fraction <= 0) return;
      const dx = cat.pos.x - item.pos.x;
      const dy = cat.pos.y - item.pos.y;
      const d = Math.hypot(dx, dy);
      // Blend throw momentum with outward push so wide-area hits still send foes flying back!
      const rx = d > 1 ? dx / d : fwdX;
      const ry = d > 1 ? dy / d : fwdY;
      const bx = fwdX * 0.65 + rx * 0.35;
      const by = fwdY * 0.65 + ry * 0.35;
      const bLen = Math.hypot(bx, by) || 1;
      const kb = PILLOW_THROW_KNOCKBACK * fraction;
      if (clone) {
        this.damageShadowClone(clone, damage * fraction, (bx / bLen) * kb, (by / bLen) * kb, 'pillow', owner);
      } else {
        this.damagePlayer(cat, damage * fraction, (bx / bLen) * kb, (by / bLen) * kb, 'pillow', owner);
      }
    };
    for (const cat of this.players) applySplash(cat);
    for (const clone of this.shadowClones) if (clone.alive) applySplash(clone.state, clone);

    // Thrown pillows also pop mystery boxes and trigger water balloons inside their wide whump area.
    if (item.z <= 58) {
      const hitBoxes = this.boxes.filter(
        b => Math.hypot(b.pos.x - item.pos.x, b.pos.y - item.pos.y) <= PILLOW_IMPACT_RADIUS + b.radius * 0.5
      );
      for (const box of hitBoxes) this.breakBox(box, owner);
      const hitBombs = this.bombs
        .filter(b => Math.hypot(b.pos.x - item.pos.x, b.pos.y - item.pos.y) <= PILLOW_IMPACT_RADIUS + b.radius * 0.5)
        .map(b => b.id);
      for (const id of hitBombs) this.detonateBombById(id);
    }
  }

  /**
   * Each counter plate rack independently waits until all of its plates are gone, then
   * restocks one plate every RACK_RESTOCK_INTERVAL seconds until a full rack is back.
   */
  private updatePlateRack(dt: number): void {
    const racks = new Map<string, KitchenItem[]>();
    for (const item of this.kitchenItems) {
      if (!item.rackAccess) continue;
      const id = item.rackId ?? 'sink';
      let list = racks.get(id);
      if (!list) {
        list = [];
        racks.set(id, list);
      }
      list.push(item);
    }
    for (const [id, rack] of racks) {
      let left = this.rackRestockLeftById.get(id) ?? 0;
      if (left <= 0) {
        if (!rack.every((i) => i.state === 'broken')) {
          this.rackRestockTimers.delete(id);
          continue;
        }
        left = rack.length;
        this.rackRestockLeftById.set(id, left);
        this.rackRestockTimers.set(id, RACK_RESTOCK_INTERVAL);
      }
      const nextTimer = (this.rackRestockTimers.get(id) ?? RACK_RESTOCK_INTERVAL) - dt;
      if (nextTimer > 0) {
        this.rackRestockTimers.set(id, nextTimer);
        continue;
      }
      const slot = rack.find((i) => i.state === 'broken');
      if (slot) resetKitchenItem(slot);
      left--;
      this.rackRestockLeftById.set(id, left);
      if (left > 0) this.rackRestockTimers.set(id, RACK_RESTOCK_INTERVAL);
      else this.rackRestockTimers.delete(id);
    }
  }

  private updateKitchenItems(dt: number): void {
    this.updatePlateRack(dt);
    for (const item of this.kitchenItems) {
      item.age += dt;
      if (item.puffAge !== undefined) {
        item.puffAge += dt;
        if (item.puffAge > 1.0) item.puffAge = undefined;
      }
      if (item.state === 'broken') {
        // Sink-rack plates restock as a batch in updatePlateRack.
        if (item.rackAccess) continue;
        const refill = item.kind === 'can' ? CAN_REFILL_TIME : DISH_REFILL_TIME;
        if (item.age >= refill) resetKitchenItem(item);
        continue;
      }
      if (item.state === 'opened') {
        if (item.foodAmount <= 0.01 || item.age >= CAN_OPENED_LIFETIME) {
          item.state = 'broken';
          item.age = 0;
        }
        continue;
      }
      if (item.state === 'ready') {
        const dropped = item.pos.x !== item.home.x || item.pos.y !== item.home.y;
        const returnAfter = item.kind === 'pillow' ? PILLOW_RETURN_TIME : 15;
        if ((item.kind === 'pan' || item.kind === 'pillow') && dropped && item.age >= returnAfter) {
          if (item.kind === 'pillow') this.spawnFeatherBurst(item.pos, item.z, 7);
          resetKitchenItem(item);
          if (item.kind === 'pillow') this.spawnFeatherBurst(item.pos, item.z, 6);
        }
        continue;
      }
      const owner = this.players[item.owner!];
      let flightTime = dt;
      if (item.state === 'held' || item.state === 'windup') {
        if (owner.hp <= 0) {
          owner.kitchenItem = null;
          resetKitchenItem(item);
          continue;
        }
        if (item.state !== 'windup' || item.age < TOSS_WINDUP) continue;
        // The direction was fixed the moment Spring was released; the windup cannot be re-aimed.
        const aim = item.kind === 'pan' ? null : this.dishAim(owner, item.precision, item.angle, item.kind, item.charge ?? 0);
        flightTime = item.age - TOSS_WINDUP + releaseKitchenItem(item, owner, aim);
        if (item.kind !== 'pan') this.armThrowMoveLock(owner, item.angle);
        this.sounds.onItemThrow?.(this.soundAt(owner.pos, owner), item.kind);
      } else if (item.kind !== 'pan' && !item.precision) {
        this.steerQuickThrow(
          item, owner, item.speed * Math.max(0, itemFlightTime(item.kind) - item.age), dt,
          SECONDARY_HOMING_RATE_SCALE, SECONDARY_HOMING_CONE_RAD, SECONDARY_HOMING_MAX_BEND_RAD
        );
      }
      const pillow = item.kind === 'pillow';
      const isCan = item.kind === 'can';
      const damage =
        this.getPlayerStats(owner).springDamage *
        (pillow ? PILLOW_THROW_DAMAGE_MULT : isCan ? CAN_DAMAGE_MULT : DISH_DAMAGE_MULT) *
        this.getEffectiveStatScale(owner) *
        getElevationDamageMult(item.launchZ ?? 0);
      const directHitPlayers = new Set<number>();
      const directHitClones = new Set<number>();
      const impact = flyKitchenItem(this.arena, item, flightTime, (pos, z) => {
        const kb = pillow ? PILLOW_THROW_KNOCKBACK : isCan ? CAN_KNOCKBACK : 165;
        const dx = Math.cos(item.angle) * kb, dy = Math.sin(item.angle) * kb;
        const cause: HitCause = pillow ? 'pillow' : isCan ? 'can' : 'dish';
        for (const clone of this.shadowClones) {
          if (!clone.alive || !this.areEnemyIds(owner.id, clone.ownerId) || !touchesDish(clone.state, pos, z, item.kind)) continue;
          directHitClones.add(clone.id);
          this.damageShadowClone(clone, damage, dx, dy, cause, owner);
          return true;
        }
        for (const target of this.players) {
          if (target === owner || target.tunnelState || !touchesDish(target, pos, z, item.kind)) continue;
          if (this.areEnemies(owner, target)) {
            directHitPlayers.add(target.id);
            this.damagePlayer(target, damage, dx, dy, cause, owner);
            if (isCan) {
              target.hitstunTimer = Math.max(target.hitstunTimer, 0.48);
            }
          }
          return true;
        }
        return false;
      });
      if (!impact) continue;
      item.age = 0;
      item.owner = null;
      if (item.kind === 'pan') {
        item.state = 'ready';
        item.z = getJumpableSurfaceAt(this.arena, item.pos, 0);
        if (outsideArena(this.arena, item.pos)) resetKitchenItem(item);
        this.sounds.onSpringBounce?.(this.soundAt(item.pos));
      } else if (isCan) {
        const bonkedEnemy = impact === 'cat' && (directHitPlayers.size > 0 || directHitClones.size > 0);
        if (bonkedEnemy) {
          // Direct hit on an enemy bursts the can on impact (heavy bonk + stun) and destroys it so rivals never get a free meal!
          this.sounds.onCanBonk?.(this.soundAt(item.pos));
          this.spawnBurstParticles(item.pos, '#ffd166', 16, 190, item.z + 10);
          this.spawnBurstParticles(item.pos, '#ff7b6b', 12, 155, item.z + 12);
          item.state = 'broken';
          item.foodAmount = 0;
        } else {
          if (impact === 'wall') {
            item.pos.x -= Math.cos(item.angle) * 14;
            item.pos.y -= Math.sin(item.angle) * 14;
          }
          // Keep any delivered/landed can safely inside arena bounds & outside solid walls so cats can always eat it!
          const inset = WALL_THICKNESS + 20;
          item.pos.x = Math.max(inset, Math.min(this.arena.width - inset, item.pos.x));
          item.pos.y = Math.max(inset, Math.min(this.arena.height - inset, item.pos.y));
          const zeroVel: Vec2 = { x: 0, y: 0 };
          for (const obs of this.arena.obstacles) {
            if (!obs.jumpable) resolveCircleRectCollision(item.pos, zeroVel, 14, obs);
          }
          item.z = getJumpableSurfaceAt(this.arena, item.pos, 0, item.z + 12);
          if (!outsideArena(this.arena, item.pos) && item.foodAmount > 0.12) {
            item.state = 'opened';
            item.groundBurst = false;
            this.sounds.onCanPopOpen?.(this.soundAt(item.pos));
            this.spawnBurstParticles(item.pos, '#ffad96', 9, 105, item.z + 6);
            this.spawnBurstParticles(item.pos, '#ffe680', 6, 85, item.z + 8);
          } else {
            item.state = 'broken';
            this.sounds.onSpringBounce?.(this.soundAt(item.pos));
          }
        }
      } else if (pillow) {
        // Option A: pillow bursts feathers + wide knockback whump, then stays where it landed for anyone to grab!
        item.puffPos = { ...item.pos };
        item.puffZ = item.z;
        item.puffAge = 0;
        this.pillowWhump(item, owner, damage, directHitPlayers, directHitClones);
        this.spawnFeatherBurst(item.pos, item.z, impact === 'cat' ? 16 : 11);
        if (directHitPlayers.size === 0 && directHitClones.size === 0) {
          this.sounds.onLand?.(this.soundAt(item.pos), item.z > 0);
        }
        if (impact === 'wall') {
          item.pos.x -= Math.cos(item.angle) * 20;
          item.pos.y -= Math.sin(item.angle) * 20;
        }
        item.state = 'ready';
        item.z = getJumpableSurfaceAt(this.arena, item.pos, 0);
        if (outsideArena(this.arena, item.pos)) {
          resetKitchenItem(item);
          this.spawnFeatherBurst(item.pos, item.z, 8);
        }
      } else {
        item.state = 'broken';
        item.groundBurst = impact === 'surface';
        if (item.groundBurst) this.scatterDishShards(item, owner, damage);
        this.sounds.onPropBreak?.(this.soundAt(item.pos), 'coffee-mug');
        this.spawnBurstParticles(item.pos, '#f3fcff', 8, 120, item.z + 5);
      }
    }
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
    this.slashes.push({
      ownerId: attacker.id,
      kind: pillow ? 'pillow' : 'claw',
      pos: { x: attacker.pos.x, y: attacker.pos.y },
      z: attacker.z,
      angle: attacker.facingAngle,
      arcRad,
      range,
      color: attacker.accentColor,
      timer: 0,
      duration: 0.18,
    });
    if (pillow) {
      const fx = attacker.pos.x + Math.cos(attacker.facingAngle) * 28;
      const fy = attacker.pos.y + Math.sin(attacker.facingAngle) * 28;
      this.spawnFeatherBurst({ x: fx, y: fy }, attacker.z + 6, 4);
    }
    if (scratcher) this.sounds.onScratcherSwing?.(this.soundAt(attacker.pos, attacker));
    else if (pillow) this.sounds.onItemMelee?.(this.soundAt(attacker.pos, attacker), 'pillow');
    else if (this.swingsPan(attacker)) this.sounds.onItemMelee?.(this.soundAt(attacker.pos, attacker), 'pan');
    else this.sounds.onMelee?.(this.soundAt(attacker.pos, attacker));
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
    const { nx, ny } = contact;
    const offset = target.radius * 0.65;
    this.meleeImpacts.push({
      attackerId: attacker.id,
      breed: target.breed,
      pos: { x: target.pos.x - nx * offset, y: target.pos.y - ny * offset },
      z: target.z + target.radius * 1.3,
      ...contact,
      time: this.simTime,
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
      this.spawnFeatherBurst(target.pos, target.z, 12);
    }
    if (scratcher) {
      // BONK: cardboard shreds fly off the scratcher
      target.bonkedCount += 1;
      const hz = target.z + 26;
      this.spawnBurstParticles(target.pos, '#c8955a', 12, 240, hz);
      this.spawnBurstParticles(target.pos, '#e9c99a', 8, 200, hz);
      this.spawnBurstParticles(target.pos, '#8a5a2b', 5, 170, hz);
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

    this.clashes.push({
      pos: mid,
      z: midZ,
      timer: 0,
      duration: 0.35,
    });
    this.spawnBurstParticles(mid, '#ffffff', 12, 260, midZ);
    this.spawnBurstParticles(mid, '#ffe066', 10, 210, midZ);
    this.sounds.onMeleeClash?.(this.soundAt(mid));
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
              this.sounds.onTreatOpen?.(this.soundAt(tip, attacker));
              this.spawnBurstParticles(tip, '#fff3b0', 10, 170);
              this.spawnBurstParticles(tip, '#ffab91', 8, 130);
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
                  this.sounds.onSprinklerHit?.(this.soundAt(sp.pos, attacker), outcome);
                  this.spawnBurstParticles(sp.pos, '#ffe66d', 10, 175, 18);
                  this.spawnBurstParticles(sp.pos, '#6ef7ff', 12, 200, 18);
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
        if (pillow) this.spawnFeatherBurst(clone.state.pos, clone.state.z, 10);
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
        this.spawnBurstParticles(rawMuzzle, '#49caff', 12, 130, startZ);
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

    if (useMega) {
      const fx = Math.cos(aimBaseAngle);
      const fy = Math.sin(aimBaseAngle);
      const burstPos = {
        x: attacker.pos.x + fx * effectiveSpawnOffset,
        y: attacker.pos.y + fy * effectiveSpawnOffset,
      };
      this.spawnBurstParticles(burstPos, '#ffd166', 12, 200, startZ);
      this.spawnBurstParticles(burstPos, '#ff6b35', 8, 175, startZ);
    }

    this.sounds.onDartThrow?.(this.soundAt(attacker.pos, attacker), powerShot || useMega);
  }

  // ---------------------------------------------------------------------------
  // Cat skills
  // ---------------------------------------------------------------------------

  /** Adds to a cat's skill meter (only cats that have a skill, and not while it's running). */
  private addSkillMeter(p: PlayerState, amount: number, ignoreHeater = false): void {
    if (this.arena.waterpark) return;
    if (amount <= 0 || p.skillActive || !this.config.skillsEnabled) return;
    if (!skillForBreed(p.breed)) return;
    // Pause both passive and Dash charge while Didi's heater is active. Test Mode can still fill it.
    if (!ignoreHeater && this.spaceHeaters.some(h => h.ownerId === p.id)) return;
    const wasFull = p.skillMeter >= SKILL_METER_MAX;
    p.skillMeter = Math.min(SKILL_METER_MAX, p.skillMeter + amount);
    if (!wasFull && p.skillMeter >= SKILL_METER_MAX) {
      this.sounds.onSkillReady?.(this.soundAt(p.pos, p));
    }
  }

  /** Only defer a Jump press when it can actually begin a full-meter skill. */
  private updateSkill(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): { casting: boolean; jump: boolean } {
    const idle = { casting: false, jump: !!frame.jumpPressed };
    const consumed = { casting: false, jump: false };
    if (p.skillActive) {
      if (p.hp <= 0) {
        this.endSkill(p);
        return idle;
      }
      const rampage = p.skillActive === 'scratcher-rampage';
      const bunny = p.skillActive === 'bunny-kick';
      const yowl = p.skillActive === 'zoomies-yowl';
      const heater = p.skillActive === 'space-heater';
      // Bunny Kick: Jump during the kick flurry jumps straight into the launch finisher early
      if (bunny && frame.jumpPressed) {
        if (p.bunnyKickPhase === 'kick') {
          p.bunnyKickPhase = 'launch';
          p.bunnyKickPhaseTimer = 0;
          p.skillDuration = p.skillTimer + BUNNY_KICK.launchTotalDur + BUNNY_KICK.recoverDur;
        }
      }
      // Jump ends long channel casts (Hairball Storm / Laser Pointer) early.
      // Short planted bursts (Hissteria / Space Heater / Zoomies Yowl) commit to their full animation.
      const canJumpCancel =
        p.skillActive === 'hairball-storm' || p.skillActive === 'laser-pointer';
      if (canJumpCancel && frame.jumpPressed) {
        const wasStorm = p.skillActive === 'hairball-storm';
        this.endSkill(p);
        if (wasStorm) p.hitstunTimer = Math.max(p.hitstunTimer, 0.25);
        return consumed;
      }
      const jump = !bunny && !yowl && !isPlantedNow(p) && p.meleePhase !== 'recover' && !!frame.jumpPressed;
      p.skillTimer += dt;
      p.skillHeaveAge += dt;
      if (p.skillActive === 'hairball-storm') this.updateHairballStorm(p, dt);
      if (p.skillActive === 'hissteria') this.updateHissteria(p);
      if (rampage) this.updateScratcherRampage(p);
      if (p.skillActive === 'laser-pointer') this.updateLaserPointer(p, frame, dt);
      if (bunny) this.updateBunnyKick(p, dt);
      if (yowl) this.updateZoomiesYowl(p);
      if (heater) this.updateSpaceHeaterCast(p);
      if (p.skillActive === 'roomba-ride') this.updateRoombaRide(p, dt);
      if (p.skillActive && p.skillTimer >= p.skillDuration) {
        this.endSkill(p);
        return { casting: false, jump };
      }
      return { casting: isPlantedNow(p), jump };
    }

    if (this.arena.waterpark || !this.config.skillsEnabled || !skillForBreed(p.breed) || p.hp <= 0) {
      p.skillChargeTimer = 0;
      p.skillPending = false;
      return idle;
    }
    this.addSkillMeter(
      p,
      Math.max(0, this.config.skillMeterPassiveRate) * this.getEnergyPassiveSkillScale(p) * dt
    );

    if (p.meleePhase === 'recover') {
      p.skillPending = false;
      p.skillChargeTimer = 0;
      return consumed;
    }

    const grounded =
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') && Math.abs(p.z - p.groundZ) <= 6;
    // Allow voluntary Dash to cancel a hold, but never let incoming attacks/hitstun or knockback
    // interrupt an ult charge once started.
    if (frame.dashPressed && this.canAffordDash(p)) {
      p.skillPending = false;
      p.skillChargeTimer = 0;
      return idle;
    }
    if (!p.skillPending) {
      if (!grounded) {
        p.skillChargeTimer = 0;
        return idle;
      }
      if (p.kitchenItem && !canMeleeItem(p.kitchenItem.kind)) return idle;
      if (frame.jumpPressed && frame.jumpHeld && p.skillMeter >= SKILL_METER_MAX) {
        p.skillPending = true;
        p.skillChargeTimer = 0;
      }
      if (!p.skillPending) return idle;
    }
    if (!frame.jumpHeld) {
      p.skillPending = false;
      p.skillChargeTimer = 0;
      return { casting: false, jump: true };
    }
    p.skillChargeTimer += dt;
    if (p.skillChargeTimer < Math.max(0.05, this.config.skillHoldTime)) return consumed;
    this.startSkill(p);
    return { casting: isPlantedNow(p), jump: false };
  }

  private startSkill(p: PlayerState): void {
    const kind = skillForBreed(p.breed);
    if (!kind) return;
    p.skillActive = kind;
    p.skillTimer = 0;
    p.skillDuration =
      kind === 'scare-pee'
        ? Math.max(1, this.config.scarePeeAuraDuration)
        : kind === 'hissteria'
          ? HISSTERIA.duration
          : kind === 'scratcher-rampage'
            ? Math.max(
                SCRATCHER_RAMPAGE.riseEnd + SCRATCHER_RAMPAGE.finaleLen + 1,
                this.config.rampageDuration
              )
            : kind === 'laser-pointer'
              ? Math.max(
                  LASER_POINTER.introEnd + LASER_POINTER.outroLen + 1,
                  this.config.laserDuration
                )
              : kind === 'bunny-kick'
                ? BUNNY_KICK.wiggleDur +
                  BUNNY_KICK.pounceDur +
                  Math.max(0.5, this.config.bunnyKickDuration) +
                  BUNNY_KICK.launchTotalDur +
                  BUNNY_KICK.recoverDur
                : kind === 'zoomies-yowl'
                  ? ZOOMIES_YOWL.duration
                  : kind === 'space-heater'
                    ? SPACE_HEATER.castDuration
                    : kind === 'shadow-clones'
                      ? Math.max(3, this.config.shadowClonesDuration)
                      : kind === 'roomba-ride'
                        ? Math.max(
                            ROOMBA_RIDE.mountEnd + ROOMBA_RIDE.dismountLen + 1,
                            this.config.roombaDuration
                          )
                    : HAIRBALL_STORM.duration;
    p.lastSkillCast = kind;
    p.skillCastAge = 0;
    this.hissBlastDone[p.id] = false;
    this.rampageRoarDone[p.id] = false;
    this.rampageSlamDone[p.id] = false;
    this.yowlBeat1Done[p.id] = false;
    this.yowlRallyDone[p.id] = false;
    this.heaterPlaceDone[p.id] = false;
    p.skillHeaveCount = 0;
    p.skillHeaveAge = 99;
    p.skillDamageDealt = this.players.map(() => 0);
    p.skillMeter = 0;
    p.skillChargeTimer = 0;
    p.skillPending = false;
    p.hitstunTimer = 0;
    p.knockbackLockTimer = 0;
    this.stopHealing(p);
    p.isEating = false;
    p.eatingTreatId = null;
    p.eatingFeeder = false;
    p.dashTimer = 0;
    if (p.meleePhase === 'windup' || p.meleePhase === 'recover') {
      p.meleePhase = 'idle';
      p.meleePhaseTimer = 0;
    }
    if (kind === 'hairball-storm') {
      this.stormState[p.id] = {
        heaveIdx: 0,
        megaDone: false,
        ambientAcc: 0,
        nextAimedAt: HAIRBALL_STORM.aimedStart,
        recent: [],
      };
      this.sounds.onHairballStart?.(this.soundAt(p.pos, p));
    } else if (kind === 'bunny-kick') {
      this.initBunnyKick(p);
      this.sounds.onBunnyWiggle?.(this.soundAt(p.pos, p));
    } else if (kind === 'laser-pointer') {
      this.initLaserPointer(p);
      this.sounds.onLaserStart?.(this.soundAt(p.pos, p));
    } else if (kind === 'shadow-clones') {
      this.initShadowClones(p);
      this.sounds.onShadowClonesStart?.(this.soundAt(p.pos, p));
    } else if (kind === 'scare-pee') {
      p.peeCooldown = 0;
      this.scarePee(p, true);
    } else if (kind === 'scratcher-rampage') {
      p.peeCooldown = 0;
      this.sounds.onRampageStart?.(this.soundAt(p.pos, p));
    } else if (kind === 'space-heater') {
      p.peeCooldown = 0;
      this.sounds.onSpaceHeaterCast?.(this.soundAt(p.pos, p));
    } else if (kind === 'roomba-ride') {
      p.peeCooldown = 0;
      this.roombaBumpCooldown[p.id] = Array.from({ length: MAX_PLAYERS }, () => 0);
      p.roombaBumpAge = 99;
      this.sounds.onRoombaStart?.(this.soundAt(p.pos, p));
      this.spawnBurstParticles(p.pos, '#38f2d8', 12, 160, p.z + 6);
    } else {
      // hissteria (blast fires at 0.07s via onHiss) & zoomies-yowl (fires at 0.08s via onZoomiesYowl)
      p.peeCooldown = 0;
    }
  }

  private endSkill(p: PlayerState, suppressRoombaEndSound = false): void {
    if (p.skillActive === 'scratcher-rampage') p.radius = PLAYER_RADIUS;
    if (p.skillActive === 'laser-pointer') this.releaseLaserVictims(p);
    if (p.skillActive === 'bunny-kick') this.releaseBunnyKick(p);
    if (p.skillActive === 'shadow-clones') this.despawnShadowClonesBy(p.id, true);
    if (p.skillActive === 'roomba-ride' && !suppressRoombaEndSound && p.hp > 0) {
      this.sounds.onRoombaEnd?.(this.soundAt(p.pos, p), false);
    }
    p.skillActive = null;
    p.skillTimer = 0;
    p.skillChargeTimer = 0;
    this.stormState[p.id] = null;
  }

  /** Momo's Roomba Ride per-step upkeep: ticks bumper cooldowns and auto-vacuums floor puddles & splats. */
  private updateRoombaRide(p: PlayerState, dt: number): void {
    p.roombaBumpAge += dt;
    const cds = this.roombaBumpCooldown[p.id];
    for (let i = 0; i < cds.length; i++) {
      if (cds[i] > 0) cds[i] = Math.max(0, cds[i] - dt);
    }
    if (isPlantedNow(p)) return;

    // Auto-vacuum Maki's pee puddles beneath the chassis
    for (const pd of this.peePuddles) {
      if (Math.abs(p.z - pd.z) > 18) continue;
      const d = Math.hypot(p.pos.x - pd.pos.x, p.pos.y - pd.pos.y);
      if (d <= pd.radius + p.radius + 14) {
        pd.timer += ROOMBA_RIDE.puddleVacuumRate * dt;
      }
    }
    // Auto-vacuum hairball floor splats
    for (const sp of this.hairballSplats) {
      if (Math.abs(p.z - sp.z) > 18) continue;
      const d = Math.hypot(p.pos.x - sp.pos.x, p.pos.y - sp.pos.y);
      if (d <= sp.radius + p.radius + 12) {
        sp.timer = sp.duration;
      }
    }
  }

  /** Milky's heaves and the rain they call down (hairballs already falling keep falling). */
  private updateHairballStorm(p: PlayerState, dt: number): void {
    const st = this.stormState[p.id];
    if (!st) return;
    const H = HAIRBALL_STORM;
    const t = p.skillTimer;
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);

    const heave = (mega: boolean, at: number) => {
      p.skillHeaveCount += 1;
      p.skillHeaveAge = Math.max(0, t - at);
      // Small backward shuffle with every heave, like a real cat
      p.pos.x -= fx * H.heaveShuffle * (mega ? 2 : 1);
      p.pos.y -= fy * H.heaveShuffle * (mega ? 2 : 1);
      this.sounds.onHairballHeave?.(this.soundAt(p.pos, p), mega);
    };

    while (st.heaveIdx < HAIRBALL_HEAVE_TIMES.length && t >= HAIRBALL_HEAVE_TIMES[st.heaveIdx]) {
      heave(false, HAIRBALL_HEAVE_TIMES[st.heaveIdx]);
      st.heaveIdx += 1;
    }

    const opponents = this.players.filter((o) => this.areEnemies(p, o) && o.hp > 0);
    const pickAimedTargets = (): PlayerState[] => {
      const cap = H.maxAimedTargets;
      if (opponents.length <= cap) return opponents;
      const pool = [...opponents];
      for (let i = 0; i < cap; i++) {
        const j = i + Math.floor(this.rand() * (pool.length - i));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, cap);
    };
    if (!st.megaDone && t >= H.megaHeave) {
      st.megaDone = true;
      heave(true, H.megaHeave);
      for (const o of pickAimedTargets()) {
        const fall = this.hairballWarnTime() * H.megaFallFactor;
        this.spawnHairball(p, this.predictLanding(o, fall * 0.5, 22), true);
      }
    }

    // Random rain, spread out so it blankets the room
    st.recent = st.recent.filter((r) => t - r.t < 1.2);
    const drop = (pos: Vec2, mega: boolean) => {
      this.spawnHairball(p, pos, mega);
      st.recent.push({ x: pos.x, y: pos.y, t });
    };

    st.ambientAcc += Math.max(0, this.config.hairballPeakRate) * hairballRainEnvelope(t) * dt;
    while (st.ambientAcc >= 1) {
      st.ambientAcc -= 1;
      drop(this.pickAmbientHairballSpot(st, t), false);
    }

    // Aimed drops: one wave every few tenths of a second, randomly targeting up to maxAimedTargets enemies
    if (t >= H.aimedStart && t <= H.aimedEnd && t >= st.nextAimedAt) {
      const interval = Math.max(0.15, this.config.hairballAimedInterval);
      st.nextAimedAt = t + interval;
      for (const o of pickAimedTargets()) {
        drop(this.predictLanding(o, this.hairballWarnTime() * 0.6, 34), false);
      }
    }
  }

  private hairballWarnTime(): number {
    return Math.max(0.3, this.config.hairballWarnTime);
  }

  /** Where a cat will roughly be after `lead` seconds, plus some scatter (kept out of walls). */
  private predictLanding(o: PlayerState, lead: number, scatter: number): Vec2 {
    const ang = this.rand() * Math.PI * 2;
    const r = Math.sqrt(this.rand()) * scatter;
    const guess = {
      x: o.pos.x + o.vel.x * lead + Math.cos(ang) * r,
      y: o.pos.y + o.vel.y * lead + Math.sin(ang) * r,
    };
    const m = 30;
    guess.x = Math.min(this.arena.width - m, Math.max(m, guess.x));
    guess.y = Math.min(this.arena.height - m, Math.max(m, guess.y));
    return this.isOpenFloor(guess) ? guess : { x: o.pos.x, y: o.pos.y };
  }

  private isOpenFloor(pt: Vec2): boolean {
    return !this.arena.obstacles.some((obs) => !obs.jumpable && circleIntersectsRect(pt, 12, obs));
  }

  private pickAmbientHairballSpot(st: HairballStormState, t: number): Vec2 {
    const m = 40;
    let fallback: Vec2 | null = null;
    for (let tries = 0; tries < 12; tries++) {
      const pt = {
        x: m + this.rand() * (this.arena.width - m * 2),
        y: m + this.rand() * (this.arena.height - m * 2),
      };
      if (!this.isOpenFloor(pt)) continue;
      fallback ??= pt;
      const crowded = st.recent.some(
        (r) => t - r.t < 1.2 && Math.hypot(r.x - pt.x, r.y - pt.y) < HAIRBALL_STORM.ambientSpacing
      );
      if (!crowded) return pt;
    }
    return fallback ?? { x: this.arena.width / 2, y: this.arena.height / 2 };
  }

  private spawnHairball(owner: PlayerState, pos: Vec2, mega: boolean): void {
    const H = HAIRBALL_STORM;
    const warn = this.hairballWarnTime();
    this.hairballs.push({
      id: this.nextEntityId++,
      ownerId: owner.id,
      pos: { x: pos.x, y: pos.y },
      landZ: getJumpableSurfaceAt(this.arena, pos, 0),
      timer: 0,
      fallDuration: mega ? warn * H.megaFallFactor : warn * (0.92 + this.rand() * 0.16),
      radius: mega ? H.megaRadius : H.normalRadius,
      damage: mega ? this.config.hairballMegaDamage : this.config.hairballDamage,
      knockback: mega ? H.megaKnockback : H.normalKnockback,
      mega,
      oddity: !mega && this.visualRand() < H.oddityChance,
      landed: false,
      landedTimer: 0,
      seed: this.visualRand(),
    });
  }

  private updateHairballs(dt: number): void {
    if (this.hairballs.length === 0 && this.hairballSplats.length === 0) return;
    for (const hb of this.hairballs) {
      if (hb.landed) {
        hb.landedTimer += dt;
        continue;
      }
      hb.timer += dt;
      if (hb.timer >= hb.fallDuration) this.landHairball(hb);
    }
    this.hairballs = this.hairballs.filter(
      (hb) => !hb.landed || hb.landedTimer < HAIRBALL_STORM.landedLinger
    );
    for (const sp of this.hairballSplats) sp.timer += dt;
    this.hairballSplats = this.hairballSplats.filter((sp) => sp.timer < sp.duration);
  }

  private landHairball(hb: HairballEntity): void {
    const H = HAIRBALL_STORM;
    hb.landed = true;
    hb.landedTimer = 0;
    hb.timer = hb.fallDuration;
    this.hairballSplats.push({
      id: this.nextEntityId++,
      pos: { x: hb.pos.x, y: hb.pos.y },
      z: hb.landZ,
      radius: hb.radius * 0.86 * (0.85 + hb.seed * 0.3),
      timer: 0,
      duration: H.splatDuration,
      seed: hb.seed,
    });
    // Fur tufts drift away from the impact
    const furColors = ['#8a847d', '#d8d0c5', '#5e5a55', '#b9b0a5'];
    const tufts = hb.mega ? 18 : 8 + Math.floor(hb.seed * 4);
    for (let i = 0; i < tufts; i++) {
      const ang = this.visualRand() * Math.PI * 2;
      const spd = (hb.mega ? 90 : 45) + this.visualRand() * 50;
      this.particles.push({
        pos: { x: hb.pos.x + Math.cos(ang) * 6, y: hb.pos.y + Math.sin(ang) * 6 },
        z: hb.landZ + 4 + this.visualRand() * 10,
        vel: { x: Math.cos(ang) * spd, y: Math.sin(ang) * spd },
        radius: 2.2 + this.visualRand() * 2.6,
        color: furColors[i % furColors.length],
        alpha: 0.85,
        timer: 0,
        duration: 0.6 + this.visualRand() * 0.5,
      });
    }

    let hit = false;
    const owner = this.players[hb.ownerId];
    if (this.winnerId === null && owner) {
      for (const p of this.players) {
        if (!this.areEnemyIds(hb.ownerId, p.id) || p.hp <= 0 || p.hairballImmuneTimer > 0) continue;
        const dx = p.pos.x - hb.pos.x;
        const dy = p.pos.y - hb.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > hb.radius + p.radius) continue;
        // Cats leaping well above the landing surface dodge it
        if (p.z > hb.landZ + 60) continue;
        const alreadyDealt = owner.skillDamageDealt[p.id] ?? 0;
        const remaining = Math.max(0, this.config.hairballDamageCap - alreadyDealt);
        if (remaining <= 0.01) continue;
        const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle + Math.PI);
        const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle + Math.PI);
        // Count raw damage toward the cap so later hits cannot undo shield mitigation.
        const rawDamage = Math.min(hb.damage, remaining);
        this.damagePlayer(
          p,
          rawDamage,
          dirX * hb.knockback,
          dirY * hb.knockback,
          'hairball',
          owner
        );
        owner.skillDamageDealt[p.id] = alreadyDealt + rawDamage;
        p.hairballImmuneTimer = H.immuneTime;
        p.hairballSlowTimer = H.slowTime;
        p.hairballHatTimer = hb.mega ? H.megaHatTime : H.hatTime;
        if (hb.mega) {
          p.hitstunTimer = Math.max(p.hitstunTimer, H.megaStun);
          this.triggerCombatHitstop(0.05);
        }
        hit = true;
      }
      // Hairballs also shatter enemy Shadow Clones inside the blast radius
      for (const clone of this.shadowClones) {
        if (!clone.alive || !this.areEnemyIds(clone.ownerId, hb.ownerId)) continue;
        const c = clone.state;
        const dx = c.pos.x - hb.pos.x;
        const dy = c.pos.y - hb.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > hb.radius + c.radius || c.z > hb.landZ + 60) continue;
        const dirX = dist > 1 ? dx / dist : Math.cos(c.facingAngle + Math.PI);
        const dirY = dist > 1 ? dy / dist : Math.sin(c.facingAngle + Math.PI);
        this.damageShadowClone(clone, hb.damage, dirX * hb.knockback, dirY * hb.knockback, 'hairball', owner);
        hit = true;
      }
    }
    this.sounds.onHairballLand?.(this.soundAt(hb.pos), hb.mega, hit);
  }

  // ---------------------------------------------------------------------------
  // Maodie's Hissteria
  // ---------------------------------------------------------------------------

  /** The hiss goes off once, a moment into the cast: everyone in the cone is hit at once. */
  private updateHissteria(p: PlayerState): void {
    if (this.hissBlastDone[p.id] || p.skillTimer < HISSTERIA.blastAt) return;
    this.hissBlastDone[p.id] = true;
    const H = HISSTERIA;
    const radius = Math.max(20, this.config.hissRadius);
    const half = ((H.coneDeg / 2) * Math.PI) / 180;
    let hit = false;
    for (const o of this.players) {
      if (!this.areEnemies(p, o) || o.hp <= 0) continue;
      if (Math.abs(o.z - p.z) > H.verticalReach) continue;
      const dx = o.pos.x - p.pos.x;
      const dy = o.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - o.radius > radius) continue;
      // Body width counts, so a cat half inside the cone edge is still caught
      const slack = dist > 1 ? Math.asin(Math.min(1, o.radius / dist)) : Math.PI;
      if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.facingAngle)) > half + slack) continue;
      // Tall furniture (bookcases, TV consoles) blocks it; sofas and tables don't
      if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, o.pos, obs))) {
        continue;
      }
      hit = true;
      const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
      const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
      this.damagePlayer(o, this.config.hissDamage, dirX * H.knockback, dirY * H.knockback, 'hiss', p);
      // Startled stiff, then scrambled: the reversal always runs its full length (re-hits refresh it)
      o.hitstunTimer = Math.max(o.hitstunTimer, H.flinch);
      if (o.meleePhase === 'windup') {
        o.meleePhase = 'idle';
        o.meleePhaseTimer = 0;
      }
      o.isEating = false;
      o.eatingTreatId = null;
      o.eatingFeeder = false;
      const dur = Math.max(0.5, this.config.hissReverseDuration);
      o.reversedTimer = dur;
      o.reversedDuration = dur;
      o.hissedCount += 1;
      this.spawnBurstParticles(o.pos, '#ffd6a5', 10, 200, o.z + 20);
      this.sounds.onConfused?.(this.soundAt(o.pos, o));
    }
    // Hissteria cone also blasts enemy Shadow Clones
    for (const clone of this.shadowClones) {
      if (!clone.alive || !this.areEnemyIds(clone.ownerId, p.id)) continue;
      const c = clone.state;
      if (Math.abs(c.z - p.z) > H.verticalReach) continue;
      const dx = c.pos.x - p.pos.x;
      const dy = c.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - c.radius > radius) continue;
      const slack = dist > 1 ? Math.asin(Math.min(1, c.radius / dist)) : Math.PI;
      if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.facingAngle)) > half + slack) continue;
      if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, c.pos, obs))) continue;
      hit = true;
      const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
      const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
      this.damageShadowClone(clone, this.config.hissDamage, dirX * H.knockback, dirY * H.knockback, 'hiss', p);
    }
    if (hit) this.triggerCombatHitstop(0.07);
    this.hissWaves.push({
      id: this.nextEntityId++,
      ownerId: p.id,
      pos: { x: p.pos.x, y: p.pos.y },
      z: p.z,
      angle: p.facingAngle,
      radius,
      timer: 0,
      duration: H.waveTime + 0.35,
      hit,
    });
    // Spit flecks flying out of the mouth
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    for (let i = 0; i < 10; i++) {
      const a = p.facingAngle + (this.visualRand() - 0.5) * half * 1.6;
      const spd = 160 + this.visualRand() * 180;
      this.particles.push({
        pos: { x: p.pos.x + fx * 24, y: p.pos.y + fy * 24 },
        z: p.z + 24 + this.visualRand() * 6,
        vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
        radius: 1.6 + this.visualRand() * 1.6,
        color: '#e8f6ff',
        alpha: 0.9,
        timer: 0,
        duration: 0.28 + this.visualRand() * 0.2,
      });
    }
    this.sounds.onHiss?.(this.soundAt(p.pos, p), hit);
  }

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

  /**
   * Pico's Zoomies Yowl ("老吴老吴"):
   * - Beat 1 (`yowl1At`): emits the first vocal shockwave ring and warm spark puff.
   * - Beat 2 (`rallyAt`): emits the big 360° fiery rally shockwave and grants Zoomies Fury
   *   to Pico himself AND every living teammate (`!areEnemies(p, o)`).
   */
  private updateZoomiesYowl(p: PlayerState): void {
    const Z = ZOOMIES_YOWL;
    if (!this.yowlBeat1Done[p.id] && p.skillTimer >= Z.yowl1At) {
      this.yowlBeat1Done[p.id] = true;
      this.yowlWaves.push({
        id: this.nextEntityId++,
        ownerId: p.id,
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        radius: Z.wave1Radius,
        timer: 0,
        duration: Z.wave1Dur,
        rally: false,
      });
      this.spawnBurstParticles(p.pos, '#ffd166', 10, 175, p.z + 28);
      this.sounds.onZoomiesYowl?.(this.soundAt(p.pos, p), 'yowl1');
    }

    if (!this.yowlRallyDone[p.id] && p.skillTimer >= Z.rallyAt) {
      this.yowlRallyDone[p.id] = true;
      this.yowlWaves.push({
        id: this.nextEntityId++,
        ownerId: p.id,
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        radius: Z.rallyWaveRadius,
        timer: 0,
        duration: Z.rallyWaveDur,
        rally: true,
      });
      const duration = Math.max(1, this.config.zoomiesYowlDuration);
      // Grant Zoomies Fury to Pico + all living teammates (N-player team-ready)
      for (const ally of this.players) {
        if (ally.hp <= 0) continue;
        if (ally.id !== p.id && this.areEnemies(p, ally)) continue;
        // Audio deferred to TODO(audio) on onZoomiesYowl
        this.grantTomeBuff(ally.id, 'zoomies', { durationOverride: duration, silent: true });
      }
      // Close-range 360° light knockback on beat 2 (zero damage) to peel enemies hugging Pico
      for (const opp of this.players) {
        if (!this.areEnemies(p, opp) || opp.hp <= 0 || opp.tunnelState) continue;
        if (Math.abs(opp.z - p.z) > Z.rallyPushVerticalReach) continue;
        const dx = opp.pos.x - p.pos.x;
        const dy = opp.pos.y - p.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist - opp.radius > Z.rallyPushRadius) continue;
        if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, opp.pos, obs))) {
          continue;
        }
        if (opp.meleePhase === 'windup') {
          opp.meleePhase = 'idle';
          opp.meleePhaseTimer = 0;
        }
        opp.isEating = false;
        opp.eatingTreatId = null;
        opp.eatingFeeder = false;
        this.stopHealing(opp, true);
        this.interruptRevive(opp, true);
        if (!isPlantedNow(opp)) {
          const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
          const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
          const kbScale =
            opp.skillActive === 'scratcher-rampage'
              ? SCRATCHER_RAMPAGE.knockbackTaken
              : opp.skillActive === 'roomba-ride'
                ? ROOMBA_RIDE.knockbackTaken
                : 1;
          const falloff = 1 - 0.3 * Math.min(1, dist / Z.rallyPushRadius);
          const kb = Z.rallyPushKnockback * falloff * kbScale;
          opp.vel.x += dirX * kb;
          opp.vel.y += dirY * kb;
          opp.knockbackVel.x += dirX * kb;
          opp.knockbackVel.y += dirY * kb;
          opp.hitstunTimer = Math.max(opp.hitstunTimer, Z.rallyPushFlinch);
        }
        this.spawnBurstParticles(opp.pos, '#ffd166', 8, 190, opp.z + 20);
      }
      for (const clone of this.shadowClones) {
        if (!clone.alive || !this.areEnemyIds(clone.ownerId, p.id)) continue;
        const c = clone.state;
        if (Math.abs(c.z - p.z) > Z.rallyPushVerticalReach) continue;
        const dx = c.pos.x - p.pos.x;
        const dy = c.pos.y - p.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist - c.radius > Z.rallyPushRadius) continue;
        if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, c.pos, obs))) {
          continue;
        }
        const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
        const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
        const kb = Z.rallyPushKnockback * (1 - 0.3 * Math.min(1, dist / Z.rallyPushRadius));
        c.vel.x += dirX * kb;
        c.vel.y += dirY * kb;
        c.knockbackVel.x += dirX * kb;
        c.knockbackVel.y += dirY * kb;
        c.hitstunTimer = Math.max(c.hitstunTimer, Z.rallyPushFlinch);
      }
      this.spawnBurstParticles(p.pos, '#ff7b00', 22, 300, p.z + 24);
      this.spawnBurstParticles(p.pos, '#fff3b0', 16, 230, p.z + 30);
      this.sounds.onZoomiesYowl?.(this.soundAt(p.pos, p), 'rally');
    }
  }

  // ---------------------------------------------------------------------------
  // Yolo's Shadow Clones (暗影分身)
  // ---------------------------------------------------------------------------

  /**
   * Computes a safe, obstacle-free standing spot near `desired`, clamped inside the arena
   * and pushed out of solid obstacles (keeping jumpable furniture top surfaces intact).
   */
  private resolveSafeClonePos(desired: Vec2, fallback: Vec2): { pos: Vec2; groundZ: number } {
    const pad = PLAYER_RADIUS + 10;
    const pos: Vec2 = {
      x: Math.max(pad, Math.min(this.arena.width - pad, desired.x)),
      y: Math.max(pad, Math.min(this.arena.height - pad, desired.y)),
    };
    const dummyVel: Vec2 = { x: 0, y: 0 };
    for (let iter = 0; iter < 4; iter++) {
      for (const obs of this.arena.obstacles) {
        if (obs.jumpable) continue;
        resolveCircleRectCollision(pos, dummyVel, PLAYER_RADIUS + 2, obs);
      }
      pos.x = Math.max(pad, Math.min(this.arena.width - pad, pos.x));
      pos.y = Math.max(pad, Math.min(this.arena.height - pad, pos.y));
    }
    const stillBlocked = this.arena.obstacles.some(
      (obs) => !obs.jumpable && circleIntersectsRect(pos, PLAYER_RADIUS * 0.9, obs)
    );
    if (stillBlocked) {
      pos.x = fallback.x;
      pos.y = fallback.y;
    }
    const groundZ = getJumpableSurfaceAt(this.arena, pos, JUMP_SUPPORT_EDGE_PAD);
    return { pos, groundZ };
  }

  private spawnShadowPoof(ownerId: PlayerId, pos: Vec2, z: number, kind: 'split' | 'pop'): void {
    this.shadowPoofs.push({
      id: this.nextEntityId++,
      ownerId,
      pos: { x: pos.x, y: pos.y },
      z,
      timer: 0,
      duration: SHADOW_CLONES.poofDuration,
      kind,
    });
    // Dense obsidian smoke + purple shadow wisps + golden cat-eye sparks
    const nDark = kind === 'pop' ? 16 : 12;
    const nGold = kind === 'pop' ? 9 : 6;
    this.spawnBurstParticles(pos, '#1a1626', nDark, kind === 'pop' ? 240 : 190, z + 18);
    this.spawnBurstParticles(pos, '#5b21b6', Math.round(nDark * 0.55), 175, z + 22);
    this.spawnBurstParticles(pos, '#facc15', nGold, 210, z + 26);
  }

  /**
   * Splits Yolo into 3 identical cats (real Yolo + 2 AI decoys) shuffled across a triangle
   * around the cast point so opponents cannot tell who stayed at the original spot.
   */
  private initShadowClones(owner: PlayerState): void {
    // Clear any stale clones owned by this player first
    this.shadowClones = this.shadowClones.filter((c) => c.ownerId !== owner.id);

    const origin = { x: owner.pos.x, y: owner.pos.y };
    const originZ = owner.z;
    this.spawnShadowPoof(owner.id, origin, originZ, 'split');

    const opp = this.findNearestLivingEnemy(owner) ?? owner;
    const baseAngle = this.rand() * Math.PI * 2;
    const radius = SHADOW_CLONES.splitRadius;
    const slots: { pos: Vec2; groundZ: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const ang = baseAngle + (i * Math.PI * 2) / 3;
      const target: Vec2 = {
        x: origin.x + Math.cos(ang) * radius,
        y: origin.y + Math.sin(ang) * radius,
      };
      slots.push(this.resolveSafeClonePos(target, origin));
    }

    // Fisher-Yates shuffle the 3 triangle positions so real Yolo is equally likely to appear in any slot
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      const tmp = slots[i];
      slots[i] = slots[j];
      slots[j] = tmp;
    }

    // Move real Yolo into shuffled slot 0 (instant shadow step!)
    owner.pos.x = slots[0].pos.x;
    owner.pos.y = slots[0].pos.y;
    owner.groundZ = slots[0].groundZ;
    owner.z = slots[0].groundZ;
    owner.vz = 0;
    owner.jumpPhase = 'grounded';
    owner.vel.x = 0;
    owner.vel.y = 0;
    owner.selfVel.x = 0;
    owner.selfVel.y = 0;
    if (opp && opp.hp > 0) {
      owner.facingAngle = Math.atan2(opp.pos.y - owner.pos.y, opp.pos.x - owner.pos.x);
    }
    this.spawnShadowPoof(owner.id, owner.pos, owner.z, 'split');

    const cloneHp = Math.max(1, this.config.shadowCloneHp);
    for (let s = 0; s < SHADOW_CLONES.cloneCount; s++) {
      const slotPos = slots[s + 1];
      const fakeState: PlayerState = structuredClone(owner);
      fakeState.kitchenItem = null;
      fakeState.pos = { x: slotPos.pos.x, y: slotPos.pos.y };
      fakeState.vel = { x: 0, y: 0 };
      fakeState.selfVel = { x: 0, y: 0 };
      fakeState.knockbackVel = { x: 0, y: 0 };
      fakeState.impulsePool = { x: 0, y: 0 };
      fakeState.z = slotPos.groundZ;
      fakeState.vz = 0;
      fakeState.groundZ = slotPos.groundZ;
      fakeState.jumpPhase = 'grounded';
      fakeState.jumpCrouchTimer = 0;
      fakeState.jumpLandTimer = 0;
      fakeState.jumpCooldownTimer = 0.25 + s * 0.2;
      fakeState.meleePhase = 'idle';
      fakeState.meleePhaseTimer = 0;
      fakeState.meleeCooldownTimer = 0.22 + s * 0.16;
      fakeState.meleeHitDealt = false;
      fakeState.hurtFlashTimer = 0;
      fakeState.hitstunTimer = 0;
      fakeState.knockbackLockTimer = 0;
      fakeState.dashTimer = 0;
      fakeState.isEating = false;
      fakeState.isHealing = false;
      fakeState.healTargetId = null;
      fakeState.reviveTargetId = null;
      fakeState.revivedById = null;
      fakeState.reviveProgress = 0;
      if (opp && opp.hp > 0) {
        fakeState.facingAngle = Math.atan2(opp.pos.y - slotPos.pos.y, opp.pos.x - slotPos.pos.x);
      }

      const clone: ShadowCloneState = {
        id: this.nextEntityId++,
        ownerId: owner.id,
        slot: s as 0 | 1,
        realHp: cloneHp,
        maxRealHp: cloneHp,
        alive: true,
        age: 0,
        flankSign: s === 0 ? -1 : 1,
        aiPhase: this.rand() * Math.PI * 2,
        aiDecisionTimer: 0.45 + this.rand() * 0.65,
        aiPauseTimer: 0,
        state: fakeState,
      };
      this.shadowClones.push(clone);
      this.spawnShadowPoof(owner.id, slotPos.pos, slotPos.groundZ, 'split');
    }
  }

  private despawnShadowClonesBy(ownerId: PlayerId, withPoof: boolean): void {
    for (const c of this.shadowClones) {
      if (c.ownerId !== ownerId) continue;
      if (c.alive && withPoof) {
        this.spawnShadowPoof(c.ownerId, c.state.pos, c.state.z, 'pop');
      }
      c.alive = false;
    }
    this.shadowClones = this.shadowClones.filter((c) => c.alive);
  }

  /**
   * Damages a fragile Shadow Clone's hidden `realHp` (never mutates owner HP).
   * Pops the clone into dark smoke + gold sparks once `realHp <= 0`.
   */
  private damageShadowClone(
    clone: ShadowCloneState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    _attacker?: PlayerState,
    contact?: MeleeContact
  ): void {
    if (!clone.alive) return;
    const cs = clone.state;
    const hpBefore = clone.realHp;
    clone.realHp = Math.max(0, clone.realHp - this.incomingDamage(cs, Math.max(0, damage)));
    if (contact && _attacker && clone.realHp < hpBefore) this.recordMeleeImpact(_attacker, cs, contact);
    cs.hurtFlashTimer = 0.16;
    cs.hitstunTimer = Math.max(cs.hitstunTimer, 0.16);
    if (cs.meleePhase === 'windup') {
      cs.meleePhase = 'idle';
      cs.meleePhaseTimer = 0;
    }
    cs.vel.x += knockbackX;
    cs.vel.y += knockbackY;
    cs.knockbackVel.x += knockbackX;
    cs.knockbackVel.y += knockbackY;

    if (clone.realHp <= 0) {
      clone.alive = false;
      this.spawnShadowPoof(clone.ownerId, cs.pos, cs.z, 'pop');
      this.sounds.onShadowClonePop?.(this.soundAt(cs.pos, cs));
      this.triggerCombatHitstop(0.032);
    } else {
      this.sounds.onHitPlayer?.(
        this.soundAt(cs.pos, cs),
        cause,
        clone.realHp / Math.max(1, clone.maxRealHp)
      );
      if (contact) this.spawnBurstParticles(cs.pos, '#fff4dc', 10, 200, cs.z + 12, 0.18);
      else this.spawnBurstParticles(cs.pos, cs.color, 10, 200, cs.z + 12);
    }
  }

  /** Syncs mirrored HUD/visual properties, drives simple flanking AI, attacks, and physics for all Shadow Clones. */
  private updateShadowClones(dt: number): void {
    if (this.shadowClones.length === 0) return;

    for (const clone of this.shadowClones) {
      if (!clone.alive) continue;
      const owner = this.players[clone.ownerId];
      if (!owner || owner.hp <= 0 || owner.skillActive !== 'shadow-clones') {
        clone.alive = false;
        continue;
      }

      clone.age += dt;
      const cs = clone.state;

      // Mirror real Yolo's exact HUD & visual state so opponents cannot distinguish clones from real Yolo!
      cs.breed = owner.breed;
      cs.name = owner.name;
      cs.isAi = owner.isAi;
      cs.aiDifficulty = owner.aiDifficulty;
      cs.color = owner.color;
      cs.accentColor = owner.accentColor;
      cs.hp = owner.hp;
      cs.energy = owner.energy;
      cs.springs = owner.springs;
      if (cs.bath && owner.bath) Object.assign(cs.bath,owner.bath);
      if (cs.backyard && owner.backyard) Object.assign(cs.backyard, owner.backyard);
      cs.zoomiesTimer = owner.zoomiesTimer;
      cs.zoomiesDuration = owner.zoomiesDuration;
      cs.shieldTimer = owner.shieldTimer;
      cs.shieldDuration = owner.shieldDuration;
      cs.healPackRemaining = owner.healPackRemaining;
      cs.healPackTimer = owner.healPackTimer;
      cs.healPackDuration = owner.healPackDuration;
      cs.megaShotCharges = owner.megaShotCharges;
      cs.megaShotMax = owner.megaShotMax;
      cs.megaShotSpendTimer = owner.megaShotSpendTimer;
      cs.megaShotSpendSlot = owner.megaShotSpendSlot;
      cs.skillMeter = owner.skillMeter;
      cs.skillActive = owner.skillActive;
      cs.skillTimer = owner.skillTimer;
      cs.skillDuration = owner.skillDuration;
      cs.skillChargeTimer = owner.skillChargeTimer;
      cs.emptySpringFlashTimer = owner.emptySpringFlashTimer;

      // Tick clone combat & animation timers
      cs.hurtFlashTimer = Math.max(0, cs.hurtFlashTimer - dt);
      cs.hitstunTimer = Math.max(0, cs.hitstunTimer - dt);
      cs.meleeCooldownTimer = Math.max(0, cs.meleeCooldownTimer - dt);
      cs.jumpCooldownTimer = Math.max(0, cs.jumpCooldownTimer - dt);
      cs.jumpLandTimer = Math.max(0, cs.jumpLandTimer - dt);
      if (cs.jumpPhase === 'land' && cs.jumpLandTimer <= 0) {
        cs.jumpPhase = 'grounded';
      }

      // Advance clone melee phase (windup -> active -> idle)
      if (cs.meleePhase !== 'idle') {
        cs.meleePhaseTimer -= dt;
        if (cs.meleePhaseTimer <= 0) {
          if (cs.meleePhase === 'windup') {
            cs.meleePhase = 'active';
            cs.meleePhaseTimer = MELEE_ACTIVE_DURATION;
          } else {
            cs.meleePhase = 'idle';
            cs.meleePhaseTimer = 0;
          }
        }
      }

      const opp = this.findNearestLivingEnemy(owner, cs.pos);
      const hasOpp = !!opp && opp.hp > 0;

      // Periodic player-like micro-pause / flank jitter so clones feel organic
      clone.aiDecisionTimer -= dt;
      if (clone.aiDecisionTimer <= 0) {
        clone.aiDecisionTimer = 0.75 + this.rand() * 0.95;
        clone.aiPauseTimer = this.rand() < 0.2 ? 0.16 + this.rand() * 0.16 : 0;
      }
      clone.aiPauseTimer = Math.max(0, clone.aiPauseTimer - dt);

      const effScale = this.getEffectiveStatScale(owner);
      const maxSpd = this.getPlayerStats(owner).maxSpeed * effScale * (clone.slot === 0 ? 0.96 : 1.0);

      if (hasOpp && cs.hitstunTimer <= 0 && clone.aiPauseTimer <= 0) {
        const dx = opp.pos.x - cs.pos.x;
        const dy = opp.pos.y - cs.pos.y;
        const dist = Math.hypot(dx, dy);
        const dirToOpp = Math.atan2(dy, dx);

        // Smooth flanking curve: approaches from left/right flank at medium range, then converges in melee
        const flankWeight = Math.min(1, Math.max(0, (dist - this.config.meleeRange * 0.85) / 140));
        const sway = Math.sin(clone.age * 2.4 + clone.aiPhase) * 0.16;
        const desiredAngle = normalizeAngle(dirToOpp + clone.flankSign * 0.58 * flankWeight + sway);

        // 5-ray obstacle feeler steering so clones walk smoothly around solid walls & bookcases
        let moveAngle = desiredAngle;
        const probeDist = PLAYER_RADIUS + 26;
        const isDirClear = (ang: number): boolean => {
          const px = cs.pos.x + Math.cos(ang) * probeDist;
          const py = cs.pos.y + Math.sin(ang) * probeDist;
          if (px < PLAYER_RADIUS + 8 || px > this.arena.width - PLAYER_RADIUS - 8) return false;
          if (py < PLAYER_RADIUS + 8 || py > this.arena.height - PLAYER_RADIUS - 8) return false;
          return !this.arena.obstacles.some(
            (obs) => !obs.jumpable && circleIntersectsRect({ x: px, y: py }, PLAYER_RADIUS * 0.92, obs)
          );
        };
        if (!isDirClear(desiredAngle)) {
          const offsets = [
            clone.flankSign * 0.65,
            -clone.flankSign * 0.65,
            clone.flankSign * 1.25,
            -clone.flankSign * 1.25,
            Math.PI,
          ];
          for (const off of offsets) {
            const cand = normalizeAngle(desiredAngle + off);
            if (isDirClear(cand)) {
              moveAngle = cand;
              break;
            }
          }
        }

        // Smooth facing turn toward opponent when close, or toward movement direction when closing in
        const faceTarget = dist < this.config.meleeRange * 1.65 ? dirToOpp : moveAngle;
        const angDiff = normalizeAngle(faceTarget - cs.facingAngle);
        const maxTurn = 11 * dt;
        cs.facingAngle = normalizeAngle(
          cs.facingAngle + Math.max(-maxTurn, Math.min(maxTurn, angDiff))
        );

        // Move toward target unless already right inside ideal claw-swipe sweet spot
        const idealStop = this.config.meleeRange * 0.64;
        if (dist > idealStop) {
          cs.selfVel.x = Math.cos(moveAngle) * maxSpd;
          cs.selfVel.y = Math.sin(moveAngle) * maxSpd;
        } else {
          // Slight strafe around the opponent in close quarters
          const strafeAng = normalizeAngle(dirToOpp + clone.flankSign * (Math.PI / 2));
          cs.selfVel.x = Math.cos(strafeAng) * maxSpd * 0.48;
          cs.selfVel.y = Math.sin(strafeAng) * maxSpd * 0.48;
        }

        // Simple jump onto jumpable furniture if opponent is elevated or a sofa/table sits directly ahead
        if (cs.jumpPhase === 'grounded' && cs.jumpCooldownTimer <= 0 && cs.z <= cs.groundZ + 2) {
          const aheadPos = {
            x: cs.pos.x + Math.cos(moveAngle) * (PLAYER_RADIUS + 24),
            y: cs.pos.y + Math.sin(moveAngle) * (PLAYER_RADIUS + 24),
          };
          const aheadSurf = getJumpableSurfaceAt(this.arena, aheadPos, 4);
          if (aheadSurf > cs.z + 10 || (opp.z > cs.z + 20 && dist < 170)) {
            cs.jumpPhase = 'airborne';
            cs.vz = this.config.jumpVelocity;
            cs.jumpCooldownTimer = Math.max(0.55, this.config.jumpCooldown * 2.5);
            cs.jumpAirDuration = (2 * this.config.jumpVelocity) / Math.max(400, this.config.jumpGravity);
            cs.jumpAirElapsed = 0;
            this.sounds.onJump?.(this.soundAt(cs.pos, cs));
          }
        }

        // Attack with Paw Swipe when in range & facing opponent!
        if (
          cs.meleePhase === 'idle' &&
          cs.meleeCooldownTimer <= 0 &&
          dist - opp.radius <= this.config.meleeRange * 0.96 &&
          Math.abs(opp.z - cs.z) <= MELEE_MAX_VERTICAL_DIFF &&
          Math.abs(normalizeAngle(dirToOpp - cs.facingAngle)) <= ((this.config.meleeAngle * Math.PI) / 180) * 0.55
        ) {
          cs.meleePhase = 'windup';
          cs.meleePhaseTimer = MELEE_STARTUP_DURATION;
          cs.meleeCooldownTimer = this.config.meleeCooldown * SHADOW_CLONES.cloneCooldownScale;
          cs.meleeHitDealt = false;
          const arcRad = (this.config.meleeAngle * Math.PI) / 180;
          this.slashes.push({
            ownerId: owner.id,
            cloneId: clone.id,
            pos: { x: cs.pos.x, y: cs.pos.y },
            z: cs.z,
            angle: cs.facingAngle,
            arcRad,
            range: this.config.meleeRange,
            color: cs.accentColor,
            timer: 0,
            duration: 0.18,
          });
          this.sounds.onMelee?.(this.soundAt(cs.pos, cs));
        }
      } else {
        cs.selfVel.x *= Math.exp(-10 * dt);
        cs.selfVel.y *= Math.exp(-10 * dt);
      }

      // Decay knockback & integrate position
      const kbDamp = Math.exp(-7.5 * dt);
      cs.knockbackVel.x *= kbDamp;
      cs.knockbackVel.y *= kbDamp;
      cs.vel.x = cs.selfVel.x + cs.knockbackVel.x;
      cs.vel.y = cs.selfVel.y + cs.knockbackVel.y;
      cs.pos.x += cs.vel.x * dt;
      cs.pos.y += cs.vel.y * dt;

      // Vertical jump & gravity integration
      const surfZ = getJumpableSurfaceAt(this.arena, cs.pos, JUMP_SUPPORT_EDGE_PAD);
      cs.groundZ = surfZ;
      if (cs.jumpPhase === 'airborne' || cs.z > surfZ + 0.5) {
        cs.jumpAirElapsed += dt;
        cs.vz -= this.config.jumpGravity * dt;
        cs.z += cs.vz * dt;
        if (cs.z <= surfZ && cs.vz <= 0) {
          cs.z = surfZ;
          cs.vz = 0;
          cs.jumpPhase = 'land';
          cs.jumpLandTimer = JUMP_LAND_DURATION;
        }
      } else {
        cs.z = surfZ;
        cs.vz = 0;
      }

      // Arena boundary & obstacle collisions
      const wallPad = cs.radius + 4;
      cs.pos.x = Math.max(wallPad, Math.min(this.arena.width - wallPad, cs.pos.x));
      cs.pos.y = Math.max(wallPad, Math.min(this.arena.height - wallPad, cs.pos.y));
      for (let pass = 0; pass < 2; pass++) {
        let passHit = false;
        for (const obs of this.arena.obstacles) {
          if (obs.jumpable && obs.surfaceHeight !== undefined && cs.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN) {
            continue;
          }
          if (
            resolveCatRectCollision(
              cs.pos,
              cs.vel,
              cs.radius,
              cs.facingAngle,
              CAT_HEAD_COLLISION_OFFSET,
              CAT_HEAD_COLLISION_RADIUS,
              obs
            )
          ) {
            passHit = true;
          }
        }
        if (!passHit) break;
      }

      // Evaluate clone active Paw Swipe hit on opponent!
      if (
        hasOpp &&
        cs.meleePhase === 'active' &&
        !cs.meleeHitDealt &&
        this.isMeleeInConeAndLOS(cs, opp)
      ) {
        cs.meleeHitDealt = true;
        const dx = opp.pos.x - cs.pos.x;
        const dy = opp.pos.y - cs.pos.y;
        const dist = Math.hypot(dx, dy);
        const kbX = dist > 1 ? dx / dist : Math.cos(cs.facingAngle);
        const kbY = dist > 1 ? dy / dist : Math.sin(cs.facingAngle);
        const dmg = Math.max(0, this.config.shadowCloneDamage) * effScale;
        const kb = this.config.meleeKnockback * SHADOW_CLONES.cloneKnockbackScale;
        opp.hitstunTimer = Math.max(opp.hitstunTimer, SHADOW_CLONES.cloneHitstun);
        this.damagePlayer(opp, dmg, kbX * kb, kbY * kb, 'shadow-clone', owner, {
          nx: kbX, ny: kbY, claw: true,
        });
        this.triggerCombatHitstop(MELEE_HITSTOP_HIT * 0.65);
      }
    }

    // Soft body separation so the 3 Yolos (real + 2 clones) and opponent never stack on one spot
    for (let i = 0; i < this.shadowClones.length; i++) {
      const a = this.shadowClones[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.shadowClones.length; j++) {
        const b = this.shadowClones[j];
        if (!b.alive) continue;
        if (Math.abs(a.state.z - b.state.z) >= JUMP_OVER_CAT_CLEARANCE) continue;
        const dx = b.state.pos.x - a.state.pos.x;
        const dy = b.state.pos.y - a.state.pos.y;
        const minD = a.state.radius + b.state.radius;
        const dSq = dx * dx + dy * dy;
        if (dSq > 1e-4 && dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.state.pos.x -= nx * push;
          a.state.pos.y -= ny * push;
          b.state.pos.x += nx * push;
          b.state.pos.y += ny * push;
        }
      }
      for (const p of this.players) {
        if (p.hp <= 0 || Math.abs(a.state.z - p.z) >= JUMP_OVER_CAT_CLEARANCE) continue;
        const dx = a.state.pos.x - p.pos.x;
        const dy = a.state.pos.y - p.pos.y;
        const minD = a.state.radius + p.radius;
        const dSq = dx * dx + dy * dy;
        if (dSq > 1e-4 && dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const push = minD - d;
          const nx = dx / d;
          const ny = dy / d;
          // Clone yields more so real players never feel unfairly body-blocked by decoys
          a.state.pos.x += nx * push * 0.85;
          a.state.pos.y += ny * push * 0.85;
          p.pos.x -= nx * push * 0.15;
          p.pos.y -= ny * push * 0.15;
        }
      }
    }

    this.shadowClones = this.shadowClones.filter((c) => c.alive);

    // If all of an owner's Shadow Clones were popped, end the skill early so the lights come back up!
    for (const p of this.players) {
      if (p.skillActive === 'shadow-clones') {
        const remaining = this.shadowClones.some((c) => c.ownerId === p.id && c.alive);
        if (!remaining) {
          this.endSkill(p);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Didi's Space Heater ("小太阳暖气霸主")
  // ---------------------------------------------------------------------------

  /**
   * Places Didi's glowing red mini Space Heater on the floor or furniture right in front of her
   * at `SPACE_HEATER.clickAt`. Once placed, the heater persists for `config.spaceHeaterDuration`
   * while Didi is free to move and fight.
   */
  private updateSpaceHeaterCast(p: PlayerState): void {
    const S = SPACE_HEATER;
    if (this.heaterPlaceDone[p.id] || p.skillTimer < S.clickAt) return;
    this.heaterPlaceDone[p.id] = true;

    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    const margin = 24;
    let pos: Vec2 = {
      x: Math.max(margin, Math.min(this.arena.width - margin, p.pos.x + fx * S.placeOffset)),
      y: Math.max(margin, Math.min(this.arena.height - margin, p.pos.y + fy * S.placeOffset)),
    };
    // Never clip into non-jumpable solid walls/consoles; fall back to Didi's own spot if blocked
    const hitsSolidWall = this.arena.obstacles.some(
      (obs) => !obs.jumpable && circleIntersectsRect(pos, 16, obs)
    );
    if (hitsSolidWall) {
      pos = { x: p.pos.x, y: p.pos.y };
    }
    const z = getJumpableSurfaceAt(this.arena, pos, 0);

    // Retire any older heater owned by this same cat so each cat has at most `maxPerOwner`
    const own = this.spaceHeaters.filter(
      (h) => h.ownerId === p.id && h.duration - h.timer > S.coolDownTime
    );
    if (own.length >= S.maxPerOwner) {
      const oldest = own.reduce((a, b) => (a.timer > b.timer ? a : b));
      oldest.duration = oldest.timer + S.coolDownTime * 0.4;
    }

    this.spaceHeaters.push({
      id: this.nextEntityId++,
      ownerId: p.id,
      pos,
      z,
      facingAngle: p.facingAngle,
      radius: Math.max(40, this.config.spaceHeaterRadius),
      timer: 0,
      duration: Math.max(2, this.config.spaceHeaterDuration),
    });

    // Warm cherry-red & golden ember ignition pop right at the heater dish
    this.spawnBurstParticles(pos, '#ff5c28', 16, 185, z + 18);
    this.spawnBurstParticles(pos, '#ffd166', 12, 145, z + 22);
    this.sounds.onSpaceHeaterPlace?.(this.soundAt(pos, p));
  }

  private updateSpaceHeaterTimers(dt: number): void {
    if (this.spaceHeaters.length === 0) return;
    for (const h of this.spaceHeaters) h.timer += dt;
    this.spaceHeaters = this.spaceHeaters.filter((h) => h.timer < h.duration);
  }

  /**
   * Restores HP and Energy continuously to Didi and any living teammate standing inside her
   * Space Heater circle. Opponents can freely push in and fight, receiving zero warmth benefits.
   */
  private applySpaceHeaterWarmth(dt: number): void {
    const S = SPACE_HEATER;
    const healRate = Math.max(0, this.config.spaceHeaterHealRate);
    const energyRate = Math.max(0, this.config.spaceHeaterEnergyRate);

    for (const p of this.players) {
      p.heaterWarmTimer = Math.max(0, p.heaterWarmTimer - dt);
      if (this.spaceHeaters.length === 0 || p.hp <= 0) {
        this.heaterPulseTimer[p.id] = 0;
        continue;
      }

      let activeHeater: SpaceHeaterEntity | null = null;
      for (const h of this.spaceHeaters) {
        const owner = this.players[h.ownerId];
        // Ally-only: Didi herself or any teammate (`!areEnemies(owner, p)`). Enemies get nothing!
        if (h.ownerId !== p.id && (!owner || this.areEnemies(owner, p))) continue;
        if (Math.abs(p.z - h.z) > S.verticalReach) continue;
        const reach = h.radius + p.radius * S.bodyOverlap;
        if (Math.hypot(p.pos.x - h.pos.x, p.pos.y - h.pos.y) <= reach) {
          activeHeater = h;
          break;
        }
      }

      if (!activeHeater) {
        this.heaterPulseTimer[p.id] = 0;
        continue;
      }

      p.heaterWarmTimer = 0.24;
      let gainedAny = false;
      if (healRate > 0 && p.hp < p.maxHp) {
        const before = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + healRate * dt);
        const healed = p.hp - before;
        if (healed > 0) {
          p.heaterHealedTotal += healed;
          gainedAny = true;
        }
      }
      if (energyRate > 0 && p.energy < p.maxEnergy) {
        const before = p.energy;
        p.energy = Math.min(p.maxEnergy, p.energy + energyRate * dt);
        if (p.energy > before) gainedAny = true;
      }

      this.heaterPulseTimer[p.id] -= dt;
      if (this.heaterPulseTimer[p.id] <= 0) {
        this.heaterPulseTimer[p.id] = S.pulseInterval;
        if (gainedAny) {
          p.heaterPulseCount += 1;
          this.sounds.onSpaceHeaterPulse?.(this.soundAt(p.pos, p));
        }
        // Cozy rising golden-coral warmth embers around the basking cat
        for (let i = 0; i < (gainedAny ? 4 : 2); i++) {
          const ang = this.visualRand() * Math.PI * 2;
          const dist = 6 + this.visualRand() * 16;
          this.particles.push({
            pos: { x: p.pos.x + Math.cos(ang) * dist, y: p.pos.y + Math.sin(ang) * dist },
            vel: { x: (this.visualRand() - 0.5) * 18, y: -24 - this.visualRand() * 26 },
            z: p.z + 10 + this.visualRand() * 20,
            color: i % 2 === 0 ? '#ff7a3d' : '#ffd966',
            radius: 2.2 + this.visualRand() * 1.8,
            alpha: 0.9,
            timer: 0,
            duration: 0.45 + this.visualRand() * 0.25,
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Hana's Laser Pointer
  // ---------------------------------------------------------------------------

  /** Height of whatever the red dot is shining on (sofa seat, coffee table, or the floor). */
  private laserSurfaceZ(pt: Vec2): number {
    return getJumpableSurfaceAt(this.arena, pt, 0);
  }

  /** Whether the dot is up on a wall / solid furniture face, where no cat can actually reach it */
  public laserDotOnSolid(pt: Vec2): boolean {
    return this.arena.obstacles.some(
      (obs) => !obs.jumpable && pt.x > obs.x && pt.x < obs.x + obs.w && pt.y > obs.y && pt.y < obs.y + obs.h
    );
  }

  /** Keep the dot in the room (it may climb a little way up the walls). */
  private clampLaserDot(p: PlayerState): void {
    const m = 10;
    const d = p.laserDot;
    const cx = Math.max(m, Math.min(this.arena.width - m, d.x));
    const cy = Math.max(m, Math.min(this.arena.height - m, d.y));
    if (cx !== d.x) {
      p.laserDotVel.x = 0;
      this.laserFlickVel[p.id].x = 0;
    }
    if (cy !== d.y) {
      p.laserDotVel.y = 0;
      this.laserFlickVel[p.id].y = 0;
    }
    d.x = cx;
    d.y = cy;
  }

  private initLaserPointer(p: PlayerState): void {
    const L = LASER_POINTER;
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    p.laserDot = { x: p.pos.x + fx * L.spawnDist, y: p.pos.y + fy * L.spawnDist };
    p.laserDotVel = { x: 0, y: 0 };
    p.laserFlickCooldown = 0;
    this.laserFlickVel[p.id] = { x: 0, y: 0 };
    this.laserSteerAngle[p.id] = p.facingAngle;
    this.laserClickOnDone[p.id] = false;
    this.laserClickOffDone[p.id] = false;
    this.clampLaserDot(p);
    p.laserDotZ = this.laserSurfaceZ(p.laserDot);
  }

  /**
   * Which way (and how hard, 0..1) the caster pushes the dot this frame: the move stick / keys,
   * an aim vector, or for gesture control a heading turned by the wrist and driven by stepping.
   */
  private readLaserSteer(p: PlayerState, frame: PlayerControlFrame, dt: number): Vec2 {
    let v: Vec2;
    if (frame.directMoveVector !== undefined) {
      v = frame.directMoveVector ?? { x: 0, y: 0 };
    } else if (frame.aimVector) {
      v = frame.aimVector;
    } else {
      if (frame.angularVelocity !== undefined) {
        this.laserSteerAngle[p.id] = normalizeAngle(this.laserSteerAngle[p.id] + frame.angularVelocity * dt);
      }
      const ratio =
        frame.gestureSpeedRatio !== undefined
          ? frame.gestureSpeedRatio
          : frame.gestureMoveSpeed !== undefined
            ? frame.gestureMoveSpeed / Math.max(1, this.config.maxSpeed)
            : frame.moveTaps > 0
              ? 1
              : 0;
      const k = Math.min(1, Math.max(0, ratio));
      v = { x: Math.cos(this.laserSteerAngle[p.id]) * k, y: Math.sin(this.laserSteerAngle[p.id]) * k };
    }
    const len = Math.hypot(v.x, v.y);
    return len > 1 ? { x: v.x / len, y: v.y / len } : v;
  }

  /** Steer the dot, keep the pointer on it, and hook every enemy that spots it. */
  private updateLaserPointer(p: PlayerState, frame: PlayerControlFrame, dt: number): void {
    const L = LASER_POINTER;
    const beats = laserBeats(p.skillTimer, p.skillDuration);
    p.laserFlickCooldown = Math.max(0, p.laserFlickCooldown - dt);

    // Click on: the dot zips out of the tip
    if (!this.laserClickOnDone[p.id] && p.skillTimer >= L.introEnd - 0.04) {
      this.laserClickOnDone[p.id] = true;
      p.laserDotVel.x = Math.cos(p.facingAngle) * 260;
      p.laserDotVel.y = Math.sin(p.facingAngle) * 260;
      this.spawnBurstParticles(p.laserDot, '#ff2d3d', 8, 140, p.laserDotZ + 2);
      this.sounds.onLaserClick?.(this.soundAt(p.laserDot, p), true);
    }
    // Click off: the dot winks out and every chaser is left wondering where it went
    if (!this.laserClickOffDone[p.id] && p.skillTimer >= p.skillDuration - L.outroLen) {
      this.laserClickOffDone[p.id] = true;
      this.sounds.onLaserClick?.(this.soundAt(p.laserDot, p), false);
      this.releaseLaserVictims(p);
    }
    if (!beats.live) return;

    // Steering: the dot eases toward the stick's velocity (quick, but readable)
    const steer = this.readLaserSteer(p, frame, dt);
    const maxV = Math.max(60, this.config.laserDotSpeed);
    const k = 1 - Math.exp(-L.dotAccel * dt);
    p.laserDotVel.x += (steer.x * maxV - p.laserDotVel.x) * k;
    p.laserDotVel.y += (steer.y * maxV - p.laserDotVel.y) * k;

    // Flick (Paw): a quick zip ahead
    const flick = this.laserFlickVel[p.id];
    if (frame.meleePressed && p.laserFlickCooldown <= 0) {
      const sl = Math.hypot(steer.x, steer.y);
      const vl = Math.hypot(p.laserDotVel.x, p.laserDotVel.y);
      const dir =
        sl > 0.2
          ? { x: steer.x / sl, y: steer.y / sl }
          : vl > 20
            ? { x: p.laserDotVel.x / vl, y: p.laserDotVel.y / vl }
            : { x: Math.cos(p.facingAngle), y: Math.sin(p.facingAngle) };
      flick.x = dir.x * L.flickSpeed;
      flick.y = dir.y * L.flickSpeed;
      p.laserFlickCooldown = L.flickCooldown;
      p.laserFlickCount += 1;
      this.sounds.onLaserFlick?.(this.soundAt(p.laserDot, p));
    }
    const fDecay = Math.exp(-L.flickDecay * dt);
    flick.x *= fDecay;
    flick.y *= fDecay;

    p.laserDot.x += (p.laserDotVel.x + flick.x) * dt;
    p.laserDot.y += (p.laserDotVel.y + flick.y) * dt;
    this.clampLaserDot(p);
    p.laserDotZ = this.laserSurfaceZ(p.laserDot);

    // She keeps the pointer (and her eyes) on the dot
    const want = Math.atan2(p.laserDot.y - p.pos.y, p.laserDot.x - p.pos.x);
    const diff = normalizeAngle(want - p.facingAngle);
    p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * L.turnRate));

    // Hook every enemy that can see the dot close by
    const R = Math.max(40, this.config.laserHookRadius);
    for (const o of this.players) {
      if (
        o === p ||
        !this.areEnemies(p, o) ||
        o.hp <= 0 ||
        o.laserHookedBy !== null ||
        o.laserImmuneTimer > 0 ||
        isSkillImmuneToLaser(o) ||
        o.skillPending ||
        o.bunnyGrabbedBy !== null
      ) {
        continue;
      }
      if (Math.abs(o.z - p.laserDotZ) > L.verticalReach) continue;
      if (Math.hypot(o.pos.x - p.laserDot.x, o.pos.y - p.laserDot.y) - o.radius > R) continue;
      const blocked = this.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(o.pos, p.laserDot, obs)
      );
      if (blocked) continue;
      this.hookLaser(o, p);
    }
  }

  private hookLaser(o: PlayerState, hunter: PlayerState): void {
    o.laserHookedBy = hunter.id;
    o.laserStruggle = 0;
    o.laserRunUp = 0;
    o.laserDazeTimer = 0;
    o.laserPounceT = -1;
    o.laserPounceRest = 0;
    o.laserLostTimer = 0;
    o.laserHookCount += 1;
    this.interruptRevive(o, true);
    // Drop pending inputs so losing control never counts as a release.
    if (o.meleePhase === 'windup') {
      o.meleePhase = 'idle';
      o.meleePhaseTimer = 0;
    }
    o.dashTimer = 0;
    o.isEating = false;
    o.eatingTreatId = null;
    o.eatingFeeder = false;
    this.stopHealing(o);
    o.springHoldTime = 0;
    o.springAim = null;
    this.clearAimState(o);
    o.skillPending = false;
    o.skillChargeTimer = 0;
    this.spawnBurstParticles(o.pos, '#ff4d5e', 8, 120, o.z + 40);
    this.sounds.onLaserHooked?.(this.soundAt(o.pos, o));
  }

  /** Let go of the dot: `mashed` = fought free (short immunity), otherwise the light just went out. */
  private unhookLaser(o: PlayerState, mashed: boolean): void {
    if (o.laserHookedBy === null) return;
    o.laserHookedBy = null;
    o.laserStruggle = 0;
    o.laserDazeTimer = 0;
    o.laserPounceT = -1;
    o.laserRunUp = 0;
    if (mashed && o.hp > 0) {
      o.laserImmuneTimer = LASER_POINTER.immuneTime;
      o.laserFreeCount += 1;
      this.spawnBurstParticles(o.pos, '#ffffff', 10, 170, o.z + 30);
      this.sounds.onLaserFree?.(this.soundAt(o.pos, o));
    }
  }

  /** The light went out: chasers stand there going "where'd it go?!" for a moment. */
  private releaseLaserVictims(p: PlayerState): void {
    for (const o of this.players) {
      if (o.laserHookedBy !== p.id) continue;
      this.unhookLaser(o, false);
      if (o.hp > 0) o.laserLostTimer = LASER_POINTER.lostTime;
    }
  }

  /**
   * A hooked cat's controls this frame (null = not hooked, use the player's own input):
   * unbreakable red-dot trance, post-crash daze (then wakes up free), sprint at the dot,
   * hop furniture after it, wiggle & pounce.
   */
  private updateLaserVictim(p: PlayerState, _raw: PlayerControlFrame, dt: number): PlayerControlFrame | null {
    const L = LASER_POINTER;
    p.laserImmuneTimer = Math.max(0, p.laserImmuneTimer - dt);
    // Seeing stars after a wall crash (keeps the cat briefly dazed even after snapping out of the trance)
    if (p.laserDazeTimer > 0) {
      p.laserDazeTimer = Math.max(0, p.laserDazeTimer - dt);
      p.laserRunUp = 0;
      if (p.hp <= 0) return null;
      return NEUTRAL_FRAME;
    }
    if (p.laserHookedBy === null) {
      if (p.laserLostTimer <= 0) return null;
      p.laserLostTimer = Math.max(0, p.laserLostTimer - dt);
      if (p.hp <= 0) return null;
      // Looking around for the vanished dot
      p.facingAngle = normalizeAngle(p.facingAngle + Math.sin(this.simTime * 7 + p.id) * dt * 3.2);
      return NEUTRAL_FRAME;
    }
    const hunter = this.players[p.laserHookedBy];
    if (!hunter || hunter.hp <= 0 || hunter.skillActive !== 'laser-pointer' || p.hp <= 0) {
      this.unhookLaser(p, false);
      return null;
    }

    // Chasing the red dot relentlessly exhausts the hooked cat's Energy
    const drainRate = Math.max(0, this.config.laserEnergyDrainRate);
    if (drainRate > 0 && p.energy > 0) {
      p.energy = Math.max(0, p.energy - drainRate * dt);
      if (this.visualRand() < dt * 5.5) {
        this.particles.push({
          pos: { x: p.pos.x + (this.visualRand() - 0.5) * 14, y: p.pos.y + (this.visualRand() - 0.5) * 14 },
          z: p.z + 28,
          vel: { x: (this.visualRand() - 0.5) * 55, y: (this.visualRand() - 0.5) * 55 },
          radius: 2.2,
          color: '#bae6fd',
          alpha: 0.75,
          timer: 0,
          duration: 0.3,
        });
      }
    }

    const dot = hunter.laserDot;
    const dx = dot.x - p.pos.x;
    const dy = dot.y - p.pos.y;
    const d = Math.hypot(dx, dy);
    const dir = d > 1e-3 ? { x: dx / d, y: dy / d } : { x: Math.cos(p.facingAngle), y: Math.sin(p.facingAngle) };

    // Run-up: how long it's been sprinting flat out (a crash needs a proper run-up)
    const chaseSpeed = this.getPlayerStats(p).maxSpeed * this.getEffectiveStatScale(p) * L.chaseSpeedScale;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    p.laserRunUp = speed >= chaseSpeed * 0.5 ? p.laserRunUp + dt : 0;

    const chaseFrame = (move: Vec2 | null, jump = false): PlayerControlFrame => ({
      ...NEUTRAL_FRAME,
      aimVector: dir,
      directMoveVector: move,
      jumpPressed: jump,
    });

    // Mid-pounce: wiggle, then leap and slap both paws down
    if (p.laserPounceT >= 0) {
      const before = p.laserPounceT / L.pounceDur;
      p.laserPounceT += dt;
      const u = p.laserPounceT / L.pounceDur;
      if (before < L.pounceSlapAt && u >= L.pounceSlapAt) {
        p.laserPounceCount += 1;
        const onIt = d < L.pounceRange * 0.8;
        if (onIt) this.spawnBurstParticles(dot, '#ff6b78', 6, 110, hunter.laserDotZ + 2);
        this.sounds.onLaserPounce?.(this.soundAt(p.pos, p));
      }
      if (u >= 1) {
        p.laserPounceT = -1;
        p.laserPounceRest = L.pounceRest;
      }
      const leap = pounceBeats(Math.min(0.999, u)).leap;
      return chaseFrame(leap > 0.2 ? { x: dir.x * 0.75, y: dir.y * 0.75 } : null);
    }
    p.laserPounceRest = Math.max(0, p.laserPounceRest - dt);

    // Dot up on a wall / solid furniture: no slowing down, just charge straight at it
    if (this.laserDotOnSolid(dot)) return chaseFrame(dir);
    // Cruising Roomba can't jump or quadruped-pounce; it just drives straight after the dot
    if (p.skillActive === 'roomba-ride') {
      const mag = d < L.pounceRange ? Math.max(0, Math.min(1, d / L.pounceRange)) : 1;
      return chaseFrame({ x: dir.x * mag, y: dir.y * mag }, false);
    }
    const grounded = p.jumpPhase === 'grounded' || p.jumpPhase === 'land';
    const sameLevel = Math.abs(p.z - hunter.laserDotZ) < 14;
    if (d < L.pounceRange && sameLevel && grounded && p.laserPounceRest <= 0) {
      p.laserPounceT = 0;
      return chaseFrame(null);
    }
    // Hop up onto (or down off) the furniture the dot is on
    const hop = !sameLevel && d < L.hopRange && grounded && p.jumpCooldownTimer <= 0;
    // Settle onto the dot instead of overshooting it
    const mag = d < L.pounceRange ? Math.max(0, Math.min(1, d / L.pounceRange)) : 1;
    return chaseFrame({ x: dir.x * mag, y: dir.y * mag }, hop);
  }

  /** A hooked cat that hits a wall / solid furniture at a full sprint crashes into it. */
  private checkLaserCrash(p: PlayerState, vxBefore: number, vyBefore: number): void {
    const L = LASER_POINTER;
    if (p.laserHookedBy === null || p.laserDazeTimer > 0 || p.hp <= 0 || p.laserRunUp < L.crashRunUp) return;
    const chaseSpeed = this.getPlayerStats(p).maxSpeed * this.getEffectiveStatScale(p) * L.chaseSpeedScale;
    const lost = Math.hypot(vxBefore - p.vel.x, vyBefore - p.vel.y);
    if (lost < chaseSpeed * L.crashImpactFrac) return;
    const hunter = this.players[p.laserHookedBy];
    const severity = Math.max(0.6, Math.min(1, lost / Math.max(1, chaseSpeed)));
    const inSpeed = Math.hypot(vxBefore, vyBefore) || 1;
    const bounce = 170;
    p.laserDazeTimer = L.crashDaze;
    p.laserRunUp = 0;
    p.laserPounceT = -1;
    p.laserCrashCount += 1;
    p.hitstunTimer = Math.max(p.hitstunTimer, L.crashDaze);
    // One solid wall-crash snaps the victim out of the trance once the brief daze ends
    const remLaser =
      hunter && hunter.skillActive === 'laser-pointer'
        ? Math.max(L.immuneTime, hunter.skillDuration - hunter.skillTimer + 0.1)
        : L.immuneTime;
    p.laserHookedBy = null;
    p.laserStruggle = 0;
    p.laserImmuneTimer = Math.max(p.laserImmuneTimer, remLaser);
    const hpBefore = p.hp;
    this.damagePlayer(
      p,
      Math.max(0, this.config.laserCrashDamage) * severity,
      (-vxBefore / inSpeed) * bounce,
      (-vyBefore / inSpeed) * bounce,
      'laser-crash',
      hunter
    );
    if (hunter) hunter.skillDamageDealt[p.id] = (hunter.skillDamageDealt[p.id] ?? 0) + (hpBefore - p.hp);
    const at = { x: p.pos.x + (vxBefore / inSpeed) * p.radius, y: p.pos.y + (vyBefore / inSpeed) * p.radius };
    this.spawnBurstParticles(at, '#fff3b0', 10, 200, p.z + 26);
    this.spawnBurstParticles(at, '#d9cbb8', 8, 150, p.z + 10);
    this.sounds.onLaserCrash?.(this.soundAt(p.pos, p));
  }

  // ---------------------------------------------------------------------------
  // Coco's Bunny Kick (兔子蹬)
  // ---------------------------------------------------------------------------

  /** Closest valid enemy within Coco's pounce range and unobstructed by tall solid walls. */
  private findBunnyKickTarget(p: PlayerState): PlayerState | null {
    const maxRange = Math.max(80, this.config.bunnyKickRange);
    let best: PlayerState | null = null;
    let bestDist = Infinity;
    for (const o of this.players) {
      if (o === p || !this.areEnemies(p, o) || o.hp <= 0) continue;
      if (o.bunnyGrabbedBy !== null) continue;
      if (o.skillActive === 'bunny-kick' && (o.bunnyKickPhase === 'kick' || o.bunnyKickPhase === 'launch')) {
        continue;
      }
      if (Math.abs(o.z - p.z) > BUNNY_KICK.verticalLockReach) continue;
      const dist = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
      if (dist > maxRange + o.radius) continue;
      const blocked = this.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(p.pos, o.pos, obs)
      );
      if (blocked) continue;
      if (dist < bestDist) {
        bestDist = dist;
        best = o;
      }
    }
    return best;
  }

  /** Clamps a point cleanly inside the arena and outside tall non-jumpable obstacles. */
  private clampOutsideSolid(pt: Vec2, radius: number): Vec2 {
    const out = {
      x: Math.max(radius, Math.min(this.arena.width - radius, pt.x)),
      y: Math.max(radius, Math.min(this.arena.height - radius, pt.y)),
    };
    const zeroVel = { x: 0, y: 0 };
    for (const obs of this.arena.obstacles) {
      if (!obs.jumpable) resolveCircleRectCollision(out, zeroVel, radius, obs);
    }
    out.x = Math.max(radius, Math.min(this.arena.width - radius, out.x));
    out.y = Math.max(radius, Math.min(this.arena.height - radius, out.y));
    return out;
  }

  private initBunnyKick(p: PlayerState): void {
    const target = this.findBunnyKickTarget(p);
    p.bunnyKickPhase = 'wiggle';
    p.bunnyKickPhaseTimer = 0;
    p.bunnyKickTarget = target ? target.id : null;
    p.jumpPhase = 'grounded';
    p.jumpCrouchTimer = 0;
    p.vz = 0;

    let aimPos: Vec2;
    let aimZ = p.groundZ;
    if (target) {
      const dx = target.pos.x - p.pos.x;
      const dy = target.pos.y - p.pos.y;
      if (Math.hypot(dx, dy) > 2) p.facingAngle = Math.atan2(dy, dx);
      aimPos = { x: target.pos.x, y: target.pos.y };
      aimZ = target.groundZ;
    } else {
      const rawAim = {
        x: p.pos.x + Math.cos(p.facingAngle) * BUNNY_KICK.whiffLungeDist,
        y: p.pos.y + Math.sin(p.facingAngle) * BUNNY_KICK.whiffLungeDist,
      };
      aimPos = this.clampOutsideSolid(rawAim, p.radius);
      aimZ = getJumpableSurfaceAt(this.arena, aimPos, JUMP_SUPPORT_EDGE_PAD);
    }

    this.bunnyState[p.id] = {
      startPos: { x: p.pos.x, y: p.pos.y },
      startZ: p.z,
      aimPos,
      aimZ,
      kicksDone: 0,
      kickDur: Math.max(0.5, this.config.bunnyKickDuration),
      launchFired: false,
      reboundDir: { x: -Math.cos(p.facingAngle), y: -Math.sin(p.facingAngle) },
      whiffWhooshesDone: 0,
    };
  }

  private releaseBunnyKick(p: PlayerState): void {
    for (const o of this.players) {
      if (o.bunnyGrabbedBy === p.id) o.bunnyGrabbedBy = null;
    }
    p.bunnyKickPhase = 'none';
    p.bunnyKickPhaseTimer = 0;
    p.bunnyKickTarget = null;
    this.bunnyState[p.id] = null;
  }

  private enterBunnyWhiff(p: PlayerState, st: BunnyKickRuntimeState): void {
    p.bunnyKickPhase = 'whiff';
    p.bunnyKickPhaseTimer = 0;
    p.bunnyKickTarget = null;
    p.bunnyKickWhiffCount += 1;
    st.whiffWhooshesDone = 0;
    p.groundZ = getJumpableSurfaceAt(this.arena, p.pos, JUMP_SUPPORT_EDGE_PAD);
    p.z = p.groundZ;
    p.vz = 0;
    p.skillDuration = p.skillTimer + BUNNY_KICK.whiffDur + BUNNY_KICK.recoverDur;
    this.sounds.onBunnyWhiff?.(this.soundAt(p.pos, p));
    this.spawnBurstParticles(p.pos, '#f5ebe0', 8, 130, p.z + 8);
  }

  private updateBunnyKick(p: PlayerState, dt: number): void {
    const st = this.bunnyState[p.id];
    if (!st) {
      this.endSkill(p);
      return;
    }
    const B = BUNNY_KICK;
    p.bunnyKickPhaseTimer += dt;
    const pt = p.bunnyKickPhaseTimer;

    if (p.bunnyKickPhase === 'wiggle') {
      // Keep tracking target direction during the coiled butt-wiggle telegraph
      const target = p.bunnyKickTarget !== null ? this.players[p.bunnyKickTarget] : null;
      if (target && target.hp > 0 && target.bunnyGrabbedBy === null) {
        const dx = target.pos.x - p.pos.x;
        const dy = target.pos.y - p.pos.y;
        if (Math.hypot(dx, dy) > 2) p.facingAngle = Math.atan2(dy, dx);
        st.aimPos = { x: target.pos.x, y: target.pos.y };
        st.aimZ = target.groundZ;
      }
      if (this.visualRand() < dt * 14) {
        this.particles.push({
          pos: {
            x: p.pos.x - Math.cos(p.facingAngle) * 14 + (this.visualRand() - 0.5) * 12,
            y: p.pos.y - Math.sin(p.facingAngle) * 14 + (this.visualRand() - 0.5) * 12,
          },
          z: p.z + 2,
          vel: { x: (this.visualRand() - 0.5) * 40, y: (this.visualRand() - 0.5) * 40 },
          radius: 3.2,
          color: '#efe5d8',
          alpha: 0.65,
          timer: 0,
          duration: 0.22,
        });
      }
      if (pt >= B.wiggleDur) {
        st.startPos = { x: p.pos.x, y: p.pos.y };
        st.startZ = p.z;
        p.bunnyKickPhase = 'pounce';
        p.bunnyKickPhaseTimer = 0;
        this.sounds.onBunnyPounce?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#f5ebe0', 10, 160, p.z + 6);
      }
      return;
    }

    if (p.bunnyKickPhase === 'pounce') {
      const u = Math.min(1, pt / B.pounceDur);
      const target = p.bunnyKickTarget !== null ? this.players[p.bunnyKickTarget] : null;
      // Track live target only during early liftoff (first 20%), then commit ballistically so a Dash can dodge
      if (target && target.hp > 0 && u < 0.2) {
        const blocked = this.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(st.startPos, target.pos, obs)
        );
        if (!blocked) {
          st.aimPos.x += (target.pos.x - st.aimPos.x) * Math.min(1, dt * 16);
          st.aimPos.y += (target.pos.y - st.aimPos.y) * Math.min(1, dt * 16);
          st.aimZ = target.groundZ;
        }
      }

      // Smooth ease-out from 0 -> 1 across the pounce (avoids an instant frame-1 snap)
      const ease = 1 - (1 - u) * (1 - u);
      const nextPos = this.clampOutsideSolid(
        {
          x: st.startPos.x + (st.aimPos.x - st.startPos.x) * ease,
          y: st.startPos.y + (st.aimPos.y - st.startPos.y) * ease,
        },
        p.radius
      );
      const dx = st.aimPos.x - st.startPos.x;
      const dy = st.aimPos.y - st.startPos.y;
      if (Math.hypot(dx, dy) > 4) p.facingAngle = Math.atan2(dy, dx);
      p.pos.x = nextPos.x;
      p.pos.y = nextPos.y;
      const peakZ = Math.max(st.startZ, st.aimZ) + B.pounceArcHeight;
      const baseZ = st.startZ + (st.aimZ - st.startZ) * u;
      p.z = baseZ + 4 * u * (1 - u) * (peakZ - Math.max(st.startZ, st.aimZ) * 0.5 - baseZ * 0.5);

      // Check grab upon arrival (u >= 0.85) so a well-timed Dash after liftoff cleanly evades
      if (u >= 0.85) {
        let caught: PlayerState | null = null;
        if (target && target.hp > 0 && target.bunnyGrabbedBy === null && !target.skillPending) {
          const d = Math.hypot(target.pos.x - p.pos.x, target.pos.y - p.pos.y);
          if (d <= B.grabDist + target.radius * 0.45 && Math.abs(target.z - p.z) <= B.grabVerticalTol) {
            caught = target;
          }
        }
        // Also allow opportunistic grab of any enemy right at the landing spot
        if (!caught && u >= 0.9) {
          for (const o of this.players) {
            if (o === p || !this.areEnemies(p, o) || o.hp <= 0 || o.bunnyGrabbedBy !== null || o.skillPending) continue;
            if (o.skillActive === 'bunny-kick' && (o.bunnyKickPhase === 'kick' || o.bunnyKickPhase === 'launch')) continue;
            const d = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
            if (d <= B.grabDist && Math.abs(o.z - p.z) <= B.grabVerticalTol) {
              caught = o;
              break;
            }
          }
        }

        if (caught) {
          // Latch on! Interrupt the victim and pull both snugly belly-to-belly on the victim's surface
          if (caught.laserHookedBy !== null) this.unhookLaser(caught, false);
          if (caught.meleePhase === 'windup') {
            caught.meleePhase = 'idle';
            caught.meleePhaseTimer = 0;
          }
          caught.dashTimer = 0;
          caught.isEating = false;
          caught.eatingTreatId = null;
          caught.eatingFeeder = false;
          this.stopHealing(caught);
          caught.springHoldTime = 0;
          caught.springAim = null;
          this.clearAimState(caught);
          caught.skillPending = false;
          caught.skillChargeTimer = 0;
          caught.jumpPhase = 'grounded';
          caught.vz = 0;
          caught.z = caught.groundZ;
          caught.vel.x = 0;
          caught.vel.y = 0;
          caught.selfVel.x = 0;
          caught.selfVel.y = 0;
          caught.knockbackVel.x = 0;
          caught.knockbackVel.y = 0;
          caught.bunnyGrabbedBy = p.id;
          caught.bunnyKickHitAge = 99;
          this.interruptRevive(caught, true);

          const gdx = caught.pos.x - p.pos.x;
          const gdy = caught.pos.y - p.pos.y;
          const dir = Math.hypot(gdx, gdy) > 2 ? Math.atan2(gdy, gdx) : p.facingAngle;
          p.facingAngle = dir;
          caught.facingAngle = normalizeAngle(dir + Math.PI);
          st.reboundDir = { x: -Math.cos(dir), y: -Math.sin(dir) };

          const spacing = B.grappleSpacing + Math.max(0, caught.radius - PLAYER_RADIUS) * 0.65;
          const desiredCoco = this.clampOutsideSolid(
            {
              x: caught.pos.x - Math.cos(dir) * spacing,
              y: caught.pos.y - Math.sin(dir) * spacing,
            },
            p.radius
          );
          p.pos.x = desiredCoco.x;
          p.pos.y = desiredCoco.y;
          p.groundZ = caught.groundZ;
          p.z = caught.groundZ;
          p.vz = 0;

          p.bunnyKickTarget = caught.id;
          p.bunnyKickPhase = 'kick';
          p.bunnyKickPhaseTimer = 0;
          st.kicksDone = 0;
          st.launchFired = false;
          p.skillDuration = p.skillTimer + st.kickDur + B.launchTotalDur + B.recoverDur;
          this.sounds.onBunnyGrab?.(this.soundAt(caught.pos, p));
          this.spawnBurstParticles(caught.pos, '#fff5e4', 12, 175, caught.z + 18);
          return;
        }
      }

      if (u >= 1) {
        this.enterBunnyWhiff(p, st);
      }
      return;
    }

    if (p.bunnyKickPhase === 'kick') {
      const victim = p.bunnyKickTarget !== null ? this.players[p.bunnyKickTarget] : null;
      if (!victim || victim.hp <= 0 || victim.bunnyGrabbedBy !== p.id) {
        p.bunnyKickPhase = 'recover';
        p.bunnyKickPhaseTimer = 0;
        p.skillDuration = p.skillTimer + B.recoverDur;
        return;
      }

      // Hold the victim snugly at Coco's belly while kicking
      const spacing = B.grappleSpacing + Math.max(0, victim.radius - PLAYER_RADIUS) * 0.65;
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      const holdPos = this.clampOutsideSolid(
        { x: p.pos.x + fx * spacing, y: p.pos.y + fy * spacing },
        victim.radius
      );
      victim.pos.x = holdPos.x;
      victim.pos.y = holdPos.y;
      victim.z = p.z;
      victim.groundZ = p.groundZ;
      victim.facingAngle = normalizeAngle(p.facingAngle + Math.PI);

      // Fire 6 rapid belly-kick damage ticks across the flurry
      const totalDmg = Math.max(0, this.config.bunnyKickDamage) * this.getEffectiveStatScale(p);
      const perKickDmg = (totalDmg * (1 - B.finisherDamageShare)) / B.kickCount;
      const stepDur = st.kickDur / (B.kickCount + 0.5);
      while (st.kicksDone < B.kickCount && pt >= (st.kicksDone + 0.65) * stepDur) {
        const idx = st.kicksDone;
        st.kicksDone += 1;
        p.bunnyKickCount += 1;
        victim.bunnyKickHitAge = 0;
        this.damagePlayer(victim, perKickDmg, 0, 0, 'bunny-kick', p);
        this.sounds.onBunnyKickHit?.(this.soundAt(victim.pos, p), idx);
        const mid = { x: (p.pos.x + victim.pos.x) * 0.5, y: (p.pos.y + victim.pos.y) * 0.5 };
        this.spawnBurstParticles(mid, '#fff8ed', 6, 155, p.z + 18);
        this.spawnBurstParticles(mid, victim.accentColor, 4, 130, p.z + 20);
        if (victim.hp <= 0) {
          victim.bunnyGrabbedBy = null;
          p.bunnyKickPhase = 'recover';
          p.bunnyKickPhaseTimer = 0;
          p.skillDuration = p.skillTimer + B.recoverDur;
          return;
        }
      }

      if (pt >= st.kickDur) {
        p.bunnyKickPhase = 'launch';
        p.bunnyKickPhaseTimer = 0;
        st.launchFired = false;
      }
      return;
    }

    if (p.bunnyKickPhase === 'launch') {
      const victim = p.bunnyKickTarget !== null ? this.players[p.bunnyKickTarget] : null;
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      if (!st.launchFired && pt >= B.launchCoilDur) {
        st.launchFired = true;
        if (victim && victim.hp > 0) {
          victim.bunnyGrabbedBy = null;
          victim.bunnyKickHitAge = 0;
          const totalDmg = Math.max(0, this.config.bunnyKickDamage) * this.getEffectiveStatScale(p);
          const finDmg = totalDmg * B.finisherDamageShare;
          const kb = B.launchKnockback;
          this.damagePlayer(victim, finDmg, fx * kb, fy * kb, 'bunny-kick', p);
          victim.hitstunTimer = Math.max(victim.hitstunTimer, B.launchStun);
          // Pop the victim airborne so they tumble backward across the room!
          if (victim.hp > 0 && !isPlantedNow(victim)) {
            victim.jumpPhase = 'airborne';
            victim.z = victim.groundZ + 2;
            victim.vz = B.launchVz;
            victim.jumpAirVel = { x: 0, y: 0 };
            victim.jumpAirDuration = 0.28;
            victim.jumpAirElapsed = 0;
            victim.jumpAirGravity = 0;
          }
          p.bunnyKickLaunchCount += 1;
          this.sounds.onBunnyLaunch?.(this.soundAt(victim.pos, p));
          this.spawnBurstParticles(victim.pos, '#fff7e6', 16, 280, victim.z + 20);
          this.spawnBurstParticles(victim.pos, '#7dd3fc', 10, 230, victim.z + 22);
        }
      }
      if (st.launchFired) {
        // Small comedic backward rebound slide on Coco
        const reb = B.casterRebound * (1 - Math.min(1, (pt - B.launchCoilDur) / 0.14));
        const nextPos = this.clampOutsideSolid(
          { x: p.pos.x + st.reboundDir.x * reb * dt, y: p.pos.y + st.reboundDir.y * reb * dt },
          p.radius
        );
        p.pos.x = nextPos.x;
        p.pos.y = nextPos.y;
      }
      if (pt >= B.launchTotalDur) {
        p.bunnyKickTarget = null;
        p.bunnyKickPhase = 'recover';
        p.bunnyKickPhaseTimer = 0;
      }
      return;
    }

    if (p.bunnyKickPhase === 'whiff') {
      // Comical empty-air rabbit kicks!
      if (st.whiffWhooshesDone < 3 && pt >= 0.07 + st.whiffWhooshesDone * 0.11) {
        st.whiffWhooshesDone += 1;
        this.spawnBurstParticles(
          { x: p.pos.x + Math.cos(p.facingAngle) * 14, y: p.pos.y + Math.sin(p.facingAngle) * 14 },
          '#f5ebe0',
          4,
          95,
          p.z + 14
        );
      }
      if (pt >= B.whiffDur) {
        p.bunnyKickPhase = 'recover';
        p.bunnyKickPhaseTimer = 0;
      }
      return;
    }

    if (p.bunnyKickPhase === 'recover') {
      if (pt >= B.recoverDur) {
        this.endSkill(p);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Mocha's Scratcher Rampage
  // ---------------------------------------------------------------------------

  /** Growth (hitbox follows the visual size), the roar, and the finale ground slam. */
  private updateScratcherRampage(p: PlayerState): void {
    const R = SCRATCHER_RAMPAGE;
    // Hold the raised scratcher until touchdown so the impact and shockwave share a surface.
    if (!this.rampageSlamDone[p.id] && (p.jumpPhase === 'crouch' || p.jumpPhase === 'airborne')) {
      p.skillTimer = Math.min(p.skillTimer, p.skillDuration - R.finaleLen + R.slamAt - R.slamWindup);
    }
    const beats = rampageBeats(p.skillTimer, p.skillDuration);
    p.radius = PLAYER_RADIUS * (1 + (R.radiusScale - 1) * Math.min(1, beats.grow));

    if (!this.rampageRoarDone[p.id] && p.skillTimer >= R.roarAt) {
      this.rampageRoarDone[p.id] = true;
      this.sounds.onRampageRoar?.(this.soundAt(p.pos, p));
    }

    const finaleT = p.skillTimer - (p.skillDuration - R.finaleLen);
    if (this.rampageSlamDone[p.id] || finaleT < R.slamAt) return;
    this.rampageSlamDone[p.id] = true;

    // The scratcher hits the floor just ahead of him; the shockwave rolls out from there
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    const center = { x: p.pos.x + fx * p.radius * 1.4, y: p.pos.y + fy * p.radius * 1.4 };
    const radius = Math.max(40, this.config.rampageSlamRadius);
    let hit = false;
    for (const o of this.players) {
      if (!this.areEnemies(p, o) || o.hp <= 0) continue;
      // It's a floor shockwave: cats on another surface or mid-leap above it are safe
      if (Math.abs(o.groundZ - p.z) > 20 || o.z - o.groundZ > R.slamDodgeHeight) continue;
      const dx = o.pos.x - center.x;
      const dy = o.pos.y - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist - o.radius > radius) continue;
      if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(center, o.pos, obs))) {
        continue;
      }
      hit = true;
      const dirX = dist > 1 ? dx / dist : fx;
      const dirY = dist > 1 ? dy / dist : fy;
      // Strongest near the impact
      const falloff = 1 - 0.45 * Math.min(1, dist / radius);
      const kb = R.slamKnockback * falloff;
      this.damagePlayer(o, this.config.rampageSlamDamage, dirX * kb, dirY * kb, 'slam', p);
      o.bonkedCount += 1;
      o.hitstunTimer = Math.max(o.hitstunTimer, R.slamStun);
      if (o.meleePhase === 'windup') {
        o.meleePhase = 'idle';
        o.meleePhaseTimer = 0;
      }
      o.isEating = false;
      o.eatingTreatId = null;
      o.eatingFeeder = false;
    }
    // Finale slam shockwave also shatters enemy Shadow Clones on the same surface
    for (const clone of this.shadowClones) {
      if (!clone.alive || !this.areEnemyIds(clone.ownerId, p.id)) continue;
      const c = clone.state;
      if (Math.abs(c.groundZ - p.z) > 20 || c.z - c.groundZ > R.slamDodgeHeight) continue;
      const dx = c.pos.x - center.x;
      const dy = c.pos.y - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist - c.radius > radius) continue;
      if (this.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(center, c.pos, obs))) continue;
      hit = true;
      const dirX = dist > 1 ? dx / dist : fx;
      const dirY = dist > 1 ? dy / dist : fy;
      const falloff = 1 - 0.45 * Math.min(1, dist / radius);
      this.damageShadowClone(clone, this.config.rampageSlamDamage, dirX * R.slamKnockback * falloff, dirY * R.slamKnockback * falloff, 'slam', p);
    }
    if (hit) this.triggerCombatHitstop(0.09);
    this.slamWaves.push({
      id: this.nextEntityId++,
      ownerId: p.id,
      pos: center,
      z: p.z,
      angle: p.facingAngle,
      radius,
      timer: 0,
      duration: R.slamWaveTime + 0.5,
      hit,
    });
    // Dust ring and a burst of cardboard as the scratcher snaps
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + this.visualRand() * 0.2;
      const spd = 180 + this.visualRand() * 120;
      this.particles.push({
        pos: { x: center.x + Math.cos(a) * 10, y: center.y + Math.sin(a) * 10 },
        z: p.z + 3,
        vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
        radius: 4 + this.visualRand() * 4,
        color: '#e6dccb',
        alpha: 0.75,
        timer: 0,
        duration: 0.4 + this.visualRand() * 0.25,
      });
    }
    this.spawnBurstParticles(center, '#c8955a', 16, 260, p.z + 14);
    this.spawnBurstParticles(center, '#8a5a2b', 8, 200, p.z + 14);
    this.sounds.onRampageSlam?.(this.soundAt(center, p), hit);
  }

  // ---------------------------------------------------------------------------
  // Maki's Scaredy Pee
  // ---------------------------------------------------------------------------

  /** Maki jumps out of his fur and pees right where he stands (`isCast` = initial ultimate cast). */
  private scarePee(p: PlayerState, isCast = false): void {
    if (p.peeCooldown > 0) return;
    p.peeCooldown = SCARE_PEE.refillTime;
    p.peeTimer = 0;
    p.peeCount += 1;

    // Puddle centers right beneath Maki (or rearOffset behind him), on whatever surface is under him
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    let pos = { x: p.pos.x - fx * SCARE_PEE.rearOffset, y: p.pos.y - fy * SCARE_PEE.rearOffset };
    if (SCARE_PEE.rearOffset !== 0 && !this.isOpenFloor(pos)) pos = { x: p.pos.x, y: p.pos.y };
    const z = getJumpableSurfaceAt(this.arena, pos, 0);

    this.peePuddles.push({
      id: this.nextEntityId++,
      ownerId: p.id,
      pos,
      z,
      radius: Math.max(8, this.config.scarePeeRadius),
      timer: 0,
      duration: Math.max(SCARE_PEE.streamEnd + 0.5, this.config.scarePeePuddleDuration),
      seed: this.visualRand(),
    });

    // Sweat drops flying off a startled cat
    this.spawnBurstParticles(p.pos, '#bfe9ff', 6, 140, p.z + 34);
    this.sounds.onScarePee?.(this.soundAt(p.pos, p), isCast);
  }

  private updatePeePuddleTimers(dt: number): void {
    if (this.peePuddles.length === 0) return;
    for (const pd of this.peePuddles) pd.timer += dt;
    this.peePuddles = this.peePuddles.filter((pd) => pd.timer < pd.duration);
  }

  /** Opponents standing in a puddle take continuous damage (the worst puddle only, no stacking). */
  private applyPeePuddleDamage(dt: number): void {
    for (const p of this.players) {
      p.peeSoakTimer = Math.max(0, p.peeSoakTimer - dt);
      if (this.peePuddles.length === 0 || p.hp <= 0) continue;
      // Riding a Roomba keeps Momo's paws high & dry above floor puddles!
      if (p.skillActive === 'roomba-ride') {
        this.peeStingTimer[p.id] = 0;
        continue;
      }
      let inPuddle: PeePuddle | null = null;
      for (const pd of this.peePuddles) {
        if (!this.areEnemyIds(pd.ownerId, p.id)) continue;
        const size = peePuddleSize(pd.timer, pd.duration);
        if (size < 0.3) continue;
        // Paws have to touch it: cats up on furniture or mid-leap above it stay dry
        if (p.z > pd.z + SCARE_PEE.heightTolerance || p.z < pd.z - SCARE_PEE.heightTolerance) continue;
        const reach = pd.radius * size + p.radius * SCARE_PEE.bodyOverlap;
        if (Math.hypot(p.pos.x - pd.pos.x, p.pos.y - pd.pos.y) > reach) continue;
        inPuddle = pd;
        break;
      }
      if (!inPuddle) {
        this.peeStingTimer[p.id] = 0;
        continue;
      }
      p.peeSoakTimer = 0.25;

      const hpBefore = p.hp;
      p.hp = Math.max(0, p.hp - this.incomingDamage(p, Math.max(0, this.config.scarePeeDps) * dt));
      p.peeDamageTotal += hpBefore - p.hp;

      // A visible "ew, gross" pulse: flash, soggy splashes, squelch, and grooming stops
      this.peeStingTimer[p.id] -= dt;
      if (this.peeStingTimer[p.id] <= 0) {
        this.peeStingTimer[p.id] = SCARE_PEE.stingInterval;
        p.hurtFlashTimer = Math.max(p.hurtFlashTimer, 0.07);
        this.stopHealing(p, true);
        this.interruptRevive(p, true);
        this.spawnBurstParticles(p.pos, '#f3d34a', 5, 110, p.z + 3);
        this.spawnBurstParticles(p.pos, '#fff2a6', 3, 80, p.z + 3);
        this.sounds.onPeeSquelch?.(this.soundAt(p.pos, p));
      }
    }
    // Pee puddles also damage enemy Shadow Clones standing in them
    if (this.peePuddles.length > 0 && this.shadowClones.length > 0) {
      for (const clone of this.shadowClones) {
        if (!clone.alive) continue;
        const c = clone.state;
        for (const pd of this.peePuddles) {
          if (!this.areEnemyIds(pd.ownerId, clone.ownerId)) continue;
          const size = peePuddleSize(pd.timer, pd.duration);
          if (size < 0.3) continue;
          if (c.z > pd.z + SCARE_PEE.heightTolerance || c.z < pd.z - SCARE_PEE.heightTolerance) continue;
          const reach = pd.radius * size + c.radius * SCARE_PEE.bodyOverlap;
          if (Math.hypot(c.pos.x - pd.pos.x, c.pos.y - pd.pos.y) <= reach) {
            this.damageShadowClone(clone, Math.max(0, this.config.scarePeeDps) * dt, 0, 0, 'melee');
            break;
          }
        }
      }
    }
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
      this.sounds.onRoombaEnd?.(this.soundAt(target.pos, target), true);
      this.spawnBurstParticles(target.pos, '#38f2d8', 14, 240, target.z + 10);
      this.spawnBurstParticles(target.pos, '#fde047', 10, 220, target.z + 14);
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
      this.shieldBlockEvents.push({
        id: this.nextEntityId++,
        playerId: target.id,
        pos: { x: target.pos.x, y: target.pos.y },
        z: target.z,
        timer: 0,
        duration: 0.45,
      });
      this.sounds.onShieldBlock?.(this.soundAt(target.pos, target));
      this.spawnBurstParticles(target.pos, '#7ce8ff', 10, 210, target.z + 18);
      this.spawnBurstParticles(target.pos, '#fff3b0', 6, 170, target.z + 18);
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
    this.sounds.onHitPlayer?.(
      this.soundAt(target.pos, target),
      cause,
      target.hp / Math.max(1, target.maxHp)
    );
    // Keep the same burst count (and replay RNG sequence), but let fur dominate melee hits.
    if (contact) this.spawnBurstParticles(target.pos, '#fff4dc', 14, 230, target.z + 10, 0.18);
    else this.spawnBurstParticles(target.pos, target.color, 14, 230, target.z);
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
            this.sounds.onRoombaBump?.(this.soundAt(mid, rider), true);
            this.spawnBurstParticles(mid, '#38f2d8', 9, 220, rider.z + 10);
            this.spawnBurstParticles(mid, '#ffbe0b', 7, 190, rider.z + 12);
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
      this.sounds.onSpringFlop?.(this.soundAt(dart.pos));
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

    this.explosions.push({
      pos: blastPos,
      z: dart.z,
      radius: r,
      timer: 0,
      duration: 0.42,
      kind: 'mega',
    });
    this.sounds.onMegaBlast?.(this.soundAt(blastPos, owner));
    this.spawnBurstParticles(blastPos, '#ff6b35', 22, 310, dart.z);
    this.spawnBurstParticles(blastPos, '#ffd166', 18, 260, dart.z + 4);
    this.spawnBurstParticles(blastPos, '#fff3c4', 10, 200, dart.z + 6);
    if (dart.waterParkJet) {
      const z = this.arena.waterpark ? getWaterElevation(this.arena, blastPos, this.whirlpoolState) : 0;
      this.spawnWaterSplash(blastPos, 54, 'jet-hit', z);
    }

    const handledInBoat = new Set<PlayerId>();
    if (excludePlayerId !== null) handledInBoat.add(excludePlayerId);

    // Water Park: push & splash nearby enemy kayaks inside the blast radius
    if (this.arena.waterpark) {
      const shooterBoatId = owner?.waterpark?.kayakId ?? null;
      for (const k of this.kayaks) {
        if (k.id === shooterBoatId || k.id === excludeBoatId) continue;
        if (Math.abs(k.z + WATERPARK.kayak.seatZ - dart.z) > 74) continue;
        const occIds = [k.driverId, k.gunnerId].filter((id): id is number => id !== null);
        const enemyCrew = occIds
          .map((id) => this.players[id])
          .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && this.areEnemyIds(dart.ownerId, q.id)));
        if (enemyCrew.length === 0) continue;
        const closest = kayakHullClosestPoint(k, blastPos);
        const dx = closest.point.x - blastPos.x;
        const dy = closest.point.y - blastPos.y;
        const dist = closest.dist;
        if (dist > r) continue;
        const falloff = 0.5 + 0.5 * (1 - dist / r);
        const nd = dist > 1e-3 ? dist : 1;
        const pushMag = (dart.kayakImpulse ?? WATERPARK.gun.impulse) * 0.85 * falloff;
        applyKayakImpulseAtPoint(k, closest.point, (dx / nd) * pushMag, (dy / nd) * pushMag, 1.0);
        for (const member of enemyCrew) {
          handledInBoat.add(member.id);
          this.damagePlayer(
            member,
            dart.damage * MEGA_SHOT_SPLASH_DAMAGE_FRAC * falloff,
            0,
            0,
            'spring',
            owner
          );
          if (member.waterpark && member.hp <= 0) member.waterpark.killedBy = dart.ownerId;
        }
      }
    }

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
            this.sounds.onSpringFlop?.(this.soundAt(dart.pos));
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
            this.sounds.onSpringPickup?.(this.soundAt(dart.pos, picker));
            this.spawnBurstParticles(dart.pos, picker.accentColor, 7, 130, dart.z + 10);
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
            if (dart.snowball) {
              this.spawnBurstParticles(dart.pos, '#ffffff', 9, 110, dart.z);
              this.spawnBurstParticles(dart.pos, '#bae6fd', 4, 85, dart.z);
              this.sounds.onSnowballSplat?.(this.soundAt(dart.pos));
            } else {
              this.spawnBurstParticles(dart.pos, dart.color, 4, 60, dart.z);
            }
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
            this.spawnBurstParticles(dart.pos,dart.color,12,130,dart.z);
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
                this.sounds.onSprinklerHit?.(this.soundAt(sp.pos), outcome);
                this.spawnBurstParticles(sp.pos, '#ffe66d', 10, 185, 18);
                this.spawnBurstParticles(sp.pos, '#6ef7ff', 12, 210, 18);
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
          // High-pressure kayak water jets burst cleanly against reefs/buoys, outer stops,
          // and the solid rock cliff face of the elevated waterfall pool when fired from low water!
          const wpPool = this.arena.waterpark?.waterfallPool;
          const hitWaterfallCliff = Boolean(
            wpPool &&
              (dart.launchZ ?? dart.z) < wpPool.elevation * 0.52 &&
              isInWaterfallPool(wpPool, dart.pos, hitR)
          );
          const hitDuck = this.whirlpoolState?.ducks.find(
            (dk) => Math.hypot(dart.pos.x - dk.pos.x, dart.pos.y - dk.pos.y) <= dk.radius + hitR
          );
          if (this.collidesWithSolidObstacle(dart.pos, hitR) || hitWaterfallCliff || hitDuck) {
            dart.alive = false;
            if (hitDuck) {
              triggerDuckSquash(hitDuck, dart.powerShot || dart.megaShot ? 1.45 : 0.72);
              this.sounds.onKayakBump?.(this.soundAt(dart.pos), dart.powerShot || dart.megaShot ? 180 : 110);
            }
            if (dart.megaShot) {
              this.detonateMegaShot(dart);
            } else {
              this.spawnBurstParticles(dart.pos, '#6ce6ff', dart.powerShot ? 16 : 10, 180, dart.z);
              this.spawnBurstParticles(dart.pos, '#ffffff', 6, 120, dart.z);
            }
            break;
          }

          // Check hit against any kayak hull (excluding shooter's own boat):
          // Power Blasts & Mega Shots apply full rigid-body spin torque; quick jets push cleanly without spinning kiters!
          const shooterBoatId = this.players[dart.ownerId]?.waterpark?.kayakId ?? null;
          let hitBoat = false;
          for (const k of this.kayaks) {
            if (k.id === shooterBoatId) continue;
            if (Math.abs(dart.z - (k.z + WATERPARK.kayak.seatZ + 12)) > 68) continue;
            if (!isPointInKayakHull(k, dart.pos, dart.radius + 3)) continue;
            // Friendly boats without enemies aboard don't block allied fire (keeps 2v2..5v5 crisp)
            const occIds = [k.driverId, k.gunnerId].filter((id): id is number => id !== null);
            const hasEnemy = occIds.some(
              (id) => this.players[id]?.hp > 0 && this.areEnemyIds(dart.ownerId, id)
            );
            const hasAlly = occIds.some(
              (id) => this.players[id]?.hp > 0 && !this.areEnemyIds(dart.ownerId, id)
            );
            if (hasAlly && !hasEnemy) continue;

            dart.alive = false;
            hitBoat = true;
            const spd = Math.hypot(dart.vel.x, dart.vel.y) || 1;
            const dirX = dart.vel.x / spd;
            const dirY = dart.vel.y / spd;
            const impMag = dart.kayakImpulse ?? (dart.powerShot ? WATERPARK.gun.power.impulse : WATERPARK.gun.impulse);
            const torqueScale = dart.powerShot || dart.megaShot ? 1.0 : WATERPARK.gun.lightTorqueScale;
            applyKayakImpulseAtPoint(k, dart.pos, dirX * impMag, dirY * impMag, torqueScale);

            this.spawnWaterSplash(dart.pos, dart.powerShot || dart.megaShot ? 48 : 28, 'jet-hit', k.z);
            this.sounds.onWaterSplash?.(this.soundAt(dart.pos), Boolean(dart.powerShot || dart.megaShot));
            this.spawnBurstParticles(dart.pos, '#38d9ff', dart.powerShot ? 28 : 16, dart.powerShot ? 280 : 210, dart.z);
            this.spawnBurstParticles(dart.pos, '#ffffff', dart.powerShot ? 16 : 10, 210, dart.z);

            let primaryId: PlayerId | null = null;
            if (hasEnemy) {
              k.lastHitBy = dart.ownerId;
              k.lastHitTime = this.simTime;
              const enemyCrew = occIds
                .map((id) => this.players[id])
                .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && this.areEnemyIds(dart.ownerId, q.id)));
              enemyCrew.sort(
                (a, b) =>
                  Math.hypot(a.pos.x - dart.pos.x, a.pos.y - dart.pos.y) -
                  Math.hypot(b.pos.x - dart.pos.x, b.pos.y - dart.pos.y)
              );
              const primary = enemyCrew[0];
              if (primary) {
                primaryId = primary.id;
                this.damagePlayer(primary, dart.damage, 0, 0, 'spring', this.players[dart.ownerId]);
                if (primary.waterpark && primary.hp <= 0) primary.waterpark.killedBy = dart.ownerId;
              }
              if ((dart.powerShot || dart.megaShot) && enemyCrew.length > 1) {
                const secondary = enemyCrew[1];
                this.damagePlayer(
                  secondary,
                  dart.damage * (dart.megaShot ? MEGA_SHOT_SPLASH_DAMAGE_FRAC : WATERPARK.gun.power.splashFrac),
                  0,
                  0,
                  'spring',
                  this.players[dart.ownerId]
                );
                if (secondary.waterpark && secondary.hp <= 0) secondary.waterpark.killedBy = dart.ownerId;
              }
            }
            if (dart.megaShot) {
              this.detonateMegaShot(dart, primaryId, k.id);
            }
            break;
          }
          if (hitBoat) break;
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
            this.sounds.onSpringBounce?.(this.soundAt(dart.pos));
            this.spawnBurstParticles(dart.pos, '#fff4c2', 5, 90, dart.z);
          } else {
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            this.dropSpringToFloor(dart);
            if (dart.snowball) {
              this.spawnBurstParticles(dart.pos, '#ffffff', 12, 145, dart.z);
              this.spawnBurstParticles(dart.pos, '#bae6fd', 6, 115, dart.z);
              this.sounds.onSnowballSplat?.(this.soundAt(dart.pos));
            } else {
              this.spawnBurstParticles(dart.pos, '#f8f9fa', 5, 90, dart.z);
            }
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
            this.spawnBurstParticles(dart.pos, dart.color, dart.powerShot ? 32 : 18, dart.powerShot ? 295 : 210, dart.z);
            if (dart.powerShot) this.spawnBurstParticles(dart.pos, '#ddffff', 12, 205, dart.z);
          } else if (dart.snowball) {
            this.spawnBurstParticles(dart.pos, '#ffffff', 16, 215, dart.z);
            this.spawnBurstParticles(dart.pos, '#bae6fd', 8, 165, dart.z);
            this.sounds.onSnowballSplat?.(this.soundAt(dart.pos));
          } else if (dart.waterParkJet && victim.waterpark) {
            this.spawnBurstParticles(dart.pos, '#38d9ff', dart.powerShot ? 24 : 14, 210, dart.z);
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
              this.spawnBurstParticles(dart.pos, '#ffffff', 11, 145, dart.z);
              this.sounds.onSnowballSplat?.(this.soundAt(dart.pos));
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

  /**
   * Treehouse Park starts cats with 1 Toy Spring, scatters 6 symmetric springs on the meadow floor,
   * and stocks 6 high-ground springs on the canopy lookouts (2 West, 2 East, 1 North, 1 South)
   * so cats catapulted onto the treehouse immediately gain elevated ranged firepower.
   */
  private spawnInitialTreehouseSprings(): void {
    const w = this.arena.width;
    const h = this.arena.height;
    const cx = w * 0.5;
    const large = this.arena.size === 'large';
    const spawnSpringAt = (pos: Vec2, z: number, idx: number) => {
      const ownerId: PlayerId = idx % Math.max(1, this.players.length);
      this.darts.push({
        id: this.nextEntityId++,
        ownerId,
        color: this.players[ownerId]?.color ?? '#ffe89a',
        pos: { x: pos.x, y: pos.y },
        z,
        vz: 0,
        targetZ: z,
        elevationDist: 0,
        vel: { x: 0, y: 0 },
        angle: (idx * Math.PI) / 3,
        precision: false,
        charge: 0,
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
        pickupDelay: 0,
        groundAge: 0,
        scatterVel: { x: 0, y: 0 },
        alive: true,
      });
    };

    const groundSpots: Vec2[] = large
      ? [
          { x: 230, y: 290 },
          { x: w - 230, y: 290 },
          { x: 230, y: h - 220 },
          { x: w - 230, y: h - 220 },
          { x: cx, y: 305 },
          { x: cx, y: h - 225 },
        ]
      : [
          { x: 175, y: 220 },
          { x: w - 175, y: 220 },
          { x: 175, y: h - 165 },
          { x: w - 175, y: h - 165 },
          { x: cx, y: 232 },
          { x: cx, y: h - 175 },
        ];
    let springIdx = 0;
    for (const pos of groundSpots) {
      if (outsideArena(this.arena, pos, 24)) continue;
      if (this.arena.obstacles.some((obs) => !obs.passUnder && circleIntersectsRect(pos, DART_RADIUS + 12, obs))) {
        continue;
      }
      spawnSpringAt(pos, 0, springIdx++);
    }

    // High-ground canopy springs on the 4 main treehouse decks (2 on each seesaw lookout, 1 North, 1 South)
    const canopySpecs: Array<{ prop: string; dx: number; dy: number }> = [
      { prop: 'treehouse-west', dx: 18, dy: -38 },
      { prop: 'treehouse-west', dx: 18, dy: 38 },
      { prop: 'treehouse-east', dx: -18, dy: -38 },
      { prop: 'treehouse-east', dx: -18, dy: 38 },
      { prop: 'treehouse-north', dx: 0, dy: -26 },
      { prop: 'treehouse-south', dx: 0, dy: -20 },
    ];
    for (const spec of canopySpecs) {
      const deck = this.arena.obstacles.find((o) => o.prop === spec.prop);
      if (!deck || deck.surfaceHeight === undefined) continue;
      const pos = {
        x: deck.x + deck.w * 0.5 + spec.dx,
        y: deck.y + deck.h * 0.5 + spec.dy,
      };
      spawnSpringAt(pos, deck.surfaceHeight, springIdx++);
    }

    // Randomized symmetric mid-arc treats on the 4 elliptical perches (NW/NE/SW/SE):
    // 2 opposite perches get elevated Mystery Blind Boxes; the other 2 opposite perches get Toy Springs!
    const flipArc = this.rand() < 0.5;
    const boxPerches = flipArc
      ? ['treehouse-corner-nw', 'treehouse-corner-se']
      : ['treehouse-corner-ne', 'treehouse-corner-sw'];
    const springPerches = flipArc
      ? ['treehouse-corner-ne', 'treehouse-corner-sw']
      : ['treehouse-corner-nw', 'treehouse-corner-se'];

    for (const propName of springPerches) {
      const perch = this.arena.obstacles.find((o) => o.prop === propName);
      if (!perch || perch.surfaceHeight === undefined) continue;
      spawnSpringAt({ x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 }, perch.surfaceHeight, springIdx++);
    }
    if (this.config.maxBreakableBoxes > 0) {
      for (const propName of boxPerches) {
        const perch = this.arena.obstacles.find((o) => o.prop === propName);
        if (!perch || perch.surfaceHeight === undefined) continue;
        this.boxes.push({
          id: this.nextEntityId++,
          pos: { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 },
          z: perch.surfaceHeight,
          radius: BOX_RADIUS,
          angle: (this.visualRand() - 0.5) * 0.6,
          spawnAnimTimer: 0.3,
          pulsePhase: this.visualRand() * Math.PI * 2,
        });
      }
    }
  }

  private trySpawnCanopySpring(): DartProjectile | null {
    const decks = this.arena.obstacles.filter((o) =>
      o.prop === 'treehouse-west' ||
      o.prop === 'treehouse-east' ||
      o.prop === 'treehouse-north' ||
      o.prop === 'treehouse-south' ||
      o.prop === 'treehouse-corner-nw' ||
      o.prop === 'treehouse-corner-ne' ||
      o.prop === 'treehouse-corner-sw' ||
      o.prop === 'treehouse-corner-se'
    );
    if (decks.length === 0) return null;
    for (let attempt = 0; attempt < 16; attempt++) {
      const deck = decks[Math.floor(this.rand() * decks.length)];
      if (deck.surfaceHeight === undefined) continue;
      const inset = 24;
      const candidate: Vec2 = {
        x: deck.x + inset + this.rand() * Math.max(4, deck.w - inset * 2),
        y: deck.y + inset + this.rand() * Math.max(4, deck.h - inset * 2),
      };
      if (this.darts.some((d) => d.grounded && Math.abs(d.z - deck.surfaceHeight!) < 20 && Math.hypot(d.pos.x - candidate.x, d.pos.y - candidate.y) < 52)) {
        continue;
      }
      const ownerId: PlayerId = Math.floor(this.rand() * this.players.length);
      const spring: DartProjectile = {
        id: this.nextEntityId++,
        ownerId,
        color: this.players[ownerId].color,
        pos: candidate,
        z: deck.surfaceHeight + 12,
        vz: 110,
        targetZ: deck.surfaceHeight,
        elevationDist: 0,
        vel: { x: 0, y: 0 },
        angle: this.visualRand() * Math.PI * 2,
        precision: false,
        charge: 0,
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
      this.spawnBurstParticles(candidate, '#ffe89a', 7, 110, deck.surfaceHeight + 12);
      this.sounds.onSpringFlop?.(this.soundAt(candidate));
      return spring;
    }
    return null;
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
      this.spawnBurstParticles(candidate, '#ffe89a', 7, 110, 12);
      this.sounds.onSpringFlop?.(this.soundAt(candidate));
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
          if (spawned) this.sounds.onBombSpawn?.(this.soundAt(spawned.pos));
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
        const bombZ = getWaterElevation(this.arena, bomb.pos, this.whirlpoolState);
        let hit = false;
        for (const k of this.kayaks) {
          if (k.driverId === null && k.gunnerId === null) continue;
          if (Math.abs(k.z - bombZ) > 28) continue;
          if (isPointInKayakHull(k, bomb.pos, bomb.radius - 2)) {
            triggeredIds.push(bomb.id);
            hit = true;
            break;
          }
        }
        if (hit) continue;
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
    this.explosions.push({
      pos: { x: bomb.pos.x, y: bomb.pos.y },
      radius: blastRadius,
      timer: 0,
      duration: 0.34,
    });

    this.sounds.onBombExplode?.(this.soundAt(bomb.pos));
    // Water droplets flying everywhere
    this.spawnBurstParticles(bomb.pos, '#8fd8ff', 22, 300);
    this.spawnBurstParticles(bomb.pos, '#ffffff', 14, 200);

    if (this.arena.waterpark) {
      const bombZ = getWaterElevation(this.arena, bomb.pos, this.whirlpoolState);
      this.spawnWaterSplash(bomb.pos, blastRadius + 24, 'mine', bombZ);
      this.sounds.onWaterSplash?.(this.soundAt(bomb.pos), true);
      // Apply explosive rigid-body push + torque to every kayak in blast range, and damage crew!
      const damagedIds = new Set<number>();
      for (const k of this.kayaks) {
        if (Math.abs(k.z - bombZ) > 46) continue;
        const cp = kayakHullClosestPoint(k, bomb.pos);
        const maxKayakDist = blastRadius + WATERPARK.mines.blastRadiusPad + WATERPARK.kayak.hullRadius;
        if (cp.dist > maxKayakDist) continue;
        const falloff =
          cp.dist <= bomb.radius + WATERPARK.kayak.hullRadius + 16
            ? 1
            : Math.max(0.45, 1 - (cp.dist / Math.max(1, maxKayakDist)) * 0.55);
        const dx = cp.point.x - bomb.pos.x;
        const dy = cp.point.y - bomb.pos.y;
        const d = Math.hypot(dx, dy) || 1;
        const nx = dx / d;
        const ny = dy / d;
        applyKayakImpulseAtPoint(
          k,
          cp.point,
          nx * WATERPARK.mines.blastImpulse * falloff,
          ny * WATERPARK.mines.blastImpulse * falloff,
          1.0
        );
        for (const occId of [k.driverId, k.gunnerId]) {
          if (occId === null || damagedIds.has(occId)) continue;
          const occ = this.players[occId];
          if (!occ || occ.hp <= 0) continue;
          damagedIds.add(occId);
          this.damagePlayer(occ, this.config.bombDamage * falloff, 0, 0, 'balloon');
        }
      }
      // Also splash any on-dock cats near the explosion
      for (const p of this.players) {
        if (p.hp <= 0 || damagedIds.has(p.id)) continue;
        const dist = Math.hypot(p.pos.x - bomb.pos.x, p.pos.y - bomb.pos.y);
        if (dist <= blastRadius + p.radius) {
          const falloff = Math.max(0.55, 1 - (dist / Math.max(1, blastRadius + p.radius)) * 0.45);
          this.damagePlayer(p, this.config.bombDamage * falloff, 0, 0, 'balloon');
        }
      }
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
      if (this.arena.waterpark) {
        if (!isOpenLakeSpot(this.arena, candidate, 54)) continue;
        if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 135)) continue;
        if (this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 75)) continue;
        if (this.fishSchool && Math.hypot(this.fishSchool.pos.x - candidate.x, this.fishSchool.pos.y - candidate.y) < 105) {
          continue;
        }
      }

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
      if (treat && !initial) this.sounds.onTreatSpawn?.(this.soundAt(treat.pos));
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
        this.sounds.onFeederDispense?.(this.soundAt(f.bowlPos));
        this.spawnBurstParticles(f.bowlPos, '#ffe66d', 8, 120, 14);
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
          this.particles.push({
            pos: {
              x: f.bowlPos.x + (this.visualRand() - 0.5) * 18,
              y: f.bowlPos.y + (this.visualRand() - 0.5) * 18,
            },
            z: 10 + this.visualRand() * 8,
            vel: {
              x: (this.visualRand() - 0.5) * 62,
              y: (this.visualRand() - 0.5) * 62,
            },
            radius: 2.2 + this.visualRand() * 1.4,
            color: this.visualRand() < 0.55 ? '#ffe082' : '#d69745',
            alpha: 0.9,
            timer: 0,
            duration: 0.28 + this.visualRand() * 0.14,
          });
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

  /** Spawns an elevated Mystery Blind Box on a free elliptical mid-arc canopy perch on Treehouse Park. */
  private trySpawnCanopyBox(): BreakableBoxEntity | null {
    const perches = this.arena.obstacles.filter(
      (o) =>
        o.prop === 'treehouse-corner-nw' ||
        o.prop === 'treehouse-corner-ne' ||
        o.prop === 'treehouse-corner-sw' ||
        o.prop === 'treehouse-corner-se'
    );
    if (perches.length === 0) return null;
    const free = perches.filter((perch) => {
      const cx = perch.x + perch.w * 0.5;
      const cy = perch.y + perch.h * 0.5;
      const z = perch.surfaceHeight ?? 0;
      const hasBox = this.boxes.some(
        (b) => Math.abs((b.z ?? 0) - z) < 24 && Math.hypot(b.pos.x - cx, b.pos.y - cy) < 60
      );
      const hasCat = this.players.some(
        (p) => p.hp > 0 && Math.abs(p.z - z) < 30 && Math.hypot(p.pos.x - cx, p.pos.y - cy) < 55
      );
      return !hasBox && !hasCat;
    });
    if (free.length === 0) return null;
    const perch = free[Math.floor(this.rand() * free.length)];
    const z = perch.surfaceHeight ?? 0;
    const box: BreakableBoxEntity = {
      id: this.nextEntityId++,
      pos: { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 },
      z,
      radius: BOX_RADIUS,
      angle: (this.visualRand() - 0.5) * 0.6,
      spawnAnimTimer: 0.3,
      pulsePhase: this.visualRand() * Math.PI * 2,
    };
    this.boxes.push(box);
    return box;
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
      if (this.arena.waterpark) {
        const allowInner = Boolean(wh && whTargetTier === 3);
        if (!isOpenLakeSpot(this.arena, candidate, 44, true, allowInner)) continue;
        if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 110)) continue;
        if (this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 70)) continue;
        if (
          this.whirlpoolState?.ducks.some(
            (dk) => Math.hypot(dk.pos.x - candidate.x, dk.pos.y - candidate.y) < dk.radius + BOX_RADIUS + 24
          )
        ) {
          continue;
        }
      }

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

    const tier = box.rewardTier ?? 1;
    const zPos =
      box.z !== undefined
        ? box.z + 12
        : this.arena.waterpark
          ? getWaterElevation(this.arena, box.pos, this.whirlpoolState) + 12
          : 12;

    this.sounds.onBoxBreak?.(this.soundAt(box.pos, attacker));
    if (tier === 3) {
      // Jackpot Golden Abyss Blind Box celebration burst!
      this.spawnBurstParticles(box.pos, '#ffe066', 24, 290, zPos + 4);
      this.spawnBurstParticles(box.pos, '#ffffff', 18, 240, zPos + 6);
      this.spawnBurstParticles(box.pos, '#38e8ff', 14, 210, zPos + 2);
      this.sounds.onWaterReady?.(this.soundAt(box.pos, attacker));
    } else if (tier === 2) {
      // Rare Amethyst Mid-Funnel Blind Box burst!
      this.spawnBurstParticles(box.pos, '#c77dff', 18, 250, zPos + 4);
      this.spawnBurstParticles(box.pos, '#67e8f9', 14, 210, zPos + 2);
      this.spawnBurstParticles(box.pos, '#ffd166', 10, 180, zPos + 2);
    } else {
      this.spawnBurstParticles(box.pos, '#d4a373', 14, 210, zPos);
      this.spawnBurstParticles(box.pos, '#ffd166', 10, 180, zPos + 2);
      this.spawnBurstParticles(box.pos, '#c77dff', 8, 160, zPos + 2);
    }

    if (attacker && attacker.hp > 0) this.addSkillMeter(attacker, BREAK_SKILL_GAIN);

    let grantedBuff: CatBuffKind | null = null;
    if (tier >= 2 && attacker && attacker.hp > 0) {
      // Higher-risk Whirlpool Blind Boxes GUARANTEE multiple distinct buffs (+ shared boat Energy & water refill)!
      const pool: CatBuffKind[] = ['zoomies', 'nine-lives', 'healing-pack', 'mega-shot'];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(this.rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const rewardCount = tier === 3 ? 3 : 2;
      for (let i = 0; i < rewardCount; i++) {
        this.grantTomeBuff(attacker.id, pool[i]);
      }
      grantedBuff = pool[0];

      // Bonus shared Energy + instant water refill for diving deep into the whirlpool!
      const bonusEnergy = tier === 3 ? 35 : 20;
      const boat =
        attacker.waterpark && attacker.waterpark.kayakId !== null
          ? this.kayaks.find((k) => k.id === attacker.waterpark!.kayakId)
          : null;
      if (boat) {
        distributeBoatEnergy(boat, this.players, bonusEnergy * 2, bonusEnergy * 2);
        if (tier === 3) {
          boat.gunWater = WATERPARK.gun.capacity;
          boat.gunWaterRefill = 0;
          boat.gunRefillDelay = 0;
        }
      } else {
        attacker.energy = Math.min(attacker.maxEnergy, attacker.energy + bonusEnergy);
      }
    } else {
      grantedBuff = this.tryGrantPropBuff(attacker);
    }

    this.propBreakEvents.push({
      id: this.nextEntityId++,
      kind: 'box',
      pos: { x: box.pos.x, y: box.pos.y },
      z: zPos + 2,
      droppedTome: grantedBuff !== null,
      grantedBuff,
      playerId: attacker?.id,
      timer: 0,
      duration: tier >= 2 ? 0.72 : 0.55,
    });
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
          this.spawnBurstParticles(prop.pos, '#ffe66d', 4, 80, prop.z + 6);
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

    this.sounds.onPropPush?.(this.soundAt(prop.pos, attacker), prop.kind);
    this.spawnBurstParticles(prop.pos, '#fff3b0', 7, 130, prop.z + 8);
  }

  private shatterPushableProp(prop: PushablePropEntity): void {
    const idx = this.pushableProps.findIndex((p) => p.id === prop.id);
    if (idx === -1) return;
    this.pushableProps.splice(idx, 1);

    // Ensure final floor shatter position is clear of any obstacles so a dropped tome is easily reachable
    const safePos = this.findSafeFloorPosNear(prop.pos, TOME_RADIUS + 8);

    this.sounds.onPropBreak?.(this.soundAt(safePos), prop.kind);
    if (prop.kind === 'water-cup') {
      this.spawnBurstParticles(safePos, '#8fd8ff', 18, 240, 6);
      this.spawnBurstParticles(safePos, '#e0f7ff', 12, 190, 8);
    } else if (prop.kind === 'remote') {
      this.spawnBurstParticles(safePos, '#353b45', 14, 220, 6);
      this.spawnBurstParticles(safePos, '#ff5964', 7, 180, 8);
      this.spawnBurstParticles(safePos, '#ffd166', 6, 170, 8);
    } else {
      this.spawnBurstParticles(safePos, '#fff3e2', 14, 220, 6);
      this.spawnBurstParticles(safePos, '#7a4b2a', 10, 180, 8);
    }

    const pusher = prop.lastSwattedBy !== null ? this.players[prop.lastSwattedBy] : undefined;
    if (pusher && pusher.hp > 0) this.addSkillMeter(pusher, BREAK_SKILL_GAIN);
    const grantedBuff = this.tryGrantPropBuff(pusher);

    this.propBreakEvents.push({
      id: this.nextEntityId++,
      kind: prop.kind,
      pos: { x: safePos.x, y: safePos.y },
      z: 6,
      droppedTome: grantedBuff !== null,
      grantedBuff,
      playerId: pusher?.id,
      timer: 0,
      duration: 0.55,
    });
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
    this.sounds.onTomeSpawn?.(this.soundAt(pos));
    this.spawnBurstParticles(pos, '#c77dff', 14, 195, groundZ + 14);
    this.spawnBurstParticles(pos, '#ffd166', 10, 165, groundZ + 14);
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
        let grabbed = false;
        for (const k of this.kayaks) {
          const occId = k.driverId ?? k.gunnerId;
          if (occId === null) continue;
          const occ = this.players[occId];
          if (!occ || occ.hp <= 0) continue;
          if (isPointInKayakHull(k, tome.pos, tome.radius + 8)) {
            const buff = this.rollRandomBuff();
            pickedIds.add(tome.id);
            this.grantTomeBuff(occ.id, buff);
            grabbed = true;
            break;
          }
        }
        if (grabbed) continue;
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

  private spawnBurstParticles(
    origin: Vec2,
    color: string,
    count: number,
    maxSpeed: number,
    z = 0,
    radiusScale = 1
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = this.visualRand() * Math.PI * 2;
      const spd = (0.25 + this.visualRand() * 0.75) * maxSpeed;
      this.particles.push({
        pos: { x: origin.x, y: origin.y },
        z,
        vel: { x: Math.cos(ang) * spd, y: Math.sin(ang) * spd },
        radius: (3 + this.visualRand() * 4) * radiusScale,
        color,
        alpha: 0.9,
        timer: 0,
        duration: 0.22 + this.visualRand() * 0.22,
      });
    }
  }

  private updateVisualEffects(dt: number): void {
    if (this.meleeImpacts.length) {
      this.meleeImpacts = this.meleeImpacts.filter((hit) => this.simTime - hit.time < 0.25);
    }
    for (const w of this.hissWaves) w.timer += dt;
    this.hissWaves = this.hissWaves.filter((w) => w.timer < w.duration);
    for (const w of this.slamWaves) w.timer += dt;
    this.slamWaves = this.slamWaves.filter((w) => w.timer < w.duration);
    for (const w of this.yowlWaves) w.timer += dt;
    this.yowlWaves = this.yowlWaves.filter((w) => w.timer < w.duration);
    for (const pf of this.shadowPoofs) pf.timer += dt;
    this.shadowPoofs = this.shadowPoofs.filter((pf) => pf.timer < pf.duration);

    for (const s of this.slashes) {
      s.timer += dt;
      // Follow attacker slightly during active swing (supports both real players & Shadow Clones)
      if (s.cloneId !== undefined) {
        const cl = this.shadowClones.find((c) => c.id === s.cloneId);
        if (cl) {
          s.pos.x = cl.state.pos.x;
          s.pos.y = cl.state.pos.y;
          s.z = cl.state.z;
        }
      } else {
        const owner = this.players[s.ownerId];
        s.pos.x = owner.pos.x;
        s.pos.y = owner.pos.y;
        s.z = owner.z;
      }
    }
    this.slashes = this.slashes.filter((s) => s.timer < s.duration);

    for (const ex of this.explosions) {
      ex.timer += dt;
    }
    this.explosions = this.explosions.filter((ex) => ex.timer < ex.duration);

    for (const cl of this.clashes) {
      cl.timer += dt;
    }
    this.clashes = this.clashes.filter((cl) => cl.timer < cl.duration);

    for (const ev of this.buffPickupEvents) {
      ev.timer += dt;
    }
    this.buffPickupEvents = this.buffPickupEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.propBreakEvents) {
      ev.timer += dt;
    }
    this.propBreakEvents = this.propBreakEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.shieldBlockEvents) {
      ev.timer += dt;
    }
    this.shieldBlockEvents = this.shieldBlockEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.foodNoticeEvents) {
      ev.timer += dt;
    }
    this.foodNoticeEvents = this.foodNoticeEvents.filter((ev) => ev.timer < ev.duration);

    for (const pt of this.particles) {
      pt.timer += dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 0.92;
      pt.vel.y *= 0.92;
    }
    this.particles = this.particles.filter((pt) => pt.timer < pt.duration);

    for (const sp of this.waterSplashes) {
      sp.timer += dt;
    }
    this.waterSplashes = this.waterSplashes.filter((sp) => sp.timer < sp.duration);
  }

  // ---------------------------------------------------------------------------
  // Water Park: Tandem Kayaks, Rigid-Body Torque, High-Pressure Water Gun & Fish
  // ---------------------------------------------------------------------------

  private spawnWaterSplash(
    pos: Vec2,
    radius: number,
    kind: WaterSplashEvent['kind'],
    z?: number
  ): void {
    const duration =
      kind === 'waterfall'
        ? 0.78
        : kind === 'mine'
          ? 0.65
          : kind === 'ko'
            ? 0.72
            : kind === 'jet-hit'
              ? 0.42
              : 0.36;
    const surfZ = z !== undefined ? z : this.arena.waterpark ? getWaterElevation(this.arena, pos, this.whirlpoolState) : 0;
    this.waterSplashes.push({
      id: this.nextEntityId++,
      pos: { x: pos.x, y: pos.y },
      z: surfZ,
      radius,
      kind,
      timer: 0,
      duration,
    });
  }

  /**
   * Plan A seamless solo takeover: if a kayak has only ONE living occupant and they happen to be
   * in the rear-less Gunner seat (e.g. after their Driver gets KO'd or disembarks), promote them
   * immediately into the Driver/Captain seat so they retain full simultaneous steering & firing!
   */
  private normalizeSoloBoatCaptain(kayak: KayakEntity): void {
    if (kayak.driverId !== null || kayak.gunnerId === null) return;
    const survivor = this.players[kayak.gunnerId];
    if (!survivor || survivor.hp <= 0 || !survivor.waterpark) {
      kayak.gunnerId = null;
      return;
    }
    kayak.driverId = survivor.id;
    kayak.gunnerId = null;
    survivor.waterpark.seat = 'driver';
    survivor.waterpark.seatHopFromOffset = WATERPARK.kayak.gunnerSeatOffset;
    survivor.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
    survivor.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
  }

  private advanceWaterParkKoFall(p: PlayerState, dt: number): void {
    const wp = p.waterpark;
    if (!wp || !wp.fellInWater) return;
    wp.fallTimer += dt;
    const waterZ = this.arena.waterpark ? getWaterElevation(this.arena, p.pos, this.whirlpoolState) : 0;
    if (!wp.fallSplashed) {
      p.pos.x += wp.fallVel.x * dt;
      p.pos.y += wp.fallVel.y * dt;
      p.vz -= 780 * dt;
      p.z += p.vz * dt;
      if (p.z <= waterZ) {
        p.z = waterZ;
        p.vz = 0;
        wp.fallSplashed = true;
        this.spawnWaterSplash(p.pos, 50, 'ko', waterZ);
        this.sounds.onWaterSplash?.(this.soundAt(p.pos, p), true);
        this.spawnBurstParticles(p.pos, '#ffffff', 20, 230, waterZ + 6);
        this.spawnBurstParticles(p.pos, '#5eead4', 18, 195, waterZ + 8);
      }
    } else {
      const damp = Math.exp(-5.5 * dt);
      wp.fallVel.x *= damp;
      wp.fallVel.y *= damp;
      p.pos.x += wp.fallVel.x * dt;
      p.pos.y += wp.fallVel.y * dt;
      p.z = waterZ;
    }
  }

  private boardKayak(p: PlayerState, kayak: KayakEntity): void {
    const wp = p.waterpark;
    if (!wp) return;
    const seat: 'driver' | 'gunner' = kayak.driverId === null ? 'driver' : 'gunner';
    if (seat === 'driver') {
      kayak.driverId = p.id;
    } else {
      kayak.gunnerId = p.id;
    }
    kayak.team = p.team;
    kayak.emptyTimer = 0;
    kayak.returningHome = false;
    kayak.rollVel += (p.id % 2 === 0 ? 1 : -1) * 1.4;

    wp.kayakId = kayak.id;
    wp.seat = seat;
    wp.boardCooldown = 0.28;
    wp.gunHoldTime = 0;
    wp.gunReadyAt = null;
    wp.seatHopTimer = 0;
    wp.disembarkHoldTimer = 0;
    wp.jumpHoldStartedNearDock = false;
    wp.idleGroomTimer = 0;

    const seatPos = kayakSeatWorldPos(kayak, seat);
    p.pos.x = seatPos.x;
    p.pos.y = seatPos.y;
    p.z = kayak.z + WATERPARK.kayak.seatZ;
    p.groundZ = kayak.z + WATERPARK.kayak.seatZ;
    p.vz = 0;
    p.vel.x = kayak.vel.x;
    p.vel.y = kayak.vel.y;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.jumpPhase = 'grounded';
    p.facingAngle = seat === 'driver' ? kayak.angle : normalizeAngle(kayak.angle + kayak.gunRelAngle);

    this.spawnWaterSplash(kayak.pos, 32, 'board', kayak.z);
    this.sounds.onBoatBoard?.(this.soundAt(kayak.pos, p), false);
    this.spawnBurstParticles(seatPos, '#d8fbff', 10, 140, kayak.z + WATERPARK.kayak.seatZ);
  }

  private disembarkKayak(p: PlayerState, kayak: KayakEntity): boolean {
    const wp = p.waterpark;
    if (!wp) return false;
    const dock = getNearestDockForKayak(this.arena, kayak);
    if (!dock) return false;

    if (kayak.driverId === p.id) kayak.driverId = null;
    if (kayak.gunnerId === p.id) {
      kayak.gunnerId = null;
      kayak.gunCharge = 0;
    }
    if (kayak.driverId === null && kayak.gunnerId === null) {
      kayak.team = null;
    } else {
      this.normalizeSoloBoatCaptain(kayak);
    }

    wp.kayakId = null;
    wp.seat = null;
    wp.boardCooldown = 0.3;
    wp.gunHoldTime = 0;
    wp.gunReadyAt = null;
    wp.eatingFish = false;
    wp.aimingGun = false;
    wp.disembarkHoldTimer = 0;
    wp.jumpHoldStartedNearDock = false;
    wp.idleGroomTimer = 0;
    this.stopHealing(p);

    const landPos = getDockDisembarkPos(dock, kayak.pos);
    p.pos.x = landPos.x;
    p.pos.y = landPos.y;
    p.z = dock.surfaceHeight;
    p.groundZ = dock.surfaceHeight;
    p.vz = 0;
    p.vel.x = 0;
    p.vel.y = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.jumpPhase = 'land';
    p.jumpLandTimer = JUMP_LAND_DURATION;

    this.spawnWaterSplash(kayak.pos, 26, 'board', kayak.z);
    this.sounds.onBoatBoard?.(this.soundAt(landPos, p), true);
    this.spawnBurstParticles(landPos, '#f5ebe0', 8, 120, dock.surfaceHeight);
    return true;
  }

  private swapKayakSeats(initiator: PlayerState, kayak: KayakEntity): void {
    const wp = initiator.waterpark;
    if (!wp || kayak.swapCooldown > 0) return;

    // Plan A: Seat swapping is ONLY for 2-player tandem crews! Solo captains have full control without switching.
    if (!isTandemKayak(kayak)) return;

    const prevDriver = this.players[kayak.driverId!];
    const prevGunner = this.players[kayak.gunnerId!];
    kayak.driverId = prevGunner.id;
    kayak.gunnerId = prevDriver.id;
    kayak.swapCooldown = WATERPARK.kayak.swapCooldownTandem;
    kayak.gunCharge = 0;

    if (prevDriver.waterpark) {
      prevDriver.waterpark.seat = 'gunner';
      prevDriver.waterpark.seatHopFromOffset = WATERPARK.kayak.driverSeatOffset;
      prevDriver.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
      prevDriver.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
      prevDriver.waterpark.gunHoldTime = 0;
      prevDriver.waterpark.gunReadyAt = null;
      prevDriver.waterpark.disembarkHoldTimer = 0;
      prevDriver.waterpark.jumpHoldStartedNearDock = false;
      prevDriver.waterpark.idleGroomTimer = 0;
    }
    if (prevGunner.waterpark) {
      prevGunner.waterpark.seat = 'driver';
      prevGunner.waterpark.seatHopFromOffset = WATERPARK.kayak.gunnerSeatOffset;
      prevGunner.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
      prevGunner.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
      prevGunner.waterpark.gunHoldTime = 0;
      prevGunner.waterpark.gunReadyAt = null;
      prevGunner.waterpark.disembarkHoldTimer = 0;
      prevGunner.waterpark.jumpHoldStartedNearDock = false;
      prevGunner.waterpark.idleGroomTimer = 0;
    }
    this.stopHealing(prevDriver);
    this.stopHealing(prevGunner);

    kayak.pitchVel += wp.seat === 'gunner' ? -1.1 : 1.1;
    this.sounds.onBoatSwap?.(this.soundAt(kayak.pos, initiator));
    this.spawnBurstParticles(kayak.pos, '#fff3b0', 10, 150, kayak.z + WATERPARK.kayak.seatZ + 12);
  }

  /** Close-range Paddle Bash (Paw): sweeps a wave around the kayak, shoving nearby rival boats & batting Sea Mines away! */
  private triggerKayakPaddleBash(p: PlayerState, kayak: KayakEntity): void {
    const kCfg = WATERPARK.kayak;
    if (p.meleeCooldownTimer > 0) return;
    p.meleeCooldownTimer = kCfg.paddleBashCooldown;
    kayak.paddleBashTimer = 0.24;
    kayak.rollVel += (this.visualRand() > 0.5 ? 1 : -1) * 2.1;

    const r = kCfg.paddleBashRadius;
    this.spawnWaterSplash(kayak.pos, r * 0.65, 'paddle', kayak.z);
    this.sounds.onPaddleStroke?.(this.soundAt(kayak.pos, p));
    this.spawnBurstParticles(kayak.pos, '#cffafe', 12, 190, kayak.z + 12);

    const statScale = this.getEffectiveStatScale(p);
    // Push & lightly chip close-range rival kayaks!
    for (const other of this.kayaks) {
      if (other.id === kayak.id) continue;
      if (Math.abs(other.z - kayak.z) > 36) continue;
      const cp = kayakHullClosestPoint(other, kayak.pos);
      if (cp.dist > r) continue;
      const occIds = [other.driverId, other.gunnerId].filter((id): id is number => id !== null);
      const enemyCrew = occIds
        .map((id) => this.players[id])
        .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && this.areEnemyIds(p.id, q.id)));
      const hasAllyOnly =
        enemyCrew.length === 0 &&
        occIds.some((id) => this.players[id]?.hp > 0 && !this.areEnemyIds(p.id, id));
      if (hasAllyOnly) continue;

      const dx = cp.point.x - kayak.pos.x;
      const dy = cp.point.y - kayak.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      applyKayakImpulseAtPoint(
        other,
        cp.point,
        nx * kCfg.paddleBashImpulse * statScale,
        ny * kCfg.paddleBashImpulse * statScale,
        0.85
      );
      this.spawnWaterSplash(cp.point, 34, 'jet-hit', other.z);
      for (const foe of enemyCrew) {
        other.lastHitBy = p.id;
        other.lastHitTime = this.simTime;
        this.damagePlayer(foe, kCfg.paddleBashDamage * statScale, 0, 0, 'melee', p, {
          nx, ny, claw: false,
        });
        if (foe.waterpark && foe.hp <= 0) foe.waterpark.killedBy = p.id;
      }
    }

    // Bat nearby floating Sea Mines safely away along the outward wave!
    for (const bomb of this.bombs) {
      const bz = getWaterElevation(this.arena, bomb.pos, this.whirlpoolState);
      if (Math.abs(bz - kayak.z) > 36) continue;
      const dx = bomb.pos.x - kayak.pos.x;
      const dy = bomb.pos.y - kayak.pos.y;
      const d = Math.hypot(dx, dy);
      if (d <= r + 24 && d > 1) {
        const push = 96;
        const cand = { x: bomb.pos.x + (dx / d) * push, y: bomb.pos.y + (dy / d) * push };
        if (isOpenLakeSpot(this.arena, cand, 24)) {
          bomb.pos.x = cand.x;
          bomb.pos.y = cand.y;
          this.spawnBurstParticles(bomb.pos, '#ffffff', 8, 130, bz + 8);
        }
      }
    }
  }

  private fireWaterParkJet(
    shooter: PlayerState,
    kayak: KayakEntity,
    powerShot: boolean,
    quickAimOverride?: Vec2 | null
  ): void {
    const cfg = WATERPARK.gun;
    const pwr = cfg.power;
    const useMega = shooter.megaShotCharges > 0;
    if (!useMega && kayak.gunWater <= 0) {
      shooter.emptySpringFlashTimer = cfg.emptyFlashTime;
      return;
    }
    const usePower = powerShot && (useMega || kayak.gunWater >= pwr.cost);
    if (useMega) {
      shooter.megaShotCharges = Math.max(0, shooter.megaShotCharges - 1);
      shooter.megaShotSpendSlot = shooter.megaShotCharges;
      shooter.megaShotSpendTimer = MEGA_SHOT_SPEND_FLASH_SEC;
    } else {
      const waterCost = usePower ? pwr.cost : 1;
      kayak.gunWater = Math.max(0, kayak.gunWater - waterCost);
      kayak.gunWaterRefill = 0;
      kayak.gunRefillDelay = cfg.refillPause;
    }

    const fromHighGround = Boolean(
      this.arena.waterpark?.waterfallPool && kayak.z >= WATERPARK.waterfall.elevation * 0.55
    );
    const hgRangeMult = fromHighGround ? WATERPARK.waterfall.highGroundRangeMult : 1;
    const hgImpMult = fromHighGround ? WATERPARK.waterfall.highGroundImpulseMult : 1;

    const speed = (usePower ? pwr.speed : cfg.speed) * (useMega ? 1.15 : 1);
    const range = (usePower ? pwr.range : cfg.range) * hgRangeMult * (useMega ? MEGA_SHOT_RANGE_MULT : 1);
    const baseDamage = (usePower ? pwr.damage : cfg.damage) * (useMega ? 1.4 : 1);
    const impulse = (usePower ? pwr.impulse : cfg.impulse) * hgImpMult * (useMega ? MEGA_SHOT_KNOCKBACK_MULT : 1);
    const radius = cfg.radius * (usePower ? pwr.widthMult : 1) * (useMega ? 1.65 : 1);
    const halfArc = getKayakGunHalfArc(kayak);

    kayak.gunRecoil = usePower || useMega ? cfg.powerRecoilTime : cfg.recoilTime;

    const muzzle = kayakGunMuzzleWorldPos(kayak);
    const originZ = kayak.z + WATERPARK.kayak.seatZ + 14;
    let shotAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);

    // For Solo Quick-Tap Shots while cruising, align toward stick/bow and apply crisp auto-assist inside the solo arc!
    const isSoloQuickTap = isSoloKayak(kayak) && !usePower && !(shooter.waterpark?.aimingGun);
    if (isSoloQuickTap && quickAimOverride && Math.hypot(quickAimOverride.x, quickAimOverride.y) > 0.15) {
      const desired = Math.atan2(quickAimOverride.y, quickAimOverride.x);
      const clampedRel = clampGunRelAngle(desired - kayak.angle, halfArc);
      shotAngle = normalizeAngle(kayak.angle + clampedRel);
    }

    // Smart aim assist within the boat's active firing arc (wider for solo quick-tap while moving!)
    let bestDiff = isSoloQuickTap ? (36 * Math.PI) / 180 : cfg.aimAssistAngle;
    let bestEnemyAngle: number | null = null;
    let targetZ = originZ;
    let targetDistForZ = range;
    for (const cand of this.players) {
      if (!this.areEnemies(shooter, cand) || cand.hp <= 0) continue;
      const dx = cand.pos.x - muzzle.x;
      const dy = cand.pos.y - muzzle.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 12 || dist > range * 1.06) continue;
      const ang = Math.atan2(dy, dx);
      if (!isAngleInGunArc(kayak.angle, ang, 0, halfArc)) continue;
      const candZ = cand.z + 10;
      if (waterParkShotBlocked(this.arena, muzzle, cand.pos, originZ, candZ, this.whirlpoolState?.ducks)) continue;
      const diff = Math.abs(normalizeAngle(ang - shotAngle));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestEnemyAngle = ang;
        targetZ = candZ;
        targetDistForZ = dist;
      }
    }
    if (bestEnemyAngle !== null) {
      shotAngle = bestEnemyAngle;
      kayak.gunRelAngle = clampGunRelAngle(shotAngle - kayak.angle, halfArc);
      kayak.gunTargetRelAngle = kayak.gunRelAngle;
    } else if (fromHighGround) {
      // Shooting off the elevated waterfall terrace naturally arcs gently down toward the lower lagoon!
      const endPt = { x: muzzle.x + Math.cos(shotAngle) * range * 0.7, y: muzzle.y + Math.sin(shotAngle) * range * 0.7 };
      const endWaterZ = getWaterElevation(this.arena, endPt, this.whirlpoolState);
      if (endWaterZ < kayak.z - 15) {
        targetZ = endWaterZ + WATERPARK.kayak.seatZ + 12;
        targetDistForZ = range * 0.65;
      }
    }

    const dirX = Math.cos(shotAngle);
    const dirY = Math.sin(shotAngle);

    // Power Hydro Blast pushes own kayak slightly backward (crisp Newton's 3rd law kiting recoil!)
    if (usePower || useMega) {
      applyKayakImpulseAtPoint(kayak, muzzle, -dirX * pwr.recoil, -dirY * pwr.recoil, 0.25);
    }

    const statScale = this.getEffectiveStatScale(shooter);
    this.darts.push({
      id: this.nextEntityId++,
      ownerId: shooter.id,
      color: useMega ? '#ff8552' : usePower ? '#0095ff' : '#38d9ff',
      pos: { x: muzzle.x, y: muzzle.y },
      z: originZ,
      launchZ: kayak.z,
      vz: 0,
      targetZ,
      elevationDist: targetDistForZ,
      vel: { x: dirX * speed, y: dirY * speed },
      angle: shotAngle,
      precision: usePower,
      powerShot: usePower,
      megaShot: useMega || undefined,
      waterParkJet: true,
      kayakImpulse: impulse,
      homingTurnedRad: 0,
      distanceTraveled: 0,
      maxRange: range,
      damage: baseDamage * statScale,
      radius,
      bouncesLeft: 0,
      hasBounced: false,
      sinceBounce: 99,
      stuckTimer: 0,
      grounded: false,
      collectible: false,
      pickupDelay: 0,
      groundAge: 0,
      scatterVel: { x: 0, y: 0 },
      alive: true,
    });

    this.spawnBurstParticles(muzzle, '#d8fbff', usePower || useMega ? 14 : 7, 175, originZ);
    if (useMega) {
      this.spawnBurstParticles(muzzle, '#ffd166', 12, 195, originZ);
      this.spawnBurstParticles(muzzle, '#ff6b35', 8, 175, originZ);
    }
    this.sounds.onDartThrow?.(this.soundAt(muzzle, shooter), usePower || useMega);
  }

  /** Returns the aim guide polyline for a seated Water Park Gunner OR Solo Captain charging/aiming! */
  public waterParkGunGuide(p: PlayerState): {
    origin: Vec2;
    end: Vec2;
    kayakAngle: number;
    gunAngle: number;
    halfArc: number;
    range: number;
    charge: number;
    locked: boolean;
    mega: boolean;
  } | null {
    const wp = p.waterpark;
    if (!this.arena.waterpark || !wp || wp.kayakId === null || p.hp <= 0) {
      return null;
    }
    const kayak = this.kayaks.find((k) => k.id === wp.kayakId);
    if (!kayak) return null;
    const solo = isSoloKayak(kayak);
    const canShowGuide = solo
      ? wp.aimingGun || wp.gunHoldTime > 0.06
      : wp.seat === 'gunner' && (wp.aimingGun || wp.gunHoldTime > 0);
    if (!canShowGuide) return null;

    const mega = p.megaShotCharges > 0;
    const canPower = mega || kayak.gunWater >= WATERPARK.gun.power.cost;
    const charge = canPower ? waterParkGunCharge(p, kayak) : 0;
    const hgMult =
      this.arena.waterpark.waterfallPool && kayak.z >= WATERPARK.waterfall.elevation * 0.55
        ? WATERPARK.waterfall.highGroundRangeMult
        : 1;
    const range =
      (WATERPARK.gun.range + charge * (WATERPARK.gun.power.range - WATERPARK.gun.range)) *
      hgMult *
      (mega ? MEGA_SHOT_RANGE_MULT : 1);
    const origin = kayakGunMuzzleWorldPos(kayak);
    const gunAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);
    const rdx = Math.cos(gunAngle);
    const rdy = Math.sin(gunAngle);
    const wpPool = this.arena.waterpark.waterfallPool;
    const lowShot = Boolean(wpPool && kayak.z < wpPool.elevation * 0.52);
    const ducks = this.whirlpoolState?.ducks;
    let len = range;
    let locked = false;
    const step = 10;
    for (let d = step; d <= range; d += step) {
      const probe = { x: origin.x + rdx * d, y: origin.y + rdy * d };
      const hitDuck = Boolean(
        ducks && ducks.some((dk) => Math.hypot(probe.x - dk.pos.x, probe.y - dk.pos.y) <= dk.radius + 5)
      );
      if (this.collidesWithSolidObstacle(probe, 6) || hitDuck || (lowShot && wpPool && isInWaterfallPool(wpPool, probe, 4))) {
        len = d;
        break;
      }
      let hitSomething = false;
      for (const other of this.kayaks) {
        if (other.id === kayak.id) continue;
        if (other.team !== null && p.team !== null && other.team === p.team) continue;
        if (other.driverId === null && other.gunnerId === null) continue;
        if (isPointInKayakHull(other, probe, 6)) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
      for (const b of this.bombs) {
        if (Math.hypot(probe.x - b.pos.x, probe.y - b.pos.y) <= b.radius + 8) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
      for (const box of this.boxes) {
        if (Math.hypot(probe.x - box.pos.x, probe.y - box.pos.y) <= box.radius + 8) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
    }
    return {
      origin,
      end: { x: origin.x + rdx * len, y: origin.y + rdy * len },
      kayakAngle: kayak.angle,
      gunAngle,
      halfArc: getKayakGunHalfArc(kayak),
      range,
      charge,
      locked,
      mega,
    };
  }

  private updateWaterParkPlayerInBoat(
    p: PlayerState,
    kayak: KayakEntity,
    frame: PlayerControlFrame,
    dt: number
  ): void {
    const wp = p.waterpark!;
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
    p.jumpCooldownTimer = Math.max(0, p.jumpCooldownTimer - dt);
    p.meleeCooldownTimer = Math.max(0, p.meleeCooldownTimer - dt);
    p.hitstunTimer = Math.max(0, p.hitstunTimer - dt);
    p.knockbackLockTimer = Math.max(0, p.knockbackLockTimer - dt);
    p.dartCooldownTimer = Math.max(0, p.dartCooldownTimer - dt);
    p.emptySpringFlashTimer = Math.max(0, p.emptySpringFlashTimer - dt);
    p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.shieldBlockTimer = Math.max(0, p.shieldBlockTimer - dt);
    p.zoomiesTimer = Math.max(0, p.zoomiesTimer - dt);
    p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    this.tickHealPackExpiry(p, dt);
    p.megaShotSpendTimer = Math.max(0, p.megaShotSpendTimer - dt);
    p.eatLickSoundTimer = Math.max(0, p.eatLickSoundTimer - dt);
    p.eatLickParticleTimer = Math.max(0, p.eatLickParticleTimer - dt);
    p.healSoundTimer = Math.max(0, p.healSoundTimer - dt);
    p.healParticleTimer = Math.max(0, p.healParticleTimer - dt);
    p.healNoticeCooldown = Math.max(0, p.healNoticeCooldown - dt);
    p.reviveGraceTimer = Math.max(0, p.reviveGraceTimer - dt);
    p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
    p.reviveSoundTimer = Math.max(0, p.reviveSoundTimer - dt);
    p.reviveParticleTimer = Math.max(0, p.reviveParticleTimer - dt);
    p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
    p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
    p.fullNoticeCooldown = Math.max(0, p.fullNoticeCooldown - dt);
    p.emptyNoticeCooldown = Math.max(0, p.emptyNoticeCooldown - dt);
    p.pawHoldTimer = frame.meleeHeld ? p.pawHoldTimer + dt : 0;
    p.rangedLabel = frame.rangedLabel;
    p.pawLabel = frame.pawLabel;

    // Ensure solo occupant is seamlessly normalized as Captain (Driver seat with full firing!)
    if (isSoloKayak(kayak) && kayak.driverId === null) {
      this.normalizeSoloBoatCaptain(kayak);
    }

    const solo = isSoloKayak(kayak);
    const dirInput = frame.directMoveVector ?? frame.rawMoveVector ?? frame.aimVector;
    const hasDir = Boolean(dirInput && Math.hypot(dirInput.x, dirInput.y) > 0.1);
    const aimDirInput = frame.aimVector ?? dirInput;

    // 1. Directional Hydro-Drift Dash (Driver/Solo: sharp directional dodge; Tandem Gunner: hydro recoil boost!)
    if (frame.dashPressed) {
      if (
        this.config.dashEnabled &&
        p.dashCooldownTimer <= 0 &&
        p.dashTimer <= 0 &&
        this.canAffordDash(p)
      ) {
        const dashZoomies = this.getZoomiesMultiplier(p);
        p.dashTimer = WATERPARK.kayak.dashDuration;
        p.dashCooldownTimer = this.config.dashCooldown;
        if (this.config.dashEnergyCost > 0) {
          p.energy = Math.max(0, p.energy - this.config.dashEnergyCost);
        }
        if (solo || wp.seat === 'driver') {
          let dx = Math.cos(kayak.angle);
          let dy = Math.sin(kayak.angle);
          if (hasDir && dirInput) {
            const len = Math.hypot(dirInput.x, dirInput.y) || 1;
            dx = dirInput.x / len;
            dy = dirInput.y / len;
            // Smoothly snap heading halfway toward dodge direction for crisp water-carving feel!
            const targetAng = Math.atan2(dy, dx);
            kayak.angle = normalizeAngle(kayak.angle + normalizeAngle(targetAng - kayak.angle) * 0.55);
          }
          const surge = WATERPARK.kayak.dashImpulse * dashZoomies;
          // Dampen old orthogonal drift so Dash truly lets you dodge incoming Power Blasts!
          kayak.vel.x = kayak.vel.x * 0.28 + dx * surge;
          kayak.vel.y = kayak.vel.y * 0.28 + dy * surge;
          kayak.dashTimer = WATERPARK.kayak.dashDuration;
          kayak.dashDirSign = 1;
          kayak.pitchVel -= 1.8;
          p.dashDir = { x: dx, y: dy };
          const sternPt = {
            x: kayak.pos.x - dx * (WATERPARK.kayak.spineHalf * 0.7),
            y: kayak.pos.y - dy * (WATERPARK.kayak.spineHalf * 0.7),
          };
          this.spawnWaterSplash(sternPt, 32, 'paddle', kayak.z);
          this.spawnBurstParticles(sternPt, '#dffbff', 12, 185, kayak.z + 8);
          this.sounds.onDash?.(this.soundAt(p.pos, p));
          this.sounds.onPaddleStroke?.(this.soundAt(p.pos, p));
        } else {
          // Tandem Gunner: evasive hydro-jet recoil dash opposite water gun aim!
          const gunAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);
          const gx = Math.cos(gunAngle);
          const gy = Math.sin(gunAngle);
          const surge = WATERPARK.kayak.gunnerDashImpulse * dashZoomies;
          kayak.vel.x -= gx * surge;
          kayak.vel.y -= gy * surge;
          kayak.dashTimer = 0.24;
          kayak.dashDirSign = 0;
          kayak.gunRecoil = WATERPARK.gun.recoilTime;
          p.dashDir = { x: -gx, y: -gy };
          const muzzle = kayakGunMuzzleWorldPos(kayak);
          this.spawnWaterSplash(muzzle, 26, 'jet-hit', kayak.z);
          this.spawnBurstParticles(muzzle, '#99f6ff', 14, 210, kayak.z + WATERPARK.kayak.seatZ + 14);
          this.sounds.onDash?.(this.soundAt(muzzle, p));
        }
      }
    }

    // 2. Dock Disembark (Hold Jump near dock) & Tandem Seat Swap (Tap Jump ONLY when 2 players share the boat!)
    const nearDock = wp.boardCooldown <= 0 ? getNearestDockForKayak(this.arena, kayak) : null;
    if (nearDock) {
      if (frame.jumpPressed) {
        wp.jumpHoldStartedNearDock = true;
        wp.disembarkHoldTimer = 0;
      }
      if (wp.jumpHoldStartedNearDock) {
        if (frame.jumpHeld) {
          wp.disembarkHoldTimer += dt;
          if (wp.disembarkHoldTimer >= WATERPARK.kayak.disembarkHoldSec) {
            wp.disembarkHoldTimer = 0;
            wp.jumpHoldStartedNearDock = false;
            if (this.disembarkKayak(p, kayak)) {
              return;
            }
          }
        } else {
          wp.disembarkHoldTimer = 0;
          wp.jumpHoldStartedNearDock = false;
          if (!solo && kayak.swapCooldown <= 0) {
            this.swapKayakSeats(p, kayak);
          }
        }
      }
    } else {
      if (wp.jumpHoldStartedNearDock) {
        const quickRelease = !frame.jumpHeld && wp.disembarkHoldTimer < 0.25;
        wp.disembarkHoldTimer = 0;
        wp.jumpHoldStartedNearDock = false;
        if (quickRelease && !solo && kayak.swapCooldown <= 0) {
          this.swapKayakSeats(p, kayak);
        }
      } else if (!solo && frame.jumpPressed && kayak.swapCooldown <= 0) {
        this.swapKayakSeats(p, kayak);
      }
    }

    // 3. Linear energy drain while alive (eating fish restores shared boat energy)
    if (wp.fishEatTimer <= 0 && this.config.energyDrainMinutes > 0) {
      const drainPerSec = MAX_ENERGY / (this.config.energyDrainMinutes * 60);
      p.energy = Math.max(0, p.energy - drainPerSec * dt);
    }

    // 4. Plan A Controls:
    //    - SOLO CAPTAIN: 8-way intuitive steering + Spring Water Gun (tap quick-fire / hold glide-aim Power Blast) + Paw Paddle Bash!
    //    - TANDEM DRIVER: 8-way intuitive steering + Paw Paddle Bash!
    //    - TANDEM GUNNER: Full 360° swivel turret + Spring Water Gun!
    let seatIdle = false;
    const halfArc = getKayakGunHalfArc(kayak);

    const shouldSkipBashForFish = (): boolean => {
      if (!this.hasEdibleFishInReach(kayak, p)) return false;
      const bashRad = WATERPARK.kayak.paddleBashRadius;
      for (const other of this.kayaks) {
        if (other.id === kayak.id || Math.abs(other.z - kayak.z) > 30) continue;
        if (kayakHullClosestPoint(kayak, other.pos).dist <= bashRad + WATERPARK.kayak.hullRadius) {
          return false;
        }
      }
      for (const b of this.bombs) {
        const bz = getWaterElevation(this.arena, b.pos);
        if (Math.abs(bz - kayak.z) <= 30 && kayakHullClosestPoint(kayak, b.pos).dist <= bashRad) {
          return false;
        }
      }
      return true;
    };

    if (solo) {
      // Paw tap -> Paddle Bash (push close boats & swat mines away; skipped if pressing to eat nearby fish with no threat)
      if (frame.meleePressed && !shouldSkipBashForFish()) {
        this.triggerKayakPaddleBash(p, kayak);
      }

      // Charging Power Blast via Spring Hold: while charging (>0.08s), stick aims turret while boat glides smoothly!
      const wasHeld = wp.gunHoldTime;
      const canChargePower = p.megaShotCharges > 0 || kayak.gunWater >= WATERPARK.gun.power.cost;
      const isChargingAim = Boolean(frame.dartHeld && wp.gunHoldTime >= 0.08);
      wp.aimingGun = isChargingAim;

      // Drive vector: active whenever NOT in stationary charge-aim (or when AI provides separate aimVector!)
      const hasSeparateAim = Boolean(
        frame.aimVector &&
          frame.directMoveVector &&
          (Math.abs(frame.aimVector.x - frame.directMoveVector.x) > 0.02 ||
            Math.abs(frame.aimVector.y - frame.directMoveVector.y) > 0.02)
      );
      const steerVec = isChargingAim && !hasSeparateAim ? null : dirInput;
      const moveX = steerVec ? steerVec.x : 0;
      const moveY = steerVec ? steerVec.y : 0;
      this.kayakDriverInput.set(kayak.id, { moveX, moveY, aimCharging: isChargingAim && !hasSeparateAim });

      // Update bow turret aim angle smoothly
      const turretInput = isChargingAim ? aimDirInput : hasSeparateAim ? frame.aimVector : dirInput;
      if (turretInput && Math.hypot(turretInput.x, turretInput.y) > 0.12) {
        const desiredWorld = Math.atan2(turretInput.y, turretInput.x);
        kayak.gunTargetRelAngle = clampGunRelAngle(desiredWorld - kayak.angle, halfArc);
      } else if (!isChargingAim) {
        kayak.gunTargetRelAngle = 0;
      }
      const diff = normalizeAngle(kayak.gunTargetRelAngle - kayak.gunRelAngle);
      const maxStep = WATERPARK.gun.slewRate * dt;
      kayak.gunRelAngle = clampGunRelAngle(
        kayak.gunRelAngle + Math.max(-maxStep, Math.min(maxStep, diff)),
        halfArc
      );

      // Fire logic (Tap = Quick Water Jet on the move; Hold >= 0.48s = Power Hydro Blast!)
      if (frame.dartHeld) {
        if (canChargePower) {
          wp.gunHoldTime += dt;
          const charge = waterParkGunCharge(p, kayak);
          kayak.gunCharge = charge;
          if (charge >= 1 && wp.gunReadyAt === null) {
            wp.gunReadyAt = this.simTime;
            this.sounds.onWaterReady?.(this.soundAt(p.pos, p));
          }
        } else {
          wp.gunHoldTime += dt;
          kayak.gunCharge = 0;
        }
      } else if (wasHeld > 0) {
        const isPower =
          canChargePower &&
          wasHeld >= WATERPARK.gun.power.chargeSeconds - 1e-4;
        wp.gunHoldTime = 0;
        wp.gunReadyAt = null;
        kayak.gunCharge = 0;
        this.fireWaterParkJet(p, kayak, isPower, aimDirInput);
      } else if (frame.dartPressed) {
        this.fireWaterParkJet(p, kayak, false, aimDirInput);
      } else {
        kayak.gunCharge = 0;
      }

      seatIdle =
        !hasDir &&
        !frame.dartHeld &&
        !frame.dartPressed &&
        !frame.meleePressed &&
        wp.gunHoldTime <= 0 &&
        kayak.gunRecoil <= 0.05;
    } else if (wp.seat === 'driver') {
      // Tandem Driver: 8-way intuitive steering + Paw Paddle Bash!
      if (frame.meleePressed && !shouldSkipBashForFish()) {
        this.triggerKayakPaddleBash(p, kayak);
      }
      const moveX = hasDir && dirInput ? dirInput.x : 0;
      const moveY = hasDir && dirInput ? dirInput.y : 0;
      this.kayakDriverInput.set(kayak.id, { moveX, moveY, aimCharging: false });
      wp.gunHoldTime = 0;
      wp.gunReadyAt = null;
      wp.aimingGun = false;
      seatIdle = !hasDir && !frame.meleePressed;
    } else if (wp.seat === 'gunner') {
      // Tandem Gunner: Full 360° swivel turret — can aim & cover flanks while Driver kites!
      const pressingDir = Boolean(aimDirInput && Math.hypot(aimDirInput.x, aimDirInput.y) > 0.12);
      wp.aimingGun = Boolean(pressingDir || frame.dartHeld);
      if (pressingDir && aimDirInput) {
        const desiredWorld = Math.atan2(aimDirInput.y, aimDirInput.x);
        kayak.gunTargetRelAngle = clampGunRelAngle(desiredWorld - kayak.angle, halfArc);
      }
      const diff = normalizeAngle(kayak.gunTargetRelAngle - kayak.gunRelAngle);
      const maxStep = WATERPARK.gun.slewRate * dt;
      kayak.gunRelAngle = clampGunRelAngle(
        kayak.gunRelAngle + Math.max(-maxStep, Math.min(maxStep, diff)),
        halfArc
      );

      const wasHeld = wp.gunHoldTime;
      const canChargePower = p.megaShotCharges > 0 || kayak.gunWater >= WATERPARK.gun.power.cost;
      if (frame.dartHeld) {
        if (canChargePower) {
          wp.gunHoldTime += dt;
          const charge = waterParkGunCharge(p, kayak);
          kayak.gunCharge = charge;
          if (charge >= 1 && wp.gunReadyAt === null) {
            wp.gunReadyAt = this.simTime;
            this.sounds.onWaterReady?.(this.soundAt(p.pos, p));
          }
        } else {
          wp.gunHoldTime += dt;
          kayak.gunCharge = 0;
        }
      } else if (wasHeld > 0) {
        const isPower =
          canChargePower &&
          wasHeld >= WATERPARK.gun.power.chargeSeconds - 1e-4;
        wp.gunHoldTime = 0;
        wp.gunReadyAt = null;
        kayak.gunCharge = 0;
        this.fireWaterParkJet(p, kayak, isPower);
      } else if (frame.dartPressed) {
        this.fireWaterParkJet(p, kayak, false);
      } else {
        kayak.gunCharge = 0;
      }

      seatIdle =
        !pressingDir &&
        !frame.dartHeld &&
        !frame.dartPressed &&
        !frame.meleePressed &&
        wp.gunHoldTime <= 0 &&
        kayak.gunRecoil <= 0.05;
    }

    // 5. Manual Healing Pack grooming aboard kayak (Hold Paw away from edible fish, matching all other maps!)
    wp.idleGroomTimer = 0;
    const canManualGroom =
      seatIdle &&
      !wp.eatingFish &&
      wp.fishEatTimer <= 0 &&
      p.dashTimer <= 0 &&
      !frame.dashPressed &&
      !wp.jumpHoldStartedNearDock &&
      wp.seatHopTimer <= 0 &&
      p.hurtFlashTimer <= 0.04;

    if (p.isHealing) {
      if (!canManualGroom || !frame.meleeHeld || p.healPackRemaining <= 0.01) {
        this.stopHealing(p, true);
      }
    } else if (
      canManualGroom &&
      frame.meleeHeld &&
      p.pawHoldTimer >= PAW_GROOM_HOLD_TIME &&
      p.healPackRemaining > 0.01 &&
      !this.hasEdibleFishInReach(kayak, p)
    ) {
      if (p.hp >= p.maxHp - 0.05) {
        p.hp = p.maxHp;
        if (p.healNoticeCooldown <= 0) {
          p.healNoticeCooldown = 1.25;
          this.foodNoticeEvents.push({
            id: this.nextEntityId++,
            playerId: p.id,
            pos: { x: p.pos.x, y: p.pos.y },
            z: p.z,
            text: 'FULL HP!',
            kind: 'finished',
            timer: 0,
            duration: 0.9,
          });
        }
      } else {
        p.isHealing = true;
        p.healTargetId = null;
        p.healPhase = 0;
        p.healGroomSide = p.healGroomSide === 1 ? -1 : 1;
        p.healSoundTimer = 0.06;
        p.healParticleTimer = 0.04;
      }
    }

    if (p.isHealing) {
      const healRate = Math.max(1, this.config.tomeHealRate);
      const healGain = Math.min(healRate * dt, p.healPackRemaining, p.maxHp - p.hp);
      p.hp = Math.min(p.maxHp, p.hp + healGain);
      p.healPackRemaining = Math.max(0, p.healPackRemaining - healGain);
      p.healPhase += dt * 3.2;
      if (p.healSoundTimer <= 0) {
        p.healSoundTimer = 0.28;
        this.sounds.onHealLick?.(this.soundAt(p.pos, p));
      }
      if (p.healParticleTimer <= 0) {
        p.healParticleTimer = 0.2;
        this.spawnBurstParticles(p.pos, '#34d399', 3, 60, p.z + 18);
      }
      if (p.healPackRemaining <= 0.01) {
        p.healPackRemaining = 0;
        p.healPackTimer = 0;
        p.healPackDuration = 0;
        this.stopHealing(p, true);
        this.sounds.onHealFinish?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#34d399', 12, 165, p.z + 18);
        this.spawnBurstParticles(p.pos, '#d1fae5', 8, 125, p.z + 20);
        this.foodNoticeEvents.push({
          id: this.nextEntityId++,
          playerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          text: 'PACK USED!',
          kind: 'finished',
          timer: 0,
          duration: 1.0,
        });
      } else if (p.hp >= p.maxHp - 0.01) {
        p.hp = p.maxHp;
        this.stopHealing(p, true);
        this.sounds.onHealFinish?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#6ee7b7', 10, 155, p.z + 18);
        this.foodNoticeEvents.push({
          id: this.nextEntityId++,
          playerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          text: 'FULL HP!',
          kind: 'finished',
          timer: 0,
          duration: 0.95,
        });
      }
    }
  }

  private pickSafeWhirlpoolLaunchAngle(k: KayakEntity): number {
    const wh = this.arena.waterpark?.whirlpool;
    if (!wh) return k.angle;
    const baseAngle = normalizeAngle(k.vortexCaptureAngle + (this.whirlpoolState?.direction ?? 1) * 0.65);
    const landDist = Math.min(wh.outerRadius + 40, Math.max(wh.midRadius + 95, 470));
    let bestAngle = baseAngle;
    let bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const ang = normalizeAngle(baseAngle + (i / 16) * Math.PI * 2);
      const landPt = {
        x: wh.center.x + Math.cos(ang) * landDist,
        y: wh.center.y + Math.sin(ang) * landDist,
      };
      if (!isOpenLakeSpot(this.arena, landPt, 62)) continue;
      // Prefer angles close to the kayak's swirl tangent and away from ducks
      const alignBonus = Math.cos(normalizeAngle(ang - baseAngle)) * 40;
      const duckClear = this.whirlpoolState
        ? Math.min(...this.whirlpoolState.ducks.map((d) => Math.hypot(landPt.x - d.pos.x, landPt.y - d.pos.y) - d.radius))
        : 200;
      const score = alignBonus + Math.min(180, duckClear);
      if (score > bestScore) {
        bestScore = score;
        bestAngle = ang;
      }
    }
    return bestAngle;
  }

  private driftWhirlpoolItems(dt: number): void {
    const wh = this.arena.waterpark?.whirlpool;
    const whState = this.whirlpoolState;
    if (!wh || !whState || whState.flowStrength < 0.04) return;

    const driftEntity = (pos: Vec2, pad: number, minBandR: number, maxBandR: number, allowInner: boolean) => {
      const dx = pos.x - wh.center.x;
      const dy = pos.y - wh.center.y;
      const r = Math.hypot(dx, dy);
      if (r < wh.eyeRadius + 24 || r > wh.outerRadius + 95) return;
      const rx = dx / r;
      const ry = dy / r;
      const tx = -ry * whState.flowSigned;
      const ty = rx * whState.flowSigned;
      // Gently keep mines & tiered blind boxes orbiting in their signature risk-reward ring!
      let radialCorrection = -4.0 * whState.flowStrength;
      if (r < minBandR) radialCorrection = (minBandR - r) * 0.65;
      else if (r > maxBandR) radialCorrection = -(r - maxBandR) * 0.35;
      const innerBoost = allowInner ? 1.42 : 1.0;
      const spd =
        WATERPARK.whirlpool.itemDriftSpeed *
        innerBoost *
        (0.45 + 0.55 * (1 - Math.max(0, r - wh.midRadius) / 420));
      const cand = {
        x: pos.x + (tx * spd + rx * radialCorrection) * dt,
        y: pos.y + (ty * spd + ry * radialCorrection) * dt,
      };
      const blockedByDuck = whState.ducks.some(
        (dk) => Math.hypot(cand.x - dk.pos.x, cand.y - dk.pos.y) < dk.radius + pad + 8
      );
      if (!blockedByDuck && isOpenLakeSpot(this.arena, cand, pad, true, allowInner)) {
        pos.x = cand.x;
        pos.y = cand.y;
      }
    };

    for (const bomb of this.bombs) {
      driftEntity(bomb.pos, 26, wh.innerRadius + 28, wh.outerRadius + 40, false);
    }
    for (const box of this.boxes) {
      const tier = box.rewardTier ?? 1;
      if (tier === 3) {
        // Tier 3 Jackpot Blind Boxes dance right along the thrilling steep inner vortex lip!
        driftEntity(box.pos, 22, wh.eyeRadius + 38, wh.innerRadius - 12, true);
      } else if (tier === 2) {
        // Tier 2 Rare Blind Boxes orbit along the swirling mid-funnel!
        driftEntity(box.pos, 24, wh.innerRadius + 22, wh.midRadius + 24, false);
      } else {
        driftEntity(box.pos, 24, wh.midRadius + 35, wh.outerRadius + 45, false);
      }
      // If a box gets pulled even closer to the danger zone, upgrade its tier dynamically!
      const liveTier = getWhirlpoolRewardTier(this.arena, box.pos);
      if (liveTier > tier) {
        box.rewardTier = liveTier;
        box.radius = liveTier === 3 ? BOX_RADIUS + 5 : BOX_RADIUS + 2;
      }
    }
  }

  /**
   * True when an active Fish School or Surface Fish is within Paw-hold eating reach of `kayak`/`p`
   * AND at least one living crew member aboard the boat has Energy room to eat.
   */
  private hasEdibleFishInReach(kayak: KayakEntity, p: PlayerState): boolean {
    const driver = kayak.driverId !== null ? this.players[kayak.driverId] : null;
    const gunner = kayak.gunnerId !== null ? this.players[kayak.gunnerId] : null;
    const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
    const totalRoom = crew.reduce((sum, c) => sum + Math.max(0, c.maxEnergy - c.energy), 0);
    if (totalRoom < 0.1) return false;

    const inReach = (srcPos: Vec2, baseReach: number): boolean => {
      const srcZ = getWaterElevation(this.arena, srcPos, this.whirlpoolState);
      if (Math.abs(kayak.z - srcZ) > 34) return false;
      const reach = baseReach + WATERPARK.fish.pawExtraReach;
      return (
        kayakHullClosestPoint(kayak, srcPos).dist <= reach ||
        Math.hypot(p.pos.x - srcPos.x, p.pos.y - srcPos.y) <= reach
      );
    };

    const school = this.fishSchool;
    if (
      school &&
      school.phase === 'active' &&
      school.amount > 0.01 &&
      inReach(school.pos, WATERPARK.fish.schoolEatReach)
    ) {
      return true;
    }
    return this.waterFish.some(
      (fish) => fish.amount > 0.01 && inReach(fish.pos, WATERPARK.fish.surfaceEatReach)
    );
  }

  private updateWaterParkKayaks(dt: number): void {
    const wpCfg = this.arena.waterpark;
    if (!wpCfg) return;
    const pool = wpCfg.waterfallPool;
    const whCfg = wpCfg.whirlpool;
    const whState = this.whirlpoolState;

    if (whCfg && whState) {
      const { warningStarted, reversed } = stepWhirlpoolState(this.arena, whState, dt);
      if (warningStarted) {
        this.sounds.onWaterReady?.(this.soundAt(whCfg.center));
      }
      if (reversed) {
        const cz = getWaterElevation(this.arena, whCfg.center, whState);
        this.spawnWaterSplash(whCfg.center, whCfg.innerRadius * 0.85, 'waterfall', cz);
        this.sounds.onWaterSplash?.(this.soundAt(whCfg.center), false);
      }
      this.driftWhirlpoolItems(dt);
    }

    for (const k of this.kayaks) {
      k.swapCooldown = Math.max(0, k.swapCooldown - dt);
      k.gunRecoil = Math.max(0, k.gunRecoil - dt);
      k.hitFlash = Math.max(0, k.hitFlash - dt);
      k.paddleSoundCooldown = Math.max(0, k.paddleSoundCooldown - dt);
      k.dashTimer = Math.max(0, k.dashTimer - dt);
      k.plungeBoostTimer = Math.max(0, k.plungeBoostTimer - dt);
      k.paddleBashTimer = Math.max(0, k.paddleBashTimer - dt);
      k.vortexImmunityTimer = Math.max(0, k.vortexImmunityTimer - dt);
      if (k.dashTimer <= 0) k.dashDirSign = 0;

      // Validate live occupants & keep Plan A solo captain normalized
      if (k.driverId !== null) {
        const d = this.players[k.driverId];
        if (!d || d.hp <= 0 || d.waterpark?.kayakId !== k.id) k.driverId = null;
      }
      if (k.gunnerId !== null) {
        const g = this.players[k.gunnerId];
        if (!g || g.hp <= 0 || g.waterpark?.kayakId !== k.id) {
          k.gunnerId = null;
          k.gunCharge = 0;
        }
      }
      if (k.driverId === null && k.gunnerId !== null) {
        this.normalizeSoloBoatCaptain(k);
      }

      const driver = k.driverId !== null ? this.players[k.driverId] : null;
      const gunner = k.gunnerId !== null ? this.players[k.gunnerId] : null;
      k.team = driver?.team ?? gunner?.team ?? null;

      // Active Whirlpool Eye Capture Swirl -> Crystal Geyser Eruption!
      if (whCfg && whState && k.vortexCaptureTimer > 0) {
        k.vortexCaptureTimer = Math.max(0, k.vortexCaptureTimer - dt);
        const capDur = WATERPARK.whirlpool.captureDuration;
        const progress = 1 - k.vortexCaptureTimer / Math.max(0.01, capDur);
        const spinDir = whState.direction;
        k.vortexCaptureAngle = normalizeAngle(k.vortexCaptureAngle + spinDir * (5.2 + progress * 4.5) * dt);
        const spiralR = Math.max(8, whCfg.eyeRadius * 0.72 * (1 - progress * 0.86));
        k.pos.x = whCfg.center.x + Math.cos(k.vortexCaptureAngle) * spiralR;
        k.pos.y = whCfg.center.y + Math.sin(k.vortexCaptureAngle) * spiralR;
        k.angle = normalizeAngle(k.vortexCaptureAngle + spinDir * Math.PI * 0.5);
        k.vel.x = 0;
        k.vel.y = 0;
        k.angVel = spinDir * 4.8;
        k.z = -whCfg.funnelDepth * (0.72 + progress * 0.36);
        k.pitch = 0.42;
        k.roll = spinDir * 0.36;
        k.paddleMode = 'idle';
        k.leftBladeDip = 0;
        k.rightBladeDip = 0;
        if (this.visualRand() < dt * 20) {
          this.spawnBurstParticles(k.pos, '#e0fbff', 3, 140, k.z + 10);
        }

        if (k.vortexCaptureTimer <= 0) {
          // GEYSER ERUPTION! Launch kayak skyward on a crystal water column!
          whState.geyserTimer = WATERPARK.whirlpool.geyserDuration;
          whState.geyserDuration = WATERPARK.whirlpool.geyserDuration;
          k.vortexLaunchAngle = this.pickSafeWhirlpoolLaunchAngle(k);

          const recentAttacker =
            k.lastHitBy !== undefined && this.simTime - (k.lastHitTime ?? -99) <= 5.5
              ? this.players[k.lastHitBy]
              : undefined;
          const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
          for (const member of crew) {
            const attacker =
              recentAttacker && this.areEnemies(recentAttacker, member) ? recentAttacker : undefined;
            this.damagePlayer(member, WATERPARK.whirlpool.geyserDamage, 0, 0, 'spring', attacker);
            if (member.waterpark && member.hp <= 0 && attacker) {
              member.waterpark.killedBy = attacker.id;
            }
          }

          k.plungeTimer = 1.8;
          k.z = -whCfg.funnelDepth * 0.35;
          k.vz = WATERPARK.whirlpool.geyserVz;
          k.vel.x = Math.cos(k.vortexLaunchAngle) * WATERPARK.whirlpool.geyserLaunchSpeed;
          k.vel.y = Math.sin(k.vortexLaunchAngle) * WATERPARK.whirlpool.geyserLaunchSpeed;
          k.angle = k.vortexLaunchAngle;
          k.angVel = 0;
          k.pitchVel = -3.8;
          k.vortexImmunityTimer = WATERPARK.whirlpool.geyserImmunitySec;

          this.spawnWaterSplash(whCfg.center, 118, 'geyser', -whCfg.funnelDepth * 0.4);
          this.sounds.onWaterSplash?.(this.soundAt(whCfg.center), true);
          this.spawnBurstParticles(whCfg.center, '#ffffff', 36, 360, 12);
          this.spawnBurstParticles(whCfg.center, '#67e8f9', 30, 310, 18);
          this.spawnBurstParticles(whCfg.center, '#bae6fd', 22, 260, 26);
        }
        continue;
      }

      // Sample water current (Whirlpool orbital vortex OR Waterfall ramps/rapids)
      const cur = sampleWaterCurrent(this.arena, k.pos, k.z, whState);
      k.inRapid = cur.inRapid;
      k.onRamp = cur.onRamp;

      // Movement- & rapid-coupled hydro intake pump (discourages park-and-spam, rewards cruising & rapids!)
      const preSpd = Math.hypot(k.vel.x, k.vel.y);
      if (k.gunRefillDelay > 0) {
        k.gunRefillDelay = Math.max(0, k.gunRefillDelay - dt);
      } else if (k.gunWater < WATERPARK.gun.capacity) {
        const moveFrac = Math.min(1, preSpd / 190);
        const refillRate = k.inRapid
          ? WATERPARK.gun.refillRateRapid
          : WATERPARK.gun.refillRateIdle +
            moveFrac * (WATERPARK.gun.refillRateMoving - WATERPARK.gun.refillRateIdle);
        k.gunWaterRefill += refillRate * dt;
        while (k.gunWaterRefill >= 1 && k.gunWater < WATERPARK.gun.capacity) {
          k.gunWater++;
          k.gunWaterRefill -= 1;
        }
        if (k.gunWater >= WATERPARK.gun.capacity) {
          k.gunWaterRefill = 0;
        }
      } else {
        k.gunWaterRefill = 0;
      }

      k.prevLeftDip = k.leftBladeDip;
      k.prevRightDip = k.rightBladeDip;

      const fx = Math.cos(k.angle);
      const fy = Math.sin(k.angle);
      const rx = -fy;
      const ry = fx;

      if (driver) {
        k.emptyTimer = 0;
        k.returningHome = false;
        const input = this.kayakDriverInput.get(k.id) ?? { moveX: 0, moveY: 0, aimCharging: false };
        const statScale = this.getEffectiveStatScale(driver);
        const moveMag = Math.min(1, Math.hypot(input.moveX, input.moveY));

        if (moveMag > 0.08 && k.plungeTimer <= 0) {
          // Gradual paddle-stroke thrust buildup from 0 -> 1 so boats accelerate smoothly from stillness!
          k.paddleSpool = Math.min(1, k.paddleSpool + WATERPARK.kayak.spoolUpRate * dt);
          const spoolCurve = 0.22 + 0.78 * (k.paddleSpool * k.paddleSpool * (3 - 2 * k.paddleSpool));

          const desiredAngle = Math.atan2(input.moveY, input.moveX);
          const angErr = normalizeAngle(desiredAngle - k.angle);

          // Smooth weighted heading steering with true rotational inertia
          const desiredAngVel = Math.max(
            -WATERPARK.kayak.maxAngVel,
            Math.min(WATERPARK.kayak.maxAngVel, angErr * WATERPARK.kayak.turnKp * Math.max(0.75, statScale))
          );
          k.angVel += (desiredAngVel - k.angVel) * Math.min(1, WATERPARK.kayak.turnKd * 3.6 * dt);

          // Gradual bow propulsion + subtle drift-carve assist scaled by spoolCurve
          const align = Math.max(0.22, Math.cos(angErr));
          const fwdAccel = WATERPARK.kayak.fwdAccel * statScale * moveMag * align * spoolCurve;
          const nx = input.moveX / (Math.hypot(input.moveX, input.moveY) || 1);
          const ny = input.moveY / (Math.hypot(input.moveX, input.moveY) || 1);
          const carveAssist = WATERPARK.kayak.driftAssistAccel * statScale * moveMag * spoolCurve;
          k.vel.x += (fx * fwdAccel + nx * carveAssist) * dt;
          k.vel.y += (fy * fwdAccel + ny * carveAssist) * dt;

          // Realistic paddling visual mode driven by turn error & forward push
          if (k.dashTimer > 0 && k.dashDirSign !== 0) {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * 16.5 * Math.max(0.75, statScale);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          } else if (angErr < -0.45) {
            k.paddleMode = 'turn-left';
            k.paddlePhase += dt * (8.5 + moveMag * 3.0) * Math.max(0.65, statScale);
            k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 6);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
          } else if (angErr > 0.45) {
            k.paddleMode = 'turn-right';
            k.paddlePhase += dt * (8.5 + moveMag * 3.0) * Math.max(0.65, statScale);
            k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 6);
            k.leftBladeDip = Math.max(0, Math.sin(k.paddlePhase));
          } else {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * (7.5 + moveMag * 3.4) * Math.max(0.65, statScale);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          }
        } else {
          k.paddleSpool = Math.max(0, k.paddleSpool - WATERPARK.kayak.spoolDownRate * dt);
          if (k.dashTimer > 0 && k.dashDirSign !== 0) {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * 16.5;
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          } else {
            k.paddleMode = 'idle';
            k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 5);
            k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 5);
          }
        }

        // Sustained Dash propulsion along current dash heading
        if (k.dashTimer > 0 && k.dashDirSign !== 0 && k.plungeTimer <= 0) {
          const dashThrust = WATERPARK.kayak.dashAccel * this.getZoomiesMultiplier(driver);
          k.vel.x += driver.dashDir.x * dashThrust * dt;
          k.vel.y += driver.dashDir.y * dashThrust * dt;
        }

        // Emit crisp side-specific water splashes when a blade pulls deep into the water!
        const seatPt = kayakSeatWorldPos(k, 'driver');
        const checkBladeSplash = (dip: number, prevDip: number, sideSign: -1 | 1) => {
          if (prevDip < 0.62 && dip >= 0.62 && k.plungeTimer <= 0) {
            const bladePt = {
              x: seatPt.x + rx * sideSign * 30,
              y: seatPt.y + ry * sideSign * 30,
            };
            this.spawnWaterSplash(bladePt, 18, 'paddle', k.z);
            this.spawnBurstParticles(bladePt, '#dffbff', 5, 85, k.z + 3);
            if (k.paddleSoundCooldown <= 0) {
              k.paddleSoundCooldown = 0.28;
              this.sounds.onPaddleStroke?.(this.soundAt(bladePt, driver));
            }
            k.rollVel += sideSign * 0.42;
          }
        };
        checkBladeSplash(k.leftBladeDip, k.prevLeftDip, -1);
        checkBladeSplash(k.rightBladeDip, k.prevRightDip, 1);
      } else {
        k.paddleSpool = Math.max(0, k.paddleSpool - WATERPARK.kayak.spoolDownRate * dt);
        k.paddleMode = 'idle';
        k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 5);
        k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 5);

        // Unmanned kayak: auto-drift back to home dock after timeout to prevent softlocks!
        if (!gunner) {
          k.gunCharge = 0;
          const dxHome = k.homePos.x - k.pos.x;
          const dyHome = k.homePos.y - k.pos.y;
          const distHome = Math.hypot(dxHome, dyHome);
          if (distHome > 26) {
            const homeDock = wpCfg.docks[k.homeSide];
            const waitingOnDock = this.players.some(
              (p) =>
                p.hp > 0 &&
                p.waterpark?.kayakId === null &&
                isOnDock(homeDock, p.pos, 32)
            );
            const hasHomeBoatReady = this.kayaks.some(
              (other) =>
                other.id !== k.id &&
                other.driverId === null &&
                other.gunnerId === null &&
                Math.hypot(other.pos.x - homeDock.waterEdgeX, other.pos.y - (homeDock.y + homeDock.h * 0.5)) < 260
            );
            const delay =
              waitingOnDock && !hasHomeBoatReady
                ? WATERPARK.kayak.emptyReturnUrgentDelay
                : WATERPARK.kayak.emptyReturnDelay;
            k.emptyTimer += dt;
            if (k.emptyTimer >= delay) {
              k.returningHome = true;
              // If stranded on upper waterfall terrace, head straight south off the waterfall first!
              const onHighPool = Boolean(pool && k.z >= pool.elevation * 0.55);
              const goalX = onHighPool ? k.pos.x : k.homePos.x;
              const goalY = onHighPool && pool ? pool.dropEdgeY + 120 : k.homePos.y;
              const gx = goalX - k.pos.x;
              const gy = goalY - k.pos.y;
              const gd = Math.hypot(gx, gy) || 1;
              const desiredAngle = Math.atan2(gy, gx);
              const err = normalizeAngle(desiredAngle - k.angle);
              k.angVel += Math.max(-1, Math.min(1, err * 1.8)) * 5.2 * dt;
              const pull = Math.min(1, distHome / 80);
              k.vel.x += (gx / gd) * WATERPARK.kayak.emptyReturnSpeed * 2.1 * pull * dt;
              k.vel.y += (gy / gd) * WATERPARK.kayak.emptyReturnSpeed * 2.1 * pull * dt;
            }
          } else {
            k.emptyTimer = 0;
            k.returningHome = false;
            const angErr = normalizeAngle(k.homeAngle - k.angle);
            k.angVel += Math.max(-1, Math.min(1, angErr * 2.0)) * 3.2 * dt;
            k.pos.x += dxHome * Math.min(1, dt * 2.2);
            k.pos.y += dyHome * Math.min(1, dt * 2.2);
          }
        }
      }

      const mooredAtHome =
        !driver &&
        !gunner &&
        !k.returningHome &&
        Math.hypot(k.homePos.x - k.pos.x, k.homePos.y - k.pos.y) <= 68;

      // Apply water currents (skip moored dock kayaks so waiting boats are never swept away before boarding!)
      if (k.plungeTimer <= 0 && !mooredAtHome && (cur.ax !== 0 || cur.ay !== 0)) {
        const curScale = k.returningHome ? 0.25 : 1.0;
        k.vel.x += cur.ax * curScale * dt;
        k.vel.y += cur.ay * curScale * dt;
      }
      if (mooredAtHome && k.hitFlash <= 0) {
        // Gentle mooring rope damping keeps unoccupied docked kayaks steady at their home slip
        k.vel.x *= Math.exp(-5.0 * dt);
        k.vel.y *= Math.exp(-5.0 * dt);
        k.pos.x += (k.homePos.x - k.pos.x) * Math.min(1, dt * 3.5);
        k.pos.y += (k.homePos.y - k.pos.y) * Math.min(1, dt * 3.5);
      }

      // Anisotropic keel drag (reduced in mid-air plunge, waterfall surfing boost, & express rapid hydroplaning!)
      const dragScale =
        k.plungeTimer > 0
          ? 0.25
          : k.plungeBoostTimer > 0
            ? 0.72
            : cur.inRapid && !cur.onRamp
              ? 0.74
              : 1.0;
      const vFwd = k.vel.x * fx + k.vel.y * fy;
      const vLat = k.vel.x * rx + k.vel.y * ry;
      const nextFwd = vFwd * Math.exp(-WATERPARK.kayak.fwdDrag * dragScale * dt);
      const nextLat = vLat * Math.exp(-WATERPARK.kayak.latDrag * dragScale * dt);
      k.vel.x = fx * nextFwd + rx * nextLat;
      k.vel.y = fy * nextFwd + ry * nextLat;

      const spd = Math.hypot(k.vel.x, k.vel.y);
      const boostBonus = k.plungeBoostTimer > 0 ? WATERPARK.waterfall.boostSpeedBonus : 0;
      const baseCap = WATERPARK.kayak.maxSpeed + cur.speedBonus + boostBonus;
      const speedCap = k.dashTimer > 0 ? Math.max(WATERPARK.kayak.dashMaxSpeed, baseCap + 100) : baseCap;
      if (spd > speedCap) {
        k.vel.x *= speedCap / spd;
        k.vel.y *= speedCap / spd;
      }

      k.angVel = Math.max(
        -WATERPARK.kayak.maxAngVel,
        Math.min(WATERPARK.kayak.maxAngVel, k.angVel * Math.exp(-WATERPARK.kayak.angDrag * dt))
      );

      k.pos.x += k.vel.x * dt;
      k.pos.y += k.vel.y * dt;
      k.angle = normalizeAngle(k.angle + k.angVel * dt);
      k.wakePhase += dt * (1.8 + spd * 0.032);

      // Waterfall Plunge OR Whirlpool Crystal Geyser Airborne Arc & Splashdown!
      if (k.plungeTimer > 0) {
        k.plungeTimer = Math.max(0, k.plungeTimer - dt);
        const grav = whCfg ? WATERPARK.whirlpool.geyserGravity : WATERPARK.waterfall.plungeGravity;
        k.vz -= grav * dt;
        k.z += k.vz * dt;
        const landSurfZ = getWaterElevation(this.arena, k.pos, whState);
        const landed = whCfg ? k.vz < 0 && k.z <= landSurfZ : k.z <= 0;
        if (landed) {
          k.z = whCfg ? landSurfZ : 0;
          k.vz = 0;
          k.plungeTimer = 0;
          k.plungeBoostTimer = whCfg
            ? WATERPARK.whirlpool.geyserBoostDuration
            : WATERPARK.waterfall.boostDuration;
          // Instant full pressurized water tank refill on dramatic splashdown!
          k.gunWater = WATERPARK.gun.capacity;
          k.gunWaterRefill = 0;
          k.gunRefillDelay = 0;
          if (!whCfg) {
            // Waterfall: crisp southward surfing launch out of the splash basin!
            k.vel.y = Math.max(k.vel.y, WATERPARK.waterfall.plungeLaunchSpeed + 105);
          }
          k.pitchVel = -3.4;
          const waveR = whCfg ? WATERPARK.whirlpool.geyserSplashRadius : WATERPARK.waterfall.splashWaveRadius;
          const waveImp = whCfg ? WATERPARK.whirlpool.geyserSplashImpulse : WATERPARK.waterfall.splashWaveImpulse;
          this.spawnWaterSplash(k.pos, 96, whCfg ? 'geyser' : 'waterfall', k.z);
          this.sounds.onWaterSplash?.(this.soundAt(k.pos), true);
          this.spawnBurstParticles(k.pos, '#ffffff', 30, 310, k.z + 14);
          this.spawnBurstParticles(k.pos, '#67e8f9', 26, 260, k.z + 12);

          // Radial splashdown wave pushes nearby rival boats outward!
          for (const other of this.kayaks) {
            if (other.id === k.id || Math.abs(other.z - k.z) > 36) continue;
            if (k.team !== null && other.team === k.team) continue;
            const cp = kayakHullClosestPoint(other, k.pos);
            if (cp.dist > waveR) continue;
            const dx = cp.point.x - k.pos.x;
            const dy = cp.point.y - k.pos.y;
            const d = Math.hypot(dx, dy) || 1;
            const falloff = 0.5 + 0.5 * (1 - cp.dist / waveR);
            applyKayakImpulseAtPoint(
              other,
              cp.point,
              (dx / d) * waveImp * falloff,
              (dy / d) * waveImp * falloff,
              0.6
            );
          }
        }
      } else {
        const surfZ = getWaterElevation(this.arena, k.pos, whState);
        // Trigger WHIRLPOOL EYE CAPTURE when a boat slips into the central vortex core during active flow!
        if (
          whCfg &&
          whState &&
          k.vortexImmunityTimer <= 0 &&
          whState.flowStrength > 0.22 &&
          Math.hypot(k.pos.x - whCfg.center.x, k.pos.y - whCfg.center.y) < whCfg.eyeRadius
        ) {
          k.vortexCaptureTimer = WATERPARK.whirlpool.captureDuration;
          k.vortexCaptureAngle = Math.atan2(k.pos.y - whCfg.center.y, k.pos.x - whCfg.center.x);
          k.vortexLaunchAngle = this.pickSafeWhirlpoolLaunchAngle(k);
          k.dashTimer = 0;
          this.spawnWaterSplash(k.pos, 58, 'geyser', surfZ);
          this.sounds.onWaterSplash?.(this.soundAt(k.pos), false);
          this.spawnBurstParticles(k.pos, '#a5f3fc', 18, 220, surfZ + 8);
        } else if (
          pool &&
          k.z >= pool.elevation * 0.58 &&
          k.pos.y > pool.dropEdgeY - 4 &&
          k.pos.x >= pool.x - 12 &&
          k.pos.x <= pool.x + pool.w + 12
        ) {
          // Trigger ONE-WAY WATERFALL PLUNGE when an upper-pool kayak sails south over the waterfall lip!
          k.plungeTimer = 1.45;
          k.vz = WATERPARK.waterfall.plungeHopVz;
          k.vel.y = Math.max(k.vel.y + 95, WATERPARK.waterfall.plungeLaunchSpeed);
          k.pitchVel = 3.6;
          this.spawnWaterSplash({ x: k.pos.x, y: pool.dropEdgeY }, 46, 'waterfall', pool.elevation);
          this.spawnBurstParticles({ x: k.pos.x, y: pool.dropEdgeY }, '#e0fbff', 16, 210, pool.elevation + 6);
          this.sounds.onWaterSplash?.(this.soundAt(k.pos), false);
        } else {
          // Smoothly track sunken whirlpool funnel OR waterfall ramp/terrace water elevation!
          k.z += (surfZ - k.z) * Math.min(1, dt * 16);
          if (Math.abs(surfZ - k.z) < 0.25) k.z = surfZ;
          k.vz = 0;
        }
      }

      // Visual spring-damper hull roll & pitch (waves, turning bank, whirlpool funnel slope banking, & waterfall plunge!)
      let targetRoll = Math.max(-0.22, Math.min(0.22, -k.angVel * 0.055));
      let targetPitch = 0;
      if (k.plungeTimer > 0) {
        targetPitch = Math.max(-0.42, Math.min(0.56, -k.vz * 0.0011));
      } else if (whCfg) {
        const surf = evaluateWhirlpoolSurface(whCfg, k.pos, whState);
        // Project funnel surface slope onto kayak axes so hulls bank gracefully into the sunken vortex bowl!
        const slopePitch = -(surf.dzdx * fx + surf.dzdy * fy) * 1.18;
        const slopeRoll = -(surf.dzdx * rx + surf.dzdy * ry) * 1.25;
        targetPitch = Math.max(-0.44, Math.min(0.44, slopePitch));
        targetRoll = Math.max(-0.45, Math.min(0.45, targetRoll + slopeRoll));
      } else if (cur.onRamp && cur.rampSide) {
        const uphillDot = fx * (cur.rampSide === 'left' ? 1 : -1);
        targetPitch = -uphillDot * 0.36;
      }
      k.rollVel += ((targetRoll - k.roll) * 28 - k.rollVel * 5.2) * dt;
      k.roll = Math.max(-0.52, Math.min(0.52, k.roll + k.rollVel * dt));
      k.pitchVel += ((targetPitch - k.pitch) * 24 - k.pitchVel * 5.0) * dt;
      k.pitch = Math.max(-0.48, Math.min(0.58, k.pitch + k.pitchVel * dt));
    }

    // Resolve hull collisions against breakwaters, buoys, docks, ramp curbs, one-way waterfall cliff & orbiting ducks!
    for (const k of this.kayaks) {
      if (k.vortexCaptureTimer > 0) continue;
      resolveKayakEnvironmentCollisions(this.arena, k, (pos, spd) => {
        this.sounds.onKayakBump?.(this.soundAt(pos), spd);
      });
    }
    if (whState && whState.ducks.length > 0) {
      resolveKayakDuckCollisions(this.kayaks, whState.ducks, (pos, spd) => {
        this.sounds.onKayakBump?.(this.soundAt(pos), spd);
      });
    }
    resolveKayakKayakCollisions(this.kayaks, (pos, spd) => {
      this.sounds.onKayakBump?.(this.soundAt(pos), spd);
    });

    // Sync seated cats' world coordinates, elevation Z, velocity & facing to their kayak cockpits,
    // and let kayak hulls smash floating supply crates on matching elevation!
    for (const k of this.kayaks) {
      const crewPairs: [PlayerId | null, 'driver' | 'gunner'][] = [
        [k.driverId, 'driver'],
        [k.gunnerId, 'gunner'],
      ];
      for (const [pid, seat] of crewPairs) {
        if (pid === null) continue;
        const p = this.players[pid];
        if (!p || p.hp <= 0 || !p.waterpark) continue;
        const wp = p.waterpark;
        const targetOffset =
          seat === 'driver'
            ? WATERPARK.kayak.driverSeatOffset
            : WATERPARK.kayak.gunnerSeatOffset;
        let offset = targetOffset;
        let hopLift = 0;
        if (wp.seatHopTimer > 0 && wp.seatHopDuration > 0) {
          const u = 1 - Math.max(0, Math.min(1, wp.seatHopTimer / wp.seatHopDuration));
          offset = wp.seatHopFromOffset + (targetOffset - wp.seatHopFromOffset) * u;
          hopLift = Math.sin(u * Math.PI) * 24;
        }
        const seatPt = kayakSeatWorldPos(k, seat, offset);
        p.pos.x = seatPt.x;
        p.pos.y = seatPt.y;
        p.z = k.z + WATERPARK.kayak.seatZ + hopLift;
        p.groundZ = k.z + WATERPARK.kayak.seatZ;
        p.vz = 0;
        p.vel.x = k.vel.x;
        p.vel.y = k.vel.y;
        p.selfVel.x = k.vel.x;
        p.selfVel.y = k.vel.y;
        p.knockbackVel.x = 0;
        p.knockbackVel.y = 0;
        p.facingAngle =
          seat === 'driver'
            ? k.angle
            : normalizeAngle(k.angle + k.gunRelAngle);
      }

      // Ramming a floating supply crate with an occupied kayak breaks it and shares the buff across the boat!
      const primaryOccId = k.driverId ?? k.gunnerId;
      if (primaryOccId !== null) {
        const breaker = this.players[primaryOccId];
        if (breaker && breaker.hp > 0) {
          for (const box of [...this.boxes]) {
            const boxZ = getWaterElevation(this.arena, box.pos, this.whirlpoolState);
            if (Math.abs(k.z - boxZ) > 30) continue;
            if (isPointInKayakHull(k, box.pos, box.radius + 5)) {
              this.breakBox(box, breaker);
            }
          }
        }
      }
    }
  }

  private restockWaterFish(initial: boolean): void {
    const base = Math.round(this.config.maxTreats);
    if (base <= 0) return;
    const refill = Math.floor(this.extraFoodPlayers() / 2);
    const limit = base + refill;
    const count = initial ? limit : Math.min(Math.max(1, refill), Math.max(0, limit - this.waterFish.length));
    for (let i = 0; i < count; i++) this.trySpawnWaterFish();
  }

  private trySpawnWaterFish(): WaterFishEntity | null {
    const pad = 80;
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidate: Vec2 = {
        x: pad + this.rand() * (this.arena.width - pad * 2),
        y: pad + this.rand() * (this.arena.height - pad * 2),
      };
      if (!isOpenLakeSpot(this.arena, candidate, 42)) continue;
      if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 95)) continue;
      if (this.bombs.some((b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 75)) continue;
      if (this.boxes.some((bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < 70)) continue;
      if (this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 120)) continue;
      if (
        this.fishSchool &&
        this.fishSchool.phase !== 'cooldown' &&
        Math.hypot(this.fishSchool.pos.x - candidate.x, this.fishSchool.pos.y - candidate.y) < 110
      ) {
        continue;
      }
      const cap = Math.max(10, this.config.treatEnergyAmount);
      const fish: WaterFishEntity = {
        id: this.nextEntityId++,
        pos: candidate,
        angle: this.visualRand() * Math.PI * 2,
        radius: WATERPARK.fish.surfaceRadius,
        amount: cap,
        maxAmount: cap,
        variant: (Math.floor(this.visualRand() * 3) as 0 | 1 | 2),
        spawnAnimTimer: 0.35,
        pulsePhase: this.visualRand() * Math.PI * 2,
        hopPhase: this.visualRand() * Math.PI * 2,
        activeEaters: 0,
      };
      this.waterFish.push(fish);
      return fish;
    }
    return null;
  }

  private updateWaterParkFish(dt: number, frames: PlayerControlFrame[]): void {
    const wpCfg = this.arena.waterpark;
    if (!wpCfg) return;

    // 1. Update Automatic Fish School (replaces Automatic Feeder on Water Park!)
    const school = this.fishSchool;
    if (school) {
      school.activeEaters = 0;
      school.pulsePhase += dt * (school.phase === 'active' ? 4.4 : 2.6);
      school.interval = Math.max(8, this.config.feederInterval);
      if (school.phase === 'cooldown') {
        if (this.config.feederPortionAmount > 0) {
          school.timer -= dt;
          if (school.timer <= 0) {
            const spots = wpCfg.schoolSpots;
            const rawIdx = school.spawnCount % spots.length;
            // Paired off-center spots (2/3, 4/5) flip left/right order when school.flipSide is set.
            const spotIdx =
              school.flipSide && rawIdx >= 2 && (rawIdx ^ 1) < spots.length
                ? rawIdx ^ 1
                : rawIdx;
            const pick = spots[spotIdx] ?? {
              x: this.arena.width * 0.5,
              y: this.arena.height * 0.5,
            };
            school.pos = { x: pick.x, y: pick.y };
            school.phase = 'warning';
            school.timer = WATERPARK.fish.schoolWarnSec;
          }
        }
      } else if (school.phase === 'warning') {
        school.timer -= dt;
        if (school.timer <= 0) {
          const portion =
            this.config.feederPortionAmount + this.extraFoodPlayers() * FEEDER_EXTRA_PER_PLAYER;
          school.phase = 'active';
          school.maxAmount = Math.max(30, portion);
          school.amount = school.maxAmount;
          school.spawnCount += 1;
          school.timer = 0;
          const sz = getWaterElevation(this.arena, school.pos, this.whirlpoolState);
          this.spawnWaterSplash(school.pos, school.radius, 'fish', sz);
          this.sounds.onFishSchoolSpawn?.(this.soundAt(school.pos));
          this.spawnBurstParticles(school.pos, '#ffd166', 14, 175, sz + 14);
          this.spawnBurstParticles(school.pos, '#a5f3fc', 14, 165, sz + 10);
        }
      } else if (school.amount <= 0.01) {
        school.amount = 0;
        school.phase = 'cooldown';
        school.timer = school.interval;
      }
    }

    // 2. Update Random Surface Fish (replaces Treat Sticks on Water Park!)
    for (const fish of this.waterFish) {
      fish.activeEaters = 0;
      fish.spawnAnimTimer = Math.max(0, fish.spawnAnimTimer - dt);
      fish.pulsePhase += dt * 3.4;
      fish.hopPhase += dt * 2.8;
    }
    this.waterFish = this.waterFish.filter((f) => f.amount > 0.01);
    this.waterFishRefillTimer -= dt;
    if (this.waterFishRefillTimer <= 0) {
      this.waterFishRefillTimer += WATERPARK.fish.surfaceRefillInterval;
      this.restockWaterFish(false);
    }

    // 3. Manual Boat Fish Eating (Driver/Solo OR Gunner must Hold Paw to scoop & eat; Energy ONLY!)
    for (const p of this.players) {
      if (p.waterpark && (p.hp <= 0 || p.waterpark.kayakId === null)) {
        p.waterpark.eatingFish = false;
        p.waterpark.fishSatiated = false;
      }
    }
    for (const k of this.kayaks) {
      const driver = k.driverId !== null ? this.players[k.driverId] : null;
      const gunner = k.gunnerId !== null ? this.players[k.gunnerId] : null;
      const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
      if (crew.length === 0) continue;

      const wasEatingDriver = Boolean(driver?.waterpark?.eatingFish);
      const wasEatingGunner = Boolean(gunner?.waterpark?.eatingFish);
      for (const c of crew) {
        if (c.waterpark) {
          c.waterpark.eatingFish = false;
          c.waterpark.fishSatiated = false;
        }
      }

      const canHoldEat = (c: PlayerState | null, wasEating: boolean): boolean => {
        if (!c || c.hp <= 0 || !c.waterpark) return false;
        if (c.isHealing) return false;
        if (c.dashTimer > 0 || c.hurtFlashTimer > 0.04) return false;
        if (c.waterpark.jumpHoldStartedNearDock || c.waterpark.seatHopTimer > 0) return false;
        if (c.waterpark.gunHoldTime > 0) return false;
        const f = frames[c.id];
        if (!f || !f.meleeHeld || f.dashPressed || f.dartPressed || f.dartHeld) return false;
        return wasEating || c.pawHoldTimer >= PAW_GROOM_HOLD_TIME;
      };

      const driverPaw = canHoldEat(driver, wasEatingDriver);
      const gunnerPaw = canHoldEat(gunner, wasEatingGunner);

      if (!driverPaw && !gunnerPaw) {
        for (const c of crew) {
          if (c.waterpark) {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
        }
        continue;
      }

      const isSourceInReach = (srcPos: Vec2, baseReach: number): boolean => {
        const srcZ = getWaterElevation(this.arena, srcPos, this.whirlpoolState);
        if (Math.abs(k.z - srcZ) > 34) return false;
        const reach = baseReach + WATERPARK.fish.pawExtraReach;
        const hullDist = kayakHullClosestPoint(k, srcPos).dist;
        const dDist = driver ? Math.hypot(driver.pos.x - srcPos.x, driver.pos.y - srcPos.y) : Infinity;
        const gDist = gunner ? Math.hypot(gunner.pos.x - srcPos.x, gunner.pos.y - srcPos.y) : Infinity;
        return (
          (driverPaw && (hullDist <= reach || dDist <= reach)) ||
          (gunnerPaw && (hullDist <= reach || gDist <= reach))
        );
      };

      const nearActiveSchool = Boolean(
        school &&
          school.phase === 'active' &&
          school.amount > 0.01 &&
          isSourceInReach(school.pos, WATERPARK.fish.schoolEatReach)
      );
      const nearSurfaceFish =
        !nearActiveSchool &&
        this.waterFish.some(
          (fish) => fish.amount > 0.01 && isSourceInReach(fish.pos, WATERPARK.fish.surfaceEatReach)
        );
      const nearAnyEdibleFish = nearActiveSchool || nearSurfaceFish;

      const totalRoom = crew.reduce((sum, c) => sum + Math.max(0, c.maxEnergy - c.energy), 0);
      if (!nearAnyEdibleFish || totalRoom <= 0.01) {
        if (nearAnyEdibleFish && totalRoom <= 0.01) {
          const holder = driverPaw ? driver : gunner;
          if (holder && holder.fullNoticeCooldown <= 0 && holder.healPackRemaining <= 0.01) {
            holder.fullNoticeCooldown = 1.25;
            this.foodNoticeEvents.push({
              id: this.nextEntityId++,
              playerId: holder.id,
              pos: { x: holder.pos.x, y: holder.pos.y },
              z: holder.z,
              text: 'FULL ENERGY!',
              kind: 'finished',
              timer: 0,
              duration: 0.9,
            });
          }
        }
        for (const c of crew) {
          if (c.waterpark) {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
        }
        continue;
      }

      const tryEatSource = (
        srcPos: Vec2,
        baseReach: number,
        available: number,
        onConsume: (used: number) => void,
        onFinished: () => void
      ): boolean => {
        if (available <= 0.01) return false;
        if (!isSourceInReach(srcPos, baseReach)) return false;
        const srcZ = getWaterElevation(this.arena, srcPos, this.whirlpoolState);

        const rate = WATERPARK.fish.eatRatePaw;
        const roomBefore = crew.map((c) => Math.max(0, c.maxEnergy - c.energy));
        const consumed = distributeBoatEnergy(k, this.players, rate * dt, available);
        if (consumed <= 0) return false;
        onConsume(consumed);

        const stillHungryAfter = crew.some((c) => c.energy < c.maxEnergy - 0.05);

        for (let idx = 0; idx < crew.length; idx++) {
          const c = crew[idx];
          if (!c.waterpark) continue;
          const isHoldingPaw = (c === driver && driverPaw) || (c === gunner && gunnerPaw);
          const participated = roomBefore[idx] > 0.05 || isHoldingPaw;
          if (!participated) continue;
          const selfStillHungry = c.energy < c.maxEnergy - 0.05 || (isHoldingPaw && stillHungryAfter);
          if (selfStillHungry) {
            c.waterpark.fishEatTimer = 0.16;
            c.waterpark.eatingFish = true;
            c.eatPhase += dt * 4.5;
          } else {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
          if (c.eatLickSoundTimer <= 0) {
            c.eatLickSoundTimer = 0.26;
            this.sounds.onFishEat?.(this.soundAt(srcPos, c));
          }
          if (c.eatLickParticleTimer <= 0) {
            c.eatLickParticleTimer = 0.2;
            this.spawnBurstParticles(srcPos, '#ffd166', 4, 85, srcZ + 8);
            this.spawnBurstParticles(srcPos, '#99f6e4', 3, 75, srcZ + 6);
          }
        }

        if (available - consumed <= 0.01) {
          onFinished();
          const lead = crew[0];
          this.sounds.onTreatFinish?.(this.soundAt(srcPos, lead));
          this.spawnBurstParticles(srcPos, '#ffe66d', 12, 165, srcZ + 10);
          this.spawnBurstParticles(srcPos, '#67e8f9', 8, 130, srcZ + 8);
          this.foodNoticeEvents.push({
            id: this.nextEntityId++,
            playerId: lead.id,
            pos: { x: srcPos.x, y: srcPos.y },
            z: srcZ + WATERPARK.kayak.seatZ + 12,
            text: crew.length > 1 ? 'TEAM +ENERGY!' : '+ENERGY!',
            kind: 'finished',
            timer: 0,
            duration: 0.95,
          });
        }
        return true;
      };

      let ate = false;
      if (school && school.phase === 'active' && school.amount > 0.01) {
        ate = tryEatSource(
          school.pos,
          WATERPARK.fish.schoolEatReach,
          school.amount,
          (used) => {
            school.amount = Math.max(0, school.amount - used);
            school.activeEaters += 1;
          },
          () => {
            school.amount = 0;
            school.phase = 'cooldown';
            school.timer = school.interval;
          }
        );
      }
      if (!ate) {
        for (const fish of this.waterFish) {
          if (
            tryEatSource(
              fish.pos,
              WATERPARK.fish.surfaceEatReach,
              fish.amount,
              (used) => {
                fish.amount = Math.max(0, fish.amount - used);
                fish.activeEaters += 1;
              },
              () => {
                fish.amount = 0;
              }
            )
          ) {
            break;
          }
        }
      }
    }
  }
}
