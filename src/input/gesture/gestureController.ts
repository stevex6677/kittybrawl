import { PlayerControlFrame, PlayerId } from '../../types';
import { CameraOverlayRenderer } from './cameraOverlayRenderer';
import {
  ActiveZoneSplit,
  DEFAULT_GESTURE_CONFIG,
  GestureCameraStatus,
  GestureControlConfig,
  GestureDebugEvent,
  PlayerGestureSnapshot,
} from './gestureTypes';
import { PlayerGestureRecognizer } from './playerGestureRecognizer';
import { PlayerZoneAssigner } from './playerZoneAssigner';
import { PoseDetector, VideoDeviceOption } from './poseDetector';

export { DEFAULT_GESTURE_CONFIG };

const GESTURE_CONFIG_STORAGE_KEY = 'body_brawl_gesture_config_v8';
const PREV_GESTURE_CONFIG_STORAGE_KEY_V7 = 'body_brawl_gesture_config_v7';
const PREV_GESTURE_CONFIG_STORAGE_KEY_V6 = 'body_brawl_gesture_config_v6';
const PREV_GESTURE_CONFIG_STORAGE_KEY_V5 = 'body_brawl_gesture_config_v5';
const PREV_GESTURE_CONFIG_STORAGE_KEY = 'body_brawl_gesture_config_v4';
const LEGACY_GESTURE_CONFIG_STORAGE_KEY = 'dart_fu_gesture_config_v4';

function sanitizeGestureConfig(
  rawObj: Record<string, unknown>,
  fromLegacyStorage = false
): GestureControlConfig {
  let migratedLift =
    typeof rawObj.feetRaiseThresholdCm === 'number'
      ? rawObj.feetRaiseThresholdCm
      : typeof rawObj.minFootLiftCm === 'number'
        ? rawObj.minFootLiftCm
        : DEFAULT_GESTURE_CONFIG.feetRaiseThresholdCm;

  // Upgrade untouched legacy threshold defaults (15cm / 11cm / 4cm) to the 2cm casual-walk deadzone
  if (
    fromLegacyStorage &&
    (migratedLift === 15 || migratedLift === 11 || migratedLift === 4)
  ) {
    migratedLift = DEFAULT_GESTURE_CONFIG.feetRaiseThresholdCm;
  }

  const next: GestureControlConfig = { ...DEFAULT_GESTURE_CONFIG };
  for (const key of Object.keys(DEFAULT_GESTURE_CONFIG) as (keyof GestureControlConfig)[]) {
    if (key in rawObj && rawObj[key] !== undefined) {
      (next as unknown as Record<string, unknown>)[key] = rawObj[key];
    }
  }
  if (fromLegacyStorage && rawObj.moveGain === 125) {
    next.moveGain = DEFAULT_GESTURE_CONFIG.moveGain;
  }
  if (fromLegacyStorage && rawObj.walkExpo === 0.38) {
    next.walkExpo = DEFAULT_GESTURE_CONFIG.walkExpo;
  }
  next.feetRaiseThresholdCm = migratedLift;
  return next;
}

function loadGestureConfig(): GestureControlConfig {
  try {
    const v8Raw = localStorage.getItem(GESTURE_CONFIG_STORAGE_KEY);
    if (v8Raw) {
      return sanitizeGestureConfig(JSON.parse(v8Raw) as Record<string, unknown>, false);
    }
    const legacyRaw =
      localStorage.getItem(PREV_GESTURE_CONFIG_STORAGE_KEY_V7) ??
      localStorage.getItem(PREV_GESTURE_CONFIG_STORAGE_KEY_V6) ??
      localStorage.getItem(PREV_GESTURE_CONFIG_STORAGE_KEY_V5) ??
      localStorage.getItem(PREV_GESTURE_CONFIG_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_GESTURE_CONFIG_STORAGE_KEY);
    if (!legacyRaw) return { ...DEFAULT_GESTURE_CONFIG };
    const parsed = JSON.parse(legacyRaw) as Record<string, unknown>;
    return sanitizeGestureConfig(parsed, true);
  } catch {
    return { ...DEFAULT_GESTURE_CONFIG };
  }
}

function saveGestureConfig(cfg: GestureControlConfig): void {
  try {
    localStorage.setItem(GESTURE_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Coordinates webcam capture, 1P/2P camera zone splitting, per-player full-body gesture recognition,
 * and live preview rendering without splitting or altering the shared game arena.
 */
export class GestureController {
  private detector = new PoseDetector();
  private zoneAssigner = new PlayerZoneAssigner();
  private recognizers: [PlayerGestureRecognizer, PlayerGestureRecognizer] = [
    new PlayerGestureRecognizer(0),
    new PlayerGestureRecognizer(1),
  ];
  private overlayRenderer: CameraOverlayRenderer | null = null;

  private config: GestureControlConfig = loadGestureConfig();
  private status: GestureCameraStatus = { state: 'off' };
  private activeZoneSplit: ActiveZoneSplit = 'single';
  private zoneBounds: [[number, number], [number, number]] = [
    [0, 1],
    [0.5, 1],
  ];
  private activeDeviceId: string | undefined = undefined;
  private debugMode = false;
  private debugEventHistory: GestureDebugEvent[] = [];

  private statusListeners = new Set<(status: GestureCameraStatus) => void>();

  public setDebugMode(enabled: boolean): void {
    this.debugMode = enabled;
  }

  public isDebugMode(): boolean {
    return this.debugMode;
  }

  public getDebugEvents(): readonly GestureDebugEvent[] {
    return this.debugEventHistory;
  }

  public clearDebugEvents(): void {
    this.debugEventHistory = [];
  }

  public attachPreviewCanvas(canvas: HTMLCanvasElement): void {
    this.overlayRenderer = new CameraOverlayRenderer(canvas);
  }

  public onStatusChange(cb: (status: GestureCameraStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => this.statusListeners.delete(cb);
  }

  private setStatus(next: GestureCameraStatus): void {
    this.status = next;
    for (const cb of this.statusListeners) {
      cb(next);
    }
  }

  public getStatus(): GestureCameraStatus {
    return this.status;
  }

  public isActive(): boolean {
    return this.status.state === 'active';
  }

  public getConfig(): GestureControlConfig {
    return this.config;
  }

  public updateConfig(patch: Partial<GestureControlConfig>): GestureControlConfig {
    this.config = { ...this.config, ...patch };
    saveGestureConfig(this.config);
    return this.config;
  }

  public resetConfigToDefaults(): GestureControlConfig {
    this.config = { ...DEFAULT_GESTURE_CONFIG };
    saveGestureConfig(this.config);
    return this.config;
  }

  public async listCameras(): Promise<VideoDeviceOption[]> {
    return this.detector.listCameras();
  }

  public getActiveDeviceId(): string | undefined {
    return this.activeDeviceId;
  }

  public async enableCamera(deviceId?: string): Promise<void> {
    this.activeDeviceId = deviceId;
    this.setStatus({
      state: 'loading',
      message: 'Loading MediaPipe Pose & opening camera...',
    });

    try {
      await this.detector.startCamera(deviceId);
      this.zoneAssigner.reset();
      this.recognizers[0].resetAll();
      this.recognizers[1].resetAll();
      this.setStatus({
        state: 'active',
        fps: 0,
        zoneSplit: this.config.zoneMode === '2p' ? 'split' : 'single',
        detectedCount: 0,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to access webcam.';
      this.setStatus({ state: 'error', message: msg });
      throw err;
    }
  }

  public disableCamera(): void {
    this.detector.stopCamera();
    this.zoneAssigner.reset();
    this.recognizers[0].resetAll();
    this.recognizers[1].resetAll();
    this.setStatus({ state: 'off' });
  }

  public calibrateNeutralPose(): void {
    this.recognizers[0].triggerNeutralCalibration();
    this.recognizers[1].triggerNeutralCalibration();
  }

  /**
   * Called once per animation frame before polling InputManager.
   * Pose inference only executes when the webcam provides a fresh video frame (~30Hz).
   */
  public tick(nowMs: number): void {
    if (this.status.state === 'active') {
      const { updated, poses } = this.detector.detectIfNewFrame(
        nowMs,
        this.config.minPoseConfidence
      );
      if (updated) {
        const assigned = this.zoneAssigner.assign(
          poses,
          this.config.zoneMode,
          nowMs
        );
        this.activeZoneSplit = assigned.zoneSplit;
        this.zoneBounds = assigned.zoneBoundsByPlayer;
        const rejectReason = this.detector.getRecentRejectionReason(nowMs);

        this.recognizers[0].processPose(
          assigned.posesByPlayer[0],
          this.config,
          nowMs,
          rejectReason
        );
        this.recognizers[1].processPose(
          assigned.posesByPlayer[1],
          this.config,
          nowMs,
          rejectReason
        );

        const e0 = this.recognizers[0].drainDebugEvents();
        const e1 = this.recognizers[1].drainDebugEvents();
        if (e0.length > 0 || e1.length > 0) {
          this.debugEventHistory.push(...e0, ...e1);
          if (this.debugEventHistory.length > 80) {
            this.debugEventHistory.splice(0, this.debugEventHistory.length - 80);
          }
        }

        const detectedCount =
          (assigned.posesByPlayer[0] ? 1 : 0) +
          (assigned.posesByPlayer[1] ? 1 : 0);

        this.status = {
          state: 'active',
          fps: this.detector.getInferenceFps(),
          zoneSplit: this.activeZoneSplit,
          detectedCount,
        };
      }
    }

    if (this.overlayRenderer && this.status.state !== 'off') {
      this.overlayRenderer.render(
        this.detector.getVideoElement(),
        this.status,
        this.activeZoneSplit,
        this.getSnapshots(nowMs),
        nowMs,
        this.debugMode
      );
    }
  }

  public pollPlayerFrame = (playerId: PlayerId): PlayerControlFrame | null => {
    if (this.status.state !== 'active') return null;
    if (playerId === 1 && this.activeZoneSplit === 'single') {
      // In 1P camera mode, leave Player 2 unbound from camera so Keyboard/Gamepad controls P2
      return null;
    }
    return this.recognizers[playerId].pollControlFrame(performance.now());
  };

  /**
   * Allows starting the next round hands-free via a slash or forward lean after KO grace delay.
   */
  public pollConfirmGesture(allowConfirm: boolean): boolean {
    if (this.status.state !== 'active') return false;
    if (!allowConfirm) {
      this.recognizers[0].clearConfirmGesture();
      this.recognizers[1].clearConfirmGesture();
      return false;
    }
    const c0 = this.recognizers[0].consumeConfirmGesture();
    const c1 = this.recognizers[1].consumeConfirmGesture();
    return c0 || c1;
  }

  public getSnapshots(nowMs = performance.now()): [
    PlayerGestureSnapshot,
    PlayerGestureSnapshot,
  ] {
    return [
      this.recognizers[0].getSnapshot(this.zoneBounds[0], nowMs),
      this.recognizers[1].getSnapshot(this.zoneBounds[1], nowMs),
    ];
  }
}
