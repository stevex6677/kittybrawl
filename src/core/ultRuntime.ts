/**
 * Runtime execution for all 10 cat breed ultimate skills:
 * - Milky: Hairball Storm
 * - Maki: Scaredy Pee
 * - Maodie: Hissteria
 * - Mocha: Scratcher Rampage
 * - Hana: Laser Pointer
 * - Coco: Bunny Kick
 * - Pico: Zoomies Yowl
 * - Didi: Space Heater
 * - Yolo: Shadow Clones
 * - Momo: Vacuum Ride
 *
 * Shared static timelines and tuning constants live in `src/core/skills.ts`.
 */
import {
  circleIntersectsRect,
  getJumpableSurfaceAt,
  resolveCatRectCollision,
  resolveCircleRectCollision,
  segmentIntersectsRect,
} from './arena';
import {
  CAT_HEAD_COLLISION_OFFSET,
  CAT_HEAD_COLLISION_RADIUS,
  JUMP_LAND_DURATION,
  JUMP_LEDGE_SNAP_MARGIN,
  JUMP_OVER_CAT_CLEARANCE,
  JUMP_SUPPORT_EDGE_PAD,
  MELEE_ACTIVE_DURATION,
  MELEE_HITSTOP_HIT,
  MELEE_MAX_VERTICAL_DIFF,
  MELEE_STARTUP_DURATION,
  NEUTRAL_FRAME,
  PLAYER_RADIUS,
  normalizeAngle,
  type BunnyKickRuntimeState,
  type HairballStormState,
} from './constants';
import type { CoreContext } from './context';
import type { HitCause, MeleeContact } from './events';
import { canMeleeItem } from './maps/kitchenItems';
import {
  BUNNY_KICK,
  HAIRBALL_HEAVE_TIMES,
  HAIRBALL_STORM,
  HISSTERIA,
  LASER_POINTER,
  ROOMBA_RIDE,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  SHADOW_CLONES,
  SKILL_METER_MAX,
  SPACE_HEATER,
  ZOOMIES_YOWL,
  hairballRainEnvelope,
  isPlantedNow,
  isSkillImmuneToLaser,
  laserBeats,
  peePuddleSize,
  pounceBeats,
  rampageBeats,
  skillForBreed,
} from './skills';
import {
  MAX_PLAYERS,
  type HairballEntity,
  type PeePuddle,
  type PlayerControlFrame,
  type PlayerId,
  type PlayerState,
  type ShadowCloneState,
  type SpaceHeaterEntity,
  type Vec2,
} from './types';

// -----------------------------------------------------------------------------
// Skill meter & lifecycle
// -----------------------------------------------------------------------------

/** Adds to a cat's skill meter (only cats that have a skill, and not while it's running). */
export function addSkillMeter(
  ctx: CoreContext,
  p: PlayerState,
  amount: number,
  ignoreHeater = false
): void {
  if (ctx.arena.waterpark) return;
  if (amount <= 0 || p.skillActive || !ctx.config.skillsEnabled) return;
  if (!skillForBreed(p.breed)) return;
  // Pause both passive and Dash charge while Didi's heater is active. Test Mode can still fill it.
  if (!ignoreHeater && ctx.spaceHeaters.some((h) => h.ownerId === p.id)) return;
  const wasFull = p.skillMeter >= SKILL_METER_MAX;
  p.skillMeter = Math.min(SKILL_METER_MAX, p.skillMeter + amount);
  if (!wasFull && p.skillMeter >= SKILL_METER_MAX) {
    ctx.emit({ type: 'skill-ready', player: p });
  }
}

/** Only defer a Jump press when it can actually begin a full-meter skill. */
export function updateSkill(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): { casting: boolean; jump: boolean } {
  const idle = { casting: false, jump: !!frame.jumpPressed };
  const consumed = { casting: false, jump: false };
  if (p.skillActive) {
    if (p.hp <= 0) {
      endSkill(ctx, p);
      return idle;
    }
    const rampage = p.skillActive === 'scratcher-rampage';
    const bunny = p.skillActive === 'bunny-kick';
    const yowl = p.skillActive === 'zoomies-yowl';
    const heater = p.skillActive === 'space-heater';
    // Bunny Kick: Jump during the kick flurry jumps straight into the launch finisher early
    if (bunny && frame.jumpPressed) {
      if (p.bunnyKickPhase === 'kick') {
        p.bunnyKickPhase = 'launch';
        p.bunnyKickPhaseTimer = 0;
        p.skillDuration = p.skillTimer + BUNNY_KICK.launchTotalDur + BUNNY_KICK.recoverDur;
      }
    }
    // Jump ends long channel casts (Hairball Storm / Laser Pointer) early.
    // Short planted bursts (Hissteria / Space Heater / Zoomies Yowl) commit to their full animation.
    const canJumpCancel =
      p.skillActive === 'hairball-storm' || p.skillActive === 'laser-pointer';
    if (canJumpCancel && frame.jumpPressed) {
      const wasStorm = p.skillActive === 'hairball-storm';
      endSkill(ctx, p);
      if (wasStorm) p.hitstunTimer = Math.max(p.hitstunTimer, 0.25);
      return consumed;
    }
    const jump =
      !bunny && !yowl && !isPlantedNow(p) && p.meleePhase !== 'recover' && !!frame.jumpPressed;
    p.skillTimer += dt;
    p.skillHeaveAge += dt;
    if (p.skillActive === 'hairball-storm') updateHairballStorm(ctx, p, dt);
    if (p.skillActive === 'hissteria') updateHissteria(ctx, p);
    if (rampage) updateScratcherRampage(ctx, p);
    if (p.skillActive === 'laser-pointer') updateLaserPointer(ctx, p, frame, dt);
    if (bunny) updateBunnyKick(ctx, p, dt);
    if (yowl) updateZoomiesYowl(ctx, p);
    if (heater) updateSpaceHeaterCast(ctx, p);
    if (p.skillActive === 'roomba-ride') updateRoombaRide(ctx, p, dt);
    if (p.skillActive && p.skillTimer >= p.skillDuration) {
      endSkill(ctx, p);
      return { casting: false, jump };
    }
    return { casting: isPlantedNow(p), jump };
  }

  if (ctx.arena.waterpark || !ctx.config.skillsEnabled || !skillForBreed(p.breed) || p.hp <= 0) {
    p.skillChargeTimer = 0;
    p.skillPending = false;
    return idle;
  }
  addSkillMeter(
    ctx,
    p,
    Math.max(0, ctx.config.skillMeterPassiveRate) * ctx.getEnergyPassiveSkillScale(p) * dt
  );

  if (p.meleePhase === 'recover') {
    p.skillPending = false;
    p.skillChargeTimer = 0;
    return consumed;
  }

  const grounded =
    (p.jumpPhase === 'grounded' || p.jumpPhase === 'land') && Math.abs(p.z - p.groundZ) <= 6;
  // Allow voluntary Dash to cancel a hold, but never let incoming attacks/hitstun or knockback
  // interrupt an ult charge once started.
  if (frame.dashPressed && ctx.canAffordDash(p)) {
    p.skillPending = false;
    p.skillChargeTimer = 0;
    return idle;
  }
  if (!p.skillPending) {
    if (!grounded) {
      p.skillChargeTimer = 0;
      return idle;
    }
    if (p.kitchenItem && !canMeleeItem(p.kitchenItem.kind)) return idle;
    if (frame.jumpPressed && frame.jumpHeld && p.skillMeter >= SKILL_METER_MAX) {
      p.skillPending = true;
      p.skillChargeTimer = 0;
    }
    if (!p.skillPending) return idle;
  }
  if (!frame.jumpHeld) {
    p.skillPending = false;
    p.skillChargeTimer = 0;
    return { casting: false, jump: true };
  }
  p.skillChargeTimer += dt;
  if (p.skillChargeTimer < Math.max(0.05, ctx.config.skillHoldTime)) return consumed;
  startSkill(ctx, p);
  return { casting: isPlantedNow(p), jump: false };
}

export function startSkill(ctx: CoreContext, p: PlayerState): void {
  const kind = skillForBreed(p.breed);
  if (!kind) return;
  p.skillActive = kind;
  p.skillTimer = 0;
  p.skillDuration =
    kind === 'scare-pee'
      ? Math.max(1, ctx.config.scarePeeAuraDuration)
      : kind === 'hissteria'
        ? HISSTERIA.duration
        : kind === 'scratcher-rampage'
          ? Math.max(
              SCRATCHER_RAMPAGE.riseEnd + SCRATCHER_RAMPAGE.finaleLen + 1,
              ctx.config.rampageDuration
            )
          : kind === 'laser-pointer'
            ? Math.max(
                LASER_POINTER.introEnd + LASER_POINTER.outroLen + 1,
                ctx.config.laserDuration
              )
            : kind === 'bunny-kick'
              ? BUNNY_KICK.wiggleDur +
                BUNNY_KICK.pounceDur +
                Math.max(0.5, ctx.config.bunnyKickDuration) +
                BUNNY_KICK.launchTotalDur +
                BUNNY_KICK.recoverDur
              : kind === 'zoomies-yowl'
                ? ZOOMIES_YOWL.duration
                : kind === 'space-heater'
                  ? SPACE_HEATER.castDuration
                  : kind === 'shadow-clones'
                    ? Math.max(3, ctx.config.shadowClonesDuration)
                    : kind === 'roomba-ride'
                      ? Math.max(
                          ROOMBA_RIDE.mountEnd + ROOMBA_RIDE.dismountLen + 1,
                          ctx.config.roombaDuration
                        )
                      : HAIRBALL_STORM.duration;
  p.lastSkillCast = kind;
  p.skillCastAge = 0;
  ctx.hissBlastDone[p.id] = false;
  ctx.rampageRoarDone[p.id] = false;
  ctx.rampageSlamDone[p.id] = false;
  ctx.yowlBeat1Done[p.id] = false;
  ctx.yowlRallyDone[p.id] = false;
  ctx.heaterPlaceDone[p.id] = false;
  p.skillHeaveCount = 0;
  p.skillHeaveAge = 99;
  p.skillDamageDealt = ctx.players.map(() => 0);
  p.skillMeter = 0;
  p.skillChargeTimer = 0;
  p.skillPending = false;
  p.hitstunTimer = 0;
  p.stunTimer = 0;
  p.knockbackLockTimer = 0;
  ctx.stopHealing(p);
  p.isEating = false;
  p.eatingTreatId = null;
  p.eatingFeeder = false;
  p.dashTimer = 0;
  if (p.meleePhase === 'windup' || p.meleePhase === 'recover') {
    p.meleePhase = 'idle';
    p.meleePhaseTimer = 0;
  }
  if (kind === 'hairball-storm') {
    ctx.stormState[p.id] = {
      heaveIdx: 0,
      megaDone: false,
      ambientAcc: 0,
      nextAimedAt: HAIRBALL_STORM.aimedStart,
      recent: [],
    };
    ctx.emit({ type: 'hairball-start', player: p });
  } else if (kind === 'bunny-kick') {
    initBunnyKick(ctx, p);
    ctx.emit({ type: 'bunny-wiggle', player: p });
  } else if (kind === 'laser-pointer') {
    initLaserPointer(ctx, p);
    ctx.emit({ type: 'laser-start', player: p });
  } else if (kind === 'shadow-clones') {
    initShadowClones(ctx, p);
    ctx.emit({ type: 'shadow-clones-start', player: p });
  } else if (kind === 'scare-pee') {
    p.peeCooldown = 0;
    scarePee(ctx, p, true);
  } else if (kind === 'scratcher-rampage') {
    p.peeCooldown = 0;
    ctx.emit({ type: 'rampage-start', player: p });
  } else if (kind === 'space-heater') {
    p.peeCooldown = 0;
    ctx.emit({ type: 'space-heater-cast', player: p });
  } else if (kind === 'roomba-ride') {
    p.peeCooldown = 0;
    ctx.roombaBumpCooldown[p.id] = Array.from({ length: MAX_PLAYERS }, () => 0);
    p.roombaBumpAge = 99;
    ctx.emit({ type: 'roomba-start', player: p });
  } else {
    // hissteria (blast fires at 0.07s via onHiss) & zoomies-yowl (fires at 0.08s via onZoomiesYowl)
    p.peeCooldown = 0;
  }
}

export function endSkill(
  ctx: CoreContext,
  p: PlayerState,
  suppressRoombaEndSound = false
): void {
  if (p.skillActive === 'scratcher-rampage') p.radius = PLAYER_RADIUS;
  if (p.skillActive === 'laser-pointer') releaseLaserVictims(ctx, p);
  if (p.skillActive === 'bunny-kick') releaseBunnyKick(ctx, p);
  if (p.skillActive === 'shadow-clones') despawnShadowClonesBy(ctx, p.id, true);
  if (p.skillActive === 'roomba-ride' && !suppressRoombaEndSound && p.hp > 0) {
    ctx.emit({ type: 'roomba-end', player: p, zapped: false });
  }
  p.skillActive = null;
  p.skillTimer = 0;
  p.skillChargeTimer = 0;
  ctx.stormState[p.id] = null;
}

// -----------------------------------------------------------------------------
// Momo's Vacuum Ride
// -----------------------------------------------------------------------------

/** Momo's Vacuum Ride per-step upkeep: ticks bumper cooldowns and auto-vacuums floor puddles & splats. */
function updateRoombaRide(ctx: CoreContext, p: PlayerState, dt: number): void {
  p.roombaBumpAge += dt;
  const cds = ctx.roombaBumpCooldown[p.id];
  for (let i = 0; i < cds.length; i++) {
    if (cds[i] > 0) cds[i] = Math.max(0, cds[i] - dt);
  }
  if (isPlantedNow(p)) return;

  // Auto-vacuum Maki's pee puddles beneath the chassis
  for (const pd of ctx.peePuddles) {
    if (Math.abs(p.z - pd.z) > 18) continue;
    const d = Math.hypot(p.pos.x - pd.pos.x, p.pos.y - pd.pos.y);
    if (d <= pd.radius + p.radius + 14) {
      pd.timer += ROOMBA_RIDE.puddleVacuumRate * dt;
    }
  }
  // Auto-vacuum hairball floor splats
  ctx.emit({ type: 'roomba-vacuum-tick', pos: p.pos, z: p.z, radius: p.radius });
}

// -----------------------------------------------------------------------------
// Milky's Hairball Storm
// -----------------------------------------------------------------------------

function hairballWarnTime(ctx: CoreContext): number {
  return Math.max(0.3, ctx.config.hairballWarnTime);
}

function isOpenFloor(ctx: CoreContext, pt: Vec2): boolean {
  return !ctx.arena.obstacles.some((obs) => !obs.jumpable && circleIntersectsRect(pt, 12, obs));
}

/** Where a cat will roughly be after `lead` seconds, plus some scatter (kept out of walls). */
function predictLanding(ctx: CoreContext, o: PlayerState, lead: number, scatter: number): Vec2 {
  const ang = ctx.rand() * Math.PI * 2;
  const r = Math.sqrt(ctx.rand()) * scatter;
  const guess = {
    x: o.pos.x + o.vel.x * lead + Math.cos(ang) * r,
    y: o.pos.y + o.vel.y * lead + Math.sin(ang) * r,
  };
  const m = 30;
  guess.x = Math.min(ctx.arena.width - m, Math.max(m, guess.x));
  guess.y = Math.min(ctx.arena.height - m, Math.max(m, guess.y));
  return isOpenFloor(ctx, guess) ? guess : { x: o.pos.x, y: o.pos.y };
}

function pickAmbientHairballSpot(ctx: CoreContext, st: HairballStormState, t: number): Vec2 {
  const m = 40;
  let fallback: Vec2 | null = null;
  for (let tries = 0; tries < 12; tries++) {
    const pt = {
      x: m + ctx.rand() * (ctx.arena.width - m * 2),
      y: m + ctx.rand() * (ctx.arena.height - m * 2),
    };
    if (!isOpenFloor(ctx, pt)) continue;
    fallback ??= pt;
    const crowded = st.recent.some(
      (r) => t - r.t < 1.2 && Math.hypot(r.x - pt.x, r.y - pt.y) < HAIRBALL_STORM.ambientSpacing
    );
    if (!crowded) return pt;
  }
  return fallback ?? { x: ctx.arena.width / 2, y: ctx.arena.height / 2 };
}

function spawnHairball(ctx: CoreContext, owner: PlayerState, pos: Vec2, mega: boolean): void {
  const H = HAIRBALL_STORM;
  const warn = hairballWarnTime(ctx);
  ctx.hairballs.push({
    id: ctx.allocEntityId(),
    ownerId: owner.id,
    pos: { x: pos.x, y: pos.y },
    landZ: getJumpableSurfaceAt(ctx.arena, pos, 0),
    timer: 0,
    fallDuration: mega ? warn * H.megaFallFactor : warn * (0.92 + ctx.rand() * 0.16),
    radius: mega ? H.megaRadius : H.normalRadius,
    damage: mega ? ctx.config.hairballMegaDamage : ctx.config.hairballDamage,
    knockback: mega ? H.megaKnockback : H.normalKnockback,
    mega,
    oddity: !mega && ctx.visualRand() < H.oddityChance,
    landed: false,
    landedTimer: 0,
    seed: ctx.visualRand(),
  });
}

/** Milky's heaves and the rain they call down (hairballs already falling keep falling). */
function updateHairballStorm(ctx: CoreContext, p: PlayerState, dt: number): void {
  const st = ctx.stormState[p.id];
  if (!st) return;
  const H = HAIRBALL_STORM;
  const t = p.skillTimer;
  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);

  const heave = (mega: boolean, at: number) => {
    p.skillHeaveCount += 1;
    p.skillHeaveAge = Math.max(0, t - at);
    // Small backward shuffle with every heave, like a real cat
    p.pos.x -= fx * H.heaveShuffle * (mega ? 2 : 1);
    p.pos.y -= fy * H.heaveShuffle * (mega ? 2 : 1);
    ctx.emit({ type: 'hairball-heave', player: p, mega });
  };

  while (st.heaveIdx < HAIRBALL_HEAVE_TIMES.length && t >= HAIRBALL_HEAVE_TIMES[st.heaveIdx]) {
    heave(false, HAIRBALL_HEAVE_TIMES[st.heaveIdx]);
    st.heaveIdx += 1;
  }

  const opponents = ctx.players.filter((o) => ctx.areEnemies(p, o) && o.hp > 0);
  const pickAimedTargets = (): PlayerState[] => {
    const cap = H.maxAimedTargets;
    if (opponents.length <= cap) return opponents;
    const pool = [...opponents];
    for (let i = 0; i < cap; i++) {
      const j = i + Math.floor(ctx.rand() * (pool.length - i));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, cap);
  };
  if (!st.megaDone && t >= H.megaHeave) {
    st.megaDone = true;
    heave(true, H.megaHeave);
    for (const o of pickAimedTargets()) {
      const fall = hairballWarnTime(ctx) * H.megaFallFactor;
      spawnHairball(ctx, p, predictLanding(ctx, o, fall * 0.5, 22), true);
    }
  }

  // Random rain, spread out so it blankets the room
  st.recent = st.recent.filter((r) => t - r.t < 1.2);
  const drop = (pos: Vec2, mega: boolean) => {
    spawnHairball(ctx, p, pos, mega);
    st.recent.push({ x: pos.x, y: pos.y, t });
  };

  st.ambientAcc += Math.max(0, ctx.config.hairballPeakRate) * hairballRainEnvelope(t) * dt;
  while (st.ambientAcc >= 1) {
    st.ambientAcc -= 1;
    drop(pickAmbientHairballSpot(ctx, st, t), false);
  }

  // Aimed drops: one wave every few tenths of a second, randomly targeting up to maxAimedTargets enemies
  if (t >= H.aimedStart && t <= H.aimedEnd && t >= st.nextAimedAt) {
    const interval = Math.max(0.15, ctx.config.hairballAimedInterval);
    st.nextAimedAt = t + interval;
    for (const o of pickAimedTargets()) {
      drop(predictLanding(ctx, o, hairballWarnTime(ctx) * 0.6, 34), false);
    }
  }
}

export function updateHairballs(ctx: CoreContext, dt: number): void {
  if (ctx.hairballs.length === 0) return;
  for (const hb of ctx.hairballs) {
    if (hb.landed) {
      hb.landedTimer += dt;
      continue;
    }
    hb.timer += dt;
    if (hb.timer >= hb.fallDuration) landHairball(ctx, hb);
  }
  ctx.hairballs = ctx.hairballs.filter(
    (hb) => !hb.landed || hb.landedTimer < HAIRBALL_STORM.landedLinger
  );
}

function landHairball(ctx: CoreContext, hb: HairballEntity): void {
  const H = HAIRBALL_STORM;
  hb.landed = true;
  hb.landedTimer = 0;
  hb.timer = hb.fallDuration;

  let hit = false;
  const owner = ctx.players[hb.ownerId];
  if (ctx.winnerId === null && owner) {
    for (const p of ctx.players) {
      if (!ctx.areEnemyIds(hb.ownerId, p.id) || p.hp <= 0 || p.hairballImmuneTimer > 0) continue;
      const dx = p.pos.x - hb.pos.x;
      const dy = p.pos.y - hb.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > hb.radius + p.radius) continue;
      // Cats leaping well above the landing surface dodge it
      if (p.z > hb.landZ + 60) continue;
      const alreadyDealt = owner.skillDamageDealt[p.id] ?? 0;
      const remaining = Math.max(0, ctx.config.hairballDamageCap - alreadyDealt);
      if (remaining <= 0.01) continue;
      const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle + Math.PI);
      const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle + Math.PI);
      // Count raw damage toward the cap so later hits cannot undo shield mitigation.
      const rawDamage = Math.min(hb.damage, remaining);
      ctx.damagePlayer(
        p,
        rawDamage,
        dirX * hb.knockback,
        dirY * hb.knockback,
        'hairball',
        owner
      );
      owner.skillDamageDealt[p.id] = alreadyDealt + rawDamage;
      p.hairballImmuneTimer = H.immuneTime;
      p.hairballSlowTimer = H.slowTime;
      p.hairballHatTimer = hb.mega ? H.megaHatTime : H.hatTime;
      if (hb.mega) {
        p.hitstunTimer = Math.max(p.hitstunTimer, H.megaStun);
        ctx.triggerCombatHitstop(0.05);
      }
      hit = true;
    }
    // Hairballs also shatter enemy Shadow Clones inside the blast radius
    for (const clone of ctx.shadowClones) {
      if (!clone.alive || !ctx.areEnemyIds(clone.ownerId, hb.ownerId)) continue;
      const c = clone.state;
      const dx = c.pos.x - hb.pos.x;
      const dy = c.pos.y - hb.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > hb.radius + c.radius || c.z > hb.landZ + 60) continue;
      const dirX = dist > 1 ? dx / dist : Math.cos(c.facingAngle + Math.PI);
      const dirY = dist > 1 ? dy / dist : Math.sin(c.facingAngle + Math.PI);
      damageShadowClone(
        ctx,
        clone,
        hb.damage,
        dirX * hb.knockback,
        dirY * hb.knockback,
        'hairball',
        owner
      );
      hit = true;
    }
  }
  ctx.emit({
    type: 'hairball-land',
    pos: hb.pos,
    z: hb.landZ,
    radius: hb.radius,
    mega: hb.mega,
    hit,
    seed: hb.seed,
    splatDuration: H.splatDuration,
  });
}

// -----------------------------------------------------------------------------
// Maodie's Hissteria
// -----------------------------------------------------------------------------

/** The hiss goes off once, a moment into the cast: everyone in the cone is hit at once. */
function updateHissteria(ctx: CoreContext, p: PlayerState): void {
  if (ctx.hissBlastDone[p.id] || p.skillTimer < HISSTERIA.blastAt) return;
  ctx.hissBlastDone[p.id] = true;
  const H = HISSTERIA;
  const radius = Math.max(20, ctx.config.hissRadius);
  const half = ((H.coneDeg / 2) * Math.PI) / 180;
  let hit = false;
  for (const o of ctx.players) {
    if (!ctx.areEnemies(p, o) || o.hp <= 0) continue;
    if (Math.abs(o.z - p.z) > H.verticalReach) continue;
    const dx = o.pos.x - p.pos.x;
    const dy = o.pos.y - p.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist - o.radius > radius) continue;
    // Body width counts, so a cat half inside the cone edge is still caught
    const slack = dist > 1 ? Math.asin(Math.min(1, o.radius / dist)) : Math.PI;
    if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.facingAngle)) > half + slack) continue;
    // Tall furniture (bookcases, TV consoles) blocks it; sofas and tables don't
    if (
      ctx.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, o.pos, obs))
    ) {
      continue;
    }
    hit = true;
    const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
    const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
    ctx.damagePlayer(o, ctx.config.hissDamage, dirX * H.knockback, dirY * H.knockback, 'hiss', p);
    // Startled stiff, then scrambled: the reversal always runs its full length (re-hits refresh it)
    o.hitstunTimer = Math.max(o.hitstunTimer, H.flinch);
    if (o.meleePhase === 'windup') {
      o.meleePhase = 'idle';
      o.meleePhaseTimer = 0;
    }
    o.isEating = false;
    o.eatingTreatId = null;
    o.eatingFeeder = false;
    const dur = Math.max(0.5, ctx.config.hissReverseDuration);
    o.reversedTimer = dur;
    o.reversedDuration = dur;
    o.hissedCount += 1;
    ctx.emit({ type: 'confused', victim: o });
  }
  // Hissteria cone also blasts enemy Shadow Clones
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemyIds(clone.ownerId, p.id)) continue;
    const c = clone.state;
    if (Math.abs(c.z - p.z) > H.verticalReach) continue;
    const dx = c.pos.x - p.pos.x;
    const dy = c.pos.y - p.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist - c.radius > radius) continue;
    const slack = dist > 1 ? Math.asin(Math.min(1, c.radius / dist)) : Math.PI;
    if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - p.facingAngle)) > half + slack) continue;
    if (
      ctx.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(p.pos, c.pos, obs))
    ) {
      continue;
    }
    hit = true;
    const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
    const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
    damageShadowClone(
      ctx,
      clone,
      ctx.config.hissDamage,
      dirX * H.knockback,
      dirY * H.knockback,
      'hiss',
      p
    );
  }
  if (hit) ctx.triggerCombatHitstop(0.07);
  ctx.emit({
    type: 'hiss-blast',
    caster: p,
    radius,
    coneDeg: H.coneDeg,
    waveDuration: H.waveTime + 0.35,
    hit,
  });
}

// -----------------------------------------------------------------------------
// Pico's Zoomies Yowl
// -----------------------------------------------------------------------------

function updateZoomiesYowl(ctx: CoreContext, p: PlayerState): void {
  const Z = ZOOMIES_YOWL;
  if (!ctx.yowlBeat1Done[p.id] && p.skillTimer >= Z.yowl1At) {
    ctx.yowlBeat1Done[p.id] = true;
    ctx.emit({
      type: 'zoomies-yowl',
      caster: p,
      phase: 'yowl1',
      radius: Z.wave1Radius,
      duration: Z.wave1Dur,
    });
  }

  if (!ctx.yowlRallyDone[p.id] && p.skillTimer >= Z.rallyAt) {
    ctx.yowlRallyDone[p.id] = true;
    const duration = Math.max(1, ctx.config.zoomiesYowlDuration);
    const selfBonusPct = Math.max(0, ctx.config.tomeZoomiesBonusPct);
    const allyBonusPct = Math.max(0, ctx.config.zoomiesYowlAllyBonusPct);
    // Grant Zoomies Fury to Pico (+30%) + all living teammates (+25%, plus instant +10 Energy) map-wide
    for (const ally of ctx.players) {
      if (ally.hp <= 0) continue;
      if (ally.id !== p.id && ctx.areEnemies(p, ally)) continue;
      ctx.grantTomeBuff(ally.id, 'zoomies', {
        durationOverride: duration,
        bonusPctOverride: ally.id === p.id ? selfBonusPct : allyBonusPct,
        silent: true,
        skipBoatShare: true,
      });
      if (ally.id !== p.id && Z.rallyAllyEnergyRestore > 0) {
        ally.energy = Math.min(ally.maxEnergy, ally.energy + Z.rallyAllyEnergyRestore);
      }
    }
    // Close-range 360° light knockback on beat 2 (zero damage) to peel enemies hugging Pico
    const pushedEnemies: PlayerState[] = [];
    for (const opp of ctx.players) {
      if (!ctx.areEnemies(p, opp) || opp.hp <= 0 || opp.tunnelState) continue;
      if (Math.abs(opp.z - p.z) > Z.rallyPushVerticalReach) continue;
      const dx = opp.pos.x - p.pos.x;
      const dy = opp.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - opp.radius > Z.rallyPushRadius) continue;
      if (
        ctx.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(p.pos, opp.pos, obs)
        )
      ) {
        continue;
      }
      if (opp.meleePhase === 'windup') {
        opp.meleePhase = 'idle';
        opp.meleePhaseTimer = 0;
      }
      opp.isEating = false;
      opp.eatingTreatId = null;
      opp.eatingFeeder = false;
      ctx.stopHealing(opp, true);
      ctx.interruptRevive(opp, true);
      if (!isPlantedNow(opp)) {
        const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
        const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
        const kbScale =
          opp.skillActive === 'scratcher-rampage'
            ? SCRATCHER_RAMPAGE.knockbackTaken
            : opp.skillActive === 'roomba-ride'
              ? ROOMBA_RIDE.knockbackTaken
              : 1;
        const falloff = 1 - 0.3 * Math.min(1, dist / Z.rallyPushRadius);
        const kb = Z.rallyPushKnockback * falloff * kbScale;
        opp.vel.x += dirX * kb;
        opp.vel.y += dirY * kb;
        opp.knockbackVel.x += dirX * kb;
        opp.knockbackVel.y += dirY * kb;
        opp.hitstunTimer = Math.max(opp.hitstunTimer, Z.rallyPushFlinch);
      }
      pushedEnemies.push(opp);
    }
    for (const clone of ctx.shadowClones) {
      if (!clone.alive || !ctx.areEnemyIds(clone.ownerId, p.id)) continue;
      const c = clone.state;
      if (Math.abs(c.z - p.z) > Z.rallyPushVerticalReach) continue;
      const dx = c.pos.x - p.pos.x;
      const dy = c.pos.y - p.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - c.radius > Z.rallyPushRadius) continue;
      if (
        ctx.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(p.pos, c.pos, obs)
        )
      ) {
        continue;
      }
      const dirX = dist > 1 ? dx / dist : Math.cos(p.facingAngle);
      const dirY = dist > 1 ? dy / dist : Math.sin(p.facingAngle);
      const kb = Z.rallyPushKnockback * (1 - 0.3 * Math.min(1, dist / Z.rallyPushRadius));
      c.vel.x += dirX * kb;
      c.vel.y += dirY * kb;
      c.knockbackVel.x += dirX * kb;
      c.knockbackVel.y += dirY * kb;
      c.hitstunTimer = Math.max(c.hitstunTimer, Z.rallyPushFlinch);
    }
    ctx.emit({
      type: 'zoomies-yowl',
      caster: p,
      phase: 'rally',
      radius: Z.rallyWaveRadius,
      duration: Z.rallyWaveDur,
      pushedEnemies,
    });
  }
}

// -----------------------------------------------------------------------------
// Yolo's Shadow Clones
// -----------------------------------------------------------------------------

/**
 * Computes a safe, obstacle-free standing spot near `desired`, clamped inside the arena
 * and pushed out of solid obstacles (keeping jumpable furniture top surfaces intact).
 */
function resolveSafeClonePos(
  ctx: CoreContext,
  desired: Vec2,
  fallback: Vec2
): { pos: Vec2; groundZ: number } {
  const pad = PLAYER_RADIUS + 10;
  const pos: Vec2 = {
    x: Math.max(pad, Math.min(ctx.arena.width - pad, desired.x)),
    y: Math.max(pad, Math.min(ctx.arena.height - pad, desired.y)),
  };
  const dummyVel: Vec2 = { x: 0, y: 0 };
  for (let iter = 0; iter < 4; iter++) {
    for (const obs of ctx.arena.obstacles) {
      if (obs.jumpable) continue;
      resolveCircleRectCollision(pos, dummyVel, PLAYER_RADIUS + 2, obs);
    }
    pos.x = Math.max(pad, Math.min(ctx.arena.width - pad, pos.x));
    pos.y = Math.max(pad, Math.min(ctx.arena.height - pad, pos.y));
  }
  const stillBlocked = ctx.arena.obstacles.some(
    (obs) => !obs.jumpable && circleIntersectsRect(pos, PLAYER_RADIUS * 0.9, obs)
  );
  if (stillBlocked) {
    pos.x = fallback.x;
    pos.y = fallback.y;
  }
  const groundZ = getJumpableSurfaceAt(ctx.arena, pos, JUMP_SUPPORT_EDGE_PAD);
  return { pos, groundZ };
}

function emitShadowPoof(
  ctx: CoreContext,
  ownerId: PlayerId,
  pos: Vec2,
  z: number,
  kind: 'split' | 'pop' | 'fade',
  opts?: { duration?: number; radius?: number; hit?: boolean }
): void {
  ctx.emit({
    type: 'shadow-poof',
    ownerId,
    pos,
    z,
    kind,
    duration: opts?.duration ?? SHADOW_CLONES.poofDuration,
    radius: opts?.radius,
    hit: opts?.hit,
  });
}

/**
 * Splits Yolo into 3 identical cats (real Yolo + 2 AI decoys) shuffled across a triangle
 * around the cast point so opponents cannot tell who stayed at the original spot.
 */
function initShadowClones(ctx: CoreContext, owner: PlayerState): void {
  ctx.shadowClones = ctx.shadowClones.filter((c) => c.ownerId !== owner.id);

  const origin = { x: owner.pos.x, y: owner.pos.y };
  const originZ = owner.z;
  emitShadowPoof(ctx, owner.id, origin, originZ, 'split');

  const opp = ctx.findNearestLivingEnemy(owner) ?? owner;
  const baseAngle = ctx.rand() * Math.PI * 2;
  const radius = SHADOW_CLONES.splitRadius;
  const slots: { pos: Vec2; groundZ: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const ang = baseAngle + (i * Math.PI * 2) / 3;
    const target: Vec2 = {
      x: origin.x + Math.cos(ang) * radius,
      y: origin.y + Math.sin(ang) * radius,
    };
    slots.push(resolveSafeClonePos(ctx, target, origin));
  }

  // Fisher-Yates shuffle the 3 triangle positions so real Yolo is equally likely to appear in any slot
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rand() * (i + 1));
    const tmp = slots[i];
    slots[i] = slots[j];
    slots[j] = tmp;
  }

  // Move real Yolo into shuffled slot 0 (instant shadow step!)
  owner.pos.x = slots[0].pos.x;
  owner.pos.y = slots[0].pos.y;
  owner.groundZ = slots[0].groundZ;
  owner.z = slots[0].groundZ;
  owner.vz = 0;
  owner.jumpPhase = 'grounded';
  owner.vel.x = 0;
  owner.vel.y = 0;
  owner.selfVel.x = 0;
  owner.selfVel.y = 0;
  if (opp && opp.hp > 0) {
    owner.facingAngle = Math.atan2(opp.pos.y - owner.pos.y, opp.pos.x - owner.pos.x);
  }
  emitShadowPoof(ctx, owner.id, owner.pos, owner.z, 'split');

  const cloneHp = Math.max(1, ctx.config.shadowCloneHp);
  for (let s = 0; s < SHADOW_CLONES.cloneCount; s++) {
    const slotPos = slots[s + 1];
    const fakeState: PlayerState = structuredClone(owner);
    fakeState.kitchenItem = null;
    fakeState.pos = { x: slotPos.pos.x, y: slotPos.pos.y };
    fakeState.vel = { x: 0, y: 0 };
    fakeState.selfVel = { x: 0, y: 0 };
    fakeState.knockbackVel = { x: 0, y: 0 };
    fakeState.impulsePool = { x: 0, y: 0 };
    fakeState.z = slotPos.groundZ;
    fakeState.vz = 0;
    fakeState.groundZ = slotPos.groundZ;
    fakeState.jumpPhase = 'grounded';
    fakeState.jumpCrouchTimer = 0;
    fakeState.jumpLandTimer = 0;
    fakeState.jumpCooldownTimer = 0.25 + s * 0.2;
    fakeState.meleePhase = 'idle';
    fakeState.meleePhaseTimer = 0;
    fakeState.meleeCooldownTimer = 0.22 + s * 0.16;
    fakeState.meleeHitDealt = false;
    fakeState.hurtFlashTimer = 0;
    fakeState.hitstunTimer = 0;
    fakeState.stunTimer = 0;
    fakeState.shadowSmokeSlowTimer = 0;
    fakeState.knockbackLockTimer = 0;
    fakeState.pillowKnockbackTimer = 0;
    fakeState.pillowKnockbackAttackerId = null;
    fakeState.pillowWallSplatCooldown = 0;
    fakeState.pillowWallSplatCount = 0;
    fakeState.dashTimer = 0;
    fakeState.isEating = false;
    fakeState.isHealing = false;
    fakeState.healTargetId = null;
    fakeState.reviveTargetId = null;
    fakeState.revivedById = null;
    fakeState.reviveProgress = 0;
    if (opp && opp.hp > 0) {
      fakeState.facingAngle = Math.atan2(opp.pos.y - slotPos.pos.y, opp.pos.x - slotPos.pos.x);
    }

    const clone: ShadowCloneState = {
      id: ctx.allocEntityId(),
      ownerId: owner.id,
      slot: s as 0 | 1,
      realHp: cloneHp,
      maxRealHp: cloneHp,
      alive: true,
      age: 0,
      flankSign: s === 0 ? -1 : 1,
      aiPhase: ctx.rand() * Math.PI * 2,
      aiDecisionTimer: 0.45 + ctx.rand() * 0.65,
      aiPauseTimer: 0,
      state: fakeState,
    };
    ctx.shadowClones.push(clone);
    emitShadowPoof(ctx, owner.id, slotPos.pos, slotPos.groundZ, 'split');
  }
}

export function despawnShadowClonesBy(
  ctx: CoreContext,
  ownerId: PlayerId,
  withPoof: boolean
): void {
  for (const c of ctx.shadowClones) {
    if (c.ownerId !== ownerId) continue;
    if (c.alive && withPoof) {
      emitShadowPoof(ctx, c.ownerId, c.state.pos, c.state.z, 'fade');
    }
    c.alive = false;
  }
  ctx.shadowClones = ctx.shadowClones.filter((c) => c.alive);
}

/**
 * Damages a fragile Shadow Clone's hidden `realHp` (never mutates owner HP).
 * When shattered (`realHp <= 0`), the clone detonates in an 80px burst of dark shadow smoke
 * that deals light AOE damage, briefly slows, and flinches nearby enemies.
 */
export function damageShadowClone(
  ctx: CoreContext,
  clone: ShadowCloneState,
  damage: number,
  knockbackX: number,
  knockbackY: number,
  cause: HitCause,
  attacker?: PlayerState,
  contact?: MeleeContact
): void {
  if (!clone.alive) return;
  const cs = clone.state;
  const hpBefore = clone.realHp;
  clone.realHp = Math.max(0, clone.realHp - ctx.incomingDamage(cs, Math.max(0, damage)));
  if (contact && attacker && clone.realHp < hpBefore) {
    ctx.recordMeleeImpact(attacker, cs, contact);
  }
  cs.hurtFlashTimer = 0.16;
  cs.hitstunTimer = Math.max(cs.hitstunTimer, 0.16);
  if (cs.meleePhase === 'windup') {
    cs.meleePhase = 'idle';
    cs.meleePhaseTimer = 0;
  }
  cs.vel.x += knockbackX;
  cs.vel.y += knockbackY;
  cs.knockbackVel.x += knockbackX;
  cs.knockbackVel.y += knockbackY;

  if (clone.realHp <= 0) {
    clone.alive = false;
    const S = SHADOW_CLONES;
    const owner = ctx.players[clone.ownerId];
    const popDmg = Math.max(0, ctx.config.shadowClonePopDamage);
    const burstRadius = S.popBurstRadius;
    const hitEnemies: PlayerState[] = [];

    for (const opp of ctx.players) {
      if (!ctx.areEnemyIds(clone.ownerId, opp.id) || opp.hp <= 0 || opp.tunnelState) continue;
      if (Math.abs(opp.z - cs.z) > S.popBurstVerticalReach) continue;
      const dx = opp.pos.x - cs.pos.x;
      const dy = opp.pos.y - cs.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - opp.radius > burstRadius) continue;
      if (
        ctx.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(cs.pos, opp.pos, obs)
        )
      ) {
        continue;
      }
      const dirX = dist > 1 ? dx / dist : Math.cos(cs.facingAngle);
      const dirY = dist > 1 ? dy / dist : Math.sin(cs.facingAngle);
      const falloff = 1 - 0.35 * Math.min(1, dist / Math.max(1, burstRadius));
      const kb = S.popBurstKnockback * falloff;
      opp.shadowSmokeSlowTimer = Math.max(opp.shadowSmokeSlowTimer, S.popBurstSlowDuration);
      opp.hitstunTimer = Math.max(opp.hitstunTimer, S.popBurstHitstun);
      ctx.damagePlayer(opp, popDmg, dirX * kb, dirY * kb, 'shadow-clone', owner);
      hitEnemies.push(opp);
    }

    for (const other of ctx.shadowClones) {
      if (!other.alive || !ctx.areEnemyIds(clone.ownerId, other.ownerId)) continue;
      const oc = other.state;
      if (Math.abs(oc.z - cs.z) > S.popBurstVerticalReach) continue;
      const dx = oc.pos.x - cs.pos.x;
      const dy = oc.pos.y - cs.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist - oc.radius > burstRadius) continue;
      if (
        ctx.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(cs.pos, oc.pos, obs)
        )
      ) {
        continue;
      }
      const dirX = dist > 1 ? dx / dist : Math.cos(cs.facingAngle);
      const dirY = dist > 1 ? dy / dist : Math.sin(cs.facingAngle);
      const falloff = 1 - 0.35 * Math.min(1, dist / Math.max(1, burstRadius));
      const kb = S.popBurstKnockback * falloff;
      damageShadowClone(ctx, other, popDmg, dirX * kb, dirY * kb, 'shadow-clone', owner);
    }

    emitShadowPoof(ctx, clone.ownerId, cs.pos, cs.z, 'pop', {
      duration: S.popPoofDuration,
      radius: burstRadius,
      hit: hitEnemies.length > 0,
    });
    ctx.emit({ type: 'shadow-clone-pop', cloneActor: cs, hitEnemies });
    ctx.triggerCombatHitstop(0.032);
  } else {
    ctx.emit({
      type: 'hit-player',
      target: cs,
      cause,
      hpFrac: clone.realHp / Math.max(1, clone.maxRealHp),
      hasContact: Boolean(contact),
      isClone: true,
    });
  }
}

/** Syncs mirrored HUD/visual properties, drives simple flanking AI, attacks, and physics for all Shadow Clones. */
export function updateShadowClones(ctx: CoreContext, dt: number): void {
  if (ctx.shadowClones.length === 0) return;

  for (const clone of ctx.shadowClones) {
    if (!clone.alive) continue;
    const owner = ctx.players[clone.ownerId];
    if (!owner || owner.hp <= 0 || owner.skillActive !== 'shadow-clones') {
      clone.alive = false;
      continue;
    }

    clone.age += dt;
    const cs = clone.state;

    // Mirror real Yolo's exact HUD & visual state so opponents cannot distinguish clones from real Yolo!
    cs.breed = owner.breed;
    cs.name = owner.name;
    cs.isAi = owner.isAi;
    cs.aiDifficulty = owner.aiDifficulty;
    cs.color = owner.color;
    cs.accentColor = owner.accentColor;
    cs.hp = owner.hp;
    cs.energy = owner.energy;
    cs.springs = owner.springs;
    if (cs.bath && owner.bath) Object.assign(cs.bath, owner.bath);
    if (cs.backyard && owner.backyard) Object.assign(cs.backyard, owner.backyard);
    cs.zoomiesTimer = owner.zoomiesTimer;
    cs.zoomiesDuration = owner.zoomiesDuration;
    cs.zoomiesBonusPct = owner.zoomiesBonusPct;
    cs.shieldTimer = owner.shieldTimer;
    cs.shieldDuration = owner.shieldDuration;
    cs.healPackRemaining = owner.healPackRemaining;
    cs.healPackTimer = owner.healPackTimer;
    cs.healPackDuration = owner.healPackDuration;
    cs.megaShotCharges = owner.megaShotCharges;
    cs.megaShotMax = owner.megaShotMax;
    cs.megaShotSpendTimer = owner.megaShotSpendTimer;
    cs.megaShotSpendSlot = owner.megaShotSpendSlot;
    cs.skillMeter = owner.skillMeter;
    cs.skillActive = owner.skillActive;
    cs.skillTimer = owner.skillTimer;
    cs.skillDuration = owner.skillDuration;
    cs.skillChargeTimer = owner.skillChargeTimer;
    cs.emptySpringFlashTimer = owner.emptySpringFlashTimer;

    // Tick clone combat & animation timers
    cs.hurtFlashTimer = Math.max(0, cs.hurtFlashTimer - dt);
    cs.hitstunTimer = Math.max(0, cs.hitstunTimer - dt);
    cs.stunTimer = Math.max(0, cs.stunTimer - dt);
    cs.meleeCooldownTimer = Math.max(0, cs.meleeCooldownTimer - dt);
    cs.jumpCooldownTimer = Math.max(0, cs.jumpCooldownTimer - dt);
    cs.jumpLandTimer = Math.max(0, cs.jumpLandTimer - dt);
    if (cs.jumpPhase === 'land' && cs.jumpLandTimer <= 0) {
      cs.jumpPhase = 'grounded';
    }

    // Advance clone melee phase (windup -> active -> idle)
    if (cs.meleePhase !== 'idle') {
      cs.meleePhaseTimer -= dt;
      if (cs.meleePhaseTimer <= 0) {
        if (cs.meleePhase === 'windup') {
          cs.meleePhase = 'active';
          cs.meleePhaseTimer = MELEE_ACTIVE_DURATION;
        } else {
          cs.meleePhase = 'idle';
          cs.meleePhaseTimer = 0;
        }
      }
    }

    const opp = ctx.findNearestLivingEnemy(owner, cs.pos);
    const hasOpp = !!opp && opp.hp > 0;

    // Periodic player-like micro-pause / flank jitter so clones feel organic
    clone.aiDecisionTimer -= dt;
    if (clone.aiDecisionTimer <= 0) {
      clone.aiDecisionTimer = 0.75 + ctx.rand() * 0.95;
      clone.aiPauseTimer = ctx.rand() < 0.2 ? 0.16 + ctx.rand() * 0.16 : 0;
    }
    clone.aiPauseTimer = Math.max(0, clone.aiPauseTimer - dt);

    const effScale = ctx.getEffectiveStatScale(owner);
    const maxSpd =
      ctx.getPlayerStats(owner).maxSpeed * effScale * (clone.slot === 0 ? 0.96 : 1.0);

    if (hasOpp && cs.hitstunTimer <= 0 && cs.stunTimer <= 0 && clone.aiPauseTimer <= 0) {
      const dx = opp.pos.x - cs.pos.x;
      const dy = opp.pos.y - cs.pos.y;
      const dist = Math.hypot(dx, dy);
      const dirToOpp = Math.atan2(dy, dx);

      // Smooth flanking curve: approaches from left/right flank at medium range, then converges in melee
      const flankWeight = Math.min(1, Math.max(0, (dist - ctx.config.meleeRange * 0.85) / 140));
      const sway = Math.sin(clone.age * 2.4 + clone.aiPhase) * 0.16;
      const desiredAngle = normalizeAngle(dirToOpp + clone.flankSign * 0.58 * flankWeight + sway);

      // 5-ray obstacle feeler steering so clones walk smoothly around solid walls & bookcases
      let moveAngle = desiredAngle;
      const probeDist = PLAYER_RADIUS + 26;
      const isDirClear = (ang: number): boolean => {
        const px = cs.pos.x + Math.cos(ang) * probeDist;
        const py = cs.pos.y + Math.sin(ang) * probeDist;
        if (px < PLAYER_RADIUS + 8 || px > ctx.arena.width - PLAYER_RADIUS - 8) return false;
        if (py < PLAYER_RADIUS + 8 || py > ctx.arena.height - PLAYER_RADIUS - 8) return false;
        return !ctx.arena.obstacles.some(
          (obs) =>
            !obs.jumpable && circleIntersectsRect({ x: px, y: py }, PLAYER_RADIUS * 0.92, obs)
        );
      };
      if (!isDirClear(desiredAngle)) {
        const offsets = [
          clone.flankSign * 0.65,
          -clone.flankSign * 0.65,
          clone.flankSign * 1.25,
          -clone.flankSign * 1.25,
          Math.PI,
        ];
        for (const off of offsets) {
          const cand = normalizeAngle(desiredAngle + off);
          if (isDirClear(cand)) {
            moveAngle = cand;
            break;
          }
        }
      }

      // Smooth facing turn toward opponent when close, or toward movement direction when closing in
      const faceTarget = dist < ctx.config.meleeRange * 1.65 ? dirToOpp : moveAngle;
      const angDiff = normalizeAngle(faceTarget - cs.facingAngle);
      const maxTurn = 11 * dt;
      cs.facingAngle = normalizeAngle(
        cs.facingAngle + Math.max(-maxTurn, Math.min(maxTurn, angDiff))
      );

      // Move toward target unless already right inside ideal claw-swipe sweet spot
      const idealStop = ctx.config.meleeRange * 0.64;
      if (dist > idealStop) {
        cs.selfVel.x = Math.cos(moveAngle) * maxSpd;
        cs.selfVel.y = Math.sin(moveAngle) * maxSpd;
      } else {
        // Slight strafe around the opponent in close quarters
        const strafeAng = normalizeAngle(dirToOpp + clone.flankSign * (Math.PI / 2));
        cs.selfVel.x = Math.cos(strafeAng) * maxSpd * 0.48;
        cs.selfVel.y = Math.sin(strafeAng) * maxSpd * 0.48;
      }

      // Simple jump onto jumpable furniture if opponent is elevated or a sofa/table sits directly ahead
      if (cs.jumpPhase === 'grounded' && cs.jumpCooldownTimer <= 0 && cs.z <= cs.groundZ + 2) {
        const aheadPos = {
          x: cs.pos.x + Math.cos(moveAngle) * (PLAYER_RADIUS + 24),
          y: cs.pos.y + Math.sin(moveAngle) * (PLAYER_RADIUS + 24),
        };
        const aheadSurf = getJumpableSurfaceAt(ctx.arena, aheadPos, 4);
        if (aheadSurf > cs.z + 10 || (opp.z > cs.z + 20 && dist < 170)) {
          cs.jumpPhase = 'airborne';
          cs.vz = ctx.config.jumpVelocity;
          cs.jumpCooldownTimer = Math.max(0.55, ctx.config.jumpCooldown * 2.5);
          cs.jumpAirDuration =
            (2 * ctx.config.jumpVelocity) / Math.max(400, ctx.config.jumpGravity);
          cs.jumpAirElapsed = 0;
          ctx.emit({ type: 'jump', player: cs, burst: false });
        }
      }

      // Attack with Paw Swipe when in range & facing opponent!
      if (
        cs.meleePhase === 'idle' &&
        cs.meleeCooldownTimer <= 0 &&
        dist - opp.radius <= ctx.config.meleeRange * 0.96 &&
        Math.abs(opp.z - cs.z) <= MELEE_MAX_VERTICAL_DIFF &&
        Math.abs(normalizeAngle(dirToOpp - cs.facingAngle)) <=
          ((ctx.config.meleeAngle * Math.PI) / 180) * 0.55
      ) {
        cs.meleePhase = 'windup';
        cs.meleePhaseTimer = MELEE_STARTUP_DURATION;
        cs.meleeCooldownTimer = ctx.config.meleeCooldown * SHADOW_CLONES.cloneCooldownScale;
        cs.meleeHitDealt = false;
        const arcRad = (ctx.config.meleeAngle * Math.PI) / 180;
        ctx.emit({
          type: 'melee-swing',
          attacker: cs,
          cloneId: clone.id,
          kind: 'claw',
          arcRad,
          range: ctx.config.meleeRange,
        });
      }
    } else {
      cs.selfVel.x *= Math.exp(-10 * dt);
      cs.selfVel.y *= Math.exp(-10 * dt);
    }

    // Decay knockback & integrate position
    const kbDamp = Math.exp(-7.5 * dt);
    cs.knockbackVel.x *= kbDamp;
    cs.knockbackVel.y *= kbDamp;
    cs.vel.x = cs.selfVel.x + cs.knockbackVel.x;
    cs.vel.y = cs.selfVel.y + cs.knockbackVel.y;
    cs.pos.x += cs.vel.x * dt;
    cs.pos.y += cs.vel.y * dt;

    // Vertical jump & gravity integration
    const surfZ = getJumpableSurfaceAt(ctx.arena, cs.pos, JUMP_SUPPORT_EDGE_PAD);
    cs.groundZ = surfZ;
    if (cs.jumpPhase === 'airborne' || cs.z > surfZ + 0.5) {
      cs.jumpAirElapsed += dt;
      cs.vz -= ctx.config.jumpGravity * dt;
      cs.z += cs.vz * dt;
      if (cs.z <= surfZ && cs.vz <= 0) {
        cs.z = surfZ;
        cs.vz = 0;
        cs.jumpPhase = 'land';
        cs.jumpLandTimer = JUMP_LAND_DURATION;
      }
    } else {
      cs.z = surfZ;
      cs.vz = 0;
    }

    // Arena boundary & obstacle collisions
    const wallPad = cs.radius + 4;
    cs.pos.x = Math.max(wallPad, Math.min(ctx.arena.width - wallPad, cs.pos.x));
    cs.pos.y = Math.max(wallPad, Math.min(ctx.arena.height - wallPad, cs.pos.y));
    for (let pass = 0; pass < 2; pass++) {
      let passHit = false;
      for (const obs of ctx.arena.obstacles) {
        if (
          obs.jumpable &&
          obs.surfaceHeight !== undefined &&
          cs.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN
        ) {
          continue;
        }
        if (
          resolveCatRectCollision(
            cs.pos,
            cs.vel,
            cs.radius,
            cs.facingAngle,
            CAT_HEAD_COLLISION_OFFSET,
            CAT_HEAD_COLLISION_RADIUS,
            obs
          )
        ) {
          passHit = true;
        }
      }
      if (!passHit) break;
    }

    // Evaluate clone active Paw Swipe hit on opponent!
    if (
      hasOpp &&
      cs.meleePhase === 'active' &&
      !cs.meleeHitDealt &&
      ctx.isMeleeInConeAndLOS(cs, opp)
    ) {
      cs.meleeHitDealt = true;
      const dx = opp.pos.x - cs.pos.x;
      const dy = opp.pos.y - cs.pos.y;
      const dist = Math.hypot(dx, dy);
      const kbX = dist > 1 ? dx / dist : Math.cos(cs.facingAngle);
      const kbY = dist > 1 ? dy / dist : Math.sin(cs.facingAngle);
      const dmg = Math.max(0, ctx.config.shadowCloneDamage) * effScale;
      const kb = ctx.config.meleeKnockback * SHADOW_CLONES.cloneKnockbackScale;
      opp.hitstunTimer = Math.max(opp.hitstunTimer, SHADOW_CLONES.cloneHitstun);
      ctx.damagePlayer(opp, dmg, kbX * kb, kbY * kb, 'shadow-clone', owner, {
        nx: kbX,
        ny: kbY,
        claw: true,
      });
      ctx.triggerCombatHitstop(MELEE_HITSTOP_HIT * 0.65);
    }
  }

  // Soft body separation so the 3 Yolos (real + 2 clones) and opponent never stack on one spot
  for (let i = 0; i < ctx.shadowClones.length; i++) {
    const a = ctx.shadowClones[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < ctx.shadowClones.length; j++) {
      const b = ctx.shadowClones[j];
      if (!b.alive) continue;
      if (Math.abs(a.state.z - b.state.z) >= JUMP_OVER_CAT_CLEARANCE) continue;
      const dx = b.state.pos.x - a.state.pos.x;
      const dy = b.state.pos.y - a.state.pos.y;
      const minD = a.state.radius + b.state.radius;
      const dSq = dx * dx + dy * dy;
      if (dSq > 1e-4 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.5;
        const nx = dx / d;
        const ny = dy / d;
        a.state.pos.x -= nx * push;
        a.state.pos.y -= ny * push;
        b.state.pos.x += nx * push;
        b.state.pos.y += ny * push;
      }
    }
    for (const p of ctx.players) {
      if (p.hp <= 0 || Math.abs(a.state.z - p.z) >= JUMP_OVER_CAT_CLEARANCE) continue;
      const dx = a.state.pos.x - p.pos.x;
      const dy = a.state.pos.y - p.pos.y;
      const minD = a.state.radius + p.radius;
      const dSq = dx * dx + dy * dy;
      if (dSq > 1e-4 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = minD - d;
        const nx = dx / d;
        const ny = dy / d;
        // Clone yields more so real players never feel unfairly body-blocked by decoys
        a.state.pos.x += nx * push * 0.85;
        a.state.pos.y += ny * push * 0.85;
        p.pos.x -= nx * push * 0.15;
        p.pos.y -= ny * push * 0.15;
      }
    }
  }

  ctx.shadowClones = ctx.shadowClones.filter((c) => c.alive);

  // If all of an owner's Shadow Clones were popped, end the skill early so the lights come back up!
  for (const p of ctx.players) {
    if (p.skillActive === 'shadow-clones') {
      const remaining = ctx.shadowClones.some((c) => c.ownerId === p.id && c.alive);
      if (!remaining) {
        endSkill(ctx, p);
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Didi's Space Heater
// -----------------------------------------------------------------------------

function updateSpaceHeaterCast(ctx: CoreContext, p: PlayerState): void {
  const S = SPACE_HEATER;
  if (ctx.heaterPlaceDone[p.id] || p.skillTimer < S.clickAt) return;
  ctx.heaterPlaceDone[p.id] = true;

  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);
  const margin = 24;
  let pos: Vec2 = {
    x: Math.max(margin, Math.min(ctx.arena.width - margin, p.pos.x + fx * S.placeOffset)),
    y: Math.max(margin, Math.min(ctx.arena.height - margin, p.pos.y + fy * S.placeOffset)),
  };
  // Never clip into non-jumpable solid walls/consoles; fall back to Didi's own spot if blocked
  const hitsSolidWall = ctx.arena.obstacles.some(
    (obs) => !obs.jumpable && circleIntersectsRect(pos, 16, obs)
  );
  if (hitsSolidWall) {
    pos = { x: p.pos.x, y: p.pos.y };
  }
  const z = getJumpableSurfaceAt(ctx.arena, pos, 0);

  // Retire any older heater owned by this same cat so each cat has at most `maxPerOwner`
  const own = ctx.spaceHeaters.filter(
    (h) => h.ownerId === p.id && h.duration - h.timer > S.coolDownTime
  );
  if (own.length >= S.maxPerOwner) {
    const oldest = own.reduce((a, b) => (a.timer > b.timer ? a : b));
    oldest.duration = oldest.timer + S.coolDownTime * 0.4;
  }

  ctx.spaceHeaters.push({
    id: ctx.allocEntityId(),
    ownerId: p.id,
    pos,
    z,
    facingAngle: p.facingAngle,
    radius: Math.max(40, ctx.config.spaceHeaterRadius),
    timer: 0,
    duration: Math.max(2, ctx.config.spaceHeaterDuration),
  });

  ctx.emit({ type: 'space-heater-place', caster: p, pos, z });
}

export function updateSpaceHeaterTimers(ctx: CoreContext, dt: number): void {
  if (ctx.spaceHeaters.length === 0) return;
  for (const h of ctx.spaceHeaters) h.timer += dt;
  ctx.spaceHeaters = ctx.spaceHeaters.filter((h) => h.timer < h.duration);
}

/**
 * Restores HP and Energy continuously to Didi and any living teammate standing inside her
 * Space Heater circle. Opponents can freely push in and fight, receiving zero warmth benefits.
 */
export function applySpaceHeaterWarmth(ctx: CoreContext, dt: number): void {
  const S = SPACE_HEATER;
  const healRate = Math.max(0, ctx.config.spaceHeaterHealRate);
  const energyRate = Math.max(0, ctx.config.spaceHeaterEnergyRate);

  for (const p of ctx.players) {
    p.heaterWarmTimer = Math.max(0, p.heaterWarmTimer - dt);
    if (ctx.spaceHeaters.length === 0 || p.hp <= 0) {
      ctx.heaterPulseTimer[p.id] = 0;
      continue;
    }

    let activeHeater: SpaceHeaterEntity | null = null;
    for (const h of ctx.spaceHeaters) {
      const owner = ctx.players[h.ownerId];
      // Ally-only: Didi herself or any teammate (`!areEnemies(owner, p)`). Enemies get nothing!
      if (h.ownerId !== p.id && (!owner || ctx.areEnemies(owner, p))) continue;
      if (Math.abs(p.z - h.z) > S.verticalReach) continue;
      const reach = h.radius + p.radius * S.bodyOverlap;
      if (Math.hypot(p.pos.x - h.pos.x, p.pos.y - h.pos.y) <= reach) {
        activeHeater = h;
        break;
      }
    }

    if (!activeHeater) {
      ctx.heaterPulseTimer[p.id] = 0;
      continue;
    }

    p.heaterWarmTimer = 0.24;
    let gainedAny = false;
    if (healRate > 0 && p.hp < p.maxHp) {
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + healRate * dt);
      const healed = p.hp - before;
      if (healed > 0) {
        p.heaterHealedTotal += healed;
        gainedAny = true;
      }
    }
    if (energyRate > 0 && p.energy < p.maxEnergy) {
      const before = p.energy;
      p.energy = Math.min(p.maxEnergy, p.energy + energyRate * dt);
      if (p.energy > before) gainedAny = true;
    }

    ctx.heaterPulseTimer[p.id] -= dt;
    if (ctx.heaterPulseTimer[p.id] <= 0) {
      ctx.heaterPulseTimer[p.id] = S.pulseInterval;
      if (gainedAny) {
        p.heaterPulseCount += 1;
      }
      ctx.emit({ type: 'space-heater-pulse', player: p, gainedAny });
    }
  }
}

// -----------------------------------------------------------------------------
// Hana's Laser Pointer
// -----------------------------------------------------------------------------

function laserSurfaceZ(ctx: CoreContext, pt: Vec2): number {
  return getJumpableSurfaceAt(ctx.arena, pt, 0);
}

/** Whether the dot is up on a wall / solid furniture face, where no cat can actually reach it */
export function laserDotOnSolid(ctx: CoreContext, pt: Vec2): boolean {
  return ctx.arena.obstacles.some(
    (obs) =>
      !obs.jumpable && pt.x > obs.x && pt.x < obs.x + obs.w && pt.y > obs.y && pt.y < obs.y + obs.h
  );
}

function clampLaserDot(ctx: CoreContext, p: PlayerState): void {
  const m = 10;
  const d = p.laserDot;
  const cx = Math.max(m, Math.min(ctx.arena.width - m, d.x));
  const cy = Math.max(m, Math.min(ctx.arena.height - m, d.y));
  if (cx !== d.x) {
    p.laserDotVel.x = 0;
    ctx.laserFlickVel[p.id].x = 0;
  }
  if (cy !== d.y) {
    p.laserDotVel.y = 0;
    ctx.laserFlickVel[p.id].y = 0;
  }
  d.x = cx;
  d.y = cy;
}

function initLaserPointer(ctx: CoreContext, p: PlayerState): void {
  const L = LASER_POINTER;
  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);
  p.laserDot = { x: p.pos.x + fx * L.spawnDist, y: p.pos.y + fy * L.spawnDist };
  p.laserDotVel = { x: 0, y: 0 };
  p.laserFlickCooldown = 0;
  ctx.laserFlickVel[p.id] = { x: 0, y: 0 };
  ctx.laserSteerAngle[p.id] = p.facingAngle;
  ctx.laserClickOnDone[p.id] = false;
  ctx.laserClickOffDone[p.id] = false;
  clampLaserDot(ctx, p);
  p.laserDotZ = laserSurfaceZ(ctx, p.laserDot);
}

function readLaserSteer(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): Vec2 {
  let v: Vec2;
  if (frame.directMoveVector !== undefined) {
    v = frame.directMoveVector ?? { x: 0, y: 0 };
  } else if (frame.aimVector) {
    v = frame.aimVector;
  } else {
    if (frame.angularVelocity !== undefined) {
      ctx.laserSteerAngle[p.id] = normalizeAngle(
        ctx.laserSteerAngle[p.id] + frame.angularVelocity * dt
      );
    }
    const ratio =
      frame.gestureSpeedRatio !== undefined
        ? frame.gestureSpeedRatio
        : frame.gestureMoveSpeed !== undefined
          ? frame.gestureMoveSpeed / Math.max(1, ctx.config.maxSpeed)
          : frame.moveTaps > 0
            ? 1
            : 0;
    const k = Math.min(1, Math.max(0, ratio));
    v = { x: Math.cos(ctx.laserSteerAngle[p.id]) * k, y: Math.sin(ctx.laserSteerAngle[p.id]) * k };
  }
  const len = Math.hypot(v.x, v.y);
  return len > 1 ? { x: v.x / len, y: v.y / len } : v;
}

function updateLaserPointer(
  ctx: CoreContext,
  p: PlayerState,
  frame: PlayerControlFrame,
  dt: number
): void {
  const L = LASER_POINTER;
  const beats = laserBeats(p.skillTimer, p.skillDuration);
  p.laserFlickCooldown = Math.max(0, p.laserFlickCooldown - dt);

  // Click on: the dot zips out of the tip
  if (!ctx.laserClickOnDone[p.id] && p.skillTimer >= L.introEnd - 0.04) {
    ctx.laserClickOnDone[p.id] = true;
    p.laserDotVel.x = Math.cos(p.facingAngle) * 260;
    p.laserDotVel.y = Math.sin(p.facingAngle) * 260;
    ctx.emit({ type: 'laser-click', caster: p, dotPos: p.laserDot, dotZ: p.laserDotZ, on: true });
  }
  // Click off: the dot winks out and every chaser is left wondering where it went
  if (!ctx.laserClickOffDone[p.id] && p.skillTimer >= p.skillDuration - L.outroLen) {
    ctx.laserClickOffDone[p.id] = true;
    ctx.emit({ type: 'laser-click', caster: p, dotPos: p.laserDot, dotZ: p.laserDotZ, on: false });
    releaseLaserVictims(ctx, p);
  }
  if (!beats.live) return;

  // Steering: the dot eases toward the stick's velocity (quick, but readable)
  const steer = readLaserSteer(ctx, p, frame, dt);
  const maxV = Math.max(60, ctx.config.laserDotSpeed);
  const k = 1 - Math.exp(-L.dotAccel * dt);
  p.laserDotVel.x += (steer.x * maxV - p.laserDotVel.x) * k;
  p.laserDotVel.y += (steer.y * maxV - p.laserDotVel.y) * k;

  // Flick (Paw): a quick zip ahead
  const flick = ctx.laserFlickVel[p.id];
  if (frame.meleePressed && p.laserFlickCooldown <= 0) {
    const sl = Math.hypot(steer.x, steer.y);
    const vl = Math.hypot(p.laserDotVel.x, p.laserDotVel.y);
    const dir =
      sl > 0.2
        ? { x: steer.x / sl, y: steer.y / sl }
        : vl > 20
          ? { x: p.laserDotVel.x / vl, y: p.laserDotVel.y / vl }
          : { x: Math.cos(p.facingAngle), y: Math.sin(p.facingAngle) };
    flick.x = dir.x * L.flickSpeed;
    flick.y = dir.y * L.flickSpeed;
    p.laserFlickCooldown = L.flickCooldown;
    p.laserFlickCount += 1;
    ctx.emit({ type: 'laser-flick', caster: p, dotPos: p.laserDot });
  }
  const fDecay = Math.exp(-L.flickDecay * dt);
  flick.x *= fDecay;
  flick.y *= fDecay;

  p.laserDot.x += (p.laserDotVel.x + flick.x) * dt;
  p.laserDot.y += (p.laserDotVel.y + flick.y) * dt;
  clampLaserDot(ctx, p);
  p.laserDotZ = laserSurfaceZ(ctx, p.laserDot);

  // She keeps the pointer (and her eyes) on the dot
  const want = Math.atan2(p.laserDot.y - p.pos.y, p.laserDot.x - p.pos.x);
  const diff = normalizeAngle(want - p.facingAngle);
  p.facingAngle = normalizeAngle(p.facingAngle + diff * Math.min(1, dt * L.turnRate));

  // Hook every enemy that can see the dot close by
  const R = Math.max(40, ctx.config.laserHookRadius);
  for (const o of ctx.players) {
    if (
      o === p ||
      !ctx.areEnemies(p, o) ||
      o.hp <= 0 ||
      o.laserHookedBy !== null ||
      o.laserImmuneTimer > 0 ||
      isSkillImmuneToLaser(o) ||
      o.skillPending ||
      o.bunnyGrabbedBy !== null
    ) {
      continue;
    }
    if (Math.abs(o.z - p.laserDotZ) > L.verticalReach) continue;
    if (Math.hypot(o.pos.x - p.laserDot.x, o.pos.y - p.laserDot.y) - o.radius > R) continue;
    const blocked = ctx.arena.obstacles.some(
      (obs) => !obs.jumpable && segmentIntersectsRect(o.pos, p.laserDot, obs)
    );
    if (blocked) continue;
    hookLaser(ctx, o, p);
  }
}

function hookLaser(ctx: CoreContext, o: PlayerState, hunter: PlayerState): void {
  o.laserHookedBy = hunter.id;
  o.laserStruggle = 0;
  o.laserRunUp = 0;
  o.laserDazeTimer = 0;
  o.laserPounceT = -1;
  o.laserPounceRest = 0;
  o.laserLostTimer = 0;
  o.laserHookCount += 1;
  ctx.interruptRevive(o, true);
  // Drop pending inputs so losing control never counts as a release.
  if (o.meleePhase === 'windup') {
    o.meleePhase = 'idle';
    o.meleePhaseTimer = 0;
  }
  o.dashTimer = 0;
  o.isEating = false;
  o.eatingTreatId = null;
  o.eatingFeeder = false;
  ctx.stopHealing(o);
  o.springHoldTime = 0;
  o.springAim = null;
  ctx.clearAimState(o);
  o.skillPending = false;
  o.skillChargeTimer = 0;
  ctx.emit({ type: 'laser-hooked', victim: o });
}

/** Let go of the dot: `mashed` = fought free (short immunity), otherwise the light just went out. */
export function unhookLaser(ctx: CoreContext, o: PlayerState, mashed: boolean): void {
  if (o.laserHookedBy === null) return;
  o.laserHookedBy = null;
  o.laserStruggle = 0;
  o.laserDazeTimer = 0;
  o.laserPounceT = -1;
  o.laserRunUp = 0;
  if (mashed && o.hp > 0) {
    o.laserImmuneTimer = LASER_POINTER.immuneTime;
    o.laserFreeCount += 1;
    ctx.emit({ type: 'laser-free', victim: o });
  }
}

/** The light went out: chasers stand there going "where'd it go?!" for a moment. */
function releaseLaserVictims(ctx: CoreContext, p: PlayerState): void {
  for (const o of ctx.players) {
    if (o.laserHookedBy !== p.id) continue;
    unhookLaser(ctx, o, false);
    if (o.hp > 0) o.laserLostTimer = LASER_POINTER.lostTime;
  }
}

/**
 * A hooked cat's controls this frame (null = not hooked, use the player's own input):
 * unbreakable red-dot trance, post-crash daze (then wakes up free), sprint at the dot,
 * hop furniture after it, wiggle & pounce.
 */
export function updateLaserVictim(
  ctx: CoreContext,
  p: PlayerState,
  _raw: PlayerControlFrame,
  dt: number
): PlayerControlFrame | null {
  const L = LASER_POINTER;
  p.laserImmuneTimer = Math.max(0, p.laserImmuneTimer - dt);
  // Seeing stars after a wall crash (keeps the cat briefly dazed even after snapping out of the trance)
  if (p.laserDazeTimer > 0) {
    p.laserDazeTimer = Math.max(0, p.laserDazeTimer - dt);
    p.laserRunUp = 0;
    if (p.hp <= 0) return null;
    return NEUTRAL_FRAME;
  }
  if (p.laserHookedBy === null) {
    if (p.laserLostTimer <= 0) return null;
    p.laserLostTimer = Math.max(0, p.laserLostTimer - dt);
    if (p.hp <= 0) return null;
    // Looking around for the vanished dot
    p.facingAngle = normalizeAngle(p.facingAngle + Math.sin(ctx.simTime * 7 + p.id) * dt * 3.2);
    return NEUTRAL_FRAME;
  }
  const hunter = ctx.players[p.laserHookedBy];
  if (!hunter || hunter.hp <= 0 || hunter.skillActive !== 'laser-pointer' || p.hp <= 0) {
    unhookLaser(ctx, p, false);
    return null;
  }

  // Chasing the red dot relentlessly exhausts the hooked cat's Energy
  const drainRate = Math.max(0, ctx.config.laserEnergyDrainRate);
  if (drainRate > 0 && p.energy > 0) {
    p.energy = Math.max(0, p.energy - drainRate * dt);
    ctx.emit({ type: 'laser-drain-sweat', victim: p, dt });
  }

  const dot = hunter.laserDot;
  const dx = dot.x - p.pos.x;
  const dy = dot.y - p.pos.y;
  const d = Math.hypot(dx, dy);
  const dir =
    d > 1e-3
      ? { x: dx / d, y: dy / d }
      : { x: Math.cos(p.facingAngle), y: Math.sin(p.facingAngle) };

  // Run-up: how long it's been sprinting flat out (a crash needs a proper run-up)
  const chaseSpeed =
    ctx.getPlayerStats(p).maxSpeed * ctx.getEffectiveStatScale(p) * L.chaseSpeedScale;
  const speed = Math.hypot(p.vel.x, p.vel.y);
  p.laserRunUp = speed >= chaseSpeed * 0.5 ? p.laserRunUp + dt : 0;

  const chaseFrame = (move: Vec2 | null, jump = false): PlayerControlFrame => ({
    ...NEUTRAL_FRAME,
    aimVector: dir,
    directMoveVector: move,
    jumpPressed: jump,
  });

  // Mid-pounce: wiggle, then leap and slap both paws down
  if (p.laserPounceT >= 0) {
    const before = p.laserPounceT / L.pounceDur;
    p.laserPounceT += dt;
    const u = p.laserPounceT / L.pounceDur;
    if (before < L.pounceSlapAt && u >= L.pounceSlapAt) {
      p.laserPounceCount += 1;
      const onIt = d < L.pounceRange * 0.8;
      ctx.emit({
        type: 'laser-pounce',
        victim: p,
        dotPos: dot,
        dotZ: hunter.laserDotZ,
        onDot: onIt,
      });
    }
    if (u >= 1) {
      p.laserPounceT = -1;
      p.laserPounceRest = L.pounceRest;
    }
    const leap = pounceBeats(Math.min(0.999, u)).leap;
    return chaseFrame(leap > 0.2 ? { x: dir.x * 0.75, y: dir.y * 0.75 } : null);
  }
  p.laserPounceRest = Math.max(0, p.laserPounceRest - dt);

  // Dot up on a wall / solid furniture: no slowing down, just charge straight at it
  if (laserDotOnSolid(ctx, dot)) return chaseFrame(dir);
  // Cruising Roomba can't jump or quadruped-pounce; it just drives straight after the dot
  if (p.skillActive === 'roomba-ride') {
    const mag = d < L.pounceRange ? Math.max(0, Math.min(1, d / L.pounceRange)) : 1;
    return chaseFrame({ x: dir.x * mag, y: dir.y * mag }, false);
  }
  const grounded = p.jumpPhase === 'grounded' || p.jumpPhase === 'land';
  const sameLevel = Math.abs(p.z - hunter.laserDotZ) < 14;
  if (d < L.pounceRange && sameLevel && grounded && p.laserPounceRest <= 0) {
    p.laserPounceT = 0;
    return chaseFrame(null);
  }
  // Hop up onto (or down off) the furniture the dot is on
  const hop = !sameLevel && d < L.hopRange && grounded && p.jumpCooldownTimer <= 0;
  // Settle onto the dot instead of overshooting it
  const mag = d < L.pounceRange ? Math.max(0, Math.min(1, d / L.pounceRange)) : 1;
  return chaseFrame({ x: dir.x * mag, y: dir.y * mag }, hop);
}

/** A hooked cat that hits a wall / solid furniture at a full sprint crashes into it. */
export function checkLaserCrash(
  ctx: CoreContext,
  p: PlayerState,
  vxBefore: number,
  vyBefore: number
): void {
  const L = LASER_POINTER;
  if (p.laserHookedBy === null || p.laserDazeTimer > 0 || p.hp <= 0 || p.laserRunUp < L.crashRunUp) {
    return;
  }
  const chaseSpeed =
    ctx.getPlayerStats(p).maxSpeed * ctx.getEffectiveStatScale(p) * L.chaseSpeedScale;
  const lost = Math.hypot(vxBefore - p.vel.x, vyBefore - p.vel.y);
  if (lost < chaseSpeed * L.crashImpactFrac) return;
  const hunter = ctx.players[p.laserHookedBy];
  const severity = Math.max(0.6, Math.min(1, lost / Math.max(1, chaseSpeed)));
  const inSpeed = Math.hypot(vxBefore, vyBefore) || 1;
  const bounce = 170;
  p.laserDazeTimer = L.crashDaze;
  p.laserRunUp = 0;
  p.laserPounceT = -1;
  p.laserCrashCount += 1;
  p.hitstunTimer = Math.max(p.hitstunTimer, L.crashDaze);
  // One solid wall-crash snaps the victim out of the trance once the brief daze ends
  const remLaser =
    hunter && hunter.skillActive === 'laser-pointer'
      ? Math.max(L.immuneTime, hunter.skillDuration - hunter.skillTimer + 0.1)
      : L.immuneTime;
  p.laserHookedBy = null;
  p.laserStruggle = 0;
  p.laserImmuneTimer = Math.max(p.laserImmuneTimer, remLaser);
  const hpBefore = p.hp;
  ctx.damagePlayer(
    p,
    Math.max(0, ctx.config.laserCrashDamage) * severity,
    (-vxBefore / inSpeed) * bounce,
    (-vyBefore / inSpeed) * bounce,
    'laser-crash',
    hunter
  );
  if (hunter) {
    hunter.skillDamageDealt[p.id] = (hunter.skillDamageDealt[p.id] ?? 0) + (hpBefore - p.hp);
  }
  const at = {
    x: p.pos.x + (vxBefore / inSpeed) * p.radius,
    y: p.pos.y + (vyBefore / inSpeed) * p.radius,
  };
  ctx.emit({ type: 'laser-crash', victim: p, wallPos: at });
}

// -----------------------------------------------------------------------------
// Coco's Bunny Kick
// -----------------------------------------------------------------------------

function findBunnyKickTarget(ctx: CoreContext, p: PlayerState): PlayerState | null {
  const maxRange = Math.max(80, ctx.config.bunnyKickRange);
  let best: PlayerState | null = null;
  let bestDist = Infinity;
  for (const o of ctx.players) {
    if (o === p || !ctx.areEnemies(p, o) || o.hp <= 0) continue;
    if (o.bunnyGrabbedBy !== null) continue;
    if (
      o.skillActive === 'bunny-kick' &&
      (o.bunnyKickPhase === 'kick' || o.bunnyKickPhase === 'launch')
    ) {
      continue;
    }
    if (Math.abs(o.z - p.z) > BUNNY_KICK.verticalLockReach) continue;
    const dist = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
    if (dist > maxRange + o.radius) continue;
    const blocked = ctx.arena.obstacles.some(
      (obs) => !obs.jumpable && segmentIntersectsRect(p.pos, o.pos, obs)
    );
    if (blocked) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = o;
    }
  }
  return best;
}

function clampOutsideSolid(ctx: CoreContext, pt: Vec2, radius: number): Vec2 {
  const out = {
    x: Math.max(radius, Math.min(ctx.arena.width - radius, pt.x)),
    y: Math.max(radius, Math.min(ctx.arena.height - radius, pt.y)),
  };
  const zeroVel = { x: 0, y: 0 };
  for (const obs of ctx.arena.obstacles) {
    if (!obs.jumpable) resolveCircleRectCollision(out, zeroVel, radius, obs);
  }
  out.x = Math.max(radius, Math.min(ctx.arena.width - radius, out.x));
  out.y = Math.max(radius, Math.min(ctx.arena.height - radius, out.y));
  return out;
}

function initBunnyKick(ctx: CoreContext, p: PlayerState): void {
  const target = findBunnyKickTarget(ctx, p);
  p.bunnyKickPhase = 'wiggle';
  p.bunnyKickPhaseTimer = 0;
  p.bunnyKickTarget = target ? target.id : null;
  p.jumpPhase = 'grounded';
  p.jumpCrouchTimer = 0;
  p.vz = 0;

  let aimPos: Vec2;
  let aimZ = p.groundZ;
  if (target) {
    const dx = target.pos.x - p.pos.x;
    const dy = target.pos.y - p.pos.y;
    if (Math.hypot(dx, dy) > 2) p.facingAngle = Math.atan2(dy, dx);
    aimPos = { x: target.pos.x, y: target.pos.y };
    aimZ = target.groundZ;
  } else {
    const rawAim = {
      x: p.pos.x + Math.cos(p.facingAngle) * BUNNY_KICK.whiffLungeDist,
      y: p.pos.y + Math.sin(p.facingAngle) * BUNNY_KICK.whiffLungeDist,
    };
    aimPos = clampOutsideSolid(ctx, rawAim, p.radius);
    aimZ = getJumpableSurfaceAt(ctx.arena, aimPos, JUMP_SUPPORT_EDGE_PAD);
  }

  ctx.bunnyState[p.id] = {
    startPos: { x: p.pos.x, y: p.pos.y },
    startZ: p.z,
    aimPos,
    aimZ,
    kicksDone: 0,
    kickDur: Math.max(0.5, ctx.config.bunnyKickDuration),
    launchFired: false,
    reboundDir: { x: -Math.cos(p.facingAngle), y: -Math.sin(p.facingAngle) },
    whiffWhooshesDone: 0,
  };
}

function releaseBunnyKick(ctx: CoreContext, p: PlayerState): void {
  for (const o of ctx.players) {
    if (o.bunnyGrabbedBy === p.id) o.bunnyGrabbedBy = null;
  }
  p.bunnyKickPhase = 'none';
  p.bunnyKickPhaseTimer = 0;
  p.bunnyKickTarget = null;
  ctx.bunnyState[p.id] = null;
}

function enterBunnyWhiff(
  ctx: CoreContext,
  p: PlayerState,
  st: BunnyKickRuntimeState
): void {
  p.bunnyKickPhase = 'whiff';
  p.bunnyKickPhaseTimer = 0;
  p.bunnyKickTarget = null;
  p.bunnyKickWhiffCount += 1;
  st.whiffWhooshesDone = 0;
  p.groundZ = getJumpableSurfaceAt(ctx.arena, p.pos, JUMP_SUPPORT_EDGE_PAD);
  p.z = p.groundZ;
  p.vz = 0;
  p.skillDuration = p.skillTimer + BUNNY_KICK.whiffDur + BUNNY_KICK.recoverDur;
  ctx.emit({ type: 'bunny-whiff', player: p });
}

function updateBunnyKick(ctx: CoreContext, p: PlayerState, dt: number): void {
  const st = ctx.bunnyState[p.id];
  if (!st) {
    endSkill(ctx, p);
    return;
  }
  const B = BUNNY_KICK;
  p.bunnyKickPhaseTimer += dt;
  const pt = p.bunnyKickPhaseTimer;

  if (p.bunnyKickPhase === 'wiggle') {
    // Keep tracking target direction during the coiled butt-wiggle telegraph
    const target = p.bunnyKickTarget !== null ? ctx.players[p.bunnyKickTarget] : null;
    if (target && target.hp > 0 && target.bunnyGrabbedBy === null) {
      const dx = target.pos.x - p.pos.x;
      const dy = target.pos.y - p.pos.y;
      if (Math.hypot(dx, dy) > 2) p.facingAngle = Math.atan2(dy, dx);
      st.aimPos = { x: target.pos.x, y: target.pos.y };
      st.aimZ = target.groundZ;
    }
    ctx.emit({ type: 'bunny-wiggle-dust', player: p, dt });
    if (pt >= B.wiggleDur) {
      st.startPos = { x: p.pos.x, y: p.pos.y };
      st.startZ = p.z;
      p.bunnyKickPhase = 'pounce';
      p.bunnyKickPhaseTimer = 0;
      ctx.emit({ type: 'bunny-pounce', player: p });
    }
    return;
  }

  if (p.bunnyKickPhase === 'pounce') {
    const u = Math.min(1, pt / B.pounceDur);
    const target = p.bunnyKickTarget !== null ? ctx.players[p.bunnyKickTarget] : null;
    // Track live target only during early liftoff (first 20%), then commit ballistically so a Dash can dodge
    if (target && target.hp > 0 && u < 0.2) {
      const blocked = ctx.arena.obstacles.some(
        (obs) => !obs.jumpable && segmentIntersectsRect(st.startPos, target.pos, obs)
      );
      if (!blocked) {
        st.aimPos.x += (target.pos.x - st.aimPos.x) * Math.min(1, dt * 16);
        st.aimPos.y += (target.pos.y - st.aimPos.y) * Math.min(1, dt * 16);
        st.aimZ = target.groundZ;
      }
    }

    // Smooth ease-out from 0 -> 1 across the pounce (avoids an instant frame-1 snap)
    const ease = 1 - (1 - u) * (1 - u);
    const nextPos = clampOutsideSolid(
      ctx,
      {
        x: st.startPos.x + (st.aimPos.x - st.startPos.x) * ease,
        y: st.startPos.y + (st.aimPos.y - st.startPos.y) * ease,
      },
      p.radius
    );
    const dx = st.aimPos.x - st.startPos.x;
    const dy = st.aimPos.y - st.startPos.y;
    if (Math.hypot(dx, dy) > 4) p.facingAngle = Math.atan2(dy, dx);
    p.pos.x = nextPos.x;
    p.pos.y = nextPos.y;
    const peakZ = Math.max(st.startZ, st.aimZ) + B.pounceArcHeight;
    const baseZ = st.startZ + (st.aimZ - st.startZ) * u;
    p.z = baseZ + 4 * u * (1 - u) * (peakZ - Math.max(st.startZ, st.aimZ) * 0.5 - baseZ * 0.5);

    // Check grab upon arrival (u >= 0.85) so a well-timed Dash after liftoff cleanly evades
    if (u >= 0.85) {
      let caught: PlayerState | null = null;
      if (target && target.hp > 0 && target.bunnyGrabbedBy === null && !target.skillPending) {
        const d = Math.hypot(target.pos.x - p.pos.x, target.pos.y - p.pos.y);
        if (d <= B.grabDist + target.radius * 0.45 && Math.abs(target.z - p.z) <= B.grabVerticalTol) {
          caught = target;
        }
      }
      // Also allow opportunistic grab of any enemy right at the landing spot
      if (!caught && u >= 0.9) {
        for (const o of ctx.players) {
          if (
            o === p ||
            !ctx.areEnemies(p, o) ||
            o.hp <= 0 ||
            o.bunnyGrabbedBy !== null ||
            o.skillPending
          ) {
            continue;
          }
          if (
            o.skillActive === 'bunny-kick' &&
            (o.bunnyKickPhase === 'kick' || o.bunnyKickPhase === 'launch')
          ) {
            continue;
          }
          const d = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
          if (d <= B.grabDist && Math.abs(o.z - p.z) <= B.grabVerticalTol) {
            caught = o;
            break;
          }
        }
      }

      if (caught) {
        // Latch on! Interrupt the victim and pull both snugly belly-to-belly on the victim's surface
        if (caught.laserHookedBy !== null) unhookLaser(ctx, caught, false);
        if (caught.meleePhase === 'windup') {
          caught.meleePhase = 'idle';
          caught.meleePhaseTimer = 0;
        }
        caught.dashTimer = 0;
        caught.isEating = false;
        caught.eatingTreatId = null;
        caught.eatingFeeder = false;
        ctx.stopHealing(caught);
        caught.springHoldTime = 0;
        caught.springAim = null;
        ctx.clearAimState(caught);
        caught.skillPending = false;
        caught.skillChargeTimer = 0;
        caught.jumpPhase = 'grounded';
        caught.vz = 0;
        caught.z = caught.groundZ;
        caught.vel.x = 0;
        caught.vel.y = 0;
        caught.selfVel.x = 0;
        caught.selfVel.y = 0;
        caught.knockbackVel.x = 0;
        caught.knockbackVel.y = 0;
        caught.bunnyGrabbedBy = p.id;
        caught.bunnyKickHitAge = 99;
        ctx.interruptRevive(caught, true);

        const gdx = caught.pos.x - p.pos.x;
        const gdy = caught.pos.y - p.pos.y;
        const dir = Math.hypot(gdx, gdy) > 2 ? Math.atan2(gdy, gdx) : p.facingAngle;
        p.facingAngle = dir;
        caught.facingAngle = normalizeAngle(dir + Math.PI);
        st.reboundDir = { x: -Math.cos(dir), y: -Math.sin(dir) };

        const spacing = B.grappleSpacing + Math.max(0, caught.radius - PLAYER_RADIUS) * 0.65;
        const desiredCoco = clampOutsideSolid(
          ctx,
          {
            x: caught.pos.x - Math.cos(dir) * spacing,
            y: caught.pos.y - Math.sin(dir) * spacing,
          },
          p.radius
        );
        p.pos.x = desiredCoco.x;
        p.pos.y = desiredCoco.y;
        p.groundZ = caught.groundZ;
        p.z = caught.groundZ;
        p.vz = 0;

        p.bunnyKickTarget = caught.id;
        p.bunnyKickPhase = 'kick';
        p.bunnyKickPhaseTimer = 0;
        st.kicksDone = 0;
        st.launchFired = false;
        p.skillDuration = p.skillTimer + st.kickDur + B.launchTotalDur + B.recoverDur;
        ctx.emit({ type: 'bunny-grab', caster: p, pos: caught.pos, z: caught.z });
        return;
      }
    }

    if (u >= 1) {
      enterBunnyWhiff(ctx, p, st);
    }
    return;
  }

  if (p.bunnyKickPhase === 'kick') {
    const victim = p.bunnyKickTarget !== null ? ctx.players[p.bunnyKickTarget] : null;
    if (!victim || victim.hp <= 0 || victim.bunnyGrabbedBy !== p.id) {
      p.bunnyKickPhase = 'recover';
      p.bunnyKickPhaseTimer = 0;
      p.skillDuration = p.skillTimer + B.recoverDur;
      return;
    }

    // Hold the victim snugly at Coco's belly while kicking
    const spacing = B.grappleSpacing + Math.max(0, victim.radius - PLAYER_RADIUS) * 0.65;
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    const holdPos = clampOutsideSolid(
      ctx,
      { x: p.pos.x + fx * spacing, y: p.pos.y + fy * spacing },
      victim.radius
    );
    victim.pos.x = holdPos.x;
    victim.pos.y = holdPos.y;
    victim.z = p.z;
    victim.groundZ = p.groundZ;
    victim.facingAngle = normalizeAngle(p.facingAngle + Math.PI);

    // Fire 6 rapid belly-kick damage ticks across the flurry
    const totalDmg = Math.max(0, ctx.config.bunnyKickDamage) * ctx.getEffectiveStatScale(p);
    const perKickDmg = (totalDmg * (1 - B.finisherDamageShare)) / B.kickCount;
    const stepDur = st.kickDur / (B.kickCount + 0.5);
    while (st.kicksDone < B.kickCount && pt >= (st.kicksDone + 0.65) * stepDur) {
      const idx = st.kicksDone;
      st.kicksDone += 1;
      p.bunnyKickCount += 1;
      victim.bunnyKickHitAge = 0;
      ctx.damagePlayer(victim, perKickDmg, 0, 0, 'bunny-kick', p);
      ctx.emit({ type: 'bunny-kick-hit', caster: p, victim, kickIndex: idx });
      if (victim.hp <= 0) {
        victim.bunnyGrabbedBy = null;
        p.bunnyKickPhase = 'recover';
        p.bunnyKickPhaseTimer = 0;
        p.skillDuration = p.skillTimer + B.recoverDur;
        return;
      }
    }

    if (pt >= st.kickDur) {
      p.bunnyKickPhase = 'launch';
      p.bunnyKickPhaseTimer = 0;
      st.launchFired = false;
    }
    return;
  }

  if (p.bunnyKickPhase === 'launch') {
    const victim = p.bunnyKickTarget !== null ? ctx.players[p.bunnyKickTarget] : null;
    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    if (!st.launchFired && pt >= B.launchCoilDur) {
      st.launchFired = true;
      if (victim && victim.hp > 0) {
        victim.bunnyGrabbedBy = null;
        victim.bunnyKickHitAge = 0;
        const totalDmg = Math.max(0, ctx.config.bunnyKickDamage) * ctx.getEffectiveStatScale(p);
        const finDmg = totalDmg * B.finisherDamageShare;
        const kb = B.launchKnockback;
        ctx.damagePlayer(victim, finDmg, fx * kb, fy * kb, 'bunny-kick', p);
        victim.hitstunTimer = Math.max(victim.hitstunTimer, B.launchStun);
        // Pop the victim airborne so they tumble backward across the room!
        if (victim.hp > 0 && !isPlantedNow(victim)) {
          victim.jumpPhase = 'airborne';
          victim.z = victim.groundZ + 2;
          victim.vz = B.launchVz;
          victim.jumpAirVel = { x: 0, y: 0 };
          victim.jumpAirDuration = 0.28;
          victim.jumpAirElapsed = 0;
          victim.jumpAirGravity = 0;
        }
        p.bunnyKickLaunchCount += 1;
        ctx.emit({ type: 'bunny-launch', caster: p, victim });
      }
    }
    if (st.launchFired) {
      // Small comedic backward rebound slide on Coco
      const reb = B.casterRebound * (1 - Math.min(1, (pt - B.launchCoilDur) / 0.14));
      const nextPos = clampOutsideSolid(
        ctx,
        { x: p.pos.x + st.reboundDir.x * reb * dt, y: p.pos.y + st.reboundDir.y * reb * dt },
        p.radius
      );
      p.pos.x = nextPos.x;
      p.pos.y = nextPos.y;
    }
    if (pt >= B.launchTotalDur) {
      p.bunnyKickTarget = null;
      p.bunnyKickPhase = 'recover';
      p.bunnyKickPhaseTimer = 0;
    }
    return;
  }

  if (p.bunnyKickPhase === 'whiff') {
    // Comical empty-air rabbit kicks!
    if (st.whiffWhooshesDone < 3 && pt >= 0.07 + st.whiffWhooshesDone * 0.11) {
      st.whiffWhooshesDone += 1;
      ctx.emit({ type: 'bunny-whiff-kick', player: p });
    }
    if (pt >= B.whiffDur) {
      p.bunnyKickPhase = 'recover';
      p.bunnyKickPhaseTimer = 0;
    }
    return;
  }

  if (p.bunnyKickPhase === 'recover') {
    if (pt >= B.recoverDur) {
      endSkill(ctx, p);
    }
  }
}

// -----------------------------------------------------------------------------
// Mocha's Scratcher Rampage
// -----------------------------------------------------------------------------

/** Growth (hitbox follows the visual size), the roar, and the finale ground slam. */
function updateScratcherRampage(ctx: CoreContext, p: PlayerState): void {
  const R = SCRATCHER_RAMPAGE;
  // Hold the raised scratcher until touchdown so the impact and shockwave share a surface.
  if (!ctx.rampageSlamDone[p.id] && (p.jumpPhase === 'crouch' || p.jumpPhase === 'airborne')) {
    p.skillTimer = Math.min(p.skillTimer, p.skillDuration - R.finaleLen + R.slamAt - R.slamWindup);
  }
  const beats = rampageBeats(p.skillTimer, p.skillDuration);
  p.radius = PLAYER_RADIUS * (1 + (R.radiusScale - 1) * Math.min(1, beats.grow));

  if (!ctx.rampageRoarDone[p.id] && p.skillTimer >= R.roarAt) {
    ctx.rampageRoarDone[p.id] = true;
    ctx.emit({ type: 'rampage-roar', player: p });
  }

  const finaleT = p.skillTimer - (p.skillDuration - R.finaleLen);
  if (ctx.rampageSlamDone[p.id] || finaleT < R.slamAt) return;
  ctx.rampageSlamDone[p.id] = true;

  // The scratcher hits the floor just ahead of him; the shockwave rolls out from there
  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);
  const center = { x: p.pos.x + fx * p.radius * 1.4, y: p.pos.y + fy * p.radius * 1.4 };
  const radius = Math.max(40, ctx.config.rampageSlamRadius);
  let hit = false;
  for (const o of ctx.players) {
    if (!ctx.areEnemies(p, o) || o.hp <= 0) continue;
    // It's a floor shockwave: cats on another surface or mid-leap above it are safe
    if (Math.abs(o.groundZ - p.z) > 20 || o.z - o.groundZ > R.slamDodgeHeight) continue;
    const dx = o.pos.x - center.x;
    const dy = o.pos.y - center.y;
    const dist = Math.hypot(dx, dy);
    if (dist - o.radius > radius) continue;
    if (
      ctx.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(center, o.pos, obs))
    ) {
      continue;
    }
    hit = true;
    const dirX = dist > 1 ? dx / dist : fx;
    const dirY = dist > 1 ? dy / dist : fy;
    // Strongest near the impact
    const falloff = 1 - 0.45 * Math.min(1, dist / radius);
    const kb = R.slamKnockback * falloff;
    ctx.damagePlayer(o, ctx.config.rampageSlamDamage, dirX * kb, dirY * kb, 'slam', p);
    o.bonkedCount += 1;
    o.hitstunTimer = Math.max(o.hitstunTimer, R.slamStun);
    if (o.meleePhase === 'windup') {
      o.meleePhase = 'idle';
      o.meleePhaseTimer = 0;
    }
    o.isEating = false;
    o.eatingTreatId = null;
    o.eatingFeeder = false;
  }
  // Finale slam shockwave also shatters enemy Shadow Clones on the same surface
  for (const clone of ctx.shadowClones) {
    if (!clone.alive || !ctx.areEnemyIds(clone.ownerId, p.id)) continue;
    const c = clone.state;
    if (Math.abs(c.groundZ - p.z) > 20 || c.z - c.groundZ > R.slamDodgeHeight) continue;
    const dx = c.pos.x - center.x;
    const dy = c.pos.y - center.y;
    const dist = Math.hypot(dx, dy);
    if (dist - c.radius > radius) continue;
    if (
      ctx.arena.obstacles.some((obs) => !obs.jumpable && segmentIntersectsRect(center, c.pos, obs))
    ) {
      continue;
    }
    hit = true;
    const dirX = dist > 1 ? dx / dist : fx;
    const dirY = dist > 1 ? dy / dist : fy;
    const falloff = 1 - 0.45 * Math.min(1, dist / radius);
    damageShadowClone(
      ctx,
      clone,
      ctx.config.rampageSlamDamage,
      dirX * R.slamKnockback * falloff,
      dirY * R.slamKnockback * falloff,
      'slam',
      p
    );
  }
  if (hit) ctx.triggerCombatHitstop(0.09);
  ctx.emit({
    type: 'rampage-slam',
    caster: p,
    center,
    radius,
    waveDuration: R.slamWaveTime + 0.5,
    hit,
  });
}

// -----------------------------------------------------------------------------
// Maki's Scaredy Pee
// -----------------------------------------------------------------------------

/** Maki jumps out of his fur and pees right where he stands (`isCast` = initial ultimate cast). */
export function scarePee(ctx: CoreContext, p: PlayerState, isCast = false): void {
  if (p.peeCooldown > 0) return;
  p.peeCooldown = SCARE_PEE.refillTime;
  p.peeTimer = 0;
  p.peeCount += 1;

  // Puddle centers right beneath Maki (or rearOffset behind him), on whatever surface is under him
  const fx = Math.cos(p.facingAngle);
  const fy = Math.sin(p.facingAngle);
  let pos = { x: p.pos.x - fx * SCARE_PEE.rearOffset, y: p.pos.y - fy * SCARE_PEE.rearOffset };
  if (SCARE_PEE.rearOffset !== 0 && !isOpenFloor(ctx, pos)) pos = { x: p.pos.x, y: p.pos.y };
  const z = getJumpableSurfaceAt(ctx.arena, pos, 0);

  ctx.peePuddles.push({
    id: ctx.allocEntityId(),
    ownerId: p.id,
    pos,
    z,
    radius: Math.max(8, ctx.config.scarePeeRadius),
    timer: 0,
    duration: Math.max(SCARE_PEE.streamEnd + 0.5, ctx.config.scarePeePuddleDuration),
    seed: ctx.visualRand(),
  });

  ctx.emit({ type: 'scare-pee', player: p, isCast });
}

export function updatePeePuddleTimers(ctx: CoreContext, dt: number): void {
  if (ctx.peePuddles.length === 0) return;
  for (const pd of ctx.peePuddles) pd.timer += dt;
  ctx.peePuddles = ctx.peePuddles.filter((pd) => pd.timer < pd.duration);
}

/** Opponents standing in a puddle take continuous damage (the worst puddle only, no stacking). */
export function applyPeePuddleDamage(ctx: CoreContext, dt: number): void {
  for (const p of ctx.players) {
    p.peeSoakTimer = Math.max(0, p.peeSoakTimer - dt);
    if (ctx.peePuddles.length === 0 || p.hp <= 0) continue;
    // Riding a Roomba keeps Momo's paws high & dry above floor puddles!
    if (p.skillActive === 'roomba-ride') {
      ctx.peeStingTimer[p.id] = 0;
      continue;
    }
    let inPuddle: PeePuddle | null = null;
    for (const pd of ctx.peePuddles) {
      if (!ctx.areEnemyIds(pd.ownerId, p.id)) continue;
      const size = peePuddleSize(pd.timer, pd.duration);
      if (size < 0.3) continue;
      // Paws have to touch it: cats up on furniture or mid-leap above it stay dry
      if (p.z > pd.z + SCARE_PEE.heightTolerance || p.z < pd.z - SCARE_PEE.heightTolerance) {
        continue;
      }
      const reach = pd.radius * size + p.radius * SCARE_PEE.bodyOverlap;
      if (Math.hypot(p.pos.x - pd.pos.x, p.pos.y - pd.pos.y) > reach) continue;
      inPuddle = pd;
      break;
    }
    if (!inPuddle) {
      ctx.peeStingTimer[p.id] = 0;
      continue;
    }
    p.peeSoakTimer = 0.25;

    const hpBefore = p.hp;
    p.hp = Math.max(0, p.hp - ctx.incomingDamage(p, Math.max(0, ctx.config.scarePeeDps) * dt));
    p.peeDamageTotal += hpBefore - p.hp;

    // A visible "ew, gross" pulse: flash, soggy splashes, squelch, and grooming stops
    ctx.peeStingTimer[p.id] -= dt;
    if (ctx.peeStingTimer[p.id] <= 0) {
      ctx.peeStingTimer[p.id] = SCARE_PEE.stingInterval;
      p.hurtFlashTimer = Math.max(p.hurtFlashTimer, 0.07);
      ctx.stopHealing(p, true);
      ctx.interruptRevive(p, true);
      ctx.emit({ type: 'pee-squelch', player: p });
    }
  }
  // Pee puddles also damage enemy Shadow Clones standing in them
  if (ctx.peePuddles.length > 0 && ctx.shadowClones.length > 0) {
    for (const clone of ctx.shadowClones) {
      if (!clone.alive) continue;
      const c = clone.state;
      for (const pd of ctx.peePuddles) {
        if (!ctx.areEnemyIds(pd.ownerId, clone.ownerId)) continue;
        const size = peePuddleSize(pd.timer, pd.duration);
        if (size < 0.3) continue;
        if (c.z > pd.z + SCARE_PEE.heightTolerance || c.z < pd.z - SCARE_PEE.heightTolerance) {
          continue;
        }
        const reach = pd.radius * size + c.radius * SCARE_PEE.bodyOverlap;
        if (Math.hypot(c.pos.x - pd.pos.x, c.pos.y - pd.pos.y) <= reach) {
          damageShadowClone(ctx, clone, Math.max(0, ctx.config.scarePeeDps) * dt, 0, 0, 'melee');
          break;
        }
      }
    }
  }
}
