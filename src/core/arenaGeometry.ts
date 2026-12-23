/**
 * Shared arena dimensions, outer-wall builder, elevation modifiers, tunnel curve evaluators,
 * and generic obstacle/footprint/collision/spawn geometry helpers.
 */
import type { ArenaMap, CatTunnel, RectObstacle, Vec2 } from './types';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 900;
export const ARENA_AREA_SCALE = 1.2;
export const ARENA_LINEAR_SCALE = Math.sqrt(ARENA_AREA_SCALE);
export const WALL_THICKNESS = 28;

// Leave a walkable strip beyond the painted line. Solid stops farther out
// keep a launched cat in camera range, even when there is no visible wall.
export const RUNOFF = 94;
export const LIVING_OPENING = 490;
export const KITCHEN_WALL_FRACTION = 0.24;
export const BEDROOM_WALL_FRACTION = 0.48;
export const BACKYARD_WALL_FRACTION = 0.44;
export const SNOW_BACKYARD_WALL_FRACTION = 0.5;
export const TREEHOUSE_WALL_FRACTION = 0.36;
export const BOUNDARY_HP_PERCENT_PER_SECOND = 5;

export function outerWalls(
  width = ARENA_WIDTH,
  height = ARENA_HEIGHT,
  openSouth = false,
  wallFraction?: number
): RectObstacle[] {
  const inset = WALL_THICKNESS;
  const outer = inset - RUNOFF;
  const opening = wallFraction !== undefined ? height * wallFraction : LIVING_OPENING;
  const end = height - inset + (openSouth ? RUNOFF : 0);
  const span = width - 2 * outer;
  return [
    { x: outer, y: 0, w: span, h: inset, kind: 'wall' },
    { x: outer, y: end, w: span, h: 140, kind: 'wall' },
    { x: outer - 140, y: 0, w: 140, h: end + 140, kind: 'wall' },
    { x: width - outer, y: 0, w: 140, h: end + 140, kind: 'wall' },
    // Only the sections behind the openings remain solid at the painted line.
    { x: outer, y: 0, w: RUNOFF, h: opening, kind: 'wall' },
    { x: width - inset, y: 0, w: RUNOFF, h: opening, kind: 'wall' },
  ];
}

export function outsideArena(arena: ArenaMap, p: Vec2, margin = 0): boolean {
  const edge = WALL_THICKNESS + margin;
  return p.x < edge || p.x > arena.width - edge || p.y < edge || p.y > arena.height - edge;
}

/** Evaluates a point along a quadratic-Bezier cat tunnel for t in [0..1]. */
export function evalTunnelPos(tunnel: CatTunnel, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * tunnel.a.x + 2 * u * t * tunnel.ctrl.x + t * t * tunnel.b.x,
    y: u * u * tunnel.a.y + 2 * u * t * tunnel.ctrl.y + t * t * tunnel.b.y,
  };
}

/** Evaluates the 3D floor-relative elevation along a cat tunnel for t in [0..1]. */
export function evalTunnelZ(tunnel: CatTunnel, t: number): number {
  const az = tunnel.aZ ?? 0;
  const bz = tunnel.bZ ?? 0;
  const cz = tunnel.ctrlZ ?? (az + bz) * 0.5;
  const u = 1 - t;
  return u * u * az + 2 * u * t * cz + t * t * bz;
}

const ELEVATION_MID_Z = 35;
const ELEVATION_FULL_BONUS_Z = 160;
const ELEVATION_MID_RANGE_BONUS = 0.15;
const ELEVATION_RANGE_BONUS_MAX = 0.35;
const ELEVATION_MID_DAMAGE_BONUS = 0.15;
const ELEVATION_DAMAGE_BONUS_MAX = 0.25;
const SPRING_UPHILL_DAMAGE_PENALTY_MAX = 0.5;

/** 0 on the floor -> 1 at the treehouse canopy (z 160+). */
function elevationBonusFrac(z: number): number {
  return z <= 5 ? 0 : Math.min(1, z / ELEVATION_FULL_BONUS_Z);
}

/** Piecewise high-ground ramp: reaches `midBonus` at z = 35 (standard furniture) and `maxBonus` at z >= 160 (treehouse canopy). */
function piecewiseElevationBonus(z: number, midBonus: number, maxBonus: number): number {
  if (z <= 5) return 0;
  if (z < ELEVATION_MID_Z) {
    return midBonus * ((z - 5) / (ELEVATION_MID_Z - 5));
  }
  if (z >= ELEVATION_FULL_BONUS_Z) return maxBonus;
  const upperFrac = (z - ELEVATION_MID_Z) / (ELEVATION_FULL_BONUS_Z - ELEVATION_MID_Z);
  return midBonus + (maxBonus - midBonus) * upperFrac;
}

/**
 * Universal high-ground physics bonus across ALL arenas: standing on mid-height furniture (z >= 35)
 * immediately grants +15% range, scaling linearly up to +35% on the Treehouse canopy (z >= 160).
 */
export function getElevationRangeMult(z: number): number {
  return 1 + piecewiseElevationBonus(z, ELEVATION_MID_RANGE_BONUS, ELEVATION_RANGE_BONUS_MAX);
}

/**
 * Universal high-ground damage bonus across ALL arenas: standing on mid-height furniture (z >= 35)
 * immediately grants +15% damage, scaling linearly up to +25% on the Treehouse canopy (z >= 160).
 */
export function getElevationDamageMult(z: number): number {
  return 1 + piecewiseElevationBonus(z, ELEVATION_MID_DAMAGE_BONUS, ELEVATION_DAMAGE_BONUS_MAX);
}

/**
 * Low-to-high damage penalty for Toy Springs: shooting up at a higher target reduces damage
 * proportionally to the height difference (targetZ - launchZ), capped at -50% (0.5x) at dz >= 160.
 *   Same height / downhill (dz <= 5)  : 1.00x
 *   Bed / Coffee Table (dz = 46)      : ~0.86x (-14%)
 *   Dining Table / Counter (dz = 64)  :  0.80x (-20%)
 *   Cat Tree Mid / Loft (dz = 94)     : ~0.71x (-29%)
 *   Cat Tree Top (dz = 140)           : ~0.56x (-44%)
 *   Treehouse Canopy / Sky (dz >= 160):  0.50x (-50%)
 */
export function getSpringUphillDamageMult(launchZ: number, targetZ: number): number {
  const dz = targetZ - launchZ;
  return 1 - SPRING_UPHILL_DAMAGE_PENALTY_MAX * elevationBonusFrac(dz);
}

/** Evaluates the unit forward tangent (from mouth A toward mouth B) at t in [0..1]. */
export function evalTunnelTangent(tunnel: CatTunnel, t: number): Vec2 {
  const dx = 2 * (1 - t) * (tunnel.ctrl.x - tunnel.a.x) + 2 * t * (tunnel.b.x - tunnel.ctrl.x);
  const dy = 2 * (1 - t) * (tunnel.ctrl.y - tunnel.a.y) + 2 * t * (tunnel.b.y - tunnel.ctrl.y);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

// The same padded footprint is used for landing, support and walking around the rim.
function ellipseDistanceSq(p: Vec2, o: RectObstacle, pad: number) {
  const dx = (p.x - o.x - o.w / 2) / (o.w / 2 + pad);
  const dy = (p.y - o.y - o.h / 2) / (o.h / 2 + pad);
  return dx * dx + dy * dy;
}

export function onFootprint(p: Vec2, o: RectObstacle, pad = 0): boolean {
  if (o.shape === 'ellipse') return ellipseDistanceSq(p, o, pad) <= 1;
  if (o.angle) {
    const cx = o.x + o.w * 0.5;
    const cy = o.y + o.h * 0.5;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const ca = Math.cos(o.angle);
    const sa = Math.sin(o.angle);
    const lx = dx * ca + dy * sa;
    const ly = -dx * sa + dy * ca;
    return Math.abs(lx) <= o.w * 0.5 + pad && Math.abs(ly) <= o.h * 0.5 + pad;
  }
  return p.x >= o.x - pad && p.x <= o.x + o.w + pad &&
    p.y >= o.y - pad && p.y <= o.y + o.h + pad;
}

export function clampToFootprint(p: Vec2, o: RectObstacle, inset: number): Vec2 {
  if (o.shape === 'ellipse') {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const scale = Math.max(1, Math.sqrt(ellipseDistanceSq(p, o, -inset)));
    return { x: cx + (p.x - cx) / scale, y: cy + (p.y - cy) / scale };
  }
  if (o.angle) {
    const cx = o.x + o.w * 0.5;
    const cy = o.y + o.h * 0.5;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const ca = Math.cos(o.angle);
    const sa = Math.sin(o.angle);
    const hw = Math.max(0, o.w * 0.5 - inset);
    const hh = Math.max(0, o.h * 0.5 - inset);
    const lx = Math.max(-hw, Math.min(hw, dx * ca + dy * sa));
    const ly = Math.max(-hh, Math.min(hh, -dx * sa + dy * ca));
    return {
      x: cx + lx * ca - ly * sa,
      y: cy + lx * sa + ly * ca,
    };
  }
  return {
    x: Math.max(o.x + inset, Math.min(o.x + o.w - inset, p.x)),
    y: Math.max(o.y + inset, Math.min(o.y + o.h - inset, p.y)),
  };
}

function ellipseNormal(p: Vec2, o: RectObstacle, pad: number): Vec2 {
  const x = (p.x - o.x - o.w / 2) / (o.w / 2 + pad) ** 2;
  const y = (p.y - o.y - o.h / 2) / (o.h / 2 + pad) ** 2;
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: -1 };
}

export function circleIntersectsRect(
  pos: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  if (rect.shape === 'ellipse') return ellipseDistanceSq(pos, rect, radius) < 1;
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Maximum single-hop vertical rise (px) allowed when jumping onto higher furniture.
 * - Multi-tier climbing maps (Playground, Treehouse, Living Room): 68 px (step tier -> upper tier).
 * - Sunny Kitchen: 125 px (floor 0 -> counter 68 -> pantry 187 / fridge 183 in two hops).
 * - Other arenas: unrestricted.
 */
export function getMaxJumpStep(arena: ArenaMap): number {
  if (arena.id === 'playground' || arena.id === 'treehouse' || arena.id === 'living-room') return 68;
  if (arena.id === 'kitchen') return 125;
  return Infinity;
}

/**
 * Returns the highest jumpable furniture surface height at world floor coordinates `pos`
 * (using an optional edge pad so cats standing near a furniture rim stay supported).
 * When `maxZ` is provided, pass-under elevated bridges above `maxZ + 12` are ignored so
 * cats, projectiles, and items beneath a sky bridge stay grounded on the floor below.
 * Returns 0 when over open floor.
 */
export function getJumpableSurfaceAt(
  arena: ArenaMap,
  pos: Vec2,
  edgePad = 6,
  maxZ?: number,
  ignorePassUnderAbove?: number
): number {
  let maxH = 0;
  for (const obs of arena.obstacles) {
    if (!obs.jumpable || !obs.surfaceHeight) continue;
    if (obs.passUnder) {
      if (maxZ !== undefined && obs.surfaceHeight > maxZ + 12) continue;
      if (ignorePassUnderAbove !== undefined && obs.surfaceHeight > ignorePassUnderAbove) continue;
    }
    if (onFootprint(pos, obs, edgePad)) {
      if (obs.surfaceHeight > maxH) maxH = obs.surfaceHeight;
    }
  }
  return maxH;
}

/**
 * Pushes a moving circle out of an obstacle and removes inward velocity.
 */
export function resolveCircleRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  if (rect.shape === 'ellipse') {
    if (!circleIntersectsRect(pos, radius, rect)) return false;
    // Exit along the gradient of the expanded ellipse, preserving tangential motion.
    const n = ellipseNormal(pos, rect, radius);
    const a = rect.w / 2 + radius, b = rect.h / 2 + radius;
    const dx = (pos.x - rect.x - rect.w / 2) / a;
    const dy = (pos.y - rect.y - rect.h / 2) / b;
    const A = (n.x / a) ** 2 + (n.y / b) ** 2;
    const B = dx * n.x / a + dy * n.y / b;
    const distance = (Math.sqrt(B * B + A * (1 - dx * dx - dy * dy)) - B) / A;
    pos.x += n.x * distance;
    pos.y += n.y * distance;
    const inward = Math.min(0, vel.x * n.x + vel.y * n.y);
    vel.x -= inward * n.x;
    vel.y -= inward * n.y;
    return true;
  }
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) return false;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = radius - dist;
    pos.x += nx * overlap;
    pos.y += ny * overlap;

    const vn = vel.x * nx + vel.y * ny;
    if (vn < 0) {
      vel.x -= vn * nx;
      vel.y -= vn * ny;
    }
  } else {
    // Circle center is inside the rectangle; push out nearest edge
    const leftPen = pos.x - rect.x;
    const rightPen = rect.x + rect.w - pos.x;
    const topPen = pos.y - rect.y;
    const bottomPen = rect.y + rect.h - pos.y;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

    if (minPen === leftPen) {
      pos.x = rect.x - radius;
      if (vel.x > 0) vel.x = 0;
    } else if (minPen === rightPen) {
      pos.x = rect.x + rect.w + radius;
      if (vel.x < 0) vel.x = 0;
    } else if (minPen === topPen) {
      pos.y = rect.y - radius;
      if (vel.y > 0) vel.y = 0;
    } else {
      pos.y = rect.y + rect.h + radius;
      if (vel.y < 0) vel.y = 0;
    }
  }

  return true;
}

/**
 * Resolves a quadruped cat's body circle AND optional forward head/snout circle against a furniture footprint.
 * Keeping lateral width at `radius` preserves smooth navigation through corridors while the forward
 * head circle prevents noses from clipping into sofa armrests, backrests, furniture rims, and walls.
 */
export function resolveCatRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  facingAngle: number,
  headOffset: number,
  headRadius: number,
  rect: RectObstacle
): boolean {
  let hit = resolveCircleRectCollision(pos, vel, radius, rect);
  if (headOffset > 0 && headRadius > 0) {
    const hx = pos.x + Math.cos(facingAngle) * headOffset;
    const hy = pos.y + Math.sin(facingAngle) * headOffset;
    const headPos: Vec2 = { x: hx, y: hy };
    if (resolveCircleRectCollision(headPos, vel, headRadius, rect)) {
      pos.x += headPos.x - hx;
      pos.y += headPos.y - hy;
      hit = true;
    }
  }
  return hit;
}

export interface FurnitureSurfaceInfo {
  obstacleIndex: number;
  obs: RectObstacle;
  surfaceHeight: number;
  /** Playable inner bounds for sliding pushable props (inset from armrests/backrests) */
  playMinX: number;
  playMaxX: number;
  playMinY: number;
  playMaxY: number;
  /** Safe spawn bounds (well clear of corners, armrests, backrests, and throw pillows) */
  spawnMinX: number;
  spawnMaxX: number;
  spawnMinY: number;
  spawnMaxY: number;
  /** Which edges are open drop edges where props can fall cleanly to the floor */
  openNorth: boolean;
  openSouth: boolean;
  openWest: boolean;
  openEast: boolean;
}

/**
 * Returns metadata for every jumpable furniture surface in `arena`, including
 * which edges are open drop edges vs blocked by backrests/armrests/walls.
 */
export function getFurnitureSurfaces(arena: ArenaMap): FurnitureSurfaceInfo[] {
  const result: FurnitureSurfaceInfo[] = [];

  for (let i = 0; i < arena.obstacles.length; i++) {
    const obs = arena.obstacles[i];
    if (!obs.jumpable || !obs.surfaceHeight) continue;

    let openNorth = true;
    let openSouth = true;
    let openWest = true;
    let openEast = true;

    let insetNorth = 0;
    let insetSouth = 0;
    let insetWest = 0;
    let insetEast = 0;

    if (obs.prop === 'sofa-main') {
      // Hero sofa faces North: South is backrest, West/East have armrests & side tables
      openNorth = true;
      openSouth = false;
      openWest = false;
      openEast = false;
      insetWest = 30;
      insetEast = 30;
      insetSouth = 26;
    } else if (obs.prop === 'armchair-left') {
      // Faces East: West is backrest, North/South have armrests
      openEast = true;
      openWest = false;
      openNorth = false;
      openSouth = false;
      insetWest = 22;
      insetNorth = 28;
      insetSouth = 28;
    } else if (obs.prop === 'armchair-right') {
      // Faces West: East is backrest, North/South have armrests
      openWest = true;
      openEast = false;
      openNorth = false;
      openSouth = false;
      insetEast = 22;
      insetNorth = 28;
      insetSouth = 28;
    } else {
      // Generic jumpable table: check if any non-jumpable obstacle blocks each edge
      const probeDist = 26;
      const midX = obs.x + obs.w * 0.5;
      const midY = obs.y + obs.h * 0.5;
      const blockedAt = (pt: Vec2) =>
        arena.obstacles.some(
          (other) =>
            other !== obs &&
            (!other.jumpable ||
              (obs.prop === 'cat-loft-top' && other.prop === 'cat-loft-step') ||
              (obs.prop === 'loft-deck' && other.prop === 'loft-step') ||
              (obs.prop === 'cat-tree-top' &&
                (other.prop === 'cat-tree-mid' || other.prop === 'cat-tree-step'))) &&
            circleIntersectsRect(pt, 14, other)
        );
      if (blockedAt({ x: midX, y: obs.y - probeDist })) openNorth = false;
      if (blockedAt({ x: midX, y: obs.y + obs.h + probeDist })) openSouth = false;
      if (blockedAt({ x: obs.x - probeDist, y: midY })) openWest = false;
      if (blockedAt({ x: obs.x + obs.w + probeDist, y: midY })) openEast = false;
    }

    const playMinX = obs.x + insetWest;
    const playMaxX = obs.x + obs.w - insetEast;
    const playMinY = obs.y + insetNorth;
    const playMaxY = obs.y + obs.h - insetSouth;

    // Safe spawn bounds keep props away from corners/backrests so they are always inviting & easy to push
    const spawnPadX = Math.min(34, (playMaxX - playMinX) * 0.24);
    const spawnPadY = Math.min(28, (playMaxY - playMinY) * 0.24);

    let spawnMinX = playMinX + (openWest ? Math.min(28, spawnPadX) : Math.max(22, spawnPadX));
    let spawnMaxX = playMaxX - (openEast ? Math.min(28, spawnPadX) : Math.max(22, spawnPadX));
    let spawnMinY = playMinY + (openNorth ? Math.min(18, spawnPadY) : Math.max(22, spawnPadY));
    let spawnMaxY = playMaxY - (openSouth ? Math.min(18, spawnPadY) : Math.max(22, spawnPadY));

    // For sofa, bias spawn into the inviting front half near the open North edge
    if (obs.prop === 'sofa-main') {
      spawnMinY = obs.y + 18;
      spawnMaxY = obs.y + 56;
      spawnMinX = obs.x + 60;
      spawnMaxX = obs.x + obs.w - 60;
    } else if (obs.prop === 'armchair-left') {
      spawnMinX = obs.x + 48;
      spawnMaxX = obs.x + obs.w - 20;
      spawnMinY = obs.y + 46;
      spawnMaxY = obs.y + obs.h - 46;
    } else if (obs.prop === 'armchair-right') {
      spawnMinX = obs.x + 20;
      spawnMaxX = obs.x + obs.w - 48;
      spawnMinY = obs.y + 46;
      spawnMaxY = obs.y + obs.h - 46;
    } else if (obs.prop === 'pantry' || obs.prop === 'fridge') {
      // Bias slightly south of center near the open front drop edge, leaving room behind to swat
      spawnMinX = obs.x + obs.w * 0.5;
      spawnMaxX = obs.x + obs.w * 0.5;
      spawnMinY = obs.y + obs.h * 0.5 + 12;
      spawnMaxY = obs.y + obs.h * 0.5 + 12;
    } else if (obs.prop === 'loft-deck') {
      // Shift slightly away from the Express Tunnel exit mouth so exiting cats never snag on loot
      const sideShift = obs.x + obs.w * 0.5 > arena.width * 0.5 ? 10 : -10;
      spawnMinX = obs.x + obs.w * 0.5 + sideShift;
      spawnMaxX = spawnMinX;
      spawnMinY = obs.y + obs.h * 0.5;
      spawnMaxY = spawnMinY;
    } else if (obs.prop === 'cat-tree-top') {
      // Bias slightly toward the open inner-south edge overlooking the meadow
      const inwardShift = obs.x + obs.w * 0.5 < arena.width * 0.5 ? 6 : -6;
      spawnMinX = obs.x + obs.w * 0.5 + inwardShift;
      spawnMaxX = spawnMinX;
      spawnMinY = obs.y + obs.h * 0.5 + 8;
      spawnMaxY = spawnMinY;
    } else if (obs.prop === 'sky-perch') {
      // Bias slightly south toward the open front drop overlooking the hammock lanes
      spawnMinX = obs.x + obs.w * 0.5;
      spawnMaxX = spawnMinX;
      spawnMinY = obs.y + obs.h * 0.5 + 8;
      spawnMaxY = spawnMinY;
    }

    if (spawnMinX > spawnMaxX) {
      const cx = (playMinX + playMaxX) * 0.5;
      spawnMinX = cx;
      spawnMaxX = cx;
    }
    if (spawnMinY > spawnMaxY) {
      const cy = (playMinY + playMaxY) * 0.5;
      spawnMinY = cy;
      spawnMaxY = cy;
    }

    result.push({
      obstacleIndex: i,
      obs,
      surfaceHeight: obs.surfaceHeight,
      playMinX,
      playMaxX,
      playMinY,
      playMaxY,
      spawnMinX,
      spawnMaxX,
      spawnMinY,
      spawnMaxY,
      openNorth,
      openSouth,
      openWest,
      openEast,
    });
  }

  return result;
}

/**
 * Computes the unit vector from `pos` straight toward the nearest open drop edge
 * of `surf`, along with the distance to that edge.
 */
export function getNearestOpenEdgeDir(
  surf: FurnitureSurfaceInfo,
  pos: Vec2
): { dir: Vec2; dist: number } {
  if (surf.obs.shape === 'ellipse') {
    const o = surf.obs;
    const dir = ellipseNormal(pos, o, 0);
    const x = pos.x - o.x - o.w / 2, y = pos.y - o.y - o.h / 2;
    const extent = Math.hypot(dir.x * o.w / 2, dir.y * o.h / 2);
    return { dir, dist: Math.max(0, extent - x * dir.x - y * dir.y) };
  }
  let bestDist = Infinity;
  let bestDir: Vec2 = { x: 0, y: -1 };

  if (surf.openNorth) {
    const d = Math.max(0, pos.y - surf.playMinY);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 0, y: -1 };
    }
  }
  if (surf.openSouth) {
    const d = Math.max(0, surf.playMaxY - pos.y);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 0, y: 1 };
    }
  }
  if (surf.openWest) {
    const d = Math.max(0, pos.x - surf.playMinX);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: -1, y: 0 };
    }
  }
  if (surf.openEast) {
    const d = Math.max(0, surf.playMaxX - pos.x);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 1, y: 0 };
    }
  }

  return { dir: bestDir, dist: bestDist };
}

/**
 * Line-of-sight test, using Liang-Barsky for rectangles.
 */
export function segmentIntersectsRect(
  p0: Vec2,
  p1: Vec2,
  rect: RectObstacle
): boolean {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (rect.shape === 'ellipse') {
    // Scale to a unit circle and test the closest point on the segment.
    const x = (p0.x - rect.x) * 2 / rect.w - 1;
    const y = (p0.y - rect.y) * 2 / rect.h - 1;
    const vx = dx * 2 / rect.w, vy = dy * 2 / rect.h;
    const t = Math.max(0, Math.min(1, -(x * vx + y * vy) / (vx * vx + vy * vy || 1)));
    return (x + vx * t) ** 2 + (y + vy * t) ** 2 <= 1;
  }
  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-dx, p0.x - rect.x],
    [dx, rect.x + rect.w - p0.x],
    [-dy, p0.y - rect.y],
    [dy, rect.y + rect.h - p0.y],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1;
}

const arenaSpawnCache = new WeakMap<ArenaMap, { spawns: Vec2[]; facing: number[] }>();

/**
 * Returns up to `count` deterministic, obstacle-free spawn positions & facing angles
 * for any arena (preserving canonical P1/P2 spawns and using farthest-point sampling
 * for P3..P10 so every cat starts well-separated and clear of furniture/feeder).
 */
export function getArenaSpawns(
  arena: ArenaMap,
  count: number
): { spawns: Vec2[]; facing: number[] } {
  const cached = arenaSpawnCache.get(arena);
  if (cached && cached.spawns.length >= count) {
    return {
      spawns: cached.spawns.slice(0, count).map((p) => ({ x: p.x, y: p.y })),
      facing: cached.facing.slice(0, count),
    };
  }

  const targetCount = Math.max(count, 10);
  const spawns: Vec2[] = arena.spawns.map((p) => ({ x: p.x, y: p.y }));
  const facing: number[] = [...arena.facing];

  const clearance = 36;
  const feederClearance = 85;
  const wallPad = 76;
  const cx = arena.width * 0.5;
  const cy = arena.height * 0.5;

  const isPointClear = (p: Vec2): boolean => {
    if (
      p.x < wallPad ||
      p.x > arena.width - wallPad ||
      p.y < wallPad ||
      p.y > arena.height - wallPad
    ) {
      return false;
    }
    if (outsideArena(arena, p, clearance)) return false;
    if (arena.feeder) {
      const fdx = p.x - arena.feeder.pos.x;
      const fdy = p.y - arena.feeder.pos.y;
      if (fdx * fdx + fdy * fdy < feederClearance * feederClearance) return false;
      if (arena.feeder.mirrorPos) {
        const mdx = p.x - arena.feeder.mirrorPos.x;
        const mdy = p.y - arena.feeder.mirrorPos.y;
        if (mdx * mdx + mdy * mdy < feederClearance * feederClearance) return false;
      }
    }
    for (const obs of arena.obstacles) {
      if (obs.passUnder) continue;
      if (circleIntersectsRect(p, clearance, obs)) return false;
    }
    if (arena.treehouse) {
      for (const s of arena.treehouse.seesaws) {
        if (Math.hypot(p.x - s.pivot.x, p.y - s.pivot.y) < s.armLength + s.padRadius + clearance) {
          return false;
        }
      }
    }
    if (arena.trampolines) {
      for (const tr of arena.trampolines) {
        if (Math.hypot(p.x - tr.pos.x, p.y - tr.pos.y) < tr.radius + clearance + 10) return false;
      }
    }
    if (arena.tunnels) {
      for (const tn of arena.tunnels) {
        for (let k = 0; k <= 14; k++) {
          const pt = evalTunnelPos(tn, k / 14);
          if (Math.hypot(p.x - pt.x, p.y - pt.y) < tn.radius + clearance + 8) return false;
        }
      }
    }
    return true;
  };

  // Build candidate grid of valid floor points
  const candidates: Vec2[] = [];
  const step = 36;
  for (let y = wallPad; y <= arena.height - wallPad; y += step) {
    for (let x = wallPad; x <= arena.width - wallPad; x += step) {
      const pt = { x, y };
      if (isPointClear(pt)) candidates.push(pt);
    }
  }

  while (spawns.length < targetCount && candidates.length > 0) {
    let bestPt: Vec2 | null = null;
    let bestScore = -1;
    for (const c of candidates) {
      let minDistSq = Infinity;
      for (const s of spawns) {
        const dx = c.x - s.x;
        const dy = c.y - s.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < minDistSq) minDistSq = d2;
      }
      // Slight preference for outer ring over dead center so cats face inward cleanly
      const centerDist = Math.hypot(c.x - cx, c.y - cy);
      const score = Math.sqrt(minDistSq) + centerDist * 0.08;
      if (score > bestScore) {
        bestScore = score;
        bestPt = c;
      }
    }
    if (!bestPt) break;
    spawns.push({ x: bestPt.x, y: bestPt.y });
    facing.push(Math.atan2(cy - bestPt.y, cx - bestPt.x));
  }

  // Fallback if an unusually crowded arena ever ran out of candidates
  while (spawns.length < targetCount) {
    const idx = spawns.length;
    const angle = (idx / targetCount) * Math.PI * 2;
    const p = {
      x: cx + Math.cos(angle) * 260,
      y: cy + Math.sin(angle) * 200,
    };
    spawns.push(p);
    facing.push(Math.atan2(cy - p.y, cx - p.x));
  }

  arenaSpawnCache.set(arena, { spawns, facing });
  return {
    spawns: spawns.slice(0, count).map((p) => ({ x: p.x, y: p.y })),
    facing: facing.slice(0, count),
  };
}
