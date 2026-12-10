import { MAX_PLAYERS, PlayerId } from '../types';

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

/** Distinct high-contrast primary colors for P1–P10 (P1/P2 match the classic --p1/--p2 variables). */
export const PLAYER_COLORS: readonly string[] = [
  '#ff5964', // P1 Coral Red
  '#35a7ff', // P2 Sky Blue
  '#4ade80', // P3 Mint Green
  '#ffd166', // P4 Warm Gold
  '#c084fc', // P5 Lavender
  '#ff9f43', // P6 Tangerine
  '#2dd4bf', // P7 Teal Cyan
  '#f472b6', // P8 Hot Pink
  '#a3e635', // P9 Lime
  '#818cf8', // P10 Periwinkle
];

/** Matching bright accent colors for P1–P10 (throw rings, highlights, particles). */
export const PLAYER_ACCENT_COLORS: readonly string[] = [
  '#ffe066',
  '#80ffdb',
  '#bef264',
  '#fff3b0',
  '#f0abfc',
  '#fed7aa',
  '#99f6e4',
  '#fbcfe8',
  '#ecfccb',
  '#c7d2fe',
];

export function getPlayerColor(id: PlayerId): string {
  return PLAYER_COLORS[((id % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
}

export function getPlayerAccentColor(id: PlayerId): string {
  return PLAYER_ACCENT_COLORS[
    ((id % PLAYER_ACCENT_COLORS.length) + PLAYER_ACCENT_COLORS.length) %
      PLAYER_ACCENT_COLORS.length
  ];
}
