import type { GameEngine, HitCause } from '../../src/engine';
import type { PlayerId, PlayerState } from '../../src/types';
import { RULES } from './rules';

const isWellFed = (p: PlayerState) => p.energy >= p.maxEnergy * RULES.wellFedFrac;

/** What a cat is visibly doing at a given moment. */
export const ACTIVITIES = ['melee', 'ranged', 'ult', 'eat', 'heal', 'revive', 'item', 'travel'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Per-match "is this fun to watch?" telemetry, measured from the live engine (both teams combined). */
export interface SpectacleMetrics {
  durationSec: number;
  /** First damage dealt by one team to the other (s) */
  firstHitSec: number;
  /** Map-element interactions before anybody lands a hit */
  interactionsBeforeFirstHit: number;
  boxes: number;
  props: number;
  /** Eating sessions that restored at least 12 Energy */
  meals: number;
  feederMeals: number;
  /** Meals that started in the first 10 s */
  earlyMeals: number;
  /** Well-Fed sprints triggered */
  wellFeds: number;
  energyEaten: number;
  /** Pans, dishes and pillows picked up */
  items: number;
  heals: number;
  revives: number;
  reviveAttempts: number;
  ults: number;
  kos: number;
  /** boxes + props + meals + items + heals + revives */
  interactions: number;
  /** Separate fights: bursts of cross-team damage more than 3 s apart */
  skirmishes: number;
  /** Times the team with more total health changed (with hysteresis) */
  leadChanges: number;
  /** How far into the match (0..1) the eventual winner was still not clearly ahead */
  suspense: number;
  /** Winner was the team that lost the first cat */
  comeback: number;
  hasWinner: number;
  /** Share of match time when every living cat is packed into one ball */
  clumpShare: number;
  /** Share of 6x4 map cells visited by at least one cat */
  mapCoverage: number;
  /** 0..1 how evenly cat time is split between ACTIVITIES */
  activityEntropy: number;
  activity: Record<Activity, number>;
  damageBy: { melee: number; ranged: number; ult: number; item: number; world: number };
  winnerTeam: number | null;
  /** Average speed/attack multiplier from Energy over living cats (1 = never slowed by hunger) */
  energyScale: number;
  /** Share of cat-time slowed by hunger by more than 15% */
  hungryShare: number;
  /** Share of cat-time with Zoomies (tome or Pico's yowl) / Nine Lives shield active */
  zoomiesShare: number;
  shieldShare: number;
  /** Share of cat-time with the Well-Fed speed bonus */
  wellFedShare: number;
  /** Map-element interactions per team */
  teamInteractions: [number, number];
}

const ULT_CAUSES = new Set<string>([
  'hairball', 'hiss', 'scratcher', 'slam', 'bunny-kick', 'laser-crash', 'shadow-clone', 'pee', 'roomba',
]);
const ITEM_CAUSES = new Set<string>(['dish', 'pan', 'pillow', 'can', 'prop']);

export class SpectacleCollector {
  private readonly cells = new Set<number>();
  private readonly activity = new Float64Array(ACTIVITIES.length);
  private readonly mealGain = new Float64Array(6);
  private readonly mealIdle = new Float64Array(6);
  private readonly mealFeeder = new Uint8Array(6);
  private readonly mealStart = new Float64Array(6);
  private prevWellFed: boolean[] = [];
  private readonly seen = new Set<number>();
  private prevEnergy: number[] = [];
  private prevHp: number[] = [];
  private prevItem: boolean[] = [];
  private prevHeal: boolean[] = [];
  private prevSkill: boolean[] = [];
  private prevRevive: (PlayerId | null)[] = [];
  private prevReviveDone: number[] = [];
  private prevAlive: boolean[] = [];
  private lastCross = -99;
  private firstHit = -1;
  private firstKoTeam: number | null = null;
  private lead = 0;
  private readonly lastAhead: [number, number] = [0, 0];
  private clump = 0;
  private energyScale = 0;
  private hungry = 0;
  private zoomies = 0;
  private shield = 0;
  private wellFed = 0;
  private catSamples = 0;
  private samples = 0;
  private t = 0;
  private m = {
    boxes: 0, props: 0, meals: 0, feederMeals: 0, earlyMeals: 0, wellFeds: 0, energyEaten: 0, items: 0, heals: 0, revives: 0,
    reviveAttempts: 0, ults: 0, kos: 0, skirmishes: 0, leadChanges: 0, before: 0,
  };
  private readonly team: [number, number] = [0, 0];
  private readonly damage = { melee: 0, ranged: 0, ult: 0, item: 0, world: 0 };

  private interact(p: PlayerState | undefined): void {
    if (this.firstHit < 0) this.m.before++;
    if (p && p.team !== null) this.team[p.team]++;
  }

  onTick = (engine: GameEngine, tick: number): void => {
    this.t = tick / 60;
    if (tick === 0) {
      this.attach(engine);
      this.remember(engine);
      return;
    }
    const players = engine.players;
    for (const ev of engine.propBreakEvents) {
      if (this.seen.has(ev.id)) continue;
      this.seen.add(ev.id);
      if (ev.playerId === undefined) continue;
      if (ev.kind === 'box') this.m.boxes++;
      else this.m.props++;
      this.interact(players[ev.playerId]);
    }
    for (const p of players) {
      const i = p.id;
      const energyGain = p.isEating ? Math.max(0, p.energy - this.prevEnergy[i]) : 0;
      const hpFoodEquiv =
        p.isEating && p.eatingFeeder && RULES.feederHpPerFood > 0
          ? Math.max(0, p.hp - this.prevHp[i]) / RULES.feederHpPerFood
          : 0;
      const gain = Math.max(energyGain, hpFoodEquiv);
      if (gain > 0) {
        if (this.mealGain[i] === 0) this.mealStart[i] = this.t;
        this.mealGain[i] += gain;
        this.mealIdle[i] = 0;
        this.mealFeeder[i] = p.eatingFeeder ? 1 : 0;
        this.m.energyEaten += energyGain;
      } else if (this.mealGain[i] > 0 && (this.mealIdle[i] += 1 / 60) > 1) this.endMeal(p);
      const holds = p.kitchenItem !== null && p.kitchenItem !== undefined;
      if (holds && !this.prevItem[i]) {
        this.m.items++;
        this.interact(p);
      }
      if (p.isHealing && !this.prevHeal[i]) {
        this.m.heals++;
        this.interact(p);
      }
      if (p.skillActive !== null && !this.prevSkill[i]) this.m.ults++;
      const fed = isWellFed(p);
      if (fed && !this.prevWellFed[i]) this.m.wellFeds++;
      if (p.reviveTargetId !== null && this.prevRevive[i] === null) this.m.reviveAttempts++;
      if (p.reviveCompleteCount > this.prevReviveDone[i]) {
        this.m.revives++;
        this.interact(p);
      }
      if (this.prevAlive[i] && p.hp <= 0) {
        this.m.kos++;
        this.firstKoTeam ??= p.team;
      }
    }
    if (tick % 6 === 0) this.sample(engine);
    this.remember(engine);
  };

  private endMeal(p: PlayerState): void {
    if (this.mealGain[p.id] >= 12) {
      this.m.meals++;
      if (this.mealFeeder[p.id]) this.m.feederMeals++;
      if (this.mealStart[p.id] < 10) this.m.earlyMeals++;
      this.interact(p);
    }
    this.mealGain[p.id] = 0;
    this.mealIdle[p.id] = 0;
  }

  private remember(engine: GameEngine): void {
    const ps = engine.players;
    this.prevEnergy = ps.map((p) => p.energy);
    this.prevHp = ps.map((p) => p.hp);
    this.prevItem = ps.map((p) => p.kitchenItem !== null && p.kitchenItem !== undefined);
    this.prevHeal = ps.map((p) => p.isHealing);
    this.prevSkill = ps.map((p) => p.skillActive !== null);
    this.prevRevive = ps.map((p) => p.reviveTargetId);
    this.prevReviveDone = ps.map((p) => p.reviveCompleteCount);
    this.prevAlive = ps.map((p) => p.hp > 0);
    this.prevWellFed = ps.map((p) => isWellFed(p));
  }

  private sample(engine: GameEngine): void {
    const living = engine.players.filter((p) => p.hp > 0);
    this.samples++;
    let cx = 0;
    let cy = 0;
    const hp = [0, 0];
    for (const p of living) {
      cx += p.pos.x / living.length;
      cy += p.pos.y / living.length;
      if (p.team !== null) hp[p.team] += p.hp / p.maxHp;
      const col = Math.max(0, Math.min(5, Math.floor((p.pos.x / engine.arena.width) * 6)));
      const row = Math.max(0, Math.min(3, Math.floor((p.pos.y / engine.arena.height) * 4)));
      this.cells.add(row * 6 + col);
      const scale = engine.getEnergyStatScale(p);
      this.energyScale += scale;
      if (scale < 0.85) this.hungry++;
      if (p.zoomiesTimer > 0) this.zoomies++;
      if (p.shieldTimer > 0) this.shield++;
      if (isWellFed(p)) this.wellFed++;
      this.catSamples++;
      this.activity[ACTIVITIES.indexOf(this.activityOf(p, living))]++;
    }
    if (living.length > 2 && living.every((p) => Math.hypot(p.pos.x - cx, p.pos.y - cy) < 260)) this.clump++;
    const diff = hp[0] - hp[1];
    const now = diff > 0.15 ? 1 : diff < -0.15 ? -1 : 0;
    if (now !== 1) this.lastAhead[0] = this.t;
    if (now !== -1) this.lastAhead[1] = this.t;
    if (now !== 0 && now !== this.lead) {
      if (this.lead !== 0) this.m.leadChanges++;
      this.lead = now;
    }
  }

  private activityOf(p: PlayerState, living: PlayerState[]): Activity {
    if (p.skillActive !== null) return 'ult';
    if (p.isEating) return 'eat';
    if (p.isHealing) return 'heal';
    if (p.reviveTargetId !== null) return 'revive';
    if (p.kitchenItem || p.snowBackyard?.packing) return 'item';
    let d = Infinity;
    for (const o of living) if (o.team !== p.team) d = Math.min(d, Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y));
    return d < 190 ? 'melee' : d < 520 ? 'ranged' : 'travel';
  }

  /** Reads damage by cause by wrapping the engine's single damage entry point. */
  private attach(engine: GameEngine): void {
    const e = engine as unknown as {
      damagePlayer: (t: PlayerState, d: number, kx: number, ky: number, c: HitCause, a?: PlayerState, m?: unknown) => void;
    };
    const original = e.damagePlayer.bind(engine);
    e.damagePlayer = (target, dmg, kx, ky, cause, attacker, contact) => {
      const before = target.hp;
      original(target, dmg, kx, ky, cause, attacker, contact);
      const lost = before - target.hp;
      if (lost <= 0) return;
      if (!attacker || attacker.team === target.team) {
        this.damage.world += lost;
        return;
      }
      if (cause === 'melee') this.damage.melee += lost;
      else if (cause === 'spring') this.damage.ranged += lost;
      else if (ITEM_CAUSES.has(cause)) this.damage.item += lost;
      else if (ULT_CAUSES.has(cause)) this.damage.ult += lost;
      else this.damage.world += lost;
      if (this.firstHit < 0) this.firstHit = this.t;
      if (this.t - this.lastCross > 3) this.m.skirmishes++;
      this.lastCross = this.t;
    };
  }

  finish(engine: GameEngine, winnerTeam: number | null): SpectacleMetrics {
    for (const p of engine.players) this.endMeal(p);
    const m = this.m;
    const total = this.activity.reduce((a, b) => a + b, 0) || 1;
    let entropy = 0;
    const activity = {} as Record<Activity, number>;
    ACTIVITIES.forEach((name, i) => {
      const share = this.activity[i] / total;
      activity[name] = share;
      if (share > 0) entropy -= share * Math.log(share);
    });
    return {
      durationSec: this.t,
      firstHitSec: this.firstHit < 0 ? this.t : this.firstHit,
      interactionsBeforeFirstHit: m.before,
      boxes: m.boxes,
      props: m.props,
      meals: m.meals,
      feederMeals: m.feederMeals,
      earlyMeals: m.earlyMeals,
      wellFeds: m.wellFeds,
      energyEaten: m.energyEaten,
      items: m.items,
      heals: m.heals,
      revives: m.revives,
      reviveAttempts: m.reviveAttempts,
      ults: m.ults,
      kos: m.kos,
      interactions: m.boxes + m.props + m.meals + m.items + m.heals + m.revives,
      skirmishes: m.skirmishes,
      leadChanges: m.leadChanges,
      suspense: winnerTeam === null ? 1 : this.lastAhead[winnerTeam === 0 ? 0 : 1] / Math.max(0.1, this.t),
      comeback: winnerTeam !== null && this.firstKoTeam === winnerTeam ? 1 : 0,
      hasWinner: winnerTeam !== null ? 1 : 0,
      clumpShare: this.clump / Math.max(1, this.samples),
      mapCoverage: this.cells.size / 24,
      activityEntropy: entropy / Math.log(ACTIVITIES.length),
      energyScale: this.energyScale / Math.max(1, this.catSamples),
      hungryShare: this.hungry / Math.max(1, this.catSamples),
      zoomiesShare: this.zoomies / Math.max(1, this.catSamples),
      shieldShare: this.shield / Math.max(1, this.catSamples),
      wellFedShare: this.wellFed / Math.max(1, this.catSamples),
      activity,
      damageBy: { ...this.damage },
      winnerTeam,
      teamInteractions: [...this.team],
    };
  }
}
