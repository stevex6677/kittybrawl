/**
 * Treehouse Park map runtime: vine-ladder climbing, Giant Seesaw catapult payoff
 * (knockback shockwave + ally Nine Lives Shield), and elevated canopy springs/boxes.
 */
import { circleIntersectsRect, outsideArena, segmentIntersectsRect } from '../arena';
import {
  BOX_RADIUS,
  DART_RADIUS,
  JUMP_LAND_DURATION,
  MAP_MECHANIC_HIT_SKILL_GAIN,
  MEGA_SHOT_RADIUS_MULT,
  SPRING_FLOP_TIME,
  crowdHitMultipliers,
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

      const launchedIds = new Set(riders.map((r) => r.id));
      const center = { x: seesaw.hammerPos.x, y: seesaw.hammerPos.y };
      const radius = launchedAlly ? TREEHOUSE.slamWaveRadius : TREEHOUSE.soloSlamWaveRadius;
      const baseDmg = launchedAlly ? TREEHOUSE.slamWaveDamage : TREEHOUSE.soloSlamWaveDamage;
      const peakKb = launchedAlly ? TREEHOUSE.slamWaveKnockback : TREEHOUSE.soloSlamWaveKnockback;
      const waveHitstun = launchedAlly ? TREEHOUSE.slamWaveHitstun : TREEHOUSE.soloSlamWaveHitstun;
      const waveStun = launchedAlly ? TREEHOUSE.slamWaveStun : TREEHOUSE.soloSlamWaveStun;

      const hitPlayers: Array<{ target: PlayerState; dx: number; dy: number; d: number }> = [];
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
        hitPlayers.push({ target, dx, dy, d });
      }

      const hitClones: Array<{ clone: (typeof ctx.shadowClones)[number]; dx: number; dy: number; d: number }> = [];
      for (const clone of ctx.shadowClones) {
        if (!clone.alive || !ctx.areEnemyIds(slammer.id, clone.ownerId)) continue;
        const c = clone.state;
        if (c.z > 75) continue;
        const dx = c.pos.x - center.x;
        const dy = c.pos.y - center.y;
        const d = Math.hypot(dx, dy);
        if (d - c.radius > radius) continue;
        hitClones.push({ clone, dx, dy, d });
      }

      const waveHit = hitPlayers.length > 0 || hitClones.length > 0;
      const { damageMult, knockbackMult } = crowdHitMultipliers(hitPlayers.length);

      for (const { target, dx, dy, d } of hitPlayers) {
        const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
        const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
        const falloff = 1 - 0.35 * Math.min(1, d / radius);
        const kb = peakKb * falloff * knockbackMult;
        const dmg = baseDmg * falloff * damageMult;
        ctx.damagePlayer(target, dmg, dirX * kb, dirY * kb, 'slam', slammer);
        if (target.hp > 0) {
          target.hitstunTimer = Math.max(target.hitstunTimer, waveHitstun);
          target.stunTimer = Math.max(target.stunTimer, waveStun);
          target.knockbackLockTimer = Math.max(target.knockbackLockTimer, 0.28);
          target.isEating = false;
          target.isHealing = false;
        }
        ctx.emit({ type: 'seesaw-slam-hit', pos: target.pos, z: target.z });
      }
      if (slammer.hp > 0 && hitPlayers.length > 0) {
        ctx.addSkillMeter(slammer, MAP_MECHANIC_HIT_SKILL_GAIN * hitPlayers.length);
      }
      for (const { clone, dx, dy, d } of hitClones) {
        const c = clone.state;
        const dirX = d > 1 ? dx / d : Math.cos(seesaw.config.angle);
        const dirY = d > 1 ? dy / d : Math.sin(seesaw.config.angle);
        const falloff = 1 - 0.35 * Math.min(1, d / radius);
        const kb = peakKb * falloff * knockbackMult;
        const dmg = baseDmg * falloff * damageMult;
        ctx.damageShadowClone(clone, dmg, dirX * kb, dirY * kb, 'slam', slammer);
        if (clone.alive) {
          c.hitstunTimer = Math.max(c.hitstunTimer, waveHitstun);
          c.stunTimer = Math.max(c.stunTimer, waveStun);
        }
      }
      ctx.emit({
        type: 'seesaw-slam-wave',
        ownerId: slammer.id,
        pos: center,
        angle: seesaw.config.angle,
        radius,
        hit: waveHit,
      });
      if (launchedAlly) {
        for (const ally of ctx.players) {
          if (ally.hp <= 0 || ctx.areEnemies(slammer, ally)) continue;
          if (launchedIds.has(ally.id) || ally.z >= 90) continue;
          ctx.grantTomeBuff(ally.id, 'nine-lives', {
            durationOverride: TREEHOUSE.slamShieldDuration,
            silent: ally.id !== slammer.id,
          });
        }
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
 * Spawns a glowing collectible Mega Spring (grants +1 Mega Shot charge into the cat's mixed
 * 3-spring carry slots) on either the North or South neutral Treehouse canopy deck.
 */
export function spawnCanopyMegaSpringAt(
  ctx: CoreContext,
  prop: 'treehouse-north' | 'treehouse-south',
  animateDrop: boolean
): DartProjectile | null {
  const deck = ctx.arena.obstacles.find((o) => o.prop === prop);
  if (!deck || deck.surfaceHeight === undefined) return null;
  const pos: Vec2 = {
    x: deck.x + deck.w * 0.5,
    y: deck.y + deck.h * 0.5 - 24,
  };
  const alreadyPresent = ctx.darts.some(
    (d) =>
      d.alive &&
      d.grounded &&
      d.collectible &&
      d.megaShot &&
      Math.abs(d.z - deck.surfaceHeight!) < 28 &&
      Math.hypot(d.pos.x - pos.x, d.pos.y - pos.y) < 110
  );
  if (alreadyPresent) return null;

  const ownerId: PlayerId = Math.floor(ctx.rand() * Math.max(1, ctx.players.length));
  const startZ = animateDrop ? deck.surfaceHeight + 18 : deck.surfaceHeight;
  const spring: DartProjectile = {
    id: ctx.allocEntityId(),
    ownerId,
    color: '#ff9f43',
    pos,
    z: startZ,
    vz: animateDrop ? 130 : 0,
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
    radius: DART_RADIUS * MEGA_SHOT_RADIUS_MULT,
    megaShot: true,
    bouncesLeft: 0,
    hasBounced: false,
    sinceBounce: 99,
    stuckTimer: SPRING_FLOP_TIME,
    grounded: true,
    collectible: true,
    pickupDelay: animateDrop ? 0.25 : 0,
    groundAge: 0,
    scatterVel: { x: 0, y: 0 },
    alive: true,
  };
  ctx.darts.push(spring);
  if (animateDrop) {
    ctx.emit({
      type: 'spring-flop',
      pos,
      z: startZ,
      spawnSparkle: true,
      megaShot: true,
    });
  }
  return spring;
}

/**
 * Randomly respawns collectible Mega Springs on the neutral North/South Treehouse canopy decks
 * throughout the match so both teams have an ongoing incentive to contest high ground.
 */
export function stepTreehouseMegaSprings(ctx: CoreContext, dt: number): void {
  if (!ctx.arena.treehouse) return;
  ctx.treehouseMegaSpringTimer -= dt;
  if (ctx.treehouseMegaSpringTimer > 0) return;
  ctx.treehouseMegaSpringTimer =
    TREEHOUSE.megaSpringRespawnMin +
    ctx.rand() * (TREEHOUSE.megaSpringRespawnMax - TREEHOUSE.megaSpringRespawnMin);

  const canopyZ = ctx.arena.treehouse.canopyZ;
  const activeMegaSprings = ctx.darts.filter(
    (d) => d.alive && d.grounded && d.collectible && d.megaShot && d.z >= canopyZ - 26
  ).length;
  if (activeMegaSprings >= TREEHOUSE.megaSpringMaxOnCanopy) return;
  if (ctx.rand() >= TREEHOUSE.megaSpringRespawnChance) return;

  const firstEnd: 'treehouse-north' | 'treehouse-south' =
    ctx.rand() < 0.5 ? 'treehouse-north' : 'treehouse-south';
  const otherEnd: 'treehouse-north' | 'treehouse-south' =
    firstEnd === 'treehouse-north' ? 'treehouse-south' : 'treehouse-north';

  if (!spawnCanopyMegaSpringAt(ctx, firstEnd, true) && ctx.rand() < 0.55) {
    spawnCanopyMegaSpringAt(ctx, otherEnd, true);
  }
}

/**
 * Treehouse Park starts cats with 1 Toy Spring, scatters 4 symmetric springs on the meadow corners,
 * stocks 6 high-ground normal springs on the West/East lookouts & corner perches, and rolls a
 * random opening Mega Spring on either the North deck, the South deck, or neither (1/3 each).
 */
export function spawnInitialTreehouseSprings(ctx: CoreContext): void {
  const w = ctx.arena.width;
  const h = ctx.arena.height;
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
      ]
    : [
        { x: 175, y: 220 },
        { x: w - 175, y: 220 },
        { x: 175, y: h - 165 },
        { x: w - 175, y: h - 165 },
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

  // High-ground canopy normal springs on the twin West & East seesaw lookouts (2 each)
  const canopySpecs: Array<{ prop: string; dx: number; dy: number }> = [
    { prop: 'treehouse-west', dx: 18, dy: -38 },
    { prop: 'treehouse-west', dx: 18, dy: 38 },
    { prop: 'treehouse-east', dx: -18, dy: -38 },
    { prop: 'treehouse-east', dx: -18, dy: 38 },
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

  // Random opening Mega Spring on the neutral North or South canopy deck (1/3 North, 1/3 South, 1/3 None)
  const openingMegaRoll = ctx.rand();
  if (openingMegaRoll < 1 / 3) {
    spawnCanopyMegaSpringAt(ctx, 'treehouse-north', false);
  } else if (openingMegaRoll < 2 / 3) {
    spawnCanopyMegaSpringAt(ctx, 'treehouse-south', false);
  }
  ctx.treehouseMegaSpringTimer =
    TREEHOUSE.megaSpringRespawnMin +
    ctx.rand() * (TREEHOUSE.megaSpringRespawnMax - TREEHOUSE.megaSpringRespawnMin);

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
