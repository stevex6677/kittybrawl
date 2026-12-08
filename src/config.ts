import { GameConfig, PlayerBindings } from './types';

const CONFIG_STORAGE_KEY = 'body_brawl_config_v1';
const LEGACY_CONFIG_STORAGE_KEY = 'dart_fu_config_v1';
const BINDINGS_STORAGE_KEY = 'body_brawl_bindings_v1';
const LEGACY_BINDINGS_STORAGE_KEY = 'dart_fu_bindings_v1';

export const DEFAULT_CONFIG: GameConfig = {
  maxHp: 100,

  // Movement & Momentum
  maxSpeed: 370,
  maxTapFreq: 7.5,
  tapImpulse: 115,
  momentum: 0.76,
  steeringGrip: 6.5,
  brakePower: 110,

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

  // Bombs
  bombDamage: 28,
  bombBlastRadius: 82,
  bombSpawnInterval: 3.5,
  maxBombs: 6,
};

export const DEFAULT_BINDINGS: [PlayerBindings, PlayerBindings] = [
  {
    keyboard: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      move: 'KeyF',
      brake: 'KeyG',
      melee: 'KeyE',
      dart: 'KeyR',
    },
    gamepad: {
      gamepadIndex: 0,
      stickRotationRad: 0,
      dpadUp: 12,
      dpadDown: 13,
      dpadLeft: 14,
      dpadRight: 15,
      move: 0, // South button (B on Switch)
      brake: 1, // East button (A on Switch)
      melee: 2, // West button (Y on Switch)
      dart: 3, // North button (X on Switch)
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
      move: 0,
      brake: 1,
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

export function loadConfig(): GameConfig {
  try {
    const raw =
      localStorage.getItem(CONFIG_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CONFIG, ...pickKnown(DEFAULT_CONFIG, parsed) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: GameConfig): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function resetConfig(): GameConfig {
  const fresh = { ...DEFAULT_CONFIG };
  saveConfig(fresh);
  return fresh;
}

export function loadBindings(): [PlayerBindings, PlayerBindings] {
  try {
    const raw =
      localStorage.getItem(BINDINGS_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_BINDINGS_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_BINDINGS);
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
  try {
    localStorage.setItem(BINDINGS_STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // Ignore storage errors
  }
}

export function resetBindings(): [PlayerBindings, PlayerBindings] {
  const fresh = structuredClone(DEFAULT_BINDINGS);
  saveBindings(fresh);
  return fresh;
}
