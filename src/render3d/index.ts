import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ARENA_MAPS } from '../arena';
import { GameEngine } from '../engine';
import { ObliqueOrthoCameraRig } from './camera';
import { createSharedCatGeometries, PlushCat3D, SharedCatGeometries } from './cat3d';
import { createLivingRoomEnvironment } from './environment';
import { LivingRoomScene3D } from './livingRoom';
import { Overlay2DHud } from './overlay2d';
import {
  IRenderer3D,
  QUALITY_SPECS,
  QualityPreset,
  Render3DStats,
  SUPPORTED_3D_ARENA_ID,
} from './prefs';
import { PropsAndVfx3D } from './props3d';
import { createFurNoiseTexture, createSoftShadowTexture } from './textures';

declare global {
  interface Window {
    __bodyBrawl3dStats?: Render3DStats;
  }
}

function makeMoteSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255, 248, 220, 1)');
  grad.addColorStop(0.35, 'rgba(255, 236, 180, 0.55)');
  grad.addColorStop(1, 'rgba(255, 225, 150, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PlushArenaRenderer3D implements IRenderer3D {
  private readonly container: HTMLElement;
  private readonly webglCanvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly envTex: THREE.Texture;
  private readonly cameraRig: ObliqueOrthoCameraRig;
  private readonly livingRoom: LivingRoomScene3D;
  private readonly sharedCatGeo: SharedCatGeometries;
  private readonly furTex: THREE.DataTexture;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly cats: [PlushCat3D, PlushCat3D];
  private readonly propsVfx: PropsAndVfx3D;
  private readonly dustPoints: THREE.Points;
  private readonly dustTex: THREE.CanvasTexture;
  private readonly dustBasePositions: Float32Array;
  private readonly overlay: Overlay2DHud;

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private msaaTarget: THREE.WebGLRenderTarget | null = null;

  private quality: QualityPreset;
  private visible = false;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;

  private time = 0;
  private lastNow = performance.now();
  private lastSimTime = 0;

  // Smoothed FPS & frame-time tracking
  private smoothFrameMs = 16.67;
  private lastDrawCalls = 0;

  constructor(
    container: HTMLElement,
    initialEngine: GameEngine,
    initialQuality: QualityPreset
  ) {
    this.container = container;
    this.quality = initialQuality;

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

    const courtyardArena =
      ARENA_MAPS.find((a) => a.id === SUPPORTED_3D_ARENA_ID) ?? initialEngine.arena;
    this.livingRoom = new LivingRoomScene3D(courtyardArena);
    this.scene.add(this.livingRoom.root);

    this.furTex = createFurNoiseTexture();
    this.shadowTex = createSoftShadowTexture();
    this.sharedCatGeo = createSharedCatGeometries();

    this.cats = [
      new PlushCat3D(
        this.sharedCatGeo,
        this.furTex,
        this.shadowTex,
        initialEngine.players[0]
      ),
      new PlushCat3D(
        this.sharedCatGeo,
        this.furTex,
        this.shadowTex,
        initialEngine.players[1]
      ),
    ];
    this.scene.add(this.cats[0].root, this.cats[1].root);

    this.propsVfx = new PropsAndVfx3D(this.shadowTex);
    this.scene.add(this.propsVfx.root);

    // Warm sunlit floating dust motes
    const moteCount = 36;
    this.dustBasePositions = new Float32Array(moteCount * 3);
    const livePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const mx = 60 + Math.random() * 1080;
      const my = 12 + Math.random() * 68;
      const mz = 40 + Math.random() * 820;
      this.dustBasePositions[i * 3] = mx;
      this.dustBasePositions[i * 3 + 1] = my;
      this.dustBasePositions[i * 3 + 2] = mz;
      livePos[i * 3] = mx;
      livePos[i * 3 + 1] = my;
      livePos[i * 3 + 2] = mz;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(livePos, 3));
    this.dustTex = makeMoteSpriteTexture();
    const dustMat = new THREE.PointsMaterial({
      map: this.dustTex,
      color: 0xfff2cf,
      size: 9,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dustPoints);

    this.applyQualityPreset(this.quality);
    this.syncFromEngine(initialEngine);
    this.setVisible(true);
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

  public syncFromEngine(engine: GameEngine): void {
    this.lastSimTime = engine.simTime;
    this.lastNow = performance.now();
    this.propsVfx.syncFromEngine(engine);
    this.overlay.syncFromEngine(engine);
  }

  public getQuality(): QualityPreset {
    return this.quality;
  }

  public setQuality(quality: QualityPreset): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.applyQualityPreset(quality);
  }

  private applyQualityPreset(quality: QualityPreset): void {
    const spec = QUALITY_SPECS[quality];

    this.renderer.shadowMap.enabled = spec.shadows;
    this.livingRoom.setShadows(spec.shadows, spec.shadowMapSize);

    const useAlphaToCov = spec.msaaSamples > 0;
    this.cats[0].setShellCount(spec.shells, useAlphaToCov);
    this.cats[1].setShellCount(spec.shells, useAlphaToCov);

    // Force resize & composer rebuild on next render frame
    this.lastW = 0;
    this.lastH = 0;
    this.lastDpr = 0;

    if (!spec.postFx) {
      this.disposeComposer();
    }
  }

  private disposeComposer(): void {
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
    const rect = this.container.getBoundingClientRect();
    const cssW = Math.max(320, Math.floor(rect.width));
    const cssH = Math.max(200, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, spec.maxDpr);

    const pixelW = Math.max(320, Math.floor(cssW * dpr));
    const pixelH = Math.max(200, Math.floor(cssH * dpr));

    const overlayDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlay.resize(
      Math.max(320, Math.floor(cssW * overlayDpr)),
      Math.max(200, Math.floor(cssH * overlayDpr))
    );

    if (
      cssW !== this.lastW ||
      cssH !== this.lastH ||
      Math.abs(dpr - this.lastDpr) > 1e-3 ||
      (spec.postFx && !this.composer)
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
        this.composer.addPass(this.bloomPass);
        this.composer.addPass(outputPass);
      }
    }

    return { cw: this.overlay.canvas.width, ch: this.overlay.canvas.height, dpr };
  }

  public render(engine: GameEngine): void {
    if (!this.visible) return;

    const now = performance.now();
    const rawMs = now - this.lastNow;
    this.lastNow = now;
    if (rawMs > 0.2 && rawMs < 250) {
      this.smoothFrameMs = this.smoothFrameMs * 0.9 + rawMs * 0.1;
    }

    const dt = Math.min(0.05, Math.max(0, rawMs / 1000));
    this.time += dt;
    const simDt = engine.paused ? 0 : dt;

    if (engine.simTime + 1e-6 < this.lastSimTime) {
      this.cats[0].resetTransient();
      this.cats[1].resetTransient();
      this.propsVfx.clearTransient();
      this.overlay.clearTransient(engine);
    }
    this.lastSimTime = engine.simTime;

    const { cw, ch } = this.ensureSizeAndPostFx();

    this.overlay.updateEventsAndTimers(engine, simDt, dt);

    // Compute exact TILT/SKEW camera projection in overlay pixel coordinates so
    // both 3D WebGL and 2D HUD overlay share identical screen shake & framing!
    const baseView = this.cameraRig.update(cw, ch, engine.arena, 0, 0);
    const shakePx = this.overlay.shake * baseView.s;
    const shakeX = shakePx > 0.05 ? (Math.random() * 2 - 1) * shakePx : 0;
    const shakeY = shakePx > 0.05 ? (Math.random() * 2 - 1) * shakePx : 0;
    const view =
      shakeX !== 0 || shakeY !== 0
        ? this.cameraRig.update(cw, ch, engine.arena, shakeX, shakeY)
        : baseView;

    // Update Living Room animations, Plush Cats first (so claw world positions are current), then 3D Props & Scratch VFX!
    this.livingRoom.update(this.time);
    this.updateDustMotes();

    this.cats[0].update(engine.players[0], engine, simDt, dt, this.time);
    this.cats[1].update(engine.players[1], engine, simDt, dt, this.time);

    this.propsVfx.update(
      engine,
      simDt,
      this.time,
      [this.cats[0].getScratchInfo(), this.cats[1].getScratchInfo()],
      [this.cats[0].getThrowInfo(), this.cats[1].getThrowInfo()],
      (soakedPlayerId) => {
        this.cats[soakedPlayerId].markSoaked(2.2);
      }
    );

    // Render 3D pass
    this.renderer.info.reset();
    if (this.composer && QUALITY_SPECS[this.quality].postFx) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cameraRig.camera);
    }
    this.lastDrawCalls = this.renderer.info.render.calls;

    // Render transparent 2D HUD overlay projected from 3D world positions
    this.overlay.draw(engine, this.cameraRig, view, [
      this.cats[0].getSitAmount(),
      this.cats[1].getSitAmount(),
    ]);

    window.__bodyBrawl3dStats = this.getStats();
  }

  private updateDustMotes(): void {
    const posAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const n = arr.length / 3;
    for (let i = 0; i < n; i++) {
      const bx = this.dustBasePositions[i * 3];
      const by = this.dustBasePositions[i * 3 + 1];
      const bz = this.dustBasePositions[i * 3 + 2];
      arr[i * 3] = bx + Math.sin(this.time * 0.7 + i * 1.7) * 18;
      arr[i * 3 + 1] = by + Math.cos(this.time * 0.55 + i * 2.3) * 8;
      arr[i * 3 + 2] = bz + Math.sin(this.time * 0.45 + i * 1.1) * 14;
    }
    posAttr.needsUpdate = true;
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

  public projectTestPoint(
    x: number,
    y: number,
    z: number
  ): { x: number; y: number } | null {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return this.cameraRig.projectWorldToScreen(x, z, y, rect.width, rect.height);
  }

  public dispose(): void {
    this.disposeComposer();
    this.livingRoom.dispose();
    this.cats[0].dispose();
    this.cats[1].dispose();
    this.sharedCatGeo.dispose();
    this.propsVfx.dispose();
    this.furTex.dispose();
    this.shadowTex.dispose();
    this.dustPoints.geometry.dispose();
    (this.dustPoints.material as THREE.Material).dispose();
    this.dustTex.dispose();
    this.envTex.dispose();
    this.overlay.dispose();
    this.renderer.dispose();
    this.webglCanvas.remove();
  }
}

export function createPlushRenderer3D(
  container: HTMLElement,
  initialEngine: GameEngine,
  initialQuality: QualityPreset
): IRenderer3D {
  return new PlushArenaRenderer3D(container, initialEngine, initialQuality);
}
