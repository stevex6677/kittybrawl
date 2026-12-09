import { GestureControlConfig, RotateGestureMode } from '../input/gesture';
import { SliderSpec } from './settingSpecs';

/** Gesture Lab "Tune Gestures" groups: gesture-config sliders mixed with mirrored game settings. */
export type TuningGroupId = 'walking' | 'steering' | 'actions' | 'tracking';

type GestureNumericKey = Exclude<
  keyof GestureControlConfig,
  'zoneMode' | 'rotateMode' | 'moveSpeedMax'
>;

export interface GestureSliderSpec {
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

export const GESTURE_TUNING_GROUPS: GestureTuningGroupSpec[] = [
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
