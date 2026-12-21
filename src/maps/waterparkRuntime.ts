/**
 * Water Park & Whirlpool Park runtime simulation (non-tournament maps).
 *
 * Manages tandem/solo kayaks, rigid-body torque, waterfall plunges, whirlpool vortex capture &
 * geyser launches, high-pressure boat water cannons, sea mines, and fish-school feeding.
 * Kept outside `src/core/` so tournament competitors do not need to read non-tournament map code.
 */
import type { HitCause, SoundEvent, SoundHooks } from '../engine';
import type {
  ArenaMap,
  BombEntity,
  BreakableBoxEntity,
  CatBuffKind,
  DartProjectile,
  FoodNoticeEvent,
  GameConfig,
  MagicTomeEntity,
  PlayerControlFrame,
  PlayerId,
  PlayerState,
  Vec2,
} from '../types';
import {
  applyKayakImpulseAtPoint,
  clampCatToDock,
  clampGunRelAngle,
  createInitialFishSchool,
  createInitialWhirlpoolState,
  createKayaksForArena,
  distributeBoatEnergy,
  evaluateWhirlpoolSurface,
  getDockDisembarkPos,
  getDockForPos,
  getKayakGunHalfArc,
  getNearestBoardableKayak,
  getNearestDockForKayak,
  getWaterElevation,
  getWhirlpoolRewardTier,
  isAngleInGunArc,
  isInWaterfallPool,
  isOpenLakeSpot,
  isOnDock,
  isPointInKayakHull,
  isSoloKayak,
  isTandemKayak,
  kayakGunMuzzleWorldPos,
  kayakHullClosestPoint,
  kayakSeatWorldPos,
  resolveKayakDuckCollisions,
  resolveKayakEnvironmentCollisions,
  resolveKayakKayakCollisions,
  sampleWaterCurrent,
  stepWhirlpoolState,
  triggerDuckSquash,
  WATERPARK,
  waterParkGunCharge,
  waterParkShotBlocked,
  type FishSchoolEntity,
  type KayakEntity,
  type WaterFishEntity,
  type WaterSplashEvent,
  type WhirlpoolRuntimeState,
} from './waterpark';

const MAX_ENERGY = 100;
const JUMP_LAND_DURATION = 0.12;
const BOX_RADIUS = 19;
const FEEDER_EXTRA_PER_PLAYER = 10;
const PAW_GROOM_HOLD_TIME = 0.08;
const MEGA_SHOT_RANGE_MULT = 1.15;
const MEGA_SHOT_KNOCKBACK_MULT = 1.45;
const MEGA_SHOT_SPLASH_DAMAGE_FRAC = 0.72;
const MEGA_SHOT_SPEND_FLASH_SEC = 0.28;

function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export interface WaterParkHost {
  readonly arena: ArenaMap;
  readonly config: GameConfig;
  readonly players: PlayerState[];
  readonly darts: DartProjectile[];
  readonly bombs: BombEntity[];
  readonly boxes: BreakableBoxEntity[];
  readonly waterSplashes: WaterSplashEvent[];
  readonly foodNoticeEvents: FoodNoticeEvent[];
  readonly simTime: number;
  readonly sounds: SoundHooks;
  /** Id for visual/notice events (splashes, food notices); separate from gameplay entities. */
  nextId(): number;
  /** Id for gameplay entities (water-gun darts, fish), shared with the engine's own entities. */
  allocEntityId(): number;
  rand(): number;
  visualRand(): number;
  soundAt(pos: Vec2, player?: PlayerState): SoundEvent;
  areEnemies(a: PlayerState, b: PlayerState): boolean;
  areEnemyIds(a: PlayerId, b: PlayerId): boolean;
  canAffordDash(p: PlayerState): boolean;
  getZoomiesMultiplier(p: PlayerState): number;
  getEffectiveStatScale(p: PlayerState): number;
  extraFoodPlayers(): number;
  collidesWithSolidObstacle(pos: Vec2, radius: number): boolean;
  tickHealPackExpiry(p: PlayerState, dt: number): void;
  stopHealing(p: PlayerState, resetHold?: boolean): void;
  grantTomeBuff(
    playerId: PlayerId,
    buff: CatBuffKind,
    opts?: {
      durationOverride?: number;
      bonusPctOverride?: number;
      silent?: boolean;
      pos?: Vec2;
      skipBoatShare?: boolean;
    }
  ): void;
  breakBox(box: BreakableBoxEntity, attacker?: PlayerState): void;
  detonateMegaShot(
    dart: DartProjectile,
    excludePlayerId?: PlayerId | null,
    excludeBoatId?: number | null
  ): void;
  damagePlayer(
    target: PlayerState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause,
    attacker?: PlayerState,
    contact?: { nx: number; ny: number; claw: boolean }
  ): void;
  spawnBurstParticles(
    origin: Vec2,
    color: string,
    count: number,
    maxSpeed: number,
    z?: number,
    radiusScale?: number
  ): void;
}

export class WaterParkRuntime {
  public kayaks: KayakEntity[] = [];
  public waterFish: WaterFishEntity[] = [];
  public fishSchool: FishSchoolEntity | null = null;
  public whirlpoolState: WhirlpoolRuntimeState | null = null;
  private waterFishRefillTimer = WATERPARK.fish.surfaceRefillInterval;
  private kayakDriverInput = new Map<
    number,
    { moveX: number; moveY: number; aimCharging: boolean }
  >();

  constructor(private readonly host: WaterParkHost) {}

  public resetRound(): void {
    const h = this.host;
    this.kayaks = createKayaksForArena(h.arena, h.players);
    this.waterFish = [];
    this.kayakDriverInput.clear();
    this.fishSchool = h.arena.waterpark
      ? createInitialFishSchool(
          h.arena,
          Math.max(8, h.config.feederInterval),
          Math.max(40, h.config.feederMaxFood),
          () => h.rand()
        )
      : null;
    this.whirlpoolState = createInitialWhirlpoolState(h.arena, () => h.rand());
    this.waterFishRefillTimer = WATERPARK.fish.surfaceRefillInterval;
  }

  public clearDriverInputs(): void {
    this.kayakDriverInput.clear();
  }

  public spawnWaterSplash(
    pos: Vec2,
    radius: number,
    kind: WaterSplashEvent['kind'],
    z?: number
  ): void {
    const h = this.host;
    const duration =
      kind === 'waterfall'
        ? 0.78
        : kind === 'mine'
          ? 0.65
          : kind === 'ko'
            ? 0.72
            : kind === 'jet-hit'
              ? 0.42
              : 0.36;
    const surfZ =
      z !== undefined
        ? z
        : h.arena.waterpark
          ? getWaterElevation(h.arena, pos, this.whirlpoolState)
          : 0;
    h.waterSplashes.push({
      id: h.nextId(),
      pos: { x: pos.x, y: pos.y },
      z: surfZ,
      radius,
      kind,
      timer: 0,
      duration,
    });
  }

  /**
   * Plan A seamless solo takeover: if a kayak has only ONE living occupant and they happen to be
   * in the rear-less Gunner seat (e.g. after their Driver gets KO'd or disembarks), promote them
   * immediately into the Driver/Captain seat so they retain full simultaneous steering & firing!
   */
  public normalizeSoloBoatCaptain(kayak: KayakEntity): void {
    if (kayak.driverId !== null || kayak.gunnerId === null) return;
    const survivor = this.host.players[kayak.gunnerId];
    if (!survivor || survivor.hp <= 0 || !survivor.waterpark) {
      kayak.gunnerId = null;
      return;
    }
    kayak.driverId = survivor.id;
    kayak.gunnerId = null;
    survivor.waterpark.seat = 'driver';
    survivor.waterpark.seatHopFromOffset = WATERPARK.kayak.gunnerSeatOffset;
    survivor.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
    survivor.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
  }

  public advanceKoFall(p: PlayerState, dt: number): void {
    const h = this.host;
    const wp = p.waterpark;
    if (!wp || !wp.fellInWater) return;
    wp.fallTimer += dt;
    const waterZ = h.arena.waterpark
      ? getWaterElevation(h.arena, p.pos, this.whirlpoolState)
      : 0;
    if (!wp.fallSplashed) {
      p.pos.x += wp.fallVel.x * dt;
      p.pos.y += wp.fallVel.y * dt;
      p.vz -= 780 * dt;
      p.z += p.vz * dt;
      if (p.z <= waterZ) {
        p.z = waterZ;
        p.vz = 0;
        wp.fallSplashed = true;
        this.spawnWaterSplash(p.pos, 50, 'ko', waterZ);
        h.sounds.onWaterSplash?.(h.soundAt(p.pos, p), true);
        h.spawnBurstParticles(p.pos, '#ffffff', 20, 230, waterZ + 6);
        h.spawnBurstParticles(p.pos, '#5eead4', 18, 195, waterZ + 8);
      }
    } else {
      const damp = Math.exp(-5.5 * dt);
      wp.fallVel.x *= damp;
      wp.fallVel.y *= damp;
      p.pos.x += wp.fallVel.x * dt;
      p.pos.y += wp.fallVel.y * dt;
      p.z = waterZ;
    }
  }

  public handlePlayerKo(p: PlayerState): void {
    const h = this.host;
    if (!h.arena.waterpark || !p.waterpark) return;
    const wp = p.waterpark;
    wp.gunHoldTime = 0;
    wp.gunReadyAt = null;
    wp.eatingFish = false;
    wp.aimingGun = false;
    wp.disembarkHoldTimer = 0;
    wp.jumpHoldStartedNearDock = false;
    wp.idleGroomTimer = 0;
    if (wp.kayakId !== null) {
      const boat = this.kayaks.find((k) => k.id === wp.kayakId);
      if (boat) {
        if (boat.driverId === p.id) boat.driverId = null;
        if (boat.gunnerId === p.id) {
          boat.gunnerId = null;
          boat.gunCharge = 0;
        }
        if (boat.driverId === null && boat.gunnerId === null) {
          boat.team = null;
        } else {
          this.normalizeSoloBoatCaptain(boat);
        }
        const rightX = -Math.sin(boat.angle);
        const rightY = Math.cos(boat.angle);
        const side = p.id % 2 === 0 ? 1 : -1;
        wp.fellInWater = true;
        wp.fallTimer = 0;
        wp.fallSplashed = false;
        wp.fallVel = {
          x: rightX * side * 132 + boat.vel.x * 0.35,
          y: rightY * side * 132 + boat.vel.y * 0.35,
        };
        p.z = Math.max(p.z, boat.z + WATERPARK.kayak.seatZ + 4);
        p.vz = 195;
        p.groundZ = getWaterElevation(h.arena, p.pos, this.whirlpoolState);
      }
      wp.kayakId = null;
      wp.seat = null;
    }
  }

  public shareBuffWithBoatmate(
    p: PlayerState,
    buff: CatBuffKind,
    opts?: {
      durationOverride?: number;
      bonusPctOverride?: number;
      silent?: boolean;
      pos?: Vec2;
      skipBoatShare?: boolean;
    }
  ): void {
    const h = this.host;
    if (!h.arena.waterpark || opts?.skipBoatShare || !p.waterpark || p.waterpark.kayakId === null) {
      return;
    }
    const boat = this.kayaks.find((k) => k.id === p.waterpark!.kayakId);
    if (!boat) return;
    const partnerId =
      boat.driverId === p.id ? boat.gunnerId : boat.gunnerId === p.id ? boat.driverId : null;
    if (partnerId !== null && partnerId !== p.id) {
      const partner = h.players[partnerId];
      if (partner && partner.hp > 0) {
        h.grantTomeBuff(partnerId, buff, { ...opts, skipBoatShare: true });
      }
    }
  }

  public handlePlayerObstacleCollision(p: PlayerState): boolean {
    const h = this.host;
    if (!h.arena.waterpark || !p.waterpark) return false;
    if (p.waterpark.kayakId !== null) {
      // Seated cats ride inside the kayak hull (kayak resolves all reef/buoy/dock collisions).
      return true;
    }
    // On-foot cats on Water Park stay safely on their wooden starting dock (never walk on deep water).
    const dock =
      getDockForPos(h.arena, p.pos, 48) ??
      h.arena.waterpark.docks[p.pos.x < h.arena.width * 0.5 ? 0 : 1];
    clampCatToDock(dock, p.pos, p.vel, p.radius);
    p.groundZ = dock.surfaceHeight;
    p.z = dock.surfaceHeight;
    p.vz = 0;
    p.jumpPhase = 'grounded';
    return true;
  }

  /**
   * Handles Water Park boat controls and dock boarding inside `updatePlayer`.
   * Returns `'handled'` when the cat is in a boat or just boarded, or a sanitized `PlayerControlFrame`
   * for on-dock movement.
   */
  public handlePlayerControl(
    p: PlayerState,
    rawFrame: PlayerControlFrame,
    dt: number
  ): 'handled' | PlayerControlFrame {
    const h = this.host;
    if (!h.arena.waterpark || !p.waterpark) return rawFrame;
    p.waterpark.boardCooldown = Math.max(0, p.waterpark.boardCooldown - dt);
    p.waterpark.fishEatTimer = Math.max(0, p.waterpark.fishEatTimer - dt);
    p.waterpark.seatHopTimer = Math.max(0, p.waterpark.seatHopTimer - dt);
    if (p.waterpark.kayakId !== null) {
      const boat = this.kayaks.find((k) => k.id === p.waterpark!.kayakId);
      if (boat) {
        this.updatePlayerInBoat(p, boat, rawFrame, dt);
        return 'handled';
      }
      p.waterpark.kayakId = null;
      p.waterpark.seat = null;
    } else {
      // On the wooden starting dock: Jump (or Paw near a boat) boards a kayak!
      if (p.waterpark.boardCooldown <= 0 && (rawFrame.jumpPressed || rawFrame.meleePressed)) {
        const boardable = getNearestBoardableKayak(p, this.kayaks, h.players);
        if (boardable) {
          this.boardKayak(p, boardable);
          return 'handled';
        }
      }
      // Disable toy springs on dock (Water Park uses boat-mounted high-pressure water cannons).
      return {
        ...rawFrame,
        dartPressed: false,
        dartHeld: false,
        jumpPressed: false,
        jumpHeld: false,
      };
    }
    return rawFrame;
  }

  public handleWaterParkJetStep(dart: DartProjectile, hitR: number): boolean {
    const h = this.host;
    // High-pressure kayak water jets burst cleanly against reefs/buoys, outer stops,
    // and the solid rock cliff face of the elevated waterfall pool when fired from low water!
    const wpPool = h.arena.waterpark?.waterfallPool;
    const hitWaterfallCliff = Boolean(
      wpPool &&
        (dart.launchZ ?? dart.z) < wpPool.elevation * 0.52 &&
        isInWaterfallPool(wpPool, dart.pos, hitR)
    );
    const hitDuck = this.whirlpoolState?.ducks.find(
      (dk) => Math.hypot(dart.pos.x - dk.pos.x, dart.pos.y - dk.pos.y) <= dk.radius + hitR
    );
    if (h.collidesWithSolidObstacle(dart.pos, hitR) || hitWaterfallCliff || hitDuck) {
      dart.alive = false;
      if (hitDuck) {
        triggerDuckSquash(hitDuck, dart.powerShot || dart.megaShot ? 1.45 : 0.72);
        h.sounds.onKayakBump?.(h.soundAt(dart.pos), dart.powerShot || dart.megaShot ? 180 : 110);
      }
      if (dart.megaShot) {
        h.detonateMegaShot(dart);
      } else {
        h.spawnBurstParticles(dart.pos, '#6ce6ff', dart.powerShot ? 16 : 10, 180, dart.z);
        h.spawnBurstParticles(dart.pos, '#ffffff', 6, 120, dart.z);
      }
      return true;
    }

    // Check hit against any kayak hull (excluding shooter's own boat):
    // Power Blasts & Mega Shots apply full rigid-body spin torque; quick jets push cleanly without spinning kiters!
    const shooterBoatId = h.players[dart.ownerId]?.waterpark?.kayakId ?? null;
    for (const k of this.kayaks) {
      if (k.id === shooterBoatId) continue;
      if (Math.abs(dart.z - (k.z + WATERPARK.kayak.seatZ + 12)) > 68) continue;
      if (!isPointInKayakHull(k, dart.pos, dart.radius + 3)) continue;
      // Friendly boats without enemies aboard don't block allied fire (keeps 2v2..5v5 crisp)
      const occIds = [k.driverId, k.gunnerId].filter((id): id is number => id !== null);
      const hasEnemy = occIds.some(
        (id) => h.players[id]?.hp > 0 && h.areEnemyIds(dart.ownerId, id)
      );
      const hasAlly = occIds.some(
        (id) => h.players[id]?.hp > 0 && !h.areEnemyIds(dart.ownerId, id)
      );
      if (hasAlly && !hasEnemy) continue;

      dart.alive = false;
      const spd = Math.hypot(dart.vel.x, dart.vel.y) || 1;
      const dirX = dart.vel.x / spd;
      const dirY = dart.vel.y / spd;
      const impMag =
        dart.kayakImpulse ??
        (dart.powerShot ? WATERPARK.gun.power.impulse : WATERPARK.gun.impulse);
      const torqueScale = dart.powerShot || dart.megaShot ? 1.0 : WATERPARK.gun.lightTorqueScale;
      applyKayakImpulseAtPoint(k, dart.pos, dirX * impMag, dirY * impMag, torqueScale);

      this.spawnWaterSplash(dart.pos, dart.powerShot || dart.megaShot ? 48 : 28, 'jet-hit', k.z);
      h.sounds.onWaterSplash?.(h.soundAt(dart.pos), Boolean(dart.powerShot || dart.megaShot));
      h.spawnBurstParticles(
        dart.pos,
        '#38d9ff',
        dart.powerShot ? 28 : 16,
        dart.powerShot ? 280 : 210,
        dart.z
      );
      h.spawnBurstParticles(dart.pos, '#ffffff', dart.powerShot ? 16 : 10, 210, dart.z);

      let primaryId: PlayerId | null = null;
      if (hasEnemy) {
        k.lastHitBy = dart.ownerId;
        k.lastHitTime = h.simTime;
        const enemyCrew = occIds
          .map((id) => h.players[id])
          .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && h.areEnemyIds(dart.ownerId, q.id)));
        enemyCrew.sort(
          (a, b) =>
            Math.hypot(a.pos.x - dart.pos.x, a.pos.y - dart.pos.y) -
            Math.hypot(b.pos.x - dart.pos.x, b.pos.y - dart.pos.y)
        );
        const primary = enemyCrew[0];
        if (primary) {
          primaryId = primary.id;
          h.damagePlayer(primary, dart.damage, 0, 0, 'spring', h.players[dart.ownerId]);
          if (primary.waterpark && primary.hp <= 0) primary.waterpark.killedBy = dart.ownerId;
        }
        if ((dart.powerShot || dart.megaShot) && enemyCrew.length > 1) {
          const secondary = enemyCrew[1];
          h.damagePlayer(
            secondary,
            dart.damage *
              (dart.megaShot ? MEGA_SHOT_SPLASH_DAMAGE_FRAC : WATERPARK.gun.power.splashFrac),
            0,
            0,
            'spring',
            h.players[dart.ownerId]
          );
          if (secondary.waterpark && secondary.hp <= 0) secondary.waterpark.killedBy = dart.ownerId;
        }
      }
      if (dart.megaShot) {
        h.detonateMegaShot(dart, primaryId, k.id);
      }
      return true;
    }
    return false;
  }

  public handleMegaShotSplash(
    dart: DartProjectile,
    blastPos: Vec2,
    owner: PlayerState | undefined,
    r: number,
    excludeBoatId: number | null,
    handledInBoat: Set<PlayerId>
  ): void {
    const h = this.host;
    if (!h.arena.waterpark) return;
    const shooterBoatId = owner?.waterpark?.kayakId ?? null;
    for (const k of this.kayaks) {
      if (k.id === shooterBoatId || k.id === excludeBoatId) continue;
      if (Math.abs(k.z + WATERPARK.kayak.seatZ - dart.z) > 74) continue;
      const occIds = [k.driverId, k.gunnerId].filter((id): id is number => id !== null);
      const enemyCrew = occIds
        .map((id) => h.players[id])
        .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && h.areEnemyIds(dart.ownerId, q.id)));
      if (enemyCrew.length === 0) continue;
      const closest = kayakHullClosestPoint(k, blastPos);
      const dx = closest.point.x - blastPos.x;
      const dy = closest.point.y - blastPos.y;
      const dist = closest.dist;
      if (dist > r) continue;
      const falloff = 0.5 + 0.5 * (1 - dist / r);
      const nd = dist > 1e-3 ? dist : 1;
      const pushMag = (dart.kayakImpulse ?? WATERPARK.gun.impulse) * 0.85 * falloff;
      applyKayakImpulseAtPoint(k, closest.point, (dx / nd) * pushMag, (dy / nd) * pushMag, 1.0);
      for (const member of enemyCrew) {
        handledInBoat.add(member.id);
        h.damagePlayer(
          member,
          dart.damage * MEGA_SHOT_SPLASH_DAMAGE_FRAC * falloff,
          0,
          0,
          'spring',
          owner
        );
        if (member.waterpark && member.hp <= 0) member.waterpark.killedBy = dart.ownerId;
      }
    }
  }

  public isMineTriggeredByKayak(bomb: BombEntity): boolean {
    const h = this.host;
    const bombZ = getWaterElevation(h.arena, bomb.pos, this.whirlpoolState);
    for (const k of this.kayaks) {
      if (k.driverId === null && k.gunnerId === null) continue;
      if (Math.abs(k.z - bombZ) > 28) continue;
      if (isPointInKayakHull(k, bomb.pos, bomb.radius - 2)) {
        return true;
      }
    }
    return false;
  }

  public detonateMine(bomb: BombEntity, blastRadius: number): void {
    const h = this.host;
    const bombZ = getWaterElevation(h.arena, bomb.pos, this.whirlpoolState);
    this.spawnWaterSplash(bomb.pos, blastRadius + 24, 'mine', bombZ);
    h.sounds.onWaterSplash?.(h.soundAt(bomb.pos), true);
    // Apply explosive rigid-body push + torque to every kayak in blast range, and damage crew!
    const damagedIds = new Set<number>();
    for (const k of this.kayaks) {
      if (Math.abs(k.z - bombZ) > 46) continue;
      const cp = kayakHullClosestPoint(k, bomb.pos);
      const maxKayakDist =
        blastRadius + WATERPARK.mines.blastRadiusPad + WATERPARK.kayak.hullRadius;
      if (cp.dist > maxKayakDist) continue;
      const falloff =
        cp.dist <= bomb.radius + WATERPARK.kayak.hullRadius + 16
          ? 1
          : Math.max(0.45, 1 - (cp.dist / Math.max(1, maxKayakDist)) * 0.55);
      const dx = cp.point.x - bomb.pos.x;
      const dy = cp.point.y - bomb.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      applyKayakImpulseAtPoint(
        k,
        cp.point,
        nx * WATERPARK.mines.blastImpulse * falloff,
        ny * WATERPARK.mines.blastImpulse * falloff,
        1.0
      );
      for (const occId of [k.driverId, k.gunnerId]) {
        if (occId === null || damagedIds.has(occId)) continue;
        const occ = h.players[occId];
        if (!occ || occ.hp <= 0) continue;
        damagedIds.add(occId);
        h.damagePlayer(occ, h.config.bombDamage * falloff, 0, 0, 'balloon');
      }
    }
    // Also splash any on-dock cats near the explosion
    for (const p of h.players) {
      if (p.hp <= 0 || damagedIds.has(p.id)) continue;
      const dist = Math.hypot(p.pos.x - bomb.pos.x, p.pos.y - bomb.pos.y);
      if (dist <= blastRadius + p.radius) {
        const falloff = Math.max(0.55, 1 - (dist / Math.max(1, blastRadius + p.radius)) * 0.45);
        h.damagePlayer(p, h.config.bombDamage * falloff, 0, 0, 'balloon');
      }
    }
  }

  public isSpotClearForBomb(candidate: Vec2): boolean {
    const h = this.host;
    if (!isOpenLakeSpot(h.arena, candidate, 54)) return false;
    if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 135)) return false;
    if (this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 75)) {
      return false;
    }
    if (
      this.fishSchool &&
      Math.hypot(this.fishSchool.pos.x - candidate.x, this.fishSchool.pos.y - candidate.y) < 105
    ) {
      return false;
    }
    return true;
  }

  public isSpotClearForBox(candidate: Vec2, allowInner: boolean): boolean {
    const h = this.host;
    if (!isOpenLakeSpot(h.arena, candidate, 44, true, allowInner)) return false;
    if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 110)) return false;
    if (this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 70)) {
      return false;
    }
    if (
      this.whirlpoolState?.ducks.some(
        (dk) =>
          Math.hypot(dk.pos.x - candidate.x, dk.pos.y - candidate.y) < dk.radius + BOX_RADIUS + 24
      )
    ) {
      return false;
    }
    return true;
  }

  public grantWhirlpoolTierBoxReward(attacker: PlayerState, tier: 2 | 3): CatBuffKind {
    const h = this.host;
    const pool: CatBuffKind[] = ['zoomies', 'nine-lives', 'healing-pack', 'mega-shot'];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(h.rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const rewardCount = tier === 3 ? 3 : 2;
    for (let i = 0; i < rewardCount; i++) {
      h.grantTomeBuff(attacker.id, pool[i]);
    }
    const bonusEnergy = tier === 3 ? 35 : 20;
    const boat =
      attacker.waterpark && attacker.waterpark.kayakId !== null
        ? this.kayaks.find((k) => k.id === attacker.waterpark!.kayakId)
        : null;
    if (boat) {
      distributeBoatEnergy(boat, h.players, bonusEnergy * 2, bonusEnergy * 2);
      if (tier === 3) {
        boat.gunWater = WATERPARK.gun.capacity;
        boat.gunWaterRefill = 0;
        boat.gunRefillDelay = 0;
      }
    } else {
      attacker.energy = Math.min(attacker.maxEnergy, attacker.energy + bonusEnergy);
    }
    return pool[0];
  }

  public tryBoatGrabTome(tome: MagicTomeEntity): PlayerId | null {
    const h = this.host;
    for (const k of this.kayaks) {
      const occId = k.driverId ?? k.gunnerId;
      if (occId === null) continue;
      const occ = h.players[occId];
      if (!occ || occ.hp <= 0) continue;
      if (isPointInKayakHull(k, tome.pos, tome.radius + 8)) {
        return occ.id;
      }
    }
    return null;
  }

  private boardKayak(p: PlayerState, kayak: KayakEntity): void {
    const h = this.host;
    const wp = p.waterpark;
    if (!wp) return;
    const seat: 'driver' | 'gunner' = kayak.driverId === null ? 'driver' : 'gunner';
    if (seat === 'driver') {
      kayak.driverId = p.id;
    } else {
      kayak.gunnerId = p.id;
    }
    kayak.team = p.team;
    kayak.emptyTimer = 0;
    kayak.returningHome = false;
    kayak.rollVel += (p.id % 2 === 0 ? 1 : -1) * 1.4;

    wp.kayakId = kayak.id;
    wp.seat = seat;
    wp.boardCooldown = 0.28;
    wp.gunHoldTime = 0;
    wp.gunReadyAt = null;
    wp.seatHopTimer = 0;
    wp.disembarkHoldTimer = 0;
    wp.jumpHoldStartedNearDock = false;
    wp.idleGroomTimer = 0;

    const seatPos = kayakSeatWorldPos(kayak, seat);
    p.pos.x = seatPos.x;
    p.pos.y = seatPos.y;
    p.z = kayak.z + WATERPARK.kayak.seatZ;
    p.groundZ = kayak.z + WATERPARK.kayak.seatZ;
    p.vz = 0;
    p.vel.x = kayak.vel.x;
    p.vel.y = kayak.vel.y;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.jumpPhase = 'grounded';
    p.facingAngle =
      seat === 'driver' ? kayak.angle : normalizeAngle(kayak.angle + kayak.gunRelAngle);

    this.spawnWaterSplash(kayak.pos, 32, 'board', kayak.z);
    h.sounds.onBoatBoard?.(h.soundAt(kayak.pos, p), false);
    h.spawnBurstParticles(seatPos, '#d8fbff', 10, 140, kayak.z + WATERPARK.kayak.seatZ);
  }

  private disembarkKayak(p: PlayerState, kayak: KayakEntity): boolean {
    const h = this.host;
    const wp = p.waterpark;
    if (!wp) return false;
    const dock = getNearestDockForKayak(h.arena, kayak);
    if (!dock) return false;

    if (kayak.driverId === p.id) kayak.driverId = null;
    if (kayak.gunnerId === p.id) {
      kayak.gunnerId = null;
      kayak.gunCharge = 0;
    }
    if (kayak.driverId === null && kayak.gunnerId === null) {
      kayak.team = null;
    } else {
      this.normalizeSoloBoatCaptain(kayak);
    }

    wp.kayakId = null;
    wp.seat = null;
    wp.boardCooldown = 0.3;
    wp.gunHoldTime = 0;
    wp.gunReadyAt = null;
    wp.eatingFish = false;
    wp.aimingGun = false;
    wp.disembarkHoldTimer = 0;
    wp.jumpHoldStartedNearDock = false;
    wp.idleGroomTimer = 0;
    h.stopHealing(p);

    const landPos = getDockDisembarkPos(dock, kayak.pos);
    p.pos.x = landPos.x;
    p.pos.y = landPos.y;
    p.z = dock.surfaceHeight;
    p.groundZ = dock.surfaceHeight;
    p.vz = 0;
    p.vel.x = 0;
    p.vel.y = 0;
    p.selfVel.x = 0;
    p.selfVel.y = 0;
    p.knockbackVel.x = 0;
    p.knockbackVel.y = 0;
    p.jumpPhase = 'land';
    p.jumpLandTimer = JUMP_LAND_DURATION;

    this.spawnWaterSplash(kayak.pos, 26, 'board', kayak.z);
    h.sounds.onBoatBoard?.(h.soundAt(landPos, p), true);
    h.spawnBurstParticles(landPos, '#f5ebe0', 8, 120, dock.surfaceHeight);
    return true;
  }

  private swapKayakSeats(initiator: PlayerState, kayak: KayakEntity): void {
    const h = this.host;
    const wp = initiator.waterpark;
    if (!wp || kayak.swapCooldown > 0) return;

    // Plan A: Seat swapping is ONLY for 2-player tandem crews! Solo captains have full control without switching.
    if (!isTandemKayak(kayak)) return;

    const prevDriver = h.players[kayak.driverId!];
    const prevGunner = h.players[kayak.gunnerId!];
    kayak.driverId = prevGunner.id;
    kayak.gunnerId = prevDriver.id;
    kayak.swapCooldown = WATERPARK.kayak.swapCooldownTandem;
    kayak.gunCharge = 0;

    if (prevDriver.waterpark) {
      prevDriver.waterpark.seat = 'gunner';
      prevDriver.waterpark.seatHopFromOffset = WATERPARK.kayak.driverSeatOffset;
      prevDriver.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
      prevDriver.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
      prevDriver.waterpark.gunHoldTime = 0;
      prevDriver.waterpark.gunReadyAt = null;
      prevDriver.waterpark.disembarkHoldTimer = 0;
      prevDriver.waterpark.jumpHoldStartedNearDock = false;
      prevDriver.waterpark.idleGroomTimer = 0;
    }
    if (prevGunner.waterpark) {
      prevGunner.waterpark.seat = 'driver';
      prevGunner.waterpark.seatHopFromOffset = WATERPARK.kayak.gunnerSeatOffset;
      prevGunner.waterpark.seatHopDuration = WATERPARK.kayak.seatHopDuration;
      prevGunner.waterpark.seatHopTimer = WATERPARK.kayak.seatHopDuration;
      prevGunner.waterpark.gunHoldTime = 0;
      prevGunner.waterpark.gunReadyAt = null;
      prevGunner.waterpark.disembarkHoldTimer = 0;
      prevGunner.waterpark.jumpHoldStartedNearDock = false;
      prevGunner.waterpark.idleGroomTimer = 0;
    }
    h.stopHealing(prevDriver);
    h.stopHealing(prevGunner);

    kayak.pitchVel += wp.seat === 'gunner' ? -1.1 : 1.1;
    h.sounds.onBoatSwap?.(h.soundAt(kayak.pos, initiator));
    h.spawnBurstParticles(kayak.pos, '#fff3b0', 10, 150, kayak.z + WATERPARK.kayak.seatZ + 12);
  }

  /** Close-range Paddle Bash (Paw): sweeps a wave around the kayak, shoving nearby rival boats & batting Sea Mines away! */
  private triggerKayakPaddleBash(p: PlayerState, kayak: KayakEntity): void {
    const h = this.host;
    const kCfg = WATERPARK.kayak;
    if (p.meleeCooldownTimer > 0) return;
    p.meleeCooldownTimer = kCfg.paddleBashCooldown;
    kayak.paddleBashTimer = 0.24;
    kayak.rollVel += (h.visualRand() > 0.5 ? 1 : -1) * 2.1;

    const r = kCfg.paddleBashRadius;
    this.spawnWaterSplash(kayak.pos, r * 0.65, 'paddle', kayak.z);
    h.sounds.onPaddleStroke?.(h.soundAt(kayak.pos, p));
    h.spawnBurstParticles(kayak.pos, '#cffafe', 12, 190, kayak.z + 12);

    const statScale = h.getEffectiveStatScale(p);
    // Push & lightly chip close-range rival kayaks!
    for (const other of this.kayaks) {
      if (other.id === kayak.id) continue;
      if (Math.abs(other.z - kayak.z) > 36) continue;
      const cp = kayakHullClosestPoint(other, kayak.pos);
      if (cp.dist > r) continue;
      const occIds = [other.driverId, other.gunnerId].filter((id): id is number => id !== null);
      const enemyCrew = occIds
        .map((id) => h.players[id])
        .filter((q): q is PlayerState => Boolean(q && q.hp > 0 && h.areEnemyIds(p.id, q.id)));
      const hasAllyOnly =
        enemyCrew.length === 0 &&
        occIds.some((id) => h.players[id]?.hp > 0 && !h.areEnemyIds(p.id, id));
      if (hasAllyOnly) continue;

      const dx = cp.point.x - kayak.pos.x;
      const dy = cp.point.y - kayak.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      applyKayakImpulseAtPoint(
        other,
        cp.point,
        nx * kCfg.paddleBashImpulse * statScale,
        ny * kCfg.paddleBashImpulse * statScale,
        0.85
      );
      this.spawnWaterSplash(cp.point, 34, 'jet-hit', other.z);
      for (const foe of enemyCrew) {
        other.lastHitBy = p.id;
        other.lastHitTime = h.simTime;
        h.damagePlayer(foe, kCfg.paddleBashDamage * statScale, 0, 0, 'melee', p, {
          nx,
          ny,
          claw: false,
        });
        if (foe.waterpark && foe.hp <= 0) foe.waterpark.killedBy = p.id;
      }
    }

    // Bat nearby floating Sea Mines safely away along the outward wave!
    for (const bomb of h.bombs) {
      const bz = getWaterElevation(h.arena, bomb.pos, this.whirlpoolState);
      if (Math.abs(bz - kayak.z) > 36) continue;
      const dx = bomb.pos.x - kayak.pos.x;
      const dy = bomb.pos.y - kayak.pos.y;
      const d = Math.hypot(dx, dy);
      if (d <= r + 24 && d > 1) {
        const push = 96;
        const cand = { x: bomb.pos.x + (dx / d) * push, y: bomb.pos.y + (dy / d) * push };
        if (isOpenLakeSpot(h.arena, cand, 24)) {
          bomb.pos.x = cand.x;
          bomb.pos.y = cand.y;
          h.spawnBurstParticles(bomb.pos, '#ffffff', 8, 130, bz + 8);
        }
      }
    }
  }

  private fireWaterParkJet(
    shooter: PlayerState,
    kayak: KayakEntity,
    powerShot: boolean,
    quickAimOverride?: Vec2 | null
  ): void {
    const h = this.host;
    const cfg = WATERPARK.gun;
    const pwr = cfg.power;
    const useMega = shooter.megaShotCharges > 0;
    if (!useMega && kayak.gunWater <= 0) {
      shooter.emptySpringFlashTimer = cfg.emptyFlashTime;
      return;
    }
    const usePower = powerShot && (useMega || kayak.gunWater >= pwr.cost);
    if (useMega) {
      shooter.megaShotCharges = Math.max(0, shooter.megaShotCharges - 1);
      shooter.megaShotSpendSlot = shooter.megaShotCharges;
      shooter.megaShotSpendTimer = MEGA_SHOT_SPEND_FLASH_SEC;
    } else {
      const waterCost = usePower ? pwr.cost : 1;
      kayak.gunWater = Math.max(0, kayak.gunWater - waterCost);
      kayak.gunWaterRefill = 0;
      kayak.gunRefillDelay = cfg.refillPause;
    }

    const fromHighGround = Boolean(
      h.arena.waterpark?.waterfallPool && kayak.z >= WATERPARK.waterfall.elevation * 0.55
    );
    const hgRangeMult = fromHighGround ? WATERPARK.waterfall.highGroundRangeMult : 1;
    const hgImpMult = fromHighGround ? WATERPARK.waterfall.highGroundImpulseMult : 1;

    const speed = (usePower ? pwr.speed : cfg.speed) * (useMega ? 1.15 : 1);
    const range =
      (usePower ? pwr.range : cfg.range) * hgRangeMult * (useMega ? MEGA_SHOT_RANGE_MULT : 1);
    const baseDamage = (usePower ? pwr.damage : cfg.damage) * (useMega ? 1.4 : 1);
    const impulse =
      (usePower ? pwr.impulse : cfg.impulse) *
      hgImpMult *
      (useMega ? MEGA_SHOT_KNOCKBACK_MULT : 1);
    const radius = cfg.radius * (usePower ? pwr.widthMult : 1) * (useMega ? 1.65 : 1);
    const halfArc = getKayakGunHalfArc(kayak);

    kayak.gunRecoil = usePower || useMega ? cfg.powerRecoilTime : cfg.recoilTime;

    const muzzle = kayakGunMuzzleWorldPos(kayak);
    const originZ = kayak.z + WATERPARK.kayak.seatZ + 14;
    let shotAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);

    // For Solo Quick-Tap Shots while cruising, align toward stick/bow and apply crisp auto-assist inside the solo arc!
    const isSoloQuickTap = isSoloKayak(kayak) && !usePower && !shooter.waterpark?.aimingGun;
    if (
      isSoloQuickTap &&
      quickAimOverride &&
      Math.hypot(quickAimOverride.x, quickAimOverride.y) > 0.15
    ) {
      const desired = Math.atan2(quickAimOverride.y, quickAimOverride.x);
      const clampedRel = clampGunRelAngle(desired - kayak.angle, halfArc);
      shotAngle = normalizeAngle(kayak.angle + clampedRel);
    }

    // Smart aim assist within the boat's active firing arc (wider for solo quick-tap while moving!)
    let bestDiff = isSoloQuickTap ? (36 * Math.PI) / 180 : cfg.aimAssistAngle;
    let bestEnemyAngle: number | null = null;
    let targetZ = originZ;
    let targetDistForZ = range;
    for (const cand of h.players) {
      if (!h.areEnemies(shooter, cand) || cand.hp <= 0) continue;
      const dx = cand.pos.x - muzzle.x;
      const dy = cand.pos.y - muzzle.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 12 || dist > range * 1.06) continue;
      const ang = Math.atan2(dy, dx);
      if (!isAngleInGunArc(kayak.angle, ang, 0, halfArc)) continue;
      const candZ = cand.z + 10;
      if (waterParkShotBlocked(h.arena, muzzle, cand.pos, originZ, candZ, this.whirlpoolState?.ducks)) {
        continue;
      }
      const diff = Math.abs(normalizeAngle(ang - shotAngle));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestEnemyAngle = ang;
        targetZ = candZ;
        targetDistForZ = dist;
      }
    }
    if (bestEnemyAngle !== null) {
      shotAngle = bestEnemyAngle;
      kayak.gunRelAngle = clampGunRelAngle(shotAngle - kayak.angle, halfArc);
      kayak.gunTargetRelAngle = kayak.gunRelAngle;
    } else if (fromHighGround) {
      // Shooting off the elevated waterfall terrace naturally arcs gently down toward the lower lagoon!
      const endPt = {
        x: muzzle.x + Math.cos(shotAngle) * range * 0.7,
        y: muzzle.y + Math.sin(shotAngle) * range * 0.7,
      };
      const endWaterZ = getWaterElevation(h.arena, endPt, this.whirlpoolState);
      if (endWaterZ < kayak.z - 15) {
        targetZ = endWaterZ + WATERPARK.kayak.seatZ + 12;
        targetDistForZ = range * 0.65;
      }
    }

    const dirX = Math.cos(shotAngle);
    const dirY = Math.sin(shotAngle);

    // Power Hydro Blast pushes own kayak slightly backward (crisp Newton's 3rd law kiting recoil!)
    if (usePower || useMega) {
      applyKayakImpulseAtPoint(kayak, muzzle, -dirX * pwr.recoil, -dirY * pwr.recoil, 0.25);
    }

    const statScale = h.getEffectiveStatScale(shooter);
    h.darts.push({
      id: h.allocEntityId(),
      ownerId: shooter.id,
      color: useMega ? '#ff8552' : usePower ? '#0095ff' : '#38d9ff',
      pos: { x: muzzle.x, y: muzzle.y },
      z: originZ,
      launchZ: kayak.z,
      vz: 0,
      targetZ,
      elevationDist: targetDistForZ,
      vel: { x: dirX * speed, y: dirY * speed },
      angle: shotAngle,
      precision: usePower,
      powerShot: usePower,
      megaShot: useMega || undefined,
      waterParkJet: true,
      kayakImpulse: impulse,
      homingTurnedRad: 0,
      distanceTraveled: 0,
      maxRange: range,
      damage: baseDamage * statScale,
      radius,
      bouncesLeft: 0,
      hasBounced: false,
      sinceBounce: 99,
      stuckTimer: 0,
      grounded: false,
      collectible: false,
      pickupDelay: 0,
      groundAge: 0,
      scatterVel: { x: 0, y: 0 },
      alive: true,
    });

    h.spawnBurstParticles(muzzle, '#d8fbff', usePower || useMega ? 14 : 7, 175, originZ);
    if (useMega) {
      h.spawnBurstParticles(muzzle, '#ffd166', 12, 195, originZ);
      h.spawnBurstParticles(muzzle, '#ff6b35', 8, 175, originZ);
    }
    h.sounds.onDartThrow?.(h.soundAt(muzzle, shooter), usePower || useMega);
  }

  /** Returns the aim guide polyline for a seated Water Park Gunner OR Solo Captain charging/aiming! */
  public gunGuide(p: PlayerState): {
    origin: Vec2;
    end: Vec2;
    kayakAngle: number;
    gunAngle: number;
    halfArc: number;
    range: number;
    charge: number;
    locked: boolean;
    mega: boolean;
  } | null {
    const h = this.host;
    const wp = p.waterpark;
    if (!h.arena.waterpark || !wp || wp.kayakId === null || p.hp <= 0) {
      return null;
    }
    const kayak = this.kayaks.find((k) => k.id === wp.kayakId);
    if (!kayak) return null;
    const solo = isSoloKayak(kayak);
    const canShowGuide = solo
      ? wp.aimingGun || wp.gunHoldTime > 0.06
      : wp.seat === 'gunner' && (wp.aimingGun || wp.gunHoldTime > 0);
    if (!canShowGuide) return null;

    const mega = p.megaShotCharges > 0;
    const canPower = mega || kayak.gunWater >= WATERPARK.gun.power.cost;
    const charge = canPower ? waterParkGunCharge(p, kayak) : 0;
    const hgMult =
      h.arena.waterpark.waterfallPool && kayak.z >= WATERPARK.waterfall.elevation * 0.55
        ? WATERPARK.waterfall.highGroundRangeMult
        : 1;
    const range =
      (WATERPARK.gun.range + charge * (WATERPARK.gun.power.range - WATERPARK.gun.range)) *
      hgMult *
      (mega ? MEGA_SHOT_RANGE_MULT : 1);
    const origin = kayakGunMuzzleWorldPos(kayak);
    const gunAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);
    const rdx = Math.cos(gunAngle);
    const rdy = Math.sin(gunAngle);
    const wpPool = h.arena.waterpark.waterfallPool;
    const lowShot = Boolean(wpPool && kayak.z < wpPool.elevation * 0.52);
    const ducks = this.whirlpoolState?.ducks;
    let len = range;
    let locked = false;
    const step = 10;
    for (let d = step; d <= range; d += step) {
      const probe = { x: origin.x + rdx * d, y: origin.y + rdy * d };
      const hitDuck = Boolean(
        ducks &&
          ducks.some((dk) => Math.hypot(probe.x - dk.pos.x, probe.y - dk.pos.y) <= dk.radius + 5)
      );
      if (
        h.collidesWithSolidObstacle(probe, 6) ||
        hitDuck ||
        (lowShot && wpPool && isInWaterfallPool(wpPool, probe, 4))
      ) {
        len = d;
        break;
      }
      let hitSomething = false;
      for (const other of this.kayaks) {
        if (other.id === kayak.id) continue;
        if (other.team !== null && p.team !== null && other.team === p.team) continue;
        if (other.driverId === null && other.gunnerId === null) continue;
        if (isPointInKayakHull(other, probe, 6)) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
      for (const b of h.bombs) {
        if (Math.hypot(probe.x - b.pos.x, probe.y - b.pos.y) <= b.radius + 8) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
      for (const box of h.boxes) {
        if (Math.hypot(probe.x - box.pos.x, probe.y - box.pos.y) <= box.radius + 8) {
          len = d;
          locked = true;
          hitSomething = true;
          break;
        }
      }
      if (hitSomething) break;
    }
    return {
      origin,
      end: { x: origin.x + rdx * len, y: origin.y + rdy * len },
      kayakAngle: kayak.angle,
      gunAngle,
      halfArc: getKayakGunHalfArc(kayak),
      range,
      charge,
      locked,
      mega,
    };
  }

  private updatePlayerInBoat(
    p: PlayerState,
    kayak: KayakEntity,
    frame: PlayerControlFrame,
    dt: number
  ): void {
    const h = this.host;
    const wp = p.waterpark!;
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
    p.jumpCooldownTimer = Math.max(0, p.jumpCooldownTimer - dt);
    p.meleeCooldownTimer = Math.max(0, p.meleeCooldownTimer - dt);
    p.hitstunTimer = Math.max(0, p.hitstunTimer - dt);
    p.knockbackLockTimer = Math.max(0, p.knockbackLockTimer - dt);
    p.dartCooldownTimer = Math.max(0, p.dartCooldownTimer - dt);
    p.emptySpringFlashTimer = Math.max(0, p.emptySpringFlashTimer - dt);
    p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.shieldBlockTimer = Math.max(0, p.shieldBlockTimer - dt);
    p.zoomiesTimer = Math.max(0, p.zoomiesTimer - dt);
    if (p.zoomiesTimer <= 0) p.zoomiesBonusPct = 0;
    p.shadowSmokeSlowTimer = Math.max(0, p.shadowSmokeSlowTimer - dt);
    p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    h.tickHealPackExpiry(p, dt);
    p.megaShotSpendTimer = Math.max(0, p.megaShotSpendTimer - dt);
    p.eatLickSoundTimer = Math.max(0, p.eatLickSoundTimer - dt);
    p.eatLickParticleTimer = Math.max(0, p.eatLickParticleTimer - dt);
    p.healSoundTimer = Math.max(0, p.healSoundTimer - dt);
    p.healParticleTimer = Math.max(0, p.healParticleTimer - dt);
    p.healNoticeCooldown = Math.max(0, p.healNoticeCooldown - dt);
    p.reviveGraceTimer = Math.max(0, p.reviveGraceTimer - dt);
    p.reviveCooldownTimer = Math.max(0, p.reviveCooldownTimer - dt);
    p.reviveSoundTimer = Math.max(0, p.reviveSoundTimer - dt);
    p.reviveParticleTimer = Math.max(0, p.reviveParticleTimer - dt);
    p.reviveInterruptFlashTimer = Math.max(0, p.reviveInterruptFlashTimer - dt);
    p.reviveCompleteFlashTimer = Math.max(0, p.reviveCompleteFlashTimer - dt);
    p.fullNoticeCooldown = Math.max(0, p.fullNoticeCooldown - dt);
    p.emptyNoticeCooldown = Math.max(0, p.emptyNoticeCooldown - dt);
    p.pawHoldTimer = frame.meleeHeld ? p.pawHoldTimer + dt : 0;
    p.rangedLabel = frame.rangedLabel;
    p.pawLabel = frame.pawLabel;

    // Ensure solo occupant is seamlessly normalized as Captain (Driver seat with full firing!)
    if (isSoloKayak(kayak) && kayak.driverId === null) {
      this.normalizeSoloBoatCaptain(kayak);
    }

    const solo = isSoloKayak(kayak);
    const dirInput = frame.directMoveVector ?? frame.rawMoveVector ?? frame.aimVector;
    const hasDir = Boolean(dirInput && Math.hypot(dirInput.x, dirInput.y) > 0.1);
    const aimDirInput = frame.aimVector ?? dirInput;

    // 1. Directional Hydro-Drift Dash (Driver/Solo: sharp directional dodge; Tandem Gunner: hydro recoil boost!)
    if (frame.dashPressed) {
      if (
        h.config.dashEnabled &&
        p.dashCooldownTimer <= 0 &&
        p.dashTimer <= 0 &&
        h.canAffordDash(p)
      ) {
        const dashZoomies = h.getZoomiesMultiplier(p);
        p.dashTimer = WATERPARK.kayak.dashDuration;
        p.dashCooldownTimer = h.config.dashCooldown;
        if (h.config.dashEnergyCost > 0) {
          p.energy = Math.max(0, p.energy - h.config.dashEnergyCost);
        }
        if (solo || wp.seat === 'driver') {
          let dx = Math.cos(kayak.angle);
          let dy = Math.sin(kayak.angle);
          if (hasDir && dirInput) {
            const len = Math.hypot(dirInput.x, dirInput.y) || 1;
            dx = dirInput.x / len;
            dy = dirInput.y / len;
            // Smoothly snap heading halfway toward dodge direction for crisp water-carving feel!
            const targetAng = Math.atan2(dy, dx);
            kayak.angle = normalizeAngle(
              kayak.angle + normalizeAngle(targetAng - kayak.angle) * 0.55
            );
          }
          const surge = WATERPARK.kayak.dashImpulse * dashZoomies;
          // Dampen old orthogonal drift so Dash truly lets you dodge incoming Power Blasts!
          kayak.vel.x = kayak.vel.x * 0.28 + dx * surge;
          kayak.vel.y = kayak.vel.y * 0.28 + dy * surge;
          kayak.dashTimer = WATERPARK.kayak.dashDuration;
          kayak.dashDirSign = 1;
          kayak.pitchVel -= 1.8;
          p.dashDir = { x: dx, y: dy };
          const sternPt = {
            x: kayak.pos.x - dx * (WATERPARK.kayak.spineHalf * 0.7),
            y: kayak.pos.y - dy * (WATERPARK.kayak.spineHalf * 0.7),
          };
          this.spawnWaterSplash(sternPt, 32, 'paddle', kayak.z);
          h.spawnBurstParticles(sternPt, '#dffbff', 12, 185, kayak.z + 8);
          h.sounds.onDash?.(h.soundAt(p.pos, p));
          h.sounds.onPaddleStroke?.(h.soundAt(p.pos, p));
        } else {
          // Tandem Gunner: evasive hydro-jet recoil dash opposite water gun aim!
          const gunAngle = normalizeAngle(kayak.angle + kayak.gunRelAngle);
          const gx = Math.cos(gunAngle);
          const gy = Math.sin(gunAngle);
          const surge = WATERPARK.kayak.gunnerDashImpulse * dashZoomies;
          kayak.vel.x -= gx * surge;
          kayak.vel.y -= gy * surge;
          kayak.dashTimer = 0.24;
          kayak.dashDirSign = 0;
          kayak.gunRecoil = WATERPARK.gun.recoilTime;
          p.dashDir = { x: -gx, y: -gy };
          const muzzle = kayakGunMuzzleWorldPos(kayak);
          this.spawnWaterSplash(muzzle, 26, 'jet-hit', kayak.z);
          h.spawnBurstParticles(
            muzzle,
            '#99f6ff',
            14,
            210,
            kayak.z + WATERPARK.kayak.seatZ + 14
          );
          h.sounds.onDash?.(h.soundAt(muzzle, p));
        }
      }
    }

    // 2. Dock Disembark (Hold Jump near dock) & Tandem Seat Swap (Tap Jump ONLY when 2 players share the boat!)
    const nearDock = wp.boardCooldown <= 0 ? getNearestDockForKayak(h.arena, kayak) : null;
    if (nearDock) {
      if (frame.jumpPressed) {
        wp.jumpHoldStartedNearDock = true;
        wp.disembarkHoldTimer = 0;
      }
      if (wp.jumpHoldStartedNearDock) {
        if (frame.jumpHeld) {
          wp.disembarkHoldTimer += dt;
          if (wp.disembarkHoldTimer >= WATERPARK.kayak.disembarkHoldSec) {
            wp.disembarkHoldTimer = 0;
            wp.jumpHoldStartedNearDock = false;
            if (this.disembarkKayak(p, kayak)) {
              return;
            }
          }
        } else {
          wp.disembarkHoldTimer = 0;
          wp.jumpHoldStartedNearDock = false;
          if (!solo && kayak.swapCooldown <= 0) {
            this.swapKayakSeats(p, kayak);
          }
        }
      }
    } else {
      if (wp.jumpHoldStartedNearDock) {
        const quickRelease = !frame.jumpHeld && wp.disembarkHoldTimer < 0.25;
        wp.disembarkHoldTimer = 0;
        wp.jumpHoldStartedNearDock = false;
        if (quickRelease && !solo && kayak.swapCooldown <= 0) {
          this.swapKayakSeats(p, kayak);
        }
      } else if (!solo && frame.jumpPressed && kayak.swapCooldown <= 0) {
        this.swapKayakSeats(p, kayak);
      }
    }

    // 3. Linear energy drain while alive (eating fish restores shared boat energy)
    if (wp.fishEatTimer <= 0 && h.config.energyDrainMinutes > 0) {
      const drainPerSec = MAX_ENERGY / (h.config.energyDrainMinutes * 60);
      p.energy = Math.max(0, p.energy - drainPerSec * dt);
    }

    // 4. Plan A Controls
    let seatIdle = false;
    const halfArc = getKayakGunHalfArc(kayak);

    const shouldSkipBashForFish = (): boolean => {
      if (!this.hasEdibleFishInReach(kayak, p)) return false;
      const bashRad = WATERPARK.kayak.paddleBashRadius;
      for (const other of this.kayaks) {
        if (other.id === kayak.id || Math.abs(other.z - kayak.z) > 30) continue;
        if (kayakHullClosestPoint(kayak, other.pos).dist <= bashRad + WATERPARK.kayak.hullRadius) {
          return false;
        }
      }
      for (const b of h.bombs) {
        const bz = getWaterElevation(h.arena, b.pos);
        if (Math.abs(bz - kayak.z) <= 30 && kayakHullClosestPoint(kayak, b.pos).dist <= bashRad) {
          return false;
        }
      }
      return true;
    };

    if (solo) {
      if (frame.meleePressed && !shouldSkipBashForFish()) {
        this.triggerKayakPaddleBash(p, kayak);
      }

      const wasHeld = wp.gunHoldTime;
      const canChargePower = p.megaShotCharges > 0 || kayak.gunWater >= WATERPARK.gun.power.cost;
      const isChargingAim = Boolean(frame.dartHeld && wp.gunHoldTime >= 0.08);
      wp.aimingGun = isChargingAim;

      const hasSeparateAim = Boolean(
        frame.aimVector &&
          frame.directMoveVector &&
          (Math.abs(frame.aimVector.x - frame.directMoveVector.x) > 0.02 ||
            Math.abs(frame.aimVector.y - frame.directMoveVector.y) > 0.02)
      );
      const steerVec = isChargingAim && !hasSeparateAim ? null : dirInput;
      const moveX = steerVec ? steerVec.x : 0;
      const moveY = steerVec ? steerVec.y : 0;
      this.kayakDriverInput.set(kayak.id, {
        moveX,
        moveY,
        aimCharging: isChargingAim && !hasSeparateAim,
      });

      const turretInput = isChargingAim
        ? aimDirInput
        : hasSeparateAim
          ? frame.aimVector
          : dirInput;
      if (turretInput && Math.hypot(turretInput.x, turretInput.y) > 0.12) {
        const desiredWorld = Math.atan2(turretInput.y, turretInput.x);
        kayak.gunTargetRelAngle = clampGunRelAngle(desiredWorld - kayak.angle, halfArc);
      } else if (!isChargingAim) {
        kayak.gunTargetRelAngle = 0;
      }
      const diff = normalizeAngle(kayak.gunTargetRelAngle - kayak.gunRelAngle);
      const maxStep = WATERPARK.gun.slewRate * dt;
      kayak.gunRelAngle = clampGunRelAngle(
        kayak.gunRelAngle + Math.max(-maxStep, Math.min(maxStep, diff)),
        halfArc
      );

      if (frame.dartHeld) {
        if (canChargePower) {
          wp.gunHoldTime += dt;
          const charge = waterParkGunCharge(p, kayak);
          kayak.gunCharge = charge;
          if (charge >= 1 && wp.gunReadyAt === null) {
            wp.gunReadyAt = h.simTime;
            h.sounds.onWaterReady?.(h.soundAt(p.pos, p));
          }
        } else {
          wp.gunHoldTime += dt;
          kayak.gunCharge = 0;
        }
      } else if (wasHeld > 0) {
        const isPower =
          canChargePower && wasHeld >= WATERPARK.gun.power.chargeSeconds - 1e-4;
        wp.gunHoldTime = 0;
        wp.gunReadyAt = null;
        kayak.gunCharge = 0;
        this.fireWaterParkJet(p, kayak, isPower, aimDirInput);
      } else if (frame.dartPressed) {
        this.fireWaterParkJet(p, kayak, false, aimDirInput);
      } else {
        kayak.gunCharge = 0;
      }

      seatIdle =
        !hasDir &&
        !frame.dartHeld &&
        !frame.dartPressed &&
        !frame.meleePressed &&
        wp.gunHoldTime <= 0 &&
        kayak.gunRecoil <= 0.05;
    } else if (wp.seat === 'driver') {
      if (frame.meleePressed && !shouldSkipBashForFish()) {
        this.triggerKayakPaddleBash(p, kayak);
      }
      const moveX = hasDir && dirInput ? dirInput.x : 0;
      const moveY = hasDir && dirInput ? dirInput.y : 0;
      this.kayakDriverInput.set(kayak.id, { moveX, moveY, aimCharging: false });
      wp.gunHoldTime = 0;
      wp.gunReadyAt = null;
      wp.aimingGun = false;
      seatIdle = !hasDir && !frame.meleePressed;
    } else if (wp.seat === 'gunner') {
      const pressingDir = Boolean(
        aimDirInput && Math.hypot(aimDirInput.x, aimDirInput.y) > 0.12
      );
      wp.aimingGun = Boolean(pressingDir || frame.dartHeld);
      if (pressingDir && aimDirInput) {
        const desiredWorld = Math.atan2(aimDirInput.y, aimDirInput.x);
        kayak.gunTargetRelAngle = clampGunRelAngle(desiredWorld - kayak.angle, halfArc);
      }
      const diff = normalizeAngle(kayak.gunTargetRelAngle - kayak.gunRelAngle);
      const maxStep = WATERPARK.gun.slewRate * dt;
      kayak.gunRelAngle = clampGunRelAngle(
        kayak.gunRelAngle + Math.max(-maxStep, Math.min(maxStep, diff)),
        halfArc
      );

      const wasHeld = wp.gunHoldTime;
      const canChargePower = p.megaShotCharges > 0 || kayak.gunWater >= WATERPARK.gun.power.cost;
      if (frame.dartHeld) {
        if (canChargePower) {
          wp.gunHoldTime += dt;
          const charge = waterParkGunCharge(p, kayak);
          kayak.gunCharge = charge;
          if (charge >= 1 && wp.gunReadyAt === null) {
            wp.gunReadyAt = h.simTime;
            h.sounds.onWaterReady?.(h.soundAt(p.pos, p));
          }
        } else {
          wp.gunHoldTime += dt;
          kayak.gunCharge = 0;
        }
      } else if (wasHeld > 0) {
        const isPower =
          canChargePower && wasHeld >= WATERPARK.gun.power.chargeSeconds - 1e-4;
        wp.gunHoldTime = 0;
        wp.gunReadyAt = null;
        kayak.gunCharge = 0;
        this.fireWaterParkJet(p, kayak, isPower);
      } else if (frame.dartPressed) {
        this.fireWaterParkJet(p, kayak, false);
      } else {
        kayak.gunCharge = 0;
      }

      seatIdle =
        !pressingDir &&
        !frame.dartHeld &&
        !frame.dartPressed &&
        !frame.meleePressed &&
        wp.gunHoldTime <= 0 &&
        kayak.gunRecoil <= 0.05;
    }

    // 5. Manual Healing Pack grooming aboard kayak (Hold Paw away from edible fish, matching all other maps!)
    wp.idleGroomTimer = 0;
    const canManualGroom =
      seatIdle &&
      !wp.eatingFish &&
      wp.fishEatTimer <= 0 &&
      p.dashTimer <= 0 &&
      !frame.dashPressed &&
      !wp.jumpHoldStartedNearDock &&
      wp.seatHopTimer <= 0 &&
      p.hurtFlashTimer <= 0.04;

    if (p.isHealing) {
      if (!canManualGroom || !frame.meleeHeld || p.healPackRemaining <= 0.01) {
        h.stopHealing(p, true);
      }
    } else if (
      canManualGroom &&
      frame.meleeHeld &&
      p.pawHoldTimer >= PAW_GROOM_HOLD_TIME &&
      p.healPackRemaining > 0.01 &&
      !this.hasEdibleFishInReach(kayak, p)
    ) {
      if (p.hp >= p.maxHp - 0.05) {
        p.hp = p.maxHp;
        if (p.healNoticeCooldown <= 0) {
          p.healNoticeCooldown = 1.25;
          h.foodNoticeEvents.push({
            id: h.nextId(),
            playerId: p.id,
            pos: { x: p.pos.x, y: p.pos.y },
            z: p.z,
            text: 'FULL HP!',
            kind: 'finished',
            timer: 0,
            duration: 0.9,
          });
        }
      } else {
        p.isHealing = true;
        p.healTargetId = null;
        p.healPhase = 0;
        p.healGroomSide = p.healGroomSide === 1 ? -1 : 1;
        p.healSoundTimer = 0.06;
        p.healParticleTimer = 0.04;
      }
    }

    if (p.isHealing) {
      const healRate = Math.max(1, h.config.tomeHealRate);
      const healGain = Math.min(healRate * dt, p.healPackRemaining, p.maxHp - p.hp);
      p.hp = Math.min(p.maxHp, p.hp + healGain);
      p.healPackRemaining = Math.max(0, p.healPackRemaining - healGain);
      p.healPhase += dt * 3.2;
      if (p.healSoundTimer <= 0) {
        p.healSoundTimer = 0.28;
        h.sounds.onHealLick?.(h.soundAt(p.pos, p));
      }
      if (p.healParticleTimer <= 0) {
        p.healParticleTimer = 0.2;
        h.spawnBurstParticles(p.pos, '#34d399', 3, 60, p.z + 18);
      }
      if (p.healPackRemaining <= 0.01) {
        p.healPackRemaining = 0;
        p.healPackTimer = 0;
        p.healPackDuration = 0;
        h.stopHealing(p, true);
        h.sounds.onHealFinish?.(h.soundAt(p.pos, p));
        h.spawnBurstParticles(p.pos, '#34d399', 12, 165, p.z + 18);
        h.spawnBurstParticles(p.pos, '#d1fae5', 8, 125, p.z + 20);
        h.foodNoticeEvents.push({
          id: h.nextId(),
          playerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          text: 'PACK USED!',
          kind: 'finished',
          timer: 0,
          duration: 1.0,
        });
      } else if (p.hp >= p.maxHp - 0.01) {
        p.hp = p.maxHp;
        h.stopHealing(p, true);
        h.sounds.onHealFinish?.(h.soundAt(p.pos, p));
        h.spawnBurstParticles(p.pos, '#6ee7b7', 10, 155, p.z + 18);
        h.foodNoticeEvents.push({
          id: h.nextId(),
          playerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          text: 'FULL HP!',
          kind: 'finished',
          timer: 0,
          duration: 0.95,
        });
      }
    }
  }

  private pickSafeWhirlpoolLaunchAngle(k: KayakEntity): number {
    const h = this.host;
    const wh = h.arena.waterpark?.whirlpool;
    if (!wh) return k.angle;
    const baseAngle = normalizeAngle(
      k.vortexCaptureAngle + (this.whirlpoolState?.direction ?? 1) * 0.65
    );
    const landDist = Math.min(wh.outerRadius + 40, Math.max(wh.midRadius + 95, 470));
    let bestAngle = baseAngle;
    let bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const ang = normalizeAngle(baseAngle + (i / 16) * Math.PI * 2);
      const landPt = {
        x: wh.center.x + Math.cos(ang) * landDist,
        y: wh.center.y + Math.sin(ang) * landDist,
      };
      if (!isOpenLakeSpot(h.arena, landPt, 62)) continue;
      const alignBonus = Math.cos(normalizeAngle(ang - baseAngle)) * 40;
      const duckClear = this.whirlpoolState
        ? Math.min(
            ...this.whirlpoolState.ducks.map(
              (d) => Math.hypot(landPt.x - d.pos.x, landPt.y - d.pos.y) - d.radius
            )
          )
        : 200;
      const score = alignBonus + Math.min(180, duckClear);
      if (score > bestScore) {
        bestScore = score;
        bestAngle = ang;
      }
    }
    return bestAngle;
  }

  private driftWhirlpoolItems(dt: number): void {
    const h = this.host;
    const wh = h.arena.waterpark?.whirlpool;
    const whState = this.whirlpoolState;
    if (!wh || !whState || whState.flowStrength < 0.04) return;

    const driftEntity = (
      pos: Vec2,
      pad: number,
      minBandR: number,
      maxBandR: number,
      allowInner: boolean
    ) => {
      const dx = pos.x - wh.center.x;
      const dy = pos.y - wh.center.y;
      const r = Math.hypot(dx, dy);
      if (r < wh.eyeRadius + 24 || r > wh.outerRadius + 95) return;
      const rx = dx / r;
      const ry = dy / r;
      const tx = -ry * whState.flowSigned;
      const ty = rx * whState.flowSigned;
      let radialCorrection = -4.0 * whState.flowStrength;
      if (r < minBandR) radialCorrection = (minBandR - r) * 0.65;
      else if (r > maxBandR) radialCorrection = -(r - maxBandR) * 0.35;
      const innerBoost = allowInner ? 1.42 : 1.0;
      const spd =
        WATERPARK.whirlpool.itemDriftSpeed *
        innerBoost *
        (0.45 + 0.55 * (1 - Math.max(0, r - wh.midRadius) / 420));
      const cand = {
        x: pos.x + (tx * spd + rx * radialCorrection) * dt,
        y: pos.y + (ty * spd + ry * radialCorrection) * dt,
      };
      const blockedByDuck = whState.ducks.some(
        (dk) => Math.hypot(cand.x - dk.pos.x, cand.y - dk.pos.y) < dk.radius + pad + 8
      );
      if (!blockedByDuck && isOpenLakeSpot(h.arena, cand, pad, true, allowInner)) {
        pos.x = cand.x;
        pos.y = cand.y;
      }
    };

    for (const bomb of h.bombs) {
      driftEntity(bomb.pos, 26, wh.innerRadius + 28, wh.outerRadius + 40, false);
    }
    for (const box of h.boxes) {
      const tier = box.rewardTier ?? 1;
      if (tier === 3) {
        driftEntity(box.pos, 22, wh.eyeRadius + 38, wh.innerRadius - 12, true);
      } else if (tier === 2) {
        driftEntity(box.pos, 24, wh.innerRadius + 22, wh.midRadius + 24, false);
      } else {
        driftEntity(box.pos, 24, wh.midRadius + 35, wh.outerRadius + 45, false);
      }
      const liveTier = getWhirlpoolRewardTier(h.arena, box.pos);
      if (liveTier > tier) {
        box.rewardTier = liveTier;
        box.radius = liveTier === 3 ? BOX_RADIUS + 5 : BOX_RADIUS + 2;
      }
    }
  }

  private hasEdibleFishInReach(kayak: KayakEntity, p: PlayerState): boolean {
    const h = this.host;
    const driver = kayak.driverId !== null ? h.players[kayak.driverId] : null;
    const gunner = kayak.gunnerId !== null ? h.players[kayak.gunnerId] : null;
    const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
    const totalRoom = crew.reduce((sum, c) => sum + Math.max(0, c.maxEnergy - c.energy), 0);
    if (totalRoom < 0.1) return false;

    const inReach = (srcPos: Vec2, baseReach: number): boolean => {
      const srcZ = getWaterElevation(h.arena, srcPos, this.whirlpoolState);
      if (Math.abs(kayak.z - srcZ) > 34) return false;
      const reach = baseReach + WATERPARK.fish.pawExtraReach;
      return (
        kayakHullClosestPoint(kayak, srcPos).dist <= reach ||
        Math.hypot(p.pos.x - srcPos.x, p.pos.y - srcPos.y) <= reach
      );
    };

    const school = this.fishSchool;
    if (
      school &&
      school.phase === 'active' &&
      school.amount > 0.01 &&
      inReach(school.pos, WATERPARK.fish.schoolEatReach)
    ) {
      return true;
    }
    return this.waterFish.some(
      (fish) => fish.amount > 0.01 && inReach(fish.pos, WATERPARK.fish.surfaceEatReach)
    );
  }

  public updateKayaks(dt: number): void {
    const h = this.host;
    const wpCfg = h.arena.waterpark;
    if (!wpCfg) return;
    const pool = wpCfg.waterfallPool;
    const whCfg = wpCfg.whirlpool;
    const whState = this.whirlpoolState;

    if (whCfg && whState) {
      const { warningStarted, reversed } = stepWhirlpoolState(h.arena, whState, dt);
      if (warningStarted) {
        h.sounds.onWaterReady?.(h.soundAt(whCfg.center));
      }
      if (reversed) {
        const cz = getWaterElevation(h.arena, whCfg.center, whState);
        this.spawnWaterSplash(whCfg.center, whCfg.innerRadius * 0.85, 'waterfall', cz);
        h.sounds.onWaterSplash?.(h.soundAt(whCfg.center), false);
      }
      this.driftWhirlpoolItems(dt);
    }

    for (const k of this.kayaks) {
      k.swapCooldown = Math.max(0, k.swapCooldown - dt);
      k.gunRecoil = Math.max(0, k.gunRecoil - dt);
      k.hitFlash = Math.max(0, k.hitFlash - dt);
      k.paddleSoundCooldown = Math.max(0, k.paddleSoundCooldown - dt);
      k.dashTimer = Math.max(0, k.dashTimer - dt);
      k.plungeBoostTimer = Math.max(0, k.plungeBoostTimer - dt);
      k.paddleBashTimer = Math.max(0, k.paddleBashTimer - dt);
      k.vortexImmunityTimer = Math.max(0, k.vortexImmunityTimer - dt);
      if (k.dashTimer <= 0) k.dashDirSign = 0;

      if (k.driverId !== null) {
        const d = h.players[k.driverId];
        if (!d || d.hp <= 0 || d.waterpark?.kayakId !== k.id) k.driverId = null;
      }
      if (k.gunnerId !== null) {
        const g = h.players[k.gunnerId];
        if (!g || g.hp <= 0 || g.waterpark?.kayakId !== k.id) {
          k.gunnerId = null;
          k.gunCharge = 0;
        }
      }
      if (k.driverId === null && k.gunnerId !== null) {
        this.normalizeSoloBoatCaptain(k);
      }

      const driver = k.driverId !== null ? h.players[k.driverId] : null;
      const gunner = k.gunnerId !== null ? h.players[k.gunnerId] : null;
      k.team = driver?.team ?? gunner?.team ?? null;

      // Active Whirlpool Eye Capture Swirl -> Crystal Geyser Eruption!
      if (whCfg && whState && k.vortexCaptureTimer > 0) {
        k.vortexCaptureTimer = Math.max(0, k.vortexCaptureTimer - dt);
        const capDur = WATERPARK.whirlpool.captureDuration;
        const progress = 1 - k.vortexCaptureTimer / Math.max(0.01, capDur);
        const spinDir = whState.direction;
        k.vortexCaptureAngle = normalizeAngle(
          k.vortexCaptureAngle + spinDir * (5.2 + progress * 7.5) * dt
        );
        const spiralR = Math.max(12, whCfg.eyeRadius * (1 - progress * 0.72));
        k.pos.x = whCfg.center.x + Math.cos(k.vortexCaptureAngle) * spiralR;
        k.pos.y = whCfg.center.y + Math.sin(k.vortexCaptureAngle) * spiralR;
        k.angle = normalizeAngle(k.vortexCaptureAngle + spinDir * Math.PI * 0.5);
        k.vel.x = 0;
        k.vel.y = 0;
        k.angVel = spinDir * 4.8;
        k.z = -whCfg.funnelDepth * (0.72 + progress * 0.36);
        k.pitch = 0.42;
        k.roll = spinDir * 0.36;
        k.paddleMode = 'idle';
        k.leftBladeDip = 0;
        k.rightBladeDip = 0;
        if (h.visualRand() < dt * 20) {
          h.spawnBurstParticles(k.pos, '#e0fbff', 3, 140, k.z + 10);
        }

        if (k.vortexCaptureTimer <= 0) {
          whState.geyserTimer = WATERPARK.whirlpool.geyserDuration;
          whState.geyserDuration = WATERPARK.whirlpool.geyserDuration;
          k.vortexLaunchAngle = this.pickSafeWhirlpoolLaunchAngle(k);

          const recentAttacker =
            k.lastHitBy !== undefined && h.simTime - (k.lastHitTime ?? -99) <= 5.5
              ? h.players[k.lastHitBy]
              : undefined;
          const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
          for (const member of crew) {
            const attacker =
              recentAttacker && h.areEnemies(recentAttacker, member)
                ? recentAttacker
                : undefined;
            h.damagePlayer(member, WATERPARK.whirlpool.geyserDamage, 0, 0, 'spring', attacker);
            if (member.waterpark && member.hp <= 0 && attacker) {
              member.waterpark.killedBy = attacker.id;
            }
          }

          k.plungeTimer = 1.8;
          k.z = -whCfg.funnelDepth * 0.35;
          k.vz = WATERPARK.whirlpool.geyserVz;
          k.vel.x = Math.cos(k.vortexLaunchAngle) * WATERPARK.whirlpool.geyserLaunchSpeed;
          k.vel.y = Math.sin(k.vortexLaunchAngle) * WATERPARK.whirlpool.geyserLaunchSpeed;
          k.angle = k.vortexLaunchAngle;
          k.angVel = 0;
          k.pitchVel = -3.8;
          k.vortexImmunityTimer = WATERPARK.whirlpool.geyserImmunitySec;

          this.spawnWaterSplash(whCfg.center, 118, 'geyser', -whCfg.funnelDepth * 0.4);
          h.sounds.onWaterSplash?.(h.soundAt(whCfg.center), true);
          h.spawnBurstParticles(whCfg.center, '#ffffff', 36, 360, 12);
          h.spawnBurstParticles(whCfg.center, '#67e8f9', 30, 310, 18);
          h.spawnBurstParticles(whCfg.center, '#bae6fd', 22, 260, 26);
        }
        continue;
      }

      const cur = sampleWaterCurrent(h.arena, k.pos, k.z, whState);
      k.inRapid = cur.inRapid;
      k.onRamp = cur.onRamp;

      const preSpd = Math.hypot(k.vel.x, k.vel.y);
      if (k.gunRefillDelay > 0) {
        k.gunRefillDelay = Math.max(0, k.gunRefillDelay - dt);
      } else if (k.gunWater < WATERPARK.gun.capacity) {
        const moveFrac = Math.min(1, preSpd / 190);
        const refillRate = k.inRapid
          ? WATERPARK.gun.refillRateRapid
          : WATERPARK.gun.refillRateIdle +
            moveFrac * (WATERPARK.gun.refillRateMoving - WATERPARK.gun.refillRateIdle);
        k.gunWaterRefill += refillRate * dt;
        while (k.gunWaterRefill >= 1 && k.gunWater < WATERPARK.gun.capacity) {
          k.gunWater++;
          k.gunWaterRefill -= 1;
        }
        if (k.gunWater >= WATERPARK.gun.capacity) {
          k.gunWaterRefill = 0;
        }
      } else {
        k.gunWaterRefill = 0;
      }

      k.prevLeftDip = k.leftBladeDip;
      k.prevRightDip = k.rightBladeDip;

      const fx = Math.cos(k.angle);
      const fy = Math.sin(k.angle);
      const rx = -fy;
      const ry = fx;

      if (driver) {
        k.emptyTimer = 0;
        k.returningHome = false;
        const input = this.kayakDriverInput.get(k.id) ?? {
          moveX: 0,
          moveY: 0,
          aimCharging: false,
        };
        const statScale = h.getEffectiveStatScale(driver);
        const moveMag = Math.min(1, Math.hypot(input.moveX, input.moveY));

        if (moveMag > 0.08 && k.plungeTimer <= 0) {
          k.paddleSpool = Math.min(1, k.paddleSpool + WATERPARK.kayak.spoolUpRate * dt);
          const spoolCurve =
            0.22 + 0.78 * (k.paddleSpool * k.paddleSpool * (3 - 2 * k.paddleSpool));

          const desiredAngle = Math.atan2(input.moveY, input.moveX);
          const angErr = normalizeAngle(desiredAngle - k.angle);

          const desiredAngVel = Math.max(
            -WATERPARK.kayak.maxAngVel,
            Math.min(
              WATERPARK.kayak.maxAngVel,
              angErr * WATERPARK.kayak.turnKp * Math.max(0.75, statScale)
            )
          );
          k.angVel += (desiredAngVel - k.angVel) * Math.min(1, WATERPARK.kayak.turnKd * 3.6 * dt);

          const align = Math.max(0.22, Math.cos(angErr));
          const fwdAccel = WATERPARK.kayak.fwdAccel * statScale * moveMag * align * spoolCurve;
          const nx = input.moveX / (Math.hypot(input.moveX, input.moveY) || 1);
          const ny = input.moveY / (Math.hypot(input.moveX, input.moveY) || 1);
          const carveAssist = WATERPARK.kayak.driftAssistAccel * statScale * moveMag * spoolCurve;
          k.vel.x += (fx * fwdAccel + nx * carveAssist) * dt;
          k.vel.y += (fy * fwdAccel + ny * carveAssist) * dt;

          if (k.dashTimer > 0 && k.dashDirSign !== 0) {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * 16.5 * Math.max(0.75, statScale);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          } else if (angErr < -0.45) {
            k.paddleMode = 'turn-left';
            k.paddlePhase += dt * (8.5 + moveMag * 3.0) * Math.max(0.65, statScale);
            k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 6);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
          } else if (angErr > 0.45) {
            k.paddleMode = 'turn-right';
            k.paddlePhase += dt * (8.5 + moveMag * 3.0) * Math.max(0.65, statScale);
            k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 6);
            k.leftBladeDip = Math.max(0, Math.sin(k.paddlePhase));
          } else {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * (7.5 + moveMag * 3.4) * Math.max(0.65, statScale);
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          }
        } else {
          k.paddleSpool = Math.max(0, k.paddleSpool - WATERPARK.kayak.spoolDownRate * dt);
          if (k.dashTimer > 0 && k.dashDirSign !== 0) {
            k.paddleMode = 'forward';
            k.paddlePhase += dt * 16.5;
            k.rightBladeDip = Math.max(0, Math.sin(k.paddlePhase));
            k.leftBladeDip = Math.max(0, -Math.sin(k.paddlePhase));
          } else {
            k.paddleMode = 'idle';
            k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 5);
            k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 5);
          }
        }

        if (k.dashTimer > 0 && k.dashDirSign !== 0 && k.plungeTimer <= 0) {
          const dashThrust = WATERPARK.kayak.dashAccel * h.getZoomiesMultiplier(driver);
          k.vel.x += driver.dashDir.x * dashThrust * dt;
          k.vel.y += driver.dashDir.y * dashThrust * dt;
        }

        const seatPt = kayakSeatWorldPos(k, 'driver');
        const checkBladeSplash = (dip: number, prevDip: number, sideSign: -1 | 1) => {
          if (prevDip < 0.62 && dip >= 0.62 && k.plungeTimer <= 0) {
            const bladePt = {
              x: seatPt.x + rx * sideSign * 30,
              y: seatPt.y + ry * sideSign * 30,
            };
            this.spawnWaterSplash(bladePt, 18, 'paddle', k.z);
            h.spawnBurstParticles(bladePt, '#dffbff', 5, 85, k.z + 3);
            if (k.paddleSoundCooldown <= 0) {
              k.paddleSoundCooldown = 0.28;
              h.sounds.onPaddleStroke?.(h.soundAt(bladePt, driver));
            }
            k.rollVel += sideSign * 0.42;
          }
        };
        checkBladeSplash(k.leftBladeDip, k.prevLeftDip, -1);
        checkBladeSplash(k.rightBladeDip, k.prevRightDip, 1);
      } else {
        k.paddleSpool = Math.max(0, k.paddleSpool - WATERPARK.kayak.spoolDownRate * dt);
        k.paddleMode = 'idle';
        k.leftBladeDip = Math.max(0, k.leftBladeDip - dt * 5);
        k.rightBladeDip = Math.max(0, k.rightBladeDip - dt * 5);

        if (!gunner) {
          k.gunCharge = 0;
          const dxHome = k.homePos.x - k.pos.x;
          const dyHome = k.homePos.y - k.pos.y;
          const distHome = Math.hypot(dxHome, dyHome);
          if (distHome > 26) {
            const homeDock = wpCfg.docks[k.homeSide];
            const waitingOnDock = h.players.some(
              (p) =>
                p.hp > 0 && p.waterpark?.kayakId === null && isOnDock(homeDock, p.pos, 32)
            );
            const hasHomeBoatReady = this.kayaks.some(
              (other) =>
                other.id !== k.id &&
                other.driverId === null &&
                other.gunnerId === null &&
                Math.hypot(
                  other.pos.x - homeDock.waterEdgeX,
                  other.pos.y - (homeDock.y + homeDock.h * 0.5)
                ) < 260
            );
            const delay =
              waitingOnDock && !hasHomeBoatReady
                ? WATERPARK.kayak.emptyReturnUrgentDelay
                : WATERPARK.kayak.emptyReturnDelay;
            k.emptyTimer += dt;
            if (k.emptyTimer >= delay) {
              k.returningHome = true;
              const onHighPool = Boolean(pool && k.z >= pool.elevation * 0.55);
              const goalX = onHighPool ? k.pos.x : k.homePos.x;
              const goalY = onHighPool && pool ? pool.dropEdgeY + 120 : k.homePos.y;
              const gx = goalX - k.pos.x;
              const gy = goalY - k.pos.y;
              const gd = Math.hypot(gx, gy) || 1;
              const desiredAngle = Math.atan2(gy, gx);
              const err = normalizeAngle(desiredAngle - k.angle);
              k.angVel += Math.max(-1, Math.min(1, err * 1.8)) * 5.2 * dt;
              const pull = Math.min(1, distHome / 80);
              k.vel.x += (gx / gd) * WATERPARK.kayak.emptyReturnSpeed * 2.1 * pull * dt;
              k.vel.y += (gy / gd) * WATERPARK.kayak.emptyReturnSpeed * 2.1 * pull * dt;
            }
          } else {
            k.emptyTimer = 0;
            k.returningHome = false;
            const angErr = normalizeAngle(k.homeAngle - k.angle);
            k.angVel += Math.max(-1, Math.min(1, angErr * 2.0)) * 3.2 * dt;
            k.pos.x += dxHome * Math.min(1, dt * 2.2);
            k.pos.y += dyHome * Math.min(1, dt * 2.2);
          }
        }
      }

      const mooredAtHome =
        !driver &&
        !gunner &&
        !k.returningHome &&
        Math.hypot(k.homePos.x - k.pos.x, k.homePos.y - k.pos.y) <= 68;

      if (k.plungeTimer <= 0 && !mooredAtHome && (cur.ax !== 0 || cur.ay !== 0)) {
        const curScale = k.returningHome ? 0.25 : 1.0;
        k.vel.x += cur.ax * curScale * dt;
        k.vel.y += cur.ay * curScale * dt;
      }
      if (mooredAtHome && k.hitFlash <= 0) {
        k.vel.x *= Math.exp(-5.0 * dt);
        k.vel.y *= Math.exp(-5.0 * dt);
        k.pos.x += (k.homePos.x - k.pos.x) * Math.min(1, dt * 3.5);
        k.pos.y += (k.homePos.y - k.pos.y) * Math.min(1, dt * 3.5);
      }

      const dragScale =
        k.plungeTimer > 0
          ? 0.25
          : k.plungeBoostTimer > 0
            ? 0.72
            : cur.inRapid && !cur.onRamp
              ? 0.74
              : 1.0;
      const vFwd = k.vel.x * fx + k.vel.y * fy;
      const vLat = k.vel.x * rx + k.vel.y * ry;
      const nextFwd = vFwd * Math.exp(-WATERPARK.kayak.fwdDrag * dragScale * dt);
      const nextLat = vLat * Math.exp(-WATERPARK.kayak.latDrag * dragScale * dt);
      k.vel.x = fx * nextFwd + rx * nextLat;
      k.vel.y = fy * nextFwd + ry * nextLat;

      const spd = Math.hypot(k.vel.x, k.vel.y);
      const boostBonus = k.plungeBoostTimer > 0 ? WATERPARK.waterfall.boostSpeedBonus : 0;
      const baseCap = WATERPARK.kayak.maxSpeed + cur.speedBonus + boostBonus;
      const speedCap =
        k.dashTimer > 0 ? Math.max(WATERPARK.kayak.dashMaxSpeed, baseCap + 100) : baseCap;
      if (spd > speedCap) {
        k.vel.x *= speedCap / spd;
        k.vel.y *= speedCap / spd;
      }

      k.angVel = Math.max(
        -WATERPARK.kayak.maxAngVel,
        Math.min(WATERPARK.kayak.maxAngVel, k.angVel * Math.exp(-WATERPARK.kayak.angDrag * dt))
      );

      k.pos.x += k.vel.x * dt;
      k.pos.y += k.vel.y * dt;
      k.angle = normalizeAngle(k.angle + k.angVel * dt);
      k.wakePhase += dt * (1.8 + spd * 0.032);

      // Waterfall Plunge OR Whirlpool Crystal Geyser Airborne Arc & Splashdown!
      if (k.plungeTimer > 0) {
        k.plungeTimer = Math.max(0, k.plungeTimer - dt);
        const grav = whCfg ? WATERPARK.whirlpool.geyserGravity : WATERPARK.waterfall.plungeGravity;
        k.vz -= grav * dt;
        k.z += k.vz * dt;
        const landSurfZ = getWaterElevation(h.arena, k.pos, whState);
        const landed = whCfg ? k.vz < 0 && k.z <= landSurfZ : k.z <= 0;
        if (landed) {
          k.z = whCfg ? landSurfZ : 0;
          k.vz = 0;
          k.plungeTimer = 0;
          k.plungeBoostTimer = whCfg
            ? WATERPARK.whirlpool.geyserBoostDuration
            : WATERPARK.waterfall.boostDuration;
          k.gunWater = WATERPARK.gun.capacity;
          k.gunWaterRefill = 0;
          k.gunRefillDelay = 0;
          if (!whCfg) {
            k.vel.y = Math.max(k.vel.y, WATERPARK.waterfall.plungeLaunchSpeed + 105);
          }
          k.pitchVel = -3.4;
          const waveR = whCfg
            ? WATERPARK.whirlpool.geyserSplashRadius
            : WATERPARK.waterfall.splashWaveRadius;
          const waveImp = whCfg
            ? WATERPARK.whirlpool.geyserSplashImpulse
            : WATERPARK.waterfall.splashWaveImpulse;
          this.spawnWaterSplash(k.pos, 96, whCfg ? 'geyser' : 'waterfall', k.z);
          h.sounds.onWaterSplash?.(h.soundAt(k.pos), true);
          h.spawnBurstParticles(k.pos, '#ffffff', 30, 310, k.z + 14);
          h.spawnBurstParticles(k.pos, '#67e8f9', 26, 260, k.z + 12);

          for (const other of this.kayaks) {
            if (other.id === k.id || Math.abs(other.z - k.z) > 36) continue;
            if (k.team !== null && other.team === k.team) continue;
            const cp = kayakHullClosestPoint(other, k.pos);
            if (cp.dist > waveR) continue;
            const dx = cp.point.x - k.pos.x;
            const dy = cp.point.y - k.pos.y;
            const d = Math.hypot(dx, dy) || 1;
            const falloff = 0.5 + 0.5 * (1 - cp.dist / waveR);
            applyKayakImpulseAtPoint(
              other,
              cp.point,
              (dx / d) * waveImp * falloff,
              (dy / d) * waveImp * falloff,
              0.6
            );
          }
        }
      } else {
        const surfZ = getWaterElevation(h.arena, k.pos, whState);
        if (
          whCfg &&
          whState &&
          k.vortexImmunityTimer <= 0 &&
          whState.flowStrength > 0.22 &&
          Math.hypot(k.pos.x - whCfg.center.x, k.pos.y - whCfg.center.y) < whCfg.eyeRadius
        ) {
          k.vortexCaptureTimer = WATERPARK.whirlpool.captureDuration;
          k.vortexCaptureAngle = Math.atan2(k.pos.y - whCfg.center.y, k.pos.x - whCfg.center.x);
          k.vortexLaunchAngle = this.pickSafeWhirlpoolLaunchAngle(k);
          k.dashTimer = 0;
          this.spawnWaterSplash(k.pos, 58, 'geyser', surfZ);
          h.sounds.onWaterSplash?.(h.soundAt(k.pos), false);
          h.spawnBurstParticles(k.pos, '#a5f3fc', 18, 220, surfZ + 8);
        } else if (
          pool &&
          k.z >= pool.elevation * 0.58 &&
          k.pos.y > pool.dropEdgeY - 4 &&
          k.pos.x >= pool.x - 12 &&
          k.pos.x <= pool.x + pool.w + 12
        ) {
          k.plungeTimer = 1.45;
          k.vz = WATERPARK.waterfall.plungeHopVz;
          k.vel.y = Math.max(k.vel.y + 95, WATERPARK.waterfall.plungeLaunchSpeed);
          k.pitchVel = 3.6;
          this.spawnWaterSplash({ x: k.pos.x, y: pool.dropEdgeY }, 46, 'waterfall', pool.elevation);
          h.spawnBurstParticles(
            { x: k.pos.x, y: pool.dropEdgeY },
            '#e0fbff',
            16,
            210,
            pool.elevation + 6
          );
          h.sounds.onWaterSplash?.(h.soundAt(k.pos), false);
        } else {
          k.z += (surfZ - k.z) * Math.min(1, dt * 16);
          if (Math.abs(surfZ - k.z) < 0.25) k.z = surfZ;
          k.vz = 0;
        }
      }

      // Visual spring-damper hull roll & pitch
      let targetRoll = Math.max(-0.22, Math.min(0.22, -k.angVel * 0.055));
      let targetPitch = 0;
      if (k.plungeTimer > 0) {
        targetPitch = Math.max(-0.42, Math.min(0.56, -k.vz * 0.0011));
      } else if (whCfg) {
        const surf = evaluateWhirlpoolSurface(whCfg, k.pos, whState);
        const slopePitch = -(surf.dzdx * fx + surf.dzdy * fy) * 1.18;
        const slopeRoll = -(surf.dzdx * rx + surf.dzdy * ry) * 1.25;
        targetPitch = Math.max(-0.44, Math.min(0.44, slopePitch));
        targetRoll = Math.max(-0.45, Math.min(0.45, targetRoll + slopeRoll));
      } else if (cur.onRamp && cur.rampSide) {
        const uphillDot = fx * (cur.rampSide === 'left' ? 1 : -1);
        targetPitch = -uphillDot * 0.36;
      }
      k.rollVel += ((targetRoll - k.roll) * 28 - k.rollVel * 5.2) * dt;
      k.roll = Math.max(-0.52, Math.min(0.52, k.roll + k.rollVel * dt));
      k.pitchVel += ((targetPitch - k.pitch) * 24 - k.pitchVel * 5.0) * dt;
      k.pitch = Math.max(-0.48, Math.min(0.58, k.pitch + k.pitchVel * dt));
    }

    for (const k of this.kayaks) {
      if (k.vortexCaptureTimer > 0) continue;
      resolveKayakEnvironmentCollisions(h.arena, k, (pos, spd) => {
        h.sounds.onKayakBump?.(h.soundAt(pos), spd);
      });
    }
    if (whState && whState.ducks.length > 0) {
      resolveKayakDuckCollisions(this.kayaks, whState.ducks, (pos, spd) => {
        h.sounds.onKayakBump?.(h.soundAt(pos), spd);
      });
    }
    resolveKayakKayakCollisions(this.kayaks, (pos, spd) => {
      h.sounds.onKayakBump?.(h.soundAt(pos), spd);
    });

    for (const k of this.kayaks) {
      const crewPairs: [PlayerId | null, 'driver' | 'gunner'][] = [
        [k.driverId, 'driver'],
        [k.gunnerId, 'gunner'],
      ];
      for (const [pid, seat] of crewPairs) {
        if (pid === null) continue;
        const p = h.players[pid];
        if (!p || p.hp <= 0 || !p.waterpark) continue;
        const wp = p.waterpark;
        const targetOffset =
          seat === 'driver'
            ? WATERPARK.kayak.driverSeatOffset
            : WATERPARK.kayak.gunnerSeatOffset;
        let offset = targetOffset;
        let hopLift = 0;
        if (wp.seatHopTimer > 0 && wp.seatHopDuration > 0) {
          const u = 1 - Math.max(0, Math.min(1, wp.seatHopTimer / wp.seatHopDuration));
          offset = wp.seatHopFromOffset + (targetOffset - wp.seatHopFromOffset) * u;
          hopLift = Math.sin(u * Math.PI) * 24;
        }
        const seatPt = kayakSeatWorldPos(k, seat, offset);
        p.pos.x = seatPt.x;
        p.pos.y = seatPt.y;
        p.z = k.z + WATERPARK.kayak.seatZ + hopLift;
        p.groundZ = k.z + WATERPARK.kayak.seatZ;
        p.vz = 0;
        p.vel.x = k.vel.x;
        p.vel.y = k.vel.y;
        p.selfVel.x = k.vel.x;
        p.selfVel.y = k.vel.y;
        p.knockbackVel.x = 0;
        p.knockbackVel.y = 0;
        p.facingAngle =
          seat === 'driver' ? k.angle : normalizeAngle(k.angle + k.gunRelAngle);
      }

      const primaryOccId = k.driverId ?? k.gunnerId;
      if (primaryOccId !== null) {
        const breaker = h.players[primaryOccId];
        if (breaker && breaker.hp > 0) {
          for (const box of [...h.boxes]) {
            const boxZ = getWaterElevation(h.arena, box.pos, this.whirlpoolState);
            if (Math.abs(k.z - boxZ) > 30) continue;
            if (isPointInKayakHull(k, box.pos, box.radius + 5)) {
              h.breakBox(box, breaker);
            }
          }
        }
      }
    }
  }

  public restockWaterFish(initial: boolean): void {
    const h = this.host;
    const base = Math.round(h.config.maxTreats);
    if (base <= 0) return;
    const refill = Math.floor(h.extraFoodPlayers() / 2);
    const limit = base + refill;
    const count = initial
      ? limit
      : Math.min(Math.max(1, refill), Math.max(0, limit - this.waterFish.length));
    for (let i = 0; i < count; i++) this.trySpawnWaterFish();
  }

  private trySpawnWaterFish(): WaterFishEntity | null {
    const h = this.host;
    const pad = 80;
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidate: Vec2 = {
        x: pad + h.rand() * (h.arena.width - pad * 2),
        y: pad + h.rand() * (h.arena.height - pad * 2),
      };
      if (!isOpenLakeSpot(h.arena, candidate, 42)) continue;
      if (this.kayaks.some((k) => kayakHullClosestPoint(k, candidate).dist < 95)) continue;
      if (h.bombs.some((b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < 75)) {
        continue;
      }
      if (h.boxes.some((bx) => Math.hypot(bx.pos.x - candidate.x, bx.pos.y - candidate.y) < 70)) {
        continue;
      }
      if (
        this.waterFish.some((f) => Math.hypot(f.pos.x - candidate.x, f.pos.y - candidate.y) < 120)
      ) {
        continue;
      }
      if (
        this.fishSchool &&
        this.fishSchool.phase !== 'cooldown' &&
        Math.hypot(this.fishSchool.pos.x - candidate.x, this.fishSchool.pos.y - candidate.y) < 110
      ) {
        continue;
      }
      const cap = Math.max(10, h.config.treatEnergyAmount);
      const fish: WaterFishEntity = {
        id: h.allocEntityId(),
        pos: candidate,
        angle: h.visualRand() * Math.PI * 2,
        radius: WATERPARK.fish.surfaceRadius,
        amount: cap,
        maxAmount: cap,
        variant: Math.floor(h.visualRand() * 3) as 0 | 1 | 2,
        spawnAnimTimer: 0.35,
        pulsePhase: h.visualRand() * Math.PI * 2,
        hopPhase: h.visualRand() * Math.PI * 2,
        activeEaters: 0,
      };
      this.waterFish.push(fish);
      return fish;
    }
    return null;
  }

  public updateFish(dt: number, frames: PlayerControlFrame[]): void {
    const h = this.host;
    const wpCfg = h.arena.waterpark;
    if (!wpCfg) return;

    const school = this.fishSchool;
    if (school) {
      school.activeEaters = 0;
      school.pulsePhase += dt * (school.phase === 'active' ? 4.4 : 2.6);
      school.interval = Math.max(8, h.config.feederInterval);
      if (school.phase === 'cooldown') {
        if (h.config.feederPortionAmount > 0) {
          school.timer -= dt;
          if (school.timer <= 0) {
            const spots = wpCfg.schoolSpots;
            const rawIdx = school.spawnCount % spots.length;
            const spotIdx =
              school.flipSide && rawIdx >= 2 && (rawIdx ^ 1) < spots.length
                ? rawIdx ^ 1
                : rawIdx;
            const pick = spots[spotIdx] ?? {
              x: h.arena.width * 0.5,
              y: h.arena.height * 0.5,
            };
            school.pos = { x: pick.x, y: pick.y };
            school.phase = 'warning';
            school.timer = WATERPARK.fish.schoolWarnSec;
          }
        }
      } else if (school.phase === 'warning') {
        school.timer -= dt;
        if (school.timer <= 0) {
          const portion =
            h.config.feederPortionAmount + h.extraFoodPlayers() * FEEDER_EXTRA_PER_PLAYER;
          school.phase = 'active';
          school.maxAmount = Math.max(30, portion);
          school.amount = school.maxAmount;
          school.spawnCount += 1;
          school.timer = 0;
          const sz = getWaterElevation(h.arena, school.pos, this.whirlpoolState);
          this.spawnWaterSplash(school.pos, school.radius, 'fish', sz);
          h.sounds.onFishSchoolSpawn?.(h.soundAt(school.pos));
          h.spawnBurstParticles(school.pos, '#ffd166', 14, 175, sz + 14);
          h.spawnBurstParticles(school.pos, '#a5f3fc', 14, 165, sz + 10);
        }
      } else if (school.amount <= 0.01) {
        school.amount = 0;
        school.phase = 'cooldown';
        school.timer = school.interval;
      }
    }

    for (const fish of this.waterFish) {
      fish.activeEaters = 0;
      fish.spawnAnimTimer = Math.max(0, fish.spawnAnimTimer - dt);
      fish.pulsePhase += dt * 3.4;
      fish.hopPhase += dt * 2.8;
    }
    this.waterFish = this.waterFish.filter((f) => f.amount > 0.01);
    this.waterFishRefillTimer -= dt;
    if (this.waterFishRefillTimer <= 0) {
      this.waterFishRefillTimer += WATERPARK.fish.surfaceRefillInterval;
      this.restockWaterFish(false);
    }

    for (const p of h.players) {
      if (p.waterpark && (p.hp <= 0 || p.waterpark.kayakId === null)) {
        p.waterpark.eatingFish = false;
        p.waterpark.fishSatiated = false;
      }
    }
    for (const k of this.kayaks) {
      const driver = k.driverId !== null ? h.players[k.driverId] : null;
      const gunner = k.gunnerId !== null ? h.players[k.gunnerId] : null;
      const crew = [driver, gunner].filter((c): c is PlayerState => Boolean(c && c.hp > 0));
      if (crew.length === 0) continue;

      const wasEatingDriver = Boolean(driver?.waterpark?.eatingFish);
      const wasEatingGunner = Boolean(gunner?.waterpark?.eatingFish);
      for (const c of crew) {
        if (c.waterpark) {
          c.waterpark.eatingFish = false;
          c.waterpark.fishSatiated = false;
        }
      }

      const canHoldEat = (c: PlayerState | null, wasEating: boolean): boolean => {
        if (!c || c.hp <= 0 || !c.waterpark) return false;
        if (c.isHealing) return false;
        if (c.dashTimer > 0 || c.hurtFlashTimer > 0.04) return false;
        if (c.waterpark.jumpHoldStartedNearDock || c.waterpark.seatHopTimer > 0) return false;
        if (c.waterpark.gunHoldTime > 0) return false;
        const f = frames[c.id];
        if (!f || !f.meleeHeld || f.dashPressed || f.dartPressed || f.dartHeld) return false;
        return wasEating || c.pawHoldTimer >= PAW_GROOM_HOLD_TIME;
      };

      const driverPaw = canHoldEat(driver, wasEatingDriver);
      const gunnerPaw = canHoldEat(gunner, wasEatingGunner);

      if (!driverPaw && !gunnerPaw) {
        for (const c of crew) {
          if (c.waterpark) {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
        }
        continue;
      }

      const isSourceInReach = (srcPos: Vec2, baseReach: number): boolean => {
        const srcZ = getWaterElevation(h.arena, srcPos, this.whirlpoolState);
        if (Math.abs(k.z - srcZ) > 34) return false;
        const reach = baseReach + WATERPARK.fish.pawExtraReach;
        const hullDist = kayakHullClosestPoint(k, srcPos).dist;
        const dDist = driver
          ? Math.hypot(driver.pos.x - srcPos.x, driver.pos.y - srcPos.y)
          : Infinity;
        const gDist = gunner
          ? Math.hypot(gunner.pos.x - srcPos.x, gunner.pos.y - srcPos.y)
          : Infinity;
        return (
          (driverPaw && (hullDist <= reach || dDist <= reach)) ||
          (gunnerPaw && (hullDist <= reach || gDist <= reach))
        );
      };

      const nearActiveSchool = Boolean(
        school &&
          school.phase === 'active' &&
          school.amount > 0.01 &&
          isSourceInReach(school.pos, WATERPARK.fish.schoolEatReach)
      );
      const nearSurfaceFish =
        !nearActiveSchool &&
        this.waterFish.some(
          (fish) => fish.amount > 0.01 && isSourceInReach(fish.pos, WATERPARK.fish.surfaceEatReach)
        );
      const nearAnyEdibleFish = nearActiveSchool || nearSurfaceFish;

      const totalRoom = crew.reduce((sum, c) => sum + Math.max(0, c.maxEnergy - c.energy), 0);
      if (!nearAnyEdibleFish || totalRoom <= 0.01) {
        if (nearAnyEdibleFish && totalRoom <= 0.01) {
          const holder = driverPaw ? driver : gunner;
          if (holder && holder.fullNoticeCooldown <= 0 && holder.healPackRemaining <= 0.01) {
            holder.fullNoticeCooldown = 1.25;
            h.foodNoticeEvents.push({
              id: h.nextId(),
              playerId: holder.id,
              pos: { x: holder.pos.x, y: holder.pos.y },
              z: holder.z,
              text: 'FULL ENERGY!',
              kind: 'finished',
              timer: 0,
              duration: 0.9,
            });
          }
        }
        for (const c of crew) {
          if (c.waterpark) {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
        }
        continue;
      }

      const tryEatSource = (
        srcPos: Vec2,
        baseReach: number,
        available: number,
        onConsume: (used: number) => void,
        onFinished: () => void
      ): boolean => {
        if (available <= 0.01) return false;
        if (!isSourceInReach(srcPos, baseReach)) return false;
        const srcZ = getWaterElevation(h.arena, srcPos, this.whirlpoolState);

        const rate = WATERPARK.fish.eatRatePaw;
        const roomBefore = crew.map((c) => Math.max(0, c.maxEnergy - c.energy));
        const consumed = distributeBoatEnergy(k, h.players, rate * dt, available);
        if (consumed <= 0) return false;
        onConsume(consumed);

        const stillHungryAfter = crew.some((c) => c.energy < c.maxEnergy - 0.05);

        for (let idx = 0; idx < crew.length; idx++) {
          const c = crew[idx];
          if (!c.waterpark) continue;
          const isHoldingPaw = (c === driver && driverPaw) || (c === gunner && gunnerPaw);
          const participated = roomBefore[idx] > 0.05 || isHoldingPaw;
          if (!participated) continue;
          const selfStillHungry =
            c.energy < c.maxEnergy - 0.05 || (isHoldingPaw && stillHungryAfter);
          if (selfStillHungry) {
            c.waterpark.fishEatTimer = 0.16;
            c.waterpark.eatingFish = true;
            c.eatPhase += dt * 4.5;
          } else {
            c.waterpark.fishEatTimer = 0;
            c.waterpark.eatingFish = false;
          }
          if (c.eatLickSoundTimer <= 0) {
            c.eatLickSoundTimer = 0.26;
            h.sounds.onFishEat?.(h.soundAt(srcPos, c));
          }
          if (c.eatLickParticleTimer <= 0) {
            c.eatLickParticleTimer = 0.2;
            h.spawnBurstParticles(srcPos, '#ffd166', 4, 85, srcZ + 8);
            h.spawnBurstParticles(srcPos, '#99f6e4', 3, 75, srcZ + 6);
          }
        }

        if (available - consumed <= 0.01) {
          onFinished();
          const lead = crew[0];
          h.sounds.onTreatFinish?.(h.soundAt(srcPos, lead));
          h.spawnBurstParticles(srcPos, '#ffe66d', 12, 165, srcZ + 10);
          h.spawnBurstParticles(srcPos, '#67e8f9', 8, 130, srcZ + 8);
          h.foodNoticeEvents.push({
            id: h.nextId(),
            playerId: lead.id,
            pos: { x: srcPos.x, y: srcPos.y },
            z: srcZ + WATERPARK.kayak.seatZ + 12,
            text: crew.length > 1 ? 'TEAM +ENERGY!' : '+ENERGY!',
            kind: 'finished',
            timer: 0,
            duration: 0.95,
          });
        }
        return true;
      };

      let ate = false;
      if (school && school.phase === 'active' && school.amount > 0.01) {
        ate = tryEatSource(
          school.pos,
          WATERPARK.fish.schoolEatReach,
          school.amount,
          (used) => {
            school.amount = Math.max(0, school.amount - used);
            school.activeEaters += 1;
          },
          () => {
            school.amount = 0;
            school.phase = 'cooldown';
            school.timer = school.interval;
          }
        );
      }
      if (!ate) {
        for (const fish of this.waterFish) {
          if (
            tryEatSource(
              fish.pos,
              WATERPARK.fish.surfaceEatReach,
              fish.amount,
              (used) => {
                fish.amount = Math.max(0, fish.amount - used);
                fish.activeEaters += 1;
              },
              () => {
                fish.amount = 0;
              }
            )
          ) {
            break;
          }
        }
      }
    }
  }
}
