import type { AiDifficulty, ArenaSize, CatBreed, PlayerId, TeamId } from '../types';

/**
 * Two phones, no computer: one phone runs the match (`?solo=1`) and the other joins it
 * (`?duo=1&room=…`). The joining phone sends its stick and buttons like any phone controller and gets
 * the picture through the phone game view. These messages carry the rest: cats, settings, pause, results.
 */

/** Query flag on controller.html: join a match that runs on another phone. */
export const DUO_PARAM = 'duo';

export interface SetupCat {
  breed: CatBreed;
  team: TeamId;
  by: 'host' | 'guest' | 'ai';
}

export interface MatchSetup {
  /** A cat's place in the list is its player id. The person whose phone runs the match comes first. */
  cats: SetupCat[];
  difficulty: AiDifficulty;
  /** The map to play on; `null` draws another one every round. */
  arena: string | null;
  size: ArenaSize;
}

export interface MatchResult {
  team: TeamId;
  wins: [number, number];
}

/** `none` while playing or picking. */
export type MatchCard = 'none' | 'pause' | 'results';

/** Host → guest: always the whole state. The channel is unordered, so older ones are dropped by `seq`. */
export interface DuoRoom extends MatchSetup {
  type: 'room';
  seq: number;
  playing: boolean;
  /** The map of this round, while a match is on. */
  map: string | null;
  /** It is still loading on one of the phones, so nobody can move yet. */
  waiting: boolean;
  card: MatchCard;
  result: MatchResult | null;
}

/**
 * Guest → host. Both players can pause, go on, ask for a rematch or go back to the cats. `ready` says
 * that a map is loaded and on screen.
 */
export type DuoAction =
  | { act: 'pick'; breed: CatBreed }
  | { act: 'ready'; map: string }
  | { act: 'pause' | 'resume' | 'rematch' | 'leave' };
export type DuoRequest = DuoAction & { type: 'duo'; seq: number };

export const HOST_PLAYER: PlayerId = 0;

/** Phones keep up with six cats. */
export const TEAM_MAX = 3;

/** The friend's player id, or -1 without a friend. */
export const guestPlayer = (setup: MatchSetup): PlayerId => setup.cats.findIndex((c) => c.by === 'guest');

/** Grows across page reloads too, so a restarted host is not mistaken for an old message. */
export const nextSeq = (last: number): number => Math.max(last + 1, Date.now());
