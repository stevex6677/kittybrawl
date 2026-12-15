import { BATH, waterCharge } from '../bathroom';
import { SNOW_BACKYARD } from '../snowBackyard';
import { WATERPARK } from '../waterpark';
import { sampleSeesawArc } from '../treehouse';
import { atPlateRack, DISH_REFILL_TIME, heldDish, itemImpactRadius, nearestKitchenItem, nearestOpenedCan, RACK_CAPACITY } from '../kitchenItems';
import { BOUNDARY_HP_PERCENT_PER_SECOND, getElevationRangeMult, outsideArena } from '../arena';
import { ENERGY_PENALTY_START_FRAC, GameEngine, SPRING_CRUISE_HEIGHT, SPRING_MAX_CARRY } from '../engine';
import { BREEDS } from '../render/cat';
import { getSideColor } from '../ui/players';
import { View } from '../render/view';
import {
  BuffPickupEvent,
  ClashEffect,
  ExplosionEffect,
  FoodNoticeEvent,
  MAX_PLAYERS,
  PlayerState,
  PropBreakEvent,
  ShieldBlockEvent,
  SpaceHeaterEntity,
  TreatStickEntity,
  YowlWave,
} from '../types';
import {
  HISSTERIA,
  peePuddleSize,
  SCARE_PEE,
  SKILL_METER_MAX,
  laserBeats,
  overheadHeightScale,
  SKILL_NAMES,
  skillForBreed,
} from '../skills';
import { HairballEntity } from '../types';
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
const HEAL_WORDS = ['PURR~', 'LICK~', 'GROOM~', 'COZY!'];
const WARM_WORDS = ['TOASTY~', 'SO WARM~', 'COZY~', 'SUNNY~'];
const CRUNCH_WORDS = ['CRONCH!', 'NOM NOM!', 'MUNCH!', 'YUM!'];
const FEEDER_DROP_WORDS = ['DINNER TIME!', 'KIBBLE DROP!', 'DING! FOOD!'];
const CLASH_WORDS = ['CLASH!', 'PARRY!', 'CLANG!'];
const SCARED_WORDS = ['EEK!', 'YIKES!', 'MEEP!', 'AAAH!', 'NOT AGAIN!', 'OOPS...'];
const PEE_WORDS = ['PSSSHH~', 'TINKLE~', 'SPRITZ!', 'DRIP DRIP'];
const EW_WORDS = ['EW!', 'GROSS!', 'ICK!', 'MY PAWS!', 'IT\u2019S WARM?!', 'STINKY!'];
const HISSED_WORDS = ['WHA?!', 'HUH?!', 'RUDE!', '@#$%!', 'MY EARS!', 'SO MEAN!'];
const CONFUSED_WORDS = ['WRONG WAY!', 'WHICH WAY?!', 'UP IS DOWN?!', 'HUH??', 'LEFT IS RIGHT?!', 'WHEEE?'];
const CONFUSED_COLOR = '#8b5cf6';
const BONK_WORDS = ['BONK!', 'THWACK!', 'WHAP!', 'CARDBOARD?!', 'SMACK!', 'OOF!'];
const BUNNY_KICK_WORDS = ['THUMP!', 'KICK!', 'MY BELLY!', 'STOP!!', 'BUNNY FEET!', 'OW OW OW!'];
const BUNNY_WHIFF_WORDS = ['AIR KICK?!', 'GREEBLES?!', 'WHIFF!'];
const HOOKED_WORDS = ['RED DOT!!', 'MUST. CATCH.', 'EK-EK-EK!', '*CHATTERS*', 'MINE!!', 'GOTTA GET IT!'];
const LASER_FREE_WORDS = ['SNAP OUT OF IT!', 'NOT FALLING FOR IT!', 'WAIT, WHAT?!', 'I\u2019M FREE!', 'NICE TRY!'];
const LASER_CRASH_WORDS = ['BONK!', 'WALL?!', 'SPLAT!', 'OOF!', 'WORTH IT!', 'WHO PUT THAT THERE?!'];
const LASER_LOST_WORDS = ['WHERE\u2019D IT GO?!', '???', 'IT WAS RIGHT THERE!', 'HUH?!'];
const LASER_POUNCE_WORDS = ['GOTCHA!', '\u2026MISSED?!', 'POUNCE!', 'GOT IT! \u2026NOPE.'];

const PEE_TEXT_COLOR = '#c99700';
const PEE_NUMBER_COLOR = '#f7d038';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Transparent 2D canvas layered over the 3D WebGL view.
 * Draws overhead HP bars, P1/P2 tags, toy-spring cooldown dials, floating
 * damage numbers, comic speech bubbles ("HISS!", "SPLOOSH!"), and the
 * round-start "FIGHT!" banner, projected directly from 3D world positions.
 */
export class Overlay2DHud {
  public readonly canvas: HTMLCanvasElement;
  public showTelemetry = false;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly prevBoundaryDamage = new Float64Array(MAX_PLAYERS);
  private prevHp: number[] = Array.from({ length: MAX_PLAYERS }, () => 100);
  private texts: FloatText3D[] = [];
  private seenExplosions = new WeakSet<ExplosionEffect>();
  private seenClashes = new WeakSet<ClashEffect>();
  private seenOpenedTreats = new WeakSet<TreatStickEntity>();
  private seenBuffPickups = new WeakSet<BuffPickupEvent>();
  private seenPropBreaks = new WeakSet<PropBreakEvent>();
  private seenYowlWaves = new WeakSet<YowlWave>();
  private seenShieldBlocks = new WeakSet<ShieldBlockEvent>();
  private seenFoodNotices = new WeakSet<FoodNoticeEvent>();
  private hasOpenedTreatOnce = false;
  private hasEatenTreatOnce = false;
  private hasEatenFeederOnce = false;
  private hasBrokenBoxOnce = false;
  private hasPushedPropOnce = false;
  private lastFeederDispenseCount = 0;
  private feederHintTimer = 0;
  private lickWordCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private healWordCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private warmWordCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private healAccum: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private readonly buffBarLift = new Float32Array(MAX_PLAYERS);
  /** Smooth 0..1 visibility for the contextual Energy bar (shown when < 60%, eating, or actively recovering energy) */
  private energyBarVis: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private prevEnergy: number[] = Array.from({ length: MAX_PLAYERS }, () => 100);
  private energyGainTimer: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastSimTime = 0;
  /** Pee damage is shown separately: small yellow numbers in batches, no shake */
  private prevPeeDamage: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private peeDamageAccum: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private ewCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastPeeCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private wasScared: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private lastHissedCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastBonkedCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastBunnyKickCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastBunnyLaunchCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastBunnyWhiffCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastLaserHook: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastLaserFree: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastLaserCrash: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastLaserPounce: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private wasLaserLost: boolean[] = Array.from({ length: MAX_PLAYERS }, () => false);
  private lastRoombaBumpCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private lastRoombaZapCount: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);
  private seenSlamWaves = new Set<number>();
  private confusedWordCooldown: number[] = Array.from({ length: MAX_PLAYERS }, () => 0);

  public shake = 0;
  private flash = 0;
  /** 0..1 smoothed "a storm is raging" amount (fur cloud + dim) */
  private stormBlend = 0;
  private seenHairballLandings = new WeakSet<HairballEntity>();
  private seenSpaceHeaters = new WeakSet<SpaceHeaterEntity>();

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
    this.prevHp = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.hp ?? 100);
    this.prevEnergy = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.energy ?? 100);
    this.energyGainTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    for (const p of engine.players) this.prevBoundaryDamage[p.id] = p.boundaryDamageTotal;
    this.syncPeeState(engine);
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
    for (const ev of engine.foodNoticeEvents) {
      this.seenFoodNotices.add(ev);
    }
    for (const h of engine.spaceHeaters) {
      this.seenSpaceHeaters.add(h);
    }
    this.lastFeederDispenseCount = engine.feeder?.dispenseCount ?? 0;
  }

  public clearTransient(engine: GameEngine): void {
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
    this.stormBlend = 0;
    this.lickWordCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.healWordCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.warmWordCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.healAccum = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.buffBarLift.fill(0);
    this.energyBarVis = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.prevHp = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.hp ?? 100);
    this.prevEnergy = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.energy ?? 100);
    this.energyGainTimer = Array.from({ length: MAX_PLAYERS }, () => 0);
    for (const p of engine.players) this.prevBoundaryDamage[p.id] = p.boundaryDamageTotal;
    this.syncPeeState(engine);
    this.peeDamageAccum = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.ewCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.confusedWordCooldown = Array.from({ length: MAX_PLAYERS }, () => 0);
    this.lastFeederDispenseCount = engine.feeder?.dispenseCount ?? 0;
    this.feederHintTimer = 0;
  }

  private syncPeeState(engine: GameEngine): void {
    this.prevPeeDamage = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.peeDamageTotal ?? 0);
    this.lastPeeCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.peeCount ?? 0);
    this.wasScared = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.skillActive === 'scare-pee');
    this.lastHissedCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.hissedCount ?? 0);
    this.lastBonkedCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.bonkedCount ?? 0);
    this.lastBunnyKickCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.bunnyKickCount ?? 0);
    this.lastBunnyLaunchCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.bunnyKickLaunchCount ?? 0);
    this.lastBunnyWhiffCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.bunnyKickWhiffCount ?? 0);
    this.seenSlamWaves = new Set(engine.slamWaves.map((w) => w.id));
    this.lastLaserHook = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.laserHookCount ?? 0);
    this.lastLaserFree = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.laserFreeCount ?? 0);
    this.lastLaserCrash = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.laserCrashCount ?? 0);
    this.lastLaserPounce = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.laserPounceCount ?? 0);
    this.wasLaserLost = Array.from({ length: MAX_PLAYERS }, (_, i) => (engine.players[i]?.laserLostTimer ?? 0) > 0);
    this.lastRoombaBumpCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.roombaBumpCount ?? 0);
    this.lastRoombaZapCount = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.roombaZapCount ?? 0);
  }

  /** Momo's Roomba Ride comic callouts on bumper rams and water-balloon short-circuits. */
  private updateRoombaEvents(engine: GameEngine): void {
    const bumpWords = ['BEEP-BOOP!', 'BONK!', 'HONK!', 'SWEEP!'];
    for (const p of engine.players) {
      if (p.roombaBumpCount > this.lastRoombaBumpCount[p.id]) {
        this.lastRoombaBumpCount[p.id] = p.roombaBumpCount;
        this.shake = Math.max(this.shake, 4.5);
        this.texts.push({
          worldX: p.pos.x + Math.cos(p.facingAngle) * 24,
          worldY: p.z + 64,
          worldZ: p.pos.y + Math.sin(p.facingAngle) * 24,
          vx: (Math.random() - 0.5) * 20,
          text: this.pick(bumpWords),
          color: '#6ef7e4',
          life: 0,
          max: 0.85,
          comic: true,
        });
      }
      if (p.roombaZapCount > this.lastRoombaZapCount[p.id]) {
        this.lastRoombaZapCount[p.id] = p.roombaZapCount;
        this.shake = Math.max(this.shake, 7.5);
        this.texts.push({
          worldX: p.pos.x,
          worldY: p.z + 78,
          worldZ: p.pos.y,
          vx: 0,
          text: 'SHORT CIRCUIT!',
          color: '#fde047',
          life: 0,
          max: 1.15,
          comic: true,
        });
      }
    }
  }

  /** Comic callouts for the red dot: hooked, crashed, pounced, mashed free, lost it. */
  private updateLaserEvents(engine: GameEngine): void {
    for (const p of engine.players) {
      let words: { list: readonly string[]; color: string; big?: boolean } | null = null;
      if (p.laserCrashCount > this.lastLaserCrash[p.id]) {
        words = { list: LASER_CRASH_WORDS, color: '#ffe066', big: true };
        this.shake = Math.max(this.shake, 6);
      } else if (p.laserHookCount > this.lastLaserHook[p.id]) {
        words = { list: HOOKED_WORDS, color: '#ff5a6a' };
      } else if (p.laserFreeCount > this.lastLaserFree[p.id]) {
        words = { list: LASER_FREE_WORDS, color: '#ffffff' };
      } else if (p.laserLostTimer > 0 && !this.wasLaserLost[p.id]) {
        words = { list: LASER_LOST_WORDS, color: '#c4b5fd' };
      } else if (p.laserPounceCount > this.lastLaserPounce[p.id] && p.laserPounceCount % 2 === 1) {
        words = { list: LASER_POUNCE_WORDS, color: '#ffb3ba' };
      }
      this.lastLaserCrash[p.id] = p.laserCrashCount;
      this.lastLaserHook[p.id] = p.laserHookCount;
      this.lastLaserFree[p.id] = p.laserFreeCount;
      this.lastLaserPounce[p.id] = p.laserPounceCount;
      this.wasLaserLost[p.id] = p.laserLostTimer > 0;
      if (!words || p.hp <= 0) continue;
      this.texts.push({
        worldX: p.pos.x + (Math.random() - 0.5) * 12,
        worldY: p.z + 76,
        worldZ: p.pos.y,
        vx: (Math.random() - 0.5) * 16,
        text: this.pick(words.list),
        color: words.color,
        life: 0,
        max: words.big ? 1.1 : 0.95,
        comic: true,
      });
    }
  }

  /** Movie-night dim: the room darkens a touch so the red dot pops. */
  private drawLaserDim(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number
  ): void {
    const caster = engine.players.find((p) => p.skillActive === 'laser-pointer' && p.hp > 0);
    if (!caster) return;
    const k = laserBeats(caster.skillTimer, caster.skillDuration).dot;
    if (k <= 0.01) return;
    const c = cameraRig.projectWorldToScreen(caster.laserDot.x, caster.laserDotZ, caster.laserDot.y, cw, ch);
    const e = cameraRig.projectWorldToScreen(caster.laserDot.x + 160, caster.laserDotZ, caster.laserDot.y, cw, ch);
    const r = Math.max(10, Math.abs(e.x - c.x));
    const g = ctx.createRadialGradient(c.x, c.y, r * 0.3, c.x, c.y, r * 4);
    g.addColorStop(0, 'rgba(10, 4, 18, 0)');
    g.addColorStop(1, `rgba(10, 4, 18, ${0.32 * k})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }

  /** Yolo's Shadow Clones: smoothly dims the entire room into midnight shadow. */
  private drawShadowDim(
    ctx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    shadowDim: number
  ): void {
    if (shadowDim <= 0.005) return;
    const cx = cw * 0.5;
    const cy = ch * 0.5;
    const outerR = Math.hypot(cx, cy) * 1.05;
    const g = ctx.createRadialGradient(cx, cy, outerR * 0.22, cx, cy, outerR);
    g.addColorStop(0, `rgba(6, 8, 22, ${0.36 * shadowDim})`);
    g.addColorStop(0.65, `rgba(5, 7, 20, ${0.52 * shadowDim})`);
    g.addColorStop(1, `rgba(3, 4, 14, ${0.68 * shadowDim})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }

  private statusHeight(engine: GameEngine, p: PlayerState, sit: number): number {
    // Anchor the whole bathroom HUD to the feet (scaled by breed), independent of pose, equipment and buffs.
    if (p.bath) return p.z + BATH.statusHeight * BREEDS[p.breed].scale;
    const extra = p.kitchenItem && !p.skillActive ? 20 : 0;
    const base = p.hp <= 0 ? 52 : (84 + 10 * sit + extra) * BREEDS[p.breed].scale;
    // Keep the health bar above the plates as the cat approaches the rack.
    const rack = engine.kitchenItems.find(item => item.rackAccess);
    const access = rack?.rackAccess;
    const lift = rack && access
      ? Math.max(0, Math.min(56, 2 * (115 - Math.hypot(p.pos.x - access.x, p.pos.y - access.y)))) *
        Math.min(1, p.z / rack.homeZ)
      : 0;
    return p.z + base * overheadHeightScale(p) + this.buffBarLift[p.id] + lift;
  }

  /**
   * Over every hooked cat: huge dilated hunting eyes tracking the dot (with a red glint), a
   * "MASH!" struggle meter, and orbiting stars while dazed after a crash.
   */
  private drawLaserHooked(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number,
    sitAmounts?: number[]
  ): void {
    const now = performance.now() / 1000;
    for (const p of engine.players) {
      if (p.hp <= 0 || p.laserHookedBy === null) continue;
      const hunter = engine.players[p.laserHookedBy];
      const sit = sitAmounts ? sitAmounts[p.id] : 0;
      const over = this.statusHeight(engine, p, sit);
      const b = cameraRig.projectWorldToScreen(p.pos.x, over, p.pos.y, cw, ch);
      const dz = cameraRig.projectWorldToScreen(hunter.laserDot.x, hunter.laserDotZ, hunter.laserDot.y, cw, ch);
      let lx = dz.x - b.x;
      let ly = dz.y - b.y;
      const ll = Math.hypot(lx, ly) || 1;
      lx /= ll;
      ly /= ll;

      // Dazed: stars circling the head
      if (p.laserDazeTimer > 0) {
        const headY = p.z + 40 * BREEDS[p.breed].scale + 6 * sit;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < 4; i++) {
          const a = now * 6 + (i / 4) * Math.PI * 2;
          const pt = cameraRig.projectWorldToScreen(
            p.pos.x + Math.cos(a) * 24,
            headY + 4,
            p.pos.y + Math.sin(a) * 14,
            cw,
            ch
          );
          const front = Math.sin(a) > 0;
          const size = 13 * s * (front ? 1.1 : 0.8);
          ctx.globalAlpha = front ? 1 : 0.6;
          ctx.font = `900 ${Math.round(size)}px -apple-system, sans-serif`;
          ctx.lineWidth = size * 0.22;
          ctx.strokeStyle = 'rgba(40, 20, 0, 0.85)';
          ctx.strokeText('\u2605', pt.x, pt.y);
          ctx.fillStyle = '#ffe066';
          ctx.fillText('\u2605', pt.x, pt.y);
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(b.x, b.y - 22 * s);
      ctx.scale(s, s);
      // Two big hunting eyes: dilated pupils looking at the dot, a red glint in each
      const pulse = 1 + 0.06 * Math.sin(now * 12 + p.id);
      for (const ex of [-7.5, 7.5]) {
        ctx.save();
        ctx.translate(ex, 0);
        ctx.scale(pulse, pulse);
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.6, 7.6, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#fff6d6';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(30, 10, 10, 0.9)';
        ctx.stroke();
        const px = lx * 1.6;
        const py = ly * 1.6;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#14080a';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px + lx * 1.8, py + ly * 1.8, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ff2d3d';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px - 1.6, py - 2, 1, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }
      // MASH! struggle meter
      const w = 34;
      const y = 12;
      const shake = Math.sin(now * 40) * 0.8 * p.laserStruggle;
      ctx.translate(shake, 0);
      ctx.fillStyle = 'rgba(30, 8, 12, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 1.5, y - 1.5, w + 3, 7, 3.5);
      ctx.fill();
      ctx.fillStyle = p.laserStruggle > 0.7 ? '#ffffff' : '#ff6b78';
      ctx.beginPath();
      ctx.roundRect(-w / 2, y, w * clamp01(p.laserStruggle), 4, 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const blink = 0.75 + 0.25 * Math.sin(now * 14);
      ctx.font = '900 8px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(30, 8, 12, 0.9)';
      ctx.strokeText('MASH!', 0, y + 12);
      ctx.globalAlpha = blink;
      ctx.fillStyle = '#ffd1d6';
      ctx.fillText('MASH!', 0, y + 12);
      ctx.restore();
    }
  }

  /** Rapid comic "THUMP!/MY BELLY!" on each bunny kick, "YEET!" on launch, "AIR KICK?!" on whiff. */
  private updateBunnyKickEvents(engine: GameEngine): void {
    for (const p of engine.players) {
      const victim = p.bunnyKickTarget !== null ? engine.players[p.bunnyKickTarget] : null;
      if (p.bunnyKickCount > this.lastBunnyKickCount[p.id]) {
        const at = victim ?? p;
        // Pop comic callout on every other rapid kick so the screen stays punchy and readable
        if (p.bunnyKickCount % 2 === 1) {
          this.texts.push({
            worldX: at.pos.x + (Math.random() - 0.5) * 26,
            worldY: at.z + 64 + Math.random() * 14,
            worldZ: at.pos.y,
            vx: (Math.random() - 0.5) * 42,
            text: this.pick(BUNNY_KICK_WORDS),
            color: '#7dd3fc',
            life: 0,
            max: 0.78,
            comic: true,
          });
        }
      }
      this.lastBunnyKickCount[p.id] = p.bunnyKickCount;

      if (p.bunnyKickLaunchCount > this.lastBunnyLaunchCount[p.id]) {
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        this.texts.push({
          worldX: p.pos.x + fx * 30,
          worldY: p.z + 72,
          worldZ: p.pos.y + fy * 30,
          vx: fx * 55,
          text: 'YEET!',
          color: '#38bdf8',
          life: 0,
          max: 1.05,
          comic: true,
        });
      }
      this.lastBunnyLaunchCount[p.id] = p.bunnyKickLaunchCount;

      if (p.bunnyKickWhiffCount > this.lastBunnyWhiffCount[p.id]) {
        this.texts.push({
          worldX: p.pos.x,
          worldY: p.z + 68,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 22,
          text: this.pick(BUNNY_WHIFF_WORDS),
          color: '#cbd5e1',
          life: 0,
          max: 0.95,
          comic: true,
        });
      }
      this.lastBunnyWhiffCount[p.id] = p.bunnyKickWhiffCount;
    }
  }

  /** Big comic "BONK!" on every scratcher hit, and "KA-THOOM!" when the slam lands. */
  private updateBonkEvents(engine: GameEngine): void {
    for (const p of engine.players) {
      if (p.bonkedCount > this.lastBonkedCount[p.id]) {
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 14,
          worldY: p.z + 70,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 30,
          text: this.pick(BONK_WORDS),
          color: '#e9b872',
          life: 0,
          max: 0.9,
          comic: true,
        });
      }
      this.lastBonkedCount[p.id] = p.bonkedCount;
    }
    for (const w of engine.slamWaves) {
      if (this.seenSlamWaves.has(w.id)) continue;
      this.seenSlamWaves.add(w.id);
      this.texts.push({
        worldX: w.pos.x,
        worldY: w.z + 40,
        worldZ: w.pos.y,
        vx: 0,
        text: 'KA-THOOM!',
        color: '#ffcf70',
        life: 0,
        max: 1.2,
        comic: true,
      });
    }
  }

  /** "WHA?!" when hissed at, then the odd "WRONG WAY!" while stumbling around reversed. */
  private updateHissEvents(engine: GameEngine, simDt: number): void {
    for (const p of engine.players) {
      if (p.hissedCount > this.lastHissedCount[p.id]) {
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 12,
          worldY: p.z + 78,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 20,
          text: this.pick(HISSED_WORDS),
          color: '#ffffff',
          life: 0,
          max: 1.0,
          comic: true,
        });
        this.confusedWordCooldown[p.id] = 1.4;
      }
      this.lastHissedCount[p.id] = p.hissedCount;

      this.confusedWordCooldown[p.id] = Math.max(0, this.confusedWordCooldown[p.id] - simDt);
      const moving = Math.hypot(p.vel.x, p.vel.y) > 40;
      if (p.reversedTimer > 0.4 && p.hp > 0 && moving && this.confusedWordCooldown[p.id] <= 0) {
        this.confusedWordCooldown[p.id] = 1.7 + Math.random() * 0.9;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 16,
          worldY: p.z + 74,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 18,
          text: this.pick(CONFUSED_WORDS),
          color: CONFUSED_COLOR,
          life: 0,
          max: 0.95,
          comic: true,
        });
      }
    }
  }

  private pick(words: readonly string[]): string {
    return words[Math.floor(Math.random() * words.length)];
  }

  /** Scaredy Pee callouts: "EEK!" on every scare, "EW!" + small yellow numbers for pee damage. */
  private updatePeeEvents(engine: GameEngine, simDt: number): void {
    for (const p of engine.players) {
      const scared = p.skillActive === 'scare-pee';
      if (scared && !this.wasScared[p.id]) {
        this.texts.push({
          worldX: p.pos.x,
          worldY: p.z + 78,
          worldZ: p.pos.y,
          vx: 0,
          text: '!!',
          color: PEE_TEXT_COLOR,
          life: 0,
          max: 0.9,
          comic: true,
        });
      }
      this.wasScared[p.id] = scared;

      if (p.peeCount > this.lastPeeCount[p.id]) {
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 12,
          worldY: p.z + 76,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 20,
          text: this.pick(SCARED_WORDS),
          color: '#ffffff',
          life: 0,
          max: 1.0,
          comic: true,
        });
        const pd = engine.peePuddles.reduce<(typeof engine.peePuddles)[number] | null>(
          (best, cur) => (cur.ownerId === p.id && (!best || cur.timer < best.timer) ? cur : best),
          null
        );
        if (pd) {
          // Off to the far side of the puddle so it doesn't cover Maki
          const dx = pd.pos.x - p.pos.x;
          const dy = pd.pos.y - p.pos.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          this.texts.push({
            worldX: pd.pos.x + (dx / len) * 26,
            worldY: pd.z + 8,
            worldZ: pd.pos.y + (dy / len) * 26,
            vx: (Math.random() - 0.5) * 16,
            text: this.pick(PEE_WORDS),
            color: PEE_TEXT_COLOR,
            life: 0,
            max: 1.1,
            comic: true,
          });
        }
      }
      this.lastPeeCount[p.id] = p.peeCount;

      // Pee damage, batched into readable chunks
      const peeLost = Math.max(0, p.peeDamageTotal - this.prevPeeDamage[p.id]);
      this.prevPeeDamage[p.id] = p.peeDamageTotal;
      this.peeDamageAccum[p.id] += peeLost;
      const soaking = p.peeSoakTimer > 0;
      if (this.peeDamageAccum[p.id] >= 3 || (!soaking && this.peeDamageAccum[p.id] >= 0.5)) {
        const shown = Math.max(1, Math.round(this.peeDamageAccum[p.id]));
        this.peeDamageAccum[p.id] = 0;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 14,
          worldY: p.z + 52,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 24,
          text: `-${shown}`,
          color: PEE_NUMBER_COLOR,
          life: 0,
          max: 0.8,
        });
      }
      this.ewCooldown[p.id] = Math.max(0, this.ewCooldown[p.id] - simDt);
      if (soaking && p.hp > 0 && this.ewCooldown[p.id] <= 0) {
        this.ewCooldown[p.id] = 1.6 + Math.random() * 0.8;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 16,
          worldY: p.z + 70,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 18,
          text: this.pick(EW_WORDS),
          color: '#5d8a1c',
          life: 0,
          max: 0.95,
          comic: true,
        });
      }
    }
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
      // The puffed tail projects highest when running toward the camera.
      const tailLift = 24 + 20 * Math.max(0, Math.sin(p.facingAngle));
      const targetLift = p.hp > 0 && p.zoomiesTimer > 0 ? tailLift : 0;
      this.buffBarLift[p.id] += (targetLift - this.buffBarLift[p.id]) * Math.min(1, dt * 14);

      const energyDelta = p.energy - this.prevEnergy[p.id];
      this.prevEnergy[p.id] = p.energy;
      if (p.hp > 0 && energyDelta > 0.01) {
        this.energyGainTimer[p.id] = 0.7;
      } else {
        this.energyGainTimer[p.id] = Math.max(0, this.energyGainTimer[p.id] - dt);
      }

      const wantEnergyBar =
        p.hp > 0 &&
        (p.energy < p.maxEnergy * ENERGY_PENALTY_START_FRAC ||
          p.isEating ||
          Boolean(p.waterpark?.eatingFish) ||
          this.energyGainTimer[p.id] > 0 ||
          (p.heaterWarmTimer > 0 && p.energy < p.maxEnergy - 0.5));
      this.energyBarVis[p.id] +=
        ((wantEnergyBar ? 1 : 0) - this.energyBarVis[p.id]) * Math.min(1, dt * 12);

      // Pee damage is reported by updatePeeEvents, so leave it out of the hit numbers
      const peeLostNow = Math.max(0, p.peeDamageTotal - this.prevPeeDamage[p.id]);
      const drain = Math.max(0, p.boundaryDamageTotal - this.prevBoundaryDamage[p.id]);
      this.prevBoundaryDamage[p.id] = p.boundaryDamageTotal;
      const lost = this.prevHp[p.id] - p.hp - peeLostNow - drain;
      const beingLicked = engine.players.some(
        (o) => o.isHealing && o.healTargetId === p.id
      );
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
        this.healAccum[p.id] = 0;
      } else if (lost < -0.001) {
        this.healAccum[p.id] += -lost;
        const steadyHeal = p.isHealing || beingLicked || p.heaterWarmTimer > 0;
        if (this.healAccum[p.id] >= 5 || (!steadyHeal && this.healAccum[p.id] >= 1)) {
          const shown = Math.round(this.healAccum[p.id]);
          this.healAccum[p.id] = Math.max(0, this.healAccum[p.id] - shown);
          if (shown > 0) {
            this.texts.push({
              worldX: p.pos.x + (Math.random() - 0.5) * 18,
              worldY: p.z + 58,
              worldZ: p.pos.y,
              vx: (Math.random() - 0.5) * 16,
              text: `+${shown}`,
              color: '#34d399',
              life: 0,
              max: 0.9,
            });
          }
        }
      } else if (!p.isHealing && !beingLicked && p.heaterWarmTimer <= 0 && this.healAccum[p.id] >= 1) {
        const shown = Math.round(this.healAccum[p.id]);
        this.healAccum[p.id] = 0;
        if (shown > 0) {
          this.texts.push({
            worldX: p.pos.x + (Math.random() - 0.5) * 16,
            worldY: p.z + 58,
            worldZ: p.pos.y,
            vx: (Math.random() - 0.5) * 14,
            text: `+${shown}`,
            color: '#34d399',
            life: 0,
            max: 0.9,
          });
        }
      }
      this.prevHp[p.id] = p.hp;

      // Cozy "TOASTY~" / "SO WARM~" bubbles while basking inside Didi's Space Heater circle
      this.warmWordCooldown[p.id] = Math.max(0, this.warmWordCooldown[p.id] - simDt);
      if (p.heaterWarmTimer > 0 && p.hp > 0 && this.warmWordCooldown[p.id] <= 0) {
        this.warmWordCooldown[p.id] = 2.1 + Math.random() * 0.9;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 18,
          worldY: p.z + 66,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 14,
          text: WARM_WORDS[Math.floor(Math.random() * WARM_WORDS.length)],
          color: '#ff9248',
          life: 0,
          max: 0.95,
          comic: true,
        });
      }

      // Cozy "PURR~" / "LICK~" bubbles while grooming (self or a teammate) with a Healing Pack
      this.healWordCooldown[p.id] = Math.max(0, this.healWordCooldown[p.id] - simDt);
      if (p.isHealing && this.healWordCooldown[p.id] <= 0) {
        this.healWordCooldown[p.id] = 1.3 + Math.random() * 0.6;
        const healTarget = p.healTargetId !== null ? engine.players[p.healTargetId] : null;
        const bx = healTarget ? (p.pos.x + healTarget.pos.x) * 0.5 : p.pos.x;
        const by = healTarget ? (p.pos.y + healTarget.pos.y) * 0.5 : p.pos.y;
        const bz = healTarget ? Math.max(p.z, healTarget.z) : p.z;
        this.texts.push({
          worldX: bx + (Math.random() - 0.5) * 18,
          worldY: bz + 64,
          worldZ: by,
          vx: (Math.random() - 0.5) * 14,
          text: HEAL_WORDS[Math.floor(Math.random() * HEAL_WORDS.length)],
          color: '#34d399',
          life: 0,
          max: 0.9,
          comic: true,
        });
      }

      // Occasional cute "MLEM!" / "CRONCH!" bubble while eating a treat stick or feeder bowl
      this.lickWordCooldown[p.id] = Math.max(0, this.lickWordCooldown[p.id] - simDt);
      if (p.isEating) {
        if (p.eatingFeeder) this.hasEatenFeederOnce = true;
        else this.hasEatenTreatOnce = true;
      }
      if (p.isEating && this.lickWordCooldown[p.id] <= 0) {
        this.lickWordCooldown[p.id] = 1.15 + Math.random() * 0.65;
        const words = p.eatingFeeder ? CRUNCH_WORDS : LICK_WORDS;
        this.texts.push({
          worldX: p.pos.x + (Math.random() - 0.5) * 16,
          worldY: 56,
          worldZ: p.pos.y,
          vx: (Math.random() - 0.5) * 18,
          text: words[Math.floor(Math.random() * words.length)],
          color: p.eatingFeeder ? '#f5b74c' : '#2eb872',
          life: 0,
          max: 0.85,
          comic: true,
        });
      }
    }

    this.updatePeeEvents(engine, simDt);
    this.updateHissEvents(engine, simDt);
    this.updateBonkEvents(engine);
    this.updateLaserEvents(engine);
    this.updateRoombaEvents(engine);
    this.updateBunnyKickEvents(engine);

    // Pop a joyful dinner-bell callout whenever the Automatic Feeder starts dispensing food
    this.feederHintTimer = Math.max(0, this.feederHintTimer - simDt);
    if (engine.feeder && engine.feeder.dispenseCount !== this.lastFeederDispenseCount) {
      const increased = engine.feeder.dispenseCount > this.lastFeederDispenseCount;
      this.lastFeederDispenseCount = engine.feeder.dispenseCount;
      if (increased) {
        if (!this.hasEatenFeederOnce) {
          this.feederHintTimer = 5.0;
        }
        this.texts.push({
          worldX: engine.feeder.pos.x,
          worldY: 84,
          worldZ: engine.feeder.pos.y,
          vx: 0,
          text: FEEDER_DROP_WORDS[engine.feeder.dispenseCount % FEEDER_DROP_WORDS.length],
          color: '#ffd166',
          life: 0,
          max: 1.25,
          comic: true,
        });
      }
    }

    // Pop unmistakable "NO FOOD!" / "NO FOOD LEFT!" callouts when trying to eat an empty bowl or finishing food
    for (const ev of engine.foodNoticeEvents) {
      if (this.seenFoodNotices.has(ev)) continue;
      this.seenFoodNotices.add(ev);
      this.texts.push({
        worldX: ev.pos.x,
        worldY: (ev.z ?? 0) + 42,
        worldZ: ev.pos.y,
        vx: (Math.random() - 0.5) * 14,
        text: ev.text,
        color: ev.kind === 'empty' ? '#ff7b89' : '#ffd166',
        life: 0,
        max: 1.05,
        comic: true,
      });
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
    // (Skip ready-to-nibble Cat Grass on Backyard & Treehouse Park.)
    for (const treat of engine.treats) {
      if (treat.opened && !this.seenOpenedTreats.has(treat)) {
        this.seenOpenedTreats.add(treat);
        if (!engine.arena.backyard && !engine.arena.treehouse) {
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
    }

    // Pop callouts for broken mystery boxes & shattered table/sofa props:
    // - If a buff was granted directly, buffPickupEvents displays the celebratory buff banner above the cat.
    // - If unlucky (no buff rolled), show a playful cat-themed "unlucky" comic callout!
    const UNLUCKY_BOX_QUIPS = [
      'UNLUCKY! 😿',
      'EMPTY BOX...',
      'JUST LINT!',
      'PAW LUCK!',
      'NOPE! 😿',
      'MEOW-CH!',
    ];
    const UNLUCKY_PROP_QUIPS = [
      'UNLUCKY! 😿',
      'JUST MESS!',
      'PURE CHAOS!',
      'PAW LUCK!',
      'NOPE! 😿',
      'WORTH IT?',
    ];
    for (const ev of engine.propBreakEvents) {
      if (this.seenPropBreaks.has(ev)) continue;
      this.seenPropBreaks.add(ev);
      if (ev.kind === 'box') this.hasBrokenBoxOnce = true;
      else this.hasPushedPropOnce = true;
      this.shake = Math.max(this.shake, ev.kind === 'box' ? 3.2 : 4.2);

      if (!ev.grantedBuff) {
        const quips = ev.kind === 'box' ? UNLUCKY_BOX_QUIPS : UNLUCKY_PROP_QUIPS;
        const text = quips[ev.id % quips.length];
        this.texts.push({
          worldX: ev.pos.x,
          worldY: ev.z + 40,
          worldZ: ev.pos.y,
          vx: 0,
          text,
          color: '#cbd5e1',
          life: 0,
          max: 1.15,
          comic: true,
        });
      }
    }

    // Celebratory flash & crisp comic callout whenever a cat receives a power-up buff
    for (const ev of engine.buffPickupEvents) {
      if (this.seenBuffPickups.has(ev)) continue;
      this.seenBuffPickups.add(ev);
      this.flash = Math.max(this.flash, 0.14);
      const buffMeta: Record<typeof ev.buff, { text: string; color: string }> = {
        zoomies: { text: '⚡ ZOOMIES!', color: '#ff9f1c' },
        'nine-lives': { text: '🛡️ NINE LIVES!', color: '#38bdf8' },
        'healing-pack': { text: '✚ HEAL PACK!', color: '#34d399' },
      };
      const meta = buffMeta[ev.buff];
      this.texts.push({
        worldX: ev.pos.x,
        worldY: ev.z + 64,
        worldZ: ev.pos.y,
        vx: 0,
        text: meta.text,
        color: meta.color,
        life: 0,
        max: 1.2,
        comic: true,
      });
    }

    // Pico's Zoomies Yowl ("老吴老吴"): pop comic vibrato callouts + rally flash & shake
    for (const w of engine.yowlWaves) {
      if (this.seenYowlWaves.has(w)) continue;
      this.seenYowlWaves.add(w);
      if (w.rally) {
        this.flash = Math.max(this.flash, 0.22);
        this.shake = Math.max(this.shake, 8.5);
        this.texts.push({
          worldX: w.pos.x,
          worldY: w.z + 78,
          worldZ: w.pos.y,
          vx: 0,
          text: '老吴——!!',
          color: '#ff6b00',
          life: 0,
          max: 1.05,
          comic: true,
        });
        this.texts.push({
          worldX: w.pos.x,
          worldY: w.z + 52,
          worldZ: w.pos.y,
          vx: 0,
          text: '⚡ TEAM ZOOMIES!',
          color: '#ffbe0b',
          life: 0,
          max: 1.2,
          comic: true,
        });
      } else {
        this.texts.push({
          worldX: w.pos.x + (Math.random() - 0.5) * 10,
          worldY: w.z + 68,
          worldZ: w.pos.y,
          vx: (Math.random() - 0.5) * 14,
          text: '老吴~!',
          color: '#ff9f1c',
          life: 0,
          max: 0.72,
          comic: true,
        });
      }
    }

    // Didi's Space Heater ("小太阳"): crisp switch-on callout when placed on the floor
    for (const h of engine.spaceHeaters) {
      if (this.seenSpaceHeaters.has(h)) continue;
      this.seenSpaceHeaters.add(h);
      this.texts.push({
        worldX: h.pos.x,
        worldY: h.z + 44,
        worldZ: h.pos.y,
        vx: 0,
        text: 'CLICK! ☀️',
        color: '#ff7b3a',
        life: 0,
        max: 1.05,
        comic: true,
      });
    }

    // Show mitigation alongside the actual HP loss.
    for (const ev of engine.shieldBlockEvents) {
      if (this.seenShieldBlocks.has(ev)) continue;
      this.seenShieldBlocks.add(ev);
      this.texts.push({
        worldX: ev.pos.x + (Math.random() - 0.5) * 14,
        worldY: ev.z + 88,
        worldZ: ev.pos.y,
        vx: (Math.random() - 0.5) * 20,
        text: '½ DMG',
        color: '#0284c7',
        life: 0,
        max: 0.85,
        comic: true,
      });
    }

    this.shake *= Math.exp(-dt * 13);
    if (this.shake < 0.05) this.shake = 0;
    this.flash = Math.max(0, this.flash - dt * 3);

    // Hairball impacts: a thud of shake for hits and a big one for the mega hairball
    for (const hb of engine.hairballs) {
      if (!hb.landed || this.seenHairballLandings.has(hb)) continue;
      this.seenHairballLandings.add(hb);
      if (hb.mega) this.shake = Math.max(this.shake, 7.5);
      else this.shake = Math.max(this.shake, 1.2);
    }
    const storming =
      engine.players.some((p) => p.skillActive === 'hairball-storm') ||
      engine.hairballs.some((hb) => !hb.landed);
    this.stormBlend += ((storming ? 1 : 0) - this.stormBlend) * (1 - Math.exp(-dt * (storming ? 3 : 1.6)));
    if (this.stormBlend < 0.002) this.stormBlend = 0;

    for (const t of this.texts) {
      t.life += simDt;
      t.worldY += simDt * 46;
      t.worldX += t.vx * simDt;
    }
    this.texts = this.texts.filter((t) => t.life < t.max);
  }

  private drawSpringGuide(
    engine: GameEngine, p: PlayerState, camera: ObliqueOrthoCameraRig, scale: number
  ): void {
    const ctx = this.ctx;
    if (engine.arena.waterpark) {
      const g = engine.waterParkGunGuide(p);
      if (!g) return;
      const z = p.z + 14;
      const start = camera.projectWorldToScreen(g.origin.x, z, g.origin.y, this.canvas.width, this.canvas.height);
      const end = camera.projectWorldToScreen(g.end.x, z, g.end.y, this.canvas.width, this.canvas.height);
      const unit = Math.max(0.75, scale);
      const full = g.charge >= 1;
      const locked = g.locked;
      ctx.save();
      ctx.lineCap = 'round';
      // Soft outer hydro glow
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.lineWidth = (8.5 + g.charge * 8) * unit;
      ctx.strokeStyle = full
        ? '#00d4ff73'
        : locked
          ? '#ffd16648'
          : '#009bda36';
      ctx.stroke();

      // High-contrast navy under-stroke + crisp dashed sightline (always readable over turquoise water!)
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.setLineDash([9 * unit, 6 * unit]);
      ctx.lineWidth = (4.2 + g.charge * 2.0) * unit;
      ctx.strokeStyle = locked ? '#7a2e0acc' : '#075d90cc';
      ctx.stroke();
      ctx.lineWidth = (2.0 + g.charge * 1.3) * unit;
      ctx.strokeStyle = full ? '#ffffff' : locked ? '#ffe680' : '#b8fbff';
      ctx.stroke();
      ctx.setLineDash([]);

      // Target reticle at exact impact point (highlights golden-coral when lined up on an enemy boat/mine!)
      const retR = (8.5 + g.charge * 2.5) * unit;
      ctx.beginPath();
      ctx.arc(end.x, end.y, retR, 0, Math.PI * 2);
      ctx.fillStyle = full ? '#00c6ffaa' : locked ? '#ff9f1c88' : '#0b355488';
      ctx.fill();
      ctx.strokeStyle = locked ? '#fff3b0' : '#046194';
      ctx.lineWidth = 1.8 * unit;
      ctx.stroke();
      // Center dot / crosshair
      ctx.beginPath();
      ctx.arc(end.x, end.y, 2.2 * unit, 0, Math.PI * 2);
      ctx.fillStyle = locked ? '#ffffff' : '#99faff';
      ctx.fill();
      if (g.charge > 0) {
        ctx.beginPath();
        ctx.arc(end.x, end.y, retR, -Math.PI / 2, Math.PI * (2 * g.charge - 0.5));
        ctx.strokeStyle = full ? '#ffffff' : '#66fff5';
        ctx.lineWidth = 2.6 * unit;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    const path = engine.springGuide(p);
    if (!path.length) return;
    const points = path.map(pt => camera.projectWorldToScreen(
      pt.x, pt.z ?? (p.z + SPRING_CRUISE_HEIGHT), pt.y, this.canvas.width, this.canvas.height
    ));
    ctx.save();
    const unit = Math.max(0.75, scale);
    ctx.lineCap = 'round';
    if (p.bath) {
      const charge = waterCharge(p);
      const full = charge === 1;
      const [base, end] = points;
      const start = camera.projectWorldToScreen(path[0].x, p.z + SPRING_CRUISE_HEIGHT + BATH.jetLift,
        path[0].y, this.canvas.width, this.canvas.height);
      const length = Math.hypot(path[1].x - path[0].x, path[1].y - path[0].y);
      const settle = Math.min(1, BATH.jetSettleDistance / Math.max(1, length));
      const bendX = base.x + settle * (end.x - base.x);
      const bendY = base.y + settle * (end.y - base.y);
      // The faint extension previews the extra reach. The reticle stays at
      // the actual reachable distance until the two-cell shot is ready.
      const reach = full ? 1 : Math.min(1, engine.config.dartRange / Math.max(1, length));
      const x = base.x + reach * (end.x - base.x);
      const y = base.y + reach * (end.y - base.y);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(bendX, bendY);
      ctx.lineTo(end.x, end.y);
      ctx.lineWidth = (9 + charge * 8) * unit;
      ctx.strokeStyle = full ? '#00cfff73' : '#009bda38';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      if (settle < reach) ctx.lineTo(bendX, bendY);
      ctx.lineTo(x, y);
      ctx.setLineDash([8 * unit, 6 * unit]);
      ctx.lineWidth = (4 + charge * 2) * unit;
      ctx.strokeStyle = '#075d90cc';
      ctx.stroke();
      ctx.lineWidth = (1.8 + charge) * unit;
      ctx.strokeStyle = full ? '#ffffff' : '#99faff';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 9 * unit, 0, Math.PI * 2);
      ctx.fillStyle = full ? '#00bdfc' : '#143754aa';
      ctx.fill();
      ctx.strokeStyle = '#055783';
      ctx.stroke();
      if (charge > 0) {
        ctx.beginPath();
        ctx.arc(x, y, 9 * unit, -Math.PI / 2, Math.PI * (2 * charge - 0.5));
        ctx.strokeStyle = full ? '#ffffff' : '#66fff5';
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    ctx.setLineDash([7 * unit, 7 * unit]);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.strokeStyle = 'rgba(14, 20, 35, 0.7)';
    ctx.lineWidth = 5 * unit;
    ctx.stroke();
    const rangeMult = getElevationRangeMult(p.z);
    ctx.strokeStyle = !heldDish(p) && p.dartCooldownTimer > 0
      ? '#94a3b8'
      : rangeMult >= 1.32 ? '#67e8f9' : rangeMult > 1.06 ? '#b8f7c8' : '#fff4ad';
    ctx.lineWidth = 2.5 * unit;
    ctx.stroke();
    const landing = path[path.length - 1];
    if (landing.groundBurst && p.kitchenItem?.kind !== 'can') {
      const held = heldDish(p);
      const radius = itemImpactRadius(held?.kind ?? 'plate');
      const isPillow = held?.kind === 'pillow';
      // Project a floor circle so the preview follows the camera and table height.
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const a = Math.PI * 2 * i / 48;
        const pt = camera.projectWorldToScreen(landing.x + radius * Math.cos(a),
          landing.z ?? 0, landing.y + radius * Math.sin(a), this.canvas.width, this.canvas.height);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = isPillow ? 'rgba(255, 245, 224, 0.22)' : 'rgba(255, 171, 65, 0.14)';
      ctx.fill();
      ctx.lineWidth = 4 * unit;
      ctx.strokeStyle = isPillow ? 'rgba(92, 52, 46, 0.55)' : 'rgba(66, 36, 23, 0.55)';
      ctx.stroke();
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = isPillow ? '#fff6dd' : '#ffe790';
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (let i = heldDish(p) ? points.length - 1 : 1; i < points.length; i++) {
      const end = i === points.length - 1;
      ctx.beginPath();
      ctx.arc(points[i].x, points[i].y, (end ? 7 : 4) * unit, 0, Math.PI * 2);
      ctx.fillStyle = end ? 'rgba(14,20,35,0.55)' : p.color;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  public draw(
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    view: View,
    sitAmounts?: number[],
    cloneSitAmounts?: ReadonlyMap<number, number>,
    shadowDim = 0
  ): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const s = view.s;
    const cfg = engine.config;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // 0. Laser Pointer: dim the room so the red dot pops
    this.drawLaserDim(ctx, engine, cameraRig, cw, ch);
    // Shadow Clones: dim the entire room
    this.drawShadowDim(ctx, cw, ch, shadowDim);

    for (const p of engine.players) {
      if (
        p.springAim ||
        (engine.arena.waterpark &&
          p.hp > 0 &&
          p.waterpark?.kayakId !== null &&
          p.waterpark?.seat === 'gunner' &&
          p.waterpark?.aimingGun)
      ) {
        this.drawSpringGuide(engine, p, cameraRig, s);
      }
    }

    // 1. Minimal, contextual overhead character status:
    //    - Always visible: Player tag + HP bar + 3 Toy Spring pips
    //    - Contextual (only when actionable): Energy bar (< 60% or eating),
    //      Skill Orb (only when 100% ready, charging, or active).
    //    - Active buffs (Zoomies / Nine Lives) and Healing Pack (worn medical backpack)
    //      are shown purely diegetically on the 3D cat.
    //    - Yolo's Shadow Clones render through the exact same status bar loop so they are
    //      visually indistinguishable from real Yolo!
    const nowSec = performance.now() / 1000;
    const statusEntries: { p: PlayerState; sit: number }[] = engine.players.map((p) => ({
      p,
      sit: sitAmounts ? sitAmounts[p.id] : 0,
    }));
    for (const clone of engine.shadowClones) {
      if (!clone.alive) continue;
      statusEntries.push({
        p: clone.state,
        sit: cloneSitAmounts?.get(clone.id) ?? 0,
      });
    }
    for (const { p, sit } of statusEntries) {
      const overheadHeight = this.statusHeight(engine, p, sit);
      const screen = cameraRig.projectWorldToScreen(
        p.pos.x,
        overheadHeight,
        p.pos.y,
        cw,
        ch
      );

      // On Water Park, hide overhead HUD once a KO'd cat has splashed & sunk into the lake
      if (p.hp <= 0 && p.waterpark?.fellInWater && p.waterpark.fallSplashed && p.waterpark.fallTimer > 1.1) {
        continue;
      }

      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.scale(s, s);

      const wetDrops = Math.max(p.bath?.wet ?? 0, p.backyard?.wet ?? 0, p.waterpark?.wet ?? 0);
      const isCold = Boolean(p.snowBackyard?.chilled);
      const wetLift = p.hp > 0 && (wetDrops > 0 || isCold) ? 13 : 0;
      if (p.hp > 0 && outsideArena(engine.arena, p.pos)) {
        ctx.save();
        ctx.fillStyle = '#a91c37';
        ctx.beginPath();
        ctx.roundRect(-40, -22 - wetLift, 80, 17, 6);
        ctx.fill();
        ctx.fillStyle = '#fff8e7';
        ctx.font = '900 10px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`OUT  −${BOUNDARY_HP_PERCENT_PER_SECOND}%/s`, 0, -13 - wetLift);
        ctx.restore();
      } else if (p.hp > 0 && p.rangedLabel && !p.isAi && !p.skillActive && !p.isHealing && !p.isEating &&
                 p.jumpPhase === 'grounded' && engine.players[p.id] === p) {
        let hint = '';
        if (!engine.arena.waterpark && engine.kitchenItems.length) {
          const item = p.kitchenItem ?? nearestKitchenItem(engine.arena, engine.kitchenItems, p);
          const openedCan = !p.kitchenItem && !item ? nearestOpenedCan(engine.arena, engine.kitchenItems, p) : null;
          if (!p.kitchenItem && (item?.rackAccess || (!item && engine.kitchenItems.some(i => atPlateRack(i, p))))) {
            const rack = engine.kitchenItems.filter(i => i.rackAccess);
            const stock = rack.filter(i => i.state === 'ready').length;
            const next = Math.min(...rack.filter(i => i.state === 'broken').map(i => DISH_REFILL_TIME - i.age));
            if (item?.rackAccess) hint = `${p.pawLabel}  TAKE PLATE  ·  ${stock}/${RACK_CAPACITY}`;
            else if (!stock) hint = Number.isFinite(next) ? `NEXT PLATE  ·  ${Math.ceil(next)}s` : 'RACK EMPTY';
          } else if (openedCan) {
            hint = `HOLD ${p.pawLabel ?? 'PAW'}  EAT CAN`;
          } else if (item && item.state !== 'windup') {
            hint = !p.kitchenItem ? `${p.pawLabel}  PICK UP ${item.kind.toUpperCase()}`
              : item.kind === 'dryer' ? `HOLD ${p.pawLabel ?? 'PAW'}  ${item.blow === 'out' ? 'BLOW' : 'DRY / STEER'}  ·  ${p.rangedLabel ?? 'SPRING'} DROP`
              : item.kind === 'pan' ? `${p.pawLabel ?? 'PAW'}  SWING   ·   ${p.rangedLabel}  DROP`
              : item.kind === 'pillow' ? `${p.pawLabel ?? 'PAW'}  WHACK   ·   ${p.rangedLabel}  THROW`
              : item.kind === 'can' ? `${p.pawLabel ?? 'PAW'} OPEN & SHARE   ·   ${p.rangedLabel} THROW`
              : `${p.rangedLabel}  THROW  ·  HOLD TO AIM`;
          }
        }
        if (!hint && p.snowBackyard?.onSnow && p.springs === 0 && !p.snowBackyard.packing) {
          hint = `HOLD ${p.rangedLabel}  PACK SNOWBALL`;
        }
        if (hint && p.itemFollowThrough <= 0) {
          ctx.save();
          ctx.font = '900 10px system-ui';
          const width = ctx.measureText(hint).width + 16;
          ctx.fillStyle = '#ffda74';
          ctx.beginPath();
          ctx.roundRect(-width / 2, -22 - wetLift, width, 17, 6);
          ctx.fill();
          ctx.fillStyle = '#35243a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(hint, 0, -13 - wetLift);
          ctx.restore();
        } else if (p.z >= 20 && (p.springHoldTime > 0.04 || p.z >= 90)) {
          const pct = Math.round((getElevationRangeMult(p.z) - 1) * 100);
          if (pct >= 8) {
            const badge = `HIGH GROUND  +${pct}% RANGE`;
            ctx.save();
            ctx.font = '900 10px system-ui';
            const width = ctx.measureText(badge).width + 16;
            ctx.fillStyle = p.z >= 90 ? '#38bdf8' : '#86efac';
            ctx.beginPath();
            ctx.roundRect(-width / 2, -22 - wetLift, width, 17, 6);
            ctx.fill();
            ctx.fillStyle = '#082032';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, 0, -13 - wetLift);
            ctx.restore();
          }
        }
      }
      const barW = 50;
      const barH = 4.2;
      const barGap = 1.6;
      const enVis = p.bath ? 1 : this.energyBarVis[p.id];
      const showEnergy = enVis > 0.04;
      const enSlotH = showEnergy ? (barGap + barH) * enVis : 0;
      const barsH = barH + enSlotH;
      const ratio = clamp01(p.hp / Math.max(1, p.maxHp));
      const energyRatio = clamp01(p.energy / Math.max(1, p.maxEnergy));

      // Universal per-stat colors (identical across all players, clearly distinct from each other):
      // HP = Crimson Red, Energy = Amber Gold,
      // Toy Springs = Sky Blue, Skill = Gold (ready) / Magenta (active).
      const wetDrainPulse =
        p.hp > 0 && (wetDrops > 0 || isCold)
          ? 0.5 + 0.5 * Math.sin(nowSec * (wetDrops >= 3 || isCold ? 13 : 8.5))
          : 0;
      const HP_TOP = isCold && p.hp > 0
        ? (wetDrainPulse > 0.5 ? '#5fd4ff' : '#ff6b81')
        : wetDrops > 0 && p.hp > 0
          ? (wetDrainPulse > 0.5 ? '#ff2a46' : '#ff7b8a')
          : '#ff5c72';
      const HP_BOT = wetDrops > 0 && p.hp > 0
        ? (wetDrainPulse > 0.5 ? '#b91c1c' : '#ef4444')
        : '#dc2626';
      const ENERGY_COLOR =
        p.isEating || p.waterpark?.eatingFish || this.energyGainTimer[p.id] > 0
          ? '#fef08a'
          : energyRatio > 0.25
            ? '#fbbf24'
            : '#f97316';
      const SPRING_COLOR = '#38bdf8';

      // Pulsing red danger halo around the HP bar while taking continuous wetness drain!
      if (p.hp > 0 && wetDrops > 0) {
        const warnStrength = wetDrops >= 3 ? 1.0 : wetDrops === 2 ? 0.72 : 0.45;
        ctx.save();
        ctx.shadowColor = `rgba(255, 36, 56, ${(0.55 + 0.4 * wetDrainPulse) * warnStrength})`;
        ctx.shadowBlur = 7 + 5 * wetDrainPulse;
        ctx.fillStyle = `rgba(220, 28, 48, ${(0.24 + 0.34 * wetDrainPulse) * warnStrength})`;
        ctx.beginPath();
        ctx.roundRect(-barW / 2 - 3.2, -3.2, barW + 6.4, barH + 6.4, 5.2);
        ctx.fill();
        ctx.restore();
      }

      // Dark pill backdrop for HP (+ contextual Energy bar)
      ctx.fillStyle = 'rgba(14, 16, 26, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-barW / 2 - 1.5, -1.5, barW + 3, barsH + 3, 4);
      ctx.fill();

      // HP bar (top, universal crimson red for all players)
      ctx.fillStyle = wetDrops > 0 && p.hp > 0
        ? `rgba(255, 56, 72, ${0.16 + 0.22 * wetDrainPulse})`
        : 'rgba(255, 255, 255, 0.1)';
      ctx.beginPath();
      ctx.roundRect(-barW / 2, 0, barW, barH, 2);
      ctx.fill();

      if (ratio > 0) {
        const g = ctx.createLinearGradient(0, 0, 0, barH);
        g.addColorStop(0, HP_TOP);
        g.addColorStop(1, HP_BOT);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(-barW / 2, 0, barW * ratio, barH, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.32)';
        ctx.fillRect(-barW / 2 + 1, 0.6, Math.max(0, barW * ratio - 2), 1);
      }

      // Crisp pulsing red warning outline directly around the HP bar while wet
      if (p.hp > 0 && wetDrops > 0) {
        const warnStrength = wetDrops >= 3 ? 1.0 : wetDrops === 2 ? 0.72 : 0.45;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 58, 74, ${(0.55 + 0.45 * wetDrainPulse) * warnStrength})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(-barW / 2 - 1.2, -1.2, barW + 2.4, barH + 2.4, 3.2);
        ctx.stroke();
        ctx.restore();
      }

      // Contextual Energy bar (same thickness as HP; fades in only when < 60% or eating)
      if (showEnergy) {
        const enY = barH + barGap * enVis;
        const curEnH = barH * enVis;
        ctx.save();
        ctx.globalAlpha = clamp01(enVis);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.beginPath();
        ctx.roundRect(-barW / 2, enY, barW, curEnH, 2);
        ctx.fill();

        if (energyRatio > 0) {
          ctx.fillStyle = ENERGY_COLOR;
          ctx.beginPath();
          ctx.roundRect(-barW / 2, enY, barW * energyRatio, curEnH, 2);
          ctx.fill();
          if (curEnH > 2.2) {
            ctx.fillStyle = 'rgba(255,255,255,0.28)';
            ctx.fillRect(-barW / 2 + 1, enY + 0.6, Math.max(0, barW * energyRatio - 2), 1);
          }
        }
        ctx.restore();
      }

      // 3 Toy Spring ammo dots directly beneath the bar block (universal sky blue, no CD sweep)
      const dotR = 2.4;
      const dotY = barsH + 5.6;
      const pipY = dotY - dotR;
      const pipH = dotR * 2;
      if (p.hp > 0 && p.bath) {
        ctx.save();
        const dryer = p.kitchenItem?.kind === 'dryer' ? p.kitchenItem : null;
        if (dryer) {
          ctx.fillStyle = '#102239ed';
          ctx.beginPath();
          ctx.roundRect(-26, barsH + 2, 52, 11, 4);
          ctx.fill();
          ctx.fillStyle = '#ffe582';
          ctx.fillRect(-15, barsH + 5, (37 * dryer.charge!) / BATH.charge, 5);
          ctx.font = '9px system-ui';
          ctx.textAlign = 'center';
          ctx.fillText('⚡', -20, barsH + 11);
        } else {
          // Small rounded water cells on a shared rim. Clip only the cell being refilled.
          const width = 36, height = 7, gap = 1.5;
          const top = barsH + 3;
          const pitch = (width - gap) / BATH.capacity;
          const water = ctx.createLinearGradient(0, top + gap, 0, top + height - gap);
          water.addColorStop(0, '#c4fff4');
          water.addColorStop(0.45, '#75e5e6');
          water.addColorStop(1, '#50a9ec');
          ctx.fillStyle = 'rgba(22, 37, 60, 0.9)';
          ctx.beginPath();
          ctx.roundRect(-width / 2, top, width, height, height / 2);
          ctx.fill();
          for (let i = 0; i < BATH.capacity; i++) {
            const x = -width / 2 + gap + i * pitch;
            const w = pitch - gap;
            ctx.beginPath();
            ctx.roundRect(x, top + gap, w, height - 2 * gap, 2);
            if (i < p.springs) {
              ctx.fillStyle = water;
              ctx.fill();
            } else {
              ctx.fillStyle = p.emptySpringFlashTimer > 0 ? '#ff9689' : '#51647d';
              ctx.fill();
              if (i === p.springs && p.bath.refill > 0) {
                ctx.save();
                ctx.clip();
                ctx.fillStyle = water;
                ctx.fillRect(x, top + gap, w * p.bath.refill, height - 2 * gap);
                ctx.restore();
              }
            }
          }
        }
        for (let i = 0; i < p.bath.wet; i++) {
          const x = (i - (p.bath.wet - 1) / 2) * 11,
            y = -8;
          ctx.beginPath();
          ctx.moveTo(x, y - 7);
          ctx.bezierCurveTo(x + 14, y + 8, x - 14, y + 8, x, y - 7);
          ctx.fillStyle = '#068fff';
          ctx.strokeStyle = '#e4ffff';
          ctx.lineWidth = 1.6;
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      } else if (p.hp > 0 && p.snowBackyard) {
        // Snowy Backyard: 5 crisp white-ice snowball pips with live fill on the currently-packing pip!
        const maxBalls = SNOW_BACKYARD.snowballMax;
        const sb = p.snowBackyard;
        const dotSpacing = 8.4;
        const ballR = 2.65;
        const startX = -((maxBalls - 1) * dotSpacing) / 2;
        const emptyFlash = p.emptySpringFlashTimer > 0 && p.springs === 0;
        const flashAlpha = emptyFlash ? 0.55 + 0.45 * Math.sin(nowSec * 36) : 0;

        for (let i = 0; i < maxBalls; i++) {
          const cx = startX + i * dotSpacing;
          const filled = i < p.springs;
          const packingThis = i === p.springs && sb.packing && sb.packProgress > 0;

          ctx.fillStyle = 'rgba(14, 24, 42, 0.88)';
          ctx.beginPath();
          ctx.arc(cx, dotY, ballR + 1.1, 0, Math.PI * 2);
          ctx.fill();

          if (filled) {
            ctx.fillStyle = '#f0f9ff';
            ctx.beginPath();
            ctx.arc(cx, dotY, ballR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#7dd3fc';
            ctx.lineWidth = 0.7;
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(cx - 0.75, dotY - 0.75, 0.85, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = emptyFlash
              ? `rgba(255, 107, 107, ${0.45 * flashAlpha})`
              : 'rgba(219, 234, 254, 0.14)';
            ctx.beginPath();
            ctx.arc(cx, dotY, ballR, 0, Math.PI * 2);
            ctx.fill();
            if (packingThis) {
              ctx.fillStyle = '#7dd3fc';
              ctx.beginPath();
              ctx.moveTo(cx, dotY);
              ctx.arc(cx, dotY, ballR, -Math.PI / 2, -Math.PI / 2 + sb.packProgress * Math.PI * 2);
              ctx.closePath();
              ctx.fill();
            }
            ctx.strokeStyle = emptyFlash
              ? `rgba(255, 107, 107, ${0.95 * flashAlpha})`
              : packingThis
                ? '#e0f2fe'
                : 'rgba(186, 230, 253, 0.42)';
            ctx.lineWidth = packingThis ? 1.0 : 0.75;
            ctx.beginPath();
            ctx.arc(cx, dotY, ballR, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Crisp frost snowflake badge when chilled and taking snow cold damage
        if (sb.chilled) {
          ctx.save();
          const pulse = 0.82 + 0.18 * Math.sin(nowSec * 12);
          ctx.translate(0, -9);
          ctx.scale(pulse, pulse);
          ctx.strokeStyle = '#0c4a6e';
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          for (let a = 0; a < 3; a++) {
            const rad = (a * Math.PI) / 3;
            ctx.beginPath();
            ctx.moveTo(-Math.cos(rad) * 5.2, -Math.sin(rad) * 5.2);
            ctx.lineTo(Math.cos(rad) * 5.2, Math.sin(rad) * 5.2);
            ctx.stroke();
          }
          ctx.strokeStyle = '#bae6fd';
          ctx.lineWidth = 1.6;
          for (let a = 0; a < 3; a++) {
            const rad = (a * Math.PI) / 3;
            ctx.beginPath();
            ctx.moveTo(-Math.cos(rad) * 5.2, -Math.sin(rad) * 5.2);
            ctx.lineTo(Math.cos(rad) * 5.2, Math.sin(rad) * 5.2);
            ctx.stroke();
          }
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (p.hp > 0 && p.waterpark) {
        // Water Park: show 5-cell pressurized aqua water tank under Gunner's HP bar + soak water drops!
        if (p.waterpark.kayakId !== null && p.waterpark.seat === 'gunner') {
          const boat = engine.kayaks.find((k) => k.id === p.waterpark!.kayakId);
          if (boat) {
            ctx.save();
            const cap = WATERPARK.gun.capacity;
            const width = 38;
            const height = 7;
            const gap = 1.5;
            const top = barsH + 3;
            const pitch = (width - gap) / cap;
            const water = ctx.createLinearGradient(0, top + gap, 0, top + height - gap);
            water.addColorStop(0, '#c4fff4');
            water.addColorStop(0.45, '#75e5e6');
            water.addColorStop(1, '#50a9ec');
            ctx.fillStyle = 'rgba(22, 37, 60, 0.9)';
            ctx.beginPath();
            ctx.roundRect(-width / 2, top, width, height, height / 2);
            ctx.fill();
            for (let i = 0; i < cap; i++) {
              const x = -width / 2 + gap + i * pitch;
              const w = pitch - gap;
              ctx.beginPath();
              ctx.roundRect(x, top + gap, w, height - 2 * gap, 2);
              if (i < boat.gunWater) {
                ctx.fillStyle = water;
                ctx.fill();
              } else {
                ctx.fillStyle = p.emptySpringFlashTimer > 0 ? '#ff9689' : '#51647d';
                ctx.fill();
                if (i === boat.gunWater && boat.gunWaterRefill > 0) {
                  ctx.save();
                  ctx.clip();
                  ctx.fillStyle = water;
                  ctx.fillRect(x, top + gap, w * boat.gunWaterRefill, height - 2 * gap);
                  ctx.restore();
                }
              }
            }
            ctx.restore();
          }
        }
        if (p.waterpark.wet > 0) {
          ctx.save();
          for (let i = 0; i < p.waterpark.wet; i++) {
            const x = (i - (p.waterpark.wet - 1) / 2) * 11;
            const y = -8;
            ctx.beginPath();
            ctx.moveTo(x, y - 7);
            ctx.bezierCurveTo(x + 14, y + 8, x - 14, y + 8, x, y - 7);
            ctx.fillStyle = '#068fff';
            ctx.strokeStyle = '#e4ffff';
            ctx.lineWidth = 1.6;
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
        if (p.waterpark.disembarkHoldTimer > 0.04) {
          const frac = clamp01(p.waterpark.disembarkHoldTimer / WATERPARK.kayak.disembarkHoldSec);
          ctx.save();
          const pillW = 46;
          const pillH = 12;
          const py = p.waterpark.wet > 0 ? -28 : -18;
          ctx.fillStyle = 'rgba(12, 22, 36, 0.88)';
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(-pillW / 2, py, pillW, pillH, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 209, 102, 0.38)';
          ctx.beginPath();
          ctx.roundRect(-pillW / 2 + 1.5, py + 1.5, (pillW - 3) * frac, pillH - 3, 4.5);
          ctx.fill();
          ctx.font = '800 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff8dc';
          ctx.fillText('EXIT', 0, py + pillH * 0.52);
          ctx.restore();
        }
      } else if (p.hp > 0) {
        const dotSpacing = 9.5;
        const startX = -((SPRING_MAX_CARRY - 1) * dotSpacing) / 2;
        const emptyFlash = p.emptySpringFlashTimer > 0 && p.springs === 0;
        const flashAlpha = emptyFlash ? 0.55 + 0.45 * Math.sin(nowSec * 36) : 0;

        for (let i = 0; i < SPRING_MAX_CARRY; i++) {
          const cx = startX + i * dotSpacing;
          const filled = i < p.springs;

          ctx.fillStyle = 'rgba(14, 16, 26, 0.85)';
          ctx.beginPath();
          ctx.arc(cx, dotY, dotR + 1.1, 0, Math.PI * 2);
          ctx.fill();

          if (filled) {
            ctx.fillStyle = SPRING_COLOR;
            ctx.beginPath();
            ctx.arc(cx, dotY, dotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.beginPath();
            ctx.arc(cx - 0.7, dotY - 0.7, 0.75, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = emptyFlash
              ? `rgba(255, 107, 107, ${0.45 * flashAlpha})`
              : 'rgba(255, 255, 255, 0.1)';
            ctx.beginPath();
            ctx.arc(cx, dotY, dotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = emptyFlash
              ? `rgba(255, 107, 107, ${0.95 * flashAlpha})`
              : 'rgba(255, 255, 255, 0.28)';
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.arc(cx, dotY, dotR, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        if (p.backyard && p.backyard.wet > 0) {
          ctx.save();
          for (let i = 0; i < p.backyard.wet; i++) {
            const x = (i - (p.backyard.wet - 1) / 2) * 11;
            const y = -8;
            ctx.beginPath();
            ctx.moveTo(x, y - 7);
            ctx.bezierCurveTo(x + 14, y + 8, x - 14, y + 8, x, y - 7);
            ctx.fillStyle = '#068fff';
            ctx.strokeStyle = '#e4ffff';
            ctx.lineWidth = 1.6;
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // A solid team tab stays visible during jumps and when several floor rings overlap.
      ctx.font = '800 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(14,16,26,0.9)';
      const tag = p.aiDifficulty === 'easy'
        ? `P${p.id + 1} EASY`
        : p.isAi
          ? `P${p.id + 1} AI`
          : `P${p.id + 1}`;
      const tagY = barsH / 2;
      const tagX = -barW / 2 - 6;
      if (p.team !== null) {
        const width = ctx.measureText(tag).width + 8;
        ctx.lineWidth = 2.4;
        ctx.fillStyle = getSideColor(p);
        ctx.beginPath();
        ctx.roundRect(tagX + 3 - width, tagY - 7, width, 14, 4);
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = 1.6;
      }
      ctx.strokeText(tag, tagX, tagY);
      ctx.fillStyle = p.team === null ? p.color : '#ffffff';
      ctx.fillText(tag, tagX, tagY);

      // Right side:
      // - Skill Orb: fills clockwise over time (hidden on Water Park since skills are disabled!)
      if (p.hp > 0 && !engine.arena.waterpark && cfg.skillsEnabled && skillForBreed(p.breed) !== null) {
        const ownHeater = engine.spaceHeaters.find((h) => h.ownerId === p.id);
        const heaterRemain = ownHeater
          ? 1 - clamp01(ownHeater.timer / Math.max(0.01, ownHeater.duration))
          : null;
        this.drawSkillDial(ctx, barW / 2 + 7.5, barsH / 2, p, cfg.skillHoldTime, heaterRemain);
      }

      // Optional Developer Telemetry readout tucked neatly underneath
      if (this.showTelemetry && p.hp > 0) {
        const spd = Math.round(Math.hypot(p.vel.x, p.vel.y));
        ctx.font = '700 7px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = 'rgba(14,16,26,0.9)';
        const tText = `${spd} px/s`;
        ctx.strokeText(tText, 0, pipY + pipH + 2.5);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
        ctx.fillText(tText, 0, pipY + pipH + 2.5);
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
          ctx.strokeText('HOLD PAW', 0, barY + th + 3);
          ctx.fillStyle = '#a9f5bb';
          ctx.fillText('HOLD PAW', 0, barY + th + 3);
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

    // 1b-i. Water Park Surface Fish remaining-energy progress bars (matching Treat Stick bars!)
    for (const fish of engine.waterFish) {
      if (fish.amount <= 0.01) continue;
      const screen = cameraRig.projectWorldToScreen(fish.pos.x, 2, fish.pos.y, cw, ch);
      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.scale(s, s);
      const fw = 28;
      const fh = 4.0;
      const barY = 17;
      const amt = clamp01(fish.amount / Math.max(1, fish.maxAmount));
      ctx.fillStyle = 'rgba(14, 16, 26, 0.84)';
      ctx.beginPath();
      ctx.roundRect(-fw / 2 - 1.2, barY - 1.2, fw + 2.4, fh + 2.4, 3);
      ctx.fill();
      if (amt > 0) {
        ctx.fillStyle = fish.activeEaters > 0 ? '#a9f5bb' : '#ffd166';
        ctx.beginPath();
        ctx.roundRect(-fw / 2, barY, fw * amt, fh, 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 1b-ii. Automatic Feeder top countdown timer pill + illustrated bowl-fill image indicator
    this.drawFeederOverlay(ctx, engine, cameraRig, cw, ch, s);

    // 1b-iii. Opened Cat Can remaining-food bars (shows shared HP+Energy remaining to all cats!)
    for (const item of engine.kitchenItems) {
      if (item.kind !== 'can' || item.state !== 'opened' || item.foodAmount <= 0.01) continue;
      const screen = cameraRig.projectWorldToScreen(item.pos.x, item.z, item.pos.y, cw, ch);
      ctx.save();
      ctx.translate(screen.x, screen.y);
      ctx.scale(s, s);
      const cwBar = 32;
      const chBar = 4.4;
      const barY = 17;
      const amt = clamp01(item.foodAmount);
      ctx.fillStyle = 'rgba(14, 16, 26, 0.84)';
      ctx.beginPath();
      ctx.roundRect(-cwBar / 2 - 1.4, barY - 1.4, cwBar + 2.8, chBar + 2.8, 3);
      ctx.fill();
      ctx.fillStyle = '#7ef2a6';
      ctx.beginPath();
      ctx.roundRect(-cwBar / 2, barY, cwBar * amt, chBar, 2);
      ctx.fill();
      ctx.restore();
    }

    // 1b-iv. Treehouse Park Giant Seesaw teamwork trajectory arc & Hammer End slam invite cue
    this.drawTreehouseSeesawGuides(ctx, engine, cameraRig, cw, ch, s);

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
          const crateHint = engine.arena.waterpark ? 'SHOOT OR RAM' : 'ATTACK TO BREAK';
          ctx.strokeText(crateHint, 0, 18);
          ctx.fillStyle = '#ffe566';
          ctx.fillText(crateHint, 0, 18);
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
          ctx.strokeText('SWIPE TO PUSH OFF', 0, -4);
          ctx.fillStyle = '#7ce8ff';
          ctx.fillText('SWIPE TO PUSH OFF', 0, -4);
          ctx.restore();
        }
      }
    }

    // 1a. Hissteria: shouted letters flying out of the cone, and dazed cats' "?" orbit + countdown
    if (engine.hissWaves.length > 0) this.drawHissLetters(ctx, engine, cameraRig, cw, ch, s);
    this.drawConfusion(ctx, engine, cameraRig, cw, ch, s, sitAmounts);
    this.drawLaserHooked(ctx, engine, cameraRig, cw, ch, s, sitAmounts);

    // 1b. Stink lines and buzzing flies over Maki's pee puddles
    if (engine.peePuddles.length > 0) this.drawPeeStink(ctx, engine, cameraRig, cw, ch, s);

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

    if (this.stormBlend > 0) this.drawStormSky(ctx, cw, ch, s);
    this.drawSkillBanner(ctx, engine, cw, ch, s);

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

  private drawTreehouseSeesawGuides(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number
  ): void {
    if (!engine.arena.treehouse || engine.seesaws.length === 0) return;

    for (const seesaw of engine.seesaws) {
      if (seesaw.waitingRiderIds.length === 0 || seesaw.tilt < 0.25) continue;

      const arcPts = sampleSeesawArc(seesaw, 18);
      const pulse = 0.5 + 0.5 * Math.sin(engine.simTime * 7.5);

      // 1. Soft dashed parabolic trajectory preview from Launch Pad -> Tier-3 Treehouse Deck!
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(255, 240, 148, ${0.42 + 0.28 * pulse})`;
      ctx.lineWidth = Math.max(2, 2.8 * s);
      ctx.setLineDash([7 * s, 6 * s]);
      ctx.lineDashOffset = -engine.simTime * 42 * s;
      ctx.beginPath();
      arcPts.forEach((pt, idx) => {
        const sc = cameraRig.projectWorldToScreen(pt.x, pt.z, pt.y, cw, ch);
        if (idx === 0) ctx.moveTo(sc.x, sc.y);
        else ctx.lineTo(sc.x, sc.y);
      });
      ctx.stroke();

      // Subtle glowing landing bullseye at the Treehouse deck touchdown point
      const endPt = arcPts[arcPts.length - 1];
      const endSc = cameraRig.projectWorldToScreen(endPt.x, endPt.z + 2, endPt.y, cw, ch);
      ctx.setLineDash([]);
      ctx.strokeStyle = `rgba(126, 245, 168, ${0.58 + 0.32 * pulse})`;
      ctx.lineWidth = Math.max(1.8, 2.2 * s);
      ctx.beginPath();
      ctx.ellipse(endSc.x, endSc.y, (13 + 3 * pulse) * s, (8.5 + 2 * pulse) * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 2. Crisp floating "SLAM!" invite pill hovering gently above the raised Hammer End!
      const bob = Math.sin(engine.simTime * 8.5) * 4;
      const hammerSc = cameraRig.projectWorldToScreen(
        seesaw.hammerPos.x,
        66 + bob,
        seesaw.hammerPos.y,
        cw,
        ch
      );
      ctx.save();
      ctx.translate(hammerSc.x, hammerSc.y);
      ctx.scale(s, s);
      const pillW = 68;
      const pillH = 16;
      ctx.fillStyle = 'rgba(20, 16, 12, 0.86)';
      ctx.strokeStyle = '#ff9f43';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 8);
      ctx.fill();
      ctx.stroke();

      // Downward pointer triangle below pill
      ctx.fillStyle = '#ff9f43';
      ctx.beginPath();
      ctx.moveTo(-4.5, pillH / 2 + 1);
      ctx.lineTo(4.5, pillH / 2 + 1);
      ctx.lineTo(0, pillH / 2 + 6);
      ctx.closePath();
      ctx.fill();

      ctx.font = '900 8.8px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe588';
      ctx.fillText('▼ SLAM!', 0, 0.4);
      ctx.restore();
    }
  }

  private drawFeederOverlay(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number
  ): void {
    if (engine.arena.waterpark) {
      const school = engine.fishSchool;
      if (!school || school.phase === 'cooldown') return;
      if (school.phase === 'warning') {
        const topScreen = cameraRig.projectWorldToScreen(school.pos.x, 42, school.pos.y, cw, ch);
        ctx.save();
        ctx.translate(topScreen.x, topScreen.y);
        ctx.scale(s, s);
        const label = `FISH ${Math.max(1, Math.ceil(school.timer))}s`;
        const pillW = 60;
        const pillH = 16;
        ctx.fillStyle = 'rgba(10, 26, 40, 0.88)';
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = '800 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#cffafe';
        ctx.fillText(label, 0, 0.4);
        ctx.restore();
      } else if (school.amount > 0.01) {
        // Active Fish School: clean progress bar matching Surface Fish (no numeric percentage!)
        const screen = cameraRig.projectWorldToScreen(school.pos.x, 2, school.pos.y, cw, ch);
        ctx.save();
        ctx.translate(screen.x, screen.y);
        ctx.scale(s, s);
        const sw = 54;
        const sh = 5.2;
        const barY = 34;
        const amt = clamp01(school.amount / Math.max(1, school.maxAmount));
        ctx.fillStyle = 'rgba(14, 16, 26, 0.86)';
        ctx.beginPath();
        ctx.roundRect(-sw / 2 - 1.5, barY - 1.5, sw + 3.0, sh + 3.0, 3.6);
        ctx.fill();
        if (amt > 0) {
          ctx.fillStyle = school.activeEaters > 0 ? '#a9f5bb' : '#ffd166';
          ctx.beginPath();
          ctx.roundRect(-sw / 2, barY, sw * amt, sh, 2.4);
          ctx.fill();
        }
        ctx.restore();
      }
      return;
    }
    const f = engine.feeder;
    if (!f) return;

    const dispensing = f.dispenseTimer > 0;
    const isFull = f.isFull && !dispensing;
    const urgent = !dispensing && !isFull && f.timer <= 3.0;

    // A. Crisp top countdown timer pill projected cleanly above the feeder lid
    const topScreen = cameraRig.projectWorldToScreen(f.pos.x, 75, f.pos.y, cw, ch);
    ctx.save();
    ctx.translate(topScreen.x, topScreen.y);
    ctx.scale(s, s);

    const accent = dispensing
      ? '#ffd166'
      : isFull
        ? '#80ed99'
        : urgent
          ? '#ff9f1c'
          : '#4cc9f0';
    const isGrill = Boolean(engine.arena.backyard || engine.arena.snowBackyard);
    const label = dispensing
      ? isGrill
        ? 'GRILL!'
        : 'POUR!'
      : isFull
        ? 'FULL'
        : `${Math.max(0, Math.ceil(f.timer))}s`;

    const pillW = dispensing ? 54 : 46;
    const pillH = 16;
    const pulseScale =
      dispensing || urgent ? 1 + 0.06 * Math.sin(engine.simTime * 16) : 1;
    ctx.scale(pulseScale, pulseScale);

    ctx.fillStyle = 'rgba(12, 16, 26, 0.88)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 8);
    ctx.fill();
    ctx.stroke();

    // Mini circular countdown ring on the left side of the timer pill
    const dialX = -pillW / 2 + 8.5;
    const dialR = 4.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(dialX, 0, dialR, 0, Math.PI * 2);
    ctx.stroke();

    const progress = dispensing
      ? 1
      : isFull
        ? 1
        : clamp01(f.timer / Math.max(0.1, f.interval));
    ctx.strokeStyle = accent;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(dialX, 0, dialR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    // Crisp timer readout
    ctx.font = '800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dispensing ? '#ffe66d' : isFull ? '#80ed99' : '#f8fafc';
    ctx.fillText(label, 5.5, 0.4);
    ctx.restore();

    // B. Helpful one-time "HOLD MELEE TO EAT" hint right after the first kibble release until a cat eats
    if (
      this.feederHintTimer > 0 &&
      !this.hasEatenFeederOnce &&
      f.amount > 0.01 &&
      f.activeEaters === 0
    ) {
      const bowlScreen = cameraRig.projectWorldToScreen(
        f.bowlPos.x,
        0,
        f.bowlPos.y,
        cw,
        ch
      );
      ctx.save();
      ctx.translate(bowlScreen.x, bowlScreen.y);
      ctx.scale(s, s);
      const alpha = clamp01(this.feederHintTimer / 0.8);
      ctx.globalAlpha = alpha;
      ctx.font = '800 7.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(14,16,26,0.92)';
      ctx.strokeText('HOLD PAW TO EAT', 0, 18);
      ctx.fillStyle = '#a9f5bb';
      ctx.fillText('HOLD PAW TO EAT', 0, 18);
      ctx.restore();
    }
  }

  /** Skill orb shown ONLY when 100% ready (pulsing gold + white hold-charge ring) or active (draining magenta). */
  private drawSkillDial(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    p: GameEngine['players'][number],
    holdTime: number,
    heaterRemain: number | null = null
  ): void {
    if (!skillForBreed(p.breed)) return;
    const frac = clamp01(p.skillMeter / SKILL_METER_MAX);
    const hasHeater = heaterRemain !== null;
    const ready = frac >= 1 && !p.skillActive && !hasHeater;
    const r = 4.6;
    const now = performance.now() / 1000;
    if (ready) {
      ctx.save();
      ctx.shadowColor = '#fde68a';
      ctx.shadowBlur = 6 + 3 * Math.sin(now * 8);
    }
    ctx.fillStyle = 'rgba(14,16,26,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, r + 1.4, 0, Math.PI * 2);
    ctx.fill();
    if (ready) ctx.restore();
    const col = hasHeater
      ? '#ff6b35'
      : p.skillActive
        ? '#f472b6'
        : ready
          ? '#fde68a'
          : '#b8aedc';
    const shown = hasHeater
      ? heaterRemain
      : p.skillActive
        ? 1 - clamp01(p.skillTimer / Math.max(0.01, p.skillDuration))
        : frac;
    ctx.fillStyle = col;
    ctx.beginPath();
    if (shown >= 0.999) {
      ctx.arc(x, y, r, 0, Math.PI * 2);
    } else if (shown > 0.001) {
      ctx.moveTo(x, y);
      ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + shown * Math.PI * 2);
      ctx.closePath();
    }
    ctx.fill();
    // Hold-to-unleash charge ring
    if (p.skillChargeTimer > 0 && !p.skillActive) {
      const c = clamp01(p.skillChargeTimer / Math.max(0.05, holdTime));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + c * Math.PI * 2);
      ctx.stroke();
    }
  }

  /** "HSSSSSS!" shouted out of Maodie's mouth: letters fly along the cone, shaking with rage. */
  private drawHissLetters(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number
  ): void {
    const word = 'HSSSSSS!';
    const now = performance.now() / 1000;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const w of engine.hissWaves) {
      const life = w.timer / w.duration;
      const sweep = 1 - Math.pow(1 - Math.min(1, w.timer / HISSTERIA.waveTime), 2.2);
      const alpha = 1 - Math.max(0, (life - 0.55) / 0.45);
      if (alpha <= 0.01) continue;
      const fx = Math.cos(w.angle);
      const fy = Math.sin(w.angle);
      for (let i = 0; i < word.length; i++) {
        // Each letter flies out to its own spot along the center line, the first ones nearest the mouth
        const along = (0.1 + (i / (word.length - 1)) * 0.95) * w.radius * sweep;
        const wob = Math.sin(now * 40 + i * 1.7) * 2.2;
        const pt = cameraRig.projectWorldToScreen(
          w.pos.x + fx * (20 + along) - fy * wob,
          w.z + 30 + Math.sin(i * 0.9 + now * 25) * 2,
          w.pos.y + fy * (20 + along) + fx * wob,
          cw,
          ch
        );
        const size = (12 + i * 1.8) * s * (0.6 + 0.4 * sweep);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(Math.sin(now * 33 + i * 2.1) * 0.22);
        ctx.font = `900 italic ${Math.round(size)}px "Comic Sans MS", "Chalkboard SE", -apple-system, sans-serif`;
        ctx.lineWidth = size * 0.22;
        ctx.strokeStyle = 'rgba(40, 10, 10, 0.9)';
        ctx.strokeText(word[i], 0, 0);
        ctx.fillStyle = i === word.length - 1 ? '#ffffff' : w.hit ? '#ff6b3d' : '#ffa65c';
        ctx.fillText(word[i], 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** Dazed cats: "?" marks and tiny swirls orbiting the head, plus a reversed-arrows countdown badge. */
  private drawConfusion(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number,
    sitAmounts?: number[]
  ): void {
    const now = performance.now() / 1000;
    for (const p of engine.players) {
      if (p.reversedTimer <= 0 || p.hp <= 0) continue;
      const k = clamp01(p.reversedTimer / Math.max(0.01, p.reversedDuration));
      const intro = clamp01((p.reversedDuration - p.reversedTimer) / 0.25);
      const outro = clamp01(p.reversedTimer / 0.3);
      const vis = Math.min(intro, outro);
      const headY = p.z + 40 * BREEDS[p.breed].scale + 6 * (sitAmounts ? sitAmounts[p.id] : 0);
      // Orbiting glyphs around the head (drawn as a tilted ellipse in world space)
      const glyphs = ['?', '@', '?', '\u2733', '?'];
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (let i = 0; i < glyphs.length; i++) {
        const a = now * 3.4 + (i / glyphs.length) * Math.PI * 2;
        const pt = cameraRig.projectWorldToScreen(
          p.pos.x + Math.cos(a) * 27,
          headY + Math.sin(a * 2) * 2.5,
          p.pos.y + Math.sin(a) * 16,
          cw,
          ch
        );
        const front = Math.sin(a) > 0;
        const size = (glyphs[i] === '?' ? 14 : 10) * s * (front ? 1.1 : 0.85) * (0.5 + 0.5 * vis);
        ctx.globalAlpha = vis * (front ? 1 : 0.65);
        ctx.font = `900 ${Math.round(size)}px "Comic Sans MS", "Chalkboard SE", -apple-system, sans-serif`;
        ctx.lineWidth = size * 0.25;
        ctx.strokeStyle = 'rgba(30, 14, 50, 0.85)';
        ctx.strokeText(glyphs[i], 0 + pt.x, pt.y);
        ctx.fillStyle = glyphs[i] === '?' ? '#c4b5fd' : '#fde68a';
        ctx.fillText(glyphs[i], pt.x, pt.y);
      }

      // Badge: swapped arrows with a draining ring and seconds left
      const sit = sitAmounts ? sitAmounts[p.id] : 0;
      const over = this.statusHeight(engine, p, sit);
      const b = cameraRig.projectWorldToScreen(p.pos.x, over, p.pos.y, cw, ch);
      ctx.globalAlpha = vis;
      const wetShift = ((p.bath?.wet ?? 0) > 0 || (p.backyard?.wet ?? 0) > 0 || (p.waterpark?.wet ?? 0) > 0 || p.snowBackyard?.chilled) ? 13 : 0;
      ctx.translate(b.x, b.y - (20 + wetShift) * s);
      ctx.scale(s, s);
      const wob = Math.sin(now * 9) * 0.12;
      ctx.rotate(wob);
      ctx.fillStyle = 'rgba(30, 14, 50, 0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 10, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ede9fe';
      ctx.font = '900 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('\u21C4', 0, 0.5);
      ctx.rotate(-wob);
      ctx.font = '900 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(30, 14, 50, 0.9)';
      const label = `${p.reversedTimer.toFixed(1)}s`;
      ctx.strokeText(label, 19, 0.5);
      ctx.fillStyle = '#c4b5fd';
      ctx.fillText(label, 19, 0.5);
      ctx.restore();
    }
  }

  /** Wavy cartoon stink lines rising off each puddle, and a couple of flies on the older ones. */
  private drawPeeStink(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cameraRig: ObliqueOrthoCameraRig,
    cw: number,
    ch: number,
    s: number
  ): void {
    const now = performance.now() / 1000;
    ctx.save();
    ctx.lineCap = 'round';
    for (const pd of engine.peePuddles) {
      const size = peePuddleSize(pd.timer, pd.duration);
      if (size < 0.25) continue;
      const fade = Math.min(1, (pd.duration - pd.timer) / SCARE_PEE.dryTime);
      const r = pd.radius * size;
      // Three wiggly lines, each rising and fading on its own cycle
      for (let i = 0; i < 3; i++) {
        const phase = (now * 0.55 + pd.seed * 3 + i / 3) % 1;
        const ox = pd.pos.x + (i - 1) * r * 0.42 + Math.sin(pd.seed * 9 + i) * 6;
        const oy = pd.pos.y + Math.cos(pd.seed * 7 + i * 2) * r * 0.25;
        const base = pd.z + 6 + phase * 26;
        const alpha = Math.sin(phase * Math.PI) * 0.75 * fade;
        if (alpha < 0.02) continue;
        ctx.strokeStyle = `rgba(122, 168, 40, ${alpha})`;
        ctx.lineWidth = 2.4 * s;
        ctx.beginPath();
        for (let k = 0; k <= 8; k++) {
          const h = base + k * 3.2;
          const wx = ox + Math.sin(k * 0.9 + now * 6 + i * 2 + pd.seed * 5) * 4.5;
          const pt = cameraRig.projectWorldToScreen(wx, h, oy, cw, ch);
          if (k === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }
      // Flies show up once it's had time to get smelly
      if (pd.timer < 1.5) continue;
      const flies = pd.seed > 0.45 ? 2 : 1;
      for (let f = 0; f < flies; f++) {
        const t = now * (1.6 + f * 0.4) + pd.seed * 20 + f * 3;
        const fx = pd.pos.x + Math.sin(t * 1.3) * r * 0.55 + Math.sin(t * 4.1) * 5;
        const fz = pd.pos.y + Math.cos(t * 0.9) * r * 0.4 + Math.cos(t * 3.7) * 4;
        const fh = pd.z + 16 + Math.sin(t * 2.3) * 6 + Math.sin(t * 9) * 2;
        const pt = cameraRig.projectWorldToScreen(fx, fh, fz, cw, ch);
        const flap = Math.abs(Math.sin(now * 60 + f));
        ctx.globalAlpha = fade;
        ctx.fillStyle = 'rgba(235, 245, 255, 0.75)';
        ctx.beginPath();
        ctx.ellipse(pt.x - 1.6 * s, pt.y - 1.4 * s, 1.9 * s, (0.6 + flap) * s, -0.5, 0, Math.PI * 2);
        ctx.ellipse(pt.x + 1.6 * s, pt.y - 1.4 * s, 1.9 * s, (0.6 + flap) * s, 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1b1b22';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.6 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  /** Grey fur cloud rolling in across the top of the screen, and a slight dim, during a storm. */
  private drawStormSky(ctx: CanvasRenderingContext2D, cw: number, ch: number, s: number): void {
    const k = this.stormBlend;
    const t = performance.now() / 1000;
    ctx.save();
    ctx.fillStyle = `rgba(22, 18, 30, ${0.2 * k})`;
    ctx.fillRect(0, 0, cw, ch);
    // Cloud band slides down from above as the storm builds
    const bandY = -ch * 0.12 * (1 - k);
    const puffR = Math.max(cw, ch) * 0.085;
    const count = Math.ceil(cw / (puffR * 1.1)) + 3;
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < count; i++) {
        const drift = ((t * (row ? 14 : 22) * s) % (puffR * 1.1));
        const x = (i - 1) * puffR * 1.1 + drift + (row ? puffR * 0.55 : 0);
        const wob = Math.sin(i * 2.3 + row * 1.7 + t * 0.8) * puffR * 0.18;
        const y = bandY + (row ? puffR * 0.25 : -puffR * 0.25) + wob;
        const r = puffR * (0.85 + 0.3 * Math.abs(Math.sin(i * 1.37 + row)));
        const g = ctx.createRadialGradient(x, y - r * 0.25, r * 0.1, x, y, r);
        const shade = row ? 128 : 150;
        g.addColorStop(0, `rgba(${shade + 40}, ${shade + 34}, ${shade + 28}, ${0.95 * k})`);
        g.addColorStop(0.65, `rgba(${shade}, ${shade - 6}, ${shade - 12}, ${0.85 * k})`);
        g.addColorStop(1, `rgba(${shade - 50}, ${shade - 54}, ${shade - 58}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** "HAIRBALL STORM!" banner when a cat unleashes its skill (same style as "FIGHT!"). */
  private drawSkillBanner(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    cw: number,
    ch: number,
    s: number
  ): void {
    const caster = engine.players.find((p) => p.lastSkillCast && p.skillCastAge < 1.5 && p.hp > 0);
    if (!caster || !caster.lastSkillCast) return;
    const kind = caster.lastSkillCast;
    const t = caster.skillCastAge;
    const scale = t < 0.18 ? 2.4 - (t / 0.18) * 1.4 : 1 + 0.03 * Math.sin(t * 18) * Math.max(0, 1 - t);
    const alpha = t > 1.05 ? 1 - (t - 1.05) / 0.45 : Math.min(1, t / 0.08 + 0.2);
    const size = Math.round(s * 58);
    const title = `${SKILL_NAMES[kind].toUpperCase()}!`;
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    ctx.translate(cw / 2, ch * 0.3);
    ctx.rotate(-0.04);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 italic ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = 'rgba(20, 12, 24, 0.88)';
    ctx.strokeText(title, 0, 0);
    const pee = kind === 'scare-pee';
    const hiss = kind === 'hissteria';
    const club = kind === 'scratcher-rampage';
    const laser = kind === 'laser-pointer';
    const bunny = kind === 'bunny-kick';
    const yowl = kind === 'zoomies-yowl';
    const heater = kind === 'space-heater';
    const shadow = kind === 'shadow-clones';
    const roomba = kind === 'roomba-ride';
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    g.addColorStop(
      0,
      pee
        ? '#fffbe0'
        : hiss
          ? '#fff1e0'
          : club
            ? '#fff4e2'
            : laser
              ? '#fff0f0'
              : bunny
                ? '#f0f9ff'
                : yowl
                  ? '#fff9db'
                  : heater
                    ? '#fff5e6'
                    : shadow
                      ? '#fef9c3'
                      : roomba
                        ? '#e8fffb'
                    : '#ffffff'
    );
    g.addColorStop(
      0.45,
      pee
        ? '#ffe066'
        : hiss
          ? '#ffb066'
          : club
            ? '#e2b47a'
            : laser
              ? '#ff6b78'
              : bunny
                ? '#7dd3fc'
                : yowl
                  ? '#ffb703'
                  : heater
                    ? '#ff7a3d'
                    : shadow
                      ? '#facc15'
                      : roomba
                        ? '#38f2d8'
                    : '#d9d0c4'
    );
    g.addColorStop(
      1,
      pee
        ? '#e0a800'
        : hiss
          ? '#e0552a'
          : club
            ? '#94602c'
            : laser
              ? '#c81d2f'
              : bunny
                ? '#0284c7'
                : yowl
                  ? '#e85d04'
                  : heater
                    ? '#d62828'
                    : shadow
                      ? '#7c3aed'
                      : roomba
                        ? '#0b8f8c'
                    : '#8b857e'
    );
    ctx.fillStyle = g;
    ctx.fillText(title, 0, 0);
    const sub = `P${caster.id + 1} ${BREEDS[caster.breed].name.toUpperCase()}`;
    ctx.font = `800 ${Math.round(size * 0.3)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.lineWidth = size * 0.08;
    ctx.strokeText(sub, 0, -size * 0.74);
    ctx.fillStyle = caster.color;
    ctx.fillText(sub, 0, -size * 0.74);
    {
      ctx.font = `800 ${Math.round(size * 0.24)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.lineWidth = size * 0.07;
      let hint = pee
        ? 'HIT HIM\u2026 IF YOU DARE!'
        : club
          ? 'HE GOT BIG. RUN!'
          : laser
            ? 'DON\u2019T CHASE THE DOT!'
            : bunny
              ? 'RABBIT FEET ENGAGED!'
              : yowl
                ? '老吴~ 老吴~! TEAM ZOOMIES!'
                : heater
                  ? 'SO WARM~ STAY IN THE RING!'
                  : roomba
                    ? '1.2× CRUISE CONTROL! HONK HONK!'
                  : 'WATCH THE SHADOWS!';
      if (hiss) {
        const caught = engine.players.some((o) => o.id !== caster.id && o.reversedTimer > 0);
        hint = t < HISSTERIA.blastAt + 0.05 ? '' : caught ? 'CONTROLS REVERSED!' : '\u2026WHIFF.';
      }
      if (laser && engine.players.some((o) => o.laserHookedBy === caster.id)) {
        hint = 'HOOKED! MASH TO SNAP OUT OF IT!';
      }
      if (bunny && caster.bunnyKickPhase === 'whiff') {
        hint = '\u2026KICKING EMPTY AIR?!';
      }
      ctx.strokeText(hint, 0, size * 0.68);
      ctx.fillStyle = pee
        ? '#fff3b0'
        : hiss
          ? '#ffd2b0'
          : club
            ? '#f3d9b5'
            : laser
              ? '#ffc4ca'
              : bunny
                ? '#bae6fd'
                : yowl
                  ? '#ffe08a'
                  : heater
                    ? '#ffd4a3'
                    : roomba
                      ? '#a7fff2'
                    : '#ffe7b3';
      ctx.fillText(hint, 0, size * 0.68);
    }
    ctx.restore();
  }

  public dispose(): void {
    this.canvas.remove();
  }
}
