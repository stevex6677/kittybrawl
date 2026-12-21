import {
  dirTo,
  dist,
  getElevationRangeMult,
  hasClearCombatLOS,
  hasClearProjectileLOS,
  normalize,
  outsideArena,
  shouldJumpAlongDirection,
  type ObservedCat,
  type TeamAgent,
  type TeamObservation,
  type Vec2,
} from '../../src/tournament';
import {
  buildAvoidPoints,
  computeDodge,
  createBrawlCore,
  followPathTo,
  nearestEnemyTo,
  type BrawlCore,
  type Frame,
  type Orders,
} from './brawlCore';
import { RULES } from './rules';

/**
 * What a team chooses to do besides brawling. Values are measured in pixels of detour the team is
 * willing to make (260 px is about one second of walking); 0 switches the behaviour off.
 */
export interface Strategy {
  /** Mystery box */
  box: number;
  /** A full meal for a starving cat */
  food: number;
  /** One point of missing ultimate charge (boxes, props and food can give charge) */
  ult: number;
  /** Knocking a cup / remote off furniture */
  prop: number;
  /** Grabbing a pan, dish or pillow */
  item: number;
  /** Licking a downed teammate back up */
  revive: number;
  /** Enemy distance (px) that still counts as safe enough to revive */
  reviveSafe: number;
  /** Using a Healing Pack when badly hurt */
  heal: number;
  /** Energy fraction below which a cat feels hungry, and fraction at which it stops eating */
  eatBelow: number;
  eatUntil: number;
  /** Topping up past the Well-Fed threshold for its speed burst (also makes the cat eat that far) */
  wellFed: number;
  /** Errands are dropped when an enemy gets this close (px) */
  safe: number;
  /** Extra caution about targets that enemies reach first (multiplier on the lost race distance) */
  contest: number;
  /** Penalty (px) for running errands while a teammate is fighting */
  support: number;
  /** Start a fight only with at least this share of the total team strength (0 = always charge) */
  engage: number;
  /** Break off a running fight when the team's share of total strength drops below this */
  retreat: number;
  /** A cat below this health fraction runs from the brawl on its own */
  fleeHp: number;
  /** Distance kept while not engaging (px) */
  standoff: number;
  /** Break boxes with a thrown spring from afar (1) or only by paw (0) */
  boxSpring: number;
  /** Dash on errands while above this energy fraction (>1 = never) */
  errandDash: number;
}

/** Today's meta: never leaves the brawl. */
export const RUSH: Strategy = {
  box: 0, food: 0, ult: 0, prop: 0, item: 0, revive: 0, reviveSafe: 240, heal: 0,
  eatBelow: 0.4, eatUntil: 0.9, wellFed: 0, safe: 240, contest: 1, support: 0,
  engage: 0, retreat: 0, fleeHp: 0, standoff: 420, boxSpring: 0, errandDash: 2,
};

/** The optimum under the current rules, found by search.mjs: grab the flank boxes and a bite of food first, then fight. */
export const FEAST: Strategy = {
  box: 772, food: 455, ult: 18.4, prop: 411, item: 65, revive: 408, reviveSafe: 182, heal: 51,
  eatBelow: 0.78, eatUntil: 0.82, wellFed: 75, safe: 122, contest: 1.4, support: 424,
  engage: 0.39, retreat: 0, fleeHp: 0.04, standoff: 424, boxSpring: 0.11, errandDash: 0.77,
};

type Task =
  | { kind: 'box'; id: string; pos: Vec2; z: number }
  | { kind: 'spring'; id: string; pos: Vec2; z: number; mega?: boolean }
  | { kind: 'treat'; id: string; pos: Vec2; tip: Vec2; open: boolean }
  | { kind: 'feeder'; id: string; pos: Vec2 }
  | { kind: 'prop'; id: string; pos: Vec2; z: number; edge: Vec2 }
  | { kind: 'item'; id: string; pos: Vec2; z: number }
  | { kind: 'revive'; id: string; pos: Vec2; z: number }
  | { kind: 'heal'; id: string; pos: Vec2 };

interface Offer {
  task: Task;
  value: number;
  /** Several cats may take this one together */
  shared?: boolean;
}

const strength = (c: ObservedCat, obs: TeamObservation): number => {
  const e = Math.min(1, c.energy / c.maxEnergy / 0.7);
  const scale = obs.config.energyMinPct / 100 + (1 - obs.config.energyMinPct / 100) * e;
  let s = (c.hp + c.healPackRemaining * 0.5) * scale;
  if (c.zoomiesTimer > 1) s *= 1.4;
  if (c.shieldTimer > 1) s *= 1.5;
  if (c.megaShotCharges > 0) s += 15 * c.megaShotCharges;
  if (c.skillMeter >= 99 || c.skillActive) s += 45;
  return s;
};

export class StrategyMind {
  private readonly current = new Map<number, string>();
  /** For match reports: how many ticks each cat spent on each kind of errand */
  readonly taskTicks: Record<string, number> = {};

  constructor(
    private readonly core: BrawlCore,
    private readonly s: Strategy
  ) {}

  reset(): void {
    this.current.clear();
  }

  plan(obs: TeamObservation): Orders {
    const orders: Orders = new Map();
    const s = this.s;
    const mine = obs.myCats.filter((c) => c.alive);
    const enemies = obs.enemyCats.filter((c) => c.alive);
    if (mine.length === 0 || enemies.length === 0) return orders;

    const busy = new Map<string, number>();
    const free: ObservedCat[] = [];
    for (const cat of mine) {
      const stuck =
        cat.skillActive !== null || cat.laserHookedBy !== null || cat.bunnyGrabbedBy !== null ||
        cat.reversedTimer > 1.5 || outsideArena(obs.arena, cat.pos, 0);
      if (stuck) this.current.delete(cat.id);
      else free.push(cat);
    }

    const offers = this.offers(obs, mine, enemies);
    const fighting = mine.filter((c) => nearestEnemyTo(c.pos, enemies).d < 190);

    // Greedy best cat/errand pairs
    const pairs: { cat: ObservedCat; offer: Offer; score: number }[] = [];
    for (const cat of free) {
      const near = nearestEnemyTo(cat.pos, enemies).d;
      for (const offer of offers) {
        const score = this.score(obs, cat, offer, enemies, near, fighting);
        if (score > 0) pairs.push({ cat, offer, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score || a.cat.id - b.cat.id);
    const assigned = new Map<number, Task>();
    for (const { cat, offer } of pairs) {
      if (assigned.has(cat.id)) continue;
      const taken = busy.get(offer.task.id) ?? 0;
      if (taken >= (offer.shared ? 2 : 1)) continue;
      busy.set(offer.task.id, taken + 1);
      assigned.set(cat.id, offer.task);
    }

    // Should the cats without an errand pick a fight right now?
    const ours = mine.reduce((sum, c) => sum + strength(c, obs), 0);
    const theirs = enemies.reduce((sum, c) => sum + strength(c, obs), 0);
    const share = ours / Math.max(1, ours + theirs);
    const lastCall = obs.simTime > obs.maxSeconds - 18;
    const engage = lastCall || (fighting.length > 0 ? share >= s.retreat : share >= s.engage);

    for (const cat of free) {
      const task = assigned.get(cat.id);
      if (task) {
        this.current.set(cat.id, task.id);
        this.taskTicks[task.kind] = (this.taskTicks[task.kind] ?? 0) + 1;
        orders.set(cat.id, this.perform(obs, cat, task, enemies));
        continue;
      }
      this.current.delete(cat.id);
      const hurt = !lastCall && cat.hp < cat.maxHp * s.fleeHp && mine.length > 1 && cat.skillMeter < 99;
      if (!engage || hurt) orders.set(cat.id, this.holdBack(obs, cat, mine, enemies));
    }
    return orders;
  }

  private offers(obs: TeamObservation, mine: ObservedCat[], enemies: ObservedCat[]): Offer[] {
    const s = this.s;
    const out: Offer[] = [];
    const maxClimbZ = obs.mapId === 'kitchen' ? 200 : 100;
    if (s.box > 0 || s.ult > 0) {
      for (const b of obs.boxes) {
        if ((b.z ?? 0) > maxClimbZ) continue;
        out.push({ task: { kind: 'box', id: `b${b.id}`, pos: b.pos, z: b.z ?? 0 }, value: s.box });
      }
    }
    if (s.box > 0 || s.prop > 0) {
      for (const d of obs.darts) {
        if (!d.alive || !d.grounded || !d.collectible || d.pickupDelay > 0.15) continue;
        if (d.z < 70 || d.z > 105) continue;
        out.push({
          task: { kind: 'spring', id: `s${d.id}`, pos: d.pos, z: d.z, mega: Boolean(d.megaShot) },
          value: d.megaShot ? Math.max(s.box, 420) : Math.max(s.prop, 260),
        });
      }
    }
    if (s.food > 0) {
      for (const t of obs.treats) {
        if (t.amount < 6) continue;
        const tip = { x: t.pos.x + Math.cos(t.angle) * 14, y: t.pos.y + Math.sin(t.angle) * 14 };
        out.push({ task: { kind: 'treat', id: `t${t.id}`, pos: t.pos, tip, open: t.opened }, value: s.food });
      }
      const f = obs.feeder;
      if (f && (f.amount > 12 || f.dispensePendingFood > 0 || (f.timer < 1.5 && !f.isFull))) {
        out.push({ task: { kind: 'feeder', id: 'feeder', pos: f.bowlPos }, value: s.food, shared: true });
      }
    }
    if (s.prop > 0) {
      for (const p of obs.pushableProps) {
        if (p.state !== 'on-surface' || p.z > maxClimbZ) continue;
        out.push({
          task: { kind: 'prop', id: `p${p.id}`, pos: p.pos, z: p.z, edge: p.nearestEdgeDir },
          value: s.prop,
        });
      }
    }
    if (s.item > 0) {
      obs.kitchenItems.forEach((k, i) => {
        if (k.state !== 'ready' || k.rackAccess || k.kind === 'can') return;
        out.push({
          task: { kind: 'item', id: `k${i}`, pos: k.pos, z: k.z },
          value: s.item * (k.kind === 'pan' ? 1.4 : 1),
        });
      });
    }
    if (s.revive > 0 && enemies.length > 0) {
      for (const d of obs.myCats) {
        if (d.alive || outsideArena(obs.arena, d.pos, 10)) continue;
        out.push({
          task: { kind: 'revive', id: `r${d.id}`, pos: d.pos, z: d.z },
          value: s.revive * (1 + d.reviveProgress),
          shared: true,
        });
      }
    }
    if (s.heal > 0) {
      for (const c of mine) {
        if (c.healPackRemaining > 4 && c.hp < c.maxHp * 0.75) {
          out.push({ task: { kind: 'heal', id: `h${c.id}`, pos: c.pos }, value: s.heal });
        }
      }
    }
    return out;
  }

  private score(
    obs: TeamObservation,
    cat: ObservedCat,
    offer: Offer,
    enemies: ObservedCat[],
    nearEnemy: number,
    fighting: ObservedCat[]
  ): number {
    const s = this.s;
    const cfg = obs.config;
    const { task } = offer;
    const missingUlt = 100 - cat.skillMeter;
    let value = offer.value;
    if (task.kind === 'box' || task.kind === 'prop') value += s.ult * Math.min(RULES.breakSkillGain, missingUlt);
    if (task.kind === 'treat' || task.kind === 'feeder') {
      const frac = cat.energy / cat.maxEnergy;
      const hpFrac = cat.hp / cat.maxHp;
      const eating = cat.isEating && this.current.get(cat.id) === task.id;
      const feederHeal = task.kind === 'feeder' && RULES.feederHpPerFood > 0 && hpFrac < 0.85;
      const sprint = s.wellFed > 0 && RULES.wellFedFrac <= 1 && frac < RULES.wellFedFrac;
      // Seconds of sprint a full meal buys: the time Energy takes to drain back below Well-Fed
      const sprintSec = (1 - RULES.wellFedFrac) * cfg.energyDrainMinutes * 60;
      const until = sprint ? Math.max(s.eatUntil, Math.min(1, RULES.wellFedFrac + 0.02)) : s.eatUntil;
      if (!feederHeal && (frac >= until || (!eating && frac >= s.eatBelow && !sprint))) return 0;
      const energyRoom = Math.max(0, cat.maxEnergy * until - cat.energy);
      const hpFoodRoom = feederHeal ? Math.max(0, cat.maxHp - cat.hp) / RULES.feederHpPerFood : 0;
      const room = Math.max(energyRoom, hpFoodRoom);
      value =
        value * Math.min(1, room / 50) +
        s.ult * Math.min(energyRoom * RULES.foodSkillPerEnergy, missingUlt);
      if (feederHeal) value += value * 0.45 * (1 - hpFrac);
      if (sprint) value += s.wellFed * ((RULES.wellFedSpeed - 1) * 10) * (sprintSec / 6);
    }
    if (task.kind === 'spring') {
      const totalCarry = cat.springs + cat.megaShotCharges;
      const isMegaTask = Boolean(task.mega);
      if (cat.holdingKitchenItem) return 0;
      if (isMegaTask) {
        if (cat.megaShotCharges >= 3) return 0;
      } else {
        if (totalCarry >= 3) return 0;
        value *= totalCarry === 0 ? 1.35 : totalCarry === 1 ? 0.95 : 0.45;
      }
    }
    if (task.kind === 'item' && cat.holdingKitchenItem) return 0;
    if (task.kind === 'heal') {
      if (task.id !== `h${cat.id}`) return 0;
      value *= (1 - cat.hp / cat.maxHp) * 1.4;
    }
    if (
      cat.holdingKitchenItem &&
      task.kind !== 'revive' &&
      cat.holdingKitchenItem.kind !== 'pan' &&
      cat.holdingKitchenItem.kind !== 'pillow'
    ) {
      return 0;
    }

    const reach = task.kind === 'box' ? 80 : task.kind === 'heal' ? 0 : 55;
    const cost = Math.max(0, dist(cat.pos, task.pos) * 1.15 - reach);
    const enemyAt = nearestEnemyTo(task.pos, enemies).d;
    // A cat already in a brawl gets hit in the back when it walks away
    const quick = (task.kind === 'box' || task.kind === 'prop' || task.kind === 'item') && cost < 60;
    const safe = task.kind === 'revive' ? s.reviveSafe : s.safe;
    if (!quick && (nearEnemy < safe || enemyAt < safe * 0.8)) return 0;
    if (quick && nearEnemy < 110) return 0;
    const race = Math.max(0, cost - enemyAt);
    const sticky = this.current.get(cat.id) === task.id ? 130 : 0;
    const helpWanted = fighting.some((f) => f.id !== cat.id) ? s.support : 0;
    return value + sticky - cost - race * s.contest - (task.kind === 'revive' ? 0 : helpWanted);
  }

  private walk(
    obs: TeamObservation,
    cat: ObservedCat,
    goal: Vec2,
    stop: number,
    enemies: ObservedCat[],
    climb: boolean,
    avoidDowned = true
  ): Frame {
    const frame: Frame = {};
    const path = followPathTo(
      this.core.state, obs, cat, goal, stop, obs.tick, buildAvoidPoints(obs, cat, avoidDowned), climb || cat.z > 14
    );
    let dir = path.dir;
    const dodge = computeDodge(obs, cat, enemies, new Set(obs.myCats.map((c) => c.id)));
    if (dodge.dir) {
      dir = dodge.urgent || !dir ? dodge.dir : normalize(dir.x + dodge.dir.x * 0.8, dir.y + dodge.dir.y * 0.8) ?? dir;
    }
    if (!dir) return frame;
    frame.directMoveVector = dir;
    frame.aimVector = dir;
    const onFeet = cat.jumpPhase === 'grounded' || cat.jumpPhase === 'land';
    if ((climb || cat.z > 14) && onFeet && cat.jumpCooldownTimer <= 0.02 &&
        shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, dir)) {
      frame.jumpPressed = true;
    } else if (
      path.remaining > 260 && cat.energy / cat.maxEnergy > this.s.errandDash && cat.dashCooldownTimer <= 0.03 &&
      cat.hitstunTimer <= 0.02 && !cat.holdingKitchenItem
    ) {
      const probe = { x: cat.pos.x + dir.x * 130, y: cat.pos.y + dir.y * 130 };
      if (!outsideArena(obs.arena, probe, 20)) frame.dashPressed = true;
    }
    // Throw at whoever is in reach on the way
    if (!frame.jumpPressed && !frame.dashPressed) this.potshot(obs, cat, enemies, frame);
    return frame;
  }

  private potshot(obs: TeamObservation, cat: ObservedCat, enemies: ObservedCat[], frame: Frame): void {
    if (cat.dartCooldownTimer > 0.03 || (cat.springs <= 0 && cat.megaShotCharges <= 0)) return;
    if (
      cat.holdingKitchenItem &&
      (cat.holdingKitchenItem.kind === 'pan' || cat.holdingKitchenItem.kind === 'pillow')
    ) {
      return;
    }
    const { e, d } = nearestEnemyTo(cat.pos, enemies);
    if (!e || d > obs.config.dartRange * getElevationRangeMult(cat.z) * 0.85) return;
    if (!hasClearProjectileLOS(obs.arena, cat.pos, e.pos, cat.z, e.z, 16)) return;
    const aim = dirTo(cat.pos, { x: e.pos.x + e.vel.x * 0.1, y: e.pos.y + e.vel.y * 0.1 });
    if (!aim) return;
    frame.aimVector = aim;
    frame.dartPressed = true;
  }

  private perform(obs: TeamObservation, cat: ObservedCat, task: Task, enemies: ObservedCat[]): Frame {
    const d = dist(cat.pos, task.pos);
    const ready = cat.meleePhase === 'idle' && cat.meleeCooldownTimer <= 0.02 && cat.hitstunTimer <= 0.02;
    const aim = dirTo(cat.pos, task.pos) ?? undefined;
    switch (task.kind) {
      case 'box': {
        const level = Math.abs(cat.z - task.z) <= 46;
        if (d <= 88 && level && hasClearCombatLOS(obs.arena, cat.pos, task.pos)) {
          return { aimVector: aim, meleePressed: ready };
        }
        if (
          this.s.boxSpring >= 0.5 && cat.springs > 0 && cat.dartCooldownTimer <= 0.03 && d > 110 &&
          d < obs.config.dartRange * 0.8 && task.z < 40 && !cat.holdingKitchenItem &&
          hasClearProjectileLOS(obs.arena, cat.pos, task.pos, cat.z, task.z, 16)
        ) {
          return { aimVector: aim, directMoveVector: aim, dartPressed: true };
        }
        return this.walk(obs, cat, task.pos, level ? 56 : 24, enemies, task.z > 40);
      }
      case 'spring':
        return this.walk(obs, cat, task.pos, 24, enemies, task.z > 14);
      case 'prop': {
        if (Math.abs(cat.z - task.z) <= 20 && cat.z > 14 && d <= 70) {
          return { aimVector: task.edge, meleePressed: ready };
        }
        return this.walk(obs, cat, task.pos, 26, enemies, true);
      }
      case 'item': {
        if (d <= 76 && Math.abs(cat.z - task.z) <= 58 && hasClearCombatLOS(obs.arena, cat.pos, task.pos)) {
          return { aimVector: aim, meleePressed: ready };
        }
        return this.walk(obs, cat, task.pos, 32, enemies, task.z > 14);
      }
      case 'treat': {
        if (dist(cat.pos, task.tip) <= 60) {
          return task.open
            ? { aimVector: aim, meleeHeld: true }
            : { aimVector: aim, meleePressed: ready, meleeHeld: true };
        }
        return this.walk(obs, cat, task.tip, 40, enemies, false);
      }
      case 'feeder':
        if (d <= 62) return { aimVector: aim, meleeHeld: true };
        return this.walk(obs, cat, task.pos, 44, enemies, false);
      case 'revive':
        if (cat.reviveTargetId !== null || d <= 60) return {};
        return this.walk(obs, cat, task.pos, 44, enemies, task.z > 14, false);
      case 'heal':
        return { meleeHeld: true };
    }
  }

  /** Not ready to fight: keep out of reach, stay with the team and throw whatever is at hand. */
  private holdBack(obs: TeamObservation, cat: ObservedCat, mine: ObservedCat[], enemies: ObservedCat[]): Frame {
    const { e, d } = nearestEnemyTo(cat.pos, enemies);
    const frame: Frame = {};
    if (!e) return frame;
    const away = dirTo(e.pos, cat.pos) ?? { x: 1, y: 0 };
    let cx = 0;
    let cy = 0;
    for (const m of mine) {
      cx += m.pos.x / mine.length;
      cy += m.pos.y / mine.length;
    }
    const together = dirTo(cat.pos, { x: cx, y: cy }) ?? { x: 0, y: 0 };
    const middle = dirTo(cat.pos, { x: obs.arena.width / 2, y: obs.arena.height / 2 }) ?? { x: 0, y: 0 };
    const flee = d < this.s.standoff ? 1 : 0;
    const far = Math.hypot(cx - cat.pos.x, cy - cat.pos.y);
    let x = away.x * flee + together.x * (far > 190 ? 0.7 : 0) + middle.x * 0.45 * flee;
    let y = away.y * flee + together.y * (far > 190 ? 0.7 : 0) + middle.y * 0.45 * flee;
    const dodge = computeDodge(obs, cat, enemies, new Set(obs.myCats.map((c) => c.id)));
    if (dodge.dir) {
      x += dodge.dir.x * (dodge.urgent ? 3 : 0.9);
      y += dodge.dir.y * (dodge.urgent ? 3 : 0.9);
    }
    const dir = normalize(x, y);
    if (dir && Math.hypot(x, y) > 0.25) {
      const goal = { x: cat.pos.x + dir.x * 170, y: cat.pos.y + dir.y * 170 };
      if (!outsideArena(obs.arena, goal, 30)) {
        const path = followPathTo(this.core.state, obs, cat, goal, 10, obs.tick, buildAvoidPoints(obs, cat), cat.z > 14);
        if (path.dir) {
          frame.directMoveVector = path.dir;
          if (d < 210 && cat.energy > cat.maxEnergy * 0.2 && cat.dashCooldownTimer <= 0.03 && cat.hitstunTimer <= 0.02 &&
              !cat.holdingKitchenItem) {
            return { ...frame, aimVector: path.dir, dashPressed: true };
          }
        }
      }
    }
    frame.aimVector = dirTo(cat.pos, e.pos) ?? undefined;
    this.potshot(obs, cat, enemies, frame);
    return frame;
  }
}

/** A team that brawls exactly like the strongest league bot but follows `strategy` for everything else. */
export function createStrategyBot(id: string, strategy: Partial<Strategy> = {}, name = id): TeamAgent {
  const core = createBrawlCore();
  const s: Strategy = { ...RUSH, ...strategy };
  const mind = new StrategyMind(core, s);
  const usesMap = s.box + s.food + s.ult + s.prop + s.item + s.revive + s.heal + s.engage + s.retreat + s.fleeHp > 0;
  return {
    id,
    name,
    pickCat: (draft) => core.pickCat(draft),
    onMatchStart: () => {
      core.reset();
      mind.reset();
    },
    decide: (obs) => core.decide(obs, usesMap ? mind.plan(obs) : undefined),
  };
}
