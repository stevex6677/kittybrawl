/**
 * Energy scaling, Well-Fed bonus, eating (Cat Treat Sticks, Automatic Feeder, Opened Cat Cans),
 * Healing Pack grooming (self & teammate), and automatic teammate revival.
 */
import { circleIntersectsRect, outsideArena, segmentIntersectsRect } from './arena';
import {
  ALLY_GROOM_BREAK_RANGE,
  ALLY_GROOM_HALF_ANGLE,
  ALLY_GROOM_MAX_Z_DIFF,
  ALLY_GROOM_RANGE,
  ALLY_LICK_DIST,
  ALLY_LICK_END_EXTRA,
  BOMB_RADIUS,
  BOX_RADIUS,
  ENERGY_MIN_SPEED_SCALE,
  ENERGY_PENALTY_START_FRAC,
  FEEDER_BODY_RADIUS,
  FEEDER_BOWL_OFFSET,
  FEEDER_BOWL_RADIUS,
  FEEDER_DISPENSE_DURATION,
  FEEDER_EAT_EXTRA_REACH,
  FEEDER_EXTRA_PER_PLAYER,
  FEEDER_HP_PER_FOOD,
  FEEDER_POUR_END,
  FEEDER_POUR_START,
  FOOD_SKILL_PER_ENERGY,
  PAW_GROOM_HOLD_TIME,
  REVIVE_BREAK_RANGE,
  REVIVE_CANCEL_COOLDOWN,
  REVIVE_DECAY_SECONDS,
  REVIVE_DURATION_2V2,
  REVIVE_DURATION_LARGE,
  REVIVE_ENTRY_GRACE,
  REVIVE_HELPER_RATE,
  REVIVE_INTERRUPT_COOLDOWN,
  REVIVE_MAX_Z_DIFF,
  REVIVE_RESTORE_FRAC,
  REVIVE_TRIGGER_RANGE,
  SLEEPER_LICK_DIST,
  TREAT_EAT_EXTRA_REACH,
  TREAT_FLAVORS,
  TREAT_RADIUS,
  TREAT_REFILL_INTERVAL,
  TREAT_TIP_OFFSET,
  WELL_FED_FRAC,
  normalizeAngle,
} from './constants';
import type { CoreContext } from './context';
import { bathState } from './maps/bathroom';
import {
  CAN_EAT_DURATION,
  CAN_EAT_ENERGY,
  CAN_MAX_HP_HEAL,
  nearestOpenedCan,
} from './maps/kitchenItems';
import { snowBackyardState } from './maps/snowBackyard';
import { BACKYARD, backyardWetState } from '../maps/backyard';
import type {
  AutomaticFeederEntity,
  PlayerControlFrame,
  PlayerState,
  TreatStickEntity,
  Vec2,
} from './types';

// -----------------------------------------------------------------------------
// Energy, Zoomies & Well-Fed scaling
// -----------------------------------------------------------------------------

export function getEnergyStatScale(ctx: CoreContext, p: PlayerState): number {
  if (p.skillActive === 'roomba-ride') return 1;
  const minScale = Math.max(0.1, Math.min(1, ctx.config.energyMinPct / 100));
  const energyFrac = Math.max(0, Math.min(1, p.energy / Math.max(1, p.maxEnergy)));
  if (energyFrac >= ENERGY_PENALTY_START_FRAC) return 1;
  return minScale + (1 - minScale) * (energyFrac / ENERGY_PENALTY_START_FRAC);
}

/** Move-speed scaling from Energy: 1.0 at >= 70% Energy, linearly down to 50% at 0 Energy. */
export function getEnergySpeedScale(p: PlayerState): number {
  if (p.skillActive === 'roomba-ride') return 1;
  const energyFrac = Math.max(0, Math.min(1, p.energy / Math.max(1, p.maxEnergy)));
  if (energyFrac >= ENERGY_PENALTY_START_FRAC) return 1;
  return ENERGY_MIN_SPEED_SCALE + (1 - ENERGY_MIN_SPEED_SCALE) * (energyFrac / ENERGY_PENALTY_START_FRAC);
}

/** Passive skill-meter rate factor: 1.0 at >= 70% Energy, scaling linearly to 0 at 0 Energy. */
export function getEnergyPassiveSkillScale(p: PlayerState): number {
  const energyFrac = Math.max(0, Math.min(1, p.energy / Math.max(1, p.maxEnergy)));
  if (energyFrac >= ENERGY_PENALTY_START_FRAC) return 1;
  return energyFrac / ENERGY_PENALTY_START_FRAC;
}

/** Whether the cat has enough Energy to trigger a Dash. */
export function canAffordDash(ctx: CoreContext, p: PlayerState): boolean {
  return ctx.config.dashEnergyCost <= 0 || p.energy >= ctx.config.dashEnergyCost;
}

/** Speed & attack multiplier bonus from Zoomies Fury (+30% Tome / Pico self; +20% Pico teammates). */
export function getZoomiesMultiplier(ctx: CoreContext, p: PlayerState): number {
  if (p.zoomiesTimer > 0) {
    const bonusPct = p.zoomiesBonusPct > 0 ? p.zoomiesBonusPct : ctx.config.tomeZoomiesBonusPct;
    return 1 + Math.max(0, bonusPct) / 100;
  }
  return 1;
}

/** Combined attack-power multiplier (Energy attack floor 40% * Zoomies Fury). */
export function getEffectiveStatScale(ctx: CoreContext, p: PlayerState): number {
  return getEnergyStatScale(ctx, p) * getZoomiesMultiplier(ctx, p);
}

/** Combined move-speed multiplier (Energy speed floor 50% * Zoomies Fury). */
export function getEffectiveSpeedScale(ctx: CoreContext, p: PlayerState): number {
  return getEnergySpeedScale(p) * getZoomiesMultiplier(ctx, p);
}

/** Well-Fed cats (Energy at or above WELL_FED_FRAC) run faster. */
export function isWellFed(p: PlayerState): boolean {
  return p.energy >= p.maxEnergy * WELL_FED_FRAC;
}

/** Restores Energy from food, which also charges the skill meter; topping up past Well-Fed shows a notice. */
export function eatEnergy(ctx: CoreContext, p: PlayerState, amount: number): void {
  const wasFed = isWellFed(p);
  const before = p.energy;
  p.energy = Math.min(p.maxEnergy, p.energy + amount);
  ctx.addSkillMeter(p, (p.energy - before) * FOOD_SKILL_PER_ENERGY);
  if (wasFed || !isWellFed(p)) return;
  ctx.emit({ type: 'well-fed', player: p });
}

// -----------------------------------------------------------------------------
// Treat Sticks & Automatic Feeder
// -----------------------------------------------------------------------------

/** World-space position of a treat stick's tear-open puree tip. */
export function getTreatTipPos(treat: TreatStickEntity): Vec2 {
  return {
    x: treat.pos.x + Math.cos(treat.angle) * TREAT_TIP_OFFSET,
    y: treat.pos.y + Math.sin(treat.angle) * TREAT_TIP_OFFSET,
  };
}

export function createFeeder(ctx: CoreContext): AutomaticFeederEntity | null {
  if (!ctx.arena.feeder) return null;
  const { pos: basePos, mirrorPos, facingAngle } = ctx.arena.feeder;
  const pos = mirrorPos && ctx.rand() < 0.5 ? mirrorPos : basePos;
  const interval = Math.max(2, ctx.config.feederInterval);
  const maxAmount = Math.max(10, ctx.config.feederMaxFood);
  return {
    pos: { x: pos.x, y: pos.y },
    facingAngle,
    bowlPos: {
      x: pos.x + Math.cos(facingAngle) * FEEDER_BOWL_OFFSET,
      y: pos.y + Math.sin(facingAngle) * FEEDER_BOWL_OFFSET,
    },
    bodyRadius: FEEDER_BODY_RADIUS,
    bowlRadius: FEEDER_BOWL_RADIUS,
    timer: interval,
    interval,
    amount: 0,
    maxAmount,
    dispenseTimer: 0,
    dispenseDuration: FEEDER_DISPENSE_DURATION,
    dispensePendingFood: 0,
    dispenseCount: 0,
    isFull: false,
    activeEaters: 0,
    emptyClinkTimer: 0,
    pulsePhase: 0,
  };
}

/** Test Mode can also start a release while the bowl is full or already dispensing. */
export function triggerFeederDispense(ctx: CoreContext): void {
  const f = ctx.feeder;
  if (!f || ctx.config.feederPortionAmount <= 0) return;
  const portion = ctx.config.feederPortionAmount + ctx.extraFoodPlayers() * FEEDER_EXTRA_PER_PLAYER;
  if (f.dispensePendingFood > 0) {
    f.amount = Math.min(f.maxAmount, f.amount + f.dispensePendingFood);
    f.dispensePendingFood = 0;
  }
  if (f.amount >= f.maxAmount - 0.01) {
    f.amount = Math.max(0, f.maxAmount - portion);
  }
  f.isFull = false;
  f.timer = Math.max(2, ctx.config.feederInterval);
  f.dispenseDuration = FEEDER_DISPENSE_DURATION;
  f.dispenseTimer = FEEDER_DISPENSE_DURATION;
  f.dispensePendingFood = portion;
  f.dispenseCount += 1;
  ctx.feederPourParticleTimer = 0;
  ctx.emit({ type: 'feeder-motor', pos: f.bowlPos });
}

export function restockTreats(ctx: CoreContext, initial: boolean): void {
  // Treehouse Park removes ground Cat Grass so canopy Cat Cans are the sole food/healing prize!
  if (ctx.arena.treehouse) return;
  const base = Math.round(ctx.config.maxTreats);
  if (base <= 0) return;
  const refill = Math.floor(ctx.extraFoodPlayers() / 2);
  const limit = base + refill;
  // When players are knocked out, leave existing sticks alone until eaten.
  const count = initial ? limit : Math.min(refill, limit - ctx.treats.length);
  for (let i = 0; i < count; i++) {
    const treat = trySpawnTreat(ctx);
    if (treat && !initial) ctx.emit({ type: 'treat-spawn', pos: treat.pos });
  }
}

export function updateTreats(ctx: CoreContext, dt: number): void {
  for (const treat of ctx.treats) {
    treat.spawnAnimTimer = Math.max(0, treat.spawnAnimTimer - dt);
    treat.openAnimTimer = Math.max(0, treat.openAnimTimer - dt);
    treat.pulsePhase += dt * (treat.opened ? 3.8 : 2.6);
  }

  // Remove completely eaten treat sticks
  ctx.treats = ctx.treats.filter((t) => t.amount > 0.01);
  ctx.treatRefillTimer -= dt;
  if (ctx.treatRefillTimer <= 1e-9) {
    ctx.treatRefillTimer += TREAT_REFILL_INTERVAL;
    restockTreats(ctx, false);
  }
}

export function updateFeeder(ctx: CoreContext, dt: number): void {
  const f = ctx.feeder;
  if (!f) return;

  f.emptyClinkTimer = Math.max(0, f.emptyClinkTimer - dt);
  f.pulsePhase += dt * (f.dispenseTimer > 0 ? 7.5 : f.amount > 0.01 ? 3.2 : 1.8);

  // 1. Active dispensing sequence: 2.0s mechanical turntable spin-up, then kibble pellets pour into the bowl
  if (f.dispenseTimer > 0) {
    const prevElapsed = f.dispenseDuration - f.dispenseTimer;
    f.dispenseTimer = Math.max(0, f.dispenseTimer - dt);
    const nextElapsed = f.dispenseDuration - f.dispenseTimer;

    // Trigger the kibble-clatter sound & sparkle right as the chute opens and pellets begin falling
    if (prevElapsed < FEEDER_POUR_START && nextElapsed >= FEEDER_POUR_START) {
      ctx.emit({ type: 'feeder-dispense', pos: f.bowlPos });
    }

    // Pour food continuously during the active cascade window [FEEDER_POUR_START .. FEEDER_POUR_END]
    const overlapStart = Math.max(prevElapsed, FEEDER_POUR_START);
    const overlapEnd = Math.min(nextElapsed, FEEDER_POUR_END);
    if (overlapEnd > overlapStart && f.dispensePendingFood > 0) {
      // Keep the portion fixed at motor start even if the player count changes mid-pour.
      const pourFraction = (overlapEnd - overlapStart) / (FEEDER_POUR_END - overlapStart);
      const addNow = f.dispensePendingFood * pourFraction;
      f.dispensePendingFood = Math.max(0, f.dispensePendingFood - addNow);
      f.amount = Math.min(f.maxAmount, f.amount + addNow);

      // Appetizing golden kibble sparkles while pouring into the bowl
      ctx.feederPourParticleTimer -= dt;
      if (ctx.feederPourParticleTimer <= 0) {
        ctx.feederPourParticleTimer = 0.09;
        ctx.emit({ type: 'feeder-pour-particle', pos: f.bowlPos });
      }
    }

    // Flush any rounding remainder when the dispense sequence completes
    if (f.dispenseTimer <= 0) {
      if (f.dispensePendingFood > 0) {
        f.amount = Math.min(f.maxAmount, f.amount + f.dispensePendingFood);
        f.dispensePendingFood = 0;
      }
      if (f.amount >= f.maxAmount - 0.01) {
        f.amount = f.maxAmount;
        f.isFull = true;
        f.timer = 0;
      }
    }
    return;
  }

  // 2. Countdown to next food release (pauses cleanly when bowl is at max capacity)
  const interval = Math.max(2, ctx.config.feederInterval);
  f.interval = interval;
  if (ctx.config.feederPortionAmount <= 0) return;

  if (f.amount >= f.maxAmount - 0.01) {
    f.amount = f.maxAmount;
    f.isFull = true;
    f.timer = 0;
    return;
  }

  if (f.isFull) {
    // Cat just ate from a full bowl: resume countdown for the next refill
    f.isFull = false;
    f.timer = interval;
  }

  f.timer -= dt;
  if (f.timer <= 1e-9) triggerFeederDispense(ctx);
}

function trySpawnTreat(ctx: CoreContext): TreatStickEntity | null {
  const pad = 74;
  for (let attempt = 0; attempt < 45; attempt++) {
    const candidate: Vec2 = {
      x: pad + ctx.rand() * (ctx.arena.width - pad * 2),
      y: pad + ctx.rand() * (ctx.arena.height - pad * 2),
    };
    if (outsideArena(ctx.arena, candidate, 36)) continue;

    // Leave comfortable licking room around obstacles
    const hitsObstacle = ctx.arena.obstacles.some((obs) =>
      circleIntersectsRect(candidate, TREAT_RADIUS + 26, obs)
    );
    if (hitsObstacle) continue;

    // Avoid spawning right under a cat
    const nearPlayer = ctx.players.some(
      (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 95
    );
    if (nearPlayer) continue;

    // Avoid overlapping bombs
    const nearBomb = ctx.bombs.some(
      (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS + TREAT_RADIUS + 28
    );
    if (nearBomb) continue;

    // Spread treat sticks nicely across the floor
    const nearTreat = ctx.treats.some(
      (t) => Math.hypot(t.pos.x - candidate.x, t.pos.y - candidate.y) < 110
    );
    if (nearTreat) continue;
    const nearBox = ctx.boxes.some(
      (bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < BOX_RADIUS + TREAT_RADIUS + 30
    );
    if (nearBox) continue;
    if (ctx.isNearFeeder(candidate, TREAT_RADIUS + 46)) continue;
    if (ctx.arena.backyard) {
      // Cat grass sprouts naturally on the sunny lawn (below the wooden deck & clear of sprinkler bases)
      if (candidate.y < ctx.arena.backyard.deckDepth + 24) continue;
      if (
        ctx.sprinklers.some(
          (sp) => Math.hypot(sp.pos.x - candidate.x, sp.pos.y - candidate.y) < 62
        )
      ) {
        continue;
      }
    }

    return placeTreat(ctx, candidate);
  }
  return null;
}

/** Puts a fresh treat stick on the floor at `pos` (outdoor cat grass starts ready to eat). */
export function placeTreat(ctx: CoreContext, pos: Vec2): TreatStickEntity {
  const foodCapacity = Math.max(1, ctx.config.treatEnergyAmount);
  const treat: TreatStickEntity = {
    id: ctx.allocEntityId(),
    pos,
    angle: ctx.rand() * Math.PI * 2,
    radius: TREAT_RADIUS,
    flavor: TREAT_FLAVORS[Math.floor(ctx.visualRand() * TREAT_FLAVORS.length)],
    opened: Boolean(ctx.arena.backyard || ctx.arena.treehouse),
    amount: foodCapacity,
    maxAmount: foodCapacity,
    spawnAnimTimer: 0.28,
    openAnimTimer: 0,
    pulsePhase: ctx.visualRand() * Math.PI * 2,
    activeEaters: 0,
  };
  ctx.treats.push(treat);
  return treat;
}

/**
 * Resolves continuous-melee eating of an opened cat treat stick, opened Cat Can,
 * or kibble from the automatic feeder bowl.
 */
export function resolvePlayerEating(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): { targetPos: Vec2; idealDist: number; kind: 'treat' | 'feeder' | 'can' } | null {
  const stopEating = (): null => {
    p.isEating = false;
    p.eatingTreatId = null;
    p.eatingFeeder = false;
    p.eatingCan = false;
    return null;
  };

  if (
    p.hp <= 0 ||
    p.jumpPhase === 'crouch' ||
    p.jumpPhase === 'airborne' ||
    frame.jumpPressed ||
    p.dashTimer > 0 ||
    frame.dashPressed ||
    frame.dartPressed ||
    frame.dartHeld ||
    p.hurtFlashTimer > 0.04
  ) {
    p.eatHoldGraceTimer = 0;
    return stopEating();
  }

  const meleeInputActive = Boolean(frame.meleeHeld || frame.meleePressed);
  if (!meleeInputActive && !(p.isEating && p.eatHoldGraceTimer > 0)) {
    return stopEating();
  }

  // 0. Eat a popped-open Cat Can lying on the floor or elevated surface (shared by ALL cats!).
  const openCan = nearestOpenedCan(ctx.arena, ctx.kitchenItems, p);
  if (openCan) {
    const toCanX = openCan.pos.x - p.pos.x;
    const toCanY = openCan.pos.y - p.pos.y;
    const toCanDist = Math.hypot(toCanX, toCanY) || 1;
    const steerAway =
      frame.directMoveVector &&
      (frame.directMoveVector.x * toCanX + frame.directMoveVector.y * toCanY) / toCanDist < 0.25;
    const totalEnergy = CAN_EAT_ENERGY;
    const totalHp = CAN_MAX_HP_HEAL;
    const needsEnergy = p.energy < p.maxEnergy - 0.1;
    const needsHp = totalHp > 0 && p.hp < p.maxHp - 0.1;
    const needsFood = needsEnergy || needsHp;
    if (!steerAway && needsFood) {
      if (meleeInputActive) p.eatHoldGraceTimer = 0.2;
      p.isEating = true;
      p.eatingCan = true;
      p.eatingTreatId = null;
      p.eatingFeeder = false;
      p.eatPhase += dt * 4.4;

      const energyRoomFrac = needsEnergy
        ? Math.max(0, p.maxEnergy - p.energy) / Math.max(1, totalEnergy)
        : 0;
      const hpRoomFrac = needsHp ? Math.max(0, p.maxHp - p.hp) / Math.max(1, totalHp) : 0;
      const roomFrac = Math.max(energyRoomFrac, hpRoomFrac);
      const frac = Math.min(openCan.foodAmount, dt / CAN_EAT_DURATION, roomFrac);
      openCan.foodAmount = Math.max(0, openCan.foodAmount - frac);
      openCan.age = Math.max(0, openCan.age - dt * 0.6); // stays fresh while being eaten
      if (needsEnergy) {
        eatEnergy(ctx, p, frac * totalEnergy);
      }
      if (needsHp) {
        p.hp = Math.min(p.maxHp, p.hp + frac * totalHp);
      }

      let canSound = false;
      if (p.eatLickSoundTimer <= 0) {
        p.eatLickSoundTimer = 0.24;
        canSound = true;
      }
      let canParticle = false;
      if (p.eatLickParticleTimer <= 0) {
        p.eatLickParticleTimer = 0.18;
        canParticle = true;
      }
      if (canSound || canParticle) {
        ctx.emit({
          type: 'can-eat-tick',
          pos: openCan.pos,
          z: openCan.z,
          player: p,
          needsHp,
          sound: canSound,
          particle: canParticle,
        });
      }
      if (openCan.foodAmount <= 0.01) {
        openCan.foodAmount = 0;
        openCan.state = 'broken';
        openCan.age = 0;
        ctx.emit({ type: 'can-eat-finish', pos: openCan.pos, z: openCan.z, player: p });
        p.eatHoldGraceTimer = 0;
        return stopEating();
      }
      return { targetPos: openCan.pos, idealDist: p.radius + 18, kind: 'can' };
    }
  }

  if (p.z > 16) {
    p.eatHoldGraceTimer = 0;
    return stopEating();
  }

  // 1. Evaluate opened, non-empty treat sticks within eating reach
  const maxTreatDist = p.radius + TREAT_RADIUS + TREAT_EAT_EXTRA_REACH;
  let bestTreat: TreatStickEntity | null = null;
  let bestScore = Infinity;

  for (const treat of ctx.treats) {
    if (!treat.opened || treat.amount <= 0.01 || treat.openAnimTimer > 0.23) {
      continue;
    }
    const tip = getTreatTipPos(treat);
    const distCenter = Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y);
    const distTip = Math.hypot(tip.x - p.pos.x, tip.y - p.pos.y);
    const dist = Math.min(distCenter, distTip);
    if (dist > maxTreatDist) continue;

    const blocked = ctx.arena.obstacles.some((obs) => segmentIntersectsRect(p.pos, tip, obs));
    if (blocked) continue;

    const stickyBonus = p.eatingTreatId === treat.id ? -24 : 0;
    const score = dist + stickyBonus;
    if (score < bestScore) {
      bestScore = score;
      bestTreat = treat;
    }
  }

  // 2. Evaluate the Automatic Feeder bowl when it has accumulated kibble
  let pickFeeder = false;
  if (ctx.feeder && ctx.feeder.amount > 0.01) {
    const bowl = ctx.feeder.bowlPos;
    const maxBowlDist = p.radius + ctx.feeder.bowlRadius + FEEDER_EAT_EXTRA_REACH;
    const distBowl = Math.hypot(bowl.x - p.pos.x, bowl.y - p.pos.y);
    if (distBowl <= maxBowlDist) {
      const blocked = ctx.arena.obstacles.some((obs) => segmentIntersectsRect(p.pos, bowl, obs));
      if (!blocked) {
        const stickyBonus = p.eatingFeeder ? -24 : 0;
        const bowlScore = distBowl + stickyBonus;
        if (bowlScore < bestScore) {
          bestScore = bowlScore;
          bestTreat = null;
          pickFeeder = true;
        }
      }
    }
  }

  if (!bestTreat && !pickFeeder) {
    // If the cat pressed/held Melee right next to the empty feeder bowl, clearly indicate there is no food!
    if (ctx.feeder && meleeInputActive && ctx.feeder.amount <= 0.01 && p.emptyNoticeCooldown <= 0) {
      const bowl = ctx.feeder.bowlPos;
      const maxBowlDist = p.radius + ctx.feeder.bowlRadius + FEEDER_EAT_EXTRA_REACH;
      const distBowl = Math.hypot(bowl.x - p.pos.x, bowl.y - p.pos.y);
      if (distBowl <= maxBowlDist) {
        const blocked = ctx.arena.obstacles.some((obs) => segmentIntersectsRect(p.pos, bowl, obs));
        const oppInMelee = ctx.players.some(
          (opp) =>
            ctx.areEnemies(p, opp) &&
            opp.hp > 0 &&
            Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) - opp.radius <=
              ctx.config.meleeRange + 12
        );
        const sealedTreatNear = ctx.treats.some(
          (t) =>
            !t.opened &&
            Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y) <= ctx.config.meleeRange + t.radius
        );
        const boxNear = ctx.boxes.some(
          (bx) =>
            Math.hypot(bx.pos.x - p.pos.x, bx.pos.y - p.pos.y) <= ctx.config.meleeRange + bx.radius
        );
        if (!blocked && !oppInMelee && !sealedTreatNear && !boxNear) {
          p.emptyNoticeCooldown = 1.25;
          ctx.feeder.emptyClinkTimer = 0.45;
          ctx.emit({ type: 'feeder-empty', pos: bowl, player: p });
        }
      }
    }
    return stopEating();
  }

  const targetPos =
    pickFeeder && ctx.feeder ? ctx.feeder.bowlPos : getTreatTipPos(bestTreat!);
  const toFoodX = targetPos.x - p.pos.x;
  const toFoodY = targetPos.y - p.pos.y;
  const toFoodDist = Math.hypot(toFoodX, toFoodY) || 1;

  // If the player is actively steering away from the food, let them move freely instead of locking into eating
  if (frame.directMoveVector) {
    const dot =
      (frame.directMoveVector.x * toFoodX + frame.directMoveVector.y * toFoodY) / toFoodDist;
    if (dot < 0.25) {
      p.eatHoldGraceTimer = 0;
      return stopEating();
    }
  }

  // If an enemy cat is right inside our melee strike cone on a fresh press,
  // prioritize combat swipe unless we are already locked into eating or clearly aiming at the food.
  if (frame.meleePressed && !p.isEating) {
    const arcRad = (ctx.config.meleeAngle * Math.PI) / 180;
    const angFood = Math.atan2(toFoodY, toFoodX);
    const foodDiff = Math.abs(normalizeAngle(angFood - p.facingAngle));
    for (const opponent of ctx.players) {
      if (!ctx.areEnemies(p, opponent) || opponent.hp <= 0) continue;
      const odx = opponent.pos.x - p.pos.x;
      const ody = opponent.pos.y - p.pos.y;
      const odist = Math.hypot(odx, ody);
      if (odist - opponent.radius <= ctx.config.meleeRange) {
        const angOpp = Math.atan2(ody, odx);
        const oppDiff = Math.abs(normalizeAngle(angOpp - p.facingAngle));
        const slack = odist > 1 ? Math.asin(Math.min(1, opponent.radius / odist)) : Math.PI;
        if (oppDiff <= arcRad * 0.5 + slack && oppDiff <= foodDiff + 0.15) {
          const blockedOpp = ctx.arena.obstacles.some((obs) =>
            segmentIntersectsRect(p.pos, opponent.pos, obs)
          );
          if (!blockedOpp) {
            return stopEating();
          }
        }
      }
    }
  }

  // If Energy is already full (and for the feeder, HP is also full), don't waste food!
  const feederHealsHp = FEEDER_HP_PER_FOOD > 0;
  const needsEnergy = p.energy < p.maxEnergy - 0.01;
  const needsHp = pickFeeder && feederHealsHp && p.hp < p.maxHp - 0.01;
  if (!needsEnergy && !needsHp) {
    if (!needsEnergy) p.energy = p.maxEnergy;
    p.eatHoldGraceTimer = 0;
    return stopEating();
  }

  // Active eating!
  if (meleeInputActive) {
    p.eatHoldGraceTimer = 0.2;
  }
  p.isEating = true;
  const eatRate = Math.max(1, ctx.config.treatEatRate);
  const desiredGain = eatRate * dt;
  const roomLeft = Math.max(0, p.maxEnergy - p.energy);

  // Advance licking/munching cycle (~4 laps per second)
  p.eatPhase += dt * 4.0;

  if (pickFeeder && ctx.feeder) {
    p.eatingTreatId = null;
    p.eatingFeeder = true;
    ctx.feeder.activeEaters += 1;

    const hpFoodRoom = feederHealsHp ? Math.max(0, p.maxHp - p.hp) / FEEDER_HP_PER_FOOD : 0;
    const foodRoom = Math.max(roomLeft, hpFoodRoom);
    const consumed = Math.min(desiredGain, foodRoom, ctx.feeder.amount);
    if (roomLeft > 0.01) {
      eatEnergy(ctx, p, Math.min(consumed, roomLeft));
    }
    if (needsHp && consumed > 0) {
      p.hp = Math.min(p.maxHp, p.hp + consumed * FEEDER_HP_PER_FOOD);
    }
    ctx.feeder.amount = Math.max(0, ctx.feeder.amount - consumed);

    // Rhythmic dry kibble crunch sound effect & crumbs
    let crunchSound = false;
    if (p.eatLickSoundTimer <= 0) {
      p.eatLickSoundTimer = 0.24;
      crunchSound = true;
    }
    let crunchParticle = false;
    if (p.eatLickParticleTimer <= 0) {
      p.eatLickParticleTimer = 0.2;
      crunchParticle = true;
    }
    if (crunchSound || crunchParticle) {
      ctx.emit({
        type: 'feeder-crunch',
        pos: targetPos,
        player: p,
        needsHp,
        sound: crunchSound,
        particle: crunchParticle,
      });
    }

    if (ctx.feeder.amount <= 0.01) {
      ctx.feeder.amount = 0;
      p.emptyNoticeCooldown = 1.1;
      ctx.feeder.emptyClinkTimer = 0.35;
      ctx.emit({ type: 'feeder-finish', pos: targetPos, player: p });
      p.eatHoldGraceTimer = 0;
      p.isEating = false;
      p.eatingFeeder = false;
    }

    return { targetPos, idealDist: p.radius + 17, kind: 'feeder' };
  }

  // Treat stick eating
  const treat = bestTreat!;
  p.eatingTreatId = treat.id;
  p.eatingFeeder = false;
  treat.activeEaters += 1;

  // Exact 1:1 mapping: every 1 unit of food eaten from the stick restores 1 unit of Energy
  const consumed = Math.min(desiredGain, roomLeft, treat.amount);
  eatEnergy(ctx, p, consumed);
  treat.amount = Math.max(0, treat.amount - consumed);

  // Rhythmic wet licking sound effect & puree droplets
  let treatSound = false;
  if (p.eatLickSoundTimer <= 0) {
    p.eatLickSoundTimer = 0.25;
    treatSound = true;
  }
  let treatParticle = false;
  if (p.eatLickParticleTimer <= 0) {
    p.eatLickParticleTimer = 0.22;
    treatParticle = true;
  }
  if (treatSound || treatParticle) {
    ctx.emit({
      type: 'treat-lick',
      pos: targetPos,
      player: p,
      flavor: treat.flavor,
      sound: treatSound,
      particle: treatParticle,
    });
  }

  // Check if the treat stick was just licked completely clean
  if (treat.amount <= 0.01) {
    treat.amount = 0;
    ctx.emit({ type: 'treat-finish', pos: targetPos, player: p });
    p.eatHoldGraceTimer = 0;
    p.isEating = false;
    p.eatingTreatId = null;
  }

  return { targetPos, idealDist: p.radius + 11, kind: 'treat' };
}

// -----------------------------------------------------------------------------
// Healing Pack grooming (self & teammate)
// -----------------------------------------------------------------------------

/** Expires a carried Healing Pack once its lifetime runs out before all HP is used. */
export function tickHealPackExpiry(ctx: CoreContext, p: PlayerState, dt: number): void {
  if (p.healPackRemaining <= 0.01) {
    p.healPackTimer = 0;
    p.healPackDuration = 0;
    return;
  }
  if (p.healPackTimer <= 0) return;
  p.healPackTimer = Math.max(0, p.healPackTimer - dt);
  if (p.healPackTimer <= 0) {
    p.healPackRemaining = 0;
    p.healPackDuration = 0;
    if (p.isHealing) {
      stopHealing(p, true);
    }
    ctx.emit({ type: 'heal-pack-expired', player: p });
  }
}

/** Step up to (or back off to) a comfortable licking distance from the cat being licked. */
function settleToLick(
  ctx: CoreContext,
  p: PlayerState,
  licked: PlayerState,
  want: number,
  dt: number
): void {
  const dx = licked.pos.x - p.pos.x;
  const dy = licked.pos.y - p.pos.y;
  const d = Math.hypot(dx, dy);
  const off = d - want;
  if (Math.abs(off) <= 3) return;
  const ux = d > 0.5 ? dx / d : Math.cos(p.facingAngle);
  const uy = d > 0.5 ? dy / d : Math.sin(p.facingAngle);
  const step = Math.sign(off) * Math.min(Math.abs(off), Math.min(115, 30 + Math.abs(off) * 9) * dt);
  const to = { x: p.pos.x + ux * step, y: p.pos.y + uy * step };
  if (outsideArena(ctx.arena, to) || ctx.collidesWithSolidObstacle(to, p.radius, p.z)) return;
  p.pos.x = to.x;
  p.pos.y = to.y;
}

/** Cleanly stops self-grooming or teammate-licking without wasting remaining pack charge. */
export function stopHealing(p: PlayerState, resetHold = false): void {
  p.isHealing = false;
  p.healTargetId = null;
  if (resetHold) p.pawHoldTimer = 0;
}

function isValidHealTeammate(
  ctx: CoreContext,
  healer: PlayerState,
  ally: PlayerState,
  maxRange: number,
  checkCone: boolean
): boolean {
  if (ally.id === healer.id || ctx.areEnemies(healer, ally)) return false;
  if (ally.hp <= 0 || ally.hp >= ally.maxHp - 0.01) return false;
  if (ally.tunnelState || ally.bunnyGrabbedBy !== null) return false;
  if (Math.abs(ally.z - healer.z) > ALLY_GROOM_MAX_Z_DIFF) return false;
  const dx = ally.pos.x - healer.pos.x;
  const dy = ally.pos.y - healer.pos.y;
  const d = Math.hypot(dx, dy);
  if (d > maxRange) return false;
  if (checkCone && d > 8) {
    const ang = Math.atan2(dy, dx);
    if (Math.abs(normalizeAngle(ang - healer.facingAngle)) > ALLY_GROOM_HALF_ANGLE) {
      return false;
    }
  }
  if (
    ctx.arena.obstacles.some(
      (obs) => !obs.jumpable && segmentIntersectsRect(healer.pos, ally.pos, obs)
    )
  ) {
    return false;
  }
  return true;
}

function findHealTeammateTarget(ctx: CoreContext, healer: PlayerState): PlayerState | null {
  let best: PlayerState | null = null;
  let bestDistSq = Infinity;
  for (const ally of ctx.players) {
    if (!isValidHealTeammate(ctx, healer, ally, ALLY_GROOM_RANGE, true)) continue;
    const dx = ally.pos.x - healer.pos.x;
    const dy = ally.pos.y - healer.pos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = ally;
    }
  }
  return best;
}

/**
 * Returns true when a stationary player holding Paw with an active Healing Pack should go
 * straight into grooming instead of triggering an empty-air melee whiff & 0.5s freeze.
 */
export function shouldDeferMeleeForHealPack(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame
): boolean {
  if (!frame.meleeHeld || p.healPackRemaining <= 0.01) return false;
  if (p.kitchenItem || p.skillActive || p.dashTimer > 0 || p.hurtFlashTimer > 0.04) return false;
  const grounded =
    p.jumpPhase !== 'crouch' && p.jumpPhase !== 'airborne' && Math.abs(p.z - p.groundZ) <= 6;
  if (!grounded) return false;
  const wantsMoveOrAction =
    Boolean(frame.directMoveVector) ||
    frame.moveTaps > 0 ||
    (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
    (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12) ||
    Boolean(frame.jumpPressed) ||
    Boolean(frame.dashPressed) ||
    Boolean(frame.dartPressed);
  if (wantsMoveOrAction) return false;

  const needsSelfHeal = p.hp < p.maxHp - 0.01;
  if (!needsSelfHeal && !findHealTeammateTarget(ctx, p)) return false;

  const reach = ctx.meleeRangeOf(p) + 45;
  for (const opp of ctx.players) {
    if (opp === p || opp.hp <= 0 || !ctx.areEnemies(p, opp)) continue;
    if (Math.hypot(opp.pos.x - p.pos.x, opp.pos.y - p.pos.y) - opp.radius <= reach) {
      return false;
    }
  }
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemyIds(p.id, clone.ownerId)) continue;
    if (
      Math.hypot(clone.state.pos.x - p.pos.x, clone.state.pos.y - p.pos.y) - clone.state.radius <=
      reach
    ) {
      return false;
    }
  }
  for (const treat of ctx.treats) {
    if (treat.opened) continue;
    if (Math.hypot(treat.pos.x - p.pos.x, treat.pos.y - p.pos.y) - treat.radius <= reach) {
      return false;
    }
  }
  for (const box of ctx.boxes) {
    if (Math.abs(p.z - (box.z ?? 0)) > 48) continue;
    if (Math.hypot(box.pos.x - p.pos.x, box.pos.y - p.pos.y) - box.radius <= reach) {
      return false;
    }
  }
  for (const prop of ctx.pushableProps) {
    if (prop.state !== 'on-surface' || !ctx.isCatOnPropSurface(p, prop)) continue;
    if (Math.hypot(prop.pos.x - p.pos.x, prop.pos.y - p.pos.y) - prop.radius <= reach) {
      return false;
    }
  }
  if (ctx.sprinklers.length > 0 && p.z < 48) {
    for (const sp of ctx.sprinklers) {
      if (
        Math.hypot(sp.pos.x - p.pos.x, sp.pos.y - p.pos.y) - BACKYARD.sprinkler.turretRadius <=
        reach
      ) {
        return false;
      }
    }
  }
  return true;
}

export function resolvePlayerHealing(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): boolean {
  const grounded =
    p.jumpPhase !== 'crouch' && p.jumpPhase !== 'airborne' && Math.abs(p.z - p.groundZ) <= 6;

  const wantsMoveOrAction =
    Boolean(frame.directMoveVector) ||
    frame.moveTaps > 0 ||
    (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
    (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12) ||
    Boolean(frame.jumpPressed) ||
    Boolean(frame.dashPressed) ||
    p.dashTimer > 0 ||
    frame.meleePressed ||
    frame.dartPressed;

  if (p.isHealing) {
    if (
      !frame.meleeHeld ||
      p.hp <= 0 ||
      !grounded ||
      p.hurtFlashTimer > 0.04 ||
      wantsMoveOrAction ||
      p.healPackRemaining <= 0.01
    ) {
      stopHealing(p, true);
      return false;
    }
    if (p.healTargetId !== null) {
      const ally = ctx.players[p.healTargetId];
      if (!ally || !isValidHealTeammate(ctx, p, ally, ALLY_GROOM_BREAK_RANGE, false)) {
        stopHealing(p, true);
        return false;
      }
    }
  } else {
    if (!frame.meleeHeld || p.pawHoldTimer < PAW_GROOM_HOLD_TIME) return false;
    if (p.hp <= 0 || !grounded || p.dashTimer > 0 || p.hurtFlashTimer > 0.04 || wantsMoveOrAction) {
      return false;
    }
    if (p.healPackRemaining <= 0.01) return false;

    const allyTarget = findHealTeammateTarget(ctx, p);
    if (!allyTarget && p.hp >= p.maxHp - 0.01) {
      p.hp = p.maxHp;
      if (p.healNoticeCooldown <= 0) {
        p.healNoticeCooldown = 1.25;
        ctx.emit({ type: 'heal-full-notice', player: p });
      }
      return false;
    }

    p.isHealing = true;
    p.healTargetId = allyTarget ? allyTarget.id : null;
    p.isEating = false;
    p.eatingTreatId = null;
    p.eatingFeeder = false;
    p.eatHoldGraceTimer = 0;
    p.healPhase = 0;
    p.healGroomSide = p.healGroomSide === 1 ? -1 : 1;
    p.healSoundTimer = 0.06;
    p.healParticleTimer = 0.04;
  }

  const target = p.healTargetId !== null ? ctx.players[p.healTargetId] : p;
  if (!target) {
    stopHealing(p, true);
    return false;
  }

  if (target !== p) {
    const dx = target.pos.x - p.pos.x;
    const dy = target.pos.y - p.pos.y;
    if (Math.hypot(dx, dy) > 1) {
      const targetAngle = Math.atan2(dy, dx);
      const diff = normalizeAngle(targetAngle - p.facingAngle);
      p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * 16));
      if (Math.hypot(target.vel.x, target.vel.y) < 40) {
        const end = Math.abs(Math.cos(targetAngle - target.facingAngle));
        settleToLick(ctx, p, target, ALLY_LICK_DIST + ALLY_LICK_END_EXTRA * end, dt);
      }
    }
  }

  const healRate = Math.max(1, ctx.config.tomeHealRate);
  const roomLeft = Math.max(0, target.maxHp - target.hp);
  const healed = Math.min(healRate * dt, roomLeft, p.healPackRemaining);
  target.hp = Math.min(target.maxHp, target.hp + healed);
  p.healPackRemaining = Math.max(0, p.healPackRemaining - healed);

  p.healPhase += dt * 2.8;

  let healSound = false;
  if (p.healSoundTimer <= 0) {
    p.healSoundTimer = 0.36;
    healSound = true;
  }
  let healParticle = false;
  if (p.healParticleTimer <= 0) {
    p.healParticleTimer = 0.15;
    healParticle = true;
  }
  if (healSound || healParticle) {
    ctx.emit({ type: 'heal-lick', healer: p, target, sound: healSound, particle: healParticle });
  }

  if (p.healPackRemaining <= 0.01) {
    p.healPackRemaining = 0;
    p.healPackTimer = 0;
    p.healPackDuration = 0;
    stopHealing(p, true);
    ctx.emit({ type: 'heal-finish', healer: p, target, reason: 'pack-used' });
  } else if (target.hp >= target.maxHp - 0.01) {
    target.hp = target.maxHp;
    stopHealing(p, true);
    ctx.emit({ type: 'heal-finish', healer: p, target, reason: 'full-hp' });
  }

  return p.isHealing;
}

// -----------------------------------------------------------------------------
// Automatic Teammate Revives (Team Battle)
// -----------------------------------------------------------------------------

/** Clears revive-target bookkeeping on a downed cat without firing an interrupt event. */
export function clearReviveOnDowned(ctx: CoreContext, ally: PlayerState): void {
  if (ally.revivedById !== null) {
    const reviver = ctx.players[ally.revivedById];
    if (reviver && reviver.reviveTargetId === ally.id) {
      reviver.reviveTargetId = null;
      reviver.reviveGraceTimer = 0;
    }
  }
  ally.revivedById = null;
  ally.reviveProgress = 0;
}

export function interruptRevive(ctx: CoreContext, reviver: PlayerState, attacked: boolean): void {
  if (reviver.reviveTargetId === null) return;
  const ally = ctx.players[reviver.reviveTargetId];
  const hadProgress = Boolean(ally && ally.reviveProgress > 0.01);
  if (ally) {
    if (ally.revivedById === reviver.id) {
      // Another teammate licking the same cat takes over the revive
      const helper = ctx.players.find(
        (o) => o.id !== reviver.id && o.hp > 0 && o.reviveTargetId === ally.id
      );
      ally.revivedById = helper ? helper.id : null;
    }
    if (attacked && hadProgress) {
      ally.reviveInterruptFlashTimer = 0.65;
      ally.reviveInterruptCount += 1;
    }
  }
  reviver.reviveTargetId = null;
  reviver.reviveGraceTimer = 0;
  reviver.reviveCooldownTimer = Math.max(
    reviver.reviveCooldownTimer,
    attacked ? REVIVE_INTERRUPT_COOLDOWN : REVIVE_CANCEL_COOLDOWN
  );
  if (attacked && hadProgress) {
    reviver.reviveInterruptCount += 1;
    const fxPos = ally ? ally.pos : reviver.pos;
    const fxZ = ally ? ally.z : reviver.z;
    ctx.emit({ type: 'revive-interrupt', pos: fxPos, z: fxZ, reviver });
  }
}

function isValidReviveTarget(
  ctx: CoreContext,
  reviver: PlayerState,
  ally: PlayerState,
  maxRange: number
): boolean {
  if (!ctx.isTeamMode() || ctx.winnerId !== null) return false;
  if (ally.id === reviver.id || ctx.areEnemies(reviver, ally)) return false;
  if (ally.hp > 0) return false;
  if (ally.waterpark?.fellInWater) return false;
  if (Math.abs(ally.z - reviver.z) > REVIVE_MAX_Z_DIFF) return false;
  const d = Math.hypot(ally.pos.x - reviver.pos.x, ally.pos.y - reviver.pos.y);
  if (d > maxRange) return false;
  if (
    ctx.arena.obstacles.some(
      (obs) => !obs.jumpable && segmentIntersectsRect(reviver.pos, ally.pos, obs)
    )
  ) {
    return false;
  }
  return true;
}

/** Living teammate currently leading the revive of `ally`, if any. */
export function leadReviverOf(ctx: CoreContext, ally: PlayerState): PlayerState | null {
  const lead = ally.revivedById !== null ? ctx.players[ally.revivedById] : null;
  return lead && lead.hp > 0 && lead.reviveTargetId === ally.id ? lead : null;
}

/** Revive progress left on a downed cat nobody is licking drains away instead of resetting. */
export function abandonedReviveProgress(ctx: CoreContext, progress: number, dt: number): number {
  return ctx.winnerId === null ? Math.max(0, progress - dt / REVIVE_DECAY_SECONDS) : 0;
}

function findReviveTarget(ctx: CoreContext, reviver: PlayerState): PlayerState | null {
  if (!ctx.isTeamMode() || ctx.winnerId !== null) return null;
  let best: PlayerState | null = null;
  let bestDistSq = Infinity;
  for (const ally of ctx.players) {
    if (!isValidReviveTarget(ctx, reviver, ally, REVIVE_TRIGGER_RANGE)) continue;
    const dx = ally.pos.x - reviver.pos.x;
    const dy = ally.pos.y - reviver.pos.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = ally;
    }
  }
  return best;
}

/** Solo revive channel duration (s) for 2v2 (team size <= 2) or 3v3+ (team size >= 3). */
export function reviveDurationFor(ctx: CoreContext, ally: PlayerState): number {
  if (ally.team === null) return REVIVE_DURATION_2V2;
  let teamSize = 0;
  for (const m of ctx.players) {
    if (m.team === ally.team) teamSize++;
  }
  return teamSize <= 2 ? REVIVE_DURATION_2V2 : REVIVE_DURATION_LARGE;
}

function completeTeammateRevive(
  ctx: CoreContext,
  reviver: PlayerState,
  ally: PlayerState
): void {
  ally.hp = ally.maxHp * REVIVE_RESTORE_FRAC;
  ally.energy = ally.maxEnergy * REVIVE_RESTORE_FRAC;
  ctx.koAnnounced[ally.id] = false;

  if (ally.bath) ally.bath = bathState();
  if (ally.backyard) ally.backyard = backyardWetState();
  if (ally.snowBackyard) ally.snowBackyard = snowBackyardState();
  if (ally.waterpark) {
    ally.waterpark.killedBy = undefined;
  }

  ally.revivedById = null;
  ally.reviveProgress = 0;
  ally.reviveCompleteFlashTimer = 1.45;
  ally.reviveCompleteCount += 1;
  ally.invulnTimer = Math.max(ally.invulnTimer, 0.75);
  ally.hurtFlashTimer = 0;
  ally.hitstunTimer = 0;
  ally.stunTimer = 0;
  ally.knockbackLockTimer = 0;
  ally.pillowKnockbackTimer = 0;
  ally.pillowKnockbackAttackerId = null;
  ally.pillowWallSplatCooldown = 0;
  ally.meleePhase = 'idle';
  ally.meleePhaseTimer = 0;
  ally.jumpPhase = 'grounded';
  ally.vz = 0;
  ally.z = ally.groundZ;
  ally.vel.x = 0;
  ally.vel.y = 0;
  ally.selfVel.x = 0;
  ally.selfVel.y = 0;
  ally.knockbackVel.x = 0;
  ally.knockbackVel.y = 0;
  ally.reversedTimer = 0;
  ally.hairballSlowTimer = 0;
  ally.shadowSmokeSlowTimer = 0;
  ally.peeSoakTimer = 0;
  ally.laserDazeTimer = 0;
  ally.laserHookedBy = null;
  ally.bunnyGrabbedBy = null;

  for (const helper of ctx.players) {
    if (helper.id !== reviver.id && helper.reviveTargetId !== ally.id) continue;
    helper.reviveTargetId = null;
    helper.reviveGraceTimer = 0;
    helper.reviveSoundTimer = 0;
    helper.reviveParticleTimer = 0;
  }

  ctx.emit({ type: 'revive-complete', ally });
}

export function resolvePlayerRevive(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): boolean {
  if (!ctx.isTeamMode() || ctx.winnerId !== null) {
    if (p.reviveTargetId !== null) interruptRevive(ctx, p, false);
    return false;
  }

  const grounded =
    p.jumpPhase !== 'crouch' && p.jumpPhase !== 'airborne' && Math.abs(p.z - p.groundZ) <= 6;

  const wantsAction =
    Boolean(frame.jumpPressed) ||
    Boolean(frame.dashPressed) ||
    p.dashTimer > 0 ||
    frame.meleePressed ||
    frame.dartPressed ||
    p.meleePhase !== 'idle' ||
    p.springHoldTime > 0 ||
    p.kitchenItem?.state === 'windup';

  const moveVec = frame.directMoveVector ?? null;
  const hasMoveInput =
    Boolean(moveVec) ||
    frame.moveTaps > 0 ||
    (frame.gestureMoveSpeed !== undefined && frame.gestureMoveSpeed > 20) ||
    (frame.gestureSpeedRatio !== undefined && frame.gestureSpeedRatio > 0.12);

  if (p.reviveTargetId !== null) {
    const ally = ctx.players[p.reviveTargetId];
    // Taking any damage / hitstun interrupts the revive!
    if (p.hp <= 0 || p.hurtFlashTimer > 0.04 || p.hitstunTimer > 0) {
      interruptRevive(ctx, p, true);
      return false;
    }
    if (
      !grounded ||
      wantsAction ||
      !ally ||
      !isValidReviveTarget(ctx, p, ally, REVIVE_BREAK_RANGE)
    ) {
      interruptRevive(ctx, p, false);
      return false;
    }

    // Allow deliberate movement away from the teammate after the brief entry grace
    if (p.reviveGraceTimer <= 0 && hasMoveInput) {
      let pushingTowardAlly = false;
      if (moveVec && frame.moveTaps === 0) {
        const dx = ally.pos.x - p.pos.x;
        const dy = ally.pos.y - p.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 1) {
          const dot = (moveVec.x * dx + moveVec.y * dy) / d;
          pushingTowardAlly = dot > 0.35;
        } else {
          pushingTowardAlly = true;
        }
      }
      if (!pushingTowardAlly) {
        interruptRevive(ctx, p, false);
        return false;
      }
    }
  } else {
    if (
      p.hp <= 0 ||
      !grounded ||
      wantsAction ||
      p.reviveCooldownTimer > 0 ||
      p.hurtFlashTimer > 0.04 ||
      p.hitstunTimer > 0 ||
      (p.waterpark?.kayakId !== null && p.waterpark !== undefined)
    ) {
      return false;
    }

    const ally = findReviveTarget(ctx, p);
    if (!ally) return false;

    const dx = ally.pos.x - p.pos.x;
    const dy = ally.pos.y - p.pos.y;
    const d = Math.hypot(dx, dy);

    // Auto-trigger when stopped near the downed teammate, OR walking right up toward them (<= 62px)
    let shouldEngage = !hasMoveInput;
    if (!shouldEngage && moveVec && d <= 62) {
      const dot = d > 1 ? (moveVec.x * dx + moveVec.y * dy) / d : 1;
      shouldEngage = dot > 0.2;
    }
    if (!shouldEngage) return false;

    // Begin automatic teammate revival!
    p.reviveTargetId = ally.id;
    if (!leadReviverOf(ctx, ally)) ally.revivedById = p.id;
    ally.reviveProgress = Math.max(0, ally.reviveProgress);
    p.reviveGraceTimer = REVIVE_ENTRY_GRACE;
    p.revivePhase = 0;
    p.reviveSoundTimer = 0.24;
    p.reviveParticleTimer = 0.05;
    p.isEating = false;
    p.eatingTreatId = null;
    p.eatingFeeder = false;
    p.eatingCan = false;
    stopHealing(p);
    ctx.emit({ type: 'revive-start', allyPos: ally.pos, reviver: p });
  }

  const ally = p.reviveTargetId !== null ? ctx.players[p.reviveTargetId] : null;
  if (!ally) {
    interruptRevive(ctx, p, false);
    return false;
  }

  const dx = ally.pos.x - p.pos.x;
  const dy = ally.pos.y - p.pos.y;
  const distToAlly = Math.hypot(dx, dy);
  if (distToAlly > 1) {
    const targetAngle = Math.atan2(dy, dx);
    const diff = normalizeAngle(targetAngle - p.facingAngle);
    p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * 16));
  }
  settleToLick(ctx, p, ally, SLEEPER_LICK_DIST, dt);

  const lead = leadReviverOf(ctx, ally);
  if (!lead) ally.revivedById = p.id;
  const rate = lead && lead.id !== p.id ? REVIVE_HELPER_RATE : 1;
  ally.reviveProgress = Math.min(
    1,
    ally.reviveProgress + (dt / reviveDurationFor(ctx, ally)) * rate
  );
  p.revivePhase += dt * 2.7;

  let revSound = false;
  if (p.reviveSoundTimer <= 0) {
    p.reviveSoundTimer = 0.52 - ally.reviveProgress * 0.16;
    revSound = true;
  }
  let revParticle = false;
  if (p.reviveParticleTimer <= 0) {
    p.reviveParticleTimer = 0.14 - ally.reviveProgress * 0.05;
    revParticle = true;
  }
  if (revSound || revParticle) {
    ctx.emit({
      type: 'revive-tick',
      reviver: p,
      ally,
      progress: ally.reviveProgress,
      sound: revSound,
      particle: revParticle,
    });
  }

  if (ally.reviveProgress >= 1) {
    completeTeammateRevive(ctx, p, ally);
    return false;
  }

  return true;
}
