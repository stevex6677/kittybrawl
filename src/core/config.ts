import type { GameConfig } from './types';

/**
 * Default match settings. Tournament matches use exactly these values (plus any per-match overrides);
 * each match's live settings are also exposed to bots as `obs.config`. Normal play loads
 * `config/settings.json` on top of them (see src/configStore.ts).
 */
export const DEFAULT_CONFIG: GameConfig = {
  maxHp: 120,
  energyDrainMinutes: 1.25,
  energyMinPct: 40,

  // Cat Treat Sticks & Automatic Feeder
  maxTreats: 2,
  treatEnergyAmount: 60,
  treatEatRate: 40,
  feederInterval: 15,
  feederPortionAmount: 60,
  feederMaxFood: 240,
  canLobToAllyEnabled: true,

  // Movement, Impulse & Ground Friction
  maxSpeed: 260,
  controlMomentum: 0,
  brakeEnabled: false,
  tapImpulse: 110,
  friction: 2.2,
  brakePower: 110,

  // Dash (keyboard/controller)
  dashEnabled: true,
  dashSpeed: 800,
  dashDuration: 0.14,
  dashCooldown: 0.35,
  dashEnergyCost: 8,
  dashSkillGainPerEnergy: 0.15, // 8 Energy per full Dash grants 1.2 skill meter points.

  // Jump
  jumpVelocity: 430,
  jumpGravity: 1800,
  jumpCooldown: 0.16,

  // Melee Attack
  meleeDamage: 16.8,
  meleeCooldown: 0.58,
  meleeRange: 80,
  meleeAngle: 105,
  meleeKnockback: 360,

  // Toy Spring Attack
  dartDamage: 15,
  dartCooldown: 0.25,
  dartSpeed: 768,
  dartRange: 480,
  dartSpreadAngle: 0,
  dartCount: 1,
  dartBounces: 1,
  dartAimAssistAngle: 22,
  dartPrecisionAssistAngle: 12,
  dartHomingTurnRate: 120,

  // Cat Skills
  skillsEnabled: true,
  skillMeterPassiveRate: 3.5,
  skillHoldTime: 0.5,
  hairballDamage: 6,
  hairballMegaDamage: 12,
  hairballDamageCap: 44,
  hairballPeakRate: 10,
  hairballAimedInterval: 0.6,
  hairballWarnTime: 0.55,
  scarePeeAuraDuration: 20,
  scarePeeRadius: 96,
  scarePeeDps: 10,
  scarePeePuddleDuration: 10,
  hissRadius: 195,
  hissDamage: 22,
  hissReverseDuration: 6,
  rampageDuration: 8,
  rampageSwingDamage: 27,
  rampageSlamRadius: 170,
  rampageSlamDamage: 22,
  laserDuration: 6,
  laserHookRadius: 300,
  laserDotSpeed: 480,
  laserCrashDamage: 18,
  laserEnergyDrainRate: 10,
  laserStruggleTaps: 0,
  bunnyKickRange: 270,
  bunnyKickDamage: 40,
  bunnyKickDuration: 1.25,
  zoomiesYowlDuration: 7,
  zoomiesYowlAllyBonusPct: 25,
  spaceHeaterDuration: 9.5,
  spaceHeaterRadius: 145,
  spaceHeaterHealRate: 4.5,
  spaceHeaterEnergyRate: 4,
  shadowClonesDuration: 6.5,
  shadowCloneHp: 15,
  shadowCloneDamage: 7,
  shadowClonePopDamage: 4,
  roombaDuration: 7.5,
  roombaSpeedMult: 1.2,

  // Bombs
  bombDamage: 28,
  bombBlastRadius: 96,
  bombSpawnInterval: 7,
  maxBombs: 3,

  // Meowgic Tomes, Breakable Floor Boxes & Pushable Furniture Props
  tomeBuffDuration: 8,
  tomeZoomiesBonusPct: 30,
  tomeHealPackAmount: 50,
  tomeHealPackInstant: 20,
  tomeHealPackDuration: 40,
  tomeHealRate: 15,
  tomeMegaShotCharges: 3,
  tomeDropChancePct: 100,
  maxBreakableBoxes: 3,
  boxSpawnInterval: 12,
  maxPushableProps: 3,
  propSpawnInterval: 9,

  // Dynamic Camera (fixed full-arena view by default)
  cameraDynamicEnabled: false,
  cameraMinViewPct: 58,
  cameraCharPadding: 165,
  cameraPanSmooth: 5.5,
  cameraZoomInSmooth: 2.8,
  cameraZoomOutSmooth: 7.5,
  cameraLookAhead: 0.1,
};

/** Keeps only keys that still exist in `defaults` (drops retired settings such as the old Dash keys). */
export function pickKnown<T extends object>(defaults: T, saved: unknown): Partial<T> {
  if (!saved || typeof saved !== 'object') return {};
  const out: Partial<T> = {};
  for (const key of Object.keys(defaults) as (keyof T)[]) {
    if (key in (saved as object)) out[key] = (saved as T)[key];
  }
  return out;
}

export function sanitizeGameConfig(raw: unknown): GameConfig {
  return {
    ...DEFAULT_CONFIG,
    ...pickKnown(DEFAULT_CONFIG, raw),
  };
}
