import { GameEngine } from './engine';
import { CatPose, drawCat, drawCatGhost, drawToySpring } from './render/cat';
import {
  buildBackground,
  buildObstacleSprite,
  ObstacleSprite,
  obstacleOutline,
} from './render/staticArt';
import { ArenaTheme, themeForArena } from './render/themes';
import { computeView, hexToRgb, shade, SKEW, TILT, View } from './render/view';
import {
  BombEntity,
  DartProjectile,
  ExplosionEffect,
  PlayerState,
  SlashEffect,
} from './types';

type Ctx = CanvasRenderingContext2D;

interface PlayerAnim {
  walkPhase: number;
  prevHp: number;
  blinkTimer: number;
  /** Seconds of "just got splashed" dripping left */
  wet: number;
}

/** Water puddle left behind by a popped water balloon */
interface Puddle {
  x: number;
  y: number;
  r: number;
  rot: number;
  life: number;
  max: number;
}

interface Smoke {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  life: number;
  max: number;
}

interface FloatText {
  x: number;
  y: number;
  z: number;
  vx: number;
  text: string;
  color: string;
  life: number;
  max: number;
  /** Comic speech-bubble style ("HISS!") instead of a damage number */
  comic?: boolean;
}

const HIT_WORDS = ['HISS!', 'MRRP?!', 'BONK!', 'MEOW!', 'MROW!', 'PFFT!', 'NYA!'];
const SPLASH_WORDS = ['SPLOOSH!', 'NOT THE WATER!', 'PLAP!', 'SO WET!'];

interface Impact {
  x: number;
  y: number;
  color: string;
  life: number;
  max: number;
}

type MoteKind = 'dust' | 'snow' | 'bubble' | 'sparkle';

interface Mote {
  kind: MoteKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  color: string;
  phase: number;
}

/**
 * Something drawn in the depth-sorted pass: a ground footprint (world units)
 * used to decide what is in front, and a projected bounding box used to skip
 * pairs that can never overlap on screen.
 */
interface Drawable {
  fx0: number;
  fx1: number;
  fy0: number;
  fy1: number;
  sx0: number;
  sx1: number;
  sy0: number;
  sy1: number;
  draw: () => void;
}

const rgba = (hex: string, a: number): string => `rgba(${hexToRgb(hex)},${a})`;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const easeOut = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);

/**
 * 2.5D arena renderer. Reads engine state only; never mutates gameplay.
 */
export class ArenaRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: Ctx;

  private view!: View;
  private theme!: ArenaTheme;
  private cacheKey = '';
  private arenaId = '';
  private background: HTMLCanvasElement | null = null;
  private sprites: ObstacleSprite[] = [];

  private anims: [PlayerAnim, PlayerAnim] = [newAnim(), newAnim()];
  private puddles: Puddle[] = [];
  private smokes: Smoke[] = [];
  private texts: FloatText[] = [];
  private impacts: Impact[] = [];
  private motes: Mote[] = [];
  private seenExplosions = new WeakSet<ExplosionEffect>();

  private time = 0;
  private lastNow = performance.now();
  private lastSimTime = 0;
  private shake = 0;
  private flash = 0;
  private shakeX = 0;
  private shakeY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
  }

  public resizeToContainer(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const targetW = Math.max(320, Math.floor(rect.width * dpr));
    const targetH = Math.max(200, Math.floor(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  public render(engine: GameEngine): void {
    this.resizeToContainer();

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.time += dt;
    const simDt = engine.paused ? 0 : dt;

    this.ensureCaches(engine);
    if (engine.simTime + 1e-6 < this.lastSimTime) this.clearTransient(engine);
    this.lastSimTime = engine.simTime;

    this.detectEvents(engine);
    this.updateTransient(engine, simDt, dt);

    const ctx = this.ctx;
    const v = this.view;
    const shakePx = this.shake * v.s;
    this.shakeX = (Math.random() * 2 - 1) * shakePx;
    this.shakeY = (Math.random() * 2 - 1) * shakePx;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.theme.skyBottom;
    ctx.fillRect(0, 0, v.cw, v.ch);
    if (this.background) ctx.drawImage(this.background, this.shakeX, this.shakeY);

    this.drawFloorLayer(engine);
    this.drawSortedLayer(engine);
    this.drawEffects(engine);
    this.drawXray(engine);
    this.drawLighting(engine);
    this.drawAmbient();
    this.drawOverheads(engine);
    this.drawScreenOverlays(engine);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------------------------------------------------------------------
  // Transforms
  // ---------------------------------------------------------------------------

  /** Projected space: px = x - z * SKEW, py = y * TILT - z */
  private proj(): void {
    const v = this.view;
    this.ctx.setTransform(v.s, 0, 0, v.s, v.ox + this.shakeX, v.oy + this.shakeY);
  }

  /** A horizontal plane at height z, addressed in world x/y coordinates. */
  private plane(z = 0): void {
    const v = this.view;
    this.ctx.setTransform(
      v.s,
      0,
      0,
      v.s * TILT,
      v.ox + this.shakeX - z * SKEW * v.s,
      v.oy + this.shakeY - z * v.s
    );
  }

  // ---------------------------------------------------------------------------
  // Caches & transient state
  // ---------------------------------------------------------------------------

  private ensureCaches(engine: GameEngine): void {
    const arena = engine.arena;
    const key = `${arena.id}|${this.canvas.width}x${this.canvas.height}`;
    if (key === this.cacheKey) return;
    this.cacheKey = key;
    this.theme = themeForArena(arena.id);
    this.view = computeView(this.canvas.width, this.canvas.height, arena);
    this.background = buildBackground(this.theme, arena, this.view);
    this.sprites = arena.obstacles.map((obs) =>
      buildObstacleSprite(this.theme, arena, obs, this.view)
    );
    if (arena.id !== this.arenaId) {
      this.arenaId = arena.id;
      this.initMotes();
      this.clearTransient(engine);
    }
  }

  private clearTransient(engine: GameEngine): void {
    this.puddles = [];
    this.smokes = [];
    this.texts = [];
    this.impacts = [];
    this.shake = 0;
    this.flash = 0;
    for (const p of engine.players) {
      const a = this.anims[p.id];
      a.prevHp = p.hp;
      a.wet = 0;
    }
  }

  private detectEvents(engine: GameEngine): void {
    for (const ex of engine.explosions) {
      if (this.seenExplosions.has(ex)) continue;
      this.seenExplosions.add(ex);
      this.shake = Math.max(this.shake, 7);
      this.flash = Math.max(this.flash, 0.35);
      this.puddles.push({
        x: ex.pos.x,
        y: ex.pos.y,
        r: ex.radius * 0.7,
        rot: Math.random() * Math.PI,
        life: 0,
        max: 10,
      });
      if (this.puddles.length > 24) this.puddles.shift();
      // Anyone caught in the splash gets soaked (and complains about it)
      for (const p of engine.players) {
        if (Math.hypot(p.pos.x - ex.pos.x, p.pos.y - ex.pos.y) <= ex.radius + p.radius) {
          this.anims[p.id].wet = 2.2;
          this.texts.push({
            x: p.pos.x,
            y: p.pos.y,
            z: 78,
            vx: 0,
            text: SPLASH_WORDS[Math.floor(Math.random() * SPLASH_WORDS.length)],
            color: '#7fd4ff',
            life: 0,
            max: 1.2,
            comic: true,
          });
        }
      }
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 20 + Math.random() * 70;
        this.smokes.push({
          x: ex.pos.x + Math.cos(a) * 10,
          y: ex.pos.y + Math.sin(a) * 10,
          z: 8 + Math.random() * 16,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          vz: 25 + Math.random() * 45,
          r: 10 + Math.random() * 12,
          life: 0,
          max: 0.9 + Math.random() * 0.8,
        });
      }
    }

    for (const p of engine.players) {
      const anim = this.anims[p.id];
      const lost = anim.prevHp - p.hp;
      if (lost > 0.01) {
        this.texts.push({
          x: p.pos.x,
          y: p.pos.y,
          z: 58,
          vx: (Math.random() - 0.5) * 40,
          text: `-${Math.round(lost)}`,
          color: lost >= 20 ? '#ffd166' : '#ffffff',
          life: 0,
          max: 0.95,
        });
        this.impacts.push({ x: p.pos.x, y: p.pos.y, color: p.color, life: 0, max: 0.22 });
        if (Math.random() < 0.45 && p.hp > 0) {
          this.texts.push({
            x: p.pos.x + (Math.random() - 0.5) * 20,
            y: p.pos.y,
            z: 70,
            vx: (Math.random() - 0.5) * 30,
            text: HIT_WORDS[Math.floor(Math.random() * HIT_WORDS.length)],
            color: '#ffffff',
            life: 0,
            max: 0.9,
            comic: true,
          });
        }
        this.shake = Math.max(this.shake, 4 + Math.min(6, lost * 0.18));
      }
      anim.prevHp = p.hp;
    }
  }

  private updateTransient(engine: GameEngine, simDt: number, dt: number): void {
    this.shake = this.shake * Math.exp(-dt * 13);
    if (this.shake < 0.05) this.shake = 0;
    this.flash = Math.max(0, this.flash - dt * 3);

    for (const p of engine.players) {
      const a = this.anims[p.id];
      const speed = Math.hypot(p.vel.x, p.vel.y);
      a.walkPhase += simDt * (4 + speed * 0.04);
      a.wet = Math.max(0, a.wet - simDt);

      a.blinkTimer -= dt;
      if (a.blinkTimer < -0.12) a.blinkTimer = 2 + Math.random() * 3.5;
    }

    for (const s of this.puddles) s.life += simDt;
    this.puddles = this.puddles.filter((s) => s.life < s.max);

    for (const s of this.smokes) {
      s.life += simDt;
      s.x += s.vx * simDt;
      s.y += s.vy * simDt;
      s.z += s.vz * simDt;
      const drag = Math.exp(-simDt * 3);
      s.vx *= drag;
      s.vy *= drag;
      s.r += simDt * 16;
    }
    this.smokes = this.smokes.filter((s) => s.life < s.max);

    for (const t of this.texts) {
      t.life += simDt;
      t.z += simDt * 46;
      t.x += t.vx * simDt;
    }
    this.texts = this.texts.filter((t) => t.life < t.max);

    for (const im of this.impacts) im.life += simDt;
    this.impacts = this.impacts.filter((im) => im.life < im.max);

    this.updateMotes(dt);
  }

  // ---------------------------------------------------------------------------
  // Floor layer: decals, shadows, ground indicators
  // ---------------------------------------------------------------------------

  private drawFloorLayer(engine: GameEngine): void {
    const ctx = this.ctx;
    this.plane(0);

    // Water puddles from popped balloons, slowly drying
    for (const s of this.puddles) {
      const fade = clamp01(Math.min(s.life / 0.12, (s.max - s.life) / 3));
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.globalAlpha = fade;
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const rr = s.r * (0.82 + 0.18 * Math.sin(a * 3 + s.rot * 5));
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr * 0.8;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(-s.r * 0.3, -s.r * 0.3, 0, 0, 0, s.r);
      g.addColorStop(0, 'rgba(200, 240, 255, 0.55)');
      g.addColorStop(1, 'rgba(90, 170, 230, 0.32)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(-s.r * 0.35, -s.r * 0.25, s.r * 0.22, s.r * 0.08, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const b of engine.bombs) this.drawBombFloor(b, engine.config.bombBlastRadius);
    for (const p of engine.players) this.drawPlayerFloor(p, engine);

    // Spring shadows (in flight only — spent springs lie on the floor)
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    for (const d of engine.darts) {
      if (d.stuckTimer > 0) continue;
      ctx.beginPath();
      ctx.ellipse(d.pos.x + 4, d.pos.y + 4, 12, 5, d.angle, 0, Math.PI * 2);
      ctx.fill();
    }

    // Splash ripples spreading across the floor
    for (const ex of engine.explosions) {
      const t = ex.timer / ex.duration;
      ctx.save();
      ctx.translate(ex.pos.x, ex.pos.y);
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, ex.radius * 1.15);
      glow.addColorStop(0, `rgba(150, 220, 255, ${0.5 * (1 - t)})`);
      glow.addColorStop(1, 'rgba(150, 220, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, ex.radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
      for (const lag of [0, 0.25]) {
        const k = clamp01(t - lag);
        if (k <= 0) continue;
        ctx.strokeStyle = `rgba(235, 250, 255, ${0.9 * (1 - k)})`;
        ctx.lineWidth = 7 * (1 - k) + 1;
        ctx.beginPath();
        ctx.arc(0, 0, ex.radius * (0.25 + 0.95 * easeOut(k)), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawBombFloor(b: BombEntity, blastRadius: number): void {
    const ctx = this.ctx;
    const drop = this.bombDrop(b);
    const landed = 1 - clamp01(drop / 140);
    const pulse = Math.sin(b.pulsePhase);
    ctx.save();
    ctx.translate(b.pos.x, b.pos.y);

    const glowR = b.radius * 2.6;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
    glow.addColorStop(0, `rgba(80, 190, 255, ${(0.26 + pulse * 0.08) * landed})`);
    glow.addColorStop(1, 'rgba(80, 190, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Splash radius warning
    ctx.strokeStyle = `rgba(60, 160, 240, ${0.4 * landed})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -this.time * 16;
    ctx.beginPath();
    ctx.arc(0, 0, blastRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const shadowR = b.radius * (0.55 + 0.45 * landed);
    ctx.fillStyle = `rgba(0,0,0,${0.18 + 0.2 * landed})`;
    ctx.beginPath();
    ctx.arc(3, 4, shadowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPlayerFloor(p: PlayerState, engine: GameEngine): void {
    const ctx = this.ctx;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const ratio = clamp01(speed / Math.max(1, engine.config.maxSpeed));
    const ringR = p.radius + 6;
    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);

    // Soft contact shadow (offset away from the key light)
    const sh = ctx.createRadialGradient(4, 5, 2, 4, 5, p.radius);
    sh.addColorStop(0, 'rgba(0,0,0,0.42)');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(4, 5, p.radius, 0, Math.PI * 2);
    ctx.fill();

    if (p.hp > 0) {
      // Team ring
      ctx.fillStyle = rgba(p.color, 0.12);
      ctx.strokeStyle = rgba(p.color, 0.75);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Speed / momentum arc (oriented along actual velocity vector)
      if (ratio > 0.02) {
        const velAngle = Math.atan2(p.vel.y, p.vel.x);
        ctx.strokeStyle = p.accentColor;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, ringR, velAngle - Math.PI * ratio, velAngle + Math.PI * ratio);
        ctx.stroke();
        ctx.lineCap = 'butt';
      }

      // Melee reach preview
      const half = ((engine.config.meleeAngle * Math.PI) / 180) * 0.5;
      ctx.strokeStyle = rgba(p.color, 0.28);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, engine.config.meleeRange, p.facingAngle - half, p.facingAngle + half);
      ctx.stroke();
      ctx.setLineDash([]);

      // Facing chevron on the ground
      ctx.rotate(p.facingAngle);

      // Subtle CCW / CW turn-rate arc indicator when rotating via gesture steering
      if (Math.abs(p.currentTurnRate) > 0.18) {
        const turnRatio = Math.min(1, Math.abs(p.currentTurnRate) / 7.5);
        const dir = Math.sign(p.currentTurnRate);
        const arcSpan = (0.22 + 0.58 * turnRatio) * dir;
        const arcR = ringR + 7;
        ctx.save();
        ctx.strokeStyle = p.accentColor;
        ctx.globalAlpha = 0.45 + 0.45 * turnRatio;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(
          0,
          0,
          arcR,
          dir > 0 ? 0.18 : -0.18,
          (dir > 0 ? 0.18 : -0.18) + arcSpan,
          dir < 0
        );
        ctx.stroke();
        const tipAng = (dir > 0 ? 0.18 : -0.18) + arcSpan;
        ctx.fillStyle = p.accentColor;
        ctx.beginPath();
        ctx.arc(Math.cos(tipAng) * arcR, Math.sin(tipAng) * arcR, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = p.accentColor;
      ctx.strokeStyle = '#1b1d2a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ringR + 16, 0);
      ctx.lineTo(ringR + 4, -9);
      ctx.lineTo(ringR + 8, 0);
      ctx.lineTo(ringR + 4, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Depth-sorted solid layer: furniture, cats, water balloons, springs
  // ---------------------------------------------------------------------------

  private drawSortedLayer(engine: GameEngine): void {
    this.proj();
    const items: Drawable[] = [];
    const add = (
      fx: number,
      fy: number,
      hw: number,
      hh: number,
      screen: [number, number, number, number],
      draw: () => void
    ) =>
      items.push({
        fx0: fx - hw,
        fx1: fx + hw,
        fy0: fy - hh,
        fy1: fy + hh,
        sx0: screen[0],
        sx1: screen[1],
        sy0: screen[2],
        sy1: screen[3],
        draw,
      });

    for (const sp of this.sprites) {
      const o = sp.obs;
      items.push({
        fx0: o.x,
        fx1: o.x + o.w,
        fy0: o.y,
        fy1: o.y + o.h,
        sx0: o.x - sp.height * SKEW,
        sx1: o.x + o.w,
        sy0: o.y * TILT - sp.height,
        sy1: (o.y + o.h) * TILT,
        draw: () => this.drawObstacle(sp),
      });
    }
    const figureBox = (x: number, y: number): [number, number, number, number] => [
      x - 44,
      x + 44,
      y * TILT - 62,
      y * TILT + 14,
    ];
    for (const p of engine.players) {
      const r = p.radius * 0.7;
      add(p.pos.x, p.pos.y, r, r, figureBox(p.pos.x, p.pos.y), () => this.drawPlayer(p, engine));
    }
    for (const b of engine.bombs) {
      const lift = this.bombDrop(b) + 40;
      add(
        b.pos.x,
        b.pos.y,
        b.radius * 0.7,
        b.radius * 0.7,
        [b.pos.x - 26 - lift * SKEW, b.pos.x + 26, b.pos.y * TILT - lift - 6, b.pos.y * TILT + 6],
        () => this.drawBomb(b)
      );
    }
    for (const d of engine.darts) {
      add(
        d.pos.x,
        d.pos.y,
        0.5,
        0.5,
        [d.pos.x - 70, d.pos.x + 70, d.pos.y * TILT - 45, d.pos.y * TILT + 5],
        () => this.drawDart(d, engine)
      );
    }

    for (const it of depthOrder(items)) it.draw();
  }

  private drawObstacle(sp: ObstacleSprite): void {
    const ctx = this.ctx;
    const s = this.view.s;
    ctx.drawImage(sp.canvas, sp.px, sp.py, sp.canvas.width / s, sp.canvas.height / s);
    if (sp.obs.kind === 'pillar') this.drawPillarTopper(sp);
  }

  private pillarTop(sp: ObstacleSprite): { x: number; y: number } {
    const o = sp.obs;
    return { x: o.x + o.w / 2 - sp.height * SKEW, y: (o.y + o.h / 2) * TILT - sp.height };
  }

  private flicker(seed: number): number {
    const t = this.time;
    return 1 + Math.sin(t * 13 + seed) * 0.07 + Math.sin(t * 29 + seed * 2.3) * 0.05;
  }

  /** Little props sitting on top of each pillar (cat tree perch, lamp, snowman...). */
  private drawPillarTopper(sp: ObstacleSprite): void {
    const { x, y } = this.pillarTop(sp);
    const seed = sp.obs.x * 0.13 + sp.obs.y * 0.07;
    const size = Math.min(sp.obs.w, sp.obs.h);
    switch (this.theme.pillarStyle) {
      case 'cattree':
        this.drawCatTreePerch(x, y, size, seed);
        break;
      case 'fridge':
        this.drawFruitBowl(x, y);
        break;
      case 'nightstand':
        this.drawBedsideLamp(x, y, this.flicker(seed) * 0.5 + 0.5);
        break;
      case 'snowman':
        this.drawSnowman(x, y, size, seed);
        break;
      case 'washer':
        this.drawDetergentAndTowels(x, y);
        break;
      default:
        this.drawPostLantern(x, y, this.flicker(seed));
    }
  }

  /** Round plush cat bed on a cat tree, with a pom-pom toy swinging from it. */
  private drawCatTreePerch(x: number, y: number, size: number, seed: number): void {
    const ctx = this.ctx;
    const r = Math.min(26, size * 0.42);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 2, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    // Short post up to the perch
    ctx.fillStyle = '#d9b98d';
    ctx.fillRect(x - 4, y - 14, 8, 14);
    ctx.fillStyle = 'rgba(110, 75, 40, 0.3)';
    for (let k = y - 13; k < y; k += 2.2) ctx.fillRect(x - 4, k, 8, 0.7);
    // Plush donut bed: puffy pink rim around a cream cushion
    const by = y - 16;
    ctx.strokeStyle = 'rgba(58, 42, 51, 0.55)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#d9779f';
    ctx.beginPath();
    ctx.ellipse(x, by + 3, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const rim = ctx.createLinearGradient(0, by - r * 0.45, 0, by + r * 0.45);
    rim.addColorStop(0, '#ffd1e3');
    rim.addColorStop(1, '#ff8fbd');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.ellipse(x, by, r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const cushion = ctx.createRadialGradient(x - r * 0.2, by - r * 0.1, 0, x, by, r * 0.7);
    cushion.addColorStop(0, '#fffaf3');
    cushion.addColorStop(1, '#f1dcc8');
    ctx.fillStyle = cushion;
    ctx.beginPath();
    ctx.ellipse(x, by + 0.5, r * 0.68, r * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.45, by - r * 0.3, r * 0.3, r * 0.07, -0.15, 0, Math.PI * 2);
    ctx.fill();
    // Dangling pom-pom on an elastic string
    const swing = Math.sin(this.time * 2.1 + seed) * 0.45;
    const ax = x + r * 0.8;
    const ay = by + 1;
    const len = 16 + Math.sin(this.time * 3.3 + seed) * 1.5;
    const px = ax + Math.sin(swing) * len;
    const py = ay + Math.cos(swing) * len;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(px, py);
    ctx.stroke();
    const pom = ctx.createRadialGradient(px - 1.2, py - 1.2, 0, px, py, 4);
    pom.addColorStop(0, '#fff3a6');
    pom.addColorStop(1, '#ff6fa3');
    ctx.fillStyle = pom;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const rr = k % 2 ? 3.4 : 4.3;
      if (k === 0) ctx.moveTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr);
      else ctx.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawFruitBowl(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 1, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    const fruits: [number, number, number, string][] = [
      [-6, -7, 4.5, '#ff5a5f'],
      [4, -8, 4.2, '#ffb347'],
      [-1, -11, 4, '#8be06a'],
      [7, -4, 3.6, '#c084fc'],
    ];
    for (const [dx, dy, r, col] of fruits) {
      const g = this.ctx.createRadialGradient(x + dx - 1.2, y + dy - 1.2, 0, x + dx, y + dy, r);
      g.addColorStop(0, shade(col, 0.4));
      g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Banana
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y - 14, 8, 0.35, Math.PI - 0.35);
    ctx.stroke();
    ctx.lineCap = 'butt';
    // Bowl
    const bowl = ctx.createLinearGradient(0, y - 6, 0, y + 2);
    bowl.addColorStop(0, '#9fe0ff');
    bowl.addColorStop(1, '#3fa6d9');
    ctx.fillStyle = bowl;
    ctx.beginPath();
    ctx.moveTo(x - 14, y - 6);
    ctx.quadraticCurveTo(x, y + 6, x + 14, y - 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(x - 12, y - 6.5, 24, 1.2);
  }

  private drawBedsideLamp(x: number, y: number, f: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 1, 9, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Ceramic base
    const base = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
    base.addColorStop(0, '#fff6fb');
    base.addColorStop(1, '#d9a8c7');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.ellipse(x, y - 6, 6, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x - 0.8, y - 18, 1.6, 7);
    // Glowing shade
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(x, y - 22, 0, x, y - 22, 26 * f);
    halo.addColorStop(0, `rgba(${th.glowRgb},0.5)`);
    halo.addColorStop(1, `rgba(${th.glowRgb},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y - 22, 26 * f, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const shadeGrad = ctx.createLinearGradient(0, y - 30, 0, y - 17);
    shadeGrad.addColorStop(0, '#fff3cf');
    shadeGrad.addColorStop(1, th.glowColor);
    ctx.fillStyle = shadeGrad;
    ctx.strokeStyle = 'rgba(120, 80, 40, 0.6)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 30);
    ctx.lineTo(x + 6, y - 30);
    ctx.lineTo(x + 10, y - 17);
    ctx.lineTo(x - 10, y - 17);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawSnowman(x: number, y: number, size: number, seed: number): void {
    const ctx = this.ctx;
    const k = Math.min(1.2, size / 60);
    const ball = (cx: number, cy: number, r: number) => {
      const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 0, cx, cy, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#c3d6e8');
      ctx.fillStyle = g;
      ctx.strokeStyle = 'rgba(80, 110, 150, 0.5)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    ctx.fillStyle = 'rgba(60, 90, 130, 0.2)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 1, 14 * k, 5 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ball(x, y - 9 * k, 11 * k);
    ball(x, y - 24 * k, 8 * k);
    // Stick arms, one waving
    const wave = Math.sin(this.time * 3 + seed) * 0.25;
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 7 * k, y - 24 * k);
    ctx.lineTo(x - 17 * k, y - 30 * k);
    ctx.moveTo(x + 7 * k, y - 24 * k);
    ctx.lineTo(x + 16 * k, y - (31 + wave * 10) * k);
    ctx.stroke();
    ball(x, y - 36 * k, 6.5 * k);
    // Face: coal eyes, carrot nose, smile
    ctx.fillStyle = '#20232a';
    for (const ex of [-2.3, 2.3]) {
      ctx.beginPath();
      ctx.arc(x + ex * k, y - 37.5 * k, 0.9 * k, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ff8a2a';
    ctx.beginPath();
    ctx.moveTo(x, y - 36 * k);
    ctx.lineTo(x + 6 * k, y - 35 * k);
    ctx.lineTo(x, y - 34.5 * k);
    ctx.closePath();
    ctx.fill();
    // Scarf and a cat-ear hat (of course)
    ctx.fillStyle = '#e74c5b';
    ctx.fillRect(x - 6 * k, y - 31.5 * k, 12 * k, 2.6 * k);
    ctx.fillRect(x + 2 * k, y - 31 * k, 2.6 * k, 8 * k);
    ctx.fillStyle = '#4a7bd0';
    ctx.beginPath();
    ctx.ellipse(x, y - 41.5 * k, 6.5 * k, 2.8 * k, 0, Math.PI, 0);
    ctx.fill();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + side * 2 * k, y - 43.5 * k);
      ctx.lineTo(x + side * 5 * k, y - 48 * k);
      ctx.lineTo(x + side * 6.4 * k, y - 42 * k);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#20232a';
    for (const by of [-14, -9, -4]) {
      ctx.beginPath();
      ctx.arc(x, y + by * k, 0.9 * k, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawDetergentAndTowels(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 1, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Folded towel stack
    const towels = ['#ffb3c7', '#9ee3ff', '#ffe08a'];
    towels.forEach((col, i) => {
      const ty = y - 3 - i * 4;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(x - 14, ty - 3.5, 15, 4, 1.6);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(x - 13, ty - 3, 13, 0.8);
    });
    // Detergent jug
    const jug = ctx.createLinearGradient(x + 3, 0, x + 13, 0);
    jug.addColorStop(0, '#9ef0c0');
    jug.addColorStop(1, '#2fae74');
    ctx.fillStyle = jug;
    ctx.beginPath();
    ctx.roundRect(x + 3, y - 17, 10, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 5, y - 20, 4, 3);
    ctx.beginPath();
    ctx.roundRect(x + 4.5, y - 12, 7, 5, 1);
    ctx.fill();
    ctx.fillStyle = '#2fae74';
    ctx.beginPath();
    ctx.arc(x + 8, y - 9.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Small iron ship's lantern sitting on a mooring post. */
  private drawPostLantern(x: number, y: number, f: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = '#1e1a18';
    ctx.lineWidth = 1.2;
    ctx.fillStyle = '#2e2a28';
    ctx.fillRect(x - 6, y - 3, 12, 3);
    ctx.strokeRect(x - 6, y - 3, 12, 3);
    const glass = ctx.createLinearGradient(0, y - 15, 0, y - 3);
    glass.addColorStop(0, 'rgba(255, 230, 160, 0.95)');
    glass.addColorStop(1, 'rgba(255, 170, 80, 0.95)');
    ctx.fillStyle = glass;
    ctx.fillRect(x - 5, y - 15, 10, 12);
    ctx.strokeRect(x - 5, y - 15, 10, 12);
    ctx.beginPath();
    ctx.moveTo(x, y - 15);
    ctx.lineTo(x, y - 3);
    ctx.stroke();
    this.drawFlame(x, y - 4, f * 0.55);
    ctx.fillStyle = '#2e2a28';
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 15);
    ctx.lineTo(x, y - 21);
    ctx.lineTo(x + 7, y - 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 23, 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawFlame(x: number, baseY: number, f: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const h = 15 * f;
    const w = 5.5 * (2 - f);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, baseY - h * 0.35, 0, x, baseY - h * 0.35, h);
    g.addColorStop(0, 'rgba(255,255,235,1)');
    g.addColorStop(0.4, rgbaFromHex(th.glowColor, 0.9));
    g.addColorStop(1, `rgba(${th.glowRgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, baseY - h);
    ctx.bezierCurveTo(x + w, baseY - h * 0.45, x + w, baseY, x, baseY);
    ctx.bezierCurveTo(x - w, baseY, x - w, baseY - h * 0.45, x, baseY - h);
    ctx.fill();
    ctx.restore();
  }

  private bombDrop(b: BombEntity): number {
    if (b.spawnAnimTimer <= 0) return 0;
    const t = b.spawnAnimTimer / 0.25;
    return t * t * 140;
  }

  /** A wobbly, glossy water balloon tied off with a little knot. */
  private drawBomb(b: BombEntity): void {
    const ctx = this.ctx;
    const drop = this.bombDrop(b);
    const wob = Math.sin(b.pulsePhase * 1.4);
    const r = b.radius * 0.9;
    const cx = b.pos.x - (r + drop) * SKEW;
    const cy = b.pos.y * TILT - r - drop + 2;
    // Squash on landing, gentle jelly wobble at rest
    const landSquash = drop > 0 ? 0.92 : 1;
    const sx = (1 + wob * 0.05) / landSquash;
    const sy = (1 - wob * 0.05) * landSquash;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.08);
    ctx.bezierCurveTo(r * 0.95, -r * 1.05, r * 1.08, r * 0.35, 0, r * 0.98);
    ctx.bezierCurveTo(-r * 1.08, r * 0.35, -r * 0.95, -r * 1.05, 0, -r * 1.08);
    ctx.closePath();
    ctx.fillStyle = 'rgba(25, 70, 140, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(25, 70, 140, 0.85)';
    ctx.stroke();
    const body = ctx.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.05, 0, 0, r * 1.15);
    body.addColorStop(0, '#d9f4ff');
    body.addColorStop(0.35, '#5cc3ff');
    body.addColorStop(1, '#1d6fd1');
    ctx.fillStyle = body;
    ctx.fill();
    // Water sloshing inside
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(20, 90, 190, 0.35)';
    ctx.beginPath();
    ctx.moveTo(-r * 1.2, r * 0.15 + wob * 2);
    ctx.quadraticCurveTo(0, r * 0.05 - wob * 3, r * 1.2, r * 0.15 + wob * 2);
    ctx.lineTo(r * 1.2, r * 1.2);
    ctx.lineTo(-r * 1.2, r * 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Glossy highlights
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.38, -r * 0.48, r * 0.24, r * 0.14, -0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(r * 0.35, r * 0.3, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Knot and a curly tail
    const ky = cy - r * 1.08 * sy;
    ctx.fillStyle = '#2a7fd6';
    ctx.beginPath();
    ctx.moveTo(cx - 3, ky - 3.5);
    ctx.lineTo(cx + 3, ky - 3.5);
    ctx.lineTo(cx, ky + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#2a7fd6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, ky - 3.5);
    ctx.bezierCurveTo(cx + 4, ky - 6, cx - 3, ky - 8, cx + 2, ky - 10);
    ctx.stroke();
  }

  /** Flying (or spent, flopped-on-the-floor) plastic toy spring. */
  private drawDart(d: DartProjectile, engine: GameEngine): void {
    const ctx = this.ctx;
    const spent = d.stuckTimer > 0;
    const z = spent ? 3 : 18;
    const ca = Math.cos(d.angle);
    const sa = Math.sin(d.angle);
    const screenAng = Math.atan2(sa * TILT, ca);
    const fore = Math.max(0.55, Math.hypot(ca, sa * TILT));
    const alpha = spent ? clamp01(d.stuckTimer / 0.3) : 1;
    // Boing: squash & stretch right after a ricochet, gentle wobble in flight
    const boing = Math.sin(d.sinceBounce * 40) * Math.exp(-d.sinceBounce * 7) * 0.5;
    const flight = spent
      ? Math.sin(this.time * 30) * 0.2 * clamp01(d.stuckTimer / 0.55)
      : Math.sin(this.time * 22 + d.id) * 0.1;
    const length = 22 * (1 + boing + flight);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(d.pos.x - z * SKEW, d.pos.y * TILT - z);
    ctx.rotate(screenAng);
    ctx.scale(fore, 1);

    if (!spent) {
      // Swooshy motion streaks behind it
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const trail = ctx.createLinearGradient(-54, 0, -10, 0);
      trail.addColorStop(0, rgba(d.color, 0));
      trail.addColorStop(1, rgba(d.color, 0.55));
      ctx.strokeStyle = trail;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (const oy of [-5, 0, 5]) {
        ctx.beginPath();
        ctx.moveTo(-54 + Math.abs(oy) * 3, oy);
        ctx.lineTo(-12, oy * 0.7);
        ctx.stroke();
      }
      ctx.restore();
    }
    const accent = engine.players[d.ownerId].accentColor;
    drawToySpring(ctx, d.color, accent, length, 6.5, this.time * 3);
    ctx.restore();
  }

  private drawPlayer(p: PlayerState, engine: GameEngine): void {
    const anim = this.anims[p.id];
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const slash = engine.slashes.find((s) => s.ownerId === p.id);
    const cfg = engine.config;
    // A spring toss is "fresh" during the first 0.22s of its cooldown
    const sinceThrow = cfg.dartCooldown - p.dartCooldownTimer;
    const toss = p.dartCooldownTimer > 0 && sinceThrow < 0.22 ? sinceThrow / 0.22 : null;
    const loaf = speed < cfg.maxSpeed * 0.35 ? clamp01((p.currentBrakeFreq - 1) / 4) : 0;
    const pose: CatPose = {
      x: p.pos.x,
      y: p.pos.y * TILT,
      z: 0,
      facing: p.facingAngle,
      breed: p.breed,
      color: p.color,
      accent: p.accentColor,
      walkPhase: anim.walkPhase,
      speedRatio: clamp01(speed / Math.max(1, cfg.maxSpeed)),
      hurt: p.hurtFlashTimer > 0 ? clamp01(p.hurtFlashTimer / 0.16) : 0,
      ko: p.hp <= 0,
      swipe: slash ? slash.timer / slash.duration : null,
      toss,
      loaf,
      wet: clamp01(anim.wet / 1.2),
      time: this.time + p.id * 1.7,
      blink: anim.blinkTimer < 0,
    };
    drawCat(this.ctx, pose);
  }

  // ---------------------------------------------------------------------------
  // Effects: slashes, fireballs, particles, smoke, impacts
  // ---------------------------------------------------------------------------

  private drawEffects(engine: GameEngine): void {
    const ctx = this.ctx;

    for (const s of engine.slashes) this.drawSlash(s);

    this.proj();
    // Water balloon splash: a translucent dome plus a crown of droplets
    for (const ex of engine.explosions) {
      const t = ex.timer / ex.duration;
      const fade = 1 - t;
      const baseX = ex.pos.x;
      const baseY = ex.pos.y * TILT;
      const r = ex.radius * (0.3 + 0.55 * Math.sqrt(t));
      ctx.save();
      const dome = ctx.createRadialGradient(baseX - r * 0.2, baseY - r * 0.5, 0, baseX, baseY - r * 0.2, r);
      dome.addColorStop(0, `rgba(255, 255, 255, ${0.75 * fade})`);
      dome.addColorStop(0.5, `rgba(140, 215, 255, ${0.55 * fade})`);
      dome.addColorStop(1, 'rgba(60, 150, 235, 0)');
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.ellipse(baseX, baseY - r * 0.25, r, r * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      // Crown spikes shooting up and out
      const spikes = 11;
      for (let i = 0; i < spikes; i++) {
        const a = (i / spikes) * Math.PI * 2 + ex.pos.x * 0.01;
        const reach = r * (0.75 + 0.35 * Math.sin(i * 7.3));
        const tipX = baseX + Math.cos(a) * reach;
        const tipY = baseY + Math.sin(a) * reach * TILT - (18 + 26 * Math.sin(t * Math.PI)) * (0.6 + 0.4 * Math.cos(i * 3.1));
        const footX = baseX + Math.cos(a) * reach * 0.55;
        const footY = baseY + Math.sin(a) * reach * 0.55 * TILT;
        ctx.strokeStyle = `rgba(190, 235, 255, ${0.85 * fade})`;
        ctx.lineWidth = 3.2 * fade + 0.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(footX, footY);
        ctx.quadraticCurveTo((footX + tipX) / 2, tipY, tipX, tipY + 6);
        ctx.stroke();
        ctx.fillStyle = `rgba(230, 248, 255, ${fade})`;
        ctx.beginPath();
        ctx.arc(tipX, tipY + 6, 2.4 * fade + 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Engine particles (sparks, dust, footstep puffs)
    for (const pt of engine.particles) {
      const progress = pt.timer / pt.duration;
      const life = 1 - progress;
      const burst = pt.alpha >= 0.85;
      const z = burst ? 4 + 20 * life * life : 3 + progress * 6;
      const r = pt.radius * (0.5 + 0.5 * life);
      const x = pt.pos.x - z * SKEW;
      const y = pt.pos.y * TILT - z;
      ctx.globalAlpha = pt.alpha * life;
      if (burst) {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      } else {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
        g.addColorStop(0, pt.color);
        g.addColorStop(1, rgbaFromHex(pt.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Mist puffs from splashes
    const smoke = this.theme.mistRgb;
    for (const s of this.smokes) {
      const t = s.life / s.max;
      const a = 0.45 * (1 - t) * Math.min(1, s.life * 8);
      const x = s.x - s.z * SKEW;
      const y = s.y * TILT - s.z;
      const g = ctx.createRadialGradient(x - s.r * 0.3, y - s.r * 0.3, 0, x, y, s.r);
      g.addColorStop(0, `rgba(${smoke},${a})`);
      g.addColorStop(1, `rgba(${smoke},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hit impact starbursts
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const im of this.impacts) {
      const t = im.life / im.max;
      const x = im.x;
      const y = im.y * TILT - 26;
      ctx.strokeStyle = `rgba(255,255,255,${1 - t})`;
      ctx.lineWidth = 3 * (1 - t) + 0.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        const r0 = 6 + t * 18;
        const r1 = r0 + 10 * (1 - t) + 4;
        ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.8);
        ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1 * 0.8);
      }
      ctx.stroke();
      ctx.fillStyle = rgba(im.color, 0.6 * (1 - t));
      ctx.beginPath();
      ctx.arc(x, y, 16 * (1 - t) + 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Three glowing claw scratches raking across the swipe arc. */
  private drawSlash(s: SlashEffect): void {
    const ctx = this.ctx;
    this.plane(16);
    const progress = s.timer / s.duration;
    const fade = 1 - progress;
    const sweep = easeOut(progress * 1.6);
    const start = s.angle - s.arcRad * 0.5;
    const head = start + s.arcRad * sweep;
    const tail = Math.max(start, head - s.arcRad * 0.75);
    const R = s.range;

    ctx.save();
    ctx.translate(s.pos.x, s.pos.y);
    ctx.lineCap = 'round';
    for (const [k, off] of [
      [0, -12],
      [1, 0],
      [2, 12],
    ] as const) {
      const r = R - 10 + off * 0.9;
      const a0 = tail + k * 0.04;
      const a1 = head - (k === 1 ? 0 : 0.06);
      if (a1 <= a0) continue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba(s.color, 0.55 * fade);
      ctx.lineWidth = 9 * fade + 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(255,255,255,${0.95 * fade})`;
      ctx.lineWidth = 3.2 * fade + 0.8;
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // X-ray silhouettes for cats hidden behind tall furniture
  // ---------------------------------------------------------------------------

  private drawXray(engine: GameEngine): void {
    const ctx = this.ctx;
    this.proj();
    for (const p of engine.players) {
      const px = p.pos.x;
      const py = p.pos.y * TILT;
      const r = p.radius * 0.7;
      const me: Drawable = {
        fx0: p.pos.x - r,
        fx1: p.pos.x + r,
        fy0: p.pos.y - r,
        fy1: p.pos.y + r,
        sx0: px - 15,
        sx1: px + 15,
        sy0: py - 52,
        sy1: py,
        draw: () => {},
      };
      const occluders = this.sprites.filter((sp) => {
        const o = sp.obs;
        const sx0 = o.x - sp.height * SKEW;
        const sy0 = o.y * TILT - sp.height;
        const sy1 = (o.y + o.h) * TILT;
        if (me.sx1 <= sx0 || o.x + o.w <= me.sx0 || me.sy1 <= sy0 || sy1 <= me.sy0) return false;
        return isBehind(me, {
          fx0: o.x,
          fx1: o.x + o.w,
          fy0: o.y,
          fy1: o.y + o.h,
          sx0,
          sx1: o.x + o.w,
          sy0,
          sy1,
          draw: () => {},
        });
      });
      if (occluders.length === 0) continue;
      ctx.save();
      ctx.beginPath();
      for (const sp of occluders) {
        const pts = obstacleOutline(sp);
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.closePath();
      }
      ctx.clip();
      drawCatGhost(ctx, px, py, p.breed, p.color, 0.42);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Lighting & atmosphere
  // ---------------------------------------------------------------------------

  private drawLighting(engine: GameEngine): void {
    const ctx = this.ctx;
    const th = this.theme;
    const v = this.view;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Light pools around lamps & lanterns
    for (const sp of this.sprites) {
      if (sp.obs.kind !== 'pillar' || !th.pillarGlow) continue;
      const f = this.flicker(sp.obs.x * 0.13 + sp.obs.y * 0.07);
      const o = sp.obs;
      this.plane(0);
      const fx = o.x + o.w / 2;
      const fy = o.y + o.h / 2;
      const pool = ctx.createRadialGradient(fx, fy, 0, fx, fy, 150 * f);
      pool.addColorStop(0, `rgba(${th.glowRgb},${(th.night ? 0.12 : 0.05) * f})`);
      pool.addColorStop(1, `rgba(${th.glowRgb},0)`);
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.arc(fx, fy, 150 * f, 0, Math.PI * 2);
      ctx.fill();

      this.proj();
      const { x, y: topY } = this.pillarTop(sp);
      const y = topY - (th.pillarStyle === 'nightstand' ? 14 : 0);
      const halo = ctx.createRadialGradient(x, y - 10, 0, x, y - 10, 60 * f);
      halo.addColorStop(0, `rgba(${th.glowRgb},${(th.night ? 0.14 : 0.12) * f})`);
      halo.addColorStop(1, `rgba(${th.glowRgb},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y - 10, 60 * f, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cats carry a faint team-colored aura so they read well on any floor (stronger at night)
    this.proj();
    for (const p of engine.players) {
      if (p.hp <= 0) continue;
      const x = p.pos.x;
      const y = p.pos.y * TILT - 24;
      const aura = ctx.createRadialGradient(x, y, 0, x, y, 52);
      aura.addColorStop(0, rgba(p.color, th.night ? 0.2 : 0.08));
      aura.addColorStop(1, rgba(p.color, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y, 52, 0, Math.PI * 2);
      ctx.fill();
    }

    // Key light washing in from the upper-left (screen space)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const diag = Math.hypot(v.cw, v.ch);
    const sun = ctx.createRadialGradient(0, 0, 0, 0, 0, diag * 0.75);
    sun.addColorStop(0, `rgba(${th.sunRgb},${th.sunStrength})`);
    sun.addColorStop(1, `rgba(${th.sunRgb},0)`);
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, v.cw, v.ch);

    // Living room: warm sunbeams slanting in through the windows
    if (th.lightShafts) {
      this.proj();
      for (let i = 0; i < 4; i++) {
        const x0 = 120 + i * 300;
        const shimmer = 0.045 + Math.sin(this.time * 0.7 + i * 1.9) * 0.015;
        const g = ctx.createLinearGradient(x0, -80, x0 + 220, 560);
        g.addColorStop(0, `rgba(255, 220, 150, ${shimmer * 1.6})`);
        g.addColorStop(1, 'rgba(255, 220, 150, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x0, -80);
        ctx.lineTo(x0 + 70, -80);
        ctx.lineTo(x0 + 330, 560);
        ctx.lineTo(x0 + 190, 560);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private initMotes(): void {
    const th = this.theme;
    const v = this.view;
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const make = (kind: MoteKind, colors: string[]): Mote => ({
      kind,
      x: rand(v.px0, v.px1),
      y: rand(v.py0, v.py1),
      vx: rand(-4, 4),
      vy: rand(-6, -2),
      rot: rand(0, Math.PI * 2),
      vrot: rand(-3, 3),
      size: rand(0.8, 2),
      color: colors[Math.floor(Math.random() * colors.length)],
      phase: rand(0, 100),
    });
    this.motes = [];
    if (th.ambient === 'snow') {
      for (let i = 0; i < 90; i++) {
        const m = make('snow', th.ambientColors);
        m.vx = rand(-10, 4);
        m.vy = rand(18, 42);
        m.size = rand(1, 2.8);
        this.motes.push(m);
      }
    } else if (th.ambient === 'bubbles') {
      for (let i = 0; i < 26; i++) {
        const m = make('bubble', th.ambientColors);
        m.vx = rand(-6, 6);
        m.vy = rand(-22, -8);
        m.size = rand(3, 8);
        this.motes.push(m);
      }
    } else if (th.ambient === 'sparkles') {
      for (let i = 0; i < 36; i++) {
        const m = make('sparkle', th.ambientColors);
        m.vx = rand(-8, 8);
        m.vy = rand(-8, 8);
        m.size = rand(1.2, 2.4);
        this.motes.push(m);
      }
    } else {
      for (let i = 0; i < 46; i++) this.motes.push(make('dust', th.ambientColors));
    }
  }

  private updateMotes(dt: number): void {
    const v = this.view;
    const pad = 20;
    for (const m of this.motes) {
      const sway = Math.sin(this.time * 1.3 + m.phase) * (m.kind === 'dust' ? 3 : 8);
      if (m.kind === 'sparkle') {
        m.vx += (Math.random() - 0.5) * 60 * dt;
        m.vy += (Math.random() - 0.5) * 60 * dt;
        m.vx = Math.max(-16, Math.min(16, m.vx));
        m.vy = Math.max(-12, Math.min(12, m.vy));
      }
      m.x += (m.vx + sway) * dt;
      m.y += m.vy * dt;
      m.rot += m.vrot * dt;
      if (m.x > v.px1 + pad) m.x = v.px0 - pad;
      if (m.x < v.px0 - pad) m.x = v.px1 + pad;
      if (m.y > v.py1 + pad) m.y = v.py0 - pad;
      if (m.y < v.py0 - pad) m.y = v.py1 + pad;
    }
  }

  private drawAmbient(): void {
    const ctx = this.ctx;
    this.proj();
    for (const m of this.motes) {
      if (m.kind === 'snow') {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (m.kind === 'bubble') {
        // Iridescent soap bubble with a rainbow sheen
        const r = m.size * (1 + Math.sin(this.time * 2 + m.phase) * 0.05);
        const g = ctx.createRadialGradient(m.x - r * 0.3, m.y - r * 0.3, r * 0.1, m.x, m.y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.05)');
        g.addColorStop(0.75, rgbaFromHex(m.color, 0.18));
        g.addColorStop(1, rgbaFromHex(m.color, 0.6));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(m.x - r * 0.4, m.y - r * 0.4, r * 0.25, r * 0.14, -0.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const tw = m.kind === 'sparkle'
          ? 0.35 + 0.65 * Math.max(0, Math.sin(this.time * 2.4 + m.phase))
          : 0.4 + 0.4 * Math.sin(this.time * 1.7 + m.phase);
        const r = m.size * (m.kind === 'sparkle' ? 5 : 3);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, r);
        g.addColorStop(0, rgbaFromHex(m.color, 0.9 * tw));
        g.addColorStop(0.25, rgbaFromHex(m.color, 0.35 * tw));
        g.addColorStop(1, rgbaFromHex(m.color, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (m.kind === 'sparkle' && tw > 0.7) {
          // Four-point twinkle
          ctx.strokeStyle = rgbaFromHex(m.color, tw);
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(m.x - r * 0.8, m.y);
          ctx.lineTo(m.x + r * 0.8, m.y);
          ctx.moveTo(m.x, m.y - r * 0.8);
          ctx.lineTo(m.x, m.y + r * 0.8);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------------------
  // Overhead UI: health bars, cooldown dials, damage numbers
  // ---------------------------------------------------------------------------

  private drawOverheads(engine: GameEngine): void {
    const ctx = this.ctx;
    this.proj();
    const cfg = engine.config;

    for (const p of engine.players) {
      const x = p.pos.x;
      const y = p.pos.y * TILT - (p.hp <= 0 ? 44 : 64);
      const barW = 46;
      const barH = 6;
      const ratio = clamp01(p.hp / Math.max(1, cfg.maxHp));

      ctx.fillStyle = 'rgba(14, 16, 26, 0.85)';
      ctx.beginPath();
      ctx.roundRect(x - barW / 2 - 1.5, y - 1.5, barW + 3, barH + 3, 4);
      ctx.fill();
      if (ratio > 0) {
        const g = ctx.createLinearGradient(0, y, 0, y + barH);
        const base = ratio > 0.35 ? p.color : '#ffbe0b';
        g.addColorStop(0, rgbaFromHex(base, 1));
        g.addColorStop(1, rgbaFromHex(base, 0.7));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x - barW / 2, y, barW * ratio, barH, 3);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(x - barW / 2 + 1, y + 0.8, Math.max(0, barW * ratio - 2), 1.4);
      }

      // Player tag
      ctx.font = '800 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(14,16,26,0.9)';
      ctx.strokeText(p.id === 0 ? 'P1' : 'P2', x - barW / 2 - 4, y + barH / 2);
      ctx.fillStyle = p.color;
      ctx.fillText(p.id === 0 ? 'P1' : 'P2', x - barW / 2 - 4, y + barH / 2);

      // Toy spring cooldown dial
      if (p.hp > 0) {
        this.drawCooldownDial(
          x + barW / 2 + 7,
          y + barH / 2 - 1,
          p.dartCooldownTimer / Math.max(0.01, cfg.dartCooldown),
          p.accentColor
        );
      }
    }

    // Floating damage numbers
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = t.life / t.max;
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.4);
      ctx.save();
      ctx.globalAlpha = 1 - Math.max(0, (k - 0.6) / 0.4);
      ctx.translate(t.x, t.y * TILT - t.z);
      ctx.scale(pop, pop);
      if (t.comic) {
        // Comic speech bubble with a little tail
        ctx.rotate(Math.sin(t.x) * 0.12);
        ctx.font = '900 11px "Comic Sans MS", "Chalkboard SE", -apple-system, sans-serif';
        const w = ctx.measureText(t.text).width + 12;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(30, 20, 40, 0.9)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -9, w, 18, 9);
        ctx.moveTo(-4, 8.5);
        ctx.lineTo(-8, 15);
        ctx.lineTo(2, 8.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = t.color === '#ffffff' ? '#ff4d6d' : '#1f8fe0';
        ctx.fillText(t.text, 0, 0.5);
        ctx.restore();
        continue;
      }
      ctx.font = '900 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20,10,20,0.9)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  private drawCooldownDial(x: number, y: number, remaining: number, color: string): void {
    const ctx = this.ctx;
    const r = 4;
    const ready = remaining <= 0;
    ctx.fillStyle = 'rgba(14,16,26,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, r + 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ready ? color : rgbaFromHex(color, 0.85);
    ctx.beginPath();
    if (ready) {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    } else {
      const frac = 1 - clamp01(remaining);
      ctx.moveTo(x, y);
      ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.closePath();
    }
    ctx.fill();
  }

  // ---------------------------------------------------------------------------
  // Screen-space overlays: vignette, flash, round banner
  // ---------------------------------------------------------------------------

  private drawScreenOverlays(engine: GameEngine): void {
    const ctx = this.ctx;
    const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const maxDim = Math.max(v.cw, v.ch);
    const vig = ctx.createRadialGradient(v.cw / 2, v.ch / 2, maxDim * 0.35, v.cw / 2, v.ch / 2, maxDim * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${this.theme.vignette})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, v.cw, v.ch);

    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 235, 200, ${this.flash * 0.28})`;
      ctx.fillRect(0, 0, v.cw, v.ch);
      ctx.globalCompositeOperation = 'source-over';
    }

    // "FIGHT!" banner at the start of each round
    const t = engine.simTime;
    if (engine.winnerId === null && t < 1.4) {
      const scale = t < 0.22 ? 2.2 - (t / 0.22) * 1.2 : 1;
      const alpha = t > 0.95 ? 1 - (t - 0.95) / 0.45 : Math.min(1, t / 0.1 + 0.2);
      const size = Math.round(v.s * 64);
      ctx.save();
      ctx.globalAlpha = clamp01(alpha);
      ctx.translate(v.cw / 2, v.ch * 0.44);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 italic ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.16;
      ctx.strokeStyle = 'rgba(20, 12, 24, 0.85)';
      ctx.strokeText('FIGHT!', 0, 0);
      const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      g.addColorStop(0, '#fff6d1');
      g.addColorStop(0.5, '#ffd166');
      g.addColorStop(1, '#ff7b39');
      ctx.fillStyle = g;
      ctx.fillText('FIGHT!', 0, 0);
      ctx.font = `800 ${Math.round(size * 0.26)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.lineWidth = size * 0.07;
      ctx.strokeText(engine.arena.name.toUpperCase(), 0, -size * 0.72);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(engine.arena.name.toUpperCase(), 0, -size * 0.72);
      ctx.restore();
    }
  }
}

function newAnim(): PlayerAnim {
  return {
    walkPhase: 0,
    prevHp: 0,
    blinkTimer: 2 + Math.random() * 2,
    wet: 0,
  };
}

/** rgba() from a #hex or rgb(...) color string. */
function rgbaFromHex(color: string, a: number): string {
  if (color.startsWith('#')) return rgba(color, a);
  const m = color.match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return color;
  return `rgba(${m[0]},${m[1]},${m[2]},${a})`;
}

/**
 * True if `a` must be painted before (behind) `b`. The camera looks north and
 * slightly west, so anything further north or further west is farther away.
 */
function isBehind(a: Drawable, b: Drawable): boolean {
  if (a.fy1 <= b.fy0) return true;
  if (b.fy1 <= a.fy0) return false;
  if (a.fx1 <= b.fx0) return true;
  if (b.fx1 <= a.fx0) return false;

  // Footprints overlap (e.g. a spring flopped against a wall, or two cats bumping).
  const areaA = (a.fx1 - a.fx0) * (a.fy1 - a.fy0);
  const areaB = (b.fx1 - b.fx0) * (b.fy1 - b.fy0);
  if (Math.abs(areaA - areaB) < 1e-6) {
    const ay = (a.fy0 + a.fy1) / 2;
    const by = (b.fy0 + b.fy1) / 2;
    if (ay !== by) return ay < by;
    return (a.fx0 + a.fx1) / 2 < (b.fx0 + b.fx1) / 2;
  }
  const small = areaA < areaB ? a : b;
  const big = small === a ? b : a;
  const cx = (small.fx0 + small.fx1) / 2;
  const cy = (small.fy0 + small.fy1) / 2;
  let smallBehind: boolean;
  if (cy < big.fy0) smallBehind = true;
  else if (cy > big.fy1) smallBehind = false;
  else if (cx < big.fx0) smallBehind = true;
  else if (cx > big.fx1) smallBehind = false;
  else {
    // Inside: whichever face it is closest to decides (north/west = hidden)
    const north = cy - big.fy0;
    const south = big.fy1 - cy;
    const west = cx - big.fx0;
    const east = big.fx1 - cx;
    smallBehind = Math.min(north, west) <= Math.min(south, east);
  }
  return small === a ? smallBehind : !smallBehind;
}

/** Topologically orders drawables back-to-front (cycles are broken arbitrarily). */
function depthOrder(items: Drawable[]): Drawable[] {
  const n = items.length;
  const behind: number[][] = items.map(() => []);
  for (let i = 0; i < n; i++) {
    const a = items[i];
    for (let j = i + 1; j < n; j++) {
      const b = items[j];
      if (a.sx1 <= b.sx0 || b.sx1 <= a.sx0 || a.sy1 <= b.sy0 || b.sy1 <= a.sy0) continue;
      if (isBehind(a, b)) behind[j].push(i);
      else behind[i].push(j);
    }
  }
  const state = new Uint8Array(n); // 0 = new, 1 = visiting, 2 = done
  const out: Drawable[] = [];
  const visit = (i: number) => {
    if (state[i] !== 0) return;
    state[i] = 1;
    for (const k of behind[i]) visit(k);
    state[i] = 2;
    out.push(items[i]);
  };
  const seedOrder = items
    .map((it, i) => ({ i, y: it.fy1 }))
    .sort((p, q) => p.y - q.y);
  for (const { i } of seedOrder) visit(i);
  return out;
}
