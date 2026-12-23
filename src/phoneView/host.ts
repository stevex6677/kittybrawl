import type { DataConnection } from 'peerjs';
import type { GameEngine } from '../engine';
import { packEvent, VIEW_FIELDS, type ViewMessage } from './protocol';
import { diffInto, snapshot, type Json } from './treeDiff';

/** A phone this far behind skips updates and restarts from a full state once it caught up. */
const MAX_BACKLOG_BYTES = 96_000;
/** At most one update per 60 Hz frame, also on a 120 Hz display. */
const MIN_INTERVAL_MS = 14;

interface Viewer {
  conn: DataConnection;
  needsKey: boolean;
  /** Knows that no match is on. */
  off: boolean;
}

/** Host side of the phone game view: streams the match to every phone that asked for it. */
export class PhoneViewHost {
  private readonly viewers = new Set<Viewer>();
  /** The match being streamed; a phone host makes a new one every time. */
  private engine: GameEngine | null = null;
  /** What the phones know; null while nothing is streamed. */
  private base: Json | null = null;
  private roundKey = '';
  private lastSimTime = 0;
  private lastSentAt = 0;
  private events: Json[] = [];

  public addViewer(conn: DataConnection): void {
    const viewer: Viewer = { conn, needsKey: true, off: false };
    const drop = () => this.viewers.delete(viewer);
    const add = () => this.viewers.add(viewer);
    conn.on('close', drop);
    conn.on('error', drop);
    if (conn.open) add();
    else conn.on('open', add);
  }

  /** Call once per frame after the engine stepped. `live` = a match is on the big screen. */
  public tick(engine: GameEngine, live: boolean): void {
    const { viewers } = this;
    if (engine !== this.engine) {
      if (this.engine) this.engine.onViewEvent = null;
      this.engine = engine;
      this.base = null;
      this.events = [];
    }
    if (viewers.size === 0 || !live) {
      this.base = null;
      this.events = [];
      engine.onViewEvent = null;
      for (const viewer of viewers) {
        if (viewer.off) continue;
        viewer.off = true;
        viewer.needsKey = true;
        this.send(viewer, { k: 'off' });
      }
      return;
    }

    const now = performance.now();
    if (now - this.lastSentAt < MIN_INTERVAL_MS) return;
    this.lastSentAt = now;
    engine.onViewEvent ??= (ev) => this.events.push(packEvent(ev));

    const state = Object.fromEntries(VIEW_FIELDS.map((key) => [key, engine[key]]));
    const { arena, teams, players } = engine;
    const roundKey = [arena.id, arena.size, teams.join(), players.map((p) => p.breed).join()].join('|');
    const restart =
      this.base === null || roundKey !== this.roundKey || engine.simTime < this.lastSimTime;
    this.roundKey = roundKey;
    this.lastSimTime = engine.simTime;

    let update: string | null = null;
    if (restart) {
      this.base = snapshot(state);
      for (const viewer of viewers) viewer.needsKey = true;
    } else {
      const patch = diffInto(this.base!, state);
      const e = this.events.length > 0 ? this.events : undefined;
      update = JSON.stringify({ k: 'd', t: now, p: patch, e } satisfies ViewMessage);
    }
    this.events = [];

    let key: string | null = null;
    for (const viewer of viewers) {
      if ((viewer.conn.dataChannel?.bufferedAmount ?? 0) > MAX_BACKLOG_BYTES) {
        viewer.needsKey = true;
        continue;
      }
      if (!viewer.needsKey) {
        this.send(viewer, update!);
        continue;
      }
      key ??= JSON.stringify({
        k: 'key', t: now, arena: arena.id, size: arena.size, teams, config: engine.config, state: this.base!,
      } satisfies ViewMessage);
      viewer.needsKey = false;
      viewer.off = false;
      this.send(viewer, key);
    }
  }

  private send(viewer: Viewer, msg: ViewMessage | string): void {
    const { conn } = viewer;
    // `open` stays true for a moment after the phone is gone
    if (!conn.open || (conn.dataChannel?.readyState ?? 'open') !== 'open') return;
    try {
      void conn.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } catch {
      viewer.needsKey = true;
    }
  }
}
