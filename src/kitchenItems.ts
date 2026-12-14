import { circleIntersectsRect, getJumpableSurfaceAt, outsideArena, segmentIntersectsRect } from './arena';
import type { ArenaMap, KitchenItem, KitchenKind, PlayerState, RectObstacle, Vec2 } from './types';

export const TOSS_WINDUP = 0.15;
export const TOSS_RECOVERY = 0.22;
export const CARRY_SPEED = 0.72;
export const PAN_DAMAGE = 1.6;
export const PAN_REACH_BONUS = 12;
// Bowls and plates differ only in appearance. Scale both with spring settings.
export const DISH_RANGE_MULT = 1.35;
export const DISH_DAMAGE_MULT = 2;
export const SHARD_RADIUS = 110;
export const DISH_FLIGHT_TIME = 0.6;
const DISH_GRAVITY = 460;

// Cat Can (Purr Playground): heavy single-target throw OR hold Paw to eat (HP + Energy).
// A missed throw pops the lid open on the floor/furniture so any cat can eat it!
export const CAN_RANGE_MULT = 1.12;
export const CAN_DAMAGE_MULT = 2.75;
export const CAN_KNOCKBACK = 290;
export const CAN_FLIGHT_TIME = 0.52;
const CAN_GRAVITY = 590;
export const CAN_REFILL_TIME = 18;
export const CAN_OPENED_LIFETIME = 16;
export const CAN_EAT_HP = 42;
export const CAN_EAT_ENERGY = 55;
export const CAN_EAT_DURATION = 2.0;

const PICKUP_REACH = 72;
export const RACK_CAPACITY = 8;
export const RACK_PITCH = 14;
export const DISH_REFILL_TIME = 8;

/** The rack sits between the sink and window, behind the walkable strip. */
export function plateRack(sink: RectObstacle) {
  const x = sink.x + sink.w - 78;
  return {
    x, y: sink.y + 26, width: RACK_PITCH * RACK_CAPACITY + 16,
    access: { x, y: sink.y + sink.h - 30 },
  };
}

export function kitchenItemsFor(arena: ArenaMap): KitchenItem[] {
  const items: KitchenItem[] = [];
  function add(kind: KitchenKind, home: Vec2, homeZ: number, rackAccess?: Vec2) {
    items.push({
      kind, home, homeZ, rackAccess, pos: { ...home }, z: homeZ, state: 'ready',
      precision: false, homingTurnedRad: 0, groundBurst: false,
      speed: 0, age: 0, owner: null, angle: 0, vz: 0, foodAmount: 1,
    });
  }
  function place(kind: KitchenKind, surface: string, dx: number, dy: number) {
    const o = arena.obstacles.find(o => o.prop === surface)!;
    add(kind, { x: o.x + o.w / 2 + dx, y: o.y + o.h / 2 + dy }, o.surfaceHeight!);
  }

  if (arena.id === 'playground') {
    place('can', 'play-tower', 0, 0);
    if (arena.size === 'medium') {
      const mids = arena.obstacles.filter(o => o.prop === 'cat-tree-mid');
      for (const m of mids) {
        add('can', { x: m.x + m.w / 2, y: m.y + m.h / 2 }, m.surfaceHeight!);
      }
    } else {
      place('can', 'plush-bed', 0, 0);
    }
    return items;
  }

  if (arena.id !== 'kitchen') return [];
  place('pan', 'island', 5, 45);
  const front = arena.size === 'medium' ? 51 : 41;
  place('plate', 'dining-table', -104, front);
  place('bowl', 'dining-table', 104, front);
  if (arena.size === 'medium') {
    place('plate', 'dining-table', 0, -62);
    place('bowl', 'island', -60, -55);
  }
  const sink = arena.obstacles.find(o => o.prop === 'sink')!;
  const rack = plateRack(sink);
  for (let i = 0; i < RACK_CAPACITY; i++) {
    const slotX = rack.x + (i - (RACK_CAPACITY - 1) / 2) * RACK_PITCH;
    add('plate', { x: slotX, y: rack.y }, sink.surfaceHeight!, rack.access);
  }
  return items;
}

export function atPlateRack(item: KitchenItem, p: PlayerState) {
  const access = item.rackAccess;
  return !!access && p.groundZ === item.homeZ && Math.abs(p.z - item.homeZ) <= 1 &&
    Math.hypot(p.pos.x - access.x, p.pos.y - access.y) <= PICKUP_REACH;
}

export function nearestKitchenItem(arena: ArenaMap, items: KitchenItem[], p: PlayerState) {
  let best: KitchenItem | null = null;
  let reach = PICKUP_REACH;
  for (const item of items) {
    if (item.state !== 'ready' || Math.abs(item.z - p.z) > 60) continue;
    // One position reaches every slot. The rack cannot be looted from the floor.
    if (item.rackAccess && !atPlateRack(item, p)) continue;
    const point = item.rackAccess ?? item.pos;
    const distance = Math.hypot(point.x - p.pos.x, point.y - p.pos.y);
    if (distance > reach || arena.obstacles.some(o =>
      !o.jumpable && segmentIntersectsRect(p.pos, point, o))) continue;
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
  item.z = p.z + 36;
  if (!aim) {
    item.speed = 205;
    item.vz = 56;
    return 12 / item.speed;
  }

  const isCan = item.kind === 'can';
  const flightTime = isCan ? CAN_FLIGHT_TIME : DISH_FLIGHT_TIME;
  const gravity = isCan ? CAN_GRAVITY : DISH_GRAVITY;
  item.angle = aim.angle;
  item.speed = aim.range / flightTime;
  if (Math.abs(aim.targetHeight - p.z) >= 10) {
    // Keep a clear arc up to, or down from, a countertop / cat tree perch.
    const t = Math.max(0.025, aim.targetDistance / item.speed);
    item.vz = (aim.targetHeight + 27 - item.z) / t + gravity * t / 2;
  } else {
    // A dodge should leave a break just beyond the original target, even at
    // mid-range. With no target the item travels its full distance.
    const t = Math.max(0.065, Math.min(flightTime, (aim.targetDistance + 24) / item.speed));
    item.vz = gravity * t / 2 - 33 / t;
  }
  return 28 / item.speed;
}

export function shardFraction(arena: ArenaMap, item: KitchenItem, cat: PlayerState): number {
  const distance = Math.hypot(cat.pos.x - item.pos.x, cat.pos.y - item.pos.y);
  if (distance >= SHARD_RADIUS || Math.abs(cat.z - item.z) > 18 || cat.hp <= 0) return 0;
  // Fragments stay low. Solid walls and raised furniture provide cover.
  if (arena.obstacles.some(o => (!o.jumpable || (o.surfaceHeight ?? 0) > item.z + 18) &&
      segmentIntersectsRect(item.pos, cat.pos, o))) return 0;
  return 1 - distance / SHARD_RADIUS;
}

// Substep fast dishes so a thin wall or a passing cat cannot be skipped.
export function flyKitchenItem(arena: ArenaMap, item: KitchenItem, dt: number,
  hitCat: (pos: Vec2, z: number) => boolean): 'wall' | 'surface' | 'cat' | null {
  const pan = item.kind === 'pan';
  const speed = item.speed;
  const gravity = pan ? 760 : item.kind === 'can' ? CAN_GRAVITY : DISH_GRAVITY;
  const steps = Math.max(1, Math.ceil(speed * dt / 8));
  const t = dt / steps;
  for (let i = 0; i < steps; i++) {
    const next = { x: item.pos.x + Math.cos(item.angle) * speed * t,
      y: item.pos.y + Math.sin(item.angle) * speed * t };
    const ground = getJumpableSurfaceAt(arena, next, 0);
    const wall = arena.obstacles.some(o => !o.jumpable && circleIntersectsRect(next, 9, o));
    if (wall || (pan && outsideArena(arena, next, 10))) return 'wall';
    const nextZ = item.z + item.vz * t - gravity * t * t / 2;
    // Allow downward throws from wide elevated platforms (e.g. Cat Castle) to clear the thrower's lip cleanly.
    const clearingLaunchLedge = item.kind === 'can' && item.age < 0.16 && ground > 0 && item.vz < 0;
    if (!clearingLaunchLedge && nextZ <= ground + 3) {
      // A collision with the side of a counter is not a landing on top.
      if (item.z < ground - 3) return 'wall';
      // Interpolate contact so the preview and the shot agree at the edge of
      // the shard circle even at different frame rates.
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

// Sample the same ballistic arc as the actual throw. Dishes never ricochet.
export function dishGuide(arena: ArenaMap, dish: KitchenItem, p: PlayerState, players: PlayerState[], aim: DishAim) {
  const preview = { ...dish };
  launchItem(preview, p, aim);
  const path = [];
  for (let i = 0; i < 30; i++) {
    const hit = flyKitchenItem(arena, preview, 0.04, (pos, z) =>
      players.some(cat => cat !== p && touchesDish(cat, pos, z)));
    path.push({ ...preview.pos, z: preview.z, groundBurst: hit === 'surface' });
    if (hit) break;
  }
  return path;
}

export function touchesDish(cat: PlayerState, pos: Vec2, z: number) {
  return cat.hp > 0 && z >= cat.z - 6 && z <= cat.z + 49 &&
    Math.hypot(pos.x - cat.pos.x, pos.y - cat.pos.y) < cat.radius + 10;
}
