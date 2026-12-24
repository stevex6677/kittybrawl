import { GameEngine } from '../engine';
import { onLocaleChange, t } from '../i18n';
import { EN } from '../i18n/translations';
import { MapCover } from '../ui/mapCover';
import { mapPicture } from '../ui/pictures';
import { isReplayModeUrl } from '../ui/replaySource';
import type { FloorMarkerSpot } from './floorMarker3d';
import {
  IRenderer3D,
  loadRender3DQuality,
  QUALITY_ORDER,
  QUALITY_SPECS,
  QualityPreset,
  saveRender3DQuality,
} from './prefs';

export type Render3DChangeListener = () => void;

/**
 * Primary 3D Arena & Plush-Cat Renderer coordinator.
 * Dynamically loads the Three.js 3D chunk on boot and manages Low / Med / High quality presets.
 */
export class Render3DController {
  private readonly stageContainer: HTMLElement;
  /** Hides the arena until its first complete frame. Boot and VS have their own cover. */
  private readonly cover: HTMLElement;
  private readonly mapCover = new MapCover(mapPicture);
  private readonly reloadBtn = document.createElement('button');

  private quality: QualityPreset;
  private maxPixelRatio = Infinity;
  private telemetryVisible = false;
  private renderer3d: IRenderer3D | null = null;
  private loadPromise: Promise<IRenderer3D> | null = null;
  private loadError: string | null = null;
  private lastEngine: GameEngine | null = null;
  private forceEnglishCover =
    typeof window !== 'undefined' && isReplayModeUrl(new URL(window.location.href));

  // On-screen FPS / frame-time & Low / Med / High preset readout pill
  private readonly hudPill: HTMLElement;
  private readonly fpsReadout: HTMLElement;
  private readonly presetBtns = new Map<QualityPreset, HTMLButtonElement>();
  private lastHudUpdateNow = 0;

  private readonly listeners = new Set<Render3DChangeListener>();

  constructor(stageContainer: HTMLElement, initialEngine: GameEngine) {
    this.stageContainer = stageContainer;
    this.cover = stageContainer.querySelector<HTMLElement>('#arena-loading')!;
    this.reloadBtn.type = 'button';
    this.reloadBtn.hidden = true;
    this.reloadBtn.onclick = () => location.reload();
    this.mapCover.el.append(this.reloadBtn);
    this.cover.append(this.mapCover.el);
    this.cover.hidden = false;
    this.syncCover(initialEngine);
    onLocaleChange(() => this.syncCover(this.lastEngine!));
    this.quality = loadRender3DQuality();
    this.lastEngine = initialEngine;

    // Build compact on-screen FPS / frame-time + quality preset bar
    this.hudPill = document.createElement('div');
    this.hudPill.className = 'r3d-perf-bar';

    const badge = document.createElement('span');
    badge.className = 'r3d-perf-badge';
    badge.textContent = '3D';

    this.fpsReadout = document.createElement('span');
    this.fpsReadout.className = 'r3d-perf-metrics';
    this.fpsReadout.textContent = 'Loading 3D...';

    const presetGroup = document.createElement('div');
    presetGroup.className = 'r3d-preset-group';
    for (const q of QUALITY_ORDER) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'r3d-preset-btn';
      btn.textContent = QUALITY_SPECS[q].label;
      btn.title = `${QUALITY_SPECS[q].label}: ${QUALITY_SPECS[q].shells} fur shells${
        QUALITY_SPECS[q].shadows ? ', soft shadows' : ''
      }${QUALITY_SPECS[q].postFx ? ', bloom' : ''}`;
      btn.addEventListener('click', () => {
        btn.blur();
        this.setQuality(q);
      });
      this.presetBtns.set(q, btn);
      presetGroup.appendChild(btn);
    }

    this.hudPill.append(badge, this.fpsReadout, presetGroup);
    this.stageContainer.appendChild(this.hudPill);

    this.syncHudControls();
    // A replay link has no map yet: fetch only the code, and build the scene for the match that gets opened
    if (this.forceEnglishCover) void import('./index').catch(() => undefined);
    else this.ensureLoaded(initialEngine);

    (
      window as unknown as {
        __kittyBrawlDebug?: {
          controller: Render3DController;
          getEngine: () => GameEngine | null;
          getRenderer3d: () => IRenderer3D | null;
        };
      }
    ).__kittyBrawlDebug = {
      controller: this,
      getEngine: () => this.lastEngine,
      getRenderer3d: () => this.renderer3d,
    };
  }

  public onChange(listener: Render3DChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitChange(): void {
    for (const fn of this.listeners) fn();
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    saveRender3DQuality(quality);
    this.renderer3d?.setQuality(quality);
    this.syncHudControls();
    this.emitChange();
  }

  /** Lowers (or restores) the 3D resolution below the preset's limit. */
  public setMaxPixelRatio(ratio: number): void {
    this.maxPixelRatio = ratio;
    this.renderer3d?.setMaxPixelRatio(ratio);
  }

  /** Where a point in the arena (height `z` above the floor) shows on the stage, in CSS pixels. */
  public projectToStage(x: number, y: number, z = 0): { x: number; y: number } | null {
    return this.renderer3d?.projectTestPoint(x, y, z) ?? null;
  }

  /** Gold ring on the floor that shows where to go; null takes it away. */
  public setFloorMarker(spot: FloorMarkerSpot | null): void {
    this.renderer3d?.setFloorMarker(spot);
  }

  public setTelemetryVisible(visible: boolean): void {
    this.telemetryVisible = visible;
    this.renderer3d?.setTelemetryVisible(visible);
  }

  /** Starts loading the 3D renderer during the boot screen; resolves once it can draw (or failed). */
  public preload(engine: GameEngine): Promise<void> {
    this.ensureLoaded(engine);
    if (!this.loadPromise) return Promise.resolve();
    return this.loadPromise.then(
      () => undefined,
      () => undefined
    );
  }

  private ensureLoaded(engine: GameEngine): void {
    if (this.renderer3d || this.loadPromise || this.loadError) return;
    this.loadPromise = import('./index')
      .then((mod) => {
        const instance = mod.createPlushRenderer3D(
          this.stageContainer,
          engine,
          this.quality
        );
        this.renderer3d = instance;
        this.loadPromise = null;
        instance.setMaxPixelRatio(this.maxPixelRatio);
        instance.setVisible(true);
        instance.setTelemetryVisible(this.telemetryVisible);
        this.syncHudControls();
        this.emitChange();
        return instance;
      })
      .catch((err: unknown) => {
        this.loadPromise = null;
        this.loadError = err instanceof Error ? err.message : 'WebGL unavailable';
        this.syncHudControls();
        this.emitChange();
        throw err;
      });
  }

  public setForceEnglishCover(force: boolean): void {
    if (this.forceEnglishCover === force) return;
    this.forceEnglishCover = force;
    if (this.lastEngine) this.syncCover(this.lastEngine);
  }

  private syncCover(engine: GameEngine): void {
    const failed = this.cover.classList.contains('load-failed');
    const note = this.forceEnglishCover
      ? EN[failed ? 'arena.loadFailed' : 'arena.preparing']
      : t(failed ? 'arena.loadFailed' : 'arena.preparing');
    this.mapCover.set(
      engine.arena.id,
      this.renderer3d?.loadProgress ?? 0,
      note,
      this.forceEnglishCover
    );
    this.reloadBtn.textContent = this.forceEnglishCover ? EN['arena.reload'] : t('arena.reload');
  }

  private syncHudControls(): void {
    for (const [q, btn] of this.presetBtns.entries()) {
      btn.classList.toggle('active', q === this.quality);
    }
  }

  /** Hold simulation through the first completed draw, including shader warmup.
   * Check the current roster every frame so a change cannot reveal a stale map. */
  public waitForScene(engine: GameEngine): boolean {
    if (this.cover.hidden && this.renderer3d?.prepareScene(engine) === 'ready') return false;
    this.render(engine);
    return true;
  }

  public render(engine: GameEngine): void {
    this.lastEngine = engine;
    const now = performance.now();

    if (!this.renderer3d && !this.loadError) {
      this.ensureLoaded(engine);
    }

    // A replay seek or nextRound can change maps after the pre-step check.
    const state = this.loadError ? 'failed' : this.renderer3d?.render(engine) ?? 'loading';
    if (state === 'ready') {
      if (!this.cover.hidden) this.cover.hidden = true;
    } else {
      if (state === 'failed') {
        this.cover.classList.add('load-failed');
        this.reloadBtn.hidden = false;
      }
      this.syncCover(engine);
      if (this.cover.hidden) this.cover.hidden = false;
    }

    if (now - this.lastHudUpdateNow > 140) {
      this.lastHudUpdateNow = now;
      if (this.loadError) {
        this.fpsReadout.textContent = `WebGL error (${this.loadError})`;
      } else if (!this.renderer3d) {
        this.fpsReadout.textContent = 'Loading 3D...';
      } else {
        const st = this.renderer3d.getStats();
        this.fpsReadout.textContent = `${Math.round(st.fps)} FPS · ${st.frameTimeMs.toFixed(
          1
        )} ms · ${st.shells} shells`;
      }
    }
  }
}
