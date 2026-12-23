import type { CoreEvent, EventActor } from '../core/events';
import type { GameEngine } from '../engine';
import type { DirectEffect } from '../presentation/types';
import type { ArenaSize, GameConfig, TeamId, Vec2 } from '../types';
import type { Json } from './treeDiff';

/**
 * Game view on the phone: the big screen runs the match and streams its state; each phone draws its
 * own close-up of its player's cat. Uses a second, ordered DataChannel next to the controller one, so
 * a late picture can never hold back a button press.
 */

/** `metadata.kind` of the DataConnection a phone opens for the game view. */
export const VIEW_CONNECTION_KIND = 'view';

/** Engine fields the 3D renderer reads. All are plain data. */
export const VIEW_FIELDS = [
  'players', 'feeder', 'treats', 'kitchenItems', 'shadowClones', 'peePuddles', 'boxes', 'bombs',
  'darts', 'hairballs', 'spaceHeaters', 'seesaws', 'pushableProps', 'tomes', 'sprinklers',
  'rackRestockTimers', 'kayaks', 'waterFish', 'fishSchool', 'whirlpoolState',
  'simTime', 'timeScale', 'hitstopTimer', 'paused', 'winnerId', 'winnerTeam', 'teamWins',
  'roundsToWin', 'roundIntro', 'roundIntroPlayed', 'dramaticFinish', 'preKoSlowMo',
] as const satisfies readonly (keyof GameEngine)[];

export type ViewState = { [K in (typeof VIEW_FIELDS)[number]]: GameEngine[K] };

export type ViewMessage =
  /** Full state: a new round, a new map, or a phone that just joined. */
  | {
      k: 'key';
      t: number;
      arena: string;
      size: ArenaSize;
      teams: (TeamId | null)[];
      config: GameConfig;
      state: Json;
    }
  /** What changed since the last message, plus the hits / sparks / splashes that happened. */
  | { k: 'd'; t: number; p?: Json; e?: Json[] }
  /** No match on screen (menus). */
  | { k: 'off' };

/** A cat inside an event. The phone knows the rest; only where it was at that moment is sent. */
interface PackedActor {
  $a: number;
  x: number;
  y: number;
  z: number;
  f: number;
}

const r = (n: number): number => Math.round(n * 100) / 100;

function isActor(v: object): v is EventActor {
  return 'breed' in v && 'facingAngle' in v;
}

function pack(v: unknown): Json {
  if (typeof v === 'number') return r(v);
  if (Array.isArray(v)) return v.map(pack);
  if (typeof v !== 'object' || v === null) return (v ?? null) as Json;
  if (isActor(v)) {
    const actor: PackedActor = { $a: v.id, x: r(v.pos.x), y: r(v.pos.y), z: r(v.z), f: r(v.facingAngle) };
    return actor as unknown as Json;
  }
  const out: { [key: string]: Json } = {};
  for (const [key, child] of Object.entries(v)) if (child !== undefined) out[key] = pack(child);
  return out;
}

function unpack(v: Json, players: readonly EventActor[]): unknown {
  if (Array.isArray(v)) return v.map((child) => unpack(child, players));
  if (typeof v !== 'object' || v === null) return v;
  if ('$a' in v) {
    const { $a, x, y, z, f } = v as unknown as PackedActor;
    const { id, breed, color, accentColor, radius, team } = players[$a];
    const pos: Vec2 = { x, y };
    return { id, breed, color, accentColor, radius, team, pos, z, facingAngle: f } satisfies EventActor;
  }
  return Object.fromEntries(Object.entries(v).map(([key, child]) => [key, unpack(child, players)]));
}

/** Copies an event right away: the cats in it keep moving after it fired. */
export const packEvent = (ev: CoreEvent | DirectEffect): Json => pack(ev);
export const unpackEvent = (ev: Json, players: readonly EventActor[]): CoreEvent | DirectEffect =>
  unpack(ev, players) as CoreEvent | DirectEffect;
