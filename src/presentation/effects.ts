/**
 * PresentationController: turns semantic `CoreEvent`s emitted by `GameEngine` into
 * particles, sound hooks, floating text callouts, slash arcs, shockwaves, splats, and flashes.
 *
 * Uses an independent visual RNG (`visualRng`) so presentation effects never disturb
 * deterministic gameplay outcomes.
 */
import type { CoreEvent, CoreEventSink, EventActor } from '../core/events';
import type { WaterSplashEvent } from '../maps/waterpark';
import type { RngFn } from '../rng';
import type {
  BuffPickupEvent,
  ClashEffect,
  ExplosionEffect,
  FoodNoticeEvent,
  HairballSplat,
  HissWave,
  Particle,
  PlayerState,
  PropBreakEvent,
  ShadowCloneState,
  ShadowPoofEvent,
  ShieldBlockEvent,
  SlamWave,
  SlashEffect,
  Vec2,
  YowlWave,
} from '../types';
import type { DirectEffect, MeleeImpact, SoundEvent, SoundHooks } from './types';

export interface PresentationContext {
  readonly arenaWidth: number;
  readonly simTime: number;
  readonly players: readonly PlayerState[];
  readonly shadowClones: readonly ShadowCloneState[];
}

export class PresentationController implements CoreEventSink {
  public trampolineBounceAge = new Map<string, number>();
  public waterSplashes: WaterSplashEvent[] = [];
  public buffPickupEvents: BuffPickupEvent[] = [];
  public propBreakEvents: PropBreakEvent[] = [];
  public shieldBlockEvents: ShieldBlockEvent[] = [];
  public foodNoticeEvents: FoodNoticeEvent[] = [];
  public slashes: SlashEffect[] = [];
  public meleeImpacts: MeleeImpact[] = [];
  public clashes: ClashEffect[] = [];
  public explosions: ExplosionEffect[] = [];
  public particles: Particle[] = [];
  public hairballSplats: HairballSplat[] = [];
  public hissWaves: HissWave[] = [];
  public slamWaves: SlamWave[] = [];
  public yowlWaves: YowlWave[] = [];
  public shadowPoofs: ShadowPoofEvent[] = [];

  public sounds: SoundHooks;
  private visualRng: RngFn = Math.random;
  private nextFxId = 1;
  private readonly getArenaWidth: () => number;

  constructor(sounds: SoundHooks, getArenaWidth: () => number) {
    this.sounds = sounds;
    this.getArenaWidth = getArenaWidth;
  }

  public setVisualRng(fn: RngFn): void {
    this.visualRng = fn;
  }

  public visualRand(): number {
    return this.visualRng();
  }

  public nextId(): number {
    return this.nextFxId++;
  }

  public reset(): void {
    this.trampolineBounceAge.clear();
    this.waterSplashes = [];
    this.buffPickupEvents = [];
    this.propBreakEvents = [];
    this.shieldBlockEvents = [];
    this.foodNoticeEvents = [];
    this.slashes = [];
    this.meleeImpacts = [];
    this.clashes = [];
    this.explosions = [];
    this.particles = [];
    this.hairballSplats = [];
    this.hissWaves = [];
    this.slamWaves = [];
    this.yowlWaves = [];
    this.shadowPoofs = [];
  }

  public soundAt(pos: Vec2, actor?: Pick<EventActor, 'id' | 'breed'>): SoundEvent {
    return {
      x: Math.min(1, Math.max(0, pos.x / Math.max(1, this.getArenaWidth()))),
      playerId: actor?.id,
      breed: actor?.breed,
    };
  }

  public spawnBurstParticles(
    origin: Vec2,
    color: string,
    count: number,
    maxSpeed: number,
    z = 0,
    radiusScale = 1
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = this.visualRand() * Math.PI * 2;
      const spd = (0.25 + this.visualRand() * 0.75) * maxSpeed;
      this.particles.push({
        pos: { x: origin.x, y: origin.y },
        z,
        vel: { x: Math.cos(ang) * spd, y: Math.sin(ang) * spd },
        radius: (3 + this.visualRand() * 4) * radiusScale,
        color,
        alpha: 0.9,
        timer: 0,
        duration: 0.22 + this.visualRand() * 0.22,
      });
    }
  }

  private spawnFeatherBurst(pos: Vec2, z: number, count = 12): void {
    this.spawnBurstParticles(pos, '#fffdf7', count, 185, z + 18);
    this.spawnBurstParticles(pos, '#ffe7c7', Math.ceil(count * 0.6), 140, z + 14);
  }

  private pushNotice(
    playerId: number,
    pos: Vec2,
    text: string,
    kind: FoodNoticeEvent['kind'],
    duration: number,
    z?: number
  ): void {
    this.foodNoticeEvents.push({
      id: this.nextFxId++,
      playerId,
      pos: { x: pos.x, y: pos.y },
      ...(z !== undefined ? { z } : {}),
      text,
      kind,
      timer: 0,
      duration,
    });
  }

  public stepIntroParticles(dt: number): void {
    for (const pt of this.particles) {
      pt.timer += dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 0.92;
      pt.vel.y *= 0.92;
    }
    this.particles = this.particles.filter((pt) => pt.timer < pt.duration);
  }

  public update(dt: number, ctx: PresentationContext): void {
    for (const [id, age] of this.trampolineBounceAge) {
      this.trampolineBounceAge.set(id, age + dt);
    }

    if (this.meleeImpacts.length) {
      this.meleeImpacts = this.meleeImpacts.filter((hit) => ctx.simTime - hit.time < 0.25);
    }
    for (const w of this.hissWaves) w.timer += dt;
    this.hissWaves = this.hissWaves.filter((w) => w.timer < w.duration);
    for (const w of this.slamWaves) w.timer += dt;
    this.slamWaves = this.slamWaves.filter((w) => w.timer < w.duration);
    for (const w of this.yowlWaves) w.timer += dt;
    this.yowlWaves = this.yowlWaves.filter((w) => w.timer < w.duration);
    for (const pf of this.shadowPoofs) pf.timer += dt;
    this.shadowPoofs = this.shadowPoofs.filter((pf) => pf.timer < pf.duration);
    for (const sp of this.hairballSplats) sp.timer += dt;
    this.hairballSplats = this.hairballSplats.filter((sp) => sp.timer < sp.duration);

    for (const s of this.slashes) {
      s.timer += dt;
      if (s.cloneId !== undefined) {
        const cl = ctx.shadowClones.find((c) => c.id === s.cloneId);
        if (cl) {
          s.pos.x = cl.state.pos.x;
          s.pos.y = cl.state.pos.y;
          s.z = cl.state.z;
        }
      } else {
        const owner = ctx.players[s.ownerId];
        if (owner) {
          s.pos.x = owner.pos.x;
          s.pos.y = owner.pos.y;
          s.z = owner.z;
        }
      }
    }
    this.slashes = this.slashes.filter((s) => s.timer < s.duration);

    for (const ex of this.explosions) ex.timer += dt;
    this.explosions = this.explosions.filter((ex) => ex.timer < ex.duration);

    for (const cl of this.clashes) cl.timer += dt;
    this.clashes = this.clashes.filter((cl) => cl.timer < cl.duration);

    for (const ev of this.buffPickupEvents) ev.timer += dt;
    this.buffPickupEvents = this.buffPickupEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.propBreakEvents) ev.timer += dt;
    this.propBreakEvents = this.propBreakEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.shieldBlockEvents) ev.timer += dt;
    this.shieldBlockEvents = this.shieldBlockEvents.filter((ev) => ev.timer < ev.duration);

    for (const ev of this.foodNoticeEvents) ev.timer += dt;
    this.foodNoticeEvents = this.foodNoticeEvents.filter((ev) => ev.timer < ev.duration);

    for (const pt of this.particles) {
      pt.timer += dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 0.92;
      pt.vel.y *= 0.92;
    }
    this.particles = this.particles.filter((pt) => pt.timer < pt.duration);

    for (const sp of this.waterSplashes) sp.timer += dt;
    this.waterSplashes = this.waterSplashes.filter((sp) => sp.timer < sp.duration);
  }

  /** Effects a map triggers itself, without a gameplay event behind them. */
  public playDirect(ev: DirectEffect): void {
    switch (ev.type) {
      case 'fx-sound':
        (this.sounds[ev.name] as ((...args: unknown[]) => void) | undefined)?.(...ev.args);
        return;
      case 'fx-splash':
        this.waterSplashes.push(ev.splash);
        return;
      case 'fx-notice':
        this.foodNoticeEvents.push(ev.notice);
        return;
      case 'fx-burst':
        this.spawnBurstParticles(ev.origin, ev.color, ev.count, ev.maxSpeed, ev.z, ev.radiusScale);
    }
  }

  public emit(ev: CoreEvent): void {
    switch (ev.type) {
      // Round lifecycle & cinematics
      case 'round-start':
        this.sounds.onRoundStart?.();
        return;
      case 'round-over':
        this.sounds.onRoundOver?.(ev.winner, ev.isMatchWin);
        return;
      case 'ko':
        this.sounds.onKO?.(this.soundAt(ev.player.pos, ev.player), ev.attackerId, ev.wetKO);
        return;
      case 'intro-spotlight': {
        const p = ev.player;
        const burstColor = p.team === 0 ? '#ff6b72' : p.team === 1 ? '#57b3ff' : p.color;
        this.spawnBurstParticles(p.pos, burstColor, 10, 125, p.z + 18);
        this.spawnBurstParticles(p.pos, '#fff3b0', 6, 95, p.z + 24);
        this.sounds.onIntroSpotlight?.(this.soundAt(p.pos, p), ev.index, ev.total);
        return;
      }
      case 'intro-countdown':
        this.sounds.onIntroCountdown?.(ev.num);
        return;
      case 'dramatic-pre-slowmo':
        this.sounds.onDramaticPreSlowMo?.(this.soundAt(ev.pos, ev.attacker));
        return;
      case 'dramatic-finish':
        if (ev.spawnImpactBurst) {
          this.spawnBurstParticles(ev.pos, '#ffd166', 22, 300, ev.z);
          this.spawnBurstParticles(ev.pos, '#ffffff', 14, 240, ev.z + 6);
          if (ev.killerColor) {
            this.spawnBurstParticles(ev.pos, ev.killerColor, 16, 260, ev.z);
          }
        }
        this.sounds.onDramaticFinish?.(this.soundAt(ev.pos, ev.victim), ev.isMatchWin);
        return;
      case 'victory-spotlight':
        this.sounds.onVictorySpotlight?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'breed-swap':
        this.spawnBurstParticles(ev.player.pos, ev.player.color, 14, 210, ev.player.z + 20);
        this.spawnBurstParticles(ev.player.pos, ev.player.accentColor, 10, 175, ev.player.z + 24);
        return;

      // Movement, jumping & terrain
      case 'move-tap': {
        const p = ev.player;
        this.sounds.onMoveTap?.(ev.freqRatio, this.soundAt(p.pos, p));
        if (ev.dust) {
          const fx = Math.cos(p.facingAngle);
          const fy = Math.sin(p.facingAngle);
          this.particles.push({
            pos: { x: p.pos.x - fx * p.radius * 0.85, y: p.pos.y - fy * p.radius * 0.85 },
            vel: {
              x: -fx * 55 + (this.visualRand() - 0.5) * 30,
              y: -fy * 55 + (this.visualRand() - 0.5) * 30,
            },
            radius: 4,
            color: p.accentColor,
            alpha: 0.65,
            timer: 0,
            duration: 0.22,
          });
        }
        return;
      }
      case 'step-dust': {
        const p = ev.player;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.particles.push({
          pos: { x: p.pos.x - fx * p.radius * 0.85, y: p.pos.y - fy * p.radius * 0.85 },
          ...(ev.groundedZ ? { z: p.z } : {}),
          vel: {
            x: -fx * 45 + (this.visualRand() - 0.5) * 26,
            y: -fy * 45 + (this.visualRand() - 0.5) * 26,
          },
          radius: 3.5,
          color: p.accentColor,
          alpha: 0.55,
          timer: 0,
          duration: 0.2,
        });
        return;
      }
      case 'paw-skid': {
        if (this.visualRand() >= 0.42) return;
        const p = ev.player;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.particles.push({
          pos: { x: p.pos.x - fx * p.radius * 0.7, y: p.pos.y - fy * p.radius * 0.7 },
          vel: { x: (this.visualRand() - 0.5) * 35, y: (this.visualRand() - 0.5) * 35 },
          radius: 3.5 + this.visualRand() * 2.5,
          color: '#d8e2dc',
          alpha: 0.5,
          timer: 0,
          duration: 0.28,
        });
        return;
      }
      case 'brake':
        this.sounds.onBrake?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#ffe66d', ev.strong ? 5 : 4, ev.strong ? 95 : 85);
        return;
      case 'dash':
        this.sounds.onDash?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, ev.player.accentColor, 10, 180, ev.player.z);
        return;
      case 'dash-trail':
        this.particles.push({
          pos: { x: ev.player.pos.x, y: ev.player.pos.y },
          z: ev.player.z,
          vel: { x: 0, y: 0 },
          radius: ev.player.radius * 0.78,
          color: ev.player.color,
          alpha: 0.4,
          timer: 0,
          duration: 0.16,
        });
        return;
      case 'jump':
        this.sounds.onJump?.(this.soundAt(ev.player.pos, ev.player));
        if (ev.burst) this.spawnBurstParticles(ev.player.pos, '#f5ebe0', 7, 115, ev.player.z);
        return;
      case 'land':
        this.sounds.onLand?.(this.soundAt(ev.player.pos, ev.player), ev.onFurniture);
        if (ev.burst) {
          if (ev.canopyLeaf) {
            this.spawnBurstParticles(ev.player.pos, '#b7e48a', 8, 120, ev.supportZ + 6);
          } else {
            this.spawnBurstParticles(ev.player.pos, '#f5ebe0', 6, 105, ev.supportZ);
          }
        }
        return;
      case 'jump-blocked-high':
        this.sounds.onSpringEmpty?.(this.soundAt(ev.player.pos, ev.player));
        this.pushNotice(
          ev.player.id,
          ev.player.pos,
          ev.reason === 'seesaw'
            ? 'USE SEESAW!'
            : ev.reason === 'trampoline'
              ? 'USE TRAMPOLINE!'
              : 'TOO HIGH · USE STEP',
          'empty',
          0.9,
          ev.player.z
        );
        return;
      case 'wall-bump':
        this.sounds.onWallBump?.(this.soundAt(ev.player.pos, ev.player), ev.impactSpeed);
        return;
      case 'trampoline-bounce':
        this.trampolineBounceAge.set(ev.trampolineId, 0);
        this.sounds.onTrampolineBounce?.(this.soundAt(ev.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#ffe66d', 12, 175, ev.surfaceHeight + 6);
        this.spawnBurstParticles(ev.pos, '#ffffff', 8, 125, ev.surfaceHeight + 8);
        return;
      case 'tunnel-enter':
        this.sounds.onTunnelEnter?.(this.soundAt(ev.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#fff2d0', 8, 125, ev.z + 8);
        return;
      case 'tunnel-exit':
        this.sounds.onTunnelExit?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#ffe896', 10, 155, ev.z + 10);
        this.spawnBurstParticles(ev.pos, '#ffffff', 6, 110, ev.z + 8);
        return;
      case 'zoomies-trail': {
        if (this.visualRand() >= Math.min(0.65, ev.dt * 26)) return;
        const p = ev.player;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.particles.push({
          pos: {
            x: p.pos.x - fx * p.radius * 0.7 + (this.visualRand() - 0.5) * 14,
            y: p.pos.y - fy * p.radius * 0.7 + (this.visualRand() - 0.5) * 14,
          },
          z: p.z + 8 + this.visualRand() * 14,
          vel: {
            x: -ev.vel.x * 0.18 + (this.visualRand() - 0.5) * 35,
            y: -ev.vel.y * 0.18 + (this.visualRand() - 0.5) * 35,
          },
          radius: 2.8 + this.visualRand() * 2.4,
          color: this.visualRand() < 0.55 ? '#ff9f1c' : '#ffe066',
          alpha: 0.78,
          timer: 0,
          duration: 0.24,
        });
        return;
      }
      case 'snow-kick': {
        if (this.visualRand() >= Math.min(0.45, ev.dt * 16)) return;
        const p = ev.player;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.particles.push({
          pos: {
            x: p.pos.x - fx * p.radius * 0.65 + (this.visualRand() - 0.5) * 14,
            y: p.pos.y - fy * p.radius * 0.65 + (this.visualRand() - 0.5) * 14,
          },
          z: p.z + 3 + this.visualRand() * 6,
          vel: {
            x: -ev.vel.x * 0.14 + (this.visualRand() - 0.5) * 32,
            y: -ev.vel.y * 0.14 + (this.visualRand() - 0.5) * 32,
          },
          radius: 2.2 + this.visualRand() * 1.8,
          color: this.visualRand() < 0.72 ? '#ffffff' : '#dbeafe',
          alpha: 0.72,
          timer: 0,
          duration: 0.24,
        });
        return;
      }

      // Combat & melee
      case 'melee-swing': {
        const a = ev.attacker;
        this.slashes.push({
          ownerId: a.id,
          ...(ev.cloneId !== undefined ? { cloneId: ev.cloneId } : { kind: ev.kind === 'pillow' ? 'pillow' : 'claw' }),
          pos: { x: a.pos.x, y: a.pos.y },
          z: a.z,
          angle: a.facingAngle,
          arcRad: ev.arcRad,
          range: ev.range,
          color: a.accentColor,
          timer: 0,
          duration: 0.18,
        });
        if (ev.kind === 'pillow') {
          const fx = a.pos.x + Math.cos(a.facingAngle) * 28;
          const fy = a.pos.y + Math.sin(a.facingAngle) * 28;
          this.spawnFeatherBurst({ x: fx, y: fy }, a.z + 6, 4);
          this.sounds.onItemMelee?.(this.soundAt(a.pos, a), 'pillow');
        } else if (ev.kind === 'scratcher') {
          this.sounds.onScratcherSwing?.(this.soundAt(a.pos, a));
        } else if (ev.kind === 'pan') {
          this.sounds.onItemMelee?.(this.soundAt(a.pos, a), 'pan');
        } else {
          this.sounds.onMelee?.(this.soundAt(a.pos, a));
        }
        return;
      }
      case 'melee-impact': {
        const { nx, ny } = ev.contact;
        const offset = ev.targetRadius * 0.65;
        this.meleeImpacts.push({
          attackerId: ev.attackerId,
          breed: ev.targetBreed,
          pos: { x: ev.targetPos.x - nx * offset, y: ev.targetPos.y - ny * offset },
          z: ev.targetZ + ev.targetRadius * 1.3,
          nx,
          ny,
          claw: ev.contact.claw,
          time: ev.simTime,
        });
        return;
      }
      case 'melee-hit-fx':
        if (ev.kind === 'pillow') {
          this.spawnFeatherBurst(ev.target.pos, ev.target.z, ev.featherCount ?? 12);
        } else {
          const hz = ev.target.z + 26;
          this.spawnBurstParticles(ev.target.pos, '#c8955a', 12, 240, hz);
          this.spawnBurstParticles(ev.target.pos, '#e9c99a', 8, 200, hz);
          this.spawnBurstParticles(ev.target.pos, '#8a5a2b', 5, 170, hz);
        }
        return;
      case 'melee-clash':
        this.clashes.push({
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z,
          timer: 0,
          duration: 0.35,
        });
        this.spawnBurstParticles(ev.pos, '#ffffff', 12, 260, ev.z);
        this.spawnBurstParticles(ev.pos, '#ffe066', 10, 210, ev.z);
        this.sounds.onMeleeClash?.(this.soundAt(ev.pos));
        return;
      case 'hit-player':
        this.sounds.onHitPlayer?.(this.soundAt(ev.target.pos, ev.target), ev.cause, ev.hpFrac);
        if (ev.isClone) {
          if (ev.hasContact) {
            this.spawnBurstParticles(ev.target.pos, '#fff4dc', 10, 200, ev.target.z + 12, 0.18);
          } else {
            this.spawnBurstParticles(ev.target.pos, ev.target.color, 10, 200, ev.target.z + 12);
          }
        } else if (ev.hasContact) {
          this.spawnBurstParticles(ev.target.pos, '#fff4dc', 14, 230, ev.target.z + 10, 0.18);
        } else {
          this.spawnBurstParticles(ev.target.pos, ev.target.color, 14, 230, ev.target.z);
        }
        return;
      case 'shield-block':
        this.shieldBlockEvents.push({
          id: this.nextFxId++,
          playerId: ev.target.id,
          pos: { x: ev.target.pos.x, y: ev.target.pos.y },
          z: ev.target.z,
          timer: 0,
          duration: 0.45,
        });
        this.sounds.onShieldBlock?.(this.soundAt(ev.target.pos, ev.target));
        this.spawnBurstParticles(ev.target.pos, '#7ce8ff', 10, 210, ev.target.z + 18);
        this.spawnBurstParticles(ev.target.pos, '#fff3b0', 6, 170, ev.target.z + 18);
        return;

      // Projectiles, springs, snowballs, water gun & Mega Shot
      case 'mega-aim-spark': {
        if (this.visualRand() >= ev.dt * 11) return;
        const p = ev.player;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.particles.push({
          pos: {
            x: p.pos.x + fx * (p.radius + 5) + (this.visualRand() - 0.5) * 10,
            y: p.pos.y + fy * (p.radius + 5) + (this.visualRand() - 0.5) * 10,
          },
          z: p.z + 15 + this.visualRand() * 8,
          vel: {
            x: fx * (25 + this.visualRand() * 35) + (this.visualRand() - 0.5) * 40,
            y: fy * (25 + this.visualRand() * 35) + (this.visualRand() - 0.5) * 40,
          },
          radius: 2.3 + this.visualRand() * 1.5,
          color: this.visualRand() < 0.55 ? '#ffd166' : '#ff6b35',
          alpha: 0.92,
          timer: 0,
          duration: 0.25,
        });
        return;
      }
      case 'dart-throw':
        if (ev.megaShot && ev.megaBurstPos) {
          this.spawnBurstParticles(ev.megaBurstPos, '#ffd166', 12, 200, ev.startZ);
          this.spawnBurstParticles(ev.megaBurstPos, '#ff6b35', 8, 175, ev.startZ);
        }
        this.sounds.onDartThrow?.(
          this.soundAt(ev.attacker.pos, ev.attacker),
          ev.powerShot || ev.megaShot
        );
        return;
      case 'dart-water-blocked':
        this.spawnBurstParticles(ev.pos, '#49caff', 12, 130, ev.z);
        return;
      case 'mega-blast':
        this.explosions.push({
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z,
          radius: ev.radius,
          timer: 0,
          duration: 0.42,
          kind: 'mega',
        });
        this.sounds.onMegaBlast?.(this.soundAt(ev.pos, ev.owner));
        this.spawnBurstParticles(ev.pos, '#ff6b35', 22, 310, ev.z);
        this.spawnBurstParticles(ev.pos, '#ffd166', 18, 260, ev.z + 4);
        this.spawnBurstParticles(ev.pos, '#fff3c4', 10, 200, ev.z + 6);
        return;
      case 'spring-high-splash':
        this.explosions.push({
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z,
          radius: ev.radius,
          timer: 0,
          duration: 0.28,
          kind: 'mega',
        });
        this.spawnBurstParticles(
          ev.pos,
          ev.snowball ? '#bae6fd' : ev.water ? '#49caff' : '#ffd166',
          10,
          170,
          ev.z + 4
        );
        return;
      case 'spring-bounce':
        this.sounds.onSpringBounce?.(this.soundAt(ev.pos));
        if (ev.burst) this.spawnBurstParticles(ev.pos, '#fff4c2', 5, 90, ev.z);
        return;
      case 'spring-flop':
        if (ev.spawnSparkle) {
          if (ev.megaShot) {
            this.spawnBurstParticles(ev.pos, '#ff6b35', 10, 150, ev.z ?? 18);
            this.spawnBurstParticles(ev.pos, '#ffd166', 10, 130, (ev.z ?? 18) + 4);
          } else {
            this.spawnBurstParticles(ev.pos, '#ffe89a', 7, 110, ev.z ?? 12);
          }
        }
        this.sounds.onSpringFlop?.(this.soundAt(ev.pos));
        return;
      case 'spring-pickup':
        this.sounds.onSpringPickup?.(this.soundAt(ev.pos, ev.picker));
        if (ev.megaShot) {
          this.spawnBurstParticles(ev.pos, '#ff6b35', 12, 180, ev.z + 10);
          this.spawnBurstParticles(ev.pos, '#ffd166', 10, 150, ev.z + 12);
          this.pushNotice(ev.picker.id, ev.pos, 'MEGA SPRING!', 'finished', 0.9, ev.z + 12);
        } else {
          this.spawnBurstParticles(ev.pos, ev.picker.accentColor, 7, 130, ev.z + 10);
        }
        return;
      case 'spring-empty':
        this.sounds.onSpringEmpty?.(this.soundAt(ev.player.pos, ev.player));
        if (ev.noticeKind !== 'none') {
          const text =
            ev.noticeKind === 'pack-hint'
              ? `HOLD ${ev.rangedLabel ?? 'SPRING'} TO PACK`
              : ev.noticeKind === 'step-snow'
                ? 'STEP IN SNOW'
                : 'NO SPRINGS';
          this.pushNotice(ev.player.id, ev.player.pos, text, 'empty', 0.85, ev.player.z);
        }
        return;
      case 'spring-end-range':
        if (ev.snowball) {
          this.spawnBurstParticles(ev.pos, '#ffffff', 9, 110, ev.z);
          this.spawnBurstParticles(ev.pos, '#bae6fd', 4, 85, ev.z);
          this.sounds.onSnowballSplat?.(this.soundAt(ev.pos));
        } else {
          this.spawnBurstParticles(ev.pos, ev.color, 4, 60, ev.z);
        }
        return;
      case 'spring-wall-stop':
        if (ev.snowball) {
          this.spawnBurstParticles(ev.pos, '#ffffff', 12, 145, ev.z);
          this.spawnBurstParticles(ev.pos, '#bae6fd', 6, 115, ev.z);
          this.sounds.onSnowballSplat?.(this.soundAt(ev.pos));
        } else {
          this.spawnBurstParticles(ev.pos, '#f8f9fa', 5, 90, ev.z);
        }
        return;
      case 'water-jet-burst':
        if (!ev.hitCat) {
          this.spawnBurstParticles(ev.pos, ev.color, 12, 130, ev.z);
        } else if (ev.waterPark) {
          this.spawnBurstParticles(ev.pos, '#38d9ff', ev.powerShot ? 24 : 14, 210, ev.z);
        } else {
          this.spawnBurstParticles(
            ev.pos,
            ev.color,
            ev.powerShot ? 32 : 18,
            ev.powerShot ? 295 : 210,
            ev.z
          );
          if (ev.powerShot) this.spawnBurstParticles(ev.pos, '#ddffff', 12, 205, ev.z);
        }
        return;
      case 'snowball-splat':
        if (ev.size === 'hit') {
          this.spawnBurstParticles(ev.pos, '#ffffff', 16, 215, ev.z);
          this.spawnBurstParticles(ev.pos, '#bae6fd', 8, 165, ev.z);
        } else {
          this.spawnBurstParticles(ev.pos, '#ffffff', 11, 145, ev.z);
        }
        this.sounds.onSnowballSplat?.(this.soundAt(ev.pos));
        return;
      case 'snowball-pack-tick': {
        const p = ev.player;
        if (ev.sound) this.sounds.onSnowballPack?.(this.soundAt(p.pos, p), false);
        if (ev.particle) {
          const pFx = Math.cos(p.facingAngle);
          const pFy = Math.sin(p.facingAngle);
          this.particles.push({
            pos: {
              x: p.pos.x + pFx * 16 + (this.visualRand() - 0.5) * 14,
              y: p.pos.y + pFy * 16 + (this.visualRand() - 0.5) * 14,
            },
            z: p.z + 5 + this.visualRand() * 8,
            vel: {
              x: (this.visualRand() - 0.5) * 75,
              y: (this.visualRand() - 0.5) * 75,
            },
            radius: 2.5 + this.visualRand() * 1.8,
            color: this.visualRand() < 0.7 ? '#ffffff' : '#dbeafe',
            alpha: 0.85,
            timer: 0,
            duration: 0.26,
          });
        }
        return;
      }
      case 'snowball-pack-complete': {
        const p = ev.player;
        this.sounds.onSnowballPack?.(this.soundAt(p.pos, p), true);
        const pFx = Math.cos(p.facingAngle);
        const pFy = Math.sin(p.facingAngle);
        this.spawnBurstParticles(
          { x: p.pos.x + pFx * 15, y: p.pos.y + pFy * 15 },
          '#ffffff',
          8,
          135,
          p.z + 10
        );
        if (ev.maxed) {
          this.pushNotice(p.id, p.pos, `MAX ${ev.maxCount}!`, 'finished', 0.8, p.z);
        }
        return;
      }

      // Kitchen / Bedroom / Treehouse items & seesaws
      case 'item-pickup':
        this.sounds.onItemPickup?.(this.soundAt(ev.pos, ev.player), ev.kind);
        this.spawnBurstParticles(ev.pos, '#ffe296', 6, 78, ev.z + 8);
        return;
      case 'item-throw':
        this.sounds.onItemThrow?.(this.soundAt(ev.player.pos, ev.player), ev.kind);
        return;
      case 'pillow-reset-feathers':
        this.spawnFeatherBurst(ev.pos, ev.z, ev.count);
        return;
      case 'pillow-land':
        this.spawnFeatherBurst(ev.pos, ev.z, ev.count);
        if (ev.playLandSound) this.sounds.onLand?.(this.soundAt(ev.pos), ev.z > 0);
        return;
      case 'pillow-wall-splat':
        this.spawnFeatherBurst(ev.wallPos, ev.victim.z + 18, 16);
        this.spawnBurstParticles(ev.wallPos, '#ffe066', 12, 220, ev.victim.z + 24);
        this.spawnBurstParticles(ev.wallPos, '#ffffff', 8, 175, ev.victim.z + 16);
        this.sounds.onWallBump?.(this.soundAt(ev.victim.pos, ev.victim), Math.max(500, ev.impactSpeed));
        return;
      case 'dish-shatter':
        this.sounds.onPropBreak?.(this.soundAt(ev.pos), 'coffee-mug');
        this.spawnBurstParticles(ev.pos, '#f3fcff', 8, 120, ev.z + 5);
        return;
      case 'can-bonk':
        this.sounds.onCanBonk?.(this.soundAt(ev.pos));
        this.spawnBurstParticles(ev.pos, '#ffd166', 16, 190, ev.z + 10);
        this.spawnBurstParticles(ev.pos, '#ff7b6b', 12, 155, ev.z + 12);
        return;
      case 'can-pop-open':
        this.sounds.onCanPopOpen?.(this.soundAt(ev.pos, ev.player));
        if (ev.manualOpen) {
          this.spawnBurstParticles(ev.pos, '#ffad96', 10, 115, ev.z + 8);
          this.spawnBurstParticles(ev.pos, '#ffe680', 7, 90, ev.z + 10);
        } else {
          this.spawnBurstParticles(ev.pos, '#ffad96', 9, 105, ev.z + 6);
          this.spawnBurstParticles(ev.pos, '#ffe680', 6, 85, ev.z + 8);
        }
        return;
      case 'seesaw-slam':
        this.sounds.onSeesawSlam?.(this.soundAt(ev.pivot, ev.slammer), ev.highPower);
        if (ev.highPower) {
          this.spawnBurstParticles(ev.hammerPos, '#d8a463', 10, 155, 8);
          this.spawnBurstParticles(ev.launchPos, '#a7e86b', 14, 195, 16);
          this.spawnBurstParticles(ev.launchPos, '#ffe885', 10, 160, 20);
          for (const rPos of ev.riderPositions) {
            this.spawnBurstParticles(rPos, '#fff7cc', 8, 140, 16);
          }
        } else {
          this.spawnBurstParticles(ev.hammerPos, '#d8a463', 5, 95, 8);
          this.spawnBurstParticles(ev.launchPos, '#bce88b', 6, 105, 10);
        }
        return;
      case 'seesaw-slam-hit':
        this.spawnBurstParticles(ev.pos, '#ffe082', 8, 150, ev.z + 12);
        return;
      case 'seesaw-slam-wave':
        this.slamWaves.push({
          id: this.nextFxId++,
          ownerId: ev.ownerId,
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: 8,
          angle: ev.angle,
          radius: ev.radius,
          timer: 0,
          duration: 0.65,
          hit: ev.hit,
        });
        return;
      case 'seesaw-hint':
        this.sounds.onSeesawHint?.(this.soundAt(ev.slammer.pos, ev.slammer));
        this.pushNotice(
          ev.slammer.id,
          ev.slammer.pos,
          'DROP FROM STUMP!',
          'empty',
          1.05,
          ev.slammer.z
        );
        return;

      // Food, feeder & Well-Fed
      case 'well-fed':
        this.spawnBurstParticles(ev.player.pos, '#ffd166', 14, 210, ev.player.z + 18);
        this.pushNotice(ev.player.id, ev.player.pos, 'WELL FED!', 'finished', 1.0, ev.player.z);
        return;
      case 'treat-spawn':
        this.sounds.onTreatSpawn?.(this.soundAt(ev.pos));
        return;
      case 'treat-open':
        this.sounds.onTreatOpen?.(this.soundAt(ev.pos, ev.attacker));
        this.spawnBurstParticles(ev.pos, '#fff3b0', 10, 170);
        this.spawnBurstParticles(ev.pos, '#ffab91', 8, 130);
        return;
      case 'treat-lick':
        if (ev.sound) this.sounds.onTreatLick?.(this.soundAt(ev.pos, ev.player));
        if (ev.particle) {
          const pureeColor =
            ev.flavor === 'salmon'
              ? '#ffab91'
              : ev.flavor === 'tuna'
                ? '#f8a5a0'
                : '#ffe082';
          this.particles.push({
            pos: {
              x: ev.pos.x + (this.visualRand() - 0.5) * 10,
              y: ev.pos.y + (this.visualRand() - 0.5) * 10,
            },
            vel: {
              x: (this.visualRand() - 0.5) * 48,
              y: (this.visualRand() - 0.5) * 48,
            },
            radius: 2.6 + this.visualRand() * 1.8,
            color: this.visualRand() < 0.65 ? pureeColor : '#fff3b0',
            alpha: 0.85,
            timer: 0,
            duration: 0.28 + this.visualRand() * 0.14,
          });
        }
        return;
      case 'treat-finish':
        this.sounds.onTreatFinish?.(this.soundAt(ev.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#ffe66d', 12, 160);
        this.spawnBurstParticles(ev.pos, '#ffb3c6', 8, 120);
        this.pushNotice(ev.player.id, ev.pos, 'ALL GONE!', 'finished', 1.0);
        return;
      case 'can-eat-tick':
        if (ev.sound) this.sounds.onTreatLick?.(this.soundAt(ev.pos, ev.player));
        if (ev.particle) {
          this.particles.push({
            pos: {
              x: ev.pos.x + (this.visualRand() - 0.5) * 12,
              y: ev.pos.y + (this.visualRand() - 0.5) * 12,
            },
            z: ev.z + 8,
            vel: { x: (this.visualRand() - 0.5) * 44, y: (this.visualRand() - 0.5) * 44 },
            radius: 2.7 + this.visualRand() * 1.6,
            color:
              ev.needsHp && this.visualRand() < 0.45
                ? '#7ef0a8'
                : this.visualRand() < 0.5
                  ? '#ff9f89'
                  : '#ffe082',
            alpha: 0.88,
            timer: 0,
            duration: 0.28,
          });
        }
        return;
      case 'can-eat-finish':
        this.sounds.onTreatFinish?.(this.soundAt(ev.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#ffad96', 10, 145, ev.z + 8);
        this.spawnBurstParticles(ev.pos, '#ffd166', 8, 120, ev.z + 10);
        this.pushNotice(ev.player.id, ev.pos, 'YUM!', 'finished', 1.0, ev.z);
        return;
      case 'feeder-motor':
        this.sounds.onFeederMotor?.(this.soundAt(ev.pos));
        return;
      case 'feeder-dispense':
        this.sounds.onFeederDispense?.(this.soundAt(ev.pos));
        this.spawnBurstParticles(ev.pos, '#ffe66d', 8, 120, 14);
        return;
      case 'feeder-pour-particle':
        this.particles.push({
          pos: {
            x: ev.pos.x + (this.visualRand() - 0.5) * 18,
            y: ev.pos.y + (this.visualRand() - 0.5) * 18,
          },
          z: 10 + this.visualRand() * 8,
          vel: {
            x: (this.visualRand() - 0.5) * 62,
            y: (this.visualRand() - 0.5) * 62,
          },
          radius: 2.2 + this.visualRand() * 1.4,
          color: this.visualRand() < 0.55 ? '#ffe082' : '#d69745',
          alpha: 0.9,
          timer: 0,
          duration: 0.28 + this.visualRand() * 0.14,
        });
        return;
      case 'feeder-crunch':
        if (ev.sound) this.sounds.onFeederCrunch?.(this.soundAt(ev.pos, ev.player));
        if (ev.particle) {
          const crumbColors = ['#c9883a', '#9c5d26', '#e6b15c', '#fff3b0'];
          const healSparkle = Boolean(ev.needsHp) && this.visualRand() < 0.45;
          this.particles.push({
            pos: {
              x: ev.pos.x + (this.visualRand() - 0.5) * 14,
              y: ev.pos.y + (this.visualRand() - 0.5) * 14,
            },
            z: healSparkle ? 12 : 8,
            vel: {
              x: (this.visualRand() - 0.5) * 56,
              y: (this.visualRand() - 0.5) * 56,
            },
            radius: 2.3 + this.visualRand() * 1.6,
            color: healSparkle
              ? '#6ee7b7'
              : crumbColors[Math.floor(this.visualRand() * crumbColors.length)],
            alpha: 0.85,
            timer: 0,
            duration: 0.26 + this.visualRand() * 0.14,
          });
        }
        return;
      case 'feeder-empty':
        this.sounds.onFeederEmpty?.(this.soundAt(ev.pos, ev.player));
        this.pushNotice(ev.player.id, ev.pos, 'NO FOOD!', 'empty', 1.0);
        return;
      case 'feeder-finish':
        this.sounds.onTreatFinish?.(this.soundAt(ev.pos, ev.player));
        this.spawnBurstParticles(ev.pos, '#ffe66d', 10, 145, 8);
        this.pushNotice(ev.player.id, ev.pos, 'NO FOOD LEFT!', 'finished', 1.05);
        return;

      // Healing & revives
      case 'heal-pack-expired':
        this.spawnBurstParticles(ev.player.pos, '#d1fae5', 8, 120, ev.player.z + 18);
        this.pushNotice(ev.player.id, ev.player.pos, 'PACK EXPIRED!', 'empty', 1.0, ev.player.z);
        return;
      case 'heal-full-notice':
        this.pushNotice(ev.player.id, ev.player.pos, 'FULL HP!', 'finished', 0.9, ev.player.z);
        return;
      case 'heal-lick': {
        const p = ev.healer;
        const target = ev.target;
        if (ev.sound) this.sounds.onHealLick?.(this.soundAt(p.pos, p));
        if (ev.particle) {
          const healColors = ['#34d399', '#6ee7b7', '#a7f3d0', '#fbcfe8'];
          const ang = this.visualRand() * Math.PI * 2;
          const rad = 8 + this.visualRand() * 14;
          this.particles.push({
            pos: { x: target.pos.x + Math.cos(ang) * rad, y: target.pos.y + Math.sin(ang) * rad },
            z: target.z + 10 + this.visualRand() * 18,
            vel: {
              x: Math.cos(ang) * 18 + (this.visualRand() - 0.5) * 16,
              y: Math.sin(ang) * 18 + (this.visualRand() - 0.5) * 16,
            },
            radius: 2.6 + this.visualRand() * 2.1,
            color: healColors[Math.floor(this.visualRand() * healColors.length)],
            alpha: 0.9,
            timer: 0,
            duration: 0.42 + this.visualRand() * 0.2,
          });
          if (target.id !== p.id) {
            const mix = 0.35 + this.visualRand() * 0.35;
            this.particles.push({
              pos: {
                x: p.pos.x + (target.pos.x - p.pos.x) * mix + (this.visualRand() - 0.5) * 8,
                y: p.pos.y + (target.pos.y - p.pos.y) * mix + (this.visualRand() - 0.5) * 8,
              },
              z: p.z + (target.z - p.z) * mix + 14 + this.visualRand() * 8,
              vel: {
                x: (target.pos.x - p.pos.x) * 0.55 + (this.visualRand() - 0.5) * 14,
                y: (target.pos.y - p.pos.y) * 0.55 + (this.visualRand() - 0.5) * 14,
              },
              radius: 2.4 + this.visualRand() * 1.6,
              color: this.visualRand() < 0.45 ? '#fbcfe8' : '#6ee7b7',
              alpha: 0.88,
              timer: 0,
              duration: 0.36 + this.visualRand() * 0.16,
            });
          }
        }
        return;
      }
      case 'heal-finish':
        if (ev.reason === 'pack-used') {
          this.sounds.onHealFinish?.(this.soundAt(ev.healer.pos, ev.healer));
          this.spawnBurstParticles(ev.target.pos, '#34d399', 12, 165, ev.target.z + 18);
          this.spawnBurstParticles(ev.target.pos, '#d1fae5', 8, 125, ev.target.z + 20);
          this.pushNotice(ev.healer.id, ev.healer.pos, 'PACK USED!', 'finished', 1.0, ev.healer.z);
        } else {
          this.sounds.onHealFinish?.(this.soundAt(ev.target.pos, ev.target));
          this.spawnBurstParticles(ev.target.pos, '#6ee7b7', 10, 155, ev.target.z + 18);
          this.pushNotice(ev.target.id, ev.target.pos, 'FULL HP!', 'finished', 0.95, ev.target.z);
        }
        return;
      case 'victory-groom-lick':
        this.sounds.onHealLick?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'revive-start':
        this.sounds.onReviveStart?.(this.soundAt(ev.allyPos, ev.reviver));
        return;
      case 'revive-tick': {
        const p = ev.reviver;
        const ally = ev.ally;
        const prog = ev.progress;
        if (ev.sound) this.sounds.onReviveTick?.(this.soundAt(ally.pos, p), prog);
        if (ev.particle) {
          const palette =
            prog < 0.4
              ? ['#6ee7b7', '#a7f3d0', '#fbcfe8']
              : prog < 0.8
                ? ['#fde047', '#fbbf24', '#6ee7b7']
                : ['#ffffff', '#fef08a', '#fde047'];
          const ang = this.visualRand() * Math.PI * 2;
          const rad = 12 + this.visualRand() * 20;
          this.particles.push({
            pos: { x: ally.pos.x + Math.cos(ang) * rad, y: ally.pos.y + Math.sin(ang) * rad },
            z: ally.z + 8 + this.visualRand() * (14 + prog * 18),
            vel: {
              x: Math.cos(ang) * 14 + (this.visualRand() - 0.5) * 14,
              y: Math.sin(ang) * 14 + (this.visualRand() - 0.5) * 14,
            },
            radius: 2.3 + this.visualRand() * (1.8 + prog * 1.1),
            color: palette[Math.floor(this.visualRand() * palette.length)],
            alpha: 0.92,
            timer: 0,
            duration: 0.45 + this.visualRand() * 0.25,
          });
          const mix = 0.3 + this.visualRand() * 0.45;
          this.particles.push({
            pos: {
              x: p.pos.x + (ally.pos.x - p.pos.x) * mix + (this.visualRand() - 0.5) * 8,
              y: p.pos.y + (ally.pos.y - p.pos.y) * mix + (this.visualRand() - 0.5) * 8,
            },
            z: p.z + (ally.z - p.z) * mix + 12 + this.visualRand() * 8,
            vel: {
              x: (ally.pos.x - p.pos.x) * 0.55 + (this.visualRand() - 0.5) * 12,
              y: (ally.pos.y - p.pos.y) * 0.55 + (this.visualRand() - 0.5) * 12,
            },
            radius: 2.2 + this.visualRand() * 1.4,
            color: prog > 0.5 ? '#fef08a' : '#fbcfe8',
            alpha: 0.88,
            timer: 0,
            duration: 0.34 + this.visualRand() * 0.16,
          });
        }
        return;
      }
      case 'revive-interrupt':
        this.sounds.onReviveInterrupt?.(this.soundAt(ev.pos, ev.reviver));
        this.spawnBurstParticles(ev.pos, '#ff6b6b', 12, 180, ev.z + 14);
        this.spawnBurstParticles(ev.pos, '#ffd166', 8, 130, ev.z + 16);
        return;
      case 'revive-complete':
        this.sounds.onReviveComplete?.(this.soundAt(ev.ally.pos, ev.ally));
        this.spawnBurstParticles(ev.ally.pos, '#fde047', 16, 210, ev.ally.z + 18);
        this.spawnBurstParticles(ev.ally.pos, '#6ee7b7', 14, 175, ev.ally.z + 20);
        this.spawnBurstParticles(ev.ally.pos, '#ffffff', 10, 145, ev.ally.z + 24);
        return;

      // Bombs, boxes, pushable props & tomes
      case 'bomb-spawn':
        this.sounds.onBombSpawn?.(this.soundAt(ev.pos));
        return;
      case 'bomb-explode':
        this.explosions.push({
          pos: { x: ev.pos.x, y: ev.pos.y },
          radius: ev.radius,
          timer: 0,
          duration: 0.34,
        });
        this.sounds.onBombExplode?.(this.soundAt(ev.pos));
        this.spawnBurstParticles(ev.pos, '#8fd8ff', 22, 300);
        this.spawnBurstParticles(ev.pos, '#ffffff', 14, 200);
        return;
      case 'box-break':
        this.sounds.onBoxBreak?.(this.soundAt(ev.pos, ev.attacker));
        if (ev.tier === 3) {
          this.spawnBurstParticles(ev.pos, '#ffe066', 24, 290, ev.z + 4);
          this.spawnBurstParticles(ev.pos, '#ffffff', 18, 240, ev.z + 6);
          this.spawnBurstParticles(ev.pos, '#38e8ff', 14, 210, ev.z + 2);
          this.sounds.onWaterReady?.(this.soundAt(ev.pos, ev.attacker));
        } else if (ev.tier === 2) {
          this.spawnBurstParticles(ev.pos, '#c77dff', 18, 250, ev.z + 4);
          this.spawnBurstParticles(ev.pos, '#67e8f9', 14, 210, ev.z + 2);
          this.spawnBurstParticles(ev.pos, '#ffd166', 10, 180, ev.z + 2);
        } else {
          this.spawnBurstParticles(ev.pos, '#d4a373', 14, 210, ev.z);
          this.spawnBurstParticles(ev.pos, '#ffd166', 10, 180, ev.z + 2);
          this.spawnBurstParticles(ev.pos, '#c77dff', 8, 160, ev.z + 2);
        }
        this.propBreakEvents.push({
          id: this.nextFxId++,
          kind: 'box',
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z + 2,
          droppedTome: ev.grantedBuff !== null,
          grantedBuff: ev.grantedBuff,
          playerId: ev.attacker?.id,
          timer: 0,
          duration: ev.tier >= 2 ? 0.72 : 0.55,
        });
        return;
      case 'prop-edge-nudge':
        this.spawnBurstParticles(ev.pos, '#ffe66d', 4, 80, ev.z + 6);
        return;
      case 'prop-push':
        this.sounds.onPropPush?.(this.soundAt(ev.pos, ev.attacker), ev.kind);
        this.spawnBurstParticles(ev.pos, '#fff3b0', 7, 130, ev.z + 8);
        return;
      case 'prop-break':
        this.sounds.onPropBreak?.(this.soundAt(ev.pos), ev.kind);
        if (ev.kind === 'water-cup') {
          this.spawnBurstParticles(ev.pos, '#8fd8ff', 18, 240, 6);
          this.spawnBurstParticles(ev.pos, '#e0f7ff', 12, 190, 8);
        } else if (ev.kind === 'remote') {
          this.spawnBurstParticles(ev.pos, '#353b45', 14, 220, 6);
          this.spawnBurstParticles(ev.pos, '#ff5964', 7, 180, 8);
          this.spawnBurstParticles(ev.pos, '#ffd166', 6, 170, 8);
        } else {
          this.spawnBurstParticles(ev.pos, '#fff3e2', 14, 220, 6);
          this.spawnBurstParticles(ev.pos, '#7a4b2a', 10, 180, 8);
        }
        if ((ev.hitCount ?? 0) > 0) {
          this.spawnBurstParticles(ev.pos, '#ffe066', 14, 240, 14);
          this.spawnBurstParticles(ev.pos, '#ffffff', 10, 190, 12);
        }
        this.propBreakEvents.push({
          id: this.nextFxId++,
          kind: ev.kind,
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: 6,
          droppedTome: ev.grantedBuff !== null,
          grantedBuff: ev.grantedBuff,
          playerId: ev.pusherId,
          hitCount: ev.hitCount,
          timer: 0,
          duration: 0.55,
        });
        return;
      case 'tome-spawn':
        this.sounds.onTomeSpawn?.(this.soundAt(ev.pos));
        this.spawnBurstParticles(ev.pos, '#c77dff', 14, 195, ev.groundZ + 14);
        this.spawnBurstParticles(ev.pos, '#ffd166', 10, 165, ev.groundZ + 14);
        return;
      case 'tome-pickup': {
        const p = ev.player;
        if (!ev.silent) {
          this.sounds.onTomePickup?.(this.soundAt(p.pos, p), ev.buff);
        }
        if (ev.buff === 'zoomies') {
          this.spawnBurstParticles(p.pos, '#ff9f1c', 18, 250, p.z + 18);
          this.spawnBurstParticles(p.pos, '#ffe066', 14, 210, p.z + 20);
        } else if (ev.buff === 'nine-lives') {
          this.spawnBurstParticles(p.pos, '#64dfdf', 18, 240, p.z + 18);
          this.spawnBurstParticles(p.pos, '#ffffff', 12, 200, p.z + 20);
        } else if (ev.buff === 'mega-shot') {
          this.spawnBurstParticles(p.pos, '#ff6b35', 18, 265, p.z + 18);
          this.spawnBurstParticles(p.pos, '#ffd166', 16, 235, p.z + 20);
          this.spawnBurstParticles(p.pos, '#fff3c4', 10, 195, p.z + 22);
        } else {
          this.spawnBurstParticles(p.pos, '#34d399', 18, 235, p.z + 18);
          this.spawnBurstParticles(p.pos, '#d1fae5', 14, 195, p.z + 20);
        }
        if (!ev.silent) {
          this.buffPickupEvents.push({
            id: this.nextFxId++,
            playerId: p.id,
            buff: ev.buff,
            pos: { x: p.pos.x, y: p.pos.y },
            z: p.z,
            timer: 0,
            duration: 0.85,
          });
        }
        return;
      }

      // Cat ultimate skills
      case 'skill-ready':
        this.sounds.onSkillReady?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'hairball-start':
        this.sounds.onHairballStart?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'hairball-heave':
        this.sounds.onHairballHeave?.(this.soundAt(ev.player.pos, ev.player), ev.mega);
        return;
      case 'hairball-land': {
        this.hairballSplats.push({
          id: this.nextFxId++,
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z,
          radius: ev.radius * 0.86 * (0.85 + ev.seed * 0.3),
          timer: 0,
          duration: ev.splatDuration,
          seed: ev.seed,
        });
        const furColors = ['#8a847d', '#d8d0c5', '#5e5a55', '#b9b0a5'];
        const tufts = ev.mega ? 18 : 8 + Math.floor(ev.seed * 4);
        for (let i = 0; i < tufts; i++) {
          const ang = this.visualRand() * Math.PI * 2;
          const spd = (ev.mega ? 90 : 45) + this.visualRand() * 50;
          this.particles.push({
            pos: { x: ev.pos.x + Math.cos(ang) * 6, y: ev.pos.y + Math.sin(ang) * 6 },
            z: ev.z + 4 + this.visualRand() * 10,
            vel: { x: Math.cos(ang) * spd, y: Math.sin(ang) * spd },
            radius: 2.2 + this.visualRand() * 2.6,
            color: furColors[i % furColors.length],
            alpha: 0.85,
            timer: 0,
            duration: 0.6 + this.visualRand() * 0.5,
          });
        }
        this.sounds.onHairballLand?.(this.soundAt(ev.pos), ev.mega, ev.hit);
        return;
      }
      case 'scare-pee':
        this.spawnBurstParticles(ev.player.pos, '#bfe9ff', 6, 140, ev.player.z + 34);
        this.sounds.onScarePee?.(this.soundAt(ev.player.pos, ev.player), ev.isCast);
        return;
      case 'pee-squelch':
        this.spawnBurstParticles(ev.player.pos, '#f3d34a', 5, 110, ev.player.z + 3);
        this.spawnBurstParticles(ev.player.pos, '#fff2a6', 3, 80, ev.player.z + 3);
        this.sounds.onPeeSquelch?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'hiss-blast': {
        const p = ev.caster;
        this.hissWaves.push({
          id: this.nextFxId++,
          ownerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          angle: p.facingAngle,
          radius: ev.radius,
          timer: 0,
          duration: ev.waveDuration,
          hit: ev.hit,
        });
        const half = ((ev.coneDeg / 2) * Math.PI) / 180;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        for (let i = 0; i < 10; i++) {
          const a = p.facingAngle + (this.visualRand() - 0.5) * half * 1.6;
          const spd = 160 + this.visualRand() * 180;
          this.particles.push({
            pos: { x: p.pos.x + fx * 24, y: p.pos.y + fy * 24 },
            z: p.z + 24 + this.visualRand() * 6,
            vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
            radius: 1.6 + this.visualRand() * 1.6,
            color: '#e8f6ff',
            alpha: 0.9,
            timer: 0,
            duration: 0.28 + this.visualRand() * 0.2,
          });
        }
        this.sounds.onHiss?.(this.soundAt(p.pos, p), ev.hit);
        return;
      }
      case 'confused':
        this.spawnBurstParticles(ev.victim.pos, '#ffd6a5', 10, 200, ev.victim.z + 20);
        this.sounds.onConfused?.(this.soundAt(ev.victim.pos, ev.victim));
        return;
      case 'rampage-start':
        this.sounds.onRampageStart?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'rampage-roar':
        this.sounds.onRampageRoar?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'rampage-slam': {
        const p = ev.caster;
        this.slamWaves.push({
          id: this.nextFxId++,
          ownerId: p.id,
          pos: { x: ev.center.x, y: ev.center.y },
          z: p.z,
          angle: p.facingAngle,
          radius: ev.radius,
          timer: 0,
          duration: ev.waveDuration,
          hit: ev.hit,
        });
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + this.visualRand() * 0.2;
          const spd = 180 + this.visualRand() * 120;
          this.particles.push({
            pos: { x: ev.center.x + Math.cos(a) * 10, y: ev.center.y + Math.sin(a) * 10 },
            z: p.z + 3,
            vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
            radius: 4 + this.visualRand() * 4,
            color: '#e6dccb',
            alpha: 0.75,
            timer: 0,
            duration: 0.4 + this.visualRand() * 0.25,
          });
        }
        this.spawnBurstParticles(ev.center, '#c8955a', 16, 260, p.z + 14);
        this.spawnBurstParticles(ev.center, '#8a5a2b', 8, 200, p.z + 14);
        this.sounds.onRampageSlam?.(this.soundAt(ev.center, p), ev.hit);
        return;
      }
      case 'laser-start':
        this.sounds.onLaserStart?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'laser-click':
        if (ev.on) {
          this.spawnBurstParticles(ev.dotPos, '#ff2d3d', 8, 140, ev.dotZ + 2);
        }
        this.sounds.onLaserClick?.(this.soundAt(ev.dotPos, ev.caster), ev.on);
        return;
      case 'laser-flick':
        this.sounds.onLaserFlick?.(this.soundAt(ev.dotPos, ev.caster));
        return;
      case 'laser-hooked':
        this.spawnBurstParticles(ev.victim.pos, '#ff4d5e', 8, 120, ev.victim.z + 40);
        this.sounds.onLaserHooked?.(this.soundAt(ev.victim.pos, ev.victim));
        return;
      case 'laser-free':
        this.spawnBurstParticles(ev.victim.pos, '#ffffff', 10, 170, ev.victim.z + 30);
        this.sounds.onLaserFree?.(this.soundAt(ev.victim.pos, ev.victim));
        return;
      case 'laser-drain-sweat':
        if (this.visualRand() >= ev.dt * 5.5) return;
        this.particles.push({
          pos: {
            x: ev.victim.pos.x + (this.visualRand() - 0.5) * 14,
            y: ev.victim.pos.y + (this.visualRand() - 0.5) * 14,
          },
          z: ev.victim.z + 28,
          vel: { x: (this.visualRand() - 0.5) * 55, y: (this.visualRand() - 0.5) * 55 },
          radius: 2.2,
          color: '#bae6fd',
          alpha: 0.75,
          timer: 0,
          duration: 0.3,
        });
        return;
      case 'laser-pounce':
        if (ev.onDot) this.spawnBurstParticles(ev.dotPos, '#ff6b78', 6, 110, ev.dotZ + 2);
        this.sounds.onLaserPounce?.(this.soundAt(ev.victim.pos, ev.victim));
        return;
      case 'laser-crash':
        this.spawnBurstParticles(ev.wallPos, '#fff3b0', 10, 200, ev.victim.z + 26);
        this.spawnBurstParticles(ev.wallPos, '#d9cbb8', 8, 150, ev.victim.z + 10);
        this.sounds.onLaserCrash?.(this.soundAt(ev.victim.pos, ev.victim));
        return;
      case 'bunny-wiggle':
        this.sounds.onBunnyWiggle?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'bunny-wiggle-dust':
        if (this.visualRand() >= ev.dt * 14) return;
        this.particles.push({
          pos: {
            x: ev.player.pos.x - Math.cos(ev.player.facingAngle) * 14 + (this.visualRand() - 0.5) * 12,
            y: ev.player.pos.y - Math.sin(ev.player.facingAngle) * 14 + (this.visualRand() - 0.5) * 12,
          },
          z: ev.player.z + 2,
          vel: { x: (this.visualRand() - 0.5) * 40, y: (this.visualRand() - 0.5) * 40 },
          radius: 3.2,
          color: '#efe5d8',
          alpha: 0.65,
          timer: 0,
          duration: 0.22,
        });
        return;
      case 'bunny-pounce':
        this.sounds.onBunnyPounce?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#f5ebe0', 10, 160, ev.player.z + 6);
        return;
      case 'bunny-grab':
        this.sounds.onBunnyGrab?.(this.soundAt(ev.pos, ev.caster));
        this.spawnBurstParticles(ev.pos, '#fff5e4', 12, 175, ev.z + 18);
        return;
      case 'bunny-kick-hit': {
        this.sounds.onBunnyKickHit?.(this.soundAt(ev.victim.pos, ev.caster), ev.kickIndex);
        const mid = {
          x: (ev.caster.pos.x + ev.victim.pos.x) * 0.5,
          y: (ev.caster.pos.y + ev.victim.pos.y) * 0.5,
        };
        this.spawnBurstParticles(mid, '#fff8ed', 6, 155, ev.caster.z + 18);
        this.spawnBurstParticles(mid, ev.victim.accentColor, 4, 130, ev.caster.z + 20);
        return;
      }
      case 'bunny-launch':
        this.sounds.onBunnyLaunch?.(this.soundAt(ev.victim.pos, ev.caster));
        this.spawnBurstParticles(ev.victim.pos, '#fff7e6', 16, 280, ev.victim.z + 20);
        this.spawnBurstParticles(ev.victim.pos, '#7dd3fc', 10, 230, ev.victim.z + 22);
        return;
      case 'bunny-whiff':
        this.sounds.onBunnyWhiff?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#f5ebe0', 8, 130, ev.player.z + 8);
        return;
      case 'bunny-whiff-kick':
        this.spawnBurstParticles(
          {
            x: ev.player.pos.x + Math.cos(ev.player.facingAngle) * 14,
            y: ev.player.pos.y + Math.sin(ev.player.facingAngle) * 14,
          },
          '#f5ebe0',
          4,
          95,
          ev.player.z + 14
        );
        return;
      case 'zoomies-yowl': {
        const p = ev.caster;
        this.yowlWaves.push({
          id: this.nextFxId++,
          ownerId: p.id,
          pos: { x: p.pos.x, y: p.pos.y },
          z: p.z,
          radius: ev.radius,
          timer: 0,
          duration: ev.duration,
          rally: ev.phase === 'rally',
        });
        if (ev.phase === 'yowl1') {
          this.spawnBurstParticles(p.pos, '#ffd166', 10, 175, p.z + 28);
        } else {
          if (ev.pushedEnemies) {
            for (const opp of ev.pushedEnemies) {
              this.spawnBurstParticles(opp.pos, '#ffd166', 8, 190, opp.z + 20);
            }
          }
          this.spawnBurstParticles(p.pos, '#ff7b00', 22, 300, p.z + 24);
          this.spawnBurstParticles(p.pos, '#fff3b0', 16, 230, p.z + 30);
        }
        this.sounds.onZoomiesYowl?.(this.soundAt(p.pos, p), ev.phase);
        return;
      }
      case 'space-heater-cast':
        this.sounds.onSpaceHeaterCast?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'space-heater-place':
        this.spawnBurstParticles(ev.pos, '#ff5c28', 16, 185, ev.z + 18);
        this.spawnBurstParticles(ev.pos, '#ffd166', 12, 145, ev.z + 22);
        this.sounds.onSpaceHeaterPlace?.(this.soundAt(ev.pos, ev.caster));
        return;
      case 'space-heater-pulse': {
        const p = ev.player;
        if (ev.gainedAny) this.sounds.onSpaceHeaterPulse?.(this.soundAt(p.pos, p));
        for (let i = 0; i < (ev.gainedAny ? 4 : 2); i++) {
          const ang = this.visualRand() * Math.PI * 2;
          const dist = 6 + this.visualRand() * 16;
          this.particles.push({
            pos: { x: p.pos.x + Math.cos(ang) * dist, y: p.pos.y + Math.sin(ang) * dist },
            vel: { x: (this.visualRand() - 0.5) * 18, y: -24 - this.visualRand() * 26 },
            z: p.z + 10 + this.visualRand() * 20,
            color: i % 2 === 0 ? '#ff7a3d' : '#ffd966',
            radius: 2.2 + this.visualRand() * 1.8,
            alpha: 0.9,
            timer: 0,
            duration: 0.45 + this.visualRand() * 0.25,
          });
        }
        return;
      }
      case 'shadow-clones-start':
        this.sounds.onShadowClonesStart?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'shadow-poof': {
        this.shadowPoofs.push({
          id: this.nextFxId++,
          ownerId: ev.ownerId,
          pos: { x: ev.pos.x, y: ev.pos.y },
          z: ev.z,
          timer: 0,
          duration: ev.duration,
          kind: ev.kind,
          radius: ev.radius,
          hit: ev.hit,
        });
        if (ev.kind === 'pop') {
          // Dramatic burst-smoke particle layers: deep obsidian fog + neon amethyst + golden sparks
          this.spawnBurstParticles(ev.pos, '#0f0a1d', 22, 275, ev.z + 18);
          this.spawnBurstParticles(ev.pos, '#7c3aed', 16, 235, ev.z + 22);
          this.spawnBurstParticles(ev.pos, '#c084fc', 10, 210, ev.z + 26);
          this.spawnBurstParticles(ev.pos, '#fde047', ev.hit ? 14 : 10, 255, ev.z + 28);
        } else if (ev.kind === 'fade') {
          this.spawnBurstParticles(ev.pos, '#1a1626', 8, 130, ev.z + 16);
          this.spawnBurstParticles(ev.pos, '#5b21b6', 5, 115, ev.z + 20);
        } else {
          this.spawnBurstParticles(ev.pos, '#1a1626', 12, 190, ev.z + 18);
          this.spawnBurstParticles(ev.pos, '#5b21b6', 7, 175, ev.z + 22);
          this.spawnBurstParticles(ev.pos, '#facc15', 6, 210, ev.z + 26);
        }
        return;
      }
      case 'shadow-clone-pop':
        this.sounds.onShadowClonePop?.(this.soundAt(ev.cloneActor.pos, ev.cloneActor));
        if (ev.hitEnemies && ev.hitEnemies.length > 0) {
          for (const foe of ev.hitEnemies) {
            this.spawnBurstParticles(foe.pos, '#6d28d9', 8, 165, foe.z + 20);
            this.spawnBurstParticles(foe.pos, '#fde047', 5, 190, foe.z + 24);
          }
        }
        return;
      case 'roomba-start':
        this.sounds.onRoombaStart?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#38f2d8', 12, 160, ev.player.z + 6);
        return;
      case 'roomba-bump':
        this.sounds.onRoombaBump?.(this.soundAt(ev.pos, ev.rider), ev.hitCat);
        if (ev.hitCat) {
          this.spawnBurstParticles(ev.pos, '#38f2d8', 9, 220, ev.z + 10);
          this.spawnBurstParticles(ev.pos, '#ffbe0b', 7, 190, ev.z + 12);
        }
        return;
      case 'roomba-end':
        this.sounds.onRoombaEnd?.(this.soundAt(ev.player.pos, ev.player), ev.zapped);
        if (ev.zapped) {
          this.spawnBurstParticles(ev.player.pos, '#38f2d8', 14, 240, ev.player.z + 10);
          this.spawnBurstParticles(ev.player.pos, '#fde047', 10, 220, ev.player.z + 14);
        }
        return;
      case 'roomba-vacuum-tick':
        for (const sp of this.hairballSplats) {
          if (Math.abs(ev.z - sp.z) > 18) continue;
          const d = Math.hypot(ev.pos.x - sp.pos.x, ev.pos.y - sp.pos.y);
          if (d <= sp.radius + ev.radius + 12) sp.timer = sp.duration;
        }
        return;

      // Map-specific environmental cues
      case 'water-ready':
        this.sounds.onWaterReady?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'water-refill':
        this.sounds.onWaterRefill?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'dryer-fluff':
        this.sounds.onDryerFluff?.(this.soundAt(ev.player.pos, ev.player));
        return;
      case 'snow-chill':
        this.sounds.onSnowChill?.(this.soundAt(ev.player.pos, ev.player));
        this.particles.push({
          pos: {
            x: ev.player.pos.x + (this.visualRand() - 0.5) * 26,
            y: ev.player.pos.y + (this.visualRand() - 0.5) * 26,
          },
          z: ev.player.z + 10 + this.visualRand() * 14,
          vel: { x: (this.visualRand() - 0.5) * 24, y: (this.visualRand() - 0.5) * 24 },
          radius: 2.2 + this.visualRand() * 1.6,
          color: this.visualRand() < 0.55 ? '#bae6fd' : '#ffffff',
          alpha: 0.78,
          timer: 0,
          duration: 0.36,
        });
        return;
      case 'snow-warm':
        this.sounds.onSnowWarm?.(this.soundAt(ev.player.pos, ev.player));
        for (let i = 0; i < 3; i++) {
          this.particles.push({
            pos: {
              x: ev.player.pos.x + (this.visualRand() - 0.5) * 20,
              y: ev.player.pos.y + (this.visualRand() - 0.5) * 20,
            },
            z: ev.player.z + 16 + this.visualRand() * 10,
            vel: { x: (this.visualRand() - 0.5) * 16, y: (this.visualRand() - 0.5) * 16 },
            radius: 3.4 + this.visualRand() * 2.0,
            color: '#fff6e5',
            alpha: 0.52,
            timer: 0,
            duration: 0.45,
          });
        }
        return;
      case 'sprinkler-warn':
        this.sounds.onSprinklerWarn?.(this.soundAt(ev.pos));
        return;
      case 'sprinkler-start':
        this.sounds.onSprinklerStart?.(this.soundAt(ev.pos));
        this.spawnBurstParticles(ev.pos, '#6ee7ff', 14, 180, 18);
        return;
      case 'sprinkler-hit':
        this.sounds.onSprinklerHit?.(this.soundAt(ev.pos, ev.attacker), ev.outcome);
        this.spawnBurstParticles(ev.pos, '#ffe66d', 10, ev.fromDart ? 185 : 175, 18);
        this.spawnBurstParticles(ev.pos, '#6ef7ff', 12, ev.fromDart ? 210 : 200, 18);
        return;
      case 'sprinkler-soak':
        this.sounds.onSprinklerSoak?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#38bdf8', 8, 175, ev.player.z + 20);
        return;
      case 'bbq-dry-finish':
        this.sounds.onBbqDryFinish?.(this.soundAt(ev.player.pos, ev.player));
        this.spawnBurstParticles(ev.player.pos, '#ffe699', 8, 145, ev.player.z + 22);
        return;
    }
  }
}
