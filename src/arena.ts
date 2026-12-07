import { ArenaMap, RectObstacle, Vec2 } from './types';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 750;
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
    name: 'Bamboo Courtyard',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 375 },
      { x: 1050, y: 375 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Center twin pillars
      { x: 568, y: 215, w: 64, h: 90, kind: 'pillar' },
      { x: 568, y: 445, w: 64, h: 90, kind: 'pillar' },
      // Left cover L-blocks & crates
      { x: 280, y: 150, w: 110, h: 36, kind: 'wall' },
      { x: 280, y: 186, w: 36, h: 80, kind: 'wall' },
      { x: 280, y: 484, w: 36, h: 80, kind: 'wall' },
      { x: 280, y: 564, w: 110, h: 36, kind: 'wall' },
      { x: 380, y: 345, w: 60, h: 60, kind: 'crate' },
      // Right cover L-blocks & crates (mirrored)
      { x: 810, y: 150, w: 110, h: 36, kind: 'wall' },
      { x: 884, y: 186, w: 36, h: 80, kind: 'wall' },
      { x: 884, y: 484, w: 36, h: 80, kind: 'wall' },
      { x: 810, y: 564, w: 110, h: 36, kind: 'wall' },
      { x: 760, y: 345, w: 60, h: 60, kind: 'crate' },
    ],
  },
  {
    id: 'crossroads',
    name: 'Crossroads Dojo',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 150 },
      { x: 1050, y: 600 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      // Central hub block
      { x: 550, y: 325, w: 100, h: 100, kind: 'pillar' },
      // Vertical dividers with drift gaps
      { x: 582, y: 95, w: 36, h: 130, kind: 'wall' },
      { x: 582, y: 525, w: 36, h: 130, kind: 'wall' },
      // Side cover crates
      { x: 300, y: 240, w: 72, h: 72, kind: 'crate' },
      { x: 828, y: 438, w: 72, h: 72, kind: 'crate' },
      { x: 300, y: 470, w: 120, h: 40, kind: 'wall' },
      { x: 780, y: 240, w: 120, h: 40, kind: 'wall' },
    ],
  },
  {
    id: 'pillars',
    name: 'Drift Pillars',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 160, y: 375 },
      { x: 1040, y: 375 },
    ],
    facing: [0, Math.PI],
    obstacles: [
      ...outerWalls(),
      { x: 340, y: 185, w: 68, h: 68, kind: 'pillar' },
      { x: 340, y: 497, w: 68, h: 68, kind: 'pillar' },
      { x: 566, y: 341, w: 68, h: 68, kind: 'crate' },
      { x: 566, y: 135, w: 68, h: 56, kind: 'pillar' },
      { x: 566, y: 559, w: 68, h: 56, kind: 'pillar' },
      { x: 792, y: 185, w: 68, h: 68, kind: 'pillar' },
      { x: 792, y: 497, w: 68, h: 68, kind: 'pillar' },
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
