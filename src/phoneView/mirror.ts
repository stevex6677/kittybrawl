import { GameEngine } from '../engine';
import { unpackEvent, VIEW_FIELDS, type ViewMessage, type ViewState } from './protocol';
import { applyPatch, type Json } from './treeDiff';

/** x, y, z, angle */
type Pose = [number, number, number, number];
interface Movable {
  pos: { x: number; y: number };
  z?: number;
  angle?: number;
  facingAngle?: number;
}

interface Pending {
  t: number;
  patch?: string;
  events?: Json[];
  poses: Map<string, Pose>;
}

/** How long the phone waits behind the big screen so motion stays smooth, in ms. */
const MIN_DELAY = 20;
const MAX_DELAY = 140;
/** The delay covers this share of the last updates; a rare hiccup just holds the picture for a moment. */
const TRIP_WINDOW = 90;
const TRIP_SHARE = 0.85;
/** Updates kept waiting at most; a phone whose screen was off skips ahead instead of piling them up. */
const MAX_QUEUE = 60;
/** A cat moving further than this between two updates was teleported (tunnel, respawn). */
const TELEPORT = 140;

const lerpAngle = (a: number, b: number, k: number): number =>
  a + (((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;

function eachMovable(state: ViewState, visit: (key: string, item: Movable) => void): void {
  for (const p of state.players) visit(`p${p.id}`, p);
  for (const c of state.shadowClones) visit(`c${c.id}`, c.state);
  for (const d of state.darts) visit(`d${d.id}`, d);
  for (const o of state.pushableProps) visit(`o${o.id}`, o);
  for (const m of state.tomes) visit(`m${m.id}`, m);
  for (const k of state.kayaks) visit(`b${k.id}`, k);
  for (const f of state.waterFish) visit(`f${f.id}`, f);
  for (const d of state.whirlpoolState?.ducks ?? []) visit(`w${d.id}`, d);
  state.kitchenItems.forEach((item, i) => visit(`k${i}`, item));
}

function readPoses(state: ViewState): Map<string, Pose> {
  const poses = new Map<string, Pose>();
  eachMovable(state, (key, it) =>
    poses.set(key, [it.pos.x, it.pos.y, it.z ?? 0, it.facingAngle ?? it.angle ?? 0])
  );
  return poses;
}

/**
 * Phone-side copy of the match. It never simulates anything: it holds a real `GameEngine` whose fields
 * are filled from the big screen, so the normal 3D renderer can draw it. Updates are played a few
 * dozen ms late, with cats and projectiles moved smoothly between two of them.
 */
export class EngineMirror {
  public readonly engine: GameEngine;
  /** Newest state received (`shown` lags behind it by the smoothing delay). */
  private head: ViewState;
  private shown: ViewState;
  private readonly queue: Pending[] = [];
  private current: Pending;
  /** Smallest (arrival - send time) seen: clock difference plus the fastest trip. */
  private clockOffset: number;
  /** Trip times of the last updates, in ms (includes the clock difference). */
  private readonly trips: number[] = [];
  private delay = 40;

  /** `sounds`: only for a phone without a big screen next to it. */
  constructor(
    key: Extract<ViewMessage, { k: 'key' }>,
    now: number,
    sounds: ConstructorParameters<typeof GameEngine>[1] = {}
  ) {
    this.engine = new GameEngine(key.config, sounds, key.teams.length);
    this.engine.roundIntroEnabled = false;
    this.clockOffset = now - key.t;
    this.head = this.shown = key.state as unknown as ViewState;
    this.current = { t: key.t, poses: new Map() };
    this.restart(key);
  }

  /** Smoothing delay in ms, for the on-screen readout. */
  public get delayMs(): number {
    return this.delay;
  }

  /** A new round, or a fresh start after falling behind. */
  public restart(key: Extract<ViewMessage, { k: 'key' }>): void {
    const { engine } = this;
    this.head = key.state as unknown as ViewState;
    this.shown = structuredClone(this.head);
    engine.config = key.config;
    engine.paused = true; // no round-start sound from the resets below
    engine.setTeams(key.teams);
    this.head.players.forEach((p) => (engine.breeds[p.id] = p.breed));
    if (engine.playerCount !== this.head.players.length) engine.setPlayerCount(this.head.players.length);
    // Also clears the leftover effects of the last round
    engine.setArena(key.arena, key.size);
    this.queue.length = 0;
    this.current = { t: key.t, poses: readPoses(this.head) };
    this.publish();
  }

  public receive(msg: Extract<ViewMessage, { k: 'd' }>, now: number): void {
    const trip = now - msg.t;
    // Creep up slowly so a drifting clock can't pin the offset forever
    this.clockOffset = Math.min(this.clockOffset + 0.01, trip);
    this.trips.push(trip);
    if (this.trips.length > TRIP_WINDOW) this.trips.shift();

    // `head` and `shown` must not share objects, so the patch is kept as text for its second use
    const patch = msg.p === undefined ? undefined : JSON.stringify(msg.p);
    if (msg.p !== undefined) applyPatch(this.head as unknown as Json, msg.p);
    this.queue.push({ t: msg.t, patch, events: msg.e, poses: readPoses(this.head) });
    if (this.queue.length > MAX_QUEUE) this.showNext(false);
  }

  /** Moves the shown state to "now, minus the smoothing delay". */
  public advance(now: number, dt: number): void {
    const sorted = [...this.trips].sort((a, b) => a - b);
    const usual = sorted[Math.floor(sorted.length * TRIP_SHARE)] ?? this.clockOffset;
    const wanted = Math.min(MAX_DELAY, Math.max(MIN_DELAY, usual - this.clockOffset + 17));
    this.delay += (wanted - this.delay) * Math.min(1, dt * 2);
    const showAt = now - this.clockOffset - this.delay;

    while (this.queue.length > 0 && this.queue[0].t <= showAt) this.showNext(true);
    this.blend(showAt);

    const { paused, hitstopTimer, timeScale } = this.engine;
    if (!paused && hitstopTimer <= 0) this.engine.stepRemoteEffects(dt * timeScale);
  }

  private showNext(withEffects: boolean): void {
    const next = this.queue.shift()!;
    if (next.patch) applyPatch(this.shown as unknown as Json, JSON.parse(next.patch) as Json);
    this.current = next;
    this.publish();
    if (!withEffects || !next.events) return;
    for (const ev of next.events) this.engine.playRemoteEvent(unpackEvent(ev, this.shown.players));
  }

  private publish(): void {
    for (const key of VIEW_FIELDS) (this.engine[key] as unknown) = this.shown[key];
  }

  private blend(showAt: number): void {
    const from = this.current;
    const to = this.queue[0];
    const k = to ? Math.min(1, Math.max(0, (showAt - from.t) / Math.max(1, to.t - from.t))) : 0;
    eachMovable(this.shown, (key, it) => {
      const a = from.poses.get(key);
      if (!a) return;
      const b = to?.poses.get(key);
      const m = b && Math.hypot(b[0] - a[0], b[1] - a[1]) < TELEPORT ? k : 0;
      const end = b ?? a;
      it.pos.x = a[0] + (end[0] - a[0]) * m;
      it.pos.y = a[1] + (end[1] - a[1]) * m;
      if (it.z !== undefined) it.z = a[2] + (end[2] - a[2]) * m;
      if (it.facingAngle !== undefined) it.facingAngle = lerpAngle(a[3], end[3], m);
      else if (it.angle !== undefined) it.angle = lerpAngle(a[3], end[3], m);
    });
  }
}
