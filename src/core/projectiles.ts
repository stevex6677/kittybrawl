/**
 * Ranged projectile combat: Toy Springs, Snowballs, Bathroom Water Gun jets, and Mega Shot AOE blasts.
 *
 * Covers aim input (`springInput`, `springLaunchAim`, `springGuide`), post-throw movement lock,
 * 3D ballistic elevation tracking, furniture clearance, ricochets, mid-flight homing, pickup,
 * Mega Shot detonation, and periodic floor spring replenishment.
 */
import {
  circleIntersectsRect,
  getElevationDamageMult,
  getElevationRangeMult,
  getJumpableSurfaceAt,
  getSpringUphillDamageMult,
  onFootprint,
  outsideArena,
  segmentIntersectsRect,
} from './arena';
import {
  AIM_MEMORY_TIME,
  CAT_AIRBORNE_PAW_TUCK,
  CAT_BODY_HEIGHT,
  DART_CAT_HIT_EXTRA,
  DART_RADIUS,
  DASH_SPRING_HIT_DAMAGE_MULT,
  FEEDER_SOLID_HEIGHT,
  HIGH_GROUND_SPLASH_DAMAGE_FRAC,
  HIGH_GROUND_SPLASH_KNOCKBACK,
  HIGH_GROUND_SPLASH_SKILL_GAIN,
  LOB_TO_ALLY_MIN_DROP,
  MAP_ITEM_HIT_SKILL_GAIN,
  RANGED_HIT_SKILL_GAIN,
  MAX_FLOOR_SPRINGS,
  MAX_SPRING_VZ,
  MAX_TOTAL_SPRINGS_IN_ARENA,
  MEGA_SHOT_BLAST_RADIUS,
  MEGA_SHOT_DAMAGE_MULT,
  MEGA_SHOT_KNOCKBACK_MULT,
  MEGA_SHOT_RADIUS_MULT,
  MEGA_SHOT_RANGE_MULT,
  MEGA_SHOT_SPEED_MULT,
  MEGA_SHOT_SPEND_FLASH_SEC,
  MEGA_SHOT_SPLASH_DAMAGE_FRAC,
  MEGA_SHOT_SPLASH_KNOCKBACK,
  PLAYER_RADIUS,
  SECONDARY_HOMING_CONE_RAD,
  SECONDARY_HOMING_MAX_BEND_RAD,
  SECONDARY_HOMING_RATE_SCALE,
  SPRING_AIM_DELAY,
  SPRING_CRUISE_HEIGHT,
  SPRING_FLOP_TIME,
  SPRING_HOMING_CONE_RAD,
  SPRING_HOMING_MAX_BEND_RAD,
  SPRING_MAX_CARRY,
  SPRING_PICKUP_EXTRA_REACH,
  SPRING_PICKUP_MAX_VERTICAL_DIFF,
  SPRING_RELEASE_MAX_TURN,
  SPRING_SPAWN_CHANCE,
  SPRING_SPAWN_INTERVAL,
  SPRING_VERTICAL_HALF_HEIGHT,
  THROW_MOVE_LOCK_TIME,
  THROW_MOVE_LOCK_TURN,
  crowdHitMultipliers,
  getHighGroundSplashRadius,
  normalizeAngle,
  throwCharge,
  throwChargeRangeMult,
} from './constants';
import type { CoreContext, SpringLaunchAimResult } from './context';
import { BATH, bathTileSlipperiness, slippery, soakBath, waterCharge } from './maps/bathroom';
import { dishGuide, heldDish } from './maps/kitchenItems';
import { SNOW_BACKYARD, isCatOnSnow } from './maps/snowBackyard';
import {
  hasCatLoftTops,
  hasPlaygroundHighPerches,
  trySpawnCatLoftSpring,
  trySpawnPlaygroundHighSpring,
} from './items';
import { trySpawnCanopySpring } from './maps/treehouseRuntime';
import { ROOMBA_RIDE } from './skills';
import { BACKYARD, triggerSprinklerHit } from '../maps/backyard';
import { getWaterElevation } from '../maps/waterpark';
import type { DartProjectile, PlayerControlFrame, PlayerId, PlayerState, Vec2 } from './types';

// -----------------------------------------------------------------------------
// Obstacle & 3D height queries
// -----------------------------------------------------------------------------

/**
 * Line-of-sight for Toy Springs / Snowballs / Water Gun:
 * - Unjumpable solids block unless taller shooter/target clears `solidHeight`.
 * - Non-passUnder jumpable furniture (flowerbeds, tables, sofas) blocks when taller than
 *   both endpoints' spring cruise height.
 */
function hasClearSpringLOS(
  ctx: CoreContext,
  from: Vec2,
  to: Vec2,
  fromZ = 0,
  toZ = fromZ
): boolean {
  const maxZ = Math.max(fromZ, toZ);
  const springClearZ = maxZ + SPRING_CRUISE_HEIGHT;
  return !ctx.arena.obstacles.some((obs) => {
    if (!segmentIntersectsRect(from, to, obs)) return false;
    if (!obs.jumpable) {
      return !(obs.solidHeight !== undefined && maxZ > obs.solidHeight);
    }
    return !obs.passUnder && obs.surfaceHeight !== undefined && obs.surfaceHeight > springClearZ;
  });
}

function isSpringAtCatHeight(dart: DartProjectile, cat: PlayerState): boolean {
  const catBottomZ = cat.jumpPhase === 'airborne' ? cat.z + CAT_AIRBORNE_PAW_TUCK : cat.z;
  const catTopZ = cat.z + CAT_BODY_HEIGHT;
  return (
    dart.z + SPRING_VERTICAL_HALF_HEIGHT >= catBottomZ &&
    dart.z - SPRING_VERTICAL_HALF_HEIGHT <= catTopZ
  );
}

/**
 * Spring/Snowball obstacle collision:
 * - Includes all tall/solid unjumpable obstacles (`collidesWithSolidObstacle`).
 * - Also collides with non-passUnder jumpable furniture when below the furniture top,
 *   unless launched from/aimed above that surface.
 */
export function collidesWithSpringObstacle(
  ctx: CoreContext,
  pos: Vec2,
  radius: number,
  z = 0,
  launchZ?: number,
  targetZ?: number
): boolean {
  if (collidesWithSolidObstacle(ctx, pos, radius, z, launchZ)) return true;
  return ctx.arena.obstacles.some(
    (obs) =>
      obs.jumpable &&
      !obs.passUnder &&
      obs.surfaceHeight !== undefined &&
      obs.surfaceHeight > z &&
      !(launchZ !== undefined && launchZ >= obs.surfaceHeight) &&
      !(targetZ !== undefined && targetZ > obs.surfaceHeight) &&
      circleIntersectsRect(pos, radius, obs)
  );
}

/** Checks collision only against tall/solid unjumpable obstacles. */
export function collidesWithSolidObstacle(
  ctx: CoreContext,
  pos: Vec2,
  radius: number,
  z = 0,
  launchZ?: number
): boolean {
  if (
    ctx.arena.obstacles.some(
      (obs) =>
        !obs.jumpable &&
        !(
          obs.solidHeight !== undefined &&
          (z > obs.solidHeight || (launchZ !== undefined && launchZ > obs.solidHeight))
        ) &&
        circleIntersectsRect(pos, radius, obs)
    )
  ) {
    return true;
  }
  if (
    ctx.feeder &&
    !ctx.arena.waterpark &&
    z <= FEEDER_SOLID_HEIGHT &&
    !(launchZ !== undefined && launchZ > FEEDER_SOLID_HEIGHT)
  ) {
    const fdx = pos.x - ctx.feeder.pos.x;
    const fdy = pos.y - ctx.feeder.pos.y;
    const r = radius + ctx.feeder.bodyRadius;
    if (fdx * fdx + fdy * fdy < r * r) return true;
  }
  return false;
}

/** Same axis tests for the guide and live physics, including diagonal corner hits. */
function reflectSpring(
  ctx: CoreContext,
  pos: Vec2,
  dx: number,
  dy: number,
  radius: number,
  velocity: Vec2,
  z = 0,
  launchZ?: number,
  targetZ?: number
): void {
  const hitX = collidesWithSpringObstacle(
    ctx,
    { x: pos.x + dx, y: pos.y },
    radius,
    z,
    launchZ,
    targetZ
  );
  const hitY = collidesWithSpringObstacle(
    ctx,
    { x: pos.x, y: pos.y + dy },
    radius,
    z,
    launchZ,
    targetZ
  );
  if (hitX || !hitY) velocity.x *= -1;
  if (hitY || !hitX) velocity.y *= -1;
}

// -----------------------------------------------------------------------------
// Aim input, post-throw move lock, aim assist & live guide preview
// -----------------------------------------------------------------------------

/** Dishes arc and shatter. Springs show their 3D dive/climb and first ricochet (Mega Shots detonate straight on impact). */
export function springGuide(
  ctx: CoreContext,
  p: PlayerState
): (Vec2 & { z?: number; groundBurst?: boolean; bounce?: boolean })[] {
  if (!p.springAim || p.hp <= 0) return [];
  const dish = heldDish(p);
  if (dish) {
    return dishGuide(
      ctx.arena,
      dish,
      p,
      ctx.players,
      ctx.dishAim(p, true, p.facingAngle, dish.kind, throwCharge(p))
    );
  }
  const isMega = p.megaShotCharges > 0;
  const charge = waterCharge(p);
  const nonBathCharge = throwCharge(p);
  const powerShot = charge === 1;
  const snow = Boolean(p.snowBackyard);
  const rangeMult =
    (p.bath
      ? 1 + charge * (BATH.power.range - 1)
      : throwChargeRangeMult(nonBathCharge)) * (isMega ? MEGA_SHOT_RANGE_MULT : 1);
  const range = ctx.config.dartRange * rangeMult * getElevationRangeMult(p.z);
  const heading = Math.atan2(p.springAim.y, p.springAim.x);
  const shotRadius =
    DART_RADIUS *
    (p.bath ? 1 + charge * (BATH.power.width - 1) : snow ? 1.15 : 1) *
    (isMega ? MEGA_SHOT_RADIUS_MULT : 1);
  const aim = springLaunchAim(
    ctx,
    p,
    true,
    range,
    heading,
    powerShot,
    nonBathCharge,
    !p.bath,
    false,
    shotRadius
  );
  const angle = powerShot ? aim.angle : heading;
  const dir = { x: Math.cos(angle), y: Math.sin(angle) };
  const spawnOffset = p.radius + 8;
  const guideStartZ = p.z + SPRING_CRUISE_HEIGHT;
  const guideHasTarget = aim.targetZ !== null;
  const guideTargetZ = aim.targetZ ?? SPRING_CRUISE_HEIGHT;
  const steepElevation = !p.bath && guideHasTarget && Math.abs(guideTargetZ - guideStartZ) > 16;
  const offset =
    steepElevation && aim.distance < spawnOffset + 28
      ? aim.distance <= 14
        ? 2
        : Math.min(spawnOffset, Math.max(4, aim.distance * 0.45))
      : spawnOffset;
  const guideElevDist = guideHasTarget
    ? Math.max(4, aim.distance - offset)
    : Math.min(180, range);
  const radius =
    DART_RADIUS *
    0.7 *
    (p.bath ? 1 + charge * (BATH.power.width - 1) : 1) *
    (isMega ? MEGA_SHOT_RADIUS_MULT : 1);
  const rawMuzzle = { x: p.pos.x + dir.x * offset, y: p.pos.y + dir.y * offset };
  const pos = collidesWithSpringObstacle(ctx, rawMuzzle, radius, guideStartZ, p.z, guideTargetZ)
    ? { x: p.pos.x + dir.x * 4, y: p.pos.y + dir.y * 4 }
    : rawMuzzle;
  const path: (Vec2 & { z?: number; groundBurst?: boolean; bounce?: boolean })[] = [
    p.bath ? { ...pos } : { ...pos, z: guideStartZ },
  ];
  const speed =
    ctx.config.dartSpeed *
    (p.bath ? BATH.jetSpeedScale : 1) *
    (isMega ? MEGA_SHOT_SPEED_MULT : 1);
  const step = Math.max(1, Math.min(5, speed / 180));
  let bounce = !isMega && !p.bath && !p.snowBackyard && Math.round(ctx.config.dartBounces) > 0;
  let hasBounced = false;
  let curZ = guideStartZ;
  let curVz = guideHasTarget
    ? Math.max(
        -MAX_SPRING_VZ,
        Math.min(
          MAX_SPRING_VZ,
          (guideTargetZ - guideStartZ) / Math.max(0.015, guideElevDist / Math.max(120, speed))
        )
      )
    : 0;
  let traveled = 0;
  let lastSampledZ = curZ;
  let sinceSample = 0;
  for (let left = range; left > 0; left -= step) {
    const segLen = Math.min(step, left);
    const dx = dir.x * segLen;
    const dy = dir.y * segLen;
    const next = { x: pos.x + dx, y: pos.y + dy };
    if (p.bath && getJumpableSurfaceAt(ctx.arena, next, 4) >= p.z + SPRING_CRUISE_HEIGHT) break;
    let nextZ = curZ;
    let nextVz = curVz;
    const nextTraveled = traveled + segLen;
    if (!p.bath) {
      const targetZNow = hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ;
      const descending = !hasBounced && targetZNow < curZ - 2;
      const ignorePassUnderAbove = descending ? targetZNow + 12 : undefined;
      let surfaceHere = getJumpableSurfaceAt(
        ctx.arena,
        next,
        descending ? 0 : 4,
        curZ + 10,
        ignorePassUnderAbove
      );
      if (!hasBounced) {
        for (const obs of ctx.arena.obstacles) {
          if (
            !obs.jumpable &&
            obs.solidHeight !== undefined &&
            p.z > obs.solidHeight &&
            obs.solidHeight > surfaceHere &&
            onFootprint(next, obs, 4)
          ) {
            surfaceHere = obs.solidHeight;
          }
        }
      }
      const canClearSurface = curZ >= surfaceHere || (!hasBounced && targetZNow > surfaceHere);
      const effSurfaceHere = canClearSurface ? surfaceHere : 0;
      const minClearZ =
        effSurfaceHere + (descending && effSurfaceHere > 0 ? 6 : SPRING_CRUISE_HEIGHT);
      const remElev = guideElevDist - nextTraveled;
      const dtSeg = segLen / Math.max(120, speed);
      if (!hasBounced && nextTraveled <= guideElevDist + 24) {
        const desiredZ = Math.max(minClearZ, targetZNow);
        const effRem = remElev > 0 ? Math.max(4, remElev) : 4;
        const remTime = Math.max(dtSeg, effRem / Math.max(120, speed));
        const reqVz = Math.max(
          -MAX_SPRING_VZ,
          Math.min(MAX_SPRING_VZ, (desiredZ - curZ) / remTime)
        );
        nextVz =
          Math.abs(reqVz) > 460 || remElev <= 10
            ? reqVz
            : curVz + (reqVz - curVz) * Math.min(1, dtSeg * 24);
        nextZ = curZ + nextVz * dtSeg;
        if ((curZ <= desiredZ && nextZ > desiredZ) || (curZ >= desiredZ && nextZ < desiredZ)) {
          nextZ = desiredZ;
          nextVz *= 0.25;
        }
        if (nextZ < minClearZ) {
          nextZ += (minClearZ - nextZ) * Math.min(1, dtSeg * 22);
          nextVz = (nextZ - curZ) / Math.max(1e-4, dtSeg);
        }
      } else {
        const holdTarget = !hasBounced && nextTraveled <= guideElevDist + 45;
        const desiredZ = holdTarget
          ? Math.max(minClearZ, targetZNow)
          : Math.max(minClearZ, SPRING_CRUISE_HEIGHT);
        const rate = curZ < minClearZ ? 20 : holdTarget ? 12 : 6;
        nextZ = curZ + (desiredZ - curZ) * Math.min(1, dtSeg * rate);
        nextVz = (nextZ - curZ) / Math.max(1e-4, dtSeg);
      }
    }
    const effZ = p.bath ? (hasBounced ? SPRING_CRUISE_HEIGHT : guideStartZ) : nextZ;
    const effLaunchZ = hasBounced ? undefined : p.z;
    const effTargetZ = hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ;
    if (collidesWithSpringObstacle(ctx, next, radius, effZ, effLaunchZ, effTargetZ)) {
      if (!bounce) break;
      path.push(p.bath ? { ...pos, bounce: true } : { ...pos, z: curZ, bounce: true });
      reflectSpring(ctx, pos, dx, dy, radius, dir, effZ, effLaunchZ, effTargetZ);
      bounce = false;
      hasBounced = true;
      lastSampledZ = curZ;
      sinceSample = 0;
    } else {
      pos.x += dx;
      pos.y += dy;
      traveled = nextTraveled;
      curZ = nextZ;
      curVz = nextVz;
      sinceSample += segLen;
      if (
        !p.bath &&
        ((sinceSample >= 20 && Math.abs(curZ - lastSampledZ) >= 3) ||
          (Math.abs(curZ - (hasBounced ? SPRING_CRUISE_HEIGHT : guideTargetZ)) <= 1 &&
            Math.abs(lastSampledZ - curZ) > 1))
      ) {
        path.push({ ...pos, z: curZ });
        lastSampledZ = curZ;
        sinceSample = 0;
      }
    }
  }
  path.push(p.bath ? { ...pos } : { ...pos, z: curZ });
  return path;
}

/** Forget every trace of a held aim and of the post-throw movement protection. */
export function clearAimState(p: PlayerState): void {
  p.aimMemory = null;
  p.aimMemoryTimer = 0;
  p.throwMoveLockTimer = 0;
  p.throwMoveLockDir = null;
}

/**
 * After a throw the stick is still pointing where the cat just aimed, so walking along it
 * would undo the throw. Ignore that stick until it centres, turns, or the grace time runs out.
 */
export function armThrowMoveLock(p: PlayerState, angle: number): void {
  p.throwMoveLockTimer = p.bath ? BATH.aimedMoveLock : THROW_MOVE_LOCK_TIME;
  p.throwMoveLockDir = { x: Math.cos(angle), y: Math.sin(angle) };
}

export function throwMoveLocked(
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): boolean {
  if (p.throwMoveLockTimer <= 0) return false;
  if (frame.jumpPressed || frame.dashPressed) {
    p.throwMoveLockTimer = 0;
    p.throwMoveLockDir = null;
    return false;
  }
  const stick = frame.directMoveVector ?? frame.aimVector;
  const directed = !!stick && Math.hypot(stick.x, stick.y) > 0.01;
  const dir = p.throwMoveLockDir;
  const turn =
    directed && dir
      ? Math.abs(normalizeAngle(Math.atan2(stick!.y, stick!.x) - Math.atan2(dir.y, dir.x)))
      : Math.PI;
  if (!directed || turn > THROW_MOVE_LOCK_TURN) {
    p.throwMoveLockTimer = 0;
    p.throwMoveLockDir = null;
    return false;
  }
  p.throwMoveLockTimer = Math.max(0, p.throwMoveLockTimer - dt);
  return true;
}

/** Only a fresh press can start aiming. After a cancel, holding cannot re-arm the throw. */
export function springInput(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number,
  blocked: boolean
): 'tap' | 'aim' | 'throw' | 'pack' | null {
  const held = p.springHoldTime;
  p.springHoldTime = 0;
  p.springAim = null;
  p.aimMemoryTimer = Math.max(0, p.aimMemoryTimer - dt);
  if (blocked || (!frame.dartPressed && !held)) {
    p.aimMemory = null;
    return null;
  }

  const grounded = p.jumpPhase === 'grounded' || p.jumpPhase === 'land';
  const canPackSnow = Boolean(
    p.snowBackyard &&
      grounded &&
      p.dashTimer <= 0 &&
      p.skillActive !== 'roomba-ride' &&
      !p.kitchenItem &&
      p.springs < SNOW_BACKYARD.snowballMax &&
      isCatOnSnow(ctx.arena, p, ctx.simTime)
  );
  const hasRangedAmmo = p.springs > 0 || p.megaShotCharges > 0;
  if (
    !grounded ||
    p.dashTimer > 0 ||
    p.skillActive === 'roomba-ride' ||
    (!hasRangedAmmo && !heldDish(p) && !canPackSnow)
  ) {
    p.aimMemory = null;
    return frame.dartPressed ? 'tap' : null;
  }
  const aim = frame.aimVector;
  const directed = !!aim && Math.hypot(aim.x, aim.y) > 0.01;
  if (!frame.dartHeld) {
    const dir = directed ? aim! : p.aimMemoryTimer > 0 ? p.aimMemory : null;
    p.aimMemory = null;
    p.aimMemoryTimer = 0;
    // Releasing straight out of snowball packing cancels cleanly instead of misfiring a charged throw
    // when moving away on the release tick (especially under single-stick facing).
    if (p.snowBackyard?.packing) return null;
    if (held < SPRING_AIM_DELAY) return 'tap';
    if (!dir || (!hasRangedAmmo && !heldDish(p))) return null;
    p.facingAngle = Math.atan2(dir.y, dir.x);
    return 'throw';
  }
  p.springHoldTime = held + dt;
  if (p.springHoldTime < SPRING_AIM_DELAY) return null;
  if (directed && (hasRangedAmmo || heldDish(p))) {
    p.aimMemory = aim;
    p.aimMemoryTimer = AIM_MEMORY_TIME;
    p.springAim = aim;
    return 'aim';
  }
  if (p.aimMemoryTimer <= 0) p.aimMemory = null;
  if (canPackSnow && !directed) {
    return 'pack';
  }
  return 'aim';
}

/** Sample targets only at launch, leaving the player's facing angle untouched. */
export function springLaunchAim(
  ctx: CoreContext,
  attacker: PlayerState,
  precision: boolean,
  range = ctx.config.dartRange,
  baseAngle = attacker.facingAngle,
  powerShot = false,
  charge = 0,
  isSpring = false,
  lobToLowerAllies = false,
  shotRadius = DART_RADIUS
): SpringLaunchAimResult {
  const degrees = precision ? ctx.config.dartPrecisionAssistAngle : ctx.config.dartAimAssistAngle;
  const springChargeCone = precision && isSpring && !powerShot ? 1 + 0.4 * charge : 1;
  const cone =
    ((Math.max(0, degrees) * Math.PI) / 180) * (powerShot ? BATH.power.assist : springChargeCone);
  let bestDiff = Math.max(cone, 0.45);
  let distance = Infinity;
  let delta = 0;
  let targetZ: number | null = null;
  let bestCandidate: PlayerState | null = null;
  const dish = attacker.kitchenItem !== null && attacker.kitchenItem.kind !== 'pan';
  const maxDistance = dish
    ? range + attacker.radius + 10
    : precision
      ? range + attacker.radius + 8
      : range * 1.15;
  const candidates =
    (precision || dish) && ctx.shadowClones.length
      ? [...ctx.players, ...ctx.shadowClones.filter((c) => c.alive).map((c) => c.state)]
      : ctx.players;
  for (const candidate of candidates) {
    if (candidate.hp <= 0 || candidate === attacker) continue;
    if (!ctx.areEnemies(attacker, candidate)) {
      const lowerTeammate =
        lobToLowerAllies &&
        ctx.players.includes(candidate) &&
        attacker.z - candidate.z > LOB_TO_ALLY_MIN_DROP;
      if (!lowerTeammate) continue;
    }
    const dx = candidate.pos.x - attacker.pos.x;
    const dy = candidate.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDistance) continue;
    const directlyUnder = dist <= 4 && Math.abs(candidate.z - attacker.z) > 10;
    if (dist <= 4 && !directlyUnder) continue;
    const turn = directlyUnder ? 0 : normalizeAngle(Math.atan2(dy, dx) - baseAngle);
    const diff = Math.abs(turn);
    const clearLos =
      directlyUnder || hasClearSpringLOS(ctx, attacker.pos, candidate.pos, attacker.z, candidate.z);
    if (!clearLos) continue;
    const tolerance = precision ? 0 : 0.05;
    if (diff > bestDiff || (diff >= bestDiff - tolerance && dist >= distance)) continue;
    bestDiff = diff;
    distance = dist;
    delta = turn;
    targetZ = candidate.z + SPRING_CRUISE_HEIGHT;
    bestCandidate = candidate;
  }

  let angle = baseAngle;
  if (cone > 0 && bestDiff <= cone) {
    const maxTurn = powerShot
      ? BATH.power.maxTurn
      : isSpring
        ? SPRING_RELEASE_MAX_TURN * (1 + charge)
        : SPRING_RELEASE_MAX_TURN;
    const correction = precision
      ? Math.sign(delta) * Math.min(bestDiff, maxTurn) * Math.min(1, 4 * (1 - bestDiff / cone))
      : delta;
    angle = normalizeAngle(angle + correction);
  }

  const rayDirX = Math.cos(angle);
  const rayDirY = Math.sin(angle);
  let bestOnRay = false;
  let bestAlong = distance;
  if (bestCandidate) {
    const bdx = bestCandidate.pos.x - attacker.pos.x;
    const bdy = bestCandidate.pos.y - attacker.pos.y;
    const bAlong = bdx * rayDirX + bdy * rayDirY;
    const bPerp = Math.abs(bdx * -rayDirY + bdy * rayDirX);
    const bHitW = bestCandidate.radius + shotRadius + DART_CAT_HIT_EXTRA;
    const bUnderfoot = Math.hypot(bdx, bdy) <= 14 && Math.abs(bestCandidate.z - attacker.z) > 16;
    if (bUnderfoot || (bAlong >= -6 && bPerp <= bHitW)) {
      bestOnRay = true;
      bestAlong = Math.max(0, bAlong);
    }
  }

  let rayDistance = Infinity;
  let rayTargetZ: number | null = null;
  for (const candidate of candidates) {
    if (candidate.hp <= 0 || candidate === attacker) continue;
    if (!ctx.areEnemies(attacker, candidate)) {
      const lowerTeammate =
        lobToLowerAllies &&
        ctx.players.includes(candidate) &&
        attacker.z - candidate.z > LOB_TO_ALLY_MIN_DROP;
      if (!lowerTeammate) continue;
    }
    const dx = candidate.pos.x - attacker.pos.x;
    const dy = candidate.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDistance) continue;
    const underfoot = dist <= 14 && Math.abs(candidate.z - attacker.z) > 16;
    if (
      !underfoot &&
      !hasClearSpringLOS(ctx, attacker.pos, candidate.pos, attacker.z, candidate.z)
    ) {
      continue;
    }
    const along = dx * rayDirX + dy * rayDirY;
    const perp = Math.abs(dx * -rayDirY + dy * rayDirX);
    const hitWidth = candidate.radius + shotRadius + DART_CAT_HIT_EXTRA;
    if (underfoot || (along >= -6 && perp <= hitWidth)) {
      const hitAlong = Math.max(0, along);
      if (hitAlong < rayDistance) {
        rayDistance = hitAlong;
        rayTargetZ = candidate.z + SPRING_CRUISE_HEIGHT;
      }
    }
  }

  if (rayTargetZ !== null && (targetZ === null || !bestOnRay)) {
    targetZ = rayTargetZ;
    distance = rayDistance;
  } else if (bestOnRay) {
    distance = bestAlong;
  }
  return { angle, targetZ, distance, cone, delta };
}

// -----------------------------------------------------------------------------
// Launch, mid-flight tracking, Mega Shot AOE & floor spring replenishment
// -----------------------------------------------------------------------------

export function performDartAttack(
  ctx: CoreContext,
  attacker: PlayerState,
  precision: boolean,
  heading: number,
  powerShot: boolean,
  charge = 0
): void {
  const useMega = attacker.megaShotCharges > 0;
  if (useMega) {
    attacker.megaShotCharges = Math.max(0, attacker.megaShotCharges - 1);
    const standardSlots = !attacker.bath && !attacker.snowBackyard && !attacker.waterpark;
    attacker.megaShotSpendSlot = standardSlots
      ? attacker.springs + attacker.megaShotCharges
      : attacker.megaShotCharges;
    attacker.megaShotSpendTimer = MEGA_SHOT_SPEND_FLASH_SEC;
  } else {
    attacker.springs -= powerShot ? BATH.power.cost : 1;
  }
  const water = attacker.bath;
  const snow = Boolean(attacker.snowBackyard);
  const usesSpringTracking = !water;
  const rangeMult =
    (powerShot
      ? BATH.power.range
      : !water && precision
        ? throwChargeRangeMult(charge)
        : 1) * (useMega ? MEGA_SHOT_RANGE_MULT : 1);
  const range = ctx.config.dartRange * rangeMult * getElevationRangeMult(attacker.z);
  const damageScale =
    (water ? BATH.damageScale * (powerShot ? BATH.power.damage : 1) : 1) *
    (useMega ? MEGA_SHOT_DAMAGE_MULT : 1);
  attacker.dartCooldownTimer = ctx.config.dartCooldown * (water ? BATH.shotCooldownScale : 1);
  const speed =
    ctx.config.dartSpeed *
    (water ? BATH.jetSpeedScale : 1) *
    (useMega ? MEGA_SHOT_SPEED_MULT : 1);
  if (water) water.recoil = powerShot ? BATH.power.recoilTime : BATH.recoilTime;
  const count = useMega || water ? 1 : Math.max(1, Math.round(ctx.config.dartCount));
  const spreadRad = useMega ? 0 : (ctx.config.dartSpreadAngle * Math.PI) / 180;
  const spawnOffset = attacker.radius + 8;
  const dartRadius =
    DART_RADIUS *
    (powerShot ? BATH.power.width : snow ? 1.15 : 1) *
    (useMega ? MEGA_SHOT_RADIUS_MULT : 1);
  const aim = springLaunchAim(
    ctx,
    attacker,
    precision,
    range,
    heading,
    powerShot,
    charge,
    usesSpringTracking,
    false,
    dartRadius
  );
  if (powerShot && attacker.jumpPhase === 'grounded' && slippery(ctx.arena, attacker)) {
    const slip = bathTileSlipperiness(ctx.simTime);
    attacker.knockbackVel.x -= Math.cos(aim.angle) * BATH.power.recoil * slip;
    attacker.knockbackVel.y -= Math.sin(aim.angle) * BATH.power.recoil * slip;
  }
  let aimBaseAngle = aim.angle;
  const startZ = attacker.z + SPRING_CRUISE_HEIGHT;
  let lockedTargetZ = aim.targetZ ?? SPRING_CRUISE_HEIGHT;
  let hasLockedTarget = aim.targetZ !== null;
  const steepElevation = hasLockedTarget && Math.abs(lockedTargetZ - startZ) > 16;
  const effectiveSpawnOffset =
    steepElevation && aim.distance < spawnOffset + 28
      ? aim.distance <= 14
        ? 2
        : Math.min(spawnOffset, Math.max(4, aim.distance * 0.45))
      : spawnOffset;
  let elevationDist = hasLockedTarget
    ? Math.max(4, aim.distance - effectiveSpawnOffset)
    : Math.min(180, range);

  // Only quick throws can snap to a water balloon or breakable box.
  if (
    !precision &&
    !hasLockedTarget &&
    aim.cone > 0 &&
    (ctx.bombs.length > 0 || ctx.boxes.length > 0)
  ) {
    const secondaryCone = Math.min(aim.cone, (14 * Math.PI) / 180);
    let bestTargetPos: Vec2 | null = null;
    let bestTargetZ = 0;
    let bestAng = secondaryCone;
    let bestDist = Infinity;
    for (const item of [...ctx.bombs, ...ctx.boxes]) {
      const itemZ = 'z' in item && typeof item.z === 'number' ? item.z : 0;
      const bdx = item.pos.x - attacker.pos.x;
      const bdy = item.pos.y - attacker.pos.y;
      const bDist = Math.hypot(bdx, bdy);
      if (bDist <= 8 || bDist > range) continue;
      if (!hasClearSpringLOS(ctx, attacker.pos, item.pos, attacker.z, itemZ)) continue;
      const bAng = Math.atan2(bdy, bdx);
      const diff = Math.abs(normalizeAngle(bAng - heading));
      if (diff <= bestAng && (diff < bestAng - 0.02 || bDist < bestDist)) {
        bestAng = diff;
        bestDist = bDist;
        bestTargetPos = item.pos;
        bestTargetZ = itemZ;
      }
    }
    if (bestTargetPos) {
      aimBaseAngle = Math.atan2(
        bestTargetPos.y - attacker.pos.y,
        bestTargetPos.x - attacker.pos.x
      );
      lockedTargetZ = bestTargetZ + SPRING_CRUISE_HEIGHT;
      elevationDist = Math.max(24, bestDist - spawnOffset);
      hasLockedTarget = true;
    }
  }

  const estTime = Math.max(0.015, elevationDist / Math.max(120, speed));
  const initialVz = hasLockedTarget
    ? Math.max(-MAX_SPRING_VZ, Math.min(MAX_SPRING_VZ, (lockedTargetZ - startZ) / estTime))
    : 0;

  for (let i = 0; i < count; i++) {
    let angleOffset = 0;
    if (count === 1) {
      if (!precision && spreadRad > 0) {
        angleOffset = (ctx.rand() - 0.5) * spreadRad;
      }
    } else {
      angleOffset = -spreadRad / 2 + (spreadRad * i) / (count - 1);
    }

    const angle = normalizeAngle(aimBaseAngle + angleOffset);
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    const rawMuzzle = {
      x: attacker.pos.x + dirX * effectiveSpawnOffset,
      y: attacker.pos.y + dirY * effectiveSpawnOffset,
    };
    if (
      water &&
      ctx.arena.obstacles.some(
        (o) =>
          (!o.jumpable || o.surfaceHeight! >= startZ) &&
          segmentIntersectsRect(attacker.pos, rawMuzzle, o)
      )
    ) {
      ctx.emit({ type: 'dart-water-blocked', pos: rawMuzzle, z: startZ });
      continue;
    }
    const muzzleHitR = DART_RADIUS * 0.7 * (useMega ? MEGA_SHOT_RADIUS_MULT : 1);
    const muzzle =
      !water &&
      collidesWithSpringObstacle(ctx, rawMuzzle, muzzleHitR, startZ, attacker.z, lockedTargetZ)
        ? { x: attacker.pos.x + dirX * 4, y: attacker.pos.y + dirY * 4 }
        : rawMuzzle;
    ctx.darts.push({
      id: ctx.allocEntityId(),
      ownerId: attacker.id,
      color: water ? '#49caff' : snow ? '#eef7ff' : attacker.color,
      pos: muzzle,
      z: startZ,
      launchZ: attacker.z,
      vz: initialVz,
      targetZ: lockedTargetZ,
      elevationDist,
      vel: {
        x: dirX * speed,
        y: dirY * speed,
      },
      angle,
      precision,
      charge: !water && precision ? charge : 0,
      homingTurnedRad: 0,
      distanceTraveled: 0,
      powerShot,
      megaShot: useMega || undefined,
      waterJet: water ? true : undefined,
      snowball: snow || undefined,
      maxRange: range,
      damage:
        ctx.getPlayerStats(attacker).springDamage *
        ctx.getEffectiveStatScale(attacker) *
        damageScale *
        getElevationDamageMult(attacker.z),
      radius: dartRadius,
      bouncesLeft: useMega || water || snow ? 0 : Math.max(0, Math.round(ctx.config.dartBounces)),
      hasBounced: false,
      sinceBounce: 99,
      stuckTimer: 0,
      grounded: false,
      collectible: !useMega && !water && !snow && i === 0,
      pickupDelay: 0,
      groundAge: 0,
      scatterVel: { x: 0, y: 0 },
      alive: true,
    });
  }

  const megaBurstPos = useMega
    ? {
        x: attacker.pos.x + Math.cos(aimBaseAngle) * effectiveSpawnOffset,
        y: attacker.pos.y + Math.sin(aimBaseAngle) * effectiveSpawnOffset,
      }
    : undefined;
  ctx.emit({
    type: 'dart-throw',
    attacker,
    powerShot,
    megaShot: useMega,
    megaBurstPos,
    startZ,
  });
}

function canCatStandOnFloorAt(ctx: CoreContext, pt: Vec2): boolean {
  if (outsideArena(ctx.arena, pt, PLAYER_RADIUS)) return false;
  if (
    ctx.feeder &&
    Math.hypot(pt.x - ctx.feeder.pos.x, pt.y - ctx.feeder.pos.y) <
      ctx.feeder.bodyRadius + PLAYER_RADIUS
  ) {
    return false;
  }
  for (const obs of ctx.arena.obstacles) {
    if ((!obs.jumpable || (obs.trampolineOnly && !obs.passUnder)) && circleIntersectsRect(pt, PLAYER_RADIUS, obs)) {
      return false;
    }
  }
  return true;
}

function isFloorSpringReachable(ctx: CoreContext, pos: Vec2): boolean {
  if (canCatStandOnFloorAt(ctx, pos)) return true;
  const maxStandOffset = PLAYER_RADIUS + DART_RADIUS + SPRING_PICKUP_EXTRA_REACH - 8;
  for (const r of [20, maxStandOffset]) {
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const stand = { x: pos.x + Math.cos(ang) * r, y: pos.y + Math.sin(ang) * r };
      if (!canCatStandOnFloorAt(ctx, stand)) continue;
      const blocked = ctx.arena.obstacles.some(
        (obs) =>
          (!obs.jumpable || (obs.trampolineOnly && !obs.passUnder)) &&
          segmentIntersectsRect(stand, pos, obs)
      );
      if (!blocked) return true;
    }
  }
  return false;
}

/**
 * Nudges an in-bounds grounded floor spring out of tight dead pockets (e.g., narrow gaps behind
 * corner plants, toilet tanks, or elevated bases) where no cat can physically stand to pick it up.
 */
function rescueUnreachableFloorSpring(ctx: CoreContext, dart: DartProjectile): void {
  if (!dart.collectible || !dart.grounded || dart.z > 5 || dart.vz !== 0) return;
  if (outsideArena(ctx.arena, dart.pos, 0)) return;
  if (isFloorSpringReachable(ctx, dart.pos)) return;

  const baseAng = Math.atan2(
    ctx.arena.height * 0.5 - dart.pos.y,
    ctx.arena.width * 0.5 - dart.pos.x
  );
  for (const r of [20, 36, 52, 72, 96, 128, 168]) {
    for (let i = 0; i < 16; i++) {
      const offset = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
      const ang = baseAng + offset;
      const cand = { x: dart.pos.x + Math.cos(ang) * r, y: dart.pos.y + Math.sin(ang) * r };
      if (!canCatStandOnFloorAt(ctx, cand)) continue;
      if (getJumpableSurfaceAt(ctx.arena, cand, 0, 10) > 5) continue;
      dart.pos.x = cand.x;
      dart.pos.y = cand.y;
      dart.z = 0;
      return;
    }
  }
}

function dropSpringToFloor(
  ctx: CoreContext,
  dart: DartProjectile,
  scatterAngle?: number,
  scatterSpeed = 0
): void {
  if (!dart.collectible) {
    dart.alive = false;
    return;
  }
  dart.grounded = true;
  dart.stuckTimer = SPRING_FLOP_TIME;
  dart.groundAge = 0;
  dart.vel.x = 0;
  dart.vel.y = 0;
  const surfZ = getJumpableSurfaceAt(ctx.arena, dart.pos, 0, dart.z + 10);
  if (scatterSpeed > 0) {
    const ang = scatterAngle ?? dart.angle + Math.PI;
    dart.scatterVel.x = Math.cos(ang) * scatterSpeed;
    dart.scatterVel.y = Math.sin(ang) * scatterSpeed;
    dart.z = Math.max(surfZ + 6, dart.z);
    dart.vz = 155;
    dart.pickupDelay = 0.3;
  } else {
    dart.scatterVel.x = 0;
    dart.scatterVel.y = 0;
    dart.z = surfZ;
    dart.vz = 0;
    dart.pickupDelay = 0.16;
    rescueUnreachableFloorSpring(ctx, dart);
    ctx.emit({ type: 'spring-flop', pos: dart.pos });
  }
}

/** Capped mid-flight tracking for springs, snowballs, water jets, and quick-thrown items. */
export function steerQuickThrow(
  ctx: CoreContext,
  shot: Pick<DartProjectile, 'angle' | 'pos' | 'z' | 'homingTurnedRad'>,
  owner: PlayerState | undefined,
  range: number,
  dt: number,
  rateScale = 1,
  coneRad = SPRING_HOMING_CONE_RAD,
  maxBendRad = SPRING_HOMING_MAX_BEND_RAD
): PlayerState | null {
  const rate = ((Math.max(0, ctx.config.dartHomingTurnRate) * rateScale) * Math.PI) / 180;
  const remaining = maxBendRad - shot.homingTurnedRad;
  if (!rate || remaining <= 0 || range <= 0) return null;

  let turn = Infinity;
  let bestCat: PlayerState | null = null;
  const consider = (cat: PlayerState) => {
    if (cat.hp <= 0 || (owner && !ctx.areEnemies(owner, cat))) return;
    if (
      cat.jumpPhase === 'airborne' &&
      cat.z + CAT_AIRBORNE_PAW_TUCK > shot.z + SPRING_VERTICAL_HALF_HEIGHT + 4
    ) {
      return;
    }
    const dx = cat.pos.x - shot.pos.x;
    const dy = cat.pos.y - shot.pos.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 14 || distance > range) return;
    const diff = normalizeAngle(Math.atan2(dy, dx) - shot.angle);
    if (
      Math.abs(diff) <= coneRad &&
      Math.abs(diff) < Math.abs(turn) &&
      hasClearSpringLOS(ctx, shot.pos, cat.pos, Math.max(0, shot.z - SPRING_CRUISE_HEIGHT), cat.z)
    ) {
      turn = diff;
      bestCat = cat;
    }
  };
  for (const cat of ctx.players) consider(cat);
  for (const clone of ctx.shadowClones) if (clone.alive) consider(clone.state);
  if (!bestCat || !Number.isFinite(turn) || turn === 0) return null;

  const limit = Math.min(rate * dt, remaining);
  const delta = Math.max(-limit, Math.min(limit, turn));
  shot.angle = normalizeAngle(shot.angle + delta);
  shot.homingTurnedRad += Math.abs(delta);
  return bestCat;
}

/** Computes actual impact damage for a projectile, applying the low-to-high penalty for Toy Springs. */
export function effectiveDartDamage(dart: DartProjectile, targetZ: number): number {
  if (dart.waterJet || dart.snowball || dart.waterParkJet) return dart.damage;
  const launchZ = dart.launchZ ?? Math.max(0, dart.z - SPRING_CRUISE_HEIGHT);
  return dart.damage * getSpringUphillDamageMult(launchZ, targetZ);
}

/**
 * Diving high-ground splash for regular (non-Mega Shot) Toy Springs / Snowballs / Water Jets:
 * launching from elevated furniture/canopy (`launchZ >= 35`) onto a lower target or floor
 * (`launchZ - impactZ >= 25`) deals light AOE splash that scales in radius with launch height.
 */
function detonateHighGroundSpringSplash(
  ctx: CoreContext,
  dart: DartProjectile,
  impactZ: number,
  excludePlayerId: PlayerId | null = null
): void {
  if (dart.megaShot || dart.waterParkJet) return;
  const launchZ = dart.launchZ ?? 0;
  const radius = getHighGroundSplashRadius(launchZ, impactZ);
  if (radius <= 0) return;

  const owner = ctx.players[dart.ownerId];
  const blastPos = { x: dart.pos.x, y: dart.pos.y };
  const splashPlayers: Array<{ p: PlayerState; dx: number; dy: number; dist: number; maxReach: number }> = [];

  for (const p of ctx.players) {
    if (p.hp <= 0 || p.tunnelState || p.id === excludePlayerId) continue;
    if (!ctx.areEnemyIds(dart.ownerId, p.id)) continue;
    if (Math.abs(p.z - impactZ) > 58) continue;
    const dx = p.pos.x - blastPos.x;
    const dy = p.pos.y - blastPos.y;
    const dist = Math.hypot(dx, dy);
    const maxReach = radius + p.radius;
    if (dist > maxReach) continue;
    if (
      ctx.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(blastPos, p.pos, obs)
      )
    ) {
      continue;
    }
    splashPlayers.push({ p, dx, dy, dist, maxReach });
  }

  const splashClones: Array<{ cl: (typeof ctx.shadowClones)[number]; dx: number; dy: number; dist: number; maxReach: number }> = [];
  for (const cl of ctx.shadowClones) {
    if (!cl.alive || !ctx.areEnemyIds(dart.ownerId, cl.ownerId)) continue;
    if (Math.abs(cl.state.z - impactZ) > 58) continue;
    const dx = cl.state.pos.x - blastPos.x;
    const dy = cl.state.pos.y - blastPos.y;
    const dist = Math.hypot(dx, dy);
    const maxReach = radius + cl.state.radius;
    if (dist > maxReach) continue;
    splashClones.push({ cl, dx, dy, dist, maxReach });
  }

  if (splashPlayers.length === 0 && splashClones.length === 0 && excludePlayerId === null) return;

  ctx.emit({
    type: 'spring-high-splash',
    pos: blastPos,
    z: impactZ,
    radius,
    color: dart.color,
    snowball: Boolean(dart.snowball),
    water: Boolean(ctx.arena.bath),
  });

  const totalHits = (excludePlayerId !== null ? 1 : 0) + splashPlayers.length;
  const { damageMult: crowdDmgMult, knockbackMult: crowdKbMult } = crowdHitMultipliers(totalHits);

  for (const { p, dx, dy, dist, maxReach } of splashPlayers) {
    const falloff = 0.5 + 0.5 * (1 - dist / maxReach);
    const nd = dist > 1e-3 ? dist : 1;
    const kb = HIGH_GROUND_SPLASH_KNOCKBACK * falloff * crowdKbMult;
    if (p.bath) {
      soakBath(p, 1, dart.ownerId);
    }
    const splashHitDash = p.dashTimer > 0;
    if (splashHitDash) {
      p.dashTimer = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.vel.x = 0;
      p.vel.y = 0;
    }
    ctx.damagePlayer(
      p,
      effectiveDartDamage(dart, p.z) *
        HIGH_GROUND_SPLASH_DAMAGE_FRAC *
        falloff *
        crowdDmgMult *
        (splashHitDash ? DASH_SPRING_HIT_DAMAGE_MULT : 1),
      (dx / nd) * kb,
      (dy / nd) * kb,
      'spring',
      owner
    );
    if (p.bath && !p.hp) p.bath.killedBy = dart.ownerId;
  }
  if (owner && owner.hp > 0 && splashPlayers.length > 0) {
    ctx.addSkillMeter(owner, HIGH_GROUND_SPLASH_SKILL_GAIN * splashPlayers.length);
  }

  for (const { cl, dx, dy, dist, maxReach } of splashClones) {
    const falloff = 0.5 + 0.5 * (1 - dist / maxReach);
    const nd = dist > 1e-3 ? dist : 1;
    const kb = HIGH_GROUND_SPLASH_KNOCKBACK * falloff * crowdKbMult;
    ctx.damageShadowClone(
      cl,
      effectiveDartDamage(dart, cl.state.z) * HIGH_GROUND_SPLASH_DAMAGE_FRAC * falloff * crowdDmgMult,
      (dx / nd) * kb,
      (dy / nd) * kb,
      'spring',
      owner
    );
  }
}

/** Detonates an oversized Mega Shot projectile in an AOE shockwave. */
export function detonateMegaShot(
  ctx: CoreContext,
  dart: DartProjectile,
  excludePlayerId: PlayerId | null = null,
  excludeBoatId: number | null = null
): void {
  const owner = ctx.players[dart.ownerId];
  const r = MEGA_SHOT_BLAST_RADIUS;
  const blastPos = { x: dart.pos.x, y: dart.pos.y };

  ctx.emit({ type: 'mega-blast', pos: blastPos, z: dart.z, radius: r, owner });
  if (dart.waterParkJet) {
    const z = ctx.arena.waterpark
      ? getWaterElevation(ctx.arena, blastPos, ctx.waterPark.whirlpoolState)
      : 0;
    ctx.waterPark.spawnWaterSplash(blastPos, 54, 'jet-hit', z);
  }

  const handledInBoat = new Set<PlayerId>();
  if (excludePlayerId !== null) handledInBoat.add(excludePlayerId);

  ctx.waterPark.handleMegaShotSplash(dart, blastPos, owner, r, excludeBoatId, handledInBoat);

  const splashPlayers: Array<{ p: PlayerState; dx: number; dy: number; dist: number; maxReach: number }> = [];
  for (const p of ctx.players) {
    if (p.hp <= 0 || p.tunnelState || handledInBoat.has(p.id)) continue;
    if (!ctx.areEnemyIds(dart.ownerId, p.id)) continue;
    if (ctx.arena.waterpark && p.waterpark && p.waterpark.kayakId !== null) continue;
    if (Math.abs(p.z - dart.z) > 68) continue;
    const dx = p.pos.x - blastPos.x;
    const dy = p.pos.y - blastPos.y;
    const dist = Math.hypot(dx, dy);
    const maxReach = r + p.radius;
    if (dist > maxReach) continue;
    splashPlayers.push({ p, dx, dy, dist, maxReach });
  }

  const totalEnemyHits = (excludePlayerId !== null ? 1 : 0) + splashPlayers.length;
  const { damageMult: crowdDmgMult, knockbackMult: crowdKbMult } = crowdHitMultipliers(totalEnemyHits);

  for (const { p, dx, dy, dist, maxReach } of splashPlayers) {
    const falloff = 0.5 + 0.5 * (1 - dist / maxReach);
    const nd = dist > 1e-3 ? dist : 1;
    const kb = MEGA_SHOT_SPLASH_KNOCKBACK * falloff * crowdKbMult;
    if (p.bath) {
      soakBath(p, 1, dart.ownerId);
    }
    const splashHitDash = p.dashTimer > 0;
    if (splashHitDash) {
      p.dashTimer = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.vel.x = 0;
      p.vel.y = 0;
    }
    ctx.damagePlayer(
      p,
      effectiveDartDamage(dart, p.z) *
        MEGA_SHOT_SPLASH_DAMAGE_FRAC *
        falloff *
        crowdDmgMult *
        (splashHitDash ? DASH_SPRING_HIT_DAMAGE_MULT : 1),
      (dx / nd) * kb,
      (dy / nd) * kb,
      'spring',
      owner
    );
    if (p.bath && !p.hp) p.bath.killedBy = dart.ownerId;
    if (p.waterpark && !p.hp) p.waterpark.killedBy = dart.ownerId;
  }

  for (const cl of ctx.shadowClones) {
    if (!cl.alive || !ctx.areEnemyIds(dart.ownerId, cl.ownerId)) continue;
    if (Math.abs(cl.state.z - dart.z) > 68) continue;
    const dx = cl.state.pos.x - blastPos.x;
    const dy = cl.state.pos.y - blastPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > r + cl.state.radius) continue;
    const nd = dist > 1e-3 ? dist : 1;
    ctx.damageShadowClone(
      cl,
      effectiveDartDamage(dart, cl.state.z) * MEGA_SHOT_SPLASH_DAMAGE_FRAC,
      (dx / nd) * MEGA_SHOT_SPLASH_KNOCKBACK,
      (dy / nd) * MEGA_SHOT_SPLASH_KNOCKBACK,
      'spring',
      owner
    );
  }

  if (dart.z <= 58) {
    const blastBombs = ctx.bombs.filter(
      (b) => Math.hypot(b.pos.x - blastPos.x, b.pos.y - blastPos.y) <= r + b.radius
    );
    for (const b of blastBombs) {
      ctx.detonateBombById(b.id, owner);
    }
  }
  const blastBoxes = ctx.boxes.filter(
    (box) =>
      Math.abs(dart.z - (box.z ?? 0)) <= 58 &&
      Math.hypot(box.pos.x - blastPos.x, box.pos.y - blastPos.y) <= r + box.radius
  );
  for (const box of blastBoxes) {
    ctx.breakBox(box, owner);
  }
}

export function updateDarts(ctx: CoreContext, dt: number): void {
  for (const dart of ctx.darts) {
    if (!dart.alive) continue;
    dart.sinceBounce += dt;

    if (dart.grounded) {
      dart.groundAge += dt;
      dart.stuckTimer = Math.max(0, dart.stuckTimer - dt);
      dart.pickupDelay = Math.max(0, dart.pickupDelay - dt);

      const scSpd = Math.hypot(dart.scatterVel.x, dart.scatterVel.y);
      const wasScattering = scSpd > 1;
      if (wasScattering) {
        const nx = dart.pos.x + dart.scatterVel.x * dt;
        const ny = dart.pos.y + dart.scatterVel.y * dt;
        const hitR = dart.radius + 3;
        if (!collidesWithSolidObstacle(ctx, { x: nx, y: dart.pos.y }, hitR)) {
          dart.pos.x = nx;
        } else {
          dart.scatterVel.x *= -0.45;
        }
        if (!collidesWithSolidObstacle(ctx, { x: dart.pos.x, y: ny }, hitR)) {
          dart.pos.y = ny;
        } else {
          dart.scatterVel.y *= -0.45;
        }
        const damp = Math.exp(-7.5 * dt);
        dart.scatterVel.x *= damp;
        dart.scatterVel.y *= damp;
      } else {
        dart.scatterVel.x = 0;
        dart.scatterVel.y = 0;
      }

      const surfZ = getJumpableSurfaceAt(ctx.arena, dart.pos, 0, dart.z + 10);
      let justLanded = false;
      if (dart.z > surfZ || dart.vz > 0) {
        dart.vz -= 980 * dt;
        dart.z += dart.vz * dt;
        if (dart.z <= surfZ) {
          dart.z = surfZ;
          dart.vz = 0;
          justLanded = true;
          ctx.emit({ type: 'spring-flop', pos: dart.pos });
        }
      } else {
        dart.z = surfZ;
      }
      if (
        (justLanded || (wasScattering && Math.hypot(dart.scatterVel.x, dart.scatterVel.y) <= 1)) &&
        dart.vz === 0
      ) {
        rescueUnreachableFloorSpring(ctx, dart);
      }

      if (dart.pickupDelay <= 0) {
        const isMegaPickup = Boolean(dart.megaShot);
        let picker: PlayerState | null = null;
        let bestDist = Infinity;
        for (const p of ctx.players) {
          if (p.hp <= 0) continue;
          const totalCarry = p.springs + p.megaShotCharges;
          if (isMegaPickup) {
            if (p.megaShotCharges >= SPRING_MAX_CARRY) continue;
          } else {
            if (totalCarry >= SPRING_MAX_CARRY) continue;
          }
          if (Math.abs(p.z - dart.z) > SPRING_PICKUP_MAX_VERTICAL_DIFF) continue;
          const extraReach = p.skillActive === 'roomba-ride' ? ROOMBA_RIDE.springSuctionBonus : 0;
          const d = Math.hypot(p.pos.x - dart.pos.x, p.pos.y - dart.pos.y);
          if (d <= p.radius + dart.radius + SPRING_PICKUP_EXTRA_REACH + extraReach && d < bestDist) {
            bestDist = d;
            picker = p;
          }
        }
        if (picker) {
          if (isMegaPickup) {
            if (picker.springs + picker.megaShotCharges >= SPRING_MAX_CARRY && picker.springs > 0) {
              picker.springs = Math.max(0, picker.springs - 1);
            }
            picker.megaShotCharges = Math.min(SPRING_MAX_CARRY, picker.megaShotCharges + 1);
            picker.megaShotMax = Math.max(SPRING_MAX_CARRY, picker.megaShotMax, picker.megaShotCharges);
            picker.megaShotSpendTimer = 0;
            picker.megaShotSpendSlot = -1;
          } else {
            const room = Math.max(0, SPRING_MAX_CARRY - picker.megaShotCharges);
            picker.springs = Math.min(room, picker.springs + 1);
          }
          picker.emptySpringFlashTimer = 0;
          dart.alive = false;
          ctx.emit({
            type: 'spring-pickup',
            pos: dart.pos,
            z: dart.z,
            picker,
            megaShot: isMegaPickup || undefined,
          });
        }
      }
      continue;
    }

    const subSteps = 3;
    const subDt = dt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      const owner = ctx.players[dart.ownerId];
      const dartSpd = Math.hypot(dart.vel.x, dart.vel.y) || 1;

      const usesSpringTracking = !dart.waterParkJet && !dart.waterJet;
      let steeredCat: PlayerState | null = null;
      if (!dart.waterParkJet && !dart.hasBounced) {
        if (usesSpringTracking) {
          const c = dart.precision ? Math.max(0, Math.min(1, dart.charge ?? 0)) : 0;
          steeredCat = steerQuickThrow(
            ctx,
            dart,
            owner,
            dart.maxRange,
            subDt,
            1 + 0.4 * c,
            SPRING_HOMING_CONE_RAD * (1 + 0.2 * c),
            SPRING_HOMING_MAX_BEND_RAD * (1 + 0.35 * c)
          );
        } else if (!dart.precision) {
          steeredCat = steerQuickThrow(
            ctx,
            dart,
            owner,
            dart.maxRange,
            subDt,
            SECONDARY_HOMING_RATE_SCALE,
            SECONDARY_HOMING_CONE_RAD,
            SECONDARY_HOMING_MAX_BEND_RAD
          );
        }
      }
      if (steeredCat) {
        dart.vel.x = Math.cos(dart.angle) * dartSpd;
        dart.vel.y = Math.sin(dart.angle) * dartSpd;
        if (steeredCat.jumpPhase !== 'airborne') {
          const dToCat = Math.hypot(steeredCat.pos.x - dart.pos.x, steeredCat.pos.y - dart.pos.y);
          dart.targetZ = steeredCat.z + SPRING_CRUISE_HEIGHT;
          dart.elevationDist = Math.min(
            dart.elevationDist,
            dart.distanceTraveled + Math.max(8, dToCat)
          );
        }
      }

      const prevX = dart.pos.x;
      const prevY = dart.pos.y;
      const prevZ = dart.z;
      const stepX = dart.vel.x * subDt;
      const stepY = dart.vel.y * subDt;
      dart.pos.x += stepX;
      dart.pos.y += stepY;
      dart.distanceTraveled += Math.hypot(stepX, stepY);

      if (dart.distanceTraveled >= dart.maxRange) {
        if (dart.megaShot) {
          dart.alive = false;
          detonateMegaShot(ctx, dart);
        } else {
          const floorZ = getJumpableSurfaceAt(ctx.arena, dart.pos, 0, dart.z + 10);
          detonateHighGroundSpringSplash(ctx, dart, floorZ, null);
          dropSpringToFloor(ctx, dart);
          ctx.emit({
            type: 'spring-end-range',
            pos: dart.pos,
            z: dart.z,
            color: dart.color,
            snowball: Boolean(dart.snowball),
          });
        }
        break;
      }

      const descending = !dart.hasBounced && dart.targetZ < dart.z - 2;
      const ignorePassUnderAbove = descending ? dart.targetZ + 12 : undefined;
      let surfaceHere = getJumpableSurfaceAt(
        ctx.arena,
        dart.pos,
        ctx.arena.bath ? 4 : descending ? 0 : 4,
        dart.z + 10,
        ignorePassUnderAbove
      );
      if (!dart.hasBounced && dart.launchZ !== undefined) {
        for (const obs of ctx.arena.obstacles) {
          if (
            !obs.jumpable &&
            obs.solidHeight !== undefined &&
            dart.launchZ > obs.solidHeight &&
            obs.solidHeight > surfaceHere &&
            onFootprint(dart.pos, obs, 4)
          ) {
            surfaceHere = obs.solidHeight;
          }
        }
        if (
          ctx.feeder &&
          !ctx.arena.waterpark &&
          dart.launchZ > FEEDER_SOLID_HEIGHT &&
          FEEDER_SOLID_HEIGHT > surfaceHere &&
          Math.hypot(dart.pos.x - ctx.feeder.pos.x, dart.pos.y - ctx.feeder.pos.y) <=
            ctx.feeder.bodyRadius + 4
        ) {
          surfaceHere = FEEDER_SOLID_HEIGHT;
        }
      }
      if (ctx.arena.bath && surfaceHere >= dart.z) {
        dart.alive = false;
        if (dart.megaShot) {
          detonateMegaShot(ctx, dart);
        } else {
          detonateHighGroundSpringSplash(ctx, dart, surfaceHere, null);
          ctx.emit({
            type: 'water-jet-burst',
            pos: dart.pos,
            z: dart.z,
            color: dart.color,
            powerShot: Boolean(dart.powerShot),
            hitCat: false,
          });
        }
        break;
      }
      const canClearSurface =
        dart.z >= surfaceHere || (!dart.hasBounced && dart.targetZ > surfaceHere);
      const effSurfaceHere = canClearSurface ? surfaceHere : 0;
      const minClearZ =
        effSurfaceHere + (descending && effSurfaceHere > 0 ? 6 : SPRING_CRUISE_HEIGHT);
      const remainingElevDist = dart.elevationDist - dart.distanceTraveled;

      if (!dart.hasBounced && dart.distanceTraveled <= dart.elevationDist + 24) {
        const desiredZ = Math.max(minClearZ, dart.targetZ);
        const effRemDist = remainingElevDist > 0 ? Math.max(4, remainingElevDist) : 4;
        const remTime = Math.max(subDt, effRemDist / Math.max(120, dartSpd));
        const reqVz = Math.max(
          -MAX_SPRING_VZ,
          Math.min(MAX_SPRING_VZ, (desiredZ - dart.z) / remTime)
        );
        if (Math.abs(reqVz) > 460 || remainingElevDist <= 10) {
          dart.vz = reqVz;
        } else {
          dart.vz += (reqVz - dart.vz) * Math.min(1, subDt * 24);
        }
        dart.z += dart.vz * subDt;
        if (
          (prevZ <= desiredZ && dart.z > desiredZ) ||
          (prevZ >= desiredZ && dart.z < desiredZ)
        ) {
          dart.z = desiredZ;
          dart.vz *= 0.25;
        }
        if (dart.z < minClearZ) {
          dart.z += (minClearZ - dart.z) * Math.min(1, subDt * 22);
          dart.vz = (dart.z - prevZ) / Math.max(1e-4, subDt);
        }
      } else {
        const holdTarget = !dart.hasBounced && dart.distanceTraveled <= dart.elevationDist + 45;
        const desiredZ = holdTarget
          ? Math.max(minClearZ, dart.targetZ)
          : Math.max(minClearZ, SPRING_CRUISE_HEIGHT);
        const rate = dart.z < minClearZ ? 20 : holdTarget ? 12 : 6;
        dart.z += (desiredZ - dart.z) * Math.min(1, subDt * rate);
        dart.vz = (dart.z - prevZ) / Math.max(1e-4, subDt);
      }

      // Hit a Backyard Lawn Sprinkler turret?
      if (ctx.sprinklers.length > 0 && dart.z < 52) {
        let hitSp = false;
        for (const sp of ctx.sprinklers) {
          const sdist = Math.hypot(sp.pos.x - dart.pos.x, sp.pos.y - dart.pos.y);
          if (sdist <= BACKYARD.sprinkler.turretRadius + dart.radius + BACKYARD.sprinkler.springHitPad) {
            const outcome = triggerSprinklerHit(
              ctx.arena,
              sp,
              dart.ownerId,
              dart.vel.x,
              dart.vel.y,
              () => ctx.rand()
            );
            if (outcome) {
              ctx.emit({ type: 'sprinkler-hit', pos: sp.pos, outcome, fromDart: true });
            }
            const backAng = Math.atan2(dart.pos.y - sp.pos.y, dart.pos.x - sp.pos.x);
            dropSpringToFloor(ctx, dart, backAng, 130);
            hitSp = true;
            break;
          }
        }
        if (hitSp) break;
      }

      const hitR = dart.radius * 0.7;
      if (dart.waterParkJet) {
        if (ctx.waterPark.handleWaterParkJetStep(dart, hitR)) break;
      } else if (
        collidesWithSpringObstacle(
          ctx,
          dart.pos,
          hitR,
          dart.z,
          dart.hasBounced ? undefined : dart.launchZ,
          dart.hasBounced ? undefined : dart.targetZ
        )
      ) {
        if (dart.megaShot) {
          dart.pos.x = prevX;
          dart.pos.y = prevY;
          dart.alive = false;
          detonateMegaShot(ctx, dart);
        } else if (dart.bouncesLeft > 0) {
          dart.pos.x = prevX;
          dart.pos.y = prevY;
          reflectSpring(
            ctx,
            dart.pos,
            stepX,
            stepY,
            hitR,
            dart.vel,
            dart.z,
            dart.hasBounced ? undefined : dart.launchZ,
            dart.hasBounced ? undefined : dart.targetZ
          );
          dart.angle = Math.atan2(dart.vel.y, dart.vel.x);
          dart.bouncesLeft -= 1;
          dart.hasBounced = true;
          dart.sinceBounce = 0;
          dart.targetZ = SPRING_CRUISE_HEIGHT;
          ctx.emit({ type: 'spring-bounce', pos: dart.pos, z: dart.z, burst: true });
        } else {
          dart.pos.x = prevX;
          dart.pos.y = prevY;
          dropSpringToFloor(ctx, dart);
          ctx.emit({
            type: 'spring-wall-stop',
            pos: dart.pos,
            z: dart.z,
            snowball: Boolean(dart.snowball),
          });
        }
        break;
      }

      // Hit a cat?
      const victim = ctx.players.find(
        (p) =>
          p.hp > 0 &&
          !p.tunnelState &&
          !(dart.waterParkJet && p.waterpark && p.waterpark.kayakId !== null) &&
          (p.id === dart.ownerId ? dart.hasBounced : ctx.areEnemyIds(dart.ownerId, p.id)) &&
          Math.hypot(p.pos.x - dart.pos.x, p.pos.y - dart.pos.y) <=
            p.radius + dart.radius + DART_CAT_HIT_EXTRA &&
          isSpringAtCatHeight(dart, p)
      );
      if (victim) {
        dart.alive = false;
        const speed = Math.hypot(dart.vel.x, dart.vel.y) || 1;
        const hitVx = dart.vel.x / speed;
        const hitVy = dart.vel.y / speed;
        if (victim.bath) {
          soakBath(victim, dart.powerShot || dart.megaShot ? BATH.power.wet : 1, dart.ownerId);
          ctx.emit({
            type: 'water-jet-burst',
            pos: dart.pos,
            z: dart.z,
            color: dart.color,
            powerShot: Boolean(dart.powerShot),
            hitCat: true,
          });
        } else if (dart.snowball) {
          ctx.emit({ type: 'snowball-splat', pos: dart.pos, z: dart.z, size: 'hit' });
        } else if (dart.waterParkJet && victim.waterpark) {
          ctx.emit({
            type: 'water-jet-burst',
            pos: dart.pos,
            z: dart.z,
            color: dart.color,
            powerShot: Boolean(dart.powerShot),
            hitCat: true,
            waterPark: true,
          });
        }
        const bathSlip =
          victim.bath && slippery(ctx.arena, victim) ? bathTileSlipperiness(ctx.simTime) : 0;
        const wetSlipMult =
          victim.bath && bathSlip > 0
            ? 1 + ((BATH.wetKnockbackScale[victim.bath.wet] ?? 1) - 1) * bathSlip
            : 1;
        const impact =
          (victim.bath
            ? BATH.impact * (dart.powerShot ? BATH.power.impact : 1) * wetSlipMult
            : dart.waterParkJet
              ? 145
              : 210) * (dart.megaShot ? MEGA_SHOT_KNOCKBACK_MULT : 1);
        if (victim.bath && victim.bath.wet >= 2 && bathSlip > 0.15) {
          victim.knockbackLockTimer = Math.max(
            victim.knockbackLockTimer,
            (dart.powerShot ? 0.24 : 0.16) * bathSlip
          );
        }
        const hitDuringDash = victim.dashTimer > 0;
        const dashHitMult = hitDuringDash ? DASH_SPRING_HIT_DAMAGE_MULT : 1;
        if (hitDuringDash) {
          victim.dashTimer = 0;
          victim.selfVel.x = 0;
          victim.selfVel.y = 0;
          victim.vel.x = 0;
          victim.vel.y = 0;
        }
        const shooter = ctx.players[dart.ownerId];
        ctx.damagePlayer(
          victim,
          effectiveDartDamage(dart, victim.z) * dashHitMult,
          hitVx * impact,
          hitVy * impact,
          'spring',
          shooter
        );
        if (shooter && shooter.hp > 0 && ctx.areEnemies(shooter, victim)) {
          const gain =
            dart.powerShot && victim.bath ? MAP_ITEM_HIT_SKILL_GAIN : RANGED_HIT_SKILL_GAIN;
          ctx.addSkillMeter(shooter, gain);
        }
        if (victim.bath && !victim.hp) victim.bath.killedBy = dart.ownerId;
        if (victim.waterpark && !victim.hp) victim.waterpark.killedBy = dart.ownerId;
        if (dart.megaShot) {
          detonateMegaShot(ctx, dart, victim.id);
        } else {
          detonateHighGroundSpringSplash(ctx, dart, victim.z, victim.id);
        }
        break;
      }

      // Hit an enemy Shadow Clone?
      const hitClone = ctx.shadowClones.find(
        (cl) =>
          cl.alive &&
          (cl.ownerId === dart.ownerId
            ? dart.hasBounced
            : ctx.areEnemyIds(dart.ownerId, cl.ownerId)) &&
          Math.hypot(cl.state.pos.x - dart.pos.x, cl.state.pos.y - dart.pos.y) <=
            cl.state.radius + dart.radius + DART_CAT_HIT_EXTRA &&
          isSpringAtCatHeight(dart, cl.state)
      );
      if (hitClone) {
        dart.alive = false;
        const speed = Math.hypot(dart.vel.x, dart.vel.y) || 1;
        const hitVx = dart.vel.x / speed;
        const hitVy = dart.vel.y / speed;
        ctx.damageShadowClone(
          hitClone,
          effectiveDartDamage(dart, hitClone.state.z),
          hitVx * 210,
          hitVy * 210,
          'spring',
          ctx.players[dart.ownerId]
        );
        if (dart.megaShot) {
          detonateMegaShot(ctx, dart);
        } else {
          detonateHighGroundSpringSplash(ctx, dart, hitClone.state.z, null);
        }
        break;
      }

      // Hit a floor water balloon?
      if (dart.z <= 42) {
        const hitBomb = ctx.bombs.find(
          (b) => Math.hypot(b.pos.x - dart.pos.x, b.pos.y - dart.pos.y) <= b.radius + dart.radius
        );
        if (hitBomb) {
          dart.alive = false;
          ctx.detonateBombById(hitBomb.id, ctx.players[dart.ownerId]);
          if (dart.megaShot) {
            detonateMegaShot(ctx, dart);
          }
          break;
        }
      }

      // Hit a breakable mystery box?
      const hitBox = ctx.boxes.find(
        (box) =>
          Math.abs(dart.z - (box.z ?? 0)) <= 42 &&
          Math.hypot(box.pos.x - dart.pos.x, box.pos.y - dart.pos.y) <=
            box.radius + dart.radius + 4
      );
      if (hitBox) {
        if (dart.megaShot) {
          dart.alive = false;
          ctx.breakBox(hitBox, ctx.players[dart.ownerId]);
          detonateMegaShot(ctx, dart);
        } else {
          const bounceAng = dart.angle + Math.PI + (ctx.rand() - 0.5) * 0.9;
          dropSpringToFloor(ctx, dart, bounceAng, 135);
          if (dart.snowball) {
            ctx.emit({ type: 'snowball-splat', pos: dart.pos, z: dart.z, size: 'box' });
          }
          ctx.breakBox(hitBox, ctx.players[dart.ownerId]);
        }
        break;
      }
    }
  }

  ctx.darts = ctx.darts.filter((d) => d.alive);

  // Periodic probabilistic floor Toy Spring spawner
  if (ctx.arena.bath || ctx.arena.snowBackyard || ctx.arena.waterpark) return;
  ctx.springSpawnTimer -= dt;
  if (ctx.springSpawnTimer <= 0) {
    ctx.springSpawnTimer = SPRING_SPAWN_INTERVAL;
    const floorSprings = ctx.darts.filter((d) => !d.megaShot && d.grounded && d.collectible).length;
    const carriedSprings = ctx.players.reduce(
      (sum, p) => sum + (p.hp > 0 ? p.springs + p.megaShotCharges : 0),
      0
    );
    const totalSprings =
      carriedSprings + ctx.darts.filter((d) => !d.megaShot && d.collectible).length;
    const extraTreehouseCap = ctx.arena.treehouse ? 6 : 0;
    const hasCatLofts = hasCatLoftTops(ctx);
    const extraLoftCap = hasCatLofts ? 2 : 0;
    const hasPlaygroundHigh = hasPlaygroundHighPerches(ctx);
    const extraPlaygroundCap = hasPlaygroundHigh ? 2 : 0;
    const maxFloor =
      Math.max(MAX_FLOOR_SPRINGS, Math.ceil(ctx.players.length * 1.1)) +
      extraTreehouseCap +
      extraLoftCap +
      extraPlaygroundCap;
    const maxTotal =
      Math.max(MAX_TOTAL_SPRINGS_IN_ARENA, ctx.players.length * 2 + 2) +
      extraTreehouseCap +
      extraLoftCap +
      extraPlaygroundCap;
    if (floorSprings < maxFloor && totalSprings < maxTotal && ctx.rand() < SPRING_SPAWN_CHANCE) {
      const canopyZ = ctx.arena.treehouse?.canopyZ ?? 0;
      const canopySprings =
        canopyZ > 0
          ? ctx.darts.filter((d) => !d.megaShot && d.grounded && d.collectible && d.z >= canopyZ - 20).length
          : 0;
      const loftSprings = hasCatLofts
        ? ctx.darts.filter((d) => d.grounded && d.collectible && d.z >= 80).length
        : 0;
      const playgroundHighSprings = hasPlaygroundHigh
        ? ctx.darts.filter((d) => !d.megaShot && d.grounded && d.collectible && d.z >= 85).length
        : 0;
      if (canopyZ > 0 && canopySprings < 4 && ctx.rand() < 0.5) {
        trySpawnCanopySpring(ctx);
      } else if (hasCatLofts && loftSprings < 2 && ctx.rand() < 0.5 && trySpawnCatLoftSpring(ctx)) {
        // Spawned a Toy Spring up on an open two-tier cat loft perch
      } else if (
        hasPlaygroundHigh &&
        playgroundHighSprings < 3 &&
        ctx.rand() < 0.5 &&
        trySpawnPlaygroundHighSpring(ctx)
      ) {
        // Spawned a Toy Spring up on an open Purr Playground high perch
      } else {
        trySpawnFloorSpring(ctx);
      }
    }
  }
}

function trySpawnFloorSpring(ctx: CoreContext): DartProjectile | null {
  const pad = 80;
  for (let attempt = 0; attempt < 45; attempt++) {
    const candidate: Vec2 = {
      x: pad + ctx.rand() * (ctx.arena.width - pad * 2),
      y: pad + ctx.rand() * (ctx.arena.height - pad * 2),
    };
    if (outsideArena(ctx.arena, candidate, 36)) continue;
    if (ctx.arena.obstacles.some((obs) => circleIntersectsRect(candidate, DART_RADIUS + 20, obs))) {
      continue;
    }
    if (ctx.isNearFeeder(candidate, DART_RADIUS + 24)) continue;
    if (ctx.players.some((p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 110)) {
      continue;
    }
    if (ctx.bombs.some((b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 65)) {
      continue;
    }
    if (
      ctx.darts.some(
        (d) => d.grounded && Math.hypot(d.pos.x - candidate.x, d.pos.y - candidate.y) < 85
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
      z: 14,
      vz: 130,
      targetZ: 0,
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
    ctx.emit({ type: 'spring-flop', pos: candidate, z: 12, spawnSparkle: true });
    return spring;
  }
  return null;
}
