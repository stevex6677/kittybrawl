import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { BATH } from '../bathroom';
import { mulberry32 } from '../render/view';
import type { ArenaSize } from '../types';
import type { BathFurnishing } from './bathroomLayout';
import type { SceneState } from './prefs';

const bathPath = import.meta.env.BASE_URL + 'textures/bathroom/';
const housePath = import.meta.env.BASE_URL + 'textures/living-room/';

/** Textures, panorama and Blender models for the bathroom. The room draws only once all are ready. */
export class BathroomPhoto {
  private readonly textures: THREE.Texture[] = [];
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material>();
  private readonly loader = new THREE.ImageLoader();
  private readonly interior: Promise<THREE.Group | null>;
  private disposed = false;
  private pending = 0;
  private failed = false;
  environment?: THREE.Texture;

  get loadState(): SceneState {
    return this.failed ? 'failed' : this.pending ? 'loading' : 'ready';
  }

  private track(task: Promise<void>) {
    this.pending++;
    task
      .catch((error) => {
        if (this.disposed) return;
        this.failed = true;
        console.error('Could not prepare the bathroom', error);
      })
      .finally(() => this.pending--);
  }

  /** Gentle ripples shared by every water surface. The scene scrolls the offset. */
  readonly ripples = this.own(makeRippleNormals());
  private readonly walnut = this.house('walnut', 1, 1);
  private readonly teak = this.bath('teak', 1, 1);
  private readonly terry = this.bath('terry', 1.7, 1.7);
  private readonly slab = {
    map: this.texture(bathPath + 'slab-color.webp', 0.5, 0.5, true),
    roughnessMap: this.texture(bathPath + 'slab-roughness.webp', 0.5, 0.5),
  };
  private readonly mosaic = this.bath('zellige', 2.2, 2.2);
  private readonly mirror = this.texture(bathPath + 'mirror.webp', 1, 1, true);

  constructor() {
    this.interior = new GLTFLoader()
      .loadAsync(import.meta.env.BASE_URL + 'models/bathroom/interior.glb')
      .then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          this.resources.add(node.geometry);
          this.resources.add(node.material);
          node.castShadow = node.receiveShadow = true;
          this.finish(node);
          this.resources.add(node.material);
        });
        if (!this.disposed) return scene;
        this.disposeInterior();
        return null;
      });
    this.interior.catch(() => undefined);

    this.track(
      new HDRLoader().loadAsync(bathPath + 'bathroom_1k.hdr').then((texture) => {
        if (this.disposed) return texture.dispose();
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.environment = this.own(texture);
      })
    );
  }

  /** The GLB names each surface finish. COLOR_0 already holds the dye and its baked occlusion. */
  private finish(node: THREE.Mesh) {
    const mat: THREE.MeshStandardMaterial = node.material as THREE.MeshStandardMaterial;
    mat.color.set(0xffffff);
    mat.metalness = 0;
    switch (mat.name) {
      case 'Porcelain':
        mat.roughness = 0.12;
        mat.envMapIntensity = 1.15;
        break;
      case 'Enamel':
        mat.roughness = 0.3;
        break;
      case 'Brass':
        mat.metalness = 0.9;
        mat.roughness = 0.25;
        mat.envMapIntensity = 1.3;
        break;
      case 'Chrome':
        mat.metalness = 0.95;
        mat.roughness = 0.14;
        mat.envMapIntensity = 1.2;
        break;
      case 'Slab':
        Object.assign(mat, this.slab);
        mat.roughness = 1;
        break;
      case 'Mosaic':
        Object.assign(mat, this.mosaic);
        mat.normalScale = new THREE.Vector2(0.6, 0.6);
        mat.roughness = 1;
        break;
      case 'Walnut':
        Object.assign(mat, this.walnut);
        mat.normalScale = new THREE.Vector2(0.38, 0.38);
        mat.color.setScalar(1.5);
        mat.roughness = 0.8;
        break;
      case 'Teak':
        Object.assign(mat, this.teak);
        mat.normalScale = new THREE.Vector2(0.7, 0.7);
        mat.color.setScalar(1.45);
        mat.roughness = 0.95;
        break;
      case 'Terry':
        Object.assign(mat, this.terry);
        mat.normalScale = new THREE.Vector2(1.1, 1.1);
        mat.color.setScalar(1.12);
        mat.roughness = 1;
        mat.envMapIntensity = 0.7;
        break;
      case 'Linen':
        mat.normalMap = this.terry.normalMap;
        mat.normalScale = new THREE.Vector2(0.35, 0.35);
        mat.roughness = 0.95;
        mat.envMapIntensity = 0.7;
        break;
      case 'Weave':
        mat.roughness = 0.72;
        break;
      case 'Foliage':
        mat.roughness = 0.46;
        mat.envMapIntensity = 0.75;
        break;
      case 'Gloss':
        mat.roughness = 0.16;
        mat.envMapIntensity = 1.1;
        break;
      case 'Foam':
        // A little self light stands in for the scattering inside wet foam.
        mat.roughness = 0.62;
        mat.emissive.set('#cfe4e2');
        mat.emissiveIntensity = 0.12;
        break;
      case 'Mirror': {
        // A picture of the room from the game camera. High traces the live reflection over it.
        this.mirror.flipY = false;
        const pane = new THREE.MeshBasicMaterial({ map: this.mirror });
        pane.color.setScalar(1.15);
        pane.name = mat.name;
        node.material = pane;
        node.castShadow = node.receiveShadow = false;
        break;
      }
      case 'Water':
        mat.color.set('#8ccfca');
        mat.normalMap = this.ripples;
        mat.normalScale = new THREE.Vector2(0.22, 0.22);
        mat.roughness = 0.05;
        mat.envMapIntensity = 1.5;
        mat.transparent = true;
        mat.opacity = 0.62;
        node.castShadow = false;
        break;
      case 'Bubble':
      case 'Pane':
        mat.color.set(mat.name === 'Pane' ? '#dff2ec' : '#f4fffd');
        mat.roughness = 0.03;
        mat.envMapIntensity = mat.name === 'Pane' ? 1.6 : 2.4;
        mat.transparent = true;
        mat.opacity = mat.name === 'Pane' ? 0.2 : 0.42;
        mat.depthWrite = false;
        node.castShadow = node.receiveShadow = false;
        break;
      case 'Glow': {
        // Vertex colour does not tint emission, so lamps and displays are unlit instead.
        const lit = new THREE.MeshBasicMaterial({ vertexColors: true });
        lit.color.setScalar(1.55);
        lit.name = mat.name;
        node.material = lit;
        node.castShadow = node.receiveShadow = false;
        break;
      }
      default:
        mat.roughness = 0.82;
    }
  }

  /** Clones the named assets. `prepare` positions them before the first frame. */
  place(names: BathFurnishing[], prepare: (models: THREE.Object3D[]) => void) {
    this.track(
      this.interior.then((scene) => {
        if (!scene || this.disposed) return;
        prepare(
          names.map((name) => {
            const model = scene.getObjectByName(name);
            if (!model) throw new Error('Missing bathroom model: ' + name);
            return model.clone();
          })
        );
      })
    );
  }

  private own<T extends THREE.Texture>(texture: T): T {
    this.textures.push(texture);
    return texture;
  }

  private texture(url: string, x: number, y: number, srgb = false) {
    const tex = this.own(new THREE.Texture());
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(x, y);
    tex.anisotropy = 8;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    this.track(
      this.loader.loadAsync(url).then((image) => {
        if (this.disposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      })
    );
    return tex;
  }

  private set(base: string, x: number, y: number) {
    return {
      map: this.texture(base + '-color.webp', x, y, true),
      normalMap: this.texture(base + '-normal.webp', x, y),
      roughnessMap: this.texture(base + '-roughness.webp', x, y),
    };
  }

  bath(name: 'floor' | 'zellige' | 'terry' | 'teak', x: number, y: number) {
    return this.set(bathPath + name, x, y);
  }

  house(name: 'oak' | 'plaster' | 'walnut', x: number, y: number) {
    return this.set(housePath + name, x, y);
  }

  /** Cycles light reaching the floor or walls of one room size. */
  light(surface: 'floor' | 'walls', size: ArenaSize) {
    const map = this.texture(`${bathPath}${surface}-light-${size}.webp`, 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    return map;
  }

  garden(side: 'west' | 'east') {
    const map = this.texture(`${housePath}garden-${side}.webp`, 1, 1, true);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    return map;
  }

  private disposeInterior() {
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
  }

  dispose() {
    this.disposed = true;
    this.disposeInterior();
    for (const texture of this.textures) {
      texture.dispose();
      // Three's shared shadow material can keep the last map it drew into the next arena.
      // Version 0 stops it from uploading that map again.
      texture.version = 0;
    }
  }
}

/** Tileable ripple normals from a handful of crossing waves. */
function makeRippleNormals() {
  const size = 256;
  const rand = mulberry32(77);
  const waves = Array.from({ length: 16 }, () => {
    const reach = 2 + Math.floor(rand() * 8);
    const a = rand() * Math.PI * 2;
    const i = Math.round(Math.cos(a) * reach);
    const j = Math.round(Math.sin(a) * reach) || 1;
    return { i, j, phase: rand() * 6.28, size: 1 / Math.hypot(i, j) ** 0.9 };
  });
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const slope = Math.cos(((w.i * x + w.j * y) / size) * Math.PI * 2 + w.phase) * w.size;
        dx += slope * w.i;
        dy += slope * w.j;
      }
      const n = 1 / Math.hypot(dx * 0.16, dy * 0.16, 1);
      const o = (y * size + x) * 4;
      data[o] = 127.5 - dx * 0.16 * n * 127.5;
      data[o + 1] = 127.5 - dy * 0.16 * n * 127.5;
      data[o + 2] = 127.5 + n * 127.5;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(1.6, 1.6);
  tex.needsUpdate = true;
  return tex;
}

/** Water splashed around each well, kept off the mats. Red is the depth of the film, 0 is dry. */
export function makeWetMap(width: number, height: number, wells: { x: number; y: number; r: number }[], dry: { x: number; y: number; w: number; h: number }[]) {
  const W = 1024;
  const H = Math.round((W * height) / width);
  const rand = mulberry32(4401);
  const lattice = Float32Array.from({ length: 4096 }, () => rand());
  const ease = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = ease(x - i);
    const v = ease(y - j);
    const at = (a: number, b: number) => lattice[(a & 63) + (b & 63) * 64];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  const data = new Uint8Array(W * H * 4);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const x = (px / W) * width;
      const y = (py / H) * height;
      let wet = 0.3 * noise(x / 70, y / 70) + 0.16 * noise(x / 31 + 9, y / 31) + 0.06 * noise(x / 13, y / 13 + 5);
      for (const s of wells) wet += 0.52 * Math.exp(-(((x - s.x) ** 2 + (y - s.y) ** 2) / s.r ** 2));
      for (const m of dry) {
        const qx = Math.max(0, Math.abs(x - m.x) - m.w / 2);
        const qy = Math.max(0, Math.abs(y - m.y) - m.h / 2);
        wet -= 0.25 * Math.exp(-Math.hypot(qx, qy) / 16);
      }
      const o = ((H - 1 - py) * W + px) * 4;
      const film = Math.max(0, Math.min(1, (wet - 0.56) / 0.04));
      data[o] = data[o + 1] = data[o + 2] = film * 255;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Painted on both the tiles and the mats at their exact gameplay radius. Refill spots are a ring of
 * sea-glass mosaic around a film of water. Dryer spots are a broken ring of amber glass.
 */
export function makeZoneTexture(kind: 'refill' | 'dryer') {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rand = mulberry32(kind === 'refill' ? 31 : 57);
  const R = size / 2 - 6;
  const cm = R / (kind === 'refill' ? BATH.refillRadius : BATH.dryerRadius);
  g.translate(size / 2, size / 2);
  const arc = (r: number, from = 0, to = Math.PI * 2) => {
    g.beginPath();
    g.arc(0, 0, r, from, to);
  };

  const film = g.createRadialGradient(0, 0, 0, 0, 0, R);
  if (kind === 'refill') {
    film.addColorStop(0, 'rgba(16, 134, 168, .5)');
    film.addColorStop(0.55, 'rgba(34, 158, 184, .34)');
    film.addColorStop(0.9, 'rgba(52, 178, 198, .42)');
  } else {
    film.addColorStop(0, 'rgba(255, 168, 78, .5)');
    film.addColorStop(0.5, 'rgba(255, 182, 96, .25)');
    film.addColorStop(0.9, 'rgba(255, 170, 84, .3)');
  }
  g.fillStyle = film;
  arc(R - 4 * cm);
  g.fill();

  if (kind === 'refill') {
    // Light focused through the ripples.
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (R - 11 * cm);
      const bend = (4 + rand() * 9) * cm;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const t = rand() * Math.PI;
      g.strokeStyle = `rgba(214, 255, 250, ${0.1 + rand() * 0.16})`;
      g.lineWidth = (0.35 + rand() * 0.6) * cm;
      g.beginPath();
      g.moveTo(x - Math.cos(t) * bend, y - Math.sin(t) * bend);
      g.quadraticCurveTo(x + Math.sin(t) * bend * 0.6, y - Math.cos(t) * bend * 0.6, x + Math.cos(t) * bend, y + Math.sin(t) * bend);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  }

  // Mosaic border in two courses, with brass on either side.
  const tones = kind === 'refill'
    ? ['#0f6f95', '#1787ac', '#2aa4c0', '#0d5f86', '#49bcd0', '#1b7ba4']
    : ['#d0702b', '#e08a35', '#c45f27', '#eba24a', '#b9531f'];
  const outer = R - 0.9 * cm;
  const course = 3.1 * cm;
  if (kind === 'refill') {
    g.strokeStyle = '#eef5ef';
    g.lineWidth = course * 2 + 1.1 * cm;
    arc(outer - course);
    g.stroke();
  }
  for (let row = 0; row < 2; row++) {
    const r1 = outer - row * course;
    const count = kind === 'refill' ? 128 - row * 4 : 128;
    for (let i = 0; i < count; i++) {
      // Six tiles on, two off, so the warm ring reads as dashed.
      if (kind === 'dryer' && i % 8 > 5) continue;
      const a = ((i + (row % 2) * (kind === 'refill' ? 0.5 : 0)) / count) * Math.PI * 2;
      const b = a + (Math.PI * 2) / count - (0.5 * cm) / r1;
      g.beginPath();
      g.arc(0, 0, r1 - 0.28 * cm, a, b);
      g.arc(0, 0, r1 - course + 0.28 * cm, b, a, true);
      g.closePath();
      g.fillStyle = tones[Math.floor(rand() * tones.length)];
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,.28)';
      g.lineWidth = 0.22 * cm;
      g.beginPath();
      g.arc(0, 0, r1 - 0.6 * cm, a, b);
      g.stroke();
    }
  }
  if (kind === 'refill') {
    for (const r of [R - 0.45 * cm, outer - course * 2 - 0.35 * cm]) {
      g.strokeStyle = '#e4c06c';
      g.lineWidth = 0.85 * cm;
      arc(r);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Tufted cotton mat with a woven border and paw motif. One canvas pixel is a third of a centimetre. */
export function makeMatTexture(w: number, h: number, dye: string, seed: number) {
  const px = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * px);
  canvas.height = Math.round(h * px);
  const g = canvas.getContext('2d')!;
  g.scale(canvas.width / w, canvas.height / h);
  const rand = mulberry32(seed);
  const base = new THREE.Color(dye);
  const tone = (k: number, toCream = 0) =>
    '#' + base.clone().multiplyScalar(k).lerp(new THREE.Color('#f1e3c8'), toCream).getHexString();
  g.fillStyle = tone(1);
  g.fillRect(0, 0, w, h);

  // Rows of chenille tufts: lit on top, shaded in the valley.
  for (let y = 0; y < h; y += 3.4) {
    g.fillStyle = 'rgba(20, 22, 20, .2)';
    g.fillRect(0, y + 2.5, w, 0.9);
    g.fillStyle = 'rgba(255, 248, 232, .13)';
    g.fillRect(0, y + 0.4, w, 1.1);
  }
  for (let i = 0; i < w * h * 0.05; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(255, 246, 226, .1)' : 'rgba(22, 20, 16, .09)';
    const s = 0.5 + rand() * 1.1;
    g.fillRect(rand() * w, rand() * h, s * 1.6, s);
  }

  const band = (inset: number, width: number, color: string) => {
    g.strokeStyle = 'rgba(24, 18, 12, .28)';
    g.lineWidth = width + 1;
    g.beginPath();
    g.roundRect(inset + 0.5, inset + 0.7, w - inset * 2, h - inset * 2, Math.max(2, 20 - inset));
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.roundRect(inset, inset, w - inset * 2, h - inset * 2, Math.max(2, 20 - inset));
    g.stroke();
  };
  band(9, 3.6, tone(1, 0.82));
  band(15, 1.4, tone(1, 0.6));

  // Carved paw prints along the middle.
  const paw = (x: number, y: number, s: number, turn: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    for (const [dx, dy, color] of [[0.7, 0.9, 'rgba(24, 18, 12, .3)'], [0, 0, tone(1, 0.8)]] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(dx, dy - 1 * s);
      g.bezierCurveTo(dx + 8 * s, dy - 2 * s, dx + 13 * s, dy + 13 * s, dx + 6 * s, dy + 14 * s);
      g.bezierCurveTo(dx + 2 * s, dy + 14.5 * s, dx - 2 * s, dy + 14.5 * s, dx - 6 * s, dy + 14 * s);
      g.bezierCurveTo(dx - 13 * s, dy + 13 * s, dx - 8 * s, dy - 2 * s, dx, dy - 1 * s);
      g.fill();
      for (const [tx, ty, r] of [[-11.5, -3, -0.5], [-4.6, -9.5, -0.15], [4.6, -9.5, 0.15], [11.5, -3, 0.5]]) {
        g.beginPath();
        g.ellipse(dx + tx * s, dy + ty * s, 3.6 * s, 5 * s, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
  };
  const count = w > 380 ? 4 : 3;
  for (let i = 0; i < count; i++) {
    paw(w / 2 + (i - (count - 1) / 2) * Math.min(86, w / 4.6), h / 2 + (i % 2 ? 9 : -9), 1.05, Math.PI / 2 - 0.25 + (i % 2) * 0.3);
  }
  // Tufts run over the motif too, so it sits in the pile instead of on top.
  for (let y = 0; y < h; y += 3.4) {
    g.fillStyle = 'rgba(24, 18, 12, .1)';
    g.fillRect(0, y + 2.5, w, 0.9);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
