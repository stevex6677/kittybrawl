import { GameEngine } from './engine';
import {
  BombEntity,
  DartProjectile,
  PlayerState,
  RectObstacle,
} from './types';

export class ArenaRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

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
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const aw = engine.arena.width;
    const ah = engine.arena.height;

    ctx.save();
    ctx.fillStyle = '#12161f';
    ctx.fillRect(0, 0, cw, ch);

    // Letterbox-fit logical arena [1200 x 750] into canvas
    const scale = Math.min((cw - 24) / aw, (ch - 24) / ah);
    const offsetX = (cw - aw * scale) * 0.5;
    const offsetY = (ch - ah * scale) * 0.5;

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    this.drawFloor(aw, ah);
    this.drawBombs(engine.bombs, engine.config.bombBlastRadius);
    this.drawParticles(engine);
    this.drawSlashes(engine);
    this.drawObstacles(engine.arena.obstacles);
    this.drawDarts(engine.darts);
    this.drawPlayers(engine);
    this.drawExplosions(engine);

    ctx.restore();
  }

  private drawFloor(aw: number, ah: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#f3ebd8';
    ctx.fillRect(0, 0, aw, ah);

    // Subtle tatami/tile grid
    const tile = 60;
    ctx.fillStyle = '#ece1c8';
    for (let y = 0; y < ah; y += tile) {
      for (let x = 0; x < aw; x += tile) {
        if (((x / tile + y / tile) & 1) === 0) {
          ctx.fillRect(x, y, tile, tile);
        }
      }
    }

    ctx.strokeStyle = 'rgba(130, 110, 80, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= aw; x += tile) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ah);
      ctx.stroke();
    }
    for (let y = 0; y <= ah; y += tile) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(aw, y);
      ctx.stroke();
    }
  }

  private drawObstacles(obstacles: RectObstacle[]): void {
    const ctx = this.ctx;

    // 1. Soft drop shadows first
    ctx.fillStyle = 'rgba(20, 24, 35, 0.22)';
    for (const obs of obstacles) {
      ctx.fillRect(obs.x + 6, obs.y + 8, obs.w, obs.h);
    }

    // 2. Solid obstacle bodies
    for (const obs of obstacles) {
      if (obs.kind === 'wall') {
        ctx.fillStyle = '#3d405b';
        ctx.strokeStyle = '#26283a';
      } else if (obs.kind === 'pillar') {
        ctx.fillStyle = '#5c677d';
        ctx.strokeStyle = '#33415c';
      } else {
        // Wooden crate
        ctx.fillStyle = '#c98a4b';
        ctx.strokeStyle = '#7f4f24';
      }

      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(obs.x, obs.y, obs.w, obs.h, obs.kind === 'wall' ? 4 : 8);
      ctx.fill();
      ctx.stroke();

      // Top highlight bevel
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(obs.x + 3, obs.y + 3, Math.max(0, obs.w - 6), 5);

      // Crate cross-bracing detail
      if (obs.kind === 'crate') {
        ctx.strokeStyle = 'rgba(127, 79, 36, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(obs.x + 8, obs.y + 8);
        ctx.lineTo(obs.x + obs.w - 8, obs.y + obs.h - 8);
        ctx.moveTo(obs.x + obs.w - 8, obs.y + 8);
        ctx.lineTo(obs.x + 8, obs.y + obs.h - 8);
        ctx.stroke();
      }
    }
  }

  private drawBombs(bombs: BombEntity[], blastRadius: number): void {
    const ctx = this.ctx;
    for (const b of bombs) {
      const popScale =
        b.spawnAnimTimer > 0 ? 1 - (b.spawnAnimTimer / 0.25) * 0.5 : 1;
      const pulse = 1 + Math.sin(b.pulsePhase) * 0.07;

      ctx.save();
      ctx.translate(b.pos.x, b.pos.y);
      ctx.scale(popScale, popScale);

      // Subtle blast preview ring
      ctx.strokeStyle = 'rgba(230, 57, 70, 0.16)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, blastRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Danger contact aura
      ctx.fillStyle = `rgba(255, 77, 109, ${0.16 + Math.sin(b.pulsePhase) * 0.06})`;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 1.45 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(2, 6, b.radius * 0.95, b.radius * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bomb sphere
      ctx.fillStyle = '#2b2d42';
      ctx.strokeStyle = '#141522';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Danger core emblem
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath();
      ctx.arc(0, 1, b.radius * 0.36, 0, Math.PI * 2);
      ctx.fill();

      // Gloss highlight
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(-b.radius * 0.32, -b.radius * 0.32, b.radius * 0.22, 0, Math.PI * 2);
      ctx.fill();

      // Fuse & sizzling spark
      ctx.strokeStyle = '#d4a373';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -b.radius * 0.85);
      ctx.quadraticCurveTo(8, -b.radius - 10, 13, -b.radius - 6);
      ctx.stroke();

      const sparkR = 4.5 + Math.sin(b.pulsePhase * 3.2) * 1.8;
      ctx.fillStyle = '#ffbe0b';
      ctx.beginPath();
      ctx.arc(13, -b.radius - 6, sparkR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawDarts(darts: DartProjectile[]): void {
    const ctx = this.ctx;
    for (const d of darts) {
      const alpha = d.stuckTimer > 0 ? Math.min(1, d.stuckTimer / 0.25) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(d.pos.x, d.pos.y);
      ctx.rotate(d.angle);

      // Motion streak when flying
      if (d.stuckTimer <= 0) {
        const grad = ctx.createLinearGradient(-34, 0, 0, 0);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, d.color);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-34, 0);
        ctx.lineTo(-6, 0);
        ctx.stroke();
      }

      // Fletching tail fins
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-20, -6);
      ctx.lineTo(-9, -2);
      ctx.lineTo(-9, 2);
      ctx.lineTo(-20, 6);
      ctx.closePath();
      ctx.fill();

      // Metallic dart tip
      ctx.fillStyle = '#f8f9fa';
      ctx.strokeStyle = '#1d1e2c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-8, -4.5);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-8, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawSlashes(engine: GameEngine): void {
    const ctx = this.ctx;
    for (const s of engine.slashes) {
      const progress = s.timer / s.duration;
      const alpha = 1 - progress;
      const startAng = s.angle - s.arcRad * 0.5;
      const endAng = s.angle + s.arcRad * 0.5;

      ctx.save();
      ctx.translate(s.pos.x, s.pos.y);

      // Translucent cone fill
      ctx.fillStyle = s.color;
      ctx.globalAlpha = alpha * 0.3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, s.range, startAng, endAng);
      ctx.closePath();
      ctx.fill();

      // Bright outer blade crescent
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha * 0.92;
      ctx.lineWidth = 7 * (1 - progress * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.range - 3, startAng, endAng);
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawPlayers(engine: GameEngine): void {
    for (const p of engine.players) {
      this.drawSinglePlayer(p, engine);
    }
  }

  private drawSinglePlayer(p: PlayerState, engine: GameEngine): void {
    const ctx = this.ctx;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const speedRatio = Math.min(1, speed / Math.max(1, engine.config.maxSpeed));

    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);

    // 1. Subtle melee range & facing direction preview arc
    const halfMeleeRad = ((engine.config.meleeAngle * Math.PI) / 180) * 0.5;
    ctx.strokeStyle =
      p.id === 0 ? 'rgba(255, 89, 100, 0.22)' : 'rgba(53, 167, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      engine.config.meleeRange,
      p.facingAngle - halfMeleeRad,
      p.facingAngle + halfMeleeRad
    );
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Speed / Momentum ring around feet
    if (speedRatio > 0.02) {
      ctx.strokeStyle = p.accentColor;
      ctx.lineWidth = 3.5;
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        p.radius + 8,
        p.facingAngle - Math.PI * speedRatio,
        p.facingAngle + Math.PI * speedRatio
      );
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 3. Directional facing pointer chevron (rotates with stick/arrows/lean even at 0 speed!)
    ctx.save();
    ctx.rotate(p.facingAngle);

    // Subtle CCW / CW turn-rate arc indicator when rotating via body lean
    if (Math.abs(p.currentTurnRate) > 0.18) {
      const turnRatio = Math.min(1, Math.abs(p.currentTurnRate) / 7.5);
      const dir = Math.sign(p.currentTurnRate); // -1 = CCW (top/left of nose), +1 = CW (bottom/right of nose)
      const arcSpan = (0.22 + 0.58 * turnRatio) * dir;
      ctx.strokeStyle = p.accentColor;
      ctx.globalAlpha = 0.45 + 0.45 * turnRatio;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        p.radius + 13,
        dir > 0 ? 0.16 : -0.16,
        (dir > 0 ? 0.16 : -0.16) + arcSpan,
        dir < 0
      );
      ctx.stroke();
      const tipAng = (dir > 0 ? 0.16 : -0.16) + arcSpan;
      const tipR = p.radius + 13;
      ctx.fillStyle = p.accentColor;
      ctx.beginPath();
      ctx.arc(Math.cos(tipAng) * tipR, Math.sin(tipAng) * tipR, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = p.accentColor;
    ctx.strokeStyle = '#1b1d2a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.radius + 17, 0);
    ctx.lineTo(p.radius + 6, -8);
    ctx.lineTo(p.radius + 9, 0);
    ctx.lineTo(p.radius + 6, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(-2, 5, p.radius, p.radius * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();

    // Headband tails trailing behind
    const flutter = Math.sin(engine.simTime * (8 + speed * 0.05)) * 4;
    ctx.strokeStyle = p.accentColor;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-p.radius + 2, -5);
    ctx.quadraticCurveTo(-p.radius - 10, -10 + flutter, -p.radius - 16, -8 + flutter);
    ctx.moveTo(-p.radius + 2, 5);
    ctx.quadraticCurveTo(-p.radius - 10, 10 + flutter, -p.radius - 16, 8 + flutter);
    ctx.stroke();

    // Character body circle
    ctx.fillStyle = p.hurtFlashTimer > 0 ? '#ffffff' : p.color;
    ctx.strokeStyle = '#1b1d2a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute expressive eyes facing forward
    ctx.fillStyle = '#1b1d2a';
    if (p.hurtFlashTimer > 0 || p.hp <= 0) {
      // > < hurt/KO eyes
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(6, -9);
      ctx.lineTo(12, -6);
      ctx.lineTo(6, -3);
      ctx.moveTo(6, 3);
      ctx.lineTo(12, 6);
      ctx.lineTo(6, 9);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(9, -6.5, 3.3, 0, Math.PI * 2);
      ctx.arc(9, 6.5, 3.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(10.2, -7.3, 1.2, 0, Math.PI * 2);
      ctx.arc(10.2, 5.7, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore(); // unrotate

    // 4. Floating continuous HP bar + cooldown pips above player
    const barW = 52;
    const barH = 7;
    const barY = -p.radius - 20;
    const hpRatio = Math.max(0, Math.min(1, p.hp / engine.config.maxHp));

    ctx.fillStyle = 'rgba(20, 22, 34, 0.82)';
    ctx.beginPath();
    ctx.roundRect(-barW / 2 - 1, barY - 1, barW + 2, barH + 2, 4);
    ctx.fill();

    ctx.fillStyle = hpRatio > 0.35 ? p.color : '#ffbe0b';
    if (hpRatio > 0) {
      ctx.beginPath();
      ctx.roundRect(-barW / 2, barY, barW * hpRatio, barH, 3);
      ctx.fill();
    }

    // Small cooldown dots for Dash & Dart under HP bar
    const dartReady = p.dartCooldownTimer <= 0;
    if (engine.config.dashEnabled) {
      const dashReady = p.dashCooldownTimer <= 0;
      ctx.fillStyle = dashReady ? '#80ed99' : 'rgba(150,150,160,0.45)';
      ctx.beginPath();
      ctx.arc(-6, barY - 5, 2.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = dartReady ? p.accentColor : 'rgba(150,150,160,0.45)';
      ctx.beginPath();
      ctx.arc(6, barY - 5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = dartReady ? p.accentColor : 'rgba(150,150,160,0.45)';
      ctx.beginPath();
      ctx.arc(0, barY - 5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawExplosions(engine: GameEngine): void {
    const ctx = this.ctx;
    for (const ex of engine.explosions) {
      const t = ex.timer / ex.duration;
      const currentR = ex.radius * (0.35 + 0.65 * Math.sqrt(t));
      const alpha = 1 - t;

      ctx.save();
      ctx.translate(ex.pos.x, ex.pos.y);

      ctx.fillStyle = `rgba(255, 159, 28, ${alpha * 0.45})`;
      ctx.beginPath();
      ctx.arc(0, 0, currentR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 230, 109, ${alpha * 0.95})`;
      ctx.lineWidth = 8 * (1 - t);
      ctx.beginPath();
      ctx.arc(0, 0, currentR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawParticles(engine: GameEngine): void {
    const ctx = this.ctx;
    for (const pt of engine.particles) {
      const life = 1 - pt.timer / pt.duration;
      ctx.save();
      ctx.globalAlpha = pt.alpha * life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.pos.x, pt.pos.y, pt.radius * (0.5 + 0.5 * life), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
