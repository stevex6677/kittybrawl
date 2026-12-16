import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { getWaterParkBuoyBounds } from '../waterpark';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';

// -----------------------------------------------------------------------------
// Procedural Textures for Sunny Tropical Water Park Diorama
// -----------------------------------------------------------------------------

function makeDockPlankTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(417);

  g.fillStyle = '#c88c52';
  g.fillRect(0, 0, S, S);

  const planks = 8;
  const ph = S / planks;
  const shades = ['#cf9458', '#c5874c', '#d59c60', '#be8148'];
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    g.fillStyle = shades[i % shades.length];
    g.fillRect(0, y, S, ph);

    // Subtle sunlit grain streaks
    for (let k = 0; k < 28; k++) {
      const gy = y + rand() * ph;
      g.strokeStyle = k % 3 === 0 ? 'rgba(255,238,204,0.16)' : 'rgba(92,50,18,0.14)';
      g.lineWidth = 1 + rand() * 1.8;
      g.beginPath();
      g.moveTo(0, gy);
      g.bezierCurveTo(S * 0.35, gy + (rand() - 0.5) * 6, S * 0.65, gy + (rand() - 0.5) * 6, S, gy);
      g.stroke();
    }

    // Plank seam + warm highlight bevel
    g.fillStyle = 'rgba(72,38,14,0.48)';
    g.fillRect(0, y + ph - 3, S, 3);
    g.fillStyle = 'rgba(255,242,216,0.22)';
    g.fillRect(0, y, S, 2);

    // Brass/iron nail dots along plank ends
    for (const nx of [26, S * 0.5, S - 26]) {
      g.fillStyle = 'rgba(62,36,20,0.55)';
      g.beginPath();
      g.arc(nx, y + ph * 0.32, 3.2, 0, Math.PI * 2);
      g.arc(nx, y + ph * 0.68, 3.2, 0, Math.PI * 2);
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeSeabedTexture(arena: ArenaMap): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 768;
  const g = c.getContext('2d')!;
  const rand = mulberry32(902);

  // Rich tropical turquoise lagoon floor gradient
  const grad = g.createRadialGradient(512, 384, 60, 512, 384, 620);
  grad.addColorStop(0, '#0c6b8c');
  grad.addColorStop(0.55, '#1285a8');
  grad.addColorStop(1, '#1fa5be');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 768);

  // Soft sandy shoals & seabed undulations
  for (let i = 0; i < 65; i++) {
    const x = rand() * 1024;
    const y = rand() * 768;
    const rx = 28 + rand() * 95;
    const ry = 18 + rand() * 62;
    g.fillStyle = i % 2 === 0 ? 'rgba(130, 232, 235, 0.09)' : 'rgba(10, 72, 102, 0.11)';
    g.beginPath();
    g.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // Sunlit sandy shallow glow beneath the two docks and around every sea reef
  const sx = 1024 / arena.width;
  const sy = 768 / arena.height;
  if (arena.waterpark) {
    for (const d of arena.waterpark.docks) {
      const cx = (d.x + d.w * 0.5) * sx;
      const cy = (d.y + d.h * 0.5) * sy;
      const r = Math.max(d.w * sx, d.h * sy) * 0.72;
      const sg = g.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
      sg.addColorStop(0, 'rgba(246, 224, 168, 0.52)');
      sg.addColorStop(0.55, 'rgba(84, 214, 212, 0.28)');
      sg.addColorStop(1, 'rgba(20, 140, 170, 0)');
      g.fillStyle = sg;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    const cx = (obs.x + obs.w * 0.5) * sx;
    const cy = (obs.y + obs.h * 0.5) * sy;
    const rx = Math.max(obs.w * sx * 0.85, 22);
    const ry = Math.max(obs.h * sy * 0.85, 22);
    const r = Math.max(rx, ry) * 1.15;
    g.save();
    g.translate(cx, cy);
    g.scale(rx / r, ry / r);
    const rg = g.createRadialGradient(0, 0, r * 0.25, 0, 0, r);
    rg.addColorStop(0, 'rgba(244, 226, 178, 0.55)');
    rg.addColorStop(0.58, 'rgba(92, 222, 218, 0.28)');
    rg.addColorStop(1, 'rgba(20, 140, 170, 0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Subtle submerged sand ripples & bright pebbles
  for (let i = 0; i < 320; i++) {
    const x = rand() * 1024;
    const y = rand() * 768;
    const r = 1.5 + rand() * 3.5;
    g.fillStyle = i % 3 === 0 ? 'rgba(235, 245, 220, 0.16)' : 'rgba(6, 54, 78, 0.14)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeRockTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(613);

  // Warm sunlit coastal limestone base with horizontal sedimentary strata
  const baseGrad = g.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0, '#c2b499');
  baseGrad.addColorStop(0.45, '#a89c86');
  baseGrad.addColorStop(0.78, '#7e7c71');
  baseGrad.addColorStop(1, '#58625e');
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, S, S);

  // Organic weathered sedimentary bands
  for (let i = 0; i < 42; i++) {
    const y = rand() * S;
    const h = 4 + rand() * 14;
    g.fillStyle =
      i % 3 === 0
        ? 'rgba(242, 232, 208, 0.16)'
        : i % 3 === 1
          ? 'rgba(68, 60, 52, 0.16)'
          : 'rgba(98, 114, 96, 0.12)';
    g.fillRect(0, y, S, h);
  }

  // Faceted mineral blotches, lichen flecks & crisp rock crevices
  for (let i = 0; i < 620; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 3 + rand() * 20;
    g.fillStyle =
      i % 7 === 0
        ? 'rgba(246, 238, 218, 0.22)'
        : i % 5 === 0
          ? 'rgba(56, 52, 46, 0.24)'
          : i % 6 === 0
            ? 'rgba(104, 134, 94, 0.16)'
            : 'rgba(146, 136, 118, 0.16)';
    g.beginPath();
    g.ellipse(x, y, r, r * (0.42 + rand() * 0.45), (rand() - 0.5) * 0.7, 0, Math.PI * 2);
    g.fill();
  }

  // Subtle fractured dark stone cracks for tactile depth
  g.lineCap = 'round';
  for (let i = 0; i < 48; i++) {
    let x = rand() * S;
    let y = rand() * S;
    g.strokeStyle = 'rgba(42, 38, 34, 0.32)';
    g.lineWidth = 1 + rand() * 1.6;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rand() - 0.5) * 34;
      y += (rand() - 0.35) * 26;
      g.lineTo(x, y);
    }
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeStripeCanvasTexture(colA: string, colB: string, stripes = 6): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const sw = S / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 === 0 ? colA : colB;
    g.fillRect(i * sw, 0, sw + 1, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// -----------------------------------------------------------------------------
// Translucent Animated Tropical Lagoon Water Shader
// -----------------------------------------------------------------------------

function createLagoonWaterMaterial(arena: ArenaMap): THREE.ShaderMaterial {
  const wp = arena.waterpark!;
  const leftDock = wp.docks[0];
  const rightDock = wp.docks[1];

  // Collect circular buoys/reefs (uObstacles) and elongated breakwater walls (uWalls) for shoreline foam collars!
  const obsVecs: THREE.Vector4[] = [];
  const wallVecs: THREE.Vector4[] = [];
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    if (obs.shape === 'ellipse') {
      obsVecs.push(new THREE.Vector4(obs.x + obs.w * 0.5, obs.y + obs.h * 0.5, obs.w * 0.5, 1));
    } else {
      wallVecs.push(new THREE.Vector4(obs.x, obs.y, obs.x + obs.w, obs.y + obs.h));
    }
  }
  while (obsVecs.length < 8) obsVecs.push(new THREE.Vector4(-9999, -9999, 1, 0));
  while (wallVecs.length < 8) wallVecs.push(new THREE.Vector4(-9999, -9999, -9998, -9998));

  const bounds = getWaterParkBuoyBounds(arena);

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uArenaSize: { value: new THREE.Vector2(arena.width, arena.height) },
      uBuoyBounds: { value: new THREE.Vector4(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY) },
      uLeftDock: { value: new THREE.Vector4(leftDock.x, leftDock.y, leftDock.x + leftDock.w, leftDock.y + leftDock.h) },
      uRightDock: { value: new THREE.Vector4(rightDock.x, rightDock.y, rightDock.x + rightDock.w, rightDock.y + rightDock.h) },
      uObstacles: { value: obsVecs },
      uWalls: { value: wallVecs },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.022 + uTime * 1.9 + wp.z * 0.011);
        float w2 = cos(wp.z * 0.026 - uTime * 1.55 + wp.x * 0.014);
        float w3 = sin((wp.x - wp.z) * 0.018 + uTime * 2.35);
        float wave = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18);
        wp.y += wave * 1.15;
        vWorldPos = wp.xyz;
        vWave = wave;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uArenaSize;
      uniform vec4 uBuoyBounds;
      uniform vec4 uLeftDock;
      uniform vec4 uRightDock;
      uniform vec4 uObstacles[8];
      uniform vec4 uWalls[8];

      varying vec3 vWorldPos;
      varying float vWave;

      float boxSdf(vec2 p, vec4 b) {
        vec2 c = 0.5 * (b.xy + b.zw);
        vec2 e = 0.5 * (b.zw - b.xy);
        vec2 q = abs(p - c) - e;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      }

      // Smooth hash for organic Voronoi-style underwater sunlight caustics
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      float voronoiCaustic(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            o = 0.5 + 0.42 * sin(t * 0.95 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) {
              md2 = md;
              md = d;
            } else if (d < md2) {
              md2 = d;
            }
          }
        }
        // Crisp bright ridge right along Voronoi cell borders (authentic optical caustics!)
        float edge = sqrt(md2) - sqrt(md);
        return smoothstep(0.24, 0.0, edge);
      }

      float waveHeight(vec2 p, float t) {
        float w1 = sin(p.x * 0.025 + p.y * 0.013 + t * 1.85);
        float w2 = cos(p.y * 0.031 - p.x * 0.016 - t * 1.45);
        float w3 = sin((p.x - p.y) * 0.022 + t * 2.25);
        float w4 = cos((p.x + p.y) * 0.044 - t * 2.75) * 0.35;
        return w1 * 0.42 + w2 * 0.30 + w3 * 0.20 + w4 * 0.14;
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        vec2 center = uArenaSize * 0.5;
        float distCenter = length((xz - center) / (uArenaSize * 0.58));

        // Distance to docks, buoys & elongated stone breakwater walls
        float dDock = min(boxSdf(xz, uLeftDock), boxSdf(xz, uRightDock));
        float dObs = 9999.0;
        for (int i = 0; i < 8; i++) {
          if (uObstacles[i].w > 0.5) {
            float d = length(xz - uObstacles[i].xy) - uObstacles[i].z;
            dObs = min(dObs, d);
          }
          if (uWalls[i].z > -9000.0) {
            dObs = min(dObs, boxSdf(xz, uWalls[i]));
          }
        }
        float dShore = min(dDock, dObs);

        // Analytical multi-harmonic surface normal for realistic sun sparkle & sky Fresnel!
        float eps = 2.4;
        float h0 = waveHeight(xz, uTime);
        float hx = waveHeight(xz + vec2(eps, 0.0), uTime);
        float hz = waveHeight(xz + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((h0 - hx) * 0.38, 1.0, (h0 - hz) * 0.38));

        // Jewel-like tropical resort lagoon bathymetry:
        // rich sapphire-cerulean deep channels -> vivid turquoise midwater -> luminous aqua shallows + warm sand shelf!
        vec3 deepCol = vec3(0.03, 0.38, 0.66);
        vec3 midCol = vec3(0.06, 0.58, 0.78);
        vec3 shallowCol = vec3(0.22, 0.85, 0.84);
        vec3 sandGlow = vec3(0.56, 0.89, 0.79);

        float shallowMix = 1.0 - smoothstep(0.0, 120.0, max(0.0, dShore));
        float ultraShallow = 1.0 - smoothstep(0.0, 38.0, max(0.0, dShore));
        vec3 col = mix(deepCol, midCol, clamp(distCenter * 0.58 + 0.28, 0.0, 1.0));
        col = mix(col, shallowCol, shallowMix * 0.72);
        col = mix(col, sandGlow, ultraShallow * 0.28);

        // Subtle underwater ambient shadow right against dock & breakwater bases for grounded 3D depth
        float shoreAO = 1.0 - smoothstep(0.0, 14.0, max(0.0, dShore));
        col *= 1.0 - shoreAO * 0.22;

        // Deeper ocean sapphire outside the floating orange/white buoy perimeter
        float outX = max(uBuoyBounds.x - xz.x, xz.x - uBuoyBounds.z);
        float outY = max(uBuoyBounds.y - xz.y, xz.y - uBuoyBounds.w);
        float outDist = max(outX, outY);
        float oobMask = smoothstep(-2.0, 22.0, outDist);
        col = mix(col, vec3(0.025, 0.28, 0.54), oobMask * 0.42);

        // Dual-layer counter-drifting Voronoi sunlight caustics (crisp in shallows, soft in deep water!)
        vec2 cUv1 = xz * 0.0115 + vec2(uTime * 0.09, -uTime * 0.06);
        vec2 cUv2 = xz * 0.0165 + vec2(-uTime * 0.07, uTime * 0.08);
        float c1 = voronoiCaustic(cUv1, uTime);
        float c2 = voronoiCaustic(cUv2, uTime * 1.15);
        float caustics = c1 * 0.62 + c2 * 0.38;
        vec3 causticTint = mix(vec3(0.45, 0.95, 1.0), vec3(0.96, 1.0, 0.86), c1 * c2);
        col += causticTint * caustics * (0.14 + 0.16 * shallowMix) * (1.0 - oobMask * 0.35);

        // Subtle wave-facet sky Fresnel + crisp sunlit specular sparkle glints!
        vec3 V = normalize(vec3(0.0, 0.74, 0.67)); // matches 46.5° oblique game camera
        vec3 L = normalize(vec3(-0.34, 0.84, 0.42)); // warm tropical overhead-front sun
        vec3 H = normalize(L + V);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        col = mix(col, vec3(0.58, 0.91, 1.0), fresnel * 0.24);

        float spec = pow(max(dot(N, H), 0.0), 64.0);
        float fineSparkle = pow(max(dot(N, H), 0.0), 160.0) * (0.5 + 0.5 * sin(xz.x * 0.12 - xz.y * 0.09 + uTime * 4.5));
        col += vec3(1.0, 0.99, 0.92) * (spec * 0.28 + fineSparkle * 0.55);

        // Organic scalloped double-band breaking surf foam hugging every dock, breakwater wall & buoy!
        float jitter = sin(xz.x * 0.055 + xz.y * 0.045 + uTime * 1.4) * 3.2
                     + cos(xz.x * 0.11 - xz.y * 0.09 - uTime * 1.9) * 1.6;
        float dFoam = dShore + jitter;
        float contactFoam = 1.0 - smoothstep(0.0, 7.5, max(0.0, dFoam));
        float waveBand1 = (1.0 - smoothstep(3.0, 26.0, max(0.0, dShore))) *
          smoothstep(0.32, 0.82, sin(dFoam * 0.34 - uTime * 3.1));
        float waveBand2 = (1.0 - smoothstep(14.0, 38.0, max(0.0, dShore))) *
          smoothstep(0.52, 0.92, sin(dFoam * 0.24 - uTime * 2.2 + 1.8));
        float foam = clamp(contactFoam * 0.92 + waveBand1 * 0.58 + waveBand2 * 0.28, 0.0, 1.0);
        col = mix(col, vec3(0.96, 1.0, 1.0), foam);

        // Translucent lagoon clarity: shallower water reveals the sandy seabed glow underneath
        float alpha = mix(0.86, 0.72, shallowMix) + foam * 0.14;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

// -----------------------------------------------------------------------------
// WaterParkScene3D: Translucent Lagoon, Disconnected Docks, Reefs, Buoys & Resort
// -----------------------------------------------------------------------------

interface BobbingBuoy {
  group: THREE.Group;
  baseY: number;
  phase: number;
  beacon?: THREE.MeshStandardMaterial;
}

export class WaterParkScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#1fa8c8';
  public readonly envIntensity = 0.65;
  public readonly ambientKind = 'sparkles' as const;
  public readonly ambientColorHex = '#e6fdff';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly bobbingBuoys: BobbingBuoy[] = [];
  private readonly laneFloats: { mesh: THREE.InstancedMesh; coords: Array<{ x: number; z: number; phase: number; vertical: boolean }> }[] = [];
  private readonly flagMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseRotY: number }> = [];
  private readonly palmTops: Array<{ group: THREE.Group; phase: number }> = [];
  private readonly slideSplashes: Array<{ mesh: THREE.Mesh; phase: number; baseScale: number }> = [];
  private readonly scratchObj = new THREE.Object3D();

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;

    // --- 1. Sunlit Coastal Resort Lighting ---
    const hemi = new THREE.HemisphereLight(0xd2f4ff, 0x136a8a, 0.88);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff4d8, 1.68);
    this.sunLight.position.set(w * 0.25, 1180, h * 0.95);
    this.sunLight.target.position.set(w * 0.5, 0, h * 0.48);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.bias = -0.00055;
    this.sunLight.shadow.normalBias = 0.03;
    const frustumHalf = Math.max(w, h) * 0.72;
    this.sunLight.shadow.camera.left = -frustumHalf;
    this.sunLight.shadow.camera.right = frustumHalf;
    this.sunLight.shadow.camera.top = frustumHalf;
    this.sunLight.shadow.camera.bottom = -frustumHalf;
    this.sunLight.shadow.camera.near = 250;
    this.sunLight.shadow.camera.far = 2600;
    this.root.add(this.sunLight, this.sunLight.target);

    const rimFill = new THREE.DirectionalLight(0x7eeeff, 0.45);
    rimFill.position.set(w * 0.9, 420, -350);
    this.root.add(rimFill);

    // --- 2. Sunlit Sandy Seabed + Animated Translucent Lagoon Water ---
    const seabedTex = makeSeabedTexture(arena);
    this.disposables.push(seabedTex);
    const seabedGeo = new THREE.PlaneGeometry(w + 1700, h + 1500);
    const seabedMat = new THREE.MeshStandardMaterial({
      map: seabedTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    this.disposables.push(seabedGeo, seabedMat);
    const seabed = new THREE.Mesh(seabedGeo, seabedMat);
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.set(w * 0.5, -22, h * 0.5);
    seabed.receiveShadow = true;
    this.root.add(seabed);

    const waterGeo = new THREE.PlaneGeometry(w + 1700, h + 1500, 96, 76);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = createLagoonWaterMaterial(arena);
    this.disposables.push(waterGeo, this.waterMat);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(w * 0.5, 0, h * 0.5);
    waterMesh.renderOrder = 1;
    this.root.add(waterMesh);

    // --- 3. Disconnected Left & Right Starting Timber Docks ---
    const plankTex = makeDockPlankTexture();
    this.disposables.push(plankTex);
    const dynamicNodes: THREE.Object3D[] = [waterMesh];
    for (const dock of wp.docks) {
      this.buildStartingDock(dock, plankTex, dynamicNodes);
    }

    // --- 4. Four-Sided Floating Buoy Boundary Line ---
    this.buildBuoyPerimeter(arena, dynamicNodes);

    // --- 5. Long Stone Reef Breakwater Walls, Sea Reefs & Maritime Channel Buoys ---
    const rockTex = makeRockTexture();
    this.disposables.push(rockTex);
    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      if (obs.prop === 'sea-wall') {
        this.buildBreakwaterWall(obs, rockTex);
      } else if (obs.prop === 'sea-reef') {
        this.buildSeaReef(obs, rockTex);
      } else if (obs.prop === 'sea-buoy') {
        this.buildChannelBuoy(obs, dynamicNodes);
      }
    }

    // --- 6. Scenic North Water Park Resort Promenade & Side Lagoon Decor ---
    this.buildResortBackdrop(arena, plankTex, dynamicNodes);

    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposables.push(m);
    return m;
  }

  private buildStartingDock(
    dock: NonNullable<ArenaMap['waterpark']>['docks'][number],
    plankTex: THREE.CanvasTexture,
    dynamicNodes: THREE.Object3D[]
  ): void {
    const isLeft = dock.side === 0;
    const teamHex = isLeft ? 0xf25c54 : 0x3b8beb;
    const cx = dock.x + dock.w * 0.5;
    const cz = dock.y + dock.h * 0.5;
    const topY = dock.surfaceHeight;

    const dockGroup = new THREE.Group();
    this.root.add(dockGroup);

    const deckTex = plankTex.clone();
    deckTex.needsUpdate = true;
    deckTex.repeat.set(Math.max(1, dock.w / 110), Math.max(2, dock.h / 115));
    this.disposables.push(deckTex);

    const deckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.72, metalness: 0.04 })
    );
    const beamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c4d2b, roughness: 0.85 })
    );
    const wetWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x56351f, roughness: 0.78 })
    );
    const ropeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe6d2a2, roughness: 0.9 })
    );
    const teamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.48 })
    );
    const creamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfff8ea, roughness: 0.52 })
    );
    const metalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.7, roughness: 0.35 })
    );

    // Main beveled timber deck slab (top flush at Y = topY = 16)
    const deck = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(dock.w, 8, dock.h, 3, 2.5)),
      deckMat
    );
    deck.position.set(cx, topY - 4, cz);
    deck.castShadow = true;
    deck.receiveShadow = true;
    dockGroup.add(deck);

    // Under-deck timber stringers
    for (const dx of [-dock.w * 0.36, 0, dock.w * 0.36]) {
      const stringer = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(10, 8, dock.h - 16)),
        beamMat
      );
      stringer.position.set(cx + dx, topY - 10, cz);
      stringer.castShadow = true;
      dockGroup.add(stringer);
    }

    // Crisp painted team safety trim strip along the lakeside boarding edge
    const trimX = isLeft ? dock.x + dock.w - 4 : dock.x + 4;
    const trim = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(7, 4.5, dock.h - 14, 2, 1.5)),
      teamMat
    );
    trim.position.set(trimX, topY - 1.5, cz);
    trim.receiveShadow = true;
    dockGroup.add(trim);

    // Sturdy dock pilings plunging into seabed with rope wraps
    const pilingGeo = this.trackGeo(new THREE.CylinderGeometry(8.5, 9.5, 56, 12));
    const capGeo = this.trackGeo(new THREE.CylinderGeometry(9.2, 8.8, 3.5, 12));
    const ropeGeo = this.trackGeo(new THREE.TorusGeometry(9.6, 2.0, 8, 16));
    const zCount = Math.max(4, Math.round(dock.h / 115));
    const backX = isLeft ? dock.x + 10 : dock.x + dock.w - 10;
    const frontX = isLeft ? dock.x + dock.w - 10 : dock.x + 10;

    for (let i = 0; i <= zCount; i++) {
      const pz = dock.y + 12 + (i / zCount) * (dock.h - 24);
      for (const px of [backX, frontX]) {
        const isCorner = i === 0 || i === zCount;
        const tall = isCorner || px === backX;
        const pY = tall ? 6 : 0;
        const post = new THREE.Mesh(pilingGeo, wetWoodMat);
        post.position.set(px, pY, pz);
        post.castShadow = true;
        post.receiveShadow = true;
        dockGroup.add(post);

        const cap = new THREE.Mesh(capGeo, isCorner ? teamMat : beamMat);
        cap.position.set(px, pY + 29, pz);
        dockGroup.add(cap);

        // Coiled mooring rope around front posts
        if (px === frontX) {
          for (let r = 0; r < 2; r++) {
            const rope = new THREE.Mesh(ropeGeo, ropeMat);
            rope.rotation.x = Math.PI / 2;
            rope.position.set(px, topY + 3 + r * 3.6, pz);
            dockGroup.add(rope);
          }
        }
      }

      // Iron mooring cleats along the water edge between pilings
      if (i < zCount) {
        const cleatZ = dock.y + 12 + ((i + 0.5) / zCount) * (dock.h - 24);
        const cleat = new THREE.Mesh(
          this.trackGeo(new RoundedBoxGeometry(6, 4.5, 16, 2, 1.5)),
          metalMat
        );
        cleat.position.set(isLeft ? dock.x + dock.w - 12 : dock.x + 12, topY + 2.2, cleatZ);
        dockGroup.add(cleat);
      }
    }

    // Back-side wooden dock railing + hanging striped lifebuoys + fluttering team banners!
    const rail = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(6, 5, dock.h - 24, 2, 1.5)),
      creamMat
    );
    rail.position.set(backX, topY + 18, cz);
    rail.castShadow = true;
    dockGroup.add(rail);

    // Striped Lifebuoy mounted on center back rail
    const buoyGroup = new THREE.Group();
    buoyGroup.position.set(backX + (isLeft ? 7 : -7), topY + 14, cz);
    buoyGroup.rotation.y = Math.PI / 2;
    const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(11, 3.6, 10, 20)), creamMat);
    buoyGroup.add(ring);
    for (let k = 0; k < 4; k++) {
      const band = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(11, 3.85, 8, 6, 0.52)), teamMat);
      band.rotation.z = k * (Math.PI / 2) - 0.26;
      buoyGroup.add(band);
    }
    dockGroup.add(buoyGroup);

    // Tall corner team pennant flagpoles on the back-north and back-south corners
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(2.2, 2.8, 72, 10));
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(36, -6);
    flagShape.lineTo(0, -17);
    flagShape.closePath();
    const flagGeo = this.trackGeo(new THREE.ShapeGeometry(flagShape));
    const flagMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.42, side: THREE.DoubleSide })
    );

    for (const endZ of [dock.y + 14, dock.y + dock.h - 14]) {
      const pole = new THREE.Mesh(poleGeo, creamMat);
      pole.position.set(backX, topY + 36, endZ);
      pole.castShadow = true;
      dockGroup.add(pole);

      const finial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(4, 10, 8)), teamMat);
      finial.position.set(backX, topY + 73, endZ);
      dockGroup.add(finial);

      const flag = new THREE.Mesh(flagGeo, flagMat);
      const baseRotY = isLeft ? 0.15 : Math.PI - 0.15;
      flag.position.set(backX, topY + 70, endZ);
      flag.rotation.y = baseRotY;
      dockGroup.add(flag);
      dynamicNodes.push(flag);
      this.flagMeshes.push({ mesh: flag, phase: endZ * 0.03 + dock.side * 1.7, baseRotY });
    }

    // Cute coastal cooler box on the back-north edge of the dock (decorative, clear of spawns!)
    const coolerX = isLeft ? dock.x + 26 : dock.x + dock.w - 26;
    const coolerZ = dock.y + 30;
    const cooler = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(22, 14, 16, 2, 2.5)),
      teamMat
    );
    cooler.position.set(coolerX, topY + 7, coolerZ);
    cooler.castShadow = true;
    const lid = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(24, 4, 18, 2, 1.5)),
      creamMat
    );
    lid.position.set(coolerX, topY + 14.5, coolerZ);
    dockGroup.add(cooler, lid);

    // Coiled mooring rope & bright red-and-white lifebuoy resting at the south back edge of the dock
    const ropeX = isLeft ? dock.x + 26 : dock.x + dock.w - 26;
    const ropeZ = dock.y + dock.h - 36;
    for (let k = 0; k < 3; k++) {
      const coil = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(9 - k * 2.2, 1.6, 7, 16)).rotateX(Math.PI / 2),
        ropeMat
      );
      coil.position.set(ropeX, topY + 1.5 + k * 0.4, ropeZ);
      dockGroup.add(coil);
    }
    const lifeX = isLeft ? dock.x + 12 : dock.x + dock.w - 12;
    const lifeZ = dock.y + dock.h * 0.5;
    const lifebuoy = new THREE.Group();
    lifebuoy.position.set(lifeX, topY + 13, lifeZ);
    lifebuoy.rotation.y = Math.PI / 2;
    const lbWhite = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(11, 3.0, 8, 20)), creamMat);
    lbWhite.castShadow = true;
    lifebuoy.add(lbWhite);
    for (let s = 0; s < 4; s++) {
      const band = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(11, 3.15, 8, 5, 0.55)),
        teamMat
      );
      band.rotation.z = s * (Math.PI / 2) - 0.27;
      lifebuoy.add(band);
    }
    dockGroup.add(lifebuoy);
  }

  private buildBuoyPerimeter(arena: ArenaMap, dynamicNodes: THREE.Object3D[]): void {
    const b = getWaterParkBuoyBounds(arena);
    const ropeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf7e7be, roughness: 0.82 })
    );

    // Floating continuous braided perimeter rope along all 4 sides
    const addRope = (x1: number, z1: number, x2: number, z2: number) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const mesh = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(2.1, 2.1, len, 8)),
        ropeMat
      );
      mesh.position.set((x1 + x2) * 0.5, 1.8, (z1 + z2) * 0.5);
      if (Math.abs(x2 - x1) > Math.abs(z2 - z1)) {
        mesh.rotation.z = Math.PI / 2;
      } else {
        mesh.rotation.x = Math.PI / 2;
      }
      this.root.add(mesh);
    };
    addRope(b.minX, b.minY, b.maxX, b.minY);
    addRope(b.minX, b.maxY, b.maxX, b.maxY);
    addRope(b.minX, b.minY, b.minX, b.maxY);
    addRope(b.maxX, b.minY, b.maxX, b.maxY);

    // Alternating bright orange & crisp white floating lane buoys in one InstancedMesh
    const coords: Array<{ x: number; z: number; phase: number; vertical: boolean; orange: boolean }> = [];
    const step = 46;
    let idx = 0;
    for (let x = b.minX + step; x <= b.maxX - step * 0.5; x += step) {
      coords.push({ x, z: b.minY, phase: idx * 0.6, vertical: false, orange: idx % 2 === 0 });
      coords.push({ x, z: b.maxY, phase: idx * 0.6 + 1.2, vertical: false, orange: idx % 2 === 1 });
      idx++;
    }
    for (let z = b.minY + step; z <= b.maxY - step * 0.5; z += step) {
      coords.push({ x: b.minX, z, phase: idx * 0.6, vertical: true, orange: idx % 2 === 0 });
      coords.push({ x: b.maxX, z, phase: idx * 0.6 + 1.4, vertical: true, orange: idx % 2 === 1 });
      idx++;
    }

    const floatGeo = this.trackGeo(new THREE.CapsuleGeometry(4.8, 12, 6, 10));
    const floatMat = this.trackMat(new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.05 }));
    const inst = new THREE.InstancedMesh(floatGeo, floatMat, coords.length);
    inst.castShadow = false;
    inst.receiveShadow = true;
    const orange = new THREE.Color(0xff6b2b);
    const white = new THREE.Color(0xfffaf0);
    for (let i = 0; i < coords.length; i++) {
      inst.setColorAt(i, coords[i].orange ? orange : white);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.root.add(inst);
    dynamicNodes.push(inst);
    this.laneFloats.push({ mesh: inst, coords });

    // Four larger striped corner marker buoys!
    const corners: [number, number][] = [
      [b.minX, b.minY],
      [b.maxX, b.minY],
      [b.minX, b.maxY],
      [b.maxX, b.maxY],
    ];
    const cornerOrange = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff5a26, roughness: 0.32 }));
    const cornerCream = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.38 }));
    const cornerYellow = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xffd147, roughness: 0.32 }));

    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      const g = new THREE.Group();
      g.position.set(cx, 2, cz);

      const base = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(12, 14, 12, 14)), cornerOrange);
      base.castShadow = true;
      const band = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(10.5, 11.5, 6, 14)), cornerCream);
      band.position.y = 8;
      const dome = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(9.5, 12, 8)), cornerOrange);
      dome.position.y = 11;
      const mast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.6, 2.0, 22, 8)), cornerCream);
      mast.position.y = 24;
      const topOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(4.2, 10, 8)), cornerYellow);
      topOrb.position.y = 36;

      g.add(base, band, dome, mast, topOrb);
      this.root.add(g);
      dynamicNodes.push(g);
      this.bobbingBuoys.push({ group: g, baseY: 2, phase: i * 1.55 });
    }
  }

  private buildSeaReef(obs: RectObstacle, rockTex: THREE.CanvasTexture): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;
    const rand = mulberry32(Math.round(cx * 17 + cz * 31));

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    this.root.add(group);

    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: rockTex, color: 0xc2b59b, roughness: 0.88, metalness: 0.02 })
    );
    const wetRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: rockTex, color: 0x7a857f, roughness: 0.72, metalness: 0.04 })
    );
    const coralPink = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff6b7e, roughness: 0.5 }));
    const coralGold = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xffc23d, roughness: 0.48 }));
    const mossMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4ca85f, roughness: 0.82 }));

    // Submerged reef foundation plinth
    const baseRock = new THREE.Mesh(
      this.trackGeo(new THREE.DodecahedronGeometry(r * 0.96, 1)),
      wetRockMat
    );
    baseRock.scale.set(1.02, 0.72, 0.98);
    baseRock.position.y = -4;
    baseRock.rotation.y = rand() * Math.PI;
    baseRock.receiveShadow = true;
    group.add(baseRock);

    // Tall central coastal sea-stack boulder (clearly unjumpable!)
    const mainStack = new THREE.Mesh(
      this.trackGeo(new THREE.DodecahedronGeometry(r * 0.66, 1)),
      rockMat
    );
    mainStack.scale.set(0.95, 1.65, 0.9);
    mainStack.position.set(-2, 22, -2);
    mainStack.rotation.set(0.12, rand() * Math.PI, -0.08);
    mainStack.castShadow = true;
    mainStack.receiveShadow = true;
    group.add(mainStack);

    // Secondary flanking boulders for organic silhouette
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + rand() * 0.5;
      const dist = r * (0.42 + rand() * 0.22);
      const sub = new THREE.Mesh(
        this.trackGeo(new THREE.DodecahedronGeometry(r * (0.34 + rand() * 0.14), 1)),
        i % 2 === 0 ? rockMat : wetRockMat
      );
      sub.scale.set(1, 0.9 + rand() * 0.65, 1);
      sub.position.set(Math.cos(ang) * dist, 7 + rand() * 8, Math.sin(ang) * dist);
      sub.rotation.set(rand(), rand(), rand());
      sub.castShadow = true;
      sub.receiveShadow = true;
      group.add(sub);
    }

    // Coastal tuft & cute sea-coral accents
    const moss = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(r * 0.26, 8, 6)), mossMat);
    moss.scale.set(1.2, 0.45, 1.0);
    moss.position.set(-4, 46, -2);
    group.add(moss);

    for (let i = 0; i < 3; i++) {
      const ang = i * 2.1 + 0.4;
      const coral = new THREE.Mesh(
        this.trackGeo(new THREE.ConeGeometry(4.5, 13, 6)),
        i % 2 === 0 ? coralPink : coralGold
      );
      coral.position.set(Math.cos(ang) * r * 0.56, 8, Math.sin(ang) * r * 0.56);
      coral.rotation.set(Math.sin(ang) * 0.35, 0, -Math.cos(ang) * 0.35);
      group.add(coral);
    }

    // Cute starfish resting on the sunlit rock face
    const star = new THREE.Group();
    star.position.set(r * 0.38, 18, r * 0.36);
    star.rotation.set(0.45, 0.5, -0.35);
    const armGeo = this.trackGeo(new THREE.ConeGeometry(2.6, 9, 5));
    for (let k = 0; k < 5; k++) {
      const arm = new THREE.Mesh(armGeo, coralPink);
      const a = (k / 5) * Math.PI * 2;
      arm.rotation.z = a;
      arm.position.set(-Math.sin(a) * 3.5, Math.cos(a) * 3.5, 0);
      star.add(arm);
    }
    group.add(star);
  }

  private buildChannelBuoy(obs: RectObstacle, dynamicNodes: THREE.Object3D[]): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;

    const group = new THREE.Group();
    group.position.set(cx, 2, cz);
    this.root.add(group);
    dynamicNodes.push(group);

    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe6483d, roughness: 0.36, metalness: 0.1 }));
    const creamMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff8eb, roughness: 0.4, metalness: 0.08 }));
    const brassMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4c44e, roughness: 0.28, metalness: 0.65 }));
    const beaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffec85,
        emissive: 0xffa629,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    );
    beaconMat.userData.fadeOwned = true;

    // Wide buoyant nautical hull drum + dark weathered waterline algae collar + bolted rim
    const algaeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x355b4e, roughness: 0.78 }));
    const waterline = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(r * 0.96, r * 1.0, 5.5, 18)),
      algaeMat
    );
    waterline.position.y = -2;
    group.add(waterline);

    const drum = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(r * 0.88, r * 0.96, 18, 18)),
      redMat
    );
    drum.position.y = 4;
    drum.castShadow = true;
    drum.receiveShadow = true;
    group.add(drum);

    const fenderRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(r * 0.92, 2.1, 8, 24)).rotateX(Math.PI / 2),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x22303c, roughness: 0.7 }))
    );
    fenderRing.position.y = 2.5;
    group.add(fenderRing);

    const stripe = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(r * 0.90, r * 0.90, 7, 18)),
      creamMat
    );
    stripe.position.y = 7;
    group.add(stripe);

    const deck = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(r * 0.72, r * 0.86, 6, 18)),
      redMat
    );
    deck.position.y = 15;
    group.add(deck);

    // Tripod maritime steel cage
    const strutGeo = this.trackGeo(new THREE.CylinderGeometry(2.1, 2.4, 34, 8));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const strut = new THREE.Mesh(strutGeo, creamMat);
      strut.position.set(Math.cos(a) * r * 0.34, 32, Math.sin(a) * r * 0.34);
      strut.rotation.set(-Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22);
      strut.castShadow = true;
      group.add(strut);
    }

    // Ring collar + mini brass navigation bell inside the cage
    const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(r * 0.24, 2.2, 8, 16)), redMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 47;
    group.add(ring);

    const bell = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(7.5, 11, 12)), brassMat);
    bell.position.y = 33;
    group.add(bell);

    // Top solar lantern beacon
    const cap = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(8.5, 9.5, 5, 12)), redMat);
    cap.position.y = 49;
    const lantern = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(5.8, 5.8, 10, 12)), beaconMat);
    lantern.position.y = 56;
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(9.2, 6, 12)), redMat);
    roof.position.y = 63.5;
    group.add(cap, lantern, roof);

    this.bobbingBuoys.push({ group, baseY: 2, phase: cx * 0.013 + cz * 0.017, beacon: beaconMat });
    this.occlusionFader.addBox(group, obs, 68);
  }

  /**
   * Hand-Sculpted Coastal Stone Reef Breakwater Wall (`sea-wall`):
   * Terraced angular coastal limestone monoliths, dark wet basalt tidal ledges, lush crevice moss,
   * branching staghorn corals, starfish, and weathered harbor marker pilings at each corner!
   */
  private buildBreakwaterWall(obs: RectObstacle, rockTex: THREE.CanvasTexture): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const horizontal = obs.w >= obs.h;
    const length = horizontal ? obs.w : obs.h;
    const thickness = horizontal ? obs.h : obs.w;
    const rand = mulberry32(Math.round(cx * 23 + cz * 41));

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    if (!horizontal) group.rotation.y = Math.PI / 2; // local +X always runs along the wall length!
    this.root.add(group);

    const wallTex = rockTex.clone();
    wallTex.needsUpdate = true;
    wallTex.repeat.set(Math.max(2, length / 78), 1.3);
    this.disposables.push(wallTex);

    const sunStoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: wallTex, color: 0xd8ccb2, roughness: 0.86, metalness: 0.02 })
    );
    const midStoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: wallTex, color: 0xb7ab93, roughness: 0.88, metalness: 0.03 })
    );
    const wetBasaltMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: wallTex, color: 0x566865, roughness: 0.64, metalness: 0.06 })
    );
    const mossMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4ca85a, roughness: 0.82 })
    );
    const brightMossMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x74c668, roughness: 0.78 })
    );
    const coralPink = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff6b81, roughness: 0.45 }));
    const coralGold = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xffbe3b, roughness: 0.45 }));
    const coralTeal = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2ec4b6, roughness: 0.45 }));
    const postWoodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x7c4e2a, roughness: 0.86 }));
    const ropeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xebd7a8, roughness: 0.9 }));
    const lampGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff5c0,
        emissive: 0xffb703,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      })
    );

    // 1. Wide submerged dark-basalt tidal foundation shelf matching the full collision box
    const shelf = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(length - 2, 16, thickness - 2, 3, Math.min(14, thickness * 0.32))),
      wetBasaltMat
    );
    shelf.position.y = 1.5;
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    group.add(shelf);

    // 2. Stepped faceted limestone cliff monoliths (flat-topped angular coastal strata of varied height!)
    const slabGeo7 = this.trackGeo(new THREE.CylinderGeometry(0.76, 1.0, 1, 7));
    const slabGeo6 = this.trackGeo(new THREE.CylinderGeometry(0.82, 1.04, 1, 6));
    const boulderGeo = this.trackGeo(new THREE.DodecahedronGeometry(1, 0)); // crisp low-poly faceted coastal granite!

    const slabCount = Math.max(5, Math.round(length / 40));
    const halfSpan = length * 0.5 - thickness * 0.46;
    for (let i = 0; i < slabCount; i++) {
      const u = slabCount === 1 ? 0.5 : i / (slabCount - 1);
      const t = u * 2 - 1; // -1..+1 along wall
      const sx = t * halfSpan + (rand() - 0.5) * 10;
      // Organic bimodal silhouette: bold coastal peaks near center-thirds, tapering to rocky shoulders at ends!
      const ridgeProfile =
        0.52 + 0.48 * Math.pow(Math.cos(t * Math.PI * 0.46), 1.3) + 0.24 * Math.sin(u * Math.PI * 3.0);
      const h = (26 + rand() * 18) * ridgeProfile;
      const radX = (length / slabCount) * (0.68 + rand() * 0.24);
      const radZ = thickness * (0.38 + rand() * 0.14);

      const slab = new THREE.Mesh(i % 2 === 0 ? slabGeo7 : slabGeo6, i % 3 === 0 ? sunStoneMat : midStoneMat);
      slab.scale.set(radX, h, radZ);
      slab.position.set(sx, h * 0.5 + 1, (rand() - 0.5) * thickness * 0.16);
      slab.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI, (rand() - 0.5) * 0.12);
      slab.castShadow = true;
      slab.receiveShadow = true;
      group.add(slab);

      // Stepped sunlit limestone cap terrace on taller monoliths (creates crisp layered cliff silhouette!)
      if (h > 30) {
        const capH = 7 + rand() * 6;
        const cap = new THREE.Mesh(slabGeo6, sunStoneMat);
        cap.scale.set(radX * 0.66, capH, radZ * 0.68);
        cap.position.set(sx + (rand() - 0.5) * 6, h + capH * 0.32, (rand() - 0.5) * 4);
        cap.rotation.y = rand() * Math.PI;
        cap.castShadow = true;
        cap.receiveShadow = true;
        group.add(cap);

        // Lush coastal moss cushion & tufted sea grass perched on the upper rock terrace
        if (rand() > 0.32) {
          const moss = new THREE.Mesh(boulderGeo, i % 2 === 0 ? mossMat : brightMossMat);
          moss.scale.set(radX * 0.42, 3.6 + rand() * 2.2, radZ * 0.45);
          moss.position.set(cap.position.x, h + capH * 0.72, cap.position.z);
          moss.rotation.y = rand() * Math.PI;
          group.add(moss);
        }
      }

      // Jagged wet dark-basalt tidal armour boulders jutting along both sides of the waterline!
      for (const side of [-1, 1]) {
        const ledge = new THREE.Mesh(boulderGeo, wetBasaltMat);
        const lw = thickness * (0.26 + rand() * 0.12);
        const lh = 7 + rand() * 8;
        ledge.scale.set(radX * (0.55 + rand() * 0.25), lh, lw);
        ledge.position.set(
          sx + (rand() - 0.5) * 14,
          lh * 0.42 + 0.5,
          side * (thickness * 0.34 + (rand() - 0.5) * 4)
        );
        ledge.rotation.set(side * 0.18, rand() * Math.PI, (rand() - 0.5) * 0.22);
        ledge.castShadow = true;
        ledge.receiveShadow = true;
        group.add(ledge);
      }
    }

    // 3. Branching coastal coral clusters, cute 5-armed starfish & weathered corner mooring markers!
    const coralBranchGeo = this.trackGeo(new THREE.ConeGeometry(3.2, 12, 6));
    const starArmGeo = this.trackGeo(new THREE.ConeGeometry(2.0, 7.5, 5));
    const coralMats = [coralPink, coralGold, coralTeal];

    for (const endSign of [-1, 1]) {
      const ex = endSign * (length * 0.5 - 14);
      // Branching 3-prong coral cluster nestled at waterline
      for (let b = 0; b < 3; b++) {
        const br = new THREE.Mesh(coralBranchGeo, coralMats[(b + (endSign > 0 ? 0 : 1)) % 3]);
        br.scale.setScalar(0.72 + b * 0.16);
        br.position.set(ex - endSign * (b * 4), 8 + b * 1.5, endSign * (b % 2 === 0 ? 9 : -8));
        br.rotation.set((b - 1) * 0.32, b * 0.8, -endSign * (0.28 + b * 0.12));
        group.add(br);
      }

      // Cute starfish resting on one wet end-ledge
      if (endSign > 0) {
        const star = new THREE.Group();
        star.position.set(ex - 16, 12.5, thickness * 0.32);
        star.rotation.set(0.42, 0.35, -0.25);
        for (let k = 0; k < 5; k++) {
          const arm = new THREE.Mesh(starArmGeo, coralPink);
          const a = (k / 5) * Math.PI * 2;
          arm.rotation.z = a;
          arm.position.set(-Math.sin(a) * 2.8, Math.cos(a) * 2.8, 0);
          star.add(arm);
        }
        group.add(star);
      }

      // Weathered timber corner piling with coiled rope + small warm navigation marker cap
      // (cleanly marks exact breakwater corners for sharp tactical turns!)
      const post = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(4.6, 5.4, 34, 8)),
        postWoodMat
      );
      post.position.set(ex + endSign * 4, 15, 0);
      post.rotation.z = -endSign * 0.08;
      post.castShadow = true;
      const coil = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(5.3, 1.35, 7, 14)).rotateX(Math.PI / 2),
        ropeMat
      );
      coil.position.set(ex + endSign * 4.4, 19, 0);
      const lamp = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(3.4, 8, 6)),
        lampGlowMat
      );
      lamp.position.set(ex + endSign * 5.2, 33.5, 0);
      group.add(post, coil, lamp);
    }
  }

  private buildResortBackdrop(
    arena: ArenaMap,
    plankTex: THREE.CanvasTexture,
    dynamicNodes: THREE.Object3D[]
  ): void {
    const { width: w, height: h } = arena;
    const promZ = -124;
    const promY = 26;

    const promDeckTex = plankTex.clone();
    promDeckTex.needsUpdate = true;
    promDeckTex.repeat.set(Math.max(8, w / 120), 2);
    this.disposables.push(promDeckTex);
    const stoneMat = this.trackMat(new THREE.MeshStandardMaterial({ map: promDeckTex, color: 0xdfb98a, roughness: 0.82 }));
    const trimMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xb67d46, roughness: 0.8 }));
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.74 }));
    const coralMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xea4e3d, roughness: 0.36 }));
    const aquaMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1ca8c4, roughness: 0.36 }));
    const yellowMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4b626, roughness: 0.38 }));
    const creamMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf1e3c8, roughness: 0.58 }));
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x8a5b32, roughness: 0.88 }));
    const leafMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2d9448, roughness: 0.65, side: THREE.DoubleSide }));
    const stripeRedTex = makeStripeCanvasTexture('#e5483d', '#f7ead0', 8);
    const stripeBlueTex = makeStripeCanvasTexture('#2479db', '#f7ead0', 8);
    this.disposables.push(stripeRedTex, stripeBlueTex);
    const cabanaRedMat = this.trackMat(new THREE.MeshStandardMaterial({ map: stripeRedTex, roughness: 0.6 }));
    const cabanaBlueMat = this.trackMat(new THREE.MeshStandardMaterial({ map: stripeBlueTex, roughness: 0.6 }));

    // Sunlit resort promenade boardwalk spanning across the north horizon
    const boardwalk = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(w + 560, 48, 176, 3, 6)),
      stoneMat
    );
    boardwalk.position.set(w * 0.5, 2, promZ - 26);
    boardwalk.receiveShadow = true;
    this.root.add(boardwalk);

    const coping = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(w + 570, 8, 18, 2, 3)),
      trimMat
    );
    coping.position.set(w * 0.5, promY + 2, promZ + 56);
    this.root.add(coping);

    // Center-North Wooden Lifeguard Watchtower overlooking the lagoon
    const tower = new THREE.Group();
    tower.position.set(w * 0.5, promY, promZ + 6);
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(3.2, 3.8, 52, 8));
    for (const lx of [-24, 24]) {
      for (const lz of [-20, 20]) {
        const leg = new THREE.Mesh(legGeo, creamMat);
        leg.position.set(lx, 26, lz);
        leg.castShadow = true;
        tower.add(leg);
      }
    }
    const plat = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(66, 8, 56, 2, 2)), deckMat);
    plat.position.y = 52;
    plat.castShadow = true;
    const cabin = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(52, 34, 42, 2, 3)), creamMat);
    cabin.position.y = 73;
    cabin.castShadow = true;
    const stripeBand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(53.5, 9, 43.5)), coralMat);
    stripeBand.position.y = 66;
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(46, 20, 4)), coralMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 100;
    roof.castShadow = true;
    tower.add(plat, cabin, stripeBand, roof);
    this.root.add(tower);

    // Two Iconic Curving Water Park Slides plunging into the northern resort lagoon!
    const buildWaterSlide = (baseX: number, dirSign: -1 | 1, tubeMat: THREE.Material) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(baseX, promY + 112, promZ - 42),
        new THREE.Vector3(baseX + dirSign * 70, promY + 86, promZ - 20),
        new THREE.Vector3(baseX + dirSign * 30, promY + 52, promZ + 18),
        new THREE.Vector3(baseX + dirSign * 92, promY + 18, promZ + 44),
        new THREE.Vector3(baseX + dirSign * 102, 5, promZ + 72),
      ]);
      const tube = new THREE.Mesh(
        this.trackGeo(new THREE.TubeGeometry(curve, 36, 17, 14, false)),
        tubeMat
      );
      tube.castShadow = true;
      tube.receiveShadow = true;
      this.root.add(tube);

      // Slide support tower & columns
      const col = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(7, 8, 118, 10)), creamMat);
      col.position.set(baseX, promY + 59, promZ - 42);
      col.castShadow = true;
      const topDeck = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(28, 28, 7, 14)), yellowMat);
      topDeck.position.set(baseX, promY + 116, promZ - 42);
      const canopy = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(34, 18, 12)), coralMat);
      canopy.position.set(baseX, promY + 148, promZ - 42);
      const midCol = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(4.5, 5, 58, 8)), creamMat);
      midCol.position.set(baseX + dirSign * 30, promY + 26, promZ + 18);
      this.root.add(col, topDeck, canopy, midCol);

      // Animated foamy splash pool at the water slide exit!
      const splashMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe8ffff,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      );
      const splash = new THREE.Mesh(
        this.trackGeo(new THREE.RingGeometry(10, 26, 24)).rotateX(-Math.PI / 2),
        splashMat
      );
      splash.position.set(baseX + dirSign * 106, 2.2, promZ + 84);
      this.root.add(splash);
      dynamicNodes.push(splash);
      this.slideSplashes.push({ mesh: splash, phase: dirSign > 0 ? 0 : 1.7, baseScale: 1 });
    };

    buildWaterSlide(w * 0.22, 1, coralMat);
    buildWaterSlide(w * 0.78, -1, yellowMat);

    // Striped Beach Cabanas & Umbrellas along the promenade
    const cabanaXs = [w * 0.08, w * 0.38, w * 0.62, w * 0.92];
    for (let i = 0; i < cabanaXs.length; i++) {
      const cx = cabanaXs[i];
      const mat = i % 2 === 0 ? cabanaRedMat : cabanaBlueMat;
      const umb = new THREE.Group();
      umb.position.set(cx, promY, promZ + 18);
      const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.2, 2.5, 56, 8)), creamMat);
      pole.position.y = 28;
      const top = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(38, 17, 12)), mat);
      top.position.y = 58;
      top.castShadow = true;
      const lounger = new THREE.Mesh(
        this.trackGeo(new RoundedBoxGeometry(24, 6, 42, 2, 2)),
        i % 2 === 0 ? aquaMat : yellowMat
      );
      lounger.position.set(16, 4, 8);
      umb.add(pole, top, lounger);
      this.root.add(umb);
    }

    // Swaying Tropical Palm Trees framing the resort horizon
    const palmXs = [-85, w * 0.14, w * 0.44, w * 0.56, w * 0.86, w + 85];
    const frondShape = new THREE.Shape();
    frondShape.moveTo(0, 0);
    frondShape.quadraticCurveTo(22, 12, 52, 0);
    frondShape.quadraticCurveTo(22, -10, 0, 0);
    const frondGeo = this.trackGeo(new THREE.ShapeGeometry(frondShape));

    for (let i = 0; i < palmXs.length; i++) {
      const px = palmXs[i];
      const pz = promZ - 14 + (i % 2) * 16;
      const lean = (i % 2 === 0 ? 1 : -1) * 0.16;
      const palm = new THREE.Group();
      palm.position.set(px, promY, pz);

      const segs = 6;
      let curX = 0;
      let curY = 0;
      for (let s = 0; s < segs; s++) {
        const seg = new THREE.Mesh(
          this.trackGeo(new THREE.CylinderGeometry(5.5 - s * 0.55, 6.4 - s * 0.55, 16, 8)),
          trunkMat
        );
        seg.position.set(curX, curY + 8, 0);
        seg.rotation.z = -lean * (s + 0.5) * 0.45;
        seg.castShadow = true;
        palm.add(seg);
        curX += Math.sin(lean * (s + 0.5) * 0.45) * 14;
        curY += 14.5;
      }

      const crown = new THREE.Group();
      crown.position.set(curX, curY + 2, 0);
      for (let f = 0; f < 7; f++) {
        const ang = (f / 7) * Math.PI * 2;
        const frond = new THREE.Mesh(frondGeo, leafMat);
        frond.rotation.order = 'YXZ';
        frond.rotation.y = ang;
        frond.rotation.z = -0.34;
        frond.rotation.x = 0.25;
        crown.add(frond);
      }
      palm.add(crown);
      this.root.add(palm);
      dynamicNodes.push(crown);
      this.palmTops.push({ group: crown, phase: i * 1.15 });
    }

    // Colorful side resort floating sun-decks outside West/East runoff so wide views feel lush!
    for (const side of [-1, 1]) {
      const fx = side < 0 ? -155 : w + 155;
      for (const fz of [h * 0.22, h * 0.78]) {
        const raft = new THREE.Group();
        raft.position.set(fx, 2, fz);
        const deck = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(74, 8, 74, 2, 4)), deckMat);
        deck.receiveShadow = true;
        const ring = new THREE.Mesh(
          this.trackGeo(new THREE.TorusGeometry(13, 4.5, 8, 16)).rotateX(Math.PI / 2),
          side < 0 ? coralMat : aquaMat
        );
        ring.position.set(0, 7, 0);
        raft.add(deck, ring);
        this.root.add(raft);
        dynamicNodes.push(raft);
        this.bobbingBuoys.push({ group: raft, baseY: 2, phase: fz * 0.01 + side });
      }
    }
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    this.sunLight.castShadow = enabled;
    if (enabled && this.sunLight.shadow.mapSize.width !== mapSize) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public update(time: number, engine?: GameEngine): void {
    this.waterMat.uniforms.uTime.value = time;

    // Gentle wave bobbing on corner buoys, channel bell buoys & side resort rafts
    for (const b of this.bobbingBuoys) {
      const wave = Math.sin(time * 2.1 + b.phase);
      b.group.position.y = b.baseY + wave * 2.1;
      b.group.rotation.z = Math.sin(time * 1.65 + b.phase * 1.3) * 0.075;
      b.group.rotation.x = Math.cos(time * 1.45 + b.phase) * 0.055;
      if (b.beacon) {
        b.beacon.emissiveIntensity = 0.75 + 1.15 * (0.5 + 0.5 * Math.sin(time * 3.8 + b.phase));
      }
    }

    // Bobbing orange/white perimeter lane floats
    for (const lf of this.laneFloats) {
      for (let i = 0; i < lf.coords.length; i++) {
        const c = lf.coords[i];
        this.scratchObj.position.set(c.x, 1.8 + Math.sin(time * 2.6 + c.phase) * 1.1, c.z);
        this.scratchObj.rotation.set(
          c.vertical ? Math.PI / 2 : 0,
          0,
          c.vertical ? 0 : Math.PI / 2
        );
        this.scratchObj.scale.set(1, 1, 1);
        this.scratchObj.updateMatrix();
        lf.mesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      lf.mesh.instanceMatrix.needsUpdate = true;
    }

    // Fluttering dock pennant flags
    for (const fl of this.flagMeshes) {
      fl.mesh.rotation.y = fl.baseRotY + Math.sin(time * 4.5 + fl.phase) * 0.24;
    }

    // Swaying palm crowns
    for (const pt of this.palmTops) {
      pt.group.rotation.z = Math.sin(time * 1.45 + pt.phase) * 0.075;
      pt.group.rotation.x = Math.cos(time * 1.15 + pt.phase) * 0.045;
    }

    // Pulsing waterslide splash rings
    for (const sp of this.slideSplashes) {
      const cyc = (time * 0.9 + sp.phase) % 1;
      sp.mesh.scale.setScalar(0.65 + cyc * 1.1);
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - cyc) * 0.65;
    }

    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.occlusionFader.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
