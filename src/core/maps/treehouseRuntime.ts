/**
 * Treehouse Park map runtime: vine-ladder climbing, Giant Seesaw catapult payoff
 * (knockback shockwave + ally Nine Lives Shield), and elevated canopy springs/boxes.
 */
import { circleIntersectsRect, outsideArena, segmentIntersectsRect } from '../arena';
import {
  BOX_RADIUS,
  DART_RADIUS,
  JUMP_LAND_DURATION,
  SPRING_FLOP_TIME,
} from '../constants';
import type { CoreContext } from '../context';
import type {
  BreakableBoxEntity,
  DartProjectile,
  PlayerControlFrame,
  PlayerId,
  PlayerState,
  Vec2,
} from '../types';
import {
  TREEHOUSE,
  ladderClimbZ,
  ladderNear,
  updateTreehouseSeesaws,
} from './treehouse';

/** Starts a vine-ladder climb if `p` stands at a free ladder foot and isn't aiming away from it. */
export function tryStartLadderClimb(ctx: CoreContext, p: PlayerState, aim: Vec2): boolean {
  const ladder = ladderNear(ctx.arena, p.pos);
  if (!ladder || !p.treehouse) return false;
  if (ctx.players.some((o) => o !== p && o.hp > 0 && o.treehouse?.climb?.ladderId === ladder.id)) {
    return false;
  }
  const tx = ladder.hang.x - p.pos.x;
  const ty = ladder.hang.y - p.pos.y;
  const td = Math.hypot(tx, ty);
  const ad = Math.hypot(aim.x, aim.y);
  if (td > 1 && ad > 1e-3 && (aim.x * tx + aim.y * ty) / (td * ad) < -0.3) return false;

  p.treehouse.climb = { ladderId: ladder.id, progress: 0, startPos: { x: p.pos.x, y: p.pos.y } };
  p.jumpCooldownTimer = ctx.config.jumpCooldown;
  p.dashTimer = 0;
  p.springHoldTime = 0;
  p.springAim = null;
  p.isEating = false;
  p.eatingCan = false;
  ctx.stopHealing(p);
  ctx.clearAimState(p);
  ctx.emit({ type: 'jump', player: p, burst: false });
  return true;
}

/** Advances a slow vine-ladder climb; Dash lets go, finishing steps the cat onto the canopy deck. */
export function advanceLadderClimb(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): void {
  const th = p.treehouse!;
  const climb = th.climb!;
  const ladder = ctx.arena.treehouse?.ladders.find((l) => l.id === climb.ladderId);
  if (!ladder) {
    th.climb = null;
    return;
  }
  if (frame.dashPressed) {
    dropOffLadder(ctx, p);
    return;
  }
  climb.progress = Math.min(1, climb.progress + dt / TREEHOUSE.ladderClimbTime);
  const mount = Math.min(1, climb.progress / TREEHOUSE.ladderMountFrac);
  // Last stretch: front paws already on the deck, the cat hauls itself over the lip to the landing spot
  const over = Math.max(
    0,
    (climb.progress - (1 - TREEHOUSE.ladderDismountFrac)) / TREEHOUSE.ladderDismountFrac
  );
  p.pos.x =
    climb.startPos.x +
    (ladder.hang.x - climb.startPos.x) * mount +
    (ladder.top.x - ladder.hang.x) * over;
  p.pos.y =
    climb.startPos.y +
    (ladder.hang.y - climb.startPos.y) * mount +
    (ladder.top.y - ladder.hang.y) * over;
  p.z = ladderClimbZ(ladder, climb.progress);
  p.groundZ = p.z;
  p.vz = 0;
  p.jumpPhase = 'grounded';
  p.vel.x = p.vel.y = 0;
  p.selfVel.x = p.selfVel.y = 0;
  p.knockbackVel.x = p.knockbackVel.y = 0;
  p.facingAngle = ladder.faceAngle;
  p.isEating = false;
  ctx.stopHealing(p);

  if (climb.progress >= 1) {
    th.climb = null;
    p.pos.x = ladder.top.x;
    p.pos.y = ladder.top.y;
    p.z = ladder.topZ;
    p.groundZ = ladder.topZ;
    p.jumpPhase = 'land';
    p.jumpLandTimer = JUMP_LAND_DURATION;
    th.wasAirborne = false;
    th.airborneFromZ = ladder.topZ;
    th.peakZ = ladder.topZ;
    ctx.emit({
      type: 'land',
      player: p,
      onFurniture: true,
      supportZ: ladder.topZ,
      burst: true,
      canopyLeaf: true,
    });
  }
}

/** Lets go of (or gets knocked off) a vine ladder: the cat drops back to the meadow below. */
export function dropOffLadder(ctx: CoreContext, p: PlayerState): void {
  const th = p.treehouse;
  const climb = th?.climb;
  if (!th || !climb) return;
  const ladder = ctx.arena.treehouse?.ladders.find((l) => l.id === climb.ladderId);
  th.climb = null;
  const away = (ladder?.faceAngle ?? p.facingAngle) + Math.PI;
  const push = TREEHOUSE.ladderDropPush;
  p.jumpPhase = 'airborne';
  p.vz = 0;
  p.groundZ = 0;
  p.jumpAirDuration = 0;
  p.jumpAirElapsed = 0;
  p.jumpAirGravity = 0;
  p.jumpVaultHeight = 0;
  p.jumpAirVel = { x: 0, y: 0 };
  p.selfVel.x = Math.cos(away) * push;
  p.selfVel.y = Math.sin(away) * push;
  p.vel.x = p.selfVel.x;
  p.vel.y = p.selfVel.y;
  th.wasAirborne = true;
  th.airborneFromZ = 0;
  th.peakZ = p.z;
}

/**
 * Steps Treehouse Park Giant Seesaws and applies the teamwork high-slam payoff:
 * - Hammer-end knockback shockwave against nearby enemies & Shadow Clones
 * - Brief Nine Lives Shield granted to grounded teammates (including the slammer)
 */
export function stepTreehouseSeesaws(ctx: CoreContext, dt: number): void {
  if (!ctx.arena.treehouse || ctx.seesaws.length === 0) return;

  updateTreehouseSeesaws(ctx.arena, ctx.seesaws, ctx.players, dt, {
    jumpGravity: ctx.config.jumpGravity,
    onSeesawSlam: (seesaw, slammer, riders, highPower) => {
      ctx.emit({
        type: 'seesaw-slam',
        pivot: seesaw.config.pivot,
        hammerPos: seesaw.hammerPos,
        launchPos: seesaw.launchPos,
        slammer,
        riderPositions: riders.map((r) => r.pos),
        highPower,
      });
      if (!highPower) return;

      const launchedAlly = riders.some((r) => !ctx.areEnemies(slammer, r));
      if (!launchedAlly) return;

      const launchedIds = new Set(riders.map((r) => r.id));
      const center = { x: seesaw.hammerPos.x, y: seesaw.hammerPos.y };
      const radius = TREEHOUSE.slamWaveRadius;
      let waveHit = false;
      for (const target of ctx.players) {
        if (
          target.hp <= 0 ||
          !ctx.areEnemies(slammer, target) ||
          launchedIds.has(target.id) ||
          target.tunnelState ||
          target.jumpPhase === 'airborne' ||
          target.z > 75
        ) {
          continue;
        }
        const dx = target.pos.x - center.x;
        const dy = target.pos.y - center.y;
        const d = Math.hypot(dx, dy);
        if (d - target.radius > radius) continue;
        if (
          ctx.arena.obstacles.some(
            (obs) => !obs.jumpable && segmentIntersectsRect(center, target.pos, obs)
          )
        ) {
          continue;
        }
        waveHit = true;
        const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
        const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
        const falloff = 1 - 0.35 * Math.min(1, d / radius);
        const kb = TREEHOUSE.slamWaveKnockback * falloff;
        target.knockbackVel.x += dirX * kb;
        target.knockbackVel.y += dirY * kb;
        target.hitstunTimer = Math.max(target.hitstunTimer, TREEHOUSE.slamWaveHitstun);
        target.knockbackLockTimer = Math.max(target.knockbackLockTimer, 0.28);
        target.isEating = false;
        target.isHealing = false;
        if (target.reviveTargetId !== null) ctx.interruptRevive(target, true);
        ctx.emit({ type: 'seesaw-slam-hit', pos: target.pos, z: target.z });
      }
      for (const clone of ctx.shadowClones) {
        if (!clone.alive || !ctx.areEnemyIds(slammer.id, clone.ownerId)) continue;
        const c = clone.state;
        if (c.z > 75) continue;
        const dx = c.pos.x - center.x;
        const dy = c.pos.y - center.y;
        const d = Math.hypot(dx, dy);
        if (d - c.radius > radius) continue;
        waveHit = true;
        const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
        const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
        const falloff = 1 - 0.35 * Math.min(1, d / radius);
        c.knockbackVel.x += dirX * TREEHOUSE.slamWaveKnockback * falloff;
        c.knockbackVel.y += dirY * TREEHOUSE.slamWaveKnockback * falloff;
        c.hitstunTimer = Math.max(c.hitstunTimer, TREEHOUSE.slamWaveHitstun);
      }
      ctx.emit({
        type: 'seesaw-slam-wave',
        ownerId: slammer.id,
        pos: center,
        angle: seesaw.config.angle,
        radius,
        hit: waveHit,
      });
      for (const ally of ctx.players) {
        if (ally.hp <= 0 || ctx.areEnemies(slammer, ally)) continue;
        if (launchedIds.has(ally.id) || ally.z >= 90) continue;
        ctx.grantTomeBuff(ally.id, 'nine-lives', {
          durationOverride: TREEHOUSE.slamShieldDuration,
          silent: ally.id !== slammer.id,
        });
      }
    },
    onLowSlamHint: (slammer) => {
      if (!slammer.isAi && slammer.emptyNoticeCooldown <= 0) {
        slammer.emptyNoticeCooldown = 1.1;
        ctx.emit({ type: 'seesaw-hint', slammer });
      }
    },
  });
}

/**
 * Treehouse Park starts cats with 1 Toy Spring, scatters 6 symmetric springs on the meadow floor,
 * and stocks 6 high-ground springs on the canopy lookouts (2 West, 2 East, 1 North, 1 South)
 * so cats catapulted onto the treehouse immediately gain elevated ranged firepower.
 */
export function spawnInitialTreehouseSprings(ctx: CoreContext): void {
  const w = ctx.arena.width;
  const h = ctx.arena.height;
  const cx = w * 0.5;
  const large = ctx.arena.size === 'large';
  const spawnSpringAt = (pos: Vec2, z: number, idx: number) => {
    const ownerId: PlayerId = idx % Math.max(1, ctx.players.length);
    ctx.darts.push({
      id: ctx.allocEntityId(),
      ownerId,
      color: ctx.players[ownerId]?.color ?? '#ffe89a',
      pos: { x: pos.x, y: pos.y },
      z,
      vz: 0,
      targetZ: z,
      elevationDist: 0,
      vel: { x: 0, y: 0 },
      angle: (idx * Math.PI) / 3,
      precision: false,
      charge: 0,
      homingTurnedRad: 0,
      distanceTraveled: 0,
      maxRange: ctx.config.dartRange,
      damage: ctx.config.dartDamage,
      radius: DART_RADIUS,
      bouncesLeft: 0,
      hasBounced: false,
      sinceBounce: 99,
      stuckTimer: SPRING_FLOP_TIME,
      grounded: true,
      collectible: true,
      pickupDelay: 0,
      groundAge: 0,
      scatterVel: { x: 0, y: 0 },
      alive: true,
    });
  };

  const groundSpots: Vec2[] = large
    ? [
        { x: 230, y: 290 },
        { x: w - 230, y: 290 },
        { x: 230, y: h - 220 },
        { x: w - 230, y: h - 220 },
        { x: cx, y: 305 },
        { x: cx, y: h - 225 },
      ]
    : [
        { x: 175, y: 220 },
        { x: w - 175, y: 220 },
        { x: 175, y: h - 165 },
        { x: w - 175, y: h - 165 },
        { x: cx, y: 232 },
        { x: cx, y: h - 175 },
      ];
  let springIdx = 0;
  for (const pos of groundSpots) {
    if (outsideArena(ctx.arena, pos, 24)) continue;
    if (
      ctx.arena.obstacles.some(
        (obs) => !obs.passUnder && circleIntersectsRect(pos, DART_RADIUS + 12, obs)
      )
    ) {
      continue;
    }
    spawnSpringAt(pos, 0, springIdx++);
  }

  // High-ground canopy springs on the 4 main treehouse decks (2 on each seesaw lookout, 1 North, 1 South)
  const canopySpecs: Array<{ prop: string; dx: number; dy: number }> = [
    { prop: 'treehouse-west', dx: 18, dy: -38 },
    { prop: 'treehouse-west', dx: 18, dy: 38 },
    { prop: 'treehouse-east', dx: -18, dy: -38 },
    { prop: 'treehouse-east', dx: -18, dy: 38 },
    { prop: 'treehouse-north', dx: 0, dy: -26 },
    { prop: 'treehouse-south', dx: 0, dy: -20 },
  ];
  for (const spec of canopySpecs) {
    const deck = ctx.arena.obstacles.find((o) => o.prop === spec.prop);
    if (!deck || deck.surfaceHeight === undefined) continue;
    const pos = {
      x: deck.x + deck.w * 0.5 + spec.dx,
      y: deck.y + deck.h * 0.5 + spec.dy,
    };
    spawnSpringAt(pos, deck.surfaceHeight, springIdx++);
  }

  // Randomized symmetric mid-arc treats on the 4 elliptical perches (NW/NE/SW/SE):
  // 2 opposite perches get elevated Mystery Blind Boxes; the other 2 opposite perches get Toy Springs!
  const flipArc = ctx.rand() < 0.5;
  const boxPerches = flipArc
    ? ['treehouse-corner-nw', 'treehouse-corner-se']
    : ['treehouse-corner-ne', 'treehouse-corner-sw'];
  const springPerches = flipArc
    ? ['treehouse-corner-ne', 'treehouse-corner-sw']
    : ['treehouse-corner-nw', 'treehouse-corner-se'];

  for (const propName of springPerches) {
    const perch = ctx.arena.obstacles.find((o) => o.prop === propName);
    if (!perch || perch.surfaceHeight === undefined) continue;
    spawnSpringAt(
      { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 },
      perch.surfaceHeight,
      springIdx++
    );
  }
  if (ctx.config.maxBreakableBoxes > 0) {
    for (const propName of boxPerches) {
      const perch = ctx.arena.obstacles.find((o) => o.prop === propName);
      if (!perch || perch.surfaceHeight === undefined) continue;
      ctx.boxes.push({
        id: ctx.allocEntityId(),
        pos: { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 },
        z: perch.surfaceHeight,
        radius: BOX_RADIUS,
        angle: (ctx.visualRand() - 0.5) * 0.6,
        spawnAnimTimer: 0.3,
        pulsePhase: ctx.visualRand() * Math.PI * 2,
      });
    }
  }
}

export function trySpawnCanopySpring(ctx: CoreContext): DartProjectile | null {
  const decks = ctx.arena.obstacles.filter(
    (o) =>
      o.prop === 'treehouse-west' ||
      o.prop === 'treehouse-east' ||
      o.prop === 'treehouse-north' ||
      o.prop === 'treehouse-south' ||
      o.prop === 'treehouse-corner-nw' ||
      o.prop === 'treehouse-corner-ne' ||
      o.prop === 'treehouse-corner-sw' ||
      o.prop === 'treehouse-corner-se'
  );
  if (decks.length === 0) return null;
  for (let attempt = 0; attempt < 16; attempt++) {
    const deck = decks[Math.floor(ctx.rand() * decks.length)];
    if (deck.surfaceHeight === undefined) continue;
    const inset = 24;
    const candidate: Vec2 = {
      x: deck.x + inset + ctx.rand() * Math.max(4, deck.w - inset * 2),
      y: deck.y + inset + ctx.rand() * Math.max(4, deck.h - inset * 2),
    };
    if (
      ctx.darts.some(
        (d) =>
          d.grounded &&
          Math.abs(d.z - deck.surfaceHeight!) < 20 &&
          Math.hypot(d.pos.x - candidate.x, d.pos.y - candidate.y) < 52
      )
    ) {
      continue;
    }
    const ownerId: PlayerId = Math.floor(ctx.rand() * ctx.players.length);
    const spring: DartProjectile = {
      id: ctx.allocEntityId(),
      ownerId,
      color: ctx.players[ownerId].color,
      pos: candidate,
      z: deck.surfaceHeight + 12,
      vz: 110,
      targetZ: deck.surfaceHeight,
      elevationDist: 0,
      vel: { x: 0, y: 0 },
      angle: ctx.visualRand() * Math.PI * 2,
      precision: false,
      charge: 0,
      homingTurnedRad: 0,
      distanceTraveled: 0,
      maxRange: ctx.config.dartRange,
      damage: ctx.config.dartDamage,
      radius: DART_RADIUS,
      bouncesLeft: 0,
      hasBounced: false,
      sinceBounce: 99,
      stuckTimer: SPRING_FLOP_TIME,
      grounded: true,
      collectible: true,
      pickupDelay: 0.25,
      groundAge: 0,
      scatterVel: { x: 0, y: 0 },
      alive: true,
    };
    ctx.darts.push(spring);
    ctx.emit({
      type: 'spring-flop',
      pos: candidate,
      z: deck.surfaceHeight + 12,
      spawnSparkle: true,
    });
    return spring;
  }
  return null;
}

/** Spawns an elevated Mystery Blind Box on a free elliptical mid-arc canopy perch on Treehouse Park. */
export function trySpawnCanopyBox(ctx: CoreContext): BreakableBoxEntity | null {
  const perches = ctx.arena.obstacles.filter(
    (o) =>
      o.prop === 'treehouse-corner-nw' ||
      o.prop === 'treehouse-corner-ne' ||
      o.prop === 'treehouse-corner-sw' ||
      o.prop === 'treehouse-corner-se'
  );
  if (perches.length === 0) return null;
  const free = perches.filter((perch) => {
    const cx = perch.x + perch.w * 0.5;
    const cy = perch.y + perch.h * 0.5;
    const z = perch.surfaceHeight ?? 0;
    const hasBox = ctx.boxes.some(
      (b) => Math.abs((b.z ?? 0) - z) < 24 && Math.hypot(b.pos.x - cx, b.pos.y - cy) < 60
    );
    const hasCat = ctx.players.some(
      (p) => p.hp > 0 && Math.abs(p.z - z) < 30 && Math.hypot(p.pos.x - cx, p.pos.y - cy) < 55
    );
    return !hasBox && !hasCat;
  });
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  const z = perch.surfaceHeight ?? 0;
  const box: BreakableBoxEntity = {
    id: ctx.allocEntityId(),
    pos: { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 },
    z,
    radius: BOX_RADIUS,
    angle: (ctx.visualRand() - 0.5) * 0.6,
    spawnAnimTimer: 0.3,
    pulsePhase: ctx.visualRand() * Math.PI * 2,
  };
  ctx.boxes.push(box);
  return box;
}
