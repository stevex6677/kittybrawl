import { PlayerControlFrame, PlayerId, Vec2 } from '../../types';
import {
  clamp,
  inverseLerp,
  jointAngle2DDeg,
  jointAngle3DDeg,
  Point3DFilter,
  radToDeg,
} from './filters';
import { evaluateWheelAngularVelocity } from './wheelCurve';
import {
  DEFAULT_GESTURE_CONFIG,
  GestureControlConfig,
  GestureDebugEvent,
  MirroredPoseSample,
  PlayerGestureDebugDetail,
  PlayerGestureSnapshot,
  POSE_LANDMARK,
  PosePoint,
  TriggeredGestureBadge,
} from './gestureTypes';

interface StandingBaseline {
  initialized: boolean;
  torsoHeight: number;
  shoulderWidth: number;
  torsoAspect: number;
  hipToAnkleY: number;
  legLength: number;
  neutralLeanRad: number;
  neutralWeightRad: number;
  neutralYawRad: number;
  neutralForwardPitchRad: number;
}

interface WristSample {
  tSec: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  vis: number;
}

interface SlashAttemptPeak {
  fired: boolean;
  peakDownVel: number;
  dLx: number;
  dLy: number;
  dRx: number;
  dRy: number;
  vLx: number;
  vLy: number;
  vRx: number;
  vRy: number;
  prevSep: number;
  xConvergence: number;
  cosSim: number;
  wristGapRatio: number;
  cooldownBlocked: boolean;
  invSens: number;
}

interface DashAttemptPeak {
  peakScore: number;
  score2D: number;
  pitchDeg: number;
  squatGuarded: boolean;
  slashGuarded: boolean;
}

const FILTERED_INDICES = [
  POSE_LANDMARK.NOSE,
  POSE_LANDMARK.LEFT_SHOULDER,
  POSE_LANDMARK.RIGHT_SHOULDER,
  POSE_LANDMARK.LEFT_ELBOW,
  POSE_LANDMARK.RIGHT_ELBOW,
  POSE_LANDMARK.LEFT_WRIST,
  POSE_LANDMARK.RIGHT_WRIST,
  POSE_LANDMARK.LEFT_HIP,
  POSE_LANDMARK.RIGHT_HIP,
  POSE_LANDMARK.LEFT_KNEE,
  POSE_LANDMARK.RIGHT_KNEE,
  POSE_LANDMARK.LEFT_ANKLE,
  POSE_LANDMARK.RIGHT_ANKLE,
] as const;

const PRESENCE_LOCK_FRAMES = 8; // ~260ms of continuous anatomically valid human pose before arming controls

function createEmptyDebugDetail(): PlayerGestureDebugDetail {
  return {
    presenceLocked: false,
    presenceFrames: 0,
    presenceRequiredFrames: PRESENCE_LOCK_FRAMES,
    legsVisible: false,
    lastRejectReason: null,
    baselineInitialized: false,
    adaptingBaseline: false,
    confidence: 0,
    torsoHeight: 0.22,
    baseTorsoHeight: 0.22,
    shoulderWidth: 0.15,
    baseShoulderWidth: 0.15,
    torsoAspect: 1.46,
    baseTorsoAspect: 1.46,
    hipToAnkleY: 0.34,
    baseHipToAnkleY: 0.34,
    plantedAnkleY: 0.88,
    neutralLeanDeg: 0,
    neutralForwardPitchDeg: 0,
    legDiff: 0,
    footLiftCm: 0,
    feetRaiseThresholdCm: DEFAULT_GESTURE_CONFIG.feetRaiseThresholdCm,
    smoothedLegSpeed: 0,
    stepFrequency: 0,
    moveGain: DEFAULT_GESTURE_CONFIG.moveGain,
    rawMoveSpeed: 0,
    moveSpeed: 0,
    moveSpeedMax: DEFAULT_GESTURE_CONFIG.moveSpeedMax,
    stepCount: 0,
    effKneeL: 175,
    effKneeR: 175,
    feetPlanted: true,
    kneesSymmetric: true,
    legCompression: 0,
    rawSquatDepth: 0,
    squatDropVel: 0,
    rawLeanDeg: 0,
    centeredLeanDeg: 0,
    rotateMode: DEFAULT_GESTURE_CONFIG.rotateMode,
    weightShiftDeg: 0,
    torsoYawDeg: 0,
    wheelAngleDeg: 0,
    wheelEngaged: false,
    wheelBlockReason: null,
    deadzoneDeg: DEFAULT_GESTURE_CONFIG.leanDeadzoneDeg,
    maxLeanDeg: DEFAULT_GESTURE_CONFIG.leanMaxDeg,
    aimLockActive: false,
    dtWinMs: 150,
    vL: { x: 0, y: 0 },
    vR: { x: 0, y: 0 },
    dL: { x: 0, y: 0 },
    dR: { x: 0, y: 0 },
    bothMovingDown: false,
    slashCooldownMs: 0,
    wristSepPrev: 0,
    wristSepNow: 0,
    xConvergence: 0,
    parallelCosSim: 0,
    wristGapRatio: 1,
    dashEnabled: true,
    aspectDrop: 0,
    swSurge: 0,
    score2D: 0,
    pitchDeltaDeg: 0,
    score3D: 0,
    leanVel: 0,
    dashArmed: true,
    squatGuardActive: false,
    slashGuardActive: false,
  };
}

/**
 * Stateful full-body gesture recognizer for a single player:
 * - Walk / Jog in place   -> Move (faster walk = faster move)
 * - Squat                 -> Brake (faster squat = faster brake)
 * - Lateral Torso Lean    -> Rotate CCW / CW (bigger lean angle = faster rotation)
 * - Parallel 2-Hand Slash -> Melee (both hands top-right -> bottom-left or top-left -> bottom-right)
 * - Inward X-Cross Slash  -> Throw Darts (L hand top-left -> bottom-right + R hand top-right -> bottom-left)
 * - Forward Torso Lean-In -> Dash
 */
export class PlayerGestureRecognizer {
  public readonly playerId: PlayerId;

  private filters2D = new Map<number, Point3DFilter>();
  private filters3D = new Map<number, Point3DFilter>();

  private baseline: StandingBaseline = {
    initialized: false,
    torsoHeight: 0.22,
    shoulderWidth: 0.15,
    torsoAspect: 1.46,
    hipToAnkleY: 0.34,
    legLength: 0.36,
    neutralLeanRad: 0,
    neutralWeightRad: 0,
    neutralYawRad: 0,
    neutralForwardPitchRad: 0,
  };

  private requestNeutralCalibrate = false;
  private lastSampleTimeSec: number | null = null;
  private lastTrackedMs = -Infinity;
  private lastLockedSeenMs = -Infinity;

  // Temporal human-presence confirmation & teleport rejection
  private presenceFrames = 0;
  private lockedFrameCount = 0;
  private presenceLocked = false;
  private prevTorsoCenter: Vec2 | null = null;

  // Walk state: move_speed = min(move_gain * step_frequency, move_speed_max)
  private prevSignedLiftCm: number | null = null;
  private walkLatchSide: 'L' | 'R' | null = null;
  private lastQualifiedStepSec = -Infinity;
  private stepTimestampsSec: number[] = [];
  private totalStepCount = 0;
  private smoothedLegSpeed = 0;
  private stepFrequency = 0;
  private moveSpeed = 0;
  private walkSpeedRatio = 0;

  // Squat state
  private prevSquatDepth = 0;
  private smoothedSquatVel = 0;
  private squatHoldFrames = 0;
  private squatBrakeRatio = 0;
  private brakeEventArmed = true;

  // Rotation state
  private leanAngleDeg = 0;
  private angularVelocity = 0;
  private slashAimLockTimer = 0;

  // Two-hand slash state
  private wristHistory: WristSample[] = [];
  private wristTrailL: Vec2[] = [];
  private wristTrailR: Vec2[] = [];
  private slashCooldownTimer = 0;
  private slashAttemptPeak: SlashAttemptPeak | null = null;

  // Forward lean (Dash) state
  private forwardLeanScore = 0;
  private forwardLeanHoldFrames = 0;
  private dashArmed = true;
  private dashAttemptPeak: DashAttemptPeak | null = null;

  // Queued discrete triggers (consumed on next game engine step)
  private pendingDash = false;
  private pendingMelee = false;
  private pendingDart = false;
  private pendingConfirm = false;

  // Telemetry & debug log state
  private latestPose: MirroredPoseSample | null = null;
  private fullBodyVisible = false;
  private lastAction: TriggeredGestureBadge | null = null;
  private lastActionTimestamp = 0;
  private debugDetail: PlayerGestureDebugDetail = createEmptyDebugDetail();
  private debugEvents: GestureDebugEvent[] = [];
  private nextEventId = 1;

  constructor(playerId: PlayerId) {
    this.playerId = playerId;
    for (const idx of FILTERED_INDICES) {
      const isWrist =
        idx === POSE_LANDMARK.LEFT_WRIST || idx === POSE_LANDMARK.RIGHT_WRIST;
      const isLeg =
        idx === POSE_LANDMARK.LEFT_KNEE ||
        idx === POSE_LANDMARK.RIGHT_KNEE ||
        idx === POSE_LANDMARK.LEFT_ANKLE ||
        idx === POSE_LANDMARK.RIGHT_ANKLE;

      this.filters2D.set(
        idx,
        new Point3DFilter(isWrist ? 2.5 : isLeg ? 2.0 : 1.6, isWrist ? 0.55 : 0.32)
      );
      this.filters3D.set(
        idx,
        new Point3DFilter(isWrist ? 2.2 : 1.5, isWrist ? 0.45 : 0.25)
      );
    }
  }

  public triggerNeutralCalibration(): void {
    this.requestNeutralCalibrate = true;
  }

  public drainDebugEvents(): GestureDebugEvent[] {
    if (this.debugEvents.length === 0) return [];
    const copy = this.debugEvents.slice();
    this.debugEvents.length = 0;
    return copy;
  }

  private pushDebugEvent(
    nowMs: number,
    kind: GestureDebugEvent['kind'],
    gesture: GestureDebugEvent['gesture'],
    summary: string
  ): void {
    this.debugEvents.push({
      id: this.nextEventId++,
      timestampMs: nowMs,
      playerId: this.playerId,
      kind,
      gesture,
      summary,
    });
    if (this.debugEvents.length > 40) {
      this.debugEvents.shift();
    }
  }

  public resetAll(): void {
    for (const f of this.filters2D.values()) f.reset();
    for (const f of this.filters3D.values()) f.reset();
    this.lastSampleTimeSec = null;
    this.lastTrackedMs = -Infinity;
    this.lastLockedSeenMs = -Infinity;
    this.presenceFrames = 0;
    this.lockedFrameCount = 0;
    this.presenceLocked = false;
    this.prevTorsoCenter = null;
    this.prevSignedLiftCm = null;
    this.walkLatchSide = null;
    this.lastQualifiedStepSec = -Infinity;
    this.stepTimestampsSec = [];
    this.totalStepCount = 0;
    this.smoothedLegSpeed = 0;
    this.stepFrequency = 0;
    this.moveSpeed = 0;
    this.walkSpeedRatio = 0;
    this.prevSquatDepth = 0;
    this.smoothedSquatVel = 0;
    this.squatHoldFrames = 0;
    this.squatBrakeRatio = 0;
    this.brakeEventArmed = true;
    this.leanAngleDeg = 0;
    this.angularVelocity = 0;
    this.slashAimLockTimer = 0;
    this.wristHistory = [];
    this.wristTrailL = [];
    this.wristTrailR = [];
    this.slashCooldownTimer = 0;
    this.slashAttemptPeak = null;
    this.forwardLeanScore = 0;
    this.forwardLeanHoldFrames = 0;
    this.dashArmed = true;
    this.dashAttemptPeak = null;
    this.pendingDash = false;
    this.pendingMelee = false;
    this.pendingDart = false;
    this.pendingConfirm = false;
    this.latestPose = null;
    this.fullBodyVisible = false;
    this.debugDetail = createEmptyDebugDetail();
  }

  /**
   * Processes a new camera pose sample (~30Hz) for this player.
   */
  public processPose(
    pose: MirroredPoseSample | null,
    config: GestureControlConfig,
    nowMs: number,
    lastRejectReason: string | null = null
  ): void {
    const tSec = nowMs / 1000;
    this.debugDetail.lastRejectReason = lastRejectReason;

    if (!pose) {
      // Decay warm-up streak immediately so flickering empty-room noise can never accumulate to lock-in
      if (!this.presenceLocked) {
        this.presenceFrames = Math.max(0, this.presenceFrames - 2);
        this.debugDetail.presenceFrames = this.presenceFrames;
      }

      if (nowMs - this.lastTrackedMs > 280) {
        this.presenceLocked = false;
        this.presenceFrames = 0;
        this.lockedFrameCount = 0;
        this.prevTorsoCenter = null;
        this.debugDetail.presenceLocked = false;
        this.debugDetail.presenceFrames = 0;
        this.debugDetail.legsVisible = false;

        this.stepFrequency *= 0.72;
        if (this.stepFrequency < 0.02) this.stepFrequency = 0;
        this.moveSpeed = Math.min(
          Math.max(0, config.moveGain) * this.stepFrequency,
          Math.max(1, config.moveSpeedMax)
        );
        this.walkSpeedRatio =
          config.moveSpeedMax > 0
            ? clamp(this.moveSpeed / config.moveSpeedMax, 0, 1)
            : 0;
        if (this.walkSpeedRatio < 0.01) {
          this.stepFrequency = 0;
          this.moveSpeed = 0;
          this.walkSpeedRatio = 0;
        }
        this.prevSquatDepth = 0;
        this.smoothedSquatVel = 0;
        this.squatHoldFrames = 0;
        this.squatBrakeRatio = 0;
        this.angularVelocity = 0;
        this.leanAngleDeg = 0;
        this.forwardLeanScore = 0;
        this.forwardLeanHoldFrames = 0;
        this.wristHistory = [];
        this.latestPose = null;
        this.fullBodyVisible = false;
        this.wristTrailL = [];
        this.wristTrailR = [];
      }
      return;
    }

    const rawDt =
      this.lastSampleTimeSec !== null ? tSec - this.lastSampleTimeSec : 1 / 30;
    const dt = clamp(rawDt, 1 / 120, 0.2);
    this.lastSampleTimeSec = tSec;
    this.lastTrackedMs = nowMs;

    // Spatial continuity / teleport check on raw torso center
    const rawLs = pose.landmarks[POSE_LANDMARK.LEFT_SHOULDER];
    const rawRs = pose.landmarks[POSE_LANDMARK.RIGHT_SHOULDER];
    const rawLh = pose.landmarks[POSE_LANDMARK.LEFT_HIP];
    const rawRh = pose.landmarks[POSE_LANDMARK.RIGHT_HIP];
    const rawTorsoCenter: Vec2 = {
      x: (rawLs.x + rawRs.x + rawLh.x + rawRh.x) * 0.25,
      y: (rawLs.y + rawRs.y + rawLh.y + rawRh.y) * 0.25,
    };

    if (this.prevTorsoCenter !== null) {
      const torsoJump = Math.hypot(
        rawTorsoCenter.x - this.prevTorsoCenter.x,
        rawTorsoCenter.y - this.prevTorsoCenter.y
      );
      // Reject implausible single-frame skeleton teleports across the room
      if (torsoJump > Math.max(0.18, 3.8 * dt)) {
        for (const f of this.filters2D.values()) f.reset();
        for (const f of this.filters3D.values()) f.reset();
        this.presenceLocked = false;
        this.presenceFrames = 1;
        this.lockedFrameCount = 0;
        this.prevTorsoCenter = rawTorsoCenter;
        this.wristHistory = [];
        this.stepTimestampsSec = [];
        this.prevSignedLiftCm = null;
        this.prevSquatDepth = 0;
        this.squatHoldFrames = 0;
        this.squatBrakeRatio = 0;
        this.angularVelocity = 0;
        this.forwardLeanScore = 0;
        this.forwardLeanHoldFrames = 0;
        this.latestPose = null;
        this.debugDetail.presenceLocked = false;
        this.debugDetail.presenceFrames = 1;
        this.debugDetail.lastRejectReason = `TeleportJump (${(torsoJump * 100).toFixed(0)}%)`;
        return;
      }
    }
    this.prevTorsoCenter = rawTorsoCenter;

    this.slashCooldownTimer = Math.max(0, this.slashCooldownTimer - dt);
    this.slashAimLockTimer = Math.max(0, this.slashAimLockTimer - dt);

    // 1. Filter 2D & 3D keypoints (runs during warm-up too so landmarks are settled on lock-in)
    const lm2d = new Map<number, PosePoint>();
    const lm3d = new Map<number, PosePoint>();
    for (const idx of FILTERED_INDICES) {
      const p2 = pose.landmarks[idx];
      const p3 = pose.worldLandmarks[idx];
      lm2d.set(idx, this.filters2D.get(idx)!.filter(p2, tSec));
      lm3d.set(idx, this.filters3D.get(idx)!.filter(p3, tSec));
    }

    // Temporal presence lock-in gate (~260ms) prevents transient ghost detections from arming controls
    if (!this.presenceLocked) {
      this.presenceFrames += 1;
      this.debugDetail.presenceFrames = this.presenceFrames;
      this.debugDetail.confidence = pose.confidence;

      if (this.presenceFrames < PRESENCE_LOCK_FRAMES) {
        this.debugDetail.presenceLocked = false;
        return;
      }

      // Just achieved stable human lock-in! Re-initialize baseline if first lock or after >2.5s absence
      this.presenceLocked = true;
      this.lockedFrameCount = 0;
      if (nowMs - this.lastLockedSeenMs > 2500) {
        this.baseline.initialized = false;
      }
      this.wristHistory = [];
      this.prevSignedLiftCm = null;
      this.prevSquatDepth = 0;
      this.smoothedSquatVel = 0;
      this.squatHoldFrames = 0;
      this.forwardLeanHoldFrames = 0;
    }

    this.lockedFrameCount += 1;
    this.lastLockedSeenMs = nowMs;
    this.latestPose = pose;
    this.debugDetail.presenceLocked = true;
    this.debugDetail.presenceFrames = PRESENCE_LOCK_FRAMES;

    const ls = lm2d.get(POSE_LANDMARK.LEFT_SHOULDER)!;
    const rs = lm2d.get(POSE_LANDMARK.RIGHT_SHOULDER)!;
    const nose = lm2d.get(POSE_LANDMARK.NOSE)!;
    const lh = lm2d.get(POSE_LANDMARK.LEFT_HIP)!;
    const rh = lm2d.get(POSE_LANDMARK.RIGHT_HIP)!;
    const lk = lm2d.get(POSE_LANDMARK.LEFT_KNEE)!;
    const rk = lm2d.get(POSE_LANDMARK.RIGHT_KNEE)!;
    const la = lm2d.get(POSE_LANDMARK.LEFT_ANKLE)!;
    const ra = lm2d.get(POSE_LANDMARK.RIGHT_ANKLE)!;
    const lw = lm2d.get(POSE_LANDMARK.LEFT_WRIST)!;
    const rw = lm2d.get(POSE_LANDMARK.RIGHT_WRIST)!;

    const wls = lm3d.get(POSE_LANDMARK.LEFT_SHOULDER)!;
    const wrs = lm3d.get(POSE_LANDMARK.RIGHT_SHOULDER)!;
    const wlh = lm3d.get(POSE_LANDMARK.LEFT_HIP)!;
    const wrh = lm3d.get(POSE_LANDMARK.RIGHT_HIP)!;
    const wlk = lm3d.get(POSE_LANDMARK.LEFT_KNEE)!;
    const wrk = lm3d.get(POSE_LANDMARK.RIGHT_KNEE)!;
    const wla = lm3d.get(POSE_LANDMARK.LEFT_ANKLE)!;
    const wra = lm3d.get(POSE_LANDMARK.RIGHT_ANKLE)!;

    const shoulderMid = { x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 };
    const hipMid = { x: (lh.x + rh.x) * 0.5, y: (lh.y + rh.y) * 0.5 };
    const wShoulderMid = {
      x: (wls.x + wrs.x) * 0.5,
      y: (wls.y + wrs.y) * 0.5,
      z: (wls.z + wrs.z) * 0.5,
    };
    const wHipMid = {
      x: (wlh.x + wrh.x) * 0.5,
      y: (wlh.y + wrh.y) * 0.5,
      z: (wlh.z + wrh.z) * 0.5,
    };

    const hipVis = Math.min(lh.visibility, rh.visibility);
    const kneeVis = Math.min(lk.visibility, rk.visibility);
    const ankleVis = Math.min(la.visibility, ra.visibility);
    this.fullBodyVisible =
      hipVis >= 0.55 &&
      kneeVis >= 0.5 &&
      ankleVis >= 0.45 &&
      Math.max(la.y, ra.y) < 0.985;

    const currShoulderWidth = Math.max(
      0.05,
      Math.hypot(ls.x - rs.x, ls.y - rs.y)
    );
    // Use Euclidean 2D spine length so leaning sideways Left/Right to steer NEVER foreshortens torso height!
    const currTorsoHeight = Math.max(
      0.06,
      Math.hypot(hipMid.x - shoulderMid.x, hipMid.y - shoulderMid.y)
    );
    const currTorsoAspect = currTorsoHeight / currShoulderWidth;
    const plantedAnkleY = Math.max(la.y, ra.y);
    const currHipToPlantedAnkleY = Math.max(0.08, plantedAnkleY - hipMid.y);

    const legSegL =
      Math.hypot(lh.x - lk.x, lh.y - lk.y) +
      Math.hypot(lk.x - la.x, lk.y - la.y);
    const legSegR =
      Math.hypot(rh.x - rk.x, rh.y - rk.y) +
      Math.hypot(rk.x - ra.x, rk.y - ra.y);
    const currLegLength = clamp((legSegL + legSegR) * 0.5, 0.14, 0.65);

    // Blend nose + shoulderMid for upper-body lateral tilt (captures head-led natural leans with ~35% higher sensitivity)
    const upperAnchorX =
      nose.visibility > 0.4
        ? 0.62 * shoulderMid.x + 0.38 * nose.x
        : shoulderMid.x;
    const upperAnchorY =
      nose.visibility > 0.4
        ? 0.62 * shoulderMid.y + 0.38 * nose.y
        : shoulderMid.y;
    const rawSpineLeanRad = Math.atan2(
      upperAnchorX - hipMid.x,
      Math.max(0.06, hipMid.y - upperAnchorY)
    );
    const ankleMidX = (la.x + ra.x) * 0.5;
    const ankleMidY = (la.y + ra.y) * 0.5;
    const rawWeightShiftRad =
      ankleVis > 0.32
        ? Math.atan2(
            shoulderMid.x - ankleMidX,
            Math.max(0.18, ankleMidY - shoulderMid.y)
          )
        : rawSpineLeanRad;
    // 3D chest/shoulder yaw: turning body left brings right shoulder closer (wrs.z < wls.z -> negative rad -> CCW)
    const rawTorsoYawRad = Math.atan2(
      wrs.z - wls.z,
      Math.max(0.14, wrs.x - wls.x)
    );
    const wTorsoY = Math.max(0.16, wHipMid.y - wShoulderMid.y);
    const rawForwardPitchRad = Math.atan2(
      -(wShoulderMid.z - wHipMid.z),
      wTorsoY
    );

    const knee3DL = jointAngle3DDeg(wlh, wlk, wla);
    const knee3DR = jointAngle3DDeg(wrh, wrk, wra);
    const knee2DL = jointAngle2DDeg(lh, lk, la);
    const knee2DR = jointAngle2DDeg(rh, rk, ra);
    const effKneeL = Math.min(knee3DL, knee2DL + 6);
    const effKneeR = Math.min(knee3DR, knee2DR + 6);
    const avgKneeDeg = (effKneeL + effKneeR) * 0.5;

    this.debugDetail.confidence = pose.confidence;
    this.debugDetail.torsoHeight = currTorsoHeight;
    this.debugDetail.shoulderWidth = currShoulderWidth;
    this.debugDetail.torsoAspect = currTorsoAspect;
    this.debugDetail.hipToAnkleY = currHipToPlantedAnkleY;
    this.debugDetail.plantedAnkleY = plantedAnkleY;

    // 2. Initialize or gently adapt standing baseline
    const adapting = this.updateStandingBaseline(
      dt,
      nowMs,
      currTorsoHeight,
      currShoulderWidth,
      currTorsoAspect,
      currHipToPlantedAnkleY,
      currLegLength,
      rawSpineLeanRad,
      rawWeightShiftRad,
      rawTorsoYawRad,
      rawForwardPitchRad,
      avgKneeDeg,
      lw,
      rw,
      shoulderMid.y
    );

    this.debugDetail.baselineInitialized = this.baseline.initialized;
    this.debugDetail.adaptingBaseline = adapting;
    this.debugDetail.baseTorsoHeight = this.baseline.torsoHeight;
    this.debugDetail.baseShoulderWidth = this.baseline.shoulderWidth;
    this.debugDetail.baseTorsoAspect = this.baseline.torsoAspect;
    this.debugDetail.baseHipToAnkleY = this.baseline.hipToAnkleY;
    this.debugDetail.neutralLeanDeg = radToDeg(this.baseline.neutralLeanRad);
    this.debugDetail.neutralForwardPitchDeg = radToDeg(
      this.baseline.neutralForwardPitchRad
    );

    // 3. WALK -> MOVE (feet must raise >= feet_raise_threshold cm; move_speed = min(move_gain * step_frequency, move_speed_max))
    this.updateWalkMove(
      dt,
      tSec,
      lk,
      rk,
      la,
      ra,
      wla,
      wra,
      hipVis,
      kneeVis,
      ankleVis,
      config
    );

    // 4. SQUAT -> BRAKE
    const rawSquatDepth = this.updateSquatBrake(
      dt,
      nowMs,
      currHipToPlantedAnkleY,
      la,
      ra,
      hipVis,
      kneeVis,
      ankleVis,
      effKneeL,
      effKneeR,
      config
    );

    // 5. TWO-HAND SLASHES -> MELEE vs THROW DARTS
    const activeDownwardTwoHandSwing = this.updateTwoHandWeapons(
      tSec,
      nowMs,
      lw,
      rw,
      config
    );

    // 6. ROTATE CCW / CW (Option 1: Body Lean+Weight+Twist, Option 2: Steering Wheel Hands)
    this.updateRotation(
      rawSpineLeanRad,
      rawWeightShiftRad,
      rawTorsoYawRad,
      lw,
      rw,
      shoulderMid.y,
      hipMid.y,
      config
    );

    // 7. FORWARD TORSO LEAN-IN -> DASH
    this.updateForwardLeanDash(
      nowMs,
      currShoulderWidth,
      currTorsoAspect,
      rawForwardPitchRad,
      rawSpineLeanRad,
      rawSquatDepth,
      activeDownwardTwoHandSwing,
      config
    );
  }

  private updateStandingBaseline(
    dt: number,
    nowMs: number,
    currTorsoHeight: number,
    currShoulderWidth: number,
    currTorsoAspect: number,
    currHipToPlantedAnkleY: number,
    currLegLength: number,
    rawSpineLeanRad: number,
    rawWeightShiftRad: number,
    rawTorsoYawRad: number,
    rawForwardPitchRad: number,
    avgKneeDeg: number,
    lw: PosePoint,
    rw: PosePoint,
    shoulderMidY: number
  ): boolean {
    if (!this.baseline.initialized || this.requestNeutralCalibrate) {
      const wasExplicit = this.requestNeutralCalibrate;
      this.baseline = {
        initialized: true,
        torsoHeight: clamp(currTorsoHeight, 0.1, 0.42),
        shoulderWidth: clamp(currShoulderWidth, 0.06, 0.36),
        torsoAspect: clamp(currTorsoAspect, 0.85, 2.3),
        hipToAnkleY: clamp(currHipToPlantedAnkleY, 0.16, 0.56),
        legLength: currLegLength,
        neutralLeanRad: wasExplicit ? clamp(rawSpineLeanRad, -0.22, 0.22) : 0,
        neutralWeightRad: wasExplicit
          ? clamp(rawWeightShiftRad, -0.22, 0.22)
          : 0,
        neutralYawRad: wasExplicit ? clamp(rawTorsoYawRad, -0.35, 0.35) : 0,
        neutralForwardPitchRad: clamp(rawForwardPitchRad, -0.25, 0.35),
      };
      this.requestNeutralCalibrate = false;
      this.dashArmed = true;
      if (wasExplicit) {
        this.pushDebugEvent(
          nowMs,
          'CALIBRATE',
          'CALIBRATE',
          `Calibrated upright · torso=${this.baseline.torsoHeight.toFixed(2)} sw=${this.baseline.shoulderWidth.toFixed(2)} lean0=${radToDeg(this.baseline.neutralLeanRad).toFixed(1)}°`
        );
      }
      return true;
    }

    const handsBelowShoulders = lw.y > shoulderMidY && rw.y > shoulderMidY;
    const isUprightAndCalm =
      avgKneeDeg > 160 &&
      Math.abs(rawSpineLeanRad - this.baseline.neutralLeanRad) < 0.14 &&
      Math.abs(rawForwardPitchRad - this.baseline.neutralForwardPitchRad) <
        0.08 &&
      handsBelowShoulders &&
      this.smoothedLegSpeed < 0.12;

    if (isUprightAndCalm) {
      const alpha = 1 - Math.exp(-0.75 * dt);
      this.baseline.torsoHeight +=
        (clamp(currTorsoHeight, 0.1, 0.42) - this.baseline.torsoHeight) * alpha;
      this.baseline.shoulderWidth +=
        (clamp(currShoulderWidth, 0.06, 0.36) - this.baseline.shoulderWidth) *
        alpha;
      this.baseline.torsoAspect =
        this.baseline.torsoHeight / Math.max(0.05, this.baseline.shoulderWidth);
      if (this.fullBodyVisible) {
        this.baseline.hipToAnkleY +=
          (clamp(currHipToPlantedAnkleY, 0.16, 0.56) -
            this.baseline.hipToAnkleY) *
          alpha;
        this.baseline.legLength +=
          (currLegLength - this.baseline.legLength) * alpha;
      }
      this.baseline.neutralForwardPitchRad +=
        (clamp(rawForwardPitchRad, -0.25, 0.35) -
          this.baseline.neutralForwardPitchRad) *
        (alpha * 0.5);
    }

    return isUprightAndCalm;
  }

  private updateWalkMove(
    dt: number,
    tSec: number,
    lk: PosePoint,
    rk: PosePoint,
    la: PosePoint,
    ra: PosePoint,
    wla: PosePoint,
    wra: PosePoint,
    hipVis: number,
    kneeVis: number,
    ankleVis: number,
    config: GestureControlConfig
  ): void {
    // Require visible hips & knees before estimating any leg lift (prevents cropped/hallucinated leg noise)
    const hipToAnkleBase = Math.max(0.16, this.baseline.hipToAnkleY);
    const anklesReliable = ankleVis >= 0.45 && Math.max(la.y, ra.y) < 0.99;
    const kneesReliable = hipVis >= 0.52 && kneeVis >= 0.58;

    let signedLiftCm = 0;
    if (hipVis >= 0.52 && anklesReliable) {
      // Positive when Left foot is raised higher than Right foot (ra.y > la.y since +y is down)
      const signed2DCm = ((ra.y - la.y) / hipToAnkleBase) * 85;
      const signed3DCm = (wra.y - wla.y) * 100;
      signedLiftCm = 0.76 * signed2DCm + 0.24 * signed3DCm;
    } else if (kneesReliable) {
      signedLiftCm = ((rk.y - lk.y) / hipToAnkleBase) * 85 * 1.25;
    } else {
      this.walkLatchSide = null;
      this.prevSignedLiftCm = null;
    }
    const absLiftCm = Math.abs(signedLiftCm);

    const instLiftVelCm =
      this.prevSignedLiftCm !== null
        ? clamp(Math.abs(signedLiftCm - this.prevSignedLiftCm) / dt, 0, 450)
        : 0;
    this.prevSignedLiftCm = signedLiftCm;

    // Normalized leg velocity (in leg-lengths/sec, ~85cm = 1.0) for telemetry
    const instNormVel = instLiftVelCm / 85;
    const velAlpha = 1 - Math.exp(-dt / 0.12);
    this.smoothedLegSpeed += (instNormVel - this.smoothedLegSpeed) * velAlpha;

    // 1. feet_raise_threshold: minimum foot raise in cm to qualify a step (reduces sway/noise)
    const feetRaiseThreshold = clamp(config.feetRaiseThresholdCm, 2, 45);
    const resetLiftCm = feetRaiseThreshold * 0.45;
    const minStepIntervalSec = 0.12; // ~8.3 Hz physical upper bound prevents single-frame double-count
    const maxStepGapSec = 1.6; // >1.6s idle gap starts a fresh walk streak

    const recordQualifiedStep = (side: 'L' | 'R'): void => {
      if (tSec - this.lastQualifiedStepSec < minStepIntervalSec) return;
      if (tSec - this.lastQualifiedStepSec > maxStepGapSec) {
        this.stepTimestampsSec = [];
      }
      this.walkLatchSide = side;
      this.stepTimestampsSec.push(tSec);
      if (this.stepTimestampsSec.length > 4) {
        this.stepTimestampsSec.shift();
      }
      this.totalStepCount += 1;
      this.lastQualifiedStepSec = tSec;
    };

    if (signedLiftCm >= feetRaiseThreshold) {
      if (this.walkLatchSide !== 'L') {
        recordQualifiedStep('L');
      }
    } else if (signedLiftCm <= -feetRaiseThreshold) {
      if (this.walkLatchSide !== 'R') {
        recordQualifiedStep('R');
      }
    } else if (absLiftCm < resetLiftCm) {
      this.walkLatchSide = null;
    }

    // 2. step_frequency (Hz = steps/sec): live stepping cadence with smooth decay when stopping
    const sinceStep = tSec - this.lastQualifiedStepSec;
    let rawStepFreqHz = 0;

    if (this.stepTimestampsSec.length > 0 && sinceStep <= maxStepGapSec) {
      if (this.stepTimestampsSec.length === 1) {
        // First step starter before 2nd step establishes interval (~1.0 Hz starter pulse)
        const starterGraceSec = 0.55;
        const starterFadeSec = 0.2;
        if (sinceStep <= starterGraceSec) {
          rawStepFreqHz = 1.0;
        } else if (sinceStep < starterGraceSec + starterFadeSec) {
          rawStepFreqHz =
            1.0 * (1 - (sinceStep - starterGraceSec) / starterFadeSec);
        }
      } else {
        // Measure over the most recent 1–2 intervals (up to 3 steps) for L/R symmetry & fast response
        const recent = this.stepTimestampsSec.slice(-3);
        const intervals = recent.length - 1;
        const rawSpan = Math.max(
          minStepIntervalSec * intervals,
          recent[recent.length - 1] - recent[0]
        );
        const avgInterval = rawSpan / intervals;

        // If next beat is overdue, stretch effective span continuously so frequency glides down smoothly
        const overdue = Math.max(0, sinceStep - avgInterval * 1.08);
        const effectiveSpan = rawSpan + overdue * intervals;
        const instFreq = intervals / effectiveSpan;

        const graceWindowSec = clamp(avgInterval * 1.35, 0.42, 1.35);
        const fadeSec = 0.18;
        if (sinceStep <= graceWindowSec) {
          rawStepFreqHz = instFreq;
        } else if (sinceStep < graceWindowSec + fadeSec) {
          rawStepFreqHz =
            instFreq * (1 - (sinceStep - graceWindowSec) / fadeSec);
        }
      }
    }

    const smoothTau = rawStepFreqHz > this.stepFrequency ? 0.045 : 0.11;
    const freqAlpha = 1 - Math.exp(-dt / smoothTau);
    this.stepFrequency += (rawStepFreqHz - this.stepFrequency) * freqAlpha;
    if (this.stepFrequency < 0.02) {
      this.stepFrequency = 0;
    }

    // 3. Linear gain + cap: move_speed = min(move_gain * step_frequency, move_speed_max)
    const moveGain = Math.max(0, config.moveGain);
    const moveSpeedMax = Math.max(1, config.moveSpeedMax);
    const rawMoveSpeed = moveGain * this.stepFrequency;
    this.moveSpeed = Math.min(rawMoveSpeed, moveSpeedMax);
    this.walkSpeedRatio = clamp(this.moveSpeed / moveSpeedMax, 0, 1);

    this.debugDetail.legDiff = clamp(signedLiftCm / 85, -0.5, 0.5);
    this.debugDetail.footLiftCm = absLiftCm;
    this.debugDetail.feetRaiseThresholdCm = feetRaiseThreshold;
    this.debugDetail.smoothedLegSpeed = this.smoothedLegSpeed;
    this.debugDetail.stepFrequency = this.stepFrequency;
    this.debugDetail.moveGain = moveGain;
    this.debugDetail.rawMoveSpeed = rawMoveSpeed;
    this.debugDetail.moveSpeed = this.moveSpeed;
    this.debugDetail.moveSpeedMax = moveSpeedMax;
    this.debugDetail.stepCount = this.totalStepCount;
  }

  private updateSquatBrake(
    dt: number,
    nowMs: number,
    currHipToPlantedAnkleY: number,
    la: PosePoint,
    ra: PosePoint,
    hipVis: number,
    kneeVis: number,
    ankleVis: number,
    effKneeL: number,
    effKneeR: number,
    config: GestureControlConfig
  ): number {
    const sens = clamp(config.squatSensitivity, 0.5, 2.0);
    const legScale = Math.max(0.14, this.baseline.legLength);

    // Require hips, knees, and unclipped ankles to all be clearly visible before Squat -> Brake can engage.
    // Fixes false-positive Brake when legs are out of frame or MediaPipe folds invisible knee keypoints.
    const legsVisible =
      hipVis >= 0.55 &&
      kneeVis >= 0.5 &&
      ankleVis >= 0.45 &&
      Math.max(la.y, ra.y) < 0.985;
    this.debugDetail.legsVisible = legsVisible;

    const ankleHeightDiff = Math.abs(la.y - ra.y) / legScale;
    const feetPlanted = legsVisible && ankleHeightDiff < 0.11;
    const kneesSymmetric = legsVisible && Math.abs(effKneeL - effKneeR) < 32;

    const legCompression = legsVisible
      ? clamp(1 - currHipToPlantedAnkleY / this.baseline.hipToAnkleY, 0, 0.6)
      : 0;

    let rawSquatDepth = 0;
    if (feetPlanted && kneesSymmetric) {
      const compressionDepth = inverseLerp(
        0.095 / sens,
        0.29 / sens,
        legCompression
      );
      const avgKnee = (effKneeL + effKneeR) * 0.5;
      const kneeBendDepth = inverseLerp(150, 105, avgKnee) * sens;
      // Require actual vertical hip drop (legCompression) to corroborate monocular knee bend
      const kneeCorroboration = clamp((legCompression - 0.03) / 0.045, 0, 1);
      rawSquatDepth = clamp(
        Math.max(compressionDepth, kneeBendDepth * 0.9 * kneeCorroboration),
        0,
        1
      );
    }

    const instDropVel = legsVisible
      ? Math.max(0, (rawSquatDepth - this.prevSquatDepth) / dt)
      : 0;
    this.prevSquatDepth = rawSquatDepth;

    const velAlpha = 1 - Math.exp(-dt / 0.07);
    this.smoothedSquatVel = legsVisible
      ? this.smoothedSquatVel + (instDropVel - this.smoothedSquatVel) * velAlpha
      : 0;

    if (rawSquatDepth > 0.06) {
      this.squatHoldFrames += 1;
    } else {
      this.squatHoldFrames = 0;
    }

    // Require >= 2 consecutive squat frames (~66ms) to eliminate single-frame landmark glitches
    if (this.squatHoldFrames >= 2) {
      this.squatBrakeRatio = clamp(
        0.34 * rawSquatDepth + 0.95 * (this.smoothedSquatVel / 2.3),
        0,
        1.5
      );
      if (this.squatBrakeRatio > 0.45) {
        this.recordAction('BRAKE', nowMs);
        if (this.brakeEventArmed) {
          this.brakeEventArmed = false;
          const avgKnee = Math.round((effKneeL + effKneeR) * 0.5);
          this.pushDebugEvent(
            nowMs,
            'TRIGGER',
            'BRAKE',
            `BRAKE · intensity=${this.squatBrakeRatio.toFixed(2)} · depth=${Math.round(rawSquatDepth * 100)}% · dropVel=${this.smoothedSquatVel.toFixed(1)}/s · knees=${avgKnee}°`
          );
        }
      }
    } else {
      this.squatBrakeRatio = 0;
      if (rawSquatDepth <= 0.03) {
        this.brakeEventArmed = true;
      }
    }

    this.debugDetail.effKneeL = effKneeL;
    this.debugDetail.effKneeR = effKneeR;
    this.debugDetail.feetPlanted = feetPlanted;
    this.debugDetail.kneesSymmetric = kneesSymmetric;
    this.debugDetail.legCompression = legCompression;
    this.debugDetail.rawSquatDepth = rawSquatDepth;
    this.debugDetail.squatDropVel = this.smoothedSquatVel;

    return rawSquatDepth;
  }

  private updateTwoHandWeapons(
    tSec: number,
    nowMs: number,
    lw: PosePoint,
    rw: PosePoint,
    config: GestureControlConfig
  ): boolean {
    const minWristVisNow = Math.min(lw.visibility, rw.visibility);
    const reqWristVis = Math.max(0.48, config.minPoseConfidence - 0.12);
    this.wristHistory.push({
      tSec,
      lx: lw.x,
      ly: lw.y,
      rx: rw.x,
      ry: rw.y,
      vis: minWristVisNow,
    });
    while (
      this.wristHistory.length > 0 &&
      tSec - this.wristHistory[0].tSec > 0.42
    ) {
      this.wristHistory.shift();
    }

    if (minWristVisNow >= reqWristVis) {
      this.wristTrailL.push({ x: lw.x, y: lw.y });
      this.wristTrailR.push({ x: rw.x, y: rw.y });
      if (this.wristTrailL.length > 9) this.wristTrailL.shift();
      if (this.wristTrailR.length > 9) this.wristTrailR.shift();
    } else {
      this.wristTrailL = [];
      this.wristTrailR = [];
    }

    this.debugDetail.slashCooldownMs = Math.round(this.slashCooldownTimer * 1000);

    if (minWristVisNow < reqWristVis) {
      this.debugDetail.bothMovingDown = false;
      this.debugDetail.vL = { x: 0, y: 0 };
      this.debugDetail.vR = { x: 0, y: 0 };
      return false;
    }

    const targetPast = tSec - 0.15;
    let ref: WristSample | null = null;
    for (const s of this.wristHistory) {
      if (s.tSec <= targetPast) {
        ref = s;
      } else {
        break;
      }
    }
    if (!ref && this.wristHistory.length > 0) {
      ref = this.wristHistory[0];
    }
    if (!ref || ref.vis < reqWristVis) {
      this.debugDetail.bothMovingDown = false;
      this.debugDetail.vL = { x: 0, y: 0 };
      this.debugDetail.vR = { x: 0, y: 0 };
      return false;
    }

    const dtWin = tSec - ref.tSec;
    if (dtWin < 0.07 || dtWin > 0.28) return false;

    const scale = Math.max(0.09, this.baseline.torsoHeight);
    const dLx = (lw.x - ref.lx) / scale;
    const dLy = (lw.y - ref.ly) / scale;
    const dRx = (rw.x - ref.rx) / scale;
    const dRy = (rw.y - ref.ry) / scale;

    // Reject impossible single-window wrist teleports from re-acquired occlusion
    if (Math.hypot(dLx, dLy) > 3.2 || Math.hypot(dRx, dRy) > 3.2) {
      this.debugDetail.bothMovingDown = false;
      this.debugDetail.vL = { x: 0, y: 0 };
      this.debugDetail.vR = { x: 0, y: 0 };
      return false;
    }

    const vLx = dLx / dtWin;
    const vLy = dLy / dtWin;
    const vRx = dRx / dtWin;
    const vRy = dRy / dtWin;

    const prevSep = (ref.rx - ref.lx) / scale;
    const nowSep = (rw.x - lw.x) / scale;
    const convergence = prevSep - nowSep;
    const magL = Math.hypot(vLx, vLy);
    const magR = Math.hypot(vRx, vRy);
    const cosSim = (vLx * vRx + vLy * vRy) / Math.max(1e-4, magL * magR);
    const wristGap = Math.hypot(lw.x - rw.x, lw.y - rw.y);
    const wristGapRatio =
      wristGap / Math.max(0.05, this.baseline.shoulderWidth);

    const invSens = 1 / clamp(config.slashSensitivity, 0.5, 2.0);
    const bothMovingDown =
      dLy > 0.25 * invSens &&
      dRy > 0.25 * invSens &&
      vLy > 1.5 * invSens &&
      vRy > 1.5 * invSens;

    this.debugDetail.dtWinMs = Math.round(dtWin * 1000);
    this.debugDetail.dL = { x: dLx, y: dLy };
    this.debugDetail.dR = { x: dRx, y: dRy };
    this.debugDetail.vL = { x: vLx, y: vLy };
    this.debugDetail.vR = { x: vRx, y: vRy };
    this.debugDetail.bothMovingDown = bothMovingDown;
    this.debugDetail.wristSepPrev = prevSep;
    this.debugDetail.wristSepNow = nowSep;
    this.debugDetail.xConvergence = convergence;
    this.debugDetail.parallelCosSim = cosSim;
    this.debugDetail.wristGapRatio = wristGapRatio;

    // Track downward 2-hand swing attempts for near-miss diagnostics
    const minDownVel = Math.min(vLy, vRy);
    if (minDownVel > 1.15 * invSens) {
      if (
        !this.slashAttemptPeak ||
        minDownVel > this.slashAttemptPeak.peakDownVel
      ) {
        this.slashAttemptPeak = {
          fired: this.slashAttemptPeak?.fired ?? false,
          peakDownVel: minDownVel,
          dLx,
          dLy,
          dRx,
          dRy,
          vLx,
          vLy,
          vRx,
          vRy,
          prevSep,
          xConvergence: convergence,
          cosSim,
          wristGapRatio,
          cooldownBlocked: this.slashCooldownTimer > 0,
          invSens,
        };
      }
    } else if (this.slashAttemptPeak && minDownVel < 0.85) {
      if (!this.slashAttemptPeak.fired) {
        this.emitSlashNearMiss(nowMs, this.slashAttemptPeak);
      }
      this.slashAttemptPeak = null;
    }

    if (!bothMovingDown || this.slashCooldownTimer > 0) {
      return bothMovingDown;
    }

    // 1. Check THROW DARTS: Inward X-Cross Slash
    const isInwardXSlash =
      dLx > 0.21 * invSens &&
      vLx > 1.2 * invSens &&
      dRx < -0.21 * invSens &&
      vRx < -1.2 * invSens &&
      prevSep > 0.32 &&
      convergence > 0.42 * invSens;

    if (isInwardXSlash) {
      this.pendingDart = true;
      this.pendingConfirm = true;
      this.slashCooldownTimer = 0.32;
      this.slashAimLockTimer = 0.18;
      if (this.slashAttemptPeak) this.slashAttemptPeak.fired = true;
      this.recordAction('DART', nowMs);
      this.pushDebugEvent(
        nowMs,
        'TRIGGER',
        'DART',
        `DART (X-Slash) · vL=(+${vLx.toFixed(1)},+${vLy.toFixed(1)}) vR=(${vRx.toFixed(1)},+${vRy.toFixed(1)}) · X-conv=${convergence.toFixed(2)}`
      );
      return true;
    }

    // 2. Check MELEE: Parallel Diagonal Two-Hand Slash
    const slashRightToLeft =
      dLx < -0.21 * invSens &&
      dRx < -0.21 * invSens &&
      vLx < -1.2 * invSens &&
      vRx < -1.2 * invSens;
    const slashLeftToRight =
      dLx > 0.21 * invSens &&
      dRx > 0.21 * invSens &&
      vLx > 1.2 * invSens &&
      vRx > 1.2 * invSens;

    if (slashRightToLeft || slashLeftToRight) {
      const handsGrouped = wristGapRatio < 1.7;
      if (cosSim > 0.68 && handsGrouped) {
        this.pendingMelee = true;
        this.pendingConfirm = true;
        this.slashCooldownTimer = 0.32;
        this.slashAimLockTimer = 0.18;
        if (this.slashAttemptPeak) this.slashAttemptPeak.fired = true;
        this.recordAction('MELEE', nowMs);
        const dirTag = slashRightToLeft ? 'TR→BL' : 'TL→BR';
        this.pushDebugEvent(
          nowMs,
          'TRIGGER',
          'MELEE',
          `MELEE (${dirTag}) · v=(${((vLx + vRx) * 0.5).toFixed(1)},+${((vLy + vRy) * 0.5).toFixed(1)}) · cos=${cosSim.toFixed(2)} · gap=${wristGapRatio.toFixed(2)}x`
        );
        return true;
      }
    }

    return bothMovingDown;
  }

  private emitSlashNearMiss(nowMs: number, p: SlashAttemptPeak): void {
    const reqVy = (1.5 * p.invSens).toFixed(2);
    const reqVx = (1.2 * p.invSens).toFixed(2);
    const reqConv = (0.42 * p.invSens).toFixed(2);

    if (p.cooldownBlocked) {
      this.pushDebugEvent(
        nowMs,
        'NEAR_MISS',
        'MELEE',
        `NEAR-MISS SLASH · swing occurred during 320ms slash refractory cooldown`
      );
      return;
    }

    // Inward X attempt (L moving right, R moving left)
    if (p.vLx > 0.45 && p.vRx < -0.45) {
      let reason = `vY=${p.peakDownVel.toFixed(2)} (need >=${reqVy})`;
      if (p.prevSep <= 0.32) {
        reason = `hands started too close (${p.prevSep.toFixed(2)} <= 0.32)`;
      } else if (p.xConvergence <= 0.42 * p.invSens) {
        reason = `X-convergence ${p.xConvergence.toFixed(2)} < ${reqConv} (cross hands wider)`;
      } else if (Math.min(p.vLx, -p.vRx) <= 1.2 * p.invSens) {
        reason = `inward X speed (${p.vLx.toFixed(1)}, ${p.vRx.toFixed(1)}) < ${reqVx}`;
      }
      this.pushDebugEvent(
        nowMs,
        'NEAR_MISS',
        'DART',
        `NEAR-MISS DART · ${reason}`
      );
      return;
    }

    // Parallel diagonal attempt (both moving same horizontal way)
    if (p.vLx * p.vRx > 0 && Math.max(Math.abs(p.vLx), Math.abs(p.vRx)) > 0.5) {
      const minVx = Math.min(Math.abs(p.vLx), Math.abs(p.vRx));
      let reason = `downward speed ${p.peakDownVel.toFixed(2)} < ${reqVy}`;
      if (minVx <= 1.2 * p.invSens) {
        reason = `too vertical: diagonal |vX|=${minVx.toFixed(2)} < ${reqVx}`;
      } else if (p.wristGapRatio >= 1.7) {
        reason = `hands too far apart (${p.wristGapRatio.toFixed(2)}x >= 1.70x shoulder)`;
      } else if (p.cosSim <= 0.68) {
        reason = `hands not parallel (cos=${p.cosSim.toFixed(2)} <= 0.68)`;
      }
      this.pushDebugEvent(
        nowMs,
        'NEAR_MISS',
        'MELEE',
        `NEAR-MISS MELEE · ${reason}`
      );
      return;
    }

    // Straight vertical chop
    this.pushDebugEvent(
      nowMs,
      'NEAR_MISS',
      'MELEE',
      `NEAR-MISS SLASH · vertical chop (vX≈0) — slash diagonally for Melee or X-cross for Darts`
    );
  }

  private updateForwardLeanDash(
    nowMs: number,
    currShoulderWidth: number,
    currTorsoAspect: number,
    rawForwardPitchRad: number,
    rawSpineLeanRad: number,
    rawSquatDepth: number,
    activeDownwardTwoHandSwing: boolean,
    config: GestureControlConfig
  ): void {
    this.debugDetail.dashEnabled = config.dashEnabled;
    if (!config.dashEnabled || this.lockedFrameCount < 12) {
      this.forwardLeanScore = 0;
      this.forwardLeanHoldFrames = 0;
      this.dashAttemptPeak = null;
      this.dashArmed = config.dashEnabled;
      this.debugDetail.aspectDrop = 0;
      this.debugDetail.swSurge = 0;
      this.debugDetail.score2D = 0;
      this.debugDetail.pitchDeltaDeg = 0;
      this.debugDetail.score3D = 0;
      this.debugDetail.dashArmed = config.dashEnabled && this.lockedFrameCount >= 12;
      this.debugDetail.squatGuardActive = false;
      this.debugDetail.slashGuardActive = false;
      return;
    }

    // 1. 2D perspective foreshortening + shoulder-width zoom with deadzones so normal posture jitter = 0
    const aspectDrop = clamp(
      1 - currTorsoAspect / Math.max(0.5, this.baseline.torsoAspect),
      0,
      0.6
    );
    const swSurge = clamp(
      currShoulderWidth / Math.max(0.05, this.baseline.shoulderWidth) - 1,
      0,
      0.5
    );
    const effAspectDrop = Math.max(0, aspectDrop - 0.065);
    const effSwSurge = Math.max(0, swSurge - 0.025);
    const score2D = effAspectDrop * 5.6 + effSwSurge * 5.8;

    // 2. 3D world forward torso pitch with 10° (0.175 rad) upright walking deadzone;
    // requires a deliberate ~26°–29° forward bow/lunge held >=2 frames to reach 1.0
    const pitchDelta = Math.max(
      0,
      rawForwardPitchRad - this.baseline.neutralForwardPitchRad
    );
    const pitchDeltaDeg = radToDeg(pitchDelta);
    const effPitchRad = Math.max(0, pitchDelta - 0.175);
    const score3D = effPitchRad / 0.23;

    const sens = clamp(config.lungeSensitivity, 0.5, 2.0);
    // Require 2D perspective change to corroborate 3D monocular Z so arm-swing Z noise alone cannot trigger Dash
    const corroboration = score2D < 0.12 ? 0.45 : 1.0;
    const blendedRaw = (0.5 * score2D + 0.5 * score3D) * corroboration * sens;

    // Inhibit Dash during squats, fast arm swings/windups, or steep lateral steering leans
    const maxWristSpeed = Math.max(
      Math.hypot(this.debugDetail.vL.x, this.debugDetail.vL.y),
      Math.hypot(this.debugDetail.vR.x, this.debugDetail.vR.y)
    );
    const squatGuarded = rawSquatDepth > 0.3;
    const slashGuarded = activeDownwardTwoHandSwing || maxWristSpeed > 1.75;
    const actualSpineDeg = Math.abs(
      radToDeg(rawSpineLeanRad - this.baseline.neutralLeanRad)
    );
    const lateralTurnGuard = actualSpineDeg > 14 ? 0.65 : 1.0;
    const squatGuard = squatGuarded ? 0.3 : 1.0;
    const slashGuard = slashGuarded ? 0.45 : 1.0;

    this.forwardLeanScore = clamp(
      blendedRaw * squatGuard * slashGuard * lateralTurnGuard,
      0,
      1.4
    );

    this.debugDetail.aspectDrop = aspectDrop;
    this.debugDetail.swSurge = swSurge;
    this.debugDetail.score2D = score2D;
    this.debugDetail.pitchDeltaDeg = pitchDeltaDeg;
    this.debugDetail.score3D = score3D;
    this.debugDetail.leanVel = 0;
    this.debugDetail.squatGuardActive = squatGuarded;
    this.debugDetail.slashGuardActive = slashGuarded;

    // Require 2 consecutive camera frames (~66ms) >= 1.0 to eliminate single-frame landmark glitches
    if (this.forwardLeanScore >= 1.0) {
      this.forwardLeanHoldFrames += 1;
    } else {
      this.forwardLeanHoldFrames = 0;
    }

    if (this.dashArmed && this.forwardLeanHoldFrames >= 2) {
      this.pendingDash = true;
      this.pendingConfirm = true;
      this.dashArmed = false;
      this.forwardLeanHoldFrames = 0;
      this.dashAttemptPeak = null;
      this.recordAction('DASH', nowMs);
      this.pushDebugEvent(
        nowMs,
        'TRIGGER',
        'DASH',
        `DASH · score=${this.forwardLeanScore.toFixed(2)} · 2D=${score2D.toFixed(2)} (sw+${(swSurge * 100).toFixed(0)}%) · 3D=${pitchDeltaDeg.toFixed(1)}°`
      );
    } else if (this.dashArmed && this.forwardLeanScore >= 0.56) {
      if (
        !this.dashAttemptPeak ||
        this.forwardLeanScore > this.dashAttemptPeak.peakScore
      ) {
        this.dashAttemptPeak = {
          peakScore: this.forwardLeanScore,
          score2D,
          pitchDeg: pitchDeltaDeg,
          squatGuarded,
          slashGuarded,
        };
      }
    } else if (this.dashAttemptPeak && this.forwardLeanScore < 0.4) {
      const pk = this.dashAttemptPeak;
      this.dashAttemptPeak = null;
      const guards: string[] = [];
      if (pk.squatGuarded) guards.push('squat guard');
      if (pk.slashGuarded) guards.push('arm-swing guard');
      const guardSuffix = guards.length > 0 ? ` [${guards.join(', ')}]` : '';
      this.pushDebugEvent(
        nowMs,
        'NEAR_MISS',
        'DASH',
        `NEAR-MISS DASH · peak ${pk.peakScore.toFixed(2)} < 1.00 (2D=${pk.score2D.toFixed(2)}, 3D=${pk.pitchDeg.toFixed(1)}°)${guardSuffix}`
      );
    } else if (!this.dashArmed && this.forwardLeanScore < 0.45) {
      this.dashArmed = true;
    }

    this.debugDetail.dashArmed = this.dashArmed;
  }

  private updateRotation(
    rawSpineLeanRad: number,
    rawWeightShiftRad: number,
    rawTorsoYawRad: number,
    lw: PosePoint,
    rw: PosePoint,
    shoulderMidY: number,
    hipMidY: number,
    config: GestureControlConfig
  ): void {
    const aimLockActive = this.slashAimLockTimer > 0;
    const upperTiltDeg = radToDeg(rawSpineLeanRad - this.baseline.neutralLeanRad);
    const weightShiftDeg = radToDeg(
      rawWeightShiftRad - this.baseline.neutralWeightRad
    );
    const torsoYawDeg = radToDeg(rawTorsoYawRad - this.baseline.neutralYawRad);

    const maxWristSpeed = Math.max(
      Math.hypot(this.debugDetail.vL.x, this.debugDetail.vL.y),
      Math.hypot(this.debugDetail.vR.x, this.debugDetail.vR.y)
    );

    // Compute Steering Wheel Hands state for telemetry & Option 2
    const torsoH = Math.max(0.08, this.baseline.torsoHeight);
    const sw = Math.max(0.06, this.baseline.shoulderWidth);
    const gripDx = rw.x - lw.x;
    const avgWristY = (lw.y + rw.y) * 0.5;
    const rawWheelDeg =
      gripDx > 0.02 ? radToDeg(Math.atan2(rw.y - lw.y, gripDx)) : 0;

    let wheelBlockReason: string | null = null;
    if (lw.visibility < 0.35 || rw.visibility < 0.35) {
      wheelBlockReason = 'Wrists Low Vis';
    } else if (aimLockActive || this.debugDetail.bothMovingDown) {
      wheelBlockReason = 'Slash Lock';
    } else if (
      lw.y < shoulderMidY - 0.14 * torsoH &&
      rw.y < shoulderMidY - 0.14 * torsoH
    ) {
      wheelBlockReason = 'High Windup';
    } else if (avgWristY > hipMidY + 0.24 * torsoH) {
      wheelBlockReason = 'Hands Resting Low';
    } else if (gripDx < 0.26 * sw) {
      wheelBlockReason = 'Hands Together/Crossed';
    }
    const wheelEngaged = wheelBlockReason === null;

    this.debugDetail.rotateMode = config.rotateMode;
    this.debugDetail.rawLeanDeg = radToDeg(rawSpineLeanRad);
    this.debugDetail.weightShiftDeg = weightShiftDeg;
    this.debugDetail.torsoYawDeg = torsoYawDeg;
    this.debugDetail.wheelAngleDeg = rawWheelDeg;
    this.debugDetail.wheelEngaged = wheelEngaged;
    this.debugDetail.wheelBlockReason = wheelBlockReason;
    this.debugDetail.aimLockActive = aimLockActive;

    if (config.rotateMode === 'steering-wheel') {
      const wheelDeadzone = clamp(config.wheelDeadzoneDeg, 0, 25);
      const wheelMax = Math.max(wheelDeadzone + 5, config.wheelMaxAngleDeg);
      this.debugDetail.deadzoneDeg = Number(wheelDeadzone.toFixed(1));
      this.debugDetail.maxLeanDeg = Number(wheelMax.toFixed(1));
      this.debugDetail.centeredLeanDeg = wheelEngaged ? rawWheelDeg : 0;
      this.leanAngleDeg = this.debugDetail.centeredLeanDeg;

      if (!wheelEngaged) {
        this.angularVelocity = 0;
        return;
      }

      this.angularVelocity = evaluateWheelAngularVelocity(rawWheelDeg, config);
      return;
    }

    // Option 1: Supercharged Body Lean + Weight-Shift + 3D Chest Twist
    const yawWeight = aimLockActive || maxWristSpeed > 1.55 ? 0 : 0.36;
    const compositeDeg =
      0.68 * upperTiltDeg +
      0.32 * weightShiftDeg +
      clamp(torsoYawDeg, -26, 26) * yawWeight;

    const deadzone = Math.max(1.5, config.leanDeadzoneDeg);
    const maxDeg = Math.max(deadzone + 4, config.leanMaxDeg);

    this.debugDetail.centeredLeanDeg = compositeDeg;
    this.debugDetail.deadzoneDeg = deadzone;
    this.debugDetail.maxLeanDeg = maxDeg;
    this.leanAngleDeg = compositeDeg;

    if (Math.abs(compositeDeg) <= deadzone) {
      this.angularVelocity = 0;
      return;
    }

    const norm = clamp(
      (Math.abs(compositeDeg) - deadzone) / (maxDeg - deadzone),
      0,
      1
    );
    // Slightly concave 0.85 power curve gives crisp, responsive turn initiation right outside deadzone
    const curved = Math.pow(norm, 0.85);
    const aimStabilizer = aimLockActive ? 0.25 : 1.0;

    this.angularVelocity =
      Math.sign(compositeDeg) * curved * config.maxTurnSpeedRad * aimStabilizer;
  }

  private recordAction(action: TriggeredGestureBadge, nowMs: number): void {
    this.lastAction = action;
    this.lastActionTimestamp = nowMs;
  }

  public pollControlFrame(nowMs: number): PlayerControlFrame | null {
    const recentlyTracked =
      this.presenceLocked &&
      this.latestPose !== null &&
      nowMs - this.lastTrackedMs < 360;

    if (!recentlyTracked) {
      this.pendingDash = false;
      this.pendingMelee = false;
      this.pendingDart = false;
      return null;
    }

    const frame: PlayerControlFrame = {
      aimVector: null,
      angularVelocity: this.angularVelocity,
      moveTaps: 0,
      gestureMoveSpeed: this.moveSpeed,
      gestureStepFrequency: this.stepFrequency,
      gestureSpeedRatio: this.walkSpeedRatio,
      brakeTaps: 0,
      gestureBrakeRatio: this.squatBrakeRatio,
      dashPressed: this.pendingDash,
      meleePressed: this.pendingMelee,
      dartPressed: this.pendingDart,
    };

    this.pendingDash = false;
    this.pendingMelee = false;
    this.pendingDart = false;
    return frame;
  }

  public consumeConfirmGesture(): boolean {
    if (this.pendingConfirm) {
      this.pendingConfirm = false;
      return true;
    }
    return false;
  }

  public clearConfirmGesture(): void {
    this.pendingConfirm = false;
  }

  public getSnapshot(
    zoneBounds: [number, number],
    nowMs: number
  ): PlayerGestureSnapshot {
    const tracked =
      this.presenceLocked &&
      this.latestPose !== null &&
      nowMs - this.lastTrackedMs < 360;
    return {
      playerId: this.playerId,
      tracked,
      fullBodyVisible: tracked && this.fullBodyVisible,
      zoneBounds,
      stepFrequency: tracked ? this.stepFrequency : 0,
      moveSpeed: tracked ? this.moveSpeed : 0,
      walkSpeedRatio: tracked ? this.walkSpeedRatio : 0,
      squatBrakeRatio: tracked ? this.squatBrakeRatio : 0,
      leanAngleDeg: tracked ? this.leanAngleDeg : 0,
      angularVelocity: tracked ? this.angularVelocity : 0,
      forwardLeanScore: tracked ? this.forwardLeanScore : 0,
      lastAction:
        this.lastAction && nowMs - this.lastActionTimestamp < 750
          ? this.lastAction
          : null,
      lastActionTimestamp: this.lastActionTimestamp,
      pose: tracked ? this.latestPose : null,
      wristTrailL: tracked ? this.wristTrailL : [],
      wristTrailR: tracked ? this.wristTrailR : [],
      debug: { ...this.debugDetail },
    };
  }
}
