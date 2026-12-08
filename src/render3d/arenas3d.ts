import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { hashString, mulberry32, obstacleHeight, obstacleRole } from '../render/view';
import { ArenaMap, RectObstacle } from '../types';
import { LivingRoomScene3D } from './livingRoom';
import {
  AmbientKind3D,
  freezeStaticHierarchy,
  getArenaSurfaceY,
  IArenaScene3D,
} from './sceneBase3d';
import {
  createCardboardTextures,
  createRectAoTexture,
  createUpholsteryBumpTexture,
} from './textures';

// -----------------------------------------------------------------------------
// Procedural Canvas PBR Textures for Kitchen, Bedroom, Backyard, Laundry & Pier
// -----------------------------------------------------------------------------

function makeCheckerTileTexture(
  colA: string,
  colB: string,
  grout: string,
  tilesX = 20,
  tilesY = 15
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bg = bc.getContext('2d');
  if (!bg) throw new Error('2D context unavailable');

  g.fillStyle = grout;
  g.fillRect(0, 0, w, h);
  bg.fillStyle = '#404040';
  bg.fillRect(0, 0, w, h);

  const tw = w / tilesX;
  const th = h / tilesY;
  for (let iy = 0; iy < tilesY; iy++) {
    for (let ix = 0; ix < tilesX; ix++) {
      const even = (ix + iy) % 2 === 0;
      g.fillStyle = even ? colA : colB;
      g.fillRect(ix * tw + 1.4, iy * th + 1.4, tw - 2.8, th - 2.8);

      // Subtle glossy bevel highlight
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(ix * tw + 1.8, iy * th + 1.8, tw - 3.6, 2.2);

      bg.fillStyle = '#e6e6e6';
      bg.fillRect(ix * tw + 2.0, iy * th + 2.0, tw - 4.0, th - 4.0);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 4;
  return { map, bumpMap };
}

function makeStarRugTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const cx = s / 2;
  const cy = s / 2;
  const grad = g.createRadialGradient(cx, cy, 20, cx, cy, cx);
  grad.addColorStop(0, '#5a4ba3');
  grad.addColorStop(0.75, '#493b8c');
  grad.addColorStop(0.86, '#f2a2c8');
  grad.addColorStop(0.93, '#ffe09e');
  grad.addColorStop(1, '#493b8c');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);

  // Crescent moon & stars motif in center
  g.fillStyle = 'rgba(255, 230, 165, 0.55)';
  g.beginPath();
  g.arc(cx - 10, cy, 68, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#55469c';
  g.beginPath();
  g.arc(cx + 18, cy - 12, 58, 0, Math.PI * 2);
  g.fill();

  const drawStar = (x: number, y: number, r: number) => {
    g.fillStyle = 'rgba(255, 240, 190, 0.72)';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.44;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  };
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    drawStar(cx + Math.cos(a) * 168, cy + Math.sin(a) * 168, i % 2 === 0 ? 15 : 10);
  }
  drawStar(cx + 52, cy - 36, 18);
  drawStar(cx + 76, cy + 22, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSnowFieldTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const bc = document.createElement('canvas');
  bc.width = s;
  bc.height = s;
  const bg = bc.getContext('2d');
  if (!bg) throw new Error('2D context unavailable');

  const base = g.createLinearGradient(0, 0, s, s);
  base.addColorStop(0, '#f4f9ff');
  base.addColorStop(0.5, '#e8f2fc');
  base.addColorStop(1, '#ddeaf8');
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);

  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, s, s);

  const rng = mulberry32(hashString('snow-backyard-3d'));
  for (let i = 0; i < 90; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rx = 18 + rng() * 44;
    const ry = 10 + rng() * 24;
    const drift = g.createRadialGradient(x, y, 2, x, y, rx);
    drift.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    drift.addColorStop(1, 'rgba(188, 214, 240, 0.0)');
    g.fillStyle = drift;
    g.beginPath();
    g.ellipse(x, y, rx, ry, rng() * 0.6, 0, Math.PI * 2);
    g.fill();

    const bDrift = bg.createRadialGradient(x, y, 2, x, y, rx);
    bDrift.addColorStop(0, 'rgba(235, 235, 235, 0.55)');
    bDrift.addColorStop(1, 'rgba(128, 128, 128, 0.0)');
    bg.fillStyle = bDrift;
    bg.beginPath();
    bg.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    bg.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bc);
  return { map, bumpMap };
}

function makePierPlankTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bg = bc.getContext('2d');
  if (!bg) throw new Error('2D context unavailable');

  g.fillStyle = '#241811';
  g.fillRect(0, 0, w, h);
  bg.fillStyle = '#1e1e1e';
  bg.fillRect(0, 0, w, h);

  const rng = mulberry32(hashString('pier-planks-3d'));
  const rows = 18;
  const rh = h / rows;
  const tones = ['#c79663', '#b88552', '#ad7b49', '#cfa06e', '#a37142'];

  for (let r = 0; r < rows; r++) {
    let x = -(rng() * 80);
    while (x < w) {
      const pw = 110 + rng() * 95;
      const col = tones[Math.floor(rng() * tones.length)];
      g.fillStyle = col;
      g.fillRect(x + 1.5, r * rh + 1.8, pw - 3.0, rh - 3.6);

      // Wood grain streaks
      g.fillStyle = 'rgba(70, 38, 14, 0.14)';
      for (let k = 0; k < 3; k++) {
        g.fillRect(
          x + 6,
          r * rh + 4 + rng() * (rh - 9),
          pw - 12,
          1.3
        );
      }
      // Iron plank nails at ends
      g.fillStyle = '#3b2b20';
      for (const dy of [0.28, 0.72]) {
        g.beginPath();
        g.arc(x + 6, r * rh + rh * dy, 1.6, 0, Math.PI * 2);
        g.arc(x + pw - 6, r * rh + rh * dy, 1.6, 0, Math.PI * 2);
        g.fill();
      }

      bg.fillStyle = '#dcdcdc';
      bg.fillRect(x + 2.0, r * rh + 2.2, pw - 4.0, rh - 4.4);
      x += pw;
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.2, 1.6);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 1.6);
  return { map, bumpMap };
}

function makeBackdropMuralTexture(kind: 'kitchen' | 'bedroom' | 'backyard' | 'laundry' | 'pier'): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  if (kind === 'kitchen') {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#cdece6');
    grad.addColorStop(1, '#f7f3ea');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Subtle subway backsplash grid on lower half
    g.strokeStyle = 'rgba(130, 185, 175, 0.28)';
    g.lineWidth = 2;
    for (let y = 110; y < h; y += 26) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
      const off = ((y / 26) | 0) % 2 === 0 ? 0 : 26;
      for (let x = off; x < w; x += 52) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 26);
        g.stroke();
      }
    }
  } else if (kind === 'bedroom') {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#221c52');
    grad.addColorStop(1, '#3d3480');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    for (let x = 0; x < w; x += 48) {
      g.fillRect(x, 0, 20, h);
    }
  } else if (kind === 'backyard') {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#5a97cf');
    sky.addColorStop(0.65, '#a8d0f0');
    sky.addColorStop(1, '#e6f3fc');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    // Distant snowy hills
    g.fillStyle = '#d7e8f7';
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 32) {
      g.lineTo(x, 165 + Math.sin(x * 0.009) * 26 + Math.cos(x * 0.02) * 12);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
  } else if (kind === 'laundry') {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#bce8f7');
    grad.addColorStop(1, '#eaf8fd');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(115, 190, 216, 0.25)';
    g.lineWidth = 2;
    for (let x = 0; x < w; x += 40) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    for (let y = 0; y < h; y += 40) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
  } else {
    // Sunset Fish Pier horizon
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#3a245e');
    sky.addColorStop(0.45, '#b84e68');
    sky.addColorStop(0.76, '#ff9c59');
    sky.addColorStop(0.82, '#ffe08c');
    sky.addColorStop(0.83, '#1c6b7a');
    sky.addColorStop(1, '#104454');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // Glowing setting sun on the horizon
    const sun = g.createRadialGradient(w * 0.5, h * 0.78, 8, w * 0.5, h * 0.78, 120);
    sun.addColorStop(0, 'rgba(255, 246, 200, 0.98)');
    sun.addColorStop(0.35, 'rgba(255, 196, 110, 0.7)');
    sun.addColorStop(1, 'rgba(255, 130, 80, 0.0)');
    g.fillStyle = sun;
    g.fillRect(w * 0.5 - 140, h * 0.78 - 130, 280, 150);

    // Distant harbor headland silhouettes
    g.fillStyle = '#2d2047';
    g.beginPath();
    g.moveTo(0, h * 0.82);
    g.quadraticCurveTo(140, h * 0.65, 290, h * 0.82);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(740, h * 0.82);
    g.quadraticCurveTo(890, h * 0.67, w, h * 0.82);
    g.closePath();
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 235, 180, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 195, 110, 0.55)');
  grad.addColorStop(0.7, 'rgba(255, 165, 80, 0.16)');
  grad.addColorStop(1, 'rgba(255, 150, 60, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeOceanWaterTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const sea = g.createLinearGradient(0, 0, 0, h);
  sea.addColorStop(0, '#0f5c73');
  sea.addColorStop(0.45, '#12718a');
  sea.addColorStop(1, '#0a4357');
  g.fillStyle = sea;
  g.fillRect(0, 0, w, h);

  // Golden sunset shimmer column & turquoise ocean wave crests
  const sunPath = g.createRadialGradient(w * 0.5, h * 0.18, 12, w * 0.5, h * 0.35, 210);
  sunPath.addColorStop(0, 'rgba(255, 188, 105, 0.42)');
  sunPath.addColorStop(0.55, 'rgba(255, 140, 82, 0.16)');
  sunPath.addColorStop(1, 'rgba(18, 113, 138, 0.0)');
  g.fillStyle = sunPath;
  g.fillRect(0, 0, w, h);

  const rng = mulberry32(912);
  for (let i = 0; i < 140; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const rw = 18 + rng() * 46;
    const inSun = Math.abs(x - w * 0.5) < 120 && y < h * 0.65;
    g.fillStyle = inSun
      ? 'rgba(255, 216, 145, 0.32)'
      : 'rgba(120, 226, 245, 0.18)';
    g.beginPath();
    g.ellipse(x, y, rw, 1.8 + rng() * 1.6, 0, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNightWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const sky = g.createLinearGradient(0, 0, 0, 192);
  sky.addColorStop(0, '#0e1136');
  sky.addColorStop(1, '#262b6e');
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 192);

  // Glowing crescent moon
  g.fillStyle = '#fff3be';
  g.beginPath();
  g.arc(76, 56, 24, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#141847';
  g.beginPath();
  g.arc(86, 50, 21, 0, Math.PI * 2);
  g.fill();

  const rng = mulberry32(77);
  g.fillStyle = '#fff9db';
  for (let i = 0; i < 28; i++) {
    g.beginPath();
    g.arc(14 + rng() * 228, 12 + rng() * 155, 1.0 + rng() * 1.8, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface ArenaThemeSpec3D {
  backgroundHex: string;
  envIntensity: number;
  ambientKind: AmbientKind3D;
  ambientColorHex: string;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  keyPos: [number, number, number];
  rimColor: number;
  rimIntensity: number;
  fillColor: number;
  fillIntensity: number;
}

const ARENA_SPECS_3D: Record<string, ArenaThemeSpec3D> = {
  crossroads: {
    backgroundHex: '#4b362b',
    envIntensity: 0.48,
    ambientKind: 'dust',
    ambientColorHex: '#fff6dc',
    hemiSky: 0xdff8f3,
    hemiGround: 0x9e6a56,
    hemiIntensity: 0.48,
    keyColor: 0xfff0d4,
    keyIntensity: 1.85,
    keyPos: [140, 580, -210],
    rimColor: 0xc9f2ec,
    rimIntensity: 0.8,
    fillColor: 0xffd7bf,
    fillIntensity: 0.3,
  },
  pillars: {
    backgroundHex: '#18143b',
    envIntensity: 0.3,
    ambientKind: 'sparkles',
    ambientColorHex: '#ffe9b5',
    hemiSky: 0x8f9eff,
    hemiGround: 0x3b2a69,
    hemiIntensity: 0.46,
    keyColor: 0xbccaff,
    keyIntensity: 1.38,
    keyPos: [180, 540, -240],
    rimColor: 0xa6bcff,
    rimIntensity: 0.92,
    fillColor: 0xffbe76,
    fillIntensity: 0.48,
  },
  frost: {
    backgroundHex: '#6c99c4',
    envIntensity: 0.5,
    ambientKind: 'snow',
    ambientColorHex: '#ffffff',
    hemiSky: 0xd6eeff,
    hemiGround: 0x7395b8,
    hemiIntensity: 0.54,
    keyColor: 0xfff6e6,
    keyIntensity: 1.78,
    keyPos: [120, 560, -200],
    rimColor: 0xd6efff,
    rimIntensity: 0.88,
    fillColor: 0xcce4ff,
    fillIntensity: 0.32,
  },
  forge: {
    backgroundHex: '#4b8399',
    envIntensity: 0.52,
    ambientKind: 'bubbles',
    ambientColorHex: '#ffffff',
    hemiSky: 0xdcf7ff,
    hemiGround: 0x6ea6ba,
    hemiIntensity: 0.52,
    keyColor: 0xf7fdff,
    keyIntensity: 1.8,
    keyPos: [150, 580, -200],
    rimColor: 0xbff2ff,
    rimIntensity: 0.85,
    fillColor: 0xffe8c8,
    fillIntensity: 0.3,
  },
  docks: {
    backgroundHex: '#103c4d',
    envIntensity: 0.44,
    ambientKind: 'dust',
    ambientColorHex: '#ffd199',
    hemiSky: 0xe6a8d7,
    hemiGround: 0x1b5c6e,
    hemiIntensity: 0.44,
    keyColor: 0xffb873,
    keyIntensity: 1.98,
    keyPos: [480, 460, -320],
    rimColor: 0xff9a66,
    rimIntensity: 0.95,
    fillColor: 0x5cc4d4,
    fillIntensity: 0.34,
  },
};

/**
 * High-craft 3D Arena Scene Builder for Kitchen Crossroads (`crossroads`),
 * Moonlit Bedroom (`pillars`), Snowy Backyard (`frost`), Bubbly Laundry Room (`forge`),
 * and Sunset Fish Pier (`docks`).
 */
export class ThemedArenaScene3D implements IArenaScene3D {
  public readonly arenaId: string;
  public readonly backgroundHex: string;
  public readonly envIntensity: number;
  public readonly ambientKind: AmbientKind3D;
  public readonly ambientColorHex: string;
  public readonly root = new THREE.Group();

  private readonly keyLight: THREE.DirectionalLight;
  private readonly spinningDrums: THREE.Object3D[] = [];
  private readonly swayingProps: { node: THREE.Object3D; seed: number; amp: number }[] = [];
  private readonly pulsingGlows: { mat: THREE.MeshBasicMaterial; base: number; seed: number }[] = [];
  private readonly glowTex: THREE.CanvasTexture;
  private waterMat: THREE.MeshStandardMaterial | null = null;
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(arena: ArenaMap) {
    this.arenaId = arena.id;
    this.glowTex = this.track(makeSoftGlowTexture());
    const spec = ARENA_SPECS_3D[arena.id] ?? ARENA_SPECS_3D.crossroads;
    this.backgroundHex = spec.backgroundHex;
    this.envIntensity = spec.envIntensity;
    this.ambientKind = spec.ambientKind;
    this.ambientColorHex = spec.ambientColorHex;

    // 1. Lighting Rig tailored to each room's atmosphere
    const hemi = new THREE.HemisphereLight(
      spec.hemiSky,
      spec.hemiGround,
      spec.hemiIntensity
    );
    hemi.position.set(600, 520, 450);
    this.root.add(hemi);

    this.keyLight = new THREE.DirectionalLight(spec.keyColor, spec.keyIntensity);
    this.keyLight.position.set(spec.keyPos[0], spec.keyPos[1], spec.keyPos[2]);
    this.keyLight.target.position.set(620, 0, 465);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);
    this.keyLight.shadow.camera.near = 120;
    this.keyLight.shadow.camera.far = 1800;
    this.keyLight.shadow.camera.left = -760;
    this.keyLight.shadow.camera.right = 760;
    this.keyLight.shadow.camera.top = 690;
    this.keyLight.shadow.camera.bottom = -690;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.65;
    this.keyLight.shadow.radius = 2.4;
    this.root.add(this.keyLight, this.keyLight.target);

    const rim = new THREE.DirectionalLight(spec.rimColor, spec.rimIntensity);
    rim.position.set(1080, 310, -340);
    rim.target.position.set(600, 22, 450);
    this.root.add(rim, rim.target);

    const fill = new THREE.DirectionalLight(spec.fillColor, spec.fillIntensity);
    fill.position.set(480, 250, 1180);
    fill.target.position.set(600, 16, 450);
    this.root.add(fill, fill.target);

    // 2. Build Floor, Backdrop, and Obstacles for this specific map
    this.buildFloorAndSurround(arena);
    this.buildBackdrop(arena);
    this.buildObstacles(arena);

    // 3. Freeze all static world matrices for zero per-frame scene traversal cost!
    const dynamicNodes: THREE.Object3D[] = [
      ...this.spinningDrums,
      ...this.swayingProps.map((s) => s.node),
    ];
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    if (this.keyLight.castShadow !== enabled) {
      this.keyLight.castShadow = enabled;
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

  public update(time: number): void {
    for (let i = 0; i < this.spinningDrums.length; i++) {
      this.spinningDrums[i].rotation.z = time * (3.2 + (i % 2) * 0.7) + i;
    }
    for (const s of this.swayingProps) {
      s.node.rotation.z = Math.sin(time * 1.8 + s.seed) * s.amp;
    }
    for (const g of this.pulsingGlows) {
      g.mat.opacity = g.base + Math.sin(time * 2.4 + g.seed) * (g.base * 0.16);
    }
    if (this.waterMat) {
      this.waterMat.emissiveIntensity = 0.2 + Math.sin(time * 1.7) * 0.06;
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  // ---------------------------------------------------------------------------
  // Floors & Surrounds
  // ---------------------------------------------------------------------------

  private buildFloorAndSurround(arena: ArenaMap): void {
    const W = arena.width;
    const H = arena.height;
    const surroundGeo = this.track(new THREE.PlaneGeometry(W + 900, H + 680));

    if (arena.id === 'crossroads') {
      // Kitchen Crossroads: glossy retro cream & salmon-coral checker tiles
      const surroundMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#4d362a', roughness: 0.72 })
      );
      const surround = new THREE.Mesh(surroundGeo, surroundMat);
      surround.rotation.x = -Math.PI / 2;
      surround.position.set(W / 2, -0.6, H / 2 + 60);
      this.root.add(surround);

      const tiles = makeCheckerTileTexture('#fdf6ec', '#eb847e', '#cfc4b4', 20, 15);
      this.track(tiles.map);
      this.track(tiles.bumpMap);
      const floorMat = this.track(
        new THREE.MeshPhysicalMaterial({
          map: tiles.map,
          bumpMap: tiles.bumpMap,
          bumpScale: 0.85,
          roughness: 0.24,
          clearcoat: 0.65,
          clearcoatRoughness: 0.14,
          envMapIntensity: 0.65,
        })
      );
      const floor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W, H)),
        floorMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(W / 2, 0, H / 2);
      floor.receiveShadow = true;
      this.root.add(floor);
    } else if (arena.id === 'pillars') {
      // Moonlit Bedroom: deep plush twilight carpet + raised starry circular rug
      const bump = this.track(createUpholsteryBumpTexture());
      const surroundMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#1b1640', roughness: 0.9 })
      );
      const surround = new THREE.Mesh(surroundGeo, surroundMat);
      surround.rotation.x = -Math.PI / 2;
      surround.position.set(W / 2, -0.6, H / 2 + 60);
      this.root.add(surround);

      const carpetMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#6756b0',
          bumpMap: bump,
          bumpScale: 1.4,
          roughness: 0.9,
          sheen: 0.82,
          sheenRoughness: 0.55,
          sheenColor: new THREE.Color('#b8adff'),
          envMapIntensity: 0.35,
        })
      );
      const floor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W, H)),
        carpetMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(W / 2, 0, H / 2);
      floor.receiveShadow = true;
      this.root.add(floor);

      const rugR = 308;
      const starTex = this.track(makeStarRugTexture());
      const rugBase = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(rugR * 0.994, rugR * 1.006, 1.32, 64)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: '#e896be',
            roughness: 0.88,
            sheen: 0.7,
            sheenColor: new THREE.Color('#ffd9ec'),
          })
        )
      );
      rugBase.position.set(W / 2, 0.66, H / 2);
      rugBase.receiveShadow = true;
      this.root.add(rugBase);

      const rugTop = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(rugR * 0.99, 64)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            map: starTex,
            bumpMap: bump,
            bumpScale: 1.5,
            roughness: 0.9,
            sheen: 0.5,
            sheenColor: new THREE.Color('#e2d9ff'),
          })
        )
      );
      rugTop.rotation.x = -Math.PI / 2;
      rugTop.position.set(W / 2, 1.35, H / 2);
      rugTop.receiveShadow = true;
      this.root.add(rugTop);
    } else if (arena.id === 'frost') {
      // Snowy Backyard: sparkling snowfield + snowy outer yard drifts
      const snow = makeSnowFieldTexture();
      this.track(snow.map);
      this.track(snow.bumpMap);

      const surroundMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#c2d8ee',
          roughness: 0.85,
        })
      );
      const surround = new THREE.Mesh(surroundGeo, surroundMat);
      surround.rotation.x = -Math.PI / 2;
      surround.position.set(W / 2, -0.5, H / 2 + 60);
      surround.receiveShadow = true;
      this.root.add(surround);

      const floorMat = this.track(
        new THREE.MeshPhysicalMaterial({
          map: snow.map,
          bumpMap: snow.bumpMap,
          bumpScale: 1.8,
          roughness: 0.62,
          clearcoat: 0.18,
          clearcoatRoughness: 0.45,
          sheen: 0.55,
          sheenColor: new THREE.Color('#ffffff'),
          envMapIntensity: 0.55,
        })
      );
      const floor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W, H)),
        floorMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(W / 2, 0, H / 2);
      floor.receiveShadow = true;
      this.root.add(floor);
    } else if (arena.id === 'forge') {
      // Bubbly Laundry Room: sparkling clearcoat aqua ceramic tiles + center floor drain
      const surroundMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#477b8f', roughness: 0.65 })
      );
      const surround = new THREE.Mesh(surroundGeo, surroundMat);
      surround.rotation.x = -Math.PI / 2;
      surround.position.set(W / 2, -0.6, H / 2 + 60);
      this.root.add(surround);

      const tiles = makeCheckerTileTexture('#eaf8fc', '#cdecf7', '#9ec8d8', 24, 18);
      this.track(tiles.map);
      this.track(tiles.bumpMap);
      const floorMat = this.track(
        new THREE.MeshPhysicalMaterial({
          map: tiles.map,
          bumpMap: tiles.bumpMap,
          bumpScale: 0.7,
          roughness: 0.16,
          clearcoat: 0.88,
          clearcoatRoughness: 0.08,
          envMapIntensity: 0.78,
        })
      );
      const floor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W, H)),
        floorMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(W / 2, 0, H / 2);
      floor.receiveShadow = true;
      this.root.add(floor);
    } else {
      // Sunset Fish Pier: wooden pier deck suspended over shimmering golden-teal ocean water!
      const oceanTex = this.track(makeOceanWaterTexture());
      this.waterMat = this.track(
        new THREE.MeshStandardMaterial({
          map: oceanTex,
          emissiveMap: oceanTex,
          emissive: new THREE.Color('#1a6f82'),
          emissiveIntensity: 0.25,
          roughness: 0.28,
          metalness: 0.05,
          envMapIntensity: 0.22,
        })
      );
      const ocean = new THREE.Mesh(surroundGeo, this.waterMat);
      ocean.rotation.x = -Math.PI / 2;
      ocean.position.set(W / 2, -6.5, H / 2 + 40);
      ocean.receiveShadow = true;
      this.root.add(ocean);

      // Foamy white sea-spray trim around the pier pilings
      const foamRing = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W + 30, H + 30)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: '#9ee8f5',
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
          })
        )
      );
      foamRing.rotation.x = -Math.PI / 2;
      foamRing.position.set(W / 2, -6.1, H / 2);
      this.root.add(foamRing);

      // Heavy timber pier fascia skirt & pilings under the deck
      const deckSkirt = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(W + 8, 7, H + 8)),
        this.track(new THREE.MeshStandardMaterial({ color: '#593b24', roughness: 0.85 }))
      );
      deckSkirt.position.set(W / 2, -3.6, H / 2);
      this.root.add(deckSkirt);

      const planks = makePierPlankTexture();
      this.track(planks.map);
      this.track(planks.bumpMap);
      const deckMat = this.track(
        new THREE.MeshStandardMaterial({
          map: planks.map,
          bumpMap: planks.bumpMap,
          bumpScale: 1.6,
          roughness: 0.76,
          envMapIntensity: 0.55,
        })
      );
      const floor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(W, H)),
        deckMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(W / 2, 0, H / 2);
      floor.receiveShadow = true;
      this.root.add(floor);
    }
  }

  // ---------------------------------------------------------------------------
  // Backdrops (North Horizon / Room Upper Wall Architecture)
  // ---------------------------------------------------------------------------

  private buildBackdrop(arena: ArenaMap): void {
    const W = arena.width;
    const muralKind =
      arena.id === 'crossroads'
        ? 'kitchen'
        : arena.id === 'pillars'
          ? 'bedroom'
          : arena.id === 'frost'
            ? 'backyard'
            : arena.id === 'forge'
              ? 'laundry'
              : 'pier';

    const muralTex = this.track(makeBackdropMuralTexture(muralKind));
    const wallH = 112;
    const isOutdoor = muralKind === 'pier' || muralKind === 'backyard';
    const muralZ = isOutdoor ? -52 : -6;
    const upperWall = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(W + 680, wallH + (isOutdoor ? 26 : 0), 12)),
      this.track(
        new THREE.MeshStandardMaterial({
          map: muralTex,
          roughness: isOutdoor ? 0.95 : 0.78,
          emissiveMap: muralKind === 'pier' || muralKind === 'bedroom' ? muralTex : null,
          emissive: new THREE.Color(
            muralKind === 'pier'
              ? '#ff9d5c'
              : muralKind === 'bedroom'
                ? '#4c4696'
                : '#000000'
          ),
          emissiveIntensity: muralKind === 'pier' ? 0.42 : muralKind === 'bedroom' ? 0.35 : 0,
        })
      )
    );
    upperWall.position.set(W / 2, (isOutdoor ? 18 : 32) + wallH / 2, muralZ);
    this.root.add(upperWall);

    if (arena.id === 'crossroads') {
      // Kitchen hanging copper skillets, spice shelf, and sunny kitchen windows
      const trimMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#fffbf2', roughness: 0.4 })
      );
      const copperMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#d97a46',
          roughness: 0.25,
          metalness: 0.78,
        })
      );
      const rail = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.4, 1.4, 220, 10)),
        copperMat
      );
      rail.rotation.z = Math.PI / 2;
      rail.position.set(600, 86, 3);
      this.root.add(rail);

      for (const px of [525, 575, 625, 675]) {
        const pan = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(11, 9.5, 4.5, 18)),
          copperMat
        );
        pan.rotation.x = Math.PI / 2;
        pan.position.set(px, 64, 4);
        const handle = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(3.2, 16, 2.2)),
          copperMat
        );
        handle.position.set(px, 77, 4);
        this.root.add(pan, handle);
      }

      for (const wx of [250, 950]) {
        const win = new THREE.Mesh(
          this.track(new THREE.PlaneGeometry(92, 56)),
          this.track(
            new THREE.MeshBasicMaterial({ color: '#dff6ff' })
          )
        );
        win.position.set(wx, 74, 1.5);
        const frame = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(100, 64, 3.5, 2, 1.2)),
          trimMat
        );
        frame.position.set(wx, 74, 0.2);
        const valance = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(106, 13, 7, 2, 2.2)),
          this.track(new THREE.MeshStandardMaterial({ color: '#ef7a74', roughness: 0.7 }))
        );
        valance.position.set(wx, 102, 3.8);
        this.root.add(frame, win, valance);
      }
    } else if (arena.id === 'pillars') {
      // Moonlit Bedroom starry windows + glowing warm fairy-light garland
      const nightTex = this.track(makeNightWindowTexture());
      const glassMat = this.track(
        new THREE.MeshBasicMaterial({ map: nightTex })
      );
      const frameMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#c8bff5', roughness: 0.45 })
      );
      const curtainMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#9b7ede',
          roughness: 0.85,
          sheen: 0.8,
          sheenColor: new THREE.Color('#e4d9ff'),
        })
      );
      for (const wx of [300, 900]) {
        const frame = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(96, 64, 3.5, 2, 1.2)),
          frameMat
        );
        frame.position.set(wx, 76, 0.4);
        const pane = new THREE.Mesh(
          this.track(new THREE.PlaneGeometry(86, 54)),
          glassMat
        );
        pane.position.set(wx, 76, 2.3);
        this.root.add(frame, pane);
        for (const s of [-1, 1]) {
          const drape = new THREE.Mesh(
            this.track(new THREE.CapsuleGeometry(6.5, 56, 6, 10)),
            curtainMat
          );
          drape.position.set(wx + s * 49, 75, 4.5);
          this.root.add(drape);
        }
      }

      // Warm glowing fairy-light bulbs strung across the north bedroom wall
      const bulbGeo = this.track(new THREE.SphereGeometry(2.8, 10, 8));
      const bulbMat = this.track(
        new THREE.MeshBasicMaterial({ color: '#ffe39c' })
      );
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        const bx = 120 + u * 960;
        const sag = Math.sin(u * Math.PI * 3) * 8;
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(bx, 112 - Math.abs(sag), 3.6);
        this.root.add(bulb);
      }
    } else if (arena.id === 'frost') {
      // Snowy Backyard: 3D snow-dusted evergreen pine trees behind the north picket fence!
      const pineDarkMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#2b6e4c', roughness: 0.85 })
      );
      const snowCapMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#f5faff', roughness: 0.65 })
      );
      const trunkMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#6b472b', roughness: 0.88 })
      );
      const treeXs = [70, 210, 390, 580, 790, 980, 1130];
      treeXs.forEach((tx, idx) => {
        const s = 0.85 + (idx % 3) * 0.18;
        const tg = new THREE.Group();
        tg.position.set(tx, 0, -28 - (idx % 2) * 14);
        const trunk = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(5 * s, 6.5 * s, 26 * s, 8)),
          trunkMat
        );
        trunk.position.y = 13 * s;
        tg.add(trunk);

        for (let tier = 0; tier < 3; tier++) {
          const r = (28 - tier * 6) * s;
          const h = (34 - tier * 4) * s;
          const y = (32 + tier * 20) * s;
          const cone = new THREE.Mesh(
            this.track(new THREE.ConeGeometry(r, h, 10)),
            pineDarkMat
          );
          cone.position.y = y;
          cone.castShadow = true;
          const snowCone = new THREE.Mesh(
            this.track(new THREE.ConeGeometry(r * 0.68, h * 0.45, 10)),
            snowCapMat
          );
          snowCone.position.y = y + h * 0.29;
          tg.add(cone, snowCone);
        }
        this.root.add(tg);
      });
    } else if (arena.id === 'forge') {
      // Bubbly Laundry Room: frosted daylight windows & detergent/towel shelves
      const shelfMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 })
      );
      for (const sx of [320, 880]) {
        const shelf = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(110, 4, 14, 2, 1.2)),
          shelfMat
        );
        shelf.position.set(sx, 72, 6);
        this.root.add(shelf);

        // Colorful detergent jugs on shelf
        const jugCols = ['#ff7597', '#4cc9f0', '#ffd166'];
        jugCols.forEach((col, j) => {
          const jug = new THREE.Mesh(
            this.track(new RoundedBoxGeometry(14, 20, 9, 2, 2.5)),
            this.track(
              new THREE.MeshPhysicalMaterial({
                color: col,
                roughness: 0.25,
                clearcoat: 0.7,
              })
            )
          );
          jug.position.set(sx - 28 + j * 28, 84, 6);
          this.root.add(jug);
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Obstacles: Perimeter Walls + Inner Furniture, Pillars & Crates
  // ---------------------------------------------------------------------------

  private addAoPad(
    cx: number,
    y: number,
    cz: number,
    w: number,
    d: number,
    aoMat: THREE.Material
  ): void {
    const pad = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w + 22, d + 22)),
      aoMat
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(cx + 1.5, y, cz + 2.5);
    this.root.add(pad);
  }

  private buildObstacles(arena: ArenaMap): void {
    const rectAoTex = this.track(createRectAoTexture());
    const aoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: rectAoTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );

    const cardboard = createCardboardTextures();
    this.track(cardboard.sideMap);
    this.track(cardboard.topMap);

    for (const obs of arena.obstacles) {
      const role = obstacleRole(obs, arena);
      const H = obstacleHeight(obs, arena);
      const cx = obs.x + obs.w / 2;
      const cz = obs.y + obs.h / 2;
      const surfY = getArenaSurfaceY(arena.id, cx, cz);

      if (role !== 'inner') {
        this.buildPerimeter(obs, role, H, arena);
        continue;
      }

      this.addAoPad(cx, surfY + 0.1, cz, obs.w, obs.h, aoMat);

      if (arena.id === 'crossroads') {
        if (obs.kind === 'pillar') this.buildRetroFridge(obs, H);
        else if (obs.kind === 'wall') this.buildKitchenCounter(obs, H, '#7ac8bb', '#c98c53');
        else this.buildPantryBox(obs, H, cardboard);
      } else if (arena.id === 'pillars') {
        if (obs.kind === 'pillar') this.buildGlowingNightstand(obs, H, surfY);
        else if (obs.kind === 'crate') this.buildWickerBasket(obs, H, surfY, '#c99752', '#f58eb6');
        else this.buildKitchenCounter(obs, H, '#f29cc2', '#ffe08a');
      } else if (arena.id === 'frost') {
        if (obs.kind === 'wall') this.buildSnowyPicketFence(obs, H);
        else if (obs.kind === 'pillar') this.buildSnowman(obs, H);
        else this.buildHolidayGiftBox(obs, H);
      } else if (arena.id === 'forge') {
        if (obs.kind === 'pillar') this.buildWashingMachine(obs, H);
        else if (obs.kind === 'wall') this.buildKitchenCounter(obs, H, '#fce18d', '#ffffff');
        else this.buildWickerBasket(obs, H, 0, '#7ec8e3', '#ffffff');
      } else {
        if (obs.kind === 'wall') this.buildPierRailing(obs, H);
        else if (obs.kind === 'pillar') this.buildHarborLanternPost(obs, H);
        else this.buildFishCrate(obs, H);
      }
    }
  }

  private buildPerimeter(
    obs: RectObstacle,
    role: 'north' | 'south' | 'side',
    H: number,
    arena: ArenaMap
  ): void {
    let x = obs.x;
    let z = obs.y;
    const w = obs.w;
    let d = obs.h;
    if (role === 'side') {
      z += 28;
      d -= 56;
    }
    const cx = x + w / 2;
    const cz = z + d / 2;

    if (arena.id === 'frost') {
      // White picket perimeter fence with puffy snow cap!
      const fenceMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#f3f7fc', roughness: 0.55 })
      );
      const snowMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 })
      );
      const base = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w, H * 0.82, d, 2, 2.0)),
        fenceMat
      );
      base.position.set(cx, (H * 0.82) / 2, cz);
      base.castShadow = role !== 'south';
      base.receiveShadow = true;
      const snowCap = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w + 2.4, 6.2, d + 2.4, 3, 3.0)),
        snowMat
      );
      snowCap.position.set(cx, H * 0.82 + 1.8, cz);
      snowCap.receiveShadow = true;
      this.root.add(base, snowCap);
      return;
    }

    if (arena.id === 'docks') {
      // Pier timber curb & bollard posts along dock edge
      const woodMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#7a5738', roughness: 0.78 })
      );
      const capMat = this.track(
        new THREE.MeshStandardMaterial({ color: '#cfa779', roughness: 0.68 })
      );
      const curbH = Math.min(18, H * 0.65);
      const curb = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w, curbH, d, 2, 2.0)),
        woodMat
      );
      curb.position.set(cx, curbH / 2, cz);
      curb.castShadow = role !== 'south';
      curb.receiveShadow = true;
      const topTrim = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w + 1.5, 3.2, d + 1.5, 2, 1.2)),
        capMat
      );
      topTrim.position.set(cx, curbH + 0.8, cz);
      this.root.add(curb, topTrim);
      return;
    }

    // Indoor wainscot / cabinet perimeter (Kitchen, Bedroom, Laundry)
    const palette =
      arena.id === 'crossroads'
        ? { body: '#7dc9bc', trim: '#f5efe4' }
        : arena.id === 'pillars'
          ? { body: '#4b4291', trim: '#c5bcf2' }
          : { body: '#a8dff0', trim: '#ffffff' };

    const bodyMat = this.track(
      new THREE.MeshStandardMaterial({ color: palette.body, roughness: 0.65 })
    );
    const trimMat = this.track(
      new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.42 })
    );

    const wall = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, H, d, 2, 2.2)),
      bodyMat
    );
    wall.position.set(cx, H / 2, cz);
    wall.castShadow = role !== 'south';
    wall.receiveShadow = true;
    const cap = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w + 1.6, 3.2, d + 1.6, 2, 1.1)),
      trimMat
    );
    cap.position.set(cx, H - 1.3, cz);
    this.root.add(wall, cap);
  }

  // ---------------------------------------------------------------------------
  // Bespoke 3D Props per Map
  // ---------------------------------------------------------------------------

  private buildRetroFridge(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const fridgeH = H + 18;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const enamelMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ffb5c8',
        roughness: 0.16,
        clearcoat: 0.95,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.1,
      })
    );
    const creamTopMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#fff9f2',
        roughness: 0.2,
        clearcoat: 0.85,
      })
    );
    const chromeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#eef2f5',
        roughness: 0.15,
        metalness: 0.9,
      })
    );

    const body = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 2, fridgeH, obs.h - 2, 4, 7.5)),
      enamelMat
    );
    body.position.y = fridgeH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const topCap = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 6, 5, obs.h - 6, 3, 2.2)),
      creamTopMat
    );
    topCap.position.y = fridgeH + 1.2;
    g.add(topCap);

    // Chrome freezer divider band & vintage handles on front (+Z) face
    const band = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 1, 2.6, obs.h + 0.5, 2, 1.0)),
      chromeMat
    );
    band.position.y = fridgeH * 0.64;
    g.add(band);

    for (const hy of [fridgeH * 0.77, fridgeH * 0.42]) {
      const handle = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.2, 15, 4.5, 2, 1.2)),
        chromeMat
      );
      handle.position.set(-obs.w * 0.3, hy, obs.h / 2 + 1.4);
      g.add(handle);
    }

    // Cute colorful fridge magnets
    const magCols = ['#ff5964', '#35a7ff', '#ffd166'];
    magCols.forEach((col, i) => {
      const mag = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(3.4, 3.4, 1.5, 12)),
        this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.3 }))
      );
      mag.rotation.x = Math.PI / 2;
      mag.position.set(8 + i * 11, fridgeH * 0.78 - (i % 2) * 8, obs.h / 2 + 0.2);
      g.add(mag);
    });

    // Wooden fruit bowl on top of the fridge
    const bowl = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(16, 10, 6.5, 18)),
      this.track(new THREE.MeshStandardMaterial({ color: '#b5743c', roughness: 0.55 }))
    );
    bowl.position.set(0, fridgeH + 5.5, 0);
    g.add(bowl);
    for (const [fx, fz, col] of [
      [-5, -2, '#ff4d4d'],
      [5, -3, '#ffa62b'],
      [1, 5, '#7ae582'],
    ] as [number, number, string][]) {
      const fruit = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(5.2, 12, 10)),
        this.track(new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.22, clearcoat: 0.8 }))
      );
      fruit.position.set(fx, fridgeH + 10.2, fz);
      g.add(fruit);
    }

    this.root.add(g);
  }

  private buildKitchenCounter(
    obs: RectObstacle,
    H: number,
    cabinetHex: string,
    topHex: string
  ): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const cabMat = this.track(
      new THREE.MeshStandardMaterial({ color: cabinetHex, roughness: 0.48 })
    );
    const topMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: topHex,
        roughness: 0.26,
        clearcoat: 0.65,
      })
    );
    const brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e8b954',
        roughness: 0.25,
        metalness: 0.82,
      })
    );

    const baseH = H - 4.5;
    const base = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 2, baseH, obs.h - 2, 3, 2.4)),
      cabMat
    );
    base.position.y = baseH / 2;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const slab = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 2, 5.2, obs.h + 2, 3, 2.0)),
      topMat
    );
    slab.position.y = H - 2.0;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);

    // Brass drawer pulls on front (+Z) or inner side
    const horizontal = obs.w >= obs.h;
    const pullCount = Math.max(1, Math.floor((horizontal ? obs.w : obs.h) / 46));
    for (let i = 0; i < pullCount; i++) {
      const off = ((i + 0.5) / pullCount - 0.5) * ((horizontal ? obs.w : obs.h) - 18);
      const pull = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(horizontal ? 10 : 2.5, 2.4, horizontal ? 2.5 : 10, 1, 0.8)),
        brassMat
      );
      pull.position.set(
        horizontal ? off : (cx < 600 ? obs.w / 2 : -obs.w / 2),
        baseH * 0.66,
        horizontal ? obs.h / 2 : off
      );
      g.add(pull);
    }

    this.root.add(g);
  }

  private buildPantryBox(
    obs: RectObstacle,
    H: number,
    cardboard: { sideMap: THREE.Texture; topMap: THREE.Texture }
  ): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, H / 2, cz);

    const sideMat = this.track(
      new THREE.MeshStandardMaterial({ map: cardboard.sideMap, roughness: 0.78 })
    );
    const topMat = this.track(
      new THREE.MeshStandardMaterial({ map: cardboard.topMap, roughness: 0.75 })
    );
    const box = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, H, obs.h, 3, 2.8)),
      this.track(new THREE.MeshStandardMaterial({ color: '#c88e50', roughness: 0.8 }))
    );
    box.castShadow = true;
    box.receiveShadow = true;
    const inner = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(obs.w - 3, H + 0.3, obs.h - 3)),
      [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
    );
    const tape = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(10, obs.h - 2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#f5dfb3',
          roughness: 0.14,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.55,
        })
      )
    );
    tape.rotation.x = -Math.PI / 2;
    tape.position.y = H / 2 + 0.25;
    g.add(box, inner, tape);
    this.root.add(g);
  }

  private buildGlowingNightstand(obs: RectObstacle, H: number, surfY: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, surfY, cz);

    const woodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#b57b4c', roughness: 0.52 })
    );
    const darkWoodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#82522d', roughness: 0.6 })
    );
    const brassMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ffd573', roughness: 0.22, metalness: 0.85 })
    );

    const tableH = H * 0.68;
    const body = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 3, tableH, obs.h - 3, 3, 3.0)),
      woodMat
    );
    body.position.y = tableH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    const top = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 1, 4.2, obs.h + 1, 2, 1.6)),
      darkWoodMat
    );
    top.position.y = tableH + 1.2;
    top.castShadow = true;
    top.receiveShadow = true;
    const knob = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(2.3, 10, 8)),
      brassMat
    );
    knob.position.set(0, tableH * 0.56, obs.h / 2);
    g.add(body, top, knob);

    // Bedside lamp: ceramic base + glowing warm pleated amber shade!
    const lampBase = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.5, 8.5, 11, 14)),
      this.track(
        new THREE.MeshPhysicalMaterial({ color: '#f5d0e6', roughness: 0.2, clearcoat: 0.8 })
      )
    );
    lampBase.position.y = tableH + 8;
    const shadeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffe2a3',
        emissive: '#ffaa44',
        emissiveIntensity: 1.15,
        roughness: 0.6,
      })
    );
    const lampShade = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(10.5, 16.5, 15, 18)),
      shadeMat
    );
    lampShade.position.y = tableH + 20;
    lampShade.castShadow = true;
    g.add(lampBase, lampShade);

    // Soft warm golden light pool projected onto the bedroom carpet around the nightstand!
    const glowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.glowTex,
        color: '#ffbe6b',
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const glowPool = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(obs.w * 3.2, obs.w * 3.2)),
      glowMat
    );
    glowPool.rotation.x = -Math.PI / 2;
    glowPool.position.y = 0.16;
    g.add(glowPool);
    this.pulsingGlows.push({ mat: glowMat, base: 0.5, seed: cx * 0.05 + cz * 0.03 });

    this.root.add(g);
  }

  private buildWickerBasket(
    obs: RectObstacle,
    H: number,
    surfY: number,
    basketHex: string,
    fluffHex: string
  ): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, surfY, cz);

    const basketMat = this.track(
      new THREE.MeshStandardMaterial({ color: basketHex, roughness: 0.72 })
    );
    const fluffMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: fluffHex,
        roughness: 0.88,
        sheen: 0.85,
        sheenColor: new THREE.Color('#ffffff'),
      })
    );

    const tub = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 2, H * 0.85, obs.h - 2, 3, 6.0)),
      basketMat
    );
    tub.position.y = (H * 0.85) / 2;
    tub.castShadow = true;
    tub.receiveShadow = true;
    const rim = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 2, 4.8, obs.h + 2, 3, 2.4)),
      basketMat
    );
    rim.position.y = H * 0.85;
    rim.castShadow = true;
    g.add(tub, rim);

    // Fluffy folded blanket / laundry puffs heaped inside
    const puffGeo = this.track(new THREE.SphereGeometry(1, 14, 10));
    for (const [px, pz, r] of [
      [-8, -5, 13],
      [9, -4, 12],
      [0, 7, 13.5],
    ]) {
      const puff = new THREE.Mesh(puffGeo, fluffMat);
      puff.scale.set(r, r * 0.62, r);
      puff.position.set(px, H * 0.88, pz);
      puff.castShadow = true;
      g.add(puff);
    }

    this.root.add(g);
  }

  private buildSnowyPicketFence(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const woodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f5f9fd', roughness: 0.55 })
    );
    const snowMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 })
    );

    const horizontal = obs.w >= obs.h;
    const span = horizontal ? obs.w : obs.h;

    // Two horizontal rails
    for (const ry of [H * 0.34, H * 0.68]) {
      const rail = new THREE.Mesh(
        this.track(
          new RoundedBoxGeometry(
            horizontal ? span - 4 : 7,
            4.5,
            horizontal ? 7 : span - 4,
            2,
            1.4
          )
        ),
        woodMat
      );
      rail.position.y = ry;
      rail.castShadow = true;
      g.add(rail);
    }

    // Individual 3D pickets
    const count = Math.max(3, Math.floor(span / 16));
    const picketGeo = this.track(
      new RoundedBoxGeometry(horizontal ? 10.5 : 16, H, horizontal ? 16 : 10.5, 2, 2.2)
    );
    for (let i = 0; i < count; i++) {
      const off = ((i + 0.5) / count - 0.5) * (span - 10);
      const picket = new THREE.Mesh(picketGeo, woodMat);
      picket.position.set(horizontal ? off : 0, H / 2, horizontal ? 0 : off);
      picket.castShadow = true;
      picket.receiveShadow = true;
      g.add(picket);
    }

    // Plump snowcap cushion resting along top of fence + base snowdrift
    const topSnow = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 2, 6.2, obs.h - 2, 3, 3.0)),
      snowMat
    );
    topSnow.position.y = H + 1.2;
    const baseDrift = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 6, 5.5, obs.h + 6, 3, 2.7)),
      snowMat
    );
    baseDrift.position.y = 2.0;
    baseDrift.receiveShadow = true;
    g.add(topSnow, baseDrift);

    this.root.add(g);
  }

  private buildSnowman(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const snowMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f7fbff',
        roughness: 0.62,
        sheen: 0.55,
        sheenColor: new THREE.Color('#ffffff'),
      })
    );
    const coalMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#23262e', roughness: 0.5 })
    );
    const scarfMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#e63946',
        roughness: 0.82,
        sheen: 0.7,
        sheenColor: new THREE.Color('#ffb3ba'),
      })
    );

    const r1 = obs.w * 0.46;
    const b1 = new THREE.Mesh(this.track(new THREE.SphereGeometry(r1, 20, 16)), snowMat);
    b1.scale.set(1, 0.85, 1);
    b1.position.y = r1 * 0.78;
    b1.castShadow = true;
    b1.receiveShadow = true;
    g.add(b1);

    // Upper torso + head sway gently in the winter breeze!
    const upper = new THREE.Group();
    upper.position.y = r1 * 1.42;

    const r2 = r1 * 0.74;
    const b2 = new THREE.Mesh(this.track(new THREE.SphereGeometry(r2, 18, 14)), snowMat);
    b2.scale.set(1, 0.88, 1);
    b2.position.y = r2 * 0.65;
    b2.castShadow = true;
    upper.add(b2);

    const scarf = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(r2 * 0.76, 3.4, 10, 22)),
      scarfMat
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = r2 * 1.32;
    const scarfTail = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(6.5, 14, 3.2, 2, 1.4)),
      scarfMat
    );
    scarfTail.position.set(r2 * 0.5, r2 * 0.9, r2 * 0.68);
    scarfTail.rotation.z = -0.25;
    upper.add(scarf, scarfTail);

    const r3 = r1 * 0.54;
    const headY = r2 * 1.35 + r3 * 0.78;
    const b3 = new THREE.Mesh(this.track(new THREE.SphereGeometry(r3, 18, 14)), snowMat);
    b3.position.y = headY;
    b3.castShadow = true;
    upper.add(b3);

    // Carrot nose, coal eyes & top hat!
    const carrot = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(2.6, 12, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: '#ff7b24', roughness: 0.45 }))
    );
    carrot.rotation.x = Math.PI / 2;
    carrot.position.set(0, headY - 0.5, r3 + 4.5);
    upper.add(carrot);

    const coalGeo = this.track(new THREE.SphereGeometry(1.7, 8, 6));
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(coalGeo, coalMat);
      eye.position.set(s * 4.6, headY + 2.6, r3 * 0.9);
      upper.add(eye);
    }
    for (const by of [r2 * 0.45, r2 * 0.85]) {
      const btn = new THREE.Mesh(coalGeo, coalMat);
      btn.position.set(0, by, r2 * 0.95);
      upper.add(btn);
    }

    const brim = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(r3 * 0.98, r3 * 0.98, 2.2, 18)),
      coalMat
    );
    brim.position.y = headY + r3 * 0.82;
    const crown = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(r3 * 0.66, r3 * 0.62, 13, 18)),
      coalMat
    );
    crown.position.y = headY + r3 * 0.82 + 7;
    crown.castShadow = true;
    upper.add(brim, crown);

    void H;
    g.add(upper);
    this.swayingProps.push({ node: upper, seed: cx * 0.04, amp: 0.05 });
    this.root.add(g);
  }

  private buildHolidayGiftBox(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const palettes = [
      { box: '#e63950', rib: '#ffd257' },
      { box: '#2a9d8f', rib: '#ffe66d' },
      { box: '#3a86ff', rib: '#ffd166' },
      { box: '#ff758f', rib: '#fff0a8' },
    ];
    const pal = palettes[Math.abs(Math.round(obs.x + obs.y)) % palettes.length];

    const wrapMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: pal.box,
        roughness: 0.25,
        clearcoat: 0.72,
      })
    );
    const ribMat = this.track(
      new THREE.MeshStandardMaterial({
        color: pal.rib,
        roughness: 0.24,
        metalness: 0.65,
      })
    );

    const box = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 2, H - 3, obs.h - 2, 3, 2.6)),
      wrapMat
    );
    box.position.y = (H - 3) / 2;
    box.castShadow = true;
    box.receiveShadow = true;

    const lid = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 1.5, 6.5, obs.h + 1.5, 3, 2.0)),
      wrapMat
    );
    lid.position.y = H - 3.2;
    lid.castShadow = true;
    lid.receiveShadow = true;

    const ribX = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w + 2.6, H + 0.8, 8.5, 1, 1.0)),
      ribMat
    );
    ribX.position.y = H / 2;
    const ribZ = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(8.5, H + 0.8, obs.h + 2.6, 1, 1.0)),
      ribMat
    );
    ribZ.position.y = H / 2;

    // 3D looped satin bow knot on top!
    const bowGeo = this.track(new THREE.TorusGeometry(6.5, 2.4, 8, 16));
    for (const rotY of [0.4, -0.4 + Math.PI / 2]) {
      const loop = new THREE.Mesh(bowGeo, ribMat);
      loop.position.y = H + 3.2;
      loop.rotation.y = rotY;
      g.add(loop);
    }

    g.add(box, lid, ribX, ribZ);
    this.root.add(g);
  }

  private buildWashingMachine(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const washerH = H + 10;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const enamelMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f8fcfe',
        roughness: 0.15,
        clearcoat: 0.92,
        envMapIntensity: 1.0,
      })
    );
    const panelMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#75cae8', roughness: 0.35 })
    );
    const chromeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e5edf2',
        roughness: 0.16,
        metalness: 0.88,
      })
    );

    const body = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 1, washerH, obs.h - 1, 4, 5.2)),
      enamelMat
    );
    body.position.y = washerH / 2;
    body.castShadow = true;
    body.receiveShadow = true;

    const topPanel = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 5, 4.5, obs.h - 5, 2, 1.8)),
      panelMat
    );
    topPanel.position.y = washerH + 0.5;

    // Front porthole door (+Z face) with live spinning soapy clothes drum!
    const portR = Math.min(obs.w, washerH) * 0.31;
    const portY = washerH * 0.46;
    const portZ = obs.h / 2 + 0.2;

    const bezel = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(portR, 2.8, 12, 24)),
      chromeMat
    );
    bezel.position.set(0, portY, portZ);

    const drumPivot = new THREE.Group();
    drumPivot.position.set(0, portY, portZ - 0.6);
    const waterBack = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(portR * 0.92, 20)),
      this.track(new THREE.MeshBasicMaterial({ color: '#39a9db' }))
    );
    drumPivot.add(waterBack);

    for (const [ang, col] of [
      [0, '#ff7597'],
      [2.1, '#ffe066'],
      [4.2, '#ffffff'],
    ] as [number, string][]) {
      const cloth = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(portR * 0.38, 12)),
        this.track(new THREE.MeshBasicMaterial({ color: col }))
      );
      cloth.position.set(
        Math.cos(ang) * portR * 0.42,
        Math.sin(ang) * portR * 0.42,
        0.2
      );
      drumPivot.add(cloth);
    }
    this.spinningDrums.push(drumPivot);

    const glassDome = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(portR * 0.9, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#dff6ff',
          roughness: 0.04,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.38,
        })
      )
    );
    glassDome.rotation.x = Math.PI / 2;
    glassDome.position.set(0, portY, portZ);

    // Control dial on front top strip
    const dial = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.2, 3.2, 2.4, 14)),
      chromeMat
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0, washerH * 0.84, portZ);

    g.add(body, topPanel, drumPivot, bezel, glassDome, dial);
    this.root.add(g);
  }

  private buildPierRailing(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const postMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#6e4c2f', roughness: 0.8 })
    );
    const beamMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#9c7148', roughness: 0.74 })
    );
    const ropeMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#dfc292', roughness: 0.88 })
    );

    const postCount = Math.max(3, Math.round(obs.w / 68) + 1);
    const postGeo = this.track(new THREE.CylinderGeometry(7.2, 7.8, H + 4, 12));
    for (let i = 0; i < postCount; i++) {
      const px = ((i / (postCount - 1)) - 0.5) * (obs.w - 18);
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, (H + 4) / 2, 0);
      post.castShadow = true;
      post.receiveShadow = true;

      const wrap = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(7.6, 1.8, 8, 16)),
        ropeMat
      );
      wrap.rotation.x = Math.PI / 2;
      wrap.position.set(px, H * 0.72, 0);
      g.add(post, wrap);
    }

    const topRail = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 4, 5.5, 11, 2, 2.0)),
      beamMat
    );
    topRail.position.y = H - 1;
    topRail.castShadow = true;
    const midRope = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(2.6, 2.6, obs.w - 16, 10)),
      ropeMat
    );
    midRope.rotation.z = Math.PI / 2;
    midRope.position.y = H * 0.52;
    g.add(topRail, midRope);

    // Classic red-and-white Harbor Lifebuoy Ring hung on the pier railing!
    const buoy = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(11.5, 3.6, 12, 24)),
      this.track(new THREE.MeshStandardMaterial({ color: '#eb4d4b', roughness: 0.45 }))
    );
    buoy.position.set(0, H * 0.58, 7.5);
    g.add(buoy);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const band = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(4.2, 7.8, 8.0, 1, 1.0)),
        this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }))
      );
      band.position.set(Math.cos(a) * 11.5, H * 0.58 + Math.sin(a) * 11.5, 7.5);
      band.rotation.z = a + Math.PI / 2;
      g.add(band);
    }

    this.root.add(g);
  }

  private buildHarborLanternPost(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const timberMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#634329', roughness: 0.82 })
    );
    const ropeMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#e0c392', roughness: 0.88 })
    );
    const brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#2d2a32',
        roughness: 0.35,
        metalness: 0.75,
      })
    );

    const postR = Math.min(obs.w, obs.h) * 0.42;
    const post = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(postR * 0.92, postR, H, 16)),
      timberMat
    );
    post.position.y = H / 2;
    post.castShadow = true;
    post.receiveShadow = true;
    g.add(post);

    for (let k = 0; k < 3; k++) {
      const coil = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(postR * 0.97, 2.2, 8, 20)),
        ropeMat
      );
      coil.rotation.x = Math.PI / 2;
      coil.position.y = H * 0.45 + k * 4.4;
      g.add(coil);
    }

    // Glowing warm harbor lantern perched atop the mooring bollard
    const lanternY = H + 9;
    const lanternGlass = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(7.2, 6.0, 13, 8)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#ffe49e',
          emissive: '#ff9d3b',
          emissiveIntensity: 1.5,
          roughness: 0.2,
        })
      )
    );
    lanternGlass.position.y = lanternY;
    const lanternCap = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(10.5, 6.5, 8)),
      brassMat
    );
    lanternCap.position.y = lanternY + 9;
    g.add(lanternGlass, lanternCap);

    // Soft warm golden sunset lantern light pool on the pier planks!
    const glowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.glowTex,
        color: '#ffb559',
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const glow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(175, 175)),
      glowMat
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.16;
    g.add(glow);
    this.pulsingGlows.push({ mat: glowMat, base: 0.55, seed: cx * 0.03 });

    this.root.add(g);
  }

  private buildFishCrate(obs: RectObstacle, H: number): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const woodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#c4894b', roughness: 0.76 })
    );
    const darkWoodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#87582a', roughness: 0.85 })
    );
    const ironMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#3d4852',
        roughness: 0.42,
        metalness: 0.72,
      })
    );

    const core = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 3, H - 2, obs.h - 3, 2, 2.0)),
      darkWoodMat
    );
    core.position.y = H / 2;
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);

    // Horizontal wooden slats
    for (let s = 0; s < 3; s++) {
      const sy = (s + 0.5) * (H / 3);
      const slat = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(obs.w, H / 3 - 2.2, obs.h, 2, 1.5)),
        woodMat
      );
      slat.position.y = sy;
      slat.castShadow = true;
      slat.receiveShadow = true;
      g.add(slat);
    }

    const topLid = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 1, 3.2, obs.h - 1, 2, 1.2)),
      woodMat
    );
    topLid.position.y = H - 0.8;
    topLid.receiveShadow = true;
    g.add(topLid);

    // Iron corner reinforcement posts
    const postGeo = this.track(new THREE.BoxGeometry(4.2, H + 0.6, 4.2));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const corner = new THREE.Mesh(postGeo, ironMat);
        corner.position.set(
          sx * (obs.w / 2 - 1.5),
          H / 2,
          sz * (obs.h / 2 - 1.5)
        );
        g.add(corner);
      }
    }

    this.root.add(g);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}

export function createArenaScene3D(arena: ArenaMap): IArenaScene3D {
  if (arena.id === 'courtyard') {
    return new LivingRoomScene3D(arena);
  }
  return new ThemedArenaScene3D(arena);
}
