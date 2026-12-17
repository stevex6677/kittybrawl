import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../render/view';
import type { ArenaMap } from '../types';

/**
 * Shared high-detail builders for the two water arenas (Water Park & Whirlpool Park).
 *
 * Everything static is accumulated into a {@link DetailKit}: parts are transformed, vertex-coloured
 * and finally merged into ONE mesh per material. A whole pier, cliff or promenade therefore costs a
 * handful of draw calls even though it is built from hundreds of individual planks, bolts and stones.
 */

export type Rand = () => number;
export type ColorFn = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => void;
export type ColorSpec = THREE.ColorRepresentation | ColorFn;

export type DetailMatName =
  | 'paint'
  | 'gloss'
  | 'fabric'
  | 'foliage'
  | 'wood'
  | 'metal'
  | 'rock'
  | 'rope'
  | 'rubber'
  | 'glass'
  | 'glow'
  | 'sand';

const KEEP_ATTRS = new Set(['position', 'normal', 'uv', 'color']);
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

/** Builds a TRS matrix. Rotation is Euler XYZ (or YXZ when `order` given). */
export function trs(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx,
  order: THREE.EulerOrder = 'XYZ'
): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, _s);
}

/** Matrix that stretches a unit-height Y-aligned primitive from `a` to `b`. */
export function spanMatrix(a: THREE.Vector3, b: THREE.Vector3, sx = 1, sz = sx): THREE.Matrix4 {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(1e-4, dir.length());
  dir.divideScalar(len);
  _q.setFromUnitVectors(UP, dir);
  _s.set(sx, len, sz);
  return new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), _q, _s);
}

export class DetailKit {
  private readonly parts = new Map<string, THREE.BufferGeometry[]>();

  /**
   * Adds (and CONSUMES — the input is disposed) a geometry part to the material batch `mat`.
   * `color` may be a flat colour or a per-vertex function evaluated in kit space after `matrix`.
   */
  public add(mat: DetailMatName, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4 | null, color?: ColorSpec): void {
    const g = geo.clone();
    geo.dispose();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
    }
    const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
    const existing = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (color !== undefined || !existing || existing.itemSize !== 3) {
      const arr = new Float32Array(pos.count * 3);
      if (typeof color === 'function') {
        for (let i = 0; i < pos.count; i++) {
          _p.fromBufferAttribute(pos, i);
          _n.fromBufferAttribute(nrm, i);
          _c.setRGB(1, 1, 1);
          color(_p, _n, _c);
          arr[i * 3] = _c.r;
          arr[i * 3 + 1] = _c.g;
          arr[i * 3 + 2] = _c.b;
        }
      } else {
        _c.set(color ?? 0xffffff);
        for (let i = 0; i < pos.count; i++) {
          arr[i * 3] = _c.r;
          arr[i * 3 + 1] = _c.g;
          arr[i * 3 + 2] = _c.b;
        }
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
    }
    for (const k of Object.keys(g.attributes)) {
      if (!KEEP_ATTRS.has(k)) g.deleteAttribute(k);
    }
    g.morphAttributes = {};
    g.clearGroups();
    const key = `${mat}|${g.index ? 'i' : 'n'}`;
    let list = this.parts.get(key);
    if (!list) {
      list = [];
      this.parts.set(key, list);
    }
    list.push(g);
  }

  public get isEmpty(): boolean {
    return this.parts.size === 0;
  }

  /** Merges every batch into one mesh per material and adds them to `parent`. */
  public flush(
    parent: THREE.Object3D,
    mats: Record<DetailMatName, THREE.Material>,
    track: (g: THREE.BufferGeometry) => void,
    opts: { castShadow?: boolean; receiveShadow?: boolean; noShadow?: DetailMatName[] } = {}
  ): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [key, list] of this.parts) {
      if (list.length === 0) continue;
      const matName = key.split('|')[0] as DetailMatName;
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      track(merged);
      const mesh = new THREE.Mesh(merged, mats[matName]);
      const shadowless = opts.noShadow?.includes(matName) || matName === 'glow' || matName === 'glass';
      mesh.castShadow = (opts.castShadow ?? true) && !shadowless;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      parent.add(mesh);
      out.push(mesh);
    }
    this.parts.clear();
    return out;
  }
}

// -----------------------------------------------------------------------------
// Noise
// -----------------------------------------------------------------------------

function hash3(x: number, y: number, z: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function vnoise3(x: number, y: number, z: number, s = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const zf = smooth(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const x00 = l(hash3(xi, yi, zi, s), hash3(xi + 1, yi, zi, s), xf);
  const x10 = l(hash3(xi, yi + 1, zi, s), hash3(xi + 1, yi + 1, zi, s), xf);
  const x01 = l(hash3(xi, yi, zi + 1, s), hash3(xi + 1, yi, zi + 1, s), xf);
  const x11 = l(hash3(xi, yi + 1, zi + 1, s), hash3(xi + 1, yi + 1, zi + 1, s), xf);
  return l(l(x00, x10, yf), l(x01, x11, yf), zf);
}

export function fbm3(x: number, y: number, z: number, s = 0, oct = 4): number {
  let v = 0;
  let a = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    v += a * vnoise3(x, y, z, s + i * 17);
    norm += a;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 5.3;
    z = z * 2.03 + 3.1;
    a *= 0.5;
  }
  return v / norm;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// -----------------------------------------------------------------------------
// Textures & Materials
// -----------------------------------------------------------------------------

/** Neutral light wood-grain texture (multiplied by per-plank vertex colours). */
export function makeWoodGrainTexture(seed = 77): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);
  g.fillStyle = '#efe6d8';
  g.fillRect(0, 0, W, H);
  // Long flowing grain lines
  for (let i = 0; i < 70; i++) {
    const y0 = rand() * H;
    const amp = 1 + rand() * 4;
    const freq = 0.004 + rand() * 0.01;
    const ph = rand() * 6.28;
    g.strokeStyle = rand() > 0.35 ? `rgba(120,86,52,${0.06 + rand() * 0.12})` : `rgba(255,250,240,${0.08 + rand() * 0.1})`;
    g.lineWidth = 0.6 + rand() * 1.8;
    g.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Knots with swirled grain rings
  for (let k = 0; k < 4; k++) {
    const kx = 40 + rand() * (W - 80);
    const ky = 16 + rand() * (H - 32);
    for (let r = 9; r > 0; r -= 1.6) {
      g.strokeStyle = `rgba(96,62,34,${0.06 + (9 - r) * 0.025})`;
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(kx, ky, r * 2.6, r * 0.8, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(80,50,26,0.45)';
    g.beginPath();
    g.ellipse(kx, ky, 3.2, 1.6, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Fine pores / weathering speckle
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(90,60,36,0.1)' : 'rgba(255,255,255,0.08)';
    g.fillRect(rand() * W, rand() * H, 1 + rand() * 3, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Neutral grey stone micro-detail texture (pits, grains, hairline cracks). Used as map + bump. */
export function makeStoneDetailTexture(seed = 311): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  // Periodic (tileable) value noise: lattice coordinates wrap at `period`
  const pnoise = (x: number, y: number, period: number, sd: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const w = (v: number) => ((v % period) + period) % period;
    const h = (ix: number, iy: number) => hash3(w(ix), w(iy), 0, sd);
    const a0 = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * xf;
    const a1 = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * xf;
    return a0 + (a1 - a0) * yf;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0;
      let amp = 0.5;
      let norm = 0;
      for (let o = 0; o < 6; o++) {
        const period = 4 << o;
        v += amp * pnoise((x / S) * period, (y / S) * period, period, seed + o * 31);
        norm += amp;
        amp *= 0.55;
      }
      v /= norm;
      // Pitted grains: sharpen the finest octave
      const grain = pnoise((x / S) * 96, (y / S) * 96, 96, seed + 999);
      const val = 0.76 + (v - 0.5) * 0.5 + (grain > 0.72 ? -0.1 : grain < 0.18 ? 0.06 : 0);
      const i = (y * S + x) * 4;
      const b = Math.max(0, Math.min(255, Math.round(val * 255)));
      img.data[i] = b;
      img.data[i + 1] = b;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const rand = mulberry32(seed);
  g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    let x = rand() * S;
    let y = rand() * S;
    g.strokeStyle = `rgba(40,40,40,${0.14 + rand() * 0.16})`;
    g.lineWidth = 0.6 + rand() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.5) * 30;
      y += (rand() - 0.5) * 30;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < 400; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(30,30,30,0.22)' : 'rgba(255,255,255,0.2)';
    const r = 0.4 + rand() * 1.2;
    g.beginPath();
    g.arc(rand() * S, rand() * S, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Subtle woven-fabric texture for parasols, cushions and towels. */
function makeFabricTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += 2) {
    g.fillStyle = 'rgba(0,0,0,0.05)';
    g.fillRect(i, 0, 1, S);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(0, i, S, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export interface DetailMaterialSet {
  mats: Record<DetailMatName, THREE.Material>;
  disposables: Array<{ dispose(): void }>;
}

export function createDetailMaterials(opts: { woodSeed?: number } = {}): DetailMaterialSet {
  const wood = makeWoodGrainTexture(opts.woodSeed ?? 77);
  const stone = makeStoneDetailTexture();
  const fabric = makeFabricTexture();
  fabric.repeat.set(6, 6);
  const glow = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0xffc061,
    emissiveIntensity: 1.25,
    roughness: 0.3,
    vertexColors: true,
  });
  glow.userData.fadeOwned = true;
  const mats: Record<DetailMatName, THREE.Material> = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.03 }),
    gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.04 }),
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, map: fabric, side: THREE.DoubleSide }),
    foliage: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, map: wood, bumpMap: wood, bumpScale: 0.6 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.78 }),
    rock: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02, map: stone, bumpMap: stone, bumpScale: 1.2 }),
    rope: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.6, color: 0x9fd4e8 }),
    glow,
    sand: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: stone }),
  };
  return { mats, disposables: [wood, stone, fabric, ...Object.values(mats)] };
}

// -----------------------------------------------------------------------------
// Rocks
// -----------------------------------------------------------------------------

export interface RockShape {
  detail?: number;
  /** Large-scale lumpiness (0..0.6) */
  jag?: number;
  /** Sedimentary terracing strength (0..1) */
  strata?: number;
  strataFreq?: number;
  /** Local Y below which the rock is flattened (sits on seabed) */
  flatBase?: number;
  /** Pull the top flatter (0..1) – mesas and breakwater armour stones */
  flatTop?: number;
  /** Number of hard cleavage planes (more = more angular quarried stone). Default 4. */
  facets?: number;
  /** How deep the cleavage planes cut (0.6 = very blocky, 0.9 = subtle). Default 0.82. */
  facetDepth?: number;
}

/** Noise-displaced, terraced boulder geometry in unit space (indexed, smooth normals, box-projected UVs). */
export function makeRockGeometry(seed: number, shape: RockShape = {}): THREE.BufferGeometry {
  const detail = shape.detail ?? 6;
  const jag = shape.jag ?? 0.32;
  const strata = shape.strata ?? 0;
  const strataFreq = shape.strataFreq ?? 4;
  const flatBase = shape.flatBase ?? -0.55;
  const flatTop = shape.flatTop ?? 0;
  const facets = shape.facets ?? 4;
  const facetDepth = shape.facetDepth ?? 0.82;
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const s = seed % 100000;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i).normalize();
    const big = fbm3(_p.x * 1.1 + s * 0.01, _p.y * 1.1, _p.z * 1.1, s, 3) - 0.5;
    const mid = fbm3(_p.x * 3.2, _p.y * 3.2, _p.z * 3.2, s + 3, 3) - 0.5;
    // Ridged fine chips give crisp fractured edges
    const fine = 0.5 - Math.abs(vnoise3(_p.x * 7.5, _p.y * 7.5, _p.z * 7.5, s + 7) - 0.5);
    let r = 1 + big * jag * 2 + mid * 0.16 + (fine - 0.25) * 0.08;
    // Facet planes: a few hard cleavage cuts make it read as fractured stone rather than a blob
    for (let k = 0; k < facets; k++) {
      const a = hash3(k, 1, 0, s) * 6.283;
      const b = (hash3(k, 2, 0, s) - 0.5) * 2.2;
      const nx = Math.cos(a) * Math.cos(b);
      const ny = Math.sin(b);
      const nz = Math.sin(a) * Math.cos(b);
      const d = facetDepth - 0.1 + hash3(k, 3, 0, s) * 0.2;
      const proj = (_p.x * nx + _p.y * ny + _p.z * nz) * r;
      if (proj > d) r *= d / proj + (1 - d / proj) * 0.12;
    }
    let x = _p.x * r;
    let y = _p.y * r;
    let z = _p.z * r;
    // Terraces only on the flanks: flat tops/bottoms would otherwise show contour-like rings
    const side = sstep(0.92, 0.55, Math.abs(_p.y));
    if (strata > 0 && side > 0) {
      const f = y * strataFreq + big * 0.6;
      const fl = Math.floor(f);
      const t = fl + sstep(0.3, 0.7, f - fl);
      y += (t / strataFreq - y) * strata * 0.85 * side;
      // Undercut ledges: push each strata band's lip slightly outward
      const lip = sstep(0.55, 0.95, f - fl) * strata * 0.06 * side;
      x *= 1 + lip;
      z *= 1 + lip;
    }
    if (flatTop > 0 && y > 0.35) y = 0.35 + (y - 0.35) * (1 - flatTop * 0.8);
    if (y < flatBase) y = flatBase + (y - flatBase) * 0.18;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  // Box-projected UVs from the dominant normal axis
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = px * 1.3;
      uv[i * 2 + 1] = pz * 1.3;
    } else if (nx >= nz) {
      uv[i * 2] = pz * 1.3;
      uv[i * 2 + 1] = py * 1.3;
    } else {
      uv[i * 2] = px * 1.3;
      uv[i * 2 + 1] = py * 1.3;
    }
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export interface RockPalette {
  base: number;
  light: number;
  dark: number;
  wet: number;
  algae: number;
  moss: number;
  barnacle: number;
}

export const LIMESTONE: RockPalette = {
  base: 0xb5a68c,
  light: 0xe0d4bb,
  dark: 0x6e6455,
  wet: 0x4a4a40,
  algae: 0x2f4a33,
  moss: 0x5f9a45,
  barnacle: 0xd9d4c4,
};

export const BASALT: RockPalette = {
  base: 0x5d605c,
  light: 0x8b8c84,
  dark: 0x2f3230,
  wet: 0x262a29,
  algae: 0x223d2c,
  moss: 0x4f8a3e,
  barnacle: 0xc9c6b8,
};

export const SANDSTONE: RockPalette = {
  base: 0xb89874,
  light: 0xdcc6a4,
  dark: 0x7d5c3d,
  wet: 0x5a4a38,
  algae: 0x34503a,
  moss: 0x6aa04c,
  barnacle: 0xdcd6c6,
};

const _ca = new THREE.Color();
const _cb = new THREE.Color();

/** Per-vertex weathering: sun-bleached tops, shadowed undercuts, wet tide band, algae, barnacles, moss. */
export function rockColorFn(
  pal: RockPalette,
  opts: { waterY?: number; moss?: number; seed?: number; tide?: number } = {}
): ColorFn {
  const waterY = opts.waterY ?? 0;
  const moss = opts.moss ?? 0;
  const tide = opts.tide ?? 7;
  const seed = opts.seed ?? 1;
  const base = new THREE.Color(pal.base);
  const light = new THREE.Color(pal.light);
  const dark = new THREE.Color(pal.dark);
  const wet = new THREE.Color(pal.wet);
  const algae = new THREE.Color(pal.algae);
  const mossC = new THREE.Color(pal.moss);
  const barn = new THREE.Color(pal.barnacle);
  return (p, n, out) => {
    const nz = fbm3(p.x * 0.045, p.y * 0.06, p.z * 0.045, seed, 3);
    const speck = vnoise3(p.x * 0.6, p.y * 0.6, p.z * 0.6, seed + 5);
    out.copy(base);
    out.lerp(light, clamp01(n.y * 0.45 + 0.2 + (nz - 0.5) * 0.9));
    if (n.y < 0.1) out.lerp(dark, clamp01((0.1 - n.y) * 0.65));
    out.lerp(dark, clamp01((0.42 - nz) * 1.4) * 0.5);
    if (speck > 0.78) out.lerp(speck > 0.9 ? light : dark, 0.35);
    // Mineral streaks running down vertical faces
    const streak = vnoise3(p.x * 0.18, p.y * 0.015, p.z * 0.18, seed + 11);
    if (Math.abs(n.y) < 0.6 && streak > 0.62) out.lerp(dark, (streak - 0.62) * 1.2);
    const h = p.y - waterY;
    if (h < tide) out.lerp(wet, sstep(tide, -1, h) * 0.85);
    if (h < 2.5) out.lerp(algae, sstep(2.5, -5, h) * 0.85);
    if (h > -2.5 && h < 4.5) {
      const b = vnoise3(p.x * 0.9, p.y * 0.9, p.z * 0.9, seed + 21);
      if (b > 0.7) out.lerp(barn, (b - 0.7) * 2.4);
    }
    if (moss > 0 && n.y > 0.45 && h > tide + 2) {
      const mz = fbm3(p.x * 0.07, p.y * 0.05, p.z * 0.07, seed + 31, 3);
      const m = sstep(0.45, 0.85, n.y) * sstep(0.52 - moss * 0.25, 0.7 - moss * 0.2, mz);
      _ca.copy(mossC).lerp(_cb.setRGB(0.95, 0.95, 0.6), (mz - 0.5) * 0.4);
      out.lerp(_ca, m * 0.92);
    }
  };
}

/** Adds one boulder (`sx/sy/sz` are radii) and returns its highest surface point in kit space. */
export function addRock(
  kit: DetailKit,
  seed: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  rotY: number,
  color: ColorFn,
  shape?: RockShape,
  tilt = 0
): THREE.Vector3 {
  const geo = makeRockGeometry(seed, shape);
  const m = trs(x, y, z, tilt, rotY, tilt * 0.6, sx, sy, sz, 'YXZ');
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const top = new THREE.Vector3(x, -Infinity, z);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    if (v.y > top.y) top.copy(v);
  }
  kit.add('rock', geo, m, color);
  return top;
}

// -----------------------------------------------------------------------------
// Vegetation
// -----------------------------------------------------------------------------

/** Pinnate palm/fern frond along local +X, drooping in -Y. Vertex-coloured base→tip. */
export function makeFrondGeometry(
  rand: Rand,
  o: { length: number; width: number; droop: number; leaflets?: number; base: number; tip: number; curl?: number; dead?: boolean }
): THREE.BufferGeometry {
  const L = o.length;
  const n = o.leaflets ?? 20;
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const cBase = new THREE.Color(o.base);
  const cTip = new THREE.Color(o.tip);
  const col = new THREE.Color();
  const rachis = (t: number) => {
    const x = t * L;
    const y = Math.sin(t * Math.PI * 0.42) * L * 0.18 - t * t * o.droop * L;
    return new THREE.Vector3(x, y, Math.sin(t * Math.PI) * (o.curl ?? 0) * L * 0.08);
  };
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ca: THREE.Color, cb: THREE.Color, cc: THREE.Color) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const nn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    if (nn.y < 0) nn.negate();
    // Bias normals upward so the double-sided leaves light like a soft canopy
    nn.lerp(UP, 0.55).normalize();
    for (let i = 0; i < 3; i++) normals.push(nn.x, nn.y, nn.z);
    colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };
  // Midrib as a thin ribbon
  const ribW = o.width * 0.05;
  for (let i = 0; i < 12; i++) {
    const t0 = i / 12;
    const t1 = (i + 1) / 12;
    const a = rachis(t0);
    const b = rachis(t1);
    const w0 = ribW * (1 - t0 * 0.8);
    const w1 = ribW * (1 - t1 * 0.8);
    col.copy(cBase).lerp(cTip, t0).multiplyScalar(0.8);
    const a1 = a.clone().add(new THREE.Vector3(0, 0, w0));
    const a2 = a.clone().add(new THREE.Vector3(0, 0, -w0));
    const b1 = b.clone().add(new THREE.Vector3(0, 0, w1));
    const b2 = b.clone().add(new THREE.Vector3(0, 0, -w1));
    pushTri(a1, b1, b2, col, col, col);
    pushTri(a1, b2, a2, col, col, col);
  }
  // Leaflets: long narrow blades angled forward and drooping, longest mid-frond
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const p0 = rachis(t);
    const pAhead = rachis(Math.min(1, t + 0.04));
    const along = new THREE.Vector3().subVectors(pAhead, p0).normalize();
    const lenProfile = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.85 + 0.15;
    for (const side of [-1, 1]) {
      if (o.dead && rand() < 0.3) continue;
      const len = o.width * lenProfile * (0.85 + rand() * 0.3);
      const out = new THREE.Vector3(0, 0, side).multiplyScalar(len * 0.82).add(along.clone().multiplyScalar(len * 0.42));
      out.y -= len * (0.32 + t * 0.35) + rand() * len * 0.1;
      const tip = p0.clone().add(out);
      const mid = p0.clone().add(out.clone().multiplyScalar(0.5));
      mid.y += len * 0.08;
      const wBlade = Math.max(0.6, len * 0.11);
      const off = along.clone().multiplyScalar(wBlade);
      const ca = col.copy(cBase).lerp(cTip, t * 0.6).clone();
      const cm = new THREE.Color().copy(cBase).lerp(cTip, 0.4 + t * 0.4);
      const ct = new THREE.Color().copy(cTip).lerp(new THREE.Color(o.dead ? 0x7a5a2e : 0xd8d27a), rand() * 0.25);
      pushTri(p0, mid.clone().add(off), mid, ca, cm, cm);
      pushTri(mid, mid.clone().add(off), tip, cm, cm, ct);
      pushTri(p0, mid, mid.clone().sub(off.clone().multiplyScalar(0.4)), ca, cm, cm);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

/** Tapered tube along a curve with per-ring radius function (palm trunks, slide tubes, ropes). */
export function makeLoftTube(
  curve: THREE.Curve<THREE.Vector3>,
  segs: number,
  radial: number,
  radiusFn: (t: number, a: number) => number,
  closed = false
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segs, closed);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const r = radiusFn(t, a);
      const cx = Math.cos(a);
      const sy = Math.sin(a);
      pos.push(P.x + r * (cx * N.x + sy * B.x), P.y + r * (cx * N.y + sy * B.y), P.z + r * (cx * N.z + sy * B.z));
      uv.push(j / radial, t);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Palm trunk (ringed, leaning, tapered) into `kit`; returns the crown attach point in kit space.
 */
export function addPalmTrunk(
  kit: DetailKit,
  base: THREE.Vector3,
  o: { height: number; lean: number; leanAngle: number; seed: number; radius?: number }
): THREE.Vector3 {
  const rand = mulberry32(o.seed);
  const H = o.height;
  const dx = Math.cos(o.leanAngle) * o.lean;
  const dz = Math.sin(o.leanAngle) * o.lean;
  const top = new THREE.Vector3(base.x + dx, base.y + H, base.z + dz);
  const curve = new THREE.CubicBezierCurve3(
    base.clone(),
    new THREE.Vector3(base.x + dx * 0.15, base.y + H * 0.35, base.z + dz * 0.15),
    new THREE.Vector3(base.x + dx * 0.72, base.y + H * 0.7, base.z + dz * 0.72),
    top
  );
  const R = o.radius ?? 5.6;
  const rings = Math.round(H / 4.2);
  const ringPhase = rand();
  const geo = makeLoftTube(curve, Math.max(40, rings * 3), 12, (t, a) => {
    const taper = R * (1.3 - t * 0.48) + (t < 0.06 ? (0.06 - t) * 40 : 0);
    const ring = (t * rings + ringPhase) % 1;
    const scar = ring < 0.22 ? -0.07 * Math.sin((ring / 0.22) * Math.PI) : 0.035 * Math.sin(((ring - 0.22) / 0.78) * Math.PI);
    const jitter = (vnoise3(Math.cos(a) * 2, t * 18, Math.sin(a) * 2, o.seed) - 0.5) * 0.06;
    return taper * (1 + scar + jitter);
  });
  const cDark = new THREE.Color(0x6b5440);
  const cLight = new THREE.Color(0xa89274);
  const cBase = new THREE.Color(0x5a4636);
  kit.add('wood', geo, null, (p, _nn, out) => {
    const t = clamp01((p.y - base.y) / H);
    const ring = (t * rings + ringPhase) % 1;
    out.copy(cLight).lerp(cDark, ring < 0.24 ? 0.75 : 0.15 + vnoise3(p.x * 0.3, p.y * 0.3, p.z * 0.3, o.seed) * 0.3);
    out.lerp(cBase, sstep(0.18, 0, t) * 0.6);
    out.multiplyScalar(0.55); // the wood texture is pale; pull trunk tones down
  });
  // Fibrous "boot" where the crown shafts sprout
  kit.add('wood', new THREE.SphereGeometry(R * 1.05, 10, 8), trs(top.x, top.y - 2, top.z, 0, 0, 0, 1, 1.5, 1), 0x4a3a28);
  return top;
}

/** Crown in LOCAL coordinates (origin = trunk top): drooping pinnate fronds + coconut cluster. */
export function buildPalmCrown(kit: DetailKit, seed: number, size = 1, palette?: { base: number; tip: number }): void {
  const rand = mulberry32(seed);
  const count = 10 + Math.floor(rand() * 3);
  const base = palette?.base ?? 0x2f6e2a;
  const tip = palette?.tip ?? 0x7fae3c;
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const upper = i % 3 === 0;
    const geo = makeFrondGeometry(rand, {
      length: (42 + rand() * 14) * size,
      width: (17 + rand() * 4) * size,
      droop: upper ? 0.35 : 0.65 + rand() * 0.3,
      base,
      tip,
      curl: (rand() - 0.5) * 1.2,
    });
    kit.add('foliage', geo, trs(0, 1.5 * size, 0, 0, yaw, upper ? 0.55 : 0.12 + rand() * 0.2, 1, 1, 1, 'YXZ'));
  }
  // A couple of dry brown fronds hanging under the crown
  for (let i = 0; i < 3; i++) {
    const yaw = rand() * Math.PI * 2;
    const geo = makeFrondGeometry(rand, { length: 34 * size, width: 13 * size, droop: 1.4, base: 0x8a6a3a, tip: 0xb08a50, dead: true });
    kit.add('foliage', geo, trs(0, -1, 0, 0, yaw, -0.55, 1, 1, 1, 'YXZ'));
  }
  // Coconuts
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand() * 0.5;
    const rr = 3.8 * size;
    kit.add(
      'gloss',
      new THREE.SphereGeometry(3.1 * size, 10, 8),
      trs(Math.cos(a) * rr, -3.5 * size - rand() * 2, Math.sin(a) * rr, 0, 0, 0, 1, 1.12, 1),
      rand() > 0.4 ? 0x5d6b2a : 0x6b4a26
    );
  }
}

/** Low tropical shrub: lumpy leafy clusters (vertex-coloured, shaded underside). */
export function addShrub(kit: DetailKit, x: number, y: number, z: number, size: number, seed: number, hue = 0x3f8a3a): void {
  const rand = mulberry32(seed);
  const c0 = new THREE.Color(hue);
  const cDark = c0.clone().multiplyScalar(0.45);
  const cLight = c0.clone().lerp(new THREE.Color(0xc9e27a), 0.35);
  const blobs = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < blobs; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * size * 0.5;
    const r = size * (0.45 + rand() * 0.35);
    const geo = makeRockGeometry(seed * 7 + i, { detail: 3, jag: 0.45, flatBase: -0.3 });
    kit.add('foliage', geo, trs(x + Math.cos(a) * d, y + r * 0.45, z + Math.sin(a) * d, 0, rand() * 6, 0, r, r * 0.82, r), (p, n, out) => {
      out.copy(cDark).lerp(cLight, clamp01(n.y * 0.6 + 0.35 + (vnoise3(p.x * 0.4, p.y * 0.4, p.z * 0.4, seed) - 0.5)));
    });
  }
  // Sprigs of blades poking out for a leafy silhouette
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const geo = makeFrondGeometry(rand, { length: size * 1.3, width: size * 0.5, droop: 0.9, base: hue, tip: 0x9cc25a, leaflets: 8 });
    kit.add('foliage', geo, trs(x, y + size * 0.4, z, 0, a, 0.45, 1, 1, 1, 'YXZ'));
  }
}

/** Grass/sedge tuft: a fan of tapered blades. */
export function addGrassTuft(kit: DetailKit, x: number, y: number, z: number, h: number, seed: number, color = 0x5b8f3a): void {
  const rand = mulberry32(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const c0 = new THREE.Color(color).multiplyScalar(0.55);
  const c1 = new THREE.Color(color).lerp(new THREE.Color(0xd8d68a), 0.35);
  const blades = 9 + Math.floor(rand() * 6);
  for (let i = 0; i < blades; i++) {
    const a = rand() * Math.PI * 2;
    const lean = 0.25 + rand() * 0.55;
    const bh = h * (0.6 + rand() * 0.5);
    const w = 0.9 + rand() * 0.6;
    const bx = Math.cos(a);
    const bz = Math.sin(a);
    const px = -bz * w;
    const pz = bx * w;
    const tx = bx * bh * lean;
    const tz = bz * bh * lean;
    pos.push(x - px, y, z - pz, x + px, y, z + pz, x + tx, y + bh, z + tz);
    col.push(c0.r, c0.g, c0.b, c0.r, c0.g, c0.b, c1.r, c1.g, c1.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const nn = new Float32Array(pos.length);
  for (let i = 0; i < nn.length; i += 3) nn[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  kit.add('foliage', g);
}

/** Branching staghorn / fan coral cluster built from tapered capsule branches. */
export function addCoral(kit: DetailKit, x: number, y: number, z: number, size: number, seed: number, color: number): void {
  const rand = mulberry32(seed);
  const cTip = new THREE.Color(color).lerp(new THREE.Color(0xfff1e0), 0.45);
  const cBase = new THREE.Color(color).multiplyScalar(0.7);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number) => {
    const to = from.clone().add(dir.clone().multiplyScalar(len));
    const geo = new THREE.CylinderGeometry(rad * 0.7, rad, 1, 6, 1);
    kit.add('paint', geo, spanMatrix(from, to), (_pp, _nn, out) => out.copy(cBase).lerp(cTip, depth / 3));
    if (depth >= 3) {
      kit.add('paint', new THREE.SphereGeometry(rad * 0.85, 6, 4), trs(to.x, to.y, to.z), cTip);
      return;
    }
    const kids = 2 + (rand() > 0.5 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const nd = dir.clone().add(new THREE.Vector3((rand() - 0.5) * 1.1, 0.25 + rand() * 0.4, (rand() - 0.5) * 1.1)).normalize();
      grow(to, nd, len * (0.62 + rand() * 0.2), rad * 0.72, depth + 1);
    }
  };
  const trunks = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < trunks; i++) {
    const d = new THREE.Vector3((rand() - 0.5) * 0.8, 1, (rand() - 0.5) * 0.8).normalize();
    grow(new THREE.Vector3(x + (rand() - 0.5) * size * 0.4, y, z + (rand() - 0.5) * size * 0.4), d, size * 0.42, size * 0.1, 0);
  }
}

/** Resting seagull (body, head, beak, folded wings, tail, legs). Faces +X locally. */
export function addSeagull(kit: DetailKit, m: THREE.Matrix4, s = 1): void {
  const part = (mat: DetailMatName, g: THREE.BufferGeometry, local: THREE.Matrix4, c: ColorSpec) =>
    kit.add(mat, g, new THREE.Matrix4().multiplyMatrices(m, local), c);
  part('paint', new THREE.SphereGeometry(1, 12, 9), trs(0, 5.2 * s, 0, 0, 0, 0.12, 5.4 * s, 3.4 * s, 3.1 * s), 0xf4f4f0);
  part('paint', new THREE.SphereGeometry(1, 10, 8), trs(4.6 * s, 8.2 * s, 0, 0, 0, 0, 2.3 * s, 2.2 * s, 2.0 * s), 0xfafaf6);
  part('gloss', new THREE.ConeGeometry(0.75 * s, 3 * s, 6), trs(7.4 * s, 7.9 * s, 0, 0, 0, -Math.PI / 2 - 0.1), 0xf2b62c);
  for (const side of [-1, 1]) {
    part('paint', new THREE.SphereGeometry(1, 10, 6), trs(-1.2 * s, 6.4 * s, side * 2.5 * s, 0, side * 0.12, 0.1, 5.2 * s, 1.5 * s, 1.15 * s), 0x8f979c);
    part('paint', new THREE.ConeGeometry(1.1 * s, 3.6 * s, 4), trs(-6 * s, 6.6 * s, side * 1.6 * s, 0, 0, Math.PI / 2 + 0.2, 1, 1, 0.5), 0x2a2a2a);
    part('gloss', new THREE.SphereGeometry(0.42 * s, 6, 5), trs(5.9 * s, 8.9 * s, side * 1.65 * s), 0x111111);
    part('paint', new THREE.CylinderGeometry(0.32 * s, 0.32 * s, 3.4 * s, 5), trs(0.4 * s, 1.8 * s, side * 1.1 * s), 0xe0a04a);
  }
  part('paint', new THREE.ConeGeometry(2.1 * s, 3.8 * s, 6), trs(-5.4 * s, 5.4 * s, 0, 0, 0, Math.PI / 2 + 0.15, 1, 1, 0.55), 0xe8ecef);
}

// -----------------------------------------------------------------------------
// Resort furniture
// -----------------------------------------------------------------------------

/**
 * Beach parasol at matrix `m` (origin = foot on the ground, +Y up). Canopy panels sag between ribs,
 * alternate two colours, and carry a scalloped valance; ribs/stretchers/pole are metal.
 */
export function addParasol(
  kit: DetailKit,
  m: THREE.Matrix4,
  o: { radius: number; height: number; colorA: number; colorB: number; panels?: number; tilt?: number; base?: boolean; poleColor?: number }
): void {
  const N = o.panels ?? 8;
  const R = o.radius;
  const H = o.height;
  const rise = R * 0.32;
  const tilt = o.tilt ?? 0;
  const head = new THREE.Matrix4().multiplyMatrices(m, trs(0, H * 0.55, 0, tilt, 0, tilt * 0.4));
  const add = (mat: DetailMatName, g: THREE.BufferGeometry, local: THREE.Matrix4 | null, c?: ColorSpec, frame = head) =>
    kit.add(mat, g, local ? new THREE.Matrix4().multiplyMatrices(frame, local) : frame.clone(), c);
  const topY = H * 0.45;

  // Canopy: panel-by-panel quad grid with sag and per-panel colour
  const rows = 7;
  const cols = 6;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cA = new THREE.Color(o.colorA);
  const cB = new THREE.Color(o.colorB);
  const vtx = (rho: number, ang: number, frac: number) => {
    const sag = Math.sin(frac * Math.PI) * 0.06 * rho;
    const rr = rho * (1 - Math.sin(frac * Math.PI) * 0.035);
    const y = topY - rise * Math.pow(rho, 1.5) - sag * R * 0.5;
    return [Math.cos(ang) * rr * R, y, Math.sin(ang) * rr * R];
  };
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    const c = k % 2 === 0 ? cA : cB;
    const startIdx = pos.length / 3;
    for (let i = 0; i <= rows; i++) {
      const rho = i / rows;
      for (let j = 0; j <= cols; j++) {
        const frac = j / cols;
        const v = vtx(rho, a0 + (a1 - a0) * frac, frac);
        pos.push(v[0], v[1], v[2]);
        const shade = 0.88 + 0.12 * Math.sin(frac * Math.PI);
        col.push(c.r * shade, c.g * shade, c.b * shade);
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = startIdx + i * (cols + 1) + j;
        const b = a + cols + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    // Scalloped valance flap hanging from this panel's edge
    const vStart = pos.length / 3;
    const drop = R * 0.1;
    for (let j = 0; j <= cols; j++) {
      const frac = j / cols;
      const v = vtx(1, a0 + (a1 - a0) * frac, frac);
      const scallop = drop * (0.55 + 0.45 * Math.abs(Math.cos(frac * Math.PI * 2)));
      pos.push(v[0], v[1], v[2], v[0] * 1.01, v[1] - scallop, v[2] * 1.01);
      const vc = k % 2 === 0 ? cB : cA;
      col.push(vc.r, vc.g, vc.b, vc.r * 0.85, vc.g * 0.85, vc.b * 0.85);
    }
    for (let j = 0; j < cols; j++) {
      const a = vStart + j * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const uvs = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    uvs[i * 2] = pos[i * 3] / R;
    uvs[i * 2 + 1] = pos[i * 3 + 2] / R;
  }
  cg.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  cg.setIndex(idx);
  cg.computeVertexNormals();
  add('fabric', cg, null);

  const poleC = o.poleColor ?? 0xe9e4da;
  // Ribs and stretchers
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const tip = new THREE.Vector3(Math.cos(a) * R * 0.99, topY - rise - 0.8, Math.sin(a) * R * 0.99);
    const top = new THREE.Vector3(0, topY - 0.6, 0);
    const midR = new THREE.Vector3(Math.cos(a) * R * 0.55, topY - rise * Math.pow(0.55, 1.5) - 0.9, Math.sin(a) * R * 0.55);
    add('metal', new THREE.CylinderGeometry(0.45, 0.45, 1, 4), spanMatrix(top, midR), poleC);
    add('metal', new THREE.CylinderGeometry(0.42, 0.42, 1, 4), spanMatrix(midR, tip), poleC);
    add('metal', new THREE.CylinderGeometry(0.35, 0.35, 1, 4), spanMatrix(new THREE.Vector3(0, topY - rise * 1.25, 0), midR), poleC);
    add('paint', new THREE.SphereGeometry(0.7, 5, 4), trs(tip.x, tip.y, tip.z), 0x333333);
  }
  // Finial + top cap
  add('gloss', new THREE.SphereGeometry(1.8, 10, 8), trs(0, topY + 1.4, 0), o.colorA);
  add('paint', new THREE.CylinderGeometry(1.3, 2.2, 2, 10), trs(0, topY + 0.2, 0), poleC);
  // Pole (upper part follows tilt, lower part straight)
  add('metal', new THREE.CylinderGeometry(0.95, 0.95, H * 0.5, 10), trs(0, topY - H * 0.25, 0), poleC);
  add('metal', new THREE.CylinderGeometry(1.15, 1.15, H * 0.56, 10), trs(0, H * 0.28, 0), poleC, m);
  add('metal', new THREE.CylinderGeometry(1.6, 1.6, 3.2, 10), trs(0, H * 0.55, 0), 0x9aa3a8, m);
  add('metal', new THREE.BoxGeometry(3.4, 1, 1), trs(1.6, H * 0.45, 0), 0x9aa3a8, m);
  if (o.base) {
    add('paint', new THREE.CylinderGeometry(7, 8, 2.6, 18), trs(0, 1.3, 0), 0x5b6169, m);
    add('paint', new THREE.CylinderGeometry(2.2, 3, 4, 10), trs(0, 4, 0), 0x5b6169, m);
  }
}

/** Sun lounger with tubular frame, slatted bed, raised backrest, cushion and optional towel. */
export function addLounger(kit: DetailKit, m: THREE.Matrix4, o: { frame: number; cushion: number; towel?: number; slats?: number }): void {
  const add = (mat: DetailMatName, g: THREE.BufferGeometry, local: THREE.Matrix4, c: ColorSpec) =>
    kit.add(mat, g, new THREE.Matrix4().multiplyMatrices(m, local), c);
  const L = 46;
  const W = 18;
  const bedY = 8;
  // Frame side rails
  for (const s of [-1, 1]) {
    add('metal', new THREE.BoxGeometry(1.2, 1.4, L * 0.66), trs(s * W * 0.5, bedY, L * 0.15), o.frame);
    add('metal', new THREE.BoxGeometry(1.2, 1.4, L * 0.36), trs(s * W * 0.5, bedY + L * 0.13, -L * 0.33, 0.75, 0, 0), o.frame);
    for (const lz of [L * 0.42, -L * 0.1]) {
      add('metal', new THREE.CylinderGeometry(0.6, 0.6, bedY, 6), trs(s * W * 0.5, bedY * 0.5, lz), o.frame);
    }
    add('rubber', new THREE.CylinderGeometry(1.6, 1.6, 1.2, 10), trs(s * W * 0.5, 1.6, L * 0.42, 0, 0, Math.PI / 2), 0x2b2b2b);
  }
  // Slats
  const slats = o.slats ?? 11;
  for (let i = 0; i < slats; i++) {
    const z = -L * 0.18 + (i / (slats - 1)) * L * 0.66;
    add('wood', new THREE.BoxGeometry(W, 0.9, 2.6), trs(0, bedY + 0.9, z), 0xc59a6a);
  }
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    add('wood', new THREE.BoxGeometry(W, 0.9, 2.6), trs(0, bedY + 1.6 + t * L * 0.24, -L * 0.2 - t * L * 0.22, 0.75, 0, 0), 0xc59a6a);
  }
  // Cushions
  add('fabric', new RoundedBoxGeometry(W - 1.5, 2.4, L * 0.62, 2, 1.1), trs(0, bedY + 2.6, L * 0.14), o.cushion);
  add('fabric', new RoundedBoxGeometry(W - 1.5, 2.4, L * 0.34, 2, 1.1), trs(0, bedY + L * 0.13 + 2.4, -L * 0.32, 0.75, 0, 0), o.cushion);
  if (o.towel !== undefined) {
    add('fabric', new THREE.BoxGeometry(W * 0.7, 0.6, L * 0.5), trs(1, bedY + 4.2, L * 0.1, 0, 0.08, 0), o.towel);
    add('fabric', new THREE.BoxGeometry(W * 0.7, 0.6, 4), trs(1, bedY + 3.6, L * 0.36, 0.5, 0.08, 0), o.towel);
  }
}

/** Life ring with four coloured bands and a looped grab-line. Ring lies in local XY plane. */
export function addLifebuoy(kit: DetailKit, m: THREE.Matrix4, o: { radius: number; tube: number; band: number; base?: number }): void {
  const R = o.radius;
  const cBase = new THREE.Color(o.base ?? 0xf7f3ea);
  const cBand = new THREE.Color(o.band);
  kit.add('gloss', new THREE.TorusGeometry(R, o.tube, 12, 36), m, cBase.getHex());
  // Bands as slightly fatter arc segments
  for (let k = 0; k < 4; k++) {
    const arc = new THREE.TorusGeometry(R, o.tube * 1.04, 12, 8, Math.PI * 0.22);
    kit.add('gloss', arc, new THREE.Matrix4().multiplyMatrices(m, trs(0, 0, 0, 0, 0, k * (Math.PI / 2) + Math.PI / 4 - Math.PI * 0.11)), cBand);
  }
  // Grab line: four loose rope swags around the outer edge
  for (let k = 0; k < 4; k++) {
    const a0 = k * (Math.PI / 2) + 0.18;
    const a1 = (k + 1) * (Math.PI / 2) - 0.18;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = a0 + ((a1 - a0) * i) / 6;
      const sag = Math.sin((i / 6) * Math.PI) * o.tube * 0.9;
      const rr = R + o.tube * 1.05 + sag;
      pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0));
    }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, Math.max(0.35, o.tube * 0.16), 4, false);
    kit.add('rope', tube, m, 0xe9dfc8);
  }
}

/** Flat coiled rope (Archimedean spiral, a few stacked turns). */
export function addRopeCoil(kit: DetailKit, x: number, y: number, z: number, o: { radius: number; thick: number; turns?: number; color?: number }): void {
  const turns = o.turns ?? 4;
  const pts: THREE.Vector3[] = [];
  const steps = turns * 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    const r = o.radius * (0.35 + 0.65 * t);
    pts.push(new THREE.Vector3(x + Math.cos(a) * r, y + o.thick + (1 - t) * o.thick * 0.6, z + Math.sin(a) * r));
  }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps * 2, o.thick, 6, false);
  const cBase = new THREE.Color(o.color ?? 0xe6d3a6);
  kit.add('rope', geo, null, (p, _n, out) => {
    // Twisted-strand shading
    const s = Math.sin(Math.atan2(p.z - z, p.x - x) * 40 + p.y * 3);
    out.copy(cBase).multiplyScalar(0.82 + 0.18 * s);
  });
  // Loose tail
  const tail = new THREE.CatmullRomCurve3([
    pts[pts.length - 1],
    new THREE.Vector3(x + o.radius * 1.4, y + o.thick, z + o.radius * 0.3),
    new THREE.Vector3(x + o.radius * 1.9, y + o.thick * 0.9, z + o.radius * 1.1),
  ]);
  kit.add('rope', new THREE.TubeGeometry(tail, 10, o.thick, 6, false), null, cBase.getHex());
}

/** Cool box: body, white lid, recessed handle grips and a drain plug. */
export function addCooler(kit: DetailKit, m: THREE.Matrix4, body: number): void {
  const add = (mat: DetailMatName, g: THREE.BufferGeometry, local: THREE.Matrix4, c: ColorSpec) =>
    kit.add(mat, g, new THREE.Matrix4().multiplyMatrices(m, local), c);
  add('gloss', new RoundedBoxGeometry(22, 12, 15, 2, 2), trs(0, 6, 0), body);
  add('gloss', new RoundedBoxGeometry(23, 3.6, 16, 2, 1.4), trs(0, 13.4, 0), 0xf6f3ec);
  add('paint', new THREE.BoxGeometry(14, 0.8, 1), trs(0, 15.4, 0), 0xd8d2c6);
  for (const s of [-1, 1]) {
    add('paint', new RoundedBoxGeometry(1.4, 3, 7, 1, 0.5), trs(s * 11.3, 9.5, 0), 0xe8e2d6);
  }
  add('paint', new THREE.CylinderGeometry(0.9, 0.9, 0.8, 8), trs(-6, 2.5, 7.6, Math.PI / 2, 0, 0), 0x333333);
}

/** Dock/promenade lamp post with cast base, fluted pole, lantern glass and glowing bulb. */
export function addLampPost(kit: DetailKit, x: number, y: number, z: number, h = 46, color = 0x2f3b45): void {
  kit.add('metal', new THREE.CylinderGeometry(2.8, 3.6, 4, 10), trs(x, y + 2, z), color);
  kit.add('metal', new THREE.CylinderGeometry(1.1, 1.5, h, 8), trs(x, y + h * 0.5 + 3, z), color);
  kit.add('metal', new THREE.CylinderGeometry(1.9, 1.9, 1.6, 10), trs(x, y + h * 0.55, z), color);
  const ly = y + h + 4;
  kit.add('metal', new THREE.CylinderGeometry(2.6, 1.6, 2, 8), trs(x, ly - 4.5, z), color);
  kit.add('glow', new THREE.CylinderGeometry(2.6, 2.2, 6.5, 8), trs(x, ly, z), 0xffffff);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    kit.add('metal', new THREE.BoxGeometry(0.5, 7, 0.5), trs(x + Math.cos(a) * 2.7, ly, z + Math.sin(a) * 2.7), color);
  }
  kit.add('metal', new THREE.ConeGeometry(4.2, 3.4, 8), trs(x, ly + 4.8, z), color);
  kit.add('metal', new THREE.SphereGeometry(0.9, 6, 5), trs(x, ly + 7, z), color);
}

// -----------------------------------------------------------------------------
// Piers
// -----------------------------------------------------------------------------

type Dock = NonNullable<ArenaMap['waterpark']>['docks'][number];

export interface PierStyle {
  plankTones: number[];
  pileTop: number;
  rail: number;
  trimCap: number;
  seed: number;
}

export const TROPICAL_PIER: PierStyle = {
  plankTones: [0xc99566, 0xbd8a5c, 0xd2a273, 0xb88456, 0xc69a6e],
  pileTop: 0x7b6450,
  rail: 0xf3ece0,
  trimCap: 0xfaf6ee,
  seed: 4411,
};

export const RIVIERA_PIER: PierStyle = {
  plankTones: [0xdcb78a, 0xd2ab7e, 0xe3c196, 0xcaa275, 0xd9b88f],
  pileTop: 0x8a7663,
  rail: 0xfbf8f2,
  trimCap: 0xffffff,
  seed: 5527,
};

/** Weathered timber pile vertex colours: algae below water, dark wet band, sun-greyed above. */
export function pileColorFn(top: number, seed: number): ColorFn {
  const algae = new THREE.Color(0x24382a);
  const wet = new THREE.Color(0x3b2f25);
  const dry = new THREE.Color(top);
  const grey = new THREE.Color(0x9a9286);
  return (p, _n, out) => {
    const nz = vnoise3(p.x * 0.4, p.y * 0.12, p.z * 0.4, seed);
    out.copy(dry).lerp(grey, 0.15 + nz * 0.35);
    out.lerp(wet, sstep(6, 0, p.y) * 0.9);
    out.lerp(algae, sstep(1, -4, p.y) * 0.9);
  };
}

/**
 * Full-detail timber pier: individually chamfered deck planks with nails, joists, fascia boards,
 * pile bents with X-bracing, algae waterline and barnacles, tyre fenders, cleats, a boarding ladder,
 * a painted team curb along the water edge and a back safety railing. World-space into `kit`.
 */
export function addPier(kit: DetailKit, dock: Dock, team: number, style: PierStyle): { backX: number; waterX: number; s: number } {
  const rand = mulberry32(style.seed + dock.side * 97);
  const isLeft = dock.side === 0;
  const s = isLeft ? 1 : -1; // +s points from the back edge toward the water edge
  const topY = dock.surfaceHeight;
  const backX = isLeft ? dock.x : dock.x + dock.w;
  const waterX = isLeft ? dock.x + dock.w : dock.x;
  const cx = dock.x + dock.w * 0.5;
  const z0 = dock.y;
  const z1 = dock.y + dock.h;

  // --- Deck planks (run across the pier, i.e. along X) ---
  const pitch = 13.6;
  const n = Math.max(8, Math.round(dock.h / pitch));
  const step = dock.h / n;
  const tones = style.plankTones.map((h) => new THREE.Color(h));
  const weathered = new THREE.Color(0xa39686);
  const joistXs = [dock.x + 12, cx, dock.x + dock.w - 12];
  for (let i = 0; i < n; i++) {
    const pz = z0 + (i + 0.5) * step;
    const len = dock.w - 2 - rand() * 2.5;
    const off = (rand() - 0.5) * 2;
    const c = tones[Math.floor(rand() * tones.length)].clone();
    const r = rand();
    if (r < 0.12) c.lerp(weathered, 0.55);
    else if (r > 0.95) c.lerp(new THREE.Color(0xe8c9a0), 0.4);
    c.multiplyScalar(0.92 + rand() * 0.12);
    const jitterY = (rand() - 0.5) * 0.35;
    kit.add(
      'wood',
      new RoundedBoxGeometry(len, 3.2, step - 1.3, 1, 0.65),
      trs(cx + off, topY - 1.6 + jitterY, pz, 0, (rand() - 0.5) * 0.006, (rand() - 0.5) * 0.004),
      c
    );
    for (const jx of joistXs) {
      for (const dz of [-step * 0.24, step * 0.24]) {
        kit.add('metal', new THREE.CylinderGeometry(0.55, 0.55, 0.4, 6), trs(jx, topY + 0.05 + jitterY, pz + dz), 0x4b4540);
      }
    }
  }

  // --- Joists, fascia & team curb ---
  for (const jx of joistXs) {
    kit.add('wood', new THREE.BoxGeometry(7, 8, dock.h - 4), trs(jx, topY - 7.2, (z0 + z1) * 0.5), 0x6e5038);
  }
  kit.add('wood', new THREE.BoxGeometry(3, 9, dock.h + 2), trs(backX - s * 1.2, topY - 5, (z0 + z1) * 0.5), 0x8b6a4b);
  kit.add('paint', new THREE.BoxGeometry(3, 9, dock.h + 2), trs(waterX + s * 1.2, topY - 5, (z0 + z1) * 0.5), team);
  for (const ez of [z0 - 1.2, z1 + 1.2]) {
    kit.add('wood', new THREE.BoxGeometry(dock.w + 4, 9, 3), trs(cx, topY - 5, ez), 0x8b6a4b);
  }
  kit.add('paint', new RoundedBoxGeometry(6.5, 3, dock.h - 10, 1, 0.8), trs(waterX - s * 3.6, topY + 1.2, (z0 + z1) * 0.5), team);
  kit.add('paint', new THREE.BoxGeometry(6.8, 0.5, dock.h - 10), trs(waterX - s * 3.6, topY + 2.9, (z0 + z1) * 0.5), style.trimCap);

  // --- Pile bents with X-bracing ---
  const bents = Math.max(4, Math.round(dock.h / 102));
  const pileXs = [backX + s * 7, waterX - s * 7];
  const pileC = pileColorFn(style.pileTop, style.seed);
  const pzs: number[] = [];
  for (let i = 0; i <= bents; i++) pzs.push(z0 + 9 + (i / bents) * (dock.h - 18));
  for (let i = 0; i <= bents; i++) {
    const pz = pzs[i];
    const corner = i === 0 || i === bents;
    for (const px of pileXs) {
      const onWater = px === pileXs[1];
      const topExtra = corner ? 15 : onWater ? 6 : 4;
      const h = topY + topExtra + 28;
      kit.add('wood', new THREE.CylinderGeometry(7.2, 8, h, 16, 10), trs(px, -28 + h * 0.5, pz), pileC);
      kit.add('metal', new THREE.ConeGeometry(7.8, 3.6, 16), trs(px, topY + topExtra + 1.6, pz), 0x9ea4a6);
      if (corner) kit.add('paint', new THREE.CylinderGeometry(7.5, 7.5, 3.2, 16), trs(px, topY + topExtra - 3, pz), team);
      // Barnacles clustered around the tide line
      for (let b = 0; b < 7; b++) {
        const a = rand() * Math.PI * 2;
        const br = 0.9 + rand() * 1.4;
        kit.add('paint', new THREE.SphereGeometry(br, 6, 4), trs(px + Math.cos(a) * 7.4, -1.5 + rand() * 4, pz + Math.sin(a) * 7.4, 0, 0, 0, 1, 0.6, 1), 0xcfc9b8);
      }
      if (onWater && !corner) {
        for (let r2 = 0; r2 < 2; r2++) {
          kit.add('rope', new THREE.TorusGeometry(7.9, 1.25, 6, 20), trs(px, topY + 1.4 + r2 * 2.3, pz, Math.PI / 2, 0, 0), 0xe2cfa2);
        }
      }
    }
    // Cross-head beam across the bent
    kit.add('wood', new THREE.BoxGeometry(dock.w - 6, 6, 7), trs(cx, topY - 13, pz), 0x5d4431);
    if (i < bents) {
      const zA = pzs[i] + 6;
      const zB = pzs[i + 1] - 6;
      for (const px of pileXs) {
        const bx = px + (px === pileXs[0] ? -s : s) * 7.6;
        kit.add('wood', new THREE.BoxGeometry(2.4, 1, 5), spanMatrix(new THREE.Vector3(bx, -6, zA), new THREE.Vector3(bx, topY - 12, zB)), 0x5a4332);
        kit.add('wood', new THREE.BoxGeometry(2.4, 1, 5), spanMatrix(new THREE.Vector3(bx, topY - 12, zA), new THREE.Vector3(bx, -6, zB)), 0x5a4332);
      }
      // Tyre fender hanging on the water face + horn cleat on the deck
      const mz = (pzs[i] + pzs[i + 1]) * 0.5;
      if (i % 2 === 0) {
        kit.add('rubber', new THREE.TorusGeometry(6.2, 2.6, 10, 18), trs(waterX + s * 4.2, topY - 10, mz, 0, Math.PI / 2, 0), 0x1f2124);
        kit.add('rope', new THREE.CylinderGeometry(0.5, 0.5, 9, 4), trs(waterX + s * 3.2, topY - 1.5, mz), 0xd9c79c);
      }
      const clX = waterX - s * 10;
      kit.add('metal', new THREE.BoxGeometry(3.6, 1.6, 7), trs(clX, topY + 0.8, mz), 0x585d61);
      kit.add('metal', new THREE.CylinderGeometry(1.1, 1.3, 3, 8), trs(clX, topY + 2.4, mz - 2.4), 0x585d61);
      kit.add('metal', new THREE.CylinderGeometry(1.1, 1.3, 3, 8), trs(clX, topY + 2.4, mz + 2.4), 0x585d61);
      kit.add('metal', new THREE.CapsuleGeometry(1.25, 13, 4, 8), trs(clX, topY + 4.2, mz, Math.PI / 2, 0, 0), 0x6a7074);
    }
  }

  // --- Stainless boarding ladder on the water face ---
  const lz = z0 + dock.h * 0.17;
  const lx = waterX + s * 2.6;
  for (const dz of [-5.5, 5.5]) {
    const rail = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx, -18, lz + dz),
      new THREE.Vector3(lx, topY + 6, lz + dz),
      new THREE.Vector3(lx - s * 2, topY + 13, lz + dz),
      new THREE.Vector3(lx - s * 8, topY + 11, lz + dz),
      new THREE.Vector3(lx - s * 9.5, topY, lz + dz),
    ]);
    kit.add('metal', new THREE.TubeGeometry(rail, 24, 0.9, 6, false), null, 0xd6dde2);
  }
  for (let ry = -14; ry <= topY - 4; ry += 6.5) {
    kit.add('metal', new THREE.CylinderGeometry(0.7, 0.7, 11, 6), trs(lx, ry, lz, Math.PI / 2, 0, 0), 0xc5ccd1);
  }

  // --- Back safety railing ---
  const railX = backX + s * 3;
  const posts = Math.max(5, Math.round(dock.h / 62));
  for (let i = 0; i <= posts; i++) {
    const pz = z0 + 6 + (i / posts) * (dock.h - 12);
    kit.add('paint', new RoundedBoxGeometry(4, 22, 4, 1, 0.6), trs(railX, topY + 11, pz), style.rail);
    kit.add('paint', new THREE.ConeGeometry(2.6, 2, 4), trs(railX, topY + 23, pz, 0, Math.PI / 4, 0), style.rail);
  }
  kit.add('paint', new RoundedBoxGeometry(5, 2.6, dock.h - 10, 1, 0.8), trs(railX, topY + 21.5, (z0 + z1) * 0.5), style.rail);
  kit.add('paint', new RoundedBoxGeometry(2.6, 2.2, dock.h - 10, 1, 0.6), trs(railX, topY + 12, (z0 + z1) * 0.5), style.rail);

  // --- Lamps at the back corners ---
  for (const ez of [z0 + dock.h * 0.3, z1 - dock.h * 0.3]) addLampPost(kit, backX + s * 8, topY, ez, 40);

  return { backX, waterX, s };
}

// -----------------------------------------------------------------------------
// Buoys
// -----------------------------------------------------------------------------

/** Ribbed oval lane-line float (lathe, axis Y). */
export function makeLaneFloatGeometry(radius = 4.8, halfLen = 7.2): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = -halfLen + t * halfLen * 2;
    const env = Math.pow(Math.max(0, 1 - Math.pow(y / halfLen, 2)), 0.55);
    const rib = 1 - 0.035 * Math.pow(Math.max(0, Math.cos(t * Math.PI * 14)), 6);
    pts.push(new THREE.Vector2(Math.max(0.9, radius * env * rib), y));
  }
  const g = new THREE.LatheGeometry(pts, 14);
  g.computeVertexNormals();
  return g;
}

/** Navigation marker buoy: flared hull, waterline band, lattice tower, top mark and lantern. */
export function addMarkerBuoy(
  kit: DetailKit,
  o: { body: number; band: number; scale?: number; heightScale?: number; topMark?: 'sphere' | 'cone' }
): void {
  const S = o.scale ?? 1;
  const V = o.heightScale ?? S;
  const hull: THREE.Vector2[] = [
    new THREE.Vector2(0.1, -8 * V),
    new THREE.Vector2(8 * S, -7 * V),
    new THREE.Vector2(12.5 * S, -2 * V),
    new THREE.Vector2(13.5 * S, 1 * V),
    new THREE.Vector2(12.6 * S, 5 * V),
    new THREE.Vector2(9 * S, 9 * V),
    new THREE.Vector2(6 * S, 10 * V),
    new THREE.Vector2(0.1, 10.5 * V),
  ];
  const cBody = new THREE.Color(o.body);
  const cAlgae = new THREE.Color(0x2b4a3a);
  kit.add('gloss', new THREE.LatheGeometry(hull, 20), null, (p, _n, out) => {
    out.copy(cBody).lerp(cAlgae, sstep(0.5, -3, p.y) * 0.85);
  });
  kit.add('paint', new THREE.CylinderGeometry(12.9 * S, 13.4 * S, 3 * V, 20), trs(0, 2.6 * V, 0), o.band);
  kit.add('rubber', new THREE.TorusGeometry(13.3 * S, 1.4 * S, 6, 24), trs(0, 0.2 * V, 0, Math.PI / 2, 0, 0), 0x22282d);
  // Lattice tower
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const b0 = new THREE.Vector3(Math.cos(a) * 6.5 * S, 9.5 * V, Math.sin(a) * 6.5 * S);
    const b1 = new THREE.Vector3(Math.cos(a) * 3 * S, 32 * V, Math.sin(a) * 3 * S);
    kit.add('metal', new THREE.CylinderGeometry(0.8 * S, 0.8 * S, 1, 6), spanMatrix(b0, b1), o.body);
  }
  for (const ry of [17, 25]) {
    const rr = 6.5 - ((ry - 9.5) / 22.5) * 3.5;
    kit.add('metal', new THREE.TorusGeometry(rr * S, 0.55 * S, 5, 16), trs(0, ry * V, 0, Math.PI / 2, 0, 0), o.body);
  }
  kit.add('paint', new THREE.CylinderGeometry(4 * S, 4 * S, 1.4 * S, 12), trs(0, 32.5 * V, 0), 0x2d3439);
  kit.add('glow', new THREE.CylinderGeometry(2 * S, 2 * S, 4 * V, 10), trs(0, 35.2 * V, 0), 0xffffff);
  kit.add('paint', new THREE.ConeGeometry(2.6 * S, 2 * S, 10), trs(0, 38.2 * V, 0), 0x2d3439);
  if (o.topMark === 'cone') kit.add('gloss', new THREE.ConeGeometry(3.6 * S, 6 * S, 12), trs(0, 41.5 * V + 1 * S, 0), o.band);
  else kit.add('gloss', new THREE.SphereGeometry(3.4 * S, 12, 10), trs(0, 41.5 * V + 1 * S, 0), o.band);
}

// -----------------------------------------------------------------------------
// Water slide, stair tower, lifeguard tower, kiosk
// -----------------------------------------------------------------------------

/**
 * Enclosed fibreglass slide tube with bolted flanges every ~26 units, saddle brackets on steel
 * columns down to `groundY`, and an open run-out flume at the exit. Points are kit space.
 */
export function addWaterSlide(
  kit: DetailKit,
  pts: THREE.Vector3[],
  o: { color: number; radius: number; groundY: number; stripe?: number; columnEvery?: number }
): void {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const len = curve.getLength();
  const segs = Math.max(48, Math.round(len / 5));
  const outRunT = 1;
  const cMain = new THREE.Color(o.color);
  const cStripe = new THREE.Color(o.stripe ?? 0xffffff);
  const flangeEvery = 26;
  // Main tube (closed section until the run-out)
  const main = new THREE.CatmullRomCurve3(
    Array.from({ length: 40 }, (_, i) => curve.getPointAt((i / 39) * outRunT)),
    false,
    'centripetal'
  );
  const tube = makeLoftTube(main, segs, 18, () => o.radius);
  kit.add('gloss', tube, null, (_p2, n, out) => {
    out.copy(cMain);
    // Slightly darker underside reads as a moulded fibreglass shell
    if (n.y < -0.4) out.multiplyScalar(0.82);
  });
  // Flanges
  const ringCount = Math.floor((len * outRunT) / flangeEvery);
  const tmp = new THREE.Vector3();
  const tan = new THREE.Vector3();
  for (let i = 1; i < ringCount; i++) {
    const t = (i * flangeEvery) / len;
    curve.getPointAt(t, tmp);
    curve.getTangentAt(t, tan);
    _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
    const mm = new THREE.Matrix4().compose(tmp.clone(), _q.clone(), new THREE.Vector3(1, 1, 1));
    kit.add('gloss', new THREE.TorusGeometry(o.radius + 0.6, 1.25, 6, 22), mm, cMain.clone().multiplyScalar(0.86));
    if (i % 2 === 0) kit.add('gloss', new THREE.TorusGeometry(o.radius + 0.25, 0.9, 6, 22), mm.clone().multiply(trs(0, 0, 3.5)), cStripe);
  }
  // Support columns with saddle brackets
  const every = o.columnEvery ?? 60;
  const colCount = Math.floor(len / every);
  for (let i = 1; i <= colCount; i++) {
    const t = Math.min(0.97, (i * every) / len);
    curve.getPointAt(t, tmp);
    const footY = o.groundY;
    if (tmp.y - o.radius - footY < 6) continue;
    const top = new THREE.Vector3(tmp.x, tmp.y - o.radius - 1, tmp.z);
    const foot = new THREE.Vector3(tmp.x, footY, tmp.z);
    kit.add('metal', new THREE.CylinderGeometry(2.2, 2.2, 1, 10), spanMatrix(foot, top), 0xdfe3e6);
    kit.add('metal', new THREE.CylinderGeometry(4.2, 4.6, 2, 10), trs(tmp.x, footY + 1, tmp.z), 0x9aa1a6);
    kit.add('metal', new THREE.BoxGeometry(o.radius * 1.4, 2, 4), trs(tmp.x, tmp.y - o.radius - 0.6, tmp.z), 0xc9ced2);
  }
}

/** Square steel stair tower with landings, zig-zag flights, railings and a tensile canopy on top. */
export function addSlideTower(
  kit: DetailKit,
  x: number,
  y: number,
  z: number,
  o: { height: number; size: number; canopy: number; canopy2: number; frame?: number }
): void {
  const H = o.height;
  const S = o.size;
  const frame = o.frame ?? 0xeef1f3;
  const hs = S * 0.5;
  // Corner columns
  for (const [dx, dz] of [
    [-hs, -hs],
    [hs, -hs],
    [-hs, hs],
    [hs, hs],
  ]) {
    kit.add('metal', new THREE.CylinderGeometry(1.8, 1.8, H + 26, 8), trs(x + dx, y + (H + 26) * 0.5, z + dz), frame);
  }
  // Landings every ~28 units with diagonal flights between them
  const levels = Math.max(2, Math.round(H / 28));
  for (let L = 1; L <= levels; L++) {
    const ly = y + (L / levels) * H;
    kit.add('wood', new THREE.BoxGeometry(S, 2, S), trs(x, ly, z), 0xb4ab9c);
    // Ring beams
    for (const dz of [-hs, hs]) kit.add('metal', new THREE.BoxGeometry(S, 1.6, 1.6), trs(x, ly - 1.8, z + dz), frame);
    for (const dx of [-hs, hs]) kit.add('metal', new THREE.BoxGeometry(1.6, 1.6, S), trs(x + dx, ly - 1.8, z), frame);
    // Flight from previous level
    const py = y + ((L - 1) / levels) * H;
    const dir = L % 2 === 0 ? 1 : -1;
    const a = new THREE.Vector3(x - dir * hs * 0.7, py + 1, z - hs * 0.45);
    const b = new THREE.Vector3(x + dir * hs * 0.7, ly, z - hs * 0.45);
    const steps = 9;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      kit.add('wood', new THREE.BoxGeometry(S / steps + 0.8, 1, S * 0.36), trs(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z), 0xa89e8e);
    }
    for (const sz of [-1, 1]) {
      const off = new THREE.Vector3(0, 0, sz * S * 0.18);
      kit.add('metal', new THREE.BoxGeometry(1.2, 1, 3), spanMatrix(a.clone().add(off), b.clone().add(off)), frame);
      kit.add('metal', new THREE.CylinderGeometry(0.5, 0.5, 1, 5), spanMatrix(a.clone().add(off).setY(a.y + 10), b.clone().add(off).setY(b.y + 10)), frame);
    }
    // X bracing on the two side faces
    for (const dx of [-hs, hs]) {
      kit.add('metal', new THREE.CylinderGeometry(0.55, 0.55, 1, 4), spanMatrix(new THREE.Vector3(x + dx, py, z - hs), new THREE.Vector3(x + dx, ly - 2, z + hs)), frame);
      kit.add('metal', new THREE.CylinderGeometry(0.55, 0.55, 1, 4), spanMatrix(new THREE.Vector3(x + dx, py, z + hs), new THREE.Vector3(x + dx, ly - 2, z - hs)), frame);
    }
  }
  // Top railing
  const ty = y + H;
  for (const dz of [-hs, hs]) kit.add('metal', new THREE.CylinderGeometry(0.7, 0.7, S, 6), trs(x, ty + 11, z + dz, 0, 0, Math.PI / 2), frame);
  for (const dx of [-hs, hs]) kit.add('metal', new THREE.CylinderGeometry(0.7, 0.7, S, 6), trs(x + dx, ty + 11, z, Math.PI / 2, 0, 0), frame);
  for (let k = 0; k <= 6; k++) {
    const t = -hs + (k / 6) * S;
    for (const [px, pz] of [
      [t, -hs],
      [t, hs],
      [-hs, t],
      [hs, t],
    ]) {
      kit.add('metal', new THREE.CylinderGeometry(0.35, 0.35, 11, 4), trs(x + px, ty + 5.5, z + pz), frame);
    }
  }
  // Tensile sail canopy: four-panel saddle with alternating colours
  const cy = ty + 26;
  const peak = new THREE.Vector3(x, cy + 9, z);
  const corners = [
    new THREE.Vector3(x - hs - 3, cy - 2, z - hs - 3),
    new THREE.Vector3(x + hs + 3, cy - 2, z - hs - 3),
    new THREE.Vector3(x + hs + 3, cy - 2, z + hs + 3),
    new THREE.Vector3(x - hs - 3, cy - 2, z + hs + 3),
  ];
  for (let k = 0; k < 4; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % 4];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += 2.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, mid.x, mid.y, mid.z, peak.x, peak.y, peak.z, mid.x, mid.y, mid.z, b.x, b.y, b.z, peak.x, peak.y, peak.z], 3));
    g.computeVertexNormals();
    kit.add('fabric', g, null, k % 2 === 0 ? o.canopy : o.canopy2);
  }
  kit.add('metal', new THREE.CylinderGeometry(0.9, 0.9, 20, 6), trs(x, ty + 23, z), frame);
}

/** Classic elevated lifeguard station: braced legs, ramp ladder, deck railing, glazed cabin, hipped roof. */
export function addLifeguardTower(
  kit: DetailKit,
  x: number,
  y: number,
  z: number,
  o: { wall: number; trim: number; roof: number }
): void {
  const legH = 44;
  for (const lx of [-22, 22]) {
    for (const lz of [-18, 18]) {
      kit.add('wood', new THREE.BoxGeometry(4.5, legH, 4.5), trs(x + lx, y + legH * 0.5, z + lz, lz * 0.002, 0, -lx * 0.002), 0xdcd4c6);
    }
  }
  for (const lz of [-18, 18]) {
    kit.add('wood', new THREE.BoxGeometry(2, 1, 3), spanMatrix(new THREE.Vector3(x - 22, y + 4, z + lz), new THREE.Vector3(x + 22, y + legH - 8, z + lz)), 0xcfc6b6);
    kit.add('wood', new THREE.BoxGeometry(2, 1, 3), spanMatrix(new THREE.Vector3(x + 22, y + 4, z + lz), new THREE.Vector3(x - 22, y + legH - 8, z + lz)), 0xcfc6b6);
  }
  // Deck & railing
  kit.add('wood', new THREE.BoxGeometry(62, 4, 54), trs(x, y + legH + 2, z), 0xc8a57c);
  for (let k = 0; k <= 8; k++) {
    const px = x - 31 + (k / 8) * 62;
    kit.add('paint', new THREE.BoxGeometry(1.6, 12, 1.6), trs(px, y + legH + 10, z + 27), o.trim);
  }
  kit.add('paint', new THREE.BoxGeometry(63, 2, 2.2), trs(x, y + legH + 16, z + 27), o.trim);
  kit.add('paint', new THREE.BoxGeometry(2.2, 2, 54), trs(x - 31, y + legH + 16, z), o.trim);
  kit.add('paint', new THREE.BoxGeometry(2.2, 2, 54), trs(x + 31, y + legH + 16, z), o.trim);
  // Ramp ladder down the front
  const ra = new THREE.Vector3(x + 10, y + legH + 2, z + 27);
  const rb = new THREE.Vector3(x + 10, y, z + 62);
  for (let k = 0; k < 12; k++) {
    const t = (k + 0.5) / 12;
    kit.add('wood', new THREE.BoxGeometry(14, 1.2, 3), trs(ra.x, ra.y + (rb.y - ra.y) * t, ra.z + (rb.z - ra.z) * t), 0xc8a57c);
  }
  for (const dx of [-7.5, 7.5]) {
    kit.add('wood', new THREE.BoxGeometry(1.6, 1, 2.6), spanMatrix(ra.clone().add(new THREE.Vector3(dx, 0, 0)), rb.clone().add(new THREE.Vector3(dx, 0, 0))), 0xa98760);
    kit.add('paint', new THREE.CylinderGeometry(0.6, 0.6, 1, 5), spanMatrix(ra.clone().add(new THREE.Vector3(dx, 14, 0)), rb.clone().add(new THREE.Vector3(dx, 12, 0))), o.trim);
  }
  // Cabin: wall panels with window band
  const cy = y + legH + 4;
  kit.add('paint', new THREE.BoxGeometry(48, 9, 38), trs(x, cy + 4.5, z - 4), o.wall);
  kit.add('glass', new THREE.BoxGeometry(46, 12, 36), trs(x, cy + 15, z - 4), 0x2f5866);
  for (const px of [-24, -8, 8, 24]) kit.add('paint', new THREE.BoxGeometry(2.2, 13, 2.2), trs(x + px, cy + 15, z + 15), o.trim);
  for (const pz of [-23, -4, 15]) {
    kit.add('paint', new THREE.BoxGeometry(2.2, 13, 2.2), trs(x - 24, cy + 15, z + pz), o.trim);
    kit.add('paint', new THREE.BoxGeometry(2.2, 13, 2.2), trs(x + 24, cy + 15, z + pz), o.trim);
  }
  kit.add('paint', new THREE.BoxGeometry(50, 2.4, 40), trs(x, cy + 22.2, z - 4), o.trim);
  // Hipped roof with overhang + ridge cap
  const roof = new THREE.ConeGeometry(42, 16, 4, 1);
  kit.add('paint', roof, trs(x, cy + 31.5, z - 4, 0, Math.PI / 4, 0, 1, 1, 0.85), o.roof);
  kit.add('paint', new THREE.SphereGeometry(2.4, 8, 6), trs(x, cy + 40, z - 4), o.trim);
  // Flag mast + rescue tube
  kit.add('metal', new THREE.CylinderGeometry(0.8, 0.8, 34, 6), trs(x + 28, cy + 33, z - 20), 0xe0e4e7);
  kit.add('gloss', new THREE.CapsuleGeometry(2.2, 16, 4, 8), trs(x - 26, cy + 8, z + 28, 0, 0, Math.PI / 2 - 0.3), 0xe63a2e);
  addLifebuoy(kit, trs(x + 18, cy + 9, z + 28.6), { radius: 6, tube: 1.8, band: 0xe63a2e });
}

/** Striped-awning beach kiosk (ice cream / towels): counter, awning with scallops, menu board, stools. */
export function addKiosk(kit: DetailKit, x: number, y: number, z: number, o: { body: number; stripeA: number; stripeB: number; facing?: number }): void {
  const base = trs(x, y, z, 0, o.facing ?? 0, 0);
  const add = (mat: DetailMatName, g: THREE.BufferGeometry, local: THREE.Matrix4, c: ColorSpec) =>
    kit.add(mat, g, new THREE.Matrix4().multiplyMatrices(base, local), c);
  add('paint', new RoundedBoxGeometry(44, 20, 26, 2, 1.5), trs(0, 10, 0), o.body);
  add('wood', new THREE.BoxGeometry(48, 2.4, 10), trs(0, 21, 10), 0xc69c6d);
  add('paint', new THREE.BoxGeometry(44, 22, 3), trs(0, 32, -11.5), o.body);
  for (const sx of [-21, 21]) add('paint', new THREE.BoxGeometry(2.4, 22, 2.4), trs(sx, 32, 11), 0xf4f1ea);
  // Awning stripes
  for (let k = 0; k < 8; k++) {
    const sx = -22 + k * 5.5 + 2.75;
    add('fabric', new THREE.BoxGeometry(5.5, 0.6, 18), trs(sx, 46, 14, -0.42, 0, 0), k % 2 === 0 ? o.stripeA : o.stripeB);
    add('fabric', new THREE.ConeGeometry(2.75, 4, 3), trs(sx, 41.2, 21.8, Math.PI, 0, 0, 1, 1, 0.25), k % 2 === 0 ? o.stripeA : o.stripeB);
  }
  add('paint', new RoundedBoxGeometry(46, 6, 28, 2, 1.5), trs(0, 46, -2), 0xf8f6f0);
  add('paint', new THREE.BoxGeometry(26, 9, 1), trs(0, 54, -2), o.stripeA);
  // Giant cone sign
  add('paint', new THREE.ConeGeometry(4, 10, 10), trs(14, 59.5, -2, Math.PI, 0, 0), 0xe0b070);
  add('gloss', new THREE.SphereGeometry(4.4, 10, 8), trs(14, 66, -2), 0xff9fb8);
  // Stools
  for (const sx of [-12, 0, 12]) {
    add('metal', new THREE.CylinderGeometry(0.7, 0.7, 11, 6), trs(sx, 5.5, 19), 0xb7bcc0);
    add('paint', new THREE.CylinderGeometry(3.4, 3.4, 1.8, 12), trs(sx, 11.5, 19), o.stripeA);
  }
}

/** Surfboard (elliptic lens with a stringer stripe) — origin at board centre, long axis local Y. */
export function addSurfboard(kit: DetailKit, m: THREE.Matrix4, color: number, stripe = 0xffffff): void {
  kit.add('gloss', new THREE.SphereGeometry(1, 14, 10), new THREE.Matrix4().multiplyMatrices(m, trs(0, 0, 0, 0, 0, 0, 6, 22, 1.2)), color);
  kit.add('paint', new THREE.BoxGeometry(0.9, 40, 2.5), new THREE.Matrix4().multiplyMatrices(m, trs(0, 0, 0)), stripe);
  kit.add('paint', new THREE.ConeGeometry(1.6, 4, 3), new THREE.Matrix4().multiplyMatrices(m, trs(0, -17, -2, Math.PI / 2, 0, 0, 1, 1, 0.3)), 0x222222);
}

/** Striped beach ball. */
export function addBeachBall(kit: DetailKit, x: number, y: number, z: number, r: number, seed: number): void {
  const cols = [0xff4d4d, 0xffffff, 0x2f80ed, 0xffffff, 0xffd23f, 0xffffff];
  const rot = seed * 1.7;
  const c = new THREE.Color();
  kit.add('gloss', new THREE.SphereGeometry(r, 18, 12), trs(x, y + r, z), (p, _n, out) => {
    const a = Math.atan2(p.z - z, p.x - x) + rot;
    const k = Math.floor(((a / (Math.PI * 2)) % 1 + 1) % 1 * 6);
    out.copy(c.set(cols[k]));
    if (p.y > y + r * 1.86) out.setRGB(1, 1, 1);
  });
}
