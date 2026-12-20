/**
 * Safe, read-only gameplay utilities exposed to competing AI agents.
 * Competitors may import anything from this module (or `src/tournament/index.ts`)
 * without touching `GameEngine` internals or `src/ai/catAi.ts`.
 */
export { BREED_STATS, BASE_MAX_ENERGY, getBreedStats } from '../breedStats';
export {
  BREED_SKILLS,
  SKILL_NAMES,
  SKILL_METER_MAX,
  HAIRBALL_STORM,
  SCARE_PEE,
  HISSTERIA,
  SCRATCHER_RAMPAGE,
  BUNNY_KICK,
  ROOMBA_RIDE,
  isPlantedSkill,
  isPlantedNow,
  isSkillImmuneToLaser,
  skillForBreed,
  peePuddleSize,
} from '../skills';
export {
  ARENA_MAPS,
  WALL_THICKNESS,
  BOUNDARY_HP_PERCENT_PER_SECOND,
  outsideArena,
  getJumpableSurfaceAt,
  getElevationRangeMult,
  getElevationDamageMult,
  getSpringUphillDamageMult,
  segmentIntersectsRect,
  circleIntersectsRect,
  evalTunnelPos,
  evalTunnelZ,
  evalTunnelTangent,
} from '../arena';
export { TREEHOUSE } from '../treehouse';
export {
  getNavGrid,
  findArenaPath,
  hasClearCombatLOS,
  shouldJumpAlongDirection,
  boundaryReturnPoint,
  clampToArena,
} from '../ai/nav';
export type { NavGrid } from '../ai/nav';

import type { Vec2 } from '../types';

export function dist(a: Readonly<Vec2>, b: Readonly<Vec2>): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(dx: number, dy: number): Vec2 | null {
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  return { x: dx / len, y: dy / len };
}

export function dirTo(from: Readonly<Vec2>, to: Readonly<Vec2>): Vec2 | null {
  return normalize(to.x - from.x, to.y - from.y);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function angleDiff(a: number, b: number): number {
  let d = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
