import { PlayerId } from '../types';

/** Players that exist in the engine today. */
export const PLAYER_IDS: readonly PlayerId[] = [0, 1];

/**
 * The pause menu always lays out this many player slots; slots beyond the engine's
 * player count render as locked placeholders until more players are supported.
 */
export const MAX_PLAYER_SLOTS = 6;

/** Colors for P1–P6 (P1/P2 match the in-game team colors and the --p1/--p2 CSS variables). */
export const PLAYER_COLORS = ['#ff5964', '#35a7ff', '#4ade80', '#ffd166', '#c084fc', '#ff9f43'];
