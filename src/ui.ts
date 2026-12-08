import { ARENA_MAPS } from './arena';
import { SoundEffects } from './audio';
import { resetConfig, saveConfig } from './config';
import { GameEngine } from './engine';
import {
  CameraZoneMode,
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
import { themeForArena } from './render/themes';
import { ArenaMap, GameConfig, KeyboardBindings, PlayerId } from './types';

const TELEMETRY_STORAGE_KEY = 'body_brawl_show_telemetry';
const LEGACY_TELEMETRY_STORAGE_KEY = 'dart_fu_show_telemetry';

interface SliderSpec {
  key: Exclude<keyof GameConfig, 'dashEnabled'>;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const SETTING_SECTIONS: { title: string; items: SliderSpec[] }[] = [
  {
    title: 'Movement, Momentum & Braking',
    items: [
      {
        key: 'momentum',
        label: 'Momentum (Coasting Glide)',
        min: 0.05,
        max: 0.98,
        step: 0.01,
      },
      {
        key: 'steeringGrip',
        label: 'Steering Drift Grip (0 = Ice, 20 = Tight)',
        min: 0,
        max: 20,
        step: 0.5,
      },
      {
        key: 'maxSpeed',
        label: 'Move Speed Max (move_speed_max)',
        min: 100,
        max: 900,
        step: 10,
        unit: ' px/s',
      },
      {
        key: 'maxTapFreq',
        label: 'Tap Rate for Max Speed',
        min: 3,
        max: 14,
        step: 0.5,
        unit: ' Hz',
      },
      {
        key: 'tapImpulse',
        label: 'Speed Boost per Move Tap',
        min: 40,
        max: 240,
        step: 5,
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
    title: 'Melee Attack (Range & Angle)',
    items: [
      {
        key: 'meleeDamage',
        label: 'Melee Damage',
        min: 5,
        max: 80,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'meleeCooldown',
        label: 'Melee Cooldown',
        min: 0.1,
        max: 2.5,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'meleeRange',
        label: 'Melee Reach Range',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'meleeAngle',
        label: 'Melee Slash Angle',
        min: 30,
        max: 360,
        step: 5,
        unit: '°',
      },
      {
        key: 'meleeKnockback',
        label: 'Melee Knockback',
        min: 0,
        max: 700,
        step: 20,
      },
    ],
  },
  {
    title: 'Dart Projectiles (Cooldown, Range & Spread Angle)',
    items: [
      {
        key: 'dartDamage',
        label: 'Dart Damage',
        min: 4,
        max: 60,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'dartCooldown',
        label: 'Dart Cooldown',
        min: 0.1,
        max: 3.0,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'dartRange',
        label: 'Dart Max Range',
        min: 150,
        max: 1100,
        step: 20,
        unit: ' px',
      },
      {
        key: 'dartSpreadAngle',
        label: 'Dart Spread Angle',
        min: 0,
        max: 120,
        step: 2,
        unit: '°',
      },
      {
        key: 'dartCount',
        label: 'Darts per Throw',
        min: 1,
        max: 5,
        step: 1,
      },
      {
        key: 'dartSpeed',
        label: 'Dart Flight Speed',
        min: 300,
        max: 1100,
        step: 20,
        unit: ' px/s',
      },
    ],
  },
  {
    title: 'Health & Map Bombs',
    items: [
      {
        key: 'maxHp',
        label: 'Player Max HP',
        min: 30,
        max: 300,
        step: 10,
        unit: ' HP',
      },
      {
        key: 'bombDamage',
        label: 'Bomb Burst Damage',
        min: 5,
        max: 100,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'bombBlastRadius',
        label: 'Bomb Blast Radius',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'bombSpawnInterval',
        label: 'Bomb Spawn Interval',
        min: 1.0,
        max: 12.0,
        step: 0.5,
        unit: ' s',
      },
      {
        key: 'maxBombs',
        label: 'Max Bombs on Map',
        min: 0,
        max: 15,
        step: 1,
      },
    ],
  },
];

type TuningGroupId =
  | 'tracking'
  | 'walking'
  | 'steering'
  | 'braking'
  | 'attacking'
  | 'dash';

type GestureNumericKey = Exclude<
  keyof GestureControlConfig,
  'zoneMode' | 'rotateMode' | 'dashEnabled' | 'moveSpeedMax'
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
  | ({ source: 'game' } & SliderSpec);

interface DebugTuningGroupSpec {
  id: TuningGroupId;
  title: string;
  items: GroupedControlSpec[];
}

const GESTURE_SLIDERS: GestureSliderSpec[] = [
  // Human pose confidence & ghost rejection gate
  {
    key: 'minPoseConfidence',
    label: 'Min Pose Confidence Gate',
    min: 0.45,
    max: 0.85,
    step: 0.02,
  },
  // Walk -> Move: move_speed = min(move_gain * step_frequency, move_speed_max)
  {
    key: 'feetRaiseThresholdCm',
    label: 'Feet Raise Threshold (feet_raise_threshold)',
    min: 4,
    max: 35,
    step: 1,
    unit: ' cm',
  },
  {
    key: 'moveGain',
    label: 'Move Gain (move_gain)',
    min: 20,
    max: 400,
    step: 5,
    unit: ' px/s/Hz',
  },

  // Rotate 1 (Body Lean + Twist) parameters
  {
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
    key: 'leanDeadzoneDeg',
    label: 'Body Lean Deadzone',
    min: 1.0,
    max: 12,
    step: 0.5,
    unit: '°',
    onlyRotateMode: 'body-lean',
  },
  {
    key: 'leanMaxDeg',
    label: 'Body Angle for Max Turn',
    min: 8,
    max: 30,
    step: 1,
    unit: '°',
    onlyRotateMode: 'body-lean',
  },

  // Rotate 2 (Steering Wheel Hands) FPV Exponential Rate Curve parameters
  {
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
    key: 'wheelExpo',
    label: 'Wheel FPV Expo (Curvature)',
    min: 0.0,
    max: 1.0,
    step: 0.02,
    onlyRotateMode: 'steering-wheel',
  },
  {
    key: 'wheelCurvePower',
    label: 'High-Angle Ramp Power',
    min: 1.5,
    max: 5.0,
    step: 0.1,
    onlyRotateMode: 'steering-wheel',
  },
  {
    key: 'wheelDeadzoneDeg',
    label: 'Wheel Center Deadzone',
    min: 0.0,
    max: 10.0,
    step: 0.5,
    unit: '°',
    onlyRotateMode: 'steering-wheel',
  },
  {
    key: 'wheelMaxAngleDeg',
    label: 'Full-Speed Wheel Angle',
    min: 15,
    max: 70,
    step: 1,
    unit: '°',
    onlyRotateMode: 'steering-wheel',
  },

  // Other gesture sensitivities
  {
    key: 'squatSensitivity',
    label: 'Squat -> Brake Sensitivity',
    min: 0.5,
    max: 2.0,
    step: 0.05,
    unit: 'x',
  },
  {
    key: 'slashSensitivity',
    label: '2-Hand Slash Sensitivity',
    min: 0.5,
    max: 2.0,
    step: 0.05,
    unit: 'x',
  },
  {
    key: 'lungeSensitivity',
    label: 'Forward Lean -> Dash Sens',
    min: 0.5,
    max: 2.0,
    step: 0.05,
    unit: 'x',
  },
];

const DEBUG_TUNING_GROUPS: DebugTuningGroupSpec[] = [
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
  {
    id: 'walking',
    title: 'Walking & Movement',
    items: [
      {
        source: 'gesture',
        key: 'feetRaiseThresholdCm',
        label: 'Feet Raise Threshold (feet_raise_threshold)',
        min: 4,
        max: 35,
        step: 1,
        unit: ' cm',
      },
      {
        source: 'gesture',
        key: 'moveGain',
        label: 'Move Gain (move_gain)',
        min: 20,
        max: 400,
        step: 5,
        unit: ' px/s/Hz',
      },
      {
        source: 'game',
        key: 'maxSpeed',
        label: 'Move Speed Max (move_speed_max)',
        min: 100,
        max: 900,
        step: 10,
        unit: ' px/s',
      },
      {
        source: 'game',
        key: 'momentum',
        label: 'Momentum (Coasting Glide)',
        min: 0.05,
        max: 0.98,
        step: 0.01,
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
      {
        source: 'game',
        key: 'steeringGrip',
        label: 'Steering Drift Grip',
        min: 0,
        max: 20,
        step: 0.5,
      },
    ],
  },
  {
    id: 'braking',
    title: 'Braking (Squat)',
    items: [
      {
        source: 'gesture',
        key: 'squatSensitivity',
        label: 'Squat -> Brake Sensitivity',
        min: 0.5,
        max: 2.0,
        step: 0.05,
        unit: 'x',
      },
      {
        source: 'game',
        key: 'brakePower',
        label: 'Brake Deceleration Power',
        min: 30,
        max: 260,
        step: 5,
      },
    ],
  },
  {
    id: 'attacking',
    title: 'Attacking (Melee & Darts)',
    items: [
      {
        source: 'gesture',
        key: 'slashSensitivity',
        label: '2-Hand Slash Sensitivity',
        min: 0.5,
        max: 2.0,
        step: 0.05,
        unit: 'x',
      },
      {
        source: 'game',
        key: 'meleeCooldown',
        label: 'Melee Cooldown',
        min: 0.1,
        max: 2.5,
        step: 0.05,
        unit: ' s',
      },
      {
        source: 'game',
        key: 'meleeRange',
        label: 'Melee Reach Range',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        source: 'game',
        key: 'meleeAngle',
        label: 'Melee Slash Angle',
        min: 30,
        max: 360,
        step: 5,
        unit: '°',
      },
      {
        source: 'game',
        key: 'dartCooldown',
        label: 'Dart Cooldown',
        min: 0.1,
        max: 3.0,
        step: 0.05,
        unit: ' s',
      },
      {
        source: 'game',
        key: 'dartSpeed',
        label: 'Dart Flight Speed',
        min: 300,
        max: 1100,
        step: 20,
        unit: ' px/s',
      },
      {
        source: 'game',
        key: 'dartCount',
        label: 'Darts per Throw',
        min: 1,
        max: 5,
        step: 1,
      },
    ],
  },
  {
    id: 'dash',
    title: 'Dash',
    items: [
      {
        source: 'gesture',
        key: 'lungeSensitivity',
        label: 'Forward Lean -> Dash Sens',
        min: 0.5,
        max: 2.0,
        step: 0.05,
        unit: 'x',
      },
      {
        source: 'game',
        key: 'dashSpeed',
        label: 'Dash Speed',
        min: 450,
        max: 1200,
        step: 25,
        unit: ' px/s',
      },
      {
        source: 'game',
        key: 'dashCooldown',
        label: 'Dash Cooldown',
        min: 0.2,
        max: 4.0,
        step: 0.1,
        unit: ' s',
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
  private debugPanel: GestureDebugPanel;

  // HUD elements
  private p1HpFill = document.getElementById('p1-hp-fill') as HTMLElement;
  private p2HpFill = document.getElementById('p2-hp-fill') as HTMLElement;
  private p1HpText = document.getElementById('p1-hp-text') as HTMLElement;
  private p2HpText = document.getElementById('p2-hp-text') as HTMLElement;
  private p1Wins = document.getElementById('p1-wins') as HTMLElement;
  private p2Wins = document.getElementById('p2-wins') as HTMLElement;
  private p1Telemetry = document.getElementById('p1-telemetry') as HTMLElement;
  private p2Telemetry = document.getElementById('p2-telemetry') as HTMLElement;
  private p1PadStatus = document.getElementById('p1-pad-status') as HTMLElement;
  private p2PadStatus = document.getElementById('p2-pad-status') as HTMLElement;
  private hpGhost = [
    document.getElementById('p1-hp-ghost') as HTMLElement,
    document.getElementById('p2-hp-ghost') as HTMLElement,
  ];
  private ghostRatio = [1, 1];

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
  private mapGrid = document.getElementById('map-grid') as HTMLElement;
  private menuTip = document.getElementById('menu-tip') as HTMLElement;
  private stage = document.querySelector('.stage-wrap') as HTMLElement;

  // Gesture Dock & Debug Lab elements
  private btnGestureToolbar = document.getElementById(
    'btn-gesture'
  ) as HTMLButtonElement;
  private btnMenuGesture = document.getElementById(
    'btn-menu-gesture'
  ) as HTMLButtonElement | null;
  private btnDebugLabToolbar = document.getElementById(
    'btn-debug-lab'
  ) as HTMLButtonElement;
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
  private gestureLegendDash = document.getElementById(
    'gesture-legend-dash'
  ) as HTMLElement;
  private gestureDashCheck = document.getElementById(
    'gesture-dash-enabled'
  ) as HTMLInputElement;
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
  private gP1Dash = document.getElementById('g-p1-dash') as HTMLElement;
  private gP2Walk = document.getElementById('g-p2-walk') as HTMLElement;
  private gP2Squat = document.getElementById('g-p2-squat') as HTMLElement;
  private gP2Lean = document.getElementById('g-p2-lean') as HTMLElement;
  private gP2Dash = document.getElementById('g-p2-dash') as HTMLElement;

  private menuOpen = false;
  private modalOpen = false;
  private showTelemetry = false;
  private controlsModalOpen = false;
  private lastWinnerShown: PlayerId | 'draw' | null = null;
  private dockWalkChart: WalkCurveChart | null = null;
  private settingsWalkChart: WalkCurveChart | null = null;
  private dockWheelChart: WheelCurveChart | null = null;
  private settingsWheelChart: WheelCurveChart | null = null;
  private debugLabState: PersistedDebugLabState = loadDebugLabState();
  private autosaveTimer: number | null = null;

  constructor(
    engine: GameEngine,
    input: InputManager,
    audio: SoundEffects,
    gesture: GestureController,
    sandbox: PracticeSandbox
  ) {
    this.engine = engine;
    this.input = input;
    this.audio = audio;
    this.gesture = gesture;
    this.sandbox = sandbox;
    // Keep gesture dashEnabled & moveSpeedMax synced with GameConfig on boot
    this.gesture.updateConfig({
      dashEnabled: this.engine.config.dashEnabled,
      moveSpeedMax: this.engine.config.maxSpeed,
    });
    this.debugPanel = new GestureDebugPanel(
      gesture,
      document.getElementById('gesture-oscilloscope-canvas') as HTMLCanvasElement,
      document.getElementById('gesture-debug-matrix') as HTMLElement,
      document.getElementById('gesture-debug-log') as HTMLElement,
      () => this.engine.config.maxSpeed
    );

    this.initToolbar();
    this.initMenu();
    this.initCursorAutoHide();
    this.initGestureDock();
    this.initDebugLab();
    this.renderSettingsSliders();
    this.renderBindingsModal();
    this.renderHintBar();
    this.restorePersistedDebugLabSession();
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
    this.flashAutoSaved();
  }

  private flashAutoSaved(): void {
    if (!this.debugAutosavePill) return;
    this.debugAutosavePill.textContent = 'Saved ✓';
    this.debugAutosavePill.classList.add('flash');
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
    }
    this.autosaveTimer = window.setTimeout(() => {
      this.debugAutosavePill.classList.remove('flash');
      this.debugAutosavePill.textContent = 'Auto-saved ✓';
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
    btnMute.addEventListener('click', () => {
      this.audio.muted = !this.audio.muted;
      btnMute.textContent = this.audio.muted ? 'Sound: OFF' : 'Sound: ON';
      btnMute.blur();
    });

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
        const freshGesture = this.gesture.resetConfigToDefaults();
        this.gesture.updateConfig({
          dashEnabled: fresh.dashEnabled,
          moveSpeedMax: fresh.maxSpeed,
        });
        this.gestureZoneSelect.value = freshGesture.zoneMode;
        this.gestureRotateSelect.value = freshGesture.rotateMode;
        this.gestureDashCheck.checked = fresh.dashEnabled;
        this.syncRotateModeLegend();
        this.renderHintBar();
        this.renderGestureSliders();
        this.renderSettingsSliders();
      });

    // Controls modal open/close
    document.getElementById('btn-controls')?.addEventListener('click', () => {
      this.openModal('controls');
    });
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
      const savedTelemetry =
        localStorage.getItem(TELEMETRY_STORAGE_KEY) ??
        localStorage.getItem(LEGACY_TELEMETRY_STORAGE_KEY);
      this.showTelemetry = savedTelemetry === '1';
    } catch {
      this.showTelemetry = false;
    }
    const btnTelemetry = document.getElementById(
      'btn-telemetry'
    ) as HTMLButtonElement;
    const applyTelemetry = () => {
      btnTelemetry.textContent = `Telemetry: ${this.showTelemetry ? 'ON' : 'OFF'}`;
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

    // Esc toggles the menu (or backs out of a sub-dialog). Registered in the
    // capture phase so it runs before key-binding capture swallows Escape.
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code !== 'Escape' || this.input.isCapturing()) return;
        e.preventDefault();
        if (this.modalOpen) this.closeModals();
        else this.toggleMenu();
      },
      true
    );

    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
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
    this.renderMapGrid();
    this.renderHintBar();
    const [p1, p2] = this.engine.players;
    this.menuScore.textContent = `P1 ${p1.wins} – ${p2.wins} P2`;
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
        this.closeMenu();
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

  private toggleGestureToolbarAction(): void {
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
    } else {
      this.gesture.disableCamera();
      this.gestureDock.classList.add('hidden');
      this.persistDebugLab({ dockOpen: false, cameraWasEnabled: false });
    }
  }

  private toggleDebugLabAction(): void {
    const next = !this.gesture.isDebugMode();
    if (next) {
      this.gestureDock.classList.remove('hidden');
      this.applyDebugModeUI(true);
      if (!this.gesture.isActive()) {
        this.persistDebugLab({ cameraWasEnabled: true });
        void this.startGestureCamera(
          this.debugLabState.preferredDeviceId || this.gesture.getActiveDeviceId()
        );
      }
    } else {
      this.applyDebugModeUI(false);
    }
  }

  private initGestureDock(): void {
    const previewCanvas = document.getElementById(
      'gesture-preview-canvas'
    ) as HTMLCanvasElement;
    this.gesture.attachPreviewCanvas(previewCanvas);

    this.gestureRotateSelect.value = this.gesture.getConfig().rotateMode;
    this.gestureDashCheck.checked = this.engine.config.dashEnabled;
    this.syncRotateModeLegend();

    this.gestureDashCheck.addEventListener('change', () => {
      this.setDashEnabled(this.gestureDashCheck.checked);
    });
    this.gestureRotateSelect.addEventListener('change', () => {
      this.setRotateMode(this.gestureRotateSelect.value as RotateGestureMode);
      this.gestureRotateSelect.blur();
    });

    this.gestureZoneSelect.value = this.gesture.getConfig().zoneMode;
    this.gestureZoneSelect.addEventListener('change', () => {
      this.gesture.updateConfig({
        zoneMode: this.gestureZoneSelect.value as CameraZoneMode,
      });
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

    const label = enabled ? 'Debug Lab: ON' : 'Debug Lab';
    this.btnDebugLabToolbar.classList.toggle('active', enabled);
    this.btnDebugLabToolbar.textContent = label;
    if (this.btnMenuDebugLab) {
      this.btnMenuDebugLab.classList.toggle('active', enabled);
      this.btnMenuDebugLab.textContent = label;
    }

    this.btnGestureDebugToggle.classList.toggle('active', enabled);
    this.btnGestureDebugToggle.textContent = enabled
      ? 'Debug: ON'
      : 'Debug: OFF';

    if (enabled) {
      this.renderGestureSliders();
    }
    if (persist) {
      this.persistDebugLab({
        debugEnabled: enabled,
        ...(enabled ? { dockOpen: true } : {}),
      });
    }
  }

  private initDebugLab(): void {
    this.btnDebugLabToolbar.addEventListener('click', () => {
      this.btnDebugLabToolbar.blur();
      this.toggleDebugLabAction();
    });

    this.btnMenuDebugLab?.addEventListener('click', () => {
      this.btnMenuDebugLab?.blur();
      this.toggleDebugLabAction();
      if (this.menuOpen) this.closeMenu();
    });

    this.btnGestureDebugToggle.addEventListener('click', () => {
      this.btnGestureDebugToggle.blur();
      this.applyDebugModeUI(!this.gesture.isDebugMode());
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

    // Shortcut [B] freezes/resumes telemetry when Debug Mode is active
    window.addEventListener('keydown', (e) => {
      if (
        !this.gesture.isDebugMode() ||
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
      const modeTag = st.zoneSplit === 'split' ? '2P Split' : '1P';
      setGestureButtons(`Gesture Cam: ON (${modeTag})`, true);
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
    this.gesture.updateConfig({ rotateMode: mode });
    this.gestureRotateSelect.value = mode;
    this.flashAutoSaved();
    this.syncRotateModeLegend();
    this.renderHintBar();
    this.renderGestureSliders();
    if (!this.settingsModal.classList.contains('hidden')) {
      this.renderSettingsSliders();
    }
  }

  private setDashEnabled(enabled: boolean): void {
    const nextCfg = { ...this.engine.config, dashEnabled: enabled };
    this.engine.updateConfig(nextCfg);
    saveConfig(nextCfg);
    this.gesture.updateConfig({ dashEnabled: enabled });
    this.gestureDashCheck.checked = enabled;
    this.flashAutoSaved();
    this.syncRotateModeLegend();
    this.renderHintBar();
    this.renderGestureSliders();
    if (!this.settingsModal.classList.contains('hidden')) {
      this.renderSettingsSliders();
    }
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
      case 'tracking':
        return `conf ≥${Math.round(g.minPoseConfidence * 100)}% · 8f lock`;
      case 'walking':
        return `≥${Math.round(g.feetRaiseThresholdCm)}cm · gain ${Math.round(g.moveGain)} · max ${Math.round(c.maxSpeed)}px/s`;
      case 'steering':
        return g.rotateMode === 'steering-wheel'
          ? `Wheel FPV (${Math.round(g.wheelExpo * 100)}% expo)`
          : `Body Lean (${g.maxTurnSpeedRad.toFixed(1)} rad/s)`;
      case 'braking':
        return `${g.squatSensitivity.toFixed(2)}x · pwr ${Math.round(c.brakePower)}`;
      case 'attacking':
        return `${g.slashSensitivity.toFixed(2)}x · M ${c.meleeCooldown.toFixed(2)}s / D ${c.dartCooldown.toFixed(2)}s`;
      case 'dash':
        return c.dashEnabled ? `ON · ${g.lungeSensitivity.toFixed(2)}x` : 'OFF';
    }
  }

  private renderGestureSliders(): void {
    this.gestureTuningBody.innerHTML = '';
    this.dockWalkChart = null;
    this.dockWheelChart = null;
    const cfg = this.gesture.getConfig();

    for (const group of DEBUG_TUNING_GROUPS) {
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

      // Group-specific top controls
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
          '<span>Walk Speed Curve</span><span>step_frequency → move_speed</span>';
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
              gainValSpan.textContent = `${Math.round(nextGain)} px/s/Hz`;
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

      if (group.id === 'dash') {
        const toggleRow = document.createElement('label');
        toggleRow.className = 'setting-toggle-row debug-check';
        const span = document.createElement('span');
        span.textContent = 'Enable Dash';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = this.engine.config.dashEnabled;
        check.addEventListener('change', () => {
          this.setDashEnabled(check.checked);
        });
        toggleRow.append(span, check);
        content.appendChild(toggleRow);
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
        if (group.id === 'dash' && !this.engine.config.dashEnabled) {
          item.style.opacity = '0.45';
        }

        const labelRow = document.createElement('div');
        labelRow.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = spec.label;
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

          slider.addEventListener('input', () => {
            const num = parseFloat(slider.value);
            valSpan.textContent = fmtGame(num);
            const next = { ...this.engine.config, [spec.key]: num };
            this.engine.updateConfig(next);
            saveConfig(next);
            if (spec.key === 'maxSpeed') {
              this.gesture.updateConfig({ moveSpeedMax: num });
              this.syncRotateModeLegend();
              this.dockWalkChart?.render();
            }
            this.flashAutoSaved();
            badgeSpan.textContent = this.getGroupSummaryText(group.id);
          });
        }

        labelRow.append(nameSpan, valSpan);
        item.append(labelRow, slider);
        content.appendChild(item);
      }

      details.appendChild(content);
      this.gestureTuningBody.appendChild(details);
    }

    const resetRow = document.createElement('div');
    resetRow.className = 'tuning-reset-row';

    const resetGestureBtn = document.createElement('button');
    resetGestureBtn.className = 'btn btn-sm';
    resetGestureBtn.textContent = 'Reset Gesture Thresholds';
    resetGestureBtn.addEventListener('click', () => {
      const fresh = this.gesture.resetConfigToDefaults();
      this.gesture.updateConfig({
        dashEnabled: this.engine.config.dashEnabled,
        moveSpeedMax: this.engine.config.maxSpeed,
      });
      this.gestureZoneSelect.value = fresh.zoneMode;
      this.gestureRotateSelect.value = fresh.rotateMode;
      this.flashAutoSaved();
      this.syncRotateModeLegend();
      this.renderHintBar();
      this.renderGestureSliders();
    });

    const resetPhysicsBtn = document.createElement('button');
    resetPhysicsBtn.className = 'btn btn-sm';
    resetPhysicsBtn.textContent = 'Reset Game Physics';
    resetPhysicsBtn.addEventListener('click', () => {
      const fresh = resetConfig();
      this.engine.updateConfig(fresh);
      this.gesture.updateConfig({
        dashEnabled: fresh.dashEnabled,
        moveSpeedMax: fresh.maxSpeed,
      });
      this.gestureDashCheck.checked = fresh.dashEnabled;
      this.flashAutoSaved();
      this.syncRotateModeLegend();
      this.renderHintBar();
      this.renderGestureSliders();
    });

    resetRow.append(resetGestureBtn, resetPhysicsBtn);
    this.gestureTuningBody.appendChild(resetRow);
  }

  private syncRotateModeLegend(): void {
    const gcfg = this.gesture.getConfig();
    const maxSpd = Math.round(this.engine.config.maxSpeed);
    const gain = Math.round(gcfg.moveGain);
    const capHz = (maxSpd / Math.max(1, gcfg.moveGain)).toFixed(1);
    if (this.gestureLegendMove) {
      this.gestureLegendMove.innerHTML = `<strong>Move:</strong> Step ≥${Math.round(
        gcfg.feetRaiseThresholdCm
      )}cm · min(${gain} × freq, ${maxSpd} px/s) (max @ ${capHz}Hz)`;
    }
    if (gcfg.rotateMode === 'steering-wheel') {
      this.gestureLegendRotate.innerHTML =
        '<strong>Rotate (Wheel):</strong> Hold hands at chest &amp; tilt L/R like a steering wheel';
    } else {
      this.gestureLegendRotate.innerHTML =
        '<strong>Rotate (Body):</strong> Lean / shift / twist upper body Left (CCW) or Right (CW)';
    }
    if (this.gestureLegendDash) {
      this.gestureLegendDash.innerHTML = this.engine.config.dashEnabled
        ? '<strong>Dash:</strong> Bow / lean chest forward (~28°)'
        : '<strong>Dash:</strong> Disabled';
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
    this.settingsWalkChart = null;
    this.settingsWheelChart = null;
    const cfg = this.engine.config;

    for (const sec of SETTING_SECTIONS) {
      const card = document.createElement('div');
      card.className = 'settings-section';
      const h4 = document.createElement('h4');
      h4.textContent = sec.title;
      card.appendChild(h4);

      const grid = document.createElement('div');
      grid.className = 'settings-grid';

      if (sec.title === 'Dash') {
        const dashToggleItem = document.createElement('div');
        dashToggleItem.className = 'setting-item';
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-toggle-row debug-check';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = 'Enable Dash';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = cfg.dashEnabled;
        check.addEventListener('change', () => {
          this.setDashEnabled(check.checked);
        });
        toggleLabel.append(nameSpan, check);
        dashToggleItem.appendChild(toggleLabel);
        grid.appendChild(dashToggleItem);
      }

      for (const spec of sec.items) {
        const item = document.createElement('div');
        item.className = 'setting-item';
        if (sec.title === 'Dash' && !cfg.dashEnabled) {
          item.style.opacity = '0.45';
        }

        const labelRow = document.createElement('div');
        labelRow.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = spec.label;
        const valSpan = document.createElement('span');
        valSpan.className = 'setting-val';
        const formatVal = (v: number) =>
          `${Number.isInteger(spec.step) ? v : v.toFixed(2)}${spec.unit ?? ''}`;
        valSpan.textContent = formatVal(cfg[spec.key]);

        labelRow.append(nameSpan, valSpan);

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = String(spec.min);
        slider.max = String(spec.max);
        slider.step = String(spec.step);
        slider.value = String(cfg[spec.key]);

        slider.addEventListener('input', () => {
          const num = parseFloat(slider.value);
          valSpan.textContent = formatVal(num);
          const next = { ...this.engine.config, [spec.key]: num };
          this.engine.updateConfig(next);
          saveConfig(next);
          if (spec.key === 'maxSpeed') {
            this.gesture.updateConfig({ moveSpeedMax: num });
            this.syncRotateModeLegend();
            this.settingsWalkChart?.render();
          }
          this.flashAutoSaved();
          this.renderGestureSliders();
        });

        item.append(labelRow, slider);
        grid.appendChild(item);
      }

      card.appendChild(grid);
      this.settingsBody.appendChild(card);
    }

    // Dedicated Camera Gesture & Walk Gain Section inside Game Settings
    const gCard = document.createElement('div');
    gCard.className = 'settings-section';
    const gTitle = document.createElement('h4');
    gTitle.textContent = 'Camera Gesture & Walk Speed Gain';
    gCard.appendChild(gTitle);

    const gGrid = document.createElement('div');
    gGrid.className = 'settings-grid';
    const gCfg = this.gesture.getConfig();

    // Rotate Mode selector inside Game Settings
    {
      const modeItem = document.createElement('div');
      modeItem.className = 'setting-item';
      const modeLabel = document.createElement('div');
      modeLabel.className = 'setting-label-row';
      modeLabel.innerHTML = '<span>Rotate Gesture Mode</span>';
      const modeSelect = document.createElement('select');
      modeSelect.innerHTML = `
        <option value="body-lean">1. Body Lean + Twist</option>
        <option value="steering-wheel">2. Steering Wheel Hands</option>
      `;
      modeSelect.value = gCfg.rotateMode;
      modeSelect.addEventListener('change', () => {
        this.setRotateMode(modeSelect.value as RotateGestureMode);
      });
      modeItem.append(modeLabel, modeSelect);
      gGrid.appendChild(modeItem);
    }

    let settingsGainSlider: HTMLInputElement | null = null;
    let settingsGainVal: HTMLElement | null = null;
    let settingsExpoSlider: HTMLInputElement | null = null;
    let settingsExpoVal: HTMLElement | null = null;

    // Interactive Walk Gain + Cap Curve Editor inside Game Settings
    {
      const walkWrap = document.createElement('div');
      walkWrap.className = 'wheel-curve-card walk-curve-card settings-wheel-curve-wrap';
      const head = document.createElement('div');
      head.className = 'wheel-curve-title walk-curve-title';
      head.innerHTML =
        '<span>Walk Speed Model: move_speed = min(move_gain × step_frequency, move_speed_max)</span><span>Drag slope or adjust sliders</span>';
      const cnv = document.createElement('canvas');
      cnv.className = 'wheel-curve-canvas';
      walkWrap.append(head, cnv);
      gGrid.appendChild(walkWrap);

      this.settingsWalkChart = new WalkCurveChart(
        cnv,
        () => this.gesture.getConfig(),
        (nextGain) => {
          this.gesture.updateConfig({ moveGain: nextGain });
          this.syncRotateModeLegend();
          if (settingsGainSlider && settingsGainVal) {
            settingsGainSlider.value = String(nextGain);
            settingsGainVal.textContent = `${Math.round(nextGain)} px/s/Hz`;
          }
          this.settingsWalkChart?.render();
          this.renderGestureSliders();
        }
      );
      requestAnimationFrame(() => this.settingsWalkChart?.render());
    }

    // Interactive FPV Rate Curve Editor for Rotate 2 inside Game Settings
    {
      const curveWrap = document.createElement('div');
      curveWrap.className = 'wheel-curve-card settings-wheel-curve-wrap';
      const head = document.createElement('div');
      head.className = 'wheel-curve-title';
      head.innerHTML =
        '<span>Rotate 2 (Steering Wheel Hands): FPV Exponential Rate Curve</span><span>Drag curve or adjust sliders below</span>';
      const cnv = document.createElement('canvas');
      cnv.className = 'wheel-curve-canvas';
      curveWrap.append(head, cnv);
      gGrid.appendChild(curveWrap);

      this.settingsWheelChart = new WheelCurveChart(
        cnv,
        () => this.gesture.getConfig(),
        (nextExpo) => {
          this.gesture.updateConfig({ wheelExpo: nextExpo });
          if (settingsExpoSlider && settingsExpoVal) {
            settingsExpoSlider.value = String(nextExpo);
            settingsExpoVal.textContent = nextExpo.toFixed(2);
          }
          this.settingsWheelChart?.render();
          this.renderGestureSliders();
        }
      );
      requestAnimationFrame(() => this.settingsWheelChart?.render());
    }

    for (const spec of GESTURE_SLIDERS) {
      const item = document.createElement('div');
      item.className = 'setting-item';

      const labelRow = document.createElement('div');
      labelRow.className = 'setting-label-row';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = spec.label;
      const valSpan = document.createElement('span');
      valSpan.className = 'setting-val';
      valSpan.textContent = this.formatGestureSpecVal(gCfg[spec.key], spec);
      labelRow.append(nameSpan, valSpan);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = String(spec.min);
      slider.max = String(spec.max);
      slider.step = String(spec.step);
      slider.value = String(gCfg[spec.key]);

      if (spec.key === 'moveGain') {
        settingsGainSlider = slider;
        settingsGainVal = valSpan;
      }
      if (spec.key === 'wheelExpo') {
        settingsExpoSlider = slider;
        settingsExpoVal = valSpan;
      }

      slider.addEventListener('input', () => {
        const num = parseFloat(slider.value);
        valSpan.textContent = this.formatGestureSpecVal(num, spec);
        this.gesture.updateConfig({ [spec.key]: num });
        this.flashAutoSaved();
        this.syncRotateModeLegend();
        this.settingsWalkChart?.render();
        this.settingsWheelChart?.render();
        this.renderGestureSliders();
      });

      if (spec.key === 'lungeSensitivity' && !this.engine.config.dashEnabled) {
        item.style.opacity = '0.45';
      }
      item.append(labelRow, slider);
      gGrid.appendChild(item);
    }

    gCard.appendChild(gGrid);
    this.settingsBody.appendChild(gCard);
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

      const actionRows: {
        label: string;
        gpKey:
          | 'move'
          | 'brake'
          | 'dash'
          | 'melee'
          | 'dart'
          | 'dpadUp'
          | 'dpadDown'
          | 'dpadLeft'
          | 'dpadRight';
        kbKey: keyof KeyboardBindings;
      }[] = [
        { label: 'Move (Tap = Speed)', gpKey: 'move', kbKey: 'move' },
        { label: 'Brake (Tap = Slow)', gpKey: 'brake', kbKey: 'brake' },
        { label: 'Dash', gpKey: 'dash', kbKey: 'dash' },
        { label: 'Melee Slash', gpKey: 'melee', kbKey: 'melee' },
        { label: 'Dart Throw', gpKey: 'dart', kbKey: 'dart' },
        { label: 'Face Up', gpKey: 'dpadUp', kbKey: 'up' },
        { label: 'Face Down', gpKey: 'dpadDown', kbKey: 'down' },
        { label: 'Face Left', gpKey: 'dpadLeft', kbKey: 'left' },
        { label: 'Face Right', gpKey: 'dpadRight', kbKey: 'right' },
      ];

      for (const row of actionRows) {
        const tr = document.createElement('tr');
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
    const dashEnabled = this.engine.config.dashEnabled;
    const gCfg = this.gesture.getConfig();
    const [b0, b1] = this.input.getBindings();
    const k = (code: string) => `<kbd>${formatKeyCode(code)}</kbd>`;

    const gestureCard = this.gesture.isActive()
      ? `
      <div class="cheat-player cheat-gesture">
        <h4>Full-Body Gesture Camera Active (1P Full Zone · 2P Left/Right Split)</h4>
        <div class="cheat-row"><span>Move</span><span>Walk / run in place (feet ≥${Math.round(gCfg.feetRaiseThresholdCm)}cm · gain ${Math.round(gCfg.moveGain)})</span></div>
        <div class="cheat-row"><span>Brake</span><span>Squat down (faster drop = harder brake)</span></div>
        <div class="cheat-row"><span>Rotate</span><span>${
          gCfg.rotateMode === 'steering-wheel'
            ? 'Steering Wheel Hands (FPV rate curve)'
            : 'Body Lean / Twist Left (CCW) or Right (CW)'
        }</span></div>
        <div class="cheat-row"><span>Melee / Throw Dart</span><span>2-Hand Diagonal Slash / Inward X-Slash</span></div>
        <div class="cheat-row"><span>Dash</span><span>${dashEnabled ? 'Forward Chest Bow (~28°)' : 'Disabled'}</span></div>
      </div>`
      : '';

    const card = (label: string, cls: string, kb: KeyboardBindings) => `
      <div class="cheat-player ${cls}">
        <h4>${label}</h4>
        <div class="cheat-row"><span>Aim</span><span>${k(kb.up)}${k(kb.left)}${k(kb.down)}${k(kb.right)}</span></div>
        <div class="cheat-row"><span>Move (tap faster = faster)</span><span>${k(kb.move)}</span></div>
        <div class="cheat-row"><span>Brake (tap)</span><span>${k(kb.brake)}</span></div>
        <div class="cheat-row"><span>Dash</span><span>${dashEnabled ? k(kb.dash) : 'OFF'}</span></div>
        <div class="cheat-row"><span>Melee</span><span>${k(kb.melee)}</span></div>
        <div class="cheat-row"><span>Throw dart</span><span>${k(kb.dart)}</span></div>
      </div>`;

    this.hintBar.innerHTML =
      gestureCard +
      card('Player 1', 'p1', b0.keyboard) +
      card('Player 2', 'p2', b1.keyboard) +
      '<div class="cheat-rule">Aiming never moves you — tap MOVE (or walk on camera) to run, tap BRAKE (or squat) to stop. Bombs explode on contact or when hit by a dart.</div>';
  }

  public updateHud(): void {
    const [p1, p2] = this.engine.players;
    const maxHp = this.engine.config.maxHp;

    const r1 = Math.max(0, Math.min(100, (p1.hp / maxHp) * 100));
    const r2 = Math.max(0, Math.min(100, (p2.hp / maxHp) * 100));

    this.p1HpFill.style.width = `${r1}%`;
    this.p2HpFill.style.width = `${r2}%`;
    this.p1HpFill.classList.toggle('low', r1 <= 35);
    this.p2HpFill.classList.toggle('low', r2 <= 35);
    this.p1HpText.textContent = `${Math.ceil(p1.hp)}`;
    this.p2HpText.textContent = `${Math.ceil(p2.hp)}`;

    // Lagging "damage taken" ghost bar
    [r1, r2].forEach((r, i) => {
      const target = r / 100;
      const g = this.ghostRatio[i];
      this.ghostRatio[i] = target >= g ? target : Math.max(target, g - 0.012);
      this.hpGhost[i].style.width = `${this.ghostRatio[i] * 100}%`;
    });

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

    this.p1Telemetry.textContent = p1CamTracked
      ? `Step: ${gestureSnaps[0].stepFrequency.toFixed(2)} Hz · Speed: ${s1}`
      : `Tap: ${p1.currentMoveFreq.toFixed(1)} Hz · Speed: ${s1}`;
    this.p2Telemetry.textContent = p2CamTracked
      ? `Step: ${gestureSnaps[1].stepFrequency.toFixed(2)} Hz · Speed: ${s2}`
      : `Tap: ${p2.currentMoveFreq.toFixed(1)} Hz · Speed: ${s2}`;

    if (gestureStatus.state === 'active') {
      this.syncGestureStatusControls();
      this.updateGestureTelemetryCards(gestureStatus.zoneSplit, gestureSnaps);
    }
    this.debugPanel.update(performance.now());

    // Live operating-point dot on the Walk Speed Curve chart
    if (this.dockWalkChart || this.settingsWalkChart) {
      const inspected = gestureSnaps[this.debugPanel.getInspectedPlayer()];
      const liveWalk = {
        stepFrequencyHz: inspected.stepFrequency,
        moveSpeed: inspected.moveSpeed,
        tracked: inspected.tracked,
      };
      this.dockWalkChart?.render(liveWalk);
      if (!this.settingsModal.classList.contains('hidden')) {
        this.settingsWalkChart?.render(liveWalk);
      }
    }

    // Live operating-point dot on the FPV Rate Curve chart
    if (this.dockWheelChart || this.settingsWheelChart) {
      const inspected = gestureSnaps[this.debugPanel.getInspectedPlayer()];
      const liveSample = inspected.tracked
        ? {
            angleDeg: inspected.debug.wheelAngleDeg,
            angularVelocityRad: inspected.angularVelocity,
            engaged: inspected.debug.wheelEngaged,
          }
        : null;
      this.dockWheelChart?.render(liveSample);
      if (!this.settingsModal.classList.contains('hidden')) {
        this.settingsWheelChart?.render(liveSample);
      }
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
          this.winnerTitle.textContent = 'Player 1 Wins!';
          this.winnerTitle.style.color = 'var(--p1-color)';
        } else {
          this.winnerTitle.textContent = 'Player 2 Wins!';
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
    this.gP1Dash.style.width = `${Math.min(100, Math.round(s1.forwardLeanScore * 100))}%`;

    const p2ActiveZone = zoneSplit === 'split';
    this.gestureP2Card.classList.toggle('inactive', !p2ActiveZone);
    if (!p2ActiveZone) {
      this.gestureP2State.textContent = 'Keyboard / Pad';
      this.gestureP2State.classList.remove('tracked');
      this.gP2Walk.style.width = '0%';
      this.gP2Squat.style.width = '0%';
      this.gP2Lean.textContent = '0°';
      this.gP2Dash.style.width = '0%';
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
    this.gP2Dash.style.width = `${Math.min(100, Math.round(s2.forwardLeanScore * 100))}%`;
  }

  private formatLeanReadout(deg: number, angVel: number): string {
    const rounded = Math.round(deg);
    if (Math.abs(angVel) < 0.08) return `${rounded}°`;
    return rounded < 0 ? `${rounded}° ↺` : `+${rounded}° ↻`;
  }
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

  for (const o of map.obstacles) {
    const color =
      o.kind === 'pillar'
        ? theme.pillarFront
        : o.kind === 'crate'
          ? theme.crateFront
          : theme.wallTop;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(o.x + 8, o.y + 10, o.w, o.h);
    g.fillStyle = color;
    g.fillRect(o.x, o.y, o.w, o.h);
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
