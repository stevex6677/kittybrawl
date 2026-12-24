import type { ArenaMap, PlayerState, Vec2 } from '../types';

export const BATH = {
  capacity: 5,
  refillRate: 2,
  refillRadius: 78,
  emptyFlashTime: 0.42,
  damageScale: 0.35,
  impact: 100,
  power: {
    seconds: 0.45,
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
  jetSpeedScale: 1.125,
  jetLift: 55,
  jetSettleDistance: 210,
  tapBuffer: 0.09,
  aimedMoveLock: 0.1,
  /** Each drop of wetness lasts this long before drying off on its own (3 drops ≈ 15 s). */
  wetLayerTime: 5,
  /** Max-HP fraction lost per second at 0..3 drops. */
  wetDamage: [0, 0.003, 0.006, 0.012],
  /** Move & dash speed multiplier at 0..3 drops (3 drops = -25% speed). */
  wetSpeedScale: [1, 0.92, 0.84, 0.75],
  /** Melee damage multiplier at 0..3 drops (3 drops = -30% melee damage). */
  wetMeleeScale: [1, 0.9, 0.8, 0.7],
  /** Knockback multiplier when hit by a water jet while standing on slippery wet tile (0..3 drops). */
  wetKnockbackScale: [1, 1.15, 1.4, 1.8],
  /** Forward slip impulse (px/s) when a soaked cat whiffs a combat melee swing on slippery wet tile (0..3 drops). */
  wetWhiffSlide: [0, 0, 180, 280],
  /** A fixed dryer removes one drop per interval while the cat stands in its warm circle. */
  dryInterval: 0.5,
  /** Warm-air circle around each fixed dryer stand (measured to the cat's centre). */
  dryerRadius: 80,
  /** Cats perched higher than this (e.g. on the tub or a counter) are out of the warm air. */
  dryerMaxZ: 40,
  /** Square footprint of a dryer stand's solid pole base. */
  dryerStandSize: 34,
  statusHeight: 120,
  fluffTime: 0.65,
  tileSpeedScale: 1.15,
  // Fractions of top speed gained/lost per second. Full throttle from rest
  // takes 1 / (thrust - friction), braking takes 1 / (thrust + friction).
  tileThrust: 0.72,
  tileFriction: 0.16,
  knockDrag: 1.55,
  dashMomentum: 1.28,
  /** Seconds into a match when bathroom floor tiles begin drying out (linearly 30s -> 90s). */
  dryStartSec: 30,
  /** Seconds into a match when bathroom floor tiles are 100% dry (identical traction to normal floor). */
  dryFullSec: 90,
  /** Seconds into a match when fixed hair dryer warm zones begin shrinking (linearly 45s -> 90s). */
  dryerShrinkStartSec: 45,
  /** Seconds into a match when fixed hair dryer warm zones shrink completely to 0. */
  dryerShrinkEndSec: 90,
  aiDryThreshold: 2,
  /** With one shot left, the AI goes to refill unless an enemy is closer than this. */
  aiLastShotRange: 278,
  aiStopLead: 0.36,
  aiSeekRange: 420,
};

/** Shared by the release check, the projected guide, and the tank animation. */
export function waterCharge(p: PlayerState) {
  if (!p.bath || (p.springs < BATH.power.cost && p.megaShotCharges <= 0) || p.springHoldTime <= 0) return 0;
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
    /** True while standing in a fixed dryer's warm circle. */
    nearDryer: false,
    fluff: 0,
    recoil: 0,
    powerReadyAt: null as number | null,
    queuedTap: null as number | null,
    seekingWater: false,
  };
}

/** 1..0 bathroom tile slipperiness: 1 for t <= 30s, linearly decays to 0 (fully dry) at t >= 90s. */
export function bathTileSlipperiness(simTime = 0): number {
  const span = Math.max(1, BATH.dryFullSec - BATH.dryStartSec);
  return Math.max(0, Math.min(1, 1 - (simTime - BATH.dryStartSec) / span));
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
 * Only limit the combined speed, so steering never cancels sideways drift.
 * As `slip` decays from 1 (wet tile) toward 0 (dry floor), dry grip smoothly takes over. */
export function slideOnTile(velocity: Vec2, dir: Vec2 | null, topSpeed: number, dt: number, slip = 1) {
  if (slip <= 0.001) {
    velocity.x = dir ? dir.x * topSpeed : 0;
    velocity.y = dir ? dir.y * topSpeed : 0;
    return;
  }
  const impulse = topSpeed * BATH.tileThrust * dt;
  if (dir) {
    velocity.x += dir.x * impulse;
    velocity.y += dir.y * impulse;
  }
  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed > 0) {
    const next = Math.min(topSpeed, Math.max(0, speed - topSpeed * BATH.tileFriction * dt));
    velocity.x *= next / speed;
    velocity.y *= next / speed;
  }
  if (slip < 0.999) {
    const targetVx = dir ? dir.x * topSpeed : 0;
    const targetVy = dir ? dir.y * topSpeed : 0;
    const gripRate = ((1 - slip) / Math.max(0.04, slip)) * 4.5;
    const alpha = 1 - Math.exp(-gripRate * dt);
    velocity.x += (targetVx - velocity.x) * alpha;
    velocity.y += (targetVy - velocity.y) * alpha;
    if (!dir && Math.hypot(velocity.x, velocity.y) < 1) {
      velocity.x = 0;
      velocity.y = 0;
    }
  }
}

export function inRefillRange(source: Vec2, pos: Vec2) {
  return Math.hypot(source.x - pos.x, source.y - pos.y) <= BATH.refillRadius;
}

/** Effective hair-dryer warm-air circle radius: full `BATH.dryerRadius` for t <= 45s, shrinks linearly to 0 at t >= 90s. */
export function effectiveBathDryerRadius(simTime = 0): number {
  const span = Math.max(1, BATH.dryerShrinkEndSec - BATH.dryerShrinkStartSec);
  const u = Math.max(0, Math.min(1, (simTime - BATH.dryerShrinkStartSec) / span));
  return Math.max(0, BATH.dryerRadius * (1 - u));
}

/** True if `pos` (at height `z`) is inside the warm-air circle of a fixed dryer stand (shrinks 45s -> 90s). */
export function inDryerRange(arena: ArenaMap, pos: Vec2, z: number, simTime = 0) {
  const r = effectiveBathDryerRadius(simTime);
  if (r <= 0.5) return false;
  return (
    z <= BATH.dryerMaxZ &&
    !!arena.bath?.dryers.some((d) => Math.hypot(d.x - pos.x, d.y - pos.y) <= r)
  );
}

export interface BathCallbacks {
  onRefill?: (p: PlayerState) => void;
  /** A fixed dryer blew off the cat's last drop. */
  onFluff?: (p: PlayerState) => void;
}

/** Adds `layers` drops of wetness from `source` and restarts the current drop's timer. */
export function soakBath(p: PlayerState, layers: number, sourceId: number) {
  const b = p.bath!;
  b.wet = Math.min(BATH.wetDamage.length - 1, b.wet + layers);
  b.remaining = BATH.wetLayerTime;
  b.source = sourceId;
}

/**
 * Water refills, wet damage over time, drops drying off one at a time, and fixed dryers.
 * Each drop lasts `wetLayerTime`; standing at a dryer removes one drop per `dryInterval`.
 */
export function updateBath(
  arena: ArenaMap,
  players: PlayerState[],
  dt: number,
  damage: (p: PlayerState, owner: PlayerState, amount: number) => void,
  cb?: BathCallbacks,
  simTime = 0
) {
  for (const p of players) {
    if (p.hp <= 0) continue;
    const b = p.bath!;
    b.nearDryer = inDryerRange(arena, p.pos, p.z, simTime);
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
    if (!b.wet) {
      b.drying = 0;
      continue;
    }
    if (b.source >= 0) damage(p, players[b.source], p.maxHp * BATH.wetDamage[b.wet] * dt);
    b.remaining -= dt;
    if (b.remaining <= 1e-7) {
      b.wet--;
      b.remaining = b.wet ? BATH.wetLayerTime : 0;
    }
    b.drying = b.nearDryer && b.wet ? b.drying + dt : 0;
    if (b.drying >= BATH.dryInterval - 1e-7) {
      b.drying = 0;
      b.wet--;
      if (!b.wet) cb?.onFluff?.(p);
    }
    if (!b.wet) {
      b.remaining = b.drying = 0;
      b.source = -1;
      b.fluff = BATH.fluffTime;
    }
  }
}
