import { GameEngine } from './engine';
import { drawKunai, drawNinja, drawNinjaGhost, NinjaPose } from './render/ninja';
import {
  buildBackground,
  buildObstacleSprite,
  ObstacleSprite,
  obstacleOutline,
} from './render/staticArt';
import { ArenaTheme, themeForArena } from './render/themes';
import { computeView, hexToRgb, SKEW, TILT, View } from './render/view';
import {
  BombEntity,
  DartProjectile,
  ExplosionEffect,
  PlayerState,
  SlashEffect,
} from './types';

type Ctx = CanvasRenderingContext2D;

interface Ghost {
  x: number;
  y: number;
  life: number;
  max: number;
}

interface PlayerAnim {
  walkPhase: number;
  lean: number;
  prevHp: number;
  ghosts: Ghost[];
  ghostTimer: number;
  blinkTimer: number;
}

interface Scorch {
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
}

interface Impact {
  x: number;
  y: number;
  color: string;
  life: number;
  max: number;
}

type MoteKind = 'leaf' | 'dust' | 'petal' | 'firefly' | 'snow' | 'ember';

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
  private scorches: Scorch[] = [];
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
    this.scorches = [];
    this.smokes = [];
    this.texts = [];
    this.impacts = [];
    this.shake = 0;
    this.flash = 0;
    for (const p of engine.players) {
      const a = this.anims[p.id];
      a.ghosts = [];
      a.prevHp = p.hp;
      a.lean = 0;
    }
  }

  private detectEvents(engine: GameEngine): void {
    for (const ex of engine.explosions) {
      if (this.seenExplosions.has(ex)) continue;
      this.seenExplosions.add(ex);
      this.shake = Math.max(this.shake, 9);
      this.flash = Math.max(this.flash, 0.5);
      this.scorches.push({
        x: ex.pos.x,
        y: ex.pos.y,
        r: ex.radius * 0.62,
        rot: Math.random() * Math.PI,
        life: 0,
        max: 12,
      });
      if (this.scorches.length > 24) this.scorches.shift();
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
      const leanTarget = Math.max(-1, Math.min(1, p.vel.x / Math.max(1, engine.config.maxSpeed)));
      a.lean += (leanTarget * (p.dashTimer > 0 ? 1.4 : 0.8) - a.lean) * (1 - Math.exp(-simDt * 10));

      if (p.dashTimer > 0) {
        a.ghostTimer -= simDt;
        if (a.ghostTimer <= 0) {
          a.ghostTimer = 0.022;
          a.ghosts.push({ x: p.pos.x, y: p.pos.y, life: 0, max: 0.26 });
        }
      }
      for (const gh of a.ghosts) gh.life += simDt;
      a.ghosts = a.ghosts.filter((gh) => gh.life < gh.max);

      a.blinkTimer -= dt;
      if (a.blinkTimer < -0.12) a.blinkTimer = 2 + Math.random() * 3.5;
    }

    for (const s of this.scorches) s.life += simDt;
    this.scorches = this.scorches.filter((s) => s.life < s.max);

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

    // Scorch marks from past explosions
    for (const s of this.scorches) {
      const fade = clamp01(Math.min(s.life / 0.15, (s.max - s.life) / 2.5));
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s.r);
      g.addColorStop(0, `rgba(25, 18, 12, ${0.55 * fade})`);
      g.addColorStop(0.6, `rgba(40, 28, 18, ${0.3 * fade})`);
      g.addColorStop(1, 'rgba(40, 28, 18, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.r, s.r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const b of engine.bombs) this.drawBombFloor(b, engine.config.bombBlastRadius);
    for (const p of engine.players) this.drawPlayerFloor(p, engine);

    // Dart shadows
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (const d of engine.darts) {
      if (d.stuckTimer > 0) continue;
      ctx.beginPath();
      ctx.ellipse(d.pos.x + 4, d.pos.y + 4, 9, 4, d.angle, 0, Math.PI * 2);
      ctx.fill();
    }

    // Explosion shockwaves and floor glow
    for (const ex of engine.explosions) {
      const t = ex.timer / ex.duration;
      ctx.save();
      ctx.translate(ex.pos.x, ex.pos.y);
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, ex.radius * 1.2);
      glow.addColorStop(0, `rgba(255, 170, 60, ${0.55 * (1 - t)})`);
      glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, ex.radius * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(255, 236, 180, ${0.85 * (1 - t)})`;
      ctx.lineWidth = 9 * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(0, 0, ex.radius * (0.3 + 0.95 * easeOut(t)), 0, Math.PI * 2);
      ctx.stroke();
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

    const glowR = b.radius * 2.8;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
    glow.addColorStop(0, `rgba(255, 60, 90, ${(0.3 + pulse * 0.1) * landed})`);
    glow.addColorStop(1, 'rgba(255, 60, 90, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 90, 110, ${0.3 * landed})`;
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

      // Speed / momentum arc
      if (ratio > 0.02) {
        ctx.strokeStyle = p.accentColor;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, ringR, p.facingAngle - Math.PI * ratio, p.facingAngle + Math.PI * ratio);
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
  // Depth-sorted solid layer: obstacles, ninjas, bombs, darts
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
      x - 32,
      x + 32,
      y * TILT - 62,
      y * TILT + 6,
    ];
    for (const p of engine.players) {
      const anim = this.anims[p.id];
      const r = p.radius * 0.7;
      for (const gh of anim.ghosts) {
        add(gh.x, gh.y, r, r, figureBox(gh.x, gh.y), () =>
          drawNinjaGhost(this.ctx, gh.x, gh.y * TILT, p.color, 0.45 * (1 - gh.life / gh.max), false)
        );
      }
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
        () => this.drawDart(d)
      );
    }

    for (const it of depthOrder(items)) it.draw();
  }

  private drawObstacle(sp: ObstacleSprite): void {
    const ctx = this.ctx;
    const s = this.view.s;
    ctx.drawImage(sp.canvas, sp.px, sp.py, sp.canvas.width / s, sp.canvas.height / s);
    if (sp.obs.kind === 'pillar') this.drawPillarFlame(sp);
  }

  private pillarTop(sp: ObstacleSprite): { x: number; y: number } {
    const o = sp.obs;
    return { x: o.x + o.w / 2 - sp.height * SKEW, y: (o.y + o.h / 2) * TILT - sp.height };
  }

  private flicker(seed: number): number {
    const t = this.time;
    return 1 + Math.sin(t * 13 + seed) * 0.07 + Math.sin(t * 29 + seed * 2.3) * 0.05;
  }

  private drawPillarFlame(sp: ObstacleSprite): void {
    const ctx = this.ctx;
    const th = this.theme;
    const { x, y } = this.pillarTop(sp);
    const seed = sp.obs.x * 0.13 + sp.obs.y * 0.07;
    const f = this.flicker(seed);

    if (th.pillarStyle === 'rune' || th.pillarStyle === 'ice') {
      const oy = y - 14 + Math.sin(this.time * 2 + seed) * 3;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(x, y, 7, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(x, oy, 0, x, oy, 12 * f);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.3, `rgba(${th.flameGlowRgb},0.7)`);
      g.addColorStop(1, `rgba(${th.flameGlowRgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, oy, 12 * f, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (th.pillarStyle === 'stone') {
      this.drawStoneLantern(x, y, f);
      return;
    }

    if (th.pillarStyle === 'brazier') {
      // Roaring fire: several overlapping tongues
      for (let k = -1; k <= 1; k++) {
        const fk = this.flicker(seed + k * 2.1);
        this.drawFlame(x + k * 6, y - 2, fk * (k === 0 ? 1.9 : 1.3));
      }
      return;
    }

    if (th.pillarStyle === 'post') {
      this.drawPostLantern(x, y, f);
      return;
    }

    // Candle
    ctx.fillStyle = '#f3ead8';
    ctx.strokeStyle = '#7a6a55';
    ctx.lineWidth = 1;
    ctx.fillRect(x - 3, y - 11, 6, 11);
    ctx.strokeRect(x - 3, y - 11, 6, 11);
    this.drawFlame(x, y - 11, f);
  }

  /** Small toro-style stone lantern sitting on top of a pillar. */
  private drawStoneLantern(x: number, y: number, f: number): void {
    const ctx = this.ctx;
    const stone = (y0: number, h: number, w: number, light: string, dark: string) => {
      const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      g.addColorStop(0, light);
      g.addColorStop(1, dark);
      ctx.fillStyle = g;
      ctx.fillRect(x - w / 2, y0, w, h);
      ctx.strokeRect(x - w / 2, y0, w, h);
    };
    ctx.strokeStyle = '#3a403d';
    ctx.lineWidth = 1.1;
    // Shadow on the pillar top
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 1, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    stone(y - 5, 5, 24, '#a3aaa5', '#6c7470');
    stone(y - 13, 8, 9, '#98a09a', '#646b67');
    stone(y - 16, 3, 20, '#a3aaa5', '#6c7470');
    // Fire box with a glowing window
    stone(y - 30, 14, 17, '#959c97', '#5f6662');
    ctx.fillStyle = '#2a2420';
    ctx.fillRect(x - 5, y - 27, 10, 8);
    this.drawFlame(x, y - 19.5, f * 0.62);
    // Curved roof cap with upturned eaves
    ctx.fillStyle = '#6f7772';
    ctx.beginPath();
    ctx.moveTo(x - 17, y - 29);
    ctx.quadraticCurveTo(x - 11, y - 31, x - 7, y - 37);
    ctx.lineTo(x + 7, y - 37);
    ctx.quadraticCurveTo(x + 11, y - 31, x + 17, y - 29);
    ctx.quadraticCurveTo(x, y - 31, x - 17, y - 29);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x - 7, y - 37, 6, 1.2);
    ctx.fillStyle = '#7c847f';
    ctx.beginPath();
    ctx.arc(x, y - 39, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
    g.addColorStop(0.4, rgbaFromHex(th.flameColor, 0.9));
    g.addColorStop(1, `rgba(${th.flameGlowRgb},0)`);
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

  private drawBomb(b: BombEntity): void {
    const ctx = this.ctx;
    const drop = this.bombDrop(b);
    const pulse = 1 + Math.sin(b.pulsePhase) * 0.05;
    const r = b.radius * 0.88 * pulse;
    const cx = b.pos.x - (r + drop) * SKEW;
    const cy = b.pos.y * TILT - r - drop;

    // Sphere body
    const body = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, r * 0.1, cx, cy, r * 1.05);
    body.addColorStop(0, '#6a7290');
    body.addColorStop(0.45, '#2c3048');
    body.addColorStop(1, '#0c0d17');
    ctx.fillStyle = body;
    ctx.strokeStyle = '#07080f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing warning band
    const hot = 0.55 + Math.sin(b.pulsePhase * 1.6) * 0.45;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = `rgba(255, ${70 + hot * 60}, ${90 + hot * 30}, ${0.65 + hot * 0.35})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2, r, r * 0.32, 0, 0, Math.PI);
    ctx.stroke();
    ctx.restore();

    // Rim light & specular
    ctx.strokeStyle = 'rgba(160, 180, 255, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, Math.PI * 0.1, Math.PI * 0.6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.38, cy - r * 0.42, r * 0.22, r * 0.14, -0.6, 0, Math.PI * 2);
    ctx.fill();

    // Metal cap
    ctx.fillStyle = '#9aa3b8';
    ctx.strokeStyle = '#2a2d3c';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(cx - 4.5, cy - r - 3, 9, 5, 1.5);
    ctx.fill();
    ctx.stroke();

    // Fuse
    const tipX = cx + 9;
    const tipY = cy - r - 11;
    ctx.strokeStyle = '#c9a473';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r - 3);
    ctx.quadraticCurveTo(cx + 1, cy - r - 12, tipX, tipY);
    ctx.stroke();

    // Sizzling spark
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sr = 7 + Math.sin(b.pulsePhase * 3.3) * 2;
    const sg = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, sr * 1.6);
    sg.addColorStop(0, 'rgba(255,255,220,1)');
    sg.addColorStop(0.35, 'rgba(255,200,60,0.9)');
    sg.addColorStop(1, 'rgba(255,100,20,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(tipX, tipY, sr * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 230, 140, 0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      const l = 4 + Math.random() * 6;
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + Math.cos(a) * l, tipY + Math.sin(a) * l);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawDart(d: DartProjectile): void {
    const ctx = this.ctx;
    const z = 20;
    const ca = Math.cos(d.angle);
    const sa = Math.sin(d.angle);
    const screenAng = Math.atan2(sa * TILT, ca);
    const fore = Math.max(0.5, Math.hypot(ca, sa * TILT));
    const stuck = d.stuckTimer > 0;
    const alpha = stuck ? clamp01(d.stuckTimer / 0.25) : 1;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(d.pos.x - z * SKEW, d.pos.y * TILT - z);
    ctx.rotate(screenAng);
    if (stuck) ctx.rotate(Math.sin(this.time * 60) * 0.1 * clamp01((d.stuckTimer - 0.25) * 5));
    ctx.scale(fore, 1);

    if (!stuck) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const trail = ctx.createLinearGradient(-60, 0, -4, 0);
      trail.addColorStop(0, rgba(d.color, 0));
      trail.addColorStop(1, rgba(d.color, 0.85));
      ctx.fillStyle = trail;
      ctx.beginPath();
      ctx.moveTo(-60, 0);
      ctx.lineTo(-4, -3.5);
      ctx.lineTo(-4, 3.5);
      ctx.closePath();
      ctx.fill();
      const glow = ctx.createRadialGradient(4, 0, 0, 4, 0, 16);
      glow.addColorStop(0, rgba(d.color, 0.55));
      glow.addColorStop(1, rgba(d.color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(4, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.translate(-4, 0);
    ctx.scale(1.35, 1.35);
    drawKunai(ctx, d.color);
    ctx.restore();
  }

  private drawPlayer(p: PlayerState, engine: GameEngine): void {
    const anim = this.anims[p.id];
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const slash = engine.slashes.find((s) => s.ownerId === p.id);
    const pose: NinjaPose = {
      x: p.pos.x,
      y: p.pos.y * TILT,
      z: p.dashTimer > 0 ? 4 : 0,
      facing: p.facingAngle,
      color: p.color,
      accent: p.accentColor,
      walkPhase: anim.walkPhase,
      speedRatio: clamp01(speed / Math.max(1, engine.config.maxSpeed)),
      velAngle: Math.atan2(p.vel.y, p.vel.x),
      lean: anim.lean,
      hurt: p.hurtFlashTimer > 0 ? clamp01(p.hurtFlashTimer / 0.16) : 0,
      ko: p.hp <= 0,
      slash: slash ? slash.timer / slash.duration : null,
      slashArc: slash ? slash.arcRad : 0,
      dashing: p.dashTimer > 0,
      holdingDart: p.dartCooldownTimer <= 0,
      time: this.time + p.id * 1.7,
      blink: anim.blinkTimer < 0,
    };
    drawNinja(this.ctx, pose);
  }

  // ---------------------------------------------------------------------------
  // Effects: slashes, fireballs, particles, smoke, impacts
  // ---------------------------------------------------------------------------

  private drawEffects(engine: GameEngine): void {
    const ctx = this.ctx;

    for (const s of engine.slashes) this.drawSlash(s);

    this.proj();
    for (const ex of engine.explosions) {
      const t = ex.timer / ex.duration;
      const lift = 18 + t * 22;
      const cx = ex.pos.x - lift * SKEW;
      const cy = ex.pos.y * TILT - lift;
      const r = ex.radius * (0.35 + 0.6 * Math.sqrt(t));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255, 255, 235, ${1 - t})`);
      g.addColorStop(0.3, `rgba(255, 214, 102, ${0.9 * (1 - t)})`);
      g.addColorStop(0.65, `rgba(255, 110, 30, ${0.6 * (1 - t)})`);
      g.addColorStop(1, 'rgba(180, 30, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Engine particles (sparks, dust, footstep puffs)
    for (const pt of engine.particles) {
      // Dash trail circles are replaced by ninja afterimages
      if (pt.radius > 14 && pt.vel.x === 0 && pt.vel.y === 0) continue;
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

    // Smoke puffs
    const smoke = this.theme.smokeRgb;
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

  private drawSlash(s: SlashEffect): void {
    const ctx = this.ctx;
    this.plane(18);
    const progress = s.timer / s.duration;
    const fade = 1 - progress;
    const sweep = easeOut(progress * 1.6);
    const start = s.angle - s.arcRad * 0.5;
    const head = start + s.arcRad * sweep;
    const tail = Math.max(start, head - s.arcRad * 0.9);
    const R = s.range;
    const inner = R * 0.55;

    ctx.save();
    ctx.translate(s.pos.x, s.pos.y);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, inner, 0, 0, R);
    g.addColorStop(0, rgba(s.color, 0));
    g.addColorStop(0.7, rgba(s.color, 0.5 * fade));
    g.addColorStop(1, `rgba(255,255,255,${0.85 * fade})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, R, tail, head);
    ctx.arc(0, 0, inner, head, tail, true);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(255,255,255,${0.95 * fade})`;
    ctx.lineWidth = 4.5 * fade + 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, R - 2, Math.max(tail, head - s.arcRad * 0.5), head);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // X-ray silhouettes for ninjas hidden behind tall obstacles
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
      drawNinjaGhost(ctx, px, py, p.color, 0.42, true);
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

    // Light pools around pillar flames
    for (const sp of this.sprites) {
      if (sp.obs.kind !== 'pillar') continue;
      const f = this.flicker(sp.obs.x * 0.13 + sp.obs.y * 0.07);
      const o = sp.obs;
      this.plane(0);
      const fx = o.x + o.w / 2;
      const fy = o.y + o.h / 2;
      const big = th.pillarStyle === 'brazier' ? 1.5 : 1;
      const pool = ctx.createRadialGradient(fx, fy, 0, fx, fy, 150 * f * big);
      pool.addColorStop(0, `rgba(${th.flameGlowRgb},${(th.night ? 0.11 : 0.05) * f * big})`);
      pool.addColorStop(1, `rgba(${th.flameGlowRgb},0)`);
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.arc(fx, fy, 150 * f * big, 0, Math.PI * 2);
      ctx.fill();

      this.proj();
      const { x, y: topY } = this.pillarTop(sp);
      const y = topY - (th.pillarStyle === 'stone' ? 13 : 0);
      const halo = ctx.createRadialGradient(x, y - 10, 0, x, y - 10, 60 * f);
      halo.addColorStop(0, `rgba(${th.flameGlowRgb},${(th.night ? 0.13 : 0.14) * f})`);
      halo.addColorStop(1, `rgba(${th.flameGlowRgb},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y - 10, 60 * f, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ninjas carry a faint aura so they read well on any floor (stronger at night)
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

    // Bomb fuse glow
    for (const b of engine.bombs) {
      const lift = b.radius * 2 + 10 + this.bombDrop(b);
      const x = b.pos.x + 9 - lift * SKEW;
      const y = b.pos.y * TILT - lift;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 36);
      glow.addColorStop(0, 'rgba(255,170,60,0.28)');
      glow.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 36, 0, Math.PI * 2);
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

    // Dojo: dusty light shafts through high windows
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
      vx: kind === 'dust' ? rand(-4, 4) : kind === 'firefly' ? rand(-12, 12) : rand(14, 34),
      vy: kind === 'dust' ? rand(-6, -2) : kind === 'firefly' ? rand(-8, 8) : rand(14, 28),
      rot: rand(0, Math.PI * 2),
      vrot: rand(-3, 3),
      size: kind === 'dust' ? rand(0.8, 2) : kind === 'firefly' ? rand(1.4, 2.4) : rand(3.2, 5.5),
      color: colors[Math.floor(Math.random() * colors.length)],
      phase: rand(0, 100),
    });
    this.motes = [];
    if (th.ambient === 'leaves') {
      for (let i = 0; i < 26; i++) this.motes.push(make('leaf', th.ambientColors));
    } else if (th.ambient === 'dust') {
      for (let i = 0; i < 46; i++) this.motes.push(make('dust', th.ambientColors));
    } else if (th.ambient === 'snow') {
      for (let i = 0; i < 90; i++) {
        const m = make('snow', th.ambientColors);
        m.vx = rand(-10, 4);
        m.vy = rand(18, 42);
        m.size = rand(1, 2.8);
        this.motes.push(m);
      }
    } else if (th.ambient === 'embers') {
      for (let i = 0; i < 50; i++) {
        const m = make('ember', th.ambientColors);
        m.vx = rand(-8, 8);
        m.vy = rand(-40, -14);
        m.size = rand(0.9, 2);
        this.motes.push(m);
      }
    } else {
      for (let i = 0; i < 32; i++) this.motes.push(make('petal', th.ambientColors));
      for (let i = 0; i < 18; i++) this.motes.push(make('firefly', ['#e4ff9a', '#b8ffd8']));
    }
  }

  private updateMotes(dt: number): void {
    const v = this.view;
    const pad = 20;
    for (const m of this.motes) {
      const sway = Math.sin(this.time * 1.3 + m.phase) * (m.kind === 'dust' ? 3 : 10);
      if (m.kind === 'firefly') {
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
      if (m.kind === 'leaf' || m.kind === 'petal') {
        const flip = Math.cos(this.time * 3 + m.phase);
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.rot);
        ctx.scale(1, 0.35 + 0.65 * Math.abs(flip));
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        if (m.kind === 'leaf') {
          ctx.ellipse(0, 0, m.size * 1.4, m.size * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.25)';
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(-m.size * 1.3, 0);
          ctx.lineTo(m.size * 1.3, 0);
          ctx.stroke();
        } else {
          ctx.moveTo(0, -m.size);
          ctx.quadraticCurveTo(m.size * 1.1, -m.size * 0.2, 0, m.size);
          ctx.quadraticCurveTo(-m.size * 1.1, -m.size * 0.2, 0, -m.size);
          ctx.fill();
        }
        ctx.restore();
      } else if (m.kind === 'snow') {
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
      } else {
        const tw = m.kind === 'firefly'
          ? 0.35 + 0.65 * Math.max(0, Math.sin(this.time * 2.4 + m.phase))
          : m.kind === 'ember'
            ? 0.55 + 0.45 * Math.sin(this.time * 9 + m.phase)
            : 0.4 + 0.4 * Math.sin(this.time * 1.7 + m.phase);
        const r = m.size * (m.kind === 'firefly' ? 5 : m.kind === 'ember' ? 4 : 3);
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

      // Cooldown dials: dash (green, when enabled) & dart (accent)
      if (p.hp > 0) {
        if (cfg.dashEnabled) {
          this.drawCooldownDial(
            x + barW / 2 + 7,
            y + barH / 2 - 1,
            p.dashCooldownTimer / Math.max(0.01, cfg.dashCooldown),
            '#80ed99'
          );
          this.drawCooldownDial(
            x + barW / 2 + 17,
            y + barH / 2 - 1,
            p.dartCooldownTimer / Math.max(0.01, cfg.dartCooldown),
            p.accentColor
          );
        } else {
          this.drawCooldownDial(
            x + barW / 2 + 7,
            y + barH / 2 - 1,
            p.dartCooldownTimer / Math.max(0.01, cfg.dartCooldown),
            p.accentColor
          );
        }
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
    lean: 0,
    prevHp: 0,
    ghosts: [],
    ghostTimer: 0,
    blinkTimer: 2 + Math.random() * 2,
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

  // Footprints overlap (e.g. a dart stuck in a wall, or two ninjas bumping).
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
