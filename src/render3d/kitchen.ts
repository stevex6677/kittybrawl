import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ARENA_WIDTH,
  KITCHEN_WALL_FRACTION,
  RUNOFF,
  WALL_THICKNESS,
} from '../arena';
import type { GameEngine } from '../engine';
import { plateRack } from '../kitchenItems';
import { hashString, mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { Furniture } from './furniture';
import {
  createButcherBlockPbr,
  createCalacattaMarblePbr,
  createKitchenTileFloorPbr,
  createZelligeBacksplashPbr,
  KitchenPhoto,
  kitchenWindowSun,
} from './kitchenPhoto';
import { panelMoulding, windowWall } from './livingRoomTrim';
import { OcclusionFader } from './occlusionFade';
import {
  type AmbientKind3D,
  freezeStaticHierarchy,
  type IArenaScene3D,
} from './sceneBase3d';
import {
  createFurnitureWoodTextures,
  createHardwoodTextures,
  createRectAoTexture,
  createSoftShadowTexture,
} from './textures';

interface LampGlowRig {
  mat: THREE.MeshBasicMaterial;
  baseOpacity: number;
  seed: number;
}

// -----------------------------------------------------------------------------
// Shared Legacy Export (`bathroomClassic.ts` imports `oakFloor` from `./kitchen`)
// -----------------------------------------------------------------------------

export function oakFloor(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1040;
  canvas.height = 672;
  const g = canvas.getContext('2d')!;
  const random = mulberry32(617);
  const boards = ['#b37549', '#be8255', '#b87950', '#c3895b', '#b97b4e'];
  g.fillStyle = '#774734';
  g.fillRect(0, 0, 1040, 672);
  for (let y = 0; y < 672; y += 42) {
    for (let x = -260 + Math.round(random() * 240); x < 1040; x += 260) {
      g.fillStyle = boards[Math.floor(random() * boards.length)];
      g.fillRect(x, y, 259, 41);
      for (let i = 0; i < 15; i++) {
        g.fillStyle = i % 2 ? '#ffdb8f22' : '#71352015';
        g.fillRect(x + random() * 70, y + random() * 40, 50 + random() * 130, 1);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((w + 3400) / 1040, (h * 2) / 672);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3400, h * 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.72 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.5, h);
  mesh.receiveShadow = true;
  return mesh;
}

// -----------------------------------------------------------------------------
// Procedural Canvas Textures for Fine Art, Woven Mats, Hallway Runner & Lighting
// -----------------------------------------------------------------------------

export function makeSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    const vFade =
      Math.sin(Math.min(1, v * 3.5) * Math.PI * 0.5) * Math.pow(1 - v, 1.35);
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
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 234, 184, 0.94)');
  grad.addColorStop(0.38, 'rgba(255, 196, 115, 0.42)');
  grad.addColorStop(0.75, 'rgba(255, 168, 84, 0.12)');
  grad.addColorStop(1, 'rgba(255, 155, 65, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeKitchenRunnerMatTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 192;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rng = mulberry32(4109);

  // Warm woven terracotta-rust flatweave cotton base
  g.fillStyle = '#a85139';
  g.fillRect(0, 0, W, H);

  // Fine herringbone warp/weft yarn striations
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255, 236, 200, 0.13)' : 'rgba(62, 24, 14, 0.12)';
    g.fillRect(0, y, W, 1.5);
  }
  for (let x = 0; x < W; x += 6) {
    g.fillStyle = x % 12 === 0 ? 'rgba(255, 224, 168, 0.22)' : 'rgba(78, 30, 18, 0.08)';
    g.fillRect(x, 8, 2.5, H - 16);
  }

  // Woven cream & celadon-sage heritage border stripes at left, right, top & bottom
  g.strokeStyle = '#f3e3c3';
  g.lineWidth = 6;
  g.strokeRect(14, 12, W - 28, H - 24);
  g.strokeStyle = '#4e796f';
  g.lineWidth = 3;
  g.strokeRect(23, 20, W - 46, H - 40);

  for (const dx of [34, 43, W - 46, W - 37]) {
    g.fillStyle = '#f5e6c8';
    g.fillRect(dx, 14, 4, H - 28);
  }

  // Subtle yarn slubbing noise
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255, 244, 218, 0.09)' : 'rgba(58, 22, 12, 0.08)';
    g.fillRect(rng() * W, rng() * H, 2 + rng() * 5, 1.4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeKilimRugTexture(kind: 'hall-runner' | 'lounge-rug'): THREE.CanvasTexture {
  const W = kind === 'hall-runner' ? 256 : 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rng = mulberry32(kind === 'hall-runner' ? 7712 : 9923);

  g.fillStyle = kind === 'hall-runner' ? '#9e4b36' : '#dfd2bc';
  g.fillRect(0, 0, W, H);

  // Double woven kilim border
  g.strokeStyle = kind === 'hall-runner' ? '#f0d8a8' : '#53786e';
  g.lineWidth = 10;
  g.strokeRect(14, 14, W - 28, H - 28);
  g.strokeStyle = kind === 'hall-runner' ? '#436960' : '#b55b40';
  g.lineWidth = 4;
  g.strokeRect(26, 26, W - 52, H - 52);

  if (kind === 'hall-runner') {
    for (let y = 66; y <= H - 66; y += 76) {
      g.save();
      g.translate(W / 2, y);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#efd5a3';
      g.fillRect(-24, -24, 48, 48);
      g.fillStyle = '#436960';
      g.fillRect(-15, -15, 30, 30);
      g.fillStyle = '#b3533a';
      g.fillRect(-7, -7, 14, 14);
      g.restore();
    }
  } else {
    // Subtle woven plaid & geometric border medallions matching Living Room aesthetic
    g.strokeStyle = 'rgba(116, 138, 128, 0.22)';
    g.lineWidth = 2;
    for (let x = 40; x < W - 40; x += 24) {
      g.beginPath();
      g.moveTo(x, 34);
      g.lineTo(x, H - 34);
      g.stroke();
    }
    for (let y = 40; y < H - 40; y += 24) {
      g.beginPath();
      g.moveTo(34, y);
      g.lineTo(W - 34, y);
      g.stroke();
    }
  }

  for (let i = 0; i < 2200; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,250,238,0.10)' : 'rgba(65,42,28,0.07)';
    g.fillRect(rng() * W, rng() * H, 2 + rng() * 4, 1.3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function makeGalleryArtTexture(
  kind: 'citrus' | 'botanical' | 'espresso' | 'cat-chef' | 'landscape'
): THREE.CanvasTexture {
  const W = 256;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Museum archival cream matboard + inner bevel shadow
  g.fillStyle = '#faf5ec';
  g.fillRect(0, 0, W, H);
  const mx = 28;
  const my = 32;
  const mw = W - mx * 2;
  const mh = H - my * 2;
  g.strokeStyle = 'rgba(60, 45, 30, 0.20)';
  g.lineWidth = 2;
  g.strokeRect(mx - 1, my - 1, mw + 2, mh + 2);

  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();

  if (kind === 'citrus') {
    g.fillStyle = '#efe3cf';
    g.fillRect(mx, my, mw, mh);
    // Mid-century Amalfi lemon branch & terracotta compote bowl still life
    g.fillStyle = '#3d6e65';
    g.fillRect(mx, my + mh - 56, mw, 56);
    g.fillStyle = '#c86646';
    g.beginPath();
    g.arc(W / 2, my + mh - 64, 52, 0, Math.PI);
    g.fill();
    g.fillRect(W / 2 - 22, my + mh - 18, 44, 8);
    for (const [lx, ly, rot] of [
      [W / 2 - 22, my + mh - 74, -0.3],
      [W / 2 + 16, my + mh - 78, 0.25],
      [W / 2 - 2, my + mh - 96, 0.1],
    ]) {
      g.fillStyle = '#f0bc36';
      g.beginPath();
      g.ellipse(lx, ly, 20, 14, rot, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#355c45';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(mx + 14, my + 36);
    g.quadraticCurveTo(W / 2, my + 78, mx + mw - 18, my + 54);
    g.stroke();
    g.fillStyle = '#3a6b4c';
    for (const [bx, by, br] of [
      [96, my + 54, -0.4],
      [148, my + 68, 0.5],
      [176, my + 48, -0.3],
    ]) {
      g.beginPath();
      g.ellipse(bx, by, 18, 8, br, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'botanical') {
    g.fillStyle = '#eee4d2';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#d99c5e';
    g.beginPath();
    g.arc(W / 2 + 14, H / 2 - 24, 46, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2d5444';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(W / 2 - 16, my + mh - 14);
    g.quadraticCurveTo(W / 2 - 2, H / 2, W / 2 + 14, my + 40);
    g.stroke();
    g.fillStyle = '#356652';
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const lx = W / 2 - 10 + t * 22 + (i % 2 === 0 ? -23 : 23);
      const ly = my + mh - 34 - t * 154;
      g.beginPath();
      g.ellipse(lx, ly, 23, 10.5, i % 2 === 0 ? -0.55 : 0.55, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'espresso') {
    g.fillStyle = '#e7dac4';
    g.fillRect(mx, my, mw, mh);
    // Minimalist moka pot / stoneware carafe print
    g.fillStyle = '#d4874c';
    g.beginPath();
    g.arc(W / 2, my + 82, 48, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2d3a40';
    g.beginPath();
    g.moveTo(W / 2 - 34, my + 216);
    g.lineTo(W / 2 - 22, my + 146);
    g.lineTo(W / 2 + 22, my + 146);
    g.lineTo(W / 2 + 34, my + 216);
    g.closePath();
    g.fill();
    g.fillRect(W / 2 - 26, my + 104, 52, 38);
    g.strokeStyle = '#2d3a40';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(W / 2 + 28, my + 124, 16, -Math.PI / 2, Math.PI / 2);
    g.stroke();
  } else if (kind === 'cat-chef') {
    g.fillStyle = '#eae0cd';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#5c8a7e';
    g.beginPath();
    g.arc(W / 2, my + 94, 54, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2b2826';
    g.beginPath();
    g.ellipse(W / 2 - 3, my + 182, 33, 50, 0.05, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(W / 2 + 4, my + 120, 23, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(W / 2 - 15, my + 108);
    g.lineTo(W / 2 - 11, my + 82);
    g.lineTo(W / 2 + 2, my + 100);
    g.moveTo(W / 2 + 8, my + 100);
    g.lineTo(W / 2 + 21, my + 82);
    g.lineTo(W / 2 + 24, my + 110);
    g.fill();
  } else {
    const sky = g.createLinearGradient(0, my, 0, my + mh);
    sky.addColorStop(0, '#efd7b6');
    sky.addColorStop(0.55, '#f7ead6');
    sky.addColorStop(1, '#d8b48e');
    g.fillStyle = sky;
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#d97a54';
    g.beginPath();
    g.arc(W / 2 - 22, my + 74, 28, 0, Math.PI * 2);
    g.fill();
    (
      [
        [0.56, '#8ea89d'],
        [0.68, '#4e756e'],
        [0.82, '#2d4a47'],
      ] as [number, string][]
    ).forEach(([yFrac, col], idx) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(mx, my + mh);
      g.lineTo(mx, my + mh * yFrac);
      g.quadraticCurveTo(
        mx + mw * (0.35 + idx * 0.15),
        my + mh * (yFrac - 0.11),
        mx + mw,
        my + mh * (yFrac + 0.04)
      );
      g.lineTo(mx + mw, my + mh);
      g.closePath();
      g.fill();
    });
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFallbackGardenTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#4f9ad6');
  sky.addColorStop(0.55, '#a8d4ee');
  sky.addColorStop(1, '#ffefd2');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#6c9c64';
  g.fillRect(0, H * 0.62, W, H * 0.38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// -----------------------------------------------------------------------------
// Classic Procedural Fallback (`?kitchen=classic` comparison mode)
// -----------------------------------------------------------------------------

class ClassicKitchenFurniture extends Furniture {
  build(arena: ArenaMap, root: THREE.Group, fader: OcclusionFader) {
    const cream = 0xffedc7,
      sage = 0x79b6a0,
      teal = 0x306762,
      oak = 0xd48a48,
      walnut = 0x864532;
    this.box(cream, arena.width / 2, 111, 14, arena.width, 222, 28);
    this.box(oak, arena.width / 2, 226, 14, arena.width + 6, 12, 34);
    for (const o of arena.obstacles) {
      if (!o.prop || o.prop === 'backsplash') continue;
      const x = o.x + o.w / 2;
      const z = o.y + o.h / 2;
      const top = o.surfaceHeight ?? 76;
      const g = this.isolate(root, () => {
        this.soft(
          o.prop === 'island' ? cream : o.prop === 'crate' ? oak : sage,
          x,
          top / 2,
          z,
          o.w,
          top,
          o.h
        );
        if (o.jumpable) {
          this.soft(o.prop === 'bench' ? teal : walnut, x, top - 2, z, o.w, 4, o.h);
        }
      });
      if (o.prop === 'island' || o.prop === 'dining-table' || o.prop === 'produce' || o.prop === 'baking') {
        fader.addBox(g, o, top + 12);
      }
    }
    this.finish(root);
  }
}

// -----------------------------------------------------------------------------
// Photorealistic Sunny Kitchen (`kitchen`) 3D Scene Builder
// Scale Anchor: 1 world unit ≈ 1 cm
// -----------------------------------------------------------------------------

export class KitchenScene3D implements IArenaScene3D {
  public readonly backgroundHex = '#493120';
  private readonly photo =
    new URLSearchParams(location.search).get('kitchen') === 'classic'
      ? undefined
      : new KitchenPhoto();
  private readonly windowLights: THREE.SpotLight[] = [];
  public readonly glassTop = new THREE.Box3();
  public readonly glassReflectivity = 0.27;

  get loadState() {
    return this.photo?.loadState ?? 'ready';
  }
  get environment() {
    return this.photo?.environment;
  }
  get envIntensity() {
    return this.environment ? 0.42 : 0.45;
  }

  public readonly ambientKind: AmbientKind3D = 'dust';
  public readonly ambientColorHex = this.photo ? '#8a765b' : '#fff2ce';
  public readonly root = new THREE.Group();

  public readonly hemiLight: THREE.HemisphereLight;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly sunbeams: THREE.Mesh[] = [];
  private readonly lampGlows: LampGlowRig[] = [];
  private readonly haloTex: THREE.CanvasTexture;
  private readonly rectAoMat: THREE.MeshBasicMaterial;
  private readonly roundAoMat: THREE.MeshBasicMaterial;
  private readonly rectAoSpecs: [number, number, number, number, number][] = [];
  private readonly roundAoSpecs: [number, number, number, number, number][] = [];
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly occlusionFader = new OcclusionFader();

  // Shared architectural & cabinetry materials
  private readonly walnutMat: THREE.MeshStandardMaterial;
  private readonly darkWalnutMat: THREE.MeshStandardMaterial;
  private readonly whiteOakMat: THREE.MeshStandardMaterial;
  private readonly butcherBlockMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly sageCabinetMat: THREE.MeshStandardMaterial;
  private readonly sageDoorMat: THREE.MeshStandardMaterial;
  private readonly creamCabinetMat: THREE.MeshStandardMaterial;
  private readonly trimWhiteMat: THREE.MeshStandardMaterial;
  private readonly cutawayCapMat: THREE.MeshStandardMaterial;
  private readonly toeKickMat: THREE.MeshStandardMaterial;

  constructor(public readonly arena: ArenaMap) {
    const { width, height } = arena;
    const scale = width / ARENA_WIDTH;

    this.haloTex = this.track(makeWarmHaloTexture());
    this.rectAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.track(createRectAoTexture()),
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    this.roundAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.track(createSoftShadowTexture()),
        transparent: true,
        opacity: 0.76,
        depthWrite: false,
      })
    );

    const walnutTex = createFurnitureWoodTextures('#784a2a', '#3d1f0d', 'kitchen-walnut-v1');
    this.track(walnutTex.map);
    this.track(walnutTex.bumpMap);

    const oakTex = createFurnitureWoodTextures('#c48f58', '#7d4f25', 'kitchen-white-oak-v1');
    this.track(oakTex.map);
    this.track(oakTex.bumpMap);

    const butcherPbr = createButcherBlockPbr(2.2, 1.0);
    this.track(butcherPbr.map);
    this.track(butcherPbr.normalMap);
    this.track(butcherPbr.roughnessMap);

    this.walnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.42,
        roughness: 0.42,
        metalness: 0.03,
        envMapIntensity: 0.72,
      })
    );
    this.darkWalnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        color: '#9e7f6b',
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.38,
        roughness: 0.48,
        metalness: 0.03,
      })
    );
    this.whiteOakMat = this.track(
      new THREE.MeshStandardMaterial({
        map: oakTex.map,
        bumpMap: oakTex.bumpMap,
        bumpScale: 0.42,
        roughness: 0.4,
        metalness: 0.02,
        envMapIntensity: 0.75,
      })
    );
    this.butcherBlockMat = this.track(
      new THREE.MeshStandardMaterial({
        map: butcherPbr.map,
        normalMap: butcherPbr.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: butcherPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.85,
      })
    );
    this.brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e4b766',
        roughness: 0.25,
        metalness: 0.84,
        envMapIntensity: 1.15,
      })
    );
    this.sageCabinetMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#5a8778',
        roughness: 0.38,
        metalness: 0.03,
        envMapIntensity: 0.85,
      })
    );
    this.sageDoorMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#7aa898',
        roughness: 0.34,
        metalness: 0.04,
        envMapIntensity: 0.92,
      })
    );
    this.creamCabinetMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f5ead6',
        roughness: 0.35,
        metalness: 0.03,
        envMapIntensity: 0.88,
      })
    );
    this.trimWhiteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#faf5ec',
        roughness: 0.38,
        envMapIntensity: 0.52,
      })
    );
    this.cutawayCapMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#463223',
        roughness: 0.65,
      })
    );
    this.toeKickMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#231c17',
        roughness: 0.86,
      })
    );

    if (this.photo) {
      for (const wood of [this.walnutMat, this.darkWalnutMat]) {
        wood.bumpMap = null;
        Object.assign(wood, this.photo.walnut);
        wood.color.multiply(new THREE.Color('#ffb980'));
        wood.roughness = 0.86;
        wood.metalness = 0;
      }
      this.whiteOakMat.bumpMap = null;
      this.whiteOakMat.normalMap = this.photo.walnut.normalMap;
      this.whiteOakMat.normalScale = new THREE.Vector2(0.32, 0.32);
      this.whiteOakMat.roughnessMap = this.photo.walnut.roughnessMap;
      this.whiteOakMat.roughness = 0.66;
    }

    // -------------------------------------------------------------------------
    // 1. Golden-Hour Sunset + Warm Interior Task Lighting Rig (Living-Room Matched)
    // -------------------------------------------------------------------------
    this.hemiLight = new THREE.HemisphereLight(0xffebd6, 0xce8748, 0.62);
    this.hemiLight.position.set(width / 2, 580, height / 2);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffce91, 2.38);
    this.keyLight.position.set(126 * scale, 432 * scale, -471 * scale);
    this.keyLight.target.position.set(width * 0.52, 0, height * 0.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);
    const spanX = width * 0.7;
    const spanY = height * 0.78;
    this.keyLight.shadow.camera.near = 110 * scale;
    this.keyLight.shadow.camera.far = 2450 * scale;
    this.keyLight.shadow.camera.left = -spanX;
    this.keyLight.shadow.camera.right = spanX;
    this.keyLight.shadow.camera.top = spanY;
    this.keyLight.shadow.camera.bottom = -spanY;
    this.keyLight.shadow.camera.updateProjectionMatrix();
    this.keyLight.shadow.bias = -0.00042;
    this.keyLight.shadow.normalBias = 0.65;
    this.keyLight.shadow.radius = 3.5;
    this.root.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xcce8ff, 0.52);
    this.rimLight.position.set(width * 0.9, 320 * scale, -330 * scale);
    this.rimLight.target.position.set(width / 2, 24, height / 2);
    this.root.add(this.rimLight, this.rimLight.target);

    this.fillLight = new THREE.DirectionalLight(0xffbb89, 0.46);
    this.fillLight.position.set(width * 0.42, 265 * scale, height * 1.3);
    this.fillLight.target.position.set(width / 2, 20, height / 2);
    this.root.add(this.fillLight, this.fillLight.target);

    // -------------------------------------------------------------------------
    // 2. Build Floors, Architecture, Adjoining Rooms & Sculpted Kitchen Props
    // -------------------------------------------------------------------------
    this.buildFloorsAndMats(arena);

    if (!this.photo) {
      new ClassicKitchenFurniture().build(arena, this.root, this.occlusionFader);
    } else {
      this.buildKitchenArchitecture(arena);
      this.buildAdjoiningRooms(arena);
      this.buildKitchenObstacles(arena);
      this.flushAoPads();
    }

    freezeStaticHierarchy(this.root);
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
    for (let i = 0; i < this.sunbeams.length; i++) {
      const mat = this.sunbeams[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.098 + Math.sin(time * 0.7 + i * 1.8) * 0.02;
    }
    for (const g of this.lampGlows) {
      g.mat.opacity =
        g.baseOpacity + Math.sin(time * 2.6 + g.seed) * (g.baseOpacity * 0.075);
    }
    this.occlusionFader.update(engine);
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private addRectAoPad(
    cx: number,
    y: number,
    cz: number,
    w: number,
    d: number,
    pad = 24
  ): void {
    this.rectAoSpecs.push([cx + 1.5, y, cz + 2.4, w + pad, d + pad]);
  }

  private addRoundAoPad(
    cx: number,
    y: number,
    cz: number,
    rx: number,
    rz: number
  ): void {
    this.roundAoSpecs.push([cx, y, cz, rx * 2, rz * 2]);
  }

  private flushAoPads(): void {
    const unitPlane = this.track(new THREE.PlaneGeometry(1, 1));
    unitPlane.rotateX(-Math.PI / 2);
    const dummy = new THREE.Object3D();

    if (this.rectAoSpecs.length > 0) {
      const inst = new THREE.InstancedMesh(unitPlane, this.rectAoMat, this.rectAoSpecs.length);
      this.rectAoSpecs.forEach(([x, y, z, sx, sz], i) => {
        dummy.position.set(x, y, z);
        dummy.scale.set(sx, 1, sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.track(inst);
      this.root.add(inst);
    }

    if (this.roundAoSpecs.length > 0) {
      const inst = new THREE.InstancedMesh(unitPlane, this.roundAoMat, this.roundAoSpecs.length);
      this.roundAoSpecs.forEach(([x, y, z, sx, sz], i) => {
        dummy.position.set(x, y, z);
        dummy.scale.set(sx, 1, sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.track(inst);
      this.root.add(inst);
    }
  }

  // ---------------------------------------------------------------------------
  // 1. European White-Oak Surround, Honed Ceramic Tile Floor & 3D Woven Mats
  // ---------------------------------------------------------------------------

  private buildFloorsAndMats(arena: ArenaMap): void {
    const { width: w, height: h } = arena;
    const surroundW = w + 3400;
    const surroundH = h * 2.1;

    const hw = this.photo
      ? this.photo.surface('oak', surroundW / 400, surroundH / 400, 0.85)
      : createHardwoodTextures();
    if ('bumpMap' in hw) {
      this.track(hw.map);
      this.track(hw.bumpMap);
      this.track(hw.roughnessMap);
    }

    const oakMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(surroundW, surroundH)),
      this.track(
        new THREE.MeshStandardMaterial({
          ...hw,
          roughness: this.photo ? 1.0 : 0.82,
          metalness: 0.0,
          envMapIntensity: 0.68,
        })
      )
    );
    oakMesh.rotation.x = -Math.PI / 2;
    oakMesh.position.set(w / 2, -0.45, h * 0.88);
    oakMesh.receiveShadow = true;
    this.root.add(oakMesh);

    // Honed ceramic/limestone checkerboard kitchen tile inset with beveled grout normals
    const tilePbr = createKitchenTileFloorPbr(arena);
    this.track(tilePbr.map);
    this.track(tilePbr.normalMap);
    this.track(tilePbr.roughnessMap);

    const tileMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w, h)),
      this.track(
        new THREE.MeshStandardMaterial({
          map: tilePbr.map,
          normalMap: tilePbr.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          roughnessMap: tilePbr.roughnessMap,
          roughness: 1.0,
          metalness: 0.02,
          alphaTest: 0.45,
          envMapIntensity: 0.92,
        })
      )
    );
    tileMesh.rotation.x = -Math.PI / 2;
    tileMesh.position.set(w / 2, 0, h / 2);
    tileMesh.receiveShadow = true;
    this.root.add(tileMesh);

    if (!this.photo) return;

    // Brushed-brass HVAC floor register vents in the adjoining oak floor thresholds
    this.buildFloorRegisterVent(-64, h * 0.34);
    this.buildFloorRegisterVent(w + 64, h * 0.34);

    // Real 3D woven flatweave cotton/wool runner mats in front of Sink and Range
    const runnerTex = this.track(makeKitchenRunnerMatTexture());
    const weave = this.photo.woolWeave(6, 2.2, 0.55);
    const runnerTopMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: runnerTex,
        ...weave,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0.35,
        sheen: 0.52,
        sheenRoughness: 0.65,
        sheenColor: new THREE.Color('#ffe8d2'),
      })
    );
    const runnerBaseMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#7a3b2a',
        roughness: 0.9,
        sheen: 0.55,
        sheenColor: new THREE.Color('#ffc6b0'),
      })
    );

    const fringeGeo = this.track(new THREE.CapsuleGeometry(0.72, 5.4, 3, 6));
    fringeGeo.rotateZ(Math.PI / 2);
    const fringeMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f6ebd8', roughness: 0.9 })
    );

    for (const o of arena.obstacles) {
      if (o.prop !== 'sink' && o.prop !== 'range') continue;
      const matW = 212;
      const matD = 68;
      const mx = o.x + o.w / 2 + (o.prop === 'sink' ? 14 : -14);
      const mz = 178;

      this.addRectAoPad(mx, 0.05, mz, matW, matD, 14);

      const base = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(matW, 0.66, matD, 2, 0.3)),
        runnerBaseMat
      );
      base.position.set(mx, 0.22, mz);
      base.receiveShadow = true;

      const top = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(matW - 2.4, matD - 2.4)),
        runnerTopMat
      );
      top.rotation.x = -Math.PI / 2;
      top.position.set(mx, 0.62, mz);
      top.receiveShadow = true;
      this.root.add(base, top);

      // Knotted cotton fringe tassels along left & right short ends of each runner mat
      const nPerSide = 14;
      const fringes = new THREE.InstancedMesh(fringeGeo, fringeMat, nPerSide * 2);
      const dummy = new THREE.Object3D();
      const rng = mulberry32(hashString(`kitchen-mat-${o.prop}`));
      let idx = 0;
      for (const side of [-1, 1]) {
        for (let i = 0; i < nPerSide; i++) {
          const zOff = -matD / 2 + 4 + (i / (nPerSide - 1)) * (matD - 8);
          dummy.position.set(
            mx + side * (matW / 2 + 2.8),
            0.35,
            mz + zOff + (rng() - 0.5) * 0.6
          );
          dummy.rotation.set(0, (rng() - 0.5) * 0.14, 0);
          dummy.updateMatrix();
          fringes.setMatrixAt(idx++, dummy.matrix);
        }
      }
      fringes.receiveShadow = true;
      this.root.add(fringes);
    }
  }

  private buildFloorRegisterVent(x: number, z: number): void {
    const ventGroup = new THREE.Group();
    ventGroup.position.set(x, -0.32, z);
    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(12, 0.55, 28, 1, 0.28)),
      this.brassMat
    );
    const recess = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(8.8, 24.5)),
      this.track(new THREE.MeshBasicMaterial({ color: '#1b140e' }))
    );
    recess.rotation.x = -Math.PI / 2;
    recess.position.y = 0.3;
    ventGroup.add(frame, recess);

    const louverGeo = this.track(new THREE.BoxGeometry(8.4, 0.45, 1.1));
    for (let lz = -10.5; lz <= 10.5; lz += 3.0) {
      const slat = new THREE.Mesh(louverGeo, this.brassMat);
      slat.position.set(0, 0.33, lz);
      ventGroup.add(slat);
    }
    this.root.add(ventGroup);
  }

  // ---------------------------------------------------------------------------
  // 2. Full Architectural North Wall, Glazed Zellige Backsplash, Recessed Window & Side Returns
  // ---------------------------------------------------------------------------

  private buildKitchenArchitecture(arena: ArenaMap): void {
    const W = arena.width;
    const H = arena.height;
    const cx = W / 2;
    const wallT = WALL_THICKNESS;
    const ceilingY = 252;
    const tileTopY = 136;
    const winW = 196;
    const winH = 136;
    const winY = 152; // Window opening spans Y = 84 .. 220

    const plaster = this.photo!.surface('plaster', W / 105, (ceilingY - tileTopY) / 105, 0.35);
    const plasterMat = this.track(
      new THREE.MeshStandardMaterial({
        ...plaster,
        roughness: 0.85,
        envMapIntensity: 0.4,
      })
    );
    const tintedPlaster = this.track(plasterMat.clone());
    tintedPlaster.vertexColors = true;

    const windows = { centers: [cx], y: winY, width: winW, height: winH };

    // Upper North Plaster Wall (Y = 136 .. 252) split cleanly around the recessed central garden window!
    const northUpper = new THREE.Mesh(
      this.track(windowWall(W, tileTopY, ceilingY, wallT, windows)),
      tintedPlaster
    );
    northUpper.position.set(cx, (tileTopY + ceilingY) / 2, wallT / 2);
    northUpper.receiveShadow = true;
    this.root.add(northUpper);

    // Lower North Structural Wall (Y = 0 .. 136) split cleanly around window bottom (Y = 84 .. 136)
    const northLower = new THREE.Mesh(
      this.track(windowWall(W, 0, tileTopY, wallT, windows)),
      tintedPlaster
    );
    northLower.position.set(cx, tileTopY / 2, wallT / 2);
    northLower.castShadow = true;
    northLower.receiveShadow = true;
    this.root.add(northLower);

    // Handcrafted Glazed Celadon-Sage Zellige Subway Tile Backsplash across the counter & feeder bays
    const leftSpanW = cx - winW / 2 - wallT;
    const zelligeSide = createZelligeBacksplashPbr(Math.max(2, Math.round(leftSpanW / 38)), 2.4);
    this.track(zelligeSide.map);
    this.track(zelligeSide.normalMap);
    this.track(zelligeSide.roughnessMap);

    const zelligeMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: zelligeSide.map,
        normalMap: zelligeSide.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: zelligeSide.roughnessMap,
        roughness: 1.0,
        clearcoat: 0.72,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.05,
      })
    );

    for (const side of [-1, 1]) {
      const bx = side < 0 ? wallT + leftSpanW / 2 : W - wallT - leftSpanW / 2;
      const tilePanel = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(leftSpanW, 72)),
        zelligeMat
      );
      tilePanel.position.set(bx, 100, wallT + 0.45);
      tilePanel.receiveShadow = true;
      this.root.add(tilePanel);

      // Molded cream ceramic pencil-bullnose cap rail along top of backsplash (Y = 136)
      const capRail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(leftSpanW, 3.2, 2.6, 2, 1.0)),
        this.trimWhiteMat
      );
      capRail.position.set(bx, tileTopY, wallT + 0.9);
      this.root.add(capRail);
    }

    // Center zellige backsplash below the garden window sill (behind Automatic Cat Feeder, Y = 15..81)
    const centerZellige = createZelligeBacksplashPbr(Math.round(winW / 38), 2.1);
    this.track(centerZellige.map);
    this.track(centerZellige.normalMap);
    this.track(centerZellige.roughnessMap);
    const centerTilePanel = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(winW + 16, 67)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: centerZellige.map,
          normalMap: centerZellige.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: centerZellige.roughnessMap,
          roughness: 1.0,
          clearcoat: 0.72,
          clearcoatRoughness: 0.16,
          envMapIntensity: 1.05,
        })
      )
    );
    centerTilePanel.position.set(cx, 48.5, wallT + 0.45);
    centerTilePanel.receiveShadow = true;
    this.root.add(centerTilePanel);

    // Baseboard behind the central feeder alcove (between sink & range cabinets)
    const centerBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(212, 15, 3.0, 2, 0.8)),
      this.trimWhiteMat
    );
    centerBase.position.set(cx, 7.5, wallT + 0.8);
    centerBase.receiveShadow = true;
    this.root.add(centerBase);

    // Stepped Crown Moulding + Diorama Dark Cutaway Section Cap spanning North Wall & Adjoining Wings
    const totalWallSpan = W + 3400;
    const northCrown = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(totalWallSpan, 6.5, 5.2, 2, 1.4)),
      this.trimWhiteMat
    );
    northCrown.position.set(cx, ceilingY - 3.5, wallT + 1.6);
    const northCap = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(totalWallSpan, 2.6, wallT + 4)),
      this.cutawayCapMat
    );
    northCap.position.set(cx, ceilingY + 1.3, wallT / 2 + 1);
    this.root.add(northCrown, northCap);

    // Brushed-Brass & Ivory GFCI Duplex Power Outlets along the backsplash (Y = 90)
    const outletMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f6f0e4', roughness: 0.34 })
    );
    const socketDarkMat = this.track(new THREE.MeshBasicMaterial({ color: '#26201a' }));
    for (const ox of [cx - 168, cx + 168, 224, W - 224]) {
      const plate = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(7.8, 12.2, 1.1, 1, 0.35)),
        outletMat
      );
      plate.position.set(ox, 91, wallT + 0.85);
      this.root.add(plate);
      for (const dy of [-2.6, 2.6]) {
        const sock = new THREE.Mesh(
          this.track(new THREE.PlaneGeometry(4.2, 3.2)),
          socketDarkMat
        );
        sock.position.set(ox, 91 + dy, wallT + 1.45);
        this.root.add(sock);
      }
    }

    // --- Grand Recessed Central Kitchen Garden Window (cx, Y = 152, 228 x 136) ---
    this.buildRecessedGardenWindow(cx, winY, wallT, winW, winH);

    // --- Side Return Pilasters & White-Oak Capped Half-Walls (z = 0 .. height * KITCHEN_WALL_FRACTION) ---
    const wallEnd = H * KITCHEN_WALL_FRACTION;
    const pilasterD = 42;
    const halfWallLen = wallEnd - pilasterD;
    const halfWallH = 94;

    for (const side of [-1, 1]) {
      const wallCx = side < 0 ? wallT / 2 : W - wallT / 2;

      // Full-height corner pilaster framing Pantry / Fridge
      const pilaster = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wallT, ceilingY, pilasterD)),
        plasterMat
      );
      pilaster.position.set(wallCx, ceilingY / 2, pilasterD / 2);
      pilaster.castShadow = true;
      pilaster.receiveShadow = true;

      const pilasterCap = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wallT + 2, 2.6, pilasterD + 2)),
        this.cutawayCapMat
      );
      pilasterCap.position.set(wallCx, ceilingY + 1.3, pilasterD / 2);
      const pilasterFrontTrim = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wallT + 1.2, ceilingY, 2.4)),
        this.cutawayCapMat
      );
      pilasterFrontTrim.position.set(wallCx, ceilingY / 2, pilasterD);

      // Half-height wainscot pony wall opening the kitchen toward Lounge & Gallery Hall
      const ponyWall = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wallT, halfWallH, halfWallLen)),
        this.creamCabinetMat
      );
      ponyWall.position.set(wallCx, halfWallH / 2, pilasterD + halfWallLen / 2);
      ponyWall.castShadow = true;
      ponyWall.receiveShadow = true;

      // Solid white-oak bullnose bar cap atop the pony return wall
      const oakLedge = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(wallT + 6, 5.4, halfWallLen + 4, 2, 1.4)),
        this.whiteOakMat
      );
      oakLedge.position.set(wallCx, halfWallH + 2.5, pilasterD + halfWallLen / 2 + 1);
      oakLedge.castShadow = true;
      oakLedge.receiveShadow = true;

      // Baseboard wrapping the pony wall
      const ponyBase = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(wallT + 3.4, 15, halfWallLen + 1.5, 2, 0.7)),
        this.trimWhiteMat
      );
      ponyBase.position.set(wallCx, 7.5, pilasterD + halfWallLen / 2);
      this.root.add(pilaster, pilasterCap, pilasterFrontTrim, ponyWall, oakLedge, ponyBase);
    }
  }

  private buildRecessedGardenWindow(
    wx: number,
    wy: number,
    wallZ: number,
    winW: number,
    winH: number
  ): void {
    const g = new THREE.Group();
    g.position.set(wx, wy, wallZ);

    // Outer mitered casing surround
    const casingW = 8.5;
    const topCasing = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2 + 6, casingW, 4.4, 2, 1.2)),
      this.trimWhiteMat
    );
    topCasing.position.set(0, winH / 2 + casingW / 2 - 1, 1.5);
    g.add(topCasing);

    for (const side of [-1, 1]) {
      const sideCasing = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(casingW, winH + 4, 4.2, 2, 1.1)),
        this.trimWhiteMat
      );
      sideCasing.position.set(side * (winW / 2 + casingW / 2 - 1), 0, 1.4);
      g.add(sideCasing);
    }

    // Deep projecting oiled White-Oak Herb Sill (Y = 84 - 2 = 82, clearing feeder at Y ≈ 68!) + Apron
    const sill = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2 + 18, 5.4, 18.5, 2, 1.6)),
      this.whiteOakMat
    );
    sill.position.set(0, -winH / 2 - 2.0, 6.8);
    sill.castShadow = true;
    sill.receiveShadow = true;

    const apron = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2 + 2, 5.5, 3.8, 2, 1.1)),
      this.trimWhiteMat
    );
    apron.position.set(0, -winH / 2 - 7.0, 1.3);
    g.add(sill, apron);

    // Sunlit golden-hour garden panorama recessed 9 cm behind the stepped casement sashes
    const gardenTex = this.photo
      ? this.photo.picture('garden-east')
      : this.track(makeFallbackGardenTexture());
    const glassPane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(winW - 2, winH - 2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: gardenTex,
          emissiveMap: gardenTex,
          color: '#ffe1b6',
          emissive: new THREE.Color('#ffc47e'),
          emissiveIntensity: 1.14,
          roughness: 0.06,
          clearcoat: 1.0,
        })
      )
    );
    glassPane.position.z = -9.0;
    g.add(glassPane);

    // Blender-sculpted stepped 3-bay x 2-row casement sash + striped Roman valance, drapes & sill herbs
    this.photo?.place('KitchenSash', g);
    this.photo?.place('KitchenCurtains', g);
    this.root.add(g);

    // Projected 3x2 window-pane sunset gobo SpotLight (casts crisp moving window shadows!)
    const sun = kitchenWindowSun(wx, wy, wallZ, winW, winH);
    sun.shadow.mapSize.set(512, 512);
    sun.shadow.camera.near = 1260;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.45;
    sun.shadow.radius = 2.6;
    this.track(sun.map!);
    this.track(sun.shadow);
    this.windowLights.push(sun);
    this.root.add(sun, sun.target);

    // Twin soft translucent golden sunbeam shafts slanting from the casement bays
    const beamTex = this.track(makeSunbeamTexture());
    for (const bxOff of [-48, 48]) {
      const beam = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(165, 510)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: beamTex,
            transparent: true,
            opacity: 0.105,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        )
      );
      beam.position.set(wx + bxOff + 96, 62, wallZ + 188);
      beam.rotation.set(-1.18, -0.18, 0.48);
      this.sunbeams.push(beam);
      this.root.add(beam);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Adjoining West Sitting Lounge & East Gallery Corridor (Living-Room Grade!)
  // ---------------------------------------------------------------------------

  private buildAdjoiningRooms(arena: ArenaMap): void {
    const { width: w, height: h } = arena;
    const wallT = WALL_THICKNESS;
    const ceilingY = 252;
    const chairRailY = 98;
    const baseH = 16;

    const wingLen = 1700;
    const plaster = this.photo!.surface('plaster', wingLen / 110, (ceilingY - chairRailY) / 105, 0.35);
    const wingPlasterMat = this.track(
      new THREE.MeshStandardMaterial({
        ...plaster,
        roughness: 0.85,
        envMapIntensity: 0.4,
      })
    );
    const wainscotMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#efe5d6',
        roughness: 0.58,
        envMapIntensity: 0.45,
      })
    );
    const panelGeo = this.track(panelMoulding());
    const panelMat = this.track(this.trimWhiteMat.clone());
    panelMat.vertexColors = true;

    const artLeft: ('landscape' | 'botanical' | 'citrus')[] = ['landscape', 'botanical', 'citrus'];
    const artRight: ('citrus' | 'cat-chef' | 'espresso')[] = ['citrus', 'cat-chef', 'espresso'];

    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      const wingCx = edge + side * (wingLen / 2);

      // Lower wainscot & upper plaster wall continuing smoothly across adjoining rooms
      const lower = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wingLen, chairRailY, wallT)),
        wainscotMat
      );
      lower.position.set(wingCx, chairRailY / 2, wallT / 2);
      lower.receiveShadow = true;

      const upperH = ceilingY - chairRailY;
      const upper = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(wingLen, upperH, wallT)),
        wingPlasterMat
      );
      upper.position.set(wingCx, chairRailY + upperH / 2, wallT / 2);
      upper.receiveShadow = true;

      const base = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(wingLen, baseH, 3.2, 2, 0.8)),
        this.trimWhiteMat
      );
      base.position.set(wingCx, baseH / 2, wallT + 0.8);

      const rail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(wingLen, 4.8, 4.4, 2, 1.3)),
        this.trimWhiteMat
      );
      rail.position.set(wingCx, chairRailY + 0.5, wallT + 1.2);
      this.root.add(lower, upper, base, rail);

      // Mitered Shaker wainscot panels along visible hall/lounge walls (batched InstancedMesh)
      const panels = new THREE.InstancedMesh(panelGeo, panelMat, 7);
      const dummy = new THREE.Object3D();
      for (let k = 0; k < 7; k++) {
        const px = edge + side * (58 + k * 76);
        dummy.position.set(px, baseH + 35.5, wallT + 0.6);
        dummy.updateMatrix();
        panels.setMatrixAt(k, dummy.matrix);
      }
      panels.receiveShadow = true;
      this.track(panels);
      this.root.add(panels);

      // 3 Walnut-Framed Museum-Matted Gallery Art Prints + Warm Brass Globe Wall Sconces
      const kinds = side < 0 ? artLeft : artRight;
      for (let j = 0; j < 3; j++) {
        const ax = edge + side * (86 + 112 * j);
        this.addFramedArtwork(ax, 152, wallT + 1.5, 76, 96, kinds[j]);
      }
      this.buildWallSconce(edge + side * 142, 166, wallT + 0.6);
    }

    // Tall Sculpted Ceramic Planter & Fiddle-Leaf Fig by West Lounge Threshold
    const fiddleX = -82;
    const fiddleZ = 124;
    this.addRoundAoPad(fiddleX, -0.35, fiddleZ, 38, 38);
    this.photo?.place('FiddlePlant', this.root, (model) => {
      model.position.set(fiddleX, -0.4, fiddleZ);
    });

    // --- East Gallery Hallway: Woven Kilim Runner + Mid-Century Walnut Console Credenza ---
    const hallX = w + 114;
    const runnerW = 152;
    const runnerD = h * 0.94;
    const runnerZ = h * 0.65;
    this.addRectAoPad(hallX, -0.38, runnerZ, runnerW, runnerD, 18);

    const hallRunnerBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(runnerW, 1.1, runnerD, 2, 0.5)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#6e3729',
          roughness: 0.9,
          sheen: 0.55,
          sheenColor: new THREE.Color('#ffc9b5'),
        })
      )
    );
    hallRunnerBase.position.set(hallX, 0.05, runnerZ);
    hallRunnerBase.receiveShadow = true;

    const hallRunnerTop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(runnerW - 3, runnerD - 3)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: this.track(makeKilimRugTexture('hall-runner')),
          ...this.photo!.woolWeave(3.5, 12, 0.6),
          roughness: 0.92,
          sheen: 0.48,
          sheenRoughness: 0.65,
          sheenColor: new THREE.Color('#fff0db'),
        })
      )
    );
    hallRunnerTop.rotation.x = -Math.PI / 2;
    hallRunnerTop.position.set(hallX, 0.65, runnerZ);
    hallRunnerTop.receiveShadow = true;
    this.root.add(hallRunnerBase, hallRunnerTop);

    this.buildHallwayConsole(hallX, 76);

    // --- West Sitting Area: Woven Area Rug, Sculpted Teal Linen Sofa, Brass Floor Lamp & Oak Coffee Table ---
    this.buildWestSittingArea(h);
  }

  private buildHallwayConsole(x: number, z: number): void {
    const w = 168;
    const d = 66;
    const H = 78;
    const legH = 16;
    const bodyH = H - legH - 5;
    const g = new THREE.Group();
    g.position.set(x, -0.4, z);
    this.addRectAoPad(x, -0.35, z, w, d, 22);

    this.addTaperedLegs(g, w, d, legH, 14, 10, 2.8, 1.7);

    const body = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 6, bodyH, d - 4, 3, 2.2)),
      this.walnutMat
    );
    body.position.y = legH + bodyH / 2;
    body.castShadow = true;
    body.receiveShadow = true;

    const topSlab = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, 5.2, d, 3, 1.8)),
      this.whiteOakMat
    );
    topSlab.position.y = H - 2.6;
    topSlab.castShadow = true;
    topSlab.receiveShadow = true;
    g.add(body, topSlab);

    for (const dx of [-40, 40]) {
      const door = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(74, bodyH - 9, 2.6, 2, 0.9)),
        this.darkWalnutMat
      );
      door.position.set(dx, legH + bodyH / 2, d / 2 - 1.2);
      const knob = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(2.4, 12, 10)),
        this.brassMat
      );
      knob.position.set(dx - Math.sign(dx) * 26, legH + bodyH / 2 + 2, d / 2 + 1.4);
      g.add(door, knob);
    }

    // Console top styling: sculpted herb/pothos pot + stacked art books & ceramic bowl
    this.photo?.place('HerbPot', g, (m) => {
      m.position.set(-44, H, -2);
      m.scale.setScalar(1.12);
    });
    const book = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(36, 4.5, 26, 1, 0.6)),
      this.track(new THREE.MeshStandardMaterial({ color: '#476862', roughness: 0.65 }))
    );
    book.position.set(34, H + 2.2, 2);
    book.rotation.y = -0.14;
    const catchall = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(11, 7, 5.5, 22)),
      this.track(
        new THREE.MeshPhysicalMaterial({ color: '#f6ede0', roughness: 0.22, clearcoat: 0.7 })
      )
    );
    catchall.position.set(34, H + 7.2, 2);
    g.add(book, catchall);

    this.root.add(g);
  }

  private buildWestSittingArea(h: number): void {
    const x = -RUNOFF - 220;
    const z = h * 0.54;
    const depth = h * 0.43 - 42;
    const rugW = 408;
    const rugZ = z + depth * 0.32;

    this.addRectAoPad(x, -0.38, rugZ, rugW, depth, 22);

    const rugBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(rugW, 1.2, depth, 2, 0.6)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#7a5644',
          roughness: 0.9,
          sheen: 0.55,
          sheenColor: new THREE.Color('#ffcab8'),
        })
      )
    );
    rugBase.position.set(x, 0.1, rugZ);
    rugBase.receiveShadow = true;

    const rugTop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(rugW - 3.2, depth - 3.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: this.track(makeKilimRugTexture('lounge-rug')),
          ...this.photo!.woolWeave(10, Math.max(8, depth / 48), 0.65),
          roughness: 0.92,
          sheen: 0.45,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color('#fff0db'),
        })
      )
    );
    rugTop.rotation.x = -Math.PI / 2;
    rugTop.position.set(x, 0.75, rugZ);
    rugTop.receiveShadow = true;
    this.root.add(rugBase, rugTop);

    // Sculpted Mid-Century Teal-Linen Lounge Sofa
    this.addRectAoPad(x, 0.82, z, 314, 118, 26);
    this.photo?.place('LoungeSofa', this.root, (model) => {
      model.position.set(x, 0.75, z);
    });

    // Turned Walnut & Brushed-Brass Standing Floor Lamp with Glowing Pleated Linen Shade
    const lx = x + 190;
    const lz = z - 22;
    const lampGroup = new THREE.Group();
    lampGroup.position.set(lx, 0.75, lz);
    this.addRoundAoPad(lx, 0.82, lz, 26, 26);

    const lampBase = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(18, 20, 4.5, 24)),
      this.walnutMat
    );
    lampBase.position.y = 2.25;
    const lampPole = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(2.0, 2.4, 134, 12)),
      this.brassMat
    );
    lampPole.position.y = 70;
    lampPole.castShadow = true;
    const lampShade = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(18, 27, 34, 28, 1, true)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff2d6',
          emissive: '#ffb85c',
          emissiveIntensity: 0.88,
          roughness: 0.78,
          side: THREE.DoubleSide,
        })
      )
    );
    lampShade.position.y = 140;
    lampShade.castShadow = true;

    const haloMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const halo = new THREE.Mesh(this.track(new THREE.PlaneGeometry(92, 92)), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 2.0;
    this.lampGlows.push({ mat: haloMat, baseOpacity: 0.34, seed: 3.7 });
    lampGroup.add(lampBase, lampPole, lampShade, halo);
    this.root.add(lampGroup);

    // Mid-Century White-Oak Coffee Table with Art Books, Glazed Mug & Trailing Pothos
    const coffeeZ = z + (depth > 450 ? 166 : 132);
    const cw = 208;
    const cd = 98;
    const cTop = 46;
    const coffeeGroup = new THREE.Group();
    coffeeGroup.position.set(x, 0.75, coffeeZ);
    this.addRectAoPad(x, 0.82, coffeeZ, cw, cd, 22);
    this.addTaperedLegs(coffeeGroup, cw, cd, cTop - 6, 18, 14, 3.2, 1.9);

    const coffeeSlab = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(cw, 6.5, cd, 3, 2.2)),
      this.whiteOakMat
    );
    coffeeSlab.position.y = cTop - 3.25;
    coffeeSlab.castShadow = true;
    coffeeSlab.receiveShadow = true;
    coffeeGroup.add(coffeeSlab);

    for (const [by, bcol, rot] of [
      [cTop + 2.0, '#efe3ce', -0.18],
      [cTop + 5.2, '#476282', -0.12],
    ] as const) {
      const bk = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(46, 3.2, 34, 1, 0.5)),
        this.track(new THREE.MeshStandardMaterial({ color: bcol, roughness: 0.65 }))
      );
      bk.position.set(-38, by, 2);
      bk.rotation.y = rot;
      bk.castShadow = true;
      coffeeGroup.add(bk);
    }

    const coaster = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(9, 9, 1.2, 18)),
      this.walnutMat
    );
    coaster.position.set(28, cTop + 0.6, 6);
    const mug = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.5, 5.0, 11, 20)),
      this.track(
        new THREE.MeshPhysicalMaterial({ color: '#faf2e2', roughness: 0.2, clearcoat: 0.8 })
      )
    );
    mug.position.set(28, cTop + 6.5, 6);
    mug.castShadow = true;
    coffeeGroup.add(coaster, mug);

    this.photo?.place('HerbPot', coffeeGroup, (m) => {
      m.position.set(70, cTop, -14);
      m.scale.setScalar(0.95);
    });
    this.root.add(coffeeGroup);

    if (depth > 450) {
      const poufX = x + 76;
      const poufZ = z + 323;
      this.addRoundAoPad(poufX, 0.82, poufZ, 62, 62);
      const pouf = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(48, 51, 38, 32)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: '#d99a4e',
            ...this.photo!.linen,
            roughness: 0.9,
            sheen: 0.78,
            sheenColor: new THREE.Color('#fff0d4'),
          })
        )
      );
      pouf.position.set(poufX, 19.8, poufZ);
      pouf.castShadow = true;
      pouf.receiveShadow = true;
      this.root.add(pouf);
    }
  }

  private addFramedArtwork(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    kind: 'citrus' | 'botanical' | 'espresso' | 'cat-chef' | 'landscape'
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, h, 3.0, 2, 0.7)),
      this.walnutMat
    );
    frame.castShadow = true;

    const artPlane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w - 5.4, h - 5.4)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: this.track(makeGalleryArtTexture(kind)),
          roughness: 0.16,
          clearcoat: 0.88,
        })
      )
    );
    artPlane.position.z = 1.58;
    g.add(frame, artPlane);
    this.root.add(g);
  }

  private buildWallSconce(x: number, y: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const backplate = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.8, 4.8, 1.4, 16)),
      this.brassMat
    );
    backplate.rotation.x = Math.PI / 2;

    const arm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.9, 0.9, 8.2, 10)),
      this.brassMat
    );
    arm.rotation.x = Math.PI / 2;
    arm.position.z = 4.1;

    const globe = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(7.0, 16, 14)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff7e5',
          emissive: '#ffbe68',
          emissiveIntensity: 0.95,
          roughness: 0.32,
        })
      )
    );
    globe.position.set(0, 4.4, 8.4);

    const haloMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const halo = new THREE.Mesh(this.track(new THREE.PlaneGeometry(46, 46)), haloMat);
    halo.position.set(0, 4.4, 2.0);
    this.lampGlows.push({ mat: haloMat, baseOpacity: 0.3, seed: x * 0.05 });

    g.add(backplate, arm, globe, halo);
    this.root.add(g);
  }

  private addTaperedLegs(
    parent: THREE.Group,
    w: number,
    d: number,
    legH: number,
    insetX: number,
    insetZ: number,
    topR = 2.6,
    botR = 1.6
  ): void {
    const legGeo = this.track(new THREE.CylinderGeometry(topR, botR, legH, 10));
    const tipGeo = this.track(
      new THREE.CylinderGeometry(botR * 1.12, botR * 0.96, 2.4, 10)
    );
    const hx = Math.max(4, w / 2 - insetX);
    const hz = Math.max(4, d / 2 - insetZ);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, this.walnutMat);
        leg.position.set(sx * hx, legH / 2, sz * hz);
        leg.rotation.set(sz * 0.07, 0, -sx * 0.07);
        leg.castShadow = true;

        const tip = new THREE.Mesh(tipGeo, this.brassMat);
        tip.position.set(sx * (hx + 0.3), 1.2, sz * (hz + 0.3));
        tip.rotation.copy(leg.rotation);
        parent.add(leg, tip);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Kitchen Appliances, Shaker Cabinetry, Butcher Block, Island & Dining Group
  // ---------------------------------------------------------------------------

  private buildKitchenObstacles(arena: ArenaMap): void {
    for (const o of arena.obstacles) {
      if (!o.prop || o.prop === 'backsplash') continue;
      const x = o.x + o.w / 2;
      const z = o.y + o.h / 2;

      switch (o.prop) {
        case 'pantry':
          this.buildPantryHutch(o, x, z);
          break;
        case 'fridge':
          this.buildRefrigerator(o, x, z);
          break;
        case 'sink':
        case 'range':
          this.buildNorthWorktopRun(o, x, z);
          break;
        case 'island':
          this.buildPrepIsland(o, x, z);
          break;
        case 'dining-table':
          this.buildMarbleDiningTable(o, x, z);
          break;
        case 'bench':
          this.buildDiningBench(o, x, z);
          break;
        case 'stool':
          this.buildBistroStool(o, x, z);
          break;
        case 'crate':
          this.buildSupplyCrate(o, x, z);
          break;
        case 'produce':
        case 'baking':
          this.buildRollingCart(o, x, z);
          break;
      }
    }
  }

  private buildPantryHutch(o: RectObstacle, x: number, z: number): void {
    this.addRectAoPad(x, 0.06, z, o.w, o.h, 24);
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    this.photo?.place('Pantry', g);

    // Clear reflective glass panes inside the upper mullioned china-hutch doors
    const glassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#dff0ea',
        roughness: 0.06,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.24,
        envMapIntensity: 1.45,
      })
    );
    for (const side of [-1, 1]) {
      const pane = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(41, 82)),
        glassMat
      );
      pane.position.set(side * 27.2, 133.5, 49.4);
      g.add(pane);
    }

    // Subtle warm interior display light inside the glazed pantry hutch
    const hutchLight = new THREE.PointLight(0xffcb7d, 48, 135, 1.4);
    hutchLight.position.set(0, 142, 12);
    g.add(hutchLight);

    this.root.add(g);
  }

  private buildRefrigerator(o: RectObstacle, x: number, z: number): void {
    this.addRectAoPad(x, 0.06, z, o.w, o.h, 24);
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.photo?.place('Fridge', g);
    this.root.add(g);
  }

  private pushShakerDoorGeos(
    stileGeos: THREE.BufferGeometry[],
    panelGeos: THREE.BufferGeometry[],
    brassGeos: THREE.BufferGeometry[],
    cx: number,
    cy: number,
    zFront: number,
    w: number,
    h: number,
    withDrawerTop: boolean,
    hingeSign = 1
  ): void {
    const addPanel = (px: number, py: number, pw: number, ph: number) => {
      const stileW = 5.6;
      const p = new RoundedBoxGeometry(pw, ph, 2.6, 2, 0.7);
      p.translate(px, py, zFront - 0.3);
      panelGeos.push(p);

      for (const sx of [-1, 1]) {
        const s = new RoundedBoxGeometry(stileW, ph, 1.8, 1, 0.45);
        s.translate(px + sx * (pw / 2 - stileW / 2), py, zFront + 0.9);
        stileGeos.push(s);
      }
      for (const sy of [-1, 1]) {
        const r = new RoundedBoxGeometry(pw - stileW * 2 + 0.5, stileW, 1.8, 1, 0.45);
        r.translate(px, py + sy * (ph / 2 - stileW / 2), zFront + 0.9);
        stileGeos.push(r);
      }
    };

    if (withDrawerTop) {
      const drwH = 12.2;
      const drwY = cy + h / 2 - drwH / 2;
      const drw = new RoundedBoxGeometry(w - 2.2, drwH, 3.2, 2, 0.8);
      drw.translate(cx, drwY, zFront);
      stileGeos.push(drw);

      const drwInset = new THREE.BoxGeometry(w - 12, drwH - 5.2, 1.2);
      drwInset.translate(cx, drwY, zFront + 1.2);
      panelGeos.push(drwInset);

      const cup = new THREE.CylinderGeometry(3.2, 3.2, 2.2, 12, 1, false, 0, Math.PI);
      cup.rotateZ(Math.PI / 2);
      cup.rotateY(Math.PI / 2);
      cup.scale(1.0, 2.3, 1.0);
      cup.translate(cx, drwY + 0.3, zFront + 1.8);
      brassGeos.push(cup);

      const lowH = h - drwH - 2.0;
      const lowY = cy - drwH / 2 - 1.0;
      addPanel(cx, lowY, w - 2.2, lowH);

      const knob = new THREE.SphereGeometry(2.15, 10, 8);
      knob.translate(cx - hingeSign * (w / 2 - 7.5), lowY + lowH / 2 - 7.0, zFront + 2.6);
      brassGeos.push(knob);
    } else {
      addPanel(cx, cy, w - 2.2, h);
      const knob = new THREE.SphereGeometry(2.15, 10, 8);
      knob.translate(cx - hingeSign * (w / 2 - 7.5), cy - h / 2 + 12.0, zFront + 2.6);
      brassGeos.push(knob);
    }
  }

  private flushShakerGeos(
    parent: THREE.Group,
    stileGeos: THREE.BufferGeometry[],
    panelGeos: THREE.BufferGeometry[],
    brassGeos: THREE.BufferGeometry[],
    stileMat: THREE.Material,
    panelMat: THREE.Material
  ): void {
    const emitMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      if (geos.length === 0) return;
      const normalized = geos.map((g) => {
        if (!g.index) return g;
        const ni = g.toNonIndexed();
        g.dispose();
        return ni;
      });
      const merged = this.track(mergeGeometries(normalized));
      for (const g of normalized) g.dispose();
      geos.length = 0;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    };
    emitMerged(stileGeos, stileMat);
    emitMerged(panelGeos, panelMat);
    emitMerged(brassGeos, this.brassMat);
  }

  private buildButcherBlockPiece(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    topY: number,
    thick = 4.8
  ): THREE.Mesh {
    const pw = x1 - x0;
    const pd = z1 - z0;
    const geo = this.track(new RoundedBoxGeometry(pw, thick, pd, 2, 1.1));
    const pos = geo.attributes.position;
    const nrm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const wx = x0 + pw / 2 + pos.getX(i);
      const wz = z0 + pd / 2 + pos.getZ(i);
      if (Math.abs(nrm.getY(i)) > 0.5) {
        uv.setXY(i, wx / 180, wz / 90);
      } else {
        uv.setXY(i, (wx + wz) / 180, (pos.getY(i) + thick / 2) / 90);
      }
    }
    const mesh = new THREE.Mesh(geo, this.butcherBlockMat);
    mesh.position.set((x0 + x1) / 2, topY - thick / 2, (z0 + z1) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * Builds ONE continuous solid oak butcher-block countertop with an internal cutout hole
   * for the recessed fireclay farmhouse sink — zero split seams across the wood grain!
   */
  private buildSeamlessSinkCountertop(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    holeX0: number,
    holeX1: number,
    holeZ0: number,
    holeZ1: number,
    topY: number,
    thick = 4.8
  ): THREE.Mesh {
    // Shape lies in XY plane; after rotateX(-PI/2), shape X -> world X and shape Y -> world -Z!
    const r = 1.6;
    const outer = new THREE.Shape();
    const yA = -z1;
    const yB = -z0;
    outer.moveTo(x0 + r, yA);
    outer.lineTo(x1 - r, yA);
    outer.quadraticCurveTo(x1, yA, x1, yA + r);
    outer.lineTo(x1, yB - r);
    outer.quadraticCurveTo(x1, yB, x1 - r, yB);
    outer.lineTo(x0 + r, yB);
    outer.quadraticCurveTo(x0, yB, x0, yB - r);
    outer.lineTo(x0, yA + r);
    outer.quadraticCurveTo(x0, yA, x0 + r, yA);

    const hole = new THREE.Path();
    const hyA = -holeZ1;
    const hyB = -holeZ0;
    // Clockwise hole inside counter-clockwise outer shape
    hole.moveTo(holeX0, hyA);
    hole.lineTo(holeX0, hyB);
    hole.lineTo(holeX1, hyB);
    hole.lineTo(holeX1, hyA);
    hole.closePath();
    outer.holes.push(hole);

    const bev = 0.7;
    const geo = this.track(
      new THREE.ExtrudeGeometry(outer, {
        depth: thick - bev * 2,
        bevelEnabled: true,
        bevelThickness: bev,
        bevelSize: bev,
        bevelSegments: 2,
        curveSegments: 6,
      })
    );
    geo.rotateX(-Math.PI / 2);
    // Extrude spans Y = -bev .. thick - bev; shift so exact top surface is at topY!
    geo.translate(0, topY - (thick - bev), 0);

    const pos = geo.attributes.position;
    const nrm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wy = pos.getY(i);
      const wz = pos.getZ(i);
      if (Math.abs(nrm.getY(i)) > 0.5) {
        uv.setXY(i, wx / 180, wz / 90);
      } else {
        uv.setXY(i, (wx + wz) / 180, wy / 90);
      }
    }

    const mesh = new THREE.Mesh(geo, this.butcherBlockMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildNorthWorktopRun(o: RectObstacle, x: number, z: number): void {
    const top = o.surfaceHeight!; // 68
    const { w, h } = o;
    const isSink = o.prop === 'sink';
    const g = new THREE.Group();
    this.addRectAoPad(x, 0.06, z, w, h, 22);

    const toeH = 9.0;
    const slabT = 4.8;
    const cabH = top - slabT - toeH; // 54.2
    const frontZ = o.y + h; // 140

    const stileGeos: THREE.BufferGeometry[] = [];
    const panelGeos: THREE.BufferGeometry[] = [];
    const brassGeos: THREE.BufferGeometry[] = [];

    // Recessed dark toe-kick plinth
    const toe = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(w - 4, toeH, h - 10)),
      this.toeKickMat
    );
    toe.position.set(x, toeH / 2, z - 3);
    toe.castShadow = true;
    g.add(toe);

    const fixtureX = isSink ? x + 48 : x - 48;
    if (isSink) {
      const cutL = fixtureX - 54;
      const cutR = fixtureX + 54;
      const cutZ0 = 35;
      const cutZ1 = 79;

      for (const [bx0, bx1, bz0, bz1] of [
        [o.x + 2, cutL, o.y, frontZ - 3],
        [cutR, o.x + w - 2, o.y, frontZ - 3],
        [cutL, cutR, cutZ1, frontZ - 3],
      ]) {
        if (bx1 - bx0 <= 2) continue;
        const box = new THREE.BoxGeometry(bx1 - bx0, cabH, bz1 - bz0);
        box.translate((bx0 + bx1) / 2, toeH + cabH / 2, (bz0 + bz1) / 2);
        panelGeos.push(box);
      }

      // Single continuous extruded butcher-block slab with router cutout for the sink!
      g.add(
        this.buildSeamlessSinkCountertop(
          o.x,
          o.x + w,
          o.y,
          frontZ,
          cutL,
          cutR,
          cutZ0,
          cutZ1,
          top,
          slabT
        )
      );
    } else {
      const carcase = new THREE.BoxGeometry(w - 4, cabH, h - 4);
      carcase.translate(x, toeH + cabH / 2, z - 1);
      panelGeos.push(carcase);

      g.add(this.buildButcherBlockPiece(o.x, o.x + w, o.y, frontZ, top, slabT));
    }

    const addDoorSpan = (spanX0: number, spanX1: number, isUnderSink = false) => {
      const span = spanX1 - spanX0;
      if (span < 34) return;
      const nUnits = Math.max(1, Math.round(span / 62));
      const unitW = span / nUnits;
      for (let i = 0; i < nUnits; i++) {
        const ux = spanX0 + (i + 0.5) * unitW;
        const hingeSign = i % 2 === 0 ? -1 : 1;
        this.pushShakerDoorGeos(
          stileGeos,
          panelGeos,
          brassGeos,
          ux,
          toeH + cabH / 2,
          frontZ - 2.0,
          unitW,
          cabH - 2.5,
          !isUnderSink,
          hingeSign
        );
      }
    };

    if (isSink) {
      const sinkL = Math.max(o.x + 4, fixtureX - 58);
      const sinkR = Math.min(o.x + w - 4, fixtureX + 58);
      addDoorSpan(o.x + 4, sinkL, false);

      const apronH = 19.5;
      const fireclayApron = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(sinkR - sinkL - 3, apronH, 5.2, 2, 1.4)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: '#faf6ee',
            roughness: 0.16,
            clearcoat: 0.92,
            clearcoatRoughness: 0.1,
          })
        )
      );
      fireclayApron.position.set(fixtureX, top - slabT - apronH / 2 + 0.4, frontZ - 0.6);
      fireclayApron.castShadow = true;
      fireclayApron.receiveShadow = true;
      g.add(fireclayApron);

      const underH = cabH - apronH - 2.5;
      const halfSinkW = (sinkR - sinkL) / 2;
      for (const s of [-1, 1]) {
        this.pushShakerDoorGeos(
          stileGeos,
          panelGeos,
          brassGeos,
          fixtureX + s * (halfSinkW / 2),
          toeH + underH / 2 + 1,
          frontZ - 2.0,
          halfSinkW,
          underH,
          false,
          s
        );
      }
      addDoorSpan(sinkR, o.x + w - 4, false);

      this.photo?.place('SinkBasin', g, (m) => {
        m.position.set(fixtureX, top, 57);
      });
      const waterSheen = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(88, 25)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: '#cbe3de',
            roughness: 0.05,
            metalness: 0.08,
            clearcoat: 1.0,
            transparent: true,
            opacity: 0.36,
            envMapIntensity: 1.6,
          })
        )
      );
      waterSheen.rotation.x = -Math.PI / 2;
      waterSheen.position.set(fixtureX, top - 19.7, 57);
      g.add(waterSheen);

      this.photo?.place('SinkShelf', g, (m) => {
        m.position.set(fixtureX, 150, WALL_THICKNESS);
      });
    } else {
      const rangeL = Math.max(o.x + 4, fixtureX - 70);
      const rangeR = Math.min(o.x + w - 4, fixtureX + 70);
      addDoorSpan(o.x + 4, rangeL, false);
      addDoorSpan(rangeR, o.x + w - 4, false);

      this.photo?.place('RangeUnit', g, (m) => {
        m.position.set(fixtureX, 0, z);
      });
      this.photo?.place('RangeHood', g, (m) => {
        m.position.set(fixtureX, 152, WALL_THICKNESS);
      });

      const hoodLight = new THREE.PointLight(0xffca7a, 95, 185, 1.35);
      hoodLight.position.set(fixtureX, 146, 56);
      g.add(hoodLight);
    }

    const rack = plateRack(o);
    this.photo?.place('DryingRack', g, (m) => {
      m.position.set(rack.x, top, rack.y);
    });

    // Potted culinary herb on the inner window-side counter corner
    const innerCornerX = isSink ? o.x + w - 28 : o.x + 28;
    this.photo?.place('HerbPot', g, (m) => {
      m.position.set(innerCornerX, top, o.y + 24);
    });

    // Flanking Upper Shaker Wall Cabinets — keep 100% clear of window drapes/finials (cx ± 135)
    // AND clear of SinkShelf (fixtureX ± 79) / RangeHood (fixtureX ± 88)!
    const roomCx = this.arena.width / 2;
    const winClearHalf = 135;
    const fixtureClearHalf = isSink ? 79 : 88;

    const spans: [number, number][] = isSink
      ? [
          [o.x + 4, fixtureX - fixtureClearHalf],
          [fixtureX + fixtureClearHalf, roomCx - winClearHalf],
        ]
      : [
          [roomCx + winClearHalf, fixtureX - fixtureClearHalf],
          [fixtureX + fixtureClearHalf, o.x + w - 4],
        ];

    for (const [ux0, ux1] of spans) {
      const cabW = ux1 - ux0;
      if (cabW < 76) {
        // On Small, hang a walnut-framed culinary botanical print in the open reveal left of the window!
        if (isSink && ux1 - ux0 > 38) {
          this.addFramedArtwork((ux0 + ux1) / 2 + 4, 174, WALL_THICKNESS + 1.4, 38, 50, 'citrus');
        }
        continue;
      }
      const px = (ux0 + ux1) / 2;
      const cabD = 34;
      const cabY = 178;
      const cabHeight = 80;

      const upperBox = new RoundedBoxGeometry(cabW, cabHeight, cabD, 2, 1.0);
      upperBox.translate(px, cabY, WALL_THICKNESS + cabD / 2);
      panelGeos.push(upperBox);

      const upperCrown = new RoundedBoxGeometry(cabW + 4, 4.2, cabD + 3, 2, 1.0);
      upperCrown.translate(px, cabY + cabHeight / 2 + 1.6, WALL_THICKNESS + (cabD + 2) / 2);
      stileGeos.push(upperCrown);

      const nDoors = Math.max(2, Math.round(cabW / 48));
      const dw = (cabW - 3) / nDoors;
      for (let dIdx = 0; dIdx < nDoors; dIdx++) {
        const dx = px - (cabW - 3) / 2 + (dIdx + 0.5) * dw;
        this.pushShakerDoorGeos(
          stileGeos,
          panelGeos,
          brassGeos,
          dx,
          cabY,
          WALL_THICKNESS + cabD + 0.6,
          dw,
          cabHeight - 4,
          false,
          dIdx % 2 === 0 ? -1 : 1
        );
      }

      // Warm 2700K Under-Cabinet LED Task Strip + Soft Golden Backsplash Glow Halo
      const ledBar = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(cabW - 10, 1.2, 2.6)),
        this.track(
          new THREE.MeshStandardMaterial({
            color: '#fff5dc',
            emissive: '#ffc46e',
            emissiveIntensity: 1.4,
            roughness: 0.3,
          })
        )
      );
      ledBar.position.set(px, cabY - cabHeight / 2 - 0.4, WALL_THICKNESS + cabD * 0.48);

      const underHaloMat = this.track(
        new THREE.MeshBasicMaterial({
          map: this.haloTex,
          transparent: true,
          opacity: 0.38,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const underHalo = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(cabW * 1.16, 68)),
        underHaloMat
      );
      underHalo.position.set(px, 108, WALL_THICKNESS + 1.2);
      this.lampGlows.push({ mat: underHaloMat, baseOpacity: 0.38, seed: px * 0.03 });
      g.add(ledBar, underHalo);
    }

    this.flushShakerGeos(
      g,
      stileGeos,
      panelGeos,
      brassGeos,
      this.sageDoorMat,
      this.sageCabinetMat
    );
    this.root.add(g);
  }

  private buildPrepIsland(o: RectObstacle, x: number, z: number): void {
    const top = o.surfaceHeight!; // 54
    const { w, h } = o;
    this.addRectAoPad(x, 0.06, z, w, h, 28);

    const g = new THREE.Group();
    const toeH = 7.5;
    const slabT = 5.0;
    const bodyH = top - slabT - toeH; // 41.5

    const toe = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(w - 16, toeH, h - 18)),
      this.toeKickMat
    );
    toe.position.set(x, toeH / 2, z);
    g.add(toe);

    const bodyMat = this.track(this.creamCabinetMat.clone());
    bodyMat.userData.fadeOwned = true;
    const panelInsetMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e6d9c0',
        roughness: 0.42,
        envMapIntensity: 0.8,
      })
    );
    panelInsetMat.userData.fadeOwned = true;

    const stileGeos: THREE.BufferGeometry[] = [];
    const panelGeos: THREE.BufferGeometry[] = [];
    const brassGeos: THREE.BufferGeometry[] = [];

    const carcass = new RoundedBoxGeometry(w - 8, bodyH, h - 10, 2, 1.4);
    carcass.translate(x, toeH + bodyH / 2, z);
    panelGeos.push(carcass);

    const nFront = Math.max(4, Math.round((w - 16) / 68));
    const unitW = (w - 16) / nFront;
    for (let i = 0; i < nFront; i++) {
      const ux = o.x + 8 + (i + 0.5) * unitW;
      this.pushShakerDoorGeos(
        stileGeos,
        panelGeos,
        brassGeos,
        ux,
        toeH + bodyH / 2,
        z + (h - 10) / 2 + 0.8,
        unitW,
        bodyH - 2,
        true,
        i % 2 === 0 ? -1 : 1
      );
    }

    for (const side of [-1, 1]) {
      const endX = x + side * ((w - 8) / 2 + 0.5);
      const endFrame = new RoundedBoxGeometry(2.2, bodyH - 4, h - 22, 2, 0.7);
      endFrame.translate(endX, toeH + bodyH / 2, z);
      stileGeos.push(endFrame);
    }

    const towelBar = new THREE.CylinderGeometry(0.95, 0.95, h * 0.52, 10);
    towelBar.rotateX(Math.PI / 2);
    towelBar.translate(o.x + 1.5, top - slabT - 5.5, z);
    brassGeos.push(towelBar);

    this.flushShakerGeos(g, stileGeos, panelGeos, brassGeos, bodyMat, panelInsetMat);

    // Thick Oiled White-Oak Butcher-Block Overhang Slab (flush top at Y = 54.0!)
    const islandTop = this.buildButcherBlockPiece(o.x, o.x + w, o.y, o.y + h, top, slabT);
    g.add(islandTop);

    // Flush Inlaid Walnut Carving Board (with juice groove) & Soft Striped Linen Tea Towel
    this.photo?.place('IslandBoard', g, (m) => {
      m.position.set(o.x + 72, top, z - 10);
      this.occlusionFader.addBox(m, o, top + 3);
    });
    this.photo?.place('IslandTowel', g, (m) => {
      m.position.set(o.x + w - 50, top, z + 30);
      m.scale.set(1, 1, (h - 60) / 86);
      this.occlusionFader.addBox(m, o, top + 3);
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, o, top + 3);
  }

  private buildMarbleDiningTable(o: RectObstacle, x: number, z: number): void {
    const top = o.surfaceHeight!; // 58
    const marble = createCalacattaMarblePbr();
    this.track(marble.map);
    this.track(marble.normalMap);
    this.track(marble.roughnessMap);

    // Continuous bullnose/ogee lathe profile with planar stone UVs
    const profile = [
      [0, -11],
      [0.968, -11],
      [0.992, -9.2],
      [1.0, -6.2],
      [1.0, -2.8],
      [0.995, -1.0],
      [0.984, 0],
      [0, 0],
    ].map(([r, y]) => new THREE.Vector2((r * o.h) / 2, y));

    const slabGeo = this.track(new THREE.LatheGeometry(profile, 96));
    slabGeo.scale(o.w / o.h, 1, 1);
    const { position, uv } = slabGeo.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, position.getX(i) / o.w + 0.5, position.getZ(i) / o.h + 0.5);
    }

    const slabMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: marble.map,
        normalMap: marble.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: marble.roughnessMap,
        roughness: 0.92,
        clearcoat: 0.72,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.15,
      })
    );
    slabMat.userData.fadeOwned = true;

    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.set(x, top, z);
    slab.castShadow = true;
    slab.receiveShadow = true;
    this.root.add(slab);

    // Register polished marble tabletop plane for subtle near-field screen-space reflections on High!
    if (this.photo) {
      this.glassTop.setFromCenterAndSize(
        new THREE.Vector3(x, top, z),
        new THREE.Vector3(o.w - 6, 0.48, o.h - 6)
      );
    }

    // Oval brushed-brass & walnut sub-apron + twin fluted walnut tambour pedestals
    const baseGroup = new THREE.Group();
    const brassApron = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.5, 0.5, 2.8, 72)),
      this.brassMat
    );
    brassApron.scale.set(o.w - 14, 1, o.h - 10);
    brassApron.position.set(x, top - 12.2, z);
    brassApron.castShadow = true;

    const walnutApron = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.5, 0.48, 5.5, 72)),
      this.darkWalnutMat
    );
    walnutApron.scale.set(o.w - 26, 1, o.h - 18);
    walnutApron.position.set(x, top - 15.8, z);
    walnutApron.castShadow = true;
    baseGroup.add(brassApron, walnutApron);

    // Soft ambient shadow under the wide oval tabletop + crisp contact shadows under each pedestal
    this.addRoundAoPad(x, 0.05, z, o.w * 0.44, o.h * 0.46);
    for (const side of [-1, 1]) {
      const px = x + side * o.w * 0.235;
      this.addRoundAoPad(px, 0.08, z, 56, 56);
      this.photo?.place('DiningPedestal', baseGroup, (m) => {
        m.position.set(px, 0, z);
        this.occlusionFader.addBox(m, o, top + 1);
      });
    }

    this.root.add(baseGroup);
    this.occlusionFader.addBox([slab, baseGroup], o, top + 1);
  }

  private buildDiningBench(o: RectObstacle, x: number, z: number): void {
    this.addRectAoPad(x, 0.05, z, o.w, o.h, 20);
    for (const sx of [-106, 0, 106]) {
      for (const sz of [-25, 25]) {
        this.addRoundAoPad(x + sx, 0.1, z + sz, 11, 11);
      }
    }
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.photo?.place('DiningBench', g);
    this.root.add(g);
  }

  private buildBistroStool(_o: RectObstacle, x: number, z: number): void {
    this.addRoundAoPad(x, 0.05, z, 42, 42);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      this.addRoundAoPad(x + 23.5 * Math.cos(a), 0.1, z + 23.5 * Math.sin(a), 10, 10);
    }
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.photo?.place('BistroStool', g);
    this.root.add(g);
  }

  private buildSupplyCrate(o: RectObstacle, x: number, z: number): void {
    this.addRectAoPad(x, 0.06, z, o.w, o.h, 22);
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    if (x > this.arena.width / 2) {
      g.rotation.y = Math.PI;
    }
    this.photo?.place('SupplyCrate', g);
    this.root.add(g);
  }

  private buildRollingCart(o: RectObstacle, x: number, z: number): void {
    this.addRectAoPad(x, 0.06, z, o.w, o.h, 22);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addRoundAoPad(
          x + sx * (o.w / 2 - 9.5),
          0.1,
          z + sz * (o.h / 2 - 9.5),
          12,
          12
        );
      }
    }
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const asset = o.prop === 'produce' ? 'ProduceCart' : 'BakingCart';
    const maxY = o.prop === 'baking' ? 114 : 90;
    this.photo?.place(asset, g, (m) => {
      this.occlusionFader.addBox(m, o, maxY);
    });
    this.root.add(g);
  }

  public dispose(): void {
    const isClassic = !this.photo;
    this.photo?.dispose();
    this.keyLight.shadow.dispose();
    this.occlusionFader.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;

    if (isClassic) {
      const extraMats = new Set<THREE.Material>();
      this.root.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        if (node instanceof THREE.InstancedMesh) node.dispose();
        node.geometry.dispose();
        if (Array.isArray(node.material)) node.material.forEach((m) => extraMats.add(m));
        else if (node.material) extraMats.add(node.material);
      });
      for (const m of extraMats) m.dispose();
    }
  }
}
