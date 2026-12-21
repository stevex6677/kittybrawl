/**
 * Cosmetic player colors. The engine stores them on each PlayerState (`color`, `accentColor`) for
 * renderers and menus; they have no effect on gameplay.
 */
import type { PlayerId } from './types';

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

/**
 * Per-member shades so teammates share a team hue but stay distinguishable
 * (lobby slots and individual effects). Index = member order within the team.
 */
const TEAM_SHADES: readonly (readonly string[])[] = [
  ['#ff4d5e', '#ff8a3d', '#e11d74', '#ff8fa3', '#d9480f'],
  ['#3b8bff', '#22d3ee', '#6366f1', '#7dd3fc', '#0ea5e9'],
];

const TEAM_ACCENTS: readonly (readonly string[])[] = [
  ['#ffe066', '#fff3b0', '#fbcfe8', '#fed7aa', '#ffd6a5'],
  ['#80ffdb', '#c7f9ff', '#c7d2fe', '#e0f2fe', '#a5f3fc'],
];

export function getTeamMemberColor(team: 0 | 1, memberIdx: number): string {
  const list = TEAM_SHADES[team];
  return list[((memberIdx % list.length) + list.length) % list.length];
}

export function getTeamMemberAccent(team: 0 | 1, memberIdx: number): string {
  const list = TEAM_ACCENTS[team];
  return list[((memberIdx % list.length) + list.length) % list.length];
}
