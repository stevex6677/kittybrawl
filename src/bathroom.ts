import type { ArenaMap, KitchenItem, PlayerState, Vec2 } from './types';
import { getJumpableSurfaceAt, segmentIntersectsRect } from './arena';

export const BATH = {
  capacity: 5,
  refillRate: 2,
  refillRadius: 78,
  emptyFlashTime: 0.42,
  damageScale: 0.35,
  impact: 100,
  power: {
    seconds: 0.6,
    cost: 2,
    damage: 1.8,
    range: 1.6,
    width: 1.8,
    wet: 2,
    impact: 1.8,
    assist: 2.5,
    maxTurn: 24 * Math.PI / 180,
    recoil: 125,
    recoilTime: 0.32,
    aiMinRange: 0.78,
  },
  recoilTime: 0.24,
  shotCooldownScale: 0.5,
  jetSpeedScale: 1.35,
  jetLift: 55,
  jetSettleDistance: 210,
  tapBuffer: 0.09,
  aimedMoveLock: 0.1,
  wetDuration: 4,
  wetDamage: [0, 0.005, 0.01, 0.02],
  charge: 6,
  respawn: 10,
  dryInterval: 0.5,
  windRange: 278,
  halfAngle: 0.52,
  windForce: 1450,
  dryerRecoil: 280,
  statusHeight: 120,
  windHeight: 54,
  nozzleHeight: 24,
  deadzone: 0.2,
  fluffTime: 0.65,
  tileSpeedScale: 1.15,
  // Fractions of top speed gained/lost per second. Full throttle from rest
  // takes 1 / (thrust - friction), braking takes 1 / (thrust + friction).
  tileThrust: 0.72,
  tileFriction: 0.16,
  knockDrag: 1.55,
  dashMomentum: 1.28,
  aiDryThreshold: 2,
  aiGrabRange: 65,
  aiStopLead: 0.36,
  aiPushRange: 175,
  aiSeekRange: 380,
};

/** Shared by the release check, the projected guide, and the tank animation. */
export function waterCharge(p: PlayerState) {
  if (!p.bath || p.springs < BATH.power.cost || p.springHoldTime <= 0) return 0;
  return Math.min(1, (p.springHoldTime + 1e-7) / BATH.power.seconds);
}

export function bathState() {
  return {
    wet: 0,
    killedBy: undefined as number | undefined,
    remaining: 0,
    source: -1,
    refill: 0,
    drying: 0,
    sliding: false,
    coasting: false,
    wind: false,
    fluff: 0,
    recoil: 0,
    powerReadyAt: null as number | null,
    queuedTap: null as number | null,
    seekingWater: false,
  };
}

export function slippery(arena: ArenaMap, p: PlayerState) {
  return (
    !!arena.bath &&
    p.z <= 1 &&
    p.groundZ === 0 &&
    !arena.bath.mats.some((m) => Math.abs(p.pos.x - m.x) <= m.w / 2 && Math.abs(p.pos.y - m.y) <= m.h / 2)
  );
}

/** Apply traction along the input, then friction against the resulting motion.
 * Only limit the combined speed, so steering never cancels sideways drift. */
export function slideOnTile(velocity: Vec2, dir: Vec2 | null, topSpeed: number, dt: number) {
  const impulse = topSpeed * BATH.tileThrust * dt;
  if (dir) {
    velocity.x += dir.x * impulse;
    velocity.y += dir.y * impulse;
  }
  const speed = Math.hypot(velocity.x, velocity.y);
  if (!speed) return;
  const next = Math.min(topSpeed, Math.max(0, speed - topSpeed * BATH.tileFriction * dt));
  velocity.x *= next / speed;
  velocity.y *= next / speed;
}

export function inRefillRange(source: Vec2, pos: Vec2) {
  return Math.hypot(source.x - pos.x, source.y - pos.y) <= BATH.refillRadius;
}

export function dropDryer(arena: ArenaMap, p: PlayerState, item: KitchenItem) {
  item.state = 'ready';
  item.owner = null;
  item.age = 0;
  item.blow = undefined;
  item.pos = { ...p.pos };
  item.z = getJumpableSurfaceAt(arena, p.pos, 0);
  p.kitchenItem = null;
}

export function windBlocked(arena: ArenaMap, from: PlayerState, to: Vec2, z: number) {
  return arena.obstacles.some(
    (o) =>
      (!o.jumpable || o.surfaceHeight! > Math.min(from.z, z) + BATH.nozzleHeight) &&
      segmentIntersectsRect(from.pos, to, o)
  );
}

export interface BathCallbacks {
  onRefill?: (p: PlayerState) => void;
  onFluff?: (p: PlayerState) => void;
  onDryerDepleted?: (p: PlayerState) => void;
}

// Resolve after all inputs so every target gets the same wind exposure regardless of slot order.
export function updateBath(
  arena: ArenaMap,
  players: PlayerState[],
  dt: number,
  planted: (p: PlayerState) => boolean,
  damage: (p: PlayerState, owner: PlayerState, amount: number) => void,
  cb?: BathCallbacks
) {
  const exposure = new Map<PlayerState, number>();
  for (const p of players) {
    const d = p.kitchenItem;
    if (p.hp <= 0 || d?.kind !== 'dryer' || !d.blow) continue;
    const t = Math.min(dt, d.charge!);
    const fx = Math.cos(p.facingAngle),
      fy = Math.sin(p.facingAngle);
    // React to the air leaving the dryer once, even if the stream misses or hits several cats.
    if (d.blow === 'out' && p.jumpPhase === 'grounded' && slippery(arena, p)) {
      p.knockbackVel.x -= fx * BATH.dryerRecoil * t;
      p.knockbackVel.y -= fy * BATH.dryerRecoil * t;
    }
    for (const q of players) {
      if (q.hp <= 0) continue;
      if (p === q) {
        if (d.blow !== 'self') continue;
      } else {
        if (d.blow !== 'out' || Math.abs(q.z - p.z) > BATH.windHeight) continue;
        const x = q.pos.x - p.pos.x,
          y = q.pos.y - p.pos.y;
        const r = Math.hypot(x, y);
        if (
          !r ||
          r > BATH.windRange ||
          x * fx + y * fy < r * Math.cos(BATH.halfAngle) ||
          windBlocked(arena, p, q.pos, q.z)
        )
          continue;
        if ((p.team === null || p.team !== q.team) && !planted(q)) {
          q.knockbackVel.x += (x / r) * BATH.windForce * t;
          q.knockbackVel.y += (y / r) * BATH.windForce * t;
        }
      }
      exposure.set(q, Math.max(t, exposure.get(q) ?? 0));
    }
    d.charge! -= t;
    if (d.charge! < 1e-7) {
      d.state = 'broken';
      d.owner = null;
      d.blow = undefined;
      d.age = 0;
      p.kitchenItem = null;
      cb?.onDryerDepleted?.(p);
    }
  }
  for (const p of players) {
    if (p.hp <= 0) continue;
    const b = p.bath!;
    b.wind = exposure.has(p);
    b.fluff = Math.max(0, b.fluff - dt);
    b.recoil = Math.max(0, b.recoil - dt);
    if (
      p.springs < BATH.capacity &&
      arena.bath!.sources.some((s) => inRefillRange(s, p.pos))
    ) {
      b.refill += dt * BATH.refillRate;
      if (b.refill >= 1 - 1e-7) {
        p.springs++;
        b.refill = Math.max(0, b.refill - 1);
        p.emptySpringFlashTimer = 0;
        cb?.onRefill?.(p);
      }
    } else b.refill = 0;
    if (!b.wet) continue;
    damage(p, players[b.source], p.maxHp * BATH.wetDamage[b.wet] * Math.min(dt, b.remaining));
    b.remaining -= dt;
    b.drying = b.wind ? b.drying + exposure.get(p)! : 0;
    if (b.drying >= BATH.dryInterval - 1e-7) {
      b.drying = 0;
      b.wet--;
      if (!b.wet) {
        b.fluff = BATH.fluffTime;
        cb?.onFluff?.(p);
      }
    }
    if (!b.wet || b.remaining <= 1e-7) {
      b.remaining = b.wet = b.drying = 0;
      b.source = -1;
    }
  }
}
