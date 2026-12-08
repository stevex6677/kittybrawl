import { PlayerId, Vec2 } from '../../types';

/**
 * MediaPipe Pose Landmarker 33-keypoint indices used for full-body gesture control.
 */
export const POSE_LANDMARK = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const SKELETON_CONNECTIONS: readonly [number, number][] = [
  [POSE_LANDMARK.LEFT_SHOULDER, POSE_LANDMARK.RIGHT_SHOULDER],
  [POSE_LANDMARK.LEFT_SHOULDER, POSE_LANDMARK.LEFT_ELBOW],
  [POSE_LANDMARK.LEFT_ELBOW, POSE_LANDMARK.LEFT_WRIST],
  [POSE_LANDMARK.RIGHT_SHOULDER, POSE_LANDMARK.RIGHT_ELBOW],
  [POSE_LANDMARK.RIGHT_ELBOW, POSE_LANDMARK.RIGHT_WRIST],
  [POSE_LANDMARK.LEFT_SHOULDER, POSE_LANDMARK.LEFT_HIP],
  [POSE_LANDMARK.RIGHT_SHOULDER, POSE_LANDMARK.RIGHT_HIP],
  [POSE_LANDMARK.LEFT_HIP, POSE_LANDMARK.RIGHT_HIP],
  [POSE_LANDMARK.LEFT_HIP, POSE_LANDMARK.LEFT_KNEE],
  [POSE_LANDMARK.LEFT_KNEE, POSE_LANDMARK.LEFT_ANKLE],
  [POSE_LANDMARK.RIGHT_HIP, POSE_LANDMARK.RIGHT_KNEE],
  [POSE_LANDMARK.RIGHT_KNEE, POSE_LANDMARK.RIGHT_ANKLE],
];

export interface PosePoint {
  /** Mirrored X: 0 = left of selfie preview, 1 = right of selfie preview (or meters in 3D world) */
  x: number;
  /** Y: 0 = top, 1 = bottom (or meters downward in 3D world) */
  y: number;
  /** Z depth: negative = closer to camera */
  z: number;
  /** Landmark confidence in [0..1] */
  visibility: number;
}

export interface MirroredPoseSample {
  /** 33 landmarks in mirrored normalized image coordinates [0..1] */
  landmarks: PosePoint[];
  /** 33 landmarks in mirrored metric 3D world coordinates (meters, hip-centered) */
  worldLandmarks: PosePoint[];
  /** Mirrored horizontal torso center in [0..1] for zone assignment */
  torsoCenterX: number;
  /** Average visibility across core torso/limb keypoints */
  confidence: number;
}

export type CameraZoneMode = 'auto' | '1p' | '2p';
export type ActiveZoneSplit = 'single' | 'split';
export type RotateGestureMode = 'body-lean' | 'steering-wheel';

export interface GestureControlConfig {
  zoneMode: CameraZoneMode;
  rotateMode: RotateGestureMode;
  /** Minimum torso/core pose confidence [0.45..0.85] required to accept a human skeleton (default 0.65) */
  minPoseConfidence: number;
  /** Whether Dash (and forward-lean dash gesture) is enabled */
  dashEnabled: boolean;
  /** Minimum vertical foot raise in cm required to qualify as a step (feet_raise_threshold, default 15 cm) */
  feetRaiseThresholdCm: number;
  /** Linear gain ((px/s) / Hz) mapping step_frequency -> move_speed: move_speed = min(move_gain * step_frequency, move_speed_max) */
  moveGain: number;
  /** Maximum move speed cap in px/s (move_speed_max, synced with GameConfig.maxSpeed) */
  moveSpeedMax: number;
  maxTurnSpeedRad: number; // Rotate 1 (Body Lean): rad/s at max lean
  leanDeadzoneDeg: number; // Rotate 1 (Body Lean): neutral deadzone deg
  leanMaxDeg: number; // Rotate 1 (Body Lean): angle for 100% turn rate

  // Rotate 2 (Steering Wheel Hands): FPV Drone Expo Rate Curve
  /** Very small center deadzone in degrees for Steering Wheel mode (default 2.0°) */
  wheelDeadzoneDeg: number;
  /** Wheel tilt angle in degrees that reaches 100% wheelMaxSpeedRad (default 38°) */
  wheelMaxAngleDeg: number;
  /** Maximum rotation speed in rad/s at full wheel deflection (default 8.0 rad/s ≈ 458°/s) */
  wheelMaxSpeedRad: number;
  /** FPV exponential blend [0..1]: 0 = linear, 0.75 = low gain at small angle & steep high-angle gain */
  wheelExpo: number;
  /** Exponent power for the high-angle ramp [1.5..5.0] (default 3.2, classic Betaflight/super-expo feel) */
  wheelCurvePower: number;

  squatSensitivity: number; // 0.5 .. 2.0 multiplier
  slashSensitivity: number; // 0.5 .. 2.0 multiplier
  lungeSensitivity: number; // 0.5 .. 2.0 multiplier
}

export const DEFAULT_GESTURE_CONFIG: GestureControlConfig = {
  zoneMode: 'auto',
  rotateMode: 'body-lean',
  minPoseConfidence: 0.65,
  dashEnabled: true,
  feetRaiseThresholdCm: 15,
  moveGain: 125,
  moveSpeedMax: 370,
  maxTurnSpeedRad: 6.4,
  leanDeadzoneDeg: 3.5,
  leanMaxDeg: 14,
  wheelDeadzoneDeg: 2.0,
  wheelMaxAngleDeg: 38,
  wheelMaxSpeedRad: 8.0,
  wheelExpo: 0.75,
  wheelCurvePower: 3.2,
  squatSensitivity: 1.0,
  slashSensitivity: 1.0,
  lungeSensitivity: 1.0,
};

export type TriggeredGestureBadge = 'MELEE' | 'DART' | 'DASH' | 'BRAKE';

export interface PlayerGestureDebugDetail {
  // Presence lock-in & baseline body framing
  presenceLocked: boolean;
  presenceFrames: number;
  presenceRequiredFrames: number;
  legsVisible: boolean;
  lastRejectReason: string | null;
  baselineInitialized: boolean;
  adaptingBaseline: boolean;
  confidence: number;
  torsoHeight: number;
  baseTorsoHeight: number;
  shoulderWidth: number;
  baseShoulderWidth: number;
  torsoAspect: number;
  baseTorsoAspect: number;
  hipToAnkleY: number;
  baseHipToAnkleY: number;
  plantedAnkleY: number;
  neutralLeanDeg: number;
  neutralForwardPitchDeg: number;

  // 1. Walk -> Move internals (move_speed = min(move_gain * step_frequency, move_speed_max))
  legDiff: number;
  footLiftCm: number;
  feetRaiseThresholdCm: number;
  smoothedLegSpeed: number;
  stepFrequency: number;
  moveGain: number;
  rawMoveSpeed: number;
  moveSpeed: number;
  moveSpeedMax: number;
  stepCount: number;

  // 2. Squat -> Brake internals
  effKneeL: number;
  effKneeR: number;
  feetPlanted: boolean;
  kneesSymmetric: boolean;
  legCompression: number;
  rawSquatDepth: number;
  squatDropVel: number;

  // 3. Rotate internals (Option 1: Body Lean+Twist, Option 2: Steering Wheel Hands)
  rotateMode: RotateGestureMode;
  rawLeanDeg: number;
  centeredLeanDeg: number;
  weightShiftDeg: number;
  torsoYawDeg: number;
  wheelAngleDeg: number;
  wheelEngaged: boolean;
  wheelBlockReason: string | null;
  deadzoneDeg: number;
  maxLeanDeg: number;
  aimLockActive: boolean;

  // 4. Two-Hand Slashes (Melee vs Darts) internals
  dtWinMs: number;
  vL: Vec2;
  vR: Vec2;
  dL: Vec2;
  dR: Vec2;
  bothMovingDown: boolean;
  slashCooldownMs: number;
  wristSepPrev: number;
  wristSepNow: number;
  xConvergence: number;
  parallelCosSim: number;
  wristGapRatio: number;

  // 5. Forward Torso Lean -> Dash internals
  dashEnabled: boolean;
  aspectDrop: number;
  swSurge: number;
  score2D: number;
  pitchDeltaDeg: number;
  score3D: number;
  leanVel: number;
  dashArmed: boolean;
  squatGuardActive: boolean;
  slashGuardActive: boolean;
}

export interface GestureDebugEvent {
  id: number;
  timestampMs: number;
  playerId: PlayerId;
  kind: 'TRIGGER' | 'NEAR_MISS' | 'CALIBRATE';
  gesture: 'MELEE' | 'DART' | 'DASH' | 'BRAKE' | 'CALIBRATE';
  summary: string;
}

export interface PlayerGestureSnapshot {
  playerId: PlayerId;
  tracked: boolean;
  fullBodyVisible: boolean;
  /** Normalized mirrored X bounds [minX, maxX] owned by this player */
  zoneBounds: [number, number];
  stepFrequency: number; // Hz (steps/sec)
  moveSpeed: number; // px/s = min(move_gain * step_frequency, move_speed_max)
  walkSpeedRatio: number; // [0..1] = moveSpeed / moveSpeedMax
  squatBrakeRatio: number; // [0..1.5]
  leanAngleDeg: number; // < 0 Left (CCW), > 0 Right (CW)
  angularVelocity: number; // rad/s
  forwardLeanScore: number; // [0..1.4], >= 1.0 triggers Dash
  lastAction: TriggeredGestureBadge | null;
  lastActionTimestamp: number;
  pose: MirroredPoseSample | null;
  wristTrailL: Vec2[];
  wristTrailR: Vec2[];
  debug: PlayerGestureDebugDetail;
}

export type GestureCameraStatus =
  | { state: 'off' }
  | { state: 'loading'; message: string }
  | { state: 'active'; fps: number; zoneSplit: ActiveZoneSplit; detectedCount: number }
  | { state: 'error'; message: string };
