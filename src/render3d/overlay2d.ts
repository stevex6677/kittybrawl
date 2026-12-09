import { GameEngine, MAX_ENERGY } from '../engine';
import { hexToRgb, View } from '../render/view';
import {
  BuffPickupEvent,
  ClashEffect,
  ExplosionEffect,
  PropBreakEvent,
  ShieldBlockEvent,
  TreatStickEntity,
} from '../types';
import { ObliqueOrthoCameraRig } from './camera';

interface FloatText3D {
  worldX: number;
  worldY: number; // height
  worldZ: number; // floor y
  vx: number;
  text: string;
  color: string;
  life: number;
  max: number;
  comic?: boolean;
}

const HIT_WORDS = ['HISS!', 'MRRP?!', 'BONK!', 'MEOW!', 'MROW!', 'PFFT!', 'NYA!'];
const SPLASH_WORDS = ['SPLOOSH!', 'NOT THE WATER!', 'PLAP!', 'SO WET!'];
const LICK_WORDS = ['MLEM!', 'NOM~', 'YUM!', 'PURR~'];
const CLASH_WORDS = ['CLASH!', 'PARRY!', 'CLANG!'];
const SHIELD_WORDS = ['IMMUNE!', 'BLOCKED!', 'NOPE!', 'NINE LIVES!'];

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const rgba = (hex: string, a: number): string => `rgba(${hexToRgb(hex)},${a})`;

function rgbaFromColor(color: string, a: number): string {
  if (color.startsWith('#')) return rgba(color, a);
  const m = color.match(/\d+(\.\d+)?/g);
  if (!m || m.length < 3) return color;
  return `rgba(${m[0]},${m[1]},${m[2]},${a})`;
}

/**
 * Transparent 2D canvas layered over the 3D WebGL view.
 * Draws overhead HP bars, P1/P2 tags, toy-spring cooldown dials, floating
 * damage numbers, comic speech bubbles ("HISS!", "SPLOOSH!"), and the
 * round-start "FIGHT!" banner, projected directly from 3D world positions.
 */
export class Overlay2DHud {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private prevHp: [number, number] = [100, 100];
  private texts: FloatText3D[] = [];
  private seenExplosions = new WeakSet<ExplosionEffect>();
  private seenClashes = new WeakSet<ClashEffect>();
  private seenOpenedTreats = new WeakSet<TreatStickEntity>();
  private seenBuffPickups = new WeakSet<BuffPickupEvent>();
  private seenPropBreaks = new WeakSet<PropBreakEvent>();
  private seenShieldBlocks = new WeakSet<ShieldBlockEvent>();
  private hasOpenedTreatOnce = false;
  private hasEatenTreatOnce = false;
  private hasBrokenBoxOnce = false;
  private hasPushedPropOnce = false;
  private lickWordCooldown: [number, number] = [0, 0];
  private buffBarLift: [number, number] = [0, 0];
  private lastSimTime = 0;

  public shake = 0;
  private flash = 0;

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'r3d-overlay-canvas';
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.zIndex = '3';
    container.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for 3D HUD overlay');
    this.ctx = ctx;
  }

  public syncFromEngine(engine: GameEngine): void {
    this.prevHp = [engine.players[0].hp, engine.players[1].hp];
    this.lastSimTime = engine.simTime;
    for (const ex of engine.explosions) {
      this.seenExplosions.add(ex);
    }
    for (const cl of engine.clashes) {
      this.seenClashes.add(cl);
    }
    for (const t of engine.treats) {
      if (t.opened) this.seenOpenedTreats.add(t);
    }
    for (const ev of engine.buffPickupEvents) {
      this.seenBuffPickups.add(ev);
    }
    for (const ev of engine.propBreakEvents) {
      this.seenPropBreaks.add(ev);
    }
    for (const ev of engine.shieldBlockEvents) {
      this.seenShieldBlocks.add(ev);
    }
  }

  public clearTransient(engine: GameEngine): void {
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
    this.lickWordCooldown = [0, 0];
    this.buffBarLift = [0, 0];
    this.prevHp = [engine.players[0].hp, engine.players[1].hp];
  }

  public resize(widthPx: number, heightPx: number): void {
    if (this.canvas.width !== widthPx || this.canvas.height !== heightPx) {
      this.canvas.width = widthPx;
      this.canvas.height = heightPx;
    }
  }

  public updateEventsAndTimers(engine: GameEngine, simDt: number, dt: number): void {
    if (engine.simTime + 1e-6 < this.lastSimTime) {
      this.clearTransient(engine);
    }
    this.lastSimTime = engine.simTime;

    for (const ex of engine.explosions) {
      if (this.seenExplosions.has(ex)) continue;
      this.seenExplosions.add(ex);
      this.shake = Math.max(this.shake, 6);
      this.flash = Math.max(this.flash, 0.08);

      for (const p of engine.players) {
        if (
          p.z <= 76 &&
          Math.hypot(p.pos.x - ex.pos.x, p.pos.y - ex.pos.y) <= ex.radius + p.radius
        ) {
          this.texts.push({
            worldX: p.pos.x,
            worldY: p.z + 76,
            worldZ: p.pos.y,
            vx: 0,
            text: SPLASH_WORDS[Math.floor(Math.random() * SPLASH_WORDS.length)],
            color: '#7fd4ff',
            life: 0,
            max: 1.2,
            comic: true,
          });
        }
      }
    }

    for (const p of engine.players) {
      // Smoothly lift overhead HP/Energy bar above the cat's 3D Fire Crown / Shield Halo so they never overlap
      const targetLift =
        p.hp > 0 && p.activeBuff && p.buffTimer > 0
          ? p.activeBuff === 'zoomies'
            ? 24
            : 20
          : 0;
      this.buffBarLift[p.id] +=
        (targetLift - this.buffBarLift[p.id]) * Math.min(1, dt * 14);

      const lost = this.prevHp[p.id] - p.hp;
      if (lost > 0.01) {
        this.texts.push({
          worldX: p.pos.x,
          worldY: p.z + 58,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 40,
          text: `-${Math.round(lost)}`,
          color: lost >= 20 ? '#ffd166' : '#ffffff',
          life: 0,
          max: 0.95,
        });
        if (Math.random() < 0.5 && p.hp > 0) {
          this.texts.push({
            worldX: p.pos.x + (Math.random() - 0.5) * 20,
            worldY: p.z + 70,
            worldZ: p.pos.y,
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
      this.prevHp[p.id] = p.hp;

      // Occasional cute "MLEM!" / "NOM~" bubble while licking a treat stick
      this.lickWordCooldown[p.id] = Math.max(0, this.lickWordCooldown[p.id] - simDt);
      if (p.isEating) {
        this.hasEatenTreatOnce = true;
      }
      if (p.isEating && this.lickWordCooldown[p.id] <= 0) {
        this.lickWordCooldown[p.id] = 1.15 + Math.random() * 0.65;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 16,
          worldY: 56,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 18,
          text: LICK_WORDS[Math.floor(Math.random() * LICK_WORDS.length)],
          color: '#2eb872',
          life: 0,
          max: 0.85,
          comic: true,
        });
      }
    }

    for (const cl of engine.clashes) {
      if (this.seenClashes.has(cl)) continue;
      this.seenClashes.add(cl);
      this.shake = Math.max(this.shake, 5.5);
      this.flash = Math.max(this.flash, 0.06);
      this.texts.push({
        worldX: cl.pos.x,
        worldY: cl.z + 44,
        worldZ: cl.pos.y,
        vx: 0,
        text: CLASH_WORDS[Math.floor(Math.random() * CLASH_WORDS.length)],
        color: '#ffe066',
        life: 0,
        max: 0.95,
        comic: true,
      });
    }

    // Pop a crisp "RIP!" / "OPEN!" bubble when a cat tears open a sealed treat stick
    for (const treat of engine.treats) {
      if (treat.opened && !this.seenOpenedTreats.has(treat)) {
        this.seenOpenedTreats.add(treat);
        this.hasOpenedTreatOnce = true;
        this.texts.push({
          worldX: treat.pos.x,
          worldY: 34,
          worldZ: treat.pos.y,
          vx: 0,
          text: 'RIP! YUM!',
          color: '#ff924c',
          life: 0,
          max: 0.9,
          comic: true,
        });
      }
    }

    // Pop callouts for broken mystery boxes & shattered table/sofa props
    for (const ev of engine.propBreakEvents) {
      if (this.seenPropBreaks.has(ev)) continue;
      this.seenPropBreaks.add(ev);
      if (ev.kind === 'box') this.hasBrokenBoxOnce = true;
      else this.hasPushedPropOnce = true;
      this.shake = Math.max(this.shake, ev.kind === 'box' ? 3.2 : 4.2);

      const breakText = ev.droppedTome
        ? 'MEOWGIC TOME!'
        : ev.kind === 'water-cup'
          ? 'SPLASH! CRASH!'
          : ev.kind === 'remote'
            ? 'SMASH!'
            : ev.kind === 'coffee-mug'
              ? 'CRASH!'
              : 'CRUNCH!';
      const breakColor = ev.droppedTome
        ? '#9333ea'
        : ev.kind === 'water-cup'
          ? '#0284c7'
          : '#d97706';
      this.texts.push({
        worldX: ev.pos.x,
        worldY: ev.z + 36,
        worldZ: ev.pos.y,
        vx: 0,
        text: breakText,
        color: breakColor,
        life: 0,
        max: ev.droppedTome ? 1.15 : 0.85,
        comic: true,
      });
    }

    // Brief golden flash when a cat absorbs a Meowgic Tome (status is shown purely visually via 3D aura!)
    for (const ev of engine.buffPickupEvents) {
      if (this.seenBuffPickups.has(ev)) continue;
      this.seenBuffPickups.add(ev);
      this.flash = Math.max(this.flash, 0.14);
    }

    // Pop crisp immunity callout when Nine Lives Shield blocks an incoming hit
    for (const ev of engine.shieldBlockEvents) {
      if (this.seenShieldBlocks.has(ev)) continue;
      this.seenShieldBlocks.add(ev);
      this.texts.push({
        worldX: ev.pos.x + (Math.random() - 0.5) * 14,
        worldY: ev.z + 64,
        worldZ: ev.pos.y,
        vx: (Math.random() - 0.5) * 20,
        text: SHIELD_WORDS[Math.floor(Math.random() * SHIELD_WORDS.length)],
        color: '#0284c7',
        life: 0,
        max: 0.85,
        comic: true,
      });
    }

    this.shake *= Math.exp(-dt * 13);
    if (this.shake < 0.05) this.shake = 0;
    this.flash = Math.max(0, this.flash - dt * 3);

    for (const t of this.texts) {
      t.life += simDt;
      t.worldY += simDt * 46;
      t.worldX += t.vx * simDt;
    }
    this.texts = this.texts.filter((t) => t.life < t.max);
  }

  public draw(
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    view: View,
    sitAmounts?: [number, number]
  ): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const s = view.s;
    const cfg = engine.config;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // 1. Overhead HP bars, P1/P2 badges, and toy spring cooldown dials
    // projected from each cat's 3D head-top position (gliding up cleanly when sitting upright)!
    for (const p of engine.players) {
      const sit = sitAmounts ? sitAmounts[p.id] : 0;
      const baseOverhead =
        p.hp <= 0 ? 42 : p.breed === 'milky' ? 78 + 8 * sit : 64 + 10 * sit;
      const overheadHeight = p.z + baseOverhead + this.buffBarLift[p.id];
      const screen = cameraRig.projectWorldToScreen(
        p.pos.x,
        overheadHeight,
        p.pos.y,
        cw,
        ch
      );

      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.scale(s, s);

      const barW = 46;
      const barH = 6;
      const enBarH = 3.5;
      const barGap = 1.8;
      const totalH = barH + barGap + enBarH;
      const ratio = clamp01(p.hp / Math.max(1, cfg.maxHp));
      const energyRatio = clamp01(p.energy / MAX_ENERGY);

      ctx.fillStyle = 'rgba(14, 16, 26, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-barW / 2 - 1.5, -1.5, barW + 3, totalH + 3, 4);
      ctx.fill();

      // HP bar (top)
      if (ratio > 0) {
        const g = ctx.createLinearGradient(0, 0, 0, barH);
        const base = ratio > 0.35 ? p.color : '#ffbe0b';
        g.addColorStop(0, rgbaFromColor(base, 1));
        g.addColorStop(1, rgbaFromColor(base, 0.7));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(-barW / 2, 0, barW * ratio, barH, 3);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(-barW / 2 + 1, 0.8, Math.max(0, barW * ratio - 2), 1.4);
      }

      // Energy bar (directly below HP)
      const enY = barH + barGap;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.beginPath();
      ctx.roundRect(-barW / 2, enY, barW, enBarH, 2);
      ctx.fill();

      if (energyRatio > 0) {
        const enColor = p.isEating
          ? '#a9f5bb'
          : energyRatio > 0.5
            ? '#52e3a1'
            : energyRatio > 0.25
              ? '#ffd166'
              : '#ff7b54';
        ctx.fillStyle = enColor;
        ctx.beginPath();
        ctx.roundRect(-barW / 2, enY, barW * energyRatio, enBarH, 2);
        ctx.fill();
      }

      // Player tag ("P1" / "P2")
      ctx.font = '800 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(14,16,26,0.9)';
      const tag = p.id === 0 ? 'P1' : 'P2';
      ctx.strokeText(tag, -barW / 2 - 4, totalH / 2);
      ctx.fillStyle = p.color;
      ctx.fillText(tag, -barW / 2 - 4, totalH / 2);

      // Toy spring & Dash cooldown dials
      if (p.hp > 0) {
        this.drawCooldownDial(
          ctx,
          barW / 2 + 7,
          totalH / 2 - 0.5,
          p.dartCooldownTimer / Math.max(0.01, cfg.dartCooldown),
          p.accentColor
        );
        if (cfg.dashEnabled) {
          this.drawCooldownDial(
            ctx,
            barW / 2 + 18,
            totalH / 2 - 0.5,
            p.dashCooldownTimer / Math.max(0.01, cfg.dashCooldown),
            '#72efdd'
          );
        }
      }

      ctx.restore();
    }

    // Opening-round beginner hints only appear during the first 5 seconds, fading out cleanly!
    const OPENING_HINT_DURATION = 5.0;
    const hintAlpha =
      engine.simTime < OPENING_HINT_DURATION
        ? clamp01((OPENING_HINT_DURATION - engine.simTime) / 0.8)
        : 0;

    // 1b. Floor cat treat stick food-remaining bars (placed below the stick so licking stays unobstructed)
    //     & opening-round hints that disappear after 5 seconds
    for (const treat of engine.treats) {
      const screen = cameraRig.projectWorldToScreen(
        treat.pos.x,
        0,
        treat.pos.y,
        cw,
        ch
      );

      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.scale(s, s);

      if (treat.opened) {
        const tw = 28;
        const th = 3.8;
        const barY = 16; // Below the stick on screen so the cat's licking head & tongue stay completely visible
        const amt = clamp01(treat.amount / Math.max(1, treat.maxAmount));
        ctx.fillStyle = 'rgba(14, 16, 26, 0.82)';
        ctx.beginPath();
        ctx.roundRect(-tw / 2 - 1.2, barY - 1.2, tw + 2.4, th + 2.4, 3);
        ctx.fill();

        const barCol =
          treat.flavor === 'salmon'
            ? '#ff9e80'
            : treat.flavor === 'tuna'
              ? '#f7a19a'
              : '#ffd166';
        if (amt > 0) {
          ctx.fillStyle = treat.activeEaters > 0 ? '#a9f5bb' : barCol;
          ctx.beginPath();
          ctx.roundRect(-tw / 2, barY, tw * amt, th, 2);
          ctx.fill();
        }

        if (hintAlpha > 0 && !this.hasEatenTreatOnce && treat.activeEaters === 0) {
          ctx.globalAlpha = hintAlpha;
          ctx.font = '800 7.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = 'rgba(14,16,26,0.92)';
          ctx.strokeText('HOLD MELEE', 0, barY + th + 3);
          ctx.fillStyle = '#a9f5bb';
          ctx.fillText('HOLD MELEE', 0, barY + th + 3);
        }
      } else if (hintAlpha > 0 && !this.hasOpenedTreatOnce) {
        ctx.globalAlpha = hintAlpha;
        ctx.font = '800 7.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(14,16,26,0.92)';
        ctx.strokeText('SWIPE TO OPEN', 0, 16);
        ctx.fillStyle = '#ffd166';
        ctx.fillText('SWIPE TO OPEN', 0, 16);
      }

      ctx.restore();
    }

    // 1c. Opening-only hints (first 5 seconds) for Breakable Mystery Boxes & Pushable Table/Sofa Props
    if (hintAlpha > 0) {
      if (!this.hasBrokenBoxOnce) {
        for (const box of engine.boxes) {
          const screen = cameraRig.projectWorldToScreen(box.pos.x, 0, box.pos.y, cw, ch);
          ctx.save();
          ctx.globalAlpha = hintAlpha;
          ctx.translate(screen.x, screen.y);
          ctx.scale(s, s);
          ctx.font = '800 7.4px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = 'rgba(14,16,26,0.92)';
          ctx.strokeText('ATTACK TO BREAK', 0, 18);
          ctx.fillStyle = '#ffe566';
          ctx.fillText('ATTACK TO BREAK', 0, 18);
          ctx.restore();
        }
      }

      if (!this.hasPushedPropOnce) {
        for (const prop of engine.pushableProps) {
          if (prop.state !== 'on-surface') continue;
          const screen = cameraRig.projectWorldToScreen(
            prop.pos.x,
            prop.z + 22,
            prop.pos.y,
            cw,
            ch
          );
          ctx.save();
          ctx.globalAlpha = hintAlpha;
          ctx.translate(screen.x, screen.y);
          ctx.scale(s, s);
          ctx.font = '800 7.2px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = 'rgba(14,16,26,0.92)';
          ctx.strokeText('MELEE TO PUSH OFF', 0, -4);
          ctx.fillStyle = '#7ce8ff';
          ctx.fillText('MELEE TO PUSH OFF', 0, -4);
          ctx.restore();
        }
      }
    }

    // 2. Floating damage numbers & comic hit speech bubbles projected from 3D
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const screen = cameraRig.projectWorldToScreen(
        t.worldX,
        t.worldY,
        t.worldZ,
        cw,
        ch
      );
      const k = t.life / t.max;
      const pop =
        k < 0.15
          ? 0.6 + (k / 0.15) * 0.6
          : 1.2 - Math.min(0.2, (k - 0.15) * 0.4);

      ctx.save();
      ctx.globalAlpha = 1 - Math.max(0, (k - 0.6) / 0.4);
      ctx.translate(screen.x, screen.y);
      ctx.scale(s * pop, s * pop);

      if (t.comic) {
        ctx.rotate(Math.sin(t.worldX) * 0.12);
        ctx.font =
          '900 11px "Comic Sans MS", "Chalkboard SE", -apple-system, sans-serif';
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
        ctx.fillStyle =
          t.color === '#ffffff'
            ? '#ff4d6d'
            : t.color === '#7fd4ff'
              ? '#1f8fe0'
              : t.color;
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

    // 3. Soft vignette, splash flash, and round-start "FIGHT!" banner
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const maxDim = Math.max(cw, ch);
    const vig = ctx.createRadialGradient(
      cw / 2,
      ch / 2,
      maxDim * 0.38,
      cw / 2,
      ch / 2,
      maxDim * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.26)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cw, ch);

    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 235, 200, ${this.flash * 0.25})`;
      ctx.fillRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = 'source-over';
    }

    const t = engine.simTime;
    if (engine.winnerId === null && t < 1.4) {
      const scale = t < 0.22 ? 2.2 - (t / 0.22) * 1.2 : 1;
      const alpha =
        t > 0.95 ? 1 - (t - 0.95) / 0.45 : Math.min(1, t / 0.1 + 0.2);
      const size = Math.round(s * 64);
      ctx.save();
      ctx.globalAlpha = clamp01(alpha);
      ctx.translate(cw / 2, ch * 0.44);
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

  private drawCooldownDial(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    remaining: number,
    color: string
  ): void {
    const r = 4;
    const ready = remaining <= 0;
    ctx.fillStyle = 'rgba(14,16,26,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, r + 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ready ? color : rgbaFromColor(color, 0.85);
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

  public dispose(): void {
    this.canvas.remove();
  }
}
