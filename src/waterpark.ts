import { circleIntersectsRect, outsideArena, segmentIntersectsRect, WALL_THICKNESS } from './arena';
import type { ArenaMap, PlayerId, PlayerState, RectObstacle, TeamId, Vec2 } from './types';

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

export interface WaterParkArenaConfig {
  docks: [DockZone, DockZone];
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
  angle: number;
  angVel: number;
  /** Visual roll (heel) & pitch from waves, turns, paddle strokes & water-jet impacts. */
  roll: number;
  rollVel: number;
  pitch: number;
  pitchVel: number;
  /** Current occupants (null if seat is empty). */
  driverId: PlayerId | null;
  gunnerId: PlayerId | null;
  /** Team currently claiming this boat while occupied (null when empty). */
  team: TeamId | null;
  /** Bow water cannon angle relative to `angle`, clamped to [-gunHalfArc, +gunHalfArc]. */
  gunRelAngle: number;
  /** Target relative aim angle requested by the gunner. */
  gunTargetRelAngle: number;
  /** Recoil animation timer (s) on the bow water cannon. */
  gunRecoil: number;
  /** Gunner charge progress [0..1] for Power Blast visuals on the turret. */
  gunCharge: number;
  /** Shared swap cooldown (s) preventing rapid double-swap glitches. */
  swapCooldown: number;
  /** Active paddle animation mode driven by driver controls. */
  paddleMode: PaddleMode;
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
  /** Remaining duration (s) of an active Kayak Power-Stroke / Water-Jet Dash surge. */
  dashTimer: number;
  /** +1 forward dash surge, -1 reverse dash surge, 0 none/gunner jet recoil. */
  dashDirSign: -1 | 0 | 1;
  /** Pressurized bow water gun tank cells (0..WATERPARK.gun.capacity), auto-pumped from the lake! */
  gunWater: number;
  /** 0..1 fractional fill progress of the next water cell being pumped from the lake. */
  gunWaterRefill: number;
  /** Brief pause (s) after firing before the lake intake pump resumes refilling. */
  gunRefillDelay: number;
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
}

export interface WaterSplashEvent {
  id: number;
  pos: Vec2;
  radius: number;
  kind: 'paddle' | 'jet-hit' | 'ko' | 'board' | 'fish' | 'mine';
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
  /** Wetness stacks (0..3) from enemy high-pressure water guns. */
  wet: number;
  wetRemaining: number;
  wetSource: number;
  killedBy?: number;
  /** Water gun hold charge timer (s) while seated in Gunner seat. */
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
  /** True while the Gunner is actively pressing a directional/aim input (shows water-gun aim guide). */
  aimingGun: boolean;
  /** Hold timer (s) while holding Jump near a dock to disembark. */
  disembarkHoldTimer: number;
  /** True when the current Jump hold began while near a dock (tap swaps seats, hold disembarks). */
  jumpHoldStartedNearDock: boolean;
  /** Continuous idle timer (s) aboard a kayak used to trigger automatic Healing Pack grooming. */
  idleGroomTimer: number;
}

export const WATERPARK = {
  dockHeight: 16,
  kayak: {
    /** Distance from kayak center to bow/stern collision sphere centers (50% longer sleek hull!). */
    spineHalf: 65,
    /** Capsule collision radius (total hull length = 2*(65+21) = 172, ~1.5x of 114; width = 42). */
    hullRadius: 21,
    /** Cockpit seat X-offsets along kayak heading (+ = bow, - = stern). */
    driverSeatOffset: -35,
    gunnerSeatOffset: 26,
    seatZ: 10,
    /** Bow-mounted water cannon swivel pivot offset from kayak center (right ahead of Gunner!). */
    gunMountOffset: 50,
    gunMuzzleExtra: 22,
    /** Driver boat-relative propulsion & steering (smooth water glide + rotational inertia). */
    fwdAccel: 465,
    revAccel: 275,
    fwdDrag: 1.65,
    latDrag: 4.5,
    turnAccel: 8.8,
    angDrag: 3.8,
    maxSpeed: 430,
    /** Sprint surge speed cap, impulse & duration when Driver or Gunner activates Dash! */
    dashImpulse: 350,
    dashAccel: 760,
    dashMaxSpeed: 640,
    dashDuration: 0.34,
    gunnerDashImpulse: 275,
    maxAngVel: 5.8,
    /** Rotational moment of inertia for 2D rigid-body torque: Δω = (r × I) / hullInertia. */
    hullInertia: 4250,
    /** Boarding & disembarking reach from docks (scaled for longer hull mooring). */
    boardReach: 168,
    dockExitReach: 148,
    /** Hold Jump duration (s) near a dock to disembark cleanly without accidental swaps. */
    disembarkHoldSec: 0.4,
    /** Idle duration (s) aboard a kayak before automatic Healing Pack grooming starts. */
    idleGroomDelay: 0.35,
    /** Seat swap cooldowns & hop animation. */
    swapCooldownSolo: 0.25,
    swapCooldownTandem: 0.65,
    seatHopDuration: 0.22,
    /** Unmanned kayak auto-drift back to home dock. */
    emptyReturnDelay: 4.5,
    emptyReturnUrgentDelay: 1.8,
    emptyReturnSpeed: 155,
  },
  gun: {
    /** Forward firing half-cone (±56° = 112° total bow sector, non-360°!). */
    halfArc: (56 * Math.PI) / 180,
    /** Pressurized bow water tank capacity & automatic lake-intake pump refill rate (cells/sec). */
    capacity: 5,
    refillRate: 1.65,
    refillPause: 0.38,
    emptyFlashTime: 0.42,
    slewRate: 12.0,
    speed: 860,
    range: 520,
    damage: 11,
    impulse: 160,
    wet: 1,
    radius: 8,
    aimAssistAngle: (5 * Math.PI) / 180,
    power: {
      chargeSeconds: 0.55,
      cost: 2,
      speed: 990,
      range: 675,
      damage: 22,
      widthMult: 1.75,
      impulse: 295,
      wet: 2,
      recoil: 90,
      splashFrac: 0.35,
    },
    recoilTime: 0.22,
    powerRecoilTime: 0.32,
    wetDuration: 4.5,
    wetDamage: [0, 0.004, 0.008, 0.015] as readonly number[],
  },
  fish: {
    schoolRadius: 56,
    schoolWarnSec: 3.0,
    schoolFirstDelay: 11.0,
    schoolEatReach: 96,
    surfaceRadius: 24,
    surfaceEatReach: 68,
    pawExtraReach: 30,
    eatRateAuto: 28,
    eatRatePaw: 40,
    surfaceRefillInterval: 24,
  },
  mines: {
    maxSmall: 3,
    maxMedium: 4,
    spawnInterval: 9.0,
    blastImpulse: 390,
    blastRadiusPad: 22,
  },
  crates: {
    maxSmall: 3,
    maxMedium: 4,
    spawnInterval: 13,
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
    wet: 0,
    wetRemaining: 0,
    wetSource: -1,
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

/**
 * Extracts horizontal kayak steering [-1..1] from raw directional input, ignoring
 * vertical (up/down) pushes so analog stick drift never wiggles the bow.
 */
export function extractKayakSteer(vec: Vec2 | null | undefined): number {
  if (!vec) return 0;
  const ax = Math.abs(vec.x);
  const ay = Math.abs(vec.y);
  // Ignore pushes inside a steep vertical cone (up/down tilts) and tiny center noise.
  if (ax <= 0.08 || ay > ax * 1.8) return 0;
  const mag = Math.min(1, (ax - 0.08) / 0.92);
  return Math.sign(vec.x) * mag;
}

export function waterParkGunCharge(p: PlayerState): number {
  const wp = p.waterpark;
  if (!wp || wp.kayakId === null || wp.seat !== 'gunner' || wp.gunHoldTime <= 0) return 0;
  return Math.min(1, (wp.gunHoldTime + 1e-7) / WATERPARK.gun.power.chargeSeconds);
}

export function clampGunRelAngle(relAngle: number): number {
  const maxArc = WATERPARK.gun.halfArc;
  return Math.max(-maxArc, Math.min(maxArc, normalizeAngle(relAngle)));
}

export function isAngleInGunArc(kayakAngle: number, targetWorldAngle: number, margin = 0): boolean {
  const diff = Math.abs(normalizeAngle(targetWorldAngle - kayakAngle));
  return diff <= WATERPARK.gun.halfArc + margin;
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
  const x =
    dock.side === 0
      ? dock.x + dock.w - margin
      : dock.x + margin;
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
    const d = kayakHullClosestPoint(k, cat.pos).dist;
    if (d > WATERPARK.kayak.boardReach) continue;
    // Slight preference for a friendly kayak that already has a teammate waiting so 2-cat crews pair up!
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
 * Applies a true 2D rigid-body impulse `(impulseX, impulseY)` at world point `hitPoint` on `kayak`:
 * - Linear velocity changes by `I / M` (M = 1)
 * - Angular velocity changes by `(r × I) / hullInertia`, creating bow deflection & stern fishtail!
 * - Also excites visual hull roll & pitch for crisp water impact feedback.
 */
export function applyKayakImpulseAtPoint(
  kayak: KayakEntity,
  hitPoint: Vec2,
  impulseX: number,
  impulseY: number
): { torque: number; deltaAngVel: number } {
  kayak.vel.x += impulseX;
  kayak.vel.y += impulseY;

  const rx = hitPoint.x - kayak.pos.x;
  const ry = hitPoint.y - kayak.pos.y;
  const torque = rx * impulseY - ry * impulseX;
  const deltaAngVel = torque / WATERPARK.kayak.hullInertia;
  kayak.angVel = Math.max(
    -WATERPARK.kayak.maxAngVel,
    Math.min(WATERPARK.kayak.maxAngVel, kayak.angVel + deltaAngVel)
  );

  // Clamp linear velocity to sane physical peak
  const spd = Math.hypot(kayak.vel.x, kayak.vel.y);
  if (spd > WATERPARK.kayak.maxSpeed) {
    kayak.vel.x *= WATERPARK.kayak.maxSpeed / spd;
    kayak.vel.y *= WATERPARK.kayak.maxSpeed / spd;
  }

  // Excite realistic hull heel (roll) & nose pitch from impact vector in boat frame
  const fx = Math.cos(kayak.angle);
  const fy = Math.sin(kayak.angle);
  const rightX = -fy;
  const rightY = fx;
  const latImp = impulseX * rightX + impulseY * rightY;
  const fwdImp = impulseX * fx + impulseY * fy;
  kayak.rollVel += Math.max(-4.5, Math.min(4.5, latImp * 0.015));
  kayak.pitchVel += Math.max(-3.0, Math.min(3.0, -fwdImp * 0.008));
  kayak.hitFlash = 0.24;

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
        gunWater: WATERPARK.gun.capacity,
        gunWaterRefill: 0,
        gunRefillDelay: 0,
      });
    }
  }
  return kayaks;
}

export function createInitialFishSchool(arena: ArenaMap, interval: number, maxAmount: number): FishSchoolEntity {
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
  };
}

/**
 * Distributes `desiredAmount` of Energy (NEVER HP!) equally across all living crew members on `kayak`,
 * automatically overflowing any remainder from a full crewmate into their boat partner.
 * Returns the exact amount of fish food consumed.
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

  // Two crew members: split equally first, then overflow any surplus to the partner!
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
 * Resolves collisions between an elongated kayak capsule and all arena obstacles + both wooden docks.
 * Testing bow, midship, and stern circles produces natural glancing yaw turns off reefs and docks
 * instead of snagging!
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
  ];
  const r = WATERPARK.kayak.hullRadius;
  const spineHalf = WATERPARK.kayak.spineHalf;
  // 5 overlapping circles along the elongated spine (spacing 32.5 < 2*21 = 42) -> 100% solid capsule!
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
        // Compute push-out vector for this sample circle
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
            // Approximate separation distance along outward normal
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

        // Point velocity at contact: v_pt = v + ω × r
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
          // Gentle elastic bounce + glancing yaw torque when bow/stern grazes a reef!
          const restitution = 0.22;
          const jn = -(1 + restitution) * vn;
          kayak.vel.x += nx * jn;
          kayak.vel.y += ny * jn;
          if (off !== 0) {
            const cross = rx * ny - ry * nx;
            kayak.angVel += (cross * jn * 0.48) / WATERPARK.kayak.hullInertia;
          }
        }
        // Subtle positional yaw push so a bow stuck against a round reef glides smoothly around it
        if (off !== 0 && overlap > 0.2) {
          const cross = rx * ny - ry * nx;
          kayak.angle = normalizeAngle(kayak.angle + (cross * overlap) / 4800);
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
 * Resolves hull-to-hull collisions between pairs of kayaks using capsule closest points
 * and applies realistic linear bounce + angular spin torque!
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
      const maxSpan = (half + r) * 2 + 4;
      if (Math.abs(a.pos.x - b.pos.x) > maxSpan || Math.abs(a.pos.y - b.pos.y) > maxSpan) {
        continue;
      }

      // Closest points between segment A and segment B (fast 5-sample iterative refinement)
      const afx = Math.cos(a.angle);
      const afy = Math.sin(a.angle);
      const bfx = Math.cos(b.angle);
      const bfy = Math.sin(b.angle);

      let bestDistSq = Infinity;
      let bestSa = 0;
      let bestSb = 0;

      // Project endpoints and midpoints onto the other spine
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
        applyKayakImpulseAtPoint(a, { x: pax, y: pay }, -nx * imp, -ny * imp);
        applyKayakImpulseAtPoint(b, { x: pbx, y: pby }, nx * imp, ny * imp);
        if (-vn > 75) {
          onBump?.({ x: (pax + pbx) * 0.5, y: (pay + pby) * 0.5 }, -vn);
        }
      }
    }
  }
}

/** True if a candidate open-lake point is cleanly navigable water (off docks, off reefs, inside buoys). */
export function isOpenLakeSpot(arena: ArenaMap, pt: Vec2, pad = 34): boolean {
  const wp = arena.waterpark;
  if (!wp) return false;
  if (outsideArena(arena, pt, pad)) return false;
  for (const dock of wp.docks) {
    if (isOnDock(dock, pt, pad + 32)) return false;
  }
  if (arena.obstacles.some((o) => circleIntersectsRect(pt, pad, o))) return false;
  return true;
}

/** Checks if a water gun shot from `from` to `to` is blocked by a solid sea reef/buoy (ignores outer perimeter). */
export function waterParkShotBlocked(arena: ArenaMap, from: Vec2, to: Vec2): boolean {
  return arena.obstacles.some(
    (obs) => obs.prop !== undefined && !obs.jumpable && segmentIntersectsRect(from, to, obs)
  );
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
