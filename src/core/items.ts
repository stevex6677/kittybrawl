/**
 * Arena hazards, loot, and interactive props:
 * - Water Balloons (contact/projectile/chain-detonated splash bombs)
 * - Breakable Mystery Blind Boxes (opening fair layout + periodic respawns + buff rolls)
 * - Pushable Furniture Props (water cups, remotes, coffee mugs knocked off edges)
 * - Meowgic Tome Buffs (Zoomies Fury, Nine Lives Shield, Healing Pack, Mega Shot)
 */
import {
  circleIntersectsRect,
  evalTunnelPos,
  getNearestOpenEdgeDir,
  onFootprint,
  outsideArena,
  resolveCircleRectCollision,
  segmentIntersectsRect,
} from './arena';
import {
  BOMB_RADIUS,
  BOX_RADIUS,
  BREAK_SKILL_GAIN,
  DART_RADIUS,
  JUMP_SUPPORT_EDGE_PAD,
  MAP_MECHANIC_HIT_SKILL_GAIN,
  PUSHABLE_PROP_IMPACT_DAMAGE,
  PUSHABLE_PROP_IMPACT_KNOCKBACK,
  PUSHABLE_PROP_IMPACT_MAX_Z,
  PUSHABLE_PROP_IMPACT_RADIUS,
  PUSHABLE_PROP_IMPACT_STUN,
  PUSHABLE_PROP_KINDS,
  PUSHABLE_PROP_RADIUS,
  SHOWER_BOX_CHANCE,
  SPRING_FLOP_TIME,
  SPRING_MAX_CARRY,
  TOME_RADIUS,
  TREAT_RADIUS,
  crowdHitMultipliers,
  normalizeAngle,
} from './constants';
import type { CoreContext } from './context';
import { trySpawnCanopyBox } from './maps/treehouseRuntime';
import { getWaterElevation, getWhirlpoolRewardTier, WATERPARK } from '../maps/waterpark';
import type {
  BombEntity,
  BreakableBoxEntity,
  CatBuffKind,
  DartProjectile,
  MagicTomeEntity,
  PlayerId,
  PlayerState,
  PushablePropEntity,
  PushablePropKind,
  RectObstacle,
  ShadowCloneState,
  Vec2,
} from './types';

// -----------------------------------------------------------------------------
// Water Balloons (and Sea Mines on Water Park)
// -----------------------------------------------------------------------------

export function updateBombs(ctx: CoreContext, dt: number): void {
  const maxAllowed = ctx.arena.waterpark
    ? Math.min(
        ctx.config.maxBombs,
        ctx.arena.size === 'large' ? WATERPARK.mines.maxLarge : WATERPARK.mines.maxSmall
      )
    : ctx.config.maxBombs;
  const spawnInterval = ctx.arena.waterpark
    ? Math.max(WATERPARK.mines.spawnInterval, ctx.config.bombSpawnInterval)
    : ctx.config.bombSpawnInterval;
  if (maxAllowed > 0) {
    ctx.bombSpawnTimer -= dt;
    if (ctx.bombSpawnTimer <= 0) {
      ctx.bombSpawnTimer = spawnInterval;
      if (ctx.bombs.length < maxAllowed) {
        const spawned = trySpawnBomb(ctx);
        if (spawned) ctx.emit({ type: 'bomb-spawn', pos: spawned.pos });
      }
    }
  }

  for (const b of ctx.bombs) {
    b.spawnAnimTimer = Math.max(0, b.spawnAnimTimer - dt);
    b.pulsePhase += dt * 4.5;
  }

  const triggeredIds: number[] = [];
  for (const bomb of ctx.bombs) {
    if (ctx.arena.waterpark) {
      if (ctx.waterPark.isMineTriggeredByKayak(bomb)) {
        triggeredIds.push(bomb.id);
        continue;
      }
    } else {
      for (const p of ctx.players) {
        if (p.hp <= 0 || p.z >= 34) continue;
        const dist = Math.hypot(p.pos.x - bomb.pos.x, p.pos.y - bomb.pos.y);
        if (dist <= p.radius + bomb.radius) {
          triggeredIds.push(bomb.id);
          break;
        }
      }
    }
  }

  for (const id of triggeredIds) {
    detonateBombById(ctx, id);
  }
}

export function detonateBombById(
  ctx: CoreContext,
  bombId: number,
  detonator?: PlayerState
): void {
  const index = ctx.bombs.findIndex((b) => b.id === bombId);
  if (index === -1) return;
  const [bomb] = ctx.bombs.splice(index, 1);
  if (!bomb) return;

  const blastRadius = ctx.config.bombBlastRadius;
  ctx.emit({ type: 'bomb-explode', pos: bomb.pos, radius: blastRadius });

  if (ctx.arena.waterpark) {
    ctx.waterPark.detonateMine(bomb, blastRadius);
  } else {
    // Collect players inside 3D splash dome so clustered cats receive the anti-deathball crowd bonus
    const playerHits: Array<{ p: PlayerState; dx: number; dy: number; dist: number; falloff: number }> = [];
    for (const p of ctx.players) {
      if (p.hp <= 0 || p.z > 76) continue;
      const dx = p.pos.x - bomb.pos.x;
      const dy = p.pos.y - bomb.pos.y;
      const dist = Math.hypot(dx, dy);
      const maxHitDist = blastRadius + p.radius;
      if (dist <= maxHitDist) {
        const innerCore = bomb.radius + p.radius + 14;
        const falloff =
          dist <= innerCore
            ? 1
            : Math.max(
                0.55,
                1 - ((dist - innerCore) / Math.max(1, maxHitDist - innerCore)) * 0.45
              );
        playerHits.push({ p, dx, dy, dist, falloff });
      }
    }

    // Count clustered cats per team (each team with 2+ cats inside the blast triggers anti-deathball scaling!)
    const teamCounts = new Map<number, number>();
    for (const h of playerHits) {
      const key = h.p.team !== null ? h.p.team : -(h.p.id + 1);
      teamCounts.set(key, (teamCounts.get(key) ?? 0) + 1);
    }

    let enemyHitCount = 0;
    for (const { p, dx, dy, dist, falloff } of playerHits) {
      const key = p.team !== null ? p.team : -(p.id + 1);
      const { damageMult, knockbackMult } = crowdHitMultipliers(teamCounts.get(key) ?? 1);
      const dmg = ctx.config.bombDamage * falloff * damageMult;
      const nx = dist > 1 ? dx / dist : Math.cos(p.facingAngle + Math.PI);
      const ny = dist > 1 ? dy / dist : Math.sin(p.facingAngle + Math.PI);
      const kb = 420 * falloff * knockbackMult;
      ctx.damagePlayer(p, dmg, nx * kb, ny * kb, 'balloon', detonator);
      if (detonator && ctx.areEnemies(detonator, p)) enemyHitCount++;
    }

    if (detonator && detonator.hp > 0 && enemyHitCount > 0) {
      ctx.addSkillMeter(detonator, MAP_MECHANIC_HIT_SKILL_GAIN * enemyHitCount);
    }
  }

  // Water balloon splash also shatters Shadow Clones inside the blast dome
  for (const clone of ctx.shadowClones) {
    if (!clone.alive) continue;
    const c = clone.state;
    if (c.z > 76) continue;
    const dx = c.pos.x - bomb.pos.x;
    const dy = c.pos.y - bomb.pos.y;
    const dist = Math.hypot(dx, dy);
    const maxHitDist = blastRadius + c.radius;
    if (dist <= maxHitDist) {
      const innerCore = bomb.radius + c.radius + 14;
      const falloff =
        dist <= innerCore
          ? 1
          : Math.max(
              0.55,
              1 - ((dist - innerCore) / Math.max(1, maxHitDist - innerCore)) * 0.45
            );
      const nx = dist > 1 ? dx / dist : Math.cos(c.facingAngle + Math.PI);
      const ny = dist > 1 ? dy / dist : Math.sin(c.facingAngle + Math.PI);
      ctx.damageShadowClone(
        clone,
        ctx.config.bombDamage * falloff,
        nx * 420 * falloff,
        ny * 420 * falloff,
        'balloon'
      );
    }
  }

  // Sympathetic chain-detonation for bombs right next to this blast
  const chainIds = ctx.bombs
    .filter(
      (other) => Math.hypot(other.pos.x - bomb.pos.x, other.pos.y - bomb.pos.y) <= blastRadius * 0.85
    )
    .map((other) => other.id);

  for (const cid of chainIds) {
    detonateBombById(ctx, cid, detonator);
  }
}

export function trySpawnBomb(ctx: CoreContext): BombEntity | null {
  const pad = 65;
  for (let attempt = 0; attempt < 40; attempt++) {
    const candidate: Vec2 = {
      x: pad + ctx.rand() * (ctx.arena.width - pad * 2),
      y: pad + ctx.rand() * (ctx.arena.height - pad * 2),
    };
    if (outsideArena(ctx.arena, candidate, 36)) continue;

    const hitsObstacle = ctx.arena.obstacles.some((obs) =>
      circleIntersectsRect(candidate, BOMB_RADIUS + 14, obs)
    );
    if (hitsObstacle) continue;

    const nearPlayer = ctx.players.some(
      (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 115
    );
    if (nearPlayer) continue;

    const nearBomb = ctx.bombs.some(
      (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS * 3.2
    );
    if (nearBomb) continue;
    const nearTreat = ctx.treats.some(
      (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < BOMB_RADIUS + TREAT_RADIUS + 26
    );
    if (nearTreat) continue;
    const nearBox = ctx.boxes.some(
      (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < BOMB_RADIUS + BOX_RADIUS + 26
    );
    if (nearBox) continue;
    if (isNearFeeder(ctx, candidate, BOMB_RADIUS + 34)) continue;
    if (ctx.arena.waterpark && !ctx.waterPark.isSpotClearForBomb(candidate)) continue;

    const bomb: BombEntity = {
      id: ctx.allocEntityId(),
      pos: candidate,
      radius: BOMB_RADIUS,
      spawnAnimTimer: 0.25,
      pulsePhase: ctx.visualRand() * Math.PI * 2,
    };
    ctx.bombs.push(bomb);
    return bomb;
  }
  return null;
}

export function isNearFeeder(ctx: CoreContext, pt: Vec2, extraPad: number): boolean {
  if (ctx.feeder) {
    const distBody = Math.hypot(pt.x - ctx.feeder.pos.x, pt.y - ctx.feeder.pos.y);
    if (distBody < ctx.feeder.bodyRadius + extraPad) return true;
    const distBowl = Math.hypot(pt.x - ctx.feeder.bowlPos.x, pt.y - ctx.feeder.bowlPos.y);
    if (distBowl < ctx.feeder.bowlRadius + extraPad) return true;
  }
  // Keep floor boxes, treats, bombs and springs cleanly off playground hammocks & tunnels.
  if (ctx.arena.trampolines) {
    for (const tr of ctx.arena.trampolines) {
      if (Math.hypot(pt.x - tr.pos.x, pt.y - tr.pos.y) < tr.radius + extraPad) return true;
    }
  }
  if (ctx.arena.tunnels) {
    for (const tn of ctx.arena.tunnels) {
      for (let k = 0; k <= 14; k++) {
        const sample = evalTunnelPos(tn, k / 14);
        if (Math.hypot(pt.x - sample.x, pt.y - sample.y) < tn.radius + extraPad) return true;
      }
    }
  }
  if (ctx.seesaws.length > 0) {
    for (const s of ctx.seesaws) {
      if (
        Math.hypot(pt.x - s.config.pivot.x, pt.y - s.config.pivot.y) <
        s.config.armLength + s.config.padRadius + extraPad
      ) {
        return true;
      }
    }
  }
  return false;
}

// -----------------------------------------------------------------------------
// Breakable Mystery Blind Boxes
// -----------------------------------------------------------------------------

export function updateBreakableBoxes(ctx: CoreContext, dt: number): void {
  const rawMax = Math.max(0, Math.round(ctx.config.maxBreakableBoxes));
  const hasCatLofts = hasCatLoftTops(ctx);
  const hasKitchenHigh = hasKitchenHighPerches(ctx);
  const hasPlaygroundHigh = hasPlaygroundHighPerches(ctx);
  const maxBoxes = ctx.arena.waterpark?.whirlpool
    ? rawMax > 0
      ? Math.min(rawMax + 1, ctx.arena.size === 'large' ? 5 : 4)
      : 0
    : ctx.arena.waterpark
      ? Math.min(
          rawMax,
          ctx.arena.size === 'large' ? WATERPARK.crates.maxLarge : WATERPARK.crates.maxSmall
        )
      : ctx.arena.treehouse && rawMax > 0
        ? Math.min(4, rawMax + 1)
        : (hasCatLofts || hasKitchenHigh || hasPlaygroundHigh) && rawMax > 0
          ? rawMax + 2
          : rawMax;
  if (maxBoxes > 0) {
    ctx.boxSpawnTimer -= dt;
    if (ctx.boxSpawnTimer <= 0) {
      ctx.boxSpawnTimer = Math.max(
        2,
        ctx.arena.waterpark?.whirlpool
          ? 9.5
          : ctx.arena.waterpark
            ? WATERPARK.crates.spawnInterval
            : ctx.config.boxSpawnInterval
      );
      if (ctx.boxes.length < maxBoxes) {
        const loftBoxes = hasCatLofts
          ? ctx.boxes.filter((b) => (b.z ?? 0) >= 80).length
          : 0;
        const kitchenHighBoxes = hasKitchenHigh
          ? ctx.boxes.filter((b) => (b.z ?? 0) >= 160).length
          : 0;
        const playgroundHighBoxes = hasPlaygroundHigh
          ? ctx.boxes.filter((b) => (b.z ?? 0) >= 85).length
          : 0;
        if (ctx.arena.treehouse) {
          // On Treehouse Park, Mystery Blind Boxes spawn exclusively on the 4 canopy corner perches!
          trySpawnCanopyBox(ctx);
        } else if (hasCatLofts && loftBoxes < 2 && ctx.rand() < 0.55 && trySpawnCatLoftBox(ctx)) {
          // Spawned on an open two-tier cat loft perch
        } else if (
          hasKitchenHigh &&
          kitchenHighBoxes < 2 &&
          ctx.rand() < 0.5 &&
          trySpawnKitchenHighBox(ctx)
        ) {
          // Spawned on an open Kitchen pantry/fridge high perch
        } else if (
          hasPlaygroundHigh &&
          playgroundHighBoxes < 3 &&
          ctx.rand() < 0.55 &&
          trySpawnPlaygroundHighBox(ctx)
        ) {
          // Spawned on an open Purr Playground high perch
        } else {
          trySpawnBreakableBox(ctx);
        }
      }
    }
  }

  for (const box of ctx.boxes) {
    box.spawnAnimTimer = Math.max(0, box.spawnAnimTimer - dt);
    box.pulsePhase += dt * 2.8;
  }
}

/**
 * Fair opening layout: a mirrored pair on one flank (one box each side of the room) plus a
 * contested box on the center line, up on low central furniture when there is some.
 */
export function spawnOpeningBoxes(ctx: CoreContext): void {
  // Treehouse Park places all Mystery Blind Boxes exclusively on the 4 canopy corner perches (in spawnInitialTreehouseSprings).
  if (ctx.arena.treehouse) return;
  const { width, height } = ctx.arena;
  const cx = width / 2;
  const add = (pos: Vec2, z?: number) => {
    ctx.boxes.push({
      id: ctx.allocEntityId(),
      pos,
      z,
      radius: BOX_RADIUS,
      angle: (ctx.visualRand() - 0.5) * 0.55,
      spawnAnimTimer: 0.3,
      pulsePhase: ctx.visualRand() * Math.PI * 2,
    });
  };

  const raised = ctx.furnitureSurfaces.filter(
    (s) => Math.abs(s.obs.x + s.obs.w / 2 - cx) < 30 && s.surfaceHeight <= 60
  );
  const surf = raised[Math.floor(ctx.rand() * raised.length)];
  const spot = surf
    ? [0, -70, 70, -110, 110]
        .map((dx) => ({ x: cx + dx, y: surf.obs.y + surf.obs.h / 2 }))
        .find((pos) =>
          ctx.kitchenItems.every((k) => Math.hypot(k.home.x - pos.x, k.home.y - pos.y) > 44)
        )
    : undefined;
  if (surf && spot) {
    add(spot, surf.surfaceHeight);
  } else {
    for (let attempt = 0; attempt < 60; attempt++) {
      const pos = { x: cx, y: 82 + ctx.rand() * (height - 164) };
      if (!isOpenBoxSpot(ctx, pos)) continue;
      add(pos);
      break;
    }
  }

  const topLane = ctx.rand() < 0.5;
  for (let attempt = 0; attempt < 90; attempt++) {
    const y =
      attempt < 60
        ? topLane
          ? 82 + ctx.rand() * (height * 0.36 - 82)
          : height * 0.66 + ctx.rand() * (height * 0.34 - 82)
        : 82 + ctx.rand() * (height - 164);
    const left = { x: width * (0.16 + ctx.rand() * 0.22), y };
    const right = { x: width - left.x, y };
    if (!isOpenBoxSpot(ctx, left) || !isOpenBoxSpot(ctx, right)) continue;
    add(left);
    add(right);
    break;
  }
}

function isOpenBoxSpot(ctx: CoreContext, pos: Vec2): boolean {
  const near = (other: Vec2, min: number) => Math.hypot(other.x - pos.x, other.y - pos.y) < min;
  return !(
    outsideArena(ctx.arena, pos, 36) ||
    ctx.arena.obstacles.some((obs) => circleIntersectsRect(pos, BOX_RADIUS + 26, obs)) ||
    ctx.players.some((p) => near(p.pos, 170)) ||
    ctx.bombs.some((b) => near(b.pos, BOMB_RADIUS + BOX_RADIUS + 30)) ||
    ctx.treats.some((t) => near(t.pos, TREAT_RADIUS + BOX_RADIUS + 30)) ||
    ctx.boxes.some((b) => near(b.pos, 125)) ||
    isNearFeeder(ctx, pos, BOX_RADIUS + 46)
  );
}

export function trySpawnBreakableBox(ctx: CoreContext): BreakableBoxEntity | null {
  const pad = 82;
  const shower = ctx.arena.bath?.shower;
  const showerClear = BOX_RADIUS + 26 + 6;
  const bathGambleRoll = shower ? ctx.rand() : 1;
  const tryShower =
    !!shower &&
    bathGambleRoll < SHOWER_BOX_CHANCE &&
    !ctx.boxes.some((bx) => bx.pos.x < shower.x + shower.w && bx.pos.y < shower.y + shower.h);
  const tryEastBathNook =
    !!shower &&
    !tryShower &&
    bathGambleRoll < SHOWER_BOX_CHANCE * 2 &&
    !ctx.boxes.some((bx) => bx.pos.x > ctx.arena.width - 280 && bx.pos.y < 380);

  const wh = ctx.arena.waterpark?.whirlpool;
  let whTargetTier: 1 | 2 | 3 | null = null;
  if (wh) {
    const tier3Count = ctx.boxes.filter((b) => (b.rewardTier ?? 1) === 3).length;
    const tier2Count = ctx.boxes.filter((b) => (b.rewardTier ?? 1) === 2).length;
    if (tier3Count < 1) {
      whTargetTier = 3;
    } else if (tier2Count < 2) {
      whTargetTier = 2;
    } else {
      const roll = ctx.rand();
      whTargetTier = roll < 0.38 ? 3 : roll < 0.8 ? 2 : 1;
    }
  }

  for (let attempt = 0; attempt < 55; attempt++) {
    let candidate: Vec2;
    if (tryShower && shower && attempt < 20) {
      candidate = {
        x: shower.x + showerClear + ctx.rand() * Math.max(0, shower.w - showerClear * 2),
        y: shower.y + showerClear + ctx.rand() * Math.max(0, shower.h - showerClear * 2),
      };
    } else if (tryEastBathNook && attempt < 20) {
      candidate = {
        x: ctx.arena.width - 260 + ctx.rand() * 170,
        y: 215 + ctx.rand() * 145,
      };
    } else if (wh && whTargetTier !== null && attempt < 36) {
      const ang = ctx.rand() * Math.PI * 2;
      let minR: number;
      let maxR: number;
      if (whTargetTier === 3) {
        minR = wh.eyeRadius + 40;
        maxR = Math.max(minR + 24, wh.innerRadius - 12);
      } else if (whTargetTier === 2) {
        minR = wh.innerRadius + 24;
        maxR = Math.max(minR + 30, wh.midRadius + 22);
      } else {
        minR = wh.midRadius + 45;
        maxR = wh.outerRadius + 45;
      }
      const r = minR + ctx.rand() * (maxR - minR);
      candidate = {
        x: wh.center.x + Math.cos(ang) * r,
        y: wh.center.y + Math.sin(ang) * r,
      };
    } else {
      candidate = {
        x: pad + ctx.rand() * (ctx.arena.width - pad * 2),
        y: pad + ctx.rand() * (ctx.arena.height - pad * 2),
      };
    }
    if (outsideArena(ctx.arena, candidate, 36)) continue;

    const hitsObstacle = ctx.arena.obstacles.some((obs) =>
      circleIntersectsRect(candidate, BOX_RADIUS + 26, obs)
    );
    if (hitsObstacle) continue;

    const nearPlayer = ctx.players.some(
      (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 115
    );
    if (nearPlayer) continue;

    const nearBomb = ctx.bombs.some(
      (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS + BOX_RADIUS + 30
    );
    if (nearBomb) continue;

    const nearTreat = ctx.treats.some(
      (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < TREAT_RADIUS + BOX_RADIUS + 30
    );
    if (nearTreat) continue;

    const nearBox = ctx.boxes.some(
      (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < 125
    );
    if (nearBox) continue;

    const nearTome = ctx.tomes.some(
      (tm) => Math.hypot(tm.pos.x - candidate.x, tm.pos.y - candidate.y) < 75
    );
    if (nearTome) continue;
    if (isNearFeeder(ctx, candidate, BOX_RADIUS + 46)) continue;
    if (
      ctx.arena.waterpark &&
      !ctx.waterPark.isSpotClearForBox(candidate, Boolean(wh && whTargetTier === 3))
    ) {
      continue;
    }

    const rewardTier = wh ? getWhirlpoolRewardTier(ctx.arena, candidate) : undefined;
    const box: BreakableBoxEntity = {
      id: ctx.allocEntityId(),
      pos: candidate,
      radius: rewardTier === 3 ? BOX_RADIUS + 5 : rewardTier === 2 ? BOX_RADIUS + 2 : BOX_RADIUS,
      angle: (ctx.visualRand() - 0.5) * 0.55,
      spawnAnimTimer: 0.3,
      pulsePhase: ctx.visualRand() * Math.PI * 2,
      rewardTier,
    };
    ctx.boxes.push(box);
    return box;
  }
  return null;
}

function rollRandomBuff(ctx: CoreContext): CatBuffKind {
  const buffs: readonly CatBuffKind[] = ['zoomies', 'nine-lives', 'healing-pack', 'mega-shot'];
  return buffs[Math.floor(ctx.rand() * buffs.length)];
}

function tryGrantPropBuff(ctx: CoreContext, recipient?: PlayerState): CatBuffKind | null {
  if (!recipient || recipient.hp <= 0) return null;
  const chance = Math.max(0, Math.min(100, ctx.config.tomeDropChancePct));
  if (ctx.rand() * 100 >= chance) return null;
  const buff = rollRandomBuff(ctx);
  grantTomeBuff(ctx, recipient.id, buff);
  return buff;
}

export function breakBox(
  ctx: CoreContext,
  box: BreakableBoxEntity,
  attacker?: PlayerState
): void {
  const idx = ctx.boxes.findIndex((b) => b.id === box.id);
  if (idx === -1) return;
  ctx.boxes.splice(idx, 1);

  const tier = (box.rewardTier ?? 1) as 1 | 2 | 3;
  const zPos =
    box.z !== undefined
      ? box.z + 12
      : ctx.arena.waterpark
        ? getWaterElevation(ctx.arena, box.pos, ctx.waterPark.whirlpoolState) + 12
        : 12;

  if (attacker && attacker.hp > 0) ctx.addSkillMeter(attacker, BREAK_SKILL_GAIN);

  let grantedBuff: CatBuffKind | null = null;
  if (tier >= 2 && attacker && attacker.hp > 0) {
    grantedBuff = ctx.waterPark.grantWhirlpoolTierBoxReward(attacker, tier as 2 | 3);
  } else {
    grantedBuff = tryGrantPropBuff(ctx, attacker);
  }

  ctx.emit({ type: 'box-break', pos: box.pos, z: zPos, tier, attacker, grantedBuff });
}

// -----------------------------------------------------------------------------
// Pushable Furniture Props (Water Cup, TV Remote, Coffee Mug)
// -----------------------------------------------------------------------------

export function updatePushableProps(ctx: CoreContext, dt: number): void {
  const rawMaxProps = Math.max(0, Math.round(ctx.config.maxPushableProps));
  const hasCatLofts = hasCatLoftTops(ctx);
  const hasKitchenHigh = hasKitchenHighPerches(ctx);
  const hasPlaygroundHigh = hasPlaygroundHighPerches(ctx);
  const maxProps =
    (hasKitchenHigh || hasPlaygroundHigh) && rawMaxProps > 0
      ? rawMaxProps + 2
      : hasCatLofts && rawMaxProps > 0
        ? rawMaxProps + 1
        : rawMaxProps;
  if (maxProps > 0 && ctx.furnitureSurfaces.length > 0) {
    ctx.propSpawnTimer -= dt;
    if (ctx.propSpawnTimer <= 0) {
      ctx.propSpawnTimer = Math.max(2, ctx.config.propSpawnInterval);
      if (ctx.pushableProps.length < maxProps) {
        const kitchenHighProps = hasKitchenHigh
          ? ctx.pushableProps.filter((p) => p.state === 'on-surface' && p.z >= 160).length
          : 0;
        const playgroundHighProps = hasPlaygroundHigh
          ? ctx.pushableProps.filter((p) => p.state === 'on-surface' && p.z >= 85).length
          : 0;
        if (hasCatLofts && ctx.rand() < 0.5 && trySpawnCatLoftProp(ctx)) {
          // Spawned a knockable prop up on an open cat loft perch
        } else if (
          hasKitchenHigh &&
          kitchenHighProps < 2 &&
          ctx.rand() < 0.5 &&
          trySpawnKitchenHighProp(ctx)
        ) {
          // Spawned a knockable prop up on an open Kitchen pantry/fridge high perch
        } else if (
          hasPlaygroundHigh &&
          playgroundHighProps < 3 &&
          ctx.rand() < 0.55 &&
          trySpawnPlaygroundHighProp(ctx)
        ) {
          // Spawned a knockable prop up on an open Purr Playground high perch
        } else {
          trySpawnPushableProp(ctx);
        }
      }
    }
  }

  const toShatter: PushablePropEntity[] = [];

  for (const prop of ctx.pushableProps) {
    prop.spawnAnimTimer = Math.max(0, prop.spawnAnimTimer - dt);
    prop.hitFlashTimer = Math.max(0, prop.hitFlashTimer - dt);
    prop.pulsePhase += dt * 3.1;

    const surf = ctx.furnitureSurfaces.find((s) => s.obstacleIndex === prop.surfaceIndex);

    if (prop.state === 'on-surface' && surf) {
      prop.pos.x += prop.vel.x * dt;
      prop.pos.y += prop.vel.y * dt;

      const slideDrag = Math.exp(-3.1 * dt);
      prop.vel.x *= slideDrag;
      prop.vel.y *= slideDrag;
      if (Math.hypot(prop.vel.x, prop.vel.y) < 4) {
        prop.vel.x = 0;
        prop.vel.y = 0;
      }

      if (prop.z > surf.surfaceHeight || Math.abs(prop.vz) > 1) {
        prop.z += prop.vz * dt;
        prop.vz -= 1100 * dt;
        if (prop.z <= surf.surfaceHeight) {
          prop.z = surf.surfaceHeight;
          prop.vz = Math.abs(prop.vz) > 95 ? -prop.vz * 0.22 : 0;
        }
      } else {
        prop.z = surf.surfaceHeight;
      }

      prop.angle = normalizeAngle(prop.angle + prop.spinRate * dt);
      prop.spinRate *= Math.exp(-5.0 * dt);
      prop.tiltX *= Math.exp(-8.0 * dt);
      prop.tiltZ *= Math.exp(-8.0 * dt);

      const edgeInfo = getNearestOpenEdgeDir(surf, prop.pos);
      const blockedMargin = 16;
      let hitBlocked = false;

      if (!surf.openWest && prop.pos.x < surf.playMinX + blockedMargin) {
        prop.pos.x = surf.playMinX + blockedMargin;
        if (prop.vel.x < 0) prop.vel.x = Math.abs(prop.vel.x) * 0.72 + 95;
        hitBlocked = true;
      }
      if (!surf.openEast && prop.pos.x > surf.playMaxX - blockedMargin) {
        prop.pos.x = surf.playMaxX - blockedMargin;
        if (prop.vel.x > 0) prop.vel.x = -Math.abs(prop.vel.x) * 0.72 - 95;
        hitBlocked = true;
      }
      if (!surf.openNorth && prop.pos.y < surf.playMinY + blockedMargin) {
        prop.pos.y = surf.playMinY + blockedMargin;
        if (prop.vel.y < 0) prop.vel.y = Math.abs(prop.vel.y) * 0.72 + 95;
        hitBlocked = true;
      }
      if (!surf.openSouth && prop.pos.y > surf.playMaxY - blockedMargin) {
        prop.pos.y = surf.playMaxY - blockedMargin;
        if (prop.vel.y > 0) prop.vel.y = -Math.abs(prop.vel.y) * 0.72 - 95;
        hitBlocked = true;
      }

      if (hitBlocked) {
        prop.vel.x += edgeInfo.dir.x * 145;
        prop.vel.y += edgeInfo.dir.y * 145;
        prop.vz = Math.max(prop.vz, 75);
        ctx.emit({ type: 'prop-edge-nudge', pos: prop.pos, z: prop.z });
      }

      let dropDirX = 0;
      let dropDirY = 0;
      if (surf.obs.shape === 'ellipse' && !onFootprint(prop.pos, surf.obs, 2)) {
        dropDirX = edgeInfo.dir.x;
        dropDirY = edgeInfo.dir.y;
      } else if (surf.openNorth && prop.pos.y < surf.obs.y - 2) dropDirY = -1;
      else if (surf.openSouth && prop.pos.y > surf.obs.y + surf.obs.h + 2) dropDirY = 1;
      else if (surf.openWest && prop.pos.x < surf.obs.x - 2) dropDirX = -1;
      else if (surf.openEast && prop.pos.x > surf.obs.x + surf.obs.w + 2) dropDirX = 1;

      if (dropDirX !== 0 || dropDirY !== 0) {
        prop.state = 'falling';
        const outwardSpd = prop.vel.x * dropDirX + prop.vel.y * dropDirY;
        if (outwardSpd < 135) {
          const boost = 135 - outwardSpd;
          prop.vel.x += dropDirX * boost;
          prop.vel.y += dropDirY * boost;
        }
        prop.vz = Math.max(prop.vz, 65);
        if (Math.abs(prop.spinRate) < 5) {
          prop.spinRate = (ctx.visualRand() < 0.5 ? -1 : 1) * 9.5;
        }
      } else {
        prop.nearestEdgeDir = getNearestOpenEdgeDir(surf, prop.pos).dir;
      }
    } else {
      const fallDrag = Math.exp(-2.6 * dt);
      prop.vel.x *= fallDrag;
      prop.vel.y *= fallDrag;
      prop.pos.x += prop.vel.x * dt;
      prop.pos.y += prop.vel.y * dt;

      for (const obs of ctx.arena.obstacles) {
        if (obs.jumpable) continue;
        resolveCircleRectCollision(prop.pos, prop.vel, prop.radius, obs);
      }

      prop.vz -= 1380 * dt;
      prop.z += prop.vz * dt;
      prop.angle = normalizeAngle(prop.angle + prop.spinRate * dt);
      prop.tiltX += 8.8 * dt;
      prop.tiltZ += 6.4 * dt;

      if (prop.z <= 0) {
        prop.z = 0;
        toShatter.push(prop);
      }
    }
  }

  for (const prop of toShatter) {
    shatterPushableProp(ctx, prop);
  }
}

export function trySpawnPushableProp(ctx: CoreContext): PushablePropEntity | null {
  const normalSurfaces = ctx.furnitureSurfaces.filter(
    (surf) => surf.obs.prop !== 'pantry' && surf.obs.prop !== 'fridge'
  );
  if (normalSurfaces.length === 0) return null;

  const surfaceCounts = normalSurfaces.map((surf) => ({
    surf,
    count: ctx.pushableProps.filter((p) => p.surfaceIndex === surf.obstacleIndex).length,
    jitter: ctx.rand(),
  }));

  const surfaceRank = (prop?: string) =>
    prop === 'coffee-table' || prop === 'dining-table' || prop === 'picnic-table'
      ? 0
      : prop === 'sofa-main' || prop === 'plush-bed'
        ? 1
        : prop === 'cat-loft-top' ||
            prop === 'pantry' ||
            prop === 'fridge' ||
            prop === 'loft-deck' ||
            prop === 'cat-tree-top' ||
            prop === 'sky-perch'
          ? 3
          : 2;
  surfaceCounts.sort((a, b) => {
    if (a.count !== b.count) return a.count - b.count;
    const ra = surfaceRank(a.surf.obs.prop);
    const rb = surfaceRank(b.surf.obs.prop);
    if (ra !== rb) return ra - rb;
    return a.jitter - b.jitter;
  });

  const kinds =
    ctx.arena.id === 'kitchen' ||
    ctx.arena.id === 'playground' ||
    ctx.arena.bath ||
    ctx.arena.backyard ||
    ctx.arena.treehouse
      ? PUSHABLE_PROP_KINDS.filter((kind) => kind !== 'remote')
      : PUSHABLE_PROP_KINDS;
  const kindCounts = new Map<PushablePropKind, number>();
  for (const k of kinds) kindCounts.set(k, 0);
  for (const p of ctx.pushableProps) {
    kindCounts.set(p.kind, (kindCounts.get(p.kind) ?? 0) + 1);
  }
  const minKindCount = Math.min(...kindCounts.values());
  const candidateKinds = kinds.filter((k) => (kindCounts.get(k) ?? 0) === minKindCount);
  const kind = candidateKinds[Math.floor(ctx.rand() * candidateKinds.length)];

  for (const { surf } of surfaceCounts) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const candidate: Vec2 = {
        x: surf.spawnMinX + ctx.rand() * (surf.spawnMaxX - surf.spawnMinX),
        y: surf.spawnMinY + ctx.rand() * (surf.spawnMaxY - surf.spawnMinY),
      };

      if (surf.obs.shape === 'ellipse' && !onFootprint(candidate, surf.obs, -PUSHABLE_PROP_RADIUS)) {
        continue;
      }
      if (
        ctx.kitchenItems.some(
          (item) => Math.hypot(item.home.x - candidate.x, item.home.y - candidate.y) < 58
        )
      ) {
        continue;
      }
      const nearProp = ctx.pushableProps.some(
        (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 58
      );
      if (nearProp) continue;
      const nearRaisedBox = ctx.boxes.some(
        (b) => b.z !== undefined && Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 64
      );
      if (nearRaisedBox) continue;

      const nearRaisedSpring = ctx.darts.some(
        (d) =>
          d.grounded &&
          d.collectible &&
          Math.abs(d.z - surf.surfaceHeight) < 20 &&
          Math.hypot(d.pos.x - candidate.x, d.pos.y - candidate.y) < 52
      );
      if (nearRaisedSpring) continue;

      const nearPlayer = ctx.players.some(
        (p) => p.z > 20 && Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 52
      );
      if (nearPlayer) continue;

      const edgeInfo = getNearestOpenEdgeDir(surf, candidate);
      const prop: PushablePropEntity = {
        id: ctx.allocEntityId(),
        kind,
        surfaceIndex: surf.obstacleIndex,
        pos: candidate,
        vel: { x: 0, y: 0 },
        z: surf.surfaceHeight,
        vz: 0,
        angle: ctx.visualRand() * Math.PI * 2,
        tiltX: 0,
        tiltZ: 0,
        spinRate: 0,
        radius: PUSHABLE_PROP_RADIUS,
        state: 'on-surface',
        swatCount: 0,
        lastSwattedBy: null,
        hitFlashTimer: 0,
        spawnAnimTimer: 0.3,
        pulsePhase: ctx.visualRand() * Math.PI * 2,
        nearestEdgeDir: edgeInfo.dir,
      };
      ctx.pushableProps.push(prop);
      return prop;
    }
  }
  return null;
}

// -----------------------------------------------------------------------------
// Two-Tier Cat Loft High-Ground Random Loot (Mystery Box / Toy Spring / Pushable Prop)
// -----------------------------------------------------------------------------

export function hasCatLoftTops(ctx: CoreContext): boolean {
  return ctx.arena.obstacles.some(
    (o) => o.prop === 'cat-loft-top' && o.jumpable && o.surfaceHeight !== undefined
  );
}

function getFreeCatLoftTops(ctx: CoreContext): RectObstacle[] {
  return ctx.arena.obstacles.filter((obs) => {
    if (obs.prop !== 'cat-loft-top' || !obs.jumpable || obs.surfaceHeight === undefined) {
      return false;
    }
    const cx = obs.x + obs.w * 0.5;
    const cy = obs.y + obs.h * 0.5;
    const z = obs.surfaceHeight;
    const hasBox = ctx.boxes.some(
      (b) => Math.abs((b.z ?? 0) - z) < 24 && Math.hypot(b.pos.x - cx, b.pos.y - cy) < 64
    );
    if (hasBox) return false;
    const hasProp = ctx.pushableProps.some(
      (p) =>
        p.state === 'on-surface' &&
        Math.abs(p.z - z) < 24 &&
        Math.hypot(p.pos.x - cx, p.pos.y - cy) < 64
    );
    if (hasProp) return false;
    const hasSpring = ctx.darts.some(
      (d) =>
        d.grounded &&
        d.collectible &&
        Math.abs(d.z - z) < 24 &&
        Math.hypot(d.pos.x - cx, d.pos.y - cy) < 64
    );
    if (hasSpring) return false;
    const hasCat = ctx.players.some(
      (p) => p.hp > 0 && Math.abs(p.z - z) < 28 && Math.hypot(p.pos.x - cx, p.pos.y - cy) < 50
    );
    return !hasCat;
  });
}

function pickPropKindForLoft(ctx: CoreContext): PushablePropKind {
  const kinds =
    ctx.arena.id === 'kitchen' ||
    ctx.arena.id === 'playground' ||
    ctx.arena.bath ||
    ctx.arena.backyard ||
    ctx.arena.treehouse
      ? PUSHABLE_PROP_KINDS.filter((kind) => kind !== 'remote')
      : PUSHABLE_PROP_KINDS;
  const counts = new Map<PushablePropKind, number>();
  for (const k of kinds) counts.set(k, 0);
  for (const p of ctx.pushableProps) counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
  const minCount = Math.min(...counts.values());
  const candidates = kinds.filter((k) => (counts.get(k) ?? 0) === minCount);
  return candidates[Math.floor(ctx.rand() * candidates.length)];
}

function spawnBoxOnCatLoft(ctx: CoreContext, perch: RectObstacle): BreakableBoxEntity {
  const z = perch.surfaceHeight ?? 94;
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

function spawnSpringOnCatLoft(ctx: CoreContext, perch: RectObstacle): DartProjectile {
  const z = perch.surfaceHeight ?? 94;
  const pos = { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 };
  const ownerId: PlayerId = Math.floor(ctx.rand() * Math.max(1, ctx.players.length));
  const spring: DartProjectile = {
    id: ctx.allocEntityId(),
    ownerId,
    color: ctx.players[ownerId]?.color ?? '#ffd166',
    pos,
    z: z + 10,
    vz: 110,
    targetZ: z,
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
  ctx.emit({ type: 'spring-flop', pos, z: z + 10, spawnSparkle: true });
  return spring;
}

function spawnPropOnCatLoft(
  ctx: CoreContext,
  perch: RectObstacle,
  kindOverride?: PushablePropKind
): PushablePropEntity | null {
  const surf = ctx.furnitureSurfaces.find((s) => s.obs === perch);
  if (!surf) return null;
  const pos: Vec2 = {
    x: (surf.spawnMinX + surf.spawnMaxX) * 0.5,
    y: (surf.spawnMinY + surf.spawnMaxY) * 0.5,
  };
  const edgeInfo = getNearestOpenEdgeDir(surf, pos);
  const prop: PushablePropEntity = {
    id: ctx.allocEntityId(),
    kind: kindOverride ?? pickPropKindForLoft(ctx),
    surfaceIndex: surf.obstacleIndex,
    pos,
    vel: { x: 0, y: 0 },
    z: surf.surfaceHeight,
    vz: 0,
    angle: ctx.visualRand() * Math.PI * 2,
    tiltX: 0,
    tiltZ: 0,
    spinRate: 0,
    radius: PUSHABLE_PROP_RADIUS,
    state: 'on-surface',
    swatCount: 0,
    lastSwattedBy: null,
    hitFlashTimer: 0,
    spawnAnimTimer: 0.3,
    pulsePhase: ctx.visualRand() * Math.PI * 2,
    nearestEdgeDir: edgeInfo.dir,
  };
  ctx.pushableProps.push(prop);
  return prop;
}

export function trySpawnCatLoftBox(ctx: CoreContext): BreakableBoxEntity | null {
  const free = getFreeCatLoftTops(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnBoxOnCatLoft(ctx, perch);
}

export function trySpawnCatLoftSpring(ctx: CoreContext): DartProjectile | null {
  const free = getFreeCatLoftTops(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnSpringOnCatLoft(ctx, perch);
}

export function trySpawnCatLoftProp(ctx: CoreContext): PushablePropEntity | null {
  const free = getFreeCatLoftTops(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnPropOnCatLoft(ctx, perch);
}

/**
 * Populates Living Room two-tier `cat-loft-top` perches at round start with randomized loot
 * (Mystery Blind Box, Toy Spring, or knockable Pushable Prop) to incentivize climbing high ground.
 * Mirrored wing lofts always share the same loot kind for fair team symmetry.
 */
export function spawnInitialCatLoftLoot(ctx: CoreContext): void {
  const lofts = getFreeCatLoftTops(ctx);
  if (lofts.length === 0) return;

  type LoftLootKind = 'box' | 'spring' | 'prop';
  const available: LoftLootKind[] = ['spring'];
  if (ctx.config.maxBreakableBoxes > 0) available.push('box');
  if (ctx.config.maxPushableProps > 0) available.push('prop');

  const arenaCx = ctx.arena.width * 0.5;
  const centerLofts = lofts.filter((o) => Math.abs(o.x + o.w * 0.5 - arenaCx) < 20);
  const wingLofts = lofts.filter((o) => Math.abs(o.x + o.w * 0.5 - arenaCx) >= 20);

  const spawnKind = (perch: RectObstacle, kind: LoftLootKind, propKind?: PushablePropKind) => {
    if (kind === 'box') spawnBoxOnCatLoft(ctx, perch);
    else if (kind === 'spring') spawnSpringOnCatLoft(ctx, perch);
    else spawnPropOnCatLoft(ctx, perch, propKind);
  };

  let wingChoice: LoftLootKind | null = null;
  if (wingLofts.length > 0) {
    wingChoice = available[Math.floor(ctx.rand() * available.length)];
    const sharedPropKind = wingChoice === 'prop' ? pickPropKindForLoft(ctx) : undefined;
    for (const perch of wingLofts) {
      spawnKind(perch, wingChoice, sharedPropKind);
    }
  }

  for (const perch of centerLofts) {
    // Prefer a distinct loot type on the center loft when multiple kinds are enabled so rounds feel varied
    const others = wingChoice && available.length > 1 ? available.filter((k) => k !== wingChoice) : available;
    const pool = ctx.rand() < 0.75 ? others : available;
    const choice = pool[Math.floor(ctx.rand() * pool.length)];
    spawnKind(perch, choice);
  }
}

// -----------------------------------------------------------------------------
// Sunny Kitchen Pantry & Fridge High-Perch Random Loot (Mystery Box / Pushable Prop)
// -----------------------------------------------------------------------------

function isKitchenHighPerch(obs: RectObstacle): boolean {
  return (
    (obs.prop === 'pantry' || obs.prop === 'fridge') &&
    Boolean(obs.jumpable) &&
    obs.surfaceHeight !== undefined
  );
}

export function hasKitchenHighPerches(ctx: CoreContext): boolean {
  return ctx.arena.id === 'kitchen' && ctx.arena.obstacles.some(isKitchenHighPerch);
}

function getFreeKitchenHighPerches(ctx: CoreContext): RectObstacle[] {
  if (ctx.arena.id !== 'kitchen') return [];
  return ctx.arena.obstacles.filter((obs) => {
    if (!isKitchenHighPerch(obs) || obs.surfaceHeight === undefined) return false;
    const cx = obs.x + obs.w * 0.5;
    const cy = obs.y + obs.h * 0.5;
    const z = obs.surfaceHeight;
    const hasBox = ctx.boxes.some(
      (b) => Math.abs((b.z ?? 0) - z) < 28 && Math.hypot(b.pos.x - cx, b.pos.y - cy) < 68
    );
    if (hasBox) return false;
    const hasProp = ctx.pushableProps.some(
      (p) =>
        p.state === 'on-surface' &&
        Math.abs(p.z - z) < 28 &&
        Math.hypot(p.pos.x - cx, p.pos.y - cy) < 68
    );
    if (hasProp) return false;
    const hasCat = ctx.players.some(
      (p) => p.hp > 0 && Math.abs(p.z - z) < 32 && Math.hypot(p.pos.x - cx, p.pos.y - cy) < 52
    );
    return !hasCat;
  });
}

function spawnBoxOnKitchenHigh(ctx: CoreContext, perch: RectObstacle): BreakableBoxEntity {
  const z = perch.surfaceHeight ?? 183;
  const box: BreakableBoxEntity = {
    id: ctx.allocEntityId(),
    pos: { x: perch.x + perch.w * 0.5, y: perch.y + perch.h * 0.5 + 4 },
    z,
    radius: BOX_RADIUS,
    angle: (ctx.visualRand() - 0.5) * 0.5,
    spawnAnimTimer: 0.3,
    pulsePhase: ctx.visualRand() * Math.PI * 2,
  };
  ctx.boxes.push(box);
  return box;
}

export function trySpawnKitchenHighBox(ctx: CoreContext): BreakableBoxEntity | null {
  const free = getFreeKitchenHighPerches(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnBoxOnKitchenHigh(ctx, perch);
}

export function trySpawnKitchenHighProp(
  ctx: CoreContext,
  kindOverride?: PushablePropKind
): PushablePropEntity | null {
  const free = getFreeKitchenHighPerches(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnPropOnCatLoft(ctx, perch, kindOverride);
}

/**
 * Populates Sunny Kitchen's tall `pantry` (z=187) and `fridge` (z=183) crowns at round start with
 * randomized Mystery Blind Boxes or knockable props (water-cup / coffee-mug) to reward climbing
 * the north counters. Both crowns mirror the same loot category at round start for Red/Blue fairness.
 */
export function spawnInitialKitchenHighLoot(ctx: CoreContext): void {
  const perches = getFreeKitchenHighPerches(ctx);
  if (perches.length === 0) return;

  type HighLootKind = 'box' | 'prop';
  const available: HighLootKind[] = [];
  if (ctx.config.maxBreakableBoxes > 0) available.push('box');
  if (ctx.config.maxPushableProps > 0) available.push('prop');
  if (available.length === 0) return;

  const choice = available[Math.floor(ctx.rand() * available.length)];
  const sharedPropKind = choice === 'prop' ? pickPropKindForLoft(ctx) : undefined;
  for (const perch of perches) {
    if (choice === 'box') spawnBoxOnKitchenHigh(ctx, perch);
    else spawnPropOnCatLoft(ctx, perch, sharedPropKind);
  }
}

// -----------------------------------------------------------------------------
// Purr Playground High-Perch Random Loot (Toy Spring / Mystery Box / Pushable Prop)
// -----------------------------------------------------------------------------

function isPlaygroundHighPerch(obs: RectObstacle): boolean {
  return (
    (obs.prop === 'loft-deck' || obs.prop === 'cat-tree-top' || obs.prop === 'sky-perch') &&
    Boolean(obs.jumpable) &&
    obs.surfaceHeight !== undefined
  );
}

export function hasPlaygroundHighPerches(ctx: CoreContext): boolean {
  return ctx.arena.id === 'playground' && ctx.arena.obstacles.some(isPlaygroundHighPerch);
}

function playgroundPerchLootPos(ctx: CoreContext, perch: RectObstacle): Vec2 {
  const cx = perch.x + perch.w * 0.5;
  const cy = perch.y + perch.h * 0.5;
  if (perch.prop === 'loft-deck') {
    const sideShift = cx > ctx.arena.width * 0.5 ? 10 : -10;
    return { x: cx + sideShift, y: cy };
  }
  if (perch.prop === 'cat-tree-top') {
    const inwardShift = cx < ctx.arena.width * 0.5 ? 6 : -6;
    return { x: cx + inwardShift, y: cy + 8 };
  }
  if (perch.prop === 'sky-perch') {
    return { x: cx, y: cy + 8 };
  }
  return { x: cx, y: cy };
}

function getFreePlaygroundHighPerches(ctx: CoreContext): RectObstacle[] {
  if (ctx.arena.id !== 'playground') return [];
  return ctx.arena.obstacles.filter((obs) => {
    if (!isPlaygroundHighPerch(obs) || obs.surfaceHeight === undefined) return false;
    const pt = playgroundPerchLootPos(ctx, obs);
    const z = obs.surfaceHeight;
    const hasBox = ctx.boxes.some(
      (b) => Math.abs((b.z ?? 0) - z) < 28 && Math.hypot(b.pos.x - pt.x, b.pos.y - pt.y) < 68
    );
    if (hasBox) return false;
    const hasProp = ctx.pushableProps.some(
      (p) =>
        p.state === 'on-surface' &&
        Math.abs(p.z - z) < 28 &&
        Math.hypot(p.pos.x - pt.x, p.pos.y - pt.y) < 68
    );
    if (hasProp) return false;
    const hasSpring = ctx.darts.some(
      (d) =>
        d.grounded &&
        d.collectible &&
        Math.abs(d.z - z) < 28 &&
        Math.hypot(d.pos.x - pt.x, d.pos.y - pt.y) < 68
    );
    if (hasSpring) return false;
    const hasKitchen = ctx.kitchenItems.some(
      (k) =>
        k.state !== 'broken' &&
        Math.abs(k.z - z) < 28 &&
        Math.hypot(k.pos.x - pt.x, k.pos.y - pt.y) < 64
    );
    if (hasKitchen) return false;
    const hasCat = ctx.players.some(
      (p) => p.hp > 0 && Math.abs(p.z - z) < 32 && Math.hypot(p.pos.x - pt.x, p.pos.y - pt.y) < 52
    );
    return !hasCat;
  });
}

function spawnBoxOnPlaygroundHigh(ctx: CoreContext, perch: RectObstacle): BreakableBoxEntity {
  const z = perch.surfaceHeight ?? 94;
  const pos = playgroundPerchLootPos(ctx, perch);
  const box: BreakableBoxEntity = {
    id: ctx.allocEntityId(),
    pos,
    z,
    radius: BOX_RADIUS,
    angle: (ctx.visualRand() - 0.5) * 0.6,
    spawnAnimTimer: 0.3,
    pulsePhase: ctx.visualRand() * Math.PI * 2,
  };
  ctx.boxes.push(box);
  return box;
}

function spawnSpringOnPlaygroundHigh(ctx: CoreContext, perch: RectObstacle): DartProjectile {
  const z = perch.surfaceHeight ?? 94;
  const pos = playgroundPerchLootPos(ctx, perch);
  const ownerId: PlayerId = Math.floor(ctx.rand() * Math.max(1, ctx.players.length));
  const spring: DartProjectile = {
    id: ctx.allocEntityId(),
    ownerId,
    color: ctx.players[ownerId]?.color ?? '#ffd166',
    pos,
    z: z + 10,
    vz: 110,
    targetZ: z,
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
  ctx.emit({ type: 'spring-flop', pos, z: z + 10, spawnSparkle: true });
  return spring;
}

export function trySpawnPlaygroundHighBox(ctx: CoreContext): BreakableBoxEntity | null {
  const free = getFreePlaygroundHighPerches(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnBoxOnPlaygroundHigh(ctx, perch);
}

export function trySpawnPlaygroundHighSpring(ctx: CoreContext): DartProjectile | null {
  const free = getFreePlaygroundHighPerches(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnSpringOnPlaygroundHigh(ctx, perch);
}

export function trySpawnPlaygroundHighProp(
  ctx: CoreContext,
  kindOverride?: PushablePropKind
): PushablePropEntity | null {
  const free = getFreePlaygroundHighPerches(ctx);
  if (free.length === 0) return null;
  const perch = free[Math.floor(ctx.rand() * free.length)];
  return spawnPropOnCatLoft(ctx, perch, kindOverride);
}

/**
 * Populates Purr Playground's 3 symmetric pairs of elevated perches (`loft-deck` z=94,
 * `cat-tree-top` z=140, `sky-perch` z=192) at round start with randomized Toy Springs,
 * Mystery Blind Boxes, and knockable props (water-cup / coffee-mug) to reward climbing,
 * Express Tunnels, and Bouncy Hammock launches.
 */
export function spawnInitialPlaygroundHighLoot(ctx: CoreContext): void {
  const perches = getFreePlaygroundHighPerches(ctx);
  if (perches.length === 0) return;

  type HighLootKind = 'box' | 'spring' | 'prop';
  const available: HighLootKind[] = ['spring'];
  if (ctx.config.maxBreakableBoxes > 0) available.push('box');
  if (ctx.config.maxPushableProps > 0) available.push('prop');

  const groups: RectObstacle[][] = [
    perches.filter((o) => o.prop === 'loft-deck'),
    perches.filter((o) => o.prop === 'cat-tree-top'),
    perches.filter((o) => o.prop === 'sky-perch'),
  ].filter((g) => g.length > 0);

  // 75% of rounds shuffle all 3 loot types across the 3 elevation tiers for rich variety;
  // 25% roll each tier independently so occasional double-box / double-spring rounds happen too.
  const choices: HighLootKind[] = [];
  if (available.length >= 3 && groups.length === 3 && ctx.rand() < 0.75) {
    const shuffled = [...available];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    choices.push(...shuffled);
  } else {
    for (let i = 0; i < groups.length; i++) {
      choices.push(available[Math.floor(ctx.rand() * available.length)]);
    }
  }

  for (let i = 0; i < groups.length; i++) {
    const kind = choices[i];
    const sharedPropKind = kind === 'prop' ? pickPropKindForLoft(ctx) : undefined;
    for (const perch of groups[i]) {
      if (kind === 'box') spawnBoxOnPlaygroundHigh(ctx, perch);
      else if (kind === 'spring') spawnSpringOnPlaygroundHigh(ctx, perch);
      else spawnPropOnCatLoft(ctx, perch, sharedPropKind);
    }
  }
}

/** True if the cat is standing (or hovering) on top of the furniture piece holding this prop */
export function isCatOnPropSurface(
  ctx: CoreContext,
  cat: PlayerState,
  prop: PushablePropEntity
): boolean {
  const surf = ctx.furnitureSurfaces.find((s) => s.obstacleIndex === prop.surfaceIndex);
  if (!surf) return false;
  const obs = surf.obs;
  return cat.z >= surf.surfaceHeight - 4 && onFootprint(cat.pos, obs, JUMP_SUPPORT_EDGE_PAD);
}

export function swatPushableProp(
  ctx: CoreContext,
  prop: PushablePropEntity,
  attacker: PlayerState
): void {
  const surf = ctx.furnitureSurfaces.find((s) => s.obstacleIndex === prop.surfaceIndex);

  const pdx = prop.pos.x - attacker.pos.x;
  const pdy = prop.pos.y - attacker.pos.y;
  const pdist = Math.hypot(pdx, pdy) || 1;
  const fx = Math.cos(attacker.facingAngle);
  const fy = Math.sin(attacker.facingAngle);

  const underfoot = pdist < attacker.radius + prop.radius;
  let dirX = underfoot ? fx : (pdx / pdist) * 0.45 + fx * 0.55;
  let dirY = underfoot ? fy : (pdy / pdist) * 0.45 + fy * 0.55;
  const dirLen = Math.hypot(dirX, dirY) || 1;
  dirX /= dirLen;
  dirY /= dirLen;

  let swatSpeed = 335;

  if (surf) {
    const edgeInfo = getNearestOpenEdgeDir(surf, prop.pos);
    const pushesBlockedNorth = !surf.openNorth && dirY < -0.15;
    const pushesBlockedSouth = !surf.openSouth && dirY > 0.15;
    const pushesBlockedWest = !surf.openWest && dirX < -0.15;
    const pushesBlockedEast = !surf.openEast && dirX > 0.15;
    const pushesIntoBlocker =
      pushesBlockedNorth || pushesBlockedSouth || pushesBlockedWest || pushesBlockedEast;

    const dotOpen = dirX * edgeInfo.dir.x + dirY * edgeInfo.dir.y;

    if (prop.swatCount >= 1) {
      dirX = dirX * 0.18 + edgeInfo.dir.x * 0.82;
      dirY = dirY * 0.18 + edgeInfo.dir.y * 0.82;
      const nLen = Math.hypot(dirX, dirY) || 1;
      dirX /= nLen;
      dirY /= nLen;
      swatSpeed = Math.max(350, edgeInfo.dist * 3.5 + 185);
    } else if (pushesIntoBlocker || dotOpen < -0.25) {
      dirX = dirX * 0.25 + edgeInfo.dir.x * 0.75;
      dirY = dirY * 0.25 + edgeInfo.dir.y * 0.75;
      const nLen = Math.hypot(dirX, dirY) || 1;
      dirX /= nLen;
      dirY /= nLen;
      swatSpeed = Math.max(320, edgeInfo.dist * 2.8 + 150);
    } else if (dotOpen > 0.35) {
      dirX = dirX * 0.72 + edgeInfo.dir.x * 0.28;
      dirY = dirY * 0.72 + edgeInfo.dir.y * 0.28;
      const nLen = Math.hypot(dirX, dirY) || 1;
      dirX /= nLen;
      dirY /= nLen;
    }
  }

  prop.vel.x = dirX * swatSpeed;
  prop.vel.y = dirY * swatSpeed;
  prop.vz = 98;
  prop.spinRate = (ctx.visualRand() < 0.5 ? -1 : 1) * (8.5 + ctx.visualRand() * 5.5);
  prop.tiltX = (ctx.visualRand() - 0.5) * 0.5;
  prop.tiltZ = (ctx.visualRand() - 0.5) * 0.5;
  prop.hitFlashTimer = 0.18;
  prop.swatCount += 1;
  prop.lastSwattedBy = attacker.id;

  ctx.emit({ type: 'prop-push', pos: prop.pos, z: prop.z, attacker, kind: prop.kind });
}

function shatterPushableProp(ctx: CoreContext, prop: PushablePropEntity): void {
  const idx = ctx.pushableProps.findIndex((p) => p.id === prop.id);
  if (idx === -1) return;
  ctx.pushableProps.splice(idx, 1);

  const impactPos = { x: prop.pos.x, y: prop.pos.y };
  const safePos = findSafeFloorPosNear(ctx, impactPos, TOME_RADIUS + 8);

  const pusher = prop.lastSwattedBy !== null ? ctx.players[prop.lastSwattedBy] : undefined;
  if (pusher && pusher.hp > 0) ctx.addSkillMeter(pusher, BREAK_SKILL_GAIN);
  const grantedBuff = tryGrantPropBuff(ctx, pusher);

  // Unified across all arenas: shattering on the floor damages and stuns ground enemies in the splash zone.
  const canHitProp = (target: PlayerState, clone?: ShadowCloneState): { dx: number; dy: number; dist: number } | null => {
    if (target.hp <= 0 || target.tunnelState) return null;
    if (target.z > PUSHABLE_PROP_IMPACT_MAX_Z) return null;
    if (pusher) {
      if (clone ? !ctx.areEnemyIds(pusher.id, clone.ownerId) : !ctx.areEnemies(pusher, target)) {
        return null;
      }
    }
    const dx = target.pos.x - impactPos.x;
    const dy = target.pos.y - impactPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > PUSHABLE_PROP_IMPACT_RADIUS + target.radius) return null;
    if (
      ctx.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(impactPos, target.pos, obs)
      )
    ) {
      return null;
    }
    return { dx, dy, dist };
  };

  const playerHits: Array<{ target: PlayerState; dx: number; dy: number; dist: number }> = [];
  for (const target of ctx.players) {
    const hit = canHitProp(target);
    if (hit) playerHits.push({ target, ...hit });
  }
  const cloneHits: Array<{ clone: ShadowCloneState; dx: number; dy: number; dist: number }> = [];
  for (const clone of ctx.shadowClones) {
    if (!clone.alive) continue;
    const hit = canHitProp(clone.state, clone);
    if (hit) cloneHits.push({ clone, ...hit });
  }

  const { damageMult, knockbackMult } = crowdHitMultipliers(playerHits.length);

  const applyPropImpact = (
    target: PlayerState,
    dx: number,
    dy: number,
    dist: number,
    clone?: ShadowCloneState
  ): void => {
    const nx = dist > 1 ? dx / dist : Math.cos(target.facingAngle + Math.PI);
    const ny = dist > 1 ? dy / dist : Math.sin(target.facingAngle + Math.PI);
    const kx = nx * PUSHABLE_PROP_IMPACT_KNOCKBACK * knockbackMult;
    const ky = ny * PUSHABLE_PROP_IMPACT_KNOCKBACK * knockbackMult;
    const dmg = PUSHABLE_PROP_IMPACT_DAMAGE * damageMult;
    if (clone) {
      ctx.damageShadowClone(clone, dmg, kx, ky, 'prop', pusher);
    } else {
      ctx.damagePlayer(target, dmg, kx, ky, 'prop', pusher);
    }
    if (target.hp > 0) {
      target.stunTimer = Math.max(target.stunTimer, PUSHABLE_PROP_IMPACT_STUN);
      target.hitstunTimer = Math.max(target.hitstunTimer, PUSHABLE_PROP_IMPACT_STUN);
      target.knockbackLockTimer = Math.max(target.knockbackLockTimer, 0.25);
      target.dashTimer = 0;
      target.isEating = false;
      target.eatingTreatId = null;
      target.eatingFeeder = false;
      target.eatingCan = false;
      target.skillChargeTimer = 0;
      target.skillPending = false;
      if (target.meleePhase === 'windup') {
        target.meleePhase = 'idle';
        target.meleePhaseTimer = 0;
      }
    }
  };

  for (const h of playerHits) applyPropImpact(h.target, h.dx, h.dy, h.dist);
  for (const h of cloneHits) applyPropImpact(h.clone.state, h.dx, h.dy, h.dist, h.clone);
  if (pusher && pusher.hp > 0 && playerHits.length > 0) {
    ctx.addSkillMeter(pusher, MAP_MECHANIC_HIT_SKILL_GAIN * playerHits.length);
  }
  const hitCount = playerHits.length + cloneHits.length;

  ctx.emit({
    type: 'prop-break',
    pos: safePos,
    kind: prop.kind,
    pusherId: pusher?.id,
    grantedBuff,
    hitCount,
    impactRadius: PUSHABLE_PROP_IMPACT_RADIUS,
  });
}

function findSafeFloorPosNear(ctx: CoreContext, origin: Vec2, radius: number): Vec2 {
  const pos: Vec2 = {
    x: Math.max(54, Math.min(ctx.arena.width - 54, origin.x)),
    y: Math.max(54, Math.min(ctx.arena.height - 54, origin.y)),
  };
  const dummyVel: Vec2 = { x: 0, y: 0 };
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    for (const obs of ctx.arena.obstacles) {
      if (resolveCircleRectCollision(pos, dummyVel, radius, obs)) {
        moved = true;
      }
    }
    if (!moved) break;
  }
  return pos;
}

// -----------------------------------------------------------------------------
// Meowgic Tome Power-Up Buffs & Touch Pickups
// -----------------------------------------------------------------------------

/** Grants a specific Meowgic Tome buff to a player (arena pickups, Test Mode, Pico's team skill). */
export function grantTomeBuff(
  ctx: CoreContext,
  id: PlayerId,
  buff: CatBuffKind,
  opts?: {
    durationOverride?: number;
    bonusPctOverride?: number;
    silent?: boolean;
    skipBoatShare?: boolean;
  }
): void {
  const p = ctx.players[id];
  if (!p || p.hp <= 0) return;

  if (buff === 'healing-pack') {
    const packCap = Math.max(1, ctx.config.tomeHealPackAmount);
    const packDur = Math.max(1, opts?.durationOverride ?? ctx.config.tomeHealPackDuration);
    const instantCap = Math.max(0, Math.min(packCap, ctx.config.tomeHealPackInstant));
    const missingHp = Math.max(0, p.maxHp - p.hp);
    const instantHeal = Math.min(instantCap, missingHp);
    if (instantHeal > 0) {
      p.hp = Math.min(p.maxHp, p.hp + instantHeal);
      if (p.hp >= p.maxHp && p.isHealing && p.healTargetId === null) {
        ctx.stopHealing(p, true);
      }
    }
    const remaining = Math.max(0, packCap - instantHeal);
    p.healPackMax = packCap;
    p.healPackRemaining = remaining;
    p.healPackDuration = remaining > 0.01 ? packDur : 0;
    p.healPackTimer = remaining > 0.01 ? packDur : 0;
  } else if (buff === 'mega-shot') {
    const cap = Math.max(1, Math.round(ctx.config.tomeMegaShotCharges));
    const standardSlots = !ctx.arena.bath && !ctx.arena.snowBackyard && !ctx.arena.waterpark;
    p.megaShotMax = standardSlots ? Math.max(SPRING_MAX_CARRY, cap) : cap;
    p.megaShotCharges = cap;
    if (standardSlots) {
      p.springs = Math.min(p.springs, Math.max(0, SPRING_MAX_CARRY - p.megaShotCharges));
    }
    p.megaShotSpendTimer = 0;
    p.megaShotSpendSlot = -1;
    p.emptySpringFlashTimer = 0;
  } else {
    const duration = Math.max(1, opts?.durationOverride ?? ctx.config.tomeBuffDuration);
    if (buff === 'zoomies') {
      const bonusPct = Math.max(0, opts?.bonusPctOverride ?? ctx.config.tomeZoomiesBonusPct);
      if (p.zoomiesTimer <= 0) {
        p.zoomiesTimer = p.zoomiesDuration = duration;
        p.zoomiesBonusPct = bonusPct;
      } else if (bonusPct > p.zoomiesBonusPct) {
        p.zoomiesBonusPct = bonusPct;
        p.zoomiesTimer = Math.max(p.zoomiesTimer, duration);
        p.zoomiesDuration = Math.max(p.zoomiesDuration, p.zoomiesTimer);
      } else if (bonusPct === p.zoomiesBonusPct) {
        if (duration >= p.zoomiesTimer) p.zoomiesTimer = p.zoomiesDuration = duration;
      } else if (duration * bonusPct > p.zoomiesTimer * p.zoomiesBonusPct) {
        // Stronger active Tome is nearly expired; adopt the longer teammate rally
        p.zoomiesTimer = p.zoomiesDuration = duration;
        p.zoomiesBonusPct = bonusPct;
      }
    } else if (duration >= p.shieldTimer) {
      p.shieldTimer = p.shieldDuration = duration;
      p.shieldBlockTimer = 0;
    }
  }

  ctx.emit({ type: 'tome-pickup', player: p, buff, silent: Boolean(opts?.silent) });

  // Water Park: triggering ANY buff item aboard a kayak shares the exact buff with your boatmate!
  ctx.waterPark.shareBuffWithBoatmate(p, buff, opts);
}

export function clearPlayerBuffs(ctx: CoreContext, id: PlayerId): void {
  const p = ctx.players[id];
  if (!p) return;
  p.zoomiesTimer = p.zoomiesDuration = p.zoomiesBonusPct = 0;
  p.shieldTimer = p.shieldDuration = 0;
  p.shieldBlockTimer = 0;
  p.healPackRemaining = 0;
  p.healPackTimer = 0;
  p.healPackDuration = 0;
  p.megaShotCharges = 0;
  p.megaShotSpendTimer = 0;
  p.megaShotSpendSlot = -1;
  ctx.stopHealing(p);
}

export function spawnTomeAt(ctx: CoreContext, origin: Vec2, groundZ = 0): MagicTomeEntity {
  const pos = groundZ <= 1 ? findSafeFloorPosNear(ctx, origin, TOME_RADIUS + 6) : { ...origin };
  const tome: MagicTomeEntity = {
    id: ctx.allocEntityId(),
    pos,
    vel: { x: 0, y: 0 },
    z: groundZ + 6,
    vz: 245,
    groundZ,
    radius: TOME_RADIUS,
    pickupDelay: 0.24,
    bobPhase: ctx.visualRand() * Math.PI * 2,
    spawnAnimTimer: 0.36,
  };
  ctx.tomes.push(tome);
  ctx.emit({ type: 'tome-spawn', pos, groundZ });
  return tome;
}

export function updateTomes(ctx: CoreContext, dt: number): void {
  const pickedIds = new Set<number>();

  for (const tome of ctx.tomes) {
    tome.pickupDelay = Math.max(0, tome.pickupDelay - dt);
    tome.spawnAnimTimer = Math.max(0, tome.spawnAnimTimer - dt);
    tome.bobPhase += dt * 3.8;

    if (tome.z > tome.groundZ || Math.abs(tome.vz) > 1) {
      tome.z += tome.vz * dt;
      tome.vz -= 1050 * dt;
      if (tome.z <= tome.groundZ) {
        tome.z = tome.groundZ;
        tome.vz = Math.abs(tome.vz) > 110 ? -tome.vz * 0.28 : 0;
      }
    } else {
      tome.z = tome.groundZ;
    }

    if (tome.pickupDelay > 0) continue;

    if (ctx.arena.waterpark) {
      const boatOccId = ctx.waterPark.tryBoatGrabTome(tome);
      if (boatOccId !== null) {
        const buff = rollRandomBuff(ctx);
        pickedIds.add(tome.id);
        grantTomeBuff(ctx, boatOccId, buff);
        continue;
      }
    }
    for (const p of ctx.players) {
      if (p.hp <= 0) continue;
      if (Math.abs(p.z - tome.z) > 46) continue;
      const dist = Math.hypot(p.pos.x - tome.pos.x, p.pos.y - tome.pos.y);
      if (dist <= p.radius + tome.radius + 4) {
        const buff = rollRandomBuff(ctx);
        pickedIds.add(tome.id);
        grantTomeBuff(ctx, p.id, buff);
        break;
      }
    }
  }

  if (pickedIds.size > 0) {
    ctx.tomes = ctx.tomes.filter((t) => !pickedIds.has(t.id));
  }
}
