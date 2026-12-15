import { CatBreed, GameConfig } from './types';

/** Default baseline Energy pool before per-cat multipliers. */
export const BASE_MAX_ENERGY = 100;

/**
 * Per-cat gameplay stat multipliers relative to the global baseline
 * (default baseline: HP 100, Energy 100, Melee 22, Spring 15, Speed 260).
 */
export interface BreedStatProfile {
  /** Compact emoji icon for the Fighter Select archetype pill. */
  badgeIcon: string;
  /** Short playstyle archetype label shown on Fighter Select cards. */
  archetype: string;
  /** Max HP multiplier (1.0 = 100 HP at default settings). */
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
  // Defaults: HP 100, Energy 100, Melee 22, Spring 16, Speed 260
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
  // Defaults: HP 115, Energy 110, Melee 24, Spring 13, Speed 240
  maki: {
    badgeIcon: '🛡',
    archetype: 'Bruiser',
    hpMult: 1.15,
    energyMult: 1.1,
    meleeMult: 24 / 22,
    springMult: 13 / 15,
    speedMult: 240 / 260,
  },
  // Maodie — Fierce folded-ear ginger tabby · ferocious melee hitter, lower stamina
  // Defaults: HP 95, Energy 90, Melee 26, Spring 15, Speed 265
  maodie: {
    badgeIcon: '⚔️',
    archetype: 'Brawler',
    hpMult: 0.95,
    energyMult: 0.9,
    meleeMult: 26 / 22,
    springMult: 1.0,
    speedMult: 265 / 260,
  },
  // Hana — Fluffy calico · precision spring sniper with softer melee
  // Defaults: HP 98, Energy 105, Melee 21, Spring 19, Speed 265
  hana: {
    badgeIcon: '🎯',
    archetype: 'Sniper',
    hpMult: 0.98,
    energyMult: 1.05,
    meleeMult: 21 / 22,
    springMult: 19 / 15,
    speedMult: 265 / 260,
  },
  // Mocha — Maine Coon gentle giant · highest HP, heavy paw swipe and slowest gait
  // Defaults: HP 116, Energy 105, Melee 23, Spring 13, Speed 225
  mocha: {
    badgeIcon: '🛡',
    archetype: 'Heavy Giant',
    hpMult: 1.16,
    energyMult: 1.05,
    meleeMult: 23 / 22,
    springMult: 13 / 15,
    speedMult: 225 / 260,
  },
  // Coco — Seal bicolor Ragdoll · plush resilient striker with deep energy & solid melee
  // Defaults: HP 112, Energy 115, Melee 23, Spring 14, Speed 242
  coco: {
    badgeIcon: '💎',
    archetype: 'Plush Tank',
    hpMult: 1.12,
    energyMult: 1.15,
    meleeMult: 23 / 22,
    springMult: 14 / 15,
    speedMult: 242 / 260,
  },
  // Pico — Plush British Shorthair · top stamina endurance fighter with sturdy build
  // Defaults: HP 110, Energy 125, Melee 21, Spring 14, Speed 245
  pico: {
    badgeIcon: '🔋',
    archetype: 'Stamina',
    hpMult: 1.1,
    energyMult: 1.25,
    meleeMult: 21 / 22,
    springMult: 14 / 15,
    speedMult: 245 / 260,
  },
  // Didi — Slim Devon Rex pixie · fastest speedster & crafty ranged spring, agile light frame
  // Defaults: HP 92, Energy 105, Melee 20, Spring 18, Speed 295
  didi: {
    badgeIcon: '⚡',
    archetype: 'Speedster',
    hpMult: 0.92,
    energyMult: 1.05,
    meleeMult: 20 / 22,
    springMult: 18 / 15,
    speedMult: 295 / 260,
  },
  // Yolo — Sleek velvet black cat · high-speed, high-damage shadow assassin, fragile HP/energy
  // Defaults: HP 88, Energy 92, Melee 25, Spring 17, Speed 286
  yolo: {
    badgeIcon: '🗡',
    archetype: 'Assassin',
    hpMult: 0.88,
    energyMult: 0.92,
    meleeMult: 25 / 22,
    springMult: 17 / 15,
    speedMult: 286 / 260,
  },
  // Momo — Classic silver American Shorthair · agile, energetic all-around skirmisher
  // Defaults: HP 100, Energy 112, Melee 21, Spring 17, Speed 272
  momo: {
    badgeIcon: '💨',
    archetype: 'Nimble',
    hpMult: 1.0,
    energyMult: 1.12,
    meleeMult: 21 / 22,
    springMult: 17 / 15,
    speedMult: 272 / 260,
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
