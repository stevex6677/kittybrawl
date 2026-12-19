import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  ARENA_WIDTH,
  BEDROOM_WALL_FRACTION,
  WALL_THICKNESS,
} from '../arena';
import { hashString, mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import {
  AmbientKind3D,
  bedroomRug,
  freezeStaticHierarchy,
  getArenaSurfaceY,
  type IArenaScene3D,
} from './sceneBase3d';
import { panelMoulding, windowWall } from './livingRoomTrim';
import { windowSun } from './livingRoomPhoto';
import { BedroomPhoto } from './bedroomPhoto';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';
import {
  createCaneWebbingTextures,
  createFurnitureWoodTextures,
  createHardwoodTextures,
  createRectAoTexture,
  createSoftShadowTexture,
  createUpholsteryBumpTexture,
} from './textures';

interface PomPomRig {
  pivot: THREE.Group;
  seed: number;
}

interface LampGlowRig {
  mat: THREE.MeshBasicMaterial;
  baseOpacity: number;
  seed: number;
}

// -----------------------------------------------------------------------------
// Procedural Canvas Textures for Fine Art, Analog Alarm Clock, Sunbeams & Halos
// -----------------------------------------------------------------------------

function makeBedroomArtTexture(
  kind: 'eucalyptus' | 'sunrise-hills' | 'sleeping-cat' | 'abstract-arch'
): THREE.CanvasTexture {
  const W = 256;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Archival warm museum cream matboard + inner bevel shadow
  g.fillStyle = '#faf5ec';
  g.fillRect(0, 0, W, H);
  const mx = 28;
  const my = 32;
  const mw = W - mx * 2;
  const mh = H - my * 2;

  g.strokeStyle = 'rgba(68, 48, 32, 0.2)';
  g.lineWidth = 2;
  g.strokeRect(mx - 1, my - 1, mw + 2, mh + 2);

  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();

  if (kind === 'eucalyptus') {
    g.fillStyle = '#f1e7d7';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#e2ad78';
    g.beginPath();
    g.arc(W / 2 + 18, H / 2 - 28, 46, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = '#3e6656';
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(W / 2 - 20, my + mh - 16);
    g.quadraticCurveTo(W / 2 - 4, H / 2, W / 2 + 14, my + 38);
    g.stroke();

    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const side = i % 2 === 0 ? -1 : 1;
      const lx = W / 2 - 12 + t * 24 + side * 22;
      const ly = my + mh - 36 - t * 165;
      g.fillStyle = i % 2 === 0 ? '#5c8775' : '#436e5d';
      g.beginPath();
      g.ellipse(lx, ly, 20, 12, side * 0.48, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'sunrise-hills') {
    const sky = g.createLinearGradient(0, my, 0, my + mh);
    sky.addColorStop(0, '#f4dec3');
    sky.addColorStop(0.52, '#faeee0');
    sky.addColorStop(1, '#dfb898');
    g.fillStyle = sky;
    g.fillRect(mx, my, mw, mh);

    g.fillStyle = '#d47964';
    g.beginPath();
    g.arc(W / 2, my + 78, 32, 0, Math.PI * 2);
    g.fill();

    const hills: [number, string][] = [
      [0.55, '#c79a8b'],
      [0.68, '#7e9d8f'],
      [0.82, '#4a6b60'],
    ];
    hills.forEach(([yFrac, col], idx) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(mx, my + mh);
      g.lineTo(mx, my + mh * yFrac);
      g.quadraticCurveTo(
        mx + mw * (0.32 + idx * 0.18),
        my + mh * (yFrac - 0.11),
        mx + mw,
        my + mh * (yFrac + 0.04)
      );
      g.lineTo(mx + mw, my + mh);
      g.closePath();
      g.fill();
    });
  } else if (kind === 'sleeping-cat') {
    g.fillStyle = '#eee3d1';
    g.fillRect(mx, my, mw, mh);
    // Warm blush cushion circle behind curled sleeping cat silhouette
    g.fillStyle = '#d98c7e';
    g.beginPath();
    g.ellipse(W / 2, H / 2 + 24, 68, 44, 0, 0, Math.PI * 2);
    g.fill();

    // Moon crescent above
    g.fillStyle = '#e0b062';
    g.beginPath();
    g.arc(W / 2 + 34, my + 62, 18, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#eee3d1';
    g.beginPath();
    g.arc(W / 2 + 41, my + 57, 16, 0, Math.PI * 2);
    g.fill();

    // Curled sleeping cat body
    g.fillStyle = '#4a372d';
    g.beginPath();
    g.ellipse(W / 2 - 4, H / 2 + 20, 44, 28, -0.08, 0, Math.PI * 2);
    g.fill();
    // Head tucked in
    g.beginPath();
    g.arc(W / 2 + 26, H / 2 + 12, 19, 0, Math.PI * 2);
    g.fill();
    // Cute ears
    g.beginPath();
    g.moveTo(W / 2 + 13, H / 2 - 1);
    g.lineTo(W / 2 + 18, H / 2 - 19);
    g.lineTo(W / 2 + 28, H / 2 - 3);
    g.moveTo(W / 2 + 29, H / 2 - 3);
    g.lineTo(W / 2 + 41, H / 2 - 17);
    g.lineTo(W / 2 + 43, H / 2 + 2);
    g.fill();
    // Wrapped fluffy tail
    g.strokeStyle = '#faf2e6';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(W / 2 - 6, H / 2 + 24, 30, 0.35, 2.5);
    g.stroke();
  } else {
    g.fillStyle = '#f3e9d9';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#c87766';
    g.beginPath();
    g.arc(W / 2, my + 106, 52, Math.PI, 0);
    g.lineTo(W / 2 + 52, my + 204);
    g.lineTo(W / 2 - 52, my + 204);
    g.closePath();
    g.fill();
    g.fillStyle = '#5a7f71';
    g.beginPath();
    g.arc(W / 2 + 22, my + 178, 34, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAlarmClockFaceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.fillStyle = '#fdf8ef';
  g.beginPath();
  g.arc(64, 64, 61, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#3b2d24';
  g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const r0 = i % 3 === 0 ? 44 : 49;
    g.lineWidth = i % 3 === 0 ? 3.2 : 1.8;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a) * 55, 64 + Math.sin(a) * 55);
    g.stroke();
  }
  // Golden-hour hands (~4:45)
  g.lineWidth = 4.0;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.cos(2.45) * 29, 64 + Math.sin(2.45) * 29);
  g.stroke();

  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.cos(Math.PI) * 42, 64 + Math.sin(Math.PI) * 42);
  g.stroke();

  g.fillStyle = '#c9725e';
  g.beginPath();
  g.arc(64, 64, 4.4, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    const vFade = Math.sin(Math.min(1, v * 3.5) * Math.PI * 0.5) * Math.pow(1 - v, 1.35);
    for (let x = 0; x < 128; x++) {
      const u = (x / 127) * 2 - 1;
      const hFade = Math.pow(Math.max(0, 1 - u * u), 1.85);
      const a = Math.round(255 * vFade * hFade);
      const idx = (y * 128 + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 236;
      img.data[idx + 2] = 186;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWarmHaloTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 232, 180, 0.95)');
  grad.addColorStop(0.38, 'rgba(255, 196, 116, 0.44)');
  grad.addColorStop(0.75, 'rgba(255, 168, 84, 0.12)');
  grad.addColorStop(1, 'rgba(255, 155, 65, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFallbackPlasterTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#e7d4ba');
  grad.addColorStop(0.25, '#f0e1cb');
  grad.addColorStop(1, '#f8eedf');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const rng = mulberry32(hashString('bedroom-plaster-fallback'));
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,252,246,0.11)' : 'rgba(138,104,72,0.05)';
    g.fillRect(rng() * S, rng() * S, 2 + rng() * 4, 1.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

function makeFallbackGardenTexture(): THREE.CanvasTexture {
  const W = 384;
  const H = 288;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#72aee0');
  sky.addColorStop(0.6, '#cde7f7');
  sky.addColorStop(1, '#ffefd4');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#6f9c78';
  g.fillRect(0, H * 0.62, W, H * 0.38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFallbackRugTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 754;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3e7d4';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c87366';
  g.lineWidth = 22;
  g.strokeRect(32, 32, W - 64, H - 64);
  g.strokeStyle = '#739886';
  g.lineWidth = 8;
  g.strokeRect(56, 56, W - 112, H - 112);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// -----------------------------------------------------------------------------
// Photorealistic Golden-Hour Cozy Bedroom (`bedroom`) 3D Scene Builder
// Scale Anchor: 1 world unit ≈ 1 cm
// -----------------------------------------------------------------------------

export class BedroomScene3D implements IArenaScene3D {
  private readonly photo =
    new URLSearchParams(location.search).get('bedroom') === 'classic'
      ? undefined
      : new BedroomPhoto();
  public readonly backgroundHex = this.photo ? '#4a311f' : '#e6c29d';
  private readonly windowLights: THREE.SpotLight[] = [];
  readonly glassTop = new THREE.Box3();

  get loadState() {
    return this.photo?.loadState ?? 'ready';
  }
  get environment() {
    return this.photo?.environment;
  }
  get envIntensity() {
    return this.environment ? 0.38 : 0.46;
  }

  public readonly ambientKind: AmbientKind3D = 'dust';
  public readonly ambientColorHex = this.photo ? '#877259' : '#ffefc8';
  public readonly root = new THREE.Group();

  public readonly hemiLight: THREE.HemisphereLight;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly pomPoms: PomPomRig[] = [];
  private readonly sunbeams: THREE.Mesh[] = [];
  private readonly lampGlows: LampGlowRig[] = [];
  private readonly haloTex: THREE.CanvasTexture;
  private readonly rectAoMat: THREE.MeshBasicMaterial;
  private readonly roundAoMat: THREE.MeshBasicMaterial;
  private readonly legShadowMat: THREE.MeshBasicMaterial;
  private readonly walnutMat: THREE.MeshStandardMaterial;
  private readonly darkWalnutMat: THREE.MeshStandardMaterial;
  private readonly whiteOakMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly occlusionFader = new OcclusionFader();

  constructor(public readonly arena: ArenaMap) {
    this.haloTex = this.track(makeWarmHaloTexture());

    const rectAoTex = this.track(createRectAoTexture());
    const softShadowTex = this.track(createSoftShadowTexture());
    this.rectAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: rectAoTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    this.roundAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: softShadowTex,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      })
    );
    this.legShadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: softShadowTex,
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      })
    );

    const walnutTex = createFurnitureWoodTextures('#784a2a', '#3d1f0d', 'bedroom-walnut-v3');
    this.track(walnutTex.map);
    this.track(walnutTex.bumpMap);

    const oakTex = createFurnitureWoodTextures('#b88754', '#704822', 'bedroom-oak-v3');
    this.track(oakTex.map);
    this.track(oakTex.bumpMap);

    this.walnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.45,
        roughness: 0.42,
        metalness: 0.04,
        envMapIntensity: 0.72,
      })
    );
    this.darkWalnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        color: '#b89882',
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.4,
        roughness: 0.46,
        metalness: 0.04,
      })
    );
    this.whiteOakMat = this.track(
      new THREE.MeshStandardMaterial({
        map: oakTex.map,
        bumpMap: oakTex.bumpMap,
        bumpScale: 0.45,
        roughness: 0.4,
        metalness: 0.03,
        envMapIntensity: 0.72,
      })
    );
    this.brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e2b563',
        roughness: 0.24,
        metalness: 0.85,
        envMapIntensity: 1.05,
      })
    );

    if (this.photo) {
      for (const wood of [this.walnutMat, this.darkWalnutMat]) {
        wood.bumpMap = null;
        Object.assign(wood, this.photo.walnut);
        wood.color.multiply(new THREE.Color('#ffb87e'));
        wood.roughness = 0.88;
        wood.metalness = 0;
      }
    }

    // 1. Golden-hour natural bedroom lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xffecd6, 0xce884a, 0.62);
    this.hemiLight.position.set(600, 560, 450);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffd196, 2.34);
    this.keyLight.position.set(132, 438, -468);
    this.keyLight.target.position.set(625, 0, 465);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);
    this.keyLight.shadow.camera.near = 120;
    this.keyLight.shadow.camera.far = 1950;
    this.keyLight.shadow.camera.left = -820;
    this.keyLight.shadow.camera.right = 820;
    this.keyLight.shadow.camera.top = 740;
    this.keyLight.shadow.camera.bottom = -740;
    this.keyLight.shadow.bias = -0.00042;
    this.keyLight.shadow.normalBias = 0.62;
    this.keyLight.shadow.radius = 3.4;
    this.root.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xcfe8ff, 0.52);
    this.rimLight.position.set(1080, 320, -330);
    this.rimLight.target.position.set(600, 24, 450);
    this.root.add(this.rimLight, this.rimLight.target);

    this.fillLight = new THREE.DirectionalLight(0xffbe8c, 0.46);
    this.fillLight.position.set(490, 260, 1200);
    this.fillLight.target.position.set(600, 18, 450);
    this.root.add(this.fillLight, this.fillLight.target);

    const scale = arena.width / ARENA_WIDTH;
    for (const light of [this.keyLight, this.rimLight, this.fillLight]) {
      light.position.multiplyScalar(scale);
      light.target.position.multiplyScalar(scale);
    }
    const shadow = this.keyLight.shadow.camera;
    shadow.zoom = 1 / scale;
    shadow.far *= scale;
    shadow.updateProjectionMatrix();

    // 2. Hardwood PBR Floor, Dashed Brass/Walnut Thresholds, 3D Raised Wool Rug, Architecture & Furniture
    this.buildFloorAndRug(arena);
    this.buildRoomArchitecture(arena);
    this.buildObstacles(arena);

    const dynamicNodes: THREE.Object3D[] = this.pomPoms.map((p) => p.pivot);
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    if (this.keyLight.castShadow !== enabled) {
      this.keyLight.castShadow = enabled;
    }
    for (const light of this.windowLights) {
      light.castShadow = enabled && mapSize >= 2048;
    }
    const targetSize = mapSize === 1024 ? 1536 : mapSize;
    if (
      enabled &&
      (this.keyLight.shadow.mapSize.x !== targetSize ||
        this.keyLight.shadow.mapSize.y !== targetSize)
    ) {
      this.keyLight.shadow.mapSize.set(targetSize, targetSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  public update(time: number, engine?: GameEngine): void {
    this.occlusionFader.update(engine);
    for (const p of this.pomPoms) {
      p.pivot.rotation.z = Math.sin(time * 2.1 + p.seed) * 0.09;
      p.pivot.rotation.x = Math.cos(time * 1.65 + p.seed * 0.8) * 0.06;
    }
    for (let i = 0; i < this.sunbeams.length; i++) {
      const mat = this.sunbeams[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.072 + 0.015 * Math.sin(time * 0.65 + i * 1.4);
    }
    for (const lg of this.lampGlows) {
      lg.mat.opacity = lg.baseOpacity + 0.025 * Math.sin(time * 2.3 + lg.seed);
    }
  }

  public dispose(): void {
    this.photo?.dispose();
    this.keyLight.shadow.dispose();
    this.occlusionFader.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private addRectAo(x: number, y: number, z: number, w: number, d: number, opacity = 0.72): void {
    const mat =
      Math.abs(opacity - 0.72) < 0.01
        ? this.rectAoMat
        : this.track(
            new THREE.MeshBasicMaterial({
              map: this.rectAoMat.map,
              transparent: true,
              opacity,
              depthWrite: false,
            })
          );
    const pad = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), mat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, y, z);
    this.root.add(pad);
  }

  private addRoundAo(x: number, y: number, z: number, w: number, d: number, opacity = 0.56): void {
    const mat =
      Math.abs(opacity - 0.56) < 0.01
        ? this.roundAoMat
        : this.track(
            new THREE.MeshBasicMaterial({
              map: this.roundAoMat.map,
              transparent: true,
              opacity,
              depthWrite: false,
            })
          );
    const pad = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), mat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, y, z);
    this.root.add(pad);
  }

  private addLegContact(parent: THREE.Object3D, x: number, y: number, z: number, size = 18): void {
    const disc = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(size, size)),
      this.legShadowMat
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, y, z);
    parent.add(disc);
  }

  private addWarmHalo(parent: THREE.Object3D, x: number, y: number, z: number, size: number, opacity: number, seed: number): void {
    const mat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const sprite = new THREE.Mesh(this.track(new THREE.PlaneGeometry(size, size)), mat);
    sprite.rotation.x = -Math.PI / 2;
    sprite.position.set(x, y, z);
    parent.add(sprite);
    this.lampGlows.push({ mat, baseOpacity: opacity, seed });
  }

  // ---------------------------------------------------------------------------
  // A. Hardwood PBR Floor, Open Threshold Inlay & 3D Raised Woven Wool Rug
  // ---------------------------------------------------------------------------

  private buildFloorAndRug(arena: ArenaMap): void {
    const { width: W, height: H } = arena;
    const scale = W / ARENA_WIDTH;
    const hw = this.photo
      ? this.photo.surface('oak', W / 400, H / 400, 0.85)
      : createHardwoodTextures();
    if ('bumpMap' in hw) {
      for (const tex of [hw.map, hw.bumpMap, hw.roughnessMap]) {
        this.track(tex);
        if (scale !== 1) {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(scale, scale);
        }
      }
    }

    // Surrounding house oak sub-floor beyond the open West, South & East thresholds
    const marginW = W + 3400;
    const marginD = H + 2000;
    const marginGeo = this.track(new THREE.PlaneGeometry(marginW, marginD));
    const mUv = marginGeo.attributes.uv;
    for (let i = 0; i < mUv.count; i++) {
      mUv.setXY(i, (mUv.getX(i) * marginW) / W, (mUv.getY(i) * marginD) / H);
    }
    const subFloor = new THREE.Mesh(
      marginGeo,
      this.track(
        new THREE.MeshStandardMaterial({
          ...hw,
          color: this.photo ? '#f7ebd9' : '#e3c095',
          roughness: this.photo ? 0.96 : 0.78,
          metalness: this.photo ? 0 : 0.02,
          envMapIntensity: 0.42,
        })
      )
    );
    subFloor.rotation.x = -Math.PI / 2;
    subFloor.position.set(W / 2, -0.35, H / 2 + 120);
    subFloor.receiveShadow = true;
    this.root.add(subFloor);

    // Primary Bedroom Oak Plank Floor
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(W, H)),
      this.track(
        new THREE.MeshStandardMaterial({
          ...hw,
          bumpScale: 1.15,
          roughness: this.photo ? 1.0 : 0.88,
          metalness: this.photo ? 0 : 0.03,
          envMapIntensity: 0.76,
        })
      )
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(W / 2, 0, H / 2);
    floor.receiveShadow = true;
    this.root.add(floor);

    // Architectural inlaid dark-walnut & satin-brass dashed threshold along open West, South & East edges
    this.buildOpenThresholdInlay(arena);

    // 3D Raised Woven Bedroom Area Rug (1.45 cm thick, synchronized with getArenaSurfaceY!)
    const rug = bedroomRug(arena);
    const { width: rugW, depth: rugD, x: rugCenterX, z: rugCenterZ } = rug;

    this.addRectAo(rugCenterX, 0.08, rugCenterZ + 1, rugW + 26, rugD + 26, 0.56);

    const rugBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(rugW, 1.42, rugD, 2, 0.7)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: this.photo ? '#7b5846' : '#b96d5f',
          roughness: 0.9,
          sheen: 0.65,
          sheenRoughness: 0.6,
          sheenColor: new THREE.Color('#f7e8d6'),
        })
      )
    );
    rugBase.position.set(rugCenterX, 0.71, rugCenterZ);
    rugBase.castShadow = true;
    rugBase.receiveShadow = true;
    this.root.add(rugBase);

    const rugTex = this.photo
      ? this.photo.rug(rugW / 40, rugD / 52, 0.65)
      : { map: this.track(makeFallbackRugTexture()) };

    const rugTop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(rugW - 3.2, rugD - 3.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          ...rugTex,
          roughness: 0.93,
          metalness: 0,
          sheen: 0.85,
          sheenRoughness: 0.54,
          sheenColor: new THREE.Color('#fff5e6'),
          envMapIntensity: 0.36,
        })
      )
    );
    rugTop.rotation.x = -Math.PI / 2;
    rugTop.position.set(rugCenterX, 1.45, rugCenterZ);
    rugTop.receiveShadow = true;
    this.root.add(rugTop);

    // 3D Instanced Twisted Cotton/Wool Fringes along West & East edges of the rug
    const fringeCountPerSide = Math.round(58 * (rugD / 597));
    const fringeGeo = this.track(new THREE.CylinderGeometry(0.95, 1.05, 12.5, 5));
    fringeGeo.rotateZ(Math.PI / 2);
    const fringeMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ede0cb', roughness: 0.92 })
    );
    const fringes = new THREE.InstancedMesh(fringeGeo, fringeMat, fringeCountPerSide * 2);
    const dummy = new THREE.Object3D();
    const rng = mulberry32(hashString('bedroom-rug-fringe-v2'));
    let fi = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < fringeCountPerSide; i++) {
        const zOff = -rugD / 2 + 12 + (i / (fringeCountPerSide - 1)) * (rugD - 24);
        dummy.position.set(rugCenterX + side * (rugW / 2 + 5.2), 0.55, rugCenterZ + zOff);
        dummy.rotation.set(0, (rng() - 0.5) * 0.14, 0);
        dummy.scale.set(0.9 + rng() * 0.22, 0.72, 0.9 + rng() * 0.22);
        dummy.updateMatrix();
        fringes.setMatrixAt(fi++, dummy.matrix);
      }
    }
    fringes.castShadow = true;
    fringes.receiveShadow = true;
    this.root.add(fringes);
  }

  private buildOpenThresholdInlay(arena: ArenaMap): void {
    const { width: W, height: H } = arena;
    const s = WALL_THICKNESS;
    const openY = H * BEDROOM_WALL_FRACTION;
    const southZ = H - s;

    const grooveMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#4e2f1e',
        roughness: 0.72,
        metalness: 0.05,
      })
    );
    const dashMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#edd089',
        roughness: 0.32,
        metalness: 0.68,
        envMapIntensity: 0.95,
      })
    );

    // Continuous inlaid walnut border channels along West (openY..southZ), South (s..W-s), and East (openY..southZ)
    const sideSpan = southZ - openY;
    for (const xEdge of [s, W - s]) {
      const strip = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(8.5, 0.26, sideSpan + 8.5)),
        grooveMat
      );
      strip.position.set(xEdge, 0.13, openY + sideSpan / 2);
      strip.receiveShadow = true;
      this.root.add(strip);
    }
    const southStrip = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(W - s * 2 + 8.5, 0.26, 8.5)),
      grooveMat
    );
    southStrip.position.set(W / 2, 0.13, southZ);
    southStrip.receiveShadow = true;
    this.root.add(southStrip);

    // Brushed-brass inlaid dashes along all three open edges
    const dashes: { x: number; z: number; rotY: number }[] = [];
    const pitch = 35;
    for (let z = openY + 14; z <= southZ - 14; z += pitch) {
      dashes.push({ x: s, z, rotY: Math.PI / 2 });
      dashes.push({ x: W - s, z, rotY: Math.PI / 2 });
    }
    for (let x = s + 18; x <= W - s - 18; x += pitch) {
      dashes.push({ x, z: southZ, rotY: 0 });
    }
    const dashGeo = this.track(new THREE.BoxGeometry(22, 0.34, 3.6));
    const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashes.length);
    const dummy = new THREE.Object3D();
    dashes.forEach((d, idx) => {
      dummy.position.set(d.x, 0.19, d.z);
      dummy.rotation.set(0, d.rotY, 0);
      dummy.updateMatrix();
      dashInst.setMatrixAt(idx, dummy.matrix);
    });
    dashInst.receiveShadow = true;
    this.root.add(dashInst);
  }

  // ---------------------------------------------------------------------------
  // B. Cutaway Bedroom Architecture: Plaster & Shaker Wainscot Walls, Recessed
  //    Casement Windows, Walnut Door, Gallery Art & Adjoining Hallway/Veranda
  // ---------------------------------------------------------------------------

  private buildRoomArchitecture(arena: ArenaMap): void {
    const { width: W, height: H, size } = arena;
    const large = size === 'large';
    const wallT = WALL_THICKNESS; // 28
    const ceilingY = 244;
    const chairRailY = 96;
    const baseH = 16;
    const openY = H * BEDROOM_WALL_FRACTION;

    const plaster = this.photo
      ? this.photo.surface('plaster', W / 100, (ceilingY - chairRailY) / 100, 0.36)
      : { map: this.track(makeFallbackPlasterTexture()) };

    const upperWallMat = this.track(
      new THREE.MeshStandardMaterial({
        ...plaster,
        color: this.photo ? '#fbf4ea' : '#ffffff',
        roughness: 0.85,
        envMapIntensity: 0.4,
      })
    );
    const wainscotMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f5ece0',
        roughness: 0.56,
        envMapIntensity: 0.34,
      })
    );
    const trimWhiteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#fbf6ed',
        roughness: 0.42,
        envMapIntensity: 0.42,
      })
    );
    const wallCapMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#5a3a23',
        roughness: 0.52,
        metalness: 0.04,
      })
    );

    const tinted = <T extends THREE.Material>(mat: T): T => {
      if (!this.photo) return mat;
      const copy = this.track(mat.clone()) as T;
      copy.vertexColors = true;
      return copy;
    };

    // Window centers fit cleanly between Wardrobe, Nightstands & Vanity on Small,
    // and directly above the two built-in WindowSeat bays on Large!
    const winW = large ? 148 : 136;
    const winH = 138;
    const winCenterY = 148;
    const winCentersX = large ? [448, W - 448] : [290, 1008];
    const windows = { centers: winCentersX, y: winCenterY, width: winW, height: winH };

    // 1. North Wall with real recessed window openings & baked cornice/curtain vertex AO
    const northLower = new THREE.Mesh(
      this.track(
        this.photo
          ? windowWall(W, 0, chairRailY, wallT, windows)
          : new THREE.BoxGeometry(W, chairRailY, wallT)
      ),
      tinted(wainscotMat)
    );
    northLower.position.set(W / 2, chairRailY / 2, wallT / 2);
    northLower.castShadow = true;
    northLower.receiveShadow = true;
    this.root.add(northLower);

    const upperH = ceilingY - chairRailY;
    const northUpper = new THREE.Mesh(
      this.track(
        this.photo
          ? windowWall(W, chairRailY, ceilingY, wallT, windows)
          : new THREE.BoxGeometry(W, upperH, wallT)
      ),
      tinted(upperWallMat)
    );
    northUpper.position.set(W / 2, chairRailY + upperH / 2, wallT / 2);
    northUpper.receiveShadow = true;
    this.root.add(northUpper);

    // Baseboard, shoe moulding, chair rail (stopped at window casings), crown moulding & cutaway cap
    const northBase = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(W - wallT * 2 + 2, baseH, 2.8)),
      trimWhiteMat
    );
    northBase.position.set(W / 2, baseH / 2, wallT + 1.1);
    northBase.receiveShadow = true;

    const northShoe = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W - wallT * 2 + 2, 2.6, 2.2, 2, 0.9)),
      this.whiteOakMat
    );
    northShoe.position.set(W / 2, 1.3, wallT + 2.6);
    this.root.add(northBase, northShoe);

    const railEnds = [
      wallT - 2,
      ...winCentersX.flatMap((cx) => [cx - winW / 2 - 4, cx + winW / 2 + 4]),
      W - wallT + 2,
    ];
    for (let i = 0; i < railEnds.length; i += 2) {
      const span = railEnds[i + 1] - railEnds[i];
      if (span <= 4) continue;
      const rail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(span, 4.8, 4.4, 2, 1.3)),
        trimWhiteMat
      );
      rail.position.set((railEnds[i] + railEnds[i + 1]) / 2, chairRailY + 0.5, wallT + 1.2);
      rail.receiveShadow = true;
      this.root.add(rail);
    }

    const northCrown = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(W - wallT * 2 + 4, 8.5, 5.4)),
      trimWhiteMat
    );
    northCrown.position.set(W / 2, ceilingY - 4.5, wallT + 1.6);

    const northCap = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W + 4, 5.4, wallT + 5, 2, 1.2)),
      wallCapMat
    );
    northCap.position.set(W / 2, ceilingY + 2.2, wallT / 2);
    this.root.add(northCrown, northCap);

    // Mitered Shaker wainscot raised panel frames along North Wall
    const nPanelGeo = this.track(
      this.photo ? panelMoulding() : new RoundedBoxGeometry(58, 50, 2.2, 2, 0.7)
    );
    const nPanelCount = Math.round(16 * (W / 1200));
    const nPanels = new THREE.InstancedMesh(nPanelGeo, tinted(trimWhiteMat), nPanelCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nPanelCount; i++) {
      const px = 72 + (i / (nPanelCount - 1)) * (W - 144);
      const underSill = winCentersX.some((cx) => Math.abs(px - cx) < winW / 2 + 26);
      dummy.scale.set(1, underSill ? 0.78 : 0.96, 1);
      dummy.position.set(px, underSill ? 43 : baseH + 34.5, wallT + 0.6);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      nPanels.setMatrixAt(i, dummy.matrix);
    }
    nPanels.receiveShadow = true;
    this.root.add(nPanels);

    // 2. Two Grand Recessed Double-Casement Bedroom Windows + Tied Linen Drapes + Window Sun Projectors
    const fallbackSky = this.photo ? null : this.track(makeFallbackGardenTexture());
    for (let wi = 0; wi < winCentersX.length; wi++) {
      const wx = winCentersX[wi];
      this.buildCasementWindow(
        wx,
        winCenterY,
        wallT,
        winW,
        winH,
        fallbackSky ?? this.photo!.picture(wi === 0 ? 'garden-west' : 'garden-east'),
        trimWhiteMat,
        large ? 1.07 : 0.86,
        wi === 0
      );

      if (this.photo) {
        const sun = windowSun(wx, winCenterY, wallT, winW, winH);
        sun.shadow.mapSize.set(512, 512);
        sun.shadow.camera.near = 1320;
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.normalBias = 0.45;
        sun.shadow.radius = 2.5;
        this.track(sun.map!);
        this.track(sun.shadow);
        this.windowLights.push(sun);
        this.root.add(sun, sun.target);
      }
    }

    // Soft translucent golden sunbeam shafts slanting through the windows
    const beamTex = this.track(makeSunbeamTexture());
    for (const wx of winCentersX) {
      const beam = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(172, 510)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: beamTex,
            transparent: true,
            opacity: 0.075,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          })
        )
      );
      beam.position.set(wx + 100, 62, wallT + 190);
      beam.rotation.set(-1.18, -0.2, 0.5);
      this.sunbeams.push(beam);
      this.root.add(beam);
    }

    // 3. Upper West & East Side Walls (z = 0..openY) + Recessed Walnut Bedroom Door on East Wall
    const doorCenterZ = large ? 252 : 230;
    this.buildSideWall(true, W, openY, ceilingY, chairRailY, baseH, wallT, upperWallMat, wainscotMat, trimWhiteMat, wallCapMat);
    this.buildSideWall(false, W, openY, ceilingY, chairRailY, baseH, wallT, upperWallMat, wainscotMat, trimWhiteMat, wallCapMat, doorCenterZ);
    this.buildRecessedBedroomDoor(W - wallT, doorCenterZ, trimWhiteMat);

    // 4. Trio of Framed Gallery Fine-Art Prints Centered Above the Bed Headboard
    const artKinds: ('eucalyptus' | 'sunrise-hills' | 'sleeping-cat')[] = [
      'eucalyptus',
      'sunrise-hills',
      'sleeping-cat',
    ];
    const artSpacing = large ? 98 : 88;
    for (let i = 0; i < 3; i++) {
      const ax = W / 2 + (i - 1) * artSpacing;
      this.addFramedArt(ax, 172, wallT + 1.5, 66, 80, 0, artKinds[i]);
    }

    // 5. Recessed Brass Floor HVAC Registers & Wall Outlets
    this.buildArchitecturalHardware(W, wallT, winCentersX, large);

    // 6. Adjoining West Hallway & East Sunlit Reading Veranda Beyond the Cutaway Walls
    this.buildAdjoiningSpaces(arena, wallT, ceilingY, baseH, wainscotMat, trimWhiteMat, wallCapMat);
  }

  private buildSideWall(
    isLeft: boolean,
    W: number,
    openY: number,
    ceilingY: number,
    chairRailY: number,
    baseH: number,
    wallT: number,
    upperWallMat: THREE.MeshStandardMaterial,
    wainscotMat: THREE.MeshStandardMaterial,
    trimWhiteMat: THREE.MeshStandardMaterial,
    wallCapMat: THREE.MeshStandardMaterial,
    doorZ?: number
  ): void {
    const cx = isLeft ? wallT / 2 : W - wallT / 2;
    const innerX = isLeft ? wallT : W - wallT;
    const dir = isLeft ? 1 : -1;
    const len = openY - wallT;
    const cz = wallT + len / 2;

    const shadeSideWall = (geo: THREE.BufferGeometry, bottom: number, top: number) => {
      if (!this.photo) return;
      const { position } = geo.attributes;
      const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
      for (let i = 0; i < position.count; i++) {
        const zWorld = position.getZ(i) + cz;
        const yWorld = position.getY(i) + (top + bottom) / 2;
        const northCorner = Math.max(0, zWorld - wallT);
        const edge = Math.min(yWorld - bottom, top - yWorld);
        const light =
          (1 - 0.36 * Math.exp(-northCorner / 28)) *
          (1 - 0.29 * Math.exp(-edge / 14));
        color.setXYZ(i, light, light * 0.986, light * 0.952);
      }
      geo.setAttribute('color', color);
    };

    const lowerGeo = this.track(new THREE.BoxGeometry(wallT, chairRailY, len, 1, 10, Math.ceil(len / 12)));
    shadeSideWall(lowerGeo, 0, chairRailY);
    const sideLowerMat = this.photo ? this.track(wainscotMat.clone()) : wainscotMat;
    if (this.photo) sideLowerMat.vertexColors = true;
    const lower = new THREE.Mesh(lowerGeo, sideLowerMat);
    lower.position.set(cx, chairRailY / 2, cz);
    lower.castShadow = true;
    lower.receiveShadow = true;

    const upperH = ceilingY - chairRailY;
    const upperGeo = this.track(new THREE.BoxGeometry(wallT, upperH, len, 1, 14, Math.ceil(len / 12)));
    if (this.photo) {
      const uv = upperGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, (uv.getX(i) * len) / W);
      }
      shadeSideWall(upperGeo, chairRailY, ceilingY);
    }
    const sideUpperMat = this.photo ? this.track(upperWallMat.clone()) : upperWallMat;
    if (this.photo) sideUpperMat.vertexColors = true;
    const upper = new THREE.Mesh(upperGeo, sideUpperMat);
    upper.position.set(cx, chairRailY + upperH / 2, cz);
    upper.receiveShadow = true;
    this.root.add(lower, upper);

    // Cutaway walnut end pilaster & top cap
    const endPilaster = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(wallT + 4, ceilingY + 3, 12, 2, 1.4)),
      this.darkWalnutMat
    );
    endPilaster.position.set(cx, ceilingY / 2, openY - 3);
    endPilaster.castShadow = true;
    endPilaster.receiveShadow = true;

    const topCap = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(wallT + 5, 5.4, len + 10, 2, 1.2)),
      wallCapMat
    );
    topCap.position.set(cx, ceilingY + 2.2, cz + 2);

    const crown = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(5.2, 8.5, len - 4)),
      trimWhiteMat
    );
    crown.position.set(innerX + dir * 1.6, ceilingY - 4.5, cz);
    this.root.add(endPilaster, topCap, crown);

    // Baseboard & chair rail segments (skipping East doorway if present)
    const zRanges =
      doorZ !== undefined
        ? [
            [wallT, doorZ - 58],
            [doorZ + 58, openY - 8],
          ]
        : [[wallT, openY - 8]];
    for (const [z0, z1] of zRanges) {
      const segLen = z1 - z0;
      if (segLen <= 8) continue;
      const midZ = (z0 + z1) / 2;
      const base = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(2.8, baseH, segLen)),
        trimWhiteMat
      );
      base.position.set(innerX + dir * 1.1, baseH / 2, midZ);
      base.receiveShadow = true;

      const rail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(4.2, 4.8, segLen, 2, 1.2)),
        trimWhiteMat
      );
      rail.position.set(innerX + dir * 1.2, chairRailY + 0.5, midZ);
      rail.receiveShadow = true;
      this.root.add(base, rail);
    }

    // Shaker wainscot raised panel mouldings on inner side walls
    const pGeo = this.track(
      this.photo
        ? panelMoulding().rotateY((dir * Math.PI) / 2)
        : new RoundedBoxGeometry(2.2, 50, 56, 2, 0.7)
    );
    const pMat = this.photo ? this.track(trimWhiteMat.clone()) : trimWhiteMat;
    if (this.photo) pMat.vertexColors = true;
    for (let pz = 78; pz <= openY - 42; pz += 74) {
      if (doorZ !== undefined && Math.abs(pz - doorZ) < 76) continue;
      const panel = new THREE.Mesh(pGeo, pMat);
      panel.position.set(innerX + dir * 0.6, baseH + 34.5, pz);
      panel.receiveShadow = true;
      this.root.add(panel);
    }

    // Warm Brushed-Brass & Opal-Glass Globe Wall Sconces + Framed Side-Wall Art on West Wall
    const sconceZ = isLeft ? openY * 0.52 : doorZ !== undefined ? doorZ - 82 : openY * 0.42;
    this.addBrassWallSconce(innerX, 152, sconceZ, dir);
    if (isLeft) {
      this.addFramedArt(
        innerX + 1.5,
        148,
        openY * 0.3,
        62,
        76,
        Math.PI / 2,
        'abstract-arch'
      );
      this.addFramedArt(
        innerX + 1.5,
        148,
        openY * 0.74,
        62,
        76,
        Math.PI / 2,
        'eucalyptus'
      );
    }
  }

  private addBrassWallSconce(wallX: number, y: number, z: number, dir: number): void {
    const sg = new THREE.Group();
    sg.position.set(wallX, y, z);

    const backplate = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.2, 5.2, 1.8, 20)),
      this.brassMat
    );
    backplate.rotation.z = Math.PI / 2;
    backplate.position.x = dir * 0.9;

    const arm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(1.1, 1.1, 8.5, 12)),
      this.brassMat
    );
    arm.rotation.z = Math.PI / 2;
    arm.position.set(dir * 5.0, -2.0, 0);

    const cup = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.2, 2.2, 3.4, 16)),
      this.brassMat
    );
    cup.position.set(dir * 8.6, 0.2, 0);

    const globe = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(7.6, 20, 16)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff5e0',
          emissive: new THREE.Color('#ffbe6b'),
          emissiveIntensity: 0.78,
          roughness: 0.28,
        })
      )
    );
    globe.position.set(dir * 8.6, 7.6, 0);

    sg.add(backplate, arm, cup, globe);
    this.addWarmHalo(sg, dir * 8.6, 6.0, 0, 38, 0.3, z * 0.05);
    this.root.add(sg);
  }

  private buildCasementWindow(
    wx: number,
    wy: number,
    wallT: number,
    winW: number,
    winH: number,
    skyTex: THREE.Texture,
    trimMat: THREE.MeshStandardMaterial,
    drapeScaleX: number,
    isLeft: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(wx, wy, wallT);

    // Outer stepped painted architectural casing + projecting bullnose window sill + apron
    const casingT = 7.4;
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(casingT, winH + casingT * 2, 3.6, 2, 0.9)),
        trimMat
      );
      jamb.position.set(side * (winW / 2 + casingT / 2 - 0.5), 0, 1.4);
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);
    }
    const head = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingT * 2 + 4, casingT + 1.5, 4.4, 2, 1.0)),
      trimMat
    );
    head.position.set(0, winH / 2 + casingT / 2, 1.8);
    head.castShadow = true;

    const sill = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingT * 2 + 10, 4.4, 13.5, 2, 1.4)),
      trimMat
    );
    sill.position.set(0, -winH / 2 - 2.0, 4.6);
    sill.castShadow = true;
    sill.receiveShadow = true;

    const apron = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingT * 2 - 2, 5.2, 3.2, 2, 0.9)),
      trimMat
    );
    apron.position.set(0, -winH / 2 - 6.2, 1.5);
    g.add(head, sill, apron);

    // Recessed sunlit garden view glass pane (inset 9 cm when using Blender Sash!)
    const glassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: skyTex,
        emissiveMap: skyTex,
        color: this.photo ? '#ffe1b8' : '#ffffff',
        emissive: new THREE.Color(this.photo ? '#ffc785' : '#ffffff'),
        emissiveIntensity: this.photo ? 1.1 : 0.65,
        roughness: 0.06,
        clearcoat: 1.0,
      })
    );
    const glassPane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(winW - 2, winH - 2)),
      glassMat
    );
    glassPane.position.z = this.photo ? -9 : 0.6;
    g.add(glassPane);

    // 6-lite casement sash + brass cremone latch
    const sashStart = g.children.length;
    const centerStile = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.6, winH - 2, 3.2, 2, 0.8)),
      trimMat
    );
    g.add(centerStile);
    for (const ry of [-winH / 6, winH / 6]) {
      const muntin = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(winW - 4, 2.4, 2.6, 2, 0.6)),
        trimMat
      );
      muntin.position.y = ry;
      g.add(muntin);
    }
    this.photo?.replace('Sash', g, sashStart, (model) => {
      model.scale.x = winW / 148;
    });

    const latchPlate = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(2.2, 9.5, 1.4, 1, 0.4)),
      this.brassMat
    );
    latchPlate.position.set(0, -3, this.photo ? -1.2 : 3.2);
    const latchHandle = new THREE.Mesh(
      this.track(new CylinderLatchGeometry()),
      this.brassMat
    );
    latchHandle.position.set(0.6, -6.2, this.photo ? -0.4 : 4.2);
    latchHandle.rotation.z = 0.26;
    g.add(latchPlate, latchHandle);

    // Window-sill miniature terracotta succulent/pothos pot
    const potX = isLeft ? -winW * 0.23 : winW * 0.22;
    const miniPot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.4, 3.3, 7.6, 16)),
      this.track(new THREE.MeshStandardMaterial({ color: '#c87355', roughness: 0.62 }))
    );
    miniPot.position.set(potX, -winH / 2 + 3.8, 6.2);
    miniPot.castShadow = true;
    const miniCrown = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(5.2, 12, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: '#4c7e47', roughness: 0.62 }))
    );
    miniCrown.position.set(potX, -winH / 2 + 9.0, 6.2);
    g.add(miniPot, miniCrown);
    this.photo?.replace('Pothos', g, g.children.length - 1, (model) => {
      model.position.set(potX, -winH / 2 + 0.4, 5.8);
      model.scale.setScalar(0.58);
    });

    // Floor-to-Ceiling Tied Blush-Terracotta Linen Drapes + Sheer Ivory Voile
    const curtainStart = g.children.length;
    for (const side of [-1, 1]) {
      const fallbackDrape = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(28, 206, 10, 2, 3)),
        this.track(new THREE.MeshStandardMaterial({ color: '#c9796b', roughness: 0.88 }))
      );
      fallbackDrape.position.set(side * (winW / 2 + 16), -26, 9);
      g.add(fallbackDrape);
    }
    this.photo?.replace('Curtains', g, curtainStart, (model) => {
      model.scale.x = drapeScaleX;
    });

    // Brushed-brass curtain rod, wall brackets & turned spherical finials
    const rodLen = (winW + 76) * drapeScaleX;
    const rod = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(1.45, 1.45, rodLen, 16)),
      this.brassMat
    );
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, 81, 8.2);
    rod.castShadow = true;
    g.add(rod);

    for (const sx of [-1, 1]) {
      const finial = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(3.4, 16, 14)),
        this.brassMat
      );
      finial.position.set(sx * (rodLen / 2 + 2.2), 81, 8.2);
      finial.castShadow = true;

      const bracket = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.9, 0.9, 8.4, 10)),
        this.brassMat
      );
      bracket.rotation.x = Math.PI / 2;
      bracket.position.set(sx * (rodLen / 2 - 14), 81, 4.1);
      g.add(finial, bracket);
    }

    this.root.add(g);
  }

  private buildRecessedBedroomDoor(
    wallInnerX: number,
    cz: number,
    trimMat: THREE.MeshStandardMaterial
  ): void {
    const g = new THREE.Group();
    g.position.set(wallInnerX, 0, cz);

    const doorW = 103;
    const doorH = 220;
    const casingW = 7.4;

    for (const sz of [-1, 1]) {
      const jamb = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.6, doorH + casingW, casingW, 2, 0.8)),
        trimMat
      );
      jamb.position.set(-1.5, (doorH + casingW) / 2, sz * (doorW / 2 + casingW / 2 - 0.5));
      jamb.castShadow = true;
      jamb.receiveShadow = true;
      g.add(jamb);
    }
    const header = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.4, casingW + 1.4, doorW + casingW * 2 + 4, 2, 1.0)),
      trimMat
    );
    header.position.set(-1.8, doorH + casingW / 2, 0);
    header.castShadow = true;
    g.add(header);

    const slabStart = g.children.length;
    const fallbackSlab = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.6, doorH, doorW)),
      this.walnutMat
    );
    fallbackSlab.position.set(-0.6, doorH / 2, 0);
    g.add(fallbackSlab);

    this.photo?.replace('Door', g, slabStart, (model) => {
      model.rotation.y = -Math.PI / 2;
    });

    // 3 brass mortise hinges + brass lever handle & escutcheon
    for (const hy of [34, 108, 180]) {
      const hinge = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.95, 0.95, 7.6, 10)),
        this.brassMat
      );
      hinge.position.set(-2.4, hy, -doorW / 2 + 1.2);
      g.add(hinge);
    }

    const handleZ = doorW / 2 - 11;
    const xOff = this.photo ? -3.4 : -1.8;
    const rosette = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(2.9, 2.9, 1.1, 18)),
      this.brassMat
    );
    rosette.rotation.z = Math.PI / 2;
    rosette.position.set(xOff, 98, handleZ);

    const neck = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.95, 0.95, 4.4, 12)),
      this.brassMat
    );
    neck.rotation.z = Math.PI / 2;
    neck.position.set(xOff - 2.2, 98, handleZ);

    const lever = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(1.8, 1.9, 12.2, 2, 0.7)),
      this.brassMat
    );
    lever.position.set(xOff - 4.0, 98, handleZ - 4.6);

    const saddle = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(6.5, 1.4, doorW + 4, 2, 0.6)),
      this.whiteOakMat
    );
    saddle.position.set(-1.6, 0.7, 0);
    g.add(rosette, neck, lever, saddle);

    this.root.add(g);
  }

  private addFramedArt(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY: number,
    kind: 'eucalyptus' | 'sunrise-hills' | 'sleeping-cat' | 'abstract-arch'
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, h, 3.4, 2, 0.8)),
      this.walnutMat
    );
    frame.castShadow = true;
    frame.receiveShadow = true;

    const artTex = this.track(makeBedroomArtTexture(kind));
    const print = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w - 6.4, h - 6.4)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: artTex,
          roughness: 0.14,
          clearcoat: 0.85,
          clearcoatRoughness: 0.1,
          envMapIntensity: 0.65,
        })
      )
    );
    print.position.z = 1.82;
    g.add(frame, print);
    this.root.add(g);
  }

  private buildArchitecturalHardware(
    W: number,
    wallT: number,
    winCentersX: number[],
    large: boolean
  ): void {
    // Slotted brushed-brass HVAC floor registers centered beneath windows (skip where WindowSeat covers on Large)
    if (!large) {
      for (const wx of winCentersX) {
        const vx = wx + (wx < W / 2 ? 62 : -52);
        const rim = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(28, 0.5, 13, 1, 0.2)),
          this.brassMat
        );
        rim.position.set(vx, 0.25, wallT + 22);
        const grille = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(24, 0.56, 9.5)),
          this.track(new THREE.MeshStandardMaterial({ color: '#261a12', roughness: 0.8 }))
        );
        grille.position.set(vx, 0.26, wallT + 22);
        this.root.add(rim, grille);
      }
    }

    // Ivory duplex wall electrical outlets along North wainscoting
    const outletMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#faf3e8', roughness: 0.36 })
    );
    for (const ox of [winCentersX[0] - 84, winCentersX[1] + 82]) {
      const plate = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(7.2, 11.4, 1.0, 1, 0.3)),
        outletMat
      );
      plate.position.set(ox, 28, wallT + 0.8);
      this.root.add(plate);
    }
  }

  private buildAdjoiningSpaces(
    arena: ArenaMap,
    wallT: number,
    ceilingY: number,
    baseH: number,
    wainscotMat: THREE.MeshStandardMaterial,
    trimWhiteMat: THREE.MeshStandardMaterial,
    wallCapMat: THREE.MeshStandardMaterial
  ): void {
    const { width: W, height: H } = arena;
    const openY = H * BEDROOM_WALL_FRACTION;

    // Continuing exterior North walls beyond both sides of the cutaway bedroom
    const extWallMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ead8c0', roughness: 0.84 })
    );
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : W;
      const extW = 1650;
      const cx = edge + side * (extW / 2);
      const wall = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(extW, ceilingY, wallT)),
        extWallMat
      );
      wall.position.set(cx, ceilingY / 2, wallT / 2);
      wall.receiveShadow = true;

      const lower = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(extW, baseH, 3.0)),
        trimWhiteMat
      );
      lower.position.set(cx, baseH / 2, wallT + 1.2);

      const cap = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(extW, 5.4, wallT + 5, 2, 1.2)),
        wallCapMat
      );
      cap.position.set(cx, ceilingY + 2.2, wallT / 2);
      this.root.add(wall, lower, cap);
    }

    // 1. West Hallway: Woven Terracotta Kilim Runner Rug + Gallery Art + Ceramic Palm Planter
    const hallX = -132;
    const runnerW = 152;
    const runnerD = H * 0.84;
    const runnerZ = H * 0.58;
    this.addRectAo(hallX, 0.05, runnerZ, runnerW + 18, runnerD + 18, 0.48);

    const runnerBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(runnerW, 1.2, runnerD, 2, 0.6)),
      this.track(new THREE.MeshStandardMaterial({ color: '#70443b', roughness: 0.9 }))
    );
    runnerBase.position.set(hallX, 0.6, runnerZ);
    runnerBase.receiveShadow = true;

    const runnerTop = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(runnerW - 12, 0.4, runnerD - 14, 1, 0.2)),
      this.track(new THREE.MeshStandardMaterial({ color: '#be6553', roughness: 0.92 }))
    );
    runnerTop.position.set(hallX, 1.25, runnerZ);
    runnerTop.receiveShadow = true;
    this.root.add(runnerBase, runnerTop);

    for (let z = runnerZ - runnerD * 0.36; z <= runnerZ + runnerD * 0.38; z += 96) {
      const diamond = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(44, 0.3, 44)),
        this.track(new THREE.MeshStandardMaterial({ color: '#eedbc0', roughness: 0.9 }))
      );
      diamond.rotation.y = Math.PI / 4;
      diamond.position.set(hallX, 1.42, z);
      diamond.receiveShadow = true;
      this.root.add(diamond);
    }

    this.addFramedArt(-124, 148, wallT + 2.0, 74, 88, 0, 'sunrise-hills');
    this.addFramedArt(-234, 148, wallT + 2.0, 74, 88, 0, 'eucalyptus');
    this.addDecorativePlanter(-118, 0, openY - 120, 1.05, true);

    // 2. East Sunlit Reading Veranda: Grooved Teak/Oak Deck Planks, Lounge Chair, Side Table & Planters
    const balX = W + 154;
    const deckW = 246;
    const deckD = H * 0.88;
    const deckZ = H * 0.6;
    this.addRectAo(balX, 0.06, deckZ, deckW + 18, deckD + 18, 0.45);

    const deckPlinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(deckW, 2.6, deckD, 2, 1.0)),
      this.whiteOakMat
    );
    deckPlinth.position.set(balX, 1.3, deckZ);
    deckPlinth.receiveShadow = true;
    this.root.add(deckPlinth);

    const grooveMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#5c3920', roughness: 0.85 })
    );
    for (let i = -4; i <= 4; i++) {
      const groove = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(2.0, 0.35, deckD - 10)),
        grooveMat
      );
      groove.position.set(balX + i * 24, 2.65, deckZ);
      this.root.add(groove);
    }

    // Veranda walnut & sage-linen lounge chair + side table
    const chairX = W + 160;
    const chairZ = openY + 178;
    this.buildVerandaLoungeVignette(chairX, 2.6, chairZ, wainscotMat);
    this.addDecorativePlanter(W + 152, 2.6, openY + 38, 1.0, true);
    this.addDecorativePlanter(W + 178, 2.6, H - 105, 0.88, false);
  }

  private buildVerandaLoungeVignette(
    x: number,
    y: number,
    z: number,
    stoneMat: THREE.MeshStandardMaterial
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const fabricBump = this.track(createUpholsteryBumpTexture());
    const sageLinen = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#739886',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 0.8 }),
        roughness: 0.86,
        sheen: 0.75,
        sheenColor: new THREE.Color('#e3f0e8'),
      })
    );

    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(92, 16, 92, 3, 2.6)),
      this.walnutMat
    );
    frame.position.y = 20;
    frame.castShadow = true;

    const seat = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(84, 15, 84, 3, 4.2)),
      sageLinen
    );
    seat.position.y = 35;
    seat.castShadow = true;

    const back = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(20, 48, 82, 3, 4.0)),
      sageLinen
    );
    back.position.set(32, 58, 0);
    back.rotation.z = -0.14;
    back.castShadow = true;

    // Round walnut pedestal side table + stone top + teacup
    const ped = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(11, 16, 44, 24)),
      this.walnutMat
    );
    ped.position.set(-16, 22, 108);
    ped.castShadow = true;

    const tableTop = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(28, 28, 4, 28)),
      stoneMat
    );
    tableTop.position.set(-16, 45, 108);
    tableTop.castShadow = true;

    g.add(frame, seat, back, ped, tableTop);
    this.root.add(g);
  }

  private addDecorativePlanter(
    x: number,
    y: number,
    z: number,
    s: number,
    tallPalm: boolean
  ): void {
    const pg = new THREE.Group();
    pg.position.set(x, y, z);

    this.addRoundAo(x, y + 0.08, z, 52 * s, 52 * s, 0.5);

    const pot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(17 * s, 13 * s, 32 * s, 24)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#f3e7d5',
          roughness: 0.28,
          envMapIntensity: 0.9,
        })
      )
    );
    pot.position.y = 16 * s;
    pot.castShadow = true;
    pot.receiveShadow = true;

    const rim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(17 * s, 1.2 * s, 8, 24)),
      this.track(new THREE.MeshStandardMaterial({ color: '#c8735e', roughness: 0.35 }))
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 31.5 * s;
    pg.add(pot, rim);

    const foliageStart = pg.children.length;
    const crown = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(20 * s, 14, 12)),
      this.track(new THREE.MeshStandardMaterial({ color: '#4d7c46', roughness: 0.62 }))
    );
    crown.position.y = 48 * s;
    pg.add(crown);

    this.photo?.replace(tallPalm ? 'Palm' : 'Pothos', pg, foliageStart, (model) => {
      if (tallPalm) {
        model.position.y = -8 * s;
        model.scale.setScalar(0.86 * s);
      } else {
        model.position.y = 18 * s;
        model.scale.setScalar(1.35 * s);
      }
    });

    this.root.add(pg);
  }

  // ---------------------------------------------------------------------------
  // C. Photorealistic Bedroom Furniture & Obstacles (Small & Large)
  // ---------------------------------------------------------------------------

  private buildObstacles(arena: ArenaMap): void {
    const large = arena.size === 'large';
    const caneTex = createCaneWebbingTextures();
    this.track(caneTex.map);
    this.track(caneTex.bumpMap);

    const headboardObs = arena.obstacles.find((o) => o.prop === 'bed-headboard');

    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      const cx = obs.x + obs.w / 2;
      const cz = obs.y + obs.h / 2;
      const surfY = getArenaSurfaceY(arena, cx, cz);

      switch (obs.prop) {
        case 'bed-headboard':
          // Unified into the hero BedSmall / BedLarge sculpture placed at `bed-main`
          break;
        case 'bed-main':
          this.buildHeroBed(obs, headboardObs, cx, cz, large);
          break;
        case 'nightstand-left':
          this.buildNightstand(obs, cx, cz, true);
          break;
        case 'nightstand-right':
          this.buildNightstand(obs, cx, cz, false);
          break;
        case 'wardrobe':
          this.buildWardrobe(obs, cx, cz);
          break;
        case 'vanity':
          this.buildVanity(obs, cx, cz);
          break;
        case 'vanity-stool':
          this.buildVanityStool(obs, cx, cz, surfY);
          break;
        case 'dresser':
          this.buildDresser(obs, cx, cz);
          break;
        case 'bedroom-plant':
          this.buildEastPlantAndFloorLamp(obs, cx, cz);
          break;
        case 'privacy-screen':
          this.buildPrivacyScreen(obs, cx, cz, cx > arena.width / 2, caneTex);
          break;
        case 'bed-bench':
          this.buildBedBench(obs, cx, cz, surfY);
          break;
        case 'blanket-trunk':
          this.buildBlanketTrunk(obs, cx, cz, surfY);
          break;
        case 'cat-lounger':
          this.buildCatLounger(obs, cx, cz, surfY);
          break;
        case 'ottoman':
          this.buildOttoman(obs, cx, cz, surfY);
          break;
        case 'window-seat':
          this.buildWindowSeat(obs, cx, cz);
          break;
        case 'pouf-stool':
          this.buildPoufStool(obs, cx, cz, surfY);
          break;
        case 'bed-side-bench':
          this.buildSideBench(obs, cx, cz, surfY);
          break;
        case 'bedroom-coffee-table':
          this.buildBedroomTeaTable(obs, cx, cz, surfY);
          break;
        case 'floor-cushion':
          this.buildFloorCushion(obs, cx, cz, surfY, cx < arena.width / 2);
          break;
        case 'bedroom-cat-tower':
          this.buildBedroomCatTower(obs, cx, cz, surfY);
          break;
        case 'bedroom-bookcase':
          this.buildLowBookcase(obs, cx, cz, surfY);
          break;
      }
    }
  }

  private buildHeroBed(
    obs: RectObstacle,
    headObs: RectObstacle | undefined,
    cx: number,
    cz: number,
    large: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const headH = headObs?.h ?? (large ? 46 : 42);
    const fullD = obs.h + headH;
    const fullCz = cz - headH / 2;

    // Grounded under-bed ambient occlusion shadow pad + 6 leg contact shadow discs
    this.addRectAo(cx, 0.12, fullCz + 3, obs.w + 26, fullD + 18, 0.78);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 0, 1]) {
        const lx = sx * (obs.w / 2 - 13);
        const lz = sz * (obs.h / 2 - 13);
        const legFloorY = getArenaSurfaceY(this.arena, cx + lx, cz + lz) + 0.16;
        this.addLegContact(g, lx, legFloorY, lz, 21);
      }
    }

    const start = g.children.length;
    const fallbackBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 22, obs.h, 2, 3)),
      this.walnutMat
    );
    fallbackBase.position.y = 18;
    const fallbackMattress = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 6, 20, obs.h - 6, 2, 4)),
      this.track(new THREE.MeshStandardMaterial({ color: '#df9487', roughness: 0.88 }))
    );
    fallbackMattress.position.y = 36;
    const fallbackHead = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 4, 110, headH, 2, 4)),
      this.walnutMat
    );
    fallbackHead.position.set(0, 56, -obs.h / 2 - headH / 2);
    g.add(fallbackBase, fallbackMattress, fallbackHead);

    this.photo?.replace(large ? 'BedLarge' : 'BedSmall', g, start);
    this.root.add(g);
  }

  private buildNightstand(
    obs: RectObstacle,
    cx: number,
    cz: number,
    isLeft: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx, 0.1, cz + 2, obs.w + 18, obs.h + 18, 0.72);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addLegContact(g, sx * (obs.w / 2 - 8), 0.14, sz * (obs.h / 2 - 8), 16);
      }
    }

    const sxScale = obs.w / 80;
    const szScale = obs.h / 78;
    const topY = 67.5;
    const lampX = isLeft ? -11 * sxScale : 11 * sxScale;
    const lampZ = -7 * szScale;

    const start = g.children.length;
    const fallbackBox = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 50, obs.h, 2, 2.5)),
      this.walnutMat
    );
    fallbackBox.position.y = 40;
    g.add(fallbackBox);

    this.photo?.replace('Nightstand', g, start, (model) => {
      model.scale.set(sxScale, 1, szScale);
    });

    const lampStart = g.children.length;
    const fallbackShade = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(12, 17, 18, 20)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#ffe6b8',
          emissive: '#ffb866',
          emissiveIntensity: 0.6,
        })
      )
    );
    fallbackShade.position.set(lampX, topY + 32, lampZ);
    g.add(fallbackShade);

    this.photo?.replace(isLeft ? 'LampSage' : 'LampRose', g, lampStart, (model) => {
      model.position.set(lampX, topY, lampZ);
    });

    const propStart = g.children.length;
    this.photo?.replace(isLeft ? 'BedsideLeft' : 'BedsideRight', g, propStart, (model) => {
      model.position.set(0, topY, 0);
    });

    // Crisp painted analog dial + glass crystal on the right nightstand's twin-bell alarm clock
    if (!isLeft) {
      const clockX = -16;
      const clockY = topY + 10.6;
      const clockZ = 13 + 2.65;
      const faceTex = this.track(makeAlarmClockFaceTexture());
      const dial = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(8.1, 28)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            map: faceTex,
            roughness: 0.12,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
          })
        )
      );
      dial.position.set(clockX, clockY, clockZ);
      g.add(dial);
    }

    // Warm bedside lamp glow halo + physical warm PointLight illuminating headboard & bed
    this.addWarmHalo(g, lampX, topY + 24, lampZ, 54, 0.34, isLeft ? 0.7 : 2.4);
    if (this.photo) {
      const bulb = new THREE.PointLight(0xffb464, 1750, 140, 2);
      bulb.position.set(lampX, topY + 30, lampZ);
      g.add(bulb);
    }

    this.root.add(g);
  }

  private buildWardrobe(obs: RectObstacle, cx: number, cz: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx, 0.1, cz + 3, obs.w + 22, obs.h + 20, 0.78);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addLegContact(g, sx * (obs.w / 2 - 10), 0.14, sz * (obs.h / 2 - 10), 19);
      }
    }

    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 184, obs.h, 2, 3)),
      this.walnutMat
    );
    fallback.position.y = 94;
    g.add(fallback);

    this.photo?.replace('Wardrobe', g, start, (model) => {
      model.scale.set(obs.w / 156, 1, obs.h / 92);
    });

    this.root.add(g);
  }

  private buildVanity(obs: RectObstacle, cx: number, cz: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx, 0.1, cz + 2, obs.w + 20, obs.h + 18, 0.68);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addLegContact(g, sx * (obs.w / 2 - 10), 0.14, sz * (obs.h / 2 - 10), 17);
      }
    }

    const sxScale = obs.w / 188;
    const szScale = obs.h / 86;

    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 16, obs.h, 2, 3)),
      this.walnutMat
    );
    fallback.position.y = 64;
    g.add(fallback);

    this.photo?.replace('Vanity', g, start, (model) => {
      model.scale.set(sxScale, 1, szScale);
    });

    // Lush trailing pothos foliage inside the glazed ceramic pot on the right corner of the vanity
    const plantStart = g.children.length;
    this.photo?.replace('Pothos', g, plantStart, (model) => {
      model.position.set(62 * sxScale, 73.5, 6 * szScale);
      model.scale.setScalar(0.95);
    });

    this.root.add(g);
  }

  private buildVanityStool(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRoundAo(cx, surfY + 0.1, cz, obs.w + 18, obs.h + 18, 0.56);
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) * Math.PI) / 2;
      this.addLegContact(g, Math.cos(a) * 23, surfY + 0.14, Math.sin(a) * 23, 15);
    }

    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(33, 33, 12, 24)),
      this.track(new THREE.MeshStandardMaterial({ color: '#e2998e', roughness: 0.85 }))
    );
    fallback.position.y = (obs.surfaceHeight ?? 34) - 6;
    g.add(fallback);

    this.photo?.replace('VanityStool', g, start);
    this.root.add(g);
  }

  private buildDresser(obs: RectObstacle, cx: number, cz: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx + 2, 0.1, cz, obs.w + 18, obs.h + 20, 0.74);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 0, 1]) {
        this.addLegContact(g, sx * (obs.w / 2 - 9), 0.14, sz * (obs.h / 2 - 12), 16);
      }
    }

    const top = obs.surfaceHeight ?? 54;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, top - 10, obs.h, 2, 2.5)),
      this.walnutMat
    );
    fallback.position.y = (top + 10) / 2;
    g.add(fallback);

    this.photo?.replace('Dresser', g, start, (model) => {
      model.scale.set(obs.w / 82, 1, obs.h / 184);
      this.occlusionFader.addBox(model, obs, top + 2);
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, top + 2);
  }

  private buildEastPlantAndFloorLamp(
    obs: RectObstacle,
    cx: number,
    cz: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRoundAo(cx - 8, 0.1, cz + 8, 56, 56, 0.62);
    this.addRoundAo(cx + 17, 0.1, cz - 14, 38, 38, 0.56);

    const start = g.children.length;
    const fallbackPot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(17, 14, 34, 22)),
      this.track(new THREE.MeshStandardMaterial({ color: '#f3e7d5', roughness: 0.3 }))
    );
    fallbackPot.position.set(-9, 22, 9);
    g.add(fallbackPot);

    this.photo?.replace('FloorPlantLamp', g, start, (model) => {
      this.occlusionFader.addBox(model, obs, 134);
    });

    const palmStart = g.children.length;
    const fallbackCrown = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(22, 14, 12)),
      this.track(new THREE.MeshStandardMaterial({ color: '#4d7a43', roughness: 0.6 }))
    );
    fallbackCrown.position.set(-9, 62, 9);
    g.add(fallbackCrown);

    this.photo?.replace('Palm', g, palmStart, (model) => {
      model.position.set(-9, -1, 9);
      model.scale.setScalar(0.92);
      this.occlusionFader.addBox(model, obs, 134);
    });

    this.addWarmHalo(g, 17, 108, -14, 62, 0.32, 3.8);
    if (this.photo) {
      const bulb = new THREE.PointLight(0xffb464, 1850, 155, 2);
      bulb.position.set(17, 114, -14);
      g.add(bulb);
    }

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 134);
  }

  private buildPrivacyScreen(
    obs: RectObstacle,
    cx: number,
    cz: number,
    isRight: boolean,
    caneTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const surfY = getArenaSurfaceY(this.arena, cx, cz);
    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 18, obs.h + 18, 0.64);

    const start = g.children.length;
    const caneMat = this.track(
      new THREE.MeshStandardMaterial({
        map: caneTex.map,
        bumpMap: caneTex.bumpMap,
        bumpScale: 0.6,
        roughness: 0.78,
      })
    );
    for (let i = 0; i < 3; i++) {
      const pz = -obs.h / 2 + (obs.h / 3) * (i + 0.5);
      const zig = ((i % 2 ? 1 : -1) * 5) * (isRight ? -1 : 1);
      const panel = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(8, 114, obs.h / 3 - 2, 2, 1.5)),
        caneMat
      );
      panel.position.set(zig, 58, pz);
      g.add(panel);
    }

    this.photo?.replace('Screen', g, start, (model) => {
      model.scale.set(isRight ? -1 : 1, 1, obs.h / 120);
      this.occlusionFader.addBox(model, obs, 120);
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 120);
  }

  private buildBedBench(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 22, obs.h + 20, 0.68);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * (obs.w / 2 - 13);
        const lz = sz * (obs.h / 2 - 10);
        const ly = getArenaSurfaceY(this.arena, cx + lx, cz + lz) + 0.15;
        this.addLegContact(g, lx, ly, lz, 17);
      }
    }

    const top = obs.surfaceHeight ?? 36;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 12, obs.h, 2, 4)),
      this.track(new THREE.MeshStandardMaterial({ color: '#f2e5d0', roughness: 0.88 }))
    );
    fallback.position.y = top - 6;
    g.add(fallback);

    this.photo?.replace('BedBench', g, start, (model) => {
      model.scale.set(obs.w / 256, 1, obs.h / 72);
    });

    this.root.add(g);
  }

  private buildBlanketTrunk(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 22, obs.h + 20, 0.72);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * (obs.w / 2 - 11);
        const lz = sz * (obs.h / 2 - 10);
        const ly = getArenaSurfaceY(this.arena, cx + lx, cz + lz) + 0.15;
        this.addLegContact(g, lx, ly, lz, 17);
      }
    }

    const top = obs.surfaceHeight ?? 40;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, top - 8, obs.h, 2, 3)),
      this.walnutMat
    );
    fallback.position.y = (top + 8) / 2;
    g.add(fallback);

    this.photo?.replace('BlanketTrunk', g, start, (model) => {
      model.scale.set(obs.w / 216, 1, obs.h / 76);
    });

    this.root.add(g);
  }

  private buildCatLounger(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRoundAo(cx, surfY + 0.1, cz, obs.w + 24, obs.h + 24, 0.64);

    const top = obs.surfaceHeight ?? 30;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(obs.w / 2, obs.w / 2, top, 28)),
      this.track(new THREE.MeshStandardMaterial({ color: '#688f7e', roughness: 0.9 }))
    );
    fallback.position.y = top / 2;
    g.add(fallback);

    this.photo?.replace('CatLounger', g, start, (model) => {
      model.scale.set(obs.w / 112, 1, obs.h / 112);
    });

    this.root.add(g);
  }

  private buildOttoman(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addRoundAo(cx, surfY + 0.1, cz, obs.w + 24, obs.h + 24, 0.64);
    for (let i = 0; i < 4; i++) {
      const a = ((i + 0.5) * Math.PI) / 2;
      const lx = Math.cos(a) * (obs.w * 0.34);
      const lz = Math.sin(a) * (obs.h * 0.34);
      const ly = getArenaSurfaceY(this.arena, cx + lx, cz + lz) + 0.15;
      this.addLegContact(g, lx, ly, lz, 16);
    }

    const top = obs.surfaceHeight ?? 30;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(obs.w / 2, obs.w / 2, top - 5, 28)),
      this.track(new THREE.MeshStandardMaterial({ color: '#d57f74', roughness: 0.88 }))
    );
    fallback.position.y = (top + 5) / 2;
    g.add(fallback);

    this.photo?.replace('Ottoman', g, start, (model) => {
      model.scale.set(obs.w / 112, 1, obs.h / 112);
    });

    this.root.add(g);
  }

  private buildWindowSeat(obs: RectObstacle, cx: number, cz: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRectAo(cx, 0.1, cz + 2, obs.w + 18, obs.h + 16, 0.68);

    const top = obs.surfaceHeight ?? 42;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, top, obs.h, 2, 2.5)),
      this.track(new THREE.MeshStandardMaterial({ color: '#faf1e2', roughness: 0.6 }))
    );
    fallback.position.y = top / 2;
    g.add(fallback);

    this.photo?.replace('WindowSeat', g, start, (model) => {
      model.scale.set(obs.w / 174, 1, obs.h / 72);
    });
    this.root.add(g);
  }

  private buildPoufStool(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRoundAo(cx, surfY + 0.1, cz, obs.w + 20, obs.h + 20, 0.6);

    const top = obs.surfaceHeight ?? 30;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(obs.w / 2, obs.w / 2, top, 24)),
      this.track(new THREE.MeshStandardMaterial({ color: '#b7a3c8', roughness: 0.92 }))
    );
    fallback.position.y = top / 2;
    g.add(fallback);

    this.photo?.replace('Pouf', g, start, (model) => {
      model.scale.set(obs.w / 76, 1, obs.h / 76);
    });
    this.root.add(g);
  }

  private buildSideBench(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 18, obs.h + 20, 0.66);

    const top = obs.surfaceHeight ?? 36;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 10, obs.h, 2, 3)),
      this.walnutMat
    );
    fallback.position.y = top - 5;
    g.add(fallback);

    this.photo?.replace('SideBench', g, start, (model) => {
      model.scale.set(obs.w / 74, 1, obs.h / 168);
    });
    this.root.add(g);
  }

  private buildBedroomTeaTable(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRoundAo(cx, surfY + 0.1, cz, obs.w + 26, obs.h + 22, 0.64);

    const top = obs.surfaceHeight ?? 40;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(obs.w / 2, obs.w / 2, 8, 32)),
      this.walnutMat
    );
    fallback.scale.z = obs.h / obs.w;
    fallback.position.y = top - 4;
    g.add(fallback);

    this.photo?.replace('TeaTable', g, start, (model) => {
      model.scale.set(obs.w / 224, 1, obs.h / 132);
    });
    this.root.add(g);
  }

  private buildFloorCushion(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number,
    isLeft: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 20, obs.h + 20, 0.64);

    const top = obs.surfaceHeight ?? 32;
    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, top, obs.h, 2, 6)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: isLeft ? '#7da392' : '#de9387',
          roughness: 0.9,
        })
      )
    );
    fallback.position.y = top / 2;
    g.add(fallback);

    this.photo?.replace(
      isLeft ? 'FloorCushionSage' : 'FloorCushionRose',
      g,
      start,
      (model) => {
        model.scale.set(obs.w / 108, 1, obs.h / 112);
      }
    );
    this.root.add(g);
  }

  private buildBedroomCatTower(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 22, obs.h + 22, 0.74);

    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 130, obs.h, 2, 3)),
      this.walnutMat
    );
    fallback.position.y = 65;
    g.add(fallback);

    this.photo?.replace('BedroomTower', g, start, (model) => {
      model.scale.set(obs.w / 78, 1, obs.h / 78);
      this.occlusionFader.addBox(model, obs, 146);
    });

    // Two gently swaying dangling elastic-cord pom-pom cat toys
    const cordMat = this.track(new THREE.MeshBasicMaterial({ color: '#f5ede0' }));
    for (const [tx, ty, tz, cordLen, col, seed] of [
      [-14, 101, 14, 16, '#d97f70', cx * 0.02 + 1.1],
      [30, 133, 6, 19, '#7ba493', cx * 0.02 + 2.9],
    ] as [number, number, number, number, string, number][]) {
      const pivot = new THREE.Group();
      pivot.position.set(tx, ty, tz);
      const cord = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.38, 0.38, cordLen, 6)),
        cordMat
      );
      cord.position.y = -cordLen / 2;
      const ball = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(4.2, 14, 12)),
        this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.88 }))
      );
      ball.position.y = -cordLen - 3.2;
      ball.castShadow = true;
      pivot.add(cord, ball);
      g.add(pivot);
      this.pomPoms.push({ pivot, seed });
    }

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 146);
  }

  private buildLowBookcase(
    obs: RectObstacle,
    cx: number,
    cz: number,
    surfY: number
  ): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.addRectAo(cx, surfY + 0.1, cz, obs.w + 18, obs.h + 18, 0.7);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = sx * (obs.w / 2 - 11);
        const lz = sz * (obs.h / 2 - 8);
        const ly = getArenaSurfaceY(this.arena, cx + lx, cz + lz) + 0.15;
        this.addLegContact(g, lx, ly, lz, 15);
      }
    }

    const start = g.children.length;
    const fallback = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, 72, obs.h, 2, 2.5)),
      this.walnutMat
    );
    fallback.position.y = 38;
    g.add(fallback);

    this.photo?.replace('Bookcase', g, start, (model) => {
      model.scale.set(obs.w / 152, 1, obs.h / 46);
      this.occlusionFader.addBox(model, obs, 102);
    });

    const plantStart = g.children.length;
    this.photo?.replace('Pothos', g, plantStart, (model) => {
      model.position.set(34 * (obs.w / 152), 77.5, 0);
      model.scale.setScalar(0.92);
      this.occlusionFader.addBox(model, obs, 102);
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 102);
  }
}

class CylinderLatchGeometry extends THREE.CylinderGeometry {
  constructor() {
    super(0.75, 0.65, 8.2, 10);
  }
}
