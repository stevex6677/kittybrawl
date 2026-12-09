import {
  FilesetResolver,
  Landmark,
  NormalizedLandmark,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { MirroredPoseSample, POSE_LANDMARK, PosePoint } from './gestureTypes';

const MODEL_FULL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const MODEL_LITE_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const CDN_WASM_FALLBACK =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';

const CORE_VISIBILITY_INDICES = [
  POSE_LANDMARK.NOSE,
  POSE_LANDMARK.LEFT_SHOULDER,
  POSE_LANDMARK.RIGHT_SHOULDER,
  POSE_LANDMARK.LEFT_HIP,
  POSE_LANDMARK.RIGHT_HIP,
];

export interface VideoDeviceOption {
  deviceId: string;
  label: string;
}

/**
 * Manages webcam video capture and MediaPipe PoseLandmarker (up to 2 poses, 2D + 3D world landmarks).
 * Runs inference strictly on new video frames so the 60/120Hz game loop stays smooth.
 */
export class PoseDetector {
  private landmarker: PoseLandmarker | null = null;
  private initPromise: Promise<void> | null = null;

  private video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  private lastTimestampMs = 0;

  private cachedPoses: MirroredPoseSample[] = [];
  private fpsFrameTimes: number[] = [];
  private lastRejectionReason: string | null = null;
  private lastRejectionTimeMs = -Infinity;

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.autoplay = true;
  }

  public getVideoElement(): HTMLVideoElement {
    return this.video;
  }

  public isStreaming(): boolean {
    return (
      this.stream !== null &&
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.video.videoWidth > 0
    );
  }

  public getInferenceFps(): number {
    return this.fpsFrameTimes.length;
  }

  public getRecentRejectionReason(nowMs: number): string | null {
    if (nowMs - this.lastRejectionTimeMs <= 1200) {
      return this.lastRejectionReason;
    }
    return null;
  }

  public async listCameras(): Promise<VideoDeviceOption[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  public async ensureModelLoaded(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.loadLandmarkerInternal();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async loadLandmarkerInternal(): Promise<void> {
    let wasmFileset = {
      wasmLoaderPath: wasmLoaderUrl,
      wasmBinaryPath: wasmBinaryUrl,
    };

    try {
      this.landmarker = await PoseLandmarker.createFromOptions(wasmFileset, {
        baseOptions: {
          modelAssetPath: MODEL_FULL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 2,
        minPoseDetectionConfidence: 0.6,
        minPosePresenceConfidence: 0.6,
        minTrackingConfidence: 0.58,
      });
      return;
    } catch {
      // Fallback to CDN wasm + CPU/Lite model if WebGL GPU delegate or local wasm URL fails
      wasmFileset = await FilesetResolver.forVisionTasks(CDN_WASM_FALLBACK);
      this.landmarker = await PoseLandmarker.createFromOptions(wasmFileset, {
        baseOptions: {
          modelAssetPath: MODEL_LITE_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 2,
        minPoseDetectionConfidence: 0.58,
        minPosePresenceConfidence: 0.58,
        minTrackingConfidence: 0.56,
      });
    }
  }

  public async startCamera(deviceId?: string): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Webcam API (getUserMedia) is unavailable in this browser.');
    }

    await this.ensureModelLoaded();
    this.stopCamera();

    const videoConstraints: MediaTrackConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 60 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
    };

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false,
    });

    this.video.srcObject = this.stream;
    await this.video.play();
    this.lastVideoTime = -1;
    this.cachedPoses = [];
    this.fpsFrameTimes = [];
    this.lastRejectionReason = null;
    this.lastRejectionTimeMs = -Infinity;
  }

  public stopCamera(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
    this.lastVideoTime = -1;
    this.cachedPoses = [];
    this.fpsFrameTimes = [];
    this.lastRejectionReason = null;
    this.lastRejectionTimeMs = -Infinity;
  }

  /**
   * Detects up to 2 full-body poses if a fresh webcam frame is ready.
   * Applies per-joint torso visibility and anatomical human-proportion checks
   * to reject empty-room background hallucinations.
   */
  public detectIfNewFrame(
    nowMs: number,
    minPoseConfidence = 0.65
  ): {
    updated: boolean;
    poses: MirroredPoseSample[];
  } {
    if (!this.landmarker || !this.isStreaming()) {
      return { updated: false, poses: [] };
    }

    const currentVideoTime = this.video.currentTime;
    if (currentVideoTime === this.lastVideoTime) {
      return { updated: false, poses: this.cachedPoses };
    }
    this.lastVideoTime = currentVideoTime;

    // Enforce strictly monotonic timestamp required by MediaPipe VIDEO runner
    const ts = Math.max(this.lastTimestampMs + 1, Math.floor(nowMs));
    this.lastTimestampMs = ts;

    const result = this.landmarker.detectForVideo(this.video, ts);
    const samples: MirroredPoseSample[] = [];
    let frameRejectReason: string | null = null;

    for (let i = 0; i < result.landmarks.length; i++) {
      const raw2d = result.landmarks[i];
      const raw3d = result.worldLandmarks[i];
      if (!raw2d || raw2d.length < 29) continue;

      const sample = this.toMirroredSample(raw2d, raw3d);
      const rejectReason = this.validateHumanPoseSample(sample, minPoseConfidence);
      if (rejectReason === null) {
        samples.push(sample);
      } else {
        frameRejectReason = rejectReason;
      }
    }

    if (samples.length === 0 && frameRejectReason !== null) {
      this.lastRejectionReason = frameRejectReason;
      this.lastRejectionTimeMs = nowMs;
    } else if (samples.length > 0) {
      this.lastRejectionReason = null;
    }

    this.cachedPoses = samples;

    // Update rolling 1-second inference FPS counter
    this.fpsFrameTimes.push(nowMs);
    while (this.fpsFrameTimes.length > 0 && nowMs - this.fpsFrameTimes[0] > 1000) {
      this.fpsFrameTimes.shift();
    }

    return { updated: true, poses: samples };
  }

  /**
   * Validates that a MediaPipe candidate actually matches an upright human body
   * rather than furniture, doorways, monitors, or wall edges.
   * Returns `null` when valid, or a short diagnostic reason string when rejected.
   */
  private validateHumanPoseSample(
    sample: MirroredPoseSample,
    minPoseConfidence: number
  ): string | null {
    const lms = sample.landmarks;
    const nose = lms[POSE_LANDMARK.NOSE];
    const ls = lms[POSE_LANDMARK.LEFT_SHOULDER];
    const rs = lms[POSE_LANDMARK.RIGHT_SHOULDER];
    const lh = lms[POSE_LANDMARK.LEFT_HIP];
    const rh = lms[POSE_LANDMARK.RIGHT_HIP];
    const lk = lms[POSE_LANDMARK.LEFT_KNEE];
    const rk = lms[POSE_LANDMARK.RIGHT_KNEE];
    const la = lms[POSE_LANDMARK.LEFT_ANKLE];
    const ra = lms[POSE_LANDMARK.RIGHT_ANKLE];

    if (!nose || !ls || !rs || !lh || !rh) {
      return 'MissingTorsoKeypoints';
    }

    const reqConf = Math.max(0.45, Math.min(0.88, minPoseConfidence));
    const minShoulderVis = Math.min(ls.visibility, rs.visibility);
    const minHipVis = Math.min(lh.visibility, rh.visibility);
    const torsoAvgVis =
      (nose.visibility +
        ls.visibility +
        rs.visibility +
        lh.visibility +
        rh.visibility) /
      5;

    // 1. Per-joint torso & head visibility gate
    if (torsoAvgVis < reqConf) {
      return `LowTorsoConf (${Math.round(torsoAvgVis * 100)}% < ${Math.round(reqConf * 100)}%)`;
    }
    if (minShoulderVis < Math.max(0.45, reqConf - 0.1)) {
      return `LowShoulderVis (${Math.round(minShoulderVis * 100)}%)`;
    }
    if (minHipVis < Math.max(0.4, reqConf - 0.15)) {
      return `LowHipVis (${Math.round(minHipVis * 100)}%)`;
    }
    if (nose.visibility < Math.max(0.4, reqConf - 0.16)) {
      return `LowHeadVis (${Math.round(nose.visibility * 100)}%)`;
    }
    if (sample.confidence < Math.max(0.44, reqConf - 0.12)) {
      return `LowBodyConf (${Math.round(sample.confidence * 100)}%)`;
    }

    // 2. Anatomical geometry & framing sanity checks
    const shoulderMidX = (ls.x + rs.x) * 0.5;
    const shoulderMidY = (ls.y + rs.y) * 0.5;
    const hipMidX = (lh.x + rh.x) * 0.5;
    const hipMidY = (lh.y + rh.y) * 0.5;

    if (
      sample.torsoCenterX < 0.03 ||
      sample.torsoCenterX > 0.97 ||
      shoulderMidY < 0.02 ||
      shoulderMidY > 0.88 ||
      hipMidY < 0.12 ||
      hipMidY > 0.97
    ) {
      return 'OutOfFrameEdge';
    }

    // Head must sit above shoulders (allow slight overlap when shrugging / raising arms overhead for a slash)
    if (nose.y >= shoulderMidY + 0.035) {
      return 'Anatomy (HeadBelowShoulders)';
    }
    if (hipMidY <= shoulderMidY + 0.055) {
      return 'Anatomy (CollapsedSpine)';
    }

    const shoulderWidth = Math.hypot(ls.x - rs.x, ls.y - rs.y);
    const torsoHeight = Math.hypot(
      hipMidX - shoulderMidX,
      hipMidY - shoulderMidY
    );
    if (torsoHeight < 0.09 || torsoHeight > 0.64) {
      return `Anatomy (TorsoSize ${torsoHeight.toFixed(2)})`;
    }
    if (shoulderWidth < 0.055 || shoulderWidth > 0.54) {
      return `Anatomy (ShoulderW ${shoulderWidth.toFixed(2)})`;
    }

    const torsoAspect = torsoHeight / shoulderWidth;
    if (torsoAspect < 0.58 || torsoAspect > 3.0) {
      return `Anatomy (Aspect ${torsoAspect.toFixed(2)})`;
    }

    // When lower body joints claim visibility, check the planted (lower) leg ordering
    // so high-knee marching/running steps never trigger false KneesAboveHips rejections.
    if (lk && rk && lk.visibility > 0.45 && rk.visibility > 0.45) {
      const plantedKneeY = Math.max(lk.y, rk.y);
      if (plantedKneeY <= hipMidY + 0.025) {
        return 'Anatomy (KneesAboveHips)';
      }
      if (la && ra && la.visibility > 0.45 && ra.visibility > 0.45) {
        const plantedAnkleY = Math.max(la.y, ra.y);
        if (plantedAnkleY <= plantedKneeY + 0.015) {
          return 'Anatomy (AnklesAboveKnees)';
        }
      }
    }

    return null;
  }

  private toMirroredSample(
    raw2d: NormalizedLandmark[],
    raw3d: Landmark[] | undefined
  ): MirroredPoseSample {
    const landmarks: PosePoint[] = raw2d.map((lm) => ({
      x: 1 - lm.x, // Mirror horizontally so physical left is 0..0.5 and physical right is 0.5..1
      y: lm.y,
      z: lm.z,
      visibility: lm.visibility ?? 0.5,
    }));

    const worldLandmarks: PosePoint[] =
      raw3d && raw3d.length === raw2d.length
        ? raw3d.map((lm) => ({
            x: -lm.x, // Mirror X in metric world coordinates to match selfie orientation
            y: lm.y,
            z: lm.z,
            visibility: lm.visibility ?? 0.5,
          }))
        : landmarks.map((lm) => ({ ...lm }));

    const ls = landmarks[POSE_LANDMARK.LEFT_SHOULDER];
    const rs = landmarks[POSE_LANDMARK.RIGHT_SHOULDER];
    const lh = landmarks[POSE_LANDMARK.LEFT_HIP];
    const rh = landmarks[POSE_LANDMARK.RIGHT_HIP];

    const torsoCenterX = (ls.x + rs.x + lh.x + rh.x) * 0.25;

    let visSum = 0;
    for (const idx of CORE_VISIBILITY_INDICES) {
      visSum += landmarks[idx]?.visibility ?? 0;
    }
    const confidence = visSum / CORE_VISIBILITY_INDICES.length;

    return {
      landmarks,
      worldLandmarks,
      torsoCenterX,
      confidence,
    };
  }
}
