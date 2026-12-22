import type { SceneState } from './prefs';
import { ARENA_LINEAR_SCALE, ARENA_WIDTH } from '../arena';
import type { GameEngine } from '../engine';
import { ArenaMap } from '../types';
import * as THREE from 'three';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export type AmbientKind3D = 'dust' | 'sparkles' | 'snow' | 'bubbles';

export interface IArenaScene3D {
  readonly arena: ArenaMap;
  readonly root: THREE.Group;
  readonly backgroundHex: string;
  readonly envIntensity: number;
  readonly environment?: THREE.Texture;
  readonly glassTop?: THREE.Box3;
  readonly glassReflectivity?: number;
  /**
   * Surfaces that trace nearby objects on High. `film` is red where the floor carries water.
   * `shelf` is the height and the front edge z of the counter below the north wall's mirrors.
   */
  readonly reflections?: {
    floor?: { box: THREE.Box3; film: THREE.Texture };
    mirrors?: { box: THREE.Box3; shelf: THREE.Vector2 };
  };
  /** Share of screen-space occlusion to apply. Rooms with baked occlusion need less. */
  readonly aoStrength?: number;
  readonly loadState?: SceneState;
  readonly ambientKind: AmbientKind3D;
  readonly ambientColorHex: string;
  setShadows(enabled: boolean, mapSize: number): void;
  update(time: number, engine?: GameEngine): void;
  dispose(): void;
}

export function livingRoomRug(arena: ArenaMap) {
  const scale = arena.width / ARENA_WIDTH;
  return { width: 800 * scale, depth: 520 * scale, x: arena.width / 2, z: 515 * scale };
}

export function bedroomRug(arena: ArenaMap) {
  const large = arena.size === 'large';
  const width = Math.round((large ? 1040 : 740) * ARENA_LINEAR_SCALE);
  const depth = Math.round((large ? 790 : 545) * ARENA_LINEAR_SCALE);
  const top = Math.round((large ? 248 : 175) * ARENA_LINEAR_SCALE);
  return { width, depth, x: arena.width / 2, z: top + depth / 2 };
}

/** Pile height of the cotton bath mats. */
export const BATH_MAT_HEIGHT = 1.5;

/**
 * Returns the floor/rug elevation Y at world floor coordinates (x, y) for each 3D arena.
 * Ensures cats, contact shadows, puddles, toy springs, and water balloons rest flush on surfaces.
 */
export function getArenaSurfaceY(arena: ArenaMap, x: number, y: number): number {
  if (arena.id === 'living-room' || arena.id === 'bedroom') {
    const rug = arena.id === 'bedroom' ? bedroomRug(arena) : livingRoomRug(arena);
    const qx = Math.max(0, Math.abs(x - rug.x) - (rug.width / 2 - 18));
    const qy = Math.max(0, Math.abs(y - rug.z) - (rug.depth / 2 - 18));
    const cornerDist = Math.hypot(qx, qy);
    return 1.45 * clamp01((20 - cornerDist) / 5);
  }
  if (arena.bath) {
    let top = 0;
    for (const m of arena.bath.mats) {
      const edge = Math.min(m.w / 2 - Math.abs(x - m.x), m.h / 2 - Math.abs(y - m.y));
      top = Math.max(top, BATH_MAT_HEIGHT * clamp01(edge / 5));
    }
    return top;
  }
  return 0;
}

/**
 * Computes world matrices once for a newly built 3D arena and freezes `matrixAutoUpdate`
 * and `matrixWorldAutoUpdate` on every static node (preserving updates on `dynamicNodes`
 * and their ancestors/descendants). Eliminates hundreds of redundant Matrix4 updates per frame.
 */
export function freezeStaticHierarchy(
  root: THREE.Object3D,
  dynamicNodes: Iterable<THREE.Object3D> = []
): void {
  root.updateMatrixWorld(true);

  const keepDynamic = new Set<THREE.Object3D>();
  keepDynamic.add(root);

  const markDescendants = (node: THREE.Object3D): void => {
    keepDynamic.add(node);
    for (const child of node.children) {
      markDescendants(child);
    }
  };

  for (const dyn of dynamicNodes) {
    markDescendants(dyn);
    let cur: THREE.Object3D | null = dyn.parent;
    while (cur) {
      keepDynamic.add(cur);
      cur = cur.parent;
    }
  }

  root.traverse((obj) => {
    if (!keepDynamic.has(obj)) {
      obj.matrixAutoUpdate = false;
      obj.matrixWorldAutoUpdate = false;
    }
  });
}

function makeAmbientSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 252, 240, 0.72)');
  grad.addColorStop(0.7, 'rgba(255, 245, 220, 0.25)');
  grad.addColorStop(1, 'rgba(255, 240, 200, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBubbleSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Iridescent hollow soap bubble with crisp specular highlight
  const ring = g.createRadialGradient(32, 32, 10, 32, 32, 30);
  ring.addColorStop(0, 'rgba(200, 245, 255, 0.08)');
  ring.addColorStop(0.65, 'rgba(180, 240, 255, 0.22)');
  ring.addColorStop(0.86, 'rgba(255, 215, 250, 0.78)');
  ring.addColorStop(0.95, 'rgba(190, 255, 245, 0.9)');
  ring.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  g.fillStyle = ring;
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = 'rgba(255, 255, 255, 0.92)';
  g.beginPath();
  g.ellipse(22, 20, 6.5, 3.8, -0.55, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Zero-CPU-loop GPU ambient particle field supporting all 4 arena atmospheres:
 * - 'dust': warm floating sunlit motes (Living Room, Kitchen, Sunset Pier)
 * - 'sparkles': twinkling starlight/fairy sparkles (Moonlit Bedroom)
 * - 'snow': continuous falling 3D snowflakes with wind sway (Snowy Backyard)
 * - 'bubbles': rising iridescent soap bubbles (Bubbly Laundry Room)
 */
export class GpuAmbientMotes3D {
  public readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly softTex: THREE.CanvasTexture;
  private readonly bubbleTex: THREE.CanvasTexture;

  constructor(count = 72) {
    this.softTex = makeAmbientSpriteTexture();
    this.bubbleTex = makeBubbleSpriteTexture();

    const basePos = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      basePos[i * 3] = 40 + Math.random() * 1120;
      basePos[i * 3 + 1] = 8 + Math.random() * 125;
      basePos[i * 3 + 2] = 30 + Math.random() * 840;
      seeds[i * 3] = Math.random() * Math.PI * 2;
      seeds[i * 3 + 1] = 0.65 + Math.random() * 0.85;
      seeds[i * 3 + 2] = Math.random();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMode: { value: 0 },
        uColor: { value: new THREE.Color('#fff2cf') },
        uMap: { value: this.softTex },
        uDpr: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uMode;
        uniform float uDpr;
        varying float vAlpha;
        varying vec3 vTint;

        void main() {
          vec3 p = position;
          float ph = aSeed.x;
          float spd = aSeed.y;
          float rnd = aSeed.z;
          vAlpha = 0.72;
          vTint = vec3(1.0);
          float ptSize = 9.0;

          if (uMode < 0.5) {
            // 0: Floating sunlit dust motes
            p.x += sin(uTime * 0.7 * spd + ph) * 20.0;
            p.y = 10.0 + mod(p.y + cos(uTime * 0.45 * spd + ph * 1.3) * 10.0, 78.0);
            p.z += sin(uTime * 0.5 * spd + ph * 0.7) * 16.0;
            vAlpha = 0.45 + 0.35 * sin(uTime * 1.4 + ph);
            ptSize = (7.0 + rnd * 5.0);
          } else if (uMode < 1.5) {
            // 1: Twinkling bedroom sparkles
            p.x += sin(uTime * 0.45 + ph) * 12.0;
            p.y = 12.0 + mod(p.y, 82.0) + cos(uTime * 0.6 + ph) * 6.0;
            p.z += cos(uTime * 0.4 + ph * 1.4) * 12.0;
            float twinkle = pow(0.5 + 0.5 * sin(uTime * (2.6 + spd * 1.8) + ph * 3.0), 2.2);
            vAlpha = 0.18 + 0.82 * twinkle;
            vTint = mix(vec3(1.0, 0.92, 0.75), vec3(0.85, 0.9, 1.0), rnd);
            ptSize = (6.5 + twinkle * 7.5);
          } else if (uMode < 2.5) {
            // 2: Falling 3D snowflakes with winter breeze
            float fall = uTime * (34.0 + 22.0 * spd);
            p.y = 142.0 - mod(p.y + fall, 140.0);
            p.x = mod(p.x + uTime * 14.0 + sin(uTime * 1.3 + ph) * 22.0, 1200.0);
            p.z += cos(uTime * 1.1 + ph * 1.6) * 16.0;
            vAlpha = 0.65 + 0.3 * sin(ph + uTime);
            ptSize = (7.5 + rnd * 6.5);
          } else {
            // 3: Rising iridescent laundry soap bubbles
            float rise = uTime * (24.0 + 18.0 * spd);
            float h = mod(p.y + rise, 126.0);
            p.y = 6.0 + h;
            p.x += sin(uTime * 1.6 * spd + ph) * 16.0;
            p.z += cos(uTime * 1.4 * spd + ph * 1.2) * 14.0;
            float popFade = smoothstep(126.0, 108.0, h) * smoothstep(0.0, 10.0, h);
            vAlpha = 0.78 * popFade;
            vTint = mix(vec3(0.82, 0.97, 1.0), vec3(1.0, 0.86, 0.97), 0.5 + 0.5 * sin(uTime * 2.0 + ph));
            ptSize = (12.0 + rnd * 12.0);
          }

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = ptSize * uDpr;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform sampler2D uMap;
        varying float vAlpha;
        varying vec3 vTint;

        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.02) discard;
          gl_FragColor = vec4(tex.rgb * uColor * vTint, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  public setStyle(kind: AmbientKind3D, colorHex: string): void {
    const modeMap: Record<AmbientKind3D, number> = {
      dust: 0,
      sparkles: 1,
      snow: 2,
      bubbles: 3,
    };
    this.mat.uniforms.uMode.value = modeMap[kind];
    (this.mat.uniforms.uColor.value as THREE.Color).set(colorHex);
    this.mat.uniforms.uMap.value = kind === 'bubbles' ? this.bubbleTex : this.softTex;
    this.mat.blending =
      kind === 'snow' || kind === 'bubbles'
        ? THREE.NormalBlending
        : THREE.AdditiveBlending;
    this.mat.needsUpdate = true;
  }

  public update(time: number, dpr: number): void {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uDpr.value = dpr;
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
    this.softTex.dispose();
    this.bubbleTex.dispose();
  }
}
