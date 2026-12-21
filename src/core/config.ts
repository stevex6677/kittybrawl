import { getBundledSettings, persistSettingsToFile } from '../settingsStore';
import {
  GameConfig,
  InputDeviceSelection,
  InputSettingsBundle,
  KeyboardBindings,
  KeyboardPresetId,
  MAX_PLAYERS,
  PlayerBindings,
} from './types';
import { writeStorageJson } from '../storage';

const BINDINGS_STORAGE_KEY = 'kitty_brawl_bindings_v6';
const LEGACY_BINDINGS_V5_KEY = 'kitty_brawl_bindings_v5';
const LEGACY_BINDINGS_V4_KEY = 'kitty_brawl_bindings_v4';
const LEGACY_BINDINGS_V3_KEY = 'kitty_brawl_bindings_v3';
const LEGACY_BINDINGS_V2_KEY = 'kitty_brawl_bindings_v2';
const LEGACY_BINDINGS_V1_KEY = 'kitty_brawl_bindings_v1';

/** Feature flag: hides gesture UI & disables gesture camera tracking while keeping all logic intact. */
export const GESTURE_CONTROL_ENABLED = false;

export const DEFAULT_CONFIG: GameConfig = {
  maxHp: 120,
  energyDrainMinutes: 1.5,
  energyMinPct: 40,

  // Cat Treat Sticks & Automatic Feeder
  maxTreats: 2,
  treatEnergyAmount: 60,
  treatEatRate: 40,
  feederInterval: 20,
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
  dashSkillGainPerEnergy: 0.625, // 8 Energy per full Dash grants 5 skill meter points.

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
  skillMeterPassiveRate: 5,
  skillHoldTime: 0.5,
  hairballDamage: 6,
  hairballMegaDamage: 12,
  hairballDamageCap: 35,
  hairballPeakRate: 10,
  hairballAimedInterval: 0.6,
  hairballWarnTime: 0.55,
  scarePeeAuraDuration: 20,
  scarePeeRadius: 80,
  scarePeeDps: 8,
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
  bunnyKickRange: 240,
  bunnyKickDamage: 36,
  bunnyKickDuration: 1.25,
  zoomiesYowlDuration: 10,
  spaceHeaterDuration: 12,
  spaceHeaterRadius: 145,
  spaceHeaterHealRate: 6,
  spaceHeaterEnergyRate: 4,
  shadowClonesDuration: 9,
  shadowCloneHp: 30,
  shadowCloneDamage: 8,
  roombaDuration: 7.5,
  roombaSpeedMult: 1.2,

  // Bombs
  bombDamage: 28,
  bombBlastRadius: 82,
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
  maxBreakableBoxes: 2,
  boxSpawnInterval: 16,
  maxPushableProps: 2,
  propSpawnInterval: 16,

  // Dynamic Camera (fixed full-arena view by default)
  cameraDynamicEnabled: false,
  cameraMinViewPct: 58,
  cameraCharPadding: 165,
  cameraPanSmooth: 5.5,
  cameraZoomInSmooth: 2.8,
  cameraZoomOutSmooth: 7.5,
  cameraLookAhead: 0.1,
};

export const DEFAULT_KEYBOARD_PRESETS: Record<KeyboardPresetId, KeyboardBindings> = {
  wasd: {
    up: 'KeyW',
    down: 'KeyS',
    left: 'KeyA',
    right: 'KeyD',
    move: 'KeyV',
    brake: 'KeyC',
    dash: 'KeyG',
    jump: 'KeyT',
    melee: 'KeyH',
    dart: 'KeyF',
  },
  arrows: {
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
};

function createDefaultGamepadBindings(): PlayerBindings['gamepad'] {
  return {
    gamepadIndex: null,
    stickRotationMode: 'auto',
    stickRotationRad: 0,
    dpadUp: 12,
    dpadDown: 13,
    dpadLeft: 14,
    dpadRight: 15,
    move: 5, // R / SR shoulder (legacy tap-move)
    brake: 6, // ZL / LT (disabled by default)
    dash: 0, // B (Bottom / South)
    melee: 1, // A (Right / East): tap = swipe, hold = lick (eat / groom-heal)
    dart: 2, // Y (Left / West): tap = toy spring, hold = precision aim
    jump: 3, // X (Top / North): tap = jump, hold = cat skill
  };
}

export const DEFAULT_BINDINGS: PlayerBindings[] = Array.from(
  { length: MAX_PLAYERS },
  (_, pid): PlayerBindings => {
    const preset: KeyboardPresetId = pid === 0 ? 'wasd' : 'arrows';
    const device: InputDeviceSelection =
      pid === 0
        ? { kind: 'keyboard', preset: 'wasd' }
        : pid === 1
          ? { kind: 'keyboard', preset: 'arrows' }
          : { kind: 'unassigned' };
    return {
      device,
      keyboard: { ...DEFAULT_KEYBOARD_PRESETS[preset] },
      gamepad: createDefaultGamepadBindings(),
    };
  }
);

export function createDefaultInputBundle(): InputSettingsBundle {
  return {
    keyboardPresets: structuredClone(DEFAULT_KEYBOARD_PRESETS),
    players: structuredClone(DEFAULT_BINDINGS),
  };
}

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

function sanitizeDevice(
  raw: unknown,
  fallback: InputDeviceSelection
): InputDeviceSelection {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'keyboard') {
    const preset: KeyboardPresetId =
      obj.preset === 'arrows' ? 'arrows' : 'wasd';
    return { kind: 'keyboard', preset };
  }
  if (obj.kind === 'gamepad' && typeof obj.gamepadIndex === 'number' && obj.gamepadIndex >= 0) {
    return {
      kind: 'gamepad',
      gamepadIndex: Math.floor(obj.gamepadIndex),
      preferredId: typeof obj.preferredId === 'string' ? obj.preferredId : undefined,
      preferredName: typeof obj.preferredName === 'string' ? obj.preferredName : undefined,
    };
  }
  if (obj.kind === 'unassigned') {
    return { kind: 'unassigned' };
  }
  return { ...fallback };
}

export function loadInputBundle(): InputSettingsBundle {
  const defaults = createDefaultInputBundle();
  try {
    const raw = localStorage.getItem(BINDINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<InputSettingsBundle>;
      if (parsed && Array.isArray(parsed.players) && parsed.players.length >= 2) {
        const keyboardPresets: Record<KeyboardPresetId, KeyboardBindings> = {
          wasd: {
            ...defaults.keyboardPresets.wasd,
            ...pickKnown(defaults.keyboardPresets.wasd, parsed.keyboardPresets?.wasd),
          },
          arrows: {
            ...defaults.keyboardPresets.arrows,
            ...pickKnown(defaults.keyboardPresets.arrows, parsed.keyboardPresets?.arrows),
          },
        };
        const players: PlayerBindings[] = Array.from({ length: MAX_PLAYERS }, (_, pid) => {
          const def = defaults.players[pid];
          const src = parsed.players?.[pid];
          const device = sanitizeDevice(src?.device, def.device);
          const gamepad = {
            ...def.gamepad,
            ...pickKnown(def.gamepad, src?.gamepad),
          };
          gamepad.gamepadIndex = device.kind === 'gamepad' ? device.gamepadIndex : null;
          if (gamepad.stickRotationMode !== 'auto' && gamepad.stickRotationMode !== 'manual') {
            gamepad.stickRotationMode = 'auto';
          }
          const presetKey: KeyboardPresetId =
            device.kind === 'keyboard' ? device.preset : pid === 0 ? 'wasd' : 'arrows';
          return {
            device,
            keyboardPinned: Boolean(src?.keyboardPinned),
            keyboard: { ...keyboardPresets[presetKey] },
            gamepad,
          };
        });
        return { keyboardPresets, players };
      }
    }

    // Migrate from v5: keep all device assignments, gamepad & keyboard bindings,
    // and upgrade the old default WASD Jump key ('Space') to 'KeyT'.
    const v5Raw = localStorage.getItem(LEGACY_BINDINGS_V5_KEY);
    if (v5Raw) {
      const parsed = JSON.parse(v5Raw) as Partial<InputSettingsBundle>;
      if (parsed && Array.isArray(parsed.players) && parsed.players.length >= 2) {
        const parsedWasd = pickKnown(defaults.keyboardPresets.wasd, parsed.keyboardPresets?.wasd);
        if (parsedWasd.jump === 'Space') parsedWasd.jump = defaults.keyboardPresets.wasd.jump;
        const keyboardPresets: Record<KeyboardPresetId, KeyboardBindings> = {
          wasd: {
            ...defaults.keyboardPresets.wasd,
            ...parsedWasd,
          },
          arrows: {
            ...defaults.keyboardPresets.arrows,
            ...pickKnown(defaults.keyboardPresets.arrows, parsed.keyboardPresets?.arrows),
          },
        };
        const players: PlayerBindings[] = Array.from({ length: MAX_PLAYERS }, (_, pid) => {
          const def = defaults.players[pid];
          const src = parsed.players?.[pid];
          const device = sanitizeDevice(src?.device, def.device);
          const gamepad = {
            ...def.gamepad,
            ...pickKnown(def.gamepad, src?.gamepad),
          };
          gamepad.gamepadIndex = device.kind === 'gamepad' ? device.gamepadIndex : null;
          if (gamepad.stickRotationMode !== 'auto' && gamepad.stickRotationMode !== 'manual') {
            gamepad.stickRotationMode = 'auto';
          }
          const presetKey: KeyboardPresetId =
            device.kind === 'keyboard' ? device.preset : pid === 0 ? 'wasd' : 'arrows';
          return {
            device,
            keyboardPinned: Boolean(src?.keyboardPinned),
            keyboard: { ...keyboardPresets[presetKey] },
            gamepad,
          };
        });
        const migrated = { keyboardPresets, players };
        saveInputBundle(migrated);
        return migrated;
      }
    }

    // Migrate from v4: keep player device assignment, stick rotation & keyboard presets,
    // and upgrade legacy default face buttons (dash:0, jump:1, melee:2, dart:3) to the new defaults (A=melee, B=dash, Y=spring, X=jump).
    const v4Raw = localStorage.getItem(LEGACY_BINDINGS_V4_KEY);
    if (v4Raw) {
      const parsed = JSON.parse(v4Raw) as Partial<InputSettingsBundle>;
      if (parsed && Array.isArray(parsed.players) && parsed.players.length >= 2) {
        const parsedWasd = pickKnown(defaults.keyboardPresets.wasd, parsed.keyboardPresets?.wasd);
        if (parsedWasd.jump === 'Space') parsedWasd.jump = defaults.keyboardPresets.wasd.jump;
        const keyboardPresets: Record<KeyboardPresetId, KeyboardBindings> = {
          wasd: {
            ...defaults.keyboardPresets.wasd,
            ...parsedWasd,
          },
          arrows: {
            ...defaults.keyboardPresets.arrows,
            ...pickKnown(defaults.keyboardPresets.arrows, parsed.keyboardPresets?.arrows),
          },
        };
        const players: PlayerBindings[] = Array.from({ length: MAX_PLAYERS }, (_, pid) => {
          const def = defaults.players[pid];
          const src = parsed.players?.[pid];
          const device = sanitizeDevice(src?.device, def.device);
          const rawGp = src?.gamepad;
          const wasOldDefaultFace =
            rawGp &&
            rawGp.dash === 0 &&
            rawGp.jump === 1 &&
            rawGp.melee === 2 &&
            rawGp.dart === 3;
          const gamepad = {
            ...def.gamepad,
            ...pickKnown(def.gamepad, rawGp),
            ...(wasOldDefaultFace
              ? {
                  dash: def.gamepad.dash,
                  melee: def.gamepad.melee,
                  dart: def.gamepad.dart,
                  jump: def.gamepad.jump,
                }
              : {}),
          };
          gamepad.gamepadIndex = device.kind === 'gamepad' ? device.gamepadIndex : null;
          if (gamepad.stickRotationMode !== 'auto' && gamepad.stickRotationMode !== 'manual') {
            gamepad.stickRotationMode = 'auto';
          }
          const presetKey: KeyboardPresetId =
            device.kind === 'keyboard' ? device.preset : pid === 0 ? 'wasd' : 'arrows';
          return {
            device,
            keyboardPinned: false,
            keyboard: { ...keyboardPresets[presetKey] },
            gamepad,
          };
        });
        const migrated = { keyboardPresets, players };
        saveInputBundle(migrated);
        return migrated;
      }
    }

    // Migrate gracefully from v3 / v2 / v1 bindings if present
    const legacyRaw =
      localStorage.getItem(LEGACY_BINDINGS_V3_KEY) ??
      localStorage.getItem(LEGACY_BINDINGS_V2_KEY) ??
      localStorage.getItem(LEGACY_BINDINGS_V1_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (Array.isArray(legacy) && legacy.length === 2) {
        const presetKeys: [KeyboardPresetId, KeyboardPresetId] = ['wasd', 'arrows'];
        for (const pid of [0, 1] as const) {
          const src = legacy[pid];
          if (src?.keyboard && typeof src.keyboard === 'object') {
            defaults.keyboardPresets[presetKeys[pid]] = {
              ...defaults.keyboardPresets[presetKeys[pid]],
              ...pickKnown(defaults.keyboardPresets[presetKeys[pid]], src.keyboard),
            };
            defaults.players[pid].keyboard = {
              ...defaults.keyboardPresets[presetKeys[pid]],
            };
          }
          const gp = src?.gamepad;
          if (gp && typeof gp === 'object') {
            defaults.players[pid].gamepad = {
              ...defaults.players[pid].gamepad,
              ...pickKnown(defaults.players[pid].gamepad, gp),
            };
            defaults.players[pid].gamepad.gamepadIndex = null;
            if (typeof gp.stickRotationRad === 'number' && Math.abs(gp.stickRotationRad) > 0.01) {
              defaults.players[pid].gamepad.stickRotationMode = 'manual';
              defaults.players[pid].gamepad.stickRotationRad = gp.stickRotationRad;
            }
          }
        }
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export function saveInputBundle(bundle: InputSettingsBundle): void {
  writeStorageJson(BINDINGS_STORAGE_KEY, bundle);
}

export function resetInputBundle(): InputSettingsBundle {
  const fresh = createDefaultInputBundle();
  saveInputBundle(fresh);
  return fresh;
}

export function loadBindings(): PlayerBindings[] {
  return loadInputBundle().players;
}

export function saveBindings(bindings: PlayerBindings[]): void {
  const current = loadInputBundle();
  saveInputBundle({ ...current, players: bindings });
}

export function resetBindings(): PlayerBindings[] {
  return resetInputBundle().players;
}
