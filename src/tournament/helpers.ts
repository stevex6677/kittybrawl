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
  LASER_POINTER,
  BUNNY_KICK,
  ZOOMIES_YOWL,
  SHADOW_CLONES,
  SPACE_HEATER,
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
  getMaxJumpStep,
  getElevationRangeMult,
  getElevationDamageMult,
  getSpringUphillDamageMult,
  segmentIntersectsRect,
  circleIntersectsRect,
  evalTunnelPos,
  evalTunnelZ,
  evalTunnelTangent,
} from '../arena';
export {
  SPRING_START_COUNT,
  SPRING_MAX_CARRY,
  SPRING_CRUISE_HEIGHT,
  MEGA_SHOT_BLAST_RADIUS,
  REVIVE_DURATION_2V2,
  REVIVE_DURATION_LARGE,
  REVIVE_TRIGGER_RANGE,
  REVIVE_RESTORE_FRAC,
  WELL_FED_FRAC,
  WELL_FED_SPEED,
  WELL_FED_DAMAGE_TAKEN_SCALE,
  WELL_FED_KNOCKBACK_TAKEN_SCALE,
  CROWD_HIT_DAMAGE_BONUS,
  CROWD_HIT_KNOCKBACK_BONUS,
  crowdHitMultipliers,
  CLAW_FOCUS_WINDOW,
  CLAW_FOCUS_DAMAGE_SCALE,
  HIGH_GROUND_DEFENSE_MIN_Z,
  HIGH_GROUND_DEFENSE_MIN_DZ,
  HIGH_GROUND_DAMAGE_TAKEN_SCALE,
  HIGH_GROUND_SPLASH_MIN_LAUNCH_Z,
  HIGH_GROUND_SPLASH_MIN_DROP_Z,
  HIGH_GROUND_SPLASH_MIN_RADIUS,
  HIGH_GROUND_SPLASH_MAX_RADIUS,
  HIGH_GROUND_SPLASH_DAMAGE_FRAC,
  HIGH_GROUND_SPLASH_KNOCKBACK,
  HIGH_GROUND_SPLASH_SKILL_GAIN,
  getHighGroundSplashRadius,
  BOWLING_WINDOW,
  BOWLING_COLLISION_DAMAGE,
  BOWLING_COLLISION_KNOCKBACK,
  MAP_ITEM_HIT_SKILL_GAIN,
  MAP_MECHANIC_HIT_SKILL_GAIN,
  PILLOW_SPLAT_SKILL_GAIN,
  ENERGY_MIN_SPEED_SCALE,
  FOOD_SKILL_PER_ENERGY,
  FEEDER_HP_PER_FOOD,
  BREAK_SKILL_GAIN,
  PUSHABLE_PROP_IMPACT_RADIUS,
  PUSHABLE_PROP_IMPACT_DAMAGE,
  PUSHABLE_PROP_IMPACT_STUN,
  PUSHABLE_PROP_IMPACT_KNOCKBACK,
  PUSHABLE_PROP_IMPACT_MAX_Z,
} from '../engine';
export {
  CARRY_SPEED,
  PAN_CARRY_SPEED,
  PILLOW_CARRY_SPEED,
  PAN_DAMAGE,
  PAN_REACH_BONUS,
  PILLOW_MELEE_DAMAGE,
  PILLOW_MELEE_KNOCKBACK_MULT,
  PILLOW_MELEE_KNOCKBACK_LOCK,
  PILLOW_MELEE_COOLDOWN_SCALE,
  PILLOW_REACH_BONUS,
  PILLOW_ARC_BONUS_DEG,
  PILLOW_RANGE_MULT,
  PILLOW_FLIGHT_TIME,
  PILLOW_THROW_DAMAGE_MULT,
  PILLOW_THROW_KNOCKBACK,
  PILLOW_THROW_KNOCKBACK_LOCK,
  PILLOW_HIT_RADIUS,
  PILLOW_IMPACT_RADIUS,
  PILLOW_WALL_SPLAT_DAMAGE,
  PILLOW_WALL_SPLAT_STUN,
  PILLOW_WALL_SPLAT_WINDOW,
  PILLOW_WALL_SPLAT_MIN_SPEED,
  PILLOW_WALL_SPLAT_BOUNCE,
  PILLOW_WALL_SPLAT_COOLDOWN,
  DISH_RANGE_MULT,
  DISH_DAMAGE_MULT,
  SHARD_RADIUS,
  DISH_FLIGHT_TIME,
  DISH_REFILL_TIME,
  RACK_CAPACITY,
  RACK_RESTOCK_INTERVAL,
  CAN_RANGE_MULT,
  CAN_DAMAGE_MULT,
  CAN_KNOCKBACK,
  CAN_FLIGHT_TIME,
  CAN_REFILL_TIME,
  CAN_FOOD_SCALE,
  CAN_OPENED_LIFETIME,
  CAN_EAT_ENERGY,
  CAN_EAT_DURATION,
  CAN_MAX_HP_HEAL,
  canMeleeItem,
  itemRangeMult,
  itemFlightTime,
  itemImpactRadius,
  pickupTarget,
} from '../kitchenItems';
export { BATH, bathTileSlipperiness, effectiveBathDryerRadius, inRefillRange, inDryerRange } from '../bathroom';
export {
  SNOW_BACKYARD,
  frostLevelForExposure,
  snowBlizzardProgress,
  effectiveSnowGrillRadius,
  isOnSnowBackyardDeck,
  isNearSnowGrill,
  isSnowFloorAt,
} from '../snowBackyard';
export { TREEHOUSE } from '../treehouse';
export {
  getNavGrid,
  findArenaPath,
  isPointNavReachable,
  hasClearCombatLOS,
  hasClearProjectileLOS,
  hasClearWalkLine,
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

const VALID_BOT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;

/**
 * Checks whether a candidate `<bot-id>` is safe for directory names (`tournament/entries/<id>/`),
 * CLI arguments, and replay filenames (ASCII alphanumeric start, no spaces or special symbols,
 * never starts with `_` which is reserved for `_template`).
 */
export function isValidBotId(id: string): boolean {
  return VALID_BOT_ID_RE.test(id);
}

/**
 * Deterministically maps a human-readable competitor name (which may contain spaces, uppercase,
 * punctuation, parentheses, slashes, or non-ASCII characters — e.g. `"Gemini 3.1 Pro (High)"`)
 * to a filesystem- & CLI-safe `<bot-id>` (`"gemini-3-1-pro-high"`).
 *
 * Rules:
 * 1. NFKD-normalize & strip combining accents, convert to lowercase.
 * 2. Replace any consecutive non-`[a-z0-9]` characters with a single `-` and trim leading/trailing `-`.
 * 3. Clamp to 48 characters (trimming any trailing `-`).
 * 4. If empty (e.g. purely non-ASCII or symbol-only name), fall back to deterministic `bot-<6 hex>`.
 */
export function botNameToId(name: string): string {
  const trimmed = name.trim();
  const slug = trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  if (slug.length > 0) return slug;
  let h = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `bot-${h.toString(16).padStart(8, '0').slice(0, 6)}`;
}
