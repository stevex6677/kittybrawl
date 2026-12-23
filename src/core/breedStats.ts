import { CatBreed, GameConfig } from './types';

/** Default baseline Energy pool before per-cat multipliers. */
export const BASE_MAX_ENERGY = 100;

/**
 * Per-cat gameplay stat multipliers relative to the global baseline
 * (default baseline: HP 120, Energy 100, Melee 22, Spring 15, Speed 260).
 */
export interface BreedStatProfile {
  /** Compact emoji icon for the Fighter Select archetype pill. */
  badgeIcon: string;
  /** Short playstyle archetype label shown on Fighter Select cards. */
  archetype: string;
  /** Max HP multiplier (1.0 = 120 HP at default settings). */
  hpMult: number;
  /** Max Energy multiplier (1.0 = 100 Energy). */
  energyMult: number;
  /** Paw swipe melee damage multiplier (1.0 = 22 dmg at default settings). */
  meleeMult: number;
  /** Toy Spring attack damage multiplier (1.0 = 15 dmg at default settings). */
  springMult: number;
  /** Movement & dash speed multiplier (1.0 = 260 px/s at default settings). */
  speedMult: number;
}

export interface ResolvedBreedStats {
  maxHp: number;
  maxEnergy: number;
  meleeDamage: number;
  springDamage: number;
  maxSpeed: number;
}

export const BREED_STATS: Record<CatBreed, BreedStatProfile> = {
  // Milky — Dark grey tabby · balanced all-rounder benchmark
  // Defaults: HP 120, Energy 100, Melee 22, Spring 16, Speed 260
  milky: {
    badgeIcon: '✨',
    archetype: 'All-Rounder',
    hpMult: 1.0,
    energyMult: 1.0,
    meleeMult: 1.0,
    springMult: 16 / 15,
    speedMult: 1.0,
  },
  // Maki — Big fluffy brown tabby · hefty bruiser with sturdy HP & stamina, slightly slower
  // Defaults: HP 138, Energy 110, Melee 24, Spring 13, Speed 240
  maki: {
    badgeIcon: '🛡',
    archetype: 'Bruiser',
    hpMult: 138 / 120,
    energyMult: 1.1,
    meleeMult: 24 / 22,
    springMult: 13 / 15,
    speedMult: 240 / 260,
  },
  // Maodie — Fierce folded-ear ginger tabby · ferocious melee hitter, solid stamina
  // Defaults: HP 118, Energy 98, Melee 26, Spring 15, Speed 265
  maodie: {
    badgeIcon: '⚔️',
    archetype: 'Brawler',
    hpMult: 118 / 120,
    energyMult: 0.98,
    meleeMult: 26 / 22,
    springMult: 1.0,
    speedMult: 265 / 260,
  },
  // Hana — Fluffy calico · precision spring sniper with softer melee
  // Defaults: HP 112, Energy 105, Melee 20, Spring 18, Speed 260
  hana: {
    badgeIcon: '🎯',
    archetype: 'Sniper',
    hpMult: 112 / 120,
    energyMult: 1.05,
    meleeMult: 20 / 22,
    springMult: 18 / 15,
    speedMult: 1.0,
  },
  // Mocha — Maine Coon gentle giant · highest HP, heavy paw swipe and slowest gait
  // Defaults: HP 140, Energy 105, Melee 23, Spring 13, Speed 228
  mocha: {
    badgeIcon: '🛡',
    archetype: 'Heavy Giant',
    hpMult: 140 / 120,
    energyMult: 1.05,
    meleeMult: 23 / 22,
    springMult: 13 / 15,
    speedMult: 228 / 260,
  },
  // Coco — Seal bicolor Ragdoll · plush resilient striker with deep energy & solid melee
  // Defaults: HP 138, Energy 115, Melee 23, Spring 14, Speed 250
  coco: {
    badgeIcon: '💎',
    archetype: 'Plush Tank',
    hpMult: 138 / 120,
    energyMult: 1.15,
    meleeMult: 23 / 22,
    springMult: 14 / 15,
    speedMult: 250 / 260,
  },
  // Pico — Plush British Shorthair · top stamina endurance fighter with sturdy build
  // Defaults: HP 128, Energy 116, Melee 22, Spring 15, Speed 248
  pico: {
    badgeIcon: '🔋',
    archetype: 'Stamina',
    hpMult: 128 / 120,
    energyMult: 1.16,
    meleeMult: 1.0,
    springMult: 1.0,
    speedMult: 248 / 260,
  },
  // Didi — Slim Devon Rex pixie · fastest speedster & crafty ranged spring, agile light frame
  // Defaults: HP 118, Energy 112, Melee 20, Spring 18, Speed 295
  didi: {
    badgeIcon: '⚡',
    archetype: 'Speedster',
    hpMult: 118 / 120,
    energyMult: 1.12,
    meleeMult: 20 / 22,
    springMult: 18 / 15,
    speedMult: 295 / 260,
  },
  // Yolo — Sleek velvet black cat · high-speed, high-damage shadow assassin, fragile HP/energy
  // Defaults: HP 107, Energy 106, Melee 26, Spring 16, Speed 283
  yolo: {
    badgeIcon: '🗡',
    archetype: 'Assassin',
    hpMult: 107 / 120,
    energyMult: 1.06,
    meleeMult: 26 / 22,
    springMult: 16 / 15,
    speedMult: 283 / 260,
  },
  // Momo — Classic silver American Shorthair · agile, energetic all-around skirmisher
  // Defaults: HP 120, Energy 105, Melee 21, Spring 16, Speed 268
  momo: {
    badgeIcon: '💨',
    archetype: 'Nimble',
    hpMult: 1.0,
    energyMult: 1.05,
    meleeMult: 21 / 22,
    springMult: 16 / 15,
    speedMult: 268 / 260,
  },
};

export function getBreedStats(
  breed: CatBreed,
  config: Pick<GameConfig, 'maxHp' | 'meleeDamage' | 'dartDamage' | 'maxSpeed'>
): ResolvedBreedStats {
  const s = BREED_STATS[breed];
  return {
    maxHp: Math.max(1, Math.round(config.maxHp * s.hpMult)),
    maxEnergy: Math.max(1, Math.round(BASE_MAX_ENERGY * s.energyMult)),
    meleeDamage: Math.max(1, Math.round(config.meleeDamage * s.meleeMult * 10) / 10),
    springDamage: Math.max(1, Math.round(config.dartDamage * s.springMult * 10) / 10),
    maxSpeed: Math.max(40, Math.round(config.maxSpeed * s.speedMult)),
  };
}
