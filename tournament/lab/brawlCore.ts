/**
 * Combat micro shared by every lab strategy: focus fire, dodging, pathing and ultimate timing.
 * Taken from `ds`, the strongest bot of the 2026-12-20 league, so that strategies tested in the lab
 * differ only in what they choose to do, not in how well they fight. With no orders it plays exactly
 * like `ds`: run in, throw springs, brawl.
 */
import {
  angleDiff,
  boundaryReturnPoint,
  BREED_STATS,
  dist,
  dirTo,
  findArenaPath,
  getElevationRangeMult,
  hasClearCombatLOS,
  hasClearProjectileLOS,
  hasClearWalkLine,
  inRefillRange,
  isNearSnowGrill,
  isOnSnowBackyardDeck,
  normalize,
  outsideArena,
  PILLOW_RANGE_MULT,
  PILLOW_REACH_BONUS,
  shouldJumpAlongDirection,
  SKILL_METER_MAX,
  type DraftPickResult,
  type DraftState,
  type ObservedCat,
  type PartialControlFrame,
  type TeamControlOutput,
  type TeamObservation,
  type Vec2,
} from '../../src/tournament';
import { chooseBreed } from './draft';

export type Frame = PartialControlFrame;

export interface PathEntry {
  goalX: number;
  goalY: number;
  path: Vec2[];
  idx: number;
  tick: number;
  allowFurniture: boolean;
}

export interface BotState {
  charging: Set<number>;
  chargeTick: Map<number, number>;
  pathCache: Map<number, PathEntry>;
  castLockout: Map<number, number>;
  flickAt: Map<number, number>;
  focusId: number | null;
}

export interface DodgeResult {
  dir: Vec2 | null;
  urgent: boolean;
  dashDir: Vec2 | null;
  evadeMelee: boolean;
}

const OPEN_SOUTH_MAPS = new Set(['kitchen', 'bedroom', 'snow-backyard', 'treehouse']);
const CFG_FORMATION = false;
const CFG_AVOID_FURNITURE = true;
const CFG_DODGE = true;
const CFG_REVIVE = false;
const CFG_FOOD = true;
const CFG_SPRING_PICKUP = true;
const CFG_BOXES = true;

function unit(x: number, y: number): Vec2 | null {
  const l = Math.hypot(x, y);
  if (l < 1e-6) return null;
  return { x: x / l, y: y / l };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function nearestEnemyTo(pos: Vec2, enemies: readonly ObservedCat[]): { e: ObservedCat | null; d: number } {
  let best: ObservedCat | null = null;
  let bd = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = dist(pos, e.pos);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return { e: best, d: bd };
}

function meleeSpec(cat: ObservedCat, config: TeamObservation['config']) {
  const rampage = cat.skillActive === 'scratcher-rampage';
  const held = cat.holdingKitchenItem?.kind;
  const pan = held === 'pan';
  const pillow = held === 'pillow';
  const range = rampage
    ? Math.max(config.meleeRange, 145)
    : config.meleeRange + (pan ? 12 : pillow ? PILLOW_REACH_BONUS : 0);
  const arcDeg = rampage ? Math.max(config.meleeAngle, 160) : config.meleeAngle + (pillow ? 26 : 0);
  return { range, arc: (arcDeg * Math.PI) / 180, pan, pillow };
}

/** Team focus target: prioritise low HP, reviving enemies and punish planted casters. */
function chooseFocus(
  targetable: readonly ObservedCat[],
  allies: readonly ObservedCat[],
  prevFocusId: number | null
): ObservedCat | null {
  if (targetable.length === 0) return null;
  let cx = 0;
  let cy = 0;
  for (const a of allies) {
    cx += a.pos.x;
    cy += a.pos.y;
  }
  cx /= Math.max(1, allies.length);
  cy /= Math.max(1, allies.length);
  let best: ObservedCat | null = null;
  let bestScore = Infinity;
  for (const e of targetable) {
    if (!e.alive) continue;
    const hpFrac = e.hp / e.maxHp;
    let s = hpFrac * 56;
    const dc = Math.hypot(e.pos.x - cx, e.pos.y - cy);
    s += Math.min(42, dc * 0.036);
    let engagedByAlly = false;
    let threateningAlly = false;
    for (const a of allies) {
      if (a.laserHookedBy !== null) continue;
      const da = dist(a.pos, e.pos);
      if (da <= 126) engagedByAlly = true;
      if ((e.meleePhase === 'windup' || e.meleePhase === 'active') && da <= 150) {
        const ang = Math.atan2(a.pos.y - e.pos.y, a.pos.x - e.pos.x);
        if (Math.abs(angleDiff(e.facingAngle, ang)) < 1.25) threateningAlly = true;
      }
    }
    if (threateningAlly) s -= 36;
    else if (engagedByAlly) s -= 22;
    if (e.hp <= 42) s -= 22;
    else if (hpFrac < 0.34) s -= 10;
    if (e.reviveTargetId !== null) s -= 44;
    if (
      e.skillActive === 'hairball-storm' ||
      e.skillActive === 'laser-pointer' ||
      e.skillActive === 'bunny-kick' ||
      e.skillActive === 'zoomies-yowl' ||
      e.skillActive === 'space-heater'
    ) {
      s -= 16;
    }
    if (e.shieldTimer > 0) s += 14;
    if (e.z > 70) s += 46;
    else if (e.z > 18 && e.hp > 36) s += 14;
    if (e.skillActive === 'scratcher-rampage') s += 6;
    if (e.breed === 'hana' && e.skillMeter >= 99) s -= 6;
    if (e.bunnyKickPhase === 'whiff' || e.bunnyKickPhase === 'recover') s -= 10;
    // Penalise chasing enemies that are sprinting away from our squad (unless they are nearly dead).
    const tx = cx - e.pos.x;
    const ty = cy - e.pos.y;
    const td = Math.hypot(tx, ty) || 1;
    const radial = (e.vel.x * tx + e.vel.y * ty) / td;
    if (!engagedByAlly && radial < -70 && e.hp > 36) s += 20;
    if (prevFocusId !== null && e.id === prevFocusId) s -= 12;
    if (s < bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return best;
}

function isFleeingFromTeam(e: ObservedCat, allies: readonly ObservedCat[]): boolean {
  let cx = 0;
  let cy = 0;
  for (const a of allies) {
    cx += a.pos.x;
    cy += a.pos.y;
  }
  cx /= Math.max(1, allies.length);
  cy /= Math.max(1, allies.length);
  const tx = cx - e.pos.x;
  const ty = cy - e.pos.y;
  const td = Math.hypot(tx, ty) || 1;
  return (e.vel.x * tx + e.vel.y * ty) / td < -55;
}

export function buildAvoidPoints(
  obs: TeamObservation,
  cat: ObservedCat,
  avoidDowned = true
): { pos: Vec2; radius: number }[] {
  const pts: { pos: Vec2; radius: number }[] = [];
  for (const b of obs.bombs) pts.push({ pos: b.pos, radius: 82 + cat.radius + 30 });
  for (const p of obs.peePuddles) {
    if (Math.abs(p.z - (cat.groundZ ?? 0)) <= 20) pts.push({ pos: p.pos, radius: p.radius + 34 });
  }
  if (avoidDowned) {
    for (const a of obs.myCats) {
      if (!a.alive && Math.abs(a.z - cat.z) <= 30) pts.push({ pos: a.pos, radius: 64 });
    }
  }
  return pts;
}

export function computeDodge(
  obs: TeamObservation,
  cat: ObservedCat,
  enemies: readonly ObservedCat[],
  myIds: ReadonlySet<number>
): DodgeResult {
  let ax = 0;
  let ay = 0;
  let urgent = false;
  let evadeMelee = false;
  let dashDir: Vec2 | null = null;
  const addRepel = (fx: number, fy: number, weight: number, radius: number) => {
    const dx = cat.pos.x - fx;
    const dy = cat.pos.y - fy;
    const d = Math.hypot(dx, dy);
    if (d < 1e-3) {
      const a = obs.tick * 0.7 + cat.id;
      ax += Math.cos(a) * weight;
      ay += Math.sin(a) * weight;
      return;
    }
    const f = weight * clamp01(1 - d / radius);
    ax += (dx / d) * f;
    ay += (dy / d) * f;
  };

  // Bombs
  for (const b of obs.bombs) {
    const d = dist(cat.pos, b.pos);
    const r = 82 + cat.radius + 28;
    if (d < r) {
      addRepel(b.pos.x, b.pos.y, 2.4, r);
      if (d < 108) urgent = true;
    }
  }
  // Pee puddles
  for (const p of obs.peePuddles) {
    if (Math.abs(p.z - (cat.groundZ ?? 0)) > 20) continue;
    const d = dist(cat.pos, p.pos);
    const r = p.radius + 30;
    if (d < r) addRepel(p.pos.x, p.pos.y, 1.3, r);
  }
  // Incoming hairballs
  for (const h of obs.hairballs) {
    if (h.landed) continue;
    const timeLeft = h.fallDuration - h.timer;
    if (timeLeft < 0 || timeLeft > 0.9) continue;
    if (Math.abs(h.landZ - cat.z) > 60) continue;
    const d = dist(cat.pos, h.pos);
    const r = h.radius + cat.radius + 14;
    if (d < r) addRepel(h.pos.x, h.pos.y, timeLeft < 0.38 ? 3.2 : 1.7, r);
  }
  // Incoming enemy projectiles
  for (const dart of obs.darts) {
    if (!dart.alive || dart.grounded || myIds.has(dart.ownerId)) continue;
    const vx = dart.vel.x;
    const vy = dart.vel.y;
    const v2 = vx * vx + vy * vy;
    if (v2 < 100) continue;
    const rx = cat.pos.x - dart.pos.x;
    const ry = cat.pos.y - dart.pos.y;
    const t = -(rx * vx + ry * vy) / v2;
    if (t < -0.02 || t > 0.38) continue;
    const cx = rx + vx * t;
    const cy = ry + vy * t;
    const miss = Math.hypot(cx, cy);
    const hitR = cat.radius + dart.radius + 14 + (dart.megaShot ? 26 : 0);
    if (miss >= hitR) continue;
    const zGap = Math.abs(dart.z - (cat.z + 16));
    if (zGap > 46 && !dart.megaShot) continue;
    let px = -vy;
    let py = vx;
    const pl = Math.hypot(px, py) || 1;
    px /= pl;
    py /= pl;
    if (rx * px + ry * py < 0) {
      px = -px;
      py = -py;
    }
    const strength = (1 - clamp01(t / 0.38)) * (1 - miss / hitR) * (dart.megaShot ? 3.2 : 1.9);
    if (miss < 4) {
      ax += px * 2.4;
      ay += py * 2.4;
    } else {
      ax += px * strength + (cx / miss) * strength * 0.35;
      ay += py * strength + (cy / miss) * strength * 0.35;
    }
    if (t < 0.12 && (dart.megaShot || dart.powerShot || dart.waterJet || dart.snowball)) {
      const dd = unit(px, py);
      if (dd) dashDir = dd;
    }
  }
  // Enemy Hana laser dot avoidance
  for (const e of enemies) {
    if (!e.alive || e.skillActive !== 'laser-pointer') continue;
    if (cat.laserHookedBy !== null) continue;
    const dot = e.laserDot;
    if (!dot) continue;
    const d = dist(cat.pos, dot);
    const dangerR = 300 + cat.radius + 50;
    if (d < dangerR && d > 1) {
      const w = clamp01(1 - d / dangerR) * 2.2;
      ax += ((cat.pos.x - dot.x) / d) * w;
      ay += ((cat.pos.y - dot.y) / d) * w;
      if (d < 150) urgent = true;
    }
  }
  // Enemy skill telegraphs
  for (const e of enemies) {
    if (!e.alive) continue;
    if (e.skillActive === 'scratcher-rampage') {
      const tts = e.skillDuration - 1.35 + 0.42 - e.skillTimer;
      if (tts > -0.05 && tts < 1.0) {
        const d = dist(cat.pos, e.pos);
        const r = 170 + cat.radius + 52;
        if (d < r) {
          addRepel(e.pos.x, e.pos.y, tts < 0.55 ? 3.6 : 1.8, r);
          if (tts < 0.3) urgent = true;
        }
      }
    }
    if (e.skillActive === 'bunny-kick' && e.bunnyKickTarget === cat.id) {
      const d = dist(cat.pos, e.pos);
      if (d < 200) {
        const dx = cat.pos.x - e.pos.x;
        const dy = cat.pos.y - e.pos.y;
        const u = unit(-dy, dx) ?? { x: 1, y: 0 };
        const side = ((cat.id + obs.tick) & 1) === 0 ? 1 : -1;
        ax += u.x * side * 2.2;
        ay += u.y * side * 2.2;
        if (e.bunnyKickPhase === 'pounce') urgent = true;
      }
    }
    if (e.breed === 'maodie' && (e.skillActive === 'hissteria' || (e.skillMeter >= 99 && !e.skillActive))) {
      const d = dist(cat.pos, e.pos);
      if (d < 230 && d > 1) {
        const ang = Math.atan2(cat.pos.y - e.pos.y, cat.pos.x - e.pos.x);
        const diff = angleDiff(e.facingAngle, ang);
        if (Math.abs(diff) < (68 * Math.PI) / 180) {
          const side = diff >= 0 ? 1 : -1;
          ax += -Math.sin(e.facingAngle) * side * 1.7;
          ay += Math.cos(e.facingAngle) * side * 1.7;
          if (d < 175 && e.skillActive === 'hissteria' && e.skillTimer < 0.06) urgent = true;
        }
      }
    }
  }
  // Enemy melee windup / active swings facing us: step out of the arc so they whiff.
  for (const e of enemies) {
    if (!e.alive || e.hitstunTimer > 0.01) continue;
    if (e.meleePhase !== 'windup' && e.meleePhase !== 'active') continue;
    const d = dist(cat.pos, e.pos);
    const erange =
      (e.skillActive === 'scratcher-rampage' ? 145 : obs.config.meleeRange) + cat.radius + 28;
    if (d > erange) continue;
    const ang = Math.atan2(cat.pos.y - e.pos.y, cat.pos.x - e.pos.x);
    const diff = Math.abs(angleDiff(e.facingAngle, ang));
    const slack = Math.asin(Math.min(1, cat.radius / Math.max(1, d)));
    if (diff > ((obs.config.meleeAngle * Math.PI) / 360) + slack + 0.11) continue;
    if (e.skillActive === 'scratcher-rampage') continue;
    evadeMelee = true;
    const dx = (cat.pos.x - e.pos.x) / Math.max(1, d);
    const dy = (cat.pos.y - e.pos.y) / Math.max(1, d);
    // Back out radially; add a slight perpendicular slip when already very close.
    let px = dx;
    let py = dy;
    if (d < 72) {
      const side = ((cat.id + obs.tick) & 2) === 0 ? 1 : -1;
      px += -dy * side * 0.9;
      py += dx * side * 0.9;
      const u = unit(px, py);
      if (u) {
        px = u.x;
        py = u.y;
      }
    }
    ax += px * 3.2;
    ay += py * 3.2;
    urgent = true;
  }
  return { dir: unit(ax, ay), urgent, dashDir, evadeMelee };
}

/** Runoff / wall point used to drag laser-hooked enemies out of the arena or into a crash. */
function laserEscapeGoal(arena: TeamObservation['arena'], mapId: string, hookedPos: Vec2): Vec2 {
  const w = arena.width;
  const h = arena.height;
  const cands: Vec2[] = [];
  if (OPEN_SOUTH_MAPS.has(mapId)) {
    const xs = [hookedPos.x, hookedPos.x - 140, hookedPos.x + 140, 240, w / 2, w - 240];
    for (const x of xs) cands.push({ x: Math.max(80, Math.min(w - 80, x)), y: h - 6 });
  }
  const ys = [hookedPos.y, hookedPos.y - 140, hookedPos.y + 140, h * 0.35, h * 0.5, h * 0.65];
  const sideX = hookedPos.x < w / 2 ? 6 : w - 6;
  for (const y of ys) {
    if (Math.abs(y - hookedPos.y) < 600) cands.push({ x: sideX, y: Math.max(80, Math.min(h - 80, y)) });
  }
  let best: Vec2 | null = null;
  let bd = Infinity;
  for (const c of cands) {
    const d = Math.hypot(c.x - hookedPos.x, c.y - hookedPos.y);
    if (d >= bd) continue;
    if (!hasClearCombatLOS(arena, hookedPos, c)) continue;
    const solid = arena.obstacles.some(
      (o) => !o.jumpable && c.x > o.x - 2 && c.x < o.x + o.w + 2 && c.y > o.y - 2 && c.y < o.y + o.h + 2
    );
    if (solid) continue;
    best = c;
    bd = d;
  }
  if (best) return best;
  if (OPEN_SOUTH_MAPS.has(mapId)) return { x: Math.max(80, Math.min(w - 80, hookedPos.x)), y: h - 6 };
  return { x: sideX, y: Math.max(80, Math.min(h - 80, hookedPos.y)) };
}

function nearestWarmPoint(arena: TeamObservation['arena'], pos: Vec2, forward?: Vec2): Vec2 {
  const sb = arena.snowBackyard;
  if (!sb) return { ...pos };
  const w = arena.width;
  const cands: Vec2[] = [
    {
      x: Math.max(90, Math.min(w - 90, sb.grillHeatPos.x + (pos.x < sb.grillHeatPos.x ? -85 : 85))),
      y: sb.grillHeatPos.y + 12,
    },
    {
      x: Math.max(150, Math.min(w - 150, sb.deckDepth + 40)),
      y: Math.max(100, sb.deckDepth - 42),
    },
    {
      x: 28 + sb.sideDeckWidth * 0.5,
      y: Math.max(sb.deckDepth + 60, Math.min(sb.sideDeckBottom - 60, pos.y)),
    },
    {
      x: w - 28 - sb.sideDeckWidth * 0.5,
      y: Math.max(sb.deckDepth + 60, Math.min(sb.sideDeckBottom - 60, pos.y)),
    },
  ];
  let best = cands[0];
  let bd = Infinity;
  for (const c of cands) {
    if (!isOnSnowBackyardDeck(arena, c) && !isNearSnowGrill(arena, c)) continue;
    const d = Math.hypot(c.x - pos.x, c.y - pos.y) - (forward ? 0.45 * Math.hypot(c.x - forward.x, c.y - forward.y) : 0);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

export function followPathTo(
  state: BotState,
  obs: TeamObservation,
  cat: ObservedCat,
  goal: Vec2,
  stopDist: number,
  tick: number,
  avoidPoints: { pos: Vec2; radius: number }[],
  allowFurniture: boolean
): { dir: Vec2 | null; atGoal: boolean; distToGoal: number; remaining: number } {
  const arena = obs.arena;
  const dGoal = dist(cat.pos, goal);
  if (dGoal <= stopDist) return { dir: null, atGoal: true, distToGoal: dGoal, remaining: dGoal };
  const cache = state.pathCache.get(cat.id);
  let entry: PathEntry;
  const needNew =
    !cache ||
    tick - cache.tick > 6 ||
    cache.allowFurniture !== allowFurniture ||
    Math.hypot(cache.goalX - goal.x, cache.goalY - goal.y) > 42 ||
    cache.path.length === 0 ||
    cache.tick > tick;
  if (needNew) {
    const path = findArenaPath(arena, cat.pos, goal, { allowFurniture, avoidPoints });
    entry = { goalX: goal.x, goalY: goal.y, path, idx: 0, tick, allowFurniture };
    state.pathCache.set(cat.id, entry);
  } else {
    entry = cache;
  }
  while (entry.idx < entry.path.length - 1 && dist(cat.pos, entry.path[entry.idx]) < 24) entry.idx++;
  let waypoint: Vec2;
  if (entry.idx >= entry.path.length - 1) waypoint = goal;
  else waypoint = entry.path[entry.idx];
  const dir = dirTo(cat.pos, waypoint) ?? dirTo(cat.pos, goal);
  let remaining = dist(cat.pos, waypoint);
  if (entry.idx < entry.path.length - 1) {
    for (let i = entry.idx; i < entry.path.length - 1; i++) {
      remaining += dist(entry.path[i], entry.path[i + 1]);
    }
  }
  remaining += dist(waypoint, goal);
  return { dir, atGoal: false, distToGoal: dGoal, remaining };
}

export function pathLenTo(
  arena: TeamObservation['arena'],
  from: Vec2,
  to: Vec2,
  allowFurniture: boolean,
  avoidPoints: { pos: Vec2; radius: number }[]
): number {
  const d = dist(from, to);
  if (d < 12) return d;
  const path = findArenaPath(arena, from, to, { allowFurniture, avoidPoints });
  let len = 0;
  let prev = from;
  for (const p of path) {
    len += dist(prev, p);
    prev = p;
  }
  return len;
}

interface FoodGoal {
  pos: Vec2;
  eatDist: number;
  tear: boolean;
  kind: 'treat' | 'feeder' | 'can';
}

function findFoodGoal(obs: TeamObservation, cat: ObservedCat): FoodGoal | null {
  let best: FoodGoal | null = null;
  let bestScore = Infinity;
  const consider = (g: FoodGoal, priority: number) => {
    const d = dist(cat.pos, g.pos);
    if (d > 700) return;
    const score = d - priority * 150;
    if (score < bestScore) {
      bestScore = score;
      best = g;
    }
  };
  if (obs.feeder && obs.feeder.amount > 0.5) {
    consider({ pos: obs.feeder.bowlPos, eatDist: 64, tear: false, kind: 'feeder' }, 1);
  }
  for (const t of obs.treats) {
    if (t.amount <= 0.5) continue;
    const tip = { x: t.pos.x + Math.cos(t.angle) * 14, y: t.pos.y + Math.sin(t.angle) * 14 };
    if (t.opened && t.openAnimTimer <= 0.22) {
      consider({ pos: tip, eatDist: 58, tear: false, kind: 'treat' }, 1.15);
    } else if (!t.opened) {
      consider({ pos: tip, eatDist: 66, tear: true, kind: 'treat' }, 0.55);
    }
  }
  for (const k of obs.kitchenItems) {
    if (k.kind === 'can' && k.state === 'opened' && k.foodAmount > 0.08 && Math.abs(k.z - cat.groundZ) <= 20) {
      consider({ pos: k.pos, eatDist: 46, tear: false, kind: 'can' }, 1.6);
    }
  }
  return best;
}

function findSpringPickup(obs: TeamObservation, cat: ObservedCat): { pos: Vec2; megaShot?: boolean } | null {
  const totalCarry = cat.springs + cat.megaShotCharges;
  if (totalCarry >= 3 && cat.megaShotCharges >= 3) return null;
  let best: { pos: Vec2; megaShot?: boolean } | null = null;
  let bestScore = Infinity;
  for (const d of obs.darts) {
    if (!d.alive || !d.grounded || !d.collectible || d.pickupDelay > 0) continue;
    if (d.waterJet || d.snowball) continue;
    if (d.megaShot) {
      if (cat.megaShotCharges >= 3) continue;
    } else if (totalCarry >= 3) {
      continue;
    }
    if (Math.abs(d.z - (cat.groundZ ?? 0)) > 30) continue;
    const dd = dist(cat.pos, d.pos);
    if (dd > (d.megaShot ? 480 : 360) || dd < 10) continue;
    const score = dd - (d.megaShot ? 180 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = { pos: d.pos, megaShot: d.megaShot };
    }
  }
  return best;
}

function wantCastSkill(
  obs: TeamObservation,
  cat: ObservedCat,
  allEnemies: readonly ObservedCat[],
  myAlive: readonly ObservedCat[]
): boolean {
  if (cat.skillActive || cat.skillMeter < SKILL_METER_MAX - 0.05) return false;
  if (cat.jumpPhase !== 'grounded' && cat.jumpPhase !== 'land') return false;
  if (Math.abs(cat.z - cat.groundZ) > 6) return false;
  if (cat.meleePhase === 'recover' || cat.hitstunTimer > 0.02 || cat.isEating || cat.isHealing) return false;
  if (cat.reviveTargetId !== null || cat.bunnyGrabbedBy !== null) return false;
  if (cat.holdingKitchenItem && cat.holdingKitchenItem.kind !== 'pan' && cat.holdingKitchenItem.kind !== 'pillow') return false;
  const near = nearestEnemyTo(cat.pos, allEnemies);
  const nd = near.d;
  const hpFrac = cat.hp / cat.maxHp;
  switch (cat.breed) {
    case 'pico':
      return !!near.e && nd < 500 && (myAlive.length >= 2 || hpFrac < 0.8 || allEnemies.length >= 2);
    case 'maodie': {
      if (!near.e) return false;
      if (nd > 172 + near.e.radius) return false;
      if (Math.abs(cat.z - near.e.z) > 95) return false;
      if (!hasClearCombatLOS(obs.arena, cat.pos, near.e.pos)) return false;
      return true;
    }
    case 'coco': {
      if (!near.e) return false;
      if (Math.abs(cat.z - near.e.z) > 100) return false;
      if (!hasClearCombatLOS(obs.arena, cat.pos, near.e.pos)) return false;
      const closing =
        near.e.vel.x * (cat.pos.x - near.e.pos.x) + near.e.vel.y * (cat.pos.y - near.e.pos.y) > 20;
      if (nd <= 150 + near.e.radius) return true;
      if (nd <= 232 + near.e.radius && (closing || near.e.hitstunTimer > 0 || near.e.knockbackLockTimer > 0)) {
        return true;
      }
      return false;
    }
    case 'mocha':
      return !!near.e && nd < 430 && nd > 40;
    case 'didi': {
      if (!near.e) return false;
      let need = false;
      for (const a of myAlive) {
        if (a.hp < a.maxHp - 22 || a.energy < a.maxEnergy - 40) {
          need = true;
          break;
        }
      }
      if (!need && cat.hp < cat.maxHp - 20) need = true;
      return need && nd > 150;
    }
    case 'hana':
      return !!near.e && nd > 225 && nd < 820 && hpFrac > 0.3;
    case 'milky':
      return !!near.e && nd > 200 && nd < 760 && (hpFrac > 0.42 || nd > 320);
    case 'yolo':
      return !!near.e && nd < 430 && nd > 50 && hpFrac > 0.2;
    case 'momo':
      return !!near.e && nd < 450 && nd > 80 && hpFrac > 0.25;
    case 'maki':
      return !!near.e && nd < 450 && hpFrac > 0.2;
    default:
      return false;
  }
}

function pickReviver(
  obs: TeamObservation,
  myAlive: readonly ObservedCat[],
  downedAllies: readonly ObservedCat[],
  allEnemies: readonly ObservedCat[]
): number | null {
  if (downedAllies.length === 0 || myAlive.length === 0 || allEnemies.length === 0) return null;
  for (const c of myAlive) {
    if (c.reviveTargetId !== null) return c.id;
  }
  let best: ObservedCat | null = null;
  let bestScore = Infinity;
  for (const c of myAlive) {
    if (c.laserHookedBy !== null || c.bunnyGrabbedBy !== null) continue;
    if (c.skillActive === 'laser-pointer' || c.skillActive === 'hairball-storm' || c.skillActive === 'bunny-kick') continue;
    for (const down of downedAllies) {
      if (outsideArena(obs.arena, down.pos, 10)) continue;
      if (down.treehouse?.onSeesawSwing || down.tunnelState) continue;
      const d = dist(c.pos, down.pos);
      if (d > 1000) continue;
      const nearDown = nearestEnemyTo(down.pos, allEnemies);
      const nearCat = nearestEnemyTo(c.pos, allEnemies);
      if (allEnemies.length >= 2) {
        if (nearDown.d < 430 || nearCat.d < 300) continue;
      } else {
        if (nearDown.d < 120) continue;
        if (myAlive.length >= 2 && nearDown.d < 260) {
          const otherBusy = myAlive.some(
            (a) => a.id !== c.id && a.id !== down.id && nearestEnemyTo(a.pos, allEnemies).d < 340
          );
          if (!otherBusy) continue;
        }
      }
      let score = d + (c.hp / c.maxHp < 0.35 ? 400 : 0);
      if (c.breed === 'hana') score += 60;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
  }
  return best ? best.id : null;
}

function laserSteerFrame(
  obs: TeamObservation,
  cat: ObservedCat,
  allEnemies: readonly ObservedCat[],
  state: BotState,
  frame: Frame,
  simTime: number
): void {
  const dot = cat.laserDot;
  if (!dot) return;
  const t = cat.skillTimer;
  const dur = cat.skillDuration;
  if (t < 0.5 || t > dur - 0.35) return;
  const hooked = allEnemies.filter((e) => e.alive && e.laserHookedBy === cat.id);
  let goal: Vec2 | null = null;
  if (hooked.length > 0) {
    const h = hooked.reduce((a, b) => (dist(dot, a.pos) <= dist(dot, b.pos) ? a : b));
    goal = laserEscapeGoal(obs.arena, obs.mapId, h.pos);
  } else {
    const cands = allEnemies.filter((e) => e.alive && e.laserHookedBy === null);
    if (cands.length > 0) {
      const tgt = cands.reduce((a, b) => (dist(dot, a.pos) <= dist(dot, b.pos) ? a : b));
      goal = { x: tgt.pos.x + tgt.vel.x * 0.12, y: tgt.pos.y + tgt.vel.y * 0.12 };
    }
  }
  if (!goal) return;
  const dir = dirTo(dot, goal);
  if (dir) frame.directMoveVector = dir;
  const dGoal = dist(dot, goal);
  const last = state.flickAt.get(cat.id) ?? -10;
  if (dGoal > 34 && simTime - last > 0.5) {
    frame.meleePressed = true;
    state.flickAt.set(cat.id, simTime);
  }
}

export function finalizeFrame(cat: ObservedCat, frame: Frame): void {
  if (cat.reversedTimer > 0) {
    if (frame.aimVector) frame.aimVector = { x: -frame.aimVector.x, y: -frame.aimVector.y };
    if (frame.directMoveVector) frame.directMoveVector = { x: -frame.directMoveVector.x, y: -frame.directMoveVector.y };
  }
}

/** Per-cat control frames that replace the brawl logic this tick (keyed by cat id). */
export type Orders = Map<number, Frame>;

export interface BrawlCore {
  pickCat(draft: DraftState): DraftPickResult;
  reset(): void;
  decide(obs: TeamObservation, orders?: Orders): TeamControlOutput;
  readonly state: BotState;
}

export function createBrawlCore(): BrawlCore {
  const state: BotState = {
    charging: new Set<number>(),
    chargeTick: new Map<number, number>(),
    pathCache: new Map<number, PathEntry>(),
    castLockout: new Map<number, number>(),
    flickAt: new Map<number, number>(),
    focusId: null,
  };

  return {
    state,

    pickCat(draft: DraftState): DraftPickResult {
      return chooseBreed(draft);
    },

    reset() {
      state.charging.clear();
      state.chargeTick.clear();
      state.pathCache.clear();
      state.castLockout.clear();
      state.flickAt.clear();
      state.focusId = null;
    },

    decide(obs: TeamObservation, orders?: Orders): TeamControlOutput {
      const out: TeamControlOutput = {};
      const tick = obs.tick;
      const arena = obs.arena;
      const cfg = obs.config;
      const simTime = obs.simTime;
      const myAlive = obs.myCats.filter((c) => c.alive);
      const allEnemies = obs.enemyCats.filter((e) => e.alive);
      const downedAllies = obs.myCats.filter((c) => !c.alive);
      const myIds = new Set<number>(obs.myCats.map((c) => c.id));
      const ourHana = obs.myCats.find((c) => c.breed === 'hana');
      const ourHanaId = ourHana ? ourHana.id : -1;

      // Keep charging state in sync with reality.
      for (const id of Array.from(state.charging)) {
        const c = obs.myCats.find((x) => x.id === id);
        const startedAt = state.chargeTick.get(id) ?? tick;
        if (!c || !c.alive || c.skillActive || c.skillMeter < 99) {
          state.charging.delete(id);
          state.chargeTick.delete(id);
          if (c && c.alive && !c.skillActive && c.skillMeter < 99) {
            state.castLockout.set(id, simTime + 1.0);
          }
        } else if (tick - startedAt > 44) {
          // Cast never materialised (e.g. interrupted pending charge): retry shortly.
          state.charging.delete(id);
          state.chargeTick.delete(id);
          state.castLockout.set(id, simTime + 0.25);
        }
      }
      for (const id of Array.from(state.pathCache.keys())) {
        const c = obs.myCats.find((x) => x.id === id);
        if (!c || !c.alive) state.pathCache.delete(id);
      }

      const targetable = allEnemies.filter((e) => !(ourHanaId >= 0 && e.laserHookedBy === ourHanaId));
      const focus = chooseFocus(targetable, myAlive, state.focusId);
      state.focusId = focus ? focus.id : null;
      const preContact = !myAlive.some((a) => nearestEnemyTo(a.pos, allEnemies).d < 150);
      const boxClaims = new Map<number, (typeof obs.boxes)[number]>();
      if (CFG_BOXES && obs.boxes.length > 0) {
        const claimed = new Set<number>();
        const sortedBoxes = [...obs.boxes].sort((a, b) => {
          const az = a.z ?? 0;
          const bz = b.z ?? 0;
          return az - bz || a.id - b.id;
        });
        for (const box of sortedBoxes) {
          const bz = box.z ?? 0;
          if (bz > 30) continue;
          let bestCat: ObservedCat | null = null;
          let bestD = 210;
          for (const a of myAlive) {
            if (claimed.has(a.id)) continue;
            if (a.laserHookedBy !== null || a.bunnyGrabbedBy !== null) continue;
            if (a.holdingKitchenItem && a.holdingKitchenItem.kind !== 'pan' && a.holdingKitchenItem.kind !== 'pillow') continue;
            if (a.z > 14 || a.z < -1) continue;
            if (nearestEnemyTo(a.pos, allEnemies).d < 130) continue;
            const dd = dist(a.pos, box.pos);
            if (dd < bestD) {
              bestD = dd;
              bestCat = a;
            }
          }
          if (bestCat) {
            claimed.add(bestCat.id);
            boxClaims.set(bestCat.id, box);
          }
        }
      }
      const enemyLaserHana = allEnemies.find((e) => e.alive && e.skillActive === 'laser-pointer') ?? null;
      const reviverId = CFG_REVIVE ? pickReviver(obs, myAlive, downedAllies, allEnemies) : null;

      for (const cat of obs.myCats) {
        if (!cat.alive) {
          out[cat.id] = {};
          continue;
        }
        const frame: Frame = {};
        const hpFrac = cat.hp / cat.maxHp;
        const nearEnemy = nearestEnemyTo(cat.pos, allEnemies);

        const order = orders?.get(cat.id);
        if (order && !cat.skillActive && !state.charging.has(cat.id)) {
          finalizeFrame(cat, order);
          out[cat.id] = order;
          continue;
        }

        // ---- 1. Revive handling ----
        if (reviverId === cat.id && downedAllies.length > 0) {
          let down = downedAllies.find((d) => d.revivedById === cat.id) ?? null;
          if (!down) {
            let bd = Infinity;
            for (const d of downedAllies) {
              const dd = dist(cat.pos, d.pos);
              if (dd < bd) {
                bd = dd;
                down = d;
              }
            }
          }
          if (down) {
            if (cat.reviveTargetId !== null) {
              if (nearEnemy.d > 155 || !nearEnemy.e) {
                finalizeFrame(cat, frame);
                out[cat.id] = frame;
                continue;
              }
              // Enemy close: fall through to combat (moving/attacking cancels the revive).
            } else {
              const dDown = dist(cat.pos, down.pos);
              if (dDown <= 56 && nearEnemy.d > 110) {
                finalizeFrame(cat, frame);
                out[cat.id] = frame;
                continue;
              }
              if (!(nearEnemy.d < 115 && allEnemies.length > 1)) {
                const follow = followPathTo(
                  state,
                  obs,
                  cat,
                  down.pos,
                  46,
                  tick,
                  buildAvoidPoints(obs, cat, false),
                  CFG_AVOID_FURNITURE && (cat.z > 14 || down.z > 14)
                );
                if (follow.dir) {
                  frame.directMoveVector = follow.dir;
                  frame.aimVector = follow.dir;
                  if (
                    (!CFG_AVOID_FURNITURE || cat.z > 14 || down.z > 14) &&
                    cat.jumpCooldownTimer <= 0.02 &&
                    (cat.jumpPhase === 'grounded' || cat.jumpPhase === 'land') &&
                    shouldJumpAlongDirection(arena, cat.pos, cat.z, follow.dir)
                  ) {
                    frame.jumpPressed = true;
                  }
                }
                finalizeFrame(cat, frame);
                out[cat.id] = frame;
                continue;
              }
            }
          }
        }
        if (cat.reviveTargetId !== null) {
          if (reviverId === cat.id && (nearEnemy.d > 150 || !nearEnemy.e)) {
            finalizeFrame(cat, frame);
            out[cat.id] = frame;
            continue;
          }
          // Abort the accidental revive decisively by stepping away from the downed ally.
          const down = downedAllies.find((d) => d.id === cat.reviveTargetId) ?? downedAllies[0];
          const away = down ? dirTo(down.pos, cat.pos) : { x: 1, y: 0 };
          frame.directMoveVector = away ?? { x: 1, y: 0 };
          frame.aimVector = nearEnemy.e ? dirTo(cat.pos, nearEnemy.e.pos) ?? frame.directMoveVector : frame.directMoveVector;
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }

        // ---- 2. Active channel skills ----
        if (cat.skillActive === 'laser-pointer') {
          laserSteerFrame(obs, cat, allEnemies, state, frame, simTime);
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }
        if (cat.skillActive === 'hairball-storm') {
          if (nearEnemy.d < 140) frame.jumpPressed = true;
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }
        if (cat.skillActive === 'bunny-kick') {
          if (cat.bunnyKickPhase === 'kick' && hpFrac < 0.3) frame.jumpPressed = true;
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }

        // ---- 3. Continue eating / grooming ----
        if (cat.isEating) {
          const stillNeeds = cat.energy < cat.maxEnergy - 2 || (cat.eatingCan && cat.hp < cat.maxHp - 2);
          if (stillNeeds && nearEnemy.d > 165) {
            frame.meleeHeld = true;
            finalizeFrame(cat, frame);
            out[cat.id] = frame;
            continue;
          }
        }
        const isChargingNow = state.charging.has(cat.id);
        if (
          !cat.skillActive &&
          !isChargingNow &&
          cat.healPackRemaining > 2 &&
          hpFrac < 0.42 &&
          nearEnemy.d > 230 &&
          !cat.isHealing
        ) {
          frame.meleeHeld = true;
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }
        if (cat.isHealing) {
          if (nearEnemy.d > 200 && cat.hp < cat.maxHp - 1) {
            frame.meleeHeld = true;
            finalizeFrame(cat, frame);
            out[cat.id] = frame;
            continue;
          }
        }

        // ---- 4. Target selection ----
        let target: ObservedCat | null = focus;
        if (enemyLaserHana && cat.laserHookedBy === null) {
          if (dist(cat.pos, enemyLaserHana.pos) < 1000) target = enemyLaserHana;
        }
        const nearT = nearestEnemyTo(cat.pos, targetable);
        if (nearT.e && !(preContact && focus)) {
          if (!target) target = nearT.e;
          else if (nearT.e.id !== target.id) {
            const dT = dist(cat.pos, target.pos);
            const focusFleeing = isFleeingFromTeam(target, myAlive);
            if (
              (nearT.d < 230 && dT > 460) ||
              (focusFleeing && dT > 170 && target.hp > target.maxHp * 0.42) ||
              (nearT.d < 150 && dT > 300 && target.hp > target.maxHp * 0.42) ||
              (nearT.d < 800)
            ) {
              target = nearT.e;
            }
          }
        }
        const attacksAllowed = targetable.length > 0;
        if (!attacksAllowed) {
          target = enemyLaserHana ?? nearestEnemyTo(cat.pos, allEnemies).e;
        } else if (!target && nearT.e) {
          target = nearT.e;
        }
        const tgt = target;
        const tD = tgt ? dist(cat.pos, tgt.pos) : Infinity;
        const spec = meleeSpec(cat, cfg);

        // ---- 5. Objectives / movement ----
        let objective: 'none' | 'boundary' | 'warm' | 'food' | 'refill' | 'spring' | 'chase' | 'pack' | 'box' = 'none';
        let forcedDir: Vec2 | null = null;
        let forcedStop = false;

        // Snowy Backyard: craft snowballs while out of ammo on snow and enemies are at range.
        if (
          obs.mapId === 'snow-backyard' &&
          cat.snowBackyard &&
          !cat.skillActive &&
          !state.charging.has(cat.id) &&
          cat.springs === 0 &&
          cat.megaShotCharges <= 0 &&
          cat.z <= 6 &&
          cat.groundZ <= 6 &&
          (cat.jumpPhase === 'grounded' || cat.jumpPhase === 'land') &&
          cat.snowBackyard.onSnow &&
          attacksAllowed &&
          tgt &&
          cat.holdingKitchenItem === null &&
          (cat.snowBackyard.packProgress > 0
            ? cat.snowBackyard.coldExposure < 2.2 && nearEnemy.d > 85
            : cat.snowBackyard.coldExposure < 1.3 && nearEnemy.d > 135 && tD > 135 && tD < 680)
        ) {
          frame.dartPressed = true;
          frame.dartHeld = true;
          finalizeFrame(cat, frame);
          out[cat.id] = frame;
          continue;
        }

        if (outsideArena(arena, cat.pos, 0)) {
          forcedDir = dirTo(cat.pos, boundaryReturnPoint(arena, cat.pos));
          objective = 'boundary';
        }

        if (
          objective === 'none' &&
          obs.mapId === 'snow-backyard' &&
          cat.snowBackyard &&
          cat.z <= 6 &&
          cat.groundZ <= 6 &&
          !state.charging.has(cat.id)
        ) {
          const sb = cat.snowBackyard;
          const killWindow =
            attacksAllowed &&
            tgt !== null &&
            tD <= spec.range + tgt.radius + 75 &&
            (tgt.hp <= tgt.maxHp * 0.55 || tgt.hp <= 48 || (sb.chilled && tgt.snowBackyard?.chilled === true));
          const dangerLimit = hpFrac < 0.45 ? 1.2 : 2.3;
          if (!killWindow) {
            if (
              sb.onSnow &&
              sb.coldExposure > dangerLimit &&
              (nearEnemy.d > 270 || hpFrac < 0.32)
            ) {
              const warm = nearestWarmPoint(arena, cat.pos);
              const dir = dirTo(cat.pos, warm);
              if (dir && dist(cat.pos, warm) > 14) {
                forcedDir = dir;
                objective = 'warm';
              }
            } else if (
              !sb.onSnow &&
              sb.coldExposure > 0.5 &&
              nearEnemy.d > 420 &&
              (!tgt || tD > spec.range + tgt.radius + 70)
            ) {
              // Warm up on the dry deck before crossing the snowfield again.
              forcedStop = true;
              objective = 'warm';
            }
          }
        }

        const claimedBox = boxClaims.get(cat.id);
        if (
          claimedBox &&
          objective === 'none' &&
          cat.holdingKitchenItem === null &&
          !cat.skillActive &&
          !state.charging.has(cat.id) &&
          nearEnemy.d > 120 &&
          (!preContact ? dist(cat.pos, claimedBox.pos) < 115 : true)
        ) {
          const dBox = dist(cat.pos, claimedBox.pos);
          if (dBox <= 80) {
            const aimBox = dirTo(cat.pos, claimedBox.pos);
            if (aimBox) frame.aimVector = aimBox;
            if (
              cat.meleePhase === 'idle' &&
              cat.meleeCooldownTimer <= 0.02 &&
              cat.hitstunTimer <= 0.02 &&
              hasClearCombatLOS(arena, cat.pos, claimedBox.pos)
            ) {
              frame.meleePressed = true;
            }
            finalizeFrame(cat, frame);
            out[cat.id] = frame;
            continue;
          }
          const follow = followPathTo(
            state,
            obs,
            cat,
            claimedBox.pos,
            58,
            tick,
            buildAvoidPoints(obs, cat),
            CFG_AVOID_FURNITURE && cat.z > 14
          );
          if (follow.dir) {
            forcedDir = follow.dir;
            objective = 'box';
          }
        }

        if (
          CFG_FOOD &&
          objective === 'none' &&
          cat.z <= 12 &&
          nearEnemy.d > 250 &&
          !state.charging.has(cat.id) &&
          !cat.skillActive
        ) {
          const hasOpenCan = obs.kitchenItems.some(
            (k) =>
              k.kind === 'can' &&
              k.state === 'opened' &&
              k.foodAmount > 0.08 &&
              Math.abs(k.z - cat.groundZ) <= 20
          );
          const lowEnergy = cat.energy < 46;
          if (lowEnergy || (hpFrac < 0.5 && hasOpenCan)) {
            const food = findFoodGoal(obs, cat);
            if (food) {
              const dFood = dist(cat.pos, food.pos);
              if (dFood <= food.eatDist) {
                if (food.tear) {
                  const aim = dirTo(cat.pos, food.pos);
                  if (aim) frame.aimVector = aim;
                  if (cat.meleeCooldownTimer <= 0.02 && cat.meleePhase === 'idle' && dFood <= 96) {
                    frame.meleePressed = true;
                    frame.meleeHeld = true;
                  }
                } else {
                  frame.meleeHeld = true;
                }
                finalizeFrame(cat, frame);
                out[cat.id] = frame;
                continue;
              }
              if (dFood < 650) {
                const follow = followPathTo(
                  state,
                  obs,
                  cat,
                  food.pos,
                  Math.max(26, food.eatDist - 18),
                  tick,
                  buildAvoidPoints(obs, cat),
                  CFG_AVOID_FURNITURE && cat.z > 14
                );
                if (follow.dir) {
                  forcedDir = follow.dir;
                  objective = 'food';
                }
              }
            }
          }
        }

        if (
          CFG_SPRING_PICKUP &&
          objective === 'none' &&
          (cat.springs + cat.megaShotCharges < 3 || cat.megaShotCharges < 3) &&
          !cat.skillActive &&
          !state.charging.has(cat.id) &&
          nearEnemy.d > 115 &&
          tgt
        ) {
          const inMeleeNow = tD - tgt.radius <= spec.range + 10;
          if (!inMeleeNow || preContact) {
            const pick = findSpringPickup(obs, cat);
            if (pick) {
              const dp = dist(cat.pos, pick.pos);
              const nearPickEnemy = nearestEnemyTo(pick.pos, allEnemies).d;
              const onTheWay =
                dist(pick.pos, tgt.pos) < tD + (cat.springs === 0 ? 150 : 70);
              const want =
                onTheWay &&
                nearPickEnemy > 90 &&
                ((cat.springs === 0 && dp < 250 && nearEnemy.d > 150) ||
                  (cat.springs > 0 && dp < 140 && nearEnemy.d > 110));
              if (want) {
                const follow = followPathTo(
                  state,
                  obs,
                  cat,
                  pick.pos,
                  12,
                  tick,
                  buildAvoidPoints(obs, cat),
                  CFG_AVOID_FURNITURE && cat.z > 14
                );
                if (follow.dir) {
                  forcedDir = follow.dir;
                  objective = 'spring';
                }
              }
            }
          }
        }

        if (
          objective === 'none' &&
          obs.mapId === 'bathroom' &&
          arena.bath &&
          cat.springs === 0 &&
          cat.megaShotCharges <= 0 &&
          !cat.skillActive &&
          !state.charging.has(cat.id) &&
          nearEnemy.d > 160
        ) {
          let src: Vec2 | null = null;
          let sd = 500;
          for (const s of arena.bath.sources) {
            const dd = dist(cat.pos, s);
            if (dd < sd) {
              sd = dd;
              src = s;
            }
          }
          if (src) {
            if (inRefillRange(src, cat.pos)) {
              forcedStop = true;
              objective = 'refill';
            } else {
              const follow = followPathTo(state, obs, cat, src, 8, tick, [], false);
              if (follow.dir) {
                forcedDir = follow.dir;
                objective = 'refill';
              }
            }
          }
        }

        let chaseRemaining = Infinity;
        if (objective === 'none' && tgt) {
          const stopDist =
            Math.abs(cat.z - tgt.z) > 54 ? 40 : Math.max(46, spec.range + tgt.radius - 50);
          const follow = followPathTo(
            state,
            obs,
            cat,
            tgt.pos,
            stopDist,
            tick,
            buildAvoidPoints(obs, cat),
            CFG_AVOID_FURNITURE && (cat.z > 14 || tgt.z > 14)
          );
          chaseRemaining = follow.remaining;
          let dir = follow.dir;
          const inMeleeReach =
            attacksAllowed &&
            tD - tgt.radius <= spec.range - 6 &&
            Math.abs(cat.z - tgt.z) <= 54 &&
            hasClearCombatLOS(arena, cat.pos, tgt.pos);
          if (inMeleeReach) dir = null;
          forcedDir = dir;
          objective = 'chase';
        }

        // ---- 6. Dodge / final movement vector ----
        const dodge: DodgeResult = CFG_DODGE ? computeDodge(obs, cat, allEnemies, myIds) : { dir: null, urgent: false, dashDir: null, evadeMelee: false };
        let moveDir: Vec2 | null = forcedStop ? null : forcedDir;
        let dashDir: Vec2 | null = dodge.dashDir;
        if (objective === 'boundary') {
          // heading back in: ignore dodge and dash
          moveDir = forcedDir;
          dashDir = null;
        } else if (dodge.dir) {
          if (dodge.urgent || !moveDir) moveDir = dodge.dir;
          else moveDir = normalize(moveDir.x + dodge.dir.x * 0.8, moveDir.y + dodge.dir.y * 0.8) ?? moveDir;
        }
        if (objective === 'boundary') {
          moveDir = forcedDir;
        }

        // Pre-contact formation: hold faster cats so the whole squad enters the fight together.
        let speedScale = 1;
        let holdingForTeam = false;
        if (
          CFG_FORMATION &&
          preContact &&
          focus &&
          objective === 'chase' &&
          tgt &&
          tgt.id === focus.id &&
          attacksAllowed &&
          !dodge.urgent &&
          !outsideArena(arena, cat.pos, 0)
        ) {
          const avoidPts = buildAvoidPoints(obs, cat);
          let maxLen = chaseRemaining;
          for (const a of myAlive) {
            if (a.id === cat.id) continue;
            const len = pathLenTo(
              arena,
              a.pos,
              tgt.pos,
              CFG_AVOID_FURNITURE && (a.z > 14 || tgt.z > 14),
              avoidPts
            );
            if (len > maxLen) maxLen = len;
          }
          const gap = maxLen - chaseRemaining;
          if (maxLen > 140 && gap > 15) {
            speedScale = Math.max(0.3, Math.min(1, 1 - gap / 260));
          }
        }
        if (dodge.urgent) {
          speedScale = 1;
          holdingForTeam = false;
        }

        // ---- 7. Skill cast / channel ----
        const isCharging = state.charging.has(cat.id);
        let startedCast = false;
        if (isCharging) {
          frame.jumpHeld = true;
        } else if (
          !cat.skillActive &&
          !cat.isEating &&
          !cat.isHealing &&
          simTime >= (state.castLockout.get(cat.id) ?? 0) &&
          cat.hitstunTimer <= 0.02 &&
          cat.knockbackLockTimer <= 0.02
        ) {
          if (wantCastSkill(obs, cat, allEnemies, myAlive)) {
            frame.jumpPressed = true;
            frame.jumpHeld = true;
            state.charging.add(cat.id);
            state.chargeTick.set(cat.id, tick);
            startedCast = true;
          }
        }

        // ---- 8. Aim ----
        if (tgt && !frame.aimVector) {
          const lead = 0.05;
          const aimPt = { x: tgt.pos.x + tgt.vel.x * lead, y: tgt.pos.y + tgt.vel.y * lead };
          frame.aimVector = dirTo(cat.pos, aimPt) ?? moveDir ?? dirTo(cat.pos, tgt.pos) ?? undefined;
        } else if (!frame.aimVector && moveDir) {
          frame.aimVector = moveDir;
        }

        // ---- 9. Attacks ----
        const canAct =
          attacksAllowed &&
          tgt !== null &&
          !isCharging &&
          !startedCast &&
          cat.reviveTargetId === null &&
          cat.hitstunTimer <= 0.02;
        let didMelee = false;
        if (canAct && tgt) {
          const held = cat.holdingKitchenItem;
          const dz = Math.abs(cat.z - tgt.z);
          if (held && held.kind !== 'pan' && held.kind !== 'pillow') {
            if (
              cat.dartCooldownTimer <= 0.03 &&
              cat.meleePhase === 'idle' &&
              tD <= cfg.dartRange * getElevationRangeMult(cat.z) * 0.92 &&
              hasClearProjectileLOS(arena, cat.pos, tgt.pos, cat.z, tgt.z, 16)
            ) {
              frame.dartPressed = true;
            }
          } else {
            if (
              cat.meleePhase === 'idle' &&
              cat.meleeCooldownTimer <= 0.02 &&
              cat.hitstunTimer <= 0.02 &&
              dz <= 54 &&
              tgt.dashTimer <= 0.02 &&
              tgt.laserHookedBy === null
            ) {
              const ang = Math.atan2(tgt.pos.y - cat.pos.y, tgt.pos.x - cat.pos.x);
              const radialVel = tgt.vel.x * Math.cos(ang) + tgt.vel.y * Math.sin(ang);
              const myChaseSpeed = 260 * BREED_STATS[cat.breed].speedMult * 0.82;
              const reach =
                spec.range + tgt.radius - 4 - Math.max(0, radialVel - myChaseSpeed) * 0.1;
              const facing = frame.aimVector ? Math.atan2(frame.aimVector.y, frame.aimVector.x) : cat.facingAngle;
              const diff = Math.abs(angleDiff(facing, ang));
              if (
                tD <= reach &&
                diff <= spec.arc * 0.5 &&
                hasClearCombatLOS(arena, cat.pos, tgt.pos)
              ) {
                frame.meleePressed = true;
                didMelee = true;
              }
            }
            if (
              !didMelee &&
              held &&
              held.kind === 'pillow' &&
              cat.dartCooldownTimer <= 0.03 &&
              cat.meleePhase === 'idle' &&
              tD > spec.range + tgt.radius + 95 &&
              tD <= cfg.dartRange * PILLOW_RANGE_MULT * getElevationRangeMult(cat.z) * 0.92 &&
              hasClearProjectileLOS(arena, cat.pos, tgt.pos, cat.z, tgt.z, 16)
            ) {
              frame.dartPressed = true;
            }
            if (
              !didMelee &&
              !frame.dartPressed &&
              cat.dartCooldownTimer <= 0.03 &&
              (cat.springs > 0 || cat.megaShotCharges > 0) &&
              !(held && (held.kind === 'pan' || held.kind === 'pillow')) &&
              tD >= 18 &&
              tD <= cfg.dartRange * getElevationRangeMult(cat.z) * 0.93 &&
              hasClearProjectileLOS(arena, cat.pos, tgt.pos, cat.z, tgt.z, 16)
            ) {
              frame.dartPressed = true;
            }
          }
        }

        // ---- 10. Dash ----
        const canDashNow =
          !frame.dashPressed &&
          !frame.dartPressed &&
          !frame.meleePressed &&
          !isCharging &&
          !startedCast &&
          !cat.isEating &&
          !cat.isHealing &&
          cat.dashCooldownTimer <= 0.03 &&
          cat.dashTimer <= 0 &&
          cat.hitstunTimer <= 0.02 &&
          (cat.holdingKitchenItem === null ||
            cat.holdingKitchenItem.kind === 'pillow' ||
            cat.holdingKitchenItem.kind === 'pan') &&
          cat.skillActive !== 'roomba-ride' &&
          cat.skillActive !== 'scratcher-rampage' &&
          objective !== 'boundary';
        if (canDashNow) {
          const chasingTarget = objective === 'chase';
          if (dashDir && !outsideArena(arena, cat.pos, 0) && cat.energy / cat.maxEnergy >= 0.55) {
            moveDir = dashDir;
            frame.aimVector = dashDir;
            frame.directMoveVector = dashDir;
            frame.dashPressed = true;
          } else if (chasingTarget && attacksAllowed && tgt && moveDir) {
            const alliesOnTarget = myAlive.some(
              (a) => a.id !== cat.id && dist(a.pos, tgt.pos) < 235
            );
            const fleeX = (tgt.pos.x - cat.pos.x) / Math.max(1, tD);
            const fleeY = (tgt.pos.y - cat.pos.y) / Math.max(1, tD);
            const tgtFleeingFast = tgt.vel.x * fleeX + tgt.vel.y * fleeY > 110;
            const wantsGapClose =
              tgt.hp <= tgt.maxHp * 0.38 ||
              tgt.reviveTargetId !== null ||
              tgt.laserHookedBy !== null ||
              (simTime < 5.5 && alliesOnTarget) ||
              tgtFleeingFast ||
              tgt.hp <= 58;
            if (
              wantsGapClose &&
              !holdingForTeam &&
              speedScale >= 0.97 &&
              tD > 130 &&
              tD < 450 &&
              cat.energy / cat.maxEnergy >= (tgtFleeingFast ? 0.74 : 0.8) &&
              (alliesOnTarget || tgtFleeingFast || tgt.hp <= tgt.maxHp * 0.35 || tgt.reviveTargetId !== null)
            ) {
              const probe = { x: cat.pos.x + moveDir.x * 125, y: cat.pos.y + moveDir.y * 125 };
              if (!outsideArena(arena, probe, 16) && hasClearWalkLine(arena, cat.pos, probe, true)) {
                frame.aimVector = moveDir;
                frame.directMoveVector = moveDir;
                frame.dashPressed = true;
              }
            }
          }
        }

        // ---- 11. Movement + furniture jumps ----
        if (!frame.dashPressed) {
          if (holdingForTeam) {
            if (dodge.dir && !dodge.urgent) frame.directMoveVector = dodge.dir;
          } else if (moveDir) {
            frame.directMoveVector =
              speedScale < 0.999 ? { x: moveDir.x * speedScale, y: moveDir.y * speedScale } : moveDir;
          }
          const navUsesFurniture =
            !CFG_AVOID_FURNITURE ||
            cat.z > 14 ||
            (objective === 'chase' && tgt !== null && tgt.z > 14) ||
            (objective === 'food' && cat.z > 14);
          if (
            navUsesFurniture &&
            moveDir &&
            !holdingForTeam &&
            !frame.jumpPressed &&
            !isCharging &&
            !startedCast &&
            !cat.skillActive &&
            cat.holdingKitchenItem?.state !== 'windup' &&
            cat.jumpCooldownTimer <= 0.02 &&
            (cat.jumpPhase === 'grounded' || cat.jumpPhase === 'land') &&
            shouldJumpAlongDirection(arena, cat.pos, cat.z, moveDir)
          ) {
            frame.jumpPressed = true;
          }
        }

        if (isCharging && downedAllies.some((d) => dist(d.pos, cat.pos) < 96)) {
          // Keep auto-revive from hijacking an in-progress ultimate charge (spring is blocked while pending).
          frame.dartPressed = true;
        }
        finalizeFrame(cat, frame);
        out[cat.id] = frame;
      }
      return out;
    },
  };
}
