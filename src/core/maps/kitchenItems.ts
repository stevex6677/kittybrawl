import { circleIntersectsRect, getJumpableSurfaceAt, outsideArena, segmentIntersectsRect } from '../arena';
import type { ArenaMap, KitchenItem, KitchenKind, PlayerState, RectObstacle, Vec2 } from '../types';

export const TOSS_WINDUP = 0.15;
export const TOSS_RECOVERY = 0.22;
export const CARRY_SPEED = 0.72;
export const PAN_CARRY_SPEED = 0.82;
export const PILLOW_CARRY_SPEED = 0.9;
export const PAN_DAMAGE = 1.6;
export const PAN_REACH_BONUS = 12;
// Pillows deal light damage with huge knockback (3x bare-paw launch distance), wide reach,
// fast bare-paw startup, slightly slower swing cadence, zero attacker recoil, and bonus damage + stun on solid wall splats.
export const PILLOW_MELEE_DAMAGE = 0.35;
export const PILLOW_MELEE_KNOCKBACK_MULT = 4.8;
export const PILLOW_MELEE_KNOCKBACK_LOCK = 0.26;
/** Swing cooldown multiplier when meleeing with a pillow (0.5s * 1.24 = 0.62s; startup stays 0.045s). */
export const PILLOW_MELEE_COOLDOWN_SCALE = 1.24;
/** The pillow is an oversized prop: its model is drawn this much larger than its base size. */
export const PILLOW_VISUAL_SCALE = 1.4;
// The big pillow reaches well past a paw swipe (80 + 50 = 130 px) and sweeps a wider arc.
export const PILLOW_REACH_BONUS = 50;
export const PILLOW_ARC_BONUS_DEG = 26;
export const PILLOW_RANGE_MULT = 1.15;
export const PILLOW_FLIGHT_TIME = 0.56;
export const PILLOW_THROW_DAMAGE_MULT = 0.4;
export const PILLOW_THROW_KNOCKBACK = 1080;
export const PILLOW_THROW_KNOCKBACK_LOCK = 0.22;
export const PILLOW_HIT_RADIUS = 38;
export const PILLOW_IMPACT_RADIUS = 92;
export const PILLOW_RETURN_TIME = 15;
/** Bonus damage when a pillow-launched cat slams into a solid wall, pillar, or tall furniture. */
export const PILLOW_WALL_SPLAT_DAMAGE = 12;
/** Full stun duration (s) on a pillow wall splat. */
export const PILLOW_WALL_SPLAT_STUN = 0.4;
/** Seconds after a pillow hit during which slamming a solid obstacle triggers Wall Splat. */
export const PILLOW_WALL_SPLAT_WINDOW = 0.55;
/** Minimum normal speed lost into a solid obstacle (px/s) to trigger a pillow Wall Splat. */
export const PILLOW_WALL_SPLAT_MIN_SPEED = 260;
/** Outward rebound speed (px/s) off the wall normal on a pillow Wall Splat. */
export const PILLOW_WALL_SPLAT_BOUNCE = 150;
/** Per-victim immunity (s) after a Wall Splat so cornered cats cannot be infinitely stunlocked. */
export const PILLOW_WALL_SPLAT_COOLDOWN = 2.2;
// Bowls and plates differ only in appearance. Scale both with spring settings.
export const DISH_RANGE_MULT = 1.35;
export const DISH_DAMAGE_MULT = 1.5;
export const SHARD_RADIUS = 110;
export const DISH_FLIGHT_TIME = 0.6;
const DISH_GRAVITY = 460;
const PILLOW_GRAVITY = 380;

// Cat Can (unified across all arenas, e.g. Purr Playground & Treehouse Park):
// press Paw to place & pop open on the ground/platform so ANY cat (you, teammates, or rivals)
// can hold Paw to share its rich Energy + HP meal, OR press/hold Spring to throw for heavy
// single-target bonk (direct enemy hits burst the can so rivals can't eat it; misses & ally lobs pop open on landing!).
export const CAN_RANGE_MULT = 1.12;
export const CAN_DAMAGE_MULT = 2;
export const CAN_KNOCKBACK = 290;
export const CAN_FLIGHT_TIME = 0.52;
const CAN_GRAVITY = 590;
export const CAN_REFILL_TIME = 18;
export const CAN_FOOD_SCALE = 1.32;
export const CAN_OPENED_LIFETIME = 20;
export const CAN_EAT_ENERGY = 90 * CAN_FOOD_SCALE;
export const CAN_EAT_DURATION = 2.4;
export const CAN_MAX_HP_HEAL = 40;

const PICKUP_REACH = 84;
const PICKUP_STRICT_REACH = 72;
const PICKUP_MIN_DOT = 0; // ±90° forgiving hemisphere when no enemy is in melee strike cone
const PICKUP_STRICT_MIN_DOT = Math.cos(Math.PI / 4); // ±45° tight cone when an enemy is in melee range
export const RACK_CAPACITY = 5;
export const RACK_PITCH = 14;
/** Respawn time for the loose table/island dishes. */
export const DISH_REFILL_TIME = 8;
/** Each counter rack only restocks once every plate on it is gone, then refills one plate per interval. */
export const RACK_RESTOCK_INTERVAL = 4;

/** Each rack sits on the outer end of its north counter (near the pantry/fridge), behind the walkable strip. */
export function plateRack(counter: RectObstacle) {
  const x = counter.prop === 'range' ? counter.x + counter.w - 78 : counter.x + 78;
  return {
    x, y: counter.y + 26, width: RACK_PITCH * RACK_CAPACITY + 16,
    access: { x, y: counter.y + counter.h - 30 },
  };
}

export function kitchenItemsFor(arena: ArenaMap): KitchenItem[] {
  if (
    arena.id !== 'living-room' &&
    arena.id !== 'kitchen' &&
    arena.id !== 'bedroom' &&
    arena.id !== 'playground' &&
    arena.id !== 'treehouse'
  ) {
    return [];
  }
  const items: KitchenItem[] = [];
  function add(kind: KitchenKind, home: Vec2, homeZ: number, rackAccess?: Vec2, variant?: number, rackId?: string) {
    items.push({
      kind, home, homeZ, rackAccess, rackId, variant, pos: { ...home }, z: homeZ, state: 'ready',
      precision: false, homingTurnedRad: 0, groundBurst: false,
      speed: 0, age: 0, owner: null, angle: 0, vz: 0, foodAmount: 1,
    });
  }
  function place(kind: KitchenKind, surface: string, dx: number, dy: number, variant?: number) {
    const o = arena.obstacles.find(o => o.prop === surface)!;
    add(kind, { x: o.x + o.w / 2 + dx, y: o.y + o.h / 2 + dy }, o.surfaceHeight!, undefined, variant);
  }
  if (arena.id === 'living-room') {
    // Plush throw pillows on the main sofa (and flanking lounge armchairs in Large) — identical mechanics to Bedroom pillows.
    place('pillow', 'sofa-main', -98, 6, 0);
    place('pillow', 'sofa-main', 98, 6, 2);
    if (arena.size === 'large') {
      place('pillow', 'armchair-left', 8, 0, 1);
      place('pillow', 'armchair-right', -8, 0, 1);
    }
    return items;
  }
  if (arena.id === 'bedroom') {
    const bedSpread = arena.size === 'large' ? 106 : 88;
    const bedHeadOffset = arena.size === 'large' ? -72 : -58;
    place('pillow', 'bed-main', -bedSpread, bedHeadOffset, 0);
    place('pillow', 'bed-main', bedSpread, bedHeadOffset, 1);
    if (arena.size === 'large') {
      place('pillow', 'bedroom-coffee-table', 0, 0, 2);
      place('pillow', 'cat-lounger', 0, 0, 1);
      place('pillow', 'ottoman', 0, 0, 0);
    } else {
      place('pillow', 'blanket-trunk', 0, 0, 2);
    }
    return items;
  }
  if (arena.id === 'playground') {
    place('can', 'play-tower', 0, 0);
    if (arena.size === 'large') {
      const mids = arena.obstacles.filter(o => o.prop === 'cat-tree-mid');
      for (const m of mids) {
        add('can', { x: m.x + m.w / 2, y: m.y + m.h / 2 }, m.surfaceHeight!);
      }
    } else {
      place('can', 'plush-bed', 0, 0);
    }
    return items;
  }

  if (arena.id === 'treehouse') {
    // High-altitude Diamond Canopy Loop Cat Cans (unreachable by normal jumps — use the Giant Seesaws & 4 Sky Bridges!)
    place('can', 'treehouse-west', -10, 0);
    place('can', 'treehouse-east', 10, 0);
    place('can', 'treehouse-south', 0, 0);
    if (arena.size === 'large') {
      place('can', 'treehouse-north', -76, 8);
      place('can', 'treehouse-north', 76, 8);
    } else {
      place('can', 'treehouse-north', 0, 8);
    }
    return items;
  }

  if (arena.id !== 'kitchen') return [];
  place('pan', 'island', 0, 45);
  const large = arena.size === 'large';
  place('pan', 'dining-table', 0, large ? 16 : -18);
  const spread = large ? 120 : 108;
  const front = large ? 48 : 40;
  place('plate', 'dining-table', -spread, front);
  place('bowl', 'dining-table', spread, front);
  if (large) {
    place('plate', 'dining-table', 0, -62);
    place('bowl', 'island', -64, -55);
    place('plate', 'island', 64, -55);
  }
  for (const prop of ['sink', 'range'] as const) {
    const counter = arena.obstacles.find(o => o.prop === prop);
    if (!counter) continue;
    const rack = plateRack(counter);
    for (let i = 0; i < RACK_CAPACITY; i++) {
      const slotX = rack.x + (i - (RACK_CAPACITY - 1) / 2) * RACK_PITCH;
      add('plate', { x: slotX, y: rack.y }, counter.surfaceHeight!, rack.access, undefined, prop);
    }
  }
  return items;
}

export function atPlateRack(item: KitchenItem, p: PlayerState) {
  const access = item.rackAccess;
  return !!access && p.groundZ === item.homeZ && Math.abs(p.z - item.homeZ) <= 1 &&
    Math.hypot(p.pos.x - access.x, p.pos.y - access.y) <= PICKUP_REACH;
}

// Face the visible rack, even when standing exactly on its walkable access point.
export function pickupTarget(item: KitchenItem): Vec2 {
  return item.rackAccess ? { x: item.rackAccess.x, y: item.home.y } : item.pos;
}

/** AI may pass null to locate a target to turn toward before pressing Paw. */
export function nearestKitchenItem(
  arena: ArenaMap,
  items: KitchenItem[],
  p: PlayerState,
  facing: number | null = p.facingAngle,
  strictCombatCone = false
) {
  let best: KitchenItem | null = null;
  let reach = strictCombatCone ? PICKUP_STRICT_REACH : PICKUP_REACH;
  const minDot = strictCombatCone ? PICKUP_STRICT_MIN_DOT : PICKUP_MIN_DOT;
  const pointBlankRadius = p.radius + 24;
  const fx = Math.cos(facing ?? 0);
  const fy = Math.sin(facing ?? 0);
  for (const item of items) {
    if (item.state !== 'ready' || Math.abs(item.z - p.z) > 60) continue;
    // One position reaches every slot. The rack cannot be looted from the floor.
    if (item.rackAccess && !atPlateRack(item, p)) continue;
    const point = item.rackAccess ?? item.pos;
    const distance = Math.hypot(point.x - p.pos.x, point.y - p.pos.y);
    if (distance > reach) continue;
    if (facing !== null && (strictCombatCone || distance > pointBlankRadius)) {
      const target = pickupTarget(item);
      const dx = target.x - p.pos.x, dy = target.y - p.pos.y;
      if (fx * dx + fy * dy + 1e-8 < minDot * Math.hypot(dx, dy)) continue;
    }
    if (arena.obstacles.some(o => !o.jumpable && segmentIntersectsRect(p.pos, point, o))) continue;
    best = item;
    reach = distance;
  }
  return best;
}

export function nearestOpenedCan(arena: ArenaMap, items: KitchenItem[], p: PlayerState) {
  let best: KitchenItem | null = null;
  let reach = PICKUP_REACH + 16;
  for (const item of items) {
    if (item.kind !== 'can' || item.state !== 'opened' || item.foodAmount <= 0.01) continue;
    if (Math.abs(item.z - p.z) > 28) continue;
    const distance = Math.hypot(item.pos.x - p.pos.x, item.pos.y - p.pos.y);
    if (distance > reach || arena.obstacles.some(o =>
      !o.jumpable && segmentIntersectsRect(p.pos, item.pos, o))) continue;
    best = item;
    reach = distance;
  }
  return best;
}

/**
 * Sets a held Cat Can down right in front of `p` on the current floor or furniture/treehouse surface
 * and pops the lid open (`state = 'opened'`, `owner = null`, `p.kitchenItem = null`) so any cat can share it.
 * Never places the can inside a solid wall/obstacle or out of bounds.
 */
export function placeAndOpenCatCan(arena: ArenaMap, can: KitchenItem, p: PlayerState): void {
  const canRad = 12;
  const isClear = (pt: Vec2): boolean =>
    !outsideArena(arena, pt, 8) &&
    !arena.obstacles.some((o) => !o.jumpable && circleIntersectsRect(pt, canRad, o));

  const trySpot = (dist: number, angOff: number, requireSameLevel: boolean): { pos: Vec2; z: number } | null => {
    const ang = p.facingAngle + angOff;
    const pt = { x: p.pos.x + Math.cos(ang) * dist, y: p.pos.y + Math.sin(ang) * dist };
    if (!isClear(pt)) return null;
    const surfZ = getJumpableSurfaceAt(arena, pt, 2, p.z + 12);
    if (requireSameLevel && Math.abs(surfZ - p.groundZ) > 8) return null;
    // Never place onto a higher obstacle than the cat is standing on
    if (surfZ > p.groundZ + 8) return null;
    return { pos: pt, z: surfZ };
  };

  let chosen: { pos: Vec2; z: number } | null = null;
  // 1. Prefer directly in front of the cat on the same elevation
  for (const d of [p.radius + 14, p.radius + 6, p.radius - 2, 10]) {
    chosen = trySpot(d, 0, true);
    if (chosen) break;
  }
  // 2. Try slight side angles on the same elevation (e.g. near a ledge corner or wall)
  if (!chosen) {
    for (const angOff of [-0.45, 0.45, -0.9, 0.9]) {
      chosen = trySpot(p.radius + 8, angOff, true);
      if (chosen) break;
    }
  }
  // 3. Fallback: drop slightly forward onto a lower floor/step if standing right at a ledge edge
  if (!chosen) {
    for (const d of [p.radius + 12, p.radius + 4]) {
      chosen = trySpot(d, 0, false);
      if (chosen) break;
    }
  }
  // 4. Ultimate guaranteed valid fallback: right at the cat's own feet
  if (!chosen) {
    const fallbackZ = getJumpableSurfaceAt(arena, p.pos, 4, p.z + 12);
    chosen = { pos: { x: p.pos.x, y: p.pos.y }, z: Math.min(p.groundZ, fallbackZ) };
  }

  can.owner = null;
  can.state = 'opened';
  can.pos = chosen.pos;
  can.z = chosen.z;
  can.age = 0;
  can.groundBurst = false;
  can.waitForRelease = false;
  p.kitchenItem = null;
}

export function resetKitchenItem(item: KitchenItem) {
  item.state = 'ready';
  item.owner = null;
  item.pos = { ...item.home };
  item.z = item.homeZ;
  item.precision = item.groundBurst = false;
  item.age = item.angle = item.vz = item.speed = item.homingTurnedRad = 0;
  item.foodAmount = 1;
}

export function heldDish(p: PlayerState) {
  return p.kitchenItem?.state === 'held' && p.kitchenItem.kind !== 'pan'
    ? p.kitchenItem : null;
}

export function canMeleeItem(kind: KitchenKind): boolean {
  return kind === 'pan' || kind === 'pillow';
}

export function itemRangeMult(kind: KitchenKind): number {
  if (kind === 'pillow') return PILLOW_RANGE_MULT;
  if (kind === 'can') return CAN_RANGE_MULT;
  return DISH_RANGE_MULT;
}

export function itemFlightTime(kind: KitchenKind): number {
  if (kind === 'pillow') return PILLOW_FLIGHT_TIME;
  if (kind === 'can') return CAN_FLIGHT_TIME;
  return DISH_FLIGHT_TIME;
}

export function itemImpactRadius(kind: KitchenKind): number {
  return kind === 'pillow' ? PILLOW_IMPACT_RADIUS : SHARD_RADIUS;
}

export interface DishAim {
  angle: number;
  range: number;
  targetHeight: number;
  targetDistance: number;
}

export function releaseKitchenItem(item: KitchenItem, p: PlayerState, aim: DishAim | null) {
  p.kitchenItem = null;
  p.itemFollowThrough = TOSS_RECOVERY;
  return launchItem(item, p, aim);
}

function launchItem(item: KitchenItem, p: PlayerState, aim: DishAim | null) {
  item.state = 'air';
  item.age = item.homingTurnedRad = 0;
  item.pos = { ...p.pos };
  item.launchZ = p.z;
  item.z = p.z + 36;
  if (!aim) {
    item.speed = 205;
    item.vz = 56;
    return 12 / item.speed;
  }

  const flightTime = itemFlightTime(item.kind);
  const gravity = item.kind === 'pillow' ? PILLOW_GRAVITY : item.kind === 'can' ? CAN_GRAVITY : DISH_GRAVITY;
  item.angle = aim.angle;
  item.speed = aim.range / flightTime;
  if (Math.abs(aim.targetHeight - p.z) >= 10) {
    // Keep a clear arc up to, or down from, a countertop, bed, or cat tree perch.
    const t = Math.max(0.025, aim.targetDistance / item.speed);
    item.vz = (aim.targetHeight + 27 - item.z) / t + gravity * t / 2;
  } else {
    // A dodge should leave a break/whump/spill just beyond the original target, even at
    // mid-range. With no target the item travels its full distance.
    const t = Math.max(0.065, Math.min(flightTime, (aim.targetDistance + 24) / item.speed));
    item.vz = gravity * t / 2 - 33 / t;
  }
  return 28 / item.speed;
}

export function shardFraction(arena: ArenaMap, item: KitchenItem, cat: PlayerState): number {
  const radius = itemImpactRadius(item.kind);
  const distance = Math.hypot(cat.pos.x - item.pos.x, cat.pos.y - item.pos.y);
  const verticalSlack = item.kind === 'pillow' ? 44 : 18;
  if (distance >= radius || Math.abs(cat.z - item.z) > verticalSlack || cat.hp <= 0) return 0;
  // Fragments stay low; pillows also puff generously across the bed/floor, blocked by solid walls.
  if (arena.obstacles.some(o => (!o.jumpable || (o.surfaceHeight ?? 0) > item.z + verticalSlack) &&
      segmentIntersectsRect(item.pos, cat.pos, o))) return 0;
  // Pillows retain strong impact force across their wide fluffy body.
  return item.kind === 'pillow'
    ? 0.55 + 0.45 * (1 - distance / radius)
    : 1 - distance / radius;
}

// Substep fast thrown items so a thin wall or a passing cat cannot be skipped.
export function flyKitchenItem(arena: ArenaMap, item: KitchenItem, dt: number,
  hitCat: (pos: Vec2, z: number) => boolean): 'wall' | 'surface' | 'cat' | null {
  const pan = item.kind === 'pan';
  const pillow = item.kind === 'pillow';
  const speed = item.speed;
  const gravity = pan ? 760 : pillow ? PILLOW_GRAVITY : item.kind === 'can' ? CAN_GRAVITY : DISH_GRAVITY;
  const wallRadius = pillow ? 16 : 9;
  const steps = Math.max(1, Math.ceil(speed * dt / 8));
  const t = dt / steps;
  for (let i = 0; i < steps; i++) {
    const next = { x: item.pos.x + Math.cos(item.angle) * speed * t,
      y: item.pos.y + Math.sin(item.angle) * speed * t };
    const ground = getJumpableSurfaceAt(arena, next, 0, item.z + 6);
    const wall = arena.obstacles.some(o => !o.jumpable && !(o.solidHeight !== undefined && item.z > o.solidHeight) &&
      circleIntersectsRect(next, wallRadius, o));
    if (wall || (pan && outsideArena(arena, next, 10))) return 'wall';
    const nextZ = item.z + item.vz * t - gravity * t * t / 2;
    // Allow downward throws from wide elevated platforms (e.g. Cat Castle, Kitchen pantry/fridge) to clear the thrower's lip cleanly.
    const clearingLaunchLedge =
      (item.kind === 'can' || (item.launchZ ?? 0) >= 80) &&
      item.age < 0.16 &&
      ground > 0 &&
      item.vz < 0;
    if (!clearingLaunchLedge && nextZ <= ground + 3) {
      // A collision with the side of a counter or bed frame is not a landing on top.
      if (item.z < ground - 3) return 'wall';
      // Interpolate contact so the preview and the shot agree at the edge of
      // the impact circle even at different frame rates.
      const fraction = item.z > ground + 3 ? (item.z - ground - 3) / (item.z - nextZ) : 1;
      item.pos.x += (next.x - item.pos.x) * fraction;
      item.pos.y += (next.y - item.pos.y) * fraction;
      item.z = ground;
      return 'surface';
    }
    item.pos = next;
    item.z = nextZ;
    item.vz -= gravity * t;
    if (!pan && hitCat(next, item.z)) return 'cat';
  }
  return null;
}

// Sample the same ballistic arc as the actual throw. Dishes & pillows never ricochet.
export function dishGuide(arena: ArenaMap, dish: KitchenItem, p: PlayerState, players: PlayerState[], aim: DishAim) {
  const preview = { ...dish };
  launchItem(preview, p, aim);
  const path = [];
  const pillow = dish.kind === 'pillow';
  for (let i = 0; i < 30; i++) {
    const hit = flyKitchenItem(arena, preview, 0.04, (pos, z) =>
      players.some(cat => cat !== p && touchesDish(cat, pos, z, dish.kind)));
    path.push({
      ...preview.pos,
      z: preview.z,
      groundBurst: pillow ? !!hit : hit === 'surface',
    });
    if (hit) break;
  }
  return path;
}

export function touchesDish(cat: PlayerState, pos: Vec2, z: number, kind: KitchenKind = 'plate') {
  const hitRadius = kind === 'pillow' ? PILLOW_HIT_RADIUS : 10;
  const lowZ = kind === 'pillow' ? -12 : -6;
  const highZ = kind === 'pillow' ? 58 : 49;
  return cat.hp > 0 && z >= cat.z + lowZ && z <= cat.z + highZ &&
    Math.hypot(pos.x - cat.pos.x, pos.y - cat.pos.y) < cat.radius + hitRadius;
}
