import { ARENA_MAPS } from './arena';
import { AudioVolumes, SoundEffects } from './audio';
import {
  GESTURE_CONTROL_ENABLED,
  resetConfig,
  sanitizeGameConfig,
  saveConfig,
} from './config';
import { GameEngine, MAX_ENERGY } from './engine';
import {
  CameraZoneMode,
  DebugLabTab,
  GestureControlConfig,
  GestureController,
  GestureDebugPanel,
  loadDebugLabState,
  PersistedDebugLabState,
  PracticeBotMode,
  PracticeSandbox,
  RotateGestureMode,
  saveDebugLabState,
  WalkCurveChart,
  WheelCurveChart,
} from './input/gesture';
import {
  formatGamepadButton,
  formatKeyCode,
  InputManager,
} from './input/inputManager';
import { BREED_ORDER, BREEDS, drawCatPortrait } from './render/cat';
import { themeForArena } from './render/themes';
import { Render3DController } from './render3d/controller';
import { QualityPreset } from './render3d/prefs';
import { onExternalSettingsFileChange } from './settingsStore';
import {
  ArenaMap,
  CatBreed,
  CatBuffKind,
  GameConfig,
  KeyboardBindings,
  PlayerId,
} from './types';

const TELEMETRY_STORAGE_KEY = 'kitty_brawl_show_telemetry';
const TEST_MODE_STORAGE_KEY = 'kitty_brawl_test_mode';
const BREEDS_STORAGE_KEY = 'kitty_brawl_breeds_v1';
const MENU_TAB_STORAGE_KEY = 'kitty_brawl_menu_tab';

/** Pause-menu sections, in nav order (Q/E and LB/RB cycle through these). */
const MENU_TABS = ['fighters', 'arena', 'options', 'howto'] as const;
type MenuTab = (typeof MENU_TABS)[number];
const MENU_TAB_TITLES: Record<MenuTab, string> = {
  fighters: 'Fighters',
  arena: 'Arena',
  options: 'Options',
  howto: 'How to Play',
};

/**
 * The menu always lays out this many player slots; slots beyond the engine's
 * current player count render as locked placeholders until more players are supported.
 */
const MAX_PLAYER_SLOTS = 6;
/** Slot colors for P1–P6 (P1/P2 match the in-game team colors). */
const PLAYER_SLOT_COLORS = ['#ff5964', '#35a7ff', '#4ade80', '#ffd166', '#c084fc', '#ff9f43'];

function loadBreeds(): [CatBreed, CatBreed] | null {
  try {
    const raw = localStorage.getItem(BREEDS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      parsed.every((b) => BREED_ORDER.includes(b))
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveBreeds(breeds: [CatBreed, CatBreed]): void {
  try {
    localStorage.setItem(BREEDS_STORAGE_KEY, JSON.stringify(breeds));
  } catch {
    // Ignore storage errors
  }
}

type GameNumericKey = {
  [K in keyof GameConfig]: GameConfig[K] extends number ? K : never;
}[keyof GameConfig];

interface SliderSpec {
  key: GameNumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const SETTING_SECTIONS: { title: string; items: SliderSpec[] }[] = [
  {
    title: 'Movement, Impulse & Ground Friction',
    items: [
      {
        key: 'maxSpeed',
        label: 'Move Speed Max (move_speed_max)',
        min: 100,
        max: 900,
        step: 10,
        unit: ' px/s',
      },
      {
        key: 'controlMomentum',
        label: 'Keyboard/Pad Momentum (0 = Instant Stop)',
        min: 0,
        max: 0.95,
        step: 0.05,
      },
      {
        key: 'tapImpulse',
        label: 'Move Impulse per Tap (Legacy)',
        min: 40,
        max: 240,
        step: 5,
        unit: ' px/s',
      },
      {
        key: 'friction',
        label: 'Ground Friction (0.3 = Ice, 6 = High Grip)',
        min: 0.3,
        max: 6.0,
        step: 0.1,
        unit: ' /s',
      },
      {
        key: 'brakePower',
        label: 'Brake Strength per Tap',
        min: 30,
        max: 260,
        step: 5,
      },
    ],
  },
  {
    title: 'Dash',
    items: [
      {
        key: 'dashSpeed',
        label: 'Dash Speed',
        min: 450,
        max: 1200,
        step: 25,
        unit: ' px/s',
      },
      {
        key: 'dashDuration',
        label: 'Dash Duration',
        min: 0.08,
        max: 0.35,
        step: 0.01,
        unit: ' s',
      },
      {
        key: 'dashCooldown',
        label: 'Dash Cooldown',
        min: 0.2,
        max: 4.0,
        step: 0.1,
        unit: ' s',
      },
    ],
  },
  {
    title: 'Jump (Furniture & Obstacles)',
    items: [
      {
        key: 'jumpVelocity',
        label: 'Jump Takeoff Speed',
        min: 380,
        max: 900,
        step: 10,
        unit: ' u/s',
      },
      {
        key: 'jumpGravity',
        label: 'Jump Gravity',
        min: 1000,
        max: 4500,
        step: 100,
        unit: ' u/s²',
      },
      {
        key: 'jumpCooldown',
        label: 'Jump Cooldown',
        min: 0.05,
        max: 1.0,
        step: 0.05,
        unit: ' s',
      },
    ],
  },
  {
    title: 'Paw Swipe (Range & Angle)',
    items: [
      {
        key: 'meleeDamage',
        label: 'Swipe Damage',
        min: 5,
        max: 80,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'meleeCooldown',
        label: 'Swipe Cooldown',
        min: 0.1,
        max: 2.5,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'meleeRange',
        label: 'Swipe Reach Range',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'meleeAngle',
        label: 'Swipe Arc Angle',
        min: 30,
        max: 360,
        step: 5,
        unit: '°',
      },
      {
        key: 'meleeKnockback',
        label: 'Swipe Knockback',
        min: 0,
        max: 700,
        step: 20,
      },
    ],
  },
  {
    title: 'Toy Springs (Cooldown, Range, Spread & Bounces)',
    items: [
      {
        key: 'dartDamage',
        label: 'Spring Damage',
        min: 4,
        max: 60,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'dartCooldown',
        label: 'Spring Cooldown',
        min: 0.1,
        max: 3.0,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'dartRange',
        label: 'Spring Max Range',
        min: 150,
        max: 1100,
        step: 20,
        unit: ' px',
      },
      {
        key: 'dartSpreadAngle',
        label: 'Spring Spread Angle',
        min: 0,
        max: 120,
        step: 2,
        unit: '°',
      },
      {
        key: 'dartCount',
        label: 'Springs per Throw',
        min: 1,
        max: 5,
        step: 1,
      },
      {
        key: 'dartSpeed',
        label: 'Spring Flight Speed',
        min: 300,
        max: 1100,
        step: 20,
        unit: ' px/s',
      },
      {
        key: 'dartBounces',
        label: 'Wall Bounces (can bonk the thrower after a bounce)',
        min: 0,
        max: 4,
        step: 1,
      },
      {
        key: 'dartAimAssistAngle',
        label: 'Aim Assist Cone (launch snap toward target)',
        min: 0,
        max: 45,
        step: 1,
        unit: '°',
      },
      {
        key: 'dartHomingTurnRate',
        label: 'Mid-Flight Tracking (gentle curve toward target)',
        min: 0,
        max: 240,
        step: 5,
        unit: '°/s',
      },
    ],
  },
  {
    title: 'Energy, Treat Sticks & Auto Feeder',
    items: [
      {
        key: 'energyDrainMinutes',
        label: 'Energy Drain Time (100 → 0)',
        min: 0.25,
        max: 10,
        step: 0.25,
        unit: ' min',
      },
      {
        key: 'energyMinPct',
        label: 'Speed & Attack at 0 Energy',
        min: 10,
        max: 100,
        step: 5,
        unit: '%',
      },
      {
        key: 'maxTreats',
        label: 'Initial Treat Sticks per Round (No Respawn)',
        min: 0,
        max: 8,
        step: 1,
      },
      {
        key: 'treatEnergyAmount',
        label: 'Treat Stick Food Amount (1:1 Energy)',
        min: 10,
        max: 100,
        step: 5,
      },
      {
        key: 'treatEatRate',
        label: 'Eating Speed (Food / Energy per s)',
        min: 5,
        max: 100,
        step: 5,
        unit: ' /s',
      },
      {
        key: 'feederInterval',
        label: 'Auto Feeder Release Interval',
        min: 5,
        max: 60,
        step: 1,
        unit: ' s',
      },
      {
        key: 'feederPortionAmount',
        label: 'Auto Feeder Food per Release',
        min: 10,
        max: 120,
        step: 5,
      },
      {
        key: 'feederMaxFood',
        label: 'Auto Feeder Bowl Max Capacity',
        min: 60,
        max: 400,
        step: 20,
      },
    ],
  },
  {
    title: 'Health & Water Balloons',
    items: [
      {
        key: 'maxHp',
        label: 'Cat Max HP',
        min: 30,
        max: 300,
        step: 10,
        unit: ' HP',
      },
      {
        key: 'bombDamage',
        label: 'Balloon Splash Damage',
        min: 5,
        max: 100,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'bombBlastRadius',
        label: 'Balloon Splash Radius',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'bombSpawnInterval',
        label: 'Balloon Spawn Interval',
        min: 1.0,
        max: 12.0,
        step: 0.5,
        unit: ' s',
      },
      {
        key: 'maxBombs',
        label: 'Max Balloons on Map',
        min: 0,
        max: 15,
        step: 1,
      },
    ],
  },
  {
    title: 'Meowgic Tome, Mystery Boxes & Pushable Props',
    items: [
      {
        key: 'tomeBuffDuration',
        label: 'Meowgic Tome Buff Duration',
        min: 5,
        max: 45,
        step: 1,
        unit: ' s',
      },
      {
        key: 'tomeZoomiesBonusPct',
        label: 'Zoomies Fury Speed & Attack Bonus',
        min: 10,
        max: 100,
        step: 5,
        unit: '%',
      },
      {
        key: 'tomeHealPackAmount',
        label: 'Healing Pack Max HP Pool',
        min: 20,
        max: 200,
        step: 10,
        unit: ' HP',
      },
      {
        key: 'tomeHealRate',
        label: 'Self-Lick Healing Rate',
        min: 2,
        max: 30,
        step: 1,
        unit: ' HP/s',
      },
      {
        key: 'tomeDropChancePct',
        label: 'Meowgic Tome Drop Chance',
        min: 0,
        max: 100,
        step: 5,
        unit: '%',
      },
      {
        key: 'maxBreakableBoxes',
        label: 'Max Breakable Floor Boxes',
        min: 0,
        max: 8,
        step: 1,
      },
      {
        key: 'boxSpawnInterval',
        label: 'Floor Box Respawn Interval',
        min: 3,
        max: 30,
        step: 1,
        unit: ' s',
      },
      {
        key: 'maxPushableProps',
        label: 'Max Pushable Table/Sofa Props',
        min: 0,
        max: 6,
        step: 1,
      },
      {
        key: 'propSpawnInterval',
        label: 'Table/Sofa Prop Respawn Interval',
        min: 3,
        max: 30,
        step: 1,
        unit: ' s',
      },
    ],
  },
  {
    title: 'Dynamic Camera',
    items: [
      {
        key: 'cameraMinViewPct',
        label: 'Min View Area (area_min)',
        min: 35,
        max: 100,
        step: 1,
        unit: '%',
      },
      {
        key: 'cameraCharPadding',
        label: 'Character Frame Padding',
        min: 60,
        max: 320,
        step: 5,
        unit: ' px',
      },
      {
        key: 'cameraPanSmooth',
        label: 'Pan Smoothness',
        min: 1,
        max: 15,
        step: 0.5,
        unit: ' /s',
      },
      {
        key: 'cameraZoomInSmooth',
        label: 'Zoom-In Smoothness',
        min: 0.5,
        max: 12,
        step: 0.2,
        unit: ' /s',
      },
      {
        key: 'cameraZoomOutSmooth',
        label: 'Zoom-Out Smoothness',
        min: 1,
        max: 18,
        step: 0.5,
        unit: ' /s',
      },
      {
        key: 'cameraLookAhead',
        label: 'Velocity Look-Ahead',
        min: 0,
        max: 0.35,
        step: 0.02,
        unit: ' s',
      },
    ],
  },
];

type TuningGroupId = 'walking' | 'steering' | 'actions' | 'tracking';

type GestureNumericKey = Exclude<
  keyof GestureControlConfig,
  'zoneMode' | 'rotateMode' | 'moveSpeedMax'
>;

interface GestureSliderSpec {
  key: GestureNumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onlyRotateMode?: RotateGestureMode;
  showDegPerSec?: boolean;
}

type GroupedControlSpec =
  | ({ source: 'gesture' } & GestureSliderSpec)
  | ({ source: 'game'; syncedWithSettings?: boolean } & SliderSpec);

interface GestureTuningGroupSpec {
  id: TuningGroupId;
  title: string;
  items: GroupedControlSpec[];
}

const GESTURE_TUNING_GROUPS: GestureTuningGroupSpec[] = [
  {
    id: 'walking',
    title: 'Walking & Speed Gain',
    items: [
      {
        source: 'gesture',
        key: 'feetRaiseThresholdCm',
        label: 'Lift Noise Deadzone (feet_raise_threshold)',
        min: 0,
        max: 35,
        step: 0.5,
        unit: ' cm',
      },
      {
        source: 'gesture',
        key: 'moveGain',
        label: 'Move Gain (freq × lift sensitivity)',
        min: 20,
        max: 400,
        step: 5,
        unit: ' px/s',
      },
      {
        source: 'gesture',
        key: 'walkExpo',
        label: 'Low-Speed Precision Expo (walk_expo)',
        min: 0.0,
        max: 0.85,
        step: 0.02,
      },
      {
        source: 'game',
        key: 'maxSpeed',
        label: 'Move Speed Max (move_speed_max)',
        min: 100,
        max: 900,
        step: 10,
        unit: ' px/s',
        syncedWithSettings: true,
      },
      {
        source: 'game',
        key: 'friction',
        label: 'Ground Friction (0.3 = Ice, 6 = High Grip)',
        min: 0.3,
        max: 6.0,
        step: 0.1,
        unit: ' /s',
        syncedWithSettings: true,
      },
    ],
  },
  {
    id: 'steering',
    title: 'Steering & Rotation',
    items: [
      {
        source: 'gesture',
        key: 'maxTurnSpeedRad',
        label: 'Body Rotate Max Speed',
        min: 2.0,
        max: 12.0,
        step: 0.2,
        unit: ' rad/s',
        onlyRotateMode: 'body-lean',
        showDegPerSec: true,
      },
      {
        source: 'gesture',
        key: 'leanDeadzoneDeg',
        label: 'Body Lean Deadzone',
        min: 1.0,
        max: 12,
        step: 0.5,
        unit: '°',
        onlyRotateMode: 'body-lean',
      },
      {
        source: 'gesture',
        key: 'leanMaxDeg',
        label: 'Body Angle for Max Turn',
        min: 8,
        max: 30,
        step: 1,
        unit: '°',
        onlyRotateMode: 'body-lean',
      },
      {
        source: 'gesture',
        key: 'wheelMaxSpeedRad',
        label: 'Wheel Max Rotate Speed',
        min: 2.0,
        max: 16.0,
        step: 0.2,
        unit: ' rad/s',
        onlyRotateMode: 'steering-wheel',
        showDegPerSec: true,
      },
      {
        source: 'gesture',
        key: 'wheelExpo',
        label: 'Wheel FPV Expo (Curvature)',
        min: 0.0,
        max: 1.0,
        step: 0.02,
        onlyRotateMode: 'steering-wheel',
      },
      {
        source: 'gesture',
        key: 'wheelCurvePower',
        label: 'High-Angle Ramp Power',
        min: 1.5,
        max: 5.0,
        step: 0.1,
        onlyRotateMode: 'steering-wheel',
      },
      {
        source: 'gesture',
        key: 'wheelDeadzoneDeg',
        label: 'Wheel Center Deadzone',
        min: 0.0,
        max: 10.0,
        step: 0.5,
        unit: '°',
        onlyRotateMode: 'steering-wheel',
      },
      {
        source: 'gesture',
        key: 'wheelMaxAngleDeg',
        label: 'Full-Speed Wheel Angle',
        min: 15,
        max: 70,
        step: 1,
        unit: '°',
        onlyRotateMode: 'steering-wheel',
      },
    ],
  },
  {
    id: 'actions',
    title: 'Action Sensitivities',
    items: [
      {
        source: 'gesture',
        key: 'squatSensitivity',
        label: 'Squat → Brake (Loaf) Sensitivity',
        min: 0.5,
        max: 2.0,
        step: 0.05,
        unit: 'x',
      },
      {
        source: 'gesture',
        key: 'slashSensitivity',
        label: '2-Hand Slash Sensitivity (Swipe & Springs)',
        min: 0.5,
        max: 2.0,
        step: 0.05,
        unit: 'x',
      },
    ],
  },
  {
    id: 'tracking',
    title: 'Pose Detection & Ghost Filter',
    items: [
      {
        source: 'gesture',
        key: 'minPoseConfidence',
        label: 'Min Pose Confidence Gate',
        min: 0.45,
        max: 0.85,
        step: 0.02,
      },
    ],
  },
];

export class GameUI {
  private engine: GameEngine;
  private input: InputManager;
  private audio: SoundEffects;
  private gesture: GestureController;
  private sandbox: PracticeSandbox;
  private render3d: Render3DController;
  private debugPanel: GestureDebugPanel;

  // HUD elements
  private p1EnergyFill = document.getElementById('p1-energy-fill') as HTMLElement;
  private p2EnergyFill = document.getElementById('p2-energy-fill') as HTMLElement;
  private p1EnergyText = document.getElementById('p1-energy-text') as HTMLElement;
  private p2EnergyText = document.getElementById('p2-energy-text') as HTMLElement;
  private p1BuffEl = document.getElementById('p1-buff') as HTMLElement;
  private p2BuffEl = document.getElementById('p2-buff') as HTMLElement;
  private p1BuffFill = document.getElementById('p1-buff-fill') as HTMLElement;
  private p2BuffFill = document.getElementById('p2-buff-fill') as HTMLElement;
  private p1BuffText = document.getElementById('p1-buff-text') as HTMLElement;
  private p2BuffText = document.getElementById('p2-buff-text') as HTMLElement;
  private p1HealPackEl = document.getElementById('p1-healpack') as HTMLElement;
  private p2HealPackEl = document.getElementById('p2-healpack') as HTMLElement;
  private p1HealPackFill = document.getElementById('p1-healpack-fill') as HTMLElement;
  private p2HealPackFill = document.getElementById('p2-healpack-fill') as HTMLElement;
  private p1HealPackText = document.getElementById('p1-healpack-text') as HTMLElement;
  private p2HealPackText = document.getElementById('p2-healpack-text') as HTMLElement;
  private p1Wins = document.getElementById('p1-wins') as HTMLElement;
  private p2Wins = document.getElementById('p2-wins') as HTMLElement;
  private p1Telemetry = document.getElementById('p1-telemetry') as HTMLElement;
  private p2Telemetry = document.getElementById('p2-telemetry') as HTMLElement;

  // Test Mode floating sandbox panel elements
  private testModePanel = document.getElementById('test-mode-panel') as HTMLElement;
  private testTabP1 = document.getElementById('test-tab-p1') as HTMLButtonElement;
  private testTabP2 = document.getElementById('test-tab-p2') as HTMLButtonElement;
  private btnTestCollapse = document.getElementById('btn-test-collapse') as HTMLButtonElement;
  private btnTestClose = document.getElementById('btn-test-close') as HTMLButtonElement;
  private testHpSlider = document.getElementById('test-hp-slider') as HTMLInputElement;
  private testHpVal = document.getElementById('test-hp-val') as HTMLElement;
  private testEnergySlider = document.getElementById('test-energy-slider') as HTMLInputElement;
  private testEnergyVal = document.getElementById('test-energy-val') as HTMLElement;
  private testModeEnabled = false;
  private testModeCollapsed = false;
  private testSelectedPid: PlayerId = 0;
  private testDraggingHp = false;
  private testDraggingEnergy = false;
  private p1PadStatus = document.getElementById('p1-pad-status') as HTMLElement;
  private p2PadStatus = document.getElementById('p2-pad-status') as HTMLElement;

  // Pause Menu, Overlay & Modals
  private roundOverlay = document.getElementById('round-overlay') as HTMLElement;
  private winnerTitle = document.getElementById('winner-title') as HTMLElement;
  private winnerSubtitle = document.getElementById(
    'winner-subtitle'
  ) as HTMLElement;
  private settingsModal = document.getElementById(
    'settings-modal'
  ) as HTMLElement;
  private settingsBody = document.getElementById('settings-body') as HTMLElement;
  private controlsModal = document.getElementById(
    'controls-modal'
  ) as HTMLElement;
  private gamepadLiveList = document.getElementById(
    'gamepad-live-list'
  ) as HTMLElement;
  private capturePrompt = document.getElementById(
    'capture-prompt'
  ) as HTMLElement;
  private bindingsGrid = document.getElementById('bindings-grid') as HTMLElement;
  private hintBar = document.getElementById('controls-hint-bar') as HTMLElement;
  private pauseMenu = document.getElementById('pause-menu') as HTMLElement;
  private menuScore = document.getElementById('menu-score') as HTMLElement;
  private menuPageTitle = document.getElementById('gm-page-title') as HTMLElement;
  private playerSlots = document.getElementById('player-slots') as HTMLElement;
  private rosterTarget = document.getElementById('roster-target') as HTMLElement;
  private rosterBio = document.getElementById('roster-bio') as HTMLElement;
  private qualitySeg = document.getElementById('quality-seg') as HTMLElement;
  private menuTab: MenuTab = 'fighters';
  /** Player whose cat the Fighters roster currently assigns. */
  private rosterPid: PlayerId = 0;
  private menuPadPrev = new Map<number, boolean[]>();
  private mapGrid = document.getElementById('map-grid') as HTMLElement;
  private breedPicker = document.getElementById('breed-picker') as HTMLElement;
  private breedLabels = [
    document.getElementById('p1-breed') as HTMLElement,
    document.getElementById('p2-breed') as HTMLElement,
  ];
  private menuTip = document.getElementById('menu-tip') as HTMLElement;
  private stage = document.querySelector('.stage-wrap') as HTMLElement;

  // Gesture Dock & Lab elements
  private btnGestureToolbar = document.getElementById(
    'btn-gesture'
  ) as HTMLButtonElement;
  private btnMenuGesture = document.getElementById(
    'btn-menu-gesture'
  ) as HTMLButtonElement | null;
  private btnMenuDebugLab = document.getElementById(
    'btn-menu-debug-lab'
  ) as HTMLButtonElement | null;
  private btnGestureDebugToggle = document.getElementById(
    'btn-gesture-debug-toggle'
  ) as HTMLButtonElement;
  private gestureDock = document.getElementById('gesture-dock') as HTMLElement;
  private gestureDebugSection = document.getElementById(
    'gesture-debug-section'
  ) as HTMLElement;
  private btnLabTabTune = document.getElementById(
    'btn-lab-tab-tune'
  ) as HTMLButtonElement;
  private btnLabTabDiagnostics = document.getElementById(
    'btn-lab-tab-diagnostics'
  ) as HTMLButtonElement;
  private labPanelTune = document.getElementById(
    'lab-panel-tune'
  ) as HTMLElement;
  private labPanelDiagnostics = document.getElementById(
    'lab-panel-diagnostics'
  ) as HTMLElement;
  private btnResetGestureTuning = document.getElementById(
    'btn-reset-gesture-tuning'
  ) as HTMLButtonElement;
  private debugInspectSelect = document.getElementById(
    'debug-inspect-player'
  ) as HTMLSelectElement;
  private btnDebugFreeze = document.getElementById(
    'btn-debug-freeze'
  ) as HTMLButtonElement;
  private btnDebugCopy = document.getElementById(
    'btn-debug-copy'
  ) as HTMLButtonElement;
  private btnDebugClear = document.getElementById(
    'btn-debug-clear'
  ) as HTMLButtonElement;
  private debugBotSelect = document.getElementById(
    'debug-p2-bot'
  ) as HTMLSelectElement;
  private debugInfiniteHpCheck = document.getElementById(
    'debug-infinite-hp'
  ) as HTMLInputElement;
  private debugFastCdCheck = document.getElementById(
    'debug-fast-cd'
  ) as HTMLInputElement;
  private gestureStatusPill = document.getElementById(
    'gesture-status-pill'
  ) as HTMLElement;
  private btnGesturePower = document.getElementById(
    'btn-gesture-toggle-power'
  ) as HTMLButtonElement;
  private gestureRotateSelect = document.getElementById(
    'gesture-rotate-mode'
  ) as HTMLSelectElement;
  private gestureLegendMove = document.getElementById(
    'gesture-legend-move'
  ) as HTMLElement;
  private gestureLegendRotate = document.getElementById(
    'gesture-legend-rotate'
  ) as HTMLElement;
  private debugAutosavePill = document.getElementById(
    'debug-autosave-pill'
  ) as HTMLElement;
  private gestureZoneSelect = document.getElementById(
    'gesture-zone-mode'
  ) as HTMLSelectElement;
  private gestureCameraSelect = document.getElementById(
    'gesture-camera-select'
  ) as HTMLSelectElement;
  private btnGestureCalibrate = document.getElementById(
    'btn-gesture-calibrate'
  ) as HTMLButtonElement;
  private gestureTuningBody = document.getElementById(
    'gesture-tuning-body'
  ) as HTMLElement;

  private gestureP2Card = document.getElementById(
    'gesture-p2-card'
  ) as HTMLElement;
  private gestureP1State = document.getElementById(
    'gesture-p1-state'
  ) as HTMLElement;
  private gestureP2State = document.getElementById(
    'gesture-p2-state'
  ) as HTMLElement;
  private gP1Walk = document.getElementById('g-p1-walk') as HTMLElement;
  private gP1Squat = document.getElementById('g-p1-squat') as HTMLElement;
  private gP1Lean = document.getElementById('g-p1-lean') as HTMLElement;
  private gP2Walk = document.getElementById('g-p2-walk') as HTMLElement;
  private gP2Squat = document.getElementById('g-p2-squat') as HTMLElement;
  private gP2Lean = document.getElementById('g-p2-lean') as HTMLElement;

  private menuOpen = false;
  private modalOpen = false;
  private showTelemetry = false;
  private controlsModalOpen = false;
  private lastWinnerShown: PlayerId | 'draw' | null = null;
  private dockWalkChart: WalkCurveChart | null = null;
  private dockWheelChart: WheelCurveChart | null = null;
  private debugLabState: PersistedDebugLabState = loadDebugLabState();
  private autosaveTimer: number | null = null;

  // Live two-way control bindings for mirrored settings across Game Settings & Gesture Lab
  private settingsDomBindings = {
    sliders: new Map<
      GameNumericKey,
      {
        slider: HTMLInputElement;
        valSpan: HTMLElement;
        format: (v: number) => string;
      }
    >(),
  };

  private dockDomBindings = {
    gameSliders: new Map<
      GameNumericKey,
      {
        slider: HTMLInputElement;
        valSpan: HTMLElement;
        format: (v: number) => string;
      }
    >(),
    groupBadges: new Map<TuningGroupId, HTMLElement>(),
  };

  constructor(
    engine: GameEngine,
    input: InputManager,
    audio: SoundEffects,
    gesture: GestureController,
    sandbox: PracticeSandbox,
    render3d: Render3DController
  ) {
    this.engine = engine;
    this.input = input;
    this.audio = audio;
    this.gesture = gesture;
    this.sandbox = sandbox;
    this.render3d = render3d;
    // Keep gesture moveSpeedMax synced with GameConfig on boot without rewriting disk
    this.gesture.updateConfig(
      {
        moveSpeedMax: this.engine.config.maxSpeed,
      },
      { persist: false }
    );
    this.debugPanel = new GestureDebugPanel(
      gesture,
      document.getElementById('gesture-oscilloscope-canvas') as HTMLCanvasElement,
      document.getElementById('gesture-debug-matrix') as HTMLElement,
      document.getElementById('gesture-debug-log') as HTMLElement,
      () => this.engine.config.maxSpeed
    );

    this.initToolbar();
    const savedBreeds = loadBreeds();
    if (savedBreeds) savedBreeds.forEach((breed, id) => this.engine.setBreed(id as PlayerId, breed));
    this.engine.breeds.forEach((breed, id) => {
      this.breedLabels[id].textContent = BREEDS[breed].name;
    });
    this.initMenu();
    this.initCursorAutoHide();
    this.initGestureDock();
    this.initDebugLab();
    this.syncGestureFeatureVisibility();
    this.renderSettingsSliders();
    this.renderBindingsModal();
    this.renderHintBar();
    if (GESTURE_CONTROL_ENABLED) {
      this.restorePersistedDebugLabSession();
    }
    if (this.debugAutosavePill) {
      this.debugAutosavePill.textContent = import.meta.env.DEV
        ? 'config/settings.json ✓'
        : 'In-memory';
    }
    onExternalSettingsFileChange((external) => {
      this.applyExternalSettings(external);
    });
  }

  private applyExternalSettings(external: {
    game?: Record<string, unknown>;
    gesture?: Record<string, unknown>;
  }): void {
    const prevRotateMode = this.gesture.getConfig().rotateMode;
    if (external.game) {
      const nextGame = sanitizeGameConfig(external.game);
      this.engine.updateConfig(nextGame);
    }
    if (external.gesture || external.game) {
      const nextGesture = this.gesture.applyExternalConfig(
        external.gesture ?? this.gesture.getConfig(),
        this.engine.config.maxSpeed
      );
      this.gestureZoneSelect.value = nextGesture.zoneMode;
      this.gestureRotateSelect.value = nextGesture.rotateMode;
    }
    this.syncMirroredControlsInPlace();
    if (!this.settingsModal.classList.contains('hidden')) {
      this.renderSettingsSliders();
    }
    if (
      external.gesture ||
      this.gesture.getConfig().rotateMode !== prevRotateMode
    ) {
      this.renderGestureSliders();
    }
  }

  private persistDebugLab(patch: Partial<PersistedDebugLabState> = {}): void {
    this.debugLabState = {
      ...this.debugLabState,
      ...patch,
      openGroups: {
        ...this.debugLabState.openGroups,
        ...(patch.openGroups ?? {}),
      },
    };
    saveDebugLabState(this.debugLabState);
  }

  private flashAutoSaved(): void {
    if (!this.debugAutosavePill) return;
    this.debugAutosavePill.textContent = import.meta.env.DEV
      ? 'Saved to config ✓'
      : 'Updated ✓';
    this.debugAutosavePill.classList.add('flash');
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
    }
    this.autosaveTimer = window.setTimeout(() => {
      this.debugAutosavePill.classList.remove('flash');
      this.debugAutosavePill.textContent = import.meta.env.DEV
        ? 'config/settings.json ✓'
        : 'In-memory';
      this.autosaveTimer = null;
    }, 650);
  }

  private restorePersistedDebugLabSession(): void {
    // Restore saved sandbox & inspected player state
    this.sandbox.state.botMode = this.debugLabState.botMode;
    this.sandbox.state.infiniteHp = this.debugLabState.infiniteHp;
    this.sandbox.state.fastCooldowns = this.debugLabState.fastCooldowns;
    this.debugBotSelect.value = this.debugLabState.botMode;
    this.debugInfiniteHpCheck.checked = this.debugLabState.infiniteHp;
    this.debugFastCdCheck.checked = this.debugLabState.fastCooldowns;

    this.debugPanel.setInspectedPlayer(this.debugLabState.inspectedPlayer);
    this.debugInspectSelect.value = String(this.debugLabState.inspectedPlayer);
    this.setLabTab(this.debugLabState.activeTab, false);

    if (this.debugLabState.dockOpen || this.debugLabState.debugEnabled) {
      this.gestureDock.classList.remove('hidden');
    }
    if (this.debugLabState.debugEnabled) {
      this.applyDebugModeUI(true, false);
    }
    if (this.debugLabState.cameraWasEnabled) {
      void this.startGestureCamera(this.debugLabState.preferredDeviceId);
    }
  }

  private initToolbar(): void {
    this.renderMapGrid();

    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this.engine.resetRound(false);
      this.closeMenu();
    });

    document
      .getElementById('btn-reset-match-menu')
      ?.addEventListener('click', () => {
        this.engine.resetRound(true);
        this.closeMenu();
      });

    document.getElementById('btn-next-round')?.addEventListener('click', () => {
      this.engine.resetRound(false);
    });

    document.getElementById('btn-reset-match')?.addEventListener('click', () => {
      this.engine.resetRound(true);
    });

    const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
    setSwitch(btnMute, !this.audio.muted);
    btnMute.addEventListener('click', () => {
      this.audio.muted = !this.audio.muted;
      setSwitch(btnMute, !this.audio.muted);
      btnMute.blur();
    });
    this.renderAudioSliders();

    // Settings modal open/close
    document.getElementById('btn-settings')?.addEventListener('click', () => {
      this.openModal('settings');
    });
    document
      .getElementById('btn-close-settings')
      ?.addEventListener('click', () => {
        this.closeModals();
      });
    document
      .getElementById('btn-reset-settings')
      ?.addEventListener('click', () => {
        const fresh = resetConfig();
        this.engine.updateConfig(fresh);
        this.gesture.updateConfig(
          {
            moveSpeedMax: fresh.maxSpeed,
          },
          { immediate: true }
        );
        this.syncMirroredControlsInPlace();
        this.renderSettingsSliders();
        this.flashAutoSaved();
      });

    // Controls modal open/close
    for (const id of ['btn-controls', 'btn-controls-howto']) {
      document.getElementById(id)?.addEventListener('click', () => {
        this.openModal('controls');
      });
    }
    document
      .getElementById('btn-close-controls')
      ?.addEventListener('click', () => {
        this.closeModals();
      });
    document
      .getElementById('btn-reset-bindings')
      ?.addEventListener('click', () => {
        this.input.cancelCapture();
        this.capturePrompt.classList.add('hidden');
        this.input.resetToDefaults();
        this.renderBindingsModal();
        this.renderHintBar();
      });

    // Backdrop click to dismiss
    this.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.settingsModal) this.closeModals();
    });
    this.controlsModal.addEventListener('click', (e) => {
      if (e.target === this.controlsModal) this.closeModals();
    });
  }

  // ---------------------------------------------------------------------------
  // Pause menu & Arena thumbnails
  // ---------------------------------------------------------------------------

  private initMenu(): void {
    document.getElementById('btn-menu')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.openMenu();
    });
    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.closeMenu();
    });
    this.pauseMenu.addEventListener('click', (e) => {
      if (e.target === this.pauseMenu) this.closeMenu();
    });

    try {
      const savedTelemetry = localStorage.getItem(TELEMETRY_STORAGE_KEY);
      this.showTelemetry = savedTelemetry === '1';
    } catch {
      this.showTelemetry = false;
    }
    const btnTelemetry = document.getElementById(
      'btn-telemetry'
    ) as HTMLButtonElement;
    const applyTelemetry = () => {
      setSwitch(btnTelemetry, this.showTelemetry);
      this.p1Telemetry.classList.toggle('hidden', !this.showTelemetry);
      this.p2Telemetry.classList.toggle('hidden', !this.showTelemetry);
    };
    applyTelemetry();
    btnTelemetry.addEventListener('click', () => {
      this.showTelemetry = !this.showTelemetry;
      try {
        localStorage.setItem(
          TELEMETRY_STORAGE_KEY,
          this.showTelemetry ? '1' : '0'
        );
      } catch {
        // Ignore storage errors
      }
      applyTelemetry();
    });

    // Test Mode toggle (persisted in localStorage, also auto-enabled via ?test=1 URL param)
    try {
      const urlTest = new URLSearchParams(window.location.search).get('test');
      const savedTestMode = localStorage.getItem(TEST_MODE_STORAGE_KEY);
      this.testModeEnabled = urlTest === '1' || savedTestMode === '1';
    } catch {
      this.testModeEnabled = false;
    }
    const btnTestMode = document.getElementById(
      'btn-test-mode'
    ) as HTMLButtonElement;
    const applyTestMode = () => {
      setSwitch(btnTestMode, this.testModeEnabled);
      this.testModePanel.classList.toggle('hidden', !this.testModeEnabled);
      this.testModePanel.classList.toggle('collapsed', this.testModeCollapsed);
      this.btnTestCollapse.textContent = this.testModeCollapsed ? '▴' : '▾';
      this.syncTestModePanel(true);
    };
    const setTestMode = (enabled: boolean) => {
      this.testModeEnabled = enabled;
      try {
        localStorage.setItem(TEST_MODE_STORAGE_KEY, enabled ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      applyTestMode();
    };
    applyTestMode();
    btnTestMode.addEventListener('click', () => {
      setTestMode(!this.testModeEnabled);
      btnTestMode.blur();
    });
    this.btnTestClose.addEventListener('click', () => {
      setTestMode(false);
      this.btnTestClose.blur();
    });
    this.btnTestCollapse.addEventListener('click', () => {
      this.testModeCollapsed = !this.testModeCollapsed;
      applyTestMode();
      this.btnTestCollapse.blur();
    });
    this.setupTestModeControls();

    this.syncQualitySeg();
    this.render3d.onChange(() => this.syncQualitySeg());
    this.qualitySeg.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.render3d.setQuality(btn.dataset.quality as QualityPreset);
        btn.blur();
      });
    });

    // Section tabs
    try {
      const savedTab = localStorage.getItem(MENU_TAB_STORAGE_KEY) as MenuTab | null;
      if (savedTab && MENU_TABS.includes(savedTab)) this.menuTab = savedTab;
    } catch {
      // Ignore storage errors
    }
    this.pauseMenu.querySelectorAll<HTMLButtonElement>('[data-menu-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setMenuTab(btn.dataset.menuTab as MenuTab);
        btn.blur();
      });
    });
    this.setMenuTab(this.menuTab);

    // Esc toggles the menu (or backs out of a sub-dialog). Registered in the
    // capture phase so it runs before key-binding capture swallows Escape.
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.input.isCapturing()) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          if (this.modalOpen) this.closeModals();
          else this.toggleMenu();
          return;
        }
        if (this.menuOpen && !this.modalOpen && (e.code === 'KeyQ' || e.code === 'KeyE')) {
          e.preventDefault();
          this.cycleMenuTab(e.code === 'KeyQ' ? -1 : 1);
        }
      },
      true
    );

    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
  }

  /** Volume sliders in the pause menu (saved by the audio system) */
  private renderAudioSliders(): void {
    const host = document.getElementById('audio-sliders');
    if (!host) return;
    const labels: [keyof AudioVolumes, string][] = [
      ['music', 'Music'],
      ['sfx', 'Effects'],
      ['voice', 'Cat voices'],
      ['ambience', 'Ambience'],
    ];
    const volumes = this.audio.getVolumes();
    host.innerHTML = '';
    for (const [key, label] of labels) {
      const row = document.createElement('label');
      row.className = 'audio-slider';
      const name = document.createElement('span');
      name.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(volumes[key] * 100));
      input.addEventListener('input', () => this.audio.setVolume(key, Number(input.value) / 100));
      // Don't let arrow keys on a focused slider also drive the game
      input.addEventListener('change', () => input.blur());
      row.append(name, input);
      host.append(row);
    }
  }

  public toggleMenu(): void {
    if (this.modalOpen) return;
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }

  private openMenu(): void {
    this.menuOpen = true;
    this.engine.paused = true;
    this.input.inputBlocked = true;
    this.menuPadPrev.clear();
    this.renderFighters();
    this.renderMapGrid();
    this.renderHintBar();
    this.syncQualitySeg();
    this.renderMenuScoreboard();
    this.pauseMenu.classList.remove('hidden');
    this.menuTip.classList.add('faded');
  }

  private closeMenu(): void {
    if (this.modalOpen) this.closeModals();
    this.menuOpen = false;
    this.pauseMenu.classList.add('hidden');
    this.engine.paused = false;
    this.input.inputBlocked = false;
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  private setBreed(id: PlayerId, breed: CatBreed): void {
    this.engine.setBreed(id, breed);
    saveBreeds(this.engine.breeds);
    this.breedLabels[id].textContent = BREEDS[breed].name;
  }

  private syncQualitySeg(): void {
    const q = this.render3d.getQuality();
    this.qualitySeg.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      const on = btn.dataset.quality === q;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
  }

  private setMenuTab(tab: MenuTab): void {
    this.menuTab = tab;
    this.pauseMenu.querySelectorAll<HTMLElement>('[data-menu-tab]').forEach((btn) => {
      const on = btn.dataset.menuTab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    this.pauseMenu.querySelectorAll<HTMLElement>('[data-menu-page]').forEach((page) => {
      page.classList.toggle('active', page.dataset.menuPage === tab);
    });
    this.menuPageTitle.textContent = MENU_TAB_TITLES[tab];
    try {
      localStorage.setItem(MENU_TAB_STORAGE_KEY, tab);
    } catch {
      // Ignore storage errors
    }
  }

  private cycleMenuTab(dir: 1 | -1): void {
    const i = MENU_TABS.indexOf(this.menuTab);
    this.setMenuTab(MENU_TABS[(i + dir + MENU_TABS.length) % MENU_TABS.length]);
  }

  /** LB/RB cycle tabs while the pause menu is open (Start/+ resume is handled by the main loop). */
  private pollMenuGamepadNav(): void {
    if (this.modalOpen || this.input.isCapturing()) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const prev = this.menuPadPrev.get(gp.index);
      const now = gp.buttons.map((b) => b.pressed);
      this.menuPadPrev.set(gp.index, now);
      // First frame after opening only records state, so the press that opened the menu is ignored
      if (!prev) continue;
      const edge = (b: number) => now[b] && !prev[b];
      if (edge(4)) this.cycleMenuTab(-1);
      if (edge(5)) this.cycleMenuTab(1);
    }
  }

  private renderMenuScoreboard(): void {
    this.menuScore.innerHTML = '';
    this.engine.players.forEach((p, i) => {
      const chip = document.createElement('div');
      chip.className = 'gm-score-chip';
      chip.style.setProperty('--pc', PLAYER_SLOT_COLORS[i]);
      chip.title = `${BREEDS[this.engine.breeds[i]].name} — ${p.wins} round win${p.wins === 1 ? '' : 's'}`;
      const tag = document.createElement('span');
      tag.className = 'gm-score-tag';
      tag.textContent = `P${i + 1}`;
      const wins = document.createElement('span');
      wins.className = 'gm-score-wins';
      wins.textContent = String(p.wins);
      chip.append(tag, wins);
      this.menuScore.appendChild(chip);
    });
  }

  /** Input source label for a player, mirrored from the HUD badge (keyboard / controller / camera / bot). */
  private inputLabelFor(id: PlayerId): string {
    const el = id === 0 ? this.p1PadStatus : this.p2PadStatus;
    return el.textContent?.trim() || 'Keyboard';
  }

  private renderFighters(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const playerCount = this.engine.players.length;
    if (this.rosterPid >= playerCount) this.rosterPid = 0;

    // Player slots: active players first, then locked placeholders up to MAX_PLAYER_SLOTS
    this.playerSlots.innerHTML = '';
    for (let i = 0; i < MAX_PLAYER_SLOTS; i++) {
      const color = PLAYER_SLOT_COLORS[i];
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.style.setProperty('--pc', color);
      const tag = document.createElement('div');
      tag.className = 'slot-tag';
      tag.textContent = `P${i + 1}`;

      if (i >= playerCount) {
        slot.className = 'player-slot locked';
        slot.disabled = true;
        slot.title = 'More players coming soon';
        const empty = document.createElement('div');
        empty.className = 'slot-empty';
        empty.innerHTML = '<span class="slot-empty-icon">+</span><span>Coming soon</span>';
        slot.append(tag, empty);
        this.playerSlots.appendChild(slot);
        continue;
      }

      const id = i as PlayerId;
      const player = this.engine.players[id];
      const breed = this.engine.breeds[id];
      slot.className = 'player-slot' + (id === this.rosterPid ? ' picking' : '');
      slot.setAttribute('aria-pressed', String(id === this.rosterPid));
      slot.title = `Choose a cat for P${i + 1}`;
      const art = document.createElement('div');
      art.className = 'slot-art';
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(160 * dpr);
      canvas.height = Math.round(137 * dpr);
      drawCatPortrait(canvas, breed, player.color, player.accentColor, id * 1.3);
      art.appendChild(canvas);
      const name = document.createElement('div');
      name.className = 'slot-name';
      name.textContent = BREEDS[breed].name;
      const meta = document.createElement('div');
      meta.className = 'slot-meta';
      const input = document.createElement('span');
      input.className = 'slot-input';
      input.textContent = this.inputLabelFor(id);
      const wins = document.createElement('span');
      wins.className = 'slot-wins';
      wins.textContent = `★ ${player.wins}`;
      meta.append(input, wins);
      slot.append(tag, art, name, meta);
      slot.addEventListener('click', () => {
        this.rosterPid = id;
        this.renderFighters();
      });
      this.playerSlots.appendChild(slot);
    }

    // Shared roster: one card per breed, tagged with every player who picked it
    const target = this.engine.players[this.rosterPid];
    this.rosterTarget.textContent = `Choosing for P${this.rosterPid + 1}`;
    this.rosterTarget.style.setProperty('--pc', PLAYER_SLOT_COLORS[this.rosterPid]);
    this.breedPicker.innerHTML = '';
    this.breedPicker.style.setProperty('--pc', PLAYER_SLOT_COLORS[this.rosterPid]);
    const showBio = (breed: CatBreed) => {
      const name = document.createElement('strong');
      name.textContent = BREEDS[breed].name;
      this.rosterBio.replaceChildren(name, document.createTextNode(BREEDS[breed].blurb));
    };
    const pickedBreed = this.engine.breeds[this.rosterPid];
    this.rosterBio.style.setProperty('--pc', PLAYER_SLOT_COLORS[this.rosterPid]);
    showBio(pickedBreed);
    for (const breed of BREED_ORDER) {
      const look = BREEDS[breed];
      const card = document.createElement('button');
      card.type = 'button';
      const mine = this.engine.breeds[this.rosterPid] === breed;
      card.className = 'roster-card' + (mine ? ' active' : '');
      card.title = look.blurb;
      const pips = document.createElement('div');
      pips.className = 'roster-pips';
      this.engine.breeds.forEach((b, pid) => {
        if (b !== breed) return;
        const pip = document.createElement('span');
        pip.className = 'roster-pip';
        pip.style.setProperty('--pc', PLAYER_SLOT_COLORS[pid]);
        pip.textContent = `P${pid + 1}`;
        pips.appendChild(pip);
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(140 * dpr);
      canvas.height = Math.round(120 * dpr);
      drawCatPortrait(canvas, breed, target.color, target.accentColor, this.rosterPid * 1.3);
      const name = document.createElement('div');
      name.className = 'roster-name';
      name.textContent = look.name;
      card.append(pips, canvas, name);
      card.addEventListener('mouseenter', () => showBio(breed));
      card.addEventListener('mouseleave', () => showBio(this.engine.breeds[this.rosterPid]));
      card.addEventListener('click', () => {
        this.setBreed(this.rosterPid, breed);
        this.renderFighters();
        this.renderMenuScoreboard();
      });
      this.breedPicker.appendChild(card);
    }
  }

  private renderMapGrid(): void {
    this.mapGrid.innerHTML = '';
    for (const m of ARENA_MAPS) {
      const card = document.createElement('button');
      card.className =
        'map-card' + (m.id === this.engine.arena.id ? ' active' : '');
      card.appendChild(drawMapPreview(m));
      const name = document.createElement('div');
      name.className = 'map-card-name';
      name.textContent = m.name;
      card.appendChild(name);
      card.addEventListener('click', () => {
        this.engine.setArena(m.id);
        this.renderMapGrid();
      });
      this.mapGrid.appendChild(card);
    }
  }

  /** Hide the mouse cursor over the arena after a moment of inactivity. */
  private initCursorAutoHide(): void {
    let timer = 0;
    this.stage.addEventListener('mousemove', () => {
      this.stage.classList.remove('cursor-idle');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!this.menuOpen && !this.modalOpen) {
          this.stage.classList.add('cursor-idle');
        }
      }, 1800);
    });
  }

  // ---------------------------------------------------------------------------
  // Gesture Dock & Debug Lab
  // ---------------------------------------------------------------------------

  private syncGestureFeatureVisibility(): void {
    const show = GESTURE_CONTROL_ENABLED;
    this.btnGestureToolbar.classList.toggle('hidden', !show);
    this.btnMenuGesture?.classList.toggle('hidden', !show);
    this.btnMenuDebugLab?.classList.toggle('hidden', !show);
    if (!show) {
      this.gestureDock.classList.add('hidden');
    }
  }

  private toggleGestureToolbarAction(): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    const dockHidden = this.gestureDock.classList.contains('hidden');
    if (!this.gesture.isActive()) {
      this.gestureDock.classList.remove('hidden');
      this.persistDebugLab({ dockOpen: true, cameraWasEnabled: true });
      void this.startGestureCamera(
        this.debugLabState.preferredDeviceId || this.gesture.getActiveDeviceId()
      );
    } else if (dockHidden) {
      this.gestureDock.classList.remove('hidden');
      this.persistDebugLab({ dockOpen: true });
      this.syncGestureStatusControls();
    } else {
      this.gesture.disableCamera();
      this.gestureDock.classList.add('hidden');
      this.persistDebugLab({ dockOpen: false, cameraWasEnabled: false });
      this.syncGestureStatusControls();
    }
  }

  private openGestureLab(tab?: DebugLabTab, startCamIfOff = false): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    this.gestureDock.classList.remove('hidden');
    this.applyDebugModeUI(true);
    if (tab) {
      this.setLabTab(tab);
    } else {
      this.setLabTab(this.debugLabState.activeTab, false);
    }
    if (startCamIfOff && !this.gesture.isActive()) {
      this.persistDebugLab({ cameraWasEnabled: true });
      void this.startGestureCamera(
        this.debugLabState.preferredDeviceId || this.gesture.getActiveDeviceId()
      );
    }
  }

  private toggleMenuDebugLabAction(): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    const dockVisible = !this.gestureDock.classList.contains('hidden');
    if (dockVisible && this.gesture.isDebugMode()) {
      this.applyDebugModeUI(false);
    } else {
      this.openGestureLab('tune', false);
    }
  }

  private setLabTab(tab: DebugLabTab, persist = true): void {
    const isTune = tab === 'tune';
    this.btnLabTabTune.classList.toggle('active', isTune);
    this.btnLabTabTune.setAttribute('aria-selected', String(isTune));
    this.btnLabTabDiagnostics.classList.toggle('active', !isTune);
    this.btnLabTabDiagnostics.setAttribute('aria-selected', String(!isTune));

    this.labPanelTune.classList.toggle('hidden', !isTune);
    this.labPanelDiagnostics.classList.toggle('hidden', isTune);

    if (persist) {
      this.debugLabState = { ...this.debugLabState, activeTab: tab };
      saveDebugLabState(this.debugLabState);
    }

    if (isTune) {
      requestAnimationFrame(() => {
        this.dockWalkChart?.render();
        this.dockWheelChart?.render();
      });
    } else {
      requestAnimationFrame(() => {
        this.debugPanel.update(performance.now(), true);
      });
    }
  }

  private initGestureDock(): void {
    const previewCanvas = document.getElementById(
      'gesture-preview-canvas'
    ) as HTMLCanvasElement;
    this.gesture.attachPreviewCanvas(previewCanvas);

    this.gestureRotateSelect.value = this.gesture.getConfig().rotateMode;
    this.syncRotateModeLegend();

    this.gestureRotateSelect.addEventListener('change', () => {
      this.setRotateMode(this.gestureRotateSelect.value as RotateGestureMode);
      this.gestureRotateSelect.blur();
    });

    this.gestureZoneSelect.value = this.gesture.getConfig().zoneMode;
    this.gestureZoneSelect.addEventListener('change', () => {
      this.gesture.updateConfig(
        {
          zoneMode: this.gestureZoneSelect.value as CameraZoneMode,
        },
        { immediate: true }
      );
      this.flashAutoSaved();
      this.gestureZoneSelect.blur();
    });

    this.gestureCameraSelect.addEventListener('change', () => {
      const devId = this.gestureCameraSelect.value || undefined;
      this.persistDebugLab({ preferredDeviceId: devId });
      this.gestureCameraSelect.blur();
      if (this.gesture.isActive()) {
        void this.startGestureCamera(devId);
      }
    });

    this.btnGestureToolbar.addEventListener('click', () => {
      this.btnGestureToolbar.blur();
      this.toggleGestureToolbarAction();
    });

    this.btnMenuGesture?.addEventListener('click', () => {
      this.btnMenuGesture?.blur();
      this.toggleGestureToolbarAction();
      if (this.menuOpen) this.closeMenu();
    });

    this.btnGesturePower.addEventListener('click', () => {
      this.btnGesturePower.blur();
      if (this.gesture.isActive()) {
        this.gesture.disableCamera();
        this.persistDebugLab({ cameraWasEnabled: false });
      } else {
        const devId =
          this.gestureCameraSelect.value ||
          this.debugLabState.preferredDeviceId ||
          this.gesture.getActiveDeviceId();
        this.persistDebugLab({
          cameraWasEnabled: true,
          preferredDeviceId: devId,
        });
        void this.startGestureCamera(devId);
      }
    });

    document
      .getElementById('btn-gesture-hide')
      ?.addEventListener('click', (e) => {
        (e.currentTarget as HTMLButtonElement).blur();
        this.gestureDock.classList.add('hidden');
        this.persistDebugLab({ dockOpen: false });
        this.syncGestureStatusControls();
      });

    this.btnGestureCalibrate.addEventListener('click', () => {
      this.btnGestureCalibrate.blur();
      this.gesture.calibrateNeutralPose();
      const prevText = this.btnGestureCalibrate.textContent;
      this.btnGestureCalibrate.textContent = 'Calibrated!';
      window.setTimeout(() => {
        this.btnGestureCalibrate.textContent = prevText || 'Calibrate Upright';
      }, 900);
    });

    this.gesture.onStatusChange(() => {
      this.syncGestureStatusControls();
      this.renderHintBar();
    });

    this.renderGestureSliders();
  }

  private applyDebugModeUI(enabled: boolean, persist = true): void {
    this.gesture.setDebugMode(enabled);
    this.gestureDock.classList.toggle('debug-expanded', enabled);
    this.gestureDebugSection.classList.toggle('hidden', !enabled);

    if (this.btnMenuDebugLab) {
      this.btnMenuDebugLab.classList.toggle('active', enabled);
      this.btnMenuDebugLab.textContent = enabled
        ? 'Gesture Tuning & Lab: ON'
        : 'Gesture Tuning & Lab';
    }

    this.btnGestureDebugToggle.classList.toggle('active', enabled);
    this.btnGestureDebugToggle.textContent = enabled
      ? 'Lab: ON'
      : 'Tune & Lab';

    if (enabled) {
      this.renderGestureSliders();
      this.setLabTab(this.debugLabState.activeTab, false);
    }
    if (persist) {
      this.persistDebugLab({
        debugEnabled: enabled,
        ...(enabled ? { dockOpen: true } : {}),
      });
    }
  }

  private initDebugLab(): void {
    this.btnMenuDebugLab?.addEventListener('click', () => {
      this.btnMenuDebugLab?.blur();
      this.toggleMenuDebugLabAction();
      if (this.menuOpen) this.closeMenu();
    });

    this.btnGestureDebugToggle.addEventListener('click', () => {
      this.btnGestureDebugToggle.blur();
      this.applyDebugModeUI(!this.gesture.isDebugMode());
    });

    this.btnLabTabTune.addEventListener('click', () => {
      this.btnLabTabTune.blur();
      this.setLabTab('tune');
    });

    this.btnLabTabDiagnostics.addEventListener('click', () => {
      this.btnLabTabDiagnostics.blur();
      this.setLabTab('diagnostics');
    });

    this.btnResetGestureTuning.addEventListener('click', () => {
      this.btnResetGestureTuning.blur();
      this.resetGestureTuningToDefaults();
    });

    this.debugInspectSelect.addEventListener('change', () => {
      const pid = (parseInt(this.debugInspectSelect.value, 10) || 0) as PlayerId;
      this.debugPanel.setInspectedPlayer(pid);
      this.persistDebugLab({ inspectedPlayer: pid });
      this.debugInspectSelect.blur();
    });

    const syncFreezeBtn = (): void => {
      const frozen = this.debugPanel.isFrozen();
      this.btnDebugFreeze.textContent = frozen ? 'Resume [B]' : 'Freeze [B]';
      this.btnDebugFreeze.classList.toggle('btn-accent', frozen);
    };

    this.btnDebugFreeze.addEventListener('click', () => {
      this.btnDebugFreeze.blur();
      this.debugPanel.toggleFreeze();
      syncFreezeBtn();
    });

    // Shortcut [B] freezes/resumes telemetry when Diagnostics tab is active
    window.addEventListener('keydown', (e) => {
      if (
        !this.gesture.isDebugMode() ||
        this.gestureDock.classList.contains('hidden') ||
        this.debugLabState.activeTab !== 'diagnostics' ||
        this.menuOpen ||
        this.modalOpen ||
        this.input.isCapturing()
      ) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.code === 'KeyB' && !e.repeat) {
        this.debugPanel.toggleFreeze();
        syncFreezeBtn();
      }
    });

    this.btnDebugClear.addEventListener('click', () => {
      this.btnDebugClear.blur();
      this.debugPanel.clearHistory();
    });

    this.btnDebugCopy.addEventListener('click', () => {
      this.btnDebugCopy.blur();
      const json = this.debugPanel.buildDebugReportJson();
      void navigator.clipboard?.writeText(json);
      const prev = this.btnDebugCopy.textContent;
      this.btnDebugCopy.textContent = 'Copied!';
      window.setTimeout(() => {
        this.btnDebugCopy.textContent = prev || 'Copy JSON';
      }, 1000);
    });

    // Solo Playtest Sandbox Controls (all auto-saved immediately)
    this.debugBotSelect.addEventListener('change', () => {
      const mode = this.debugBotSelect.value as PracticeBotMode;
      this.sandbox.state.botMode = mode;
      this.persistDebugLab({ botMode: mode });
      this.debugBotSelect.blur();
    });

    this.debugInfiniteHpCheck.addEventListener('change', () => {
      const val = this.debugInfiniteHpCheck.checked;
      this.sandbox.state.infiniteHp = val;
      this.persistDebugLab({ infiniteHp: val });
    });

    this.debugFastCdCheck.addEventListener('change', () => {
      const val = this.debugFastCdCheck.checked;
      this.sandbox.state.fastCooldowns = val;
      this.persistDebugLab({ fastCooldowns: val });
    });
  }

  private async startGestureCamera(deviceId?: string): Promise<void> {
    try {
      await this.gesture.enableCamera(deviceId);
      await this.refreshCameraDeviceList();
    } catch {
      // Error state is displayed automatically on status pill and preview canvas
    }
  }

  private async refreshCameraDeviceList(): Promise<void> {
    const cams = await this.gesture.listCameras();
    if (cams.length <= 1) {
      this.gestureCameraSelect.classList.add('hidden');
      return;
    }
    this.gestureCameraSelect.innerHTML = '';
    for (const c of cams) {
      const opt = document.createElement('option');
      opt.value = c.deviceId;
      opt.textContent = c.label;
      this.gestureCameraSelect.appendChild(opt);
    }
    if (this.gesture.getActiveDeviceId()) {
      this.gestureCameraSelect.value = this.gesture.getActiveDeviceId()!;
    }
    this.gestureCameraSelect.classList.remove('hidden');
  }

  private syncGestureStatusControls(): void {
    const st = this.gesture.getStatus();
    const setGestureButtons = (text: string, active: boolean) => {
      this.btnGestureToolbar.classList.toggle('active', active);
      this.btnGestureToolbar.textContent = text;
      if (this.btnMenuGesture) {
        this.btnMenuGesture.classList.toggle('active', active);
        this.btnMenuGesture.textContent = text;
      }
    };

    if (st.state === 'active') {
      const dockHidden = this.gestureDock.classList.contains('hidden');
      const modeTag = st.zoneSplit === 'split' ? '2P Split' : '1P';
      const labelTag = dockHidden ? `${modeTag} · Show` : modeTag;
      setGestureButtons(`Gesture Cam: ON (${labelTag})`, true);
      this.btnGesturePower.textContent = 'Disable Camera';
      this.btnGesturePower.classList.remove('btn-primary');
      this.gestureStatusPill.className = 'gesture-status-pill active';
      this.gestureStatusPill.textContent = `${st.fps} FPS · ${
        st.zoneSplit === 'split' ? '2P Half Split' : '1P Full Zone'
      }`;
    } else if (st.state === 'loading') {
      setGestureButtons('Gesture Cam: Loading...', false);
      this.btnGesturePower.textContent = 'Starting...';
      this.gestureStatusPill.className = 'gesture-status-pill';
      this.gestureStatusPill.textContent = 'Loading...';
    } else if (st.state === 'error') {
      setGestureButtons('Gesture Cam: Error', false);
      this.btnGesturePower.textContent = 'Retry Camera';
      this.btnGesturePower.classList.add('btn-primary');
      this.gestureStatusPill.className = 'gesture-status-pill error';
      this.gestureStatusPill.textContent = 'Error';
    } else {
      setGestureButtons('Gesture Cam: OFF', false);
      this.btnGesturePower.textContent = 'Enable Camera';
      this.btnGesturePower.classList.add('btn-primary');
      this.gestureStatusPill.className = 'gesture-status-pill';
      this.gestureStatusPill.textContent = 'Off';
    }
  }

  private formatStepValue(v: number, step: number, unit = ''): string {
    if (Number.isInteger(step)) return `${Math.round(v)}${unit}`;
    const decimals = step >= 0.1 ? 1 : 2;
    return `${v.toFixed(decimals)}${unit}`;
  }

  private setRotateMode(mode: RotateGestureMode): void {
    this.gesture.updateConfig({ rotateMode: mode }, { immediate: true });
    this.gestureRotateSelect.value = mode;
    this.flashAutoSaved();
    this.syncRotateModeLegend();
    this.renderHintBar();
    this.renderGestureSliders();
  }

  private applyGameNumericSetting(
    key: GameNumericKey,
    num: number
  ): void {
    const next = { ...this.engine.config, [key]: num };
    this.engine.updateConfig(next);
    saveConfig(next);

    if (key === 'maxSpeed') {
      this.gesture.updateConfig({ moveSpeedMax: num });
    }
    this.syncMirroredControlsInPlace();
    this.flashAutoSaved();
  }

  private applyGameBooleanSetting(
    key: 'brakeEnabled' | 'dashEnabled' | 'cameraDynamicEnabled',
    val: boolean
  ): void {
    const next = { ...this.engine.config, [key]: val };
    this.engine.updateConfig(next);
    saveConfig(next, true);
    this.renderSettingsSliders();
    this.renderBindingsModal();
    this.renderHintBar();
    this.flashAutoSaved();
  }

  private syncMirroredControlsInPlace(): void {
    const cfg = this.engine.config;

    for (const [key, b] of this.settingsDomBindings.sliders) {
      const v = cfg[key];
      b.slider.value = String(v);
      b.valSpan.textContent = b.format(v);
    }
    for (const [key, b] of this.dockDomBindings.gameSliders) {
      const v = cfg[key];
      b.slider.value = String(v);
      b.valSpan.textContent = b.format(v);
    }

    this.syncTuningGroupBadges();
    this.syncRotateModeLegend();
    this.renderHintBar();
    this.dockWalkChart?.render();
  }

  private syncTuningGroupBadges(): void {
    for (const [groupId, badgeEl] of this.dockDomBindings.groupBadges) {
      badgeEl.textContent = this.getGroupSummaryText(groupId);
    }
  }

  private resetGestureTuningToDefaults(): void {
    const fresh = this.gesture.resetConfigToDefaults(
      this.engine.config.maxSpeed
    );
    this.gestureZoneSelect.value = fresh.zoneMode;
    this.gestureRotateSelect.value = fresh.rotateMode;
    this.flashAutoSaved();
    this.syncRotateModeLegend();
    this.renderHintBar();
    this.renderGestureSliders();
  }

  private formatGestureSpecVal(v: number, spec: GestureSliderSpec): string {
    const base = this.formatStepValue(v, spec.step, spec.unit);
    if (spec.showDegPerSec) {
      return `${base} (${Math.round((v * 180) / Math.PI)}°/s)`;
    }
    return base;
  }

  private getGroupSummaryText(groupId: TuningGroupId): string {
    const g = this.gesture.getConfig();
    const c = this.engine.config;
    switch (groupId) {
      case 'walking':
        return `dz ${g.feetRaiseThresholdCm.toFixed(1)}cm · gain ${Math.round(g.moveGain)} · expo ${Math.round(g.walkExpo * 100)}% · fric ${c.friction.toFixed(1)}/s`;
      case 'steering':
        return g.rotateMode === 'steering-wheel'
          ? `Wheel FPV (${Math.round(g.wheelExpo * 100)}% expo)`
          : `Body Lean (${g.maxTurnSpeedRad.toFixed(1)} rad/s)`;
      case 'actions':
        return `Loaf ${g.squatSensitivity.toFixed(2)}x · Swipe/Spring ${g.slashSensitivity.toFixed(2)}x`;
      case 'tracking':
        return `conf ≥${Math.round(g.minPoseConfidence * 100)}% · 8f lock`;
    }
  }

  private createSyncedBadge(): HTMLElement {
    const pill = document.createElement('span');
    pill.className = 'synced-setting-pill';
    pill.title = 'Mirrored setting — changing this updates both Gesture Lab and Game Settings';
    pill.textContent = '⇄ Synced';
    return pill;
  }

  private renderGestureSliders(): void {
    this.gestureTuningBody.innerHTML = '';
    this.dockWalkChart = null;
    this.dockWheelChart = null;
    this.dockDomBindings.gameSliders.clear();
    this.dockDomBindings.groupBadges.clear();

    const cfg = this.gesture.getConfig();

    for (const group of GESTURE_TUNING_GROUPS) {
      const details = document.createElement('details');
      details.className = 'tuning-group-card';
      details.open = this.debugLabState.openGroups[group.id] ?? true;

      const summary = document.createElement('summary');
      summary.className = 'tuning-group-summary';

      const titleWrap = document.createElement('span');
      titleWrap.className = 'tuning-group-title';
      titleWrap.innerHTML = `<span class="tuning-group-chevron">▶</span><span>${group.title}</span>`;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'tuning-group-badge';
      badgeSpan.textContent = this.getGroupSummaryText(group.id);
      this.dockDomBindings.groupBadges.set(group.id, badgeSpan);

      summary.append(titleWrap, badgeSpan);
      details.appendChild(summary);

      details.addEventListener('toggle', () => {
        this.persistDebugLab({
          openGroups: { [group.id]: details.open },
        });
        if (details.open && group.id === 'walking') {
          requestAnimationFrame(() => this.dockWalkChart?.render());
        }
        if (details.open && group.id === 'steering') {
          requestAnimationFrame(() => this.dockWheelChart?.render());
        }
      });

      const content = document.createElement('div');
      content.className = 'tuning-group-content';

      let gainSliderInput: HTMLInputElement | null = null;
      let gainValSpan: HTMLElement | null = null;
      let expoSliderInput: HTMLInputElement | null = null;
      let expoValSpan: HTMLElement | null = null;

      if (group.id === 'walking') {
        const card = document.createElement('div');
        card.className = 'wheel-curve-card walk-curve-card';
        const head = document.createElement('div');
        head.className = 'wheel-curve-title walk-curve-title';
        head.innerHTML =
          '<span>Walk Speed Curve</span><span>freq × lift → move_speed</span>';
        const cnv = document.createElement('canvas');
        cnv.className = 'wheel-curve-canvas';
        card.append(head, cnv);
        content.appendChild(card);

        this.dockWalkChart = new WalkCurveChart(
          cnv,
          () => this.gesture.getConfig(),
          (nextGain) => {
            this.gesture.updateConfig({ moveGain: nextGain });
            this.flashAutoSaved();
            this.syncRotateModeLegend();
            badgeSpan.textContent = this.getGroupSummaryText('walking');
            if (gainSliderInput && gainValSpan) {
              gainSliderInput.value = String(nextGain);
              gainValSpan.textContent = `${Math.round(nextGain)} px/s`;
            }
            this.dockWalkChart?.render();
          }
        );
        requestAnimationFrame(() => this.dockWalkChart?.render());
      }

      if (group.id === 'steering') {
        const modeRow = document.createElement('div');
        modeRow.className = 'setting-item';
        const lbl = document.createElement('div');
        lbl.className = 'setting-label-row';
        lbl.innerHTML = '<span>Rotate Gesture Mode</span>';
        const sel = document.createElement('select');
        sel.innerHTML = `
          <option value="body-lean">1. Body Lean + Twist</option>
          <option value="steering-wheel">2. Steering Wheel Hands (FPV)</option>
        `;
        sel.value = cfg.rotateMode;
        sel.addEventListener('change', () => {
          this.setRotateMode(sel.value as RotateGestureMode);
        });
        modeRow.append(lbl, sel);
        content.appendChild(modeRow);

        if (cfg.rotateMode === 'steering-wheel') {
          const card = document.createElement('div');
          card.className = 'wheel-curve-card';
          const head = document.createElement('div');
          head.className = 'wheel-curve-title';
          head.innerHTML =
            '<span>Rotate 2: FPV Rate Curve</span><span>Angle → Speed</span>';
          const cnv = document.createElement('canvas');
          cnv.className = 'wheel-curve-canvas';
          card.append(head, cnv);
          content.appendChild(card);

          this.dockWheelChart = new WheelCurveChart(
            cnv,
            () => this.gesture.getConfig(),
            (nextExpo) => {
              this.gesture.updateConfig({ wheelExpo: nextExpo });
              this.flashAutoSaved();
              badgeSpan.textContent = this.getGroupSummaryText('steering');
              if (expoSliderInput && expoValSpan) {
                expoSliderInput.value = String(nextExpo);
                expoValSpan.textContent = nextExpo.toFixed(2);
              }
              this.dockWheelChart?.render();
            }
          );
          requestAnimationFrame(() => this.dockWheelChart?.render());
        }
      }

      // Render group sliders
      for (const spec of group.items) {
        if (
          spec.source === 'gesture' &&
          spec.onlyRotateMode &&
          spec.onlyRotateMode !== cfg.rotateMode
        ) {
          continue;
        }

        const item = document.createElement('div');
        item.className = 'setting-item';

        const labelRow = document.createElement('div');
        labelRow.className = 'setting-label-row';
        const nameWrap = document.createElement('span');
        nameWrap.className = 'setting-name-with-badge';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = spec.label;
        nameWrap.appendChild(nameSpan);
        if (spec.source === 'game' && spec.syncedWithSettings) {
          nameWrap.appendChild(this.createSyncedBadge());
        }

        const valSpan = document.createElement('span');
        valSpan.className = 'setting-val';

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = String(spec.min);
        slider.max = String(spec.max);
        slider.step = String(spec.step);

        if (spec.source === 'gesture') {
          const curVal = this.gesture.getConfig()[spec.key];
          valSpan.textContent = this.formatGestureSpecVal(curVal, spec);
          slider.value = String(curVal);

          if (spec.key === 'moveGain') {
            gainSliderInput = slider;
            gainValSpan = valSpan;
          }
          if (spec.key === 'wheelExpo') {
            expoSliderInput = slider;
            expoValSpan = valSpan;
          }

          slider.addEventListener('input', () => {
            const num = parseFloat(slider.value);
            valSpan.textContent = this.formatGestureSpecVal(num, spec);
            this.gesture.updateConfig({ [spec.key]: num });
            this.flashAutoSaved();
            this.syncRotateModeLegend();
            badgeSpan.textContent = this.getGroupSummaryText(group.id);
            this.dockWalkChart?.render();
            this.dockWheelChart?.render();
          });
        } else {
          const curVal = this.engine.config[spec.key];
          const fmtGame = (v: number) =>
            this.formatStepValue(v, spec.step, spec.unit);
          valSpan.textContent = fmtGame(curVal);
          slider.value = String(curVal);

          this.dockDomBindings.gameSliders.set(spec.key, {
            slider,
            valSpan,
            format: fmtGame,
          });

          slider.addEventListener('input', () => {
            this.applyGameNumericSetting(spec.key, parseFloat(slider.value));
          });
        }

        labelRow.append(nameWrap, valSpan);
        item.append(labelRow, slider);
        content.appendChild(item);
      }

      details.appendChild(content);
      this.gestureTuningBody.appendChild(details);
    }
  }

  private syncRotateModeLegend(): void {
    const gcfg = this.gesture.getConfig();
    const maxSpd = Math.round(this.engine.config.maxSpeed);
    const gain = Math.round(gcfg.moveGain);
    if (this.gestureLegendMove) {
      this.gestureLegendMove.innerHTML = `<strong>Move:</strong> Walk / jog (speed ∝ freq × lift · dz ${gcfg.feetRaiseThresholdCm.toFixed(
        1
      )}cm · gain ${gain} · max ${maxSpd} px/s)`;
    }
    if (gcfg.rotateMode === 'steering-wheel') {
      this.gestureLegendRotate.innerHTML =
        '<strong>Rotate (Wheel):</strong> Hold hands at chest &amp; tilt L/R like a steering wheel';
    } else {
      this.gestureLegendRotate.innerHTML =
        '<strong>Rotate (Body):</strong> Lean / shift / twist upper body Left (CCW) or Right (CW)';
    }
  }

  // ---------------------------------------------------------------------------
  // Modals (Settings & Key Bindings)
  // ---------------------------------------------------------------------------

  private openModal(which: 'settings' | 'controls'): void {
    this.modalOpen = true;
    this.engine.paused = true;
    this.input.inputBlocked = true;
    if (which === 'settings') {
      this.renderSettingsSliders();
      this.settingsModal.classList.remove('hidden');
      this.controlsModal.classList.add('hidden');
      this.controlsModalOpen = false;
    } else {
      this.renderBindingsModal();
      this.controlsModal.classList.remove('hidden');
      this.settingsModal.classList.add('hidden');
      this.controlsModalOpen = true;
    }
  }

  public closeModals(): void {
    this.input.cancelCapture();
    this.capturePrompt.classList.add('hidden');
    this.settingsModal.classList.add('hidden');
    this.controlsModal.classList.add('hidden');
    this.controlsModalOpen = false;
    this.modalOpen = false;
    // Modals opened from the pause menu return to the pause menu rather than unpausing
    if (!this.menuOpen) {
      this.engine.paused = false;
      this.input.inputBlocked = false;
    }
  }

  private renderSettingsSliders(): void {
    this.settingsBody.innerHTML = '';
    this.settingsDomBindings.sliders.clear();
    const cfg = this.engine.config;

    for (const sec of SETTING_SECTIONS) {
      const card = document.createElement('div');
      card.className = 'settings-section';
      const h4 = document.createElement('h4');
      h4.textContent = sec.title;
      card.appendChild(h4);

      const grid = document.createElement('div');
      grid.className = 'settings-grid';

      if (sec.title === 'Movement, Impulse & Ground Friction') {
        const brakeToggleItem = document.createElement('div');
        brakeToggleItem.className = 'setting-item';
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = 'Enable Brake (Keyboard & Controller)';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = cfg.brakeEnabled;
        check.addEventListener('change', () => {
          this.applyGameBooleanSetting('brakeEnabled', check.checked);
        });
        toggleLabel.append(nameSpan, check);
        brakeToggleItem.appendChild(toggleLabel);
        grid.appendChild(brakeToggleItem);
      }

      if (sec.title === 'Dash') {
        const dashToggleItem = document.createElement('div');
        dashToggleItem.className = 'setting-item';
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = 'Enable Dash (Keyboard & Controller)';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = cfg.dashEnabled;
        check.addEventListener('change', () => {
          this.applyGameBooleanSetting('dashEnabled', check.checked);
        });
        toggleLabel.append(nameSpan, check);
        dashToggleItem.appendChild(toggleLabel);
        grid.appendChild(dashToggleItem);
      }

      if (sec.title === 'Dynamic Camera') {
        const camToggleItem = document.createElement('div');
        camToggleItem.className = 'setting-item';
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = 'Enable Dynamic Camera';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = cfg.cameraDynamicEnabled;
        check.addEventListener('change', () => {
          this.applyGameBooleanSetting('cameraDynamicEnabled', check.checked);
        });
        toggleLabel.append(nameSpan, check);
        camToggleItem.appendChild(toggleLabel);
        grid.appendChild(camToggleItem);
      }

      for (const spec of sec.items) {
        const item = document.createElement('div');
        item.className = 'setting-item';
        if (
          (sec.title === 'Dash' && !cfg.dashEnabled) ||
          (sec.title === 'Dynamic Camera' && !cfg.cameraDynamicEnabled) ||
          (spec.key === 'brakePower' && !cfg.brakeEnabled)
        ) {
          item.style.opacity = '0.45';
        }

        const labelRow = document.createElement('div');
        labelRow.className = 'setting-label-row';
        const nameWrap = document.createElement('span');
        nameWrap.className = 'setting-name-with-badge';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = spec.label;
        nameWrap.appendChild(nameSpan);
        if (GESTURE_CONTROL_ENABLED && spec.key === 'maxSpeed') {
          nameWrap.appendChild(this.createSyncedBadge());
        }

        const valSpan = document.createElement('span');
        valSpan.className = 'setting-val';
        const formatVal = (v: number) =>
          this.formatStepValue(v, spec.step, spec.unit);
        valSpan.textContent = formatVal(cfg[spec.key]);

        labelRow.append(nameWrap, valSpan);

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = String(spec.min);
        slider.max = String(spec.max);
        slider.step = String(spec.step);
        slider.value = String(cfg[spec.key]);

        this.settingsDomBindings.sliders.set(spec.key, {
          slider,
          valSpan,
          format: formatVal,
        });

        slider.addEventListener('input', () => {
          this.applyGameNumericSetting(spec.key, parseFloat(slider.value));
        });

        item.append(labelRow, slider);
        grid.appendChild(item);
      }

      card.appendChild(grid);
      this.settingsBody.appendChild(card);
    }

    if (GESTURE_CONTROL_ENABLED) {
      // Compact cross-link directing webcam gesture tuning to the live Gesture Lab dock
      const callout = document.createElement('div');
      callout.className = 'settings-gesture-callout';
      const textWrap = document.createElement('div');
      textWrap.className = 'settings-gesture-callout-text';
      textWrap.innerHTML = `
        <strong>Webcam Gesture Controls</strong>
        <span>Tune pose thresholds, walk &amp; steering curves, sensitivities, and practice bot live alongside the camera preview.</span>
      `;
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-debug';
      openBtn.textContent = 'Open Gesture Tuning →';
      openBtn.addEventListener('click', () => {
        this.closeMenu();
        this.openGestureLab('tune', false);
      });
      callout.append(textWrap, openBtn);
      this.settingsBody.appendChild(callout);
    }
  }

  private showCaptureBanner(msg: string): void {
    this.capturePrompt.textContent = msg;
    this.capturePrompt.classList.remove('hidden');
  }

  private hideCaptureBanner(): void {
    this.capturePrompt.classList.add('hidden');
  }

  private renderBindingsModal(): void {
    this.bindingsGrid.innerHTML = '';
    const bindings = this.input.getBindings();
    const pads = this.input.getConnectedGamepads();

    for (const pid of [0, 1] as PlayerId[]) {
      const pb = bindings[pid];
      const card = document.createElement('div');
      card.className = 'player-bind-card';

      const header = document.createElement('h4');
      header.style.color = pid === 0 ? 'var(--p1-color)' : 'var(--p2-color)';
      header.textContent = `Player ${pid + 1} Controls`;
      card.appendChild(header);

      // Controller slot selector + Quick Assign + Sideways Joy-Con Stick Calibration
      const padRow = document.createElement('div');
      padRow.className = 'pad-assign-row';

      const select = document.createElement('select');
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'No Controller (Keyboard Only)';
      select.appendChild(noneOpt);

      // Include slots 0..3 plus any active indices
      const indices = new Set<number>([0, 1, 2, 3, ...pads.map((p) => p.index)]);
      for (const idx of indices) {
        const opt = document.createElement('option');
        opt.value = String(idx);
        const live = pads.find((p) => p.index === idx);
        opt.textContent = live
          ? `Pad #${idx}: ${live.id.slice(0, 26)}`
          : `Pad Slot #${idx} (disconnected)`;
        select.appendChild(opt);
      }
      select.value =
        pb.gamepad.gamepadIndex !== null ? String(pb.gamepad.gamepadIndex) : '';
      select.addEventListener('change', () => {
        const next = structuredClone(this.input.getBindings());
        next[pid].gamepad.gamepadIndex =
          select.value === '' ? null : parseInt(select.value, 10);
        this.input.updateBindings(next);
        this.renderBindingsModal();
        this.renderHintBar();
      });

      const btnJoin = document.createElement('button');
      btnJoin.className = 'btn btn-sm btn-accent';
      btnJoin.textContent = 'Press Pad Btn to Join';
      btnJoin.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: Press any button on the controller you want to use (Esc to cancel)...`
        );
        this.input.startCapture((cap) => {
          this.hideCaptureBanner();
          if (cap.source === 'gamepad') {
            const next = structuredClone(this.input.getBindings());
            next[pid].gamepad.gamepadIndex = cap.gamepadIndex;
            // Unassign from other player if both pointed to the same single pad
            const other: PlayerId = pid === 0 ? 1 : 0;
            if (next[other].gamepad.gamepadIndex === cap.gamepadIndex) {
              next[other].gamepad.gamepadIndex = null;
            }
            this.input.updateBindings(next);
            this.renderBindingsModal();
            this.renderHintBar();
          }
        });
      });

      const rotDeg = Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
      const btnCalibrate = document.createElement('button');
      btnCalibrate.className = 'btn btn-sm';
      btnCalibrate.textContent =
        rotDeg === 0
          ? 'Calibrate Stick UP (Joy-Con)'
          : `Stick Rotated (${rotDeg}°) · Recalibrate`;
      btnCalibrate.title =
        'Hold UP on a sideways single Joy-Con stick to automatically align facing directions';
      btnCalibrate.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: Push and hold the stick UP in the way you hold your controller...`
        );
        this.input.startStickUpCalibration((gpIdx, raw) => {
          this.hideCaptureBanner();
          const rawAngle = Math.atan2(raw.y, raw.x);
          // Map rawAngle -> -PI/2 (screen UP)
          const offset = -Math.PI / 2 - rawAngle;
          const next = structuredClone(this.input.getBindings());
          next[pid].gamepad.gamepadIndex = gpIdx;
          next[pid].gamepad.stickRotationRad = offset;
          this.input.updateBindings(next);
          this.renderBindingsModal();
        });
      });

      padRow.append(select, btnJoin, btnCalibrate);
      if (rotDeg !== 0) {
        const btnResetRot = document.createElement('button');
        btnResetRot.className = 'btn btn-sm';
        btnResetRot.textContent = '0°';
        btnResetRot.title = 'Reset stick rotation to 0°';
        btnResetRot.addEventListener('click', () => {
          const next = structuredClone(this.input.getBindings());
          next[pid].gamepad.stickRotationRad = 0;
          this.input.updateBindings(next);
          this.renderBindingsModal();
        });
        padRow.appendChild(btnResetRot);
      }
      card.appendChild(padRow);

      // Action Binding Table (Gamepad + Keyboard)
      const table = document.createElement('table');
      table.className = 'bind-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th>Action</th>
            <th>Controller Button</th>
            <th>Keyboard Key</th>
          </tr>
        </thead>
      `;
      const tbody = document.createElement('tbody');

      const brakeDisabled = !this.engine.config.brakeEnabled;
      const actionRows: {
        label: string;
        gpKey:
          | 'move'
          | 'brake'
          | 'dash'
          | 'jump'
          | 'melee'
          | 'dart'
          | 'heal'
          | 'dpadUp'
          | 'dpadDown'
          | 'dpadLeft'
          | 'dpadRight';
        kbKey: keyof KeyboardBindings;
        dimmed?: boolean;
      }[] = [
        { label: 'Move Up', gpKey: 'dpadUp', kbKey: 'up' },
        { label: 'Move Down', gpKey: 'dpadDown', kbKey: 'down' },
        { label: 'Move Left', gpKey: 'dpadLeft', kbKey: 'left' },
        { label: 'Move Right', gpKey: 'dpadRight', kbKey: 'right' },
        { label: 'Jump (Tables, Sofas & Beds)', gpKey: 'jump', kbKey: 'jump' },
        { label: 'Paw Swipe (Melee)', gpKey: 'melee', kbKey: 'melee' },
        { label: 'Dash', gpKey: 'dash', kbKey: 'dash' },
        { label: 'Throw Toy Spring (Ranged)', gpKey: 'dart', kbKey: 'dart' },
        { label: 'Heal / Lick Self (Healing Pack)', gpKey: 'heal', kbKey: 'heal' },
        {
          label: brakeDisabled ? 'Brake (Disabled)' : 'Brake (Tap = Slow)',
          gpKey: 'brake',
          kbKey: 'brake',
          dimmed: brakeDisabled,
        },
      ];

      for (const row of actionRows) {
        const tr = document.createElement('tr');
        if (row.dimmed) tr.style.opacity = '0.5';
        const tdName = document.createElement('td');
        tdName.textContent = row.label;

        const tdGp = document.createElement('td');
        const btnGp = document.createElement('button');
        btnGp.className = 'btn bind-btn';
        btnGp.textContent = formatGamepadButton(pb.gamepad[row.gpKey]);
        btnGp.addEventListener('click', () => {
          this.showCaptureBanner(
            `Player ${pid + 1} [${row.label}]: Press a CONTROLLER button (or Esc to cancel)...`
          );
          this.input.startCapture((cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'gamepad') {
              const next = structuredClone(this.input.getBindings());
              next[pid].gamepad.gamepadIndex = cap.gamepadIndex;
              next[pid].gamepad[row.gpKey] = cap.buttonIndex;
              this.input.updateBindings(next);
              this.renderBindingsModal();
              this.renderHintBar();
            }
          });
        });
        tdGp.appendChild(btnGp);

        const tdKb = document.createElement('td');
        const btnKb = document.createElement('button');
        btnKb.className = 'btn bind-btn';
        btnKb.textContent = formatKeyCode(pb.keyboard[row.kbKey]);
        btnKb.addEventListener('click', () => {
          this.showCaptureBanner(
            `Player ${pid + 1} [${row.label}]: Press a KEYBOARD key (or Esc to cancel)...`
          );
          this.input.startCapture((cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'keyboard') {
              const next = structuredClone(this.input.getBindings());
              next[pid].keyboard[row.kbKey] = cap.code;
              this.input.updateBindings(next);
              this.renderBindingsModal();
              this.renderHintBar();
            }
          });
        });
        tdKb.appendChild(btnKb);

        tr.append(tdName, tdGp, tdKb);
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      card.appendChild(table);
      this.bindingsGrid.appendChild(card);
    }
  }

  public renderHintBar(): void {
    const gCfg = this.gesture.getConfig();
    const [b0, b1] = this.input.getBindings();
    const k = (code: string) => `<kbd>${formatKeyCode(code)}</kbd>`;

    const gestureCard =
      GESTURE_CONTROL_ENABLED && this.gesture.isActive()
        ? `
      <div class="cheat-player cheat-gesture">
        <h4>Full-Body Gesture Camera Active (1P Full Zone · 2P Left/Right Split)</h4>
        <div class="cheat-row"><span>Move</span><span>Walk / run in place (feet ≥${Math.round(gCfg.feetRaiseThresholdCm)}cm · gain ${Math.round(gCfg.moveGain)})</span></div>
        <div class="cheat-row"><span>Brake (Loaf)</span><span>Squat down (faster drop = harder brake)</span></div>
        <div class="cheat-row"><span>Rotate</span><span>${
          gCfg.rotateMode === 'steering-wheel'
            ? 'Steering Wheel Hands (FPV rate curve)'
            : 'Body Lean / Twist Left (CCW) or Right (CW)'
        }</span></div>
        <div class="cheat-row"><span>Paw Swipe / Toy Spring</span><span>2-Hand Diagonal Slash / Inward X-Slash</span></div>
      </div>`
      : '';

    const dashEnabled = this.engine.config.dashEnabled;
    const brakeEnabled = this.engine.config.brakeEnabled;

    const card = (label: string, cls: string, kb: KeyboardBindings) => `
      <div class="cheat-player ${cls}">
        <h4>${label}</h4>
        <div class="cheat-row"><span>Move (8-way)</span><span>${k(kb.up)}${k(kb.left)}${k(kb.down)}${k(kb.right)}</span></div>
        <div class="cheat-row"><span>Jump</span><span>${k(kb.jump)}</span></div>
        <div class="cheat-row"><span>Paw swipe (Melee)</span><span>${k(kb.melee)}</span></div>
        <div class="cheat-row"><span>Dash</span><span>${dashEnabled ? k(kb.dash) : 'OFF'}</span></div>
        <div class="cheat-row"><span>Throw toy spring</span><span>${k(kb.dart)}</span></div>
        <div class="cheat-row"><span>Self-lick heal (Healing Pack)</span><span>${k(kb.heal)}</span></div>
        ${brakeEnabled ? `<div class="cheat-row"><span>Brake (tap)</span><span>${k(kb.brake)}</span></div>` : ''}
      </div>`;

    this.hintBar.innerHTML =
      gestureCard +
      card('Player 1', 'p1', b0.keyboard) +
      card('Player 2', 'p2', b1.keyboard) +
      '<div class="cheat-rule">Jump onto big furniture like sofas, coffee tables, and beds — tall TV consoles, bookcases, and lamp cabinets cannot be jumped onto, and cats at different heights can still hit each other! Energy drains over time, lowering speed &amp; attack — cat treat sticks are limited per round (swipe to rip open, hold Melee to lick), and the Automatic Feeder drops accumulating kibble into its bowl whenever its top timer hits 0 (hold Melee by the bowl to eat)! Break mystery boxes or knock props off furniture for Meowgic Tomes: Zoomies Fury, Nine Lives Shield, or a persistent Healing Pack (press Heal to sit and lick yourself for +5 HP/s, up to 50 HP total — never expires until all used)!</div>';
  }

  public updateHud(): void {
    const [p1, p2] = this.engine.players;
    if (this.menuOpen) this.pollMenuGamepadNav();

    // Energy (stamina) bars (HP is shown by the overhead bars in the arena)
    const energyEntries: [typeof p1, HTMLElement, HTMLElement][] = [
      [p1, this.p1EnergyFill, this.p1EnergyText],
      [p2, this.p2EnergyFill, this.p2EnergyText],
    ];
    for (const [player, fill, text] of energyEntries) {
      const pct = Math.max(0, Math.min(100, (player.energy / MAX_ENERGY) * 100));
      fill.style.width = `${pct}%`;
      fill.classList.toggle('eating', player.isEating);
      fill.classList.toggle('low', !player.isEating && pct <= 25);
      fill.classList.toggle('mid', !player.isEating && pct > 25 && pct <= 55);
      const powerPct = Math.round(this.engine.getEffectiveStatScale(player) * 100);
      text.textContent = player.isEating
        ? `👅 ${Math.round(player.energy)} · ${powerPct}%`
        : `⚡ ${Math.round(player.energy)} · ${powerPct}%`;
    }

    // Active Meowgic Tome buff status bar (Zoomies Fury / Nine Lives Shield)
    const buffEntries: [typeof p1, HTMLElement, HTMLElement, HTMLElement][] = [
      [p1, this.p1BuffEl, this.p1BuffFill, this.p1BuffText],
      [p2, this.p2BuffEl, this.p2BuffFill, this.p2BuffText],
    ];
    for (const [player, wrap, fill, text] of buffEntries) {
      const hasBuff = player.activeBuff !== null && player.buffTimer > 0 && player.hp > 0;
      wrap.classList.toggle('hidden', !hasBuff);
      if (!hasBuff || !player.activeBuff) continue;

      const isZoomies = player.activeBuff === 'zoomies';
      wrap.classList.toggle('zoomies', isZoomies);
      wrap.classList.toggle('nine-lives', !isZoomies);
      wrap.classList.toggle('expiring', player.buffTimer <= 3.5);

      const pct = Math.max(
        0,
        Math.min(100, (player.buffTimer / Math.max(0.01, player.buffMaxDuration || 20)) * 100)
      );
      fill.style.width = `${pct}%`;
      // Purely visual icon + draining color bar (no status text!)
      text.textContent = isZoomies ? '🔥' : '🛡️';
    }

    // Persistent Healing Pack reserve bar (never expires until fully used!)
    const healBindings = this.input.getBindings();
    const healRateLabel = Math.round(this.engine.config.tomeHealRate);
    const healPackEntries: [typeof p1, HTMLElement, HTMLElement, HTMLElement][] = [
      [p1, this.p1HealPackEl, this.p1HealPackFill, this.p1HealPackText],
      [p2, this.p2HealPackEl, this.p2HealPackFill, this.p2HealPackText],
    ];
    for (const [player, wrap, fill, text] of healPackEntries) {
      const hasPack = player.healPackRemaining > 0.01 && player.hp > 0;
      wrap.classList.toggle('hidden', !hasPack);
      if (!hasPack) continue;

      wrap.classList.toggle('healing', player.isHealing);
      const packMax = Math.max(1, player.healPackMax || this.engine.config.tomeHealPackAmount);
      const pct = Math.max(0, Math.min(100, (player.healPackRemaining / packMax) * 100));
      fill.style.width = `${pct}%`;
      const rem = Math.ceil(player.healPackRemaining);
      const keyLabel = formatKeyCode(healBindings[player.id].keyboard.heal);
      text.textContent = player.isHealing
        ? `👅 +${healRateLabel}/s · ${rem}`
        : `✚ ${rem} · [${keyLabel}]`;
    }

    this.p1Wins.textContent = `${p1.wins}`;
    this.p2Wins.textContent = `${p2.wins}`;

    const s1 = Math.round(Math.hypot(p1.vel.x, p1.vel.y));
    const s2 = Math.round(Math.hypot(p2.vel.x, p2.vel.y));

    // Connected controller / Gesture Camera / Practice Bot status badges
    const pads = this.input.getConnectedGamepads();
    const bindings = this.input.getBindings();
    const gestureStatus = this.gesture.getStatus();
    const gestureSnaps = this.gesture.getSnapshots();

    const p1CamTracked =
      gestureStatus.state === 'active' && gestureSnaps[0].tracked;
    const p2CamTracked =
      gestureStatus.state === 'active' &&
      gestureStatus.zoneSplit === 'split' &&
      gestureSnaps[1].tracked;

    const fmtDash = (cd: number) =>
      this.engine.config.dashEnabled
        ? cd <= 0
          ? ' · Dash: Ready'
          : ` · Dash: ${cd.toFixed(1)}s`
        : '';

    this.p1Telemetry.textContent = p1CamTracked
      ? `Cadence: ${gestureSnaps[0].debug.rawCadenceHz.toFixed(1)}Hz · Lift: ${Math.round(gestureSnaps[0].debug.stepHeightCm)}cm · Speed: ${s1}`
      : `Speed: ${s1}${fmtDash(p1.dashCooldownTimer)}`;
    this.p2Telemetry.textContent = p2CamTracked
      ? `Cadence: ${gestureSnaps[1].debug.rawCadenceHz.toFixed(1)}Hz · Lift: ${Math.round(gestureSnaps[1].debug.stepHeightCm)}cm · Speed: ${s2}`
      : `Speed: ${s2}${fmtDash(p2.dashCooldownTimer)}`;

    if (this.testModeEnabled) {
      this.syncTestModePanel(false);
    }

    if (gestureStatus.state === 'active') {
      this.syncGestureStatusControls();
      this.updateGestureTelemetryCards(gestureStatus.zoneSplit, gestureSnaps);
    }
    const dockVisible = !this.gestureDock.classList.contains('hidden');
    const labOpen = dockVisible && this.gesture.isDebugMode();
    const diagVisible = labOpen && this.debugLabState.activeTab === 'diagnostics';
    const tuneVisible = labOpen && this.debugLabState.activeTab === 'tune';

    this.debugPanel.update(performance.now(), diagVisible);

    // Live operating-point dot on the Walk Speed Curve chart
    if (tuneVisible && this.dockWalkChart) {
      const inspected = gestureSnaps[this.debugPanel.getInspectedPlayer()];
      const liveWalk = {
        stepFrequencyHz: inspected.stepFrequency,
        moveSpeed: inspected.moveSpeed,
        tracked: inspected.tracked,
      };
      this.dockWalkChart.render(liveWalk);
    }

    // Live operating-point dot on the FPV Rate Curve chart
    if (tuneVisible && this.dockWheelChart) {
      const inspected = gestureSnaps[this.debugPanel.getInspectedPlayer()];
      const liveSample = inspected.tracked
        ? {
            angleDeg: inspected.debug.wheelAngleDeg,
            angularVelocityRad: inspected.angularVelocity,
            engaged: inspected.debug.wheelEngaged,
          }
        : null;
      this.dockWheelChart.render(liveSample);
    }

    for (const [idx, el] of [
      [0, this.p1PadStatus],
      [1, this.p2PadStatus],
    ] as [PlayerId, HTMLElement][]) {
      if (
        idx === 1 &&
        this.gesture.isDebugMode() &&
        this.sandbox.state.botMode !== 'off'
      ) {
        el.textContent =
          this.sandbox.state.botMode === 'dummy'
            ? '🤖 Bot (Dummy)'
            : '🤖 Bot (Sparring)';
        el.classList.add('connected');
        continue;
      }

      const snap = gestureSnaps[idx];
      const cameraOwnsPlayer =
        gestureStatus.state === 'active' &&
        (idx === 0 || gestureStatus.zoneSplit === 'split') &&
        snap.tracked;

      if (cameraOwnsPlayer) {
        const zoneLabel =
          gestureStatus.zoneSplit === 'single'
            ? '📷 Cam (Full)'
            : idx === 0
              ? '📷 Cam (Left)'
              : '📷 Cam (Right)';
        el.textContent = zoneLabel;
        el.classList.add('connected');
        continue;
      }

      const gpIdx = bindings[idx].gamepad.gamepadIndex;
      const connectedPad =
        gpIdx !== null ? pads.find((p) => p.index === gpIdx) : undefined;
      if (connectedPad) {
        el.textContent = `🎮 Pad ${connectedPad.index}`;
        el.classList.add('connected');
      } else {
        el.textContent = '⌨ Keyboard';
        el.classList.remove('connected');
      }
    }

    // Live gamepad debug readout when Controls modal is open
    if (this.controlsModalOpen) {
      if (pads.length === 0) {
        this.gamepadLiveList.innerHTML =
          'No controllers detected yet. Pair Switch Joy-Cons / Pro Controller via Bluetooth or USB, then <strong>press any controller button</strong>.';
      } else {
        this.gamepadLiveList.innerHTML = pads
          .map(
            (p) =>
              `<div class="gamepad-live-item">Pad #${p.index}: ${p.id} — Stick (${p.stick.x.toFixed(
                2
              )}, ${p.stick.y.toFixed(2)}) · Pressed: [${
                p.buttonsPressed.join(', ') || 'none'
              }]</div>`
          )
          .join('');
      }
    }

    // Round Winner Overlay
    if (this.engine.winnerId !== this.lastWinnerShown) {
      this.lastWinnerShown = this.engine.winnerId;
      if (this.engine.winnerId === null) {
        this.roundOverlay.classList.add('hidden');
      } else {
        if (this.engine.winnerId === 'draw') {
          this.winnerTitle.textContent = 'Double KO — Draw!';
          this.winnerTitle.style.color = 'var(--accent)';
        } else if (this.engine.winnerId === 0) {
          this.winnerTitle.textContent = `P1 ${BREEDS[p1.breed].name} Wins!`;
          this.winnerTitle.style.color = 'var(--p1-color)';
        } else {
          this.winnerTitle.textContent = `P2 ${BREEDS[p2.breed].name} Wins!`;
          this.winnerTitle.style.color = 'var(--p2-color)';
        }
        this.winnerSubtitle.textContent = `P1 ${p1.wins} – ${p2.wins} P2`;
        this.roundOverlay.classList.remove('hidden');
      }
    }
  }

  private updateGestureTelemetryCards(
    zoneSplit: 'single' | 'split',
    snaps: ReturnType<GestureController['getSnapshots']>
  ): void {
    const [s1, s2] = snaps;

    this.gestureP1State.textContent = s1.tracked
      ? s1.lastAction ?? (zoneSplit === 'split' ? 'Left Zone' : 'Tracked')
      : 'Step into view';
    this.gestureP1State.classList.toggle('tracked', s1.tracked);
    this.gP1Walk.style.width = `${Math.round(s1.walkSpeedRatio * 100)}%`;
    this.gP1Squat.style.width = `${Math.min(100, Math.round((s1.squatBrakeRatio / 1.2) * 100))}%`;
    this.gP1Lean.textContent = this.formatLeanReadout(
      s1.leanAngleDeg,
      s1.angularVelocity
    );

    const p2ActiveZone = zoneSplit === 'split';
    this.gestureP2Card.classList.toggle('inactive', !p2ActiveZone);
    if (!p2ActiveZone) {
      this.gestureP2State.textContent = 'Keyboard / Pad';
      this.gestureP2State.classList.remove('tracked');
      this.gP2Walk.style.width = '0%';
      this.gP2Squat.style.width = '0%';
      this.gP2Lean.textContent = '0°';
      return;
    }

    this.gestureP2State.textContent = s2.tracked
      ? s2.lastAction ?? 'Right Zone'
      : 'Step Right';
    this.gestureP2State.classList.toggle('tracked', s2.tracked);
    this.gP2Walk.style.width = `${Math.round(s2.walkSpeedRatio * 100)}%`;
    this.gP2Squat.style.width = `${Math.min(100, Math.round((s2.squatBrakeRatio / 1.2) * 100))}%`;
    this.gP2Lean.textContent = this.formatLeanReadout(
      s2.leanAngleDeg,
      s2.angularVelocity
    );
  }

  private formatLeanReadout(deg: number, angVel: number): string {
    const rounded = Math.round(deg);
    if (Math.abs(angVel) < 0.08) return `${rounded}°`;
    return rounded < 0 ? `${rounded}° ↺` : `+${rounded}° ↻`;
  }

  private setupTestModeControls(): void {
    const selectPlayer = (pid: PlayerId) => {
      this.testSelectedPid = pid;
      this.testTabP1.classList.toggle('active', pid === 0);
      this.testTabP2.classList.toggle('active', pid === 1);
      this.syncTestModePanel(true);
    };

    this.testTabP1.addEventListener('click', () => {
      selectPlayer(0);
      this.testTabP1.blur();
    });
    this.testTabP2.addEventListener('click', () => {
      selectPlayer(1);
      this.testTabP2.blur();
    });

    // HP slider
    this.testHpSlider.addEventListener('pointerdown', () => {
      this.testDraggingHp = true;
    });
    this.testHpSlider.addEventListener('input', () => {
      const val = Number(this.testHpSlider.value);
      this.engine.setPlayerHp(this.testSelectedPid, val);
      this.testHpVal.textContent = `${Math.round(val)}`;
    });
    const endHpDrag = () => {
      if (!this.testDraggingHp) return;
      this.testDraggingHp = false;
      this.testHpSlider.blur();
    };
    this.testHpSlider.addEventListener('change', endHpDrag);
    window.addEventListener('pointerup', endHpDrag);
    window.addEventListener('pointercancel', endHpDrag);

    // Energy slider
    this.testEnergySlider.addEventListener('pointerdown', () => {
      this.testDraggingEnergy = true;
    });
    this.testEnergySlider.addEventListener('input', () => {
      const val = Number(this.testEnergySlider.value);
      this.engine.setPlayerEnergy(this.testSelectedPid, val);
      this.testEnergyVal.textContent = `${Math.round(val)}`;
    });
    const endEnergyDrag = () => {
      if (!this.testDraggingEnergy) return;
      this.testDraggingEnergy = false;
      this.testEnergySlider.blur();
    };
    this.testEnergySlider.addEventListener('change', endEnergyDrag);
    window.addEventListener('pointerup', endEnergyDrag);
    window.addEventListener('pointercancel', endEnergyDrag);

    // HP quick preset chips
    this.testModePanel
      .querySelectorAll<HTMLButtonElement>('[data-test-hp]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const raw = btn.dataset.testHp;
          const nextHp =
            raw === 'max' ? this.engine.config.maxHp : Number(raw ?? 100);
          this.engine.setPlayerHp(this.testSelectedPid, nextHp);
          this.syncTestModePanel(true);
          btn.blur();
        });
      });

    this.testModePanel
      .querySelectorAll<HTMLButtonElement>('[data-test-hp-delta]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const delta = Number(btn.dataset.testHpDelta ?? 0);
          const cur = this.engine.players[this.testSelectedPid].hp;
          this.engine.setPlayerHp(this.testSelectedPid, Math.max(1, cur + delta));
          this.syncTestModePanel(true);
          btn.blur();
        });
      });

    // Energy quick preset chips
    this.testModePanel
      .querySelectorAll<HTMLButtonElement>('[data-test-energy]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextEn = Number(btn.dataset.testEnergy ?? MAX_ENERGY);
          this.engine.setPlayerEnergy(this.testSelectedPid, nextEn);
          this.syncTestModePanel(true);
          btn.blur();
        });
      });

    // Direct Meowgic Tome grant buttons
    this.testModePanel
      .querySelectorAll<HTMLButtonElement>('[data-test-tome]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const buff = btn.dataset.testTome as CatBuffKind | undefined;
          if (buff) {
            this.engine.grantTomeBuff(this.testSelectedPid, buff);
          }
          btn.blur();
        });
      });

    // Drop a physical Meowgic Tome in front of the selected player
    const btnSpawnTome = document.getElementById(
      'btn-test-spawn-tome'
    ) as HTMLButtonElement | null;
    btnSpawnTome?.addEventListener('click', () => {
      this.engine.spawnTomeNearPlayer(this.testSelectedPid);
      btnSpawnTome.blur();
    });

    // Clear active buffs & Healing Pack
    const btnClearBuffs = document.getElementById(
      'btn-test-clear-buffs'
    ) as HTMLButtonElement | null;
    btnClearBuffs?.addEventListener('click', () => {
      this.engine.clearPlayerBuffs(this.testSelectedPid);
      btnClearBuffs.blur();
    });
  }

  private syncTestModePanel(force: boolean): void {
    const p = this.engine.players[this.testSelectedPid];
    const maxHp = Math.max(1, Math.round(this.engine.config.maxHp));
    if (this.testHpSlider.max !== String(maxHp)) {
      this.testHpSlider.max = String(maxHp);
    }
    if (force || !this.testDraggingHp) {
      const hpVal = Math.round(p.hp);
      this.testHpSlider.value = String(hpVal);
      this.testHpVal.textContent = `${hpVal}`;
    }
    if (force || !this.testDraggingEnergy) {
      const enVal = Math.round(p.energy);
      this.testEnergySlider.value = String(enVal);
      this.testEnergyVal.textContent = `${enVal}`;
    }
  }
}

/** On/off switch button used in the pause menu Options page. */
function setSwitch(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute('aria-checked', String(on));
  btn.classList.toggle('on', on);
  btn.textContent = on ? 'ON' : 'OFF';
}

/** Tiny top-down thumbnail of an arena layout, tinted with its theme colors. */
function drawMapPreview(map: ArenaMap): HTMLCanvasElement {
  const theme = themeForArena(map.id);
  const c = document.createElement('canvas');
  const scale = 2;
  c.width = 160 * scale;
  c.height = 120 * scale;
  const g = c.getContext('2d');
  if (!g) return c;
  const k = (160 * scale) / map.width;
  g.scale(k, k * (map.width / map.height) * (120 / 160));

  const bg = g.createLinearGradient(0, 0, map.width, map.height);
  bg.addColorStop(0, theme.floorBase);
  bg.addColorStop(1, theme.floorAlt);
  g.fillStyle = bg;
  g.fillRect(0, 0, map.width, map.height);

  if (map.id === 'courtyard') {
    g.fillStyle = '#efe3d0';
    g.strokeStyle = '#c45a43';
    g.lineWidth = 10;
    g.beginPath();
    g.roundRect(200, 255, 800, 520, 18);
    g.fill();
    g.stroke();
  }

  for (const o of map.obstacles) {
    if (
      o.prop === 'sofa-back-collider' ||
      o.prop === 'armchair-back-collider'
    ) {
      continue;
    }
    let color =
      o.kind === 'pillar'
        ? theme.pillarFront
        : o.kind === 'crate'
          ? theme.crateFront
          : theme.wallTop;
    let drawX = o.x;
    let drawY = o.y;
    let drawW = o.w;
    let drawH = o.h;
    if (o.prop === 'sofa-main') {
      color = '#33847d';
      drawH += 32;
    } else if (o.prop === 'armchair-left') {
      color = '#d6c4ac';
      drawX -= 32;
      drawW += 32;
    } else if (o.prop === 'armchair-right') {
      color = '#d6c4ac';
      drawW += 32;
    } else if (
      o.prop === 'media-cabinet' ||
      o.prop === 'sideboard-left' ||
      o.prop === 'bookcase-cabinet' ||
      o.prop === 'side-table-left' ||
      o.prop === 'side-table-right'
    ) {
      color = '#7a4d2b';
    } else if (o.prop === 'coffee-table') {
      color = '#b3824c';
    } else if (o.prop === 'cat-tree') {
      color = '#dfd2c0';
    } else if (o.prop === 'pouf-basket') {
      color = '#dfad4c';
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(drawX + 8, drawY + 10, drawW, drawH);
    g.fillStyle = color;
    g.fillRect(drawX, drawY, drawW, drawH);
    if (o.jumpable) {
      g.strokeStyle = 'rgba(255, 245, 214, 0.85)';
      g.lineWidth = 5;
      g.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
    }
  }

  const colors = ['#ff5964', '#35a7ff'];
  map.spawns.forEach((s, i) => {
    g.fillStyle = colors[i];
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.beginPath();
    g.arc(s.x, s.y, 26, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  });
  return c;
}
