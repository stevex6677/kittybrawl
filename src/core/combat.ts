/**
 * Melee combat, Claw Clashes, damage mitigation, and hit resolution.
 *
 * IMPORTANT: All damage against players flows through `ctx.damagePlayer(...)` (which delegates
 * to `GameEngine.damagePlayer` -> `applyPlayerDamage`) so external instrumentation like
 * `tournament/lab/metrics.ts` can intercept every damage call cleanly.
 */
import { circleIntersectsRect, segmentIntersectsRect } from './arena';
import {
  BOWLING_ARM_MIN_KB,
  BOWLING_WINDOW,
  CLAW_FOCUS_DAMAGE_SCALE,
  CLAW_FOCUS_WINDOW,
  DAMAGE_TAKEN_SKILL_PER_HP,
  HIGH_GROUND_DAMAGE_TAKEN_SCALE,
  HIGH_GROUND_DEFENSE_MIN_DZ,
  HIGH_GROUND_DEFENSE_MIN_Z,
  JUMP_LEDGE_SNAP_MARGIN,
  MELEE_CLASH_KNOCKBACK,
  MELEE_CLASH_KNOCKBACK_LOCK,
  MELEE_CLASH_WINDUP_GRACE,
  MELEE_COMBAT_WHIFF_ENEMY_RANGE,
  MELEE_HIT_ATTACKER_RECOIL,
  MELEE_HIT_KNOCKBACK_LOCK,
  MELEE_HIT_KNOCKBACK_MULT,
  MELEE_HITSTOP_CLASH,
  MELEE_HITSTOP_HIT,
  MELEE_HITSTUN_DURATION,
  MELEE_INTERACT_NEARBY_RANGE,
  MELEE_MAX_UPWARD_VERTICAL_DIFF,
  MELEE_MAX_VERTICAL_DIFF,
  MELEE_STARTUP_DURATION,
  WELL_FED_DAMAGE_TAKEN_SCALE,
  WELL_FED_KNOCKBACK_TAKEN_SCALE,
  normalizeAngle,
} from './constants';
import type { CoreContext } from './context';
import type { HitCause, MeleeContact } from './events';
import { isWellFed } from './foodAndSupport';
import { BATH } from './maps/bathroom';
import {
  PAN_DAMAGE,
  PAN_REACH_BONUS,
  PILLOW_ARC_BONUS_DEG,
  PILLOW_MELEE_COOLDOWN_SCALE,
  PILLOW_MELEE_DAMAGE,
  PILLOW_MELEE_KNOCKBACK_LOCK,
  PILLOW_MELEE_KNOCKBACK_MULT,
  PILLOW_REACH_BONUS,
  PILLOW_WALL_SPLAT_WINDOW,
} from './maps/kitchenItems';
import {
  BUNNY_KICK,
  HAIRBALL_STORM,
  LASER_POINTER,
  ROOMBA_RIDE,
  SCRATCHER_RAMPAGE,
  isPlantedNow,
} from './skills';
import { BACKYARD, triggerSprinklerHit } from '../maps/backyard';
import type { BreakableBoxEntity, PlayerState, Vec2 } from './types';
import { SNOW_BACKYARD } from './maps/snowBackyard';

/** Nine Lives, Well-Fed resilience, high-ground defense, and planted/grapple skill braces mitigate incoming damage. */
export function incomingDamage(p: PlayerState, damage: number, attacker?: PlayerState): number {
  let mult = 1;
  if (p.shieldTimer > 0) mult *= 0.5;
  if (isWellFed(p)) mult *= WELL_FED_DAMAGE_TAKEN_SCALE;
  if (
    attacker &&
    attacker.id !== p.id &&
    p.z >= HIGH_GROUND_DEFENSE_MIN_Z &&
    attacker.z <= p.z - HIGH_GROUND_DEFENSE_MIN_DZ
  ) {
    mult *= HIGH_GROUND_DAMAGE_TAKEN_SCALE;
  }
  if (p.skillActive === 'hairball-storm') mult *= HAIRBALL_STORM.damageTakenScale;
  if (p.skillActive === 'laser-pointer') mult *= LASER_POINTER.damageTakenScale;
  if (p.skillActive === 'roomba-ride') mult *= ROOMBA_RIDE.damageTakenScale;
  if (
    p.skillActive === 'bunny-kick' &&
    (p.bunnyKickPhase === 'kick' || p.bunnyKickPhase === 'launch')
  ) {
    mult *= BUNNY_KICK.kickDamageTakenScale;
  }
  return damage * mult;
}

/** A giant Mocha swinging the cardboard scratcher (instead of a claw swipe) */
export function isScratcherSwinger(p: PlayerState): boolean {
  return p.skillActive === 'scratcher-rampage' && !isPlantedNow(p);
}

export function swingsPan(p: PlayerState): boolean {
  return p.kitchenItem?.kind === 'pan' && p.kitchenItem.state === 'held' && !p.skillActive;
}

export function swingsPillow(p: PlayerState): boolean {
  return p.kitchenItem?.kind === 'pillow' && p.kitchenItem.state === 'held' && !p.skillActive;
}

/** Melee reach (px): the scratcher reaches much further than claws */
export function meleeRangeOf(ctx: CoreContext, p: PlayerState): number {
  return isScratcherSwinger(p)
    ? Math.max(ctx.config.meleeRange, SCRATCHER_RAMPAGE.swingRange)
    : ctx.config.meleeRange +
        (swingsPan(p) ? PAN_REACH_BONUS : swingsPillow(p) ? PILLOW_REACH_BONUS : 0);
}

/** Full melee arc (radians) */
export function meleeArcOf(ctx: CoreContext, p: PlayerState): number {
  const deg = isScratcherSwinger(p)
    ? Math.max(ctx.config.meleeAngle, SCRATCHER_RAMPAGE.swingAngle)
    : ctx.config.meleeAngle + (swingsPillow(p) ? PILLOW_ARC_BONUS_DEG : 0);
  return (deg * Math.PI) / 180;
}

export function shouldUseFullWhiffRecovery(ctx: CoreContext, p: PlayerState): boolean {
  for (const item of ctx.kitchenItems) {
    if (item.state !== 'ready' || Math.abs(item.z - p.z) > 65) continue;
    const pt = item.rackAccess ?? item.pos;
    if (Math.hypot(pt.x - p.pos.x, pt.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
      return false;
    }
  }
  for (const prop of ctx.pushableProps) {
    if (prop.state !== 'on-surface' || Math.abs(prop.z - p.z) > 65) continue;
    if (Math.hypot(prop.pos.x - p.pos.x, prop.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
      return false;
    }
  }
  for (const box of ctx.boxes) {
    if (Math.abs((box.z ?? 0) - p.z) > 65) continue;
    if (Math.hypot(box.pos.x - p.pos.x, box.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
      return false;
    }
  }
  for (const treat of ctx.treats) {
    if (treat.opened || p.z > 40) continue;
    if (Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y) <= MELEE_INTERACT_NEARBY_RANGE) {
      return false;
    }
  }
  for (const opp of ctx.players) {
    if (opp === p || opp.hp <= 0 || !ctx.areEnemies(p, opp)) continue;
    if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) <= MELEE_COMBAT_WHIFF_ENEMY_RANGE) {
      return true;
    }
  }
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemyIds(p.id, clone.ownerId)) continue;
    if (
      Math.hypot(clone.state.pos.x - p.pos.x, clone.state.pos.y - p.pos.y) <=
      MELEE_COMBAT_WHIFF_ENEMY_RANGE
    ) {
      return true;
    }
  }
  return false;
}

export function hasEnemyInMeleeStrikeZone(
  ctx: CoreContext,
  p: PlayerState,
  facing: number
): boolean {
  const range = meleeRangeOf(ctx, p);
  const halfArc = meleeArcOf(ctx, p) * 0.5;
  const check = (target: PlayerState): boolean => {
    const zDiff = target.z - p.z;
    if (zDiff > MELEE_MAX_UPWARD_VERTICAL_DIFF || zDiff < -MELEE_MAX_VERTICAL_DIFF) return false;
    const dx = target.pos.x - p.pos.x;
    const dy = target.pos.y - p.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist - target.radius > range) return false;
    const slack = dist > 1 ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
    if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - facing)) > halfArc + slack) return false;
    return !ctx.arena.obstacles.some(
      (o) => !o.jumpable && segmentIntersectsRect(p.pos, target.pos, o)
    );
  };
  for (const opp of ctx.players) {
    if (opp === p || opp.hp <= 0 || !ctx.areEnemies(p, opp)) continue;
    if (check(opp)) return true;
  }
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemyIds(p.id, clone.ownerId)) continue;
    if (check(clone.state)) return true;
  }
  return false;
}

export function startMeleeAttack(ctx: CoreContext, attacker: PlayerState): void {
  const scratcher = isScratcherSwinger(attacker);
  const pillow = swingsPillow(attacker);
  attacker.meleeCooldownTimer =
    ctx.config.meleeCooldown *
    (scratcher
      ? SCRATCHER_RAMPAGE.swingCooldownScale
      : pillow
        ? PILLOW_MELEE_COOLDOWN_SCALE
        : 1);
  attacker.meleePhase = 'windup';
  attacker.meleePhaseTimer = MELEE_STARTUP_DURATION;
  attacker.dashTimer = 0;
  attacker.meleeHitDealt = false;
  attacker.meleeHitTargets = [];
  const arcRad = meleeArcOf(ctx, attacker);
  const range = meleeRangeOf(ctx, attacker);

  ctx.emit({
    type: 'melee-swing',
    attacker,
    kind: scratcher ? 'scratcher' : pillow ? 'pillow' : swingsPan(attacker) ? 'pan' : 'claw',
    arcRad,
    range,
  });
}

export function isMeleeInConeAndLOS(
  ctx: CoreContext,
  attacker: PlayerState,
  target: PlayerState
): boolean {
  // Asymmetric vertical protection: high ground (sofa/bed/counter) blocks upward ground swipes (> 34px)
  // while elevated cats can still swat enemies below (up to 56px drop)
  const zDiff = target.z - attacker.z;
  if (zDiff > MELEE_MAX_UPWARD_VERTICAL_DIFF || zDiff < -MELEE_MAX_VERTICAL_DIFF) return false;
  const dx = target.pos.x - attacker.pos.x;
  const dy = target.pos.y - attacker.pos.y;
  const dist = Math.hypot(dx, dy);
  const range = meleeRangeOf(ctx, attacker);
  if (dist - target.radius > range) return false;

  const arcRad = meleeArcOf(ctx, attacker);
  const angToTarget = Math.atan2(dy, dx);
  // Angular width subtended by target's body radius so close-range slashes never whiff
  const bodyAngularSlack = dist > 1 ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
  const angleDiff = Math.abs(normalizeAngle(angToTarget - attacker.facingAngle));
  if (angleDiff > arcRad * 0.5 + bodyAngularSlack) return false;

  // Jumpable furniture (tables, sofas, beds) NEVER blocks melee so cats at different
  // heights (e.g. one on the table, one on the floor) can always hit each other!
  const blocked = ctx.arena.obstacles.some(
    (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, target.pos, obs)
  );
  return !blocked;
}

/** Fraction [0..1] of clear room behind `cat` along `(dirX, dirY)` over `dist` px (for corner pushback). */
function knockbackClearanceFrac(
  ctx: CoreContext,
  cat: PlayerState,
  dirX: number,
  dirY: number,
  dist: number
): number {
  const samples = 4;
  let clear = 0;
  for (let i = 1; i <= samples; i++) {
    const d = (dist * i) / samples;
    const probe: Vec2 = { x: cat.pos.x + dirX * d, y: cat.pos.y + dirY * d };
    const blocked = ctx.arena.obstacles.some((obs) => {
      if (
        obs.passUnder &&
        obs.surfaceHeight !== undefined &&
        cat.z < obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN
      ) {
        return false;
      }
      if (
        obs.jumpable &&
        obs.surfaceHeight !== undefined &&
        cat.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN
      ) {
        return false;
      }
      return circleIntersectsRect(probe, cat.radius * 0.92, obs);
    });
    if (blocked) break;
    clear = i;
  }
  return clear / samples;
}

/** Strips velocity opposing the knockback direction so holding stick forward cannot absorb a melee bounce. */
export function clearInwardVelocityForKnockback(
  cat: PlayerState,
  kbDirX: number,
  kbDirY: number
): void {
  cat.selfVel.x = 0;
  cat.selfVel.y = 0;
  cat.impulsePool.x = 0;
  cat.impulsePool.y = 0;
  cat.dashTimer = 0;
  if (cat.jumpPhase === 'crouch') {
    cat.jumpPhase = 'grounded';
    cat.jumpCrouchTimer = 0;
  }
  const kbDot = cat.knockbackVel.x * kbDirX + cat.knockbackVel.y * kbDirY;
  if (kbDot < 0) {
    cat.knockbackVel.x -= kbDirX * kbDot;
    cat.knockbackVel.y -= kbDirY * kbDot;
  }
  const velDot = cat.vel.x * kbDirX + cat.vel.y * kbDirY;
  if (velDot < 0) {
    cat.vel.x -= kbDirX * velDot;
    cat.vel.y -= kbDirY * velDot;
  }
}

export function recordMeleeImpact(
  ctx: CoreContext,
  attacker: PlayerState,
  target: PlayerState,
  contact: MeleeContact
): void {
  ctx.emit({
    type: 'melee-impact',
    attackerId: attacker.id,
    targetBreed: target.breed,
    targetPos: target.pos,
    targetZ: target.z,
    targetRadius: target.radius,
    contact,
    simTime: ctx.simTime,
  });
}

function applyMeleeHit(ctx: CoreContext, attacker: PlayerState, target: PlayerState): void {
  attacker.meleeHitDealt = true;
  if (!attacker.meleeHitTargets.includes(target.id)) {
    attacker.meleeHitTargets.push(target.id);
  }
  const scratcher = isScratcherSwinger(attacker);

  // A clean hit interrupts the opponent’s melee windup or whiff recovery.
  if (target.meleePhase === 'windup' || target.meleePhase === 'recover') {
    target.meleePhase = 'idle';
    target.meleePhaseTimer = 0;
  }
  target.hitstunTimer = Math.max(
    target.hitstunTimer,
    scratcher ? SCRATCHER_RAMPAGE.swingHitstun : MELEE_HITSTUN_DURATION
  );

  const dx = target.pos.x - attacker.pos.x;
  const dy = target.pos.y - attacker.pos.y;
  const dist = Math.hypot(dx, dy);
  const kbDirX = dist > 1 ? dx / dist : Math.cos(attacker.facingAngle);
  const kbDirY = dist > 1 ? dy / dist : Math.sin(attacker.facingAngle);
  const pillow = swingsPillow(attacker);
  const baseDmg = scratcher
    ? ctx.config.rampageSwingDamage
    : ctx.getPlayerStats(attacker).meleeDamage *
      (swingsPan(attacker) ? PAN_DAMAGE : pillow ? PILLOW_MELEE_DAMAGE : 1);
  const bathWetMeleeMult = attacker.bath ? (BATH.wetMeleeScale[attacker.bath.wet] ?? 1) : 1;
  const snowFrostMeleeMult = attacker.snowBackyard
    ? (SNOW_BACKYARD.tierMeleeScale[attacker.snowBackyard.frostLevel] ?? 1)
    : 1;
  const cause: HitCause = scratcher
    ? 'scratcher'
    : swingsPan(attacker)
      ? 'pan'
      : pillow
        ? 'pillow'
        : 'melee';
  let clawFocusMult = 1;
  if (cause === 'melee') {
    const recent = target.recentClawHits.filter((h) => ctx.simTime - h.at <= CLAW_FOCUS_WINDOW);
    if (recent.some((h) => h.attackerId !== attacker.id)) {
      clawFocusMult = CLAW_FOCUS_DAMAGE_SCALE;
    }
    recent.push({ attackerId: attacker.id, at: ctx.simTime });
    target.recentClawHits = recent;
  }
  const meleeDmg =
    baseDmg *
    ctx.getEffectiveStatScale(attacker) *
    bathWetMeleeMult *
    snowFrostMeleeMult *
    clawFocusMult;
  const kb = scratcher
    ? SCRATCHER_RAMPAGE.swingKnockback
    : ctx.config.meleeKnockback *
      (pillow ? PILLOW_MELEE_KNOCKBACK_MULT : MELEE_HIT_KNOCKBACK_MULT);

  // Lock victim voluntary movement briefly so melee hits reliably bounce both cats apart
  const targetPlanted = isPlantedNow(target);
  const targetKbScale = targetPlanted
    ? 0
    : target.skillActive === 'scratcher-rampage'
      ? SCRATCHER_RAMPAGE.knockbackTaken
      : target.skillActive === 'roomba-ride'
        ? ROOMBA_RIDE.knockbackTaken
        : 1;
  if (kb > 1 && targetKbScale > 0) {
    clearInwardVelocityForKnockback(target, kbDirX, kbDirY);
    const lockDur = pillow ? PILLOW_MELEE_KNOCKBACK_LOCK : MELEE_HIT_KNOCKBACK_LOCK;
    target.knockbackLockTimer = Math.max(
      target.knockbackLockTimer,
      lockDur * Math.max(0.45, targetKbScale)
    );
    if (pillow) {
      target.pillowKnockbackTimer = Math.max(target.pillowKnockbackTimer, PILLOW_WALL_SPLAT_WINDOW);
      target.pillowKnockbackAttackerId = attacker.id;
    }
  }

  ctx.damagePlayer(target, meleeDmg, kbDirX * kb, kbDirY * kb, cause, attacker, {
    nx: kbDirX,
    ny: kbDirY,
    claw: cause === 'melee',
  });

  // Corner pushback & light attacker recoil: if the victim is backed against a wall or resists
  // knockback, push the attacker back too so face-to-face brawls always reset spacing cleanly.
  // Pillows omit attacker recoil so slamming a rival into a wall lets the attacker hold ground.
  if (kb > 1 && !pillow && !isPlantedNow(attacker)) {
    const clearFrac = knockbackClearanceFrac(ctx, target, kbDirX, kbDirY, 105);
    const blockedFrac = Math.max(1 - clearFrac, 1 - targetKbScale);
    const recoilScale =
      attacker.skillActive === 'scratcher-rampage'
        ? SCRATCHER_RAMPAGE.knockbackTaken
        : attacker.skillActive === 'roomba-ride'
          ? ROOMBA_RIDE.knockbackTaken
          : 1;
    const recoilSpeed =
      Math.min(kb, MELEE_HIT_ATTACKER_RECOIL + kb * 0.72 * blockedFrac) * recoilScale;
    if (recoilSpeed > 1) {
      if (blockedFrac > 0.25) {
        clearInwardVelocityForKnockback(attacker, -kbDirX, -kbDirY);
        attacker.knockbackLockTimer = Math.max(
          attacker.knockbackLockTimer,
          MELEE_HIT_KNOCKBACK_LOCK * 0.85 * Math.max(0.45, recoilScale)
        );
      }
      attacker.vel.x -= kbDirX * recoilSpeed;
      attacker.vel.y -= kbDirY * recoilSpeed;
      attacker.knockbackVel.x -= kbDirX * recoilSpeed;
      attacker.knockbackVel.y -= kbDirY * recoilSpeed;
    }
  }

  if (pillow) {
    ctx.emit({ type: 'melee-hit-fx', target, kind: 'pillow', featherCount: 12 });
  }
  if (scratcher) {
    // BONK: cardboard shreds fly off the scratcher
    target.bonkedCount += 1;
    ctx.emit({ type: 'melee-hit-fx', target, kind: 'scratcher' });
  }
  ctx.triggerCombatHitstop(scratcher ? MELEE_HITSTOP_HIT * 2.2 : MELEE_HITSTOP_HIT);
}

function applyMeleeClash(ctx: CoreContext, p0: PlayerState, p1: PlayerState): void {
  // Consume both active/clashing swings and bounce both cats apart to cleanly reset neutral
  for (const p of [p0, p1]) {
    p.meleeHitDealt = true;
    p.meleePhase = 'idle';
    p.meleePhaseTimer = 0;
    p.meleeCooldownTimer = Math.min(p.meleeCooldownTimer, 0.3);
  }

  const dx = p1.pos.x - p0.pos.x;
  const dy = p1.pos.y - p0.pos.y;
  const dist = Math.hypot(dx, dy);
  const nx = dist > 1 ? dx / dist : Math.cos(p0.facingAngle);
  const ny = dist > 1 ? dy / dist : Math.sin(p0.facingAngle);

  // Transfer blocked recoil to the other cat when one side is backed against a wall
  const clear0 = knockbackClearanceFrac(ctx, p0, -nx, -ny, 88);
  const clear1 = knockbackClearanceFrac(ctx, p1, nx, ny, 88);
  const kb0 = MELEE_CLASH_KNOCKBACK * (1 + (1 - clear1) * 0.55);
  const kb1 = MELEE_CLASH_KNOCKBACK * (1 + (1 - clear0) * 0.55);

  clearInwardVelocityForKnockback(p0, -nx, -ny);
  p0.knockbackLockTimer = Math.max(p0.knockbackLockTimer, MELEE_CLASH_KNOCKBACK_LOCK);
  p0.vel.x = -nx * kb0;
  p0.vel.y = -ny * kb0;
  p0.knockbackVel.x = -nx * kb0;
  p0.knockbackVel.y = -ny * kb0;

  clearInwardVelocityForKnockback(p1, nx, ny);
  p1.knockbackLockTimer = Math.max(p1.knockbackLockTimer, MELEE_CLASH_KNOCKBACK_LOCK);
  p1.vel.x = nx * kb1;
  p1.vel.y = ny * kb1;
  p1.knockbackVel.x = nx * kb1;
  p1.knockbackVel.y = ny * kb1;

  const mid: Vec2 = {
    x: (p0.pos.x + p1.pos.x) * 0.5,
    y: (p0.pos.y + p1.pos.y) * 0.5,
  };
  const midZ = (p0.z + p1.z) * 0.5 + 18;

  ctx.emit({ type: 'melee-clash', pos: mid, z: midZ });
  ctx.triggerCombatHitstop(MELEE_HITSTOP_CLASH);
}

export function resolveMeleeCombat(ctx: CoreContext): void {
  // 1. Active swipes tear open sealed treat sticks, swat sprinklers, and smash boxes/props
  for (const attacker of ctx.players) {
    if (attacker.meleePhase !== 'active') continue;
    const arcRad = meleeArcOf(ctx, attacker);
    const range = meleeRangeOf(ctx, attacker);

    for (const treat of ctx.treats) {
      if (treat.opened) continue;
      const tdx = treat.pos.x - attacker.pos.x;
      const tdy = treat.pos.y - attacker.pos.y;
      const tdist = Math.hypot(tdx, tdy);
      if (tdist - treat.radius <= range + 8) {
        const angToTreat = Math.atan2(tdy, tdx);
        const underfoot = tdist <= attacker.radius + treat.radius + 12;
        const treatSlack =
          tdist > 1 ? Math.asin(Math.min(1, (treat.radius + 6) / tdist)) : Math.PI;
        if (
          underfoot ||
          Math.abs(normalizeAngle(angToTreat - attacker.facingAngle)) <=
            arcRad * 0.5 + treatSlack
        ) {
          const blocked = ctx.arena.obstacles.some((obs) =>
            segmentIntersectsRect(attacker.pos, treat.pos, obs)
          );
          if (!blocked) {
            attacker.meleeHitDealt = true;
            treat.opened = true;
            treat.openAnimTimer = 0.28;
            const tip = ctx.getTreatTipPos(treat);
            ctx.emit({ type: 'treat-open', pos: tip, attacker });
          }
        }
      }
    }

    // Swat Backyard Lawn Sprinklers to immediately activate or reverse spin direction!
    if (ctx.sprinklers.length > 0 && attacker.z < 48) {
      for (const sp of ctx.sprinklers) {
        if (sp.hitCooldown > 0) continue;
        const sdx = sp.pos.x - attacker.pos.x;
        const sdy = sp.pos.y - attacker.pos.y;
        const sdist = Math.hypot(sdx, sdy);
        if (sdist - BACKYARD.sprinkler.turretRadius <= range + BACKYARD.sprinkler.meleeHitPad) {
          const angToSp = Math.atan2(sdy, sdx);
          const spSlack =
            sdist > 1
              ? Math.asin(Math.min(1, (BACKYARD.sprinkler.turretRadius + 8) / sdist))
              : Math.PI;
          if (
            Math.abs(normalizeAngle(angToSp - attacker.facingAngle)) <=
            arcRad * 0.5 + spSlack
          ) {
            const blocked = ctx.arena.obstacles.some(
              (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, sp.pos, obs)
            );
            if (!blocked) {
              const outcome = triggerSprinklerHit(
                ctx.arena,
                sp,
                attacker.id,
                Math.cos(attacker.facingAngle),
                Math.sin(attacker.facingAngle),
                () => ctx.rand()
              );
              if (outcome) {
                attacker.meleeHitDealt = true;
                ctx.emit({
                  type: 'sprinkler-hit',
                  pos: sp.pos,
                  attacker,
                  outcome,
                  fromDart: false,
                });
              }
            }
          }
        }
      }
    }

    // Break mystery boxes on melee swipe (both ground and elevated canopy boxes!)
    const brokenBoxes: BreakableBoxEntity[] = [];
    for (const box of ctx.boxes) {
      if (Math.abs(attacker.z - (box.z ?? 0)) > 48) continue;
      const bdx = box.pos.x - attacker.pos.x;
      const bdy = box.pos.y - attacker.pos.y;
      const bdist = Math.hypot(bdx, bdy);
      if (bdist - box.radius <= range + 10) {
        const angToBox = Math.atan2(bdy, bdx);
        const underfoot = bdist <= attacker.radius + box.radius + 10;
        const boxSlack = bdist > 1 ? Math.asin(Math.min(1, (box.radius + 6) / bdist)) : Math.PI;
        if (
          underfoot ||
          Math.abs(normalizeAngle(angToBox - attacker.facingAngle)) <= arcRad * 0.5 + boxSlack
        ) {
          const blocked = ctx.arena.obstacles.some(
            (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, box.pos, obs)
          );
          if (!blocked) {
            brokenBoxes.push(box);
          }
        }
      }
    }
    for (const box of brokenBoxes) {
      attacker.meleeHitDealt = true;
      ctx.breakBox(box, attacker);
    }

    // Swat pushable furniture props (water cup, TV remote, coffee mug) toward the edge!
    for (const prop of ctx.pushableProps) {
      if (prop.state !== 'on-surface' || prop.hitFlashTimer > 0) continue;
      // Cats must be up on the same table/sofa/bed to swat its props — no reaching up from the floor
      if (!ctx.isCatOnPropSurface(attacker, prop)) continue;
      const pdx = prop.pos.x - attacker.pos.x;
      const pdy = prop.pos.y - attacker.pos.y;
      const pdist = Math.hypot(pdx, pdy);
      if (pdist - prop.radius <= range + 24) {
        const angToProp = Math.atan2(pdy, pdx);
        // 360° hit whenever the cup/prop is directly underneath or right against the cat's body/paws!
        const underfoot = pdist <= attacker.radius + prop.radius + 14;
        const propHalfArc = Math.max(arcRad * 0.5, (95 * Math.PI) / 180);
        const propSlack =
          pdist > 1 ? Math.asin(Math.min(1, (prop.radius + 10) / pdist)) : Math.PI;
        if (
          underfoot ||
          Math.abs(normalizeAngle(angToProp - attacker.facingAngle)) <= propHalfArc + propSlack
        ) {
          const blocked = ctx.arena.obstacles.some(
            (obs) =>
              !obs.jumpable &&
              obs.vaultHeight === undefined &&
              segmentIntersectsRect(attacker.pos, prop.pos, obs)
          );
          if (!blocked) {
            attacker.meleeHitDealt = true;
            ctx.swatPushableProp(prop, attacker);
          }
        }
      }
    }
  }

  // 3. Active player swipes also strike enemy Shadow Clones (pops fragile decoys!)
  for (const attacker of ctx.players) {
    if (attacker.meleePhase !== 'active' || attacker.hp <= 0) continue;
    const scratcher = isScratcherSwinger(attacker);
    const pillow = swingsPillow(attacker);
    const baseDmg = scratcher
      ? ctx.config.rampageSwingDamage
      : ctx.getPlayerStats(attacker).meleeDamage *
        (swingsPan(attacker) ? PAN_DAMAGE : pillow ? PILLOW_MELEE_DAMAGE : 1);
    const bathWetMeleeMult = attacker.bath ? (BATH.wetMeleeScale[attacker.bath.wet] ?? 1) : 1;
  const meleeDmg = baseDmg * ctx.getEffectiveStatScale(attacker) * bathWetMeleeMult;
    const kb = scratcher
      ? SCRATCHER_RAMPAGE.swingKnockback
      : ctx.config.meleeKnockback * (pillow ? PILLOW_MELEE_KNOCKBACK_MULT : 1);
    for (const clone of ctx.shadowClones) {
      if (!clone.alive || !ctx.areEnemyIds(clone.ownerId, attacker.id)) continue;
      // Prevent a single 0.065s active melee window from multi-hitting the same clone across frames
      if (clone.state.hurtFlashTimer > 0.06) continue;
      if (!isMeleeInConeAndLOS(ctx, attacker, clone.state)) continue;
      const dx = clone.state.pos.x - attacker.pos.x;
      const dy = clone.state.pos.y - attacker.pos.y;
      const dist = Math.hypot(dx, dy);
      const nx = dist > 1 ? dx / dist : Math.cos(attacker.facingAngle);
      const ny = dist > 1 ? dy / dist : Math.sin(attacker.facingAngle);
      attacker.meleeHitDealt = true;
      const cause: HitCause = scratcher
        ? 'scratcher'
        : swingsPan(attacker)
          ? 'pan'
          : pillow
            ? 'pillow'
            : 'melee';
      ctx.damageShadowClone(clone, meleeDmg, nx * kb, ny * kb, cause, attacker, {
        nx,
        ny,
        claw: cause === 'melee',
      });
      if (pillow) {
        ctx.emit({ type: 'melee-hit-fx', target: clone.state, kind: 'pillow', featherCount: 10 });
      }
    }
  }

  // 2. Symmetric cat-vs-cat melee hit / Claw Clash evaluation across all living pairs
  const n = ctx.players.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctx.players[i];
    if (p0.hp <= 0) continue;
    for (let j = i + 1; j < n; j++) {
      const p1 = ctx.players[j];
      if (p1.hp <= 0 || !ctx.areEnemies(p0, p1)) continue;

      const p0InRange =
        !p0.meleeHitTargets.includes(p1.id) && isMeleeInConeAndLOS(ctx, p0, p1);
      const p1InRange =
        !p1.meleeHitTargets.includes(p0.id) && isMeleeInConeAndLOS(ctx, p1, p0);

      const p0ActiveHit = p0.meleePhase === 'active' && p0InRange;
      const p1ActiveHit = p1.meleePhase === 'active' && p1InRange;
      if (!p0ActiveHit && !p1ActiveHit) continue;

      const p0ClashReady =
        p0InRange &&
        (p0.meleePhase === 'active' ||
          (p0.meleePhase === 'windup' && p0.meleePhaseTimer <= MELEE_CLASH_WINDUP_GRACE));
      const p1ClashReady =
        p1InRange &&
        (p1.meleePhase === 'active' ||
          (p1.meleePhase === 'windup' && p1.meleePhaseTimer <= MELEE_CLASH_WINDUP_GRACE));

      // Claws can't clash with a cardboard scratcher: it just bonks straight through
      const scratcherInvolved = isScratcherSwinger(p0) || isScratcherSwinger(p1);
      if (scratcherInvolved) {
        if (p0ActiveHit) applyMeleeHit(ctx, p0, p1);
        if (p1ActiveHit) applyMeleeHit(ctx, p1, p0);
      } else if (p0ClashReady && p1ClashReady) {
        applyMeleeClash(ctx, p0, p1);
      } else if (p0ActiveHit) {
        applyMeleeHit(ctx, p0, p1);
      } else if (p1ActiveHit) {
        applyMeleeHit(ctx, p1, p0);
      }
    }
  }
}

/**
 * Core damage application body called by `GameEngine.damagePlayer(...)`.
 */
export function applyPlayerDamage(
  ctx: CoreContext,
  target: PlayerState,
  damage: number,
  knockbackX: number,
  knockbackY: number,
  cause: HitCause,
  attacker?: PlayerState,
  contact?: MeleeContact
): void {
  // Cats zipped safely inside a plush cat tunnel dodge incoming hits!
  if (target.tunnelState) return;
  // Any real hit knocks a climbing cat off its vine ladder.
  if (target.treehouse?.climb && damage > 0) ctx.dropOffLadder(target);
  // Attribute snow-cold KOs to recent enemy attackers & interrupt active snowball packing on hit.
  if (target.snowBackyard) {
    target.snowBackyard.packing = false;
    target.snowBackyard.packProgress = 0;
    if (attacker && ctx.areEnemies(attacker, target)) {
      target.snowBackyard.lastAttackerId = attacker.id;
      target.snowBackyard.lastAttackerTimer = SNOW_BACKYARD.hitCreditWindow;
    }
  }
  // Water balloon splash breaks Coco out of a Bunny Kick grapple or short-circuits Momo's Roomba!
  if (target.skillActive === 'bunny-kick' && cause === 'balloon' && target.hp > 0) {
    ctx.endSkill(target);
  } else if (target.skillActive === 'roomba-ride' && cause === 'balloon' && target.hp > 0) {
    target.roombaZapCount += 1;
    ctx.emit({ type: 'roomba-end', player: target, zapped: true });
    ctx.endSkill(target, true);
  }
  // A cat mid-skill is planted: it still takes damage but can't be knocked around
  if (isPlantedNow(target)) {
    knockbackX = 0;
    knockbackY = 0;
  } else if (target.skillActive === 'scratcher-rampage') {
    // A giant Mocha barely budges
    knockbackX *= SCRATCHER_RAMPAGE.knockbackTaken;
    knockbackY *= SCRATCHER_RAMPAGE.knockbackTaken;
  } else if (target.skillActive === 'roomba-ride') {
    // Motorized Roomba chassis resists nearly half of incoming knockback
    knockbackX *= ROOMBA_RIDE.knockbackTaken;
    knockbackY *= ROOMBA_RIDE.knockbackTaken;
  }
  if (isWellFed(target)) {
    knockbackX *= WELL_FED_KNOCKBACK_TAKEN_SCALE;
    knockbackY *= WELL_FED_KNOCKBACK_TAKEN_SCALE;
  }
  // Scaredy Pee: any hit scares Maki into peeing on the spot
  if (target.skillActive === 'scare-pee' && target.hp > 0) {
    ctx.scarePee(target);
  }
  if (target.shieldTimer > 0 && damage > 0) {
    target.shieldBlockTimer = 0.28;
    ctx.emit({ type: 'shield-block', target });
  }

  const hpBefore = target.hp;
  target.hp = Math.max(0, target.hp - incomingDamage(target, damage, attacker));
  const dealtHp = Math.max(0, hpBefore - target.hp);
  if (dealtHp > 0 && target.hp > 0 && attacker && ctx.areEnemies(attacker, target)) {
    ctx.addSkillMeter(target, dealtHp * DAMAGE_TAKEN_SKILL_PER_HP);
  }
  if (contact && attacker && target.hp < hpBefore) {
    recordMeleeImpact(ctx, attacker, target, contact);
  }
  if (attacker && ctx.areEnemies(attacker, target)) {
    ctx.lastHitBy[target.id] = attacker.id;
  }
  // Taking a hit from another cat snaps a hooked victim out of Hana's red dot trance
  if (cause !== 'laser-crash' && target.hp > 0) {
    if (target.laserHookedBy !== null) {
      const hunter = ctx.players[target.laserHookedBy];
      const remLaser =
        hunter && hunter.skillActive === 'laser-pointer'
          ? Math.max(LASER_POINTER.immuneTime, hunter.skillDuration - hunter.skillTimer + 0.1)
          : LASER_POINTER.immuneTime;
      ctx.unhookLaser(target, true);
      target.laserImmuneTimer = Math.max(target.laserImmuneTimer, remLaser);
    } else if (target.laserLostTimer > 0) {
      target.laserLostTimer = 0;
    }
  }
  if ((damage > 0 || Math.hypot(knockbackX, knockbackY) > 1) && target.meleePhase === 'recover') {
    target.meleePhase = 'idle';
    target.meleePhaseTimer = 0;
  }
  ctx.stopHealing(target, true);
  ctx.interruptRevive(target, true);
  target.hurtFlashTimer = 0.16;
  target.vel.x += knockbackX;
  target.vel.y += knockbackY;
  target.knockbackVel.x += knockbackX;
  target.knockbackVel.y += knockbackY;
  // Arm bowling-ball knockback when launched forcefully by a map item/mechanic (not bare-paw melee or bowling itself)
  const kbMag = Math.hypot(knockbackX, knockbackY);
  const isMapLaunch =
    cause === 'pillow' ||
    cause === 'prop' ||
    cause === 'balloon' ||
    cause === 'slam' ||
    cause === 'dish' ||
    (cause === 'spring' && kbMag >= 250);
  if (isMapLaunch && kbMag >= BOWLING_ARM_MIN_KB && target.hp > 0 && !isPlantedNow(target)) {
    target.bowlingTimer = BOWLING_WINDOW;
    target.bowlingAttackerId = attacker ? attacker.id : null;
    target.bowlingHitIds = [];
  }
  ctx.emit({
    type: 'hit-player',
    target,
    cause,
    hpFrac: target.hp / Math.max(1, target.maxHp),
    hasContact: Boolean(contact),
  });
}

export function findNearestLivingEnemy(
  ctx: CoreContext,
  source: PlayerState,
  fromPos: Vec2 = source.pos
): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = Infinity;
  for (const cand of ctx.players) {
    if (!ctx.areEnemies(source, cand) || cand.hp <= 0) continue;
    const dx = cand.pos.x - fromPos.x;
    const dy = cand.pos.y - fromPos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = cand;
    }
  }
  return best;
}
