import { GameConfig } from '../types';

/** Numeric GameConfig fields (the ones a slider can edit). */
export type GameNumericKey = {
  [K in keyof GameConfig]: GameConfig[K] extends number ? K : never;
}[keyof GameConfig];

/** Boolean GameConfig fields exposed as checkboxes in Game Settings. */
export type GameBooleanKey = 'brakeEnabled' | 'dashEnabled' | 'cameraDynamicEnabled' | 'skillsEnabled';

export interface SliderSpec {
  key: GameNumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface SettingSection {
  title: string;
  /** Optional on/off checkbox shown first; `dims` lists sliders greyed out while it is off. */
  toggle?: { key: GameBooleanKey; label: string; dims: 'all' | GameNumericKey[] };
  items: SliderSpec[];
}

/** Game Settings modal layout. */
export const SETTING_SECTIONS: SettingSection[] = [
  {
    title: 'Movement, Impulse & Ground Friction',
    toggle: {
      key: 'brakeEnabled',
      label: 'Enable Brake (Keyboard & Controller)',
      dims: ['brakePower'],
    },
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
    toggle: { key: 'dashEnabled', label: 'Enable Dash (Keyboard & Controller)', dims: 'all' },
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
    title: 'Cat Skills (Milky: Hairball Storm · Maki: Scaredy Pee · Maodie: Hissteria)',
    toggle: { key: 'skillsEnabled', label: 'Enable Cat Skills (hold Special)', dims: 'all' },
    items: [
      { key: 'skillMeterPassiveRate', label: 'Meter Gain per Second', min: 0, max: 10, step: 0.5, unit: '/s' },
      { key: 'skillMeterPerDamageDealt', label: 'Meter Gain per HP Dealt', min: 0, max: 4, step: 0.1 },
      { key: 'skillMeterPerDamageTaken', label: 'Meter Gain per HP Taken', min: 0, max: 4, step: 0.1 },
      { key: 'skillHoldTime', label: 'Hold Special to Unleash', min: 0.1, max: 1.5, step: 0.05, unit: ' s' },
      { key: 'hairballDamage', label: 'Hairball Damage', min: 1, max: 30, step: 1 },
      { key: 'hairballMegaDamage', label: 'Mega Hairball Damage', min: 1, max: 50, step: 1 },
      { key: 'hairballDamageCap', label: 'Max Storm Damage per Opponent', min: 5, max: 100, step: 5 },
      { key: 'hairballPeakRate', label: 'Random Rain at Peak', min: 0, max: 30, step: 1, unit: '/s' },
      { key: 'hairballAimedInterval', label: 'Aimed Drop Every', min: 0.2, max: 2, step: 0.05, unit: ' s' },
      { key: 'hairballWarnTime', label: 'Shadow Warning Before Impact', min: 0.3, max: 1.6, step: 0.05, unit: ' s' },
      { key: 'scarePeeAuraDuration', label: 'Scaredy Pee Aura Duration', min: 5, max: 60, step: 1, unit: ' s' },
      { key: 'scarePeeRadius', label: 'Pee Puddle Radius', min: 20, max: 120, step: 2, unit: ' px' },
      { key: 'scarePeeDps', label: 'Pee Puddle Damage', min: 0, max: 30, step: 0.5, unit: '/s' },
      { key: 'scarePeePuddleDuration', label: 'Pee Puddle Dries After', min: 2, max: 30, step: 0.5, unit: ' s' },
      { key: 'hissRadius', label: 'Hiss Cone Reach', min: 60, max: 400, step: 10, unit: ' px' },
      { key: 'hissDamage', label: 'Hiss Damage', min: 0, max: 50, step: 1 },
      { key: 'hissReverseDuration', label: 'Reversed Controls Duration', min: 1, max: 15, step: 0.5, unit: ' s' },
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
    toggle: { key: 'cameraDynamicEnabled', label: 'Enable Dynamic Camera', dims: 'all' },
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
