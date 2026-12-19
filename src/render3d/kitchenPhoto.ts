import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { KITCHEN_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import { mulberry32 } from '../render/view';
import type { ArenaMap } from '../types';
import type { SceneState } from './prefs';

export type KitchenFurnishing =
  | 'Pantry'
  | 'Fridge'
  | 'SinkBasin'
  | 'SinkShelf'
  | 'RangeUnit'
  | 'RangeHood'
  | 'DryingRack'
  | 'KitchenSash'
  | 'KitchenCurtains'
  | 'HerbPot'
  | 'FiddlePlant'
  | 'DiningPedestal'
  | 'DiningBench'
  | 'BistroStool'
  | 'SupplyCrate'
  | 'ProduceCart'
  | 'BakingCart'
  | 'IslandBoard'
  | 'IslandTowel'
  | 'LoungeSofa';

const texPath = import.meta.env.BASE_URL + 'textures/living-room/';
type Surface = 'oak' | 'plaster' | 'linen' | 'wool' | 'walnut';

export interface PbrSurfaceMaps {
  map: THREE.Texture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

function buildNormalAndRoughnessMaps(
  w: number,
  h: number,
  heightField: Float32Array,
  roughField: Float32Array,
  strength: number,
  wrap: boolean
): { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } {
  const nData = new Uint8Array(w * h * 4);
  const rData = new Uint8Array(w * h * 4);

  const idx = (x: number, y: number): number => {
    const xi = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const yi = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return yi * w + xi;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const hL = heightField[idx(x - 1, y)];
      const hR = heightField[idx(x + 1, y)];
      const hD = heightField[idx(x, y - 1)];
      const hU = heightField[idx(x, y + 1)];

      const dx = (hL - hR) * strength;
      // Canvas Y increases downward; OpenGL normal +Y points upward in UV space
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const o = i * 4;
      nData[o] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      nData[o + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      nData[o + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nData[o + 3] = 255;

      const rv = Math.max(0, Math.min(255, Math.round(roughField[i] * 255)));
      rData[o] = rv;
      rData[o + 1] = rv;
      rData[o + 2] = rv;
      rData[o + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(nData, w, h, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.flipY = true;
  normalMap.wrapS = normalMap.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.anisotropy = 4;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(rData, w, h, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.flipY = true;
  roughnessMap.wrapS = roughnessMap.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Photorealistic honed ceramic/limestone checkerboard kitchen floor with chamfered tile bevels,
 * recessed mortar grout lines, kiln glaze variation, and an inlaid walnut & brass threshold border.
 */
export function createKitchenTileFloorPbr(arena: ArenaMap): PbrSurfaceMaps {
  const { width: w, height: h } = arena;
  const cw = Math.round(w * 1.25);
  const ch = Math.round(h * 1.25);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext('2d')!;
  const sx = cw / w;
  const sy = ch / h;
  g.scale(sx, sy);

  const side = WALL_THICKNESS;
  const wallEnd = h * KITCHEN_WALL_FRACTION;
  const cols = arena.size === 'small' ? 16 : 24;
  const tileSize = w / cols;
  const rng = mulberry32(2731);

  // Clip strictly to the rectangular tiled kitchen inset so surrounding oak planks show outside
  g.clearRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(side, 0, w - side * 2, h - side);
  g.clip();

  // Warm sand-cement mortar bed
  g.fillStyle = '#978a77';
  g.fillRect(0, 0, w, h);

  const rows = Math.ceil(h / tileSize);
  const tileTiltX = new Float32Array(cols * rows);
  const tileTiltY = new Float32Array(cols * rows);
  const tileRoughJitter = new Float32Array(cols * rows);

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const idx = j * cols + i;
      tileTiltX[idx] = (rng() - 0.5) * 0.055;
      tileTiltY[idx] = (rng() - 0.5) * 0.055;
      tileRoughJitter[idx] = (rng() - 0.5) * 0.05;

      const x = i * tileSize;
      const y = j * tileSize;
      const isIvory = (i + j) % 2 === 1;
      const jitter = (rng() - 0.5) * 8;

      const baseR = (isIvory ? 238 : 158) + jitter;
      const baseG = (isIvory ? 226 : 187) + jitter;
      const baseB = (isIvory ? 202 : 175) + jitter * 0.85;

      const grad = g.createLinearGradient(x, y, x + tileSize, y + tileSize);
      grad.addColorStop(0, `rgb(${Math.round(baseR + 6)},${Math.round(baseG + 6)},${Math.round(baseB + 5)})`);
      grad.addColorStop(0.55, `rgb(${Math.round(baseR)},${Math.round(baseG)},${Math.round(baseB)})`);
      grad.addColorStop(1, `rgb(${Math.round(baseR - 7)},${Math.round(baseG - 7)},${Math.round(baseB - 6)})`);

      const inset = 1.15;
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(x + inset, y + inset, tileSize - inset * 2, tileSize - inset * 2, 2.4);
      g.fill();

      // Subtle ceramic kiln-edge glaze pooling & fine natural travertine mineral striations (no circular spots)
      g.strokeStyle = isIvory ? 'rgba(182, 162, 132, 0.20)' : 'rgba(104, 138, 126, 0.20)';
      g.lineWidth = 1.2;
      g.stroke();

      for (let sp = 0; sp < 8; sp++) {
        const mx = x + 4 + rng() * (tileSize - 18);
        const my = y + 4 + rng() * (tileSize - 8);
        const mw = 8 + rng() * 18;
        g.fillStyle = sp % 2 === 0 ? 'rgba(255,252,244,0.065)' : 'rgba(92,74,54,0.042)';
        g.fillRect(mx, my, Math.min(mw, x + tileSize - 3 - mx), 1.2 + rng() * 1.3);
      }
    }
  }

  // Gentle warm sunlight bounce near the north garden window & soft architectural perimeter falloff
  const roomLight = g.createRadialGradient(w * 0.5, h * 0.28, h * 0.08, w * 0.5, h * 0.52, w * 0.65);
  roomLight.addColorStop(0, 'rgba(255, 244, 214, 0.14)');
  roomLight.addColorStop(0.55, 'rgba(165, 132, 96, 0.03)');
  roomLight.addColorStop(1, 'rgba(58, 38, 26, 0.22)');
  g.fillStyle = roomLight;
  g.fillRect(0, 0, w, h);
  g.restore();

  // Mitered American Walnut & Brushed-Brass threshold transition strip framing the open boundaries
  const boundary = new Path2D();
  boundary.moveTo(side, wallEnd);
  boundary.lineTo(side, h - side);
  boundary.lineTo(w - side, h - side);
  boundary.lineTo(w - side, wallEnd);

  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.strokeStyle = '#5f3924';
  g.lineWidth = 9.5;
  g.stroke(boundary);

  g.setLineDash([22, 12]);
  g.lineWidth = 3.6;
  g.strokeStyle = '#e8bd6a';
  g.stroke(boundary);
  g.setLineDash([]);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // Build matched OpenGL normal & roughness maps at 768x576 resolution
  const nw = 768;
  const nh = Math.round((768 * h) / w);
  const hf = new Float32Array(nw * nh);
  const rf = new Float32Array(nw * nh);

  for (let py = 0; py < nh; py++) {
    const wy = ((py + 0.5) / nh) * h;
    const tj = Math.min(rows - 1, Math.max(0, Math.floor(wy / tileSize)));
    const ly = wy - tj * tileSize;
    const edgeY = Math.min(ly, tileSize - ly);

    for (let px = 0; px < nw; px++) {
      const wx = ((px + 0.5) / nw) * w;
      const ti = Math.min(cols - 1, Math.max(0, Math.floor(wx / tileSize)));
      const lx = wx - ti * tileSize;
      const edgeX = Math.min(lx, tileSize - lx);
      const i = py * nw + px;

      // Check if on walnut/brass perimeter threshold strip
      const onLeftBorder = Math.abs(wx - side) < 4.8 && wy >= wallEnd && wy <= h - side + 4.8;
      const onRightBorder = Math.abs(wx - (w - side)) < 4.8 && wy >= wallEnd && wy <= h - side + 4.8;
      const onSouthBorder = Math.abs(wy - (h - side)) < 4.8 && wx >= side - 4.8 && wx <= w - side + 4.8;

      if (onLeftBorder || onRightBorder || onSouthBorder) {
        const dEdge = onSouthBorder
          ? Math.abs(wy - (h - side))
          : Math.min(Math.abs(wx - side), Math.abs(wx - (w - side)));
        hf[i] = 0.85 + 0.15 * Math.cos((dEdge / 4.8) * Math.PI * 0.5);
        rf[i] = dEdge < 1.9 ? 0.24 : 0.46;
        continue;
      }

      const dJoint = Math.min(edgeX, edgeY);
      const groutHalf = 1.05;
      const bevelW = 1.45;
      const tIdx = tj * cols + ti;

      if (dJoint < groutHalf) {
        // Recessed mortar joint
        hf[i] = 0.12 + 0.12 * (dJoint / groutHalf);
        rf[i] = 0.91;
      } else {
        const b = Math.min(1.0, (dJoint - groutHalf) / bevelW);
        const bevel = Math.sqrt(b) * (1.0 - 0.1 * (1.0 - b));
        const uTile = lx / tileSize - 0.5;
        const vTile = ly / tileSize - 0.5;
        const ripple =
          0.015 * Math.sin(uTile * 9.0 + ti) * Math.cos(vTile * 9.0 + tj) +
          uTile * tileTiltX[tIdx] +
          vTile * tileTiltY[tIdx];
        hf[i] = 0.36 + 0.58 * bevel + ripple;
        const isIvory = (ti + tj) % 2 === 1;
        rf[i] = (isIvory ? 0.35 : 0.31) + tileRoughJitter[tIdx] + (1.0 - b) * 0.1;
      }
    }
  }

  const { normalMap, roughnessMap } = buildNormalAndRoughnessMaps(nw, nh, hf, rf, 0.95, false);
  return { map, normalMap, roughnessMap };
}

/**
 * Handcrafted glazed celadon-sage zellige subway tile backsplash PBR set
 * (staggered running-bond courses with organic hand-pressed undulation & glossy clearcoat glaze).
 */
export function createZelligeBacksplashPbr(repeatX: number, repeatY: number): PbrSurfaceMaps {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rng = mulberry32(8419);

  // Warm ivory mortar background
  g.fillStyle = '#e7dfd0';
  g.fillRect(0, 0, S, S);

  const rows = 4;
  const cols = 2;
  const tileH = S / rows; // 64 px
  const tileW = S / cols; // 128 px
  const hf = new Float32Array(S * S);
  const rf = new Float32Array(S * S);
  hf.fill(0.08);
  rf.fill(0.9);

  const palette = [
    [168, 203, 188],
    [154, 193, 178],
    [179, 211, 196],
    [144, 184, 170],
    [163, 198, 182],
  ];

  for (let r = 0; r < rows; r++) {
    const shift = (r % 2) * (tileW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x0 = col * tileW + shift;
      const y0 = r * tileH;
      const [cr, cg, cb] = palette[Math.floor(rng() * palette.length)];
      const j = (rng() - 0.5) * 8;
      const tiltU = (rng() - 0.5) * 0.22;
      const tiltV = (rng() - 0.5) * 0.22;
      const phase = rng() * Math.PI * 2;

      const grad = g.createLinearGradient(x0, y0, x0 + tileW, y0 + tileH);
      grad.addColorStop(0, `rgb(${Math.round(cr + j + 9)},${Math.round(cg + j + 8)},${Math.round(cb + j + 7)})`);
      grad.addColorStop(0.6, `rgb(${Math.round(cr + j)},${Math.round(cg + j)},${Math.round(cb + j)})`);
      grad.addColorStop(1, `rgb(${Math.round(cr + j - 10)},${Math.round(cg + j - 9)},${Math.round(cb + j - 7)})`);

      const pad = 2.4;
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(x0 + pad, y0 + pad, tileW - pad * 2, tileH - pad * 2, 3.2);
      g.fill();

      g.strokeStyle = 'rgba(255, 255, 248, 0.34)';
      g.lineWidth = 1.2;
      g.strokeRect(x0 + pad + 1.2, y0 + pad + 1.2, tileW - pad * 2 - 2.4, tileH - pad * 2 - 2.4);

      // Populate height & roughness for this brick (wrapping X cleanly)
      for (let py = Math.max(0, Math.floor(y0)); py < Math.min(S, Math.ceil(y0 + tileH)); py++) {
        const ly = py - y0;
        const ey = Math.min(ly, tileH - ly);
        for (let lx = 0; lx < tileW; lx++) {
          const px = ((Math.floor(x0 + lx) % S) + S) % S;
          const ex = Math.min(lx, tileW - lx);
          const d = Math.min(ex, ey);
          const idx = py * S + px;
          if (d < pad) {
            hf[idx] = 0.08 + 0.1 * (d / pad);
            rf[idx] = 0.9;
          } else {
            const b = Math.min(1.0, (d - pad) / 5.2);
            const u = lx / tileW - 0.5;
            const v = ly / tileH - 0.5;
            const zelligeWave =
              0.08 * Math.sin(u * 10.0 + phase) * Math.cos(v * 8.0 - phase) +
              u * tiltU +
              v * tiltV;
            hf[idx] = 0.24 + 0.68 * Math.sqrt(b) + zelligeWave;
            rf[idx] = 0.17 + (1.0 - b) * 0.1 + 0.03 * Math.sin(u * 14.0 + phase);
          }
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 4;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessMaps(S, S, hf, rf, 2.4, true);
  normalMap.repeat.set(repeatX, repeatY);
  roughnessMap.repeat.set(repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

/**
 * Oiled solid white-oak stave butcher-block countertop PBR set.
 */
export function createButcherBlockPbr(repeatX = 1, repeatY = 1): PbrSurfaceMaps {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rng = mulberry32(5193);

  const hf = new Float32Array(W * H);
  const rf = new Float32Array(W * H);
  const rows = 8;
  const staveH = H / rows;

  const tones = [
    [224, 168, 108],
    [212, 154, 96],
    [232, 178, 118],
    [204, 146, 88],
    [219, 162, 103],
  ];

  for (let r = 0; r < rows; r++) {
    const y0 = r * staveH;
    const split = Math.round(W * (0.24 + ((r * 37) % 52) * 0.01));
    const segments: [number, number][] = [
      [0, split],
      [split, W],
    ];
    for (const [x0, x1] of segments) {
      const [tr, tg, tb] = tones[Math.floor(rng() * tones.length)];
      const roughBase = 0.36 + rng() * 0.09;
      g.fillStyle = `rgb(${tr},${tg},${tb})`;
      g.fillRect(x0, y0, x1 - x0, staveH);

      // Fine quarter-sawn oak grain fibers
      for (let f = 0; f < 26; f++) {
        const fy = y0 + rng() * staveH;
        const fw = 24 + rng() * (x1 - x0);
        const fx = x0 + rng() * Math.max(1, x1 - x0 - fw * 0.3);
        g.fillStyle = f % 2 === 0 ? 'rgba(122, 68, 28, 0.11)' : 'rgba(255, 232, 186, 0.10)';
        g.fillRect(fx, fy, Math.min(fw, x1 - fx), 1 + rng() * 1.4);
      }

      // Stave seam shadow lines
      g.fillStyle = 'rgba(110, 62, 26, 0.28)';
      g.fillRect(x0, y0, x1 - x0, 1);
      g.fillRect(x0, y0, 1.2, staveH);

      for (let py = Math.floor(y0); py < Math.floor(y0 + staveH); py++) {
        const dy = Math.min(py - y0, y0 + staveH - py);
        for (let px = x0; px < x1; px++) {
          const dx = Math.min(px - x0, x1 - px);
          const seam = Math.min(1.0, Math.min(dx, dy) / 2.2);
          const grain = 0.06 * Math.sin(py * 1.9 + Math.sin(px * 0.06) * 2.5);
          const i = py * W + px;
          hf[i] = 0.35 + 0.55 * seam + grain;
          rf[i] = roughBase + (1.0 - seam) * 0.18 - grain * 0.15;
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 8;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessMaps(W, H, hf, rf, 1.35, true);
  normalMap.repeat.set(repeatX, repeatY);
  roughnessMap.repeat.set(repeatX, repeatY);
  return { map, normalMap, roughnessMap };
}

/**
 * Domain-warped Calacatta Gold & Carrara polished marble slab PBR set for the oval dining table.
 */
export function createCalacattaMarblePbr(): PbrSurfaceMaps {
  const W = 1024;
  const H = 448;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const pixels = g.createImageData(W, H);
  const random = mulberry32(157);
  const field = Float32Array.from({ length: 256 * 256 }, () => random() - 0.5);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sample = (x: number, y: number) => field[(x & 255) + (y & 255) * 256];
  function noise(x: number, y: number) {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = smooth(x - i);
    const v = smooth(y - j);
    const a = sample(i, j) * (1 - u) + sample(i + 1, j) * u;
    const b = sample(i, j + 1) * (1 - u) + sample(i + 1, j + 1) * u;
    return a * (1 - v) + b * v;
  }

  // Build normal/roughness at 512x224 for crisp yet lightweight GPU footprint
  const nw = 512;
  const nh = 224;
  const hf = new Float32Array(nw * nh);
  const rf = new Float32Array(nw * nh);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let warp = 0;
      for (let scale = 128; scale >= 2; scale /= 2) {
        warp += noise(x / scale, y / scale) * scale;
      }
      const grain = x * 0.64 + y + warp * 1.32;
      const vein = Math.abs(Math.sin(grain * 0.014));
      const fleck = Math.abs(Math.sin(grain * 0.014 + noise(x / 86, y / 86) * 0.8));
      const grey = 34 * Math.exp(-vein * 5.2) + 82 * Math.exp(-vein * 42);
      const gold = 88 * Math.exp(-fleck * 56);
      const base = 243 + random() * 4.5 + warp * 0.12;
      const idx = (y * W + x) * 4;
      pixels.data[idx] = Math.min(255, Math.max(0, base - grey * 0.95 - gold * 0.36));
      pixels.data[idx + 1] = Math.min(255, Math.max(0, base - 2 - grey * 0.87 - gold * 0.74));
      pixels.data[idx + 2] = Math.min(255, Math.max(0, base - 6 - grey * 0.76 - gold * 0.98));
      pixels.data[idx + 3] = 255;

      if ((x & 1) === 0 && (y & 1) === 0) {
        const ni = (y >> 1) * nw + (x >> 1);
        const veinDepth = Math.min(1.0, (grey + gold * 0.8) / 115.0);
        hf[ni] = 0.85 - 0.24 * veinDepth;
        rf[ni] = 0.16 + 0.16 * veinDepth;
      }
    }
  }
  g.putImageData(pixels, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const { normalMap, roughnessMap } = buildNormalAndRoughnessMaps(nw, nh, hf, rf, 0.9, false);
  return { map, normalMap, roughnessMap };
}

/**
 * Loads and manages the Kitchen's shared PBR textures, 1K indoor HDR environment,
 * and Blender-sculpted `models/kitchen/interior.glb` hero assemblies.
 */
export class KitchenPhoto {
  private readonly textures: THREE.Texture[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(texPath);
  private disposed = false;
  private pending = 0;
  private failed = false;

  get loadState(): SceneState {
    return this.failed ? 'failed' : this.pending ? 'loading' : 'ready';
  }

  private track(task: Promise<void>) {
    this.pending++;
    task
      .catch((error) => {
        if (this.disposed) return;
        this.failed = true;
        console.error('Could not prepare the kitchen', error);
      })
      .finally(() => this.pending--);
  }

  readonly linen = this.surface('linen', 4, 3, 0.72);
  readonly walnut = this.surface('walnut', 1, 1, 0.42);
  environment?: THREE.Texture;
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material>();
  private readonly interior: Promise<THREE.Group | null>;

  constructor() {
    this.interior = new GLTFLoader()
      .loadAsync(import.meta.env.BASE_URL + 'models/kitchen/interior.glb')
      .then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          this.resources.add(node.geometry);
          const material: THREE.MeshStandardMaterial = node.material;
          this.resources.add(material);
          material.color.set(0xffffff); // Vertex dye in COLOR_0 carries local albedo & crevice AO.
          switch (material.name) {
            case 'Voile':
              Object.assign(material, this.linen);
              material.transparent = true;
              material.depthWrite = false;
              material.opacity = 0.3;
              material.side = THREE.DoubleSide;
              material.forceSinglePass = true;
              node.receiveShadow = true;
              node.castShadow = false;
              return;
            case 'Linen':
              Object.assign(material, this.linen);
              material.roughness = 0.96;
              break;
            case 'Walnut':
              Object.assign(material, this.walnut);
              material.color.setScalar(1.48);
              material.roughness = 0.78;
              break;
            case 'Oak':
              material.normalMap = this.walnut.normalMap;
              material.normalScale = new THREE.Vector2(0.34, 0.34);
              material.roughnessMap = this.walnut.roughnessMap;
              material.roughness = 0.62;
              break;
            case 'Enamel':
              material.roughness = 0.34;
              material.metalness = 0.04;
              material.envMapIntensity = 0.95;
              break;
            case 'Glaze':
              material.roughness = 0.18;
              material.metalness = 0.02;
              material.envMapIntensity = 1.18;
              break;
            case 'Brass':
              material.metalness = 0.82;
              material.roughness = 0.27;
              material.envMapIntensity = 1.15;
              break;
            case 'Steel':
              material.metalness = 0.8;
              material.roughness = 0.34;
              material.envMapIntensity = 0.95;
              break;
            case 'Copper':
              material.metalness = 0.88;
              material.roughness = 0.21;
              material.envMapIntensity = 1.25;
              break;
            case 'CastIron':
              material.metalness = 0.42;
              material.roughness = 0.62;
              material.envMapIntensity = 0.8;
              break;
            case 'Shade':
              material.emissive.set('#ffb861');
              material.emissiveIntensity = 0.78;
              material.roughness = 0.78;
              break;
            case 'Foliage':
              material.roughness = 0.52;
              material.envMapIntensity = 0.65;
              break;
            default:
              material.roughness = 0.85;
              break;
          }
          node.castShadow = node.receiveShadow = true;
        });
        if (!this.disposed) return scene;
        this.disposeInterior();
        return null;
      })
      .catch((err) => {
        if (!this.disposed) {
          this.failed = true;
          console.error('Could not load the kitchen models', err);
        }
        return null;
      });

    this.track(
      new HDRLoader().loadAsync(texPath + 'reading_room_1k.hdr').then((texture) => {
        if (this.disposed) return texture.dispose();
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.environment = texture;
        this.textures.push(texture);
      })
    );
  }

  /** Clones a sculpted GLB model into `parent` and runs `prepare` before the first frame draws. */
  place(
    name: KitchenFurnishing,
    parent: THREE.Object3D,
    prepare?: (model: THREE.Object3D) => void
  ) {
    this.track(
      this.interior.then((scene) => {
        if (!scene || this.disposed) return;
        const src = scene.getObjectByName(name);
        if (!src) throw new Error('Missing kitchen model: ' + name);
        const model = src.clone();
        prepare?.(model);
        parent.add(model);
        model.updateMatrixWorld(true);
        model.traverse((obj) => {
          obj.matrixAutoUpdate = false;
          obj.matrixWorldAutoUpdate = false;
        });
      })
    );
  }

  private disposeInterior() {
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
  }

  private texture(file: string, x: number, y: number) {
    const tex = new THREE.Texture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(x, y);
    tex.anisotropy = 4;
    this.textures.push(tex);
    this.track(
      this.loader.loadAsync(file).then((image) => {
        if (this.disposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      })
    );
    return tex;
  }

  picture(name: 'garden-west' | 'garden-east') {
    const map = this.texture(name + '.webp', 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  surface(name: Surface, x: number, y: number, strength: number) {
    const map =
      name === 'wool'
        ? this.texture('wool-color.webp', 1, 1)
        : this.texture(name + '-color.webp', x, y);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      normalMap: this.texture(name + '-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.texture(name + '-roughness.webp', x, y),
    };
  }

  woolWeave(x: number, y: number, strength: number) {
    return {
      normalMap: this.texture('wool-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.texture('wool-roughness.webp', x, y),
    };
  }

  dispose() {
    this.disposed = true;
    this.disposeInterior();
    for (const texture of this.textures) texture.dispose();
  }
}

/**
 * Projects the Kitchen's 3-column x 2-row garden casement window panes onto the floor,
 * feeder, countertops, and moving cats using the exact modeled window dimensions.
 */
export function kitchenWindowSun(x: number, y: number, z: number, w: number, h: number) {
  const light = new THREE.SpotLight(0xffba64, 7.6, 3200, 0.115, 0.14, 0);
  light.target.position.set(x, y, z);
  light.position.set(x - 580, y + 540, z - 1140);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  light.shadow.updateMatrices(light);

  const mask = document.createElement('canvas');
  mask.width = mask.height = 512;
  const ctx = mask.getContext('2d')!;
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'white';
  ctx.filter = 'blur(4.5px)';

  const cols = 3;
  const rows = 2;
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      ctx.beginPath();
      const x0 = x - w / 2 + (col * w) / cols + 2.6;
      const x1 = x - w / 2 + ((col + 1) * w) / cols - 2.6;
      const y0 = y - h / 2 + (row * h) / rows + 2.2;
      const y1 = y - h / 2 + ((row + 1) * h) / rows - 2.2;
      for (const [px, py] of [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ]) {
        const p = new THREE.Vector3(px, py, z).project(light.shadow.camera);
        ctx.lineTo((1 + p.x) * 256, (1 - p.y) * 256);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  light.map = new THREE.CanvasTexture(mask);
  return light;
}
