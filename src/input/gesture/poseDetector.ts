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
  POSE_LANDMARK.LEFT_SHOULDER,
  POSE_LANDMARK.RIGHT_SHOULDER,
  POSE_LANDMARK.LEFT_HIP,
  POSE_LANDMARK.RIGHT_HIP,
  POSE_LANDMARK.LEFT_WRIST,
  POSE_LANDMARK.RIGHT_WRIST,
  POSE_LANDMARK.LEFT_KNEE,
  POSE_LANDMARK.RIGHT_KNEE,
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
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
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
        minPoseDetectionConfidence: 0.48,
        minPosePresenceConfidence: 0.48,
        minTrackingConfidence: 0.48,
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
  }

  /**
   * Detects up to 2 full-body poses if a fresh webcam frame is ready.
   * Returns `{ updated: true, poses }` on new video frames, or `{ updated: false, poses }` otherwise.
   */
  public detectIfNewFrame(nowMs: number): {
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

    for (let i = 0; i < result.landmarks.length; i++) {
      const raw2d = result.landmarks[i];
      const raw3d = result.worldLandmarks[i];
      if (!raw2d || raw2d.length < 29) continue;

      const sample = this.toMirroredSample(raw2d, raw3d);
      if (sample.confidence >= 0.36) {
        samples.push(sample);
      }
    }

    this.cachedPoses = samples;

    // Update rolling 1-second inference FPS counter
    this.fpsFrameTimes.push(nowMs);
    while (this.fpsFrameTimes.length > 0 && nowMs - this.fpsFrameTimes[0] > 1000) {
      this.fpsFrameTimes.shift();
    }

    return { updated: true, poses: samples };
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
