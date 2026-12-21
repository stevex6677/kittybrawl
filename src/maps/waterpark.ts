import { circleIntersectsRect, outsideArena, segmentIntersectsRect, WALL_THICKNESS } from '../arena';
import type { ArenaMap, PlayerId, PlayerState, RectObstacle, TeamId, Vec2 } from '../types';

export interface DockZone {
  side: 0 | 1;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top walkable plank elevation above waterline (z = 0). */
  surfaceHeight: number;
  /** Water-facing X coordinate where kayaks moor. */
  waterEdgeX: number;
  /** Outward facing angle from the dock into the lake (0 for left dock, PI for right dock). */
  outAngle: number;
}

/** Elevated northern upper pool whose south cliff forms a one-way plunging waterfall! */
export interface WaterfallPoolZone {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Water surface elevation above lower lagoon (z = 0). */
  elevation: number;
  /** South lip Y coordinate (= y + h) where boats plunge off into the lower splash basin. */
  dropEdgeY: number;
  /** Gentle southward drift inside the upper pool toward the waterfall lip (px/s^2). */
  currentAccel: number;
}

/** Anti-gravity upward rapid flume climbing smoothly from lower lagoon (0) to upper pool (topElevation). */
export interface RapidRampZone {
  side: 'left' | 'right';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Unit vector pointing uphill into the upper pool (+1,0 for left ramp; -1,0 for right ramp). */
  dirX: number;
  dirY: number;
  topElevation: number;
  /** Strong upward water-jet current acceleration carrying boats up to the waterfall head! */
  accel: number;
  /** Extra top-speed bonus while riding uphill. */
  speedBonus: number;
}

/** Directional rapid boost lane on the lagoon surface (speeds up with flow, slows against flow). */
export interface RapidCurrentZone {
  x: number;
  y: number;
  w: number;
  h: number;
  dirX: number;
  dirY: number;
  accel: number;
  speedBonus: number;
  elevation: number;
}

export interface WhirlpoolConfig {
  center: Vec2;
  /** Outer rim of the visible sunken funnel basin (beyond this, water is flat z = 0). */
  outerRadius: number;
  /** Middle cruising orbit radius where giant inflatable rubber ducks orbit. */
  midRadius: number;
  /** Inner steep throat radius where suction ramps up sharply. */
  innerRadius: number;
  /** Vortex eye capture radius triggering underwater swirl -> geyser ejection. */
  eyeRadius: number;
  /** Maximum downward depth at the center of the funnel (positive value, yields z = -funnelDepth). */
  funnelDepth: number;
  /** Peak tangential current acceleration (px/s^2) in the mid/inner ring. */
  tangentialAccel: number;
  /** Peak inward radial suction acceleration (px/s^2) near the inner throat. */
  inwardAccel: number;
  /** Extra top speed bonus when riding the vortex current. */
  speedBonus: number;
  /** Half-cycle duration (s) before reversing vortex direction. */
  cyclePeriod: number;
  /** Calm reversal warning window duration (s) at the end of each half-cycle. */
  calmDuration: number;
  /** Spin-up transition duration (s) at the start of each reversed half-cycle. */
  spinUpDuration: number;
  /** Number of orbiting giant inflatable rubber ducks (3 small, 4 large). */
  duckCount: number;
  /** Solid cover collision radius of each inflatable duck. */
  duckRadius: number;
  /** Nominal angular speed of orbiting ducks (rad/s) at full flow. */
  duckAngularSpeed: number;
}

export interface WhirlpoolDuckEntity {
  id: number;
  orbitAngle: number;
  orbitRadius: number;
  pos: Vec2;
  /** Visual heading smoothly aligned along swimming tangent (turns 180° during reversal!). */
  facingAngle: number;
  radius: number;
  /** Cute visual accessory variant (0 = sunglasses, 1 = sailor cap, 2 = float ring, 3 = hibiscus). */
  variant: 0 | 1 | 2 | 3;
  /** Spring-damper jelly squash deformation when bumped by a kayak or water jet. */
  squash: number;
  squashVel: number;
  hitFlash: number;
  bobPhase: number;
}

export interface WhirlpoolRuntimeState {
  cycleTime: number;
  /** +1 = clockwise (screen XY), -1 = counter-clockwise. */
  direction: 1 | -1;
  /** Smooth signed flow factor in [-1..+1]. */
  flowSigned: number;
  /** Smooth unsigned flow intensity in [0..1]. */
  flowStrength: number;
  /** Continuous integrated swirl phase (rad) for seamless reversal animation with zero phase jump. */
  swirlPhase: number;
  /** True during the calm amber-beacon warning window right before vortex reversal. */
  warningActive: boolean;
  /** 0..1 progress through the warning window. */
  warningProgress: number;
  /** Active center crystal geyser eruption timer (s). */
  geyserTimer: number;
  geyserDuration: number;
  /** Monotonic counter incremented on each direction flip (for audio cues). */
  reversalCount: number;
  /** Dynamic orbiting giant inflatable rubber ducks. */
  ducks: WhirlpoolDuckEntity[];
}

export interface WaterParkArenaConfig {
  docks: [DockZone, DockZone];
  /** Elevated upper waterfall terrace pool on the north side (Water Park lagoon). */
  waterfallPool?: WaterfallPoolZone;
  /** Twin symmetric anti-gravity upward rapid ramps feeding the waterfall pool's west & east sides. */
  ramps: RapidRampZone[];
  /** High-speed express rapid current lanes across the lower lagoon. */
  rapids: RapidCurrentZone[];
  /** Giant sunken central whirlpool configuration (Whirlpool Water Park). */
  whirlpool?: WhirlpoolConfig;
  /** Candidate open-lake centers where the Automatic Fish School can surface. */
  schoolSpots: Vec2[];
  /** Playable lake bounds inside the floating orange-and-white buoy boundary line. */
  buoyInset: number;
}

export type KayakSeat = 'driver' | 'gunner';
export type PaddleMode = 'idle' | 'forward' | 'reverse' | 'turn-left' | 'turn-right';

export interface KayakEntity {
  id: number;
  /** Home dock side (0 = Left / Red, 1 = Right / Blue). */
  homeSide: 0 | 1;
  homePos: Vec2;
  homeAngle: number;
  pos: Vec2;
  vel: Vec2;
  /** Vertical water/air elevation (0 = lower lagoon, pool.elevation = upper terrace, >0 mid-plunge). */
  z: number;
  /** Vertical velocity during a waterfall plunge arc. */
  vz: number;
  /** Remaining duration (s) while airborne/plunging off the waterfall cliff. */
  plungeTimer: number;
  /** Remaining surfing speed-boost duration (s) after splashing down from the waterfall! */
  plungeBoostTimer: number;
  /** True while riding an upward rapid ramp or express rapid current lane (boosts speed & water refill). */
  inRapid: boolean;
  /** True while actively climbing one of the two anti-gravity upward rapid ramps. */
  onRamp: boolean;
  angle: number;
  angVel: number;
  /** Visual roll (heel) & pitch from waves, ramps, waterfall plunge, turns & water-jet impacts. */
  roll: number;
  rollVel: number;
  pitch: number;
  pitchVel: number;
  /** Current occupants (null if seat is empty). */
  driverId: PlayerId | null;
  gunnerId: PlayerId | null;
  /** Team currently claiming this boat while occupied (null when empty). */
  team: TeamId | null;
  /** Bow water cannon angle relative to `angle`. */
  gunRelAngle: number;
  /** Target relative aim angle requested by the gunner / solo captain. */
  gunTargetRelAngle: number;
  /** Recoil animation timer (s) on the bow water cannon. */
  gunRecoil: number;
  /** Gunner / solo charge progress [0..1] for Power Blast visuals on the turret. */
  gunCharge: number;
  /** Shared swap cooldown (s) preventing rapid double-swap glitches. */
  swapCooldown: number;
  /** Active paddle animation mode driven by driver controls. */
  paddleMode: PaddleMode;
  /** Smooth 0..1 paddle thrust spool-up so kayaks start gradually from 0 instead of snapping! */
  paddleSpool: number;
  /** Continuous paddle stroke phase (radians). */
  paddlePhase: number;
  /** Normalized water submersion [0..1] of left & right paddle blades (drives splashes). */
  leftBladeDip: number;
  rightBladeDip: number;
  /** Previous blade dip states for rising-edge splash event detection. */
  prevLeftDip: number;
  prevRightDip: number;
  /** Seconds spent unmanned away from home mooring (triggers auto-drift back to dock). */
  emptyTimer: number;
  /** True while actively auto-drifting back to its home dock. */
  returningHome: boolean;
  /** Brief hit flash timer (s) when struck by a water jet or mine blast. */
  hitFlash: number;
  /** Brief wake phase for visual foam ripples. */
  wakePhase: number;
  /** Cooldown (s) before another paddle splash sound plays. */
  paddleSoundCooldown: number;
  /** Remaining duration (s) of an active Kayak Hydro-Drift Dash surge. */
  dashTimer: number;
  /** +1 forward/directional dash surge, -1 reverse dash surge, 0 none/gunner jet recoil. */
  dashDirSign: -1 | 0 | 1;
  /** Brief timer (s) for Paddle Bash visual wave swing. */
  paddleBashTimer: number;
  /** Pressurized bow water gun tank cells (0..WATERPARK.gun.capacity), pumped faster while moving or riding rapids! */
  gunWater: number;
  /** 0..1 fractional fill progress of the next water cell being pumped from the lake. */
  gunWaterRefill: number;
  /** Brief pause (s) after firing before the lake intake pump resumes refilling. */
  gunRefillDelay: number;
  /** >0 while swirled down the whirlpool eye before geyser ejection! */
  vortexCaptureTimer: number;
  /** Orbit angle during whirlpool capture swirl. */
  vortexCaptureAngle: number;
  /** Chosen safe outward launch angle for geyser ejection. */
  vortexLaunchAngle: number;
  /** Brief post-geyser capture immunity timer (s). */
  vortexImmunityTimer: number;
  /** Recent attacker PlayerId for whirlpool environmental KO attribution. */
  lastHitBy?: PlayerId;
  /** Timestamp (s) of the last enemy hit on this kayak. */
  lastHitTime?: number;
}

export interface WaterFishEntity {
  id: number;
  pos: Vec2;
  angle: number;
  radius: number;
  amount: number;
  maxAmount: number;
  variant: 0 | 1 | 2;
  spawnAnimTimer: number;
  pulsePhase: number;
  hopPhase: number;
  activeEaters: number;
}

export interface FishSchoolEntity {
  pos: Vec2;
  radius: number;
  /** 'cooldown' = waiting for next school; 'warning' = bubbling telegraph; 'active' = leaping school! */
  phase: 'cooldown' | 'warning' | 'active';
  timer: number;
  interval: number;
  amount: number;
  maxAmount: number;
  pulsePhase: number;
  activeEaters: number;
  spawnCount: number;
  /** Random per-round parity swapping left/right order for paired off-center school spots. */
  flipSide?: boolean;
}

export interface WaterSplashEvent {
  id: number;
  pos: Vec2;
  z?: number;
  radius: number;
  kind: 'paddle' | 'jet-hit' | 'ko' | 'board' | 'fish' | 'mine' | 'waterfall' | 'geyser';
  timer: number;
  duration: number;
}

export interface WaterParkPlayerState {
  kayakId: number | null;
  seat: KayakSeat | null;
  /** Smooth visual seat-swap hop animation progress (0 = settled, >0 = hopping between seats). */
  seatHopTimer: number;
  seatHopDuration: number;
  seatHopFromOffset: number;
  killedBy?: number;
  /** Water gun hold charge timer (s) while seated in Gunner seat or Solo Captain mode. */
  gunHoldTime: number;
  /** Timestamp when Power Blast finished charging (for ready chime & shake). */
  gunReadyAt: number | null;
  /** True if cat fell into the lake on KO. */
  fellInWater: boolean;
  fallTimer: number;
  fallSplashed: boolean;
  fallVel: Vec2;
  /** Brief eating visual feedback timer while chomping fish from a boat. */
  fishEatTimer: number;
  /** Cooldown (s) after boarding/disembarking to avoid double-trigger on same press. */
  boardCooldown: number;
  /** True while actively eating fish from a kayak. */
  eatingFish: boolean;
  /** True after reaching 100% Energy beside a fish so a parked full cat stays calm until leaving or dropping <= 90%. */
  fishSatiated: boolean;
  /** True while actively aiming the water gun (shows water-gun aim guide). */
  aimingGun: boolean;
  /** Hold timer (s) while holding Jump near a dock to disembark. */
  disembarkHoldTimer: number;
  /** True when the current Jump hold began while near a dock (tap swaps seats in tandem, hold disembarks). */
  jumpHoldStartedNearDock: boolean;
  /** Continuous idle timer (s) aboard a kayak used to trigger automatic Healing Pack grooming. */
  idleGroomTimer: number;
}

export const WATERPARK = {
  dockHeight: 16,
  waterfall: {
    /** Full one-story elevated tropical waterfall cliff height! */
    elevation: 115,
    /** Forward/southward plunge launch speed when sailing over the waterfall lip. */
    plungeLaunchSpeed: 265,
    /** Brief exhilarating upward lip hop (vz) before gravity arcs the kayak down. */
    plungeHopVz: 95,
    /** Gravity during waterfall plunge arc (px/s^2). */
    plungeGravity: 760,
    /** Duration (s) of post-splashdown surfing speed boost. */
    boostDuration: 1.75,
    /** Bonus top speed while surfing the waterfall splashdown wave. */
    boostSpeedBonus: 225,
    /** Splashdown shockwave radius & push impulse against nearby rival kayaks / mines. */
    splashWaveRadius: 170,
    splashWaveImpulse: 235,
    /** High-ground firing bonuses when shooting from the upper waterfall pool! */
    highGroundRangeMult: 1.18,
    highGroundImpulseMult: 1.16,
  },
  whirlpool: {
    /** Seconds spent spiraling down the vortex eye before geyser eruption. */
    captureDuration: 0.85,
    /** Center geyser water column display duration (s). */
    geyserDuration: 1.45,
    /** Upward launch velocity (px/s) when erupted by the central geyser. */
    geyserVz: 585,
    /** Outward horizontal launch speed (px/s) carrying the boat cleanly past the larger throat to outer water. */
    geyserLaunchSpeed: 485,
    /** Gravity during geyser airborne arc (px/s^2). */
    geyserGravity: 760,
    /** Chip damage dealt to crew upon vortex geyser eruption (exciting hazard without unfair instakill!). */
    geyserDamage: 12,
    /** Post-eruption capture immunity duration (s). */
    geyserImmunitySec: 2.6,
    /** Post-splashdown surfing speed boost duration (s). */
    geyserBoostDuration: 1.5,
    /** Splashdown shockwave radius & knockback against nearby rival boats. */
    geyserSplashRadius: 165,
    geyserSplashImpulse: 230,
    /** Bouncy PVC restitution when kayaks bump an orbiting giant rubber duck. */
    duckRestitution: 0.42,
    /** Gentle tangential drift speed factor for floating mines & crates inside the vortex basin. */
    itemDriftSpeed: 54,
  },
  kayak: {
    /** Sleek elongated hull (+20%): distance from center to bow/stern collision sphere centers (total len = 168px). */
    spineHalf: 64,
    /** Capsule collision radius (width = 40px). */
    hullRadius: 20,
    /** Cockpit seat X-offsets along kayak heading (+ = bow, - = stern). */
    driverSeatOffset: -32,
    gunnerSeatOffset: 24,
    seatZ: 10,
    /** Bow-mounted water cannon swivel pivot offset from kayak center. */
    gunMountOffset: 47,
    gunMuzzleExtra: 20,
    /** 8-way intuitive water propulsion + authentic hydrodynamic boat inertia (gradual accel & long glide decel!) */
    fwdAccel: 270,
    driftAssistAccel: 55,
    /** Smooth thrust spool-up rate (0 -> 1 in ~0.45s) & decay rate for organic start-from-rest weight! */
    spoolUpRate: 2.3,
    spoolDownRate: 3.4,
    fwdDrag: 0.78,
    latDrag: 1.75,
    turnKp: 7.2,
    turnKd: 1.35,
    turnAccel: 11.0,
    angDrag: 2.6,
    maxSpeed: 360,
    /** Hydro-Drift Dash surge parameters (directional dodge & kiting burst!). */
    dashImpulse: 340,
    dashAccel: 640,
    dashMaxSpeed: 565,
    dashDuration: 0.32,
    gunnerDashImpulse: 260,
    maxAngVel: 7.4,
    /** Rotational moment of inertia for 2D rigid-body torque: Δω = (r × I) / hullInertia. */
    hullInertia: 3900,
    /** Close-range Paddle Bash (Paw) radius, push impulse & cooldown. */
    paddleBashRadius: 112,
    paddleBashImpulse: 280,
    paddleBashDamage: 6,
    paddleBashCooldown: 0.55,
    /** Boarding & disembarking reach from docks. */
    boardReach: 162,
    dockExitReach: 148,
    /** Hold Jump duration (s) near a dock to disembark cleanly without accidental swaps. */
    disembarkHoldSec: 0.4,
    /** Idle duration (s) aboard a kayak before automatic Healing Pack grooming starts. */
    idleGroomDelay: 0.35,
    /** Seat swap cooldown & hop animation (tandem 2-player swap). */
    swapCooldownTandem: 0.6,
    seatHopDuration: 0.22,
    /** Unmanned kayak auto-drift back to home dock. */
    emptyReturnDelay: 4.5,
    emptyReturnUrgentDelay: 1.8,
    emptyReturnSpeed: 165,
  },
  gun: {
    /** Solo captain generous firing cone (±115°), Tandem gunner full 360° cooperative turret! */
    soloHalfArc: (115 * Math.PI) / 180,
    tandemHalfArc: Math.PI,
    /** Legacy alias kept for tests/UI referring to default firing arc. */
    halfArc: (115 * Math.PI) / 180,
    /** Pressurized bow water tank capacity & movement-coupled lake intake refill! */
    capacity: 5,
    /** Slow refill when parked stationary (breaks sit-and-spam!). */
    refillRateIdle: 0.55,
    /** Brisk refill when cruising / carving through the lake. */
    refillRateMoving: 2.1,
    /** Supercharged refill when riding rapids or climbing anti-gravity ramps! */
    refillRateRapid: 3.3,
    refillPause: 0.4,
    emptyFlashTime: 0.42,
    slewRate: 16.0,
    speed: 800,
    range: 500,
    damage: 12,
    impulse: 150,
    /** Light shots apply gentle torque (doesn't punish kiting); Power Blast applies full rigid-body spin! */
    lightTorqueScale: 0.28,
    radius: 8,
    aimAssistAngle: (11 * Math.PI) / 180,
    power: {
      chargeSeconds: 0.48,
      cost: 2,
      speed: 890,
      range: 645,
      damage: 24,
      widthMult: 1.75,
      impulse: 380,
      recoil: 105,
      splashFrac: 0.38,
    },
    recoilTime: 0.2,
    powerRecoilTime: 0.32,
  },
  fish: {
    schoolRadius: 56,
    schoolWarnSec: 3.0,
    schoolFirstDelay: 10.0,
    schoolEatReach: 96,
    surfaceRadius: 24,
    surfaceEatReach: 68,
    pawExtraReach: 32,
    eatRateAuto: 28,
    eatRatePaw: 42,
    surfaceRefillInterval: 20,
  },
  mines: {
    maxSmall: 3,
    maxLarge: 4,
    spawnInterval: 9.0,
    blastImpulse: 410,
    blastRadiusPad: 22,
  },
  crates: {
    maxSmall: 3,
    maxLarge: 4,
    spawnInterval: 12.5,
  },
};

export function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export function waterParkPlayerState(): WaterParkPlayerState {
  return {
    kayakId: null,
    seat: null,
    seatHopTimer: 0,
    seatHopDuration: WATERPARK.kayak.seatHopDuration,
    seatHopFromOffset: 0,
    killedBy: undefined,
    gunHoldTime: 0,
    gunReadyAt: null,
    fellInWater: false,
    fallTimer: 0,
    fallSplashed: false,
    fallVel: { x: 0, y: 0 },
    fishEatTimer: 0,
    boardCooldown: 0,
    eatingFish: false,
    fishSatiated: false,
    aimingGun: false,
    disembarkHoldTimer: 0,
    jumpHoldStartedNearDock: false,
    idleGroomTimer: 0,
  };
}

/** True when exactly ONE living occupant is aboard the kayak (Plan A: seamless solo full control!). */
export function isSoloKayak(kayak: KayakEntity): boolean {
  return (kayak.driverId !== null) !== (kayak.gunnerId !== null);
}

/** True when BOTH seats are manned (cooperative tandem driver + 360° turret gunner). */
export function isTandemKayak(kayak: KayakEntity): boolean {
  return kayak.driverId !== null && kayak.gunnerId !== null;
}

/** Returns the active firing half-arc for this kayak (360° in tandem, generous ±115° solo). */
export function getKayakGunHalfArc(kayak: KayakEntity): number {
  return isTandemKayak(kayak) ? WATERPARK.gun.tandemHalfArc : WATERPARK.gun.soloHalfArc;
}

export function waterParkGunCharge(p: PlayerState, kayak?: KayakEntity | null): number {
  const wp = p.waterpark;
  if (!wp || wp.kayakId === null || wp.gunHoldTime <= 0) return 0;
  if (kayak && !isSoloKayak(kayak) && wp.seat !== 'gunner') return 0;
  return Math.min(1, (wp.gunHoldTime + 1e-7) / WATERPARK.gun.power.chargeSeconds);
}

export function clampGunRelAngle(relAngle: number, halfArc = WATERPARK.gun.soloHalfArc): number {
  if (halfArc >= Math.PI - 1e-4) return normalizeAngle(relAngle);
  return Math.max(-halfArc, Math.min(halfArc, normalizeAngle(relAngle)));
}

export function isAngleInGunArc(
  kayakAngle: number,
  targetWorldAngle: number,
  margin = 0,
  halfArc = WATERPARK.gun.soloHalfArc
): boolean {
  if (halfArc >= Math.PI - 1e-4) return true;
  const diff = Math.abs(normalizeAngle(targetWorldAngle - kayakAngle));
  return diff <= halfArc + margin;
}

export function isOnDock(dock: DockZone, pos: Vec2, pad = 0): boolean {
  return (
    pos.x >= dock.x - pad &&
    pos.x <= dock.x + dock.w + pad &&
    pos.y >= dock.y - pad &&
    pos.y <= dock.y + dock.h + pad
  );
}

export function getDockForPos(arena: ArenaMap, pos: Vec2, pad = 0): DockZone | null {
  const wp = arena.waterpark;
  if (!wp) return null;
  for (const dock of wp.docks) {
    if (isOnDock(dock, pos, pad)) return dock;
  }
  return null;
}

export function isInWaterfallPool(pool: WaterfallPoolZone, pos: Vec2, pad = 0): boolean {
  return (
    pos.x >= pool.x - pad &&
    pos.x <= pool.x + pool.w + pad &&
    pos.y >= pool.y - pad &&
    pos.y <= pool.y + pool.h + pad
  );
}

export function getRapidRampAt(arena: ArenaMap, pos: Vec2, pad = 0): RapidRampZone | null {
  const wp = arena.waterpark;
  if (!wp) return null;
  for (const ramp of wp.ramps) {
    if (
      pos.x >= ramp.x - pad &&
      pos.x <= ramp.x + ramp.w + pad &&
      pos.y >= ramp.y - pad &&
      pos.y <= ramp.y + ramp.h + pad
    ) {
      return ramp;
    }
  }
  return null;
}

export function getRampElevationAt(ramp: RapidRampZone, x: number): number {
  const u =
    ramp.side === 'left'
      ? (x - ramp.x) / Math.max(1, ramp.w)
      : (ramp.x + ramp.w - x) / Math.max(1, ramp.w);
  const clamped = Math.max(0, Math.min(1, u));
  // Smooth S-curve profile so entry & crest feel like a sculpted water-park flume
  const smooth = clamped * clamped * (3 - 2 * clamped);
  return smooth * ramp.topElevation;
}

export function getRapidCurrentAt(arena: ArenaMap, pos: Vec2, z = 0): RapidCurrentZone | null {
  const wp = arena.waterpark;
  if (!wp) return null;
  for (const r of wp.rapids) {
    if (Math.abs(z - r.elevation) > 20) continue;
    if (pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h) {
      return r;
    }
  }
  return null;
}

export function getWhirlpoolDepthScale(state?: WhirlpoolRuntimeState | null): number {
  const s = state ? state.flowStrength : 1;
  return 0.72 + 0.28 * s;
}

/**
 * Computes the risk-reward blind box tier on Whirlpool Park based on proximity to the dangerous center:
 * - Tier 3 (Inner Throat Jackpot): r <= innerRadius + 16 -> guaranteed 3 buffs + Energy + full water!
 * - Tier 2 (Mid-Funnel Rare): r <= midRadius + 35 -> guaranteed 2 buffs + Energy!
 * - Tier 1 (Outer Calm): r > midRadius + 35 -> standard crate!
 */
export function getWhirlpoolRewardTier(arena: ArenaMap, pos: Vec2): 1 | 2 | 3 {
  const wh = arena.waterpark?.whirlpool;
  if (!wh) return 1;
  const r = Math.hypot(pos.x - wh.center.x, pos.y - wh.center.y);
  if (r <= wh.innerRadius + 16) return 3;
  if (r <= wh.midRadius + 35) return 2;
  return 1;
}

/**
 * Evaluates the sculpted funnel water surface elevation (<= 0) and analytical slope gradient `(dzdx, dzdy)`
 * for a Whirlpool arena at world point `pos`.
 */
export function evaluateWhirlpoolSurface(
  wh: WhirlpoolConfig,
  pos: Vec2,
  state?: WhirlpoolRuntimeState | null
): { z: number; dzdx: number; dzdy: number; r: number } {
  const dx = pos.x - wh.center.x;
  const dy = pos.y - wh.center.y;
  const r = Math.hypot(dx, dy);
  if (r >= wh.outerRadius) {
    return { z: 0, dzdx: 0, dzdy: 0, r };
  }
  const depthScale = getWhirlpoolDepthScale(state);
  const invOuter = 1 / Math.max(1, wh.outerRadius);
  const u = Math.max(0, Math.min(1, 1 - r * invOuter));
  // Smooth sculpted tornado-bowl curve: gentle outer dish curving gracefully into a deep throat
  const p = 2.25;
  const depthFrac = Math.pow(u, p);
  const maxDepth = wh.funnelDepth * depthScale;
  const z = -maxDepth * depthFrac;

  if (r < 1e-3) {
    return { z, dzdx: 0, dzdy: 0, r };
  }
  // dz/dr = +maxDepth * p * u^(p - 1) / outerRadius (water rises outward from center)
  const dzdr = maxDepth * p * Math.pow(u, p - 1) * invOuter;
  return {
    z,
    dzdx: dzdr * (dx / r),
    dzdy: dzdr * (dy / r),
    r,
  };
}

/**
 * Computes the continuous water surface elevation `z` at world point `pos`:
 * - Whirlpool Park: smooth sculpted sunken funnel (`0` on outer ring down to `-funnelDepth` at eye)
 * - Upper Waterfall Pool: `pool.elevation` (e.g. 115)
 * - Left/Right Anti-Gravity Upward Rapid Ramps: smooth slope `0 -> pool.elevation`
 * - Lower Main Lagoon: `0`
 */
export function getWaterElevation(
  arena: ArenaMap,
  pos: Vec2,
  whirlpoolState?: WhirlpoolRuntimeState | null
): number {
  const wp = arena.waterpark;
  if (!wp) return 0;
  if (wp.whirlpool) {
    return evaluateWhirlpoolSurface(wp.whirlpool, pos, whirlpoolState).z;
  }
  if (wp.waterfallPool && isInWaterfallPool(wp.waterfallPool, pos)) {
    return wp.waterfallPool.elevation;
  }
  const ramp = getRapidRampAt(arena, pos);
  if (ramp) {
    return getRampElevationAt(ramp, pos.x);
  }
  return 0;
}

/**
 * Samples the active water current acceleration vector `(ax, ay)` and speed cap bonus at `(pos, z)`.
 * Covers:
 * - Whirlpool Park: smooth reversing orbital tangential flow + controlled inner throat suction
 * - Twin Anti-Gravity Upward Rapid Ramps (pushes boats smoothly uphill onto the waterfall head!)
 * - Upper Waterfall Pool gentle southward draw toward the falls lip
 * - Lower Lagoon Express Rapid Lanes
 */
export function sampleWaterCurrent(
  arena: ArenaMap,
  pos: Vec2,
  z: number,
  whirlpoolState?: WhirlpoolRuntimeState | null
): { ax: number; ay: number; speedBonus: number; inRapid: boolean; onRamp: boolean; rampSide: 'left' | 'right' | null } {
  const wp = arena.waterpark;
  if (!wp) return { ax: 0, ay: 0, speedBonus: 0, inRapid: false, onRamp: false, rampSide: null };

  // 0. Giant Central Whirlpool orbital current & inner funnel suction
  if (wp.whirlpool) {
    const wh = wp.whirlpool;
    const dx = pos.x - wh.center.x;
    const dy = pos.y - wh.center.y;
    const r = Math.hypot(dx, dy);
    const flowSigned = whirlpoolState ? whirlpoolState.flowSigned : 1;
    const flowStrength = whirlpoolState ? whirlpoolState.flowStrength : 1;
    const influenceRadius = wh.outerRadius + 95;
    if (r > 4 && r < influenceRadius && flowStrength > 0.01) {
      const rx = dx / r;
      const ry = dy / r;
      // Tangent vector: clockwise in screen XY (+x right, +y down) is (-ry, rx)
      const tx = -ry * flowSigned;
      const ty = rx * flowSigned;

      let tangWeight = 0;
      let inwardWeight = 0;
      if (r >= wh.outerRadius) {
        // Soft feather outside funnel rim so outer corners stay calm and controllable
        const fade = 1 - (r - wh.outerRadius) / 95;
        tangWeight = 0.14 * fade * fade;
        inwardWeight = 0;
      } else if (r >= wh.innerRadius) {
        // Mid cruising bowl: strong exhilarating orbital drift, very fair escapable suction!
        const u = (wh.outerRadius - r) / Math.max(1, wh.outerRadius - wh.innerRadius);
        const smoothU = u * u * (3 - 2 * u);
        tangWeight = 0.22 + 0.78 * smoothU;
        inwardWeight = 0.06 + 0.34 * u * u;
      } else {
        // Inner steep throat: brisk spin + strong suction pulling toward the vortex eye!
        const u = Math.max(0, Math.min(1, (wh.innerRadius - r) / Math.max(1, wh.innerRadius - wh.eyeRadius)));
        tangWeight = 1.0 + 0.22 * u;
        inwardWeight = 0.4 + 0.6 * u;
      }

      const tangAccel = wh.tangentialAccel * tangWeight;
      const pullAccel = wh.inwardAccel * inwardWeight * flowStrength;
      const inMidOrInner = r < wh.outerRadius - 12 && flowStrength > 0.35;
      return {
        ax: tx * tangAccel - rx * pullAccel,
        ay: ty * tangAccel - ry * pullAccel,
        speedBonus: inMidOrInner ? wh.speedBonus * tangWeight * flowStrength : 0,
        inRapid: inMidOrInner,
        onRamp: false,
        rampSide: null,
      };
    }
    return { ax: 0, ay: 0, speedBonus: 0, inRapid: false, onRamp: false, rampSide: null };
  }

  // 1. Twin anti-gravity upward rapid ramps
  const ramp = getRapidRampAt(arena, pos);
  if (ramp) {
    return {
      ax: ramp.dirX * ramp.accel,
      ay: ramp.dirY * ramp.accel,
      speedBonus: ramp.speedBonus,
      inRapid: true,
      onRamp: true,
      rampSide: ramp.side,
    };
  }

  // 2. Upper Waterfall Pool gentle southward flow toward the waterfall lip
  const pool = wp.waterfallPool;
  if (pool && z >= pool.elevation * 0.55 && isInWaterfallPool(pool, pos, 8)) {
    // Stronger pull near the south lip so you can't passively camp forever right on the edge
    const edgeFrac = Math.max(0, Math.min(1, (pos.y - pool.y) / Math.max(1, pool.h)));
    const pull = pool.currentAccel * (0.55 + edgeFrac * 0.9);
    return {
      ax: 0,
      ay: pull,
      speedBonus: 25,
      inRapid: false,
      onRamp: false,
      rampSide: null,
    };
  }

  // 3. Lower Lagoon Express Rapid Boost Lanes
  const rapid = getRapidCurrentAt(arena, pos, z);
  if (rapid) {
    return {
      ax: rapid.dirX * rapid.accel,
      ay: rapid.dirY * rapid.accel,
      speedBonus: rapid.speedBonus,
      inRapid: true,
      onRamp: false,
      rampSide: null,
    };
  }

  return { ax: 0, ay: 0, speedBonus: 0, inRapid: false, onRamp: false, rampSide: null };
}

/** Creates initial runtime state for a Whirlpool arena, starting in full majestic rotation. */
export function createInitialWhirlpoolState(
  arena: ArenaMap,
  rand: () => number = Math.random
): WhirlpoolRuntimeState | null {
  const wh = arena.waterpark?.whirlpool;
  if (!wh) return null;
  const direction: 1 | -1 = rand() < 0.5 ? 1 : -1;
  const ducks: WhirlpoolDuckEntity[] = [];
  const count = Math.max(1, wh.duckCount);
  const baseOffset = -Math.PI * 0.5;
  for (let i = 0; i < count; i++) {
    const angle = baseOffset + (i / count) * Math.PI * 2;
    ducks.push({
      id: i,
      orbitAngle: angle,
      orbitRadius: wh.midRadius,
      pos: {
        x: wh.center.x + Math.cos(angle) * wh.midRadius,
        y: wh.center.y + Math.sin(angle) * wh.midRadius,
      },
      facingAngle: normalizeAngle(angle + direction * Math.PI * 0.5),
      radius: wh.duckRadius,
      variant: (i % 4) as 0 | 1 | 2 | 3,
      squash: 0,
      squashVel: 0,
      hitFlash: 0,
      bobPhase: i * 1.65,
    });
  }
  return {
    cycleTime: wh.spinUpDuration,
    direction,
    flowSigned: direction,
    flowStrength: 1,
    swirlPhase: 0,
    warningActive: false,
    warningProgress: 0,
    geyserTimer: 0,
    geyserDuration: WATERPARK.whirlpool.geyserDuration,
    reversalCount: 0,
    ducks,
  };
}

/**
 * Advances the Whirlpool periodic reversal cycle, integrates seamless swirl phase,
 * ticks geyser eruption timer, and orbits all giant inflatable rubber ducks!
 * Returns `{ warningStarted, reversed }` edge flags for audio/VFX cues.
 */
export function stepWhirlpoolState(
  arena: ArenaMap,
  state: WhirlpoolRuntimeState,
  dt: number
): { warningStarted: boolean; reversed: boolean } {
  const wh = arena.waterpark?.whirlpool;
  if (!wh) return { warningStarted: false, reversed: false };

  const wasWarning = state.warningActive;
  let reversed = false;

  state.geyserTimer = Math.max(0, state.geyserTimer - dt);
  state.cycleTime += dt;
  if (state.cycleTime >= wh.cyclePeriod) {
    state.cycleTime -= wh.cyclePeriod;
    state.direction = state.direction === 1 ? -1 : 1;
    state.reversalCount += 1;
    reversed = true;
  }

  const t = state.cycleTime;
  const calmStart = Math.max(wh.spinUpDuration + 1, wh.cyclePeriod - wh.calmDuration);
  let mag = 1;
  if (t < wh.spinUpDuration) {
    const u = Math.max(0, Math.min(1, t / Math.max(0.01, wh.spinUpDuration)));
    mag = u * u * (3 - 2 * u);
    state.warningActive = false;
    state.warningProgress = 0;
  } else if (t >= calmStart) {
    const wp = Math.max(0, Math.min(1, (t - calmStart) / Math.max(0.01, wh.calmDuration)));
    state.warningActive = true;
    state.warningProgress = wp;
    // Smoothly brake down in the first 55% of the calm window, then hover gently calm before flipping!
    const brakeU = Math.min(1, wp / 0.55);
    mag = 1 - brakeU * brakeU * (3 - 2 * brakeU);
  } else {
    mag = 1;
    state.warningActive = false;
    state.warningProgress = 0;
  }

  state.flowStrength = mag;
  state.flowSigned = state.direction * mag;
  state.swirlPhase += state.flowSigned * dt;

  // Orbit giant inflatable rubber ducks smoothly with the vortex & gracefully U-turn during calm window!
  const turnDir = state.warningActive && state.warningProgress > 0.42 ? -state.direction : state.direction;
  for (const duck of state.ducks) {
    duck.orbitAngle = normalizeAngle(duck.orbitAngle + wh.duckAngularSpeed * state.flowSigned * dt);
    duck.pos.x = wh.center.x + Math.cos(duck.orbitAngle) * duck.orbitRadius;
    duck.pos.y = wh.center.y + Math.sin(duck.orbitAngle) * duck.orbitRadius;

    const targetFace = normalizeAngle(duck.orbitAngle + (turnDir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5));
    const faceErr = normalizeAngle(targetFace - duck.facingAngle);
    duck.facingAngle = normalizeAngle(duck.facingAngle + faceErr * Math.min(1, dt * 4.4));

    // Bouncy PVC jelly spring-damper recovery
    duck.squashVel += (-duck.squash * 48 - duck.squashVel * 6.5) * dt;
    duck.squash = Math.max(-0.26, Math.min(0.32, duck.squash + duck.squashVel * dt));
    duck.hitFlash = Math.max(0, duck.hitFlash - dt);
    duck.bobPhase += dt * 2.4;
  }

  return {
    warningStarted: !wasWarning && state.warningActive,
    reversed,
  };
}

/** Triggers a bouncy PVC wobble on an inflatable rubber duck when bumped or splashed. */
export function triggerDuckSquash(duck: WhirlpoolDuckEntity, impulse = 1.0): void {
  duck.squashVel = Math.min(4.8, duck.squashVel + 2.4 * impulse);
  duck.hitFlash = Math.max(duck.hitFlash, 0.16);
}

/** Clamps an on-foot cat safely onto its dock planks so cats never walk on open water. */
export function clampCatToDock(dock: DockZone, pos: Vec2, vel: Vec2, radius: number): void {
  const inset = Math.max(12, radius * 0.72);
  const minX = dock.x + inset;
  const maxX = dock.x + dock.w - inset;
  const minY = dock.y + inset;
  const maxY = dock.y + dock.h - inset;

  if (pos.x < minX) {
    pos.x = minX;
    if (vel.x < 0) vel.x = 0;
  } else if (pos.x > maxX) {
    pos.x = maxX;
    if (vel.x > 0) vel.x = 0;
  }
  if (pos.y < minY) {
    pos.y = minY;
    if (vel.y < 0) vel.y = 0;
  } else if (pos.y > maxY) {
    pos.y = maxY;
    if (vel.y > 0) vel.y = 0;
  }
}

export function kayakSeatWorldPos(kayak: KayakEntity, seat: KayakSeat, hopOffsetOverride?: number): Vec2 {
  const offset =
    hopOffsetOverride !== undefined
      ? hopOffsetOverride
      : seat === 'driver'
        ? WATERPARK.kayak.driverSeatOffset
        : WATERPARK.kayak.gunnerSeatOffset;
  return {
    x: kayak.pos.x + Math.cos(kayak.angle) * offset,
    y: kayak.pos.y + Math.sin(kayak.angle) * offset,
  };
}

export function kayakGunMountWorldPos(kayak: KayakEntity): Vec2 {
  return {
    x: kayak.pos.x + Math.cos(kayak.angle) * WATERPARK.kayak.gunMountOffset,
    y: kayak.pos.y + Math.sin(kayak.angle) * WATERPARK.kayak.gunMountOffset,
  };
}

export function kayakGunMuzzleWorldPos(kayak: KayakEntity): Vec2 {
  const mount = kayakGunMountWorldPos(kayak);
  const worldGunAngle = kayak.angle + kayak.gunRelAngle;
  return {
    x: mount.x + Math.cos(worldGunAngle) * WATERPARK.kayak.gunMuzzleExtra,
    y: mount.y + Math.sin(worldGunAngle) * WATERPARK.kayak.gunMuzzleExtra,
  };
}

/**
 * Closest point on the kayak's central spine segment `[-spineHalf, +spineHalf]` to `pt`,
 * plus signed longitudinal parameter `along` in `[-spineHalf, +spineHalf]` and Euclidean distance.
 */
export function kayakHullClosestPoint(
  kayak: KayakEntity,
  pt: Vec2
): { point: Vec2; along: number; dist: number } {
  const fx = Math.cos(kayak.angle);
  const fy = Math.sin(kayak.angle);
  const dx = pt.x - kayak.pos.x;
  const dy = pt.y - kayak.pos.y;
  const half = WATERPARK.kayak.spineHalf;
  const along = Math.max(-half, Math.min(half, dx * fx + dy * fy));
  const px = kayak.pos.x + fx * along;
  const py = kayak.pos.y + fy * along;
  return {
    point: { x: px, y: py },
    along,
    dist: Math.hypot(pt.x - px, pt.y - py),
  };
}

export function isPointInKayakHull(kayak: KayakEntity, pt: Vec2, extraRadius = 0): boolean {
  return kayakHullClosestPoint(kayak, pt).dist <= WATERPARK.kayak.hullRadius + extraRadius;
}

/** Distance from a point to a dock rectangle (0 when inside). */
export function distToDock(dock: DockZone, pt: Vec2): number {
  const cx = Math.max(dock.x, Math.min(pt.x, dock.x + dock.w));
  const cy = Math.max(dock.y, Math.min(pt.y, dock.y + dock.h));
  return Math.hypot(pt.x - cx, pt.y - cy);
}

/** Minimum distance from the kayak hull spine to a dock rectangle. */
export function kayakDistToDock(kayak: KayakEntity, dock: DockZone): number {
  const fx = Math.cos(kayak.angle);
  const fy = Math.sin(kayak.angle);
  const h = WATERPARK.kayak.spineHalf;
  return Math.min(
    distToDock(dock, kayak.pos),
    distToDock(dock, { x: kayak.pos.x + fx * h, y: kayak.pos.y + fy * h }),
    distToDock(dock, { x: kayak.pos.x - fx * h, y: kayak.pos.y - fy * h })
  );
}

export function getNearestDockForKayak(arena: ArenaMap, kayak: KayakEntity): DockZone | null {
  const wp = arena.waterpark;
  if (!wp) return null;
  if (kayak.z > 20) return null;
  let best: DockZone | null = null;
  let bestD = WATERPARK.kayak.dockExitReach;
  for (const dock of wp.docks) {
    const d = kayakDistToDock(kayak, dock);
    if (d <= bestD) {
      bestD = d;
      best = dock;
    }
  }
  return best;
}

export function getDockDisembarkPos(dock: DockZone, kayakPos: Vec2): Vec2 {
  const margin = 24;
  const x = dock.side === 0 ? dock.x + dock.w - margin : dock.x + margin;
  const y = Math.max(dock.y + margin, Math.min(dock.y + dock.h - margin, kayakPos.y));
  return { x, y };
}

export function canCatBoardKayak(cat: PlayerState, kayak: KayakEntity, players: PlayerState[]): boolean {
  if (cat.hp <= 0) return false;
  if (kayak.driverId !== null && kayak.gunnerId !== null) return false;
  // Empty kayak can be boarded/hijacked by ANY team!
  if (kayak.driverId === null && kayak.gunnerId === null) return true;
  // Partially occupied kayak only accepts a teammate of the current occupant.
  const occId = kayak.driverId ?? kayak.gunnerId;
  if (occId === null) return true;
  const occ = players[occId];
  if (!occ || occ.hp <= 0) return true;
  return cat.team !== null && occ.team === cat.team;
}

export function getNearestBoardableKayak(
  cat: PlayerState,
  kayaks: KayakEntity[],
  players: PlayerState[]
): KayakEntity | null {
  let best: KayakEntity | null = null;
  let bestScore = Infinity;
  for (const k of kayaks) {
    if (!canCatBoardKayak(cat, k, players)) continue;
    if (k.z > 24) continue;
    const d = kayakHullClosestPoint(k, cat.pos).dist;
    if (d > WATERPARK.kayak.boardReach) continue;
    const hasTeammate = k.driverId !== null || k.gunnerId !== null;
    const score = d - (hasTeammate ? 28 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

/**
 * Applies a 2D rigid-body impulse `(impulseX, impulseY)` at world point `hitPoint` on `kayak`.
 * `torqueScale` lets light jets push cleanly without wildly spinning kiting boats, while Power Blasts
 * and mines apply full spin deflection!
 */
export function applyKayakImpulseAtPoint(
  kayak: KayakEntity,
  hitPoint: Vec2,
  impulseX: number,
  impulseY: number,
  torqueScale = 1.0
): { torque: number; deltaAngVel: number } {
  kayak.vel.x += impulseX;
  kayak.vel.y += impulseY;

  const rx = hitPoint.x - kayak.pos.x;
  const ry = hitPoint.y - kayak.pos.y;
  const torque = (rx * impulseY - ry * impulseX) * torqueScale;
  const deltaAngVel = torque / WATERPARK.kayak.hullInertia;
  kayak.angVel = Math.max(
    -WATERPARK.kayak.maxAngVel,
    Math.min(WATERPARK.kayak.maxAngVel, kayak.angVel + deltaAngVel)
  );

  // Clamp linear velocity to sane physical peak (allowing rapid/plunge/dash spikes)
  const cap = Math.max(WATERPARK.kayak.dashMaxSpeed, WATERPARK.kayak.maxSpeed + 360);
  const spd = Math.hypot(kayak.vel.x, kayak.vel.y);
  if (spd > cap) {
    kayak.vel.x *= cap / spd;
    kayak.vel.y *= cap / spd;
  }

  // Excite realistic hull heel (roll) & nose pitch from impact vector in boat frame
  const fx = Math.cos(kayak.angle);
  const fy = Math.sin(kayak.angle);
  const rightX = -fy;
  const rightY = fx;
  const latImp = impulseX * rightX + impulseY * rightY;
  const fwdImp = impulseX * fx + impulseY * fy;
  kayak.rollVel += Math.max(-4.5, Math.min(4.5, latImp * 0.014));
  kayak.pitchVel += Math.max(-3.0, Math.min(3.0, -fwdImp * 0.008));
  kayak.hitFlash = 0.22;

  return { torque, deltaAngVel };
}

/**
 * Spawns kayaks moored cleanly along the Left and Right docks sized to team counts:
 * `Math.max(1, Math.ceil(sidePlayers / 2))` kayaks per side (1v1->1, 2v2->1, 3v3->2, 4v4->2, 5v5->3).
 */
export function createKayaksForArena(arena: ArenaMap, players: PlayerState[]): KayakEntity[] {
  const wp = arena.waterpark;
  if (!wp) return [];

  let leftCount = 0;
  let rightCount = 0;
  for (const p of players) {
    if (p.team === 0) leftCount++;
    else if (p.team === 1) rightCount++;
    else if (p.pos.x < arena.width * 0.5) leftCount++;
    else rightCount++;
  }

  const boatsPerSide: [number, number] = [
    Math.max(1, Math.ceil(leftCount / 2)),
    Math.max(1, Math.ceil(rightCount / 2)),
  ];

  const kayaks: KayakEntity[] = [];
  let nextId = 0;
  const moorOffset = WATERPARK.kayak.spineHalf + WATERPARK.kayak.hullRadius + 24;

  for (const side of [0, 1] as const) {
    const dock = wp.docks[side];
    const count = boatsPerSide[side];
    const homeX = side === 0 ? dock.waterEdgeX + moorOffset : dock.waterEdgeX - moorOffset;
    const spanY = dock.h - 110;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : i / (count - 1);
      const homeY = dock.y + 55 + frac * spanY;
      const homeAngle = dock.outAngle;
      kayaks.push({
        id: nextId++,
        homeSide: side,
        homePos: { x: homeX, y: homeY },
        homeAngle,
        pos: { x: homeX, y: homeY },
        vel: { x: 0, y: 0 },
        z: 0,
        vz: 0,
        plungeTimer: 0,
        plungeBoostTimer: 0,
        inRapid: false,
        onRamp: false,
        angle: homeAngle,
        angVel: 0,
        roll: 0,
        rollVel: 0,
        pitch: 0,
        pitchVel: 0,
        driverId: null,
        gunnerId: null,
        team: null,
        gunRelAngle: 0,
        gunTargetRelAngle: 0,
        gunRecoil: 0,
        gunCharge: 0,
        swapCooldown: 0,
        paddleMode: 'idle',
        paddleSpool: 0,
        paddlePhase: i * 1.4,
        leftBladeDip: 0,
        rightBladeDip: 0,
        prevLeftDip: 0,
        prevRightDip: 0,
        emptyTimer: 0,
        returningHome: false,
        hitFlash: 0,
        wakePhase: 0,
        paddleSoundCooldown: 0,
        dashTimer: 0,
        dashDirSign: 0,
        paddleBashTimer: 0,
        gunWater: WATERPARK.gun.capacity,
        gunWaterRefill: 0,
        gunRefillDelay: 0,
        vortexCaptureTimer: 0,
        vortexCaptureAngle: 0,
        vortexLaunchAngle: homeAngle,
        vortexImmunityTimer: 0,
      });
    }
  }
  return kayaks;
}

export function createInitialFishSchool(
  arena: ArenaMap,
  interval: number,
  maxAmount: number,
  rand: () => number = Math.random
): FishSchoolEntity {
  const spots = arena.waterpark?.schoolSpots ?? [{ x: arena.width * 0.5, y: arena.height * 0.5 }];
  const pos = { ...spots[0] };
  return {
    pos,
    radius: WATERPARK.fish.schoolRadius,
    phase: 'cooldown',
    timer: Math.min(interval, WATERPARK.fish.schoolFirstDelay),
    interval,
    amount: 0,
    maxAmount,
    pulsePhase: 0,
    activeEaters: 0,
    spawnCount: 0,
    flipSide: rand() < 0.5,
  };
}

/**
 * Distributes `desiredAmount` of Energy (NEVER HP!) equally across all living crew members on `kayak`,
 * automatically overflowing any remainder from a full crewmate into their boat partner.
 */
export function distributeBoatEnergy(
  kayak: KayakEntity,
  players: PlayerState[],
  desiredAmount: number,
  sourceAvailable: number
): number {
  const crew: PlayerState[] = [];
  if (kayak.driverId !== null) {
    const d = players[kayak.driverId];
    if (d && d.hp > 0) crew.push(d);
  }
  if (kayak.gunnerId !== null && kayak.gunnerId !== kayak.driverId) {
    const g = players[kayak.gunnerId];
    if (g && g.hp > 0) crew.push(g);
  }
  if (crew.length === 0 || desiredAmount <= 0 || sourceAvailable <= 0) return 0;

  let totalRoom = 0;
  for (const c of crew) {
    totalRoom += Math.max(0, c.maxEnergy - c.energy);
  }
  if (totalRoom <= 0.01) return 0;

  const consumed = Math.min(desiredAmount, sourceAvailable, totalRoom);
  if (crew.length === 1) {
    crew[0].energy = Math.min(crew[0].maxEnergy, crew[0].energy + consumed);
    return consumed;
  }

  const [a, b] = crew;
  const roomA = Math.max(0, a.maxEnergy - a.energy);
  const roomB = Math.max(0, b.maxEnergy - b.energy);
  const half = consumed * 0.5;
  let giveA = Math.min(roomA, half);
  let giveB = Math.min(roomB, half);
  let rem = consumed - giveA - giveB;
  if (rem > 1e-6) {
    const extraA = Math.min(roomA - giveA, rem);
    giveA += extraA;
    rem -= extraA;
    if (rem > 1e-6) {
      const extraB = Math.min(roomB - giveB, rem);
      giveB += extraB;
    }
  }
  a.energy = Math.min(a.maxEnergy, a.energy + giveA);
  b.energy = Math.min(b.maxEnergy, b.energy + giveB);
  return consumed;
}

/** Helper converting dock zones into RectObstacles for hull-vs-dock collision checks. */
export function dockAsRect(dock: DockZone): RectObstacle {
  return { x: dock.x, y: dock.y, w: dock.w, h: dock.h, kind: 'wall' };
}

/**
 * Builds the elevation-aware structural colliders for the Upper Waterfall Pool and Twin Rapid Ramps:
 * - Always solid: North resort headwall behind the upper pool & ramps, plus the north/south guide
 *   curbs of both ramp chutes (so boats enter cleanly via the wide open west/east mouths).
 * - One-way Waterfall Cliff Face: SOLID for low boats (`z < 0.6 * elevation` and not plunging)
 *   so lower boats CANNOT swim up the waterfall, yet OPEN for upper-pool boats to plunge right off!
 */
export function getWaterfallCollidersForKayak(arena: ArenaMap, kayak: KayakEntity): RectObstacle[] {
  const wp = arena.waterpark;
  if (!wp || !wp.waterfallPool || wp.ramps.length < 2) return [];
  const pool = wp.waterfallPool;
  const [leftRamp, rightRamp] = wp.ramps;
  const rects: RectObstacle[] = [];

  // 1. North headwall backing behind the upper pool (extends north past outer bounds so no boat wedges behind!)
  rects.push({
    x: leftRamp.x,
    y: -120,
    w: rightRamp.x + rightRamp.w - leftRamp.x,
    h: pool.y + 120,
    kind: 'wall',
  });

  // 2. Ramp guide walls (North & South flume rails framing the climbable ramp chutes)
  const railThick = 24;
  for (const ramp of wp.ramps) {
    // North guide wall (bridges pool.y down to ramp.y if ramp is slightly inset)
    const northH = Math.max(railThick, ramp.y - pool.y + railThick);
    rects.push({
      x: ramp.x,
      y: ramp.y - northH,
      w: ramp.w,
      h: northH,
      kind: 'wall',
    });
    // South guide wall (prevents clipping out the side of the elevated ramp)
    rects.push({
      x: ramp.x,
      y: ramp.y + ramp.h,
      w: ramp.w,
      h: railThick,
      kind: 'wall',
    });
  }

  // 3. Small corner waterfall stone pillars between ramp south rail and waterfall drop lip (SW & SE corners)
  const southPierY = leftRamp.y + leftRamp.h;
  const southPierH = Math.max(0, pool.dropEdgeY - southPierY);
  if (southPierH > 4) {
    rects.push({ x: pool.x - 26, y: southPierY, w: 30, h: southPierH + 8, kind: 'wall' });
    rects.push({ x: pool.x + pool.w - 4, y: southPierY, w: 30, h: southPierH + 8, kind: 'wall' });
  }

  // 4. ONE-WAY WATERFALL CLIFF!
  // Solid when boat is down in the lower lagoon (and not climbing a ramp or plunging down),
  // completely passable when climbing up a ramp or sailing down off the upper pool!
  const isHighOrPlunging = kayak.z >= pool.elevation * 0.45 || kayak.onRamp || kayak.plungeTimer > 0;
  if (!isHighOrPlunging) {
    rects.push({
      x: pool.x,
      y: pool.y,
      w: pool.w,
      h: pool.h,
      kind: 'wall',
    });
  }

  return rects;
}

/**
 * Resolves collisions between a kayak capsule and all arena obstacles, wooden docks,
 * and elevation-aware waterfall/ramp walls.
 */
export function resolveKayakEnvironmentCollisions(
  arena: ArenaMap,
  kayak: KayakEntity,
  onBump?: (pos: Vec2, impactSpeed: number) => void
): void {
  const wp = arena.waterpark;
  if (!wp) return;

  const colliders: RectObstacle[] = [
    ...arena.obstacles,
    dockAsRect(wp.docks[0]),
    dockAsRect(wp.docks[1]),
    ...getWaterfallCollidersForKayak(arena, kayak),
  ];
  const r = WATERPARK.kayak.hullRadius;
  const spineHalf = WATERPARK.kayak.spineHalf;
  const sampleOffsets = [0, spineHalf * 0.5, -spineHalf * 0.5, spineHalf, -spineHalf];
  let maxImpact = 0;
  let impactPt: Vec2 | null = null;

  for (let pass = 0; pass < 3; pass++) {
    let anyHit = false;
    const fx = Math.cos(kayak.angle);
    const fy = Math.sin(kayak.angle);

    for (const off of sampleOffsets) {
      const sx = kayak.pos.x + fx * off;
      const sy = kayak.pos.y + fy * off;

      for (const obs of colliders) {
        if (!circleIntersectsRect({ x: sx, y: sy }, r, obs)) continue;
        let nx = 0;
        let ny = 0;
        let overlap = 0;

        if (obs.shape === 'ellipse') {
          const cx = obs.x + obs.w * 0.5;
          const cy = obs.y + obs.h * 0.5;
          const rx = obs.w * 0.5 + r;
          const ry = obs.h * 0.5 + r;
          const dx = sx - cx;
          const dy = sy - cy;
          const u = dx / rx;
          const v = dy / ry;
          const m = Math.hypot(u, v);
          if (m > 1e-6 && m < 1) {
            const gx = u / rx;
            const gy = v / ry;
            const gm = Math.hypot(gx, gy) || 1;
            nx = gx / gm;
            ny = gy / gm;
            const scaleOut = 1 / m;
            const targetX = cx + dx * scaleOut;
            const targetY = cy + dy * scaleOut;
            overlap = Math.hypot(targetX - sx, targetY - sy);
          } else {
            nx = 0;
            ny = -1;
            overlap = 2;
          }
        } else {
          const closestX = Math.max(obs.x, Math.min(sx, obs.x + obs.w));
          const closestY = Math.max(obs.y, Math.min(sy, obs.y + obs.h));
          const dx = sx - closestX;
          const dy = sy - closestY;
          const d = Math.hypot(dx, dy);
          if (d > 1e-5) {
            nx = dx / d;
            ny = dy / d;
            overlap = r - d;
          } else {
            const leftPen = sx - obs.x;
            const rightPen = obs.x + obs.w - sx;
            const topPen = sy - obs.y;
            const bottomPen = obs.y + obs.h - sy;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) {
              nx = -1;
              overlap = leftPen + r;
            } else if (minPen === rightPen) {
              nx = 1;
              overlap = rightPen + r;
            } else if (minPen === topPen) {
              ny = -1;
              overlap = topPen + r;
            } else {
              ny = 1;
              overlap = bottomPen + r;
            }
          }
        }

        if (overlap <= 0) continue;
        anyHit = true;

        kayak.pos.x += nx * overlap;
        kayak.pos.y += ny * overlap;

        const rx = fx * off;
        const ry = fy * off;
        const vpx = kayak.vel.x - kayak.angVel * ry;
        const vpy = kayak.vel.y + kayak.angVel * rx;
        const vn = vpx * nx + vpy * ny;
        if (vn < 0) {
          if (-vn > maxImpact) {
            maxImpact = -vn;
            impactPt = { x: sx, y: sy };
          }
          const restitution = 0.2;
          const jn = -(1 + restitution) * vn;
          kayak.vel.x += nx * jn;
          kayak.vel.y += ny * jn;
          if (off !== 0) {
            const cross = rx * ny - ry * nx;
            kayak.angVel += (cross * jn * 0.4) / WATERPARK.kayak.hullInertia;
          }
        }
        if (off !== 0 && overlap > 0.2) {
          const cross = rx * ny - ry * nx;
          kayak.angle = normalizeAngle(kayak.angle + (cross * overlap) / 4200);
        }
      }
    }
    if (!anyHit) break;
  }
  if (impactPt && maxImpact > 85) {
    onBump?.(impactPt, maxImpact);
  }
}

/**
 * Resolves hull-to-hull collisions between pairs of kayaks on matching elevation levels!
 */
export function resolveKayakKayakCollisions(
  kayaks: KayakEntity[],
  onBump?: (pos: Vec2, impactSpeed: number) => void
): void {
  const r = WATERPARK.kayak.hullRadius;
  const minDist = r * 2;
  const half = WATERPARK.kayak.spineHalf;

  for (let i = 0; i < kayaks.length; i++) {
    for (let j = i + 1; j < kayaks.length; j++) {
      const a = kayaks[i];
      const b = kayaks[j];
      // Boats on different vertical tiers (upper waterfall pool vs lower lagoon) pass cleanly!
      if (Math.abs(a.z - b.z) > 26) continue;

      const maxSpan = (half + r) * 2 + 4;
      if (Math.abs(a.pos.x - b.pos.x) > maxSpan || Math.abs(a.pos.y - b.pos.y) > maxSpan) {
        continue;
      }

      const afx = Math.cos(a.angle);
      const afy = Math.sin(a.angle);
      const bfx = Math.cos(b.angle);
      const bfy = Math.sin(b.angle);

      let bestDistSq = Infinity;
      let bestSa = 0;
      let bestSb = 0;

      const probes = [-half, 0, half];
      for (const sa of probes) {
        const px = a.pos.x + afx * sa;
        const py = a.pos.y + afy * sa;
        const sb = Math.max(-half, Math.min(half, (px - b.pos.x) * bfx + (py - b.pos.y) * bfy));
        const qx = b.pos.x + bfx * sb;
        const qy = b.pos.y + bfy * sb;
        const d2 = (px - qx) ** 2 + (py - qy) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestSa = sa;
          bestSb = sb;
        }
      }
      for (const sb of probes) {
        const qx = b.pos.x + bfx * sb;
        const qy = b.pos.y + bfy * sb;
        const sa = Math.max(-half, Math.min(half, (qx - a.pos.x) * afx + (qy - a.pos.y) * afy));
        const px = a.pos.x + afx * sa;
        const py = a.pos.y + afy * sa;
        const d2 = (px - qx) ** 2 + (py - qy) ** 2;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestSa = sa;
          bestSb = sb;
        }
      }

      if (bestDistSq >= minDist * minDist) continue;
      const dist = Math.sqrt(bestDistSq);
      const pax = a.pos.x + afx * bestSa;
      const pay = a.pos.y + afy * bestSa;
      const pbx = b.pos.x + bfx * bestSb;
      const pby = b.pos.y + bfy * bestSb;

      const nx = dist > 1e-4 ? (pbx - pax) / dist : 1;
      const ny = dist > 1e-4 ? (pby - pay) / dist : 0;
      const overlap = minDist - dist;

      a.pos.x -= nx * overlap * 0.5;
      a.pos.y -= ny * overlap * 0.5;
      b.pos.x += nx * overlap * 0.5;
      b.pos.y += ny * overlap * 0.5;

      const rvx = b.vel.x - a.vel.x;
      const rvy = b.vel.y - a.vel.y;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const imp = -0.62 * vn;
        applyKayakImpulseAtPoint(a, { x: pax, y: pay }, -nx * imp, -ny * imp, 0.7);
        applyKayakImpulseAtPoint(b, { x: pbx, y: pby }, nx * imp, ny * imp, 0.7);
        if (-vn > 75) {
          onBump?.({ x: (pax + pbx) * 0.5, y: (pay + pby) * 0.5 }, -vn);
        }
      }
    }
  }
}

/**
 * Resolves bouncy hull collisions between kayaks and orbiting giant inflatable rubber ducks!
 */
export function resolveKayakDuckCollisions(
  kayaks: KayakEntity[],
  ducks: WhirlpoolDuckEntity[],
  onBump?: (pos: Vec2, impactSpeed: number, duck: WhirlpoolDuckEntity) => void
): void {
  if (ducks.length === 0) return;
  const r = WATERPARK.kayak.hullRadius;
  const spineHalf = WATERPARK.kayak.spineHalf;
  const sampleOffsets = [0, spineHalf * 0.55, -spineHalf * 0.55, spineHalf, -spineHalf];

  for (const kayak of kayaks) {
    // Airborne geyser-launched kayaks soar cleanly over ducks!
    if (kayak.plungeTimer > 0 && kayak.z > 22) continue;
    if (kayak.vortexCaptureTimer > 0) continue;

    const fx = Math.cos(kayak.angle);
    const fy = Math.sin(kayak.angle);
    for (const duck of ducks) {
      const minDist = r + duck.radius;
      let maxPen = 0;
      let bestNx = 1;
      let bestNy = 0;
      let bestOff = 0;
      let bestPt: Vec2 | null = null;

      for (const off of sampleOffsets) {
        const sx = kayak.pos.x + fx * off;
        const sy = kayak.pos.y + fy * off;
        const dx = sx - duck.pos.x;
        const dy = sy - duck.pos.y;
        const d = Math.hypot(dx, dy);
        if (d < minDist) {
          const pen = minDist - d;
          if (pen > maxPen) {
            maxPen = pen;
            bestNx = d > 1e-4 ? dx / d : 1;
            bestNy = d > 1e-4 ? dy / d : 0;
            bestOff = off;
            bestPt = { x: sx, y: sy };
          }
        }
      }

      if (maxPen <= 0 || !bestPt) continue;
      kayak.pos.x += bestNx * maxPen;
      kayak.pos.y += bestNy * maxPen;

      const rx = fx * bestOff;
      const ry = fy * bestOff;
      const vpx = kayak.vel.x - kayak.angVel * ry;
      const vpy = kayak.vel.y + kayak.angVel * rx;
      const vn = vpx * bestNx + vpy * bestNy;
      if (vn < 0) {
        const jn = -(1 + WATERPARK.whirlpool.duckRestitution) * vn;
        kayak.vel.x += bestNx * jn;
        kayak.vel.y += bestNy * jn;
        if (bestOff !== 0) {
          const cross = rx * bestNy - ry * bestNx;
          kayak.angVel += (cross * jn * 0.42) / WATERPARK.kayak.hullInertia;
        }
        const impact = -vn;
        if (impact > 45) {
          triggerDuckSquash(duck, Math.min(1.6, impact / 155));
          onBump?.(bestPt, impact, duck);
        }
      }
    }
  }
}

/** True if a segment from `a` to `b` intersects circle `(center, radius)`. */
function segmentIntersectsCircle(a: Vec2, b: Vec2, center: Vec2, radius: number): boolean {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) {
    return Math.hypot(a.x - center.x, a.y - center.y) <= radius;
  }
  const t = Math.max(0, Math.min(1, ((center.x - a.x) * vx + (center.y - a.y) * vy) / lenSq));
  const px = a.x + vx * t;
  const py = a.y + vy * t;
  return Math.hypot(px - center.x, py - center.y) <= radius;
}

/** True if a candidate open-lake point is cleanly navigable water (off docks, off reefs/ramps/cliff edges, inside buoys). */
export function isOpenLakeSpot(
  arena: ArenaMap,
  pt: Vec2,
  pad = 34,
  allowUpperPool = true,
  allowInnerVortexRim = false
): boolean {
  const wp = arena.waterpark;
  if (!wp) return false;
  if (outsideArena(arena, pt, pad)) return false;
  for (const dock of wp.docks) {
    if (isOnDock(dock, pt, pad + 32)) return false;
  }
  if (wp.whirlpool) {
    // Keep random items & fish spawns cleanly outside the central vortex capture eye
    const eyeMargin = allowInnerVortexRim ? 26 : pad + 42;
    const dCenter = Math.hypot(pt.x - wp.whirlpool.center.x, pt.y - wp.whirlpool.center.y);
    if (dCenter < wp.whirlpool.eyeRadius + eyeMargin) return false;
  }
  // Keep spawns off the ramp chutes & ramp guide rails so items/mines don't clog the climb!
  for (const ramp of wp.ramps) {
    if (
      pt.x >= ramp.x - pad - 18 &&
      pt.x <= ramp.x + ramp.w + pad + 18 &&
      pt.y >= ramp.y - pad - 30 &&
      pt.y <= ramp.y + ramp.h + pad + 30
    ) {
      return false;
    }
  }
  const pool = wp.waterfallPool;
  if (pool && wp.ramps.length >= 2) {
    // Never spawn north of the upper pool headwall
    if (pt.y < pool.y + pad + 12 && pt.x >= wp.ramps[0].x - pad && pt.x <= wp.ramps[1].x + wp.ramps[1].w + pad) {
      return false;
    }
    if (isInWaterfallPool(pool, pt, pad + 18)) {
      if (!allowUpperPool) return false;
      // Inside upper pool: stay comfortably away from walls and cliff lip!
      if (
        pt.x < pool.x + pad + 18 ||
        pt.x > pool.x + pool.w - pad - 18 ||
        pt.y < pool.y + pad + 18 ||
        pt.y > pool.dropEdgeY - pad - 24
      ) {
        return false;
      }
    }
  }
  if (arena.obstacles.some((o) => circleIntersectsRect(pt, pad, o))) return false;
  return true;
}

/** Checks if a water gun shot from `from` to `to` is blocked by a solid sea reef/buoy, orbiting rubber duck, or low-to-high waterfall wall. */
export function waterParkShotBlocked(
  arena: ArenaMap,
  from: Vec2,
  to: Vec2,
  fromZ = 14,
  toZ = 14,
  ducks?: readonly WhirlpoolDuckEntity[]
): boolean {
  if (
    arena.obstacles.some(
      (obs) => obs.prop !== undefined && !obs.jumpable && segmentIntersectsRect(from, to, obs)
    )
  ) {
    return true;
  }
  if (ducks && ducks.length > 0) {
    for (const duck of ducks) {
      if (segmentIntersectsCircle(from, to, duck.pos, duck.radius * 0.94)) {
        return true;
      }
    }
  }
  // Low shots aimed from the lower lagoon cannot pass THROUGH the solid waterfall cliff body
  // unless they're arching up toward a target on the upper terrace.
  const wp = arena.waterpark;
  if (wp?.waterfallPool && fromZ < wp.waterfallPool.elevation * 0.5 && toZ < wp.waterfallPool.elevation * 0.5) {
    const pool = wp.waterfallPool;
    const cliffRect: RectObstacle = { x: pool.x, y: pool.y, w: pool.w, h: pool.h, kind: 'wall' };
    if (segmentIntersectsRect(from, to, cliffRect)) return true;
  }
  return false;
}

/** Returns the water-park buoy perimeter rectangle `[minX, maxX, minY, maxY]`. */
export function getWaterParkBuoyBounds(arena: ArenaMap): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  const inset = arena.waterpark?.buoyInset ?? WALL_THICKNESS;
  return {
    minX: inset,
    maxX: arena.width - inset,
    minY: inset,
    maxY: arena.height - inset,
  };
}
