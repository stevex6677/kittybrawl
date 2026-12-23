/**
 * Gameplay simulation constants and small pure helpers shared across `src/core/`.
 */
import type {
  CatBreed,
  PlayerControlFrame,
  PlayerState,
  PushablePropKind,
  TreatFlavor,
  Vec2,
} from './types';

/** Only bumps faster than this (px/s into the wall) make a sound */
export const WALL_BUMP_MIN_SPEED = 230;

/** Snappy feline jump timing & physics constants */
export const JUMP_CROUCH_DURATION = 0.06;
export const JUMP_LAND_DURATION = 0.12;
export const JUMP_LAND_STICK_TIME = 0.025;
export const JUMP_LEDGE_SNAP_MARGIN = 10;
/**
 * Inset (negative pad) from jumpable furniture AABB edges so cats' paws stay on the
 * beveled cushion/tabletop rim instead of hovering in mid-air past the edge.
 */
export const JUMP_SUPPORT_EDGE_PAD = -10;
export const JUMP_OVER_CAT_CLEARANCE = 34;

export const PLAYER_RADIUS = 22;
/**
 * Forward head/snout collision circle for quadruped cats (world units).
 * Cat torso/flanks fit within PLAYER_RADIUS (22), while the snout extends ~36–39 units ahead
 * along `facingAngle`. Checking this narrower forward circle stops noses from clipping into
 * sofa armrests, backrests, furniture edges, and walls without widening lateral corridor width.
 */
export const CAT_HEAD_COLLISION_OFFSET = 18;
export const CAT_HEAD_COLLISION_RADIUS = 17;

export const BOMB_RADIUS = 20;
export const TREAT_RADIUS = 17;
export const BOX_RADIUS = 19;
/** Chance (per bathroom box spawn) to place the box inside the walk-in shower stall (NW / Red side),
 *  balanced by an equal chance in the NE vanity-to-toilet nook (Blue side). */
export const SHOWER_BOX_CHANCE = 0.15;
export const PUSHABLE_PROP_RADIUS = 13;
/** Floor splash radius (px, plus target radius) when a knocked-off furniture prop shatters. */
export const PUSHABLE_PROP_IMPACT_RADIUS = 130;
/** Damage dealt to ground enemies hit by a falling furniture prop shattering on the floor. */
export const PUSHABLE_PROP_IMPACT_DAMAGE = 22;
/** Full stun duration (s) inflicted on ground enemies hit by a shattered falling prop. */
export const PUSHABLE_PROP_IMPACT_STUN = 0.75;
/** Outward knockback impulse (px/s) applied to ground enemies hit by a shattered falling prop. */
export const PUSHABLE_PROP_IMPACT_KNOCKBACK = 200;
/** Maximum elevation (px) for a cat to count as "on the ground" for falling prop impacts. */
export const PUSHABLE_PROP_IMPACT_MAX_Z = 20;
export const TOME_RADIUS = 16;
export const PUSHABLE_PROP_KINDS: PushablePropKind[] = ['water-cup', 'remote', 'coffee-mug'];
export const TREAT_REFILL_INTERVAL = 30;
export const FEEDER_EXTRA_PER_PLAYER = 10;
/** HP restored per unit of food eaten from the Automatic Feeder (e.g. 0.25 => +15 HP per 60-food portion). */
export const FEEDER_HP_PER_FOOD = 0.25;
export const TREAT_TIP_OFFSET = 14;
export const TREAT_EAT_EXTRA_REACH = 40;
export const TREAT_FLAVORS: TreatFlavor[] = ['salmon', 'tuna', 'chicken'];
export const FEEDER_BODY_RADIUS = 20;
export const FEEDER_BOWL_RADIUS = 21;
export const FEEDER_BOWL_OFFSET = 36;
export const FEEDER_BOWL_SOFT_RADIUS = 11;
export const FEEDER_EAT_EXTRA_REACH = 38;
export const FEEDER_DISPENSE_DURATION = 2.0;
export const FEEDER_POUR_START = 0.9;
export const FEEDER_POUR_END = 1.85;

export const MAX_ENERGY = 100;
/** Energy fraction below which low-energy stat penalties, passive skill slowdown, and the overhead energy bar kick in. */
export const ENERGY_PENALTY_START_FRAC = 0.7;
/** Minimum move-speed multiplier at 0 Energy (50% speed floor, while attack damage uses config.energyMinPct = 40%). */
export const ENERGY_MIN_SPEED_SCALE = 0.5;

/** Toy Springs each cat starts a round carrying */
export const SPRING_START_COUNT = 2;
/** Maximum Toy Springs a cat can carry at once */
export const SPRING_MAX_CARRY = 3;
export const SPRING_PICKUP_EXTRA_REACH = 14;
/** A Cat Can thrown from at least this much higher up auto-targets teammates below (to share it). */
export const LOB_TO_ALLY_MIN_DROP = 40;
export const SPRING_PICKUP_MAX_VERTICAL_DIFF = 34;
export const SPRING_SPAWN_INTERVAL = 5;
export const SPRING_SPAWN_CHANCE = 0.65;
export const MAX_FLOOR_SPRINGS = 5;
export const MAX_TOTAL_SPRINGS_IN_ARENA = 10;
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
export const THROW_MOVE_LOCK_TURN = (25 * Math.PI) / 180;
/** Maximum one-time deviation from the manual guide when releasing a held throw. */
export const SPRING_RELEASE_MAX_TURN = (6 * Math.PI) / 180;
export const DART_RADIUS = 7;
/** Generous extra horizontal hit radius against cats ("favor the shooter") while wall collision stays tight */
export const DART_CAT_HIT_EXTRA = 4;
/** Vertical top height of the Automatic Feeder / BBQ Grill body for elevated spring clearance */
export const FEEDER_SOLID_HEIGHT = 54;
/** Nominal cruising height of a toy spring above the floor or furniture surface */
export const SPRING_CRUISE_HEIGHT = 16;
/** Generous vertical speed ceiling so high-ground shots can dive steeply into close enemies */
export const MAX_SPRING_VZ = 14000;
/** Vertical half-thickness of a flying spring for 3D cat hit detection */
export const SPRING_VERTICAL_HALF_HEIGHT = 5;
/** Vertical height of a cat's body hurtbox above p.z (matches JUMP_OVER_CAT_CLEARANCE) */
export const CAT_BODY_HEIGHT = 34;
/** Airborne cats tuck their paws slightly so well-timed jumps cleanly clear floor-level springs */
export const CAT_AIRBORNE_PAW_TUCK = 4;
/** Mid-flight homing forward half-cone for Toy Springs */
export const SPRING_HOMING_CONE_RAD = (34 * Math.PI) / 180;
/** Cap total mid-flight curve for Toy Springs */
export const SPRING_HOMING_MAX_BEND_RAD = (32 * Math.PI) / 180;
/** Lighter homing envelope for quick-thrown snowballs, water jets & kitchen items */
export const SECONDARY_HOMING_CONE_RAD = (28 * Math.PI) / 180;
export const SECONDARY_HOMING_MAX_BEND_RAD = (20 * Math.PI) / 180;
export const SECONDARY_HOMING_RATE_SCALE = 0.625;

/** AOE shockwave radius (px) when an oversized Mega Shot projectile detonates. */
export const MEGA_SHOT_BLAST_RADIUS = 108;
/** Projectile speed multiplier for Mega Shot cannon blasts. */
export const MEGA_SHOT_SPEED_MULT = 1.18;
/** Range multiplier for Mega Shot cannon blasts. */
export const MEGA_SHOT_RANGE_MULT = 1.15;
/** Direct-hit damage multiplier for Mega Shot projectiles. */
export const MEGA_SHOT_DAMAGE_MULT = 1.45;
/** Hitbox & visual radius multiplier for Mega Shot projectiles. */
export const MEGA_SHOT_RADIUS_MULT = 1.75;
/** Direct-hit knockback / kayak impulse multiplier for Mega Shot projectiles. */
export const MEGA_SHOT_KNOCKBACK_MULT = 1.45;
/** Splash damage fraction (of direct damage) at the blast center for nearby enemies. */
export const MEGA_SHOT_SPLASH_DAMAGE_FRAC = 0.72;
/** Outward radial knockback applied by the Mega Shot AOE shockwave. */
export const MEGA_SHOT_SPLASH_KNOCKBACK = 340;
/** Duration (s) of the HUD "spent slot" flash after firing a Mega Shot charge. */
export const MEGA_SHOT_SPEND_FLASH_SEC = 0.28;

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
export const SPRING_FLOP_TIME = 0.55;
/** Brief paw-cock windup before melee hitbox becomes active (aligns with 3D scratch animation) */
export const MELEE_STARTUP_DURATION = 0.045;
/** Active swipe window during which melee hits opponents, opens treats, and swats props/boxes */
export const MELEE_ACTIVE_DURATION = 0.065;
/** Full motionless follow-through freeze after a combat whiffed melee swipe (punishes careless swings near enemies) */
export const MELEE_WHIFF_RECOVERY_DURATION = 0.58;
/** Light recovery when whiffing outside close combat or while interacting with nearby items/props/boxes/treats */
export const MELEE_INTERACT_WHIFF_RECOVERY_DURATION = 0.15;
/** Enemy proximity (px) within which an open-space melee whiff incurs full combat whiff recovery */
export const MELEE_COMBAT_WHIFF_ENEMY_RANGE = 220;
/** Distance (px) to a nearby pickup/prop/box/treat that softens a missed swipe to light interaction recovery */
export const MELEE_INTERACT_NEARBY_RANGE = 135;
/** Brief follow-through pause after a melee swipe connects (enemy, clone, treat, box, or prop) */
export const MELEE_HIT_RECOVERY_DURATION = 0.14;
/** If opponent's counter-swing is within this much time of becoming active, trigger a Claw Clash */
export const MELEE_CLASH_WINDUP_GRACE = 0.05;
/** Brief stagger applied on a clean melee hit (interrupts opponent's melee windup/recovery) */
export const MELEE_HITSTUN_DURATION = 0.16;
/** Knockback multiplier on bare-paw/pan melee hits so hits cleanly bounce opponents out of melee reach */
export const MELEE_HIT_KNOCKBACK_MULT = 1.6;
/** Duration (s) voluntary movement is locked after a melee hit so knockback cleanly resets spacing */
export const MELEE_HIT_KNOCKBACK_LOCK = 0.24;
/** Subtle attacker step-back recoil on a melee hit (plus corner pushback when target is against a wall) */
export const MELEE_HIT_ATTACKER_RECOIL = 110;
/** Duration (s) voluntary movement is locked on both cats after a Claw Clash bounce */
export const MELEE_CLASH_KNOCKBACK_LOCK = 0.22;
/** Knockback damping rate (1/s) while knockbackLockTimer is active so bounce distance reliably clears melee reach */
export const KNOCKBACK_LOCK_DRAG = 3.8;
/** Micro freeze-frame duration on a clean melee hit (s) */
export const MELEE_HITSTOP_HIT = 0.038;
/** Freeze-frame duration on a simultaneous Claw Clash (s) */
export const MELEE_HITSTOP_CLASH = 0.055;
/** Symmetric recoil speed applied to both cats on a Claw Clash (px/s) */
export const MELEE_CLASH_KNOCKBACK = 440;
/** Max downward vertical gap for melee hits (high ground can still swat cats below) */
export const MELEE_MAX_VERTICAL_DIFF = 56;
/** Tighter upward vertical gap so low-ground melee cannot easily reach cats perched on furniture */
export const MELEE_MAX_UPWARD_VERTICAL_DIFF = 34;
/** Bonus damage multiplier when a spring/projectile strikes an enemy mid-Dash (plus interrupts the Dash) */
export const DASH_SPRING_HIT_DAMAGE_MULT = 1.5;

export const TAP_WINDOW_SEC = 1.1;
/** Reference cadence (Hz) used solely to normalize Brake tap-frequency feel & loaf animation */
export const REF_BRAKE_TAP_FREQ = 7.5;
/**
 * Smooth stride-push delivery for discrete Move taps:
 * 22% applies on frame 1 for crisp zero-latency onset; 78% releases exponentially over ~110ms
 * so rhythmic tapping glides smoothly instead of stuttering with harsh 1-frame velocity jumps.
 */
export const IMMEDIATE_IMPULSE_FRAC = 0.22;
export const IMPULSE_SMOOTH_TAU = 0.11;
/**
 * Gentle dry-friction speed offset (px/s) paired with linear drag: dv/dt = -friction * (v + DRY_FRICTION_SPEED).
 * Ensures cruising speed scales linearly with tap/step frequency while bringing slides to a clean full stop.
 */
export const DRY_FRICTION_SPEED = 9;

/** Hold Paw this long (with no food nearby and a Healing Pack) to start grooming */
export const PAW_GROOM_HOLD_TIME = 0.08;
/** Max center-to-center distance (px) to start licking an injured teammate */
export const ALLY_GROOM_RANGE = 96;
/** Slightly wider break distance (px) while already licking a teammate */
export const ALLY_GROOM_BREAK_RANGE = 112;
/** Half-angle (rad) of the front facing cone for starting teammate licking (±65°) */
export const ALLY_GROOM_HALF_ANGLE = (65 * Math.PI) / 180;
/** Max vertical elevation difference (px) allowed when licking a teammate */
export const ALLY_GROOM_MAX_Z_DIFF = 38;

/** Seconds of uninterrupted licking required to revive a downed teammate in 2v2 (team size <= 2) */
export const REVIVE_DURATION_2V2 = 4;
/** Seconds of licking required to revive a downed teammate in 3v3+ (team size >= 3) */
export const REVIVE_DURATION_LARGE = 3.5;
/** Each extra teammate licking the same downed cat adds this much revive speed */
export const REVIVE_HELPER_RATE = 0.6;
/** Revive progress nobody is working on drains away over this many seconds */
export const REVIVE_DECAY_SECONDS = 6;
/** Max center-to-center distance (px) to auto-start licking a downed teammate */
export const REVIVE_TRIGGER_RANGE = 82;
/** Slightly wider break distance (px) while already reviving a downed teammate */
export const REVIVE_BREAK_RANGE = 106;
/** Licking distance (px) from a curled-up sleeping cat: head over its back, front paws just short of it */
export const SLEEPER_LICK_DIST = 57;
/** Same for a teammate who is up: beside it, plus extra at its head or rump end (a cat is longer than wide) */
export const ALLY_LICK_DIST = 54;
export const ALLY_LICK_END_EXTRA = 10;
/** Max vertical elevation difference (px) allowed when reviving a downed teammate */
export const REVIVE_MAX_Z_DIFF = 38;
/** Entry grace (s) so residual approach stick input doesn't immediately cancel revive */
export const REVIVE_ENTRY_GRACE = 0.35;
/** Lockout (s) after being interrupted by an attack before auto-revive can re-engage */
export const REVIVE_INTERRUPT_COOLDOWN = 0.85;
/** Short lockout (s) after voluntarily walking away from a downed teammate */
export const REVIVE_CANCEL_COOLDOWN = 0.45;
/** HP & Energy fraction restored upon completing a teammate revive */
export const REVIVE_RESTORE_FRAC = 0.5;

/** Cats start each round a little peckish, so a bite of the nearby treat sticks is worth it */
export const START_ENERGY_FRAC = 0.85;
/** Time window (s) within which bare-paw melee hits from distinct enemies trigger anti-focus diminishing returns. */
export const CLAW_FOCUS_WINDOW = 1.0;
/** Damage multiplier on subsequent bare-paw melee hits from a different enemy inside CLAW_FOCUS_WINDOW. */
export const CLAW_FOCUS_DAMAGE_SCALE = 0.65;

/** Minimum target elevation (px) to gain high-ground defensive damage reduction against lower attackers. */
export const HIGH_GROUND_DEFENSE_MIN_Z = 35;
/** Minimum height advantage (target.z - attacker.z) required for high-ground defensive damage reduction. */
export const HIGH_GROUND_DEFENSE_MIN_DZ = 25;
/** Damage taken multiplier when perched on high ground (z >= 35) and struck by a lower attacker (dz >= 25). */
export const HIGH_GROUND_DAMAGE_TAKEN_SCALE = 0.8;

/** Diving high-ground splash parameters for regular thrown springs/snowballs/water-jets launched from elevated perches. */
export const HIGH_GROUND_SPLASH_MIN_LAUNCH_Z = 35;
export const HIGH_GROUND_SPLASH_MIN_DROP_Z = 25;
export const HIGH_GROUND_SPLASH_MIN_RADIUS = 56;
export const HIGH_GROUND_SPLASH_MAX_RADIUS = 96;
export const HIGH_GROUND_SPLASH_DAMAGE_FRAC = 0.55;
export const HIGH_GROUND_SPLASH_KNOCKBACK = 150;

/** Bowling-ball knockback collision: when launched by a map item/mechanic into clustered teammates, the struck teammate takes extra impact (launched cat takes no extra damage). */
export const BOWLING_WINDOW = 0.45;
export const BOWLING_ARM_MIN_KB = 220;
export const BOWLING_MIN_SPEED = 200;
export const BOWLING_COLLISION_DAMAGE = 9;
export const BOWLING_COLLISION_KNOCKBACK = 260;

/** Skill meter bonus rewards for landing map-item & map-mechanic hits (encouraging interactive play over passive brawling). */
export const SKILL_START_METER = 20;
export const RANGED_HIT_SKILL_GAIN = 5;
export const DAMAGE_TAKEN_SKILL_PER_HP = 0.2;
export const MAP_ITEM_HIT_SKILL_GAIN = 12;
export const MAP_MECHANIC_HIT_SKILL_GAIN = 15;
export const PILLOW_SPLAT_SKILL_GAIN = 16;
export const HIGH_GROUND_SPLASH_SKILL_GAIN = 10;

/**
 * Splash radius (px) for a regular spring/projectile launched from high ground (`launchZ >= 35`)
 * hitting a lower target or floor (`launchZ - impactZ >= 25`). Scales smoothly from 56px at z=35
 * up to 96px at z>=160 (Treehouse canopy / Kitchen high perch); returns 0 otherwise.
 */
export function getHighGroundSplashRadius(launchZ: number, impactZ: number): number {
  if (launchZ < HIGH_GROUND_SPLASH_MIN_LAUNCH_Z) return 0;
  if (launchZ - impactZ < HIGH_GROUND_SPLASH_MIN_DROP_Z) return 0;
  const frac = Math.min(1, (launchZ - HIGH_GROUND_SPLASH_MIN_LAUNCH_Z) / (160 - HIGH_GROUND_SPLASH_MIN_LAUNCH_Z));
  return HIGH_GROUND_SPLASH_MIN_RADIUS + (HIGH_GROUND_SPLASH_MAX_RADIUS - HIGH_GROUND_SPLASH_MIN_RADIUS) * frac;
}

/** Bonus damage per additional enemy caught simultaneously in a map/item AOE (+15% per extra enemy). */
export const CROWD_HIT_DAMAGE_BONUS = 0.15;
/** Bonus scatter knockback per additional enemy caught simultaneously in a map/item AOE (+20% per extra enemy). */
export const CROWD_HIT_KNOCKBACK_BONUS = 0.2;

/** Multi-target anti-deathball bonus when a prop, Mega Shot, dish, or seesaw hits 2+ clustered enemies. */
export function crowdHitMultipliers(enemyCount: number): { damageMult: number; knockbackMult: number } {
  const extra = Math.max(0, enemyCount - 1);
  return {
    damageMult: 1 + CROWD_HIT_DAMAGE_BONUS * extra,
    knockbackMult: 1 + CROWD_HIT_KNOCKBACK_BONUS * extra,
  };
}

/** At or above this Energy fraction a cat is Well-Fed (+15% speed, -15% damage & knockback taken across all maps). */
export const WELL_FED_FRAC = 0.85;
export const WELL_FED_SPEED = 1.15;
export const WELL_FED_DAMAGE_TAKEN_SCALE = 0.85;
export const WELL_FED_KNOCKBACK_TAKEN_SCALE = 0.85;
/** Skill meter gained per unit of Energy eaten */
export const FOOD_SKILL_PER_ENERGY = 0.55;
/** Skill meter gained for breaking a mystery box or knocking a prop off furniture */
export const BREAK_SKILL_GAIN = 30;

/** Per-cast scheduler for Milky's Hairball Storm */
export interface HairballStormState {
  heaveIdx: number;
  megaDone: boolean;
  ambientAcc: number;
  /** Next aimed drop wave time */
  nextAimedAt: number;
  /** Recent impact spots, so the random rain spreads out */
  recent: { x: number; y: number; t: number }[];
}

/** Per-cast trajectory & kick scheduler for Coco's Bunny Kick */
export interface BunnyKickRuntimeState {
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
export const NEUTRAL_FRAME: PlayerControlFrame = {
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
export function reverseControls(frame: PlayerControlFrame): PlayerControlFrame {
  return {
    ...frame,
    aimVector: flipVec(frame.aimVector) ?? null,
    directMoveVector: flipVec(frame.directMoveVector),
    angularVelocity: frame.angularVelocity !== undefined ? -frame.angularVelocity : undefined,
  };
}

export function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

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
