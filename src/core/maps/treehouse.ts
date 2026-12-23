import { clampToFootprint, onFootprint, outsideArena } from '../arena';
import { CAN_MAX_HP_HEAL, CAN_OPENED_LIFETIME } from './kitchenItems';
import type { ArenaMap, PlayerState, Vec2 } from '../types';

export interface SeesawConfig {
  id: string;
  /** World-space center of the fulcrum log */
  pivot: Vec2;
  /** Unit direction angle (radians) pointing from Hammer End -> Launch End */
  angle: number;
  /** Distance from pivot center to each end pad center */
  armLength: number;
  /** Half-width of the timber seesaw plank */
  plankHalfWidth: number;
  /** Interactive detection radius of the Launch End & Hammer End pads */
  padRadius: number;
  /** Target Tier-3 treehouse deck landing coordinates for a full high-drop slam */
  launchTarget: Vec2;
  /** Target elevation (Tier-3 surfaceHeight) */
  launchTargetZ: number;
  /** Center of the adjacent Tier-2 slam platform (for jump-assist & AI guidance) */
  slamPlatformPos: Vec2;
  /** Elevation of the adjacent Tier-2 slam platform */
  slamPlatformZ: number;
  /** Center of the adjacent Tier-1 stepping stump leading up to the Tier-2 platform */
  stepStumpPos: Vec2;
}

export interface TreehouseBridgeConfig {
  id: string;
  /** World-space start anchor of the bridge centerline */
  start: Vec2;
  /** World-space end anchor of the bridge centerline */
  end: Vec2;
  /** Midpoint world X (matches RectObstacle center X) */
  cx: number;
  /** Midpoint world Y (matches RectObstacle center Y) */
  cy: number;
  /** Total span length along the bridge centerline */
  length: number;
  /** Walkable plank width perpendicular to the bridge centerline */
  width: number;
  /** Orientation angle (radians) from `start` -> `end` */
  angle: number;
  /** Walkable deck elevation */
  z: number;
  /** Architectural bridge craft style ('rope' = classic catenary hemp suspension; 'vine' = arched timber truss + trailing ivy) */
  style: 'rope' | 'vine';
}

/** A slow, solo route up to the canopy: a vine ladder hanging off a deck's front lip. */
export interface VineLadderConfig {
  id: string;
  /** Ground point at the foot of the ladder. Pressing Jump within reach starts the climb. */
  base: Vec2;
  /** Where the climbing cat hangs, just outside the deck's front lip. */
  hang: Vec2;
  /** Landing spot on top of the canopy deck. */
  top: Vec2;
  topZ: number;
  /** Facing angle while climbing (toward the deck). */
  faceAngle: number;
}

export interface LadderClimbState {
  ladderId: string;
  /** Climb progress [0..1]. */
  progress: number;
  startPos: Vec2;
}

export interface TreehouseArenaConfig {
  seesaws: SeesawConfig[];
  bridges: TreehouseBridgeConfig[];
  ladders: VineLadderConfig[];
  /** Elevation of the Tier-3 treehouse decks and rope bridges */
  canopyZ: number;
}

export interface SeesawActiveSwing {
  highPower: boolean;
  elapsed: number;
  duration: number;
  startTilt: number;
  targetTilt: number;
  slammerId: number;
  slammerStartPos: Vec2;
  slammerStartZ: number;
  riders: Array<{
    id: number;
    startPos: Vec2;
    startZ: number;
  }>;
}

export interface SeesawEntity {
  id: string;
  config: SeesawConfig;
  /** World-space center of the low Launch End */
  launchPos: Vec2;
  /** World-space center of the raised Hammer End */
  hammerPos: Vec2;
  /**
   * Normalized plank tilt in [-1.15 .. +1.15]:
   *  +1 = resting cocked position (Launch End LOW near ground, Hammer End HIGH up)
   *  -1 = slammed down (Hammer End DOWN, Launch End FLUNG UP!)
   */
  tilt: number;
  /** Tilt angular velocity (drives spring-damper rebound animation) */
  tiltVel: number;
  /** Active continuous lever-swing phase while the slammer drives the plank down and flings riders up */
  activeSwing: SeesawActiveSwing | null;
  /** Cooldown (s) before the seesaw can be slammed again */
  cooldown: number;
  /** Seconds elapsed since the last slam impact (for dust/ring/creak visual feedback) */
  lastSlamAge: number;
  /** Strength of the most recent slam */
  lastSlamKind: 'none' | 'low' | 'high';
  /** Player IDs currently standing ready on the low Launch End */
  waitingRiderIds: number[];
  /** Continuous phase for subtle launch-ready pulsing cues */
  waitPulse: number;
}

export interface PlayerTreehouseState {
  /** Elevation from which the cat's current airborne arc started */
  airborneFromZ: number;
  /** Highest elevation reached during the current airborne arc */
  peakZ: number;
  /** True on the previous tick if the cat was airborne */
  wasAirborne: boolean;
  /** Cooldown (s) before this cat can trigger a ground-level low bounce again */
  lowBounceCooldown: number;
  /** Brief timer (s) after being catapulted by a seesaw (for landing dust/feel) */
  catapultTimer: number;
  /** True during the ~0.16s continuous lever-swing while riding a seesaw plank down or up */
  onSeesawSwing: boolean;
  /** Active vine-ladder climb (null when not climbing). */
  climb: LadderClimbState | null;
}

export const TREEHOUSE = {
  /** Fulcrum axle world height & plank half-thickness (shared with 3D renderer so paws rest flush on the plank!) */
  seesawPivotY: 32,
  /** Drop from pivotY to the outer plank tip (armLength + 24) at tilt = ±1; keeps tip cleanly above grass & raised end above walking cats! */
  seesawTipDrop: 28,
  seesawPlankHalfThick: 3.5,
  /** Solid fulcrum center collision radius so grounded cats walk around the log pivot instead of clipping through it */
  seesawFulcrumRadius: 19,
  /** Continuous lever-swing duration (s) so the downward crush & upward fling read smoothly */
  highSwingDuration: 0.24,
  /** Brief bottom-out dwell (s) after impact before the plank springs back up */
  slamDwellDuration: 0.22,
  /** Max extra time (s) a cat standing on the downed Hammer End holds the plank down before spring-back nudges them off */
  hammerHoldMaxAge: 1.5,
  /** Starting Toy Springs per cat on Treehouse Park (lowered from 3 to encourage map control & kiting) */
  startSprings: 1,
  /** Minimum takeoff height required to trigger the seesaw (must drop from the adjacent slam stump!) */
  highSlamMinStartZ: 52,
  /** Cooldown after impact */
  highSlamCooldown: 0.92,
  /** Knockback shockwave radius (px) around Hammer End when slamming solo without a rider */
  soloSlamWaveRadius: 220,
  /** Peak damage dealt to nearby enemies by a solo seesaw slam shockwave */
  soloSlamWaveDamage: 14,
  /** Peak knockback speed (px/s) applied to nearby enemies by a solo seesaw slam */
  soloSlamWaveKnockback: 400,
  /** Brief hitstun (s) applied to enemies knocked back by a solo seesaw slam shockwave */
  soloSlamWaveHitstun: 0.28,
  /** Full stun duration (s) applied to enemies caught in a solo seesaw slam shockwave */
  soloSlamWaveStun: 0.35,
  /** Expanded knockback shockwave radius (px) around Hammer End when launching a teammate */
  slamWaveRadius: 360,
  /** Peak damage dealt to nearby enemies by a teamwork seesaw slam shockwave */
  slamWaveDamage: 22,
  /** Peak knockback speed (px/s) applied to nearby enemies by a teamwork seesaw slam */
  slamWaveKnockback: 520,
  /** Brief hitstun (s) applied to enemies knocked back by the seesaw slam shockwave */
  slamWaveHitstun: 0.38,
  /** Full stun duration (s) applied to enemies caught in the seesaw slam shockwave */
  slamWaveStun: 0.5,
  /** Temporary Nine Lives Shield duration (s) granted to grounded teammates upon launching a rider */
  slamShieldDuration: 3.0,
  /** Catapult trajectory clearance */
  highApexClearance: 96,
  /** Shared Cat Can stats now match across all arenas (re-exported here for compatibility) */
  canFoodScale: 1,
  /** Maximum total HP restored by a full Cat Can (shared across eaters alongside Energy) */
  canMaxHpHeal: CAN_MAX_HP_HEAL,
  /** Opened Cat Cans stay fresh for teammates to gather and share */
  canOpenedLifetime: CAN_OPENED_LIFETIME,
  /** Seconds to climb a vine ladder from the ground to the canopy (brisk 1.1s climb). */
  ladderClimbTime: 1.1,
  /** Randomized mid-match North/South canopy Mega Spring respawn cadence (seconds). */
  megaSpringRespawnMin: 8.5,
  megaSpringRespawnMax: 14.5,
  /** Probability a North/South Mega Spring rolls in when the canopy respawn timer fires. */
  megaSpringRespawnChance: 0.72,
  /** Maximum grounded Mega Springs simultaneously waiting on the North/South canopy decks. */
  megaSpringMaxOnCanopy: 2,
  /** Fraction of the climb spent stepping from where Jump was pressed onto the vine. */
  ladderMountFrac: 0.1,
  /** Fraction of the climb spent clambering over the deck lip onto the landing spot. */
  ladderDismountFrac: 0.1,
  /** How close to the ladder foot a grounded cat must be to start climbing. */
  ladderReach: 48,
  /** Push (px/s) away from the ladder when a climber lets go or is knocked off. */
  ladderDropPush: 70,
  /**
   * Sky-bridge walking assist: stick/keys within this many degrees of the bridge's length
   * walk along the planks. Only a push this far off the bridge line (nearly sideways)
   * means the player wants to hop off, so the cat walks off the side.
   */
  bridgeLeaveAngleDeg: 70,
  /**
   * Canopy deck / bridge edge assist: walking into an edge slides the cat along it. Only input
   * within this many degrees of straight off the edge counts as a deliberate hop down.
   */
  edgeLeaveAngleDeg: 20,
  /** How far ahead (world units) to look for the canopy edge while walking. */
  edgeLookAhead: 22,
  /** Gentle pull back toward the plank centerline (fraction of move input) while bridge-assisted. */
  bridgeCenterPull: 0.45,
} as const;

/** True if a cat center at `pos` would still be standing on a canopy-height surface (deck or bridge). */
function onCanopyAt(arena: ArenaMap, pos: Vec2, z: number, supportPad: number): boolean {
  return arena.obstacles.some(
    (o) =>
      o.jumpable &&
      o.surfaceHeight !== undefined &&
      Math.abs(o.surfaceHeight - z) <= 6 &&
      onFootprint(pos, o, supportPad)
  );
}

/**
 * For any canopy deck or circular corner perch on the Treehouse ring, finds the two sky bridges
 * docking into it and returns their outgoing unit directions plus the ring's inward perpendicular
 * normal (pointing straight toward the open central meadow).
 */
function canopyNodeRingAxes(
  arena: ArenaMap,
  node: ArenaMap['obstacles'][number]
): { u1: Vec2; u2: Vec2; inward: Vec2 } | null {
  const th = arena.treehouse;
  if (!th || th.bridges.length < 2) return null;
  const pcx = node.x + node.w * 0.5;
  const pcy = node.y + node.h * 0.5;
  const connected = th.bridges
    .map((b) => {
      const dStart = Math.hypot(b.start.x - pcx, b.start.y - pcy);
      const dEnd = Math.hypot(b.end.x - pcx, b.end.y - pcy);
      const fromStart = dStart <= dEnd;
      const dist = Math.min(dStart, dEnd);
      const sign = fromStart ? 1 : -1;
      return {
        dist,
        outDir: { x: Math.cos(b.angle) * sign, y: Math.sin(b.angle) * sign },
      };
    })
    .sort((a, b) => a.dist - b.dist);
  if (connected.length < 2 || connected[1].dist > Math.max(node.w, node.h) * 0.9) return null;
  const u1 = connected[0].outDir;
  const u2 = connected[1].outDir;
  const sx = u1.x + u2.x;
  const sy = u1.y + u2.y;
  const sl = Math.hypot(sx, sy);
  if (sl < 1e-4) return null;
  return { u1, u2, inward: { x: sx / sl, y: sy / sl } };
}

/**
 * Keyboard / controller move input for a cat walking toward the edge of a high Treehouse canopy
 * deck, circular mid-arc perch, or angled sky bridge: slides it smoothly along the edge tangent
 * (and curves around circular corner perches onto the next bridge!) instead of stepping off,
 * unless the player clearly pushes straight off the edge (within `edgeLeaveAngleDeg` of the
 * true jump-off normal).
 * `supportPad` must match the engine's standing-support footprint pad.
 */
export function canopyEdgeAssistMove(
  arena: ArenaMap,
  pos: Vec2,
  z: number,
  dir: Vec2 | null,
  supportPad: number
): Vec2 | null {
  const th = arena.treehouse;
  if (!th || !dir || th.bridges.length === 0 || Math.abs(z - th.bridges[0].z) > 6) return dir;
  const mag = Math.hypot(dir.x, dir.y);
  if (mag < 0.05) return dir;
  const ux = dir.x / mag;
  const uy = dir.y / mag;
  const look = TREEHOUSE.edgeLookAhead;
  // Keep a 3px inward safety buffer inside `supportPad` and probe the immediate next step (5px)
  // in addition to mid/far look-ahead so walking tangentially around a convex circular perch
  // can never poke 0.1px past the standing rim and trigger an accidental ledge-hop!
  const guardPad = supportPad - 3;
  const supported = (dx: number, dy: number) =>
    onCanopyAt(arena, { x: pos.x + dx * 5, y: pos.y + dy * 5 }, z, guardPad) &&
    onCanopyAt(arena, { x: pos.x + dx * (look * 0.5), y: pos.y + dy * (look * 0.5) }, z, guardPad) &&
    onCanopyAt(arena, { x: pos.x + dx * look, y: pos.y + dy * look }, z, guardPad);
  if (supported(ux, uy)) return dir;

  const leaveCos = Math.cos((TREEHOUSE.edgeLeaveAngleDeg * Math.PI) / 180);
  const stepOffProbe = { x: pos.x + ux * (look + 16), y: pos.y + uy * (look + 16) };
  const stepsIntoBoundary = outsideArena(arena, stepOffProbe, 28);

  // On any canopy deck or circular corner perch, walking along an arriving bridge across the deck
  // can hit the outer curved rim or outer corner head-on, which would trick a local rim-normal
  // check into dropping the cat off! Instead, test deliberate jump-offs against the canopy RING's
  // perpendicular normal (straight inward to the meadow, or straight outward away from both bridges)
  // — any bridge/turning direction slides smoothly around the curve straight onto the next bridge!
  const canopyNode = arena.obstacles.find(
    (o) =>
      o.jumpable &&
      o.prop !== 'rope-bridge' &&
      o.surfaceHeight !== undefined &&
      Math.abs(o.surfaceHeight - z) <= 6 &&
      onFootprint(pos, o, 4)
  );
  const ringAxes = canopyNode ? canopyNodeRingAxes(arena, canopyNode) : null;

  let outX = 0;
  let outY = 0;
  const SAMPLES = 16;
  for (let i = 0; i < SAMPLES; i++) {
    const a = (i / SAMPLES) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    if (!supported(ca, sa)) {
      outX += ca;
      outY += sa;
    }
  }
  const outLen = Math.hypot(outX, outY);

  if (!stepsIntoBoundary) {
    if (ringAxes) {
      // Only allow walking off a canopy deck/perch when pushing straight perpendicular to the
      // canopy ring (either straight into the central meadow, or straight outward away from both bridges).
      const dotInward = ux * ringAxes.inward.x + uy * ringAxes.inward.y;
      if (Math.abs(dotInward) >= leaveCos) return dir;
    } else if (outLen > 0.25) {
      const dotOut = (ux * outX + uy * outY) / outLen;
      if (dotOut >= leaveCos) return dir;
    }
  }

  // Slide smoothly along the nearest supported edge tangent (supports diagonal bridges & circular perches!)
  const baseAng = Math.atan2(uy, ux);
  const preferredBridge = ringAxes
    ? ux * ringAxes.u1.x + uy * ringAxes.u1.y >= ux * ringAxes.u2.x + uy * ringAxes.u2.y
      ? ringAxes.u1
      : ringAxes.u2
    : null;

  for (let deg = 6; deg <= 114; deg += 6) {
    const rad = (deg * Math.PI) / 180;
    const aPos = baseAng + rad;
    const aNeg = baseAng - rad;
    const okPos = supported(Math.cos(aPos), Math.sin(aPos));
    const okNeg = supported(Math.cos(aNeg), Math.sin(aNeg));
    if (okPos && !okNeg) return { x: Math.cos(aPos) * mag, y: Math.sin(aPos) * mag };
    if (okNeg && !okPos) return { x: Math.cos(aNeg) * mag, y: Math.sin(aNeg) * mag };
    if (okPos && okNeg) {
      if (preferredBridge) {
        const bDotPos = Math.cos(aPos) * preferredBridge.x + Math.sin(aPos) * preferredBridge.y;
        const bDotNeg = Math.cos(aNeg) * preferredBridge.x + Math.sin(aNeg) * preferredBridge.y;
        const best = bDotPos >= bDotNeg ? aPos : aNeg;
        return { x: Math.cos(best) * mag, y: Math.sin(best) * mag };
      }
      // Pick whichever branch aligns better with the inward direction
      const inDotPos = -(Math.cos(aPos) * outX + Math.sin(aPos) * outY);
      const inDotNeg = -(Math.cos(aNeg) * outX + Math.sin(aNeg) * outY);
      const best = inDotPos >= inDotNeg ? aPos : aNeg;
      return { x: Math.cos(best) * mag, y: Math.sin(best) * mag };
    }
  }
  return { x: 0, y: 0 };
}

/**
 * Keyboard / controller move input for a cat standing on a Treehouse sky bridge, bent so it walks
 * along the bridge unless the player clearly pushes sideways to hop off. Returns `dir` unchanged
 * when the cat isn't on a bridge (or is on a deck the bridge connects to), when there's no input,
 * or when the input is a deliberate jump-off.
 */
export function bridgeAssistMove(arena: ArenaMap, pos: Vec2, z: number, dir: Vec2 | null): Vec2 | null {
  const th = arena.treehouse;
  if (!th || !dir) return dir;
  const mag = Math.hypot(dir.x, dir.y);
  if (mag < 0.05) return dir;
  for (const b of th.bridges) {
    if (Math.abs(z - b.z) > 6) continue;
    const ax = Math.cos(b.angle);
    const ay = Math.sin(b.angle);
    const rx = pos.x - b.cx;
    const ry = pos.y - b.cy;
    const along = rx * ax + ry * ay;
    const lat = -rx * ay + ry * ax;
    const halfW = b.width * 0.5;
    if (Math.abs(along) > b.length * 0.5 || Math.abs(lat) > halfW + 8) continue;
    // On the deck at either end of the bridge: move freely there
    const onDeck = arena.obstacles.some(
      (o) =>
        o.prop !== 'rope-bridge' &&
        o.jumpable &&
        o.surfaceHeight !== undefined &&
        Math.abs(o.surfaceHeight - b.z) <= 6 &&
        onFootprint(pos, o)
    );
    if (onDeck) return dir;
    const inAlong = dir.x * ax + dir.y * ay;
    const inLat = -dir.x * ay + dir.y * ax;
    const offAxisDeg = (Math.atan2(Math.abs(inLat), Math.abs(inAlong)) * 180) / Math.PI;
    // Clearly pushing off the side: let the cat hop down
    if (offAxisDeg > TREEHOUSE.bridgeLeaveAngleDeg) return dir;
    // Walk along the planks at the input's full speed, easing back toward the centerline
    const sign = inAlong >= 0 ? 1 : -1;
    const drift = Math.abs(lat) > halfW * 0.25 ? -Math.sign(lat) * Math.min(1, Math.abs(lat) / halfW) : 0;
    const pull = drift * TREEHOUSE.bridgeCenterPull;
    let vx = sign * ax - pull * ay;
    let vy = sign * ay + pull * ax;
    const len = Math.hypot(vx, vy);
    vx = (vx / len) * mag;
    vy = (vy / len) * mag;
    return { x: vx, y: vy };
  }
  return dir;
}

/** The vine ladder whose foot is within reach of a grounded cat at `pos`, if any. */
export function ladderNear(arena: ArenaMap, pos: Vec2): VineLadderConfig | null {
  for (const l of arena.treehouse?.ladders ?? []) {
    if (Math.hypot(pos.x - l.base.x, pos.y - l.base.y) <= TREEHOUSE.ladderReach) return l;
  }
  return null;
}

/** Height of a climbing cat at climb progress `u` (flat while stepping onto the vine and over the lip). */
export function ladderClimbZ(ladder: VineLadderConfig, u: number): number {
  const m = TREEHOUSE.ladderMountFrac;
  const d = TREEHOUSE.ladderDismountFrac;
  return u <= m ? 0 : ladder.topZ * Math.min(1, (u - m) / (1 - m - d));
}

/** Forward distance from a ladder's `hang` point to its rung axis (toward the deck). */
export const LADDER_RUNG_REACH = 5.5;

/** Evenly spaced branch rungs (world heights) between the meadow and the deck lip. */
export function ladderRungLayout(ladder: VineLadderConfig): { first: number; spacing: number; count: number } {
  const count = 9;
  return { first: 14, spacing: (ladder.topZ - 30) / (count - 1), count };
}

/** Exact tilt angle (radians) at tilt = ±1 so the outer plank tip kisses grass cleanly without sinking underground. */
export function seesawMaxTiltRad(armLength: number): number {
  const plankHalfLen = armLength + 24;
  return Math.asin(Math.min(0.4, TREEHOUSE.seesawTipDrop / Math.max(60, plankHalfLen)));
}

/** World elevation of the top surface (including uphill paw clearance) of either end of the seesaw plank at a given `tilt`. */
export function seesawEndSurfaceZ(armLength: number, tilt: number, end: 'launch' | 'hammer'): number {
  const theta = tilt * seesawMaxTiltRad(armLength);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const deltaY = armLength * sinT;
  const base = end === 'launch' ? TREEHOUSE.seesawPivotY - deltaY : TREEHOUSE.seesawPivotY + deltaY;
  return Math.max(
    0,
    base + TREEHOUSE.seesawPlankHalfThick / Math.max(0.7, cosT) + Math.abs(sinT) * 7.5
  );
}

/**
 * Returns the exact walkable top-surface elevation of a seesaw plank beneath `pos`
 * when the plank at that spot is grounded/low (preventing cats standing on the low Launch End
 * or freshly-slammed Hammer End from clipping through the wooden board), while returning 0
 * underneath the raised end so ground cats walk right under it cleanly.
 */
export function getSeesawSupportZ(seesaws: SeesawEntity[], pos: Vec2, curZ: number): number {
  let maxH = 0;
  for (const s of seesaws) {
    if (s.activeSwing) continue;
    const sc = s.config;
    const dx = pos.x - sc.pivot.x;
    const dy = pos.y - sc.pivot.y;
    const ca = Math.cos(sc.angle);
    const sa = Math.sin(sc.angle);
    const along = dx * ca + dy * sa;
    const across = -dx * sa + dy * ca;
    const plankHalfLen = sc.armLength + 24;
    if (Math.abs(along) > plankHalfLen + 10 || Math.abs(across) > sc.plankHalfWidth + 12) {
      continue;
    }
    const theta = s.tilt * seesawMaxTiltRad(sc.armLength);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const clampedAlong = Math.max(-plankHalfLen, Math.min(plankHalfLen, along));
    const topY =
      TREEHOUSE.seesawPivotY -
      clampedAlong * sinT +
      TREEHOUSE.seesawPlankHalfThick / Math.max(0.7, cosT) +
      Math.abs(sinT) * 7.5;
    // Support cats on the low/grounded section of the plank (topY <= 28),
    // never snapping a ground cat up onto the raised high end (bottomY ~ 50)!
    if (topY > 0 && (topY <= 28 || (curZ >= topY - 12 && topY <= 34))) {
      if (topY > maxH) maxH = topY;
    }
  }
  return maxH;
}

export function playerTreehouseState(): PlayerTreehouseState {
  return {
    airborneFromZ: 0,
    peakZ: 0,
    wasAirborne: false,
    lowBounceCooldown: 0,
    catapultTimer: 0,
    onSeesawSwing: false,
    climb: null,
  };
}

export function createSeesawsForArena(arena: ArenaMap): SeesawEntity[] {
  const cfg = arena.treehouse;
  if (!cfg) return [];
  return cfg.seesaws.map((sc) => {
    const dx = Math.cos(sc.angle) * sc.armLength;
    const dy = Math.sin(sc.angle) * sc.armLength;
    return {
      id: sc.id,
      config: sc,
      launchPos: { x: sc.pivot.x + dx, y: sc.pivot.y + dy },
      hammerPos: { x: sc.pivot.x - dx, y: sc.pivot.y - dy },
      tilt: 1,
      tiltVel: 0,
      activeSwing: null,
      cooldown: 0,
      lastSlamAge: 99,
      lastSlamKind: 'none',
      waitingRiderIds: [],
      waitPulse: 0,
    };
  });
}

/** Evaluates a point along the full high-power parabolic arc for 2D preview overlay. */
export function sampleSeesawArc(
  seesaw: SeesawEntity,
  steps = 18
): Array<{ x: number; y: number; z: number }> {
  const start = seesaw.launchPos;
  const end = seesaw.config.launchTarget;
  const z0 = 14;
  const z1 = seesaw.config.launchTargetZ;
  const zPeak = Math.max(z0, z1) + TREEHOUSE.highApexClearance;
  const hUp = Math.max(4, zPeak - z0);
  const hDown = Math.max(4, zPeak - z1);
  const sUp = Math.sqrt(hUp);
  const sDown = Math.sqrt(hDown);
  const tPeakFrac = sUp / (sUp + sDown);
  const pts: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = start.x + (end.x - start.x) * u;
    const y = start.y + (end.y - start.y) * u;
    let z: number;
    if (u <= tPeakFrac) {
      const k = 1 - u / Math.max(1e-4, tPeakFrac);
      z = zPeak - hUp * k * k;
    } else {
      const k = (u - tPeakFrac) / Math.max(1e-4, 1 - tPeakFrac);
      z = zPeak - hDown * k * k;
    }
    pts.push({ x, y, z });
  }
  return pts;
}

export interface TreehouseStepCallbacks {
  jumpGravity: number;
  onSeesawSlam?: (seesaw: SeesawEntity, slammer: PlayerState, riders: PlayerState[], highPower: boolean) => void;
  onLowSlamHint?: (slammer: PlayerState) => void;
}

/** Smooth punchy lever-swing easing: accelerates quickly under the slammer's fall into a crisp impact! */
function swingEase(u: number): number {
  // Smooth S-curve with slightly heavier downward snap (continuous velocity from contact to release)
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
}

/**
 * Advances all Treehouse Park Giant Seesaws with continuous 3-phase animation:
 * 1) Active Swing (~0.17s): slammer rides the Hammer End smoothly down as the plank pivots,
 *    lifting & accelerating waiting rider(s) continuously up the Launch End to release height.
 * 2) Impact & Launch: Hammer End smacks the grass, riders release smoothly from the raised
 *    Launch End tip along an exact parabola onto the Tier-3 Treehouse Deck (or low hop on flat tap).
 * 3) Dwell + Elastic Spring-Back: plank holds briefly at bottom-out then smoothly rebounds to resting tilt.
 */
export function updateTreehouseSeesaws(
  arena: ArenaMap,
  seesaws: SeesawEntity[],
  players: PlayerState[],
  dt: number,
  cb: TreehouseStepCallbacks
): void {
  if (!arena.treehouse || seesaws.length === 0) return;

  // 1. Update per-player fall-height tracking
  for (const p of players) {
    if (!p.treehouse) p.treehouse = playerTreehouseState();
    const th = p.treehouse;
    th.lowBounceCooldown = Math.max(0, th.lowBounceCooldown - dt);
    th.catapultTimer = Math.max(0, th.catapultTimer - dt);
    th.onSeesawSwing = false;

    if (p.hp <= 0) {
      th.wasAirborne = false;
      th.airborneFromZ = 0;
      th.peakZ = 0;
      continue;
    }

    const isAir = p.jumpPhase === 'airborne';
    if (isAir) {
      if (!th.wasAirborne) {
        th.airborneFromZ = Math.max(p.groundZ, p.z);
        th.peakZ = p.z;
      } else if (p.z > th.peakZ) {
        th.peakZ = p.z;
      }
    }
  }

  const g = Math.max(1100, cb.jumpGravity);

  // 2. Evaluate each Giant Seesaw
  for (const s of seesaws) {
    s.cooldown = Math.max(0, s.cooldown - dt);
    s.lastSlamAge = Math.min(99, s.lastSlamAge + dt);
    s.waitPulse += dt * 4.5;

    // -------------------------------------------------------------------------
    // Phase A: Active Continuous Lever Swing (Hammer crushing down, Launch lifting up!)
    // -------------------------------------------------------------------------
    if (s.activeSwing) {
      const sw = s.activeSwing;
      sw.elapsed += dt;
      const uRaw = Math.min(1, sw.elapsed / Math.max(0.05, sw.duration));
      const u = swingEase(uRaw);
      const prevTilt = s.tilt;
      s.tilt = sw.startTilt + (sw.targetTilt - sw.startTilt) * u;
      s.tiltVel = dt > 1e-5 ? (s.tilt - prevTilt) / dt : 0;

      const hammerZNow = seesawEndSurfaceZ(s.config.armLength, s.tilt, 'hammer');
      const launchZNow = seesawEndSurfaceZ(s.config.armLength, s.tilt, 'launch');
      const hammerTargetZ = seesawEndSurfaceZ(s.config.armLength, sw.targetTilt, 'hammer');
      const launchTargetZ = seesawEndSurfaceZ(s.config.armLength, sw.targetTilt, 'launch');

      // Keep the slammer smoothly glued onto the descending Hammer End!
      const slammer = players[sw.slammerId];
      if (slammer && slammer.hp > 0) {
        slammer.treehouse!.onSeesawSwing = true;
        slammer.pos.x = sw.slammerStartPos.x + (s.hammerPos.x - sw.slammerStartPos.x) * u;
        slammer.pos.y = sw.slammerStartPos.y + (s.hammerPos.y - sw.slammerStartPos.y) * u;
        slammer.z = sw.slammerStartZ + (hammerTargetZ - sw.slammerStartZ) * u;
        slammer.groundZ = hammerZNow;
        slammer.vz = 0;
        slammer.vel.x = 0;
        slammer.vel.y = 0;
        slammer.selfVel.x = 0;
        slammer.selfVel.y = 0;
        slammer.knockbackVel.x = 0;
        slammer.knockbackVel.y = 0;
      }

      // Smoothly lift every rider cat upward on the rising Launch End plank!
      const liveRiders: PlayerState[] = [];
      for (const rInfo of sw.riders) {
        const rider = players[rInfo.id];
        if (!rider || rider.hp <= 0) continue;
        liveRiders.push(rider);
        rider.treehouse!.onSeesawSwing = true;
        rider.pos.x = rInfo.startPos.x + (s.launchPos.x - rInfo.startPos.x) * (u * 0.45);
        rider.pos.y = rInfo.startPos.y + (s.launchPos.y - rInfo.startPos.y) * (u * 0.45);
        rider.z = rInfo.startZ + (launchTargetZ - rInfo.startZ) * u;
        rider.groundZ = launchZNow;
        rider.vz = 0;
        rider.vel.x = 0;
        rider.vel.y = 0;
        rider.selfVel.x = 0;
        rider.selfVel.y = 0;
        rider.knockbackVel.x = 0;
        rider.knockbackVel.y = 0;
        rider.isEating = false;
        rider.isHealing = false;
        rider.healTargetId = null;
        if (rider.reviveTargetId !== null) {
          rider.reviveTargetId = null;
        }
      }
      s.waitingRiderIds = liveRiders.map((r) => r.id);

      // Swing completed -> IMPACT & SEAMLESS BALLISTIC RELEASE!
      if (uRaw >= 1) {
        s.activeSwing = null;
        s.tilt = sw.targetTilt;
        s.tiltVel = -5.5; // slight bottom-out cushion recoil
        s.cooldown = TREEHOUSE.highSlamCooldown;
        s.lastSlamAge = 0;
        s.lastSlamKind = 'high';
        s.waitingRiderIds = [];

        // Settle slammer cleanly ON TOP of the grounded Hammer End plank (zero paw clipping!)
        if (slammer && slammer.hp > 0) {
          const settledZ = seesawEndSurfaceZ(s.config.armLength, s.tilt, 'hammer');
          slammer.treehouse!.onSeesawSwing = false;
          slammer.z = settledZ;
          slammer.vz = 0;
          slammer.groundZ = settledZ;
          slammer.jumpPhase = 'land';
          slammer.jumpLandTimer = 0.14;
          slammer.jumpAirVel.x = 0;
          slammer.jumpAirVel.y = 0;
          slammer.jumpAirDuration = 0;
          slammer.jumpAirElapsed = 0;
          slammer.jumpAirGravity = 0;
          slammer.jumpVaultHeight = 0;
          slammer.treehouse!.wasAirborne = false;
          slammer.treehouse!.airborneFromZ = settledZ;
          slammer.treehouse!.peakZ = settledZ;
        }

        // Launch all lifted riders cleanly from their current raised plank height (ZERO vertical pop!)
        const launched: PlayerState[] = [];
        if (liveRiders.length > 0) {
          const targetObs = arena.obstacles.find(
            (o) =>
              o.jumpable &&
              o.surfaceHeight !== undefined &&
              Math.abs(o.surfaceHeight - s.config.launchTargetZ) <= 6 &&
              onFootprint(s.config.launchTarget, o, 8)
          );

          const perpX = -Math.sin(s.config.angle);
          const perpY = Math.cos(s.config.angle);

          liveRiders.forEach((rider, idx) => {
            rider.treehouse!.onSeesawSwing = false;
            const startZ = Math.max(rider.z, launchTargetZ);
            const spread = (idx - (liveRiders.length - 1) * 0.5) * 34;
            const rawTarget = {
              x: s.config.launchTarget.x + perpX * spread,
              y: s.config.launchTarget.y + perpY * spread,
            };
            const targetPos = targetObs ? clampToFootprint(rawTarget, targetObs, 26) : rawTarget;
            const targetZ = s.config.launchTargetZ;
            const apexZ = Math.max(startZ + 28, targetZ + TREEHOUSE.highApexClearance);

            const launchVz = Math.sqrt(2 * g * Math.max(4, apexZ - startZ));
            const tUp = launchVz / g;
            const tDown = Math.sqrt((2 * Math.max(4, apexZ - targetZ)) / g);
            const airDuration = Math.max(0.26, tUp + tDown);
            const airVx = (targetPos.x - rider.pos.x) / airDuration;
            const airVy = (targetPos.y - rider.pos.y) / airDuration;

            rider.z = startZ;
            rider.vz = launchVz;
            rider.groundZ = 0;
            rider.jumpPhase = 'airborne';
            rider.jumpCrouchTimer = 0;
            rider.jumpLandTimer = 0;
            rider.jumpAirGravity = g;
            rider.jumpAirDuration = airDuration;
            rider.jumpAirElapsed = 0;
            rider.jumpTargetPos = targetPos;
            rider.jumpTargetZ = targetZ;
            rider.jumpVaultHeight = 0;
            rider.jumpAirVel = { x: airVx, y: airVy };
            rider.selfVel.x = airVx;
            rider.selfVel.y = airVy;
            rider.knockbackVel.x = 0;
            rider.knockbackVel.y = 0;
            rider.vel.x = airVx;
            rider.vel.y = airVy;
            rider.dashTimer = 0;
            rider.isEating = false;
            rider.isHealing = false;
            rider.healTargetId = null;
            if (rider.reviveTargetId !== null) {
              rider.reviveTargetId = null;
            }
            rider.facingAngle = Math.atan2(airVy, airVx);
            rider.treehouse!.catapultTimer = airDuration + 0.25;
            rider.treehouse!.wasAirborne = true;
            rider.treehouse!.airborneFromZ = startZ;
            rider.treehouse!.peakZ = startZ;
            launched.push(rider);
          });
        }

        if (slammer) {
          cb.onSeesawSlam?.(s, slammer, launched, true);
        }
      }
      continue;
    }

    // -------------------------------------------------------------------------
    // Phase B: Cocked & Waiting — Detect Riders + High-Platform Drop Slammer ONLY!
    // Walking past or jumping from flat ground NEVER triggers the seesaw.
    // -------------------------------------------------------------------------
    const launchReach = s.config.padRadius + 14;
    const riders: PlayerState[] = [];
    for (const p of players) {
      if (
        p.hp <= 0 ||
        p.tunnelState !== null ||
        p.skillActive !== null ||
        p.bunnyGrabbedBy !== null ||
        p.jumpPhase === 'airborne' ||
        p.z > 30
      ) {
        continue;
      }
      if (Math.hypot(p.pos.x - s.launchPos.x, p.pos.y - s.launchPos.y) <= launchReach) {
        riders.push(p);
      }
    }
    s.waitingRiderIds = riders.map((r) => r.id);

    if (s.cooldown <= 0 && s.tilt > 0.38) {
      const hammerReach = s.config.padRadius + 18;
      const hammerTopZ = seesawEndSurfaceZ(s.config.armLength, s.tilt, 'hammer');
      let highSlammer: PlayerState | null = null;

      for (const p of players) {
        if (
          p.hp <= 0 ||
          p.tunnelState !== null ||
          p.bunnyGrabbedBy !== null ||
          riders.includes(p)
        ) {
          continue;
        }
        const th = p.treehouse!;
        const dHammer = Math.hypot(p.pos.x - s.hammerPos.x, p.pos.y - s.hammerPos.y);
        if (dHammer > hammerReach) continue;

        // STRICTLY require dropping from the adjacent Tier-2 high stump platform (airborneFromZ >= 52)!
        const fromHighDrop =
          (th.wasAirborne || p.jumpPhase === 'airborne') &&
          th.airborneFromZ >= TREEHOUSE.highSlamMinStartZ;

        const hittingHigh =
          fromHighDrop &&
          ((p.jumpPhase === 'airborne' && p.vz <= 30 && p.z <= hammerTopZ + 8) ||
            (th.wasAirborne && p.jumpPhase !== 'airborne' && p.z <= 28));

        if (hittingHigh) {
          highSlammer = p;
          break;
        }
      }

      if (highSlammer) {
        // Start continuous smooth lever swing as the slammer crushes the raised Hammer End down!
        s.activeSwing = {
          highPower: true,
          elapsed: 0,
          duration: TREEHOUSE.highSwingDuration,
          startTilt: s.tilt,
          targetTilt: -1.02,
          slammerId: highSlammer.id,
          slammerStartPos: { x: highSlammer.pos.x, y: highSlammer.pos.y },
          slammerStartZ: Math.max(highSlammer.z, hammerTopZ),
          riders: riders.map((r) => ({
            id: r.id,
            startPos: { x: r.pos.x, y: r.pos.y },
            startZ: Math.max(r.z, seesawEndSurfaceZ(s.config.armLength, s.tilt, 'launch')),
          })),
        };
        highSlammer.treehouse!.onSeesawSwing = true;
        for (const r of riders) r.treehouse!.onSeesawSwing = true;
        continue;
      }
    }

    // -------------------------------------------------------------------------
    // Phase C: Post-Impact Dwell + Continuous Elastic Spring-Back Return!
    // While a cat remains standing on the downed Hammer End (up to hammerHoldMaxAge),
    // keep the plank realistically weighted down so it never clips through their paws.
    // -------------------------------------------------------------------------
    const hammerSitters: PlayerState[] = [];
    if (s.tilt < 0.05) {
      const hammerHoldReach = s.config.padRadius + 16;
      for (const p of players) {
        if (p.hp <= 0 || p.jumpPhase === 'airborne' || p.z > 30) continue;
        if (Math.hypot(p.pos.x - s.hammerPos.x, p.pos.y - s.hammerPos.y) <= hammerHoldReach) {
          hammerSitters.push(p);
        }
      }
    }

    const heldDownByCat = hammerSitters.length > 0 && s.lastSlamAge < TREEHOUSE.hammerHoldMaxAge;
    if (s.lastSlamAge > TREEHOUSE.slamDwellDuration && !heldDownByCat) {
      // If an idle cat is still standing on the Hammer End when spring-back begins,
      // gently hop them off the side of the plank so the rising wood never clips through them!
      if (hammerSitters.length > 0 && s.tilt < -0.15) {
        const perpX = -Math.sin(s.config.angle);
        const perpY = Math.cos(s.config.angle);
        for (const p of hammerSitters) {
          const across = (p.pos.x - s.config.pivot.x) * perpX + (p.pos.y - s.config.pivot.y) * perpY;
          const side = across >= 0 ? 1 : -1;
          p.jumpPhase = 'airborne';
          p.vz = 175;
          p.jumpAirDuration = 0;
          p.jumpAirElapsed = 0;
          p.jumpAirGravity = 0;
          p.jumpVaultHeight = 0;
          p.jumpAirVel = { x: perpX * side * 190, y: perpY * side * 190 };
        }
      }
      const kSpring = 24;
      const kDamp = 5.4;
      const accel = (1 - s.tilt) * kSpring - s.tiltVel * kDamp;
      s.tiltVel += accel * dt;
      s.tilt += s.tiltVel * dt;
      s.tilt = Math.max(-1.14, Math.min(1.14, s.tilt));
      if (Math.abs(1 - s.tilt) < 0.004 && Math.abs(s.tiltVel) < 0.02) {
        s.tilt = 1;
        s.tiltVel = 0;
      }
    } else {
      // Smooth elastic settle on the grass while dwelling or weighted down
      s.tiltVel *= Math.exp(-14 * dt);
      s.tilt = Math.max(-1.1, Math.min(1.1, s.tilt + s.tiltVel * dt * 0.25));
    }
  }

  // 3. Finalize per-player airborne history for next frame
  for (const p of players) {
    const th = p.treehouse;
    if (!th || th.onSeesawSwing) continue;
    const isAir = p.hp > 0 && p.jumpPhase === 'airborne';
    if (!isAir) {
      th.wasAirborne = false;
      th.airborneFromZ = p.groundZ;
      th.peakZ = p.z;
    } else {
      th.wasAirborne = true;
    }
  }
}
