/**
 * Cat locomotion, jumping, vertical furniture support, playground tunnels & hammocks,
 * and cat-vs-cat collision / Roomba bumper resolution.
 */
import {
  circleIntersectsRect,
  clampToFootprint,
  evalTunnelPos,
  evalTunnelTangent,
  evalTunnelZ,
  getJumpableSurfaceAt,
  getMaxJumpStep,
  onFootprint,
  resolveCircleRectCollision,
} from './arena';
import { BREED_STATS } from './breedStats';
import {
  BOWLING_COLLISION_DAMAGE,
  BOWLING_COLLISION_KNOCKBACK,
  BOWLING_MIN_SPEED,
  DRY_FRICTION_SPEED,
  IMMEDIATE_IMPULSE_FRAC,
  IMPULSE_SMOOTH_TAU,
  JUMP_CROUCH_DURATION,
  JUMP_LAND_DURATION,
  JUMP_LAND_STICK_TIME,
  JUMP_LEDGE_SNAP_MARGIN,
  JUMP_OVER_CAT_CLEARANCE,
  JUMP_SUPPORT_EDGE_PAD,
  KNOCKBACK_LOCK_DRAG,
  MAX_ENERGY,
  MELEE_ACTIVE_DURATION,
  MELEE_HIT_RECOVERY_DURATION,
  MELEE_INTERACT_WHIFF_RECOVERY_DURATION,
  MELEE_WHIFF_RECOVERY_DURATION,
  NEUTRAL_FRAME,
  REF_BRAKE_TAP_FREQ,
  TAP_WINDOW_SEC,
  WELL_FED_SPEED,
  normalizeAngle,
  reverseControls,
  throwCharge,
} from './constants';
import type { CoreContext } from './context';
import { abandonedReviveProgress, isWellFed } from './foodAndSupport';
import { BATH, bathTileSlipperiness, slideOnTile, slippery, waterCharge } from './maps/bathroom';
import {
  CARRY_SPEED,
  PAN_CARRY_SPEED,
  PILLOW_CARRY_SPEED,
  canMeleeItem,
  heldDish,
  placeAndOpenCatCan,
} from './maps/kitchenItems';
import { SNOW_BACKYARD, isCatOnSnow } from './maps/snowBackyard';
import {
  TREEHOUSE,
  bridgeAssistMove,
  canopyEdgeAssistMove,
  getSeesawSupportZ,
} from './maps/treehouse';
import {
  HAIRBALL_STORM,
  LASER_POINTER,
  ROOMBA_RIDE,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  SHADOW_CLONES,
  isPlantedNow,
} from './skills';
import { WATERPARK, getDockForPos } from '../maps/waterpark';
import type { PlayerControlFrame, PlayerState, Vec2 } from './types';

function computeTapFrequency(timestamps: number[], now: number): number {
  while (timestamps.length > 0 && now - timestamps[0] > TAP_WINDOW_SEC) {
    timestamps.shift();
  }
  if (timestamps.length === 0) return 0;

  const lastTap = timestamps[timestamps.length - 1];
  const sinceLast = now - lastTap;

  if (timestamps.length === 1) {
    if (sinceLast > 0.3) return 0;
    return 2.2 * (1 - sinceLast / 0.3);
  }

  const recent = timestamps.slice(-4);
  const intervalsCount = recent.length - 1;
  const rawSpan = recent[recent.length - 1] - recent[0];
  const avgInterval = Math.max(0.065, rawSpan / intervalsCount);

  const grace = Math.min(0.48, Math.max(0.18, avgInterval * 1.2));
  if (sinceLast > grace) {
    const fade = Math.max(0, 1 - (sinceLast - grace) / 0.15);
    return (1 / avgInterval) * fade;
  }

  const effectiveSpan = Math.max(now - recent[0], intervalsCount * 0.065);
  return intervalsCount / effectiveSpan;
}

/**
 * Adds self-propelled movement velocity along facing direction without allowing
 * normal movement to exceed `maxSpeedCap` (while preserving higher knockback speeds).
 */
function applyMoveDeltaVel(
  p: PlayerState,
  dvx: number,
  dvy: number,
  maxSpeedCap: number
): void {
  const preSpeed = Math.hypot(p.vel.x, p.vel.y);
  const capSpeed = Math.max(preSpeed, maxSpeedCap);
  p.vel.x += dvx;
  p.vel.y += dvy;
  const postSpeed = Math.hypot(p.vel.x, p.vel.y);
  if (postSpeed > capSpeed && postSpeed > 1e-5) {
    const scale = capSpeed / postSpeed;
    p.vel.x *= scale;
    p.vel.y *= scale;
  }
}

export function updatePlayer(
  ctx: CoreContext,
  p: PlayerState,
  rawFrame: PlayerControlFrame,
  dt: number
): void {
  // Eliminated cats stay downed mid-round in multi-player brawls without moving or attacking
  if (p.hp <= 0) {
    p.springHoldTime = 0;
    p.springAim = null;
    ctx.clearAimState(p);
    p.skillChargeTimer = 0;
    p.skillPending = false;
    p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
  if (p.bowlingTimer > 0) {
    p.bowlingTimer = Math.max(0, p.bowlingTimer - dt);
    if (p.bowlingTimer <= 0) {
      p.bowlingAttackerId = null;
      p.bowlingHitIds = [];
    }
  }
    p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
    p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
    p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
    if (p.reviveTargetId !== null) {
      ctx.interruptRevive(p, false);
    }
    if (p.revivedById !== null) {
      const reviver = ctx.players[p.revivedById];
      if (!reviver || reviver.hp <= 0 || reviver.reviveTargetId !== p.id || ctx.winnerId !== null) {
        p.revivedById = null;
        p.reviveProgress = abandonedReviveProgress(ctx, p.reviveProgress, dt);
      }
    } else if (p.reviveProgress > 0) {
      p.reviveProgress = abandonedReviveProgress(ctx, p.reviveProgress, dt);
    }
    if (ctx.arena.waterpark && p.waterpark?.fellInWater) {
      ctx.waterPark.advanceKoFall(p, dt);
      return;
    }
    p.vel.x *= Math.exp(-10 * dt);
    p.vel.y *= Math.exp(-10 * dt);
    if (p.z > p.groundZ) {
      p.vz -= 1200 * dt;
      p.z = Math.max(p.groundZ, p.z + p.vz * dt);
      if (p.z <= p.groundZ) p.vz = 0;
    }
    return;
  }

  // Water Park: seated kayak controls, seat switching/swapping, and dock boarding
  if (ctx.arena.waterpark && p.waterpark) {
    const wpRes = ctx.waterPark.handlePlayerControl(p, rawFrame, dt);
    if (wpRes === 'handled') return;
    rawFrame = wpRes;
  }

  // Hissteria: every direction the player asks for is flipped (up <-> down, left <-> right)
  p.reversedTimer = Math.max(0, p.reversedTimer - dt);
  // Laser Pointer: a hooked cat's paws belong to the red dot (mashing buttons fights it)
  const chaseFrame = ctx.updateLaserVictim(p, rawFrame, dt);
  p.bunnyKickHitAge = Math.min(99, p.bunnyKickHitAge + dt);
  if (p.bunnyGrabbedBy !== null) {
    const grappler = ctx.players[p.bunnyGrabbedBy];
    const stillPinned =
      !!grappler &&
      grappler.hp > 0 &&
      grappler.skillActive === 'bunny-kick' &&
      (grappler.bunnyKickPhase === 'kick' || grappler.bunnyKickPhase === 'launch') &&
      grappler.bunnyKickTarget === p.id;
    if (!stillPinned || p.hp <= 0) p.bunnyGrabbedBy = null;
  }
  const grabbed = p.bunnyGrabbedBy !== null;
  const stunned = p.stunTimer > 0 && p.hp > 0;
  if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
  if (stunned) {
    p.dashTimer = 0;
    p.skillChargeTimer = 0;
    p.skillPending = false;
    if (p.meleePhase === 'windup') {
      p.meleePhase = 'idle';
      p.meleePhaseTimer = 0;
    }
  }
  let frame =
    grabbed || stunned
      ? NEUTRAL_FRAME
      : chaseFrame
        ? chaseFrame
        : p.reversedTimer > 0 && p.hp > 0
          ? reverseControls(rawFrame)
          : rawFrame;
  p.skillCastAge = Math.min(99, p.skillCastAge + dt);

  // Cooldowns & timers
  p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
  p.jumpCooldownTimer = Math.max(0, p.jumpCooldownTimer - dt);
  p.meleeCooldownTimer = Math.max(0, p.meleeCooldownTimer - dt);
  p.hitstunTimer = Math.max(0, p.hitstunTimer - dt);
  p.knockbackLockTimer = Math.max(0, p.knockbackLockTimer - dt);
  p.pillowKnockbackTimer = Math.max(0, p.pillowKnockbackTimer - dt);
  if (p.pillowKnockbackTimer <= 0) p.pillowKnockbackAttackerId = null;
  p.pillowWallSplatCooldown = Math.max(0, p.pillowWallSplatCooldown - dt);
  p.dartCooldownTimer = Math.max(0, p.dartCooldownTimer - dt);
  p.emptySpringFlashTimer = Math.max(0, p.emptySpringFlashTimer - dt);
  p.emptySpringNoticeCooldown = Math.max(0, p.emptySpringNoticeCooldown - dt);
  p.tunnelCooldown = Math.max(0, p.tunnelCooldown - dt);
  p.tunnelBoostTimer = Math.max(0, p.tunnelBoostTimer - dt);
  p.trampolineCooldown = Math.max(0, p.trampolineCooldown - dt);

  // Active plush cat-tunnel transit: zip smoothly along the curve, hidden from projectiles
  if (p.tunnelState) {
    advancePlayerTunnel(ctx, p, dt);
    return;
  }
  // Active Giant Seesaw lever swing (~0.17s): plank carries the slammer down & flings riders up smoothly
  if (p.treehouse?.onSeesawSwing) {
    return;
  }
  // Slow vine-ladder climb up to the canopy (Dash lets go)
  if (p.treehouse?.climb) {
    ctx.advanceLadderClimb(p, frame, dt);
    return;
  }
  // Treehouse canopy: keep walking along sky bridges and slide along deck edges unless the stick
  // clearly points off the side (then the cat hops down on purpose)
  if (
    ctx.arena.treehouse &&
    !p.isAi &&
    frame.directMoveVector &&
    p.jumpPhase !== 'airborne' &&
    Math.abs(p.z - p.groundZ) <= 2
  ) {
    const onBridge = bridgeAssistMove(ctx.arena, p.pos, p.z, frame.directMoveVector);
    const assisted = canopyEdgeAssistMove(
      ctx.arena,
      p.pos,
      p.z,
      onBridge ?? null,
      JUMP_SUPPORT_EDGE_PAD
    );
    if (assisted !== frame.directMoveVector) frame = { ...frame, directMoveVector: assisted };
  }

  // Single-stick locomotion rule: while moving via directMoveVector, facing/aim must match
  // movement direction (just like keyboard & gamepad players). Only when stationary
  // (directMoveVector is null/zero) can aimVector turn the cat independently.
  if (frame.directMoveVector) {
    const moveLen = Math.hypot(frame.directMoveVector.x, frame.directMoveVector.y);
    if (moveLen > 1e-4) {
      const unitMove: Vec2 = {
        x: frame.directMoveVector.x / moveLen,
        y: frame.directMoveVector.y / moveLen,
      };
      if (
        !frame.aimVector ||
        Math.abs(frame.aimVector.x - unitMove.x) > 1e-4 ||
        Math.abs(frame.aimVector.y - unitMove.y) > 1e-4
      ) {
        frame = { ...frame, aimVector: unitMove };
      }
    }
  }

  // Advance melee strike lifecycle (windup -> active -> recover -> idle)
  if (p.meleePhase === 'windup') {
    p.meleePhaseTimer -= dt;
    if (p.meleePhaseTimer <= 0) {
      p.meleePhase = 'active';
      p.meleePhaseTimer = Math.max(0.001, MELEE_ACTIVE_DURATION + p.meleePhaseTimer);
    }
  } else if (p.meleePhase === 'active') {
    p.meleePhaseTimer -= dt;
    if (p.meleePhaseTimer <= 0) {
      const combatWhiff = !p.meleeHitDealt && ctx.shouldUseFullWhiffRecovery(p);
      const recDur = p.meleeHitDealt
        ? MELEE_HIT_RECOVERY_DURATION
        : combatWhiff
          ? MELEE_WHIFF_RECOVERY_DURATION
          : MELEE_INTERACT_WHIFF_RECOVERY_DURATION;
      p.meleePhase = 'recover';
      p.meleePhaseTimer = recDur;
      p.meleeCooldownTimer = Math.max(p.meleeCooldownTimer, recDur);
      p.dashTimer = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
      // Soaked cats whiffing a combat swipe on slippery bathroom tiles skid forward off-balance!
      if (combatWhiff && p.bath && p.bath.wet >= 2 && slippery(ctx.arena, p)) {
        const slipFactor = bathTileSlipperiness(ctx.simTime);
        const slipSpeed = (BATH.wetWhiffSlide[p.bath.wet] ?? 0) * slipFactor;
        if (slipSpeed > 0) {
          const sx = Math.cos(p.facingAngle) * slipSpeed;
          const sy = Math.sin(p.facingAngle) * slipSpeed;
          p.vel.x += sx;
          p.vel.y += sy;
          p.knockbackVel.x += sx;
          p.knockbackVel.y += sy;
          p.knockbackLockTimer = Math.max(p.knockbackLockTimer, 0.22);
        }
      }
    }
  } else if (p.meleePhase === 'recover') {
    p.meleePhaseTimer -= dt;
    if (p.meleePhaseTimer <= 0) {
      p.meleePhase = 'idle';
      p.meleePhaseTimer = 0;
    }
  }
  p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
  if (p.bowlingTimer > 0) {
    p.bowlingTimer = Math.max(0, p.bowlingTimer - dt);
    if (p.bowlingTimer <= 0) {
      p.bowlingAttackerId = null;
      p.bowlingHitIds = [];
    }
  }
  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.shieldBlockTimer = Math.max(0, p.shieldBlockTimer - dt);
  p.zoomiesTimer = Math.max(0, p.zoomiesTimer - dt);
  if (p.zoomiesTimer <= 0) p.zoomiesBonusPct = 0;
  p.shieldTimer = Math.max(0, p.shieldTimer - dt);
  ctx.tickHealPackExpiry(p, dt);
  p.megaShotSpendTimer = Math.max(0, p.megaShotSpendTimer - dt);
  p.gestureBrakeAudioCooldown = Math.max(0, p.gestureBrakeAudioCooldown - dt);
  p.gestureStepDustTimer = Math.max(0, p.gestureStepDustTimer - dt);
  p.directStepAudioTimer = Math.max(0, p.directStepAudioTimer - dt);
  p.eatHoldGraceTimer = Math.max(0, p.eatHoldGraceTimer - dt);
  p.eatLickSoundTimer = Math.max(0, p.eatLickSoundTimer - dt);
  p.eatLickParticleTimer = Math.max(0, p.eatLickParticleTimer - dt);
  p.fullNoticeCooldown = Math.max(0, p.fullNoticeCooldown - dt);
  p.emptyNoticeCooldown = Math.max(0, p.emptyNoticeCooldown - dt);
  p.healSoundTimer = Math.max(0, p.healSoundTimer - dt);
  p.healParticleTimer = Math.max(0, p.healParticleTimer - dt);
  p.healNoticeCooldown = Math.max(0, p.healNoticeCooldown - dt);
  p.reviveGraceTimer = Math.max(0, p.reviveGraceTimer - dt);
  p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
  p.reviveSoundTimer = Math.max(0, p.reviveSoundTimer - dt);
  p.reviveParticleTimer = Math.max(0, p.reviveParticleTimer - dt);
  p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
  p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
  p.hairballImmuneTimer = Math.max(0, p.hairballImmuneTimer - dt);
  p.hairballSlowTimer = Math.max(0, p.hairballSlowTimer - dt);
  p.shadowSmokeSlowTimer = Math.max(0, p.shadowSmokeSlowTimer - dt);
  p.hairballHatTimer = Math.max(0, p.hairballHatTimer - dt);
  p.peeTimer = Math.min(99, p.peeTimer + dt);
  p.peeCooldown = Math.max(0, p.peeCooldown - dt);
  p.rangedLabel = rawFrame.rangedLabel;
  p.pawLabel = rawFrame.pawLabel;
  p.itemFollowThrough = Math.max(0, p.itemFollowThrough - dt);

  const inputFacing = frame.aimVector
    ? Math.atan2(frame.aimVector.y, frame.aimVector.x)
    : frame.angularVelocity !== undefined && Math.abs(frame.angularVelocity) > 1e-4
      ? normalizeAngle(p.facingAngle + frame.angularVelocity * dt)
      : p.facingAngle;

  // A fresh Paw press takes the closest item in front before swipe or food logic.
  if (
    frame.meleePressed &&
    !p.kitchenItem &&
    !chaseFrame &&
    !frame.jumpPressed &&
    !frame.dashPressed &&
    ctx.tryPickUpKitchenItem(p, !!frame.meleeHeld, inputFacing)
  ) {
    frame = { ...frame, meleePressed: false, meleeHeld: false, dartPressed: false, dartHeld: false };
    p.springHoldTime = 0;
    p.springAim = null;
    ctx.clearAimState(p);
  } else if (p.kitchenItem && p.kitchenItem.kind === 'can' && p.kitchenItem.state === 'held') {
    const can = p.kitchenItem;
    if (!rawFrame.meleeHeld) can.waitForRelease = false;
    const groundedCan =
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') && Math.abs(p.z - p.groundZ) <= 8;
    const wantsOpen = frame.meleePressed || (!can.waitForRelease && frame.meleeHeld);
    if (
      wantsOpen &&
      groundedCan &&
      !chaseFrame &&
      p.hitstunTimer <= 0 &&
      p.dashTimer <= 0 &&
      !p.skillActive &&
      !frame.jumpPressed &&
      !frame.dashPressed
    ) {
      placeAndOpenCatCan(ctx.arena, can, p);
      ctx.emit({ type: 'can-pop-open', pos: can.pos, z: can.z, player: p, manualOpen: true });
      frame = { ...frame, meleePressed: false };
    } else {
      frame = { ...frame, meleePressed: false, meleeHeld: false };
    }
  } else if (
    p.kitchenItem &&
    (!canMeleeItem(p.kitchenItem.kind) || p.kitchenItem.state === 'windup')
  ) {
    frame = { ...frame, meleePressed: false, meleeHeld: false };
  }
  p.pawHoldTimer = frame.meleeHeld ? p.pawHoldTimer + dt : 0;

  if (p.jumpPhase === 'land') {
    p.jumpLandTimer = Math.max(0, p.jumpLandTimer - dt);
    if (p.jumpLandTimer <= 0) {
      p.jumpPhase = 'grounded';
    }
  }

  // Cat skill: meter, hold-to-unleash, and the active skill itself (locks the cat in place)
  const skill = ctx.updateSkill(p, frame, dt);
  const casting = skill.casting;

  // Hold Paw = lick: eat a nearby treat / feeder bowl, otherwise groom-heal with a Healing Pack.
  const meleeRecovering = p.meleePhase === 'recover';
  const canEatFromObjectRecover =
    meleeRecovering &&
    p.meleeHitDealt &&
    p.meleeHitTargets.length === 0 &&
    Boolean(frame.meleeHeld);
  let isHealing = false;
  let isReviving = false;
  let eatingTarget: ReturnType<CoreContext['resolvePlayerEating']> = null;
  if (casting || grabbed || stunned || (meleeRecovering && !canEatFromObjectRecover)) {
    ctx.stopHealing(p);
    if (p.reviveTargetId !== null) ctx.interruptRevive(p, grabbed || stunned);
    p.isEating = false;
    p.eatingTreatId = null;
    p.eatingFeeder = false;
    p.eatingCan = false;
  } else if (canEatFromObjectRecover) {
    ctx.stopHealing(p);
    if (p.reviveTargetId !== null) ctx.interruptRevive(p, false);
    eatingTarget = ctx.resolvePlayerEating(p, frame, dt);
    if (eatingTarget) {
      p.meleePhase = 'idle';
      p.meleePhaseTimer = 0;
    }
  } else if (p.reviveTargetId !== null) {
    isReviving = ctx.resolvePlayerRevive(p, frame, dt);
    if (!isReviving) {
      eatingTarget = ctx.resolvePlayerEating(p, frame, dt);
      if (!eatingTarget) isHealing = ctx.resolvePlayerHealing(p, frame, dt);
    }
  } else if (p.isHealing) {
    isHealing = ctx.resolvePlayerHealing(p, frame, dt);
  } else {
    eatingTarget = ctx.resolvePlayerEating(p, frame, dt);
    if (!eatingTarget) isHealing = ctx.resolvePlayerHealing(p, frame, dt);
    if (!eatingTarget && !isHealing) isReviving = ctx.resolvePlayerRevive(p, frame, dt);
  }
  const locked =
    isHealing ||
    isReviving ||
    casting ||
    grabbed ||
    stunned ||
    p.meleePhase === 'recover' ||
    p.kitchenItem?.state === 'windup';
  // Linear Energy drain over time when alive and not actively eating
  if (!eatingTarget && ctx.config.energyDrainMinutes > 0) {
    const drainPerSec = MAX_ENERGY / (ctx.config.energyDrainMinutes * 60);
    p.energy = Math.max(0, p.energy - drainPerSec * dt);
  }

  // Combined Energy + Zoomies Fury move-speed multiplier (50% speed floor at 0 Energy, attack floor stays 40%)
  const ridingRoomba = p.skillActive === 'roomba-ride';
  const speedScale = ctx.getEffectiveSpeedScale(p);
  const slowScale =
    (p.kitchenItem
      ? p.kitchenItem.kind === 'pillow'
        ? PILLOW_CARRY_SPEED
        : p.kitchenItem.kind === 'pan'
          ? PAN_CARRY_SPEED
          : p.kitchenItem.kind === 'can'
            ? 0.8
            : CARRY_SPEED
      : 1) *
    (p.tunnelBoostTimer > 0 ? 1.36 : 1) *
    (isWellFed(p) ? WELL_FED_SPEED : 1) *
    (p.hairballSlowTimer > 0 ? HAIRBALL_STORM.slowFactor : 1) *
    (p.shadowSmokeSlowTimer > 0 ? SHADOW_CLONES.popBurstSlowFactor : 1) *
    (p.peeSoakTimer > 0 ? SCARE_PEE.soakSlow : 1) *
    (p.skillActive === 'scratcher-rampage' ? SCRATCHER_RAMPAGE.walkSpeedScale : 1) *
    (p.laserHookedBy !== null ? LASER_POINTER.chaseSpeedScale : 1) *
    (p.bath ? (BATH.wetSpeedScale[p.bath.wet] ?? 1) : 1) *
    (p.snowBackyard ? (SNOW_BACKYARD.tierSpeedScale[p.snowBackyard.frostLevel] ?? 1) : 1);
  const breedStats = ctx.getPlayerStats(p);
  const breedSpeedMult = BREED_STATS[p.breed].speedMult;
  const roombaMult = Math.max(0.5, ctx.config.roombaSpeedMult);
  const baseMoveSpeed = ridingRoomba
    ? breedStats.maxSpeed * roombaMult
    : breedStats.maxSpeed * speedScale * slowScale;
  const zoomiesScale = ctx.getZoomiesMultiplier(p);
  const effectiveDashSpeed = ridingRoomba
    ? ctx.config.dashSpeed * breedSpeedMult * roombaMult
    : ctx.config.dashSpeed * breedSpeedMult * zoomiesScale * slowScale;
  const effectiveTapImpulse = ridingRoomba
    ? ctx.config.tapImpulse * breedSpeedMult * roombaMult
    : ctx.config.tapImpulse * breedSpeedMult * speedScale;

  const emptySpringHold =
    !p.springs &&
    p.megaShotCharges <= 0 &&
    !p.kitchenItem &&
    Boolean(frame.dartPressed || frame.dartHeld) &&
    !locked &&
    !eatingTarget &&
    !chaseFrame &&
    p.skillActive !== 'scratcher-rampage' &&
    p.skillActive !== 'roomba-ride' &&
    !p.skillPending &&
    !frame.jumpPressed &&
    !frame.dashPressed &&
    !frame.meleePressed;

  if (p.jumpPhase === 'crouch' || p.jumpPhase === 'airborne' || locked || emptySpringHold) {
    p.currentTurnRate = 0;
  } else if (eatingTarget) {
    const targetAngle = Math.atan2(
      eatingTarget.targetPos.y - p.pos.y,
      eatingTarget.targetPos.x - p.pos.x
    );
    const diff = normalizeAngle(targetAngle - p.facingAngle);
    p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * 16));
    p.currentTurnRate = 0;
  } else if (frame.aimVector) {
    p.facingAngle = inputFacing;
    p.currentTurnRate = 0;
  } else if (frame.angularVelocity !== undefined && Math.abs(frame.angularVelocity) > 1e-4) {
    p.facingAngle = inputFacing;
    p.currentTurnRate = frame.angularVelocity;
  } else {
    p.currentTurnRate = 0;
  }

  // Trigger Jump: REAL CAT SEQUENCE
  const jumpAimDir = frame.directMoveVector ?? {
    x: Math.cos(p.facingAngle),
    y: Math.sin(p.facingAngle),
  };
  if (
    ctx.arena.treehouse &&
    skill.jump &&
    !casting &&
    !p.skillActive &&
    p.kitchenItem?.state !== 'windup' &&
    p.bunnyGrabbedBy === null &&
    p.jumpCooldownTimer <= 0 &&
    (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') &&
    p.z <= 6 &&
    ctx.tryStartLadderClimb(p, jumpAimDir)
  ) {
    return;
  }
  const jumpTarget =
    !casting &&
    !meleeRecovering &&
    p.kitchenItem?.state !== 'windup' &&
    p.skillActive !== 'roomba-ride' &&
    skill.jump &&
    p.jumpCooldownTimer <= 0 &&
    (p.jumpPhase === 'grounded' || p.jumpPhase === 'land')
      ? computeCatJumpTarget(ctx, p, jumpAimDir.x, jumpAimDir.y)
      : null;

  if (
    !jumpTarget &&
    !p.isAi &&
    !casting &&
    skill.jump &&
    p.jumpCooldownTimer <= 0 &&
    (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') &&
    p.emptyNoticeCooldown <= 0
  ) {
    const ang = Math.atan2(jumpAimDir.y, jumpAimDir.x);
    const maxStep = getMaxJumpStep(ctx.arena);
    let tooHighObs: (typeof ctx.arena.obstacles)[number] | undefined;
    for (let d = 24; d <= 104 && !tooHighObs; d += 16) {
      const probe = { x: p.pos.x + Math.cos(ang) * d, y: p.pos.y + Math.sin(ang) * d };
      tooHighObs = ctx.arena.obstacles.find(
        (obs) =>
          obs.jumpable &&
          obs.surfaceHeight !== undefined &&
          (obs.trampolineOnly || obs.surfaceHeight - p.z > maxStep) &&
          onFootprint(probe, obs, 6)
      );
    }
    if (tooHighObs) {
      p.emptyNoticeCooldown = 0.85;
      ctx.emit({
        type: 'jump-blocked-high',
        player: p,
        reason: tooHighObs.trampolineOnly
          ? ctx.arena.treehouse
            ? 'seesaw'
            : 'trampoline'
          : 'step',
      });
    }
  }

  const inSeesawCatapult = p.jumpPhase === 'airborne' && (p.treehouse?.catapultTimer ?? 0) > 0;
  const inPillowLaunch = p.pillowKnockbackTimer > 0 && p.knockbackLockTimer > 0;
  const dash =
    !jumpTarget &&
    !locked &&
    !eatingTarget &&
    !inSeesawCatapult &&
    !inPillowLaunch &&
    ctx.config.dashEnabled &&
    frame.dashPressed &&
    p.dashCooldownTimer <= 0 &&
    p.dashTimer <= 0 &&
    p.meleePhase === 'idle' &&
    ctx.canAffordDash(p);
  const rangedBlocked =
    locked ||
    !!eatingTarget ||
    !!chaseFrame ||
    p.skillActive === 'scratcher-rampage' ||
    p.skillPending ||
    dash ||
    !!frame.jumpPressed ||
    skill.jump ||
    frame.meleePressed;
  const pan = p.kitchenItem?.kind === 'pan';
  const charged = waterCharge(p) === 1;
  const heldThrowCharge = throwCharge(p);
  const spring = ctx.springInput(p, frame, dt, rangedBlocked || pan);

  // Manual snowball packing in Snowy Backyard
  if (p.snowBackyard) {
    const sb = p.snowBackyard;
    if (spring === 'pack' && p.hitstunTimer <= 0 && p.springs < SNOW_BACKYARD.snowballMax) {
      const justStarted = !sb.packing;
      sb.packing = true;
      sb.packPhase += dt * 11.5;
      sb.packProgress += dt / SNOW_BACKYARD.packInterval;
      if (justStarted) {
        sb.packSoundTimer = 0.04;
        sb.packParticleTimer = 0.04;
      }
      sb.packSoundTimer -= dt;
      let packSound = false;
      if (sb.packSoundTimer <= 0) {
        sb.packSoundTimer = 0.27;
        packSound = true;
      }
      sb.packParticleTimer -= dt;
      let packParticle = false;
      if (sb.packParticleTimer <= 0) {
        sb.packParticleTimer = 0.13;
        packParticle = true;
      }
      if (packSound || packParticle) {
        ctx.emit({
          type: 'snowball-pack-tick',
          player: p,
          sound: packSound,
          particle: packParticle,
        });
      }
      if (sb.packProgress >= 1 - 1e-6) {
        sb.packProgress = Math.max(0, sb.packProgress - 1);
        p.springs = Math.min(SNOW_BACKYARD.snowballMax, p.springs + 1);
        p.emptySpringFlashTimer = 0;
        const maxed = p.springs >= SNOW_BACKYARD.snowballMax;
        if (maxed) {
          sb.packing = false;
          sb.packProgress = 0;
          p.springHoldTime = 0;
        }
        ctx.emit({
          type: 'snowball-pack-complete',
          player: p,
          maxed,
          maxCount: SNOW_BACKYARD.snowballMax,
        });
      }
    } else {
      sb.packing = false;
      sb.packProgress = 0;
      sb.packSoundTimer = 0;
      sb.packParticleTimer = 0;
    }
  }

  if (p.bath && (rangedBlocked || p.kitchenItem || frame.dartPressed || p.springHoldTime > 0)) {
    p.bath.queuedTap = null;
  }
  if (pan && frame.dartPressed && !rangedBlocked) ctx.startKitchenToss(p, false);

  if (dash) {
    p.dashTimer = ctx.config.dashDuration;
    p.dashCooldownTimer = ctx.config.dashCooldown;
    if (ctx.config.dashEnergyCost > 0) {
      const spent = Math.min(p.energy, ctx.config.dashEnergyCost);
      p.energy -= spent;
      ctx.addSkillMeter(p, spent * ctx.config.dashSkillGainPerEnergy);
    }
    p.dashDir = {
      x: Math.cos(p.facingAngle),
      y: Math.sin(p.facingAngle),
    };
    ctx.emit({ type: 'dash', player: p });
  }

  if (jumpTarget) {
    p.jumpPhase = 'crouch';
    p.jumpCrouchTimer = JUMP_CROUCH_DURATION;
    p.jumpLandTimer = 0;
    p.dashTimer = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;

    const target = jumpTarget;
    p.jumpTargetPos = target.pos;
    p.jumpTargetZ = target.z;
    p.jumpVaultHeight = target.vaultHeight;

    const tdx = target.pos.x - p.pos.x;
    const tdy = target.pos.y - p.pos.y;
    if (Math.hypot(tdx, tdy) > 4) {
      p.facingAngle = Math.atan2(tdy, tdx);
    }
  }

  if (p.jumpPhase === 'crouch') {
    p.jumpCrouchTimer -= dt;
    if (p.jumpCrouchTimer <= 0) {
      p.jumpCrouchTimer = 0;
      p.jumpPhase = 'airborne';
      p.jumpCooldownTimer = ctx.config.jumpCooldown;

      const gBase = Math.max(1000, ctx.config.jumpGravity);
      const z0 = p.z;
      const z1 = p.jumpTargetZ;
      const dist = Math.hypot(p.jumpTargetPos.x - p.pos.x, p.jumpTargetPos.y - p.pos.y);

      const elevatedToElevated = z0 > 2 && z1 > 2 && dist > 36;
      const baseHopH = Math.max(18, Math.min(30, 14 + dist * 0.14));
      let zPeak: number;
      if (elevatedToElevated) {
        const gapArcLift = Math.max(24, Math.min(46, 14 + dist * 0.16));
        zPeak = Math.max(z0, z1) + gapArcLift;
      } else if (z1 > z0 + 2) {
        const rimClearance = Math.max(14, Math.min(30, 10 + dist * 0.1));
        zPeak = z1 + rimClearance;
      } else if (z1 < z0 - 2) {
        const hopClearance = Math.max(12, Math.min(26, 8 + dist * 0.1));
        zPeak = z0 + hopClearance;
      } else {
        zPeak = z0 + (dist > 16 ? baseHopH : Math.min(18, baseHopH));
      }
      if (p.jumpVaultHeight > 0) {
        const vaultMargin = 14 + Math.max(0, (dist - 100) * 0.22);
        zPeak = Math.max(zPeak, p.jumpVaultHeight + vaultMargin);
      }

      const hUp = Math.max(4, zPeak - z0);
      const hDown = Math.max(4, zPeak - z1);
      const sumSqrt = Math.sqrt(2 * hUp) + Math.sqrt(2 * hDown);
      const naturalFlightT = sumSqrt / Math.sqrt(gBase);

      const maxHorizLeapSpeed = Math.max(340, baseMoveSpeed * 1.45);
      const minHorizFlightT = dist > 1 ? dist / maxHorizLeapSpeed : 0;
      const minBaseFlightT = dist > 36 ? 0.28 : 0.22;
      const flightT = Math.max(minBaseFlightT, naturalFlightT, minHorizFlightT);

      const gEff = (sumSqrt / flightT) * (sumSqrt / flightT);
      const tUp = Math.sqrt((2 * hUp) / gEff);

      p.vz = gEff * tUp;
      p.jumpAirGravity = gEff;
      p.jumpAirDuration = flightT;
      p.jumpAirElapsed = 0;
      p.jumpAirVel = {
        x: (p.jumpTargetPos.x - p.pos.x) / flightT,
        y: (p.jumpTargetPos.y - p.pos.y) / flightT,
      };
      p.jumpLaunchBoost = { x: 0, y: 0 };

      ctx.emit({ type: 'jump', player: p, burst: true });
    }
  }

  for (let i = 0; i < frame.moveTaps; i++) {
    p.moveTapTimestamps.push(ctx.simTime);
  }
  if (ctx.config.brakeEnabled) {
    for (let i = 0; i < frame.brakeTaps; i++) {
      p.brakeTapTimestamps.push(ctx.simTime);
    }
  } else if (p.brakeTapTimestamps.length > 0) {
    p.brakeTapTimestamps.length = 0;
  }

  const tapMoveFreq = computeTapFrequency(p.moveTapTimestamps, ctx.simTime);
  p.currentBrakeFreq = ctx.config.brakeEnabled
    ? computeTapFrequency(p.brakeTapTimestamps, ctx.simTime)
    : 0;

  const slipFactor = slippery(ctx.arena, p) ? bathTileSlipperiness(ctx.simTime) : 0;
  const slick = slipFactor > 0.001;
  const effectiveMaxSpeed = baseMoveSpeed * (1 + (BATH.tileSpeedScale - 1) * slipFactor);
  const gestureTargetSpeed =
    frame.gestureMoveSpeed !== undefined
      ? Math.min(Math.max(0, frame.gestureMoveSpeed) * speedScale, effectiveMaxSpeed)
      : frame.gestureSpeedRatio !== undefined
        ? Math.min(1, Math.max(0, frame.gestureSpeedRatio)) * effectiveMaxSpeed
        : 0;
  const gestureSpeedRatio =
    effectiveMaxSpeed > 0 ? Math.min(1, gestureTargetSpeed / effectiveMaxSpeed) : 0;

  if (
    frame.gestureStepFrequency !== undefined &&
    frame.gestureStepFrequency > 0 &&
    tapMoveFreq === 0
  ) {
    p.currentMoveFreq = frame.gestureStepFrequency;
  } else if (gestureSpeedRatio > 0 && tapMoveFreq === 0) {
    p.currentMoveFreq = gestureSpeedRatio * REF_BRAKE_TAP_FREQ;
  } else {
    p.currentMoveFreq = tapMoveFreq;
  }

  if (frame.gestureBrakeRatio !== undefined && frame.gestureBrakeRatio > 0.18) {
    p.currentBrakeFreq = Math.max(p.currentBrakeFreq, frame.gestureBrakeRatio * REF_BRAKE_TAP_FREQ);
  }

  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);

  if (p.bath) p.bath.sliding = false;
  const friction = Math.max(0.05, ctx.config.friction);

  const throwingDish =
    !pan &&
    (p.kitchenItem?.state === 'windup' ||
      (heldDish(p) && (p.springHoldTime > 0 || spring === 'tap')));
  if (emptySpringHold && frame.directMoveVector) {
    ctx.armThrowMoveLock(p, Math.atan2(frame.directMoveVector.y, frame.directMoveVector.x));
  }
  const throwLocked = !emptySpringHold && ctx.throwMoveLocked(p, frame, dt);
  const groundMotionLocked =
    p.jumpPhase !== 'airborne' && (meleeRecovering || p.knockbackLockTimer > 0 || stunned);
  if (casting || grabbed) {
    const finishLeap =
      !grabbed && p.skillActive === 'scratcher-rampage' && p.jumpPhase === 'airborne';
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.dashTimer = 0;
    p.vel.x = finishLeap ? p.jumpAirVel.x : 0;
    p.vel.y = finishLeap ? p.jumpAirVel.y : 0;
  } else if (
    isHealing ||
    isReviving ||
    throwingDish ||
    throwLocked ||
    emptySpringHold ||
    groundMotionLocked ||
    spring === 'aim' ||
    spring === 'throw' ||
    spring === 'pack'
  ) {
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;

    const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
    if (kbSpeed > 0) {
      const dryKbDrag =
        p.knockbackLockTimer > 0 ? KNOCKBACK_LOCK_DRAG : Math.max(4.5, friction * 2.4);
      const kbDrag = dryKbDrag + (BATH.knockDrag - dryKbDrag) * slipFactor;
      const nextKb = Math.max(
        0,
        (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
      );
      const kbScale = nextKb / kbSpeed;
      p.knockbackVel.x *= kbScale;
      p.knockbackVel.y *= kbScale;
    }
    p.vel.x = p.knockbackVel.x;
    p.vel.y = p.knockbackVel.y;
  } else if (eatingTarget) {
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;

    const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
    if (kbSpeed > 0) {
      const dryKbDrag = Math.max(4.5, friction * 2.4);
      const kbDrag = dryKbDrag + (BATH.knockDrag - dryKbDrag) * slipFactor;
      const nextKb = Math.max(
        0,
        (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
      );
      const kbScale = nextKb / kbSpeed;
      p.knockbackVel.x *= kbScale;
      p.knockbackVel.y *= kbScale;
    }

    const dx = eatingTarget.targetPos.x - p.pos.x;
    const dy = eatingTarget.targetPos.y - p.pos.y;
    const dist = Math.hypot(dx, dy);
    const idealDist = eatingTarget.idealDist;
    if (dist > 1) {
      const err = dist - idealDist;
      const pullSpeed = Math.max(-110, Math.min(130, err * 5.2));
      p.selfVel.x = (dx / dist) * pullSpeed;
      p.selfVel.y = (dy / dist) * pullSpeed;
    } else {
      p.selfVel.x = 0;
      p.selfVel.y = 0;
    }
    p.vel.x = p.selfVel.x + p.knockbackVel.x;
    p.vel.y = p.selfVel.y + p.knockbackVel.y;
  } else if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.vel.x = p.dashDir.x * effectiveDashSpeed;
    p.vel.y = p.dashDir.y * effectiveDashSpeed;
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;

    ctx.emit({ type: 'dash-trail', player: p });

    if (p.dashTimer <= 0) {
      const dryMom = Math.max(0, Math.min(0.98, ctx.config.controlMomentum));
      const momentum = dryMom + (BATH.dashMomentum - dryMom) * slipFactor;
      if (frame.directMoveVector !== undefined) {
        if (momentum <= 0.001) {
          p.selfVel.x = 0;
          p.selfVel.y = 0;
        } else {
          const exitSpeed = Math.min(baseMoveSpeed * 0.75, effectiveDashSpeed * 0.45) * momentum;
          p.selfVel.x = p.dashDir.x * exitSpeed;
          p.selfVel.y = p.dashDir.y * exitSpeed;
        }
      } else {
        const exitSpeed = Math.min(baseMoveSpeed * 0.75, effectiveDashSpeed * 0.45);
        p.vel.x = p.dashDir.x * exitSpeed;
        p.vel.y = p.dashDir.y * exitSpeed;
      }
    }
  } else if (frame.directMoveVector !== undefined) {
    // Direct Directional Movement (Keyboard, Controller & Tournament Bots)
    p.impulsePool.x = 0;
    p.impulsePool.y = 0;

    const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
    if (kbSpeed > 0) {
      const dryKbDrag = Math.max(4.5, friction * 2.4);
      const kbDrag = dryKbDrag + (BATH.knockDrag - dryKbDrag) * slipFactor;
      const nextKb = Math.max(
        0,
        (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
      );
      const kbScale = nextKb / kbSpeed;
      p.knockbackVel.x *= kbScale;
      p.knockbackVel.y *= kbScale;
    }

    const dir = frame.directMoveVector;
    const targetVx = dir ? dir.x * effectiveMaxSpeed : 0;
    const targetVy = dir ? dir.y * effectiveMaxSpeed : 0;
    const momentum = Math.max(0, Math.min(0.98, ctx.config.controlMomentum));

    if (p.jumpPhase === 'crouch') {
      p.selfVel.x = 0;
      p.selfVel.y = 0;
    } else if (p.jumpPhase === 'airborne') {
      p.selfVel.x = p.jumpAirVel.x;
      p.selfVel.y = p.jumpAirVel.y;
    } else if (
      p.jumpPhase === 'land' &&
      p.jumpLandTimer > JUMP_LAND_DURATION - JUMP_LAND_STICK_TIME
    ) {
      p.selfVel.x = 0;
      p.selfVel.y = 0;
    } else if (slick) {
      slideOnTile(p.selfVel, dir, effectiveMaxSpeed, dt, slipFactor);
      const speed = Math.hypot(p.selfVel.x, p.selfVel.y);
      const forward = dir && p.selfVel.x * dir.x + p.selfVel.y * dir.y > speed * 0.92;
      p.bath!.sliding = slipFactor > 0.08 && !forward && speed > 50;
    } else if (momentum <= 0.001) {
      p.selfVel.x = targetVx;
      p.selfVel.y = targetVy;
    } else {
      const blendRate = friction / Math.max(0.05, momentum);
      const alpha = 1 - Math.exp(-blendRate * dt);
      p.selfVel.x += (targetVx - p.selfVel.x) * alpha;
      p.selfVel.y += (targetVy - p.selfVel.y) * alpha;
      if (!dir && Math.hypot(p.selfVel.x, p.selfVel.y) < 1) {
        p.selfVel.x = 0;
        p.selfVel.y = 0;
      }
    }

    if (ctx.config.brakeEnabled) {
      let selfSpeed = Math.hypot(p.selfVel.x, p.selfVel.y);
      if (frame.brakeTaps > 0 && selfSpeed > 0) {
        const brakeFreqFactor = 0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
        const reduction = ctx.config.brakePower * brakeFreqFactor * frame.brakeTaps;
        const nextSpeed = Math.max(0, selfSpeed - reduction);
        const scale = nextSpeed / selfSpeed;
        p.selfVel.x *= scale;
        p.selfVel.y *= scale;
        selfSpeed = nextSpeed;

        ctx.emit({ type: 'brake', player: p, strong: true });
      } else if (p.currentBrakeFreq > 0.5 && selfSpeed > 0) {
        const extraDecel = ctx.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
        const nextSpeed = Math.max(0, selfSpeed - extraDecel);
        const scale = nextSpeed / selfSpeed;
        p.selfVel.x *= scale;
        p.selfVel.y *= scale;
      }
    }

    p.vel.x = p.selfVel.x + p.knockbackVel.x;
    p.vel.y = p.selfVel.y + p.knockbackVel.y;

    if (p.jumpPhase !== 'airborne' && dir && Math.hypot(p.selfVel.x, p.selfVel.y) > 40) {
      if (p.gestureStepDustTimer <= 0) {
        p.gestureStepDustTimer = 0.18;
        ctx.emit({ type: 'step-dust', player: p, groundedZ: true });
      }
      if (p.directStepAudioTimer <= 0) {
        p.directStepAudioTimer = 0.26;
        ctx.emit({ type: 'move-tap', player: p, freqRatio: 0.65 * speedScale, dust: false });
      }
    } else {
      p.directStepAudioTimer = Math.min(p.directStepAudioTimer, 0.06);
    }
  } else {
    // Impulse + Ground Friction Movement Physics (Gesture Control & Legacy Tap Bots)
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;

    if (p.jumpPhase === 'airborne' && p.jumpAirDuration > 0) {
      p.vel.x = p.jumpAirVel.x;
      p.vel.y = p.jumpAirVel.y;
    } else {
      let speed = Math.hypot(p.vel.x, p.vel.y);
      if (speed > 0) {
        const nextSpeed = Math.max(
          0,
          slick
            ? speed - effectiveMaxSpeed * BATH.tileFriction * dt
            : (speed + DRY_FRICTION_SPEED) * Math.exp(-friction * dt) - DRY_FRICTION_SPEED
        );
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        speed = nextSpeed;
      }
    }

    let speed = Math.hypot(p.vel.x, p.vel.y);
    let activelyPushing = false;

    if (frame.moveTaps > 0) {
      activelyPushing = true;
      const totalImpulse = effectiveTapImpulse * frame.moveTaps;
      const immediate = totalImpulse * IMMEDIATE_IMPULSE_FRAC;
      const buffered = totalImpulse * (1 - IMMEDIATE_IMPULSE_FRAC);

      applyMoveDeltaVel(p, fx * immediate, fy * immediate, effectiveMaxSpeed);
      p.impulsePool.x += fx * buffered;
      p.impulsePool.y += fy * buffered;

      const projectedSpeed = Math.hypot(
        p.vel.x + p.impulsePool.x * 0.65,
        p.vel.y + p.impulsePool.y * 0.65
      );
      const pitchRatio = Math.min(1, projectedSpeed / Math.max(1, effectiveMaxSpeed));
      ctx.emit({ type: 'move-tap', player: p, freqRatio: pitchRatio, dust: true });
    } else if (gestureTargetSpeed > 0.5) {
      activelyPushing = true;
      const walkDeltaV = slick
        ? effectiveMaxSpeed *
          (BATH.tileFriction + (BATH.tileThrust - BATH.tileFriction) * gestureSpeedRatio) *
          dt
        : (gestureTargetSpeed + DRY_FRICTION_SPEED) * (1 - Math.exp(-friction * dt));
      applyMoveDeltaVel(p, fx * walkDeltaV, fy * walkDeltaV, effectiveMaxSpeed);

      if (p.gestureStepDustTimer <= 0) {
        p.gestureStepDustTimer = Math.max(0.12, 0.34 - 0.2 * gestureSpeedRatio);
        ctx.emit({ type: 'step-dust', player: p, groundedZ: false });
      }
    }

    const poolMag = Math.hypot(p.impulsePool.x, p.impulsePool.y);
    if (poolMag > 0.05) {
      const release = 1 - Math.exp(-dt / IMPULSE_SMOOTH_TAU);
      const addX = p.impulsePool.x * release;
      const addY = p.impulsePool.y * release;
      p.impulsePool.x -= addX;
      p.impulsePool.y -= addY;
      applyMoveDeltaVel(p, addX, addY, effectiveMaxSpeed);
    } else {
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
    }

    speed = Math.hypot(p.vel.x, p.vel.y);
    if (activelyPushing && speed > effectiveMaxSpeed * 0.42) {
      const velAngle = Math.atan2(p.vel.y, p.vel.x);
      const diff = Math.abs(normalizeAngle(p.facingAngle - velAngle));
      if (diff > 0.55) {
        ctx.emit({ type: 'paw-skid', player: p });
      }
    }

    if (ctx.config.brakeEnabled && frame.brakeTaps > 0 && speed > 0) {
      const brakeFreqFactor = 0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
      const reduction = ctx.config.brakePower * brakeFreqFactor * frame.brakeTaps;
      const nextSpeed = Math.max(0, speed - reduction);
      const scale = nextSpeed / speed;
      p.vel.x *= scale;
      p.vel.y *= scale;
      p.impulsePool.x *= scale;
      p.impulsePool.y *= scale;
      speed = nextSpeed;

      ctx.emit({ type: 'brake', player: p, strong: true });
    }

    if (frame.gestureBrakeRatio !== undefined && frame.gestureBrakeRatio > 0.18 && speed > 0) {
      const squatDecel =
        ctx.config.brakePower * (2.2 + 5.8 * frame.gestureBrakeRatio) * frame.gestureBrakeRatio * dt;
      const nextSpeed = Math.max(0, speed - squatDecel);
      const scale = nextSpeed / speed;
      p.vel.x *= scale;
      p.vel.y *= scale;
      p.impulsePool.x *= scale;
      p.impulsePool.y *= scale;
      speed = nextSpeed;

      if (frame.gestureBrakeRatio > 0.35 && p.gestureBrakeAudioCooldown <= 0) {
        p.gestureBrakeAudioCooldown = 0.28;
        ctx.emit({ type: 'brake', player: p, strong: false });
      }
    } else if (ctx.config.brakeEnabled && p.currentBrakeFreq > 0.5 && speed > 0) {
      const extraDecel = ctx.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
      const nextSpeed = Math.max(0, speed - extraDecel);
      const scale = nextSpeed / speed;
      p.vel.x *= scale;
      p.vel.y *= scale;
      p.impulsePool.x *= scale;
      p.impulsePool.y *= scale;
    }
  }

  // Exact midpoint ballistic vertical integration so targeted jumps hit their exact landing spot
  if (p.jumpPhase === 'airborne') {
    const g = p.jumpAirGravity > 0 ? p.jumpAirGravity : Math.max(1000, ctx.config.jumpGravity);
    p.jumpAirElapsed += dt;
    p.z += p.vz * dt - 0.5 * g * dt * dt;
    p.vz -= g * dt;
  } else if (p.jumpPhase !== 'crouch') {
    p.jumpLaunchBoost.x = 0;
    p.jumpLaunchBoost.y = 0;
    p.jumpAirVel.x = 0;
    p.jumpAirVel.y = 0;
    p.jumpAirDuration = 0;
    p.jumpAirElapsed = 0;
    p.jumpAirGravity = 0;
    p.jumpVaultHeight = 0;
  }

  if (p.bath) {
    const move = frame.directMoveVector;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    p.bath.coasting =
      slick &&
      p.jumpPhase === 'grounded' &&
      p.dashTimer <= 0 &&
      (!move || Math.hypot(move.x, move.y) < 0.01) &&
      speed > 1;
    if (p.bath.coasting && speed > 50) p.bath.sliding = true;
  }

  // Integrate horizontal position
  p.pos.x += p.vel.x * dt;
  p.pos.y += p.vel.y * dt;

  if (p.zoomiesTimer > 0 && Math.hypot(p.vel.x, p.vel.y) > 85) {
    ctx.emit({ type: 'zoomies-trail', player: p, vel: p.vel, dt });
  }

  if (p.snowBackyard?.onSnow && p.jumpPhase === 'grounded' && Math.hypot(p.vel.x, p.vel.y) > 95) {
    ctx.emit({ type: 'snow-kick', player: p, vel: p.vel, dt });
  }

  // Trigger Melee Attack windup (disallowed during active Dash to prevent Dash-Melee slide-lunges)
  if (
    !locked &&
    !eatingTarget &&
    frame.meleePressed &&
    p.dashTimer <= 0 &&
    p.meleeCooldownTimer <= 0 &&
    p.meleePhase === 'idle' &&
    p.hitstunTimer <= 0 &&
    !ctx.shouldDeferMeleeForHealPack(p, frame)
  ) {
    ctx.startMeleeAttack(p);
  }

  // Held items own the ranged button, including when spring ammo is empty or cooling down.
  if (p.kitchenItem) {
    if (heldDish(p) && (spring === 'tap' || spring === 'throw')) {
      ctx.startKitchenToss(p, spring === 'throw', heldThrowCharge);
    }
    return;
  }

  if (p.megaShotCharges > 0 && p.springAim && !p.kitchenItem) {
    ctx.emit({ type: 'mega-aim-spark', player: p, dt });
  }

  const hasAmmo = p.springs > 0 || p.megaShotCharges > 0;
  if (
    p.bath &&
    spring === 'tap' &&
    hasAmmo &&
    p.dartCooldownTimer > 0 &&
    p.dartCooldownTimer <= BATH.tapBuffer
  ) {
    p.bath.queuedTap = p.facingAngle;
  }
  const queued = p.bath?.queuedTap;
  if (
    !locked &&
    !eatingTarget &&
    (spring === 'tap' || spring === 'throw' || queued != null) &&
    p.dartCooldownTimer <= (p.bath ? 1e-7 : 0)
  ) {
    if (hasAmmo) {
      if (p.bath) p.bath.queuedTap = null;
      ctx.performDartAttack(
        p,
        spring === 'throw',
        queued ?? p.facingAngle,
        charged && spring === 'throw',
        spring === 'throw' ? heldThrowCharge : 0
      );
      if (!p.bath || spring === 'throw') ctx.armThrowMoveLock(p, p.facingAngle);
    } else {
      p.emptySpringFlashTimer = p.bath ? BATH.emptyFlashTime : 0.42;
      if (p.emptySpringNoticeCooldown <= 0) {
        p.emptySpringNoticeCooldown = 0.75;
        ctx.emit({
          type: 'spring-empty',
          player: p,
          noticeKind: p.bath
            ? 'none'
            : p.snowBackyard
              ? isCatOnSnow(ctx.arena, p, ctx.simTime)
                ? 'pack-hint'
                : 'step-snow'
              : 'no-springs',
          rangedLabel: p.rangedLabel,
        });
      }
    }
  }
}

/**
 * Computes a realistic cat jump target landing spot (x, y, z) along the cat's aim direction.
 * Returns null on flat open ground (cats only jump to change level or vault tunnels).
 */
export function computeCatJumpTarget(
  ctx: CoreContext,
  p: PlayerState,
  dirX: number,
  dirY: number
): { pos: Vec2; z: number; vaultHeight: number } | null {
  const baseAng = Math.atan2(dirY, dirX);
  const maxReach = p.z > 2 ? 126 : 62;
  const step = 6;
  const isSolidBlocked = (pt: Vec2): boolean =>
    ctx.arena.obstacles.some((obs) => !obs.jumpable && circleIntersectsRect(pt, p.radius, obs));
  const isHardBlocked = (pt: Vec2, radius: number): boolean =>
    ctx.arena.obstacles.some(
      (obs) =>
        !obs.jumpable && obs.vaultHeight === undefined && circleIntersectsRect(pt, radius, obs)
    );
  const maxVaultBarrierAt = (pt: Vec2, radius: number): number => {
    let maxH = 0;
    for (const obs of ctx.arena.obstacles) {
      if (
        !obs.jumpable &&
        obs.vaultHeight !== undefined &&
        circleIntersectsRect(pt, radius, obs)
      ) {
        if (obs.vaultHeight > maxH) maxH = obs.vaultHeight;
      }
    }
    return maxH;
  };
  const maxVaultAlongSegment = (from: Vec2, to: Vec2, radius: number): number => {
    let maxH = 0;
    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const h = maxVaultBarrierAt(
        { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t },
        radius
      );
      if (h > maxH) maxH = h;
    }
    return maxH;
  };

  const currentObs =
    p.z > 2
      ? ctx.arena.obstacles.find(
          (obs) =>
            obs.jumpable &&
            obs.surfaceHeight !== undefined &&
            Math.abs(obs.surfaceHeight - p.z) <= 2 &&
            onFootprint(p.pos, obs, JUMP_SUPPORT_EDGE_PAD)
        )
      : undefined;

  const maxStep = getMaxJumpStep(ctx.arena);

  // 1. Scan along center ray and a forgiving cone for another jumpable furniture piece within reach
  for (const angOff of [0, -0.32, 0.32, -0.55, 0.55]) {
    const cx = Math.cos(baseAng + angOff);
    const cy = Math.sin(baseAng + angOff);
    let rayVaultH = 0;
    for (let d = 24; d <= maxReach; d += step) {
      const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
      if (isHardBlocked(probe, p.radius * 0.52)) {
        break;
      }
      const barrierH = maxVaultBarrierAt(probe, p.radius * 0.65);
      if (barrierH > rayVaultH) rayVaultH = barrierH;

      const hitObs = ctx.arena.obstacles.find(
        (obs) =>
          obs.jumpable &&
          !obs.trampolineOnly &&
          obs !== currentObs &&
          obs.surfaceHeight !== undefined &&
          obs.surfaceHeight - p.z <= maxStep &&
          onFootprint(probe, obs)
      );
      if (hitObs && hitObs.surfaceHeight !== undefined) {
        const inset = Math.min(28, hitObs.w * 0.35, hitObs.h * 0.35);
        const rawX = probe.x + cx * 34;
        const rawY = probe.y + cy * 34;
        const landing = clampToFootprint({ x: rawX, y: rawY }, hitObs, inset);
        const zeroVel: Vec2 = { x: 0, y: 0 };
        for (let iter = 0; iter < 2; iter++) {
          for (const obs of ctx.arena.obstacles) {
            if (!obs.jumpable) {
              resolveCircleRectCollision(landing, zeroVel, p.radius + 2, obs);
            }
          }
        }
        const onHitObs = onFootprint(landing, hitObs, JUMP_SUPPORT_EDGE_PAD);
        if (onHitObs && !isSolidBlocked(landing)) {
          const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, landing, p.radius));
          return { pos: landing, z: hitObs.surfaceHeight, vaultHeight: vaultH };
        }
      }
    }
  }

  // 1b. Treehouse Park: smart seesaw Hammer End targeting from Tier-2 Slam Stump
  if (ctx.arena.treehouse && ctx.seesaws.length > 0 && p.z >= TREEHOUSE.highSlamMinStartZ) {
    for (const s of ctx.seesaws) {
      const dxH = s.hammerPos.x - p.pos.x;
      const dyH = s.hammerPos.y - p.pos.y;
      const distH = Math.hypot(dxH, dyH);
      const angDiff = Math.abs(normalizeAngle(Math.atan2(dyH, dxH) - baseAng));
      if (distH >= 32 && distH <= 148 && angDiff <= 0.96) {
        return { pos: { x: s.hammerPos.x, y: s.hammerPos.y }, z: 0, vaultHeight: 0 };
      }
    }
  }

  // 2. Currently ON furniture and aiming off a nearby edge (or vaulting over a low armrest)
  if (p.z > 2) {
    for (const angOff of [0, -0.35, 0.35, -0.65, 0.65]) {
      const cx = Math.cos(baseAng + angOff);
      const cy = Math.sin(baseAng + angOff);
      let rayVaultH = 0;
      for (let d = 20; d <= 124; d += step) {
        if (rayVaultH === 0 && d > 68) break;
        const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
        if (isHardBlocked(probe, p.radius * 0.52)) break;

        const barrierH = maxVaultBarrierAt(probe, p.radius);
        if (barrierH > 0) {
          if (barrierH > rayVaultH) rayVaultH = barrierH;
          continue;
        }

        const surfHere = getJumpableSurfaceAt(ctx.arena, probe, 2, p.z);
        if (surfHere === 0) {
          const clearSteps = rayVaultH > 0 ? [32, 24, 16] : [38, 28];
          for (const extra of clearSteps) {
            const floorSpot: Vec2 = { x: probe.x + cx * extra, y: probe.y + cy * extra };
            const zeroVel: Vec2 = { x: 0, y: 0 };
            for (const obs of ctx.arena.obstacles) {
              if (!obs.jumpable) {
                resolveCircleRectCollision(floorSpot, zeroVel, p.radius + 2, obs);
              }
            }
            if (
              !isSolidBlocked(floorSpot) &&
              getJumpableSurfaceAt(ctx.arena, floorSpot, p.radius, 12) === 0
            ) {
              const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, floorSpot, p.radius));
              return { pos: floorSpot, z: 0, vaultHeight: vaultH };
            }
          }
          if (!isSolidBlocked(probe) && getJumpableSurfaceAt(ctx.arena, probe, p.radius, 12) === 0) {
            const vaultH = Math.max(rayVaultH, maxVaultAlongSegment(p.pos, probe, p.radius));
            return { pos: probe, z: 0, vaultHeight: vaultH };
          }
        }
      }
    }
  }

  // 2b. Grounded cats vault cleanly over a long Cat Tunnel midsection
  if (p.z <= 2 && ctx.arena.tunnels && ctx.arena.tunnels.length > 0) {
    const cx = Math.cos(baseAng);
    const cy = Math.sin(baseAng);
    for (const tn of ctx.arena.tunnels) {
      let hitTubeDist = -1;
      for (let d = 20; d <= 72; d += 12) {
        const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
        for (let k = 1; k <= 11; k++) {
          const pt = evalTunnelPos(tn, k / 12);
          const tz = evalTunnelZ(tn, k / 12);
          if (tz < 30 && Math.hypot(probe.x - pt.x, probe.y - pt.y) <= tn.radius + 14) {
            hitTubeDist = d;
            break;
          }
        }
        if (hitTubeDist > 0) break;
      }
      if (hitTubeDist > 0) {
        const landDist = hitTubeDist + tn.radius * 2 + 34;
        const landing = { x: p.pos.x + cx * landDist, y: p.pos.y + cy * landDist };
        if (!isSolidBlocked(landing) && getJumpableSurfaceAt(ctx.arena, landing, p.radius) === 0) {
          return { pos: landing, z: 0, vaultHeight: tn.radius * 2.15 };
        }
      }
    }
  }

  return null;
}

/**
 * Resolves landing on top of jumpable furniture (tables, sofas, beds) and
 * smooth gravity drop-off when walking or getting knocked off a furniture edge.
 */
export function resolvePlayerVerticalSupport(ctx: CoreContext, p: PlayerState, dt: number): void {
  if (p.treehouse?.onSeesawSwing) return;

  let obsSupportZ =
    ctx.arena.waterpark && getDockForPos(ctx.arena, p.pos, 8) ? WATERPARK.dockHeight : 0;
  for (const obs of ctx.arena.obstacles) {
    if (!obs.jumpable || !obs.surfaceHeight) continue;
    if (onFootprint(p.pos, obs, JUMP_SUPPORT_EDGE_PAD)) {
      if (p.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN && obs.surfaceHeight > obsSupportZ) {
        obsSupportZ = obs.surfaceHeight;
      }
    }
  }

  const seesawZ = ctx.seesaws.length > 0 ? getSeesawSupportZ(ctx.seesaws, p.pos, p.z) : 0;
  const supportZ = Math.max(obsSupportZ, seesawZ);

  p.groundZ = supportZ;

  if (p.skillActive === 'bunny-kick' && p.bunnyKickPhase === 'pounce') return;

  if (p.jumpPhase === 'airborne') {
    if (p.vz <= 0 && p.z <= supportZ) {
      const impactSpeed = Math.abs(p.vz);
      p.z = supportZ;
      p.vz = 0;
      p.jumpLaunchBoost.x = 0;
      p.jumpLaunchBoost.y = 0;
      p.jumpAirVel.x = 0;
      p.jumpAirVel.y = 0;
      p.jumpAirDuration = 0;
      p.jumpAirElapsed = 0;
      p.jumpAirGravity = 0;
      p.jumpVaultHeight = 0;
      p.jumpPhase = 'land';
      p.jumpLandTimer = JUMP_LAND_DURATION;
      if (impactSpeed > 70) {
        ctx.emit({ type: 'land', player: p, onFurniture: supportZ > 0, supportZ, burst: true });
      }
    }
  } else if (p.jumpPhase !== 'crouch') {
    const smoothSeesawStep =
      ctx.seesaws.length > 0 &&
      obsSupportZ === 0 &&
      p.z - supportZ <= 30 &&
      (seesawZ > 0 ||
        (p.z <= 30 &&
          !ctx.arena.obstacles.some(
            (o) =>
              o.jumpable &&
              o.surfaceHeight !== undefined &&
              Math.abs(o.surfaceHeight - p.z) <= 6 &&
              onFootprint(p.pos, o, p.radius + 32)
          )));

    if (p.z > supportZ + 0.5 && !smoothSeesawStep) {
      p.jumpPhase = 'airborne';
      p.jumpAirDuration = 0;
      p.jumpAirElapsed = 0;
      p.jumpAirGravity = 0;
      p.jumpVaultHeight = 0;
      p.jumpTargetZ = 0;

      const edgeInset = Math.max(0, -JUMP_SUPPORT_EDGE_PAD);
      let outX = 0;
      let outY = 0;
      let bestDistSq = Infinity;
      for (const obs of ctx.arena.obstacles) {
        if (!obs.jumpable || !obs.surfaceHeight) continue;
        if (Math.abs(obs.surfaceHeight - p.z) > 6) continue;
        const edge = clampToFootprint(p.pos, obs, edgeInset);
        const dx = p.pos.x - edge.x;
        const dy = p.pos.y - edge.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > 1e-4 && dSq < bestDistSq && dSq <= (p.radius + 32) * (p.radius + 32)) {
          bestDistSq = dSq;
          const d = Math.sqrt(dSq);
          outX = dx / d;
          outY = dy / d;
        }
      }

      let airVx = p.selfVel.x * 0.75;
      let airVy = p.selfVel.y * 0.75;
      let hopVz = -ctx.config.jumpGravity * dt;

      if (outX !== 0 || outY !== 0) {
        const probe = { x: p.pos.x + outX * 36, y: p.pos.y + outY * 36 };
        const wallBlocked = ctx.arena.obstacles.some(
          (obs) => !obs.jumpable && circleIntersectsRect(probe, p.radius * 0.85, obs)
        );
        if (!wallBlocked) {
          const minOutSpeed = 255;
          const curOut = (airVx + p.knockbackVel.x) * outX + (airVy + p.knockbackVel.y) * outY;
          if (curOut < minOutSpeed) {
            const boost = minOutSpeed - curOut;
            airVx += outX * boost;
            airVy += outY * boost;
          }
          hopVz = 155;
        }
      }

      p.jumpAirVel = { x: airVx, y: airVy };
      p.vz = hopVz;
    } else {
      p.z = supportZ;
      p.vz = 0;
    }
  } else {
    if (p.z > supportZ + 0.5) {
      p.jumpPhase = 'airborne';
      p.jumpCrouchTimer = 0;
      p.vz = 0;
    } else {
      p.z = supportZ;
    }
  }
}

function advancePlayerTunnel(ctx: CoreContext, p: PlayerState, dt: number): void {
  const ts = p.tunnelState;
  if (!ts) return;
  const tunnel = ctx.arena.tunnels?.find((t) => t.id === ts.tunnelId);
  if (!tunnel) {
    p.tunnelState = null;
    return;
  }

  ts.progress += dt / Math.max(0.15, ts.duration);
  const t = ts.fromEnd === 'a' ? Math.min(1, ts.progress) : Math.max(0, 1 - ts.progress);
  const pos = evalTunnelPos(tunnel, t);
  const curZ = evalTunnelZ(tunnel, t);
  const rawTan = evalTunnelTangent(tunnel, t);
  const dirX = ts.fromEnd === 'a' ? rawTan.x : -rawTan.x;
  const dirY = ts.fromEnd === 'a' ? rawTan.y : -rawTan.y;

  p.pos.x = pos.x;
  p.pos.y = pos.y;
  p.z = curZ;
  p.vz = 0;
  p.groundZ = curZ;
  p.vel.x = 0;
  p.vel.y = 0;
  p.selfVel.x = 0;
  p.selfVel.y = 0;
  p.knockbackVel.x = 0;
  p.knockbackVel.y = 0;
  p.facingAngle = Math.atan2(dirY, dirX);
  p.isEating = false;
  ctx.stopHealing(p);

  if (ts.progress >= 1) {
    const exitMouth = ts.fromEnd === 'a' ? tunnel.b : tunnel.a;
    const exitZ = ts.fromEnd === 'a' ? (tunnel.bZ ?? 0) : (tunnel.aZ ?? 0);
    const exitPush = exitZ > 10 ? 28 : tunnel.radius * 0.72;
    p.pos.x = exitMouth.x + dirX * exitPush;
    p.pos.y = exitMouth.y + dirY * exitPush;
    if (exitZ > 10) {
      const loft = ctx.arena.obstacles.find(
        (obs) =>
          obs.jumpable &&
          obs.surfaceHeight !== undefined &&
          Math.abs(obs.surfaceHeight - exitZ) <= 6 &&
          onFootprint(exitMouth, obs, 24)
      );
      if (loft) {
        const clamped = clampToFootprint(p.pos, loft, 22);
        p.pos.x = clamped.x;
        p.pos.y = clamped.y;
      }
    }
    const surfZ = getJumpableSurfaceAt(ctx.arena, p.pos, 6);
    p.z = Math.max(exitZ, surfZ);
    p.groundZ = surfZ;
    p.tunnelState = null;
    p.tunnelCooldown = 0.78;
    p.tunnelBoostTimer = 0.95;
    const exitSpeed = exitZ > 10 ? 130 : 250;
    p.selfVel.x = dirX * exitSpeed;
    p.selfVel.y = dirY * exitSpeed;
    p.vel.x = p.selfVel.x;
    p.vel.y = p.selfVel.y;
    ctx.emit({ type: 'tunnel-exit', pos: exitMouth, z: exitZ, player: p });
  }
}

/**
 * Resolves Purr Playground's Plush Cat Tunnels and Bouncy Hammocks (Trampolines).
 */
export function resolvePlaygroundTerrains(ctx: CoreContext, p: PlayerState): void {
  if (p.hp <= 0 || p.tunnelState) return;

  if (ctx.arena.tunnels && ctx.arena.tunnels.length > 0) {
    const canEnterTunnel =
      p.tunnelCooldown <= 0 &&
      p.jumpPhase !== 'airborne' &&
      !p.skillActive &&
      p.bunnyGrabbedBy === null &&
      !p.isEating &&
      !p.isHealing &&
      p.reviveTargetId === null;

    for (const tunnel of ctx.arena.tunnels) {
      const aZ = tunnel.aZ ?? 0;
      const bZ = tunnel.bZ ?? 0;
      if (canEnterTunnel) {
        const speed = Math.hypot(p.vel.x, p.vel.y);
        const moveX = speed > 18 ? p.vel.x / speed : Math.cos(p.facingAngle);
        const moveY = speed > 18 ? p.vel.y / speed : Math.sin(p.facingAngle);
        const transitDuration = ctx.arena.size === 'large' ? 0.85 : 0.74;

        const dA = Math.hypot(p.pos.x - tunnel.a.x, p.pos.y - tunnel.a.y);
        if (Math.abs(p.z - aZ) <= 22 && dA <= tunnel.radius + 16) {
          const tanA = evalTunnelTangent(tunnel, 0);
          if (moveX * tanA.x + moveY * tanA.y > 0.05) {
            p.tunnelState = {
              tunnelId: tunnel.id,
              fromEnd: 'a',
              progress: 0,
              duration: transitDuration,
            };
            p.dashTimer = 0;
            p.springHoldTime = 0;
            p.springAim = null;
            ctx.clearAimState(p);
            ctx.emit({ type: 'tunnel-enter', pos: tunnel.a, z: aZ, player: p });
            return;
          }
        }

        const dB = Math.hypot(p.pos.x - tunnel.b.x, p.pos.y - tunnel.b.y);
        const reachB = bZ > 10 ? tunnel.radius + 24 : tunnel.radius + 16;
        if (Math.abs(p.z - bZ) <= 22 && dB <= reachB) {
          const tanB = evalTunnelTangent(tunnel, 1);
          if (moveX * -tanB.x + moveY * -tanB.y > 0.05) {
            p.tunnelState = {
              tunnelId: tunnel.id,
              fromEnd: 'b',
              progress: 0,
              duration: transitDuration,
            };
            p.dashTimer = 0;
            p.springHoldTime = 0;
            p.springAim = null;
            ctx.clearAimState(p);
            ctx.emit({ type: 'tunnel-enter', pos: tunnel.b, z: bZ, player: p });
            return;
          }
        }
      }

      const minDist = p.radius + tunnel.radius * 0.76;
      for (let k = 1; k <= 13; k++) {
        const t = 0.08 + (k / 14) * 0.84;
        const tz = evalTunnelZ(tunnel, t);
        if (p.z >= tz + 34 || p.z + 32 <= tz) continue;
        const pt = evalTunnelPos(tunnel, t);
        const dx = p.pos.x - pt.x;
        const dy = p.pos.y - pt.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > 1e-5 && dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          const nx = dx / d;
          const ny = dy / d;
          const push = minDist - d;
          p.pos.x += nx * push;
          p.pos.y += ny * push;
          const vn = p.vel.x * nx + p.vel.y * ny;
          if (vn < 0) {
            p.vel.x -= vn * nx;
            p.vel.y -= vn * ny;
          }
        }
      }
    }
  }

  if (
    ctx.arena.trampolines &&
    ctx.arena.trampolines.length > 0 &&
    p.trampolineCooldown <= 0 &&
    !p.skillActive &&
    p.bunnyGrabbedBy === null
  ) {
    for (const tr of ctx.arena.trampolines) {
      const dist = Math.hypot(p.pos.x - tr.pos.x, p.pos.y - tr.pos.y);
      if (dist <= tr.radius * 0.88 && p.z <= tr.surfaceHeight + 16 && p.vz <= 40) {
        const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
        const selfSpeed = Math.hypot(p.selfVel.x, p.selfVel.y);
        let dirX = Math.cos(p.facingAngle);
        let dirY = Math.sin(p.facingAngle);
        if (kbSpeed > 85) {
          dirX = p.knockbackVel.x / kbSpeed;
          dirY = p.knockbackVel.y / kbSpeed;
        } else if (selfSpeed > 30) {
          dirX = p.selfVel.x / selfSpeed;
          dirY = p.selfVel.y / selfSpeed;
        }

        const g = Math.max(1000, ctx.config.jumpGravity);
        const startZ = Math.max(p.z, tr.surfaceHeight + 2);
        let launchVz = tr.launchVz;
        let airVx = dirX * (kbSpeed > 85 ? Math.max(tr.launchSpeed, kbSpeed * 1.1) : tr.launchSpeed);
        let airVy = dirY * (kbSpeed > 85 ? Math.max(tr.launchSpeed, kbSpeed * 1.1) : tr.launchSpeed);
        let targetZ = 0;
        let airDuration = (launchVz + Math.sqrt(launchVz * launchVz + 2 * g * startZ)) / g;

        if (kbSpeed <= 85) {
          const baseAng = Math.atan2(dirY, dirX);
          let bestLanding: { pos: Vec2; z: number; priority: number } | null = null;
          for (const angOff of [0, -0.22, 0.22, -0.42, 0.42, -0.58, 0.58]) {
            const cx = Math.cos(baseAng + angOff);
            const cy = Math.sin(baseAng + angOff);
            for (let d = 90; d <= 440; d += 18) {
              const probe = { x: tr.pos.x + cx * d, y: tr.pos.y + cy * d };
              const hitObs = ctx.arena.obstacles.find(
                (obs) =>
                  obs.jumpable &&
                  obs.surfaceHeight !== undefined &&
                  obs.surfaceHeight >= 30 &&
                  onFootprint(probe, obs)
              );
              if (hitObs && hitObs.surfaceHeight !== undefined) {
                const inset = Math.min(26, hitObs.w * 0.34, hitObs.h * 0.34);
                const landing = clampToFootprint(
                  { x: probe.x + cx * 24, y: probe.y + cy * 24 },
                  hitObs,
                  inset
                );
                const prio =
                  (hitObs.trampolineOnly ? 300 : hitObs.surfaceHeight) - Math.abs(angOff) * 80;
                if (!bestLanding || prio > bestLanding.priority) {
                  bestLanding = { pos: landing, z: hitObs.surfaceHeight, priority: prio };
                }
                break;
              }
            }
          }
          if (bestLanding) {
            const apex = Math.max(startZ, bestLanding.z) + 86;
            launchVz = Math.sqrt(2 * g * (apex - startZ));
            const tUp = launchVz / g;
            const tDown = Math.sqrt((2 * Math.max(4, apex - bestLanding.z)) / g);
            airDuration = Math.max(0.28, tUp + tDown);
            airVx = (bestLanding.pos.x - p.pos.x) / airDuration;
            airVy = (bestLanding.pos.y - p.pos.y) / airDuration;
            targetZ = bestLanding.z;
          }
        }

        p.z = startZ;
        p.vz = launchVz;
        p.jumpPhase = 'airborne';
        p.jumpCrouchTimer = 0;
        p.jumpLandTimer = 0;
        p.jumpAirGravity = g;
        p.jumpAirDuration = airDuration;
        p.jumpAirElapsed = 0;
        p.jumpTargetZ = targetZ;
        p.jumpVaultHeight = 0;
        p.jumpAirVel = { x: airVx, y: airVy };
        p.selfVel.x = airVx;
        p.selfVel.y = airVy;
        p.vel.x = airVx;
        p.vel.y = airVy;
        p.dashTimer = 0;
        p.isEating = false;
        ctx.stopHealing(p);
        p.trampolineCooldown = 0.4;
        p.facingAngle = Math.atan2(airVy, airVx);

        ctx.emit({
          type: 'trampoline-bounce',
          trampolineId: tr.id,
          pos: tr.pos,
          surfaceHeight: tr.surfaceHeight,
          player: p,
        });
        break;
      }
    }
  }
}

export function resolvePlayerPlayerCollision(ctx: CoreContext): void {
  const n = ctx.players.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctx.players[i];
    if (p0.hp <= 0 || p0.tunnelState) continue;
    if (p0.waterpark && p0.waterpark.kayakId !== null) continue;
    for (let j = i + 1; j < n; j++) {
      const p1 = ctx.players[j];
      if (p1.hp <= 0 || p1.tunnelState) continue;
      if (p1.waterpark && p1.waterpark.kayakId !== null) continue;
      if (p0.bunnyGrabbedBy === p1.id || p1.bunnyGrabbedBy === p0.id) continue;
      if (Math.abs(p0.z - p1.z) >= JUMP_OVER_CAT_CLEARANCE) continue;

      const dx = p1.pos.x - p0.pos.x;
      const dy = p1.pos.y - p0.pos.y;
      const minDist = p0.radius + p1.radius;
      const distSq = dx * dx + dy * dy;

      if (distSq > 0 && distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        const p0Planted = isPlantedNow(p0);
        const p1Planted = isPlantedNow(p1);
        const p0Giant = !p0Planted && p0.skillActive === 'scratcher-rampage';
        const p1Giant = !p1Planted && p1.skillActive === 'scratcher-rampage';
        const p0Roomba = !p0Planted && p0.skillActive === 'roomba-ride';
        const p1Roomba = !p1Planted && p1.skillActive === 'roomba-ride';
        const w0 =
          p0Planted === p1Planted
            ? p0Giant !== p1Giant
              ? p0Giant
                ? 0.15
                : 0.85
              : p0Roomba !== p1Roomba
                ? p0Roomba
                  ? 0.25
                  : 0.75
                : 0.5
            : p0Planted
              ? 0
              : 1;
        const w1 = 1 - w0;

        p0.pos.x -= nx * overlap * w0;
        p0.pos.y -= ny * overlap * w0;
        p1.pos.x += nx * overlap * w1;
        p1.pos.y += ny * overlap * w1;

        const relVx = p1.vel.x - p0.vel.x;
        const relVy = p1.vel.y - p0.vel.y;
        const sepVel = relVx * nx + relVy * ny;
        if (sepVel < 0) {
          const impulse = sepVel * 0.85 * 2;
          p0.vel.x += nx * impulse * w0;
          p0.vel.y += ny * impulse * w0;
          p1.vel.x -= nx * impulse * w1;
          p1.vel.y -= ny * impulse * w1;
        }

        // Roomba Bumper Bonk
        const tryRoombaBump = (
          rider: PlayerState,
          opp: PlayerState,
          dirX: number,
          dirY: number
        ) => {
          if (
            rider.skillActive !== 'roomba-ride' ||
            isPlantedNow(rider) ||
            opp.hp <= 0 ||
            !ctx.areEnemies(rider, opp)
          ) {
            return;
          }
          const speed = Math.hypot(rider.vel.x, rider.vel.y);
          if (speed < ROOMBA_RIDE.bumpMinSpeed) return;
          if ((ctx.roombaBumpCooldown[rider.id][opp.id] ?? 0) > 0) return;

          ctx.roombaBumpCooldown[rider.id][opp.id] = ROOMBA_RIDE.bumpCooldown;
          rider.roombaBumpCount += 1;
          rider.roombaBumpAge = 0;

          ctx.damagePlayer(
            opp,
            ROOMBA_RIDE.bumpDamage,
            dirX * ROOMBA_RIDE.bumpKnockback,
            dirY * ROOMBA_RIDE.bumpKnockback,
            'roomba',
            rider
          );
          const mid = { x: (rider.pos.x + opp.pos.x) * 0.5, y: (rider.pos.y + opp.pos.y) * 0.5 };
          ctx.emit({ type: 'roomba-bump', pos: mid, z: rider.z, rider, hitCat: true });
        };
        tryRoombaBump(p0, p1, nx, ny);
        tryRoombaBump(p1, p0, -nx, -ny);

        // Bowling-Ball Knockback: a cat launched by a map item/mechanic slams into clustered teammates (launched cat takes no extra damage)
        const tryBowlingKnock = (
          flier: PlayerState,
          ally: PlayerState,
          dirX: number,
          dirY: number
        ) => {
          if (
            flier.bowlingTimer <= 0 ||
            flier.team === null ||
            flier.team !== ally.team ||
            ally.hp <= 0 ||
            flier.bowlingHitIds.includes(ally.id)
          ) {
            return;
          }
          const kbSpeed = Math.hypot(flier.knockbackVel.x, flier.knockbackVel.y);
          if (kbSpeed < BOWLING_MIN_SPEED) return;
          // Only trigger when the launched cat is actually flying into the teammate behind it
          const intoAlly = flier.knockbackVel.x * dirX + flier.knockbackVel.y * dirY;
          if (intoAlly < 80) return;

          flier.bowlingHitIds.push(ally.id);
          const attacker =
            flier.bowlingAttackerId !== null ? ctx.players[flier.bowlingAttackerId] : undefined;
          ctx.damagePlayer(
            ally,
            BOWLING_COLLISION_DAMAGE,
            dirX * BOWLING_COLLISION_KNOCKBACK,
            dirY * BOWLING_COLLISION_KNOCKBACK,
            'bowling',
            attacker
          );
          if (ally.hp > 0) {
            ally.hitstunTimer = Math.max(ally.hitstunTimer, 0.25);
            ally.knockbackLockTimer = Math.max(ally.knockbackLockTimer, 0.22);
          }
        };
        tryBowlingKnock(p0, p1, nx, ny);
        tryBowlingKnock(p1, p0, -nx, -ny);
      }
    }
  }
}
