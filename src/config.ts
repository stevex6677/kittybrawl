import { getBundledSettings, persistSettingsToFile } from './settingsStore';
import { GameConfig, PlayerBindings } from './types';
import { writeStorageJson } from './storage';

const BINDINGS_STORAGE_KEY = 'kitty_brawl_bindings_v3';
const LEGACY_BINDINGS_V2_KEY = 'kitty_brawl_bindings_v2';
const LEGACY_BINDINGS_V1_KEY = 'kitty_brawl_bindings_v1';

/** Feature flag: hides gesture UI & disables gesture camera tracking while keeping all logic intact. */
export const GESTURE_CONTROL_ENABLED = false;

export const DEFAULT_CONFIG: GameConfig = {
  maxHp: 100,
  energyDrainMinutes: 2,
  energyMinPct: 50,

  // Cat Treat Sticks (one-time per round, non-respawnable) & Automatic Feeder
  maxTreats: 2,
  treatEnergyAmount: 60,
  treatEatRate: 10,
  feederInterval: 30,
  feederPortionAmount: 60,
  feederMaxFood: 240,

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
  dashCooldown: 1.1,

  // Jump
  jumpVelocity: 430,
  jumpGravity: 1800,
  jumpCooldown: 0.16,

  // Melee Attack
  meleeDamage: 22,
  meleeCooldown: 0.5,
  meleeRange: 80,
  meleeAngle: 105,
  meleeKnockback: 360,

  // Toy Spring Attack
  dartDamage: 15,
  dartCooldown: 0.6,
  dartSpeed: 640,
  dartRange: 480,
  dartSpreadAngle: 0,
  dartCount: 1,
  dartBounces: 1,
  dartAimAssistAngle: 22,
  dartHomingTurnRate: 75,

  // Cat Skills
  skillsEnabled: true,
  skillMeterPassiveRate: 1.5,
  skillMeterPerDamageDealt: 1,
  skillMeterPerDamageTaken: 0.6,
  skillHoldTime: 0.4,
  hairballDamage: 6,
  hairballMegaDamage: 12,
  hairballDamageCap: 35,
  hairballPeakRate: 10,
  hairballAimedInterval: 0.6,
  hairballWarnTime: 0.8,
  scarePeeAuraDuration: 30,
  scarePeeRadius: 50,
  scarePeeDps: 6,
  scarePeePuddleDuration: 10,
  hissRadius: 180,
  hissDamage: 15,
  hissReverseDuration: 6,
  rampageDuration: 10,
  rampageSwingDamage: 30,
  rampageSlamRadius: 170,
  rampageSlamDamage: 22,
  charmSkillDuration: 7,
  charmRadius: 150,
  charmMaxTime: 2.5,
  bunnyKickRange: 240,
  bunnyKickDamage: 36,
  bunnyKickDuration: 1.25,
  zoomiesYowlDuration: 12,

  // Bombs
  bombDamage: 28,
  bombBlastRadius: 82,
  bombSpawnInterval: 3.5,
  maxBombs: 6,

  // Meowgic Tomes, Breakable Floor Boxes & Pushable Furniture Props
  tomeBuffDuration: 20,
  tomeZoomiesBonusPct: 30,
  tomeHealPackAmount: 50,
  tomeHealRate: 5,
  tomeDropChancePct: 75,
  maxBreakableBoxes: 2,
  boxSpawnInterval: 16,
  maxPushableProps: 2,
  propSpawnInterval: 16,

  // Dynamic Camera
  cameraDynamicEnabled: true,
  cameraMinViewPct: 58,
  cameraCharPadding: 165,
  cameraPanSmooth: 5.5,
  cameraZoomInSmooth: 2.8,
  cameraZoomOutSmooth: 7.5,
  cameraLookAhead: 0.1,
};

export const DEFAULT_BINDINGS: [PlayerBindings, PlayerBindings] = [
  {
    keyboard: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      move: 'KeyV',
      brake: 'KeyC',
      dash: 'KeyG',
      jump: 'Space',
      melee: 'KeyH',
      dart: 'KeyF',
    },
    gamepad: {
      gamepadIndex: 0,
      stickRotationRad: 0,
      dpadUp: 12,
      dpadDown: 13,
      dpadLeft: 14,
      dpadRight: 15,
      move: 5, // R / SR shoulder (legacy tap-move)
      brake: 6, // ZL / LT (disabled by default)
      dash: 0, // South button (B / Cross)
      jump: 1, // East button (A on Switch / Circle)
      melee: 2, // West button (Y / Square): tap = swipe, hold = lick (eat / groom-heal)
      dart: 3, // North button (X / Triangle): tap = toy spring, hold = cat skill
    },
  },
  {
    keyboard: {
      up: 'ArrowUp',
      down: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
      move: 'KeyM',
      brake: 'Comma',
      dash: 'KeyJ',
      jump: 'ShiftRight',
      melee: 'KeyK',
      dart: 'KeyL',
    },
    gamepad: {
      gamepadIndex: 1,
      stickRotationRad: 0,
      dpadUp: 12,
      dpadDown: 13,
      dpadLeft: 14,
      dpadRight: 15,
      move: 5,
      brake: 6,
      dash: 0,
      jump: 1,
      melee: 2,
      dart: 3,
    },
  },
];

/** Keeps only keys that still exist in `defaults` (drops retired settings such as the old Dash keys). */
function pickKnown<T extends object>(defaults: T, saved: unknown): Partial<T> {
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

export function loadConfig(): GameConfig {
  return sanitizeGameConfig(getBundledSettings().game);
}

export function saveConfig(config: GameConfig, immediate = false): void {
  persistSettingsToFile({ game: config }, immediate);
}

export function resetConfig(): GameConfig {
  const fresh = { ...DEFAULT_CONFIG };
  saveConfig(fresh, true);
  return fresh;
}

export function loadBindings(): [PlayerBindings, PlayerBindings] {
  try {
    const raw = localStorage.getItem(BINDINGS_STORAGE_KEY);
    if (!raw) {
      const fresh = structuredClone(DEFAULT_BINDINGS);
      // Carry over controller slot assignment & Joy-Con stick rotation calibration from v2/v1 if present
      const legacyRaw =
        localStorage.getItem(LEGACY_BINDINGS_V2_KEY) ??
        localStorage.getItem(LEGACY_BINDINGS_V1_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (Array.isArray(legacy) && legacy.length === 2) {
          for (const pid of [0, 1] as const) {
            const gp = legacy[pid]?.gamepad;
            if (gp && typeof gp === 'object') {
              if (gp.gamepadIndex === null || typeof gp.gamepadIndex === 'number') {
                fresh[pid].gamepad.gamepadIndex = gp.gamepadIndex;
              }
              if (typeof gp.stickRotationRad === 'number') {
                fresh[pid].gamepad.stickRotationRad = gp.stickRotationRad;
              }
            }
          }
        }
      }
      return fresh;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 2) {
      return [
        {
          keyboard: { ...DEFAULT_BINDINGS[0].keyboard, ...pickKnown(DEFAULT_BINDINGS[0].keyboard, parsed[0]?.keyboard) },
          gamepad: { ...DEFAULT_BINDINGS[0].gamepad, ...pickKnown(DEFAULT_BINDINGS[0].gamepad, parsed[0]?.gamepad) },
        },
        {
          keyboard: { ...DEFAULT_BINDINGS[1].keyboard, ...pickKnown(DEFAULT_BINDINGS[1].keyboard, parsed[1]?.keyboard) },
          gamepad: { ...DEFAULT_BINDINGS[1].gamepad, ...pickKnown(DEFAULT_BINDINGS[1].gamepad, parsed[1]?.gamepad) },
        },
      ];
    }
    return structuredClone(DEFAULT_BINDINGS);
  } catch {
    return structuredClone(DEFAULT_BINDINGS);
  }
}

export function saveBindings(bindings: [PlayerBindings, PlayerBindings]): void {
  writeStorageJson(BINDINGS_STORAGE_KEY, bindings);
}

export function resetBindings(): [PlayerBindings, PlayerBindings] {
  const fresh = structuredClone(DEFAULT_BINDINGS);
  saveBindings(fresh);
  return fresh;
}
