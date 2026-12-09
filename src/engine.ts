import {
  ARENA_MAPS,
  circleIntersectsRect,
  getJumpableSurfaceAt,
  resolveCircleRectCollision,
  segmentIntersectsRect,
} from './arena';
import {
  ArenaMap,
  BombEntity,
  CatBreed,
  DartProjectile,
  ExplosionEffect,
  GameConfig,
  Particle,
  PlayerControlFrame,
  PlayerId,
  PlayerState,
  SlashEffect,
  Vec2,
} from './types';

/** Where a sound happens: `x` is 0 (left edge) .. 1 (right edge) of the arena, used for stereo panning. */
export interface SoundEvent {
  x: number;
  playerId?: PlayerId;
  breed?: CatBreed;
}

export type HitCause = 'melee' | 'spring' | 'balloon';

export interface SoundHooks {
  onMoveTap?: (freqRatio: number, ev: SoundEvent) => void;
  onBrake?: (ev: SoundEvent) => void;
  onDash?: (ev: SoundEvent) => void;
  onJump?: (ev: SoundEvent) => void;
  onLand?: (ev: SoundEvent, onFurniture: boolean) => void;
  onMelee?: (ev: SoundEvent) => void;
  onDartThrow?: (ev: SoundEvent) => void;
  onSpringBounce?: (ev: SoundEvent) => void;
  /** A spent spring drops to the floor */
  onSpringFlop?: (ev: SoundEvent) => void;
  /** `hpFrac` is the victim's remaining HP fraction after the hit */
  onHitPlayer?: (ev: SoundEvent, cause: HitCause, hpFrac: number) => void;
  onBombSpawn?: (ev: SoundEvent) => void;
  onBombExplode?: (ev: SoundEvent) => void;
  /** A cat slammed into furniture fast; `impactSpeed` in px/s */
  onWallBump?: (ev: SoundEvent, impactSpeed: number) => void;
  /** A cat's HP hit 0 */
  onKO?: (ev: SoundEvent) => void;
  onRoundStart?: () => void;
  onRoundOver?: (winner: PlayerId | 'draw') => void;
}

/** Only bumps faster than this (px/s into the wall) make a sound */
const WALL_BUMP_MIN_SPEED = 230;

/** Realistic feline jump timing & physics constants */
const JUMP_CROUCH_DURATION = 0.2;
const JUMP_LAND_DURATION = 0.14;
const JUMP_LAND_STICK_TIME = 0.07;
const JUMP_LEDGE_SNAP_MARGIN = 10;
const JUMP_SUPPORT_EDGE_PAD = 6;
const JUMP_OVER_CAT_CLEARANCE = 34;

const PLAYER_RADIUS = 22;
const BOMB_RADIUS = 20;
const DART_RADIUS = 7;
/** Spent springs lie on the floor wobbling for this long before vanishing */
const SPRING_FLOP_TIME = 0.55;
const TAP_WINDOW_SEC = 1.1;
/** Reference cadence (Hz) used solely to normalize Brake tap-frequency feel & loaf animation */
const REF_BRAKE_TAP_FREQ = 7.5;
/**
 * Smooth stride-push delivery for discrete Move taps:
 * 22% applies on frame 1 for crisp zero-latency onset; 78% releases exponentially over ~110ms
 * so rhythmic tapping glides smoothly instead of stuttering with harsh 1-frame velocity jumps.
 */
const IMMEDIATE_IMPULSE_FRAC = 0.22;
const IMPULSE_SMOOTH_TAU = 0.11;
/**
 * Gentle dry-friction speed offset (px/s) paired with linear drag: dv/dt = -friction * (v + DRY_FRICTION_SPEED).
 * Ensures cruising speed scales linearly with tap/step frequency while bringing slides to a clean full stop.
 */
const DRY_FRICTION_SPEED = 9;

function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export class GameEngine {
  public config: GameConfig;
  public arena: ArenaMap;
  public players: [PlayerState, PlayerState];
  public darts: DartProjectile[] = [];
  public bombs: BombEntity[] = [];
  public slashes: SlashEffect[] = [];
  public explosions: ExplosionEffect[] = [];
  public particles: Particle[] = [];

  public simTime = 0;
  public paused = false;
  public winnerId: PlayerId | 'draw' | null = null;
  /** Cosmetic cat breed per player; survives round resets */
  public breeds: [CatBreed, CatBreed] = ['american-shorthair', 'ragdoll'];

  private bombSpawnTimer = 0;
  private nextEntityId = 1;
  private sounds: SoundHooks;
  private wallBumpCooldown: [number, number] = [0, 0];

  constructor(config: GameConfig, sounds: SoundHooks = {}) {
    this.config = config;
    this.sounds = sounds;
    this.arena = ARENA_MAPS[0];
    this.players = [this.createPlayer(0, 0), this.createPlayer(1, 0)];
    this.resetRound(false);
  }

  private createPlayer(id: PlayerId, wins: number): PlayerState {
    const isP1 = id === 0;
    return {
      id,
      name: isP1 ? 'Player 1' : 'Player 2',
      breed: this.breeds[id],
      color: isP1 ? '#ff5964' : '#35a7ff',
      accentColor: isP1 ? '#ffe066' : '#80ffdb',
      pos: { ...this.arena.spawns[id] },
      vel: { x: 0, y: 0 },
      selfVel: { x: 0, y: 0 },
      knockbackVel: { x: 0, y: 0 },
      impulsePool: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      groundZ: 0,
      jumpPhase: 'grounded',
      jumpCrouchTimer: 0,
      jumpLandTimer: 0,
      jumpCooldownTimer: 0,
      jumpLaunchBoost: { x: 0, y: 0 },
      jumpAirVel: { x: 0, y: 0 },
      pendingJumpVz: 0,
      jumpTargetPos: { ...this.arena.spawns[id] },
      jumpTargetZ: 0,
      jumpAirDuration: 0,
      jumpAirElapsed: 0,
      radius: PLAYER_RADIUS,
      facingAngle: this.arena.facing[id],
      hp: this.config.maxHp,
      wins,
      moveTapTimestamps: [],
      brakeTapTimestamps: [],
      currentMoveFreq: 0,
      currentBrakeFreq: 0,
      currentTurnRate: 0,
      gestureBrakeAudioCooldown: 0,
      gestureStepDustTimer: 0,
      directStepAudioTimer: 0,
      dashTimer: 0,
      dashCooldownTimer: 0,
      dashDir: {
        x: Math.cos(this.arena.facing[id]),
        y: Math.sin(this.arena.facing[id]),
      },
      meleeCooldownTimer: 0,
      dartCooldownTimer: 0,
      hurtFlashTimer: 0,
      invulnTimer: 0,
    };
  }

  public setArena(mapId: string): void {
    const found = ARENA_MAPS.find((m) => m.id === mapId);
    if (found) {
      this.arena = found;
      this.resetRound(false);
    }
  }

  public setBreed(id: PlayerId, breed: CatBreed): void {
    this.breeds[id] = breed;
    this.players[id].breed = breed;
  }

  public updateConfig(next: GameConfig): void {
    const oldMaxHp = this.config.maxHp;
    this.config = next;
    // Scale live HP proportionally if maxHp changed mid-round
    if (oldMaxHp > 0 && next.maxHp !== oldMaxHp) {
      for (const p of this.players) {
        p.hp = Math.min(next.maxHp, (p.hp / oldMaxHp) * next.maxHp);
      }
    }
  }

  public resetRound(resetScores = false): void {
    const w0 = resetScores ? 0 : this.players[0].wins;
    const w1 = resetScores ? 0 : this.players[1].wins;
    this.players = [this.createPlayer(0, w0), this.createPlayer(1, w1)];
    this.darts = [];
    this.bombs = [];
    this.slashes = [];
    this.explosions = [];
    this.particles = [];
    this.winnerId = null;
    this.simTime = 0;
    this.bombSpawnTimer = this.config.bombSpawnInterval * 0.55;
    this.wallBumpCooldown = [0, 0];

    // Spawn 2 initial water balloons on the map so hazards exist right away
    const initialCount = Math.min(2, this.config.maxBombs);
    for (let i = 0; i < initialCount; i++) {
      this.trySpawnBomb();
    }
    this.sounds.onRoundStart?.();
  }

  /** Sound position/identity for a world point, optionally tied to a cat */
  private soundAt(pos: Vec2, player?: PlayerState): SoundEvent {
    return {
      x: Math.min(1, Math.max(0, pos.x / Math.max(1, this.arena.width))),
      playerId: player?.id,
      breed: player?.breed,
    };
  }

  public step(dt: number, frames: [PlayerControlFrame, PlayerControlFrame]): void {
    if (this.paused) return;

    this.simTime += dt;

    // Keep visual effects animating even after KO
    this.updateVisualEffects(dt);

    if (this.winnerId !== null) return;

    // 1. Update players (input, physics, attacks)
    this.updatePlayer(this.players[0], frames[0], dt);
    this.updatePlayer(this.players[1], frames[1], dt);

    // 2. Player vs Player body collision
    this.resolvePlayerPlayerCollision();

    // 3. Player vs Arena Obstacle collisions (height-aware for jumpable furniture)
    for (const p of this.players) {
      this.wallBumpCooldown[p.id] = Math.max(0, this.wallBumpCooldown[p.id] - dt);
      const vx = p.vel.x;
      const vy = p.vel.y;
      let bumped = false;
      let bumpedSolid = false;
      for (const obs of this.arena.obstacles) {
        // Cats high enough to clear a jumpable furniture piece—or mid-vault onto a verified
        // jumpable target—pass smoothly onto its top surface without snagging the side rim
        const vaultingOntoJumpable =
          p.jumpPhase === 'airborne' &&
          p.jumpAirDuration > 0 &&
          p.jumpTargetZ > 0 &&
          obs.jumpable;
        if (
          vaultingOntoJumpable ||
          (obs.jumpable &&
            obs.surfaceHeight !== undefined &&
            p.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN)
        ) {
          continue;
        }
        if (resolveCircleRectCollision(p.pos, p.vel, p.radius, obs)) {
          bumped = true;
          if (!obs.jumpable) bumpedSolid = true;
        }
      }
      if (bumped) {
        if (Math.abs(p.vel.x) < 1e-3) {
          p.knockbackVel.x = 0;
          p.selfVel.x = 0;
          if (bumpedSolid) {
            p.jumpLaunchBoost.x = 0;
            p.jumpAirVel.x = 0;
          }
        }
        if (Math.abs(p.vel.y) < 1e-3) {
          p.knockbackVel.y = 0;
          p.selfVel.y = 0;
          if (bumpedSolid) {
            p.jumpLaunchBoost.y = 0;
            p.jumpAirVel.y = 0;
          }
        }
      }
      if (bumped && this.wallBumpCooldown[p.id] <= 0) {
        // Speed lost into the wall = how hard the cat hit it
        const impactSpeed = Math.hypot(vx - p.vel.x, vy - p.vel.y);
        if (impactSpeed >= WALL_BUMP_MIN_SPEED) {
          this.wallBumpCooldown[p.id] = 0.35;
          this.sounds.onWallBump?.(this.soundAt(p.pos, p), impactSpeed);
        }
      }

      // Resolve vertical landing / drop-off after horizontal movement & wall clamping
      this.resolvePlayerVerticalSupport(p, dt);
    }

    // 4. Update toy springs & check hits
    this.updateDarts(dt);

    // 5. Update bombs & check contact explosions
    this.updateBombs(dt);

    // 6. Check win condition (0 HP loses)
    const p0Dead = this.players[0].hp <= 0;
    const p1Dead = this.players[1].hp <= 0;
    if (p0Dead || p1Dead) {
      this.players[0].hp = Math.max(0, this.players[0].hp);
      this.players[1].hp = Math.max(0, this.players[1].hp);
      if (p0Dead) this.sounds.onKO?.(this.soundAt(this.players[0].pos, this.players[0]));
      if (p1Dead) this.sounds.onKO?.(this.soundAt(this.players[1].pos, this.players[1]));
      if (p0Dead && p1Dead) {
        this.winnerId = 'draw';
      } else if (p0Dead) {
        this.winnerId = 1;
        this.players[1].wins += 1;
      } else {
        this.winnerId = 0;
        this.players[0].wins += 1;
      }
      this.sounds.onRoundOver?.(this.winnerId);
    }
  }

  /**
   * Computes live tap frequency (Hz) from recent button press timestamps.
   * Responds on the very second tap to fast rhythms and decays smoothly when tapping stops.
   */
  private computeTapFrequency(timestamps: number[], now: number): number {
    while (timestamps.length > 0 && now - timestamps[0] > TAP_WINDOW_SEC) {
      timestamps.shift();
    }
    if (timestamps.length === 0) return 0;

    const lastTap = timestamps[timestamps.length - 1];
    const sinceLast = now - lastTap;

    if (timestamps.length === 1) {
      // Single starter tap: brief ~2.2 Hz pulse that fades after 0.25s
      if (sinceLast > 0.3) return 0;
      return 2.2 * (1 - sinceLast / 0.3);
    }

    // Measure over up to the last 4 taps for crisp response
    const recent = timestamps.slice(-4);
    const intervalsCount = recent.length - 1;
    const rawSpan = recent[recent.length - 1] - recent[0];
    const avgInterval = Math.max(0.065, rawSpan / intervalsCount);

    // Once user misses a beat of their current rhythm, decay frequency to 0 so momentum coasting takes over
    const grace = Math.min(0.48, Math.max(0.18, avgInterval * 1.2));
    if (sinceLast > grace) {
      const fade = Math.max(0, 1 - (sinceLast - grace) / 0.15);
      return (1 / avgInterval) * fade;
    }

    const effectiveSpan = Math.max(now - recent[0], intervalsCount * 0.065);
    return intervalsCount / effectiveSpan;
  }

  private updatePlayer(
    p: PlayerState,
    frame: PlayerControlFrame,
    dt: number
  ): void {
    // Cooldowns & timers
    p.dashCooldownTimer = Math.max(0, p.dashCooldownTimer - dt);
    p.jumpCooldownTimer = Math.max(0, p.jumpCooldownTimer - dt);
    p.meleeCooldownTimer = Math.max(0, p.meleeCooldownTimer - dt);
    p.dartCooldownTimer = Math.max(0, p.dartCooldownTimer - dt);
    p.hurtFlashTimer = Math.max(0, p.hurtFlashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.gestureBrakeAudioCooldown = Math.max(0, p.gestureBrakeAudioCooldown - dt);
    p.gestureStepDustTimer = Math.max(0, p.gestureStepDustTimer - dt);
    p.directStepAudioTimer = Math.max(0, p.directStepAudioTimer - dt);

    if (p.jumpPhase === 'land') {
      p.jumpLandTimer = Math.max(0, p.jumpLandTimer - dt);
      if (p.jumpLandTimer <= 0) {
        p.jumpPhase = 'grounded';
      }
    }

    // Facing direction changes from stick/arrow input OR continuous gesture angular velocity
    // (locked onto the jump target during pre-jump crouch & ballistic flight so the cat aims realistically!)
    if (p.jumpPhase !== 'crouch' && p.jumpPhase !== 'airborne') {
      if (frame.aimVector) {
        p.facingAngle = Math.atan2(frame.aimVector.y, frame.aimVector.x);
        p.currentTurnRate = 0;
      } else if (
        frame.angularVelocity !== undefined &&
        Math.abs(frame.angularVelocity) > 1e-4
      ) {
        p.facingAngle = normalizeAngle(p.facingAngle + frame.angularVelocity * dt);
        p.currentTurnRate = frame.angularVelocity;
      } else {
        p.currentTurnRate = 0;
      }
    } else {
      p.currentTurnRate = 0;
    }

    // Trigger Dash (keyboard/controller; when dashEnabled is true)
    if (
      this.config.dashEnabled &&
      frame.dashPressed &&
      p.dashCooldownTimer <= 0 &&
      p.dashTimer <= 0
    ) {
      p.dashTimer = this.config.dashDuration;
      p.dashCooldownTimer = this.config.dashCooldown;
      p.dashDir = {
        x: Math.cos(p.facingAngle),
        y: Math.sin(p.facingAngle),
      };
      this.sounds.onDash?.(this.soundAt(p.pos, p));
      this.spawnBurstParticles(p.pos, p.accentColor, 10, 180, p.z);
    }

    // Trigger Jump: REAL CAT SEQUENCE
    // 1) Stop immediately & plant paws
    // 2) Crouch low, coil haunches, lock eyes on the exact target landing spot (0.20s)
    // 3) Spring along an exact parabolic arc straight onto the target surface & stick the landing!
    if (
      frame.jumpPressed &&
      p.jumpCooldownTimer <= 0 &&
      (p.jumpPhase === 'grounded' || p.jumpPhase === 'land')
    ) {
      p.jumpPhase = 'crouch';
      p.jumpCrouchTimer = JUMP_CROUCH_DURATION;
      p.jumpLandTimer = 0;
      p.dashTimer = 0;
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;

      const aimDir = frame.directMoveVector ?? {
        x: Math.cos(p.facingAngle),
        y: Math.sin(p.facingAngle),
      };
      const target = this.computeCatJumpTarget(p, aimDir.x, aimDir.y);
      p.jumpTargetPos = target.pos;
      p.jumpTargetZ = target.z;

      const tdx = target.pos.x - p.pos.x;
      const tdy = target.pos.y - p.pos.y;
      if (Math.hypot(tdx, tdy) > 4) {
        p.facingAngle = Math.atan2(tdy, tdx);
      }
    }

    // Advance pre-jump preparation crouch -> explosive exact parabolic liftoff!
    if (p.jumpPhase === 'crouch') {
      p.jumpCrouchTimer -= dt;
      if (p.jumpCrouchTimer <= 0) {
        p.jumpCrouchTimer = 0;
        p.jumpPhase = 'airborne';
        p.jumpCooldownTimer = this.config.jumpCooldown;

        // Solve exact ballistic parabola from current (pos, z) -> (jumpTargetPos, jumpTargetZ)
        const g = Math.max(1200, this.config.jumpGravity);
        const z0 = p.z;
        const z1 = p.jumpTargetZ;
        const dist = Math.hypot(
          p.jumpTargetPos.x - p.pos.x,
          p.jumpTargetPos.y - p.pos.y
        );
        // Low, natural feline arc peak: just clears the furniture rim (+10) or short pounce (+20)
        const baseHopH = Math.max(
          16,
          Math.min(26, (this.config.jumpVelocity * this.config.jumpVelocity) / (2 * g))
        );
        const zPeak =
          z1 > z0 + 2
            ? z1 + 10
            : z1 < z0 - 2
              ? z0 + 10
              : z0 + (dist > 16 ? baseHopH : Math.min(18, baseHopH));

        const tUp = Math.sqrt(Math.max(0.002, (2 * Math.max(2, zPeak - z0)) / g));
        const tDown = Math.sqrt(Math.max(0.002, (2 * Math.max(2, zPeak - z1)) / g));
        const flightT = Math.max(0.16, tUp + tDown);

        p.vz = g * tUp;
        p.jumpAirDuration = flightT;
        p.jumpAirElapsed = 0;
        p.jumpAirVel = {
          x: (p.jumpTargetPos.x - p.pos.x) / flightT,
          y: (p.jumpTargetPos.y - p.pos.y) / flightT,
        };
        p.jumpLaunchBoost = { x: 0, y: 0 };

        this.sounds.onJump?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#f5ebe0', 7, 115, p.z);
      }
    }

    // Record discrete Move & Brake button taps (Brake taps are gated by config.brakeEnabled)
    for (let i = 0; i < frame.moveTaps; i++) {
      p.moveTapTimestamps.push(this.simTime);
    }
    if (this.config.brakeEnabled) {
      for (let i = 0; i < frame.brakeTaps; i++) {
        p.brakeTapTimestamps.push(this.simTime);
      }
    } else if (p.brakeTapTimestamps.length > 0) {
      p.brakeTapTimestamps.length = 0;
    }

    const tapMoveFreq = this.computeTapFrequency(p.moveTapTimestamps, this.simTime);
    p.currentBrakeFreq = this.config.brakeEnabled
      ? this.computeTapFrequency(p.brakeTapTimestamps, this.simTime)
      : 0;

    const gestureTargetSpeed =
      frame.gestureMoveSpeed !== undefined
        ? Math.min(Math.max(0, frame.gestureMoveSpeed), this.config.maxSpeed)
        : frame.gestureSpeedRatio !== undefined
          ? Math.min(1, Math.max(0, frame.gestureSpeedRatio)) * this.config.maxSpeed
          : 0;
    const gestureSpeedRatio =
      this.config.maxSpeed > 0
        ? Math.min(1, gestureTargetSpeed / this.config.maxSpeed)
        : 0;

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
      p.currentBrakeFreq = Math.max(
        p.currentBrakeFreq,
        frame.gestureBrakeRatio * REF_BRAKE_TAP_FREQ
      );
    }

    const fx = Math.cos(p.facingAngle);
    const fy = Math.sin(p.facingAngle);
    const friction = Math.max(0.05, this.config.friction);

    if (p.dashTimer > 0) {
      // Active Dash burst along dashDir
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vel.x = p.dashDir.x * this.config.dashSpeed;
      p.vel.y = p.dashDir.y * this.config.dashSpeed;
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;
      p.knockbackVel.x = 0;
      p.knockbackVel.y = 0;

      // Dash trail particle
      this.particles.push({
        pos: { x: p.pos.x, y: p.pos.y },
        z: p.z,
        vel: { x: 0, y: 0 },
        radius: p.radius * 0.78,
        color: p.color,
        alpha: 0.4,
        timer: 0,
        duration: 0.16,
      });

      if (p.dashTimer <= 0) {
        const momentum = Math.max(0, Math.min(0.98, this.config.controlMomentum));
        if (frame.directMoveVector !== undefined) {
          if (momentum <= 0.001) {
            p.selfVel.x = 0;
            p.selfVel.y = 0;
          } else {
            const exitSpeed =
              Math.min(this.config.maxSpeed * 0.75, this.config.dashSpeed * 0.45) *
              momentum;
            p.selfVel.x = p.dashDir.x * exitSpeed;
            p.selfVel.y = p.dashDir.y * exitSpeed;
          }
        } else {
          const exitSpeed = Math.min(
            this.config.maxSpeed * 0.75,
            this.config.dashSpeed * 0.45
          );
          p.vel.x = p.dashDir.x * exitSpeed;
          p.vel.y = p.dashDir.y * exitSpeed;
        }
      }
    } else if (frame.directMoveVector !== undefined) {
      // -----------------------------------------------------------------------
      // Direct Directional Movement (Keyboard & Controller)
      // Direction input immediately faces and moves at maxSpeed (supports 8-way
      // diagonals on keyboard and 360° stick / 8-way D-pad on controller).
      // controlMomentum = 0 -> instant stop & instant direction change.
      // -----------------------------------------------------------------------
      p.impulsePool.x = 0;
      p.impulsePool.y = 0;

      // Decay external knockback independently so melee/bomb hits still push cats
      const kbSpeed = Math.hypot(p.knockbackVel.x, p.knockbackVel.y);
      if (kbSpeed > 0) {
        const kbDrag = Math.max(4.5, friction * 2.4);
        const nextKb = Math.max(
          0,
          (kbSpeed + DRY_FRICTION_SPEED) * Math.exp(-kbDrag * dt) - DRY_FRICTION_SPEED
        );
        const kbScale = nextKb / kbSpeed;
        p.knockbackVel.x *= kbScale;
        p.knockbackVel.y *= kbScale;
      }

      const dir = frame.directMoveVector;
      const targetVx = dir ? dir.x * this.config.maxSpeed : 0;
      const targetVy = dir ? dir.y * this.config.maxSpeed : 0;
      const momentum = Math.max(0, Math.min(0.98, this.config.controlMomentum));

      if (p.jumpPhase === 'crouch') {
        // Stop completely while coiling & aiming before jumping!
        p.selfVel.x = 0;
        p.selfVel.y = 0;
      } else if (p.jumpPhase === 'airborne') {
        // Pure committed ballistic leap toward target spot (zero mid-air flying!)
        p.selfVel.x = p.jumpAirVel.x;
        p.selfVel.y = p.jumpAirVel.y;
      } else if (
        p.jumpPhase === 'land' &&
        p.jumpLandTimer > JUMP_LAND_DURATION - JUMP_LAND_STICK_TIME
      ) {
        // Brief padded paw-impact settle so the cat sticks its landing cleanly on the furniture!
        p.selfVel.x = 0;
        p.selfVel.y = 0;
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

      // Brake logic preserved for keyboard/controller when brakeEnabled is turned on
      if (this.config.brakeEnabled) {
        let selfSpeed = Math.hypot(p.selfVel.x, p.selfVel.y);
        if (frame.brakeTaps > 0 && selfSpeed > 0) {
          const brakeFreqFactor =
            0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
          const reduction =
            this.config.brakePower * brakeFreqFactor * frame.brakeTaps;
          const nextSpeed = Math.max(0, selfSpeed - reduction);
          const scale = nextSpeed / selfSpeed;
          p.selfVel.x *= scale;
          p.selfVel.y *= scale;
          selfSpeed = nextSpeed;

          this.sounds.onBrake?.(this.soundAt(p.pos, p));
          this.spawnBurstParticles(p.pos, '#ffe66d', 5, 95);
        } else if (p.currentBrakeFreq > 0.5 && selfSpeed > 0) {
          const extraDecel =
            this.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
          const nextSpeed = Math.max(0, selfSpeed - extraDecel);
          const scale = nextSpeed / selfSpeed;
          p.selfVel.x *= scale;
          p.selfVel.y *= scale;
        }
      }

      p.vel.x = p.selfVel.x + p.knockbackVel.x;
      p.vel.y = p.selfVel.y + p.knockbackVel.y;

      // Subtle paw dust & footsteps while running on a surface via keyboard/controller
      if (p.jumpPhase !== 'airborne' && dir && Math.hypot(p.selfVel.x, p.selfVel.y) > 40) {
        if (p.gestureStepDustTimer <= 0) {
          p.gestureStepDustTimer = 0.18;
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.85,
              y: p.pos.y - fy * p.radius * 0.85,
            },
            z: p.z,
            vel: {
              x: -fx * 45 + (Math.random() - 0.5) * 26,
              y: -fy * 45 + (Math.random() - 0.5) * 26,
            },
            radius: 3.5,
            color: p.accentColor,
            alpha: 0.55,
            timer: 0,
            duration: 0.2,
          });
        }
        if (p.directStepAudioTimer <= 0) {
          p.directStepAudioTimer = 0.26;
          this.sounds.onMoveTap?.(0.65, this.soundAt(p.pos, p));
        }
      } else {
        p.directStepAudioTimer = Math.min(p.directStepAudioTimer, 0.06);
      }
    } else {
      // -----------------------------------------------------------------------
      // Impulse + Ground Friction Movement Physics (Gesture Control & Bots)
      // Changing facingAngle NEVER rotates existing velocity; momentum only changes
      // via ground friction, forward Move impulses, braking, collisions, or knockback.
      // -----------------------------------------------------------------------
      p.selfVel.x = 0;
      p.selfVel.y = 0;
      p.knockbackVel.x = 0;
      p.knockbackVel.y = 0;

      // 1. Continuous Ground Friction (always opposes current velocity vector)
      // Exact analytical step of dv/dt = -friction * (v + DRY_FRICTION_SPEED)
      let speed = Math.hypot(p.vel.x, p.vel.y);
      if (speed > 0) {
        const nextSpeed = Math.max(
          0,
          (speed + DRY_FRICTION_SPEED) * Math.exp(-friction * dt) - DRY_FRICTION_SPEED
        );
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        speed = nextSpeed;
      }

      let activelyPushing = false;

      // 2. Discrete Move presses: cushioned stride impulse along facingAngle
      if (frame.moveTaps > 0) {
        activelyPushing = true;
        const totalImpulse = this.config.tapImpulse * frame.moveTaps;
        const immediate = totalImpulse * IMMEDIATE_IMPULSE_FRAC;
        const buffered = totalImpulse * (1 - IMMEDIATE_IMPULSE_FRAC);

        this.applyMoveDeltaVel(p, fx * immediate, fy * immediate);
        p.impulsePool.x += fx * buffered;
        p.impulsePool.y += fy * buffered;

        const projectedSpeed = Math.hypot(
          p.vel.x + p.impulsePool.x * 0.65,
          p.vel.y + p.impulsePool.y * 0.65
        );
        const pitchRatio = Math.min(
          1,
          projectedSpeed / Math.max(1, this.config.maxSpeed)
        );
        this.sounds.onMoveTap?.(pitchRatio, this.soundAt(p.pos, p));

        this.particles.push({
          pos: {
            x: p.pos.x - fx * p.radius * 0.85,
            y: p.pos.y - fy * p.radius * 0.85,
          },
          vel: {
            x: -fx * 55 + (Math.random() - 0.5) * 30,
            y: -fy * 55 + (Math.random() - 0.5) * 30,
          },
          radius: 4,
          color: p.accentColor,
          alpha: 0.65,
          timer: 0,
          duration: 0.22,
        });
      } else if (gestureTargetSpeed > 0.5) {
        // 3. Camera walking / practice bot cadence: smooth continuous impulse stream along facingAngle.
        // Matches ground friction so steady walking at step_frequency smoothly converges to
        // min(move_gain * step_frequency, maxSpeed) without 2-Hz step lurch/stutter,
        // while turning or stopping still obeys pure directional momentum & ground friction.
        activelyPushing = true;
        const walkDeltaV =
          (gestureTargetSpeed + DRY_FRICTION_SPEED) * (1 - Math.exp(-friction * dt));
        this.applyMoveDeltaVel(p, fx * walkDeltaV, fy * walkDeltaV);

        if (p.gestureStepDustTimer <= 0) {
          p.gestureStepDustTimer = Math.max(
            0.12,
            0.34 - 0.2 * gestureSpeedRatio
          );
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.85,
              y: p.pos.y - fy * p.radius * 0.85,
            },
            vel: {
              x: -fx * 45 + (Math.random() - 0.5) * 26,
              y: -fy * 45 + (Math.random() - 0.5) * 26,
            },
            radius: 3.5,
            color: p.accentColor,
            alpha: 0.55,
            timer: 0,
            duration: 0.2,
          });
        }
      }

      // Release buffered stride impulse smoothly into velocity
      const poolMag = Math.hypot(p.impulsePool.x, p.impulsePool.y);
      if (poolMag > 0.05) {
        const release = 1 - Math.exp(-dt / IMPULSE_SMOOTH_TAU);
        const addX = p.impulsePool.x * release;
        const addY = p.impulsePool.y * release;
        p.impulsePool.x -= addX;
        p.impulsePool.y -= addY;
        this.applyMoveDeltaVel(p, addX, addY);
      } else {
        p.impulsePool.x = 0;
        p.impulsePool.y = 0;
      }

      // Subtle paw-skid dust when actively pushing across existing high-speed momentum
      speed = Math.hypot(p.vel.x, p.vel.y);
      if (activelyPushing && speed > this.config.maxSpeed * 0.42) {
        const velAngle = Math.atan2(p.vel.y, p.vel.x);
        const diff = Math.abs(normalizeAngle(p.facingAngle - velAngle));
        if (diff > 0.55 && Math.random() < 0.42) {
          this.particles.push({
            pos: {
              x: p.pos.x - fx * p.radius * 0.7,
              y: p.pos.y - fy * p.radius * 0.7,
            },
            vel: {
              x: (Math.random() - 0.5) * 35,
              y: (Math.random() - 0.5) * 35,
            },
            radius: 3.5 + Math.random() * 2.5,
            color: '#d8e2dc',
            alpha: 0.5,
            timer: 0,
            duration: 0.28,
          });
        }
      }

      // 4. Dedicated Brake button (tap-frequency scaled braking; gated by brakeEnabled)
      if (this.config.brakeEnabled && frame.brakeTaps > 0 && speed > 0) {
        const brakeFreqFactor =
          0.45 + 0.9 * (p.currentBrakeFreq / REF_BRAKE_TAP_FREQ);
        const reduction = this.config.brakePower * brakeFreqFactor * frame.brakeTaps;
        const nextSpeed = Math.max(0, speed - reduction);
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.impulsePool.x *= scale;
        p.impulsePool.y *= scale;
        speed = nextSpeed;

        this.sounds.onBrake?.(this.soundAt(p.pos, p));
        this.spawnBurstParticles(p.pos, '#ffe66d', 5, 95);
      }

      // Extra continuous brake drag while actively Squatting (gesture) or mashing Brake
      if (frame.gestureBrakeRatio !== undefined && frame.gestureBrakeRatio > 0.18 && speed > 0) {
        // Faster squat -> larger gestureBrakeRatio -> sharper braking deceleration
        const squatDecel =
          this.config.brakePower * (2.2 + 5.8 * frame.gestureBrakeRatio) * frame.gestureBrakeRatio * dt;
        const nextSpeed = Math.max(0, speed - squatDecel);
        const scale = nextSpeed / speed;
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.impulsePool.x *= scale;
        p.impulsePool.y *= scale;
        speed = nextSpeed;

        if (frame.gestureBrakeRatio > 0.35 && p.gestureBrakeAudioCooldown <= 0) {
          p.gestureBrakeAudioCooldown = 0.28;
          this.sounds.onBrake?.(this.soundAt(p.pos, p));
          this.spawnBurstParticles(p.pos, '#ffe66d', 4, 85);
        }
      } else if (this.config.brakeEnabled && p.currentBrakeFreq > 0.5 && speed > 0) {
        const extraDecel = this.config.brakePower * p.currentBrakeFreq * 0.75 * dt;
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
      const g = Math.max(1200, this.config.jumpGravity);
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
    }

    // Integrate horizontal position
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;

    // Trigger Melee Attack
    if (frame.meleePressed && p.meleeCooldownTimer <= 0) {
      this.performMeleeAttack(p);
    }

    // Trigger Toy Spring throw
    if (frame.dartPressed && p.dartCooldownTimer <= 0) {
      this.performDartAttack(p);
    }
  }

  /**
   * Computes a realistic cat jump target landing spot (x, y, z) along the cat's aim direction:
   * - If facing a jumpable table/sofa/bed within reach (with no solid wall blocking the path),
   *   targets a comfortable landing spot cleanly inside that furniture's top surface.
   * - If on furniture facing off the edge, targets a clean floor spot just past the edge.
   * - If on open floor with no jumpable furniture ahead, targets a short forward pounce spot
   *   clamped safely in front of any solid unjumpable obstacle.
   */
  private computeCatJumpTarget(
    p: PlayerState,
    dirX: number,
    dirY: number
  ): { pos: Vec2; z: number } {
    const baseAng = Math.atan2(dirY, dirX);
    const maxReach = 155;
    const step = 8;
    const isSolidBlocked = (pt: Vec2): boolean =>
      this.arena.obstacles.some(
        (obs) => !obs.jumpable && circleIntersectsRect(pt, p.radius, obs)
      );

    // 1. Scan along center ray and a narrow ±20° cone for a jumpable furniture piece at a DIFFERENT height
    for (const angOff of [0, -0.32, 0.32]) {
      const cx = Math.cos(baseAng + angOff);
      const cy = Math.sin(baseAng + angOff);
      for (let d = 24; d <= maxReach; d += step) {
        const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
        // Never allow jumping through an unjumpable solid wall/TV/bookcase/sofa backrest!
        if (
          this.arena.obstacles.some(
            (obs) => !obs.jumpable && circleIntersectsRect(probe, p.radius * 0.65, obs)
          )
        ) {
          break;
        }
        const hitObs = this.arena.obstacles.find(
          (obs) =>
            obs.jumpable &&
            obs.surfaceHeight !== undefined &&
            Math.abs(obs.surfaceHeight - p.z) > 2 &&
            probe.x >= obs.x &&
            probe.x <= obs.x + obs.w &&
            probe.y >= obs.y &&
            probe.y <= obs.y + obs.h
        );
        if (hitObs && hitObs.surfaceHeight !== undefined) {
          // Step comfortably past the rim and clamp cleanly inside the walkable surface
          const inset = Math.min(28, hitObs.w * 0.35, hitObs.h * 0.35);
          const rawX = probe.x + cx * 34;
          const rawY = probe.y + cy * 34;
          const tx = Math.max(
            hitObs.x + inset,
            Math.min(hitObs.x + hitObs.w - inset, rawX)
          );
          const ty = Math.max(
            hitObs.y + inset,
            Math.min(hitObs.y + hitObs.h - inset, rawY)
          );
          const landing = { x: tx, y: ty };
          if (!isSolidBlocked(landing)) {
            return { pos: landing, z: hitObs.surfaceHeight };
          }
        }
      }
    }

    // 2. If currently ON furniture and aiming off an edge onto open floor, target a clean floor spot
    const cx = Math.cos(baseAng);
    const cy = Math.sin(baseAng);
    if (p.z > 2) {
      let leftFurniture = false;
      for (let d = 20; d <= 150; d += step) {
        const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
        if (isSolidBlocked(probe)) break;
        const surfHere = getJumpableSurfaceAt(this.arena, probe, 2);
        if (surfHere === 0) {
          leftFurniture = true;
          // Land ~34 units past the edge on the open floor
          const floorSpot = { x: probe.x + cx * 30, y: probe.y + cy * 30 };
          if (
            !isSolidBlocked(floorSpot) &&
            getJumpableSurfaceAt(this.arena, floorSpot, 4) === 0
          ) {
            return { pos: floorSpot, z: 0 };
          }
          return { pos: probe, z: 0 };
        }
      }
      if (!leftFurniture) {
        // Short pounce across the same wide sofa/table/bed surface
        let best = { x: p.pos.x, y: p.pos.y };
        for (let d = 16; d <= 84; d += step) {
          const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
          if (isSolidBlocked(probe)) break;
          if (getJumpableSurfaceAt(this.arena, probe, -10) >= p.z - 2) {
            best = probe;
          } else {
            break;
          }
        }
        return { pos: best, z: p.z };
      }
    }

    // 3. Open floor with no jumpable furniture ahead: short realistic forward pounce (stops before walls!)
    let bestFloor = { x: p.pos.x, y: p.pos.y };
    for (let d = 12; d <= 86; d += step) {
      const probe = { x: p.pos.x + cx * d, y: p.pos.y + cy * d };
      const blocked = this.arena.obstacles.some((obs) =>
        circleIntersectsRect(probe, p.radius + 3, obs)
      );
      if (blocked) break;
      bestFloor = probe;
    }
    return { pos: bestFloor, z: 0 };
  }

  /**
   * Resolves landing on top of jumpable furniture (tables, sofas, beds) and
   * smooth gravity drop-off when walking or getting knocked off a furniture edge.
   */
  private resolvePlayerVerticalSupport(p: PlayerState, dt: number): void {
    // Find highest jumpable surface underneath the cat's center that the cat is above (or nearly above)
    let supportZ = 0;
    for (const obs of this.arena.obstacles) {
      if (!obs.jumpable || !obs.surfaceHeight) continue;
      if (
        p.pos.x >= obs.x - JUMP_SUPPORT_EDGE_PAD &&
        p.pos.x <= obs.x + obs.w + JUMP_SUPPORT_EDGE_PAD &&
        p.pos.y >= obs.y - JUMP_SUPPORT_EDGE_PAD &&
        p.pos.y <= obs.y + obs.h + JUMP_SUPPORT_EDGE_PAD
      ) {
        if (
          p.z >= obs.surfaceHeight - JUMP_LEDGE_SNAP_MARGIN &&
          obs.surfaceHeight > supportZ
        ) {
          supportZ = obs.surfaceHeight;
        }
      }
    }

    p.groundZ = supportZ;

    if (p.jumpPhase === 'airborne') {
      // Land on supporting surface (floor or furniture top) while descending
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
        p.jumpPhase = 'land';
        p.jumpLandTimer = JUMP_LAND_DURATION;
        if (impactSpeed > 70) {
          this.sounds.onLand?.(this.soundAt(p.pos, p), supportZ > 0);
          this.spawnBurstParticles(p.pos, '#f5ebe0', 6, 105, supportZ);
        }
      }
    } else if (p.jumpPhase !== 'crouch') {
      // Grounded or finishing land: check if cat stepped/slid off a furniture edge!
      if (p.z > supportZ + 0.5) {
        p.jumpPhase = 'airborne';
        p.jumpAirDuration = 0;
        p.jumpAirElapsed = 0;
        p.jumpTargetZ = 0;
        p.jumpAirVel = { x: p.selfVel.x * 0.7, y: p.selfVel.y * 0.7 };
        p.vz = -this.config.jumpGravity * dt;
      } else {
        p.z = supportZ;
        p.vz = 0;
      }
    } else {
      // During brief pre-jump crouch, stay synced with current surface or start dropping if knocked off
      if (p.z > supportZ + 0.5) {
        p.jumpPhase = 'airborne';
        p.jumpCrouchTimer = 0;
        p.vz = 0;
      } else {
        p.z = supportZ;
      }
    }
  }

  /**
   * Adds self-propelled movement velocity along facing direction without allowing
   * normal movement to exceed `maxSpeed` (while preserving higher knockback speeds).
   */
  private applyMoveDeltaVel(p: PlayerState, dvx: number, dvy: number): void {
    const preSpeed = Math.hypot(p.vel.x, p.vel.y);
    const capSpeed = Math.max(preSpeed, this.config.maxSpeed);
    p.vel.x += dvx;
    p.vel.y += dvy;
    const postSpeed = Math.hypot(p.vel.x, p.vel.y);
    if (postSpeed > capSpeed && postSpeed > 1e-5) {
      const scale = capSpeed / postSpeed;
      p.vel.x *= scale;
      p.vel.y *= scale;
    }
  }

  private performMeleeAttack(attacker: PlayerState): void {
    attacker.meleeCooldownTimer = this.config.meleeCooldown;
    const arcRad = (this.config.meleeAngle * Math.PI) / 180;
    const range = this.config.meleeRange;

    this.slashes.push({
      ownerId: attacker.id,
      pos: { x: attacker.pos.x, y: attacker.pos.y },
      z: attacker.z,
      angle: attacker.facingAngle,
      arcRad,
      range,
      color: attacker.accentColor,
      timer: 0,
      duration: 0.18,
    });
    this.sounds.onMelee?.(this.soundAt(attacker.pos, attacker));

    // Deflect/destroy enemy flying darts inside melee cone
    for (const dart of this.darts) {
      if (!dart.alive || dart.stuckTimer > 0 || dart.ownerId === attacker.id) continue;
      const dx = dart.pos.x - attacker.pos.x;
      const dy = dart.pos.y - attacker.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= range + dart.radius) {
        const ang = Math.atan2(dy, dx);
        if (Math.abs(normalizeAngle(ang - attacker.facingAngle)) <= arcRad * 0.5 + 0.15) {
          dart.alive = false;
          this.spawnBurstParticles(dart.pos, '#ffffff', 8, 160);
        }
      }
    }

    // Check melee hit against opponent
    const target = this.players[attacker.id === 0 ? 1 : 0];
    const dx = target.pos.x - attacker.pos.x;
    const dy = target.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy);

    if (dist - target.radius <= range) {
      const angToTarget = Math.atan2(dy, dx);
      // Angular width subtended by target's body radius so close-range slashes never whiff
      const bodyAngularSlack = dist > 1 ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
      const angleDiff = Math.abs(normalizeAngle(angToTarget - attacker.facingAngle));

      if (angleDiff <= arcRad * 0.5 + bodyAngularSlack) {
        // Ensure no tall unjumpable wall sits directly between attacker and target.
        // Jumpable furniture (tables, sofas, beds) NEVER blocks melee so cats at different
        // heights (e.g. one on the table, one on the floor) can always hit each other!
        const blocked = this.arena.obstacles.some(
          (obs) => !obs.jumpable && segmentIntersectsRect(attacker.pos, target.pos, obs)
        );
        if (!blocked) {
          const kbDirX = dist > 1 ? dx / dist : Math.cos(attacker.facingAngle);
          const kbDirY = dist > 1 ? dy / dist : Math.sin(attacker.facingAngle);
          this.damagePlayer(
            target,
            this.config.meleeDamage,
            kbDirX * this.config.meleeKnockback,
            kbDirY * this.config.meleeKnockback,
            'melee'
          );
        }
      }
    }
  }

  private performDartAttack(attacker: PlayerState): void {
    attacker.dartCooldownTimer = this.config.dartCooldown;
    const count = Math.max(1, Math.round(this.config.dartCount));
    const spreadRad = (this.config.dartSpreadAngle * Math.PI) / 180;

    for (let i = 0; i < count; i++) {
      let angleOffset = 0;
      if (count === 1) {
        if (spreadRad > 0) {
          angleOffset = (Math.random() - 0.5) * spreadRad;
        }
      } else {
        angleOffset = -spreadRad / 2 + (spreadRad * i) / (count - 1);
      }

      const angle = attacker.facingAngle + angleOffset;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);

      this.darts.push({
        id: this.nextEntityId++,
        ownerId: attacker.id,
        color: attacker.color,
        pos: {
          x: attacker.pos.x + dirX * (attacker.radius + 8),
          y: attacker.pos.y + dirY * (attacker.radius + 8),
        },
        z: attacker.z + 20,
        vel: {
          x: dirX * this.config.dartSpeed,
          y: dirY * this.config.dartSpeed,
        },
        angle,
        distanceTraveled: 0,
        maxRange: this.config.dartRange,
        damage: this.config.dartDamage,
        radius: DART_RADIUS,
        bouncesLeft: Math.max(0, Math.round(this.config.dartBounces)),
        hasBounced: false,
        sinceBounce: 99,
        stuckTimer: 0,
        alive: true,
      });
    }

    this.sounds.onDartThrow?.(this.soundAt(attacker.pos, attacker));
  }

  private damagePlayer(
    target: PlayerState,
    damage: number,
    knockbackX: number,
    knockbackY: number,
    cause: HitCause
  ): void {
    target.hp = Math.max(0, target.hp - damage);
    target.hurtFlashTimer = 0.16;
    target.vel.x += knockbackX;
    target.vel.y += knockbackY;
    target.knockbackVel.x += knockbackX;
    target.knockbackVel.y += knockbackY;
    this.sounds.onHitPlayer?.(
      this.soundAt(target.pos, target),
      cause,
      target.hp / Math.max(1, this.config.maxHp)
    );
    this.spawnBurstParticles(target.pos, target.color, 14, 230, target.z);
  }

  private resolvePlayerPlayerCollision(): void {
    const p0 = this.players[0];
    const p1 = this.players[1];
    // Cats separated vertically (e.g. jumping cleanly over each other) pass without colliding
    if (Math.abs(p0.z - p1.z) >= JUMP_OVER_CAT_CLEARANCE) return;

    const dx = p1.pos.x - p0.pos.x;
    const dy = p1.pos.y - p0.pos.y;
    const minDist = p0.radius + p1.radius;
    const distSq = dx * dx + dy * dy;

    if (distSq > 0 && distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) * 0.5;

      p0.pos.x -= nx * overlap;
      p0.pos.y -= ny * overlap;
      p1.pos.x += nx * overlap;
      p1.pos.y += ny * overlap;

      // Elastic bump exchange along collision normal
      const relVx = p1.vel.x - p0.vel.x;
      const relVy = p1.vel.y - p0.vel.y;
      const sepVel = relVx * nx + relVy * ny;
      if (sepVel < 0) {
        const impulse = sepVel * 0.85;
        p0.vel.x += nx * impulse;
        p0.vel.y += ny * impulse;
        p1.vel.x -= nx * impulse;
        p1.vel.y -= ny * impulse;
      }
    }
  }

  /** Checks collision only against tall/solid unjumpable obstacles (springs fly over tables/sofas/beds). */
  private collidesWithSolidObstacle(pos: Vec2, radius: number): boolean {
    return this.arena.obstacles.some(
      (obs) => !obs.jumpable && circleIntersectsRect(pos, radius, obs)
    );
  }

  /** A spent spring drops to the floor (or tabletop) and wobbles for a moment before vanishing. */
  private flopSpring(dart: DartProjectile): void {
    dart.stuckTimer = SPRING_FLOP_TIME;
    dart.z = getJumpableSurfaceAt(this.arena, dart.pos, 0);
    dart.vel.x = 0;
    dart.vel.y = 0;
    this.sounds.onSpringFlop?.(this.soundAt(dart.pos));
  }

  private updateDarts(dt: number): void {
    for (const dart of this.darts) {
      if (!dart.alive) continue;
      dart.sinceBounce += dt;

      if (dart.stuckTimer > 0) {
        dart.stuckTimer -= dt;
        if (dart.stuckTimer <= 0) dart.alive = false;
        continue;
      }

      // Sub-step fast springs so they never tunnel through thin walls or players
      const subSteps = 3;
      const subDt = dt / subSteps;

      for (let s = 0; s < subSteps; s++) {
        const prevX = dart.pos.x;
        const prevY = dart.pos.y;
        const stepX = dart.vel.x * subDt;
        const stepY = dart.vel.y * subDt;
        dart.pos.x += stepX;
        dart.pos.y += stepY;
        dart.distanceTraveled += Math.hypot(stepX, stepY);

        if (dart.distanceTraveled >= dart.maxRange) {
          this.flopSpring(dart);
          this.spawnBurstParticles(dart.pos, dart.color, 4, 60, dart.z);
          break;
        }

        // Smoothly adjust visual flight height so springs clear jumpable furniture and
        // arc naturally toward opponents standing at different elevations!
        const surfaceHere = getJumpableSurfaceAt(this.arena, dart.pos, 4);
        const oppForHeight = this.players[dart.ownerId === 0 ? 1 : 0];
        const toOppX = oppForHeight.pos.x - dart.pos.x;
        const toOppY = oppForHeight.pos.y - dart.pos.y;
        const toOppLen = Math.hypot(toOppX, toOppY) || 1;
        const dartSpd = Math.hypot(dart.vel.x, dart.vel.y) || 1;
        const aimAlign =
          (toOppX * dart.vel.x + toOppY * dart.vel.y) / (toOppLen * dartSpd);
        const desiredZ =
          aimAlign > 0.25
            ? Math.max(surfaceHere + 18, oppForHeight.z + 20)
            : Math.max(surfaceHere + 18, 20);
        dart.z += (desiredZ - dart.z) * Math.min(1, subDt * 9.5);

        // Hit a tall/solid obstacle? Ricochet while bounces remain, otherwise flop to the surface
        const hitR = dart.radius * 0.7;
        if (this.collidesWithSolidObstacle(dart.pos, hitR)) {
          if (dart.bouncesLeft > 0) {
            // Find which axis caused the hit by retrying each half of the step on its own
            const hitX = this.collidesWithSolidObstacle({ x: prevX + stepX, y: prevY }, hitR);
            const hitY = this.collidesWithSolidObstacle({ x: prevX, y: prevY + stepY }, hitR);
            if (hitX || !hitY) dart.vel.x = -dart.vel.x;
            if (hitY || !hitX) dart.vel.y = -dart.vel.y;
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            dart.angle = Math.atan2(dart.vel.y, dart.vel.x);
            dart.bouncesLeft -= 1;
            dart.hasBounced = true;
            dart.sinceBounce = 0;
            this.sounds.onSpringBounce?.(this.soundAt(dart.pos));
            this.spawnBurstParticles(dart.pos, '#fff4c2', 5, 90, dart.z);
          } else {
            dart.pos.x = prevX;
            dart.pos.y = prevY;
            this.flopSpring(dart);
            this.spawnBurstParticles(dart.pos, '#f8f9fa', 5, 90, dart.z);
          }
          break;
        }

        // Hit a cat? The opponent always counts; after a ricochet the thrower can bonk themself too
        const opponent = this.players[dart.ownerId === 0 ? 1 : 0];
        const candidates = dart.hasBounced ? [opponent, this.players[dart.ownerId]] : [opponent];
        const victim = candidates.find(
          (p) => Math.hypot(p.pos.x - dart.pos.x, p.pos.y - dart.pos.y) <= p.radius + dart.radius
        );
        if (victim) {
          dart.alive = false;
          const speed = Math.hypot(dart.vel.x, dart.vel.y) || 1;
          this.damagePlayer(
            victim,
            dart.damage,
            (dart.vel.x / speed) * 210,
            (dart.vel.y / speed) * 210,
            'spring'
          );
          break;
        }

        // Hit a water balloon? Pop it!
        const hitBomb = this.bombs.find(
          (b) =>
            Math.hypot(b.pos.x - dart.pos.x, b.pos.y - dart.pos.y) <=
            b.radius + dart.radius
        );
        if (hitBomb) {
          dart.alive = false;
          this.detonateBombById(hitBomb.id);
          break;
        }
      }
    }

    this.darts = this.darts.filter((d) => d.alive);
  }

  private updateBombs(dt: number): void {
    // Periodic bomb spawner
    if (this.config.maxBombs > 0) {
      this.bombSpawnTimer -= dt;
      if (this.bombSpawnTimer <= 0) {
        this.bombSpawnTimer = this.config.bombSpawnInterval;
        if (this.bombs.length < this.config.maxBombs) {
          const spawned = this.trySpawnBomb();
          if (spawned) this.sounds.onBombSpawn?.(this.soundAt(spawned.pos));
        }
      }
    }

    for (const b of this.bombs) {
      b.spawnAnimTimer = Math.max(0, b.spawnAnimTimer - dt);
      b.pulsePhase += dt * 4.5;
    }

    // Check player contact with floor water balloons (cats can leap cleanly over them!)
    const triggeredIds: number[] = [];
    for (const bomb of this.bombs) {
      for (const p of this.players) {
        if (p.z >= 34) continue;
        const dist = Math.hypot(p.pos.x - bomb.pos.x, p.pos.y - bomb.pos.y);
        if (dist <= p.radius + bomb.radius) {
          triggeredIds.push(bomb.id);
          break;
        }
      }
    }

    for (const id of triggeredIds) {
      this.detonateBombById(id);
    }
  }

  private detonateBombById(bombId: number): void {
    const index = this.bombs.findIndex((b) => b.id === bombId);
    if (index === -1) return;
    const [bomb] = this.bombs.splice(index, 1);
    if (!bomb) return;

    const blastRadius = this.config.bombBlastRadius;
    this.explosions.push({
      pos: { x: bomb.pos.x, y: bomb.pos.y },
      radius: blastRadius,
      timer: 0,
      duration: 0.34,
    });

    this.sounds.onBombExplode?.(this.soundAt(bomb.pos));
    // Water droplets flying everywhere
    this.spawnBurstParticles(bomb.pos, '#8fd8ff', 22, 300);
    this.spawnBurstParticles(bomb.pos, '#ffffff', 14, 200);

    // Damage & knockback players inside 3D splash dome (splashes floor & adjacent table/bed cats!)
    for (const p of this.players) {
      if (p.z > 76) continue;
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
                1 -
                  ((dist - innerCore) / Math.max(1, maxHitDist - innerCore)) *
                    0.45
              );
        const dmg = this.config.bombDamage * falloff;
        const nx = dist > 1 ? dx / dist : Math.cos(p.facingAngle + Math.PI);
        const ny = dist > 1 ? dy / dist : Math.sin(p.facingAngle + Math.PI);
        this.damagePlayer(p, dmg, nx * 420 * falloff, ny * 420 * falloff, 'balloon');
      }
    }

    // Sympathetic chain-detonation for bombs right next to this blast
    const chainIds = this.bombs
      .filter(
        (other) =>
          Math.hypot(other.pos.x - bomb.pos.x, other.pos.y - bomb.pos.y) <=
          blastRadius * 0.85
      )
      .map((other) => other.id);

    for (const cid of chainIds) {
      this.detonateBombById(cid);
    }
  }

  private trySpawnBomb(): BombEntity | null {
    const pad = 65;
    for (let attempt = 0; attempt < 40; attempt++) {
      const candidate: Vec2 = {
        x: pad + Math.random() * (this.arena.width - pad * 2),
        y: pad + Math.random() * (this.arena.height - pad * 2),
      };

      // Avoid obstacles
      const hitsObstacle = this.arena.obstacles.some((obs) =>
        circleIntersectsRect(candidate, BOMB_RADIUS + 14, obs)
      );
      if (hitsObstacle) continue;

      // Avoid spawning directly on top of players
      const nearPlayer = this.players.some(
        (p) => Math.hypot(p.pos.x - candidate.x, p.pos.y - candidate.y) < 115
      );
      if (nearPlayer) continue;

      // Avoid overlapping other bombs
      const nearBomb = this.bombs.some(
        (b) => Math.hypot(b.pos.x - candidate.x, b.pos.y - candidate.y) < BOMB_RADIUS * 3.2
      );
      if (nearBomb) continue;

      const bomb: BombEntity = {
        id: this.nextEntityId++,
        pos: candidate,
        radius: BOMB_RADIUS,
        spawnAnimTimer: 0.25,
        pulsePhase: Math.random() * Math.PI * 2,
      };
      this.bombs.push(bomb);
      return bomb;
    }
    return null;
  }

  private spawnBurstParticles(
    origin: Vec2,
    color: string,
    count: number,
    maxSpeed: number,
    z = 0
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.25 + Math.random() * 0.75) * maxSpeed;
      this.particles.push({
        pos: { x: origin.x, y: origin.y },
        z,
        vel: { x: Math.cos(ang) * spd, y: Math.sin(ang) * spd },
        radius: 3 + Math.random() * 4,
        color,
        alpha: 0.9,
        timer: 0,
        duration: 0.22 + Math.random() * 0.22,
      });
    }
  }

  private updateVisualEffects(dt: number): void {
    for (const s of this.slashes) {
      s.timer += dt;
      // Follow attacker slightly during active swing
      const owner = this.players[s.ownerId];
      s.pos.x = owner.pos.x;
      s.pos.y = owner.pos.y;
      s.z = owner.z;
    }
    this.slashes = this.slashes.filter((s) => s.timer < s.duration);

    for (const ex of this.explosions) {
      ex.timer += dt;
    }
    this.explosions = this.explosions.filter((ex) => ex.timer < ex.duration);

    for (const pt of this.particles) {
      pt.timer += dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 0.92;
      pt.vel.y *= 0.92;
    }
    this.particles = this.particles.filter((pt) => pt.timer < pt.duration);
  }
}
