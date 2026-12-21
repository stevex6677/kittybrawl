import { MAX_PLAYERS, PlayerId, PlayerState } from '../types';

export * from '../core/playerColors';

export { MAX_PLAYERS };

/** All possible player slot IDs (0..9). */
export const ALL_PLAYER_IDS: readonly PlayerId[] = Array.from(
  { length: MAX_PLAYERS },
  (_, i) => i
);

/** Legacy default 2-player ID list for callers that only reference the initial pair. */
export const PLAYER_IDS: readonly PlayerId[] = [0, 1];

/** Maximum player slots supported across lobby, HUD, pause menu, and LAN controllers. */
export const MAX_PLAYER_SLOTS = MAX_PLAYERS;

// ---------------------------------------------------------------------------
// Team Battle colors
// ---------------------------------------------------------------------------

export const TEAM_NAMES = ['Red', 'Blue'] as const;

/** Main team colors (UI panels, HUD score, VS splash, results). */
export const TEAM_COLORS: readonly string[] = ['#ff4d5e', '#3b8bff'];

/** Stable hue for in-match identification even when teammates have different accents. */
export function getSideColor(player: Pick<PlayerState, 'team' | 'color'>): string {
  return player.team === null ? player.color : TEAM_COLORS[player.team];
}

