import { ArenaMap, RectObstacle, Vec2 } from './types';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 900;
const WALL_THICKNESS = 28;

function outerWalls(): RectObstacle[] {
  return [
    { x: 0, y: 0, w: ARENA_WIDTH, h: WALL_THICKNESS, kind: 'wall' },
    {
      x: 0,
      y: ARENA_HEIGHT - WALL_THICKNESS,
      w: ARENA_WIDTH,
      h: WALL_THICKNESS,
      kind: 'wall',
    },
    { x: 0, y: 0, w: WALL_THICKNESS, h: ARENA_HEIGHT, kind: 'wall' },
    {
      x: ARENA_WIDTH - WALL_THICKNESS,
      y: 0,
      w: WALL_THICKNESS,
      h: ARENA_HEIGHT,
      kind: 'wall',
    },
  ];
}

export const ARENA_MAPS: ArenaMap[] = [
  {
    id: 'courtyard',
    name: 'Cozy Living Room',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 130, y: 492 },
      { x: 1070, y: 492 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // --- UNJUMPABLE TALL / OCCUPIED FURNITURE (clearly tall or filled with TV / lamps / plants) ---
      // North wall focal media console & giant 75" widescreen TV (flush with north wall)
      { x: 416, y: 28, w: 368, h: 74, kind: 'wall', prop: 'media-cabinet', jumpable: false },
      // North corners: tall multi-story cat condo tower (NW) & floor-to-ceiling bookcase + monstera (NE)
      { x: 32, y: 32, w: 120, h: 108, kind: 'pillar', prop: 'cat-tree', jumpable: false },
      { x: 1048, y: 32, w: 120, h: 108, kind: 'pillar', prop: 'bookcase-cabinet', jumpable: false },
      // Lower flank tall sideboard cabinets topped with tall lamps, vinyl/books & foliage
      { x: 148, y: 678, w: 146, h: 100, kind: 'wall', prop: 'sideboard-left', jumpable: false },
      { x: 906, y: 678, w: 146, h: 100, kind: 'wall', prop: 'sideboard-right', jumpable: false },

      // --- JUMPABLE BIG HERO FURNITURE (realistic cat-scale sofas, coffee table & plush daybed) ---
      // Full-size 3-seater sofas: tall unjumpable backrest along north edge + huge jumpable seat deck
      { x: 158, y: 184, w: 344, h: 34, kind: 'wall', prop: 'sofa-back-collider', jumpable: false },
      {
        x: 158,
        y: 218,
        w: 344,
        h: 120,
        kind: 'wall',
        prop: 'sofa-left',
        jumpable: true,
        surfaceHeight: 48,
      },
      { x: 698, y: 184, w: 344, h: 34, kind: 'wall', prop: 'sofa-back-collider', jumpable: false },
      {
        x: 698,
        y: 218,
        w: 344,
        h: 120,
        kind: 'wall',
        prop: 'sofa-right',
        jumpable: true,
        surfaceHeight: 48,
      },
      // Giant central solid-oak & tempered-glass coffee table on the woven area rug
      {
        x: 444,
        y: 414,
        w: 312,
        h: 158,
        kind: 'crate',
        prop: 'coffee-table',
        jumpable: true,
        surfaceHeight: 44,
      },
      // Big plush mid-century lounge bed / daybed in the lower conversation zone (360° jumpable)
      {
        x: 452,
        y: 656,
        w: 296,
        h: 146,
        kind: 'crate',
        prop: 'daybed',
        jumpable: true,
        surfaceHeight: 40,
      },
    ],
  },
  {
    id: 'crossroads',
    name: 'Kitchen Crossroads',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 180 },
      { x: 1050, y: 720 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Central fridge
      { x: 550, y: 400, w: 100, h: 100, kind: 'pillar' },
      // Counter dividers with drift gaps
      { x: 582, y: 114, w: 36, h: 156, kind: 'wall' },
      { x: 582, y: 630, w: 36, h: 156, kind: 'wall' },
      // Side cover boxes
      { x: 300, y: 295, w: 72, h: 72, kind: 'crate' },
      { x: 828, y: 533, w: 72, h: 72, kind: 'crate' },
      { x: 300, y: 568, w: 120, h: 40, kind: 'wall' },
      { x: 780, y: 292, w: 120, h: 40, kind: 'wall' },
    ],
  },
  {
    id: 'pillars',
    name: 'Moonlit Bedroom',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 160, y: 450 },
      { x: 1040, y: 450 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      { x: 340, y: 229, w: 68, h: 68, kind: 'pillar' },
      { x: 340, y: 603, w: 68, h: 68, kind: 'pillar' },
      { x: 566, y: 416, w: 68, h: 68, kind: 'crate' },
      { x: 566, y: 168, w: 68, h: 56, kind: 'pillar' },
      { x: 566, y: 676, w: 68, h: 56, kind: 'pillar' },
      { x: 792, y: 229, w: 68, h: 68, kind: 'pillar' },
      { x: 792, y: 603, w: 68, h: 68, kind: 'pillar' },
    ],
  },
  {
    // Point-symmetric zig-zag cover: players start in opposite corners and
    // must weave through staggered picket fences around a central fence.
    id: 'frost',
    name: 'Snowy Backyard',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 720 },
      { x: 1050, y: 180 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Central fence
      { x: 530, y: 432, w: 140, h: 36, kind: 'wall' },
      // Snowmen flanking the middle
      { x: 420, y: 246, w: 60, h: 60, kind: 'pillar' },
      { x: 720, y: 594, w: 60, h: 60, kind: 'pillar' },
      // Staggered picket fences
      { x: 250, y: 132, w: 36, h: 180, kind: 'wall' },
      { x: 914, y: 588, w: 36, h: 180, kind: 'wall' },
      { x: 110, y: 364, w: 140, h: 36, kind: 'wall' },
      { x: 950, y: 500, w: 140, h: 36, kind: 'wall' },
      // Wrapped gifts
      { x: 330, y: 630, w: 56, h: 56, kind: 'crate' },
      { x: 814, y: 214, w: 56, h: 56, kind: 'crate' },
      { x: 640, y: 162, w: 56, h: 56, kind: 'crate' },
      { x: 504, y: 682, w: 56, h: 56, kind: 'crate' },
    ],
  },
  {
    // Mirror-symmetric laundry room: a big central washer ringed by four
    // smaller ones, with cabinet brackets guarding each corner.
    id: 'forge',
    name: 'Bubbly Laundry Room',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 140, y: 450 },
      { x: 1060, y: 450 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Central washer
      { x: 560, y: 410, w: 80, h: 80, kind: 'pillar' },
      // Washer diamond
      { x: 575, y: 209, w: 50, h: 50, kind: 'pillar' },
      { x: 575, y: 641, w: 50, h: 50, kind: 'pillar' },
      { x: 400, y: 425, w: 50, h: 50, kind: 'pillar' },
      { x: 750, y: 425, w: 50, h: 50, kind: 'pillar' },
      // Corner cabinet brackets
      { x: 180, y: 159, w: 150, h: 32, kind: 'wall' },
      { x: 180, y: 194, w: 32, h: 108, kind: 'wall' },
      { x: 870, y: 159, w: 150, h: 32, kind: 'wall' },
      { x: 988, y: 194, w: 32, h: 108, kind: 'wall' },
      { x: 180, y: 709, w: 150, h: 32, kind: 'wall' },
      { x: 180, y: 598, w: 32, h: 108, kind: 'wall' },
      { x: 870, y: 709, w: 150, h: 32, kind: 'wall' },
      { x: 988, y: 598, w: 32, h: 108, kind: 'wall' },
      // Laundry baskets
      { x: 430, y: 137, w: 52, h: 52, kind: 'crate' },
      { x: 718, y: 137, w: 52, h: 52, kind: 'crate' },
      { x: 430, y: 711, w: 52, h: 52, kind: 'crate' },
      { x: 718, y: 711, w: 52, h: 52, kind: 'crate' },
    ],
  },
  {
    // Long piers split the arena into three lanes with a crossing in the
    // middle — great for toy spring duels down the lanes.
    id: 'docks',
    name: 'Sunset Fish Pier',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 130, y: 450 },
      { x: 1070, y: 450 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Pier railings
      { x: 260, y: 243, w: 280, h: 30, kind: 'wall' },
      { x: 660, y: 243, w: 280, h: 30, kind: 'wall' },
      { x: 260, y: 627, w: 280, h: 30, kind: 'wall' },
      { x: 660, y: 627, w: 280, h: 30, kind: 'wall' },
      // Mooring posts
      { x: 400, y: 425, w: 44, h: 50, kind: 'pillar' },
      { x: 756, y: 425, w: 44, h: 50, kind: 'pillar' },
      // Fish crates
      { x: 570, y: 420, w: 60, h: 60, kind: 'crate' },
      { x: 575, y: 113, w: 50, h: 50, kind: 'crate' },
      { x: 575, y: 737, w: 50, h: 50, kind: 'crate' },
      { x: 150, y: 138, w: 56, h: 56, kind: 'crate' },
      { x: 994, y: 138, w: 56, h: 56, kind: 'crate' },
      { x: 150, y: 706, w: 56, h: 56, kind: 'crate' },
      { x: 994, y: 706, w: 56, h: 56, kind: 'crate' },
    ],
  },
];

export function circleIntersectsRect(
  pos: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Returns the highest jumpable furniture surface height at world floor coordinates `pos`
 * (using an optional edge pad so cats standing near a furniture rim stay supported).
 * Returns 0 when over open floor.
 */
export function getJumpableSurfaceAt(
  arena: ArenaMap,
  pos: Vec2,
  edgePad = 6
): number {
  let maxH = 0;
  for (const obs of arena.obstacles) {
    if (!obs.jumpable || !obs.surfaceHeight) continue;
    if (
      pos.x >= obs.x - edgePad &&
      pos.x <= obs.x + obs.w + edgePad &&
      pos.y >= obs.y - edgePad &&
      pos.y <= obs.y + obs.h + edgePad
    ) {
      if (obs.surfaceHeight > maxH) maxH = obs.surfaceHeight;
    }
  }
  return maxH;
}

/**
 * Pushes a moving circle out of an AABB obstacle and removes inward velocity.
 */
export function resolveCircleRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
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
 * Liang-Barsky line-segment vs AABB intersection for melee line-of-sight checks.
 */
export function segmentIntersectsRect(
  p0: Vec2,
  p1: Vec2,
  rect: RectObstacle
): boolean {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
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
