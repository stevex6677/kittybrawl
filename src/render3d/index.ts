import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { makeRoomAoPass, syncRoomReflections } from './livingRoomAo';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ARENA_HEIGHT, ARENA_WIDTH } from '../arena';
import { GameEngine, RoundIntroState } from '../engine';
import { ArenaMap, PlayerState } from '../types';
import { ArenaBatcher } from './arenaBatcher';
import { FloorMarker3D, type FloorMarkerSpot } from './floorMarker3d';
import { createArenaScene3D } from './arenas3d';
import { CameraDramaticFocus, ObliqueOrthoCameraRig } from './camera';
import { useMobileCats } from './catGlbRig';
import { createSharedCatGeometries, PlushCat3D, SharedCatGeometries } from './cat3d';
import { createLivingRoomEnvironment } from './environment';
import { HairballStorm3D } from './hairballStorm3d';
import { Hissteria3D } from './hissteria3d';
import { RampageSlam3D } from './rampageSlam3d';
import { BunnyKick3D } from './bunnyKick3d';
import { LaserPointer3D } from './laserPointer3d';
import { ScarePee3D } from './scarePee3d';
import { ShadowClones3D } from './shadowClones3d';
import { ZoomiesYowl3D } from './zoomiesYowl3d';
import { SpaceHeater3D } from './spaceHeater3d';
import { Roomba3D } from './roomba3d';
import { ReviveAura3D } from './reviveAura3d';
import { OcclusionFader } from './occlusionFade';
import { Overlay2DHud } from './overlay2d';
import {
  IRenderer3D,
  QUALITY_SPECS,
  QualitySpec,
  QualityPreset,
  Renderer3DOptions,
  Render3DStats,
  SceneState,
} from './prefs';
import { PropsAndVfx3D } from './props3d';
import type { KayakPaddleGripWorld } from './waterparkEffects';
import { GpuAmbientMotes3D, IArenaScene3D } from './sceneBase3d';
import { createFurNoiseTexture, createSoftShadowTexture } from './textures';
import { updateVisibleMatrices } from './visibleMatrices';

declare global {
  interface Window {
    __kittyBrawl3dStats?: Render3DStats;
  }
}

/** Phone game view: camera distance (world units) and how much the world-anchored HUD is enlarged. */
const FOLLOW_DIST = 1300;
const FOLLOW_HUD_SCALE = 1.7;
/** Look a little ahead of the cat, in seconds of its current speed. */
const FOLLOW_LEAD_SEC = 0.22;

/** Files the 3D code asked for and got so far, counted by three.js over all its loaders. */
const files = { got: 0, wanted: 0 };
THREE.DefaultLoadingManager.onStart = THREE.DefaultLoadingManager.onProgress = (_url, got, wanted) => {
  files.got = got;
  files.wanted = wanted;
};

type Program = NonNullable<THREE.WebGLRenderer['info']['programs']>[number];
/** Asks the graphics driver without waiting for it. three.js has the method, its types do not. */
const isReady = (program: Program): boolean => (program as unknown as { isReady(): boolean }).isReady();

export class PlushArenaRenderer3D implements IRenderer3D {
  private readonly container: HTMLElement;
  private readonly webglCanvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly envTex: THREE.Texture;
  private readonly cameraRig: ObliqueOrthoCameraRig;
  private activeArenaScene: IArenaScene3D;
  private readonly sharedCatGeo: SharedCatGeometries;
  private readonly furTex: THREE.DataTexture;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly cats: PlushCat3D[] = [];
  private readonly propsVfx: PropsAndVfx3D;
  private readonly hairballStorm: HairballStorm3D;
  private readonly scarePee: ScarePee3D;
  private readonly hissteria: Hissteria3D;
  private readonly rampageSlam: RampageSlam3D;
  private readonly laserPointer: LaserPointer3D;
  private readonly gripScratch: THREE.Vector3[] = [];
  private readonly paddleGripScratch: KayakPaddleGripWorld[] = [];
  private readonly bunnyKick: BunnyKick3D;
  private readonly zoomiesYowl: ZoomiesYowl3D;
  private readonly spaceHeaters: SpaceHeater3D;
  private readonly shadowClones: ShadowClones3D;
  private readonly roombaVfx: Roomba3D;
  private readonly reviveAuras: ReviveAura3D;
  private readonly ambientMotes: GpuAmbientMotes3D;
  private readonly overlay: Overlay2DHud;

  private arenaBatcher: ArenaBatcher | null = null;
  private composer: EffectComposer | null = null;
  private roomAo: ReturnType<typeof makeRoomAoPass> | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private msaaTarget: THREE.WebGLRenderTarget | null = null;

  private readonly options: Renderer3DOptions;
  private readonly floorMarker = new FloorMarker3D();
  private maxPixelRatio = Infinity;
  private quality: QualityPreset;
  private visible = false;
  private cachedCssW = 0;
  private cachedCssH = 0;
  private readonly resizeObserver: ResizeObserver | null = null;
  private needsShaderPrewarm = true;
  /** The shaders `compileInBackground` is waiting for. */
  private compiling: Program[] | null = null;
  /** `files` at the last complete frame, and the furthest `loadProgress` has been since. */
  private readonly filesBefore = { ...files };
  private loadShare = 0;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;

  private time = 0;
  private lastNow = performance.now();
  private lastSimTime = 0;
  private lastRoundIntro: RoundIntroState | null = null;

  // Smoothed FPS & frame-time tracking
  private smoothFrameMs = 16.67;
  private lastDrawCalls = 0;

  constructor(
    container: HTMLElement,
    initialEngine: GameEngine,
    initialQuality: QualityPreset,
    options: Renderer3DOptions = {}
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.options = options;
    // Layout size, not getBoundingClientRect: the phone page is rotated by CSS when held upright
    this.cachedCssW = container.clientWidth;
    this.cachedCssH = container.clientHeight;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        this.cachedCssW = Math.floor(entry.contentRect.width);
        this.cachedCssH = Math.floor(entry.contentRect.height);
      });
      this.resizeObserver.observe(container);
    }

    this.webglCanvas = document.createElement('canvas');
    this.webglCanvas.className = 'r3d-webgl-canvas';
    this.webglCanvas.style.position = 'absolute';
    this.webglCanvas.style.inset = '0';
    this.webglCanvas.style.width = '100%';
    this.webglCanvas.style.height = '100%';
    this.webglCanvas.style.display = 'block';
    this.webglCanvas.style.zIndex = '2';
    container.appendChild(this.webglCanvas);

    this.overlay = new Overlay2DHud(container);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.webglCanvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6b452b');
    this.envTex = createLivingRoomEnvironment(this.renderer);
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.45;

    this.cameraRig = new ObliqueOrthoCameraRig();
    if (options.followPlayer) this.cameraRig.overscan = { x: 200, z: 170 };

    this.ambientMotes = new GpuAmbientMotes3D(72);
    this.scene.add(this.ambientMotes.points);

    this.activeArenaScene = createArenaScene3D(initialEngine.arena);
    this.scene.add(this.activeArenaScene.root);
    this.applyArenaEnvironment(this.activeArenaScene);

    this.furTex = createFurNoiseTexture();
    this.shadowTex = createSoftShadowTexture();
    this.sharedCatGeo = createSharedCatGeometries();

    this.ensureCatPool(initialEngine);

    this.propsVfx = new PropsAndVfx3D(this.shadowTex);
    this.scene.add(this.propsVfx.root);

    this.hairballStorm = new HairballStorm3D();
    this.scene.add(this.hairballStorm.root);

    this.scarePee = new ScarePee3D();
    this.scene.add(this.scarePee.root);

    this.hissteria = new Hissteria3D();
    this.scene.add(this.hissteria.root);

    this.rampageSlam = new RampageSlam3D();
    this.scene.add(this.rampageSlam.root);

    this.laserPointer = new LaserPointer3D();
    this.scene.add(this.laserPointer.root);

    this.bunnyKick = new BunnyKick3D();
    this.scene.add(this.bunnyKick.root);

    this.zoomiesYowl = new ZoomiesYowl3D();
    this.scene.add(this.zoomiesYowl.root);

    this.spaceHeaters = new SpaceHeater3D();
    this.scene.add(this.spaceHeaters.root);

    this.shadowClones = new ShadowClones3D(
      this.sharedCatGeo,
      this.furTex,
      this.shadowTex
    );
    this.scene.add(this.shadowClones.root);

    this.roombaVfx = new Roomba3D();
    this.scene.add(this.roombaVfx.root);

    this.reviveAuras = new ReviveAura3D();
    this.scene.add(this.reviveAuras.root);

    this.scene.add(this.floorMarker.root);

    this.applyQualityPreset(this.quality);
    this.syncFromEngine(initialEngine);
    this.needsShaderPrewarm = true;
    this.setVisible(true);
  }

  private applyArenaEnvironment(arenaScene: IArenaScene3D): void {
    (this.scene.background as THREE.Color).set(arenaScene.backgroundHex);
    this.scene.environment = arenaScene.environment ?? this.envTex;
    this.scene.environmentIntensity = arenaScene.envIntensity;
    const { width, height } = arenaScene.arena;
    this.ambientMotes.points.scale.set(width / ARENA_WIDTH, 1, height / ARENA_HEIGHT);
    this.ambientMotes.setStyle(
      arenaScene.ambientKind,
      arenaScene.ambientColorHex
    );
  }

  private ensureActiveArena(arena: ArenaMap, engine: GameEngine): void {
    if (this.activeArenaScene.arena === arena) return;

    this.dropArenaBatcher();
    this.scene.remove(this.activeArenaScene.root);
    this.activeArenaScene.dispose();
    if (this.quality === 'phone') this.dropShaders();

    this.activeArenaScene = createArenaScene3D(arena);
    this.scene.add(this.activeArenaScene.root);
    this.applyArenaEnvironment(this.activeArenaScene);
    this.compiling = null;

    const spec = QUALITY_SPECS[this.quality];
    this.activeArenaScene.setShadows(spec.shadows, spec.shadowMapSize);
    this.simplifyGlass(spec);
    this.needsShaderPrewarm = true;

    for (const cat of this.cats) {
      cat.resetTransient();
    }
    this.propsVfx.clearTransient();
    this.hairballStorm.clearTransient(engine);
    this.scarePee.clearTransient(engine);
    this.shadowClones.clearTransient();
    this.roombaVfx.clearTransient(engine);
    this.reviveAuras.clearTransient();
    this.overlay.clearTransient(engine);
    this.cameraRig.reset();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    const disp = visible ? 'block' : 'none';
    this.webglCanvas.style.display = disp;
    this.overlay.canvas.style.display = disp;
    if (visible) {
      this.lastNow = performance.now();
    }
  }

  public setTelemetryVisible(visible: boolean): void {
    this.overlay.showTelemetry = visible;
  }

  public syncFromEngine(engine: GameEngine): void {
    this.ensureActiveArena(engine.arena, engine);
    this.lastSimTime = engine.simTime;
    this.lastNow = performance.now();
    this.propsVfx.syncFromEngine(engine);
    this.reviveAuras.clearTransient();
    this.overlay.syncFromEngine(engine);
    this.cameraRig.reset();
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }

  public setMaxPixelRatio(ratio: number): void {
    this.maxPixelRatio = ratio;
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.applyQualityPreset(quality);
  }

  private applyQualityPreset(quality: QualityPreset): void {
    const spec = QUALITY_SPECS[quality];

    this.renderer.shadowMap.enabled = spec.shadows;
    this.activeArenaScene.setShadows(spec.shadows, spec.shadowMapSize);
    this.simplifyGlass(spec);

    const useAlphaToCov = spec.msaaSamples > 0;
    for (const cat of this.cats) {
      cat.setShellCount(spec.shells, useAlphaToCov);
    }
    this.shadowClones.setShellCount(spec.shells, useAlphaToCov);
    for (const { root } of [this.spaceHeaters, this.reviveAuras]) {
      root.traverse((o) => {
        if (o instanceof THREE.Light) o.visible = spec.effectLights;
      });
    }

    // Force resize & composer rebuild on next render frame
    this.lastW = 0;
    this.lastH = 0;
    this.lastDpr = 0;

    if (!spec.postFx) {
      this.disposeComposer();
    }
    if (!spec.fewerDraws) this.dropArenaBatcher();
    this.compiling = null;
    this.needsShaderPrewarm = true;
  }

  /**
   * Every map has its own lamps, so the cats and effects need new shaders for each. three.js keeps the
   * old ones as well: 500 after ten maps, too much for a phone's memory.
   */
  private dropShaders(): void {
    this.scene.traverse((o) => {
      for (const material of [(o as THREE.Mesh).material].flat()) material?.dispose();
    });
  }

  /** three.js draws see-through surfaces twice, back then front, and looks up their shaders anew each time. */
  private drawGlassOnce(): void {
    this.scene.traverse((o) => {
      for (const material of [(o as THREE.Mesh).material].flat()) if (material) material.forceSinglePass = true;
    });
  }

  private dropArenaBatcher(): void {
    this.arenaBatcher?.dispose();
    this.arenaBatcher = null;
    this.scene.matrixWorldAutoUpdate = true;
  }

  /** One piece of refracting glass makes three.js draw the whole room twice, with its own set of shaders. */
  private simplifyGlass(spec: QualitySpec): void {
    if (spec.refraction) return;
    this.activeArenaScene.root.traverse((o) => {
      const { material } = o as THREE.Mesh;
      if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0) {
        material.transmission = 0;
        material.transparent = true;
        material.opacity = Math.min(material.opacity, 0.35);
      }
    });
  }

  private disposeComposer(): void {
    this.roomAo?.dispose();
    this.roomAo = null;
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.msaaTarget) {
      this.msaaTarget.dispose();
      this.msaaTarget = null;
    }
  }

  private ensureSizeAndPostFx(): { cw: number; ch: number; dpr: number } {
    const spec = QUALITY_SPECS[this.quality];
    if (this.cachedCssW <= 0 || this.cachedCssH <= 0) {
      this.cachedCssW = this.container.clientWidth;
      this.cachedCssH = this.container.clientHeight;
    }
    const cssW = Math.max(320, this.cachedCssW);
    const cssH = Math.max(200, this.cachedCssH);
    const dpr = Math.min(window.devicePixelRatio || 1, spec.maxDpr, this.maxPixelRatio);

    const pixelW = Math.max(320, Math.floor(cssW * dpr));
    const pixelH = Math.max(200, Math.floor(cssH * dpr));

    const overlayDpr = Math.min(window.devicePixelRatio || 1, this.options.followPlayer ? 2 : spec.overlayDpr);
    this.overlay.resize(
      Math.max(320, Math.floor(cssW * overlayDpr)),
      Math.max(200, Math.floor(cssH * overlayDpr))
    );

    if (
      cssW !== this.lastW ||
      cssH !== this.lastH ||
      Math.abs(dpr - this.lastDpr) > 1e-3 ||
      (spec.postFx && (!this.composer || !!this.roomAo !== !!this.activeArenaScene.environment))
    ) {
      this.lastW = cssW;
      this.lastH = cssH;
      this.lastDpr = dpr;

      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(cssW, cssH, false);

      if (spec.postFx) {
        this.disposeComposer();
        const maxSamples = this.renderer.capabilities.maxSamples || 0;
        const samples = Math.min(spec.msaaSamples, maxSamples);
        this.msaaTarget = new THREE.WebGLRenderTarget(pixelW, pixelH, {
          type: THREE.HalfFloatType,
          samples,
        });
        this.composer = new EffectComposer(this.renderer, this.msaaTarget);
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(cssW, cssH);

        const renderPass = new RenderPass(this.scene, this.cameraRig.camera);
        this.bloomPass = new UnrealBloomPass(
          new THREE.Vector2(pixelW, pixelH),
          0.14,
          0.38,
          1.35
        );
        const outputPass = new OutputPass();

        this.composer.addPass(renderPass);
        if (this.activeArenaScene.environment) {
          for (const target of [this.composer.readBuffer, this.composer.writeBuffer]) {
            target.depthTexture = new THREE.DepthTexture(target.width, target.height);
          }
          this.roomAo = makeRoomAoPass(this.cameraRig.camera);
          this.composer.addPass(this.roomAo);
        }
        this.composer.addPass(this.bloomPass);
        this.composer.addPass(outputPass);
      }
    }

    return { cw: this.overlay.canvas.width, ch: this.overlay.canvas.height, dpr };
  }

  private ensureCatPool(engine: GameEngine): void {
    const spec = QUALITY_SPECS[this.quality];
    const useAlphaToCov = spec.msaaSamples > 0;
    while (this.cats.length < engine.players.length) {
      const idx = this.cats.length;
      const cat = new PlushCat3D(
        this.sharedCatGeo,
        this.furTex,
        this.shadowTex,
        engine.players[idx]
      );
      cat.setShellCount(spec.shells, useAlphaToCov);
      cat.peers = this.cats;
      this.cats.push(cat);
      this.gripScratch.push(new THREE.Vector3());
      this.paddleGripScratch.push({
        left: new THREE.Vector3(),
        right: new THREE.Vector3(),
        valid: false,
        gunPos: new THREE.Vector3(),
        gunValid: false,
      });
      this.scene.add(cat.root);
      this.needsShaderPrewarm = true;
    }
    for (let i = 0; i < this.cats.length; i++) {
      this.cats[i].root.visible = i < engine.players.length;
    }
  }

  public prepareScene(engine: GameEngine): SceneState {
    this.ensureCatPool(engine);
    this.ensureActiveArena(engine.arena, engine);
    let state = this.activeArenaScene.loadState ?? 'ready';
    // Start every selected rig in parallel, even while the environment loads.
    for (let i = 0; i < engine.players.length; i++) {
      const cat = this.cats[i].prepareBreed(engine.players[i].breed);
      if (cat === 'failed') return 'failed';
      if (cat === 'loading' && state === 'ready') state = 'loading';
    }
    const clones = this.shadowClones.prepareForEngine(engine);
    if (clones.allocated) this.needsShaderPrewarm = true;
    if (clones.state === 'failed') return 'failed';
    if (clones.state === 'loading' && state === 'ready') state = 'loading';
    if (state === 'loading') {
      this.compiling = null;
      this.needsShaderPrewarm = true;
    }
    return state;
  }

  public render(engine: GameEngine): SceneState {
    if (!this.visible) return 'loading';
    const state = this.prepareScene(engine);
    if (state !== 'ready') {
      this.updateLoadShare();
      return state;
    }

    // Bind the completed environment before shader warmup and the first draw.
    const environment = this.activeArenaScene.environment ?? this.envTex;
    if (this.scene.environment !== environment) {
      this.scene.environment = environment;
      this.scene.environmentIntensity = this.activeArenaScene.envIntensity;
    }

    const now = performance.now();
    const rawMs = now - this.lastNow;
    this.lastNow = now;
    if (rawMs > 0.2 && rawMs < 250) {
      this.smoothFrameMs = this.smoothFrameMs * 0.9 + rawMs * 0.1;
    }

    const dt = Math.min(0.05, Math.max(0, rawMs / 1000));
    const timeScale = engine.paused || engine.hitstopTimer > 0 ? 0 : engine.timeScale;
    this.time += dt * Math.max(0.15, timeScale);
    const simDt = dt * timeScale;

    if (engine.simTime + 1e-6 < this.lastSimTime) {
      for (const cat of this.cats) {
        cat.resetTransient();
      }
      this.propsVfx.clearTransient(false);
      this.hairballStorm.clearTransient(engine);
      this.scarePee.clearTransient(engine);
      this.shadowClones.clearTransient();
      this.reviveAuras.clearTransient();
      this.overlay.clearTransient(engine);
      this.cameraRig.reset();
    }
    if (engine.roundIntro && engine.roundIntro !== this.lastRoundIntro) {
      this.cameraRig.reset();
    }
    this.lastRoundIntro = engine.roundIntro;
    this.lastSimTime = engine.simTime;

    const { cw, ch, dpr } = this.ensureSizeAndPostFx();

    this.overlay.updateEventsAndTimers(engine, simDt, dt);

    // Keep camera smoothing alive during dramatic finish hitstop so the close-up snap begins right on impact
    const followed = this.followedPlayer(engine);
    const dramaticFocus = followed ? this.followFocus(followed) : this.computeDramaticFocus(engine);
    const camDt = engine.hitstopTimer > 0 && !dramaticFocus ? 0 : dt;
    // Camera shake disabled globally for steady, jitter-free viewing
    const shakeWorldX = 0;
    const shakeWorldY = 0;
    const activeCloneStates =
      engine.shadowClones.length > 0
        ? engine.shadowClones.filter((c) => c.alive).map((c) => c.state)
        : undefined;
    const view = this.cameraRig.update(
      cw,
      ch,
      engine.arena,
      engine.players,
      engine.config,
      camDt,
      shakeWorldX,
      shakeWorldY,
      activeCloneStates,
      dramaticFocus
    );

    if (followed) view.s *= FOLLOW_HUD_SCALE;

    // Update active 3D arena props, zero-CPU GPU ambient motes, Plush Cats, and 3D Props/VFX!
    OcclusionFader.setCameraPosition(this.cameraRig.camera.position);
    this.activeArenaScene.update(this.time, engine);
    this.ambientMotes.update(this.time, dpr);

    const count = engine.players.length;
    const scratchInfos = [];
    const throwInfos = [];
    const grips = [];
    const sitAmounts: number[] = [];
    for (let i = 0; i < count; i++) {
      const cat = this.cats[i];
      cat.update(engine.players[i], engine, simDt, dt, this.time);
      scratchInfos.push(cat.getScratchInfo());
      throwInfos.push(cat.getThrowInfo());
      grips.push(cat.getLaserGripWorld(this.gripScratch[i]));
      const pg = this.paddleGripScratch[i];
      pg.valid = cat.getPaddleGripWorld(pg.left, pg.right);
      pg.gunValid = cat.getGunGripWorld(pg.gunPos);
      sitAmounts.push(cat.getSitAmount());
    }

    this.propsVfx.update(
      engine,
      simDt,
      this.time,
      scratchInfos,
      throwInfos,
      (soakedPlayerId) => {
        this.cats[soakedPlayerId]?.markSoaked(2.2);
      },
      this.paddleGripScratch
    );
    this.hairballStorm.update(engine, simDt, this.time);
    this.scarePee.update(engine, simDt, this.time);
    this.hissteria.update(engine, this.time);
    this.rampageSlam.update(engine, this.time);
    this.laserPointer.update(engine, simDt, this.time, grips);
    this.bunnyKick.update(engine, simDt, this.time);
    this.zoomiesYowl.update(engine, this.time);
    this.spaceHeaters.update(engine, this.time);
    this.roombaVfx.update(engine, simDt);
    this.reviveAuras.update(engine, simDt, this.time);
    this.shadowClones.update(engine, simDt, dt, this.time);
    this.floorMarker.update(this.time);

    if (QUALITY_SPECS[this.quality].fewerDraws) {
      if (!this.arenaBatcher) {
        this.arenaBatcher = new ArenaBatcher(this.activeArenaScene.root, !!this.options.followPlayer);
        this.scene.add(this.arenaBatcher.root);
        this.scene.matrixWorldAutoUpdate = false; // done here, before the batches copy from it
        this.drawGlassOnce();
      }
      updateVisibleMatrices(this.scene);
      this.arenaBatcher.sync();
    }

    // Pre-compile all scene shaders (including hidden OcclusionFader overlays, prop pools, and
    // skill VFX) into the exact active render target so first activation never hitches mid-match.
    if (this.needsShaderPrewarm) {
      if (!this.compileInBackground()) {
        this.updateLoadShare();
        return 'loading';
      }
      this.needsShaderPrewarm = false;
      this.prewarmAllShaders();
    }

    // Render 3D pass
    this.renderer.info.reset();
    if (this.composer && QUALITY_SPECS[this.quality].postFx) {
      if (this.roomAo) {
        this.roomAo.uniforms.depthMap.value = this.composer.readBuffer.depthTexture;
        syncRoomReflections(this.roomAo, this.activeArenaScene);
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cameraRig.camera);
    }
    this.lastDrawCalls = this.renderer.info.render.calls;

    // Render transparent 2D HUD overlay projected from 3D world positions
    this.overlay.draw(
      engine,
      this.cameraRig,
      view,
      sitAmounts,
      this.shadowClones.getSitAmounts()
    );

    window.__kittyBrawl3dStats = this.getStats();
    this.loadShare = 0;
    Object.assign(this.filesBefore, files);
    return 'ready';
  }

  /** The cat a phone should watch: its own, or a standing teammate / rival while its own is out. */
  private followedPlayer(engine: GameEngine): PlayerState | null {
    const id = this.options.followPlayer?.() ?? null;
    // Everyone sees the same finishing close-up when the match is decided
    if (id === null || engine.dramaticFinish?.isMatchWin) return null;
    const own = engine.players[id];
    if (!own || own.hp > 0 || own.revivedById !== null || engine.winnerId !== null) return own ?? null;
    const standing = engine.players.filter((p) => p.hp > 0);
    return standing.find((p) => own.team !== null && p.team === own.team) ?? standing[0] ?? own;
  }

  private followFocus(p: PlayerState): CameraDramaticFocus {
    return {
      x: p.pos.x + THREE.MathUtils.clamp(p.vel.x * FOLLOW_LEAD_SEC, -80, 80),
      // Aim a bit south of the cat: it then stands above the thumbs instead of dead center
      z: p.pos.y + 20 + THREE.MathUtils.clamp(p.vel.y * FOLLOW_LEAD_SEC, -60, 60),
      zoomFrac: 1,
      dist: FOLLOW_DIST,
      smoothBoost: 1.6,
    };
  }

  private computeDramaticFocus(engine: GameEngine): CameraDramaticFocus | null {
    const intro = engine.roundIntro;
    if (intro && intro.phase !== 'go') {
      const smootherstep = (t: number): number => {
        const u = THREE.MathUtils.clamp(t, 0, 1);
        return u * u * u * (u * (u * 6 - 15) + 10);
      };
      // Calm panoramic spotlight framing: keep almost the entire arena visible (0.88x) and only
      // lean gently (28%) toward the spotlighted cat so the camera never whips or disorients.
      const gentleZoom = 0.88;
      const leanFrac = 0.28;
      const fullX = engine.arena.width * 0.5;
      const fullZ = engine.arena.height * 0.525;
      const leanPos = (p: { pos: { x: number; y: number } }) => ({
        x: THREE.MathUtils.lerp(fullX, p.pos.x, leanFrac),
        z: THREE.MathUtils.lerp(fullZ, p.pos.y, leanFrac),
      });

      if (intro.phase === 'spotlight' && intro.focusPlayerIds.length > 0) {
        const idx = Math.max(0, Math.min(intro.focusPlayerIds.length - 1, intro.currentIndex));
        const curr = engine.players[intro.focusPlayerIds[idx]];
        if (curr) {
          const slotT = THREE.MathUtils.clamp(
            (intro.elapsed - idx * intro.perPlayerSec) / Math.max(0.1, intro.perPlayerSec),
            0,
            1
          );
          const to = leanPos(curr);
          if (idx === 0) {
            // Softly ease in from exact full panorama (1.0x) to a gentle 0.88x lean toward P1
            const e = smootherstep(slotT / 0.55);
            return {
              x: THREE.MathUtils.lerp(fullX, to.x, e),
              z: THREE.MathUtils.lerp(fullZ, to.z, e),
              zoomFrac: THREE.MathUtils.lerp(1.0, gentleZoom, e),
              direct: true,
            };
          }

          // Smooth, unhurried crane drift between players at rock-steady 0.88x zoom (no zoom wobble)
          const prev = engine.players[intro.focusPlayerIds[idx - 1]];
          if (prev) {
            const from = leanPos(prev);
            const e = smootherstep(slotT / 0.55);
            return {
              x: THREE.MathUtils.lerp(from.x, to.x, e),
              z: THREE.MathUtils.lerp(from.z, to.z, e),
              zoomFrac: gentleZoom,
              direct: true,
            };
          }
          return { x: to.x, z: to.z, zoomFrac: gentleZoom, direct: true };
        }
      }

      // Countdown phase (3-2-1): gently float back from 0.88x lean to dead-center 1.0x full panorama
      const spotlightTotal = intro.focusPlayerIds.length * intro.perPlayerSec;
      const cdElapsed = Math.max(0, intro.elapsed - spotlightTotal);
      const pullE = smootherstep(cdElapsed / Math.max(0.5, intro.countdownSec - 0.6));
      const lastPid = intro.focusPlayerIds[intro.focusPlayerIds.length - 1];
      const lastPlayer = lastPid !== undefined ? engine.players[lastPid] : undefined;
      const start = lastPlayer ? leanPos(lastPlayer) : { x: fullX, z: fullZ };
      const startZoom = lastPlayer ? gentleZoom : 1.0;

      return {
        x: THREE.MathUtils.lerp(start.x, fullX, pullE),
        z: THREE.MathUtils.lerp(start.z, fullZ, pullE),
        zoomFrac: THREE.MathUtils.lerp(startZoom, 1.0, pullE),
        direct: true,
      };
    }

    if (engine.preKoSlowMo?.active && engine.config.cameraDynamicEnabled !== false) {
      return {
        x: engine.preKoSlowMo.focusPos.x,
        z: engine.preKoSlowMo.focusPos.y,
        zoomFrac: 0.56,
        smoothBoost: 1.65,
      };
    }
    const df = engine.dramaticFinish;
    if (!df || !df.isMatchWin) return null;

    if (df.phase === 'hitstop' || df.phase === 'slowmo') {
      const victim = engine.players[df.victimId];
      const killer = df.killerId !== null ? engine.players[df.killerId] : null;
      if (victim && killer && Math.hypot(victim.pos.x - killer.pos.x, victim.pos.y - killer.pos.y) < 360) {
        return {
          x: victim.pos.x * 0.62 + killer.pos.x * 0.38,
          z: victim.pos.y * 0.62 + killer.pos.y * 0.38,
          zoomFrac: 0.44,
          smoothBoost: 2.35,
        };
      }
      return {
        x: victim ? victim.pos.x : df.impactPos.x,
        z: victim ? victim.pos.y : df.impactPos.y,
        zoomFrac: 0.43,
        smoothBoost: 2.35,
      };
    }

    // Winner spotlight phase: if a winning cat is lying beside the sleeping defeated cat licking it,
    // frame that cozy pair in an intimate close-up; otherwise frame the cheering winning cat(s)!
    const victim = engine.players[df.victimId];
    if (victim && df.groomingWinnerIds.length > 0) {
      let sx = victim.pos.x;
      let sz = victim.pos.y;
      let count = 1;
      for (const gid of df.groomingWinnerIds) {
        const gp = engine.players[gid];
        if (!gp || gp.hp <= 0) continue;
        sx += gp.pos.x;
        sz += gp.pos.y;
        count++;
      }
      return {
        x: sx / count,
        z: sz / count,
        zoomFrac: 0.42,
        smoothBoost: 1.9,
      };
    }

    const winners = engine.players.filter((p) => {
      if (p.hp <= 0) return false;
      if (engine.isTeamMode()) return p.team === df.winnerTeam;
      return p.id === df.winnerId;
    });
    if (winners.length === 0) return null;
    let sx = 0;
    let sz = 0;
    for (const w of winners) {
      sx += w.pos.x;
      sz += w.pos.y;
    }
    const spread =
      winners.length > 1
        ? Math.max(
            ...winners.map((w) =>
              Math.hypot(w.pos.x - sx / winners.length, w.pos.y - sz / winners.length)
            )
          )
        : 0;
    return {
      x: sx / winners.length,
      z: sz / winners.length,
      zoomFrac: THREE.MathUtils.clamp(0.45 + spread / 950, 0.45, 0.72),
      smoothBoost: 1.8,
    };
  }

  public getStats(): Render3DStats {
    const spec = QUALITY_SPECS[this.quality];
    const fps = 1000 / Math.max(1, this.smoothFrameMs);
    return {
      fps: Math.round(fps * 10) / 10,
      frameTimeMs: Math.round(this.smoothFrameMs * 100) / 100,
      quality: this.quality,
      shells: spec.shells,
      drawCalls: this.lastDrawCalls,
      pixelRatio: this.lastDpr || 1,
      active: this.visible,
    };
  }

  public setFloorMarker(spot: FloorMarkerSpot | null): void {
    this.floorMarker.set(spot);
  }

  public projectTestPoint(
    x: number,
    y: number,
    z: number
  ): { x: number; y: number } | null {
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth <= 0 || clientHeight <= 0) return null;
    return this.cameraRig.projectWorldToScreen(x, z, y, clientWidth, clientHeight);
  }

  public get loadProgress(): number {
    return this.loadShare;
  }

  /** Files first, then shaders. Files are found while others load, so the share can drop; the bar never does. */
  private updateLoadShare(): void {
    const wanted = files.wanted - this.filesBefore.wanted;
    const got = wanted > 0 ? (files.got - this.filesBefore.got) / wanted : 0;
    const { compiling } = this;
    const share = compiling
      ? 0.6 + 0.35 * (1 - compiling.filter((p) => !isReady(p)).length / Math.max(1, compiling.length))
      : 0.6 * got;
    this.loadShare = Math.max(this.loadShare, share);
  }

  /**
   * Compiles every shader without blocking the page, or the loading screen would freeze for seconds.
   * Returns true once they are all done.
   */
  private compileInBackground(): boolean {
    if (!this.compiling) {
      const prevTarget = this.renderer.getRenderTarget();
      // A shader depends on where it draws to
      if (this.usesPostFx) this.renderer.setRenderTarget(this.msaaTarget);
      this.renderer.compile(this.scene, this.cameraRig.camera);
      this.renderer.setRenderTarget(prevTarget);
      this.compiling = (this.renderer.info.programs ?? []).filter((p) => !isReady(p));
    }
    if (!this.compiling.every(isReady)) return false;
    this.compiling = null;
    return true;
  }

  private get usesPostFx(): boolean {
    return !!this.composer && !!this.msaaTarget && QUALITY_SPECS[this.quality].postFx;
  }

  /**
   * Warms both WebGL shader programs AND GPU pipeline state objects (e.g. Metal PSOs on macOS)
   * by issuing one hidden draw pass into the exact active render target (including MSAA HalfFloat
   * when post-FX is enabled) before the first real frame clears and renders.
   */
  private prewarmAllShaders(): void {
    const hiddenNodes: THREE.Object3D[] = [];
    const hiddenLights: THREE.Light[] = [];
    const zeroCountInsts: THREE.InstancedMesh[] = [];
    const culledMeshes: THREE.Object3D[] = [];

    const walk = (obj: THREE.Object3D, parentVisible: boolean): void => {
      const effectiveVisible = parentVisible && obj.visible;
      if (obj instanceof THREE.Light) {
        // Keep inactive lights disabled so NUM_*_LIGHTS shader defines stay identical to gameplay
        if (!effectiveVisible && obj.visible) {
          hiddenLights.push(obj);
          obj.visible = false;
        }
        return;
      }
      if (!obj.visible) {
        hiddenNodes.push(obj);
        obj.visible = true;
      }
      if (obj instanceof THREE.InstancedMesh && obj.count === 0) {
        zeroCountInsts.push(obj);
        obj.count = 1;
      }
      if (
        (obj instanceof THREE.Mesh ||
          obj instanceof THREE.Points ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.Sprite) &&
        obj.frustumCulled
      ) {
        culledMeshes.push(obj);
        obj.frustumCulled = false;
      }
      for (let i = 0; i < obj.children.length; i++) {
        walk(obj.children[i], effectiveVisible);
      }
    };

    walk(this.scene, true);

    const prevTarget = this.renderer.getRenderTarget();
    try {
      if (this.usesPostFx) this.renderer.setRenderTarget(this.msaaTarget);
      this.renderer.render(this.scene, this.cameraRig.camera);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      for (const obj of culledMeshes) obj.frustumCulled = true;
      for (const inst of zeroCountInsts) inst.count = 0;
      for (const node of hiddenNodes) node.visible = false;
      for (const light of hiddenLights) light.visible = true;
    }
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.disposeComposer();
    this.dropArenaBatcher();
    this.activeArenaScene.dispose();
    for (const cat of this.cats) {
      cat.dispose();
    }
    this.sharedCatGeo.dispose();
    this.propsVfx.dispose();
    this.hairballStorm.dispose();
    this.scarePee.dispose();
    this.hissteria.dispose();
    this.rampageSlam.dispose();
    this.laserPointer.dispose();
    this.bunnyKick.dispose();
    this.zoomiesYowl.dispose();
    this.spaceHeaters.dispose();
    this.shadowClones.dispose();
    this.roombaVfx.dispose();
    this.reviveAuras.dispose();
    this.floorMarker.dispose();
    this.furTex.dispose();
    this.shadowTex.dispose();
    this.ambientMotes.dispose();
    this.envTex.dispose();
    this.overlay.dispose();
    this.renderer.dispose();
    this.webglCanvas.remove();
  }
}

export function createPlushRenderer3D(
  container: HTMLElement,
  initialEngine: GameEngine,
  initialQuality: QualityPreset,
  options?: Renderer3DOptions
): IRenderer3D {
  if (initialQuality === 'phone') useMobileCats();
  return new PlushArenaRenderer3D(container, initialEngine, initialQuality, options);
}
