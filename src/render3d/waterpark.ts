import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import {
  getRampElevationAt,
  getWaterParkBuoyBounds,
  type RapidCurrentZone,
  type RapidRampZone,
  type WaterfallPoolZone,
} from '../waterpark';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';
import {
  addBeachBall,
  addCooler,
  addCoral,
  addGrassTuft,
  addKiosk,
  addLampPost,
  addLifebuoy,
  addLifeguardTower,
  addLounger,
  addMarkerBuoy,
  addPalmTrunk,
  addParasol,
  addPier,
  addRock,
  addRopeCoil,
  addSeagull,
  addShrub,
  addSlideTower,
  addSurfboard,
  addWaterSlide,
  BASALT,
  buildPalmCrown,
  createDetailMaterials,
  DetailKit,
  LIMESTONE,
  makeFrondGeometry,
  makeLaneFloatGeometry,
  pileColorFn,
  rockColorFn,
  SANDSTONE,
  spanMatrix,
  TROPICAL_PIER,
  trs,
  vnoise3,
  type DetailMaterialSet,
} from './waterDetail3d';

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
  const pool = wp.waterfallPool!;
  const rapidRects: THREE.Vector4[] = [];
  const rapidDirs: THREE.Vector2[] = [];
  for (let i = 0; i < 2; i++) {
    const r = wp.rapids[i];
    if (r) {
      rapidRects.push(new THREE.Vector4(r.x, r.y, r.x + r.w, r.y + r.h));
      rapidDirs.push(new THREE.Vector2(r.dirX, r.dirY));
    } else {
      rapidRects.push(new THREE.Vector4(-9999, -9999, -9998, -9998));
      rapidDirs.push(new THREE.Vector2(1, 0));
    }
  }
  const rampRects: THREE.Vector4[] = [
    new THREE.Vector4(wp.ramps[0].x, wp.ramps[0].y - 16, wp.ramps[0].x + wp.ramps[0].w, wp.ramps[0].y + wp.ramps[0].h + 16),
    new THREE.Vector4(wp.ramps[1].x, wp.ramps[1].y - 16, wp.ramps[1].x + wp.ramps[1].w, wp.ramps[1].y + wp.ramps[1].h + 16),
  ];

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uArenaSize: { value: new THREE.Vector2(arena.width, arena.height) },
      uBuoyBounds: { value: new THREE.Vector4(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY) },
      uLeftDock: { value: new THREE.Vector4(leftDock.x, leftDock.y, leftDock.x + leftDock.w, leftDock.y + leftDock.h) },
      uRightDock: { value: new THREE.Vector4(rightDock.x, rightDock.y, rightDock.x + rightDock.w, rightDock.y + rightDock.h) },
      uWaterfallPool: { value: new THREE.Vector4(pool.x, pool.y, pool.x + pool.w, pool.dropEdgeY) },
      uRamps: { value: rampRects },
      uRapids: { value: rapidRects },
      uRapidDirs: { value: rapidDirs },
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
      uniform vec4 uWaterfallPool;
      uniform vec4 uRamps[2];
      uniform vec4 uRapids[2];
      uniform vec2 uRapidDirs[2];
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

      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      float hash1(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash1(i);
        float b = hash1(i + vec2(1.0, 0.0));
        float c = hash1(i + vec2(0.0, 1.0));
        float d = hash1(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 3; i++) {
          v += amp * vnoise(p);
          p = p * 2.03 + vec2(13.7, 7.1);
          amp *= 0.5;
        }
        return v;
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

        // Distance to docks, buoys, breakwater walls, waterfall terrace cliff & ramp flanks!
        float dDock = min(boxSdf(xz, uLeftDock), boxSdf(xz, uRightDock));
        float dWaterfall = boxSdf(xz, uWaterfallPool);
        float dRamp = min(boxSdf(xz, uRamps[0]), boxSdf(xz, uRamps[1]));
        float dObs = min(dWaterfall, dRamp);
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

        // Analytical multi-harmonic surface normal
        float eps = 2.4;
        float h0 = waveHeight(xz, uTime);
        float hx = waveHeight(xz + vec2(eps, 0.0), uTime);
        float hz = waveHeight(xz + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((h0 - hx) * 0.38, 1.0, (h0 - hz) * 0.38));

        // Jewel-like tropical resort lagoon bathymetry
        vec3 deepCol = vec3(0.03, 0.38, 0.66);
        vec3 midCol = vec3(0.06, 0.58, 0.78);
        vec3 shallowCol = vec3(0.22, 0.85, 0.84);
        vec3 sandGlow = vec3(0.56, 0.89, 0.79);

        float shallowMix = 1.0 - smoothstep(0.0, 120.0, max(0.0, dShore));
        float ultraShallow = 1.0 - smoothstep(0.0, 38.0, max(0.0, dShore));
        vec3 col = mix(deepCol, midCol, clamp(distCenter * 0.58 + 0.28, 0.0, 1.0));
        col = mix(col, shallowCol, shallowMix * 0.72);
        col = mix(col, sandGlow, ultraShallow * 0.28);

        float shoreAO = 1.0 - smoothstep(0.0, 14.0, max(0.0, dShore));
        col *= 1.0 - shoreAO * 0.22;

        // Deeper ocean sapphire outside the floating buoy perimeter
        float outX = max(uBuoyBounds.x - xz.x, xz.x - uBuoyBounds.z);
        float outY = max(uBuoyBounds.y - xz.y, xz.y - uBuoyBounds.w);
        float outDist = max(outX, outY);
        float oobMask = smoothstep(-2.0, 22.0, outDist);
        col = mix(col, vec3(0.025, 0.28, 0.54), oobMask * 0.42);

        // Dual-layer counter-drifting Voronoi sunlight caustics
        vec2 cUv1 = xz * 0.0115 + vec2(uTime * 0.09, -uTime * 0.06);
        vec2 cUv2 = xz * 0.0165 + vec2(-uTime * 0.07, uTime * 0.08);
        float c1 = voronoiCaustic(cUv1, uTime);
        float c2 = voronoiCaustic(cUv2, uTime * 1.15);
        float caustics = c1 * 0.62 + c2 * 0.38;
        vec3 causticTint = mix(vec3(0.45, 0.95, 1.0), vec3(0.96, 1.0, 0.86), c1 * c2);
        col += causticTint * caustics * (0.14 + 0.16 * shallowMix) * (1.0 - oobMask * 0.35);

        // --- NATURAL EXPRESS RAPID STREAMS (Integrated natively into the lagoon ocean!) ---
        float rapidFoamTotal = 0.0;
        float rapidMaskTotal = 0.0;
        for (int i = 0; i < 2; i++) {
          vec4 rb = uRapids[i];
          if (rb.z < -9000.0) continue;
          vec2 rCenter = 0.5 * (rb.xy + rb.zw);
          vec2 rHalf = 0.5 * (rb.zw - rb.xy);
          // Organic gently meandering stream centerlines (breaks boxy rectangle edges!)
          float meander = sin(xz.x * 0.011 + float(i) * 2.1) * 9.0 + cos(xz.x * 0.023) * 4.0;
          vec2 rel = vec2(xz.x - rCenter.x, xz.y - (rCenter.y + meander));
          // Tapered capsule/stream envelope: soft entry & exit feathers + organic width ripple
          float alongNorm = abs(rel.x) / max(1.0, rHalf.x);
          float endFade = 1.0 - smoothstep(0.76, 1.04, alongNorm);
          float acrossNorm = abs(rel.y) / max(1.0, rHalf.y * (0.94 + 0.08 * sin(xz.x * 0.019 + float(i))));
          float bankFade = 1.0 - smoothstep(0.68, 1.05, acrossNorm);
          float streamMask = endFade * bankFade;
          if (streamMask > 0.004) {
            rapidMaskTotal = max(rapidMaskTotal, streamMask);
            float dir = uRapidDirs[i].x; // +1 Eastbound, -1 Westbound
            float flowX = rel.x * dir;
            float flowY = rel.y;

            // Luminous glacial-aquamarine swift-current core + sunlit shallow riverbed tint!
            vec3 streamCore = vec3(0.14, 0.78, 0.89);
            vec3 streamBright = vec3(0.46, 0.94, 0.96);
            float coreBand = 1.0 - smoothstep(0.0, 0.78, acrossNorm);
            col = mix(col, mix(streamCore, streamBright, coreBand * 0.45), streamMask * 0.62);

            // Fast directional stretched caustics racing along the stream!
            vec2 fastCaustUv = vec2(flowX * 0.0085 - uTime * 3.1, flowY * 0.026);
            float fCaust = voronoiCaustic(fastCaustUv, uTime * 3.4);
            col += vec3(0.76, 1.0, 0.98) * fCaust * streamMask * 0.3;

            // Multi-layered braided whitewater foam ribbons (domain-warped FBM stretched 6:1 along flow!)
            float warp = fbm(vec2(flowX * 0.012 - uTime * 3.8, flowY * 0.042)) * 18.0;
            float streakA = fbm(vec2(flowX * 0.009 - uTime * 5.4, (flowY + warp) * 0.085));
            float streakB = fbm(vec2(flowX * 0.015 - uTime * 7.2, (flowY - warp * 0.6) * 0.13));
            float ribbons = smoothstep(0.54, 0.80, streakA) * 0.72 + smoothstep(0.59, 0.84, streakB) * 0.52;

            // Sleek natural V-shaped standing-wave current crests (tip leads forward along flow, wings trail back!)
            float vDist = flowX + abs(flowY) * 1.15 - uTime * 460.0;
            float waveCrest = smoothstep(0.58, 0.95, sin(vDist * 0.068)) * (1.0 - smoothstep(0.55, 0.96, acrossNorm));
            float crestNoise = 0.55 + 0.45 * vnoise(vec2(flowX * 0.025 - uTime * 3.5, flowY * 0.055));
            float naturalChevrons = waveCrest * crestNoise * 0.56;

            // Turbulent frothy edge eddies along the stream banks
            float bankEdge = smoothstep(0.52, 0.88, acrossNorm) * bankFade;
            float bankFroth = bankEdge * smoothstep(0.44, 0.74, fbm(vec2(flowX * 0.018 - uTime * 2.9, flowY * 0.07)));

            // Perturb surface normal along the swift ripples for realistic specular sparkle!
            N = normalize(N + vec3(-dir * waveCrest * 0.22, 0.0, sin(flowY * 0.12) * streamMask * 0.14));

            float localFoam = clamp((ribbons * 0.72 + naturalChevrons + bankFroth * 0.85) * streamMask, 0.0, 0.92);
            rapidFoamTotal = max(rapidFoamTotal, localFoam);
          }
        }

        // --- WATERFALL PLUNGE BASIN: Churning Aerated Turquoise & Radiating Surf Rings! ---
        float wfCenterX = 0.5 * (uWaterfallPool.x + uWaterfallPool.z);
        float wfHalfW = 0.5 * (uWaterfallPool.z - uWaterfallPool.x);
        float wfSplashZ = uWaterfallPool.w + 46.0;
        float wfDx = max(0.0, abs(xz.x - wfCenterX) - (wfHalfW - 18.0));
        float wfDz = xz.y - wfSplashZ;
        float wfDist = length(vec2(wfDx, max(0.0, wfDz)));
        float wfPlungeMask = (1.0 - smoothstep(0.0, 175.0, wfDist)) * smoothstep(-36.0, 12.0, wfDz);
        float wfBoilFoam = 0.0;
        if (wfPlungeMask > 0.005) {
          // Luminous oxygenated aquamarine plunge-pool glow!
          col = mix(col, vec3(0.24, 0.88, 0.94), wfPlungeMask * 0.68);
          // Roaring froth right at the waterfall impact line
          float impactBand = (1.0 - smoothstep(0.0, 48.0, wfDist)) * smoothstep(-26.0, 10.0, wfDz);
          float boilNoise = fbm(vec2(xz.x * 0.048, xz.y * 0.045 - uTime * 4.2));
          // Expanding scalloped whitewater surf rings radiating south into the basin!
          float ringWave = sin(wfDist * 0.16 - uTime * 5.6 + boilNoise * 3.2);
          float surfRings = smoothstep(0.36, 0.84, ringWave) * (1.0 - smoothstep(18.0, 165.0, wfDist)) * smoothstep(-8.0, 20.0, wfDz);
          wfBoilFoam = clamp(impactBand * (0.76 + 0.35 * boilNoise) + surfRings * 0.72, 0.0, 0.97);
        }

        // Wave-facet sky Fresnel + sunlit specular sparkle glints!
        vec3 V = normalize(vec3(0.0, 0.74, 0.67));
        vec3 L = normalize(vec3(-0.34, 0.84, 0.42));
        vec3 H = normalize(L + V);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        col = mix(col, vec3(0.58, 0.91, 1.0), fresnel * 0.24);

        float spec = pow(max(dot(N, H), 0.0), 64.0);
        float fineSparkle = pow(max(dot(N, H), 0.0), 160.0) * (0.5 + 0.5 * sin(xz.x * 0.12 - xz.y * 0.09 + uTime * 4.5));
        col += vec3(1.0, 0.99, 0.92) * (spec * (0.28 + rapidMaskTotal * 0.25) + fineSparkle * (0.55 + rapidMaskTotal * 0.4));

        // Organic scalloped double-band breaking surf foam hugging every dock, breakwater, cliff & buoy!
        float jitter = sin(xz.x * 0.055 + xz.y * 0.045 + uTime * 1.4) * 3.2
                     + cos(xz.x * 0.11 - xz.y * 0.09 - uTime * 1.9) * 1.6;
        float dFoam = dShore + jitter;
        float contactFoam = 1.0 - smoothstep(0.0, 7.5, max(0.0, dFoam));
        float waveBand1 = (1.0 - smoothstep(3.0, 26.0, max(0.0, dShore))) *
          smoothstep(0.32, 0.82, sin(dFoam * 0.34 - uTime * 3.1));
        float waveBand2 = (1.0 - smoothstep(14.0, 38.0, max(0.0, dShore))) *
          smoothstep(0.52, 0.92, sin(dFoam * 0.24 - uTime * 2.2 + 1.8));
        float shoreFoam = clamp(contactFoam * 0.92 + waveBand1 * 0.58 + waveBand2 * 0.28, 0.0, 1.0);

        float totalFoam = clamp(max(max(shoreFoam, rapidFoamTotal), wfBoilFoam), 0.0, 1.0);
        col = mix(col, vec3(0.95, 0.995, 1.0), totalFoam);

        float alpha = mix(0.86, 0.72, shallowMix) + totalFoam * 0.14 + rapidMaskTotal * 0.06;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

// -----------------------------------------------------------------------------
// Custom Optical GLSL Shaders for Elevated Waterfall Pool, Pouring Falls,
// Volumetric Spray Mist & Anti-Gravity Upward Rapid Flumes!
// -----------------------------------------------------------------------------

function createUpperPoolWaterMaterial(pool: WaterfallPoolZone): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPoolBounds: { value: new THREE.Vector4(pool.x, pool.y, pool.x + pool.w, pool.dropEdgeY) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Gentle southward wave ripples accelerating as water approaches the waterfall lip!
        float lipProx = smoothstep(0.6, 1.0, 1.0 - uv.y);
        float w = sin(wp.x * 0.03 + uTime * 2.4) * 0.6 + cos(wp.z * 0.045 - uTime * 3.4) * 0.7;
        wp.y += w * (1.0 - lipProx * 0.55) - lipProx * lipProx * 2.8;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uPoolBounds;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float hash1(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x),
          mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.04 + vec2(7.3, 11.9);
          a *= 0.5;
        }
        return v;
      }
      float voronoiCaustic(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = 0.5 + 0.42 * sin(t * 1.1 + 6.2831 * hash2(n + g));
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) { md2 = md; md = d; } else if (d < md2) { md2 = d; }
          }
        }
        return smoothstep(0.24, 0.0, sqrt(md2) - sqrt(md));
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        float southFrac = clamp((xz.y - uPoolBounds.y) / max(1.0, uPoolBounds.w - uPoolBounds.y), 0.0, 1.0);
        float edgeX = min(xz.x - uPoolBounds.x, uPoolBounds.z - xz.x);
        float edgeNorth = xz.y - uPoolBounds.y;

        // Luminous infinity-pool turquoise shallow-to-crystal-aqua gradient
        vec3 deepAqua = vec3(0.07, 0.62, 0.80);
        vec3 brightTurq = vec3(0.22, 0.86, 0.90);
        vec3 lipCyan = vec3(0.42, 0.93, 0.97);
        vec3 col = mix(deepAqua, brightTurq, 0.35 + 0.45 * southFrac);
        col = mix(col, lipCyan, smoothstep(0.72, 1.0, southFrac) * 0.55);

        // Drifting southward Voronoi sunlight caustics (accelerating near the falls!)
        float flowShift = uTime * (1.2 + southFrac * 1.4);
        float c1 = voronoiCaustic(vec2(xz.x * 0.015, xz.y * 0.014 - flowShift * 0.65), uTime);
        float c2 = voronoiCaustic(vec2(xz.x * 0.022 + 3.1, xz.y * 0.020 - flowShift * 0.95), uTime * 1.2);
        col += vec3(0.68, 0.99, 0.96) * (c1 * 0.55 + c2 * 0.45) * 0.32;

        // Southward laminar foam streaks stretching as water accelerates over the falls lip!
        float streakNoise = fbm(vec2(xz.x * 0.055, xz.y * 0.018 - uTime * 2.6));
        float pullStreaks = smoothstep(0.55, 0.82, streakNoise) * smoothstep(0.22, 0.95, southFrac);

        // Gentle southward wave-crest current lines
        float southRip = smoothstep(0.64, 0.95, sin(xz.y * 0.095 - uTime * 4.4 + streakNoise * 2.2)) * smoothstep(0.15, 0.85, southFrac);

        // North rock-wall contact foam & glistening white waterfall-lip roller crest!
        float northFoam = (1.0 - smoothstep(0.0, 22.0, edgeNorth)) * (0.55 + 0.45 * vnoise(vec2(xz.x * 0.08, uTime * 1.6)));
        float lipRoller = smoothstep(0.84, 0.99, southFrac) * (0.62 + 0.38 * fbm(vec2(xz.x * 0.09, uTime * 4.2)));
        float cornerFoam = (1.0 - smoothstep(0.0, 18.0, edgeX)) * smoothstep(0.62, 0.96, southFrac) * 0.65;

        // Crisp sunlit specular sheen
        float glint = pow(max(0.0, 0.5 + 0.5 * sin(xz.x * 0.07 + xz.y * 0.05 - uTime * 3.6)), 14.0);
        col += vec3(1.0, 0.99, 0.92) * glint * 0.36;

        float foam = clamp(pullStreaks * 0.52 + southRip * 0.32 + northFoam * 0.78 + lipRoller * 0.95 + cornerFoam, 0.0, 1.0);
        col = mix(col, vec3(0.96, 1.0, 1.0), foam);

        gl_FragColor = vec4(col, clamp(0.84 + foam * 0.14, 0.0, 0.98));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/** Dual-layer realistic curved parabolic Waterfall Curtain GLSL shader (Layer 0 = aqua sheet, Layer 1 = outer spray veil). */
function createWaterfallCurtainMaterial(outerVeil: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOuterVeil: { value: outerVeil ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uOuterVeil;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float fallU = 1.0 - uv.y; // 0 at top crest -> 1 at bottom plunge
        // Subtle organic vertical ripple bulging along the falling water sheet
        float ripple = sin(pos.x * 0.065 + uTime * 4.2 - fallU * 8.0) * 2.2
                     + cos(pos.x * 0.12 - uTime * 5.8 - fallU * 11.0) * 1.1;
        pos.z += ripple * sin(fallU * 3.14159) * (1.0 + uOuterVeil * 0.45);
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOuterVeil;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      float hash1(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x),
          mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = p * 2.02 + vec2(11.3, 5.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        float fallU = 1.0 - vUv.y; // 0 = crest lip, 1 = splash base
        // Gravity-accelerated vertical stretch so water visibly accelerates downward!
        float accelV = fallU * (0.65 + 0.55 * fallU);
        float xCoord = vWorldPos.x * 0.052;

        // Multi-scale streaky water columns & cascading foam filaments (tuned for tall 1-story fall!)
        float warp = fbm(vec2(xCoord * 0.85, accelV * 3.8 - uTime * 3.2)) * 0.65;
        float n1 = fbm(vec2(xCoord * 1.45 + warp, accelV * 5.0 - uTime * 5.4));
        float n2 = fbm(vec2(xCoord * 3.1 - warp * 0.7, accelV * 8.2 - uTime * 7.6));
        float threads = smoothstep(0.42, 0.76, n1) * 0.65 + smoothstep(0.48, 0.82, n2) * 0.55;

        // Soft scalloped side edges so waterfall hugs the flanking limestone crags organically
        float sideFade = smoothstep(0.0, 0.055, vUv.x) * smoothstep(1.0, 0.945, vUv.x);

        if (uOuterVeil > 0.5) {
          // Outer sunlit lace-spray veil: airy sparkling whitewater cascades & mist droplets!
          float spray = smoothstep(0.56, 0.86, n2 * 0.65 + n1 * 0.35);
          float crestSpray = smoothstep(0.18, 0.0, fallU) * 0.65;
          float baseSpray = smoothstep(0.68, 1.0, fallU) * (0.55 + 0.45 * n1);
          float a = clamp((spray * 0.72 + crestSpray * 0.45 + baseSpray * 0.62) * sideFade, 0.0, 0.88);
          vec3 col = mix(vec3(0.78, 0.97, 1.0), vec3(1.0, 1.0, 1.0), clamp(spray + crestSpray, 0.0, 1.0));
          gl_FragColor = vec4(col, a * smoothstep(1.0, 0.92, fallU));
          return;
        }

        // Main translucent turquoise-cerulean waterfall volume
        vec3 deepWater = vec3(0.06, 0.54, 0.76);
        vec3 sunlitWater = vec3(0.26, 0.85, 0.93);
        vec3 whiteFoam = vec3(0.96, 1.0, 1.0);

        // Crest bends sunlight brightly; mid-fall shows rich deep cyan clarity; base foams into white mist!
        float crestHighlight = smoothstep(0.24, 0.0, fallU);
        float baseChurn = smoothstep(0.66, 1.0, fallU);

        vec3 col = mix(deepWater, sunlitWater, clamp(n1 * 0.85 + crestHighlight * 0.35, 0.0, 1.0));
        float foamAmt = clamp(threads * 0.78 + crestHighlight * 0.52 + baseChurn * 0.76, 0.0, 1.0);
        col = mix(col, whiteFoam, foamAmt);

        // Warm tropical sunlight specular glancing off the curved cascade crest
        vec3 V = normalize(vec3(0.0, 0.72, 0.69));
        vec3 L = normalize(vec3(-0.32, 0.84, 0.44));
        vec3 N = normalize(vNormalW);
        float spec = pow(max(dot(N, normalize(L + V)), 0.0), 32.0);
        col += vec3(1.0, 0.99, 0.92) * spec * 0.35;

        float alpha = clamp((0.68 + foamAmt * 0.28) * sideFade, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Volumetric billowing whitewater mist & spray plume shader along the waterfall splashdown base (zero hard edges!). */
function createWaterfallMistMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      float hash1(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x),
          mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.05 + vec2(9.1, 3.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Soft elliptical billowing vapor envelope (feathers cleanly to 0 at every edge)
        float edgeX = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float edgeY = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float puff1 = fbm(vec2(vUv.x * 11.0 + uTime * 0.45, vUv.y * 3.8 - uTime * 1.85));
        float puff2 = fbm(vec2(vUv.x * 18.0 - uTime * 0.65, vUv.y * 5.2 - uTime * 2.55));
        float cloud = smoothstep(0.28, 0.78, puff1 * 0.62 + puff2 * 0.38);
        vec3 col = mix(vec3(0.76, 0.97, 1.0), vec3(1.0, 1.0, 1.0), clamp(vUv.y * 0.6 + cloud * 0.55, 0.0, 1.0));
        float alpha = cloud * edgeX * edgeY * 0.72;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Custom GLSL Anti-Gravity Upward Rapid Flume shader: crystal-aqua water, uphill-racing foam ribbons & hydro V-waves! */
function createUpwardRapidMaterial(ramp: RapidRampZone): THREE.ShaderMaterial {
  const uphillSign = ramp.side === 'left' ? 1.0 : -1.0;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uUphillSign: { value: uphillSign },
      uRampLen: { value: ramp.w },
      uRampWidth: { value: ramp.h },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uUphillSign;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float along = (uUphillSign > 0.0 ? uv.x : (1.0 - uv.x));
        // Lively uphill-rushing standing waves rippling smoothly up the curved water slope!
        float swell = sin(along * 22.0 - uTime * 9.5 + sin(uv.y * 6.2831) * 0.7) * 1.55
                    + cos(along * 38.0 - uTime * 13.0 + uv.y * 9.0) * 0.75;
        float endCalm = smoothstep(0.0, 0.1, along) * smoothstep(1.0, 0.9, along);
        pos.y += swell * endCalm;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uUphillSign;
      uniform float uRampLen;
      uniform float uRampWidth;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float hash1(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x),
          mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p = p * 2.04 + vec2(5.1, 13.7);
          a *= 0.5;
        }
        return v;
      }
      float voronoiCaustic(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = 0.5 + 0.42 * sin(t * 1.4 + 6.2831 * hash2(n + g));
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) { md2 = md; md = d; } else if (d < md2) { md2 = d; }
          }
        }
        return smoothstep(0.25, 0.0, sqrt(md2) - sqrt(md));
      }

      void main() {
        // along: 0 = lower lagoon intake mouth -> 1 = crest joining upper waterfall pool!
        float along = (uUphillSign > 0.0 ? vUv.x : (1.0 - vUv.x));
        float across = (vUv.y - 0.5) * 2.0; // -1..+1 across flume width
        float absAcross = abs(across);

        // Luminous backlit turquoise-to-electric-aqua canyon water gradient
        vec3 edgeDeep = vec3(0.05, 0.56, 0.78);
        vec3 coreAqua = vec3(0.18, 0.84, 0.93);
        vec3 crestGlow = vec3(0.38, 0.94, 0.98);
        vec3 col = mix(edgeDeep, coreAqua, 1.0 - absAcross * 0.58);
        col = mix(col, crestGlow, along * 0.32);

        // Stretched uphill-racing Voronoi optical caustics!
        float caust = voronoiCaustic(vec2(along * 4.5 - uTime * 2.6, across * 2.8), uTime * 2.2);
        col += vec3(0.75, 1.0, 0.98) * caust * 0.34;

        // Domain-warped braided whitewater ribbons surging UPHILL against gravity!
        float px = along * uRampLen;
        float py = across * uRampWidth * 0.5;
        float warp = fbm(vec2(px * 0.015 - uTime * 3.4, py * 0.045)) * 16.0;
        float streak1 = fbm(vec2(px * 0.012 - uTime * 4.8, (py + warp) * 0.075));
        float streak2 = fbm(vec2(px * 0.020 - uTime * 6.4, (py - warp * 0.5) * 0.11));
        float ribbons = smoothstep(0.50, 0.80, streak1) * 0.72 + smoothstep(0.56, 0.84, streak2) * 0.52;

        // Crisp organic uphill V-shaped hydro-jet standing waves (tip leads uphill, wings sweep back!)
        float vPhase = px + abs(py) * 1.05 - uTime * 320.0;
        float vWave = smoothstep(0.56, 0.96, sin(vPhase * 0.075)) * (1.0 - smoothstep(0.55, 0.95, absAcross));
        float vMod = 0.58 + 0.42 * vnoise(vec2(px * 0.025 - uTime * 3.8, py * 0.05));
        float standingWaves = vWave * vMod * 0.68;

        // Thick aerated white foam collars hugging both canyon rock walls + bubbling entry intake!
        float wallFoam = smoothstep(0.72, 0.98, absAcross) * (0.65 + 0.35 * fbm(vec2(px * 0.03 - uTime * 4.2, py * 0.08)));
        float intakeBoil = smoothstep(0.16, 0.0, along) * (0.42 + 0.45 * fbm(vec2(px * 0.04 - uTime * 3.5, py * 0.06)));

        // Overhead tropical sunlight sparkle across uphill ripples
        vec3 V = normalize(vec3(0.0, 0.74, 0.67));
        vec3 L = normalize(vec3(-0.34, 0.84, 0.42));
        vec3 N = normalize(vNormalW + vec3(-uUphillSign * vWave * 0.25, 0.0, across * 0.15));
        float spec = pow(max(dot(N, normalize(L + V)), 0.0), 48.0);
        col += vec3(1.0, 0.99, 0.92) * spec * 0.42;

        float foam = clamp(ribbons * 0.62 + standingWaves + wallFoam * 0.9 + intakeBoil * 0.65, 0.0, 1.0);
        col = mix(col, vec3(0.96, 1.0, 1.0), foam);

        // Seamless soft feather at bottom lagoon intake & top pool merge!
        float endAlpha = smoothstep(0.0, 0.06, along) * smoothstep(1.0, 0.94, along);
        float alpha = clamp((0.84 + foam * 0.14) * (0.65 + 0.35 * endAlpha), 0.0, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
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
  private readonly animatedShaders: THREE.ShaderMaterial[] = [];
  private readonly scratchObj = new THREE.Object3D();
  private readonly detail: DetailMaterialSet;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;
    this.detail = createDetailMaterials({ woodSeed: 417 });
    this.disposables.push(...this.detail.disposables);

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
      this.buildStartingDock(dock, dynamicNodes);
    }

    // --- 4. Four-Sided Floating Buoy Boundary Line ---
    this.buildBuoyPerimeter(arena, dynamicNodes);

    // --- 5. Long Stone Reef Breakwater Walls, Sea Reefs & Maritime Channel Buoys ---
    const rockTex = makeRockTexture();
    this.disposables.push(rockTex);
    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      if (obs.prop === 'sea-wall') {
        this.buildBreakwaterWall(obs);
      } else if (obs.prop === 'sea-reef') {
        this.buildSeaReef(obs);
      } else if (obs.prop === 'sea-buoy') {
        this.buildChannelBuoy(obs, dynamicNodes);
      } else if (obs.prop === 'sea-float') {
        this.buildFloatingUmbrellaIsland(obs, dynamicNodes);
      }
    }

    // --- 5b. Hand-Sculpted North Waterfall Cliff & Terrace, Canyon Upward Rapid Flumes & Submerged Riverbed Rapids! ---
    if (wp.waterfallPool && wp.ramps.length >= 2) {
      this.buildWaterfallTerrace(wp.waterfallPool, [wp.ramps[0], wp.ramps[1]], rockTex, dynamicNodes);
    }
    for (const ramp of wp.ramps) {
      this.buildRapidRamp(ramp, rockTex, dynamicNodes);
    }
    for (const rapid of wp.rapids) {
      this.buildExpressRapidDecor(rapid, dynamicNodes);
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

  private flushKit(kit: DetailKit, parent: THREE.Object3D, opts?: { castShadow?: boolean; receiveShadow?: boolean }): THREE.Mesh[] {
    return kit.flush(parent, this.detail.mats, (g) => this.disposables.push(g), opts);
  }

  private buildStartingDock(
    dock: NonNullable<ArenaMap['waterpark']>['docks'][number],
    dynamicNodes: THREE.Object3D[]
  ): void {
    const isLeft = dock.side === 0;
    const teamHex = isLeft ? 0xf25c54 : 0x3b8beb;
    const topY = dock.surfaceHeight;
    const cz = dock.y + dock.h * 0.5;

    const dockGroup = new THREE.Group();
    this.root.add(dockGroup);

    const kit = new DetailKit();
    const { backX, s } = addPier(kit, dock, teamHex, TROPICAL_PIER);

    // Life-ring station on the back rail, cooler, rope coil and a resting gull on a corner pile
    addLifebuoy(kit, trs(backX + s * 6, topY + 13, cz, 0, Math.PI / 2, 0), { radius: 9.5, tube: 2.8, band: teamHex });
    addCooler(kit, trs(backX + s * 26, topY, dock.y + 40, 0, isLeft ? 0.25 : -0.25, 0), teamHex);
    addRopeCoil(kit, backX + s * 26, topY, dock.y + dock.h - 44, { radius: 9, thick: 1.5, turns: 4 });
    // Spare paddle leaning on the railing
    const paddleZ = dock.y + dock.h * 0.62;
    const pa = new THREE.Vector3(backX + s * 7, topY + 1, paddleZ - 16);
    const pb = new THREE.Vector3(backX + s * 7, topY + 36, paddleZ + 2);
    kit.add('wood', new THREE.CylinderGeometry(0.9, 0.9, 1, 6), spanMatrix(pa, pb), 0x3d4b57);
    const pdir = new THREE.Vector3().subVectors(pb, pa).normalize();
    for (const end of [pa, pb]) {
      kit.add('gloss', new THREE.BoxGeometry(6, 1, 1.2), spanMatrix(end.clone().addScaledVector(pdir, -5.5), end.clone().addScaledVector(pdir, 5.5)), teamHex);
    }
    const gullZ = dock.y + 9;
    addSeagull(kit, trs(dock.side === 0 ? dock.x + dock.w - 7 : dock.x + 7, topY + 15 + 3.6, gullZ, 0, isLeft ? Math.PI : 0, 0), 0.9);
    this.flushKit(kit, dockGroup);

    // Team pennant flagpoles on the back corners (flags flutter dynamically)
    const poleKit = new DetailKit();
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.quadraticCurveTo(18, -2, 36, -7);
    flagShape.quadraticCurveTo(18, -12, 0, -17);
    flagShape.closePath();
    const flagGeo = this.trackGeo(new THREE.ShapeGeometry(flagShape, 8));
    const flagMat = this.trackMat(new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.7, side: THREE.DoubleSide }));
    for (const endZ of [dock.y + 16, dock.y + dock.h - 16]) {
      const px = backX + s * 8;
      poleKit.add('metal', new THREE.CylinderGeometry(1.4, 1.9, 74, 8), trs(px, topY + 37, endZ), 0xf4f1ea);
      poleKit.add('metal', new THREE.CylinderGeometry(3.2, 3.6, 3, 10), trs(px, topY + 1.5, endZ), 0x8f969b);
      poleKit.add('gloss', new THREE.SphereGeometry(2.6, 10, 8), trs(px, topY + 75, endZ), 0xf6c344);
      poleKit.add('rope', new THREE.CylinderGeometry(0.3, 0.3, 70, 4), trs(px + 1.8, topY + 38, endZ), 0xe8e0cc);
      const flag = new THREE.Mesh(flagGeo, flagMat);
      const baseRotY = isLeft ? 0.15 : Math.PI - 0.15;
      flag.position.set(px, topY + 71, endZ);
      flag.rotation.y = baseRotY;
      flag.castShadow = true;
      dockGroup.add(flag);
      dynamicNodes.push(flag);
      this.flagMeshes.push({ mesh: flag, phase: endZ * 0.03 + dock.side * 1.7, baseRotY });
    }
    this.flushKit(poleKit, dockGroup);
  }

  private buildBuoyPerimeter(arena: ArenaMap, dynamicNodes: THREE.Object3D[]): void {
    const b = getWaterParkBuoyBounds(arena);
    const ropeTex = makeStripeCanvasTexture('#f5e8c6', '#d9c79c', 24);
    this.disposables.push(ropeTex);
    const ropeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf2e3bd, map: ropeTex, roughness: 0.9 }));

    // Floating braided perimeter rope along all 4 sides
    const addRope = (x1: number, z1: number, x2: number, z2: number) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const geo = this.trackGeo(new THREE.CylinderGeometry(1.6, 1.6, len, 8));
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (len / 6));
      const mesh = new THREE.Mesh(geo, ropeMat);
      mesh.position.set((x1 + x2) * 0.5, 1.6, (z1 + z2) * 0.5);
      if (Math.abs(x2 - x1) > Math.abs(z2 - z1)) mesh.rotation.z = Math.PI / 2;
      else mesh.rotation.x = Math.PI / 2;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };
    addRope(b.minX, b.minY, b.maxX, b.minY);
    addRope(b.minX, b.maxY, b.maxX, b.maxY);
    addRope(b.minX, b.minY, b.minX, b.maxY);
    addRope(b.maxX, b.minY, b.maxX, b.maxY);

    // Ribbed oval lane-line floats in one InstancedMesh (orange / white alternating)
    const coords: Array<{ x: number; z: number; phase: number; vertical: boolean; orange: boolean }> = [];
    const step = 30;
    let idx = 0;
    for (let x = b.minX + step; x <= b.maxX - step * 0.5; x += step) {
      coords.push({ x, z: b.minY, phase: idx * 0.6, vertical: false, orange: idx % 3 !== 0 });
      coords.push({ x, z: b.maxY, phase: idx * 0.6 + 1.2, vertical: false, orange: idx % 3 !== 1 });
      idx++;
    }
    for (let z = b.minY + step; z <= b.maxY - step * 0.5; z += step) {
      coords.push({ x: b.minX, z, phase: idx * 0.6, vertical: true, orange: idx % 3 !== 0 });
      coords.push({ x: b.maxX, z, phase: idx * 0.6 + 1.4, vertical: true, orange: idx % 3 !== 1 });
      idx++;
    }
    const floatGeo = this.trackGeo(makeLaneFloatGeometry(4.6, 7));
    const floatMat = this.trackMat(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.02 }));
    const inst = new THREE.InstancedMesh(floatGeo, floatMat, coords.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const orange = new THREE.Color(0xff6a26);
    const white = new THREE.Color(0xfbf8f0);
    for (let i = 0; i < coords.length; i++) inst.setColorAt(i, coords[i].orange ? orange : white);
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.root.add(inst);
    dynamicNodes.push(inst);
    this.laneFloats.push({ mesh: inst, coords });

    // Four navigation marker buoys at the corners
    const corners: [number, number][] = [
      [b.minX, b.minY],
      [b.maxX, b.minY],
      [b.minX, b.maxY],
      [b.maxX, b.maxY],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      const g = new THREE.Group();
      g.position.set(cx, 2, cz);
      const kit = new DetailKit();
      addMarkerBuoy(kit, { body: 0xff5a26, band: 0xfff8e7, scale: 0.9, heightScale: 0.85, topMark: i % 2 === 0 ? 'sphere' : 'cone' });
      this.flushKit(kit, g);
      this.root.add(g);
      dynamicNodes.push(g);
      this.bobbingBuoys.push({ group: g, baseY: 2, phase: i * 1.55 });
    }
  }

  /** Sea stack: terraced, weathered limestone pillar on a basalt plinth with tide-line algae, barnacles, corals & a gull. */
  private buildSeaReef(obs: RectObstacle): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;
    const seed = Math.round(cx * 17 + cz * 31);
    const rand = mulberry32(seed);

    const group = new THREE.Group();
    this.root.add(group);
    const kit = new DetailKit();
    const lime = rockColorFn(LIMESTONE, { waterY: 0, moss: 0.65, seed });
    const basalt = rockColorFn(BASALT, { waterY: 0, moss: 0.2, seed: seed + 3 });

    addRock(kit, seed, cx, -8, cz, r * 1.02, 16, r * 0.98, rand() * 6, basalt, { detail: 8, jag: 0.28, flatBase: -0.4 });
    const top = addRock(kit, seed + 1, cx - r * 0.06, 22, cz - r * 0.04, r * 0.6, 36, r * 0.56, rand() * 6, lime, {
      detail: 10,
      jag: 0.22,
      strata: 0.75,
      strataFreq: 3.2,
      flatTop: 0.35,
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + rand() * 0.6;
      const dist = r * (0.5 + rand() * 0.25);
      const br = r * (0.26 + rand() * 0.14);
      addRock(kit, seed + 10 + i, cx + Math.cos(ang) * dist, 2 + rand() * 6, cz + Math.sin(ang) * dist, br, br * (0.7 + rand() * 0.5), br, rand() * 6, i % 2 ? lime : basalt, {
        detail: 6,
        jag: 0.3,
        strata: 0.3,
        facets: 7,
        facetDepth: 0.74,
      });
    }
    // Vegetation crowning the stack
    addShrub(kit, top.x, top.y - 4, top.z, 9, seed + 41, 0x3f8a3a);
    for (let i = 0; i < 4; i++) {
      const a = rand() * Math.PI * 2;
      addGrassTuft(kit, top.x + Math.cos(a) * 9, top.y - 6 - rand() * 4, top.z + Math.sin(a) * 9, 9, seed + 50 + i, 0x7aa84a);
    }
    // Tide-line corals and a starfish
    const coralCols = [0xff6b81, 0xffb347, 0xb983ff, 0x2ec4b6];
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + rand();
      addCoral(kit, cx + Math.cos(a) * r * 0.86, -6, cz + Math.sin(a) * r * 0.86, 11 + rand() * 6, seed + 60 + i, coralCols[i % coralCols.length]);
    }
    const starM = trs(cx + r * 0.62, 6, cz + r * 0.5, -0.9, 0.5, 0.2);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      kit.add('paint', new THREE.ConeGeometry(2.4, 8, 6), new THREE.Matrix4().multiplyMatrices(starM, trs(-Math.sin(a) * 3.4, Math.cos(a) * 3.4, 0, 0, 0, a, 1, 1, 0.55)), 0xff7a59);
    }
    if (rand() > 0.35) addSeagull(kit, trs(top.x, top.y - 1.5, top.z, 0, rand() * 6, 0), 1);
    this.flushKit(kit, group);
    this.occlusionFader.addBox(group, obs, 64);
  }

  private buildChannelBuoy(obs: RectObstacle, dynamicNodes: THREE.Object3D[]): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;

    const group = new THREE.Group();
    group.position.set(cx, 2, cz);
    this.root.add(group);
    dynamicNodes.push(group);

    const beaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffec85, emissive: 0xffa629, emissiveIntensity: 1.4, roughness: 0.2, vertexColors: true })
    );
    beaconMat.userData.fadeOwned = true;

    const kit = new DetailKit();
    addMarkerBuoy(kit, { body: 0xe6483d, band: 0xfff8eb, scale: (r * 0.96) / 13.5, heightScale: 1.5, topMark: 'cone' });
    // Brass bell hanging inside the lattice
    kit.add('metal', new THREE.ConeGeometry(6, 9, 14, 1, true), trs(0, 33, 0), 0xd9a63c);
    kit.add('metal', new THREE.SphereGeometry(1.6, 8, 6), trs(0, 28.5, 0), 0xb8862d);
    const meshes = this.flushKit(kit, group);
    for (const m of meshes) if (m.material === this.detail.mats.glow) m.material = beaconMat;

    this.bobbingBuoys.push({ group, baseY: 2, phase: cx * 0.013 + cz * 0.017, beacon: beaconMat });
    this.occlusionFader.addBox(group, obs, 68);
  }

  /** Inflatable umbrella island: striped bumper tube, round plank deck, parasol, towel & drink. */
  private buildFloatingUmbrellaIsland(obs: RectObstacle, dynamicNodes: THREE.Object3D[]): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;
    const isLeft = cx < this.arena.width * 0.5;
    const rand = mulberry32(Math.round(cx * 7 + cz * 3));

    const group = new THREE.Group();
    group.position.set(cx, 2, cz);
    this.root.add(group);
    dynamicNodes.push(group);

    const ringStripeTex = makeStripeCanvasTexture(isLeft ? '#ff6b57' : '#2bb8e8', '#fff8ec', 12);
    this.disposables.push(ringStripeTex);
    const tubeMat = this.trackMat(new THREE.MeshStandardMaterial({ map: ringStripeTex, roughness: 0.22, metalness: 0.02 }));
    const tube = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(r * 0.76, r * 0.24, 16, 40)).rotateX(Math.PI / 2), tubeMat);
    tube.position.y = r * 0.16;
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);

    const kit = new DetailKit();
    // Valve and a perimeter grab-line clipped around the tube's outer equator
    kit.add('gloss', new THREE.CylinderGeometry(1.4, 1.6, 2.4, 8), trs(r * 0.76, r * 0.16 + r * 0.23, 0), 0xffffff);
    kit.add('rope', new THREE.TorusGeometry(r * 1.005, 0.65, 6, 64), trs(0, r * 0.17, 0, Math.PI / 2, 0, 0), 0x22313d);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      kit.add('paint', new THREE.BoxGeometry(2.2, 3.2, 3.2), trs(Math.cos(a) * r * 0.99, r * 0.17, Math.sin(a) * r * 0.99, 0, -a, 0), 0x22313d);
    }
    // Round plank deck
    const R = r * 0.62;
    const pitch = 6.2;
    const tones = [0xd2a273, 0xc99566, 0xdcb083];
    for (let z = -R + pitch * 0.5; z < R; z += pitch) {
      const len = 2 * Math.sqrt(Math.max(0, R * R - z * z));
      if (len < 4) continue;
      kit.add('wood', new RoundedBoxGeometry(len, 2.6, pitch - 0.9, 1, 0.5), trs(0, 9.2, z), tones[Math.floor(rand() * tones.length)]);
    }
    kit.add('wood', new THREE.CylinderGeometry(R + 1.5, R + 2, 5, 28), trs(0, 6, 0), 0x8f6a46);
    kit.add('wood', new THREE.TorusGeometry(R + 1, 1.3, 6, 32), trs(0, 10.4, 0, Math.PI / 2, 0, 0), 0xb08055);
    // Parasol, towel, drink, flip-flops
    addParasol(kit, trs(0, 10, 0), {
      radius: r * 0.92,
      height: 46,
      colorA: isLeft ? 0xff9f1c : 0x2ec4b6,
      colorB: 0xfffaf0,
      panels: 8,
      tilt: isLeft ? 0.1 : -0.1,
    });
    kit.add('fabric', new THREE.BoxGeometry(14, 0.7, 24), trs(isLeft ? 10 : -10, 10.9, 4, 0, isLeft ? 0.3 : -0.3, 0), isLeft ? 0x4cc9f0 : 0xff8fab);
    kit.add('glass', new THREE.CylinderGeometry(1.8, 1.4, 5, 10), trs(isLeft ? -12 : 12, 13, -8), 0xffd6a5);
    kit.add('paint', new THREE.CylinderGeometry(0.3, 0.3, 6, 4), trs(isLeft ? -11.4 : 11.4, 16, -8, 0, 0, 0.3), 0xff4d6d);
    kit.add('gloss', new THREE.SphereGeometry(1.6, 8, 6), trs(isLeft ? -12 : 12, 15.2, -8.3), 0xffe066);
    for (const fz of [-1, 1]) kit.add('rubber', new RoundedBoxGeometry(3.6, 0.8, 9, 1, 0.4), trs(isLeft ? -4 + fz * 2.6 : 4 + fz * 2.6, 10.9, 14, 0, fz * 0.15, 0), 0xff5d8f);
    addLifebuoy(kit, trs(isLeft ? -r * 0.34 : r * 0.34, 12, -r * 0.24, Math.PI / 2, 0, 0), { radius: 6.6, tube: 2.1, band: 0xff4d4f });
    this.flushKit(kit, group);

    this.bobbingBuoys.push({ group, baseY: 2, phase: cx * 0.015 + cz * 0.012 });
    this.occlusionFader.addBox(group, obs, 66);
  }

  /**
   * Rubble-mound breakwater (`sea-wall`): a long armour-stone core topped with stacked angular
   * boulders, wet tide band, mossy crowns, corals at the toes and harbour marker posts at each end.
   */
  private buildBreakwaterWall(obs: RectObstacle): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const horizontal = obs.w >= obs.h;
    const length = horizontal ? obs.w : obs.h;
    const thickness = horizontal ? obs.h : obs.w;
    const seed = Math.round(cx * 23 + cz * 41);
    const rand = mulberry32(seed);

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    if (!horizontal) group.rotation.y = Math.PI / 2;
    this.root.add(group);

    const kit = new DetailKit();
    const lime = rockColorFn(LIMESTONE, { waterY: 0, moss: 0.4, seed });
    const basalt = rockColorFn(BASALT, { waterY: 0, moss: 0.1, seed: seed + 7 });
    const sand = rockColorFn(SANDSTONE, { waterY: 0, moss: 0.3, seed: seed + 13 });
    const pals = [lime, lime, sand, basalt];

    // Submerged core mound
    addRock(kit, seed, 0, -2, 0, length * 0.52, 14, thickness * 0.55, 0, basalt, { detail: 12, jag: 0.12, flatTop: 0.6, flatBase: -0.5 });
    // Armour stones: two staggered rows along the crest + toe stones at the waterline
    const count = Math.max(6, Math.round(length / 24));
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      const t = u * 2 - 1;
      const profile = 0.55 + 0.45 * Math.pow(Math.cos(t * Math.PI * 0.5), 0.8);
      const sx = t * (length * 0.5 - 16) + (rand() - 0.5) * 8;
      const rad = 14 + rand() * 7;
      const hh = (16 + rand() * 10) * profile;
      addRock(kit, seed + 100 + i, sx, 8 + hh * 0.55, (i % 2 ? 1 : -1) * thickness * 0.12 + (rand() - 0.5) * 5, rad, hh, rad * 0.82, rand() * 6, pals[i % pals.length], {
        detail: 6,
        jag: 0.22,
        flatTop: 0.35,
        facets: 9,
        facetDepth: 0.7,
      }, (rand() - 0.5) * 0.3);
      for (const side of [-1, 1]) {
        const tr = 9 + rand() * 5;
        addRock(kit, seed + 200 + i * 2 + (side > 0 ? 1 : 0), sx + (rand() - 0.5) * 12, 1.5, side * (thickness * 0.4 + rand() * 4), tr, 6 + rand() * 5, tr * 0.85, rand() * 6, basalt, {
          detail: 4,
          jag: 0.3,
          facets: 7,
          facetDepth: 0.72,
        }, side * 0.25);
      }
    }
    // Mossy crest tufts
    for (let i = 0; i < Math.round(length / 40); i++) {
      addGrassTuft(kit, (rand() - 0.5) * length * 0.7, 24 + rand() * 8, (rand() - 0.5) * thickness * 0.3, 8, seed + 300 + i, 0x86a84a);
    }
    // Toe corals & starfish
    const coralCols = [0xff6b81, 0xffbe3b, 0x2ec4b6];
    for (const endSign of [-1, 1]) {
      const ex = endSign * (length * 0.5 - 12);
      for (let b = 0; b < 2; b++) {
        addCoral(kit, ex - endSign * b * 14, -5, (b ? 1 : -1) * thickness * 0.5, 12, seed + 400 + b + (endSign > 0 ? 10 : 0), coralCols[(b + (endSign > 0 ? 1 : 0)) % 3]);
      }
      // Harbour marker post: weathered pile, rope wrap, lamp cage, gull on one of them
      const px = ex + endSign * 6;
      kit.add('wood', new THREE.CylinderGeometry(4.6, 5.4, 60, 12, 8), trs(px, 4, 0, 0, 0, -endSign * 0.06), pileColorFn(0x7c654f, seed));
      kit.add('rope', new THREE.TorusGeometry(5.2, 1.2, 6, 16), trs(px + endSign * 0.6, 18, 0, Math.PI / 2, 0, 0), 0xe2cfa2);
      kit.add('rope', new THREE.TorusGeometry(5.1, 1.1, 6, 16), trs(px + endSign * 0.7, 20.4, 0, Math.PI / 2, 0, 0), 0xe2cfa2);
      kit.add('metal', new THREE.CylinderGeometry(3.6, 3.6, 1.6, 10), trs(px + endSign * 2, 34.5, 0), 0x2d3439);
      kit.add('glow', new THREE.SphereGeometry(3, 10, 8), trs(px + endSign * 2, 37.4, 0), 0xffffff);
      kit.add('metal', new THREE.ConeGeometry(3.8, 3, 10), trs(px + endSign * 2, 41, 0), endSign > 0 ? 0x2e9d55 : 0xd2382c);
      if (endSign > 0 && rand() > 0.3) addSeagull(kit, trs(px + endSign * 2, 42.4, 0, 0, Math.PI * 0.5, 0), 0.85);
    }
    this.flushKit(kit, group);
    this.occlusionFader.addBox(group, obs, 58);
  }

  private buildResortBackdrop(arena: ArenaMap, plankTex: THREE.CanvasTexture, dynamicNodes: THREE.Object3D[]): void {
    const { width: w, height: h } = arena;
    const promZ = -124;
    const promY = 26;
    const frontZ = promZ + 62; // south face of the promenade seawall
    const rand = mulberry32(9071);

    const promDeckTex = plankTex.clone();
    promDeckTex.needsUpdate = true;
    promDeckTex.repeat.set(Math.max(8, w / 120), 2);
    this.disposables.push(promDeckTex);
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: promDeckTex, color: 0xe7c49a, roughness: 0.8 }));

    // Boardwalk deck slab
    const boardwalk = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(w + 560, 20, 176, 2, 4)), deckMat);
    boardwalk.position.set(w * 0.5, promY - 10, promZ - 26);
    boardwalk.receiveShadow = true;
    this.root.add(boardwalk);

    const kit = new DetailKit();
    const x0 = -280;
    const x1 = w + 280;
    // Cut-stone seawall: staggered ashlar courses with weathered tide band
    const stone = rockColorFn(SANDSTONE, { waterY: 0, moss: 0, seed: 77, tide: 9 });
    const courseH = 11;
    for (let row = 0; row < 3; row++) {
      const y = -8 + row * courseH + courseH * 0.5;
      let x = x0 + (row % 2 ? 0 : -18);
      while (x < x1) {
        const bw = 34 + rand() * 16;
        kit.add('rock', new RoundedBoxGeometry(bw - 1.2, courseH - 1.2, 10, 1, 1.2), trs(x + bw * 0.5, y, frontZ - 4 + (rand() - 0.5) * 0.8), stone);
        x += bw;
      }
    }
    // Coping stones
    for (let x = x0; x < x1; x += 30) {
      kit.add('rock', new RoundedBoxGeometry(29, 5, 16, 1, 1.4), trs(x + 15, promY + 0.5, frontZ - 6), (p, n, out) => {
        out.setHex(0xeadcc4).multiplyScalar(0.92 + vnoise3(p.x * 0.05, 0, p.z * 0.05, 5) * 0.12);
        if (n.y < 0) out.multiplyScalar(0.8);
      });
    }
    // Promenade railing: posts + top rail + two cable rails
    const railZ = frontZ - 10;
    for (let x = x0 + 10; x < x1; x += 34) {
      kit.add('metal', new THREE.CylinderGeometry(1.2, 1.4, 22, 8), trs(x, promY + 14, railZ), 0xe8ecef);
    }
    kit.add('metal', new THREE.CylinderGeometry(1.6, 1.6, x1 - x0, 8), trs((x0 + x1) * 0.5, promY + 25, railZ, 0, 0, Math.PI / 2), 0xe8ecef);
    for (const ry of [promY + 11, promY + 17]) {
      kit.add('metal', new THREE.CylinderGeometry(0.4, 0.4, x1 - x0, 4), trs((x0 + x1) * 0.5, ry, railZ, 0, 0, Math.PI / 2), 0xbfc6cb);
    }
    // Lamp posts along the rail
    for (let x = w * 0.05; x < w; x += w * 0.15) addLampPost(kit, x, promY, railZ - 8, 50);

    // Lifeguard station at centre-north
    addLifeguardTower(kit, w * 0.5, promY, promZ - 18, { wall: 0xf3ead8, trim: 0xffffff, roof: 0xe24a3b });

    // Two big slide complexes with stair towers and supported tubes
    const buildWaterSlide = (baseX: number, dirSign: -1 | 1, color: number, stripe: number) => {
      const tz = promZ - 46;
      addSlideTower(kit, baseX, promY, tz, { height: 108, size: 34, canopy: color, canopy2: 0xffffff });
      addWaterSlide(
        kit,
        [
          new THREE.Vector3(baseX + dirSign * 14, promY + 110, tz + 10),
          new THREE.Vector3(baseX + dirSign * 62, promY + 96, tz + 4),
          new THREE.Vector3(baseX + dirSign * 80, promY + 74, tz + 40),
          new THREE.Vector3(baseX + dirSign * 34, promY + 52, tz + 64),
          new THREE.Vector3(baseX + dirSign * 30, promY + 30, tz + 24),
          new THREE.Vector3(baseX + dirSign * 76, promY + 14, tz + 50),
          new THREE.Vector3(baseX + dirSign * 104, 8, promZ + 70),
          new THREE.Vector3(baseX + dirSign * 108, 2, promZ + 86),
        ],
        { color, radius: 12, groundY: promY, stripe }
      );

      const splashMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe8ffff, transparent: true, opacity: 0.72, depthWrite: false }));
      const splash = new THREE.Mesh(this.trackGeo(new THREE.RingGeometry(10, 26, 32)).rotateX(-Math.PI / 2), splashMat);
      splash.position.set(baseX + dirSign * 110, 2.2, promZ + 92);
      this.root.add(splash);
      dynamicNodes.push(splash);
      this.slideSplashes.push({ mesh: splash, phase: dirSign > 0 ? 0 : 1.7, baseScale: 1 });
    };
    buildWaterSlide(w * 0.22, 1, 0xf05a3c, 0xffd166);
    buildWaterSlide(w * 0.78, -1, 0xf6b51c, 0xffffff);

    // Parasols with pairs of loungers along the front row
    const sets: Array<[number, number, number, number]> = [
      [w * 0.07, 0xe5483d, 0x4cc9f0, 0xfff4e6],
      [w * 0.36, 0x2479db, 0xffd166, 0xf6fbff],
      [w * 0.64, 0xe5483d, 0x52e5a8, 0xfff4e6],
      [w * 0.93, 0x2479db, 0xff8fab, 0xf6fbff],
    ];
    for (const [sx, canopy, towel, cushion] of sets) {
      const z = promZ + 16;
      addParasol(kit, trs(sx, promY, z), { radius: 34, height: 58, colorA: canopy, colorB: 0xf7ead0, panels: 10, base: true });
      addLounger(kit, trs(sx - 18, promY, z + 6, 0, 0.12, 0), { frame: 0xf5f5f5, cushion, towel });
      addLounger(kit, trs(sx + 18, promY, z + 6, 0, -0.12, 0), { frame: 0xf5f5f5, cushion, towel: rand() > 0.5 ? undefined : towel });
      kit.add('wood', new THREE.CylinderGeometry(5, 5, 1.4, 16), trs(sx, promY + 12, z + 20), 0xc59a6a);
      kit.add('metal', new THREE.CylinderGeometry(0.8, 0.8, 11, 6), trs(sx, promY + 5.5, z + 20), 0xdcdcdc);
      kit.add('glass', new THREE.CylinderGeometry(1.4, 1.1, 4, 8), trs(sx + 2, promY + 14.6, z + 20), 0xffc8a2);
    }

    // Snack kiosk, surfboard rack, planters and beach balls
    addKiosk(kit, w * 0.36, promY, promZ - 70, { body: 0xfff3df, stripeA: 0xe5483d, stripeB: 0xffffff });
    const boardCols = [0x4cc9f0, 0xffd166, 0xff6b6b, 0x52e5a8];
    for (let i = 0; i < 4; i++) {
      addSurfboard(kit, trs(w * 0.36 + 34 + i * 8, promY + 22, promZ - 66, -0.25, 0, 0.04 * (i - 1.5)), boardCols[i]);
    }
    kit.add('wood', new THREE.BoxGeometry(40, 3, 4), trs(w * 0.36 + 46, promY + 14, promZ - 61), 0x8a6240);
    for (const px of [w * 0.3, w * 0.7, w * 0.12, w * 0.88]) {
      kit.add('paint', new THREE.CylinderGeometry(10, 8, 12, 14), trs(px, promY + 6, promZ - 4), 0xd9cbb3);
      addShrub(kit, px, promY + 11, promZ - 4, 10, Math.round(px), 0x3f8a3a);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        kit.add('gloss', new THREE.SphereGeometry(1.6, 6, 5), trs(px + Math.cos(a) * 7, promY + 19 + rand() * 4, promZ - 4 + Math.sin(a) * 7), k % 2 ? 0xff5d8f : 0xffd23f);
      }
    }
    addBeachBall(kit, w * 0.47, promY, promZ + 30, 5, 1);
    addBeachBall(kit, w * 0.58, promY, promZ - 40, 4.4, 2);
    // Gulls perched on the railing
    for (const gx of [w * 0.15, w * 0.55, w * 0.83]) addSeagull(kit, trs(gx, promY + 26.4, railZ, 0, rand() * 6, 0), 0.8);
    this.flushKit(kit, this.root);

    // Swaying palms (trunks static, crowns dynamic)
    const palmKit = new DetailKit();
    const palmXs = [-85, w * 0.14, w * 0.44, w * 0.56, w * 0.86, w + 85];
    for (let i = 0; i < palmXs.length; i++) {
      const px = palmXs[i];
      const pz = promZ - 24 + (i % 2) * 18;
      const top = addPalmTrunk(palmKit, new THREE.Vector3(px, promY, pz), {
        height: 84 + rand() * 14,
        lean: 14 + rand() * 12,
        leanAngle: (i % 2 === 0 ? 0 : Math.PI) + (rand() - 0.5) * 0.8,
        seed: 300 + i,
      });
      this.addPalmCrown(top, 900 + i, 1, dynamicNodes, i * 1.15);
    }
    this.flushKit(palmKit, this.root);

    // Swim platforms moored outside the west/east buoy lines
    for (const side of [-1, 1]) {
      const fx = side < 0 ? -155 : w + 155;
      for (const fz of [h * 0.22, h * 0.78]) {
        const raft = new THREE.Group();
        raft.position.set(fx, 2, fz);
        const rk = new DetailKit();
        for (let k = 0; k < 9; k++) {
          rk.add('wood', new RoundedBoxGeometry(72, 2.6, 7.2, 1, 0.5), trs(0, 5, -32 + k * 8), [0xd2a273, 0xc99566, 0xdcb083][k % 3]);
        }
        for (const dx of [-30, 30]) for (const dz of [-30, 30]) rk.add('gloss', new THREE.CylinderGeometry(7, 7, 10, 14), trs(dx, -1, dz), 0x2f9fd8);
        for (const dz of [-6, 6]) {
          rk.add('metal', new THREE.TorusGeometry(6, 0.8, 6, 12, Math.PI), trs(side * -36, 6, dz, 0, Math.PI / 2, 0), 0xd6dde2);
        }
        addLifebuoy(rk, trs(10, 7.8, 8, Math.PI / 2, 0, 0), { radius: 9, tube: 3, band: side < 0 ? 0xea4e3d : 0x1ca8c4 });
        this.flushKit(rk, raft);
        this.root.add(raft);
        dynamicNodes.push(raft);
        this.bobbingBuoys.push({ group: raft, baseY: 2, phase: fz * 0.01 + side });
      }
    }
  }

  private addPalmCrown(top: THREE.Vector3, seed: number, size: number, dynamicNodes: THREE.Object3D[], phase: number): void {
    const crown = new THREE.Group();
    crown.position.copy(top);
    const ck = new DetailKit();
    buildPalmCrown(ck, seed, size);
    this.flushKit(ck, crown);
    this.root.add(crown);
    dynamicNodes.push(crown);
    this.palmTops.push({ group: crown, phase });
  }

  /**
   * Waterfall cliff terrace: a continuous ridge of terraced limestone buttresses with dark wet
   * basalt behind the falls, vegetated crest (shrubs, grasses, palms), and the GLSL pool, falls & mist.
   */
  private buildWaterfallTerrace(
    pool: WaterfallPoolZone,
    ramps: [RapidRampZone, RapidRampZone],
    rockTex: THREE.CanvasTexture,
    dynamicNodes: THREE.Object3D[]
  ): void {
    const g = new THREE.Group();
    this.root.add(g);

    const elev = pool.elevation;
    const cx = pool.x + pool.w * 0.5;
    const cz = pool.y + pool.h * 0.5;
    const rand = mulberry32(4179);

    const cliffTex = rockTex.clone();
    cliffTex.needsUpdate = true;
    cliffTex.repeat.set(Math.max(4, pool.w / 100), 1.6);
    this.disposables.push(cliffTex);
    const wetBasaltMat = this.trackMat(new THREE.MeshStandardMaterial({ map: cliffTex, color: 0x34403f, roughness: 0.34, metalness: 0.1 }));
    const poolBedMat = this.trackMat(new THREE.MeshStandardMaterial({ map: cliffTex, color: 0x3ea8b6, roughness: 0.65, metalness: 0.04 }));

    const kit = new DetailKit();
    const lime = rockColorFn(LIMESTONE, { waterY: 0, moss: 0.75, seed: 11 });
    const basalt = rockColorFn(BASALT, { waterY: 0, moss: 0.15, seed: 12 });
    const riverStone = rockColorFn({ ...BASALT, base: 0x6f7f7c, light: 0xa7b3ad }, { waterY: elev, moss: 0, seed: 13, tide: 0 });

    // 1. Wet basalt substructure behind the curtain
    const underCliff = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(pool.w + 8, elev + 2, pool.h - 4, 2, 8)), wetBasaltMat);
    underCliff.position.set(cx, elev * 0.5 - 10, cz - 4);
    underCliff.castShadow = true;
    underCliff.receiveShadow = true;
    g.add(underCliff);
    const cragCount = Math.max(8, Math.round(pool.w / 50));
    for (let i = 0; i < cragCount; i++) {
      const u = (i + 0.5) / cragCount;
      const sx = pool.x + 14 + u * (pool.w - 28);
      const hh = elev * (0.4 + rand() * 0.06);
      addRock(kit, 700 + i, sx, elev * 0.45 - 8, pool.dropEdgeY - 8 + (rand() - 0.5) * 6, 30 + rand() * 12, hh, 16 + rand() * 6, rand() * 6, basalt, {
        detail: 6,
        jag: 0.3,
        strata: 0.5,
      });
    }

    // Pool bed with smooth river stones under the translucent upper pool
    const poolBed = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(pool.w + 2, pool.h + 4)), poolBedMat);
    poolBed.rotation.x = -Math.PI / 2;
    poolBed.position.set(cx, elev - 8, cz);
    poolBed.receiveShadow = true;
    g.add(poolBed);
    for (let i = 0; i < 26; i++) {
      const rr = 6 + rand() * 12;
      addRock(kit, 800 + i, pool.x + 30 + rand() * (pool.w - 60), elev - 9, pool.y + 26 + rand() * (pool.h - 110), rr, 2.4 + rand() * 1.4, rr * (0.6 + rand() * 0.4), rand() * 6, riverStone, {
        detail: 3,
        jag: 0.15,
      });
    }

    // 2. North ridge: overlapping terraced buttresses following the pool & ramp crest heights
    const [leftRamp, rightRamp] = ramps;
    const ridgeLeft = leftRamp.x - 20;
    const ridgeRight = rightRamp.x + rightRamp.w + 20;
    const ridgeSpan = ridgeRight - ridgeLeft;
    const count = Math.max(16, Math.round(ridgeSpan / 52));
    const crest: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0.5 : i / (count - 1);
      const sx = ridgeLeft + u * ridgeSpan + (rand() - 0.5) * 12;
      const onPool = sx >= pool.x - 24 && sx <= pool.x + pool.w + 24;
      const baseElev = onPool ? elev : Math.max(18, getRampElevationAt(sx < cx ? leftRamp : rightRamp, sx));
      const hh = baseElev + 22 + (onPool ? 14 : 6) * Math.sin(u * Math.PI) + rand() * 14;
      const top = addRock(kit, 900 + i, sx, hh * 0.5 - 4, pool.y - 22 + (rand() - 0.5) * 10, 34 + rand() * 16, hh * 0.56, 24 + rand() * 8, rand() * 6, lime, {
        detail: 9,
        jag: 0.2,
        strata: 0.8,
        strataFreq: 3 + rand() * 1.5,
        flatTop: 0.55,
      });
      crest.push(top);
      // Lower foot boulders in front of the ridge where it meets the ramps
      if (!onPool) {
        addRock(kit, 1000 + i, sx + (rand() - 0.5) * 20, 4, pool.y + 2 + rand() * 8, 16 + rand() * 8, 10 + rand() * 6, 14, rand() * 6, basalt, { detail: 4, jag: 0.35 });
      }
    }
    // Crest vegetation
    for (let i = 0; i < crest.length; i++) {
      const c = crest[i];
      if (i % 2 === 0) addShrub(kit, c.x + (rand() - 0.5) * 12, c.y - 5, c.z - 6, 10 + rand() * 6, 1100 + i, i % 4 === 0 ? 0x4c8f3a : 0x3a7d39);
      for (let k = 0; k < 3; k++) {
        addGrassTuft(kit, c.x + (rand() - 0.5) * 30, c.y - 4 - rand() * 3, c.z + (rand() - 0.5) * 16, 10 + rand() * 6, 1200 + i * 3 + k, 0x78a648);
      }
    }
    // Ferns spilling over the pool's north rim
    for (let i = 0; i < 12; i++) {
      const fx = pool.x + 30 + (i / 11) * (pool.w - 60) + (rand() - 0.5) * 20;
      const geo = makeFrondGeometry(rand, { length: 26 + rand() * 10, width: 11, droop: 1.2, base: 0x2f7a33, tip: 0x8fc25a, leaflets: 14 });
      kit.add('foliage', geo, trs(fx, elev + 18 + rand() * 10, pool.y - 6, 0, Math.PI / 2 + (rand() - 0.5) * 0.8, 0.2, 1, 1, 1, 'YXZ'));
    }

    // 3. Promontory crags flanking the falls lips with lantern posts
    for (const side of [-1, 1]) {
      const px = side < 0 ? pool.x - 16 : pool.x + pool.w + 16;
      const pz = pool.dropEdgeY - 10;
      addRock(kit, 1300 + side, px + side * 6, elev * 0.25, pz + 8, 34, elev * 0.4, 32, rand() * 6, basalt, { detail: 7, jag: 0.25, strata: 0.4 });
      const top = addRock(kit, 1310 + side, px, (elev + 30) * 0.5 - 4, pz - 6, 26, (elev + 30) * 0.55, 24, rand() * 6, lime, {
        detail: 9,
        jag: 0.2,
        strata: 0.85,
        strataFreq: 3.5,
        flatTop: 0.5,
      });
      addRock(kit, 1320 + side, px + side * 18, (elev + 10) * 0.45, pz - 18, 22, (elev + 10) * 0.5, 18, rand() * 6, lime, { detail: 7, jag: 0.25, strata: 0.7 });
      addShrub(kit, top.x, top.y - 4, top.z, 11, 1330 + side, 0x3f8a3a);
      for (let b = 0; b < 3; b++) {
        addCoral(kit, px + side * (18 + b * 6), -4, pz + 26 - b * 6, 12, 1340 + b + side, b % 2 === 0 ? 0xff6b81 : 0x2ec4b6);
      }
      const postX = px + side * 10;
      const postZ = pz - 18;
      kit.add('wood', new THREE.CylinderGeometry(4.2, 5, 40, 10, 6), trs(postX, elev + 16, postZ, 0, 0, -side * 0.05), pileColorFn(0x7c654f, 9));
      kit.add('rope', new THREE.TorusGeometry(4.9, 1.2, 6, 14), trs(postX, elev + 22, postZ, Math.PI / 2, 0, 0), 0xe2cfa2);
      kit.add('metal', new THREE.CylinderGeometry(3.4, 3.4, 1.4, 10), trs(postX, elev + 36.6, postZ), 0x2d3439);
      kit.add('glow', new THREE.SphereGeometry(3.6, 10, 8), trs(postX, elev + 40, postZ), 0xffffff);
      kit.add('metal', new THREE.ConeGeometry(4.4, 3.4, 10), trs(postX, elev + 44.5, postZ), 0x2d3439);
    }
    this.flushKit(kit, g);

    // Two palms rising from the ridge shoulders above the ramps
    const palmKit = new DetailKit();
    for (const [i, ramp] of ramps.entries()) {
      const px = ramp.side === 'left' ? ramp.x + ramp.w * 0.55 : ramp.x + ramp.w * 0.45;
      const baseY = getRampElevationAt(ramp, px) + 26;
      const top = addPalmTrunk(palmKit, new THREE.Vector3(px, baseY, ramp.y - 34), {
        height: 72,
        lean: 18,
        leanAngle: ramp.side === 'left' ? -Math.PI * 0.75 : -Math.PI * 0.25,
        seed: 520 + i,
      });
      this.addPalmCrown(top, 940 + i, 0.9, dynamicNodes, 2.3 + i);
    }
    this.flushKit(palmKit, g);

    // 4. Upper pool surface
    const upperPoolMat = this.trackMat(createUpperPoolWaterMaterial(pool));
    this.animatedShaders.push(upperPoolMat);
    const upperWaterGeo = this.trackGeo(new THREE.PlaneGeometry(pool.w + 6, pool.h + 10, 36, 18));
    upperWaterGeo.rotateX(-Math.PI / 2);
    const upperWaterMesh = new THREE.Mesh(upperWaterGeo, upperPoolMat);
    upperWaterMesh.position.set(cx, elev, cz + 2);
    upperWaterMesh.renderOrder = 3;
    g.add(upperWaterMesh);
    dynamicNodes.push(upperWaterMesh);

    // 5. Dual-layer parabolic waterfall curtain
    const buildFallGeo = (zOutOffset: number, yDropExtra: number) => {
      const geo = new THREE.PlaneGeometry(pool.w + 4, elev + yDropExtra, 48, 26);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const hSpan = elev + yDropExtra;
      for (let i = 0; i < posAttr.count; i++) {
        const localY = posAttr.getY(i);
        const u = 1 - (localY + hSpan * 0.5) / hSpan;
        const bulgeZ = zOutOffset + Math.sin(u * Math.PI * 0.52) * 46 + u * u * 14;
        posAttr.setY(i, elev - u * u * (elev + 5) - u * 3.0);
        posAttr.setZ(i, bulgeZ);
      }
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };
    const innerFallMat = this.trackMat(createWaterfallCurtainMaterial(false));
    this.animatedShaders.push(innerFallMat);
    const innerFall = new THREE.Mesh(buildFallGeo(0, 10), innerFallMat);
    innerFall.position.set(cx, 0, pool.dropEdgeY + 2);
    innerFall.renderOrder = 4;
    g.add(innerFall);
    dynamicNodes.push(innerFall);
    const outerVeilMat = this.trackMat(createWaterfallCurtainMaterial(true));
    this.animatedShaders.push(outerVeilMat);
    const outerVeil = new THREE.Mesh(buildFallGeo(7.0, 12), outerVeilMat);
    outerVeil.position.set(cx, 0, pool.dropEdgeY + 2);
    outerVeil.renderOrder = 5;
    g.add(outerVeil);
    dynamicNodes.push(outerVeil);

    // 6. Mist plumes
    const mistMat = this.trackMat(createWaterfallMistMaterial());
    this.animatedShaders.push(mistMat);
    for (let layer = 0; layer < 2; layer++) {
      const mistPlane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(pool.w + 54, 52 + layer * 14)), mistMat);
      mistPlane.position.set(cx, 18 + layer * 6, pool.dropEdgeY + 50 + layer * 12);
      mistPlane.rotation.x = -0.56 - layer * 0.2;
      mistPlane.renderOrder = 6 + layer;
      g.add(mistPlane);
      dynamicNodes.push(mistPlane);
    }
  }

  /**
   * Uphill rapid flume: sculpted riverbed, a smooth sloped basalt foundation (kept below the bed so
   * nothing pokes through the translucent water), terraced canyon banks and hydro-entry lantern posts.
   */
  private buildRapidRamp(ramp: RapidRampZone, rockTex: THREE.CanvasTexture, dynamicNodes: THREE.Object3D[]): void {
    const g = new THREE.Group();
    this.root.add(g);

    const cx = ramp.x + ramp.w * 0.5;
    const cz = ramp.y + ramp.h * 0.5;
    const rand = mulberry32(ramp.side === 'left' ? 5113 : 5279);

    const bankTex = rockTex.clone();
    bankTex.needsUpdate = true;
    bankTex.repeat.set(Math.max(2.5, ramp.w / 85), 1.4);
    this.disposables.push(bankTex);
    const wetBasaltMat = this.trackMat(new THREE.MeshStandardMaterial({ map: bankTex, color: 0x34403f, roughness: 0.42, metalness: 0.08 }));
    const bedStoneMat = this.trackMat(new THREE.MeshStandardMaterial({ map: bankTex, color: 0x4aa3a8, roughness: 0.62, metalness: 0.04 }));
    const aquaGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa5f3fc, emissive: 0x06b6d4, emissiveIntensity: 1.35, roughness: 0.2 })
    );

    const buildCurveSurface = (yOffset: number, extraW: number, segX: number, segZ: number) => {
      const geo = new THREE.PlaneGeometry(ramp.w + extraW, ramp.h + 4, segX, segZ);
      geo.rotateX(-Math.PI / 2);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const lx = posAttr.getX(i);
        const lz = posAttr.getZ(i);
        const across = lz / Math.max(1, ramp.h * 0.5);
        const dish = yOffset < 0 ? -(1 - across * across) * 3.5 : 0;
        posAttr.setY(i, getRampElevationAt(ramp, cx + lx) + yOffset + dish);
      }
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };

    const bedMesh = new THREE.Mesh(buildCurveSurface(-6.5, 6, 28, 8), bedStoneMat);
    bedMesh.position.set(cx, 0, cz);
    bedMesh.receiveShadow = true;
    g.add(bedMesh);

    // Smooth sloped foundation whose top always stays under the riverbed dish
    const found = new THREE.BoxGeometry(ramp.w + 6, 1, ramp.h - 14, 32, 1, 1);
    const fp = found.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      const wx = cx + fp.getX(i);
      const topH = getRampElevationAt(ramp, Math.max(ramp.x, Math.min(ramp.x + ramp.w, wx))) - 12;
      fp.setY(i, fp.getY(i) > 0 ? Math.max(-20, topH) : -24);
    }
    found.computeVertexNormals();
    const foundation = new THREE.Mesh(this.trackGeo(found), wetBasaltMat);
    foundation.position.set(cx, 0, cz);
    foundation.receiveShadow = true;
    g.add(foundation);

    const rapidMat = this.trackMat(createUpwardRapidMaterial(ramp));
    this.animatedShaders.push(rapidMat);
    const waterMesh = new THREE.Mesh(buildCurveSurface(0.6, 14, 44, 16), rapidMat);
    waterMesh.position.set(cx, 0, cz);
    waterMesh.renderOrder = 3;
    g.add(waterMesh);
    dynamicNodes.push(waterMesh);

    // Terraced canyon banks on both sides
    const kit = new DetailKit();
    const lime = rockColorFn(LIMESTONE, { waterY: 0, moss: 0.6, seed: ramp.side === 'left' ? 21 : 22 });
    const basalt = rockColorFn(BASALT, { waterY: 0, moss: 0.1, seed: ramp.side === 'left' ? 23 : 24 });
    const bankCount = Math.max(7, Math.round(ramp.w / 34));
    for (const railSide of [-1, 1]) {
      const rzBase = railSide < 0 ? ramp.y - 11 : ramp.y + ramp.h + 11;
      for (let i = 0; i < bankCount; i++) {
        const u = bankCount === 1 ? 0.5 : i / (bankCount - 1);
        const sx = ramp.x + 10 + u * (ramp.w - 20) + (rand() - 0.5) * 8;
        const surfH = getRampElevationAt(ramp, sx);
        const rockH = surfH + 16 + rand() * 10;
        const radX = (ramp.w / bankCount) * (1.05 + rand() * 0.3);
        const top = addRock(kit, 1500 + i * 2 + (railSide > 0 ? 1 : 0) + (ramp.side === 'left' ? 0 : 100), sx, rockH * 0.45 - 4, rzBase + (rand() - 0.5) * 4, radX, rockH * 0.55, 18 + rand() * 6, rand() * 6, lime, {
          detail: 7,
          jag: 0.22,
          strata: 0.7,
          strataFreq: 3.2,
          flatTop: 0.45,
        });
        addRock(kit, 1700 + i * 2 + (railSide > 0 ? 1 : 0) + (ramp.side === 'left' ? 0 : 100), sx + (rand() - 0.5) * 10, 1.5, rzBase + railSide * 11, radX * 0.6, 7 + rand() * 4, 10, rand() * 6, basalt, { detail: 4, jag: 0.35 });
        if (rand() > 0.45) addGrassTuft(kit, top.x, top.y - 3, top.z, 8 + rand() * 4, 1900 + i * 2 + (railSide > 0 ? 1 : 0), 0x7aa84a);
      }
    }
    // Hydro-entry posts with aqua lanterns at the ramp mouth
    const mouthX = ramp.side === 'left' ? ramp.x - 4 : ramp.x + ramp.w + 4;
    for (const railSide of [-1, 1]) {
      const rz = railSide < 0 ? ramp.y - 14 : ramp.y + ramp.h + 14;
      kit.add('wood', new THREE.CylinderGeometry(5, 6, 60, 12, 8), trs(mouthX, 6, rz, 0, 0, (ramp.side === 'left' ? -1 : 1) * 0.06), pileColorFn(0x7c654f, 31));
      kit.add('rope', new THREE.TorusGeometry(5.8, 1.35, 6, 16), trs(mouthX, 20, rz, Math.PI / 2, 0, 0), 0xe2cfa2);
      kit.add('metal', new THREE.CylinderGeometry(6.2, 6.6, 3, 12), trs(mouthX, 36.5, rz), 0x2d3439);
      const orb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(5.2, 14, 10)), aquaGlowMat);
      orb.position.set(mouthX, 41.5, rz);
      g.add(orb);
    }
    this.flushKit(kit, g);
  }

  /** Submerged river cobbles under the south express streams + directional pennant bobbers at the entries. */
  private buildExpressRapidDecor(rapid: RapidCurrentZone, dynamicNodes: THREE.Object3D[]): void {
    const g = new THREE.Group();
    this.root.add(g);
    const seed = Math.round(rapid.x * 13 + rapid.y * 29);
    const rand = mulberry32(seed);

    const kit = new DetailKit();
    const cobble = rockColorFn({ ...BASALT, base: 0x6f9a9a, light: 0xb7d3cc, wet: 0x6f9a9a, algae: 0x4f7f6a }, { waterY: -40, seed });
    const count = Math.max(24, Math.round(rapid.w / 28));
    for (let i = 0; i < count; i++) {
      const px = rapid.x + 28 + rand() * (rapid.w - 56);
      const pz = rapid.y + 18 + rand() * (rapid.h - 36) + Math.sin(px * 0.011) * 8;
      const rr = 6 + rand() * 9;
      addRock(kit, seed + i, px, -20, pz, rr, 2.6 + rand() * 2.5, rr * (0.6 + rand() * 0.4), rand() * 6, cobble, { detail: 2, jag: 0.2 });
    }
    this.flushKit(kit, g, { castShadow: false });

    const entryX = rapid.dirX > 0 ? rapid.x + 14 : rapid.x + rapid.w - 14;
    const flagMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: rapid.dirX > 0 ? 0x38bdf8 : 0x2dd4bf, roughness: 0.5, side: THREE.DoubleSide })
    );
    for (const side of [-1, 1]) {
      const bobber = new THREE.Group();
      const bz = side < 0 ? rapid.y + 8 : rapid.y + rapid.h - 8;
      bobber.position.set(entryX, 1.5, bz);
      const bk = new DetailKit();
      bk.add('gloss', new THREE.SphereGeometry(5.8, 14, 10), trs(0, 0.5, 0, 0, 0, 0, 1, 0.7, 1), 0xf5f1e6);
      bk.add('gloss', new THREE.CylinderGeometry(5.9, 5.9, 1.8, 14), trs(0, 0.6, 0), rapid.dirX > 0 ? 0x38bdf8 : 0x2dd4bf);
      bk.add('metal', new THREE.CylinderGeometry(0.6, 0.7, 20, 6), trs(0, 12, 0), 0xd6dde2);
      bk.add('gloss', new THREE.SphereGeometry(1.4, 8, 6), trs(0, 22.4, 0), 0xffd166);
      this.flushKit(bk, bobber);
      const pennantShape = new THREE.Shape();
      pennantShape.moveTo(0, 0);
      pennantShape.lineTo(rapid.dirX * 15, -3.4);
      pennantShape.lineTo(0, -7.6);
      pennantShape.closePath();
      const flag = new THREE.Mesh(this.trackGeo(new THREE.ShapeGeometry(pennantShape)), flagMat);
      flag.position.y = 21;
      bobber.add(flag);
      g.add(bobber);
      dynamicNodes.push(bobber);
      this.bobbingBuoys.push({ group: bobber, baseY: 1.5, phase: entryX * 0.02 + side });
      this.flagMeshes.push({ mesh: flag, phase: entryX * 0.03 + side, baseRotY: 0 });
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

    // Animate all custom GLSL optical water shaders (upper pool, dual waterfall curtains, mist & uphill rapids!)
    for (const sh of this.animatedShaders) {
      sh.uniforms.uTime.value = time;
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
