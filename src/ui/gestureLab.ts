import { GESTURE_CONTROL_ENABLED } from '../config';
import { GameEngine } from '../engine';
import {
  CameraZoneMode,
  DebugLabTab,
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
} from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { PlayerId } from '../types';
import { AutosavePill } from './autosavePill';
import { byId, createSliderRow, createSyncedBadge, formatStepValue } from './dom';
import { GameSettings } from './gameSettings';
import { GameNumericKey } from './settingSpecs';
import { GESTURE_TUNING_GROUPS, GestureSliderSpec, TuningGroupId } from './gestureTuningSpecs';
import { PLAYER_IDS } from './players';

type GestureSnapshots = ReturnType<GestureController['getSnapshots']>;

export interface GestureLabHooks {
  isMenuOpen: () => boolean;
  isModalOpen: () => boolean;
  closeMenu: () => void;
  /** Gesture status or rotate mode changed (How to Play lists gesture controls). */
  onHintsChanged: () => void;
}

/** Live per-player meters in the dock (`#gesture-p1-card` …). */
interface GestureMeterCard {
  card: HTMLElement;
  state: HTMLElement;
  walk: HTMLElement;
  squat: HTMLElement;
  lean: HTMLElement;
}

function queryMeterCard(id: PlayerId): GestureMeterCard {
  const p = `p${id + 1}`;
  return {
    card: byId(`gesture-${p}-card`),
    state: byId(`gesture-${p}-state`),
    walk: byId(`g-${p}-walk`),
    squat: byId(`g-${p}-squat`),
    lean: byId(`g-${p}-lean`),
  };
}

function formatLeanReadout(deg: number, angVel: number): string {
  const rounded = Math.round(deg);
  if (Math.abs(angVel) < 0.08) return `${rounded}°`;
  return rounded < 0 ? `${rounded}° ↺` : `+${rounded}° ↻`;
}

/**
 * Webcam gesture-control side dock: camera preview & status, per-player meters,
 * and the Tune & Lab section (gesture thresholds/curves, practice bot, live diagnostics).
 * Only shown when GESTURE_CONTROL_ENABLED.
 */
export class GestureLab {
  private readonly debugPanel: GestureDebugPanel;
  private labState: PersistedDebugLabState = loadDebugLabState();
  private walkChart: WalkCurveChart | null = null;
  private wheelChart: WheelCurveChart | null = null;
  /** Mirrored game-setting sliders inside the tuning groups (kept in sync with Game Settings). */
  private gameSliders = new Map<
    GameNumericKey,
    { slider: HTMLInputElement; valSpan: HTMLElement; format: (v: number) => string }
  >();
  private groupBadges = new Map<TuningGroupId, HTMLElement>();
  private readonly meterCards = PLAYER_IDS.map(queryMeterCard);

  private readonly dock = byId('gesture-dock');
  private readonly debugSection = byId('gesture-debug-section');
  private readonly btnHudToggle = byId<HTMLButtonElement>('btn-gesture');
  private readonly btnMenuGesture = byId<HTMLButtonElement>('btn-menu-gesture');
  private readonly btnMenuDebugLab = byId<HTMLButtonElement>('btn-menu-debug-lab');
  private readonly btnLabToggle = byId<HTMLButtonElement>('btn-gesture-debug-toggle');
  private readonly btnLabTabTune = byId<HTMLButtonElement>('btn-lab-tab-tune');
  private readonly btnLabTabDiagnostics = byId<HTMLButtonElement>('btn-lab-tab-diagnostics');
  private readonly labPanelTune = byId('lab-panel-tune');
  private readonly labPanelDiagnostics = byId('lab-panel-diagnostics');
  private readonly btnResetGestureTuning = byId<HTMLButtonElement>('btn-reset-gesture-tuning');
  private readonly debugInspectSelect = byId<HTMLSelectElement>('debug-inspect-player');
  private readonly btnDebugFreeze = byId<HTMLButtonElement>('btn-debug-freeze');
  private readonly btnDebugCopy = byId<HTMLButtonElement>('btn-debug-copy');
  private readonly btnDebugClear = byId<HTMLButtonElement>('btn-debug-clear');
  private readonly debugBotSelect = byId<HTMLSelectElement>('debug-p2-bot');
  private readonly debugInfiniteHpCheck = byId<HTMLInputElement>('debug-infinite-hp');
  private readonly debugFastCdCheck = byId<HTMLInputElement>('debug-fast-cd');
  private readonly statusPill = byId('gesture-status-pill');
  private readonly btnPower = byId<HTMLButtonElement>('btn-gesture-toggle-power');
  private readonly rotateSelect = byId<HTMLSelectElement>('gesture-rotate-mode');
  private readonly zoneSelect = byId<HTMLSelectElement>('gesture-zone-mode');
  private readonly cameraSelect = byId<HTMLSelectElement>('gesture-camera-select');
  private readonly btnCalibrate = byId<HTMLButtonElement>('btn-gesture-calibrate');
  private readonly legendMove = byId('gesture-legend-move');
  private readonly legendRotate = byId('gesture-legend-rotate');
  private readonly tuningBody = byId('gesture-tuning-body');

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly gesture: GestureController,
    private readonly sandbox: PracticeSandbox,
    private readonly settings: GameSettings,
    private readonly autosave: AutosavePill,
    private readonly hooks: GestureLabHooks
  ) {
    // Keep gesture moveSpeedMax synced with GameConfig on boot without rewriting disk
    this.gesture.updateConfig({ moveSpeedMax: this.engine.config.maxSpeed }, { persist: false });
    this.debugPanel = new GestureDebugPanel(
      gesture,
      byId<HTMLCanvasElement>('gesture-oscilloscope-canvas'),
      byId('gesture-debug-matrix'),
      byId('gesture-debug-log'),
      () => this.engine.config.maxSpeed
    );
    settings.onChange(() => this.syncGameSettingControls());

    this.initGestureDock();
    this.initDebugLab();
    this.syncGestureFeatureVisibility();
    if (GESTURE_CONTROL_ENABLED) {
      this.restorePersistedDebugLabSession();
    }
  }

  /** Settings-modal callout: open the Tune tab of the lab. */
  openTuning(): void {
    this.openGestureLab('tune', false);
  }

  /** Applies a gesture config reloaded from config/settings.json. */
  applyExternalConfig(external: Record<string, unknown> | undefined, prevRotateMode: RotateGestureMode): void {
    const next = this.gesture.applyExternalConfig(
      external ?? this.gesture.getConfig(),
      this.engine.config.maxSpeed
    );
    this.zoneSelect.value = next.zoneMode;
    this.rotateSelect.value = next.rotateMode;
    if (external || next.rotateMode !== prevRotateMode) {
      this.renderTuningSliders();
    }
  }

  /** Per-frame: status pill, live meters, oscilloscope and live dots on the curve charts. */
  update(): void {
    const status = this.gesture.getStatus();
    const snaps = this.gesture.getSnapshots();
    if (status.state === 'active') {
      this.syncGestureStatusControls();
      this.updateMeterCards(status.zoneSplit, snaps);
    }
    const dockVisible = !this.dock.classList.contains('hidden');
    const labOpen = dockVisible && this.gesture.isDebugMode();
    const diagVisible = labOpen && this.labState.activeTab === 'diagnostics';
    const tuneVisible = labOpen && this.labState.activeTab === 'tune';

    this.debugPanel.update(performance.now(), diagVisible);
    if (!tuneVisible) return;

    const inspected = snaps[this.debugPanel.getInspectedPlayer()];
    // Live operating-point dot on the Walk Speed Curve chart
    this.walkChart?.render({
      stepFrequencyHz: inspected.stepFrequency,
      moveSpeed: inspected.moveSpeed,
      tracked: inspected.tracked,
    });
    // Live operating-point dot on the FPV Rate Curve chart
    this.wheelChart?.render(
      inspected.tracked
        ? {
            angleDeg: inspected.debug.wheelAngleDeg,
            angularVelocityRad: inspected.angularVelocity,
            engaged: inspected.debug.wheelEngaged,
          }
        : null
    );
  }

  /** Game settings changed elsewhere: update mirrored sliders, badges, legend and walk chart in place. */
  private syncGameSettingControls(): void {
    const cfg = this.engine.config;
    for (const [key, b] of this.gameSliders) {
      b.slider.value = String(cfg[key]);
      b.valSpan.textContent = b.format(cfg[key]);
    }
    this.syncTuningGroupBadges();
    this.syncRotateModeLegend();
    this.walkChart?.render();
  }

  private persistDebugLab(patch: Partial<PersistedDebugLabState> = {}): void {
    this.labState = {
      ...this.labState,
      ...patch,
      openGroups: {
        ...this.labState.openGroups,
        ...(patch.openGroups ?? {}),
      },
    };
    saveDebugLabState(this.labState);
  }

  private restorePersistedDebugLabSession(): void {
    // Restore saved sandbox & inspected player state
    this.sandbox.state.botMode = this.labState.botMode;
    this.sandbox.state.infiniteHp = this.labState.infiniteHp;
    this.sandbox.state.fastCooldowns = this.labState.fastCooldowns;
    this.debugBotSelect.value = this.labState.botMode;
    this.debugInfiniteHpCheck.checked = this.labState.infiniteHp;
    this.debugFastCdCheck.checked = this.labState.fastCooldowns;

    this.debugPanel.setInspectedPlayer(this.labState.inspectedPlayer);
    this.debugInspectSelect.value = String(this.labState.inspectedPlayer);
    this.setLabTab(this.labState.activeTab, false);

    if (this.labState.dockOpen || this.labState.debugEnabled) {
      this.dock.classList.remove('hidden');
    }
    if (this.labState.debugEnabled) {
      this.applyDebugModeUI(true, false);
    }
    if (this.labState.cameraWasEnabled) {
      void this.startGestureCamera(this.labState.preferredDeviceId);
    }
  }

  private syncGestureFeatureVisibility(): void {
    const show = GESTURE_CONTROL_ENABLED;
    this.btnHudToggle.classList.toggle('hidden', !show);
    this.btnMenuGesture.classList.toggle('hidden', !show);
    this.btnMenuDebugLab.classList.toggle('hidden', !show);
    if (!show) {
      this.dock.classList.add('hidden');
    }
  }

  private toggleGestureToolbarAction(): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    const dockHidden = this.dock.classList.contains('hidden');
    if (!this.gesture.isActive()) {
      this.dock.classList.remove('hidden');
      this.persistDebugLab({ dockOpen: true, cameraWasEnabled: true });
      void this.startGestureCamera(
        this.labState.preferredDeviceId || this.gesture.getActiveDeviceId()
      );
    } else if (dockHidden) {
      this.dock.classList.remove('hidden');
      this.persistDebugLab({ dockOpen: true });
      this.syncGestureStatusControls();
    } else {
      this.gesture.disableCamera();
      this.dock.classList.add('hidden');
      this.persistDebugLab({ dockOpen: false, cameraWasEnabled: false });
      this.syncGestureStatusControls();
    }
  }

  private openGestureLab(tab?: DebugLabTab, startCamIfOff = false): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    this.dock.classList.remove('hidden');
    this.applyDebugModeUI(true);
    if (tab) {
      this.setLabTab(tab);
    } else {
      this.setLabTab(this.labState.activeTab, false);
    }
    if (startCamIfOff && !this.gesture.isActive()) {
      this.persistDebugLab({ cameraWasEnabled: true });
      void this.startGestureCamera(
        this.labState.preferredDeviceId || this.gesture.getActiveDeviceId()
      );
    }
  }

  private toggleMenuDebugLabAction(): void {
    if (!GESTURE_CONTROL_ENABLED) return;
    const dockVisible = !this.dock.classList.contains('hidden');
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
      this.labState = { ...this.labState, activeTab: tab };
      saveDebugLabState(this.labState);
    }

    if (isTune) {
      requestAnimationFrame(() => {
        this.walkChart?.render();
        this.wheelChart?.render();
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

    this.rotateSelect.value = this.gesture.getConfig().rotateMode;
    this.syncRotateModeLegend();

    this.rotateSelect.addEventListener('change', () => {
      this.setRotateMode(this.rotateSelect.value as RotateGestureMode);
      this.rotateSelect.blur();
    });

    this.zoneSelect.value = this.gesture.getConfig().zoneMode;
    this.zoneSelect.addEventListener('change', () => {
      this.gesture.updateConfig(
        {
          zoneMode: this.zoneSelect.value as CameraZoneMode,
        },
        { immediate: true }
      );
      this.autosave.flash();
      this.zoneSelect.blur();
    });

    this.cameraSelect.addEventListener('change', () => {
      const devId = this.cameraSelect.value || undefined;
      this.persistDebugLab({ preferredDeviceId: devId });
      this.cameraSelect.blur();
      if (this.gesture.isActive()) {
        void this.startGestureCamera(devId);
      }
    });

    this.btnHudToggle.addEventListener('click', () => {
      this.btnHudToggle.blur();
      this.toggleGestureToolbarAction();
    });

    this.btnMenuGesture.addEventListener('click', () => {
      this.btnMenuGesture.blur();
      this.toggleGestureToolbarAction();
      if (this.hooks.isMenuOpen()) this.hooks.closeMenu();
    });

    this.btnPower.addEventListener('click', () => {
      this.btnPower.blur();
      if (this.gesture.isActive()) {
        this.gesture.disableCamera();
        this.persistDebugLab({ cameraWasEnabled: false });
      } else {
        const devId =
          this.cameraSelect.value ||
          this.labState.preferredDeviceId ||
          this.gesture.getActiveDeviceId();
        this.persistDebugLab({
          cameraWasEnabled: true,
          preferredDeviceId: devId,
        });
        void this.startGestureCamera(devId);
      }
    });

    byId('btn-gesture-hide').addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.dock.classList.add('hidden');
      this.persistDebugLab({ dockOpen: false });
      this.syncGestureStatusControls();
    });

    this.btnCalibrate.addEventListener('click', () => {
      this.btnCalibrate.blur();
      this.gesture.calibrateNeutralPose();
      const prevText = this.btnCalibrate.textContent;
      this.btnCalibrate.textContent = 'Calibrated!';
      window.setTimeout(() => {
        this.btnCalibrate.textContent = prevText || 'Calibrate Upright';
      }, 900);
    });

    this.gesture.onStatusChange(() => {
      this.syncGestureStatusControls();
      this.hooks.onHintsChanged();
    });

    this.renderTuningSliders();
  }

  private applyDebugModeUI(enabled: boolean, persist = true): void {
    this.gesture.setDebugMode(enabled);
    this.dock.classList.toggle('debug-expanded', enabled);
    this.debugSection.classList.toggle('hidden', !enabled);

    this.btnMenuDebugLab.classList.toggle('active', enabled);
    this.btnMenuDebugLab.textContent = enabled ? 'Gesture Tuning & Lab: ON' : 'Gesture Tuning & Lab';

    this.btnLabToggle.classList.toggle('active', enabled);
    this.btnLabToggle.textContent = enabled
      ? 'Lab: ON'
      : 'Tune & Lab';

    if (enabled) {
      this.renderTuningSliders();
      this.setLabTab(this.labState.activeTab, false);
    }
    if (persist) {
      this.persistDebugLab({
        debugEnabled: enabled,
        ...(enabled ? { dockOpen: true } : {}),
      });
    }
  }

  private initDebugLab(): void {
    this.btnMenuDebugLab.addEventListener('click', () => {
      this.btnMenuDebugLab.blur();
      this.toggleMenuDebugLabAction();
      if (this.hooks.isMenuOpen()) this.hooks.closeMenu();
    });

    this.btnLabToggle.addEventListener('click', () => {
      this.btnLabToggle.blur();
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
        this.dock.classList.contains('hidden') ||
        this.labState.activeTab !== 'diagnostics' ||
        this.hooks.isMenuOpen() ||
        this.hooks.isModalOpen() ||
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
      this.cameraSelect.classList.add('hidden');
      return;
    }
    this.cameraSelect.innerHTML = '';
    for (const c of cams) {
      const opt = document.createElement('option');
      opt.value = c.deviceId;
      opt.textContent = c.label;
      this.cameraSelect.appendChild(opt);
    }
    if (this.gesture.getActiveDeviceId()) {
      this.cameraSelect.value = this.gesture.getActiveDeviceId()!;
    }
    this.cameraSelect.classList.remove('hidden');
  }

  private syncGestureStatusControls(): void {
    const st = this.gesture.getStatus();
    const setGestureButtons = (text: string, active: boolean) => {
      this.btnHudToggle.classList.toggle('active', active);
      this.btnHudToggle.textContent = text;
      this.btnMenuGesture.classList.toggle('active', active);
      this.btnMenuGesture.textContent = text;
    };

    if (st.state === 'active') {
      const dockHidden = this.dock.classList.contains('hidden');
      const modeTag = st.zoneSplit === 'split' ? '2P Split' : '1P';
      const labelTag = dockHidden ? `${modeTag} · Show` : modeTag;
      setGestureButtons(`Gesture Cam: ON (${labelTag})`, true);
      this.btnPower.textContent = 'Disable Camera';
      this.btnPower.classList.remove('btn-primary');
      this.statusPill.className = 'gesture-status-pill active';
      this.statusPill.textContent = `${st.fps} FPS · ${
        st.zoneSplit === 'split' ? '2P Half Split' : '1P Full Zone'
      }`;
    } else if (st.state === 'loading') {
      setGestureButtons('Gesture Cam: Loading...', false);
      this.btnPower.textContent = 'Starting...';
      this.statusPill.className = 'gesture-status-pill';
      this.statusPill.textContent = 'Loading...';
    } else if (st.state === 'error') {
      setGestureButtons('Gesture Cam: Error', false);
      this.btnPower.textContent = 'Retry Camera';
      this.btnPower.classList.add('btn-primary');
      this.statusPill.className = 'gesture-status-pill error';
      this.statusPill.textContent = 'Error';
    } else {
      setGestureButtons('Gesture Cam: OFF', false);
      this.btnPower.textContent = 'Enable Camera';
      this.btnPower.classList.add('btn-primary');
      this.statusPill.className = 'gesture-status-pill';
      this.statusPill.textContent = 'Off';
    }
  }

  private setRotateMode(mode: RotateGestureMode): void {
    this.gesture.updateConfig({ rotateMode: mode }, { immediate: true });
    this.rotateSelect.value = mode;
    this.autosave.flash();
    this.syncRotateModeLegend();
    this.hooks.onHintsChanged();
    this.renderTuningSliders();
  }

  private syncTuningGroupBadges(): void {
    for (const [groupId, badgeEl] of this.groupBadges) {
      badgeEl.textContent = this.getGroupSummaryText(groupId);
    }
  }

  private resetGestureTuningToDefaults(): void {
    const fresh = this.gesture.resetConfigToDefaults(
      this.engine.config.maxSpeed
    );
    this.zoneSelect.value = fresh.zoneMode;
    this.rotateSelect.value = fresh.rotateMode;
    this.autosave.flash();
    this.syncRotateModeLegend();
    this.hooks.onHintsChanged();
    this.renderTuningSliders();
  }

  private formatGestureSpecVal(v: number, spec: GestureSliderSpec): string {
    const base = formatStepValue(v, spec.step, spec.unit);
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

  private renderTuningSliders(): void {
    this.tuningBody.innerHTML = '';
    this.walkChart = null;
    this.wheelChart = null;
    this.gameSliders.clear();
    this.groupBadges.clear();

    const cfg = this.gesture.getConfig();

    for (const group of GESTURE_TUNING_GROUPS) {
      const details = document.createElement('details');
      details.className = 'tuning-group-card';
      details.open = this.labState.openGroups[group.id] ?? true;

      const summary = document.createElement('summary');
      summary.className = 'tuning-group-summary';

      const titleWrap = document.createElement('span');
      titleWrap.className = 'tuning-group-title';
      titleWrap.innerHTML = `<span class="tuning-group-chevron">▶</span><span>${group.title}</span>`;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'tuning-group-badge';
      badgeSpan.textContent = this.getGroupSummaryText(group.id);
      this.groupBadges.set(group.id, badgeSpan);

      summary.append(titleWrap, badgeSpan);
      details.appendChild(summary);

      details.addEventListener('toggle', () => {
        this.persistDebugLab({
          openGroups: { [group.id]: details.open },
        });
        if (details.open && group.id === 'walking') {
          requestAnimationFrame(() => this.walkChart?.render());
        }
        if (details.open && group.id === 'steering') {
          requestAnimationFrame(() => this.wheelChart?.render());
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

        this.walkChart = new WalkCurveChart(
          cnv,
          () => this.gesture.getConfig(),
          (nextGain) => {
            this.gesture.updateConfig({ moveGain: nextGain });
            this.autosave.flash();
            this.syncRotateModeLegend();
            badgeSpan.textContent = this.getGroupSummaryText('walking');
            if (gainSliderInput && gainValSpan) {
              gainSliderInput.value = String(nextGain);
              gainValSpan.textContent = `${Math.round(nextGain)} px/s`;
            }
            this.walkChart?.render();
          }
        );
        requestAnimationFrame(() => this.walkChart?.render());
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

          this.wheelChart = new WheelCurveChart(
            cnv,
            () => this.gesture.getConfig(),
            (nextExpo) => {
              this.gesture.updateConfig({ wheelExpo: nextExpo });
              this.autosave.flash();
              badgeSpan.textContent = this.getGroupSummaryText('steering');
              if (expoSliderInput && expoValSpan) {
                expoSliderInput.value = String(nextExpo);
                expoValSpan.textContent = nextExpo.toFixed(2);
              }
              this.wheelChart?.render();
            }
          );
          requestAnimationFrame(() => this.wheelChart?.render());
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

        if (spec.source === 'gesture') {
          const curVal = this.gesture.getConfig()[spec.key];
          const row = createSliderRow(spec.label, spec, curVal, this.formatGestureSpecVal(curVal, spec));
          const { slider, valSpan } = row;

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
            this.autosave.flash();
            this.syncRotateModeLegend();
            badgeSpan.textContent = this.getGroupSummaryText(group.id);
            this.walkChart?.render();
            this.wheelChart?.render();
          });
          content.appendChild(row.item);
        } else {
          const curVal = this.engine.config[spec.key];
          const format = (v: number) => formatStepValue(v, spec.step, spec.unit);
          const row = createSliderRow(spec.label, spec, curVal, format(curVal));
          if (spec.syncedWithSettings) row.nameWrap.appendChild(createSyncedBadge());
          this.gameSliders.set(spec.key, { slider: row.slider, valSpan: row.valSpan, format });
          row.slider.addEventListener('input', () => {
            this.settings.setNumber(spec.key, parseFloat(row.slider.value));
          });
          content.appendChild(row.item);
        }
      }

      details.appendChild(content);
      this.tuningBody.appendChild(details);
    }
  }

  private syncRotateModeLegend(): void {
    const gcfg = this.gesture.getConfig();
    const maxSpd = Math.round(this.engine.config.maxSpeed);
    const gain = Math.round(gcfg.moveGain);
    this.legendMove.innerHTML = `<strong>Move:</strong> Walk / jog (speed ∝ freq × lift · dz ${gcfg.feetRaiseThresholdCm.toFixed(
      1
    )}cm · gain ${gain} · max ${maxSpd} px/s)`;
    if (gcfg.rotateMode === 'steering-wheel') {
      this.legendRotate.innerHTML =
        '<strong>Rotate (Wheel):</strong> Hold hands at chest &amp; tilt L/R like a steering wheel';
    } else {
      this.legendRotate.innerHTML =
        '<strong>Rotate (Body):</strong> Lean / shift / twist upper body Left (CCW) or Right (CW)';
    }
  }

  /** P1 uses the full frame or the left half; P2 is camera-driven only in split mode. */
  private updateMeterCards(zoneSplit: 'single' | 'split', snaps: GestureSnapshots): void {
    const split = zoneSplit === 'split';
    this.meterCards.forEach((m, id) => {
      const snap = snaps[id];
      const camDriven = id === 0 || split;
      m.card.classList.toggle('inactive', !camDriven);
      if (!camDriven) {
        m.state.textContent = 'Keyboard / Pad';
        m.state.classList.remove('tracked');
        m.walk.style.width = '0%';
        m.squat.style.width = '0%';
        m.lean.textContent = '0°';
        return;
      }
      const zoneLabel = id === 0 ? (split ? 'Left Zone' : 'Tracked') : 'Right Zone';
      const untrackedHint = id === 0 ? 'Step into view' : 'Step Right';
      m.state.textContent = snap.tracked ? (snap.lastAction ?? zoneLabel) : untrackedHint;
      m.state.classList.toggle('tracked', snap.tracked);
      m.walk.style.width = `${Math.round(snap.walkSpeedRatio * 100)}%`;
      m.squat.style.width = `${Math.min(100, Math.round((snap.squatBrakeRatio / 1.2) * 100))}%`;
      m.lean.textContent = formatLeanReadout(snap.leanAngleDeg, snap.angularVelocity);
    });
  }
}
