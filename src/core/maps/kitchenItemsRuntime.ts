/**
 * Pickup, aiming, flight, impact, and restocking runtime for map items:
 * Kitchen plates/bowls/frying pans, Bedroom fluffy pillows, and Treehouse/Playground Cat Cans.
 */
import {
  WALL_THICKNESS,
  getElevationDamageMult,
  getElevationRangeMult,
  getJumpableSurfaceAt,
  outsideArena,
  resolveCircleRectCollision,
} from '../arena';
import {
  MAP_ITEM_HIT_SKILL_GAIN,
  SECONDARY_HOMING_CONE_RAD,
  SECONDARY_HOMING_MAX_BEND_RAD,
  SECONDARY_HOMING_RATE_SCALE,
  SPRING_CRUISE_HEIGHT,
  crowdHitMultipliers,
  throwChargeRangeMult,
} from '../constants';
import { clearInwardVelocityForKnockback } from '../combat';
import type { CoreContext } from '../context';
import type { HitCause } from '../events';
import { ROOMBA_RIDE, SCRATCHER_RAMPAGE, isPlantedNow } from '../skills';
import type { KitchenItem, KitchenKind, PlayerState, ShadowCloneState, Vec2 } from '../types';
import {
  CAN_DAMAGE_MULT,
  CAN_KNOCKBACK,
  CAN_OPENED_LIFETIME,
  CAN_REFILL_TIME,
  DISH_DAMAGE_MULT,
  DISH_REFILL_TIME,
  PILLOW_IMPACT_RADIUS,
  PILLOW_RETURN_TIME,
  PILLOW_THROW_DAMAGE_MULT,
  PILLOW_THROW_KNOCKBACK,
  PILLOW_THROW_KNOCKBACK_LOCK,
  PILLOW_WALL_SPLAT_WINDOW,
  RACK_RESTOCK_INTERVAL,
  TOSS_WINDUP,
  flyKitchenItem,
  itemFlightTime,
  itemImpactRadius,
  itemRangeMult,
  nearestKitchenItem,
  releaseKitchenItem,
  resetKitchenItem,
  shardFraction,
  touchesDish,
} from './kitchenItems';

export function tryPickUpKitchenItem(
  ctx: CoreContext,
  p: PlayerState,
  held: boolean,
  facing: number
): boolean {
  if (
    !ctx.kitchenItems.length ||
    p.itemFollowThrough > 0 ||
    p.meleePhase !== 'idle' ||
    p.hitstunTimer > 0 ||
    p.skillActive ||
    p.skillPending ||
    p.dashTimer > 0 ||
    p.jumpPhase === 'airborne' ||
    p.jumpPhase === 'crouch'
  ) {
    return false;
  }
  const strictCombatCone = ctx.hasEnemyInMeleeStrikeZone(p, facing);
  const item = nearestKitchenItem(ctx.arena, ctx.kitchenItems, p, facing, strictCombatCone);
  if (!item) return false;
  // After a northward jump, face back into the kitchen for a tap throw.
  if (item.rackAccess && Math.sin(p.facingAngle) < -0.5) p.facingAngle = Math.PI / 2;
  if (item.kind === 'can') item.waitForRelease = held;
  p.kitchenItem = item;
  item.owner = p.id;
  item.state = 'held';
  item.age = 0;
  ctx.emit({ type: 'item-pickup', pos: item.pos, z: item.z, player: p, kind: item.kind });
  return true;
}

export function startKitchenToss(
  p: PlayerState,
  precision: boolean,
  charge = 0
): void {
  const item = p.kitchenItem;
  if (
    !item ||
    item.state !== 'held' ||
    p.meleePhase !== 'idle' ||
    p.hitstunTimer > 0 ||
    p.skillActive ||
    p.dashTimer > 0 ||
    p.jumpPhase === 'airborne' ||
    p.jumpPhase === 'crouch'
  ) {
    return;
  }
  item.state = 'windup';
  item.angle = p.facingAngle;
  item.precision = precision;
  item.charge = precision ? charge : 0;
  item.age = 0;
}

export function dishAim(
  ctx: CoreContext,
  p: PlayerState,
  precision: boolean,
  baseAngle = p.facingAngle,
  kind: KitchenKind = p.kitchenItem?.kind ?? 'plate',
  charge = 0
) {
  const chargeMult = precision ? throwChargeRangeMult(charge) : 1;
  const range =
    ctx.config.dartRange * itemRangeMult(kind) * chargeMult * getElevationRangeMult(p.z);
  const impactRadius = kind === 'can' ? 48 : itemImpactRadius(kind);
  const aim = ctx.springLaunchAim(
    p,
    precision,
    range,
    baseAngle,
    false,
    0,
    false,
    kind === 'can' && ctx.config.canLobToAllyEnabled
  );
  if (aim.targetZ !== null) {
    const offset = baseAngle + aim.delta - aim.angle;
    const along = aim.distance * Math.cos(offset);
    const lateral = Math.abs(aim.distance * Math.sin(offset));
    // Only shorten the arc for a cat inside the impact corridor.
    if (along > 0 && along <= range && lateral < impactRadius) {
      return {
        angle: aim.angle,
        range,
        targetDistance: along,
        targetHeight: aim.targetZ - SPRING_CRUISE_HEIGHT,
      };
    }
  }
  // No target: anything lobbed from a high perch (can, plate, bowl, pillow) arcs down onto whatever
  // is below the end of the throw (and stays inside the arena) instead of sailing flat at perch
  // height and then falling far past its range. Cat Cans are also clamped inside arena bounds on
  // ground throws so open-edge arenas never waste a tossed can out of bounds.
  let targetDistance = range;
  let targetHeight = p.z;
  if (p.z > 20 || kind === 'can') {
    const dirX = Math.cos(aim.angle);
    const dirY = Math.sin(aim.angle);
    const margin = WALL_THICKNESS + 30;
    const edgeX =
      dirX > 1e-6
        ? (ctx.arena.width - margin - p.pos.x) / dirX
        : dirX < -1e-6
          ? (margin - p.pos.x) / dirX
          : Infinity;
    const edgeY =
      dirY > 1e-6
        ? (ctx.arena.height - margin - p.pos.y) / dirY
        : dirY < -1e-6
          ? (margin - p.pos.y) / dirY
          : Infinity;
    const maxInside = Math.max(0, Math.min(range, edgeX, edgeY));
    targetDistance = maxInside > 0 ? Math.max(Math.min(40, maxInside), maxInside) : 0;
    if (p.z > 20) {
      const landing = { x: p.pos.x + dirX * targetDistance, y: p.pos.y + dirY * targetDistance };
      const ground = getJumpableSurfaceAt(ctx.arena, landing, 0, p.z + 6);
      // launchItem aims 27 above targetHeight (cat-body height); with no cat there, aim at the floor itself.
      if (ground < p.z - 10) targetHeight = ground - 20;
    }
  }
  return { angle: aim.angle, range, targetHeight, targetDistance };
}

function scatterDishShards(
  ctx: CoreContext,
  item: KitchenItem,
  owner: PlayerState,
  damage: number
): void {
  const playerHits: Array<{ cat: PlayerState; fraction: number }> = [];
  for (const cat of ctx.players) {
    if (!ctx.areEnemies(owner, cat)) continue;
    const fraction = shardFraction(ctx.arena, item, cat);
    if (fraction > 0) playerHits.push({ cat, fraction });
  }
  const cloneHits: Array<{ clone: ShadowCloneState; fraction: number }> = [];
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemies(owner, clone.state)) continue;
    const fraction = shardFraction(ctx.arena, item, clone.state);
    if (fraction > 0) cloneHits.push({ clone, fraction });
  }
  const { damageMult, knockbackMult } = crowdHitMultipliers(playerHits.length);
  for (const { cat, fraction } of playerHits) {
    const dx = cat.pos.x - item.pos.x;
    const dy = cat.pos.y - item.pos.y;
    const kick = (165 * fraction * knockbackMult) / Math.max(1, Math.hypot(dx, dy));
    ctx.damagePlayer(cat, damage * fraction * damageMult, dx * kick, dy * kick, 'dish', owner);
  }
  if (owner.hp > 0 && playerHits.length > 0) {
    ctx.addSkillMeter(owner, MAP_ITEM_HIT_SKILL_GAIN * playerHits.length);
  }
  for (const { clone, fraction } of cloneHits) {
    const cat = clone.state;
    const dx = cat.pos.x - item.pos.x;
    const dy = cat.pos.y - item.pos.y;
    const kick = (165 * fraction * knockbackMult) / Math.max(1, Math.hypot(dx, dy));
    ctx.damageShadowClone(clone, damage * fraction * damageMult, dx * kick, dy * kick, 'dish', owner);
  }
}

/** Wide fluffy pillow impact: low damage, huge knockback across PILLOW_IMPACT_RADIUS. */
function pillowWhump(
  ctx: CoreContext,
  item: KitchenItem,
  owner: PlayerState,
  damage: number,
  alreadyHitIds: Set<number>,
  alreadyHitCloneIds: Set<number>
): void {
  const fwdX = Math.cos(item.angle);
  const fwdY = Math.sin(item.angle);
  const applySplash = (cat: PlayerState, clone?: ShadowCloneState) => {
    if (!ctx.areEnemies(owner, cat)) return;
    if (clone ? alreadyHitCloneIds.has(clone.id) : alreadyHitIds.has(cat.id)) return;
    const fraction = shardFraction(ctx.arena, item, cat);
    if (fraction <= 0) return;
    const dx = cat.pos.x - item.pos.x;
    const dy = cat.pos.y - item.pos.y;
    const d = Math.hypot(dx, dy);
    // Blend throw momentum with outward push so wide-area hits still send foes flying back!
    const rx = d > 1 ? dx / d : fwdX;
    const ry = d > 1 ? dy / d : fwdY;
    const bx = fwdX * 0.65 + rx * 0.35;
    const by = fwdY * 0.65 + ry * 0.35;
    const bLen = Math.hypot(bx, by) || 1;
    const kbDirX = bx / bLen;
    const kbDirY = by / bLen;
    const kb = PILLOW_THROW_KNOCKBACK * fraction;
    if (clone) {
      ctx.damageShadowClone(
        clone,
        damage * fraction,
        kbDirX * kb,
        kbDirY * kb,
        'pillow',
        owner
      );
    } else {
      const kbScale = isPlantedNow(cat)
        ? 0
        : cat.skillActive === 'scratcher-rampage'
          ? SCRATCHER_RAMPAGE.knockbackTaken
          : cat.skillActive === 'roomba-ride'
            ? ROOMBA_RIDE.knockbackTaken
            : 1;
      if (kb > 1 && kbScale > 0) {
        clearInwardVelocityForKnockback(cat, kbDirX, kbDirY);
        cat.knockbackLockTimer = Math.max(
          cat.knockbackLockTimer,
          PILLOW_THROW_KNOCKBACK_LOCK * fraction * Math.max(0.45, kbScale)
        );
        cat.pillowKnockbackTimer = Math.max(
          cat.pillowKnockbackTimer,
          PILLOW_WALL_SPLAT_WINDOW * (0.7 + 0.3 * fraction)
        );
        cat.pillowKnockbackAttackerId = owner.id;
      }
      ctx.damagePlayer(cat, damage * fraction, kbDirX * kb, kbDirY * kb, 'pillow', owner);
    }
  };
  for (const cat of ctx.players) applySplash(cat);
  for (const clone of ctx.shadowClones) if (clone.alive) applySplash(clone.state, clone);

  // Thrown pillows also pop mystery boxes and trigger water balloons inside their wide whump area.
  if (item.z <= 58) {
    const hitBoxes = ctx.boxes.filter(
      (b) => Math.hypot(b.pos.x - item.pos.x, b.pos.y - item.pos.y) <= PILLOW_IMPACT_RADIUS + b.radius * 0.5
    );
    for (const box of hitBoxes) ctx.breakBox(box, owner);
    const hitBombs = ctx.bombs
      .filter(
        (b) => Math.hypot(b.pos.x - item.pos.x, b.pos.y - item.pos.y) <= PILLOW_IMPACT_RADIUS + b.radius * 0.5
      )
      .map((b) => b.id);
    for (const id of hitBombs) ctx.detonateBombById(id, owner);
  }
}

/**
 * Each counter plate rack independently waits until all of its plates are gone, then
 * restocks one plate every RACK_RESTOCK_INTERVAL seconds until a full rack is back.
 */
function updatePlateRack(ctx: CoreContext, dt: number): void {
  const racks = new Map<string, KitchenItem[]>();
  for (const item of ctx.kitchenItems) {
    if (!item.rackAccess) continue;
    const id = item.rackId ?? 'sink';
    let list = racks.get(id);
    if (!list) {
      list = [];
      racks.set(id, list);
    }
    list.push(item);
  }
  for (const [id, rack] of racks) {
    let left = ctx.rackRestockLeftById.get(id) ?? 0;
    if (left <= 0) {
      if (!rack.every((i) => i.state === 'broken')) {
        delete ctx.rackRestockTimers[id];
        continue;
      }
      left = rack.length;
      ctx.rackRestockLeftById.set(id, left);
      ctx.rackRestockTimers[id] = RACK_RESTOCK_INTERVAL;
    }
    const nextTimer = (ctx.rackRestockTimers[id] ?? RACK_RESTOCK_INTERVAL) - dt;
    if (nextTimer > 0) {
      ctx.rackRestockTimers[id] = nextTimer;
      continue;
    }
    const slot = rack.find((i) => i.state === 'broken');
    if (slot) resetKitchenItem(slot);
    left--;
    ctx.rackRestockLeftById.set(id, left);
    if (left > 0) ctx.rackRestockTimers[id] = RACK_RESTOCK_INTERVAL;
    else delete ctx.rackRestockTimers[id];
  }
}

export function updateKitchenItems(ctx: CoreContext, dt: number): void {
  updatePlateRack(ctx, dt);
  for (const item of ctx.kitchenItems) {
    item.age += dt;
    if (item.puffAge !== undefined) {
      item.puffAge += dt;
      if (item.puffAge > 1.0) item.puffAge = undefined;
    }
    if (item.state === 'broken') {
      // Sink-rack plates restock as a batch in updatePlateRack.
      if (item.rackAccess) continue;
      const refill = item.kind === 'can' ? CAN_REFILL_TIME : DISH_REFILL_TIME;
      if (item.age >= refill) resetKitchenItem(item);
      continue;
    }
    if (item.state === 'opened') {
      if (item.foodAmount <= 0.01 || item.age >= CAN_OPENED_LIFETIME) {
        item.state = 'broken';
        item.age = 0;
      }
      continue;
    }
    if (item.state === 'ready') {
      const dropped = item.pos.x !== item.home.x || item.pos.y !== item.home.y;
      const returnAfter = item.kind === 'pillow' ? PILLOW_RETURN_TIME : 15;
      if ((item.kind === 'pan' || item.kind === 'pillow') && dropped && item.age >= returnAfter) {
        if (item.kind === 'pillow') {
          ctx.emit({ type: 'pillow-reset-feathers', pos: item.pos, z: item.z, count: 7 });
        }
        resetKitchenItem(item);
        if (item.kind === 'pillow') {
          ctx.emit({ type: 'pillow-reset-feathers', pos: item.pos, z: item.z, count: 6 });
        }
      }
      continue;
    }
    const owner = ctx.players[item.owner!];
    let flightTime = dt;
    if (item.state === 'held' || item.state === 'windup') {
      if (owner.hp <= 0) {
        owner.kitchenItem = null;
        resetKitchenItem(item);
        continue;
      }
      if (item.state !== 'windup' || item.age < TOSS_WINDUP) continue;
      // The direction was fixed the moment Spring was released; the windup cannot be re-aimed.
      const aim =
        item.kind === 'pan'
          ? null
          : dishAim(ctx, owner, item.precision, item.angle, item.kind, item.charge ?? 0);
      flightTime = item.age - TOSS_WINDUP + releaseKitchenItem(item, owner, aim);
      if (item.kind !== 'pan') ctx.armThrowMoveLock(owner, item.angle);
      ctx.emit({ type: 'item-throw', player: owner, kind: item.kind });
    } else if (item.kind !== 'pan' && !item.precision) {
      ctx.steerQuickThrow(
        item,
        owner,
        item.speed * Math.max(0, itemFlightTime(item.kind) - item.age),
        dt,
        SECONDARY_HOMING_RATE_SCALE,
        SECONDARY_HOMING_CONE_RAD,
        SECONDARY_HOMING_MAX_BEND_RAD
      );
    }
    const pillow = item.kind === 'pillow';
    const isCan = item.kind === 'can';
    const damage =
      ctx.getPlayerStats(owner).springDamage *
      (pillow ? PILLOW_THROW_DAMAGE_MULT : isCan ? CAN_DAMAGE_MULT : DISH_DAMAGE_MULT) *
      ctx.getEffectiveStatScale(owner) *
      getElevationDamageMult(item.launchZ ?? 0);
    const directHitPlayers = new Set<number>();
    const directHitClones = new Set<number>();
    const impact = flyKitchenItem(ctx.arena, item, flightTime, (pos, z) => {
      const kb = pillow ? PILLOW_THROW_KNOCKBACK : isCan ? CAN_KNOCKBACK : 165;
      const dx = Math.cos(item.angle) * kb;
      const dy = Math.sin(item.angle) * kb;
      const cause: HitCause = pillow ? 'pillow' : isCan ? 'can' : 'dish';
      for (const clone of ctx.shadowClones) {
        if (
          !clone.alive ||
          !ctx.areEnemyIds(owner.id, clone.ownerId) ||
          !touchesDish(clone.state, pos, z, item.kind)
        ) {
          continue;
        }
        directHitClones.add(clone.id);
        ctx.damageShadowClone(clone, damage, dx, dy, cause, owner);
        return true;
      }
      for (const target of ctx.players) {
        if (target === owner || target.tunnelState || !touchesDish(target, pos, z, item.kind)) {
          continue;
        }
        if (ctx.areEnemies(owner, target)) {
          directHitPlayers.add(target.id);
          if (pillow) {
            const kbScale = isPlantedNow(target)
              ? 0
              : target.skillActive === 'scratcher-rampage'
                ? SCRATCHER_RAMPAGE.knockbackTaken
                : target.skillActive === 'roomba-ride'
                  ? ROOMBA_RIDE.knockbackTaken
                  : 1;
            if (kb > 1 && kbScale > 0) {
              clearInwardVelocityForKnockback(target, Math.cos(item.angle), Math.sin(item.angle));
              target.knockbackLockTimer = Math.max(
                target.knockbackLockTimer,
                PILLOW_THROW_KNOCKBACK_LOCK * Math.max(0.45, kbScale)
              );
              target.pillowKnockbackTimer = Math.max(
                target.pillowKnockbackTimer,
                PILLOW_WALL_SPLAT_WINDOW
              );
              target.pillowKnockbackAttackerId = owner.id;
            }
          }
          ctx.damagePlayer(target, damage, dx, dy, cause, owner);
          if (owner.hp > 0 && cause === 'dish') {
            ctx.addSkillMeter(owner, MAP_ITEM_HIT_SKILL_GAIN);
          }
          if (isCan) {
            target.hitstunTimer = Math.max(target.hitstunTimer, 0.48);
          }
        }
        return true;
      }
      return false;
    });
    if (!impact) continue;
    item.age = 0;
    item.owner = null;
    if (item.kind === 'pan') {
      item.state = 'ready';
      item.z = getJumpableSurfaceAt(ctx.arena, item.pos, 0);
      if (outsideArena(ctx.arena, item.pos)) resetKitchenItem(item);
      ctx.emit({ type: 'spring-bounce', pos: item.pos, z: item.z, burst: false });
    } else if (isCan) {
      const bonkedEnemy =
        impact === 'cat' && (directHitPlayers.size > 0 || directHitClones.size > 0);
      if (bonkedEnemy) {
        // Direct hit on an enemy bursts the can on impact (heavy bonk + stun) and destroys it so rivals never get a free meal!
        ctx.emit({ type: 'can-bonk', pos: item.pos, z: item.z });
        item.state = 'broken';
        item.foodAmount = 0;
      } else {
        if (impact === 'wall') {
          item.pos.x -= Math.cos(item.angle) * 14;
          item.pos.y -= Math.sin(item.angle) * 14;
        }
        // Keep any delivered/landed can safely inside arena bounds & outside solid walls so cats can always eat it!
        const inset = WALL_THICKNESS + 20;
        item.pos.x = Math.max(inset, Math.min(ctx.arena.width - inset, item.pos.x));
        item.pos.y = Math.max(inset, Math.min(ctx.arena.height - inset, item.pos.y));
        const zeroVel: Vec2 = { x: 0, y: 0 };
        for (const obs of ctx.arena.obstacles) {
          if (!obs.jumpable) resolveCircleRectCollision(item.pos, zeroVel, 14, obs);
        }
        item.z = getJumpableSurfaceAt(ctx.arena, item.pos, 0, item.z + 12);
        if (!outsideArena(ctx.arena, item.pos) && item.foodAmount > 0.12) {
          item.state = 'opened';
          item.groundBurst = false;
          ctx.emit({ type: 'can-pop-open', pos: item.pos, z: item.z, manualOpen: false });
        } else {
          item.state = 'broken';
          ctx.emit({ type: 'spring-bounce', pos: item.pos, z: item.z, burst: false });
        }
      }
    } else if (pillow) {
      // Option A: pillow bursts feathers + wide knockback whump, then stays where it landed for anyone to grab!
      item.puffPos = { ...item.pos };
      item.puffZ = item.z;
      item.puffAge = 0;
      pillowWhump(ctx, item, owner, damage, directHitPlayers, directHitClones);
      ctx.emit({
        type: 'pillow-land',
        pos: item.pos,
        z: item.z,
        count: impact === 'cat' ? 16 : 11,
        playLandSound: directHitPlayers.size === 0 && directHitClones.size === 0,
      });
      if (impact === 'wall') {
        item.pos.x -= Math.cos(item.angle) * 20;
        item.pos.y -= Math.sin(item.angle) * 20;
      }
      item.state = 'ready';
      item.z = getJumpableSurfaceAt(ctx.arena, item.pos, 0);
      if (outsideArena(ctx.arena, item.pos)) {
        resetKitchenItem(item);
        ctx.emit({ type: 'pillow-reset-feathers', pos: item.pos, z: item.z, count: 8 });
      }
    } else {
      item.state = 'broken';
      item.groundBurst = impact === 'surface';
      if (item.groundBurst) scatterDishShards(ctx, item, owner, damage);
      ctx.emit({ type: 'dish-shatter', pos: item.pos, z: item.z });
    }
  }
}
