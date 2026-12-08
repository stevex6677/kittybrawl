import { GameEngine } from '../engine';
import { ArenaRenderer } from '../renderer';
import {
  IRenderer3D,
  is3DSupportedArena,
  loadRender3DEnabled,
  loadRender3DQuality,
  QUALITY_ORDER,
  QUALITY_SPECS,
  QualityPreset,
  saveRender3DEnabled,
  saveRender3DQuality,
} from './prefs';

export type Render3DChangeListener = () => void;

/**
 * Lightweight lazy-loading coordinator for the 3D plush-cat renderer.
 * Has zero static `three` imports so the 2D startup bundle stays untouched.
 */
export class Render3DController {
  private readonly stageContainer: HTMLElement;
  private readonly canvas2d: HTMLCanvasElement;
  private readonly renderer2d: ArenaRenderer;

  private enabled: boolean;
  private quality: QualityPreset;
  private renderer3d: IRenderer3D | null = null;
  private loadPromise: Promise<IRenderer3D> | null = null;
  private loadError: string | null = null;
  private wasUsing3D = false;
  private lastEngine: GameEngine | null = null;

  // On-screen FPS / frame-time & Low / Med / High preset readout pill
  private readonly hudPill: HTMLElement;
  private readonly fpsReadout: HTMLElement;
  private readonly presetBtns = new Map<QualityPreset, HTMLButtonElement>();
  private lastHudUpdateNow = 0;

  // Track 2D FPS as well when in fallback or benchmarking
  private last2dNow = performance.now();
  private smooth2dMs = 16.67;

  private readonly listeners = new Set<Render3DChangeListener>();

  constructor(
    stageContainer: HTMLElement,
    canvas2d: HTMLCanvasElement,
    renderer2d: ArenaRenderer
  ) {
    this.stageContainer = stageContainer;
    this.canvas2d = canvas2d;
    this.renderer2d = renderer2d;
    this.enabled = loadRender3DEnabled();
    this.quality = loadRender3DQuality();

    // Build compact on-screen FPS / frame-time + quality preset bar
    this.hudPill = document.createElement('div');
    this.hudPill.className = 'r3d-perf-bar hidden';

    const badge = document.createElement('span');
    badge.className = 'r3d-perf-badge';
    badge.textContent = '3D BETA';

    this.fpsReadout = document.createElement('span');
    this.fpsReadout.className = 'r3d-perf-metrics';
    this.fpsReadout.textContent = '60 FPS · 16.7 ms';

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

    (
      window as unknown as {
        __bodyBrawlDebug?: {
          controller: Render3DController;
          getEngine: () => GameEngine | null;
          getRenderer3d: () => IRenderer3D | null;
        };
      }
    ).__bodyBrawlDebug = {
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

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isCurrentlyRendering3D(engine: GameEngine): boolean {
    return (
      this.enabled &&
      is3DSupportedArena(engine.arena.id) &&
      this.renderer3d !== null
    );
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }

  public setEnabled(next: boolean, engine: GameEngine): void {
    if (this.enabled === next) return;
    this.enabled = next;
    saveRender3DEnabled(next);

    if (next) {
      this.ensureLoaded(engine);
    } else if (this.renderer3d) {
      this.renderer3d.setVisible(false);
      this.canvas2d.style.visibility = 'visible';
      this.wasUsing3D = false;
    }

    this.syncHudControls();
    this.emitChange();
  }

  public toggleEnabled(engine: GameEngine): boolean {
    this.setEnabled(!this.enabled, engine);
    return this.enabled;
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    saveRender3DQuality(quality);
    this.renderer3d?.setQuality(quality);
    this.syncHudControls();
    this.emitChange();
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
        if (!this.enabled || !is3DSupportedArena(engine.arena.id)) {
          instance.setVisible(false);
        }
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

  private syncHudControls(): void {
    this.hudPill.classList.toggle('hidden', !this.enabled);
    for (const [q, btn] of this.presetBtns.entries()) {
      btn.classList.toggle('active', q === this.quality);
    }
  }

  public render(engine: GameEngine): void {
    this.lastEngine = engine;
    const now = performance.now();
    const raw2d = now - this.last2dNow;
    this.last2dNow = now;
    if (raw2d > 0.2 && raw2d < 250) {
      this.smooth2dMs = this.smooth2dMs * 0.9 + raw2d * 0.1;
    }

    const arenaSupported = is3DSupportedArena(engine.arena.id);
    if (this.enabled && arenaSupported && !this.renderer3d && !this.loadError) {
      this.ensureLoaded(engine);
    }

    const use3D = this.enabled && arenaSupported && this.renderer3d !== null;

    if (use3D && this.renderer3d) {
      if (!this.wasUsing3D) {
        this.wasUsing3D = true;
        this.canvas2d.style.visibility = 'hidden';
        this.renderer3d.syncFromEngine(engine);
        this.renderer3d.setVisible(true);
      }
      this.renderer3d.render(engine);
    } else {
      if (this.wasUsing3D) {
        this.wasUsing3D = false;
        this.renderer3d?.setVisible(false);
        this.canvas2d.style.visibility = 'visible';
      }
      this.renderer2d.render(engine);
    }

    if (this.enabled && now - this.lastHudUpdateNow > 140) {
      this.lastHudUpdateNow = now;
      if (this.loadError) {
        this.fpsReadout.textContent = `2D fallback (${this.loadError})`;
      } else if (!arenaSupported) {
        const fps2d = Math.round(1000 / Math.max(1, this.smooth2dMs));
        this.fpsReadout.textContent = `2D fallback (Living Room only) · ${fps2d} FPS`;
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
