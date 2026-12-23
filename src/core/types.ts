export const MAX_PLAYERS = 10;
export type PlayerId = number;

/** AI skill level for an AI-controlled player slot. */
export type AiDifficulty = 'easy' | 'medium' | 'difficult';
/** Difficulty tiers in ascending order (menus cycle through them in this order). */
export const AI_DIFFICULTIES: readonly AiDifficulty[] = ['easy', 'medium', 'difficult'];
export const AI_DIFFICULTY_LABELS: Record<AiDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  difficult: 'Difficult',
};
/** Default tier for newly added CPU cats. */
export const DEFAULT_AI_DIFFICULTY: AiDifficulty = 'medium';

/**
 * Reads a stored difficulty value. The old top tier `'smart'` (and the original boolean `true`)
 * maps to `'difficult'`; anything unrecognized returns `null`.
 */
export function parseAiDifficulty(raw: unknown): AiDifficulty | null {
  if (raw === 'easy' || raw === 'medium' || raw === 'difficult') return raw;
  if (raw === 'smart' || raw === true) return 'difficult';
  return null;
}

/** Next tier in the Easy → Medium → Difficult → Easy cycle. */
export function nextAiDifficulty(d: AiDifficulty): AiDifficulty {
  return AI_DIFFICULTIES[(AI_DIFFICULTIES.indexOf(d) + 1) % AI_DIFFICULTIES.length];
}
/** Team Battle side: 0 = Red (left), 1 = Blue (right). `null` = free-for-all. */
export type TeamId = 0 | 1;

/** Cat breeds players can pick, each with distinct stats and a signature skill. */
export type CatBreed =
  | 'milky'
  | 'maki'
  | 'maodie'
  | 'hana'
  | 'mocha'
  | 'coco'
  | 'pico'
  | 'didi'
  | 'yolo'
  | 'momo';

export interface Vec2 {
  x: number;
  y: number;
}

export interface RectObstacle {
  /** Optional footprint inscribed in the bounding rectangle. */
  shape?: 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'wall' | 'crate' | 'pillar';
  /** Optional cosmetic 3D prop identifier (ignored by collision/physics). */
  prop?: string;
  /** True when cats can jump onto and stand on top of this furniture piece. */
  jumpable?: boolean;
  /** Walkable top surface elevation (world units) when `jumpable` is true. */
  surfaceHeight?: number;
  /**
   * Optional barrier height (world units) for low non-standable ledges like sofa/armchair backrests.
   * Grounded cats still collide with it, but jumping cats can leap cleanly up and over it.
   */
  vaultHeight?: number;
  /** True when a high lookout perch can only be reached via a Bouncy Hammock / trampoline or Giant Seesaw. */
  trampolineOnly?: boolean;
  /** True for elevated sky bridges or cantilevered terraces where grounded cats can walk freely underneath without colliding. */
  passUnder?: boolean;
  /**
   * Top height (world units) of a short solid obstacle such as a park boulder. Cats still walk into
   * it, but thrown items and line-of-sight from high perches pass cleanly over it. Unset = full height.
   */
  solidHeight?: number;
  /** Optional clockwise rotation angle (radians) around the rect center (used for diagonal Treehouse Park sky bridges). */
  angle?: number;
}

export interface FeederPlacement {
  pos: Vec2;
  /** Optional horizontally mirrored position; when set, each round randomly picks `pos` or `mirrorPos`. */
  mirrorPos?: Vec2;
  /** Direction the dispenser chute & bowl face (radians; Math.PI / 2 = South toward camera) */
  facingAngle: number;
}

export interface CatTunnel {
  id: string;
  /** World-space entry/exit mouth A */
  a: Vec2;
  /** World-space entry/exit mouth B */
  b: Vec2;
  /** Quadratic Bezier control point for the tunnel curve */
  ctrl: Vec2;
  /** Optional elevation (world units) at mouth A (defaults to 0 = floor) */
  aZ?: number;
  /** Optional elevation (world units) at mouth B (defaults to 0 = floor) */
  bZ?: number;
  /** Optional elevation at the Bezier control point (defaults to midpoint of aZ & bZ) */
  ctrlZ?: number;
  /** Outer tube radius (world units) */
  radius: number;
  /** Primary plush fabric hex color */
  color: number;
  /** Stripe / trim accent hex color */
  accentColor: number;
}

export interface CatTrampoline {
  id: string;
  pos: Vec2;
  /** Bounce pad radius (world units) */
  radius: number;
  /** Elevation of the stretched hammock canvas above the floor */
  surfaceHeight: number;
  /** Vertical launch impulse (world units/sec) */
  launchVz: number;
  /** Horizontal launch speed when bouncing with directional velocity */
  launchSpeed: number;
  /** Canvas mat accent hex color */
  color: number;
}

export type ArenaSize = 'small' | 'large';

export interface ArenaMap {
  bath?: {
    mats: (Vec2 & {w:number; h:number})[];
    sources: Vec2[];
    dryers: Vec2[];
    /** Walk-in glass shower stall (top-left): solid glass on two sides, open doorway from `doorX0` to `doorX1` along the front. */
    shower: { x: number; y: number; w: number; h: number; doorX0: number; doorX1: number };
  };
  backyard?: import('../maps/backyard').BackyardArenaConfig;
  snowBackyard?: import('./maps/snowBackyard').SnowBackyardArenaConfig;
  waterpark?: import('../maps/waterpark').WaterParkArenaConfig;
  treehouse?: import('./maps/treehouse').TreehouseArenaConfig;
  size: ArenaSize;
  id: string;
  name: string;
  width: number;
  height: number;
  spawns: Vec2[];
  facing: number[];
  /** Optional Automatic Feeder placement (omitted on Treehouse Park where Seesaw Cat Cans + Cat Grass shine). */
  feeder?: FeederPlacement;
  /** Optional plush cat tunnels players can zip through. */
  tunnels?: CatTunnel[];
  /** Optional elastic cat hammocks / trampolines that launch cats high into the air. */
  trampolines?: CatTrampoline[];
  /** True when the south edge opens onto a dashed runoff strip (Kitchen, Bedroom). */
  openSouth?: boolean;
  /** Fraction of height covered by solid upper side walls before opening to dashed strips. */
  wallFraction?: number;
  obstacles: RectObstacle[];
}

export interface GameConfig {
  // Health & Energy (Stamina)
  maxHp: number;
  /** Minutes for Energy to drop linearly from 100 to 0 */
  energyDrainMinutes: number;
  /** Speed & attack percentage (10..100) when Energy reaches 0 */
  energyMinPct: number;

  // Cat Treat Sticks & Automatic Feeder
  /** Base treat stick limit before scaling for additional players */
  maxTreats: number;
  /** Total Energy restored by eating a full treat stick */
  treatEnergyAmount: number;
  /** Energy restored per second while eating a treat stick or feeder kibble */
  treatEatRate: number;
  /** Seconds between automatic feeder food releases */
  feederInterval: number;
  /** Base food per release before scaling for additional players (1:1 Energy) */
  feederPortionAmount: number;
  /** Maximum accumulated food capacity of the feeder bowl (1:1 Energy) */
  feederMaxFood: number;
  /** Allows elevated Cat Can throws to auto-target lower teammates for sharing */
  canLobToAllyEnabled: boolean;

  // Movement, Impulse & Ground Friction
  maxSpeed: number;
  controlMomentum: number; // keyboard/controller momentum [0..1]: 0 = instant stop & snap, >0 = glide
  brakeEnabled: boolean; // enables keyboard/controller brake (gesture squat brake is unaffected)
  tapImpulse: number; // momentum/velocity boost applied along facing per Move press (px/s)
  friction: number; // ground friction damping rate (1/s): higher stops faster, lower glides longer
  brakePower: number; // speed reduction per Brake tap (scales with brake tap freq)

  // Dash (keyboard/controller)
  dashEnabled: boolean;
  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  /** Energy consumed on each Dash (0 disables) */
  dashEnergyCost: number;
  /** Skill meter points gained for each unit of Energy actually spent on a Dash. */
  dashSkillGainPerEnergy: number;

  // Jump
  jumpVelocity: number;
  jumpGravity: number;
  jumpCooldown: number;

  // Melee Attack
  meleeDamage: number;
  meleeCooldown: number;
  meleeRange: number;
  meleeAngle: number; // degrees
  meleeKnockback: number;

  // Toy Spring Projectile Attack (config keys keep the legacy "dart" prefix so saved settings still load)
  dartDamage: number;
  dartCooldown: number;
  dartSpeed: number;
  dartRange: number;
  dartSpreadAngle: number; // degrees
  dartCount: number;
  /** How many times a toy spring ricochets off walls before it flops to the floor */
  dartBounces: number;
  /** Launch assist half-angles for quick and aimed throws in degrees (0 disables). */
  dartAimAssistAngle: number;
  dartPrecisionAssistAngle: number;
  /** Gentle mid-flight steering rate toward the opponent in deg/s (0 disables) */
  dartHomingTurnRate: number;

  // Cat Skills (hold Jump with a full skill meter)
  skillsEnabled: boolean;
  /** Passive skill meter gain per second */
  skillMeterPassiveRate: number;
  /** Seconds Jump must be held (with a full meter) to unleash the skill */
  skillHoldTime: number;
  /** Milky's Hairball Storm: damage per regular hairball */
  hairballDamage: number;
  /** Damage of the finale mega hairball */
  hairballMegaDamage: number;
  /** Maximum total storm damage one opponent can take per cast */
  hairballDamageCap: number;
  /** Random (ambient) hairballs per second at the storm's peak */
  hairballPeakRate: number;
  /** Seconds between hairballs aimed at each opponent */
  hairballAimedInterval: number;
  /** Seconds of falling-shadow warning before a regular hairball lands */
  hairballWarnTime: number;
  /** Maki's Scaredy Pee: how long the scared aura lasts (s) */
  scarePeeAuraDuration: number;
  /** Radius of each pee puddle (px) */
  scarePeeRadius: number;
  /** Damage per second to an opponent standing in Maki's pee (puddles don't stack) */
  scarePeeDps: number;
  /** Seconds before a puddle dries up */
  scarePeePuddleDuration: number;
  /** Maodie's Hissteria: reach of the 120-degree hiss cone (px) */
  hissRadius: number;
  /** One-time hiss damage */
  hissDamage: number;
  /** Seconds a hissed cat's controls stay reversed */
  hissReverseDuration: number;
  /** Mocha's Scratcher Rampage: total length of the giant-mode skill (s), finale slam included */
  rampageDuration: number;
  /** Damage of one cardboard-scratcher swing (replaces the claw swipe while giant) */
  rampageSwingDamage: number;
  /** Radius of the finale ground-slam shockwave (px) */
  rampageSlamRadius: number;
  /** Damage of the finale ground slam */
  rampageSlamDamage: number;
  /** Hana's Laser Pointer: total length of the skill (s) */
  laserDuration: number;
  /** How close (px) the red dot has to come for an enemy to get hooked */
  laserHookRadius: number;
  /** Top speed of the red dot (px/s) */
  laserDotSpeed: number;
  /** Damage when a hooked cat crashes into a wall or solid furniture at full sprint */
  laserCrashDamage: number;
  /** Energy drained per second from an enemy cat while chasing Hana's red dot */
  laserEnergyDrainRate: number;
  /** Button presses needed to mash free of the dot */
  laserStruggleTaps: number;
  /** Coco's Bunny Kick: max pounce lock-on range to the closest opponent (px) */
  bunnyKickRange: number;
  /** Coco's Bunny Kick: total damage across the rapid kicks and launch finisher */
  bunnyKickDamage: number;
  /** Coco's Bunny Kick: how long the rapid belly-kick flurry lasts (s) */
  bunnyKickDuration: number;
  /** Pico's Zoomies Yowl: duration of the Zoomies Fury buff granted to Pico and teammates (s) */
  zoomiesYowlDuration: number;
  /** Pico's Zoomies Yowl: speed & attack percentage bonus granted to teammates (Pico himself uses tomeZoomiesBonusPct) */
  zoomiesYowlAllyBonusPct: number;
  /** Didi's Space Heater: how long the mini space heater stays lit (s) */
  spaceHeaterDuration: number;
  /** Didi's Space Heater: radius of the warm healing & energy circle (px) */
  spaceHeaterRadius: number;
  /** Didi's Space Heater: HP restored per second to Didi & allies inside the circle */
  spaceHeaterHealRate: number;
  /** Didi's Space Heater: Energy restored per second to Didi & allies inside the circle */
  spaceHeaterEnergyRate: number;
  /** Yolo's Shadow Clones: how long the arena stays darkened and clones remain active (s) */
  shadowClonesDuration: number;
  /** Yolo's Shadow Clones: true hidden HP of each clone (overhead bar still mirrors real Yolo!) */
  shadowCloneHp: number;
  /** Yolo's Shadow Clones: paw-swipe damage dealt by each shadow clone */
  shadowCloneDamage: number;
  /** Yolo's Shadow Clones: burst-smoke AOE damage dealt when a clone is shattered by enemy hits */
  shadowClonePopDamage: number;
  /** Momo's Vacuum Ride: total duration of riding the robot vacuum (s) */
  roombaDuration: number;
  /** Momo's Vacuum Ride: fixed movement speed multiplier of Max Speed (ignores Energy & floor slows) */
  roombaSpeedMult: number;

  // Map Bombs
  bombDamage: number;
  bombBlastRadius: number;
  bombSpawnInterval: number;
  maxBombs: number;

  // Meowgic Tomes, Breakable Floor Boxes & Pushable Furniture Props
  /** Duration (seconds) of Zoomies Fury / Nine Lives Shield buffs */
  tomeBuffDuration: number;
  /** Speed & attack percentage bonus for Zoomies Fury (default 30) */
  tomeZoomiesBonusPct: number;
  /** Maximum total HP stored in a Healing Pack Meowgic Tome (default 50) */
  tomeHealPackAmount: number;
  /** Instant HP restored immediately upon picking up a Healing Pack, deducted from tomeHealPackAmount (default 20) */
  tomeHealPackInstant: number;
  /** Lifetime (seconds) of a carried Healing Pack before unused reserve expires (default 40) */
  tomeHealPackDuration: number;
  /** HP restored per second while the cat licks itself using a Healing Pack (default 15) */
  tomeHealRate: number;
  /** Number of free oversized explosive Mega Shots granted by a Mega Shot pickup (default 3) */
  tomeMegaShotCharges: number;
  /** Percentage chance (0..100) that a broken box or knocked-off prop drops a Meowgic Tome */
  tomeDropChancePct: number;
  /** Max simultaneous breakable mystery boxes on the floor */
  maxBreakableBoxes: number;
  /** Respawn interval (seconds) for breakable floor boxes */
  boxSpawnInterval: number;
  /** Max simultaneous pushable props (water cup, TV remote, mug) on furniture */
  maxPushableProps: number;
  /** Respawn interval (seconds) for pushable furniture props */
  propSpawnInterval: number;

  // Dynamic Camera
  /** Enables dynamic character-tracking & zooming camera (false = fixed full-arena view) */
  cameraDynamicEnabled: boolean;
  /** Minimum camera view span (`area_min`) as percentage of full arena (35..100) */
  cameraMinViewPct: number;
  /** Extra world-unit breathing room padded around each character when framing */
  cameraCharPadding: number;
  /** Pan tracking smoothness rate (1/s; higher = snappier) */
  cameraPanSmooth: number;
  /** Zoom-in smoothness rate (1/s; lower = gentler zoom-in) */
  cameraZoomInSmooth: number;
  /** Zoom-out smoothness rate (1/s; higher = faster widen when cats separate) */
  cameraZoomOutSmooth: number;
  /** Subtle velocity look-ahead lead time (seconds; 0 disables) */
  cameraLookAhead: number;
}

/**
 * Hardware-agnostic control frame for a single simulation step.
 * Future camera/gesture input providers only need to produce this interface.
 */
export interface PlayerControlFrame {
  /**
   * Normalized or raw aim vector. Null when stick/keys are neutral (keeps previous facing).
   * Single-stick rule: whenever `directMoveVector` is non-zero, on-foot facing/aim follows
   * `directMoveVector` (matching keyboard & gamepad controls); `aimVector` can only turn the cat
   * independently when stationary (`directMoveVector` is null/zero).
   */
  aimVector: Vec2 | null;
  /**
   * Direct directional movement vector from keyboard / controller stick or D-pad.
   * Normalized unit vector when held, null when neutral.
   * Undefined when driven purely by gesture / practice bot (keeps impulse + friction physics).
   */
  directMoveVector?: Vec2 | null;
  /**
   * Un-normalized directional input from keyboard (-1..1 per axis) or analog gamepad stick
   * (post-rotation & radial deadzone, magnitude in 0..1), preserving proportional horizontal steering.
   */
  rawMoveVector?: Vec2 | null;
  /** Explicit kayak driver throttle [-1..1] supplied by AI controllers. */
  kayakThrottle?: number;
  /** Explicit kayak driver steering [-1..1] supplied by AI controllers. */
  kayakSteer?: number;
  /** Optional continuous angular turn velocity in rad/s (- = Counterclockwise, + = Clockwise). */
  angularVelocity?: number;
  /** Number of discrete Move button presses since last frame */
  moveTaps: number;
  /** Optional target move speed in px/s from camera walk model: min(move_gain * step_frequency, move_speed_max) */
  gestureMoveSpeed?: number;
  /** Optional live step_frequency in Hz from camera walk detection */
  gestureStepFrequency?: number;
  /** Optional continuous speed ratio [0..1] from camera walk/jog cadence or practice bots */
  gestureSpeedRatio?: number;
  /** Number of discrete Brake button presses since last frame */
  brakeTaps: number;
  /** Optional continuous brake intensity [0..1.5] from squat depth & drop speed */
  gestureBrakeRatio?: number;
  /** Rising-edge Dash press (keyboard/controller) */
  dashPressed?: boolean;
  /** Rising-edge Jump press (keyboard/controller) */
  jumpPressed?: boolean;
  jumpHeld?: boolean;
  rangedLabel?: string;
  pawLabel?: string;
  /** Rising-edge Melee attack press */
  meleePressed: boolean;
  /** Continuous Melee button hold (licks an opened treat stick when nearby) */
  meleeHeld?: boolean;
  /** Rising-edge Toy Spring press */
  dartPressed: boolean;
  /** Hold to aim, release with direction to throw */
  dartHeld?: boolean;
}

export type BindableAction =
  | 'move'
  | 'brake'
  | 'dash'
  | 'jump'
  | 'melee'
  | 'dart'
  | 'up'
  | 'down'
  | 'left'
  | 'right';

export type KeyboardPresetId = 'wasd' | 'arrows';

export type StickRotationMode = 'auto' | 'manual';

export type InputDeviceSelection =
  | { kind: 'keyboard'; preset: KeyboardPresetId }
  | {
      kind: 'gamepad';
      gamepadIndex: number;
      /** Hardware ID remembered across disconnects/replugs so controllers auto-reattach. */
      preferredId?: string;
      /** Friendly display name snapshot shown if the controller is temporarily disconnected. */
      preferredName?: string;
    }
  | { kind: 'unassigned' };

export interface KeyboardBindings {
  up: string;
  down: string;
  left: string;
  right: string;
  move: string;
  brake: string;
  dash: string;
  jump: string;
  melee: string;
  dart: string;
}

export interface GamepadBindings {
  /** Legacy/active gamepad slot mirror (kept in sync with PlayerBindings.device) */
  gamepadIndex: number | null;
  /** 'auto' rotates raw HID single Joy-Cons sideways automatically; 'manual' uses stickRotationRad */
  stickRotationMode: StickRotationMode;
  /** Manual rotation offset in radians for sideways single Joy-Con calibration */
  stickRotationRad: number;
  /** Optional button indices for directional facing (D-pad / sideways face buttons) */
  dpadUp: number | null;
  dpadDown: number | null;
  dpadLeft: number | null;
  dpadRight: number | null;
  /** Action button indices */
  move: number;
  brake: number;
  dash: number;
  jump: number;
  melee: number;
  dart: number;
}

export interface PlayerBindings {
  /** Explicit input device chosen by this player (Keyboard WASD, Keyboard Arrows, or a specific gamepad). */
  device: InputDeviceSelection;
  /** True when the player manually chose Keyboard over available controllers (prevents auto-override). */
  keyboardPinned?: boolean;
  keyboard: KeyboardBindings;
  gamepad: GamepadBindings;
}

export interface InputSettingsBundle {
  keyboardPresets: Record<KeyboardPresetId, KeyboardBindings>;
  players: PlayerBindings[];
}

export type KitchenKind = 'pan' | 'plate' | 'bowl' | 'pillow' | 'can';

export interface KitchenItem {
  waitForRelease?: boolean;
  kind: KitchenKind;
  home: Vec2;
  homeZ: number;
  /** Shared pickup point on the clear front edge of the counter. */
  rackAccess?: Vec2;
  /** Identifies which plate rack this dish belongs to (e.g. 'sink' or 'range') for independent restocking. */
  rackId?: string;
  /** Optional pillow colour accent index (0..2) so bedroom pillows have cozy variety. */
  variant?: number;
  /** Last pillow impact burst position & timer (plays 3D feather cloud even while state returns to 'ready'). */
  puffPos?: Vec2;
  puffZ?: number;
  puffAge?: number;
  pos: Vec2;
  z: number;
  state: 'ready' | 'held' | 'windup' | 'air' | 'broken' | 'opened';
  precision: boolean;
  /** 0..1 throw charge level for held tosses (extends throw range). */
  charge?: number;
  /** Thrower's height at release; drives the high-ground damage bonus. */
  launchZ?: number;
  homingTurnedRad: number;
  groundBurst: boolean;
  speed: number;
  age: number;
  owner: PlayerId | null;
  angle: number;
  vz: number;
  /** Remaining food fraction [0..1] for edible items like cat cans. */
  foodAmount: number;
}

export interface PlayerTunnelState {
  tunnelId: string;
  fromEnd: 'a' | 'b';
  /** Normalized transit progress [0..1] along the tunnel curve */
  progress: number;
  duration: number;
}

export interface PlayerState {
  bath?: ReturnType<typeof import('./maps/bathroom').bathState>;
  backyard?: import('../maps/backyard').BackyardWetState;
  snowBackyard?: import('./maps/snowBackyard').SnowBackyardPlayerState;
  waterpark?: import('../maps/waterpark').WaterParkPlayerState;
  treehouse?: import('./maps/treehouse').PlayerTreehouseState;
  kitchenItem: KitchenItem | null;
  itemFollowThrough: number;
  rangedLabel?: string;
  pawLabel?: string;
  id: PlayerId;
  name: string;
  isAi: boolean;
  aiDifficulty: AiDifficulty | null;
  /** Team Battle side (null in free-for-all modes) */
  team: TeamId | null;
  breed: CatBreed;
  color: string;
  accentColor: string;
  pos: Vec2;
  vel: Vec2;
  /** Self-propelled velocity for direct keyboard/controller movement (separate from knockback) */
  selfVel: Vec2;
  /** External knockback velocity that decays independently when controlMomentum is 0 */
  knockbackVel: Vec2;
  /** Smoothed stride impulse reservoir so discrete Move taps accelerate smoothly without 1-frame stutter */
  impulsePool: Vec2;
  /** Vertical elevation of the cat's paws above floor level (world units) */
  z: number;
  /** Vertical velocity (world units/sec) */
  vz: number;
  /** Supporting surface elevation directly beneath the cat (0 = floor, >0 = furniture top) */
  groundZ: number;
  /** Current feline jump biomechanics phase */
  jumpPhase: 'grounded' | 'crouch' | 'airborne' | 'land';
  /** Remaining pre-jump anticipation crouch time (seconds) */
  jumpCrouchTimer: number;
  /** Remaining landing shock-absorption squash time (seconds) */
  jumpLandTimer: number;
  /** Remaining cooldown before next jump can start (seconds) */
  jumpCooldownTimer: number;
  /** Subtle forward horizontal boost applied at takeoff when leaping onto nearby furniture */
  jumpLaunchBoost: Vec2;
  /** Committed ballistic horizontal velocity while airborne (prevents mid-air "flying" steering) */
  jumpAirVel: Vec2;
  /** Target takeoff vertical speed computed for the current crouch -> vault */
  pendingJumpVz: number;
  /** Locked landing target position for the current realistic cat jump */
  jumpTargetPos: Vec2;
  /** Locked landing target elevation (0 = floor, >0 = furniture surfaceHeight) */
  jumpTargetZ: number;
  /** Total ballistic flight duration for the current jump (seconds) */
  jumpAirDuration: number;
  /** Elapsed time in current airborne jump arc (seconds) */
  jumpAirElapsed: number;
  /** Effective gravity (u/s²) solved for the current targeted jump parabola (0 = default config gravity) */
  jumpAirGravity: number;
  /** Height of any low backrest/barrier being vaulted over during the current jump (0 = none) */
  jumpVaultHeight: number;
  radius: number;
  facingAngle: number; // radians

  hp: number;
  /** Per-cat maximum HP (global config.maxHp * breed hp multiplier) */
  maxHp: number;
  /** Cat Energy (0..maxEnergy); drains linearly over time and scales speed & attack */
  energy: number;
  /** Per-cat maximum Energy (BASE_MAX_ENERGY * breed energy multiplier) */
  maxEnergy: number;
  wins: number;

  // Treat / feeder bowl eating state
  isEating: boolean;
  eatingTreatId: number | null;
  /** True when actively munching kibble from the automatic feeder bowl */
  eatingFeeder: boolean;
  /** True when actively eating from a cat can (held or opened on ground) */
  eatingCan: boolean;
  /** Active plush cat-tunnel transit state (null when outside tunnels) */
  tunnelState: PlayerTunnelState | null;
  /** Remaining cooldown (s) before the cat can re-enter a cat tunnel */
  tunnelCooldown: number;
  /** Remaining post-tunnel pounce speed boost (s) */
  tunnelBoostTimer: number;
  /** Remaining cooldown (s) before triggering a bouncy hammock again */
  trampolineCooldown: number;
  /** Advances at ~4 cycles/sec while eating to drive tongue & head animation */
  eatPhase: number;
  /** Grace timer so both holding and rapid-tapping melee feel smooth while eating */
  eatHoldGraceTimer: number;
  eatLickSoundTimer: number;
  eatLickParticleTimer: number;
  fullNoticeCooldown: number;
  emptyNoticeCooldown: number;

  // Tap-frequency & turn-rate tracking
  moveTapTimestamps: number[];
  brakeTapTimestamps: number[];
  currentMoveFreq: number; // live Hz for UI/physics
  currentBrakeFreq: number;
  currentTurnRate: number; // rad/s (- = CCW, + = CW)
  gestureBrakeAudioCooldown: number;
  gestureStepDustTimer: number;
  directStepAudioTimer: number;

  // Dash & combat cooldowns & visual states
  dashTimer: number;
  dashCooldownTimer: number;
  dashDir: Vec2;
  meleeCooldownTimer: number;
  /** Melee strike lifecycle: brief windup -> active hit window -> recovery freeze -> idle */
  meleePhase: 'idle' | 'windup' | 'active' | 'recover';
  /** Remaining time (s) in the current meleePhase */
  meleePhaseTimer: number;
  /** Prevents a single active swing from dealing damage or clashing more than once */
  meleeHitDealt: boolean;
  /** Tracks which player IDs have already been hit by the current active swing (for multi-target brawls) */
  meleeHitTargets: PlayerId[];
  /** Recent bare-paw melee hits received (for 1.0s multi-attacker anti-focus damage scaling) */
  recentClawHits: Array<{ attackerId: PlayerId; at: number }>;
  /** Remaining window (s) during which being launched by a map item/mechanic turns this cat into a bowling ball against clustered teammates */
  bowlingTimer: number;
  /** Attacker credited if this launched cat bowls over a clustered teammate */
  bowlingAttackerId: PlayerId | null;
  /** Teammate IDs already bowled over during the current knockback launch */
  bowlingHitIds: PlayerId[];
  /** Brief stagger after taking a melee hit (cancels un-active melee windup) */
  hitstunTimer: number;
  /** Full stun duration (s) — locks all movement & actions (e.g., hit by a shattered falling prop) */
  stunTimer: number;
  /** Brief voluntary-movement lock during melee hit/clash knockback so both cats cleanly separate */
  knockbackLockTimer: number;
  /** Remaining window (s) after a pillow launch during which slamming a solid obstacle triggers Wall Splat */
  pillowKnockbackTimer: number;
  /** Player who applied the active pillow launch (for Wall Splat kill/damage credit) */
  pillowKnockbackAttackerId: PlayerId | null;
  /** Per-victim cooldown (s) between pillow Wall Splats to prevent infinite corner stunlocks */
  pillowWallSplatCooldown: number;
  /** Lifetime counter incremented on each pillow Wall Splat (drives comic HUD callouts) */
  pillowWallSplatCount: number;
  dartCooldownTimer: number;
  /** Time since pressing Spring. Zero after throwing or cancelling. */
  springHoldTime: number;
  /** Current non-neutral stick direction during precision aim. */
  springAim: Vec2 | null;
  /** Last non-neutral stick direction while aiming; survives a short stick release. */
  aimMemory: Vec2 | null;
  /** Remaining time (s) the remembered aim direction stays valid. */
  aimMemoryTimer: number;
  /** Remaining time (s) of post-throw movement protection. */
  throwMoveLockTimer: number;
  /** Launch direction of the last throw; a deliberate stick change ends the protection. */
  throwMoveLockDir: Vec2 | null;
  /** Carried Toy Springs (starts at 2 per round, max 3; picked up off the floor on touch) */
  springs: number;
  /** Brief flash timer on the overhead spring pips when pressing Spring with 0 springs */
  emptySpringFlashTimer: number;
  emptySpringNoticeCooldown: number;
  hurtFlashTimer: number;
  invulnTimer: number;

  // Independent timers let Pico's team rally and Nine Lives coexist.
  zoomiesTimer: number;
  zoomiesDuration: number;
  /** Active Zoomies Fury bonus percentage (e.g. 30 for Tome/Pico self, 20 for Pico teammate rally) */
  zoomiesBonusPct: number;
  shieldTimer: number;
  shieldDuration: number;
  /** Brief flash timer when Nine Lives Shield reduces an incoming hit */
  shieldBlockTimer: number;

  // Timed Meowgic Tome: Healing Pack reserve (expires after tomeHealPackDuration if not used up)
  healPackRemaining: number;
  healPackMax: number;
  healPackTimer: number;
  healPackDuration: number;
  // Persistent Meowgic Tome: Mega Shot explosive charges (never expires until fully spent)
  megaShotCharges: number;
  megaShotMax: number;
  /** Brief flash timer (s) after spending a Mega Shot charge for HUD pop feedback */
  megaShotSpendTimer: number;
  /** Slot index (0..megaShotMax-1) of the most recently spent Mega Shot charge */
  megaShotSpendSlot: number;
  /** True while the cat is grooming (itself or a teammate) to gradually heal HP */
  isHealing: boolean;
  /** Teammate id currently being licked to heal, or null when self-grooming / not healing */
  healTargetId: PlayerId | null;
  /** Advances continuously (~3.2 cycles/sec) while self-licking to drive grooming & face-wash animation */
  healPhase: number;
  /** Which front paw (-1 = left, +1 = right) is currently raised for self-grooming */
  healGroomSide: -1 | 1;
  healSoundTimer: number;
  healParticleTimer: number;
  healNoticeCooldown: number;
  /** How long the Paw button has been held (drives hold-to-groom) */
  pawHoldTimer: number;

  // Teammate Revive (walk near a downed teammate to auto-lick for 6s in 2v2 / 8s in 3v3+ -> revives at 50% HP & 50% Energy)
  /** Downed teammate ID this cat is currently licking to revive, or null */
  reviveTargetId: PlayerId | null;
  /** Normalized revive progress [0..1] on a downed cat while being licked by a teammate */
  reviveProgress: number;
  /** Living teammate ID currently licking this downed cat, or null */
  revivedById: PlayerId | null;
  /** Advances continuously (~2.7 beats/sec) while reviving to drive ally-licking animation */
  revivePhase: number;
  /** Entry grace timer (s) so residual approach movement doesn't immediately cancel revive */
  reviveGraceTimer: number;
  /** Brief lockout (s) after interruption or manual cancel before auto-revive re-engages */
  reviveCooldownTimer: number;
  /** Cadence timer (s) for rhythmic revive lick + rising harmonic chime SFX */
  reviveSoundTimer: number;
  /** Cadence timer (s) for rising golden-mint revive sparkles */
  reviveParticleTimer: number;
  /** Brief red-flash timer (s) on a downed cat when its revive is interrupted by an attack */
  reviveInterruptFlashTimer: number;
  /** Brief golden-bloom timer (s) right after this cat finishes reviving */
  reviveCompleteFlashTimer: number;
  /** Monotonic counter incremented when a revive on/by this cat is interrupted by an attack */
  reviveInterruptCount: number;
  /** Monotonic counter incremented each time this cat completes a revive */
  reviveCompleteCount: number;

  // Cat skill (meter fills over the round; hold Jump when full)
  /** 0..100; resets every round */
  skillMeter: number;
  /** How long Jump has been held with a full meter (charges the skill) */
  skillChargeTimer: number;
  /** Jump was pressed at full meter: release early to jump, hold to cast */
  skillPending: boolean;
  /** Active skill, or null */
  skillActive: CatSkillKind | null;
  /** Seconds elapsed since the active skill started */
  skillTimer: number;
  /** Total duration of the active skill */
  skillDuration: number;
  /** Increments on every hairball heave (renderer uses it to time mouth launches) */
  skillHeaveCount: number;
  /** Seconds since the most recent heave (drives the heave body pulse) */
  skillHeaveAge: number;
  /** Per-opponent damage this cast. Hairball Storm counts pre-shield damage toward its cap. */
  skillDamageDealt: number[];
  /** Brief immunity after being hit by a hairball (prevents overlapping double hits) */
  hairballImmuneTimer: number;
  /** Remaining slow (sticky fur) after a hairball hit */
  hairballSlowTimer: number;
  /** Remaining brief slow after being caught in a shattered Yolo Shadow Clone's burst smoke */
  shadowSmokeSlowTimer: number;
  /** Visual: a hairball stuck on the cat's head like a hat (seconds left) */
  hairballHatTimer: number;

  // Maki's Scaredy Pee
  /** Seconds since this cat last got scared into peeing (99 = not recently; drives the pee pose) */
  peeTimer: number;
  /** Increments on every scared pee (renderer/overlay detect fresh ones) */
  peeCount: number;
  /** Bladder refill: no new puddle until this reaches 0 */
  peeCooldown: number;
  /** > 0 while standing in an opponent's pee (slow + soggy-paw visuals) */
  peeSoakTimer: number;
  /** Cumulative pee damage taken this round (overlay shows it apart from normal hits) */
  peeDamageTotal: number;
  /** Cumulative environmental loss, excluded from combat hit feedback. */
  boundaryDamageTotal: number;

  // Maodie's Hissteria
  /** > 0 while this cat's directional controls are reversed (seconds left) */
  reversedTimer: number;
  /** Full length of the current reversal (for countdown rings) */
  reversedDuration: number;
  /** Increments every time this cat gets hissed at (renderer/overlay detect fresh hits) */
  hissedCount: number;

  // Mocha's Scratcher Rampage
  /** Increments on every scratcher hit landed on this cat (renderer/overlay detect fresh BONKs) */
  bonkedCount: number;

  // Hana's Laser Pointer (caster side)
  /** Where the red dot is (only meaningful while this cat's laser is on) */
  laserDot: Vec2;
  /** The red dot's velocity (px/s) */
  laserDotVel: Vec2;
  /** Surface height under the dot (floor 0, sofa seat, ...) */
  laserDotZ: number;
  /** Remaining flick cooldown (s) */
  laserFlickCooldown: number;
  /** Increments on every flick (VFX streak) */
  laserFlickCount: number;

  // Hana's Laser Pointer (victim side)
  /** Whose red dot this cat is chasing (null = free) */
  laserHookedBy: PlayerId | null;
  /** 0..1 mash-to-break-free meter */
  laserStruggle: number;
  /** > 0 after mashing free: ignores the dot */
  laserImmuneTimer: number;
  /** > 0 while dazed after a crash */
  laserDazeTimer: number;
  /** Seconds of uninterrupted sprinting (a crash needs a proper run-up) */
  laserRunUp: number;
  /** Seconds into the current pounce (< 0 = not pouncing) */
  laserPounceT: number;
  /** Rest before the next pounce */
  laserPounceRest: number;
  /** > 0 while looking around for the vanished dot */
  laserLostTimer: number;
  /** Event counters (renderer/overlay/audio detect fresh ones) */
  laserHookCount: number;
  laserFreeCount: number;
  laserCrashCount: number;
  laserPounceCount: number;

  // Coco's Bunny Kick
  /** Active phase of Coco's Bunny Kick skill */
  bunnyKickPhase: BunnyKickPhase;
  /** Seconds elapsed in the current Bunny Kick phase */
  bunnyKickPhaseTimer: number;
  /** Opponent Coco locked onto or is actively grappling */
  bunnyKickTarget: PlayerId | null;
  /** Increments on every rapid belly-kick hit (VFX + callouts detect fresh kicks) */
  bunnyKickCount: number;
  /** Increments when the finale double-leg shove launches the victim */
  bunnyKickLaunchCount: number;
  /** Increments when Coco misses the pounce and flops into kicking empty air */
  bunnyKickWhiffCount: number;
  /** Who currently has this cat pinned in a Bunny Kick grapple, or null */
  bunnyGrabbedBy: PlayerId | null;
  /** Seconds since this cat last took a Bunny Kick thump (drives recoil jolt) */
  bunnyKickHitAge: number;

  // Didi's Space Heater
  /** > 0 while this cat is basking in a friendly Space Heater circle (visual warmth glow) */
  heaterWarmTimer: number;
  /** Increments periodically while receiving HP or Energy inside a friendly Space Heater */
  heaterPulseCount: number;
  /** Cumulative HP restored by friendly Space Heaters this round */
  heaterHealedTotal: number;

  // Momo's Vacuum Ride
  /** Increments on every Roomba bumper ram hit (VFX, bumper recoil & callouts detect fresh bonks) */
  roombaBumpCount: number;
  /** Seconds since the last Roomba bumper impact (drives physical front-bumper spring recoil & LED flash) */
  roombaBumpAge: number;
  /** Increments when a Water Balloon short-circuits Momo's Roomba */
  roombaZapCount: number;

  /** Last skill this cat cast and seconds since (banner keeps playing after short skills end) */
  lastSkillCast: CatSkillKind | null;
  skillCastAge: number;
}

export type BunnyKickPhase = 'none' | 'wiggle' | 'pounce' | 'kick' | 'whiff' | 'launch' | 'recover';

export type CatSkillKind =
  | 'hairball-storm'
  | 'scare-pee'
  | 'hissteria'
  | 'scratcher-rampage'
  | 'laser-pointer'
  | 'bunny-kick'
  | 'zoomies-yowl'
  | 'space-heater'
  | 'shadow-clones'
  | 'roomba-ride';

/** Didi's mini red-glowing parabolic Space Heater: warms & restores HP + Energy to Didi & allies in range */
export interface SpaceHeaterEntity {
  id: number;
  ownerId: PlayerId;
  pos: Vec2;
  /** Surface height under the heater (0 = floor) */
  z: number;
  /** Initial facing direction of the parabolic reflector dish (radians) */
  facingAngle: number;
  /** Warmth circle radius (px) */
  radius: number;
  /** Seconds elapsed since switched on */
  timer: number;
  /** Total active duration (s) */
  duration: number;
}

/** One AI-driven decoy spawned by Yolo's Shadow Clones skill. */
export interface ShadowCloneState {
  id: number;
  ownerId: PlayerId;
  /** Clone slot (0 or 1) for stable flanking & 3D rig pooling */
  slot: 0 | 1;
  /** True fragile HP (overhead bar displays `state.hp`, mirrored from the real Yolo) */
  realHp: number;
  maxRealHp: number;
  alive: boolean;
  /** Seconds since spawn */
  age: number;
  /** Preferred flank side (-1 left, +1 right) so the two clones fan out naturally */
  flankSign: -1 | 1;
  /** Periodic slight strafe/hesitation seed so clone movement feels player-like */
  aiPhase: number;
  /** Brief timer for periodic fake pauses / direction shifts */
  aiDecisionTimer: number;
  aiPauseTimer: number;
  /**
   * Full PlayerState-compatible mirror for 3D rendering (`PlushCat3D`) and overhead HUD (`Overlay2DHud`).
   * Its `hp`, `energy`, `springs`, timed buffs, `skillActive`, etc. mirror the owner every tick so
   * opponents cannot tell real Yolo from a clone by inspecting the status bar or 3D accessories.
   */
  state: PlayerState;
}

/** Expanding dark-smoke + golden-spark burst when Yolo splits into shadow clones or a clone pops. */
export interface ShadowPoofEvent {
  id: number;
  ownerId: PlayerId;
  pos: Vec2;
  z: number;
  timer: number;
  duration: number;
  /** 'split' on cast emergence, 'pop' when shattered into damaging burst smoke, 'fade' on peaceful expiry */
  kind: 'split' | 'pop' | 'fade';
  /** Burst AOE radius (px) for 'pop' shockwave & smoke ring visualization */
  radius?: number;
  /** Whether a 'pop' smoke burst caught at least one enemy cat */
  hit?: boolean;
}

/** Expanding 360° sound-wave ring from Pico's Zoomies Yowl (visual; buff lands on beat 2) */
export interface YowlWave {
  id: number;
  ownerId: PlayerId;
  pos: Vec2;
  z: number;
  /** Outer expansion radius (px) */
  radius: number;
  timer: number;
  duration: number;
  /** False on beat 1, true on the huge beat 2 team-rally burst */
  rally: boolean;
}

/** The finale ground slam of Mocha's Scratcher Rampage (visual shockwave; the hit is instant) */
export interface SlamWave {
  id: number;
  ownerId: PlayerId;
  pos: Vec2;
  z: number;
  /** Facing angle of the slammer (the scratcher's broken half flies off this way) */
  angle: number;
  radius: number;
  timer: number;
  duration: number;
  hit: boolean;
}

/** The sound-wave cone of a hiss (visual; the hit is resolved instantly) */
export interface HissWave {
  id: number;
  ownerId: PlayerId;
  pos: Vec2;
  z: number;
  /** Facing angle of the cone center */
  angle: number;
  radius: number;
  timer: number;
  duration: number;
  /** Whether it hit anyone */
  hit: boolean;
}

/** A puddle from Maki's Scaredy Pee: hurts opponents standing in it until it dries */
export interface PeePuddle {
  id: number;
  ownerId: PlayerId;
  /** Center of the puddle */
  pos: Vec2;
  /** Surface height under the puddle (0 = floor) */
  z: number;
  /** Full-size damage radius */
  radius: number;
  /** Seconds since the stream started */
  timer: number;
  /** Seconds until it has fully dried */
  duration: number;
  /** Small random seed for shape variety */
  seed: number;
}

/** One hairball from Milky's Hairball Storm: falls from the sky, telegraphed by a growing shadow */
export interface HairballEntity {
  id: number;
  ownerId: PlayerId;
  /** Landing spot */
  pos: Vec2;
  /** Surface height at the landing spot (0 = floor) */
  landZ: number;
  /** Seconds since spawn */
  timer: number;
  /** Seconds from spawn to impact */
  fallDuration: number;
  /** Hit radius around the landing spot */
  radius: number;
  damage: number;
  knockback: number;
  mega: boolean;
  /** Rare joke item (hair tie) instead of a fuzzy ball — visual only */
  oddity: boolean;
  /** Set once it has landed; it then lingers briefly for the bounce animation */
  landed: boolean;
  /** Seconds since landing */
  landedTimer: number;
  /** Small random seed for visual variety */
  seed: number;
}

/** Splat left behind by a landed hairball (visual only) */
export interface HairballSplat {
  id: number;
  pos: Vec2;
  z: number;
  radius: number;
  timer: number;
  duration: number;
  seed: number;
}

export interface DartProjectile {
  id: number;
  ownerId: PlayerId;
  color: string;
  pos: Vec2;
  /** Elevation above floor level (world units) */
  z: number;
  /** Shooter ground/perch elevation at launch (used so high-ground shots cleanly clear short solids) */
  launchZ?: number;
  /** Vertical velocity (world units/s) for 3D flight arcs and coil pitch */
  vz: number;
  /** Locked target elevation computed at launch (auto-pitched for furniture, does not chase mid-air jumps) */
  targetZ: number;
  /** Horizontal flight distance over which the spring reaches targetZ */
  elevationDist: number;
  vel: Vec2;
  angle: number;
  /** Cumulative mid-flight homing angle applied so far (radians) */
  homingTurnedRad: number;
  precision: boolean;
  /** 0..1 throw charge level for held throws (extends range & boosts Toy Spring homing). */
  charge?: number;
  powerShot?: boolean;
  /** True for oversized explosive projectiles launched by a Mega Shot pickup. */
  megaShot?: boolean;
  /** True for Bubble Bathroom water gun jets. */
  waterJet?: boolean;
  /** True for hand-packed Snowy Backyard snowballs (no bounce, splat into snow particles). */
  snowball?: boolean;
  /** True for Water Park kayak-mounted high-pressure water gun jets. */
  waterParkJet?: boolean;
  /** Linear & torque impulse magnitude applied to a struck kayak hull. */
  kayakImpulse?: number;
  distanceTraveled: number;
  maxRange: number;
  damage: number;
  radius: number;
  /** Wall ricochets left before the spring flops to the floor */
  bouncesLeft: number;
  /** True once the spring has ricocheted at least once (it can then hit its thrower) */
  hasBounced: boolean;
  /** Seconds since the last ricochet (drives the boing squash animation) */
  sinceBounce: number;
  stuckTimer: number; // > 0 while the landed spring wobbles on the floor
  /** True once the spring has landed on the floor/furniture and can be picked up on touch */
  grounded: boolean;
  /** False only for bonus multi-shot fan springs (dartCount > 1) so total ammo stays conserved */
  collectible: boolean;
  /** Brief settle delay after landing before a cat can auto-pickup this spring */
  pickupDelay: number;
  /** Seconds spent resting on the floor (drives gentle idle rock & pickup halo) */
  groundAge: number;
  /** Short bounce/scatter velocity when popped off a hit cat, bomb, or box */
  scatterVel: Vec2;
  alive: boolean;
}

export interface BombEntity {
  id: number;
  pos: Vec2;
  radius: number;
  spawnAnimTimer: number;
  pulsePhase: number;
}

export type TreatFlavor = 'salmon' | 'tuna' | 'chicken';

export interface TreatStickEntity {
  id: number;
  pos: Vec2;
  /** Orientation on the floor in radians (+angle points toward the tear-open puree tip) */
  angle: number;
  radius: number;
  flavor: TreatFlavor;
  /** Must be melee-attacked first to tear open before cats can lick it */
  opened: boolean;
  /** Remaining food amount in 1:1 Energy units (starts at maxAmount, drops to 0) */
  amount: number;
  /** Initial food capacity of this treat stick in 1:1 Energy units */
  maxAmount: number;
  spawnAnimTimer: number;
  openAnimTimer: number;
  pulsePhase: number;
  /** Number of cats actively licking this treat stick on the current step */
  activeEaters: number;
}

export interface AutomaticFeederEntity {
  /** World-space center of the automatic feeder tower */
  pos: Vec2;
  /** Direction the dispenser chute & bowl face (radians) */
  facingAngle: number;
  /** World-space center of the food bowl in front of the feeder */
  bowlPos: Vec2;
  /** Solid collider radius of the feeder body */
  bodyRadius: number;
  /** Outer radius of the food bowl */
  bowlRadius: number;
  /** Time remaining (seconds) until the next food release */
  timer: number;
  /** Configured seconds between releases */
  interval: number;
  /** Accumulated food currently in the bowl (1:1 Energy units, 0..maxAmount) */
  amount: number;
  /** Maximum food the bowl can accumulate (1:1 Energy units) */
  maxAmount: number;
  /** Active food-release animation remaining time (seconds; > 0 while pouring) */
  dispenseTimer: number;
  /** Total duration of a single dispense animation (seconds) */
  dispenseDuration: number;
  /** Food units still pouring into the bowl during the active release animation */
  dispensePendingFood: number;
  /** Monotonic counter incremented each time a release begins */
  dispenseCount: number;
  /** True when the bowl is at max capacity and the timer pauses until food is eaten */
  isFull: boolean;
  /** Number of cats currently eating from the bowl on this step */
  activeEaters: number;
  /** Brief flash/rattle timer when a cat tries to eat from an empty bowl */
  emptyClinkTimer: number;
  /** Continuous animation phase for subtle glow rings */
  pulsePhase: number;
}

export interface FoodNoticeEvent {
  id: number;
  playerId: PlayerId;
  pos: Vec2;
  z?: number;
  text: string;
  kind: 'empty' | 'finished';
  timer: number;
  duration: number;
}

export interface SlashEffect {
  ownerId: PlayerId;
  /** Optional Shadow Clone ID when a clone swings instead of the real player */
  cloneId?: number;
  /** 'pillow' suppresses claw slash marks & claw trails while keeping the swing animation */
  kind?: 'claw' | 'pillow';
  pos: Vec2;
  z: number;
  angle: number;
  arcRad: number;
  range: number;
  color: string;
  timer: number;
  duration: number;
}

export interface ClashEffect {
  pos: Vec2;
  z: number;
  timer: number;
  duration: number;
}

export interface ExplosionEffect {
  pos: Vec2;
  /** Optional elevation (world units) for elevated Mega Shot shockwaves */
  z?: number;
  radius: number;
  timer: number;
  duration: number;
  /** 'water' (default) for water balloon splashes; 'mega' for fiery Mega Shot AOE shockwaves */
  kind?: 'water' | 'mega';
}

export type CatBuffKind = 'zoomies' | 'nine-lives' | 'healing-pack' | 'mega-shot';

export interface BreakableBoxEntity {
  id: number;
  pos: Vec2;
  /** Optional surface elevation (world units) for elevated Treehouse canopy mystery boxes */
  z?: number;
  radius: number;
  angle: number;
  spawnAnimTimer: number;
  pulsePhase: number;
  /** Whirlpool risk-reward mystery box tier: 1 = outer standard, 2 = mid rare (2x buffs), 3 = inner jackpot (3x buffs)! */
  rewardTier?: 1 | 2 | 3;
}

export type PushablePropKind = 'water-cup' | 'remote' | 'coffee-mug';

export interface PushablePropEntity {
  id: number;
  kind: PushablePropKind;
  /** Which furniture obstacle index in arena.obstacles this prop sits on */
  surfaceIndex: number;
  pos: Vec2;
  vel: Vec2;
  /** Elevation above floor (starts at furniture surfaceHeight, drops to 0 when pushed off) */
  z: number;
  vz: number;
  /** Horizontal orientation in radians */
  angle: number;
  /** Tumble tilt / spin while sliding or falling off furniture */
  tiltX: number;
  tiltZ: number;
  spinRate: number;
  radius: number;
  state: 'on-surface' | 'falling';
  /** Number of melee swats received on the surface (guarantees edge-clear on repeated swats) */
  swatCount: number;
  /** Player who last swatted this prop (receives the random buff if it shatters successfully) */
  lastSwattedBy: PlayerId | null;
  hitFlashTimer: number;
  spawnAnimTimer: number;
  pulsePhase: number;
  /** Cached direction unit vector toward the nearest open drop edge for visual cues */
  nearestEdgeDir: Vec2;
}

export interface MagicTomeEntity {
  id: number;
  pos: Vec2;
  vel: Vec2;
  z: number;
  vz: number;
  groundZ: number;
  radius: number;
  /** Brief pop-out reveal delay before cats can absorb it */
  pickupDelay: number;
  bobPhase: number;
  spawnAnimTimer: number;
}

export interface BuffPickupEvent {
  id: number;
  playerId: PlayerId;
  buff: CatBuffKind;
  pos: Vec2;
  z: number;
  timer: number;
  duration: number;
}

export interface PropBreakEvent {
  id: number;
  kind: 'box' | PushablePropKind;
  pos: Vec2;
  z: number;
  droppedTome: boolean;
  /** Buff granted directly on break/shatter, or null when unlucky */
  grantedBuff: CatBuffKind | null;
  /** Player credited with breaking the box / knocking off the prop */
  playerId?: PlayerId;
  /** Number of ground enemies struck by a falling furniture prop impact */
  hitCount?: number;
  timer: number;
  duration: number;
}

export interface ShieldBlockEvent {
  id: number;
  playerId: PlayerId;
  pos: Vec2;
  z: number;
  timer: number;
  duration: number;
}

export interface Particle {
  pos: Vec2;
  z?: number;
  vel: Vec2;
  radius: number;
  color: string;
  alpha: number;
  timer: number;
  duration: number;
}
