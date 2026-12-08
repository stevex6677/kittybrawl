import { PlayerControlFrame, PlayerId, Vec2 } from '../../types';
import {
  clamp,
  inverseLerp,
  jointAngle2DDeg,
  jointAngle3DDeg,
  Point3DFilter,
  radToDeg,
} from './filters';
import { evaluateWalkMoveSpeed } from './walkCurve';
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
  neutralLiftCm: number;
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
  minVis: number;
  avgVis: number;
}

interface SlashAttemptPeak {
  fired: boolean;
  peakSpeed: number;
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
    stepHeightCm: 0,
    feetRaiseThresholdCm: DEFAULT_GESTURE_CONFIG.feetRaiseThresholdCm,
    legSpeedCmS: 0,
    smoothedLegSpeed: 0,
    stepFrequency: 0,
    rawCadenceHz: 0,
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
  };
}

/**
 * Stateful full-body gesture recognizer for a single player:
 * - Walk / Jog in place   -> Move (faster walk = faster move)
 * - Squat                 -> Brake (faster squat = faster brake)
 * - Lateral Torso Lean    -> Rotate CCW / CW (bigger lean angle = faster rotation)
 * - Parallel 2-Hand Slash -> Melee (both hands top-right -> bottom-left or top-left -> bottom-right)
 * - Inward X-Cross Slash  -> Throw Toy Spring (L hand top-left -> bottom-right + R hand top-right -> bottom-left)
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
    neutralLiftCm: 0,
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

  // Walk state: Sub-Frame Cadence × Capped-Height Throttle + 2-Pole Cruise Smoother
  private filteredLiftCm = 0;
  private prevFilteredLiftCm: number | null = null;
  private prevLiftTimeSec: number | null = null;
  private fastLiftVelCmS = 0;
  private lobeSide: -1 | 0 | 1 = 0;
  private lobePeakCm = 0;
  private stepCrossings: { tCross: number; peakCm: number }[] = [];
  private recentStepPeaksCm: number[] = [];
  private smoothedCadenceHz = 0;
  private smoothedHeightCm = 0;
  private paceStage1 = 0;
  private gaitSpeedCmS = 0;
  private plantedTimerSec = 0;
  private sameSideHoldDir: -1 | 0 | 1 = 0;
  private sameSideStaticTimerSec = 0;
  private sameSideTotalTimerSec = 0;
  private walkActive = false;
  private walkStartSec = 0;
  private lastQualifiedStepSec = -Infinity;
  private totalStepCount = 0;
  private rawCadenceHz = 0;
  private smoothedLegSpeed = 0;
  private stepFrequency = 0; // Effective gait pace (freqDrive × cappedHeightFactor)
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

  // Queued discrete triggers (consumed on next game engine step)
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
        new Point3DFilter(
          isWrist ? 3.2 : isLeg ? 2.8 : 1.6,
          isWrist ? 0.85 : isLeg ? 0.65 : 0.35
        )
      );
      this.filters3D.set(
        idx,
        new Point3DFilter(
          isWrist ? 2.8 : isLeg ? 2.4 : 1.6,
          isWrist ? 0.65 : isLeg ? 0.5 : 0.28
        )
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
    this.filteredLiftCm = 0;
    this.prevFilteredLiftCm = null;
    this.prevLiftTimeSec = null;
    this.fastLiftVelCmS = 0;
    this.lobeSide = 0;
    this.lobePeakCm = 0;
    this.stepCrossings = [];
    this.recentStepPeaksCm = [];
    this.smoothedCadenceHz = 0;
    this.smoothedHeightCm = 0;
    this.paceStage1 = 0;
    this.gaitSpeedCmS = 0;
    this.plantedTimerSec = 0;
    this.sameSideHoldDir = 0;
    this.sameSideStaticTimerSec = 0;
    this.sameSideTotalTimerSec = 0;
    this.walkActive = false;
    this.lastQualifiedStepSec = -Infinity;
    this.totalStepCount = 0;
    this.rawCadenceHz = 0;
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
      } else {
        // Hold gait pace smoothly across brief 1–5 frame pose flickers during fast motion
        this.stepFrequency *= 0.94;
        if (this.stepFrequency < 0.025) this.stepFrequency = 0;
        this.paceStage1 = this.stepFrequency;
        this.gaitSpeedCmS = this.stepFrequency * 30;
        this.moveSpeed = evaluateWalkMoveSpeed(
          this.stepFrequency,
          config.moveGain,
          config.moveSpeedMax,
          config.walkExpo
        );
        this.walkSpeedRatio =
          config.moveSpeedMax > 0
            ? clamp(this.moveSpeed / config.moveSpeedMax, 0, 1)
            : 0;
      }

      if (nowMs - this.lastTrackedMs > 650) {
        this.presenceLocked = false;
        this.presenceFrames = 0;
        this.lockedFrameCount = 0;
        this.prevTorsoCenter = null;
        this.debugDetail.presenceLocked = false;
        this.debugDetail.presenceFrames = 0;
        this.debugDetail.legsVisible = false;

        this.filteredLiftCm = 0;
        this.prevFilteredLiftCm = null;
        this.prevLiftTimeSec = null;
        this.fastLiftVelCmS = 0;
        this.lobeSide = 0;
        this.lobePeakCm = 0;
        this.stepCrossings = [];
        this.recentStepPeaksCm = [];
        this.smoothedCadenceHz = 0;
        this.smoothedHeightCm = 0;
        this.paceStage1 = 0;
        this.gaitSpeedCmS = 0;
        this.plantedTimerSec = 0;
        this.sameSideHoldDir = 0;
        this.sameSideStaticTimerSec = 0;
        this.sameSideTotalTimerSec = 0;
        this.walkActive = false;
        this.rawCadenceHz = 0;
        this.stepFrequency = 0;
        this.moveSpeed = 0;
        this.walkSpeedRatio = 0;
        this.prevSquatDepth = 0;
        this.smoothedSquatVel = 0;
        this.squatHoldFrames = 0;
        this.squatBrakeRatio = 0;
        this.angularVelocity = 0;
        this.leanAngleDeg = 0;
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
        this.stepCrossings = [];
        this.recentStepPeaksCm = [];
        this.prevFilteredLiftCm = null;
        this.prevLiftTimeSec = null;
        this.lobeSide = 0;
        this.lobePeakCm = 0;
        this.fastLiftVelCmS = 0;
        this.smoothedCadenceHz = 0;
        this.smoothedHeightCm = 0;
        this.paceStage1 = 0;
        this.gaitSpeedCmS = 0;
        this.walkActive = false;
        this.prevSquatDepth = 0;
        this.squatHoldFrames = 0;
        this.squatBrakeRatio = 0;
        this.angularVelocity = 0;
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

    // Temporal presence lock-in gate (~260ms initial, fast 2-frame re-acquire after brief dropout)
    if (!this.presenceLocked) {
      const requiredFrames =
        nowMs - this.lastLockedSeenMs < 2000 ? 2 : PRESENCE_LOCK_FRAMES;
      this.presenceFrames += 1;
      this.debugDetail.presenceFrames = this.presenceFrames;
      this.debugDetail.confidence = pose.confidence;

      if (this.presenceFrames < requiredFrames) {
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
      this.stepCrossings = [];
      this.recentStepPeaksCm = [];
      this.prevFilteredLiftCm = null;
      this.prevLiftTimeSec = null;
      this.lobeSide = 0;
      this.lobePeakCm = 0;
      this.fastLiftVelCmS = 0;
      this.paceStage1 = 0;
      this.walkActive = false;
      this.prevSquatDepth = 0;
      this.smoothedSquatVel = 0;
      this.squatHoldFrames = 0;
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

    // 3. WALK -> MOVE (capped-height throttle × unattenuated step cadence)
    this.updateWalkMove(
      dt,
      tSec,
      lk,
      rk,
      la,
      ra,
      wlh,
      wrh,
      wlk,
      wrk,
      wla,
      wra,
      effKneeL,
      effKneeR,
      hipVis,
      kneeVis,
      ankleVis,
      config
    );

    // 4. SQUAT -> BRAKE
    this.updateSquatBrake(
      dt,
      tSec,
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

    // 5. TWO-HAND SLASHES -> PAW SWIPE vs THROW TOY SPRING
    this.updateTwoHandWeapons(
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
        neutralLiftCm: 0,
        neutralLeanRad: wasExplicit ? clamp(rawSpineLeanRad, -0.22, 0.22) : 0,
        neutralWeightRad: wasExplicit
          ? clamp(rawWeightShiftRad, -0.22, 0.22)
          : 0,
        neutralYawRad: wasExplicit ? clamp(rawTorsoYawRad, -0.35, 0.35) : 0,
        neutralForwardPitchRad: clamp(rawForwardPitchRad, -0.25, 0.35),
      };
      this.requestNeutralCalibrate = false;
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
    wlh: PosePoint,
    wrh: PosePoint,
    wlk: PosePoint,
    wrk: PosePoint,
    wla: PosePoint,
    wra: PosePoint,
    effKneeL: number,
    effKneeR: number,
    hipVis: number,
    kneeVis: number,
    ankleVis: number,
    config: GestureControlConfig
  ): void {
    // Fuse ankle vertical lift, knee vertical lift, 3D knee-bend asymmetry, and yaw-invariant
    // 3D forward knee projection so casual low-raise / heel-pedal walking (where toes stay near
    // the floor while knees alternate forward) registers cleanly without requiring high marching.
    const hipToAnkleBase = Math.max(0.16, this.baseline.hipToAnkleY);
    const anklesReliable =
      hipVis >= 0.45 && ankleVis >= 0.36 && Math.max(la.y, ra.y) < 0.992;
    const kneesReliable = hipVis >= 0.45 && kneeVis >= 0.42;

    let rawSignedLiftCm = 0;
    if (anklesReliable || kneesReliable) {
      let ankleLiftCm = 0;
      if (anklesReliable) {
        // Positive when Left foot is raised higher than Right foot (ra.y > la.y since +y is down)
        const signed2DCm = ((ra.y - la.y) / hipToAnkleBase) * 85;
        const signed3DCm = (wra.y - wla.y) * 100;
        ankleLiftCm = 0.78 * signed2DCm + 0.22 * signed3DCm;
      }

      let kneeLiftCm = 0;
      if (kneesReliable) {
        const kneeYDiffCm = ((rk.y - lk.y) / hipToAnkleBase) * 85 * 1.35;
        const kneeFlexCm = clamp((effKneeR - effKneeL) * 0.42, -16, 16);
        // Relative-to-hip 3D knee depth cancels whole-body yaw while capturing forward knee bend (-z = toward camera)
        const kneeForwardCm = clamp(
          ((wrk.z - wrh.z) - (wlk.z - wlh.z)) * 72,
          -15,
          15
        );
        kneeLiftCm = 0.62 * kneeYDiffCm + 0.38 * kneeFlexCm + 0.36 * kneeForwardCm;
      }

      if (anklesReliable && kneesReliable) {
        rawSignedLiftCm = 0.44 * ankleLiftCm + 0.56 * kneeLiftCm;
      } else if (anklesReliable) {
        rawSignedLiftCm = ankleLiftCm;
      } else {
        rawSignedLiftCm = kneeLiftCm;
      }
    } else {
      this.lobeSide = 0;
      this.lobePeakCm = 0;
      this.prevFilteredLiftCm = null;
      this.prevLiftTimeSec = null;
      this.fastLiftVelCmS = 0;
    }

    // Gently remove standing camera-perspective L/R ankle height bias ONLY while genuinely idle
    // (never adapt during active walking so slow/casual low-raise steps are never high-pass subtracted!)
    if (
      (anklesReliable || kneesReliable) &&
      (this.lockedFrameCount <= 12 ||
        (!this.walkActive &&
          this.fastLiftVelCmS < 4.5 &&
          Math.abs(rawSignedLiftCm) < 8.5))
    ) {
      const biasRate = this.lockedFrameCount <= 12 ? 6.0 : 0.6;
      const biasAlpha = 1 - Math.exp(-biasRate * dt);
      this.baseline.neutralLiftCm +=
        (clamp(rawSignedLiftCm, -8, 8) - this.baseline.neutralLiftCm) * biasAlpha;
    }

    const signedLiftCm = rawSignedLiftCm - this.baseline.neutralLiftCm;

    // 1. Light 22ms anti-spike filter (preserves >95% amplitude even during 4.5 Hz fast sprinting)
    const smoothAlpha = 1 - Math.exp(-dt / 0.022);
    const prevS = this.prevFilteredLiftCm;
    const prevT = this.prevLiftTimeSec ?? tSec - dt;
    this.filteredLiftCm =
      prevS === null
        ? signedLiftCm
        : prevS + (signedLiftCm - prevS) * smoothAlpha;

    const instVelCmS =
      prevS !== null
        ? clamp(Math.abs(this.filteredLiftCm - prevS) / dt, 0, 520)
        : 0;
    this.fastLiftVelCmS +=
      (instVelCmS - this.fastLiftVelCmS) * (1 - Math.exp(-dt / 0.05));
    this.smoothedLegSpeed = this.fastLiftVelCmS / 85;

    const s = this.filteredLiftCm;
    const absS = Math.abs(s);
    const thresholdCm = clamp(config.feetRaiseThresholdCm, 0, 45);
    const hystCm = Math.max(0.75, thresholdCm * 0.36);
    const plantGateCm = Math.max(0.9, thresholdCm * 0.5);
    const minPeakRecordCm =
      thresholdCm <= 0 ? 0.35 : Math.max(1.0, thresholdCm * 0.58);

    // 2. Planted-feet & static "Flamingo" one-leg hold detectors
    if (absS < plantGateCm && this.fastLiftVelCmS < 5.2) {
      this.plantedTimerSec += dt;
    } else {
      this.plantedTimerSec = 0;
    }

    const curDir: -1 | 0 | 1 =
      s > plantGateCm ? 1 : s < -plantGateCm ? -1 : 0;
    if (curDir !== 0 && curDir === this.sameSideHoldDir) {
      this.sameSideTotalTimerSec += dt;
      // Only count static Flamingo hold time when the raised leg is held stationary,
      // so a slow 1.1 Hz high-knee march (whose leg is actively rising/falling) never drops out!
      if (this.fastLiftVelCmS < 17) {
        this.sameSideStaticTimerSec += dt;
      } else {
        this.sameSideStaticTimerSec = Math.max(
          0,
          this.sameSideStaticTimerSec - dt * 0.5
        );
      }
    } else {
      this.sameSideHoldDir = curDir;
      this.sameSideStaticTimerSec = 0;
      this.sameSideTotalTimerSec = 0;
    }

    // 3. Sub-frame linear-interpolated zero-crossing step cadence & per-lobe peak height tracker
    //    Recovering exact crossing timestamps between frames eliminates 20-30fps frame-quantization
    //    jitter and suffers zero amplitude loss during fast 3.5-4.8 Hz running.
    const recordStepCrossing = (tCross: number, peakCm: number): void => {
      const lastCross =
        this.stepCrossings.length > 0
          ? this.stepCrossings[this.stepCrossings.length - 1].tCross
          : -Infinity;
      if (tCross - lastCross < 0.105) return; // ~9.5 Hz physical upper bound
      if (tCross - lastCross > 1.75) {
        this.stepCrossings = [];
        this.recentStepPeaksCm = [];
      }
      if (peakCm >= minPeakRecordCm) {
        this.stepCrossings.push({ tCross, peakCm });
        if (this.stepCrossings.length > 5) {
          this.stepCrossings.shift();
        }
        this.recentStepPeaksCm.push(peakCm);
        if (this.recentStepPeaksCm.length > 4) {
          this.recentStepPeaksCm.shift();
        }
        this.totalStepCount += 1;
        this.lastQualifiedStepSec = tCross;
      }
    };

    if (this.lobeSide === 0) {
      if (s >= hystCm) {
        this.lobeSide = 1;
        this.lobePeakCm = absS;
      } else if (s <= -hystCm) {
        this.lobeSide = -1;
        this.lobePeakCm = absS;
      }
    } else if (this.lobeSide === 1) {
      if (s > this.lobePeakCm) this.lobePeakCm = s;
      if (s <= -hystCm && prevS !== null) {
        const denom = Math.max(1e-4, prevS - s);
        const frac = clamp(prevS / denom, 0, 1);
        const tCross = prevT + frac * (tSec - prevT);
        recordStepCrossing(tCross, this.lobePeakCm);
        this.lobeSide = -1;
        this.lobePeakCm = absS;
      }
    } else {
      if (-s > this.lobePeakCm) this.lobePeakCm = -s;
      if (s >= hystCm && prevS !== null) {
        const denom = Math.max(1e-4, s - prevS);
        const frac = clamp(-prevS / denom, 0, 1);
        const tCross = prevT + frac * (tSec - prevT);
        recordStepCrossing(tCross, this.lobePeakCm);
        this.lobeSide = 1;
        this.lobePeakCm = absS;
      }
    }

    this.prevFilteredLiftCm = s;
    this.prevLiftTimeSec = tSec;

    // 4. Active gait state gate (low velocity threshold so casual low-raise walking starts effortlessly)
    const aboveStartGate =
      thresholdCm <= 0 ? absS > 0.35 : absS >= thresholdCm;
    const minStartVelCmS =
      thresholdCm <= 0 ? 1.2 : Math.min(9.5, 1.8 + thresholdCm * 1.5);
    const recentCrossAge =
      this.stepCrossings.length > 0
        ? tSec - this.stepCrossings[this.stepCrossings.length - 1].tCross
        : Infinity;
    if (!this.walkActive) {
      if (
        (anklesReliable || kneesReliable) &&
        aboveStartGate &&
        this.fastLiftVelCmS > minStartVelCmS &&
        this.sameSideStaticTimerSec < 0.35
      ) {
        this.walkActive = true;
        this.walkStartSec = tSec;
      }
    } else if (
      !(anklesReliable || kneesReliable) ||
      (this.plantedTimerSec > 0.26 && recentCrossAge > 0.42) ||
      this.plantedTimerSec > 0.4 ||
      this.sameSideStaticTimerSec > 0.52 ||
      this.sameSideTotalTimerSec > 1.45
    ) {
      this.walkActive = false;
      this.stepCrossings = [];
      this.recentStepPeaksCm = [];
    }

    // 5. Measure Step Cadence f (Hz) using even-interval stride windows (2 or 4 steps)
    //    so L/R leg asymmetry never causes odd/even step frequency ripple.
    let targetCadenceHz = 0;
    const lastCrossSec =
      this.stepCrossings.length > 0
        ? this.stepCrossings[this.stepCrossings.length - 1].tCross
        : -Infinity;
    const sinceCrossSec = tSec - lastCrossSec;

    if (this.walkActive) {
      if (this.stepCrossings.length >= 2 && sinceCrossSec < 1.4) {
        // 2 intervals (1 Left + 1 Right = 1 full symmetric stride) gives zero L/R ripple
        // while responding immediately when accelerating from walk to sprint or slowing to creep.
        const windowCrossings =
          this.stepCrossings.length >= 3
            ? this.stepCrossings.slice(-3)
            : this.stepCrossings.slice(-2);
        const nIntervals = windowCrossings.length - 1;
        const spanSec = Math.max(
          0.105 * nIntervals,
          windowCrossings[windowCrossings.length - 1].tCross -
            windowCrossings[0].tCross
        );
        const avgIntervalSec = spanSec / nIntervals;
        const overdueSec = Math.max(0, sinceCrossSec - avgIntervalSec * 1.38);
        targetCadenceHz =
          nIntervals / (spanSec + overdueSec * nIntervals);
      } else {
        // Immediate 1st-step starter before 2 crossings exist: bounded by elapsed single-step duration
        // so a slow, exaggerated high-knee lift never masquerades as fast cadence.
        const stepAgeSec = Math.max(0.15, tSec - this.walkStartSec);
        const maxPossibleHz = 1 / Math.max(0.55, stepAgeSec * 1.35);
        targetCadenceHz = Math.min(
          maxPossibleHz,
          clamp(0.95 + this.fastLiftVelCmS / 110, 0.95, 1.45)
        );
      }
    }

    const cadTau = !this.walkActive
      ? 0.1
      : targetCadenceHz >= this.smoothedCadenceHz
        ? 0.11
        : 0.3;
    this.smoothedCadenceHz +=
      (targetCadenceHz - this.smoothedCadenceHz) * (1 - Math.exp(-dt / cadTau));
    if (!this.walkActive && this.smoothedCadenceHz < 0.05) {
      this.smoothedCadenceHz = 0;
    }
    this.rawCadenceHz = this.smoothedCadenceHz;

    // 6. Measure Step Peak Height H (cm) — averages last up-to-4 step peaks (2 L + 2 R)
    const meanPeakCm =
      this.recentStepPeaksCm.length > 0
        ? this.recentStepPeaksCm.reduce((a, b) => a + b, 0) /
          this.recentStepPeaksCm.length
        : absS;
    const targetHeightCm = this.walkActive
      ? Math.max(meanPeakCm, this.lobePeakCm * 0.9)
      : 0;
    const heightTau = !this.walkActive
      ? 0.1
      : targetHeightCm >= this.smoothedHeightCm
        ? 0.1
        : 0.35;
    this.smoothedHeightCm +=
      (targetHeightCm - this.smoothedHeightCm) *
      (1 - Math.exp(-dt / heightTau));
    if (!this.walkActive && this.smoothedHeightCm < 0.2) {
      this.smoothedHeightCm = 0;
    }

    // 7. Biomechanical Mapping: Capped-Height Low-Speed Throttle × Frequency-Dominant Drive
    //    - Gentle 0.78-power lift response just above deadzone makes casual low-raise / heel-pedal
    //      walking feel immediately responsive (~90-145 px/s) without double-squashing low speeds,
    //      while still allowing tiny shuffles (~45-65 px/s) and strictly CAPPING heightFactor at 1.0
    //      above ~15cm so exaggerated 35cm slow knee raises stay slow (~80-100 px/s).
    let targetPace = 0;
    const effDeadzoneCm = thresholdCm * 0.65;
    if (
      this.walkActive &&
      (thresholdCm <= 0
        ? this.smoothedHeightCm > 0.3
        : this.smoothedHeightCm > effDeadzoneCm)
    ) {
      const fullHeightCm = clamp(
        10.5 - 4.2 * Math.max(0, this.smoothedCadenceHz - 2.0),
        Math.max(effDeadzoneCm + 1.8, 5.0),
        11.0
      );
      const heightDenom = Math.max(1.6, fullHeightCm - effDeadzoneCm);
      const rawHeightNorm = clamp(
        (this.smoothedHeightCm - effDeadzoneCm) / heightDenom,
        0,
        1.0
      );
      const heightFactor = Math.pow(rawHeightNorm, 0.72);
      const freqDrive =
        this.smoothedCadenceHz *
        Math.pow(Math.max(0.5, this.smoothedCadenceHz) / 2.0, 0.3);
      targetPace = freqDrive * (0.2 + 0.8 * heightFactor);
    }

    // 8. 2-Pole Critically-Damped Cruise Smoother on Effective Pace (X-axis)
    let tau1: number;
    let tau2: number;
    if (!this.walkActive) {
      tau1 = 0.1;
      tau2 = 0.1;
    } else if (this.stepFrequency < 0.25) {
      tau1 = 0.085;
      tau2 = 0.085;
    } else {
      const relDiff =
        Math.abs(targetPace - this.stepFrequency) /
        Math.max(0.4, this.stepFrequency);
      tau1 = relDiff < 0.22 ? 0.45 : 0.2;
      tau2 = relDiff < 0.22 ? 0.32 : 0.16;
    }

    this.paceStage1 +=
      (targetPace - this.paceStage1) * (1 - Math.exp(-dt / tau1));
    this.stepFrequency +=
      (this.paceStage1 - this.stepFrequency) * (1 - Math.exp(-dt / tau2));
    if (!this.walkActive && this.stepFrequency < 0.02) {
      this.paceStage1 = 0;
      this.stepFrequency = 0;
    }

    this.gaitSpeedCmS = this.stepFrequency * 30;
    const moveGain = Math.max(1, config.moveGain);
    const moveSpeedMax = Math.max(1, config.moveSpeedMax);
    this.moveSpeed = evaluateWalkMoveSpeed(
      this.stepFrequency,
      moveGain,
      moveSpeedMax,
      config.walkExpo
    );
    this.walkSpeedRatio = clamp(this.moveSpeed / moveSpeedMax, 0, 1);

    this.debugDetail.legDiff = clamp(s / 85, -0.5, 0.5);
    this.debugDetail.footLiftCm = absS;
    this.debugDetail.stepHeightCm = this.smoothedHeightCm;
    this.debugDetail.feetRaiseThresholdCm = thresholdCm;
    this.debugDetail.legSpeedCmS = this.gaitSpeedCmS;
    this.debugDetail.smoothedLegSpeed = this.smoothedLegSpeed;
    this.debugDetail.stepFrequency = this.stepFrequency;
    this.debugDetail.rawCadenceHz = this.rawCadenceHz;
    this.debugDetail.moveGain = moveGain;
    this.debugDetail.rawMoveSpeed = moveGain * this.stepFrequency;
    this.debugDetail.moveSpeed = this.moveSpeed;
    this.debugDetail.moveSpeedMax = moveSpeedMax;
    this.debugDetail.stepCount = this.totalStepCount;
  }

  private updateSquatBrake(
    dt: number,
    tSec: number,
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
    const legsVisible =
      hipVis >= 0.55 &&
      kneeVis >= 0.5 &&
      ankleVis >= 0.45 &&
      Math.max(la.y, ra.y) < 0.985;
    this.debugDetail.legsVisible = legsVisible;

    const ankleHeightDiff = Math.abs(la.y - ra.y) / legScale;
    const activelyWalking =
      this.gaitSpeedCmS > 7.5 ||
      this.fastLiftVelCmS > 18 ||
      tSec - this.lastQualifiedStepSec < 0.45;

    const feetPlanted =
      legsVisible && ankleHeightDiff < (activelyWalking ? 0.07 : 0.11);
    const kneesSymmetric =
      legsVisible && Math.abs(effKneeL - effKneeR) < (activelyWalking ? 20 : 32);

    const legCompression = legsVisible
      ? clamp(1 - currHipToPlantedAnkleY / this.baseline.hipToAnkleY, 0, 0.6)
      : 0;

    let rawSquatDepth = 0;
    if (feetPlanted && kneesSymmetric) {
      const avgKnee = (effKneeL + effKneeR) * 0.5;
      // Suppress walking hip-bob during active walking unless player drops into a clear intentional squat
      const walkGuardPassed =
        !activelyWalking || (legCompression >= 0.16 && avgKnee <= 134);

      if (walkGuardPassed) {
        const compressionDepth = inverseLerp(
          0.11 / sens,
          0.3 / sens,
          legCompression
        );
        const kneeBendDepth = inverseLerp(146, 104, avgKnee) * sens;
        const kneeCorroboration = clamp((legCompression - 0.045) / 0.05, 0, 1);
        rawSquatDepth = clamp(
          Math.max(compressionDepth, kneeBendDepth * 0.9 * kneeCorroboration),
          0,
          1
        );
      }
    }

    const instDropVel = legsVisible
      ? Math.max(0, (rawSquatDepth - this.prevSquatDepth) / dt)
      : 0;
    this.prevSquatDepth = rawSquatDepth;

    const velAlpha = 1 - Math.exp(-dt / 0.07);
    this.smoothedSquatVel = legsVisible
      ? this.smoothedSquatVel + (instDropVel - this.smoothedSquatVel) * velAlpha
      : 0;

    if (rawSquatDepth > 0.12) {
      this.squatHoldFrames += 1;
    } else {
      this.squatHoldFrames = 0;
    }

    // Require >= 3 consecutive squat frames (~100ms) to eliminate transient walking crossover frames
    if (this.squatHoldFrames >= 3) {
      this.squatBrakeRatio = clamp(
        0.36 * rawSquatDepth + 0.9 * (this.smoothedSquatVel / 2.3),
        0,
        1.5
      );
      // Intentional deep squat cuts residual walking gait envelope immediately
      if (rawSquatDepth > 0.35 && this.squatBrakeRatio > 0.4) {
        this.walkActive = false;
        this.stepCrossings = [];
        this.recentStepPeaksCm = [];
        this.smoothedCadenceHz = 0;
        this.smoothedHeightCm = 0;
        this.paceStage1 = 0;
        this.gaitSpeedCmS = 0;
        this.stepFrequency = 0;
        this.moveSpeed = 0;
        this.walkSpeedRatio = 0;
      }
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
      if (rawSquatDepth <= 0.04) {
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
    const avgWristVisNow = (lw.visibility + rw.visibility) * 0.5;
    // Allow temporary cross-body / motion-blur visibility dips on the trailing wrist
    const wristsTrackableNow = minWristVisNow >= 0.18 && avgWristVisNow >= 0.30;

    this.wristHistory.push({
      tSec,
      lx: lw.x,
      ly: lw.y,
      rx: rw.x,
      ry: rw.y,
      minVis: minWristVisNow,
      avgVis: avgWristVisNow,
    });
    while (
      this.wristHistory.length > 0 &&
      tSec - this.wristHistory[0].tSec > 0.42
    ) {
      this.wristHistory.shift();
    }

    if (wristsTrackableNow) {
      this.wristTrailL.push({ x: lw.x, y: lw.y });
      this.wristTrailR.push({ x: rw.x, y: rw.y });
      if (this.wristTrailL.length > 9) this.wristTrailL.shift();
      if (this.wristTrailR.length > 9) this.wristTrailR.shift();
    } else {
      this.wristTrailL = [];
      this.wristTrailR = [];
    }

    this.debugDetail.slashCooldownMs = Math.round(this.slashCooldownTimer * 1000);

    if (!wristsTrackableNow) {
      this.debugDetail.bothMovingDown = false;
      this.debugDetail.vL = { x: 0, y: 0 };
      this.debugDetail.vR = { x: 0, y: 0 };
      return false;
    }

    const scale = Math.max(0.09, this.baseline.torsoHeight);

    // Scan lookback windows [65ms .. 240ms] and pick the strongest valid two-hand swing window
    // so both fast crisp swipes and broader diagonal arcs are captured at peak velocity.
    let bestRef: WristSample | null = null;
    let bestScore = -1;
    for (const s of this.wristHistory) {
      const dtCand = tSec - s.tSec;
      if (dtCand < 0.065 || dtCand > 0.24) continue;
      if (s.minVis < 0.18 || s.avgVis < 0.30) continue;

      const candDLx = (lw.x - s.lx) / scale;
      const candDLy = (lw.y - s.ly) / scale;
      const candDRx = (rw.x - s.rx) / scale;
      const candDRy = (rw.y - s.ry) / scale;
      const dispL = Math.hypot(candDLx, candDLy);
      const dispR = Math.hypot(candDRx, candDRy);
      if (dispL > 3.4 || dispR > 3.4) continue;

      const avgSpd = (dispL + dispR) / (2 * dtCand);
      if (avgSpd > bestScore) {
        bestScore = avgSpd;
        bestRef = s;
      }
    }

    if (!bestRef) {
      this.debugDetail.bothMovingDown = false;
      this.debugDetail.vL = { x: 0, y: 0 };
      this.debugDetail.vR = { x: 0, y: 0 };
      return false;
    }

    const dtWin = tSec - bestRef.tSec;
    const dLx = (lw.x - bestRef.lx) / scale;
    const dLy = (lw.y - bestRef.ly) / scale;
    const dRx = (rw.x - bestRef.rx) / scale;
    const dRy = (rw.y - bestRef.ry) / scale;

    const vLx = dLx / dtWin;
    const vLy = dLy / dtWin;
    const vRx = dRx / dtWin;
    const vRy = dRy / dtWin;

    const dispL = Math.hypot(dLx, dLy);
    const dispR = Math.hypot(dRx, dRy);
    const magL = Math.hypot(vLx, vLy);
    const magR = Math.hypot(vRx, vRy);
    const avgSpeed = (magL + magR) * 0.5;
    const minSpeed = Math.min(magL, magR);
    const avgDisp = (dispL + dispR) * 0.5;
    const minDisp = Math.min(dispL, dispR);
    const avgVx = (vLx + vRx) * 0.5;
    const avgVy = (vLy + vRy) * 0.5;
    const avgDx = (dLx + dRx) * 0.5;
    const avgDy = (dLy + dRy) * 0.5;

    const prevSep = (bestRef.rx - bestRef.lx) / scale;
    const nowSep = (rw.x - lw.x) / scale;
    const convergence = prevSep - nowSep;
    const cosSim = (vLx * vRx + vLy * vRy) / Math.max(1e-4, magL * magR);
    const dispCosSim = (dLx * dRx + dLy * dRy) / Math.max(1e-4, dispL * dispR);
    const wristGap = Math.hypot(lw.x - rw.x, lw.y - rw.y);
    const wristGapRatio =
      wristGap / Math.max(0.05, this.baseline.shoulderWidth);

    const invSens = 1 / clamp(config.slashSensitivity, 0.5, 2.0);
    const activeTwoHandSwing =
      avgSpeed >= 1.4 * invSens &&
      minSpeed >= 0.75 * invSens &&
      avgDisp >= 0.2 * invSens &&
      minDisp >= 0.11 * invSens &&
      avgVy >= -0.28 * invSens;

    this.debugDetail.dtWinMs = Math.round(dtWin * 1000);
    this.debugDetail.dL = { x: dLx, y: dLy };
    this.debugDetail.dR = { x: dRx, y: dRy };
    this.debugDetail.vL = { x: vLx, y: vLy };
    this.debugDetail.vR = { x: vRx, y: vRy };
    this.debugDetail.bothMovingDown = activeTwoHandSwing;
    this.debugDetail.wristSepPrev = prevSep;
    this.debugDetail.wristSepNow = nowSep;
    this.debugDetail.xConvergence = convergence;
    this.debugDetail.parallelCosSim = cosSim;
    this.debugDetail.wristGapRatio = wristGapRatio;

    // Track 2-hand swing attempts for near-miss diagnostics
    if (avgSpeed > 1.15 * invSens && avgVy > -0.2) {
      if (
        !this.slashAttemptPeak ||
        avgSpeed > this.slashAttemptPeak.peakSpeed
      ) {
        this.slashAttemptPeak = {
          fired: this.slashAttemptPeak?.fired ?? false,
          peakSpeed: avgSpeed,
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
    } else if (this.slashAttemptPeak && avgSpeed < 0.8) {
      if (!this.slashAttemptPeak.fired) {
        this.emitSlashNearMiss(nowMs, this.slashAttemptPeak);
      }
      this.slashAttemptPeak = null;
    }

    if (this.slashCooldownTimer > 0) {
      return activeTwoHandSwing;
    }

    // 1. Check THROW TOY SPRING: Inward X-Cross Slash (L moves right+down, R moves left+down)
    const isInwardXSlash =
      dLx > 0.15 * invSens &&
      vLx > 0.9 * invSens &&
      dRx < -0.15 * invSens &&
      vRx < -0.9 * invSens &&
      avgVy > 0.7 * invSens &&
      Math.min(vLy, vRy) > 0.18 * invSens &&
      prevSep > 0.24 &&
      convergence > 0.32 * invSens;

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

    // 2. Check MELEE (Paw Swipe): Parallel Diagonal OR Cross-Body Horizontal OR Grouped Downward Slash
    if (!activeTwoHandSwing) {
      return false;
    }

    const parallelAligned = cosSim >= 0.42 && dispCosSim >= 0.42;
    const handsGrouped = wristGapRatio < 2.55;
    const bothSweepLeft =
      avgVx <= -0.55 * invSens &&
      avgDx <= -0.13 * invSens &&
      vLx < -0.25 * invSens &&
      vRx < -0.25 * invSens;
    const bothSweepRight =
      avgVx >= 0.55 * invSens &&
      avgDx >= 0.13 * invSens &&
      vLx > 0.25 * invSens &&
      vRx > 0.25 * invSens;
    const validHorizontalOrDiag =
      (bothSweepLeft || bothSweepRight) &&
      (avgVy >= 0.28 * invSens || Math.abs(avgVx) >= 1.35 * invSens);

    const validGroupedChop =
      wristGapRatio < 1.4 &&
      cosSim >= 0.62 &&
      Math.abs(convergence) < 0.28 &&
      avgVy >= 1.6 * invSens &&
      avgDy >= 0.25 * invSens &&
      Math.min(vLy, vRy) >= 1.0 * invSens;

    if (parallelAligned && handsGrouped && (validHorizontalOrDiag || validGroupedChop)) {
      this.pendingMelee = true;
      this.pendingConfirm = true;
      this.slashCooldownTimer = 0.32;
      this.slashAimLockTimer = 0.18;
      if (this.slashAttemptPeak) this.slashAttemptPeak.fired = true;
      this.recordAction('MELEE', nowMs);
      const dirTag = bothSweepLeft
        ? 'R→L'
        : bothSweepRight
          ? 'L→R'
          : 'CHOP';
      this.pushDebugEvent(
        nowMs,
        'TRIGGER',
        'MELEE',
        `MELEE (${dirTag}) · v=(${avgVx.toFixed(1)},${avgVy >= 0 ? '+' : ''}${avgVy.toFixed(1)}) · cos=${cosSim.toFixed(2)} · gap=${wristGapRatio.toFixed(2)}x`
      );
      return true;
    }

    return activeTwoHandSwing;
  }

  private emitSlashNearMiss(nowMs: number, p: SlashAttemptPeak): void {
    const reqSpd = (1.4 * p.invSens).toFixed(2);
    const reqVx = (0.55 * p.invSens).toFixed(2);
    const reqConv = (0.32 * p.invSens).toFixed(2);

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
    if (p.vLx > 0.4 && p.vRx < -0.4) {
      let reason = `speed=${p.peakSpeed.toFixed(2)} (need >=${reqSpd})`;
      if (p.prevSep <= 0.24) {
        reason = `hands started too close (${p.prevSep.toFixed(2)} <= 0.24)`;
      } else if (p.xConvergence <= 0.32 * p.invSens) {
        reason = `X-convergence ${p.xConvergence.toFixed(2)} < ${reqConv} (cross hands wider)`;
      } else if (Math.min(p.vLx, -p.vRx) <= 0.9 * p.invSens) {
        reason = `inward X speed (${p.vLx.toFixed(1)}, ${p.vRx.toFixed(1)}) too slow`;
      }
      this.pushDebugEvent(
        nowMs,
        'NEAR_MISS',
        'DART',
        `NEAR-MISS DART · ${reason}`
      );
      return;
    }

    // Parallel swipe/slash attempt
    const avgVx = (p.vLx + p.vRx) * 0.5;
    let reason = `2D slash speed ${p.peakSpeed.toFixed(2)} < ${reqSpd}`;
    if (p.cosSim < 0.42) {
      reason = `hands not parallel (cos=${p.cosSim.toFixed(2)} < 0.42)`;
    } else if (p.wristGapRatio >= 2.55) {
      reason = `hands too far apart (${p.wristGapRatio.toFixed(2)}x >= 2.55x shoulder)`;
    } else if (Math.abs(avgVx) < 0.55 * p.invSens) {
      reason = `sweep more diagonally across body (|vX|=${Math.abs(avgVx).toFixed(2)} < ${reqVx}) or hold hands closer for vertical chop`;
    }
    this.pushDebugEvent(
      nowMs,
      'NEAR_MISS',
      'MELEE',
      `NEAR-MISS MELEE · ${reason}`
    );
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
      nowMs - this.lastTrackedMs < 650;

    if (!recentlyTracked) {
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
      meleePressed: this.pendingMelee,
      dartPressed: this.pendingDart,
    };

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
      nowMs - this.lastTrackedMs < 650;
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
