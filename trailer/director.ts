/**
 * Trailer director: stages deterministic 3v3 shots on the real GameEngine.
 * The same code runs headless in Node (to scout seeds) and inside the live game page (to film).
 * Cats are driven through ordinary PlayerControlFrames: scripted "actors" for the set pieces,
 * the game's own CatAiBrain for everyone else.
 */
import { CatAiBrain } from '../src/ai/catAi';
import { sanitizeGameConfig } from '../src/config';
import type { GameEngine } from '../src/engine';
import { findArenaPath } from '../src/ai/nav';
import { createSeededRng, deriveSeed } from '../src/rng';
import type { AiDifficulty, ArenaSize, CatBreed, PlayerControlFrame, PlayerState, Vec2 } from '../src/types';
import settings from '../config/settings.json';

export const DT = 1 / 60;
export type Frame = PlayerControlFrame;

export interface CamFocus { x: number; z: number; zoomFrac: number; smoothBoost?: number; direct?: boolean }

export interface Shot {
  id: string;
  map: string;
  size?: ArenaSize;
  /** Slots 0,2,4 = Red, 1,3,5 = Blue. */
  breeds: CatBreed[];
  seed: number;
  /** Simulated seconds. */
  dur: number;
  ai?: AiDifficulty | AiDifficulty[];
  config?: Record<string, number | boolean>;
  setup?: (e: GameEngine, d: Director) => void;
  scripts?: Record<number, (a: Actor) => Generator<Frame, void, unknown>>;
  tick?: (e: GameEngine, t: number, d: Director) => void;
  cam?: (e: GameEngine, t: number, d: Director) => CamFocus | null;
  /** Extra camera height (world units), for high perches. */
  lift?: (e: GameEngine, t: number, d: Director) => number;
  /** Playback speed at shot time t (slow motion / speed ramps); affects the whole sim step. */
  speed?: (t: number, e: GameEngine, d: Director) => number;
  /** 1 = the next KO wins the match (dramatic finish), default 5. */
  roundsToWin?: number;
}

export const empty = (): Frame => ({
  aimVector: null, directMoveVector: null, rawMoveVector: null, moveTaps: 0, brakeTaps: 0,
  dashPressed: false, jumpPressed: false, jumpHeld: false, meleePressed: false, meleeHeld: false,
  dartPressed: false, dartHeld: false,
});

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const dirTo = (a: Vec2, b: Vec2): Vec2 => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};

/** Handle for one scripted cat: every helper yields one control frame per simulation tick. */
export class Actor {
  constructor(readonly d: Director, readonly id: number) {}
  get e(): GameEngine { return this.d.engine; }
  get p(): PlayerState { return this.e.players[this.id]; }
  get t(): number { return this.d.t; }
  cat(id: number): PlayerState { return this.e.players[id]; }

  move(dir: Vec2, extra: Partial<Frame> = {}): Frame {
    return { ...empty(), aimVector: dir, directMoveVector: dir, rawMoveVector: dir, ...extra };
  }
  *wait(sec: number, face?: () => Vec2): Generator<Frame> {
    const end = this.t + sec;
    while (this.t < end - 1e-6) yield { ...empty(), aimVector: face ? dirTo(this.p.pos, face()) : null };
  }
  *until(cond: () => boolean, max = 10, face?: () => Vec2): Generator<Frame> {
    const end = this.t + max;
    while (!cond() && this.t < end) yield { ...empty(), aimVector: face ? dirTo(this.p.pos, face()) : null };
  }
  *go(to: Vec2 | (() => Vec2), tol = 14, max = 8, dash = false): Generator<Frame> {
    const end = this.t + max;
    const target = typeof to === 'function' ? to : () => to;
    let first = dash;
    while (this.t < end && dist(this.p.pos, target()) > tol) {
      yield this.move(dirTo(this.p.pos, target()), { dashPressed: first });
      first = false;
    }
  }
  /** Walk around obstacles with the game's own nav grid. */
  *path(to: Vec2 | (() => Vec2), tol = 22, max = 10): Generator<Frame> {
    const end = this.t + max;
    const target = typeof to === 'function' ? to : () => to;
    let pts: Vec2[] = [];
    let next = 0;
    while (this.t < end && dist(this.p.pos, target()) > tol) {
      if (this.t >= next) {
        next = this.t + 0.3;
        pts = (findArenaPath(this.e.arena, this.p.pos, target()) as Vec2[] | null) ?? [];
      }
      while (pts.length && dist(this.p.pos, pts[0]) < 24) pts.shift();
      yield this.move(dirTo(this.p.pos, pts[0] ?? target()));
    }
  }
  *jump(toward: Vec2): Generator<Frame> {
    const d = dirTo(this.p.pos, toward);
    yield this.move(d, { jumpPressed: true });
    const end = this.t + 1.6;
    let air = false;
    while (this.t < end) {
      if (this.p.jumpPhase === 'airborne') air = true;
      if (air && this.p.jumpPhase !== 'airborne') break;
      if (!air && this.p.jumpPhase === 'grounded' && this.t > end - 1.2) break;
      yield { ...empty(), aimVector: dirTo(this.p.pos, toward) };
    }
  }
  *dash(toward: Vec2): Generator<Frame> {
    const d = dirTo(this.p.pos, toward);
    yield this.move(d, { dashPressed: true });
    for (let i = 0; i < 9; i++) yield this.move(d);
  }
  *paw(toward?: Vec2): Generator<Frame> {
    const aim = toward ? dirTo(this.p.pos, toward) : null;
    yield { ...empty(), aimVector: aim, meleePressed: true };
    yield* this.wait(0.12, toward ? () => toward : undefined);
  }
  /** Hold to show the aim arc, then release (springs, plates, bowls, cans all share this input). */
  *toss(at: () => Vec2, aimSec = 0.45): Generator<Frame> {
    const end = this.t + aimSec;
    yield { ...empty(), aimVector: dirTo(this.p.pos, at()), dartPressed: true, dartHeld: true };
    while (this.t < end) yield { ...empty(), aimVector: dirTo(this.p.pos, at()), dartHeld: true };
    yield { ...empty(), aimVector: dirTo(this.p.pos, at()), dartHeld: false };
    yield* this.wait(0.22, at);
  }
  *quick(at: () => Vec2): Generator<Frame> {
    yield { ...empty(), aimVector: dirTo(this.p.pos, at()) };
    yield { ...empty(), aimVector: dirTo(this.p.pos, at()), dartPressed: true };
    yield* this.wait(0.28, at);
  }
  /** Unleash the signature skill (meter must be full). */
  *skill(toward?: () => Vec2): Generator<Frame> {
    const aim = () => (toward ? dirTo(this.p.pos, toward()) : null);
    yield { ...empty(), aimVector: aim(), jumpPressed: true, jumpHeld: true };
    const end = this.t + 1.2;
    while (!this.p.skillActive && this.t < end) yield { ...empty(), aimVector: aim(), jumpHeld: true };
  }
  /** Hand this cat over to the built-in AI for a while. */
  *ai(sec: number): Generator<Frame> {
    const end = this.t + sec;
    while (this.t < end) yield this.d.aiFrame(this.id);
  }
}

const pageRandom = Math.random;

export class Director {
  t = 0;
  tick = 0;
  /** Speed used by the latest step (the recorder slows the page clock to match). */
  rate = 1;
  readonly brains: CatAiBrain[] = [];
  private readonly gens = new Map<number, Generator<Frame, void, unknown>>();
  private readonly brainRng: () => number;
  readonly notes: string[] = [];

  constructor(readonly engine: GameEngine, readonly shot: Shot) {
    this.brainRng = createSeededRng(deriveSeed(shot.seed, 'brains'));
    const e = engine;
    const n = shot.breeds.length;
    this.withRng(() => {
      e.updateConfig(sanitizeGameConfig({ ...settings.game, ...(shot.config ?? {}) } as never));
      e.paused = true;
      e.roundsToWin = shot.roundsToWin ?? 5;
      e.roundIntroEnabled = false;
      e.setRandomArenaRotation(null);
      e.setTeams(Array.from({ length: 10 }, (_, i) => (i % 2) as 0 | 1));
      for (let i = 0; i < 10; i++) e.setPlayerAi(i, null);
      // Two passes so unique-breed swaps settle.
      for (let pass = 0; pass < 2; pass++) shot.breeds.forEach((b, i) => e.setBreed(i, b));
      e.setPlayerCount(n, true);
      e.setSeed(deriveSeed(shot.seed, 'sim'));
      e.setArena(shot.map, shot.size ?? 'small', true);
      e.paused = false;
      e.roundIntroPlayed = true; // no round-start banner over the staged action
      for (let i = 0; i < n; i++) {
        const lvl = Array.isArray(shot.ai) ? shot.ai[i] : shot.ai;
        const b = new CatAiBrain(i, lvl ?? 'difficult');
        b.reset();
        this.brains.push(b);
      }
      shot.setup?.(e, this);
      for (const [id, fn] of Object.entries(shot.scripts ?? {})) {
        this.gens.set(Number(id), fn(new Actor(this, Number(id))));
      }
    });
  }

  private withRng<T>(fn: () => T): T {
    const prev = Math.random;
    Math.random = this.brainRng;
    try { return fn(); } finally { Math.random = prev; }
  }

  aiFrame(id: number): Frame {
    return this.brains[id].buildFrame(this.engine, DT);
  }

  /** Put a cat somewhere before the action starts (staging, like placing actors on their marks). */
  place(id: number, x: number, y: number, faceDeg = 0, z = 0): void {
    const p = this.engine.players[id];
    p.pos = { x, y };
    p.z = p.groundZ = z;
    p.facingAngle = (faceDeg * Math.PI) / 180;
  }

  /** Hand a ready item (plate, bowl, can, pan, pillow) to a cat before the action starts. */
  give(id: number, kind: string, pick: (i: { home: Vec2 }) => number = () => 0): void {
    const e = this.engine;
    const item = e.kitchenItems.filter((i) => i.kind === kind && i.state === 'ready').sort((a, b) => pick(a) - pick(b))[0];
    if (!item) return;
    item.state = 'held'; item.owner = id; item.age = 0;
    e.players[id].kitchenItem = item;
  }
  /** Clear random floor clutter so the staged action reads clearly. */
  tidy(opts: { bombs?: boolean; treats?: boolean; boxes?: boolean; props?: boolean; springs?: boolean } = {}): void {
    const e = this.engine;
    if (opts.bombs !== false) e.bombs = [];
    if (opts.treats !== false) e.treats = [];
    if (opts.boxes !== false) e.boxes = [];
    if (opts.props !== false) e.pushableProps = [];
    if (opts.springs) e.darts = [];
  }
  hp(id: number, frac: number): void { const p = this.engine.players[id]; p.hp = p.maxHp * frac; }
  score(red: number, blue: number): void {
    this.engine.teamWins = [red, blue];
    for (const p of this.engine.players) p.wins = p.team === 0 ? red : blue;
  }

  /** One simulation tick. */
  step(): void {
    this.withRng(() => {
      const e = this.engine;
      this.rate = Math.max(0.02, Math.min(1, this.shot.speed?.(this.t, e, this) ?? 1));
      const dt = DT * this.rate;
      this.shot.tick?.(e, this.t, this);
      if (this.shot.scripts) e.bombs = []; // No water balloons drifting through staged shots
      const frames = e.players.map((p) => {
        const g = this.gens.get(p.id);
        if (g) {
          const r = g.next();
          if (!r.done) return r.value;
          this.gens.delete(p.id);
        }
        return p.hp > 0 ? this.aiFrame(p.id) : empty();
      });
      // Prototype call: the live page swaps the instance's step() so only the director advances time.
      // The engine has its own seeded rng; give the sound synth (which runs inside step) the page's
      // Math.random back, or it eats the brains' sequence and a filmed take drifts from the scouted one.
      const brains = Math.random;
      Math.random = pageRandom;
      (Object.getPrototypeOf(e) as GameEngine).step.call(e, dt, frames);
      Math.random = brains;
      this.tick++;
      this.t += dt;
    });
  }
}

// ---------------------------------------------------------------------------
// Camera helpers
// ---------------------------------------------------------------------------

export interface CamKey { t: number; at: Vec2 | ((e: GameEngine) => Vec2); zoom: number; /** raise the aim point by this height */ h?: number | ((e: GameEngine) => number) }
const smooth = (u: number) => { const x = Math.max(0, Math.min(1, u)); return x * x * x * (x * (x * 6 - 15) + 10); };

/** Keyframed crane shot; targets may be live (e.g. a cat in flight). `lag` softens live targets. */
export function crane(keys: CamKey[], lag = 0.1): NonNullable<Shot['cam']> {
  let st: { t: number; x: number; y: number; z: number } | null = null;
  const val = (k: CamKey, e: GameEngine) => {
    const a = typeof k.at === 'function' ? k.at(e) : k.at;
    const h = typeof k.h === 'function' ? k.h(e) : k.h ?? 0;
    return { x: a.x, y: a.y - h * 0.95, z: k.zoom };
  };
  return (e, t) => {
    let i = 0;
    while (i < keys.length - 1 && keys[i + 1].t <= t) i++;
    const a = val(keys[i], e);
    const nx = keys[i + 1];
    const b = nx ? val(nx, e) : a;
    const u = nx ? smooth((t - keys[i].t) / Math.max(1e-3, nx.t - keys[i].t)) : 0;
    const want = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
    if (!st || t < st.t - 1e-6 || t - st.t > 0.5) st = { t, ...want };
    else {
      const k = lag > 0 ? 1 - Math.exp(-(t - st.t) / lag) : 1;
      st.x += (want.x - st.x) * k; st.y += (want.y - st.y) * k; st.z += (want.z - st.z) * k; st.t = t;
    }
    return { x: st.x, z: st.y, zoomFrac: st.z, direct: true };
  };
}
