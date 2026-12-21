import { BATH } from '../bathroom';
import type { ArenaMap, PlayerState, RectObstacle, Vec2 } from '../types';

export interface SprinklerConfig {
  pos: Vec2;
  range: number;
  /** Optional 0..1 phase offset so multiple sprinklers stagger organically. */
  phaseOffset?: number;
}

export interface BackyardArenaConfig {
  /** World-Y depth of the elevated north timber deck (dry sanctuary). */
  deckDepth: number;
  /** Center of the BBQ grill's warm drying aura. */
  grillDryPos: Vec2;
  sprinklers: SprinklerConfig[];
}

export interface SprinklerArm {
  angle: number;
  length: number;
  blocked: boolean;
  hitPoint: Vec2;
}

export interface SprinklerEntity {
  id: number;
  pos: Vec2;
  range: number;
  phase: 'idle' | 'warning' | 'active';
  timer: number;
  duration: number;
  angle: number;
  dir: 1 | -1;
  /** Smooth impulse-sprinkler tick phase for lively rotational cadence & animation. */
  pulsePhase: number;
  hitCooldown: number;
  hitFlashTimer: number;
  hitTiltX: number;
  hitTiltY: number;
  lastTriggeredBy: number;
  arms: [SprinklerArm, SprinklerArm];
}

export interface BackyardWetState {
  wet: number;
  remaining: number;
  drying: number;
  nearGrill: boolean;
  fluff: number;
  source: number;
  killedBy?: number;
}

export const BACKYARD = {
  /** Getting caught in the lawn sprinkler immediately drenches a cat to max wetness (3). */
  wetLevel: 3,
  /** Longer duration than bathroom's 4s so soaking truly pressures cats toward the BBQ grill. */
  wetDuration: 7.5,
  /** Warm drying aura radius around the BBQ grill. */
  dryRadius: 158,
  /** Max-HP fraction lost per second at 0..3 wetness (independent of the bathroom's tuning). */
  wetDamage: [0, 0.005, 0.01, 0.02] as readonly number[],
  /** Drying cadence at the grill: 0.5s per wetness level -> 1.5s full dry + fluff. */
  dryInterval: 0.5,
  fluffTime: BATH.fluffTime,
  sprinkler: {
    turretRadius: 20,
    /** Low hub collision height so cats leaping over the central turret don't snag. */
    turretHeight: 24,
    springHitPad: 12,
    meleeHitPad: 14,
    beamHalfWidth: 15,
    idleMin: 5.5,
    idleMax: 8.5,
    warnDuration: 1.55,
    activeDuration: 6.2,
    spinSpeed: 1.12,
    reverseCooldown: 0.85,
    hitAnimDuration: 0.45,
    reverseExtendTime: 1.4,
  },
  aiDryThreshold: 2,
};

export function backyardWetState(): BackyardWetState {
  return {
    wet: 0,
    remaining: 0,
    drying: 0,
    nearGrill: false,
    fluff: 0,
    source: -1,
    killedBy: undefined,
  };
}

export function isNearBbqGrill(arena: ArenaMap, pos: Vec2): boolean {
  const by = arena.backyard;
  if (!by) return false;
  return Math.hypot(pos.x - by.grillDryPos.x, pos.y - by.grillDryPos.y) <= BACKYARD.dryRadius;
}

/** Ray-vs-AABB distance for a ray starting at `o` with unit direction `(dx, dy)`. */
function rayRectDist(o: Vec2, dx: number, dy: number, r: RectObstacle): number | null {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) < 1e-8) {
    if (o.x < r.x || o.x > r.x + r.w) return null;
  } else {
    const tx1 = (r.x - o.x) / dx;
    const tx2 = (r.x + r.w - o.x) / dx;
    tmin = Math.max(tmin, Math.min(tx1, tx2));
    tmax = Math.min(tmax, Math.max(tx1, tx2));
  }

  if (Math.abs(dy) < 1e-8) {
    if (o.y < r.y || o.y > r.y + r.h) return null;
  } else {
    const ty1 = (r.y - o.y) / dy;
    const ty2 = (r.y + r.h - o.y) / dy;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));
  }

  if (tmax < 0 || tmin > tmax) return null;
  return tmin >= 0 ? tmin : 0;
}

/** Ray-vs-ellipse distance for a ray starting at `o` with unit direction `(dx, dy)`. */
function rayEllipseDist(o: Vec2, dx: number, dy: number, r: RectObstacle): number | null {
  const rx = r.w * 0.5;
  const ry = r.h * 0.5;
  if (rx <= 0 || ry <= 0) return null;
  const ox = (o.x - (r.x + rx)) / rx;
  const oy = (o.y - (r.y + ry)) / ry;
  const vx = dx / rx;
  const vy = dy / ry;
  const a = vx * vx + vy * vy;
  const b = 2 * (ox * vx + oy * vy);
  const c = ox * ox + oy * oy - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0 || a < 1e-10) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  if (t2 < 0) return null;
  return t1 >= 0 ? t1 : 0;
}

/**
 * Casts a single sprinkler water jet from `origin` along `angle` up to `maxRange`,
 * stopping cleanly at the first non-jumpable obstacle (hard cover / perimeter fence).
 */
export function computeSprinklerArm(
  arena: ArenaMap,
  origin: Vec2,
  angle: number,
  maxRange: number
): SprinklerArm {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = maxRange;
  let blocked = false;

  for (const obs of arena.obstacles) {
    if (obs.jumpable) continue;
    const t = obs.shape === 'ellipse'
      ? rayEllipseDist(origin, dx, dy, obs)
      : rayRectDist(origin, dx, dy, obs);
    if (t !== null && t > 2 && t < best) {
      best = t;
      blocked = true;
    }
  }

  return {
    angle,
    length: best,
    blocked,
    hitPoint: { x: origin.x + dx * best, y: origin.y + dy * best },
  };
}

export function createSprinklersForArena(
  arena: ArenaMap,
  rand: () => number = Math.random
): SprinklerEntity[] {
  const cfg = arena.backyard;
  if (!cfg) return [];
  // On 2-sprinkler arenas (Large Backyard), randomly flip which side activates first each round so
  // neither team's flank is consistently sprayed earlier.
  const flipPhase = cfg.sprinklers.length === 2 && rand() < 0.5;
  return cfg.sprinklers.map((s, idx) => {
    const idleSpan =
      BACKYARD.sprinkler.idleMin +
      (BACKYARD.sprinkler.idleMax - BACKYARD.sprinkler.idleMin) * 0.5;
    const phaseSrc = flipPhase ? cfg.sprinklers[1 - idx] : s;
    const offset = phaseSrc.phaseOffset ?? 0;
    // Start matches cleanly in idle with a brief opening anticipation (3.2s..6.5s)
    const initialIdle = Math.max(2.6, 3.4 + offset * idleSpan);
    const angle = idx % 2 === 0 ? 0.35 : Math.PI - 0.35;
    const arm0 = computeSprinklerArm(arena, s.pos, angle, s.range);
    const arm1 = computeSprinklerArm(arena, s.pos, angle + Math.PI, s.range);
    return {
      id: idx,
      pos: { ...s.pos },
      range: s.range,
      phase: 'idle',
      timer: initialIdle,
      duration: initialIdle,
      angle,
      dir: idx % 2 === 0 ? 1 : -1,
      pulsePhase: idx * 1.7,
      hitCooldown: 0,
      hitFlashTimer: 0,
      hitTiltX: 0,
      hitTiltY: 0,
      lastTriggeredBy: -1,
      arms: [arm0, arm1],
    };
  });
}

/** Distance from point `p` to segment `(a -> b)`. */
export function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

/** True if a cat at `pos` (with radius `rad`) is struck by an active sprinkler stream (high ground does NOT dodge!). */
export function isHitBySprinkler(sp: SprinklerEntity, pos: Vec2, rad: number): boolean {
  if (sp.phase !== 'active') return false;
  const reach = rad + BACKYARD.sprinkler.beamHalfWidth;
  return (
    pointToSegmentDist(pos, sp.pos, sp.arms[0].hitPoint) <= reach ||
    pointToSegmentDist(pos, sp.pos, sp.arms[1].hitPoint) <= reach
  );
}

/**
 * Player paw swipe or toy spring hits the sprinkler turret:
 *  - Idle / Warning -> immediately activates spraying, aimed along the hit direction!
 *  - Active -> reverses rotation direction and extends spray slightly!
 */
export function triggerSprinklerHit(
  arena: ArenaMap,
  sp: SprinklerEntity,
  hitterId: number,
  hitDirX: number,
  hitDirY: number,
  rand: () => number = Math.random
): 'activated' | 'reversed' | null {
  if (sp.hitCooldown > 0) return null;
  const len = Math.hypot(hitDirX, hitDirY) || 1;
  const nx = hitDirX / len;
  const ny = hitDirY / len;

  sp.hitCooldown = BACKYARD.sprinkler.reverseCooldown;
  sp.hitFlashTimer = BACKYARD.sprinkler.hitAnimDuration;
  sp.hitTiltX = nx;
  sp.hitTiltY = ny;
  sp.lastTriggeredBy = hitterId;

  let outcome: 'activated' | 'reversed';
  if (sp.phase !== 'active') {
    sp.phase = 'active';
    sp.duration = BACKYARD.sprinkler.activeDuration;
    sp.timer = sp.duration;
    // Aim one water jet slightly behind the strike direction so it immediately sweeps forward!
    sp.dir = rand() < 0.5 ? 1 : -1;
    sp.angle = Math.atan2(ny, nx) - sp.dir * 0.22;
    outcome = 'activated';
  } else {
    sp.dir = sp.dir === 1 ? -1 : 1;
    sp.timer = Math.min(BACKYARD.sprinkler.activeDuration, sp.timer + BACKYARD.sprinkler.reverseExtendTime);
    outcome = 'reversed';
  }

  sp.arms = [
    computeSprinklerArm(arena, sp.pos, sp.angle, sp.range),
    computeSprinklerArm(arena, sp.pos, sp.angle + Math.PI, sp.range),
  ];
  return outcome;
}

export interface BackyardStepCallbacks {
  onSprinklerWarn?: (sp: SprinklerEntity) => void;
  onSprinklerStart?: (sp: SprinklerEntity) => void;
  onCatSoaked?: (cat: PlayerState, sp: SprinklerEntity, fresh: boolean) => void;
  onCatDriedStep?: (cat: PlayerState, finished: boolean) => void;
  damageWet: (victim: PlayerState, source: PlayerState | undefined, amount: number) => void;
}

/**
 * Advances all Backyard sprinklers (phase cycles, impulse-style spin, wall raycasts)
 * and updates Backyard wetness DoT + BBQ grill drying (reusing Bubble Bathroom's wet math).
 */
export function updateBackyard(
  arena: ArenaMap,
  sprinklers: SprinklerEntity[],
  players: PlayerState[],
  dt: number,
  cb: BackyardStepCallbacks,
  rand: () => number = Math.random
): void {
  if (!arena.backyard) return;

  // 1. Update sprinklers
  for (const sp of sprinklers) {
    sp.hitCooldown = Math.max(0, sp.hitCooldown - dt);
    sp.hitFlashTimer = Math.max(0, sp.hitFlashTimer - dt);
    sp.timer -= dt;

    if (sp.phase === 'idle') {
      if (sp.timer <= 0) {
        sp.phase = 'warning';
        sp.duration = BACKYARD.sprinkler.warnDuration;
        sp.timer = sp.duration;
        sp.dir = rand() < 0.5 ? 1 : -1;
        sp.lastTriggeredBy = -1;
        cb.onSprinklerWarn?.(sp);
      }
    } else if (sp.phase === 'warning') {
      sp.pulsePhase += dt * 16;
      if (sp.timer <= 0) {
        sp.phase = 'active';
        sp.duration = BACKYARD.sprinkler.activeDuration;
        sp.timer = sp.duration;
        cb.onSprinklerStart?.(sp);
      }
    } else {
      // Active: smooth dual-arm sweep with subtle organic impulse-sprinkler rhythm + slight end surge
      const elapsedFrac = 1 - Math.max(0, sp.timer) / Math.max(0.1, sp.duration);
      const surge = elapsedFrac > 0.68 ? 1.24 : 1.0;
      sp.pulsePhase += dt * 12;
      const rhythm = 1 + 0.16 * Math.sin(sp.pulsePhase);
      sp.angle += sp.dir * BACKYARD.sprinkler.spinSpeed * surge * rhythm * dt;

      if (sp.timer <= 0) {
        sp.phase = 'idle';
        const nextIdle =
          BACKYARD.sprinkler.idleMin +
          rand() * (BACKYARD.sprinkler.idleMax - BACKYARD.sprinkler.idleMin);
        sp.duration = nextIdle;
        sp.timer = nextIdle;
        sp.lastTriggeredBy = -1;
      }
    }

    sp.arms = [
      computeSprinklerArm(arena, sp.pos, sp.angle, sp.range),
      computeSprinklerArm(arena, sp.pos, sp.angle + Math.PI, sp.range),
    ];
  }

  // 2. Soak cats caught in active sprinkler streams & update wet DoT + BBQ grill drying
  for (const p of players) {
    const bw = p.backyard;
    if (!bw) continue;
    if (p.hp <= 0) {
      bw.nearGrill = false;
      continue;
    }

    bw.fluff = Math.max(0, bw.fluff - dt);
    bw.nearGrill = isNearBbqGrill(arena, p.pos) && p.z < 55;

    for (const sp of sprinklers) {
      if (isHitBySprinkler(sp, p.pos, p.radius)) {
        const fresh = bw.wet < BACKYARD.wetLevel || bw.remaining < BACKYARD.wetDuration - 0.55;
        bw.wet = BACKYARD.wetLevel;
        bw.remaining = BACKYARD.wetDuration;
        bw.drying = 0;
        if (sp.lastTriggeredBy >= 0 && sp.lastTriggeredBy !== p.id) {
          bw.source = sp.lastTriggeredBy;
        }
        if (fresh) cb.onCatSoaked?.(p, sp, fresh);
      }
    }

    if (bw.wet <= 0) continue;

    const rate = BACKYARD.wetDamage[Math.min(BACKYARD.wetDamage.length - 1, bw.wet)];
    const sourcePlayer = bw.source >= 0 ? players[bw.source] : undefined;
    cb.damageWet(p, sourcePlayer, p.maxHp * rate * Math.min(dt, bw.remaining));

    bw.remaining -= dt;
    if (bw.nearGrill) {
      bw.drying += dt;
      if (bw.drying >= BACKYARD.dryInterval - 1e-7) {
        bw.drying = 0;
        bw.wet--;
        const finished = bw.wet <= 0;
        if (finished) bw.fluff = BACKYARD.fluffTime;
        cb.onCatDriedStep?.(p, finished);
      }
    } else {
      bw.drying = 0;
    }

    if (bw.wet <= 0 || bw.remaining <= 1e-7) {
      bw.wet = 0;
      bw.remaining = 0;
      bw.drying = 0;
      bw.source = -1;
    }
  }
}
