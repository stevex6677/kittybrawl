import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import {
  evaluateWhirlpoolSurface,
  getWaterParkBuoyBounds,
  getWhirlpoolDepthScale,
  type WhirlpoolConfig,
  type WhirlpoolDuckEntity,
} from '../waterpark';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';
import {
  addBeachBall,
  addCooler,
  addKiosk,
  addLampPost,
  addLifebuoy,
  addLounger,
  addMarkerBuoy,
  addPalmTrunk,
  addParasol,
  addPier,
  addRopeCoil,
  addSeagull,
  addShrub,
  addSlideTower,
  addWaterSlide,
  buildPalmCrown,
  createDetailMaterials,
  DetailKit,
  LIMESTONE,
  makeLaneFloatGeometry,
  RIVIERA_PIER,
  rockColorFn,
  trs,
  vnoise3,
  type DetailMaterialSet,
} from './waterDetail3d';

// -----------------------------------------------------------------------------
// Procedural Textures for Sunlit Mediterranean Crystal Whirlpool Water Park
// -----------------------------------------------------------------------------

function makeDockPlankTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(819);

  g.fillStyle = '#d4a36a';
  g.fillRect(0, 0, S, S);

  const planks = 8;
  const ph = S / planks;
  const shades = ['#d9ab72', '#cfa066', '#dfb37c', '#c8975d'];
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    g.fillStyle = shades[i % shades.length];
    g.fillRect(0, y, S, ph);

    for (let k = 0; k < 24; k++) {
      const gy = y + rand() * ph;
      g.strokeStyle = k % 3 === 0 ? 'rgba(255,246,226,0.2)' : 'rgba(104,62,24,0.12)';
      g.lineWidth = 1 + rand() * 1.6;
      g.beginPath();
      g.moveTo(0, gy);
      g.bezierCurveTo(S * 0.35, gy + (rand() - 0.5) * 5, S * 0.65, gy + (rand() - 0.5) * 5, S, gy);
      g.stroke();
    }

    g.fillStyle = 'rgba(84,48,18,0.42)';
    g.fillRect(0, y + ph - 3, S, 3);
    g.fillStyle = 'rgba(255,248,230,0.28)';
    g.fillRect(0, y, S, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeMosaicPoolFloorTexture(arena: ArenaMap, wh: WhirlpoolConfig): THREE.CanvasTexture {
  const W = 1024;
  const H = 768;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(1427);

  // Sunlit resort turquoise mosaic base
  const cx = (wh.center.x / arena.width) * W;
  const cy = (wh.center.y / arena.height) * H;
  const outerPx = (wh.outerRadius / arena.width) * W;

  const grad = g.createRadialGradient(cx, cy, outerPx * 0.08, cx, cy, outerPx * 1.65);
  grad.addColorStop(0, '#042544');
  grad.addColorStop(0.24, '#084c78');
  grad.addColorStop(0.52, '#1089b4');
  grad.addColorStop(0.8, '#23bbd6');
  grad.addColorStop(1, '#31cde0');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // Subtle Mediterranean ceramic mosaic tile grid
  const tile = 16;
  for (let y = 0; y < H; y += tile) {
    for (let x = 0; x < W; x += tile) {
      const d = Math.hypot(x + tile * 0.5 - cx, y + tile * 0.5 - cy);
      if (d < outerPx * 0.22) continue;
      const tint = rand();
      g.fillStyle =
        tint > 0.72
          ? 'rgba(218, 252, 255, 0.095)'
          : tint < 0.25
            ? 'rgba(6, 56, 86, 0.095)'
            : 'rgba(130, 238, 248, 0.05)';
      g.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }
  g.strokeStyle = 'rgba(225, 253, 255, 0.09)';
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += tile) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += tile) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }

  // Concentric resort pool tile accent rings framing the whirlpool bowl
  const rings = [
    { r: outerPx * 1.0, col: 'rgba(224, 252, 255, 0.34)', lw: 5 },
    { r: (wh.midRadius / arena.width) * W, col: 'rgba(186, 248, 255, 0.26)', lw: 4 },
    { r: (wh.innerRadius / arena.width) * W, col: 'rgba(120, 232, 255, 0.32)', lw: 4 },
    { r: (wh.eyeRadius / arena.width) * W, col: 'rgba(255, 255, 255, 0.42)', lw: 4.5 },
  ];
  for (const ring of rings) {
    g.strokeStyle = ring.col;
    g.lineWidth = ring.lw;
    g.beginPath();
    g.arc(cx, cy, ring.r, 0, Math.PI * 2);
    g.stroke();
  }

  // Sunlit ivory-aqua shallows beneath docks & 4 corner umbrella islands
  const sx = W / arena.width;
  const sy = H / arena.height;
  if (arena.waterpark) {
    for (const d of arena.waterpark.docks) {
      const dcx = (d.x + d.w * 0.5) * sx;
      const dcy = (d.y + d.h * 0.5) * sy;
      const r = Math.max(d.w * sx, d.h * sy) * 0.68;
      const sg = g.createRadialGradient(dcx, dcy, r * 0.2, dcx, dcy, r);
      sg.addColorStop(0, 'rgba(245, 236, 200, 0.44)');
      sg.addColorStop(0.55, 'rgba(120, 236, 242, 0.24)');
      sg.addColorStop(1, 'rgba(30, 180, 205, 0)');
      g.fillStyle = sg;
      g.fillRect(dcx - r, dcy - r, r * 2, r * 2);
    }
  }
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    const ocx = (obs.x + obs.w * 0.5) * sx;
    const ocy = (obs.y + obs.h * 0.5) * sy;
    const r = Math.max(obs.w * sx, obs.h * sy) * 1.1;
    const rg = g.createRadialGradient(ocx, ocy, r * 0.22, ocx, ocy, r);
    rg.addColorStop(0, 'rgba(252, 242, 206, 0.48)');
    rg.addColorStop(0.55, 'rgba(116, 234, 242, 0.24)');
    rg.addColorStop(1, 'rgba(30, 180, 205, 0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(ocx, ocy, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeStripeTexture(colA: string, colB: string, stripes = 8): THREE.CanvasTexture {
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

function makeDuckWakeTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y / (h - 1)) * 2 - 1;
    const across = Math.exp(-v * v * 4.2);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const along = Math.pow(u, 1.35) * (1 - Math.pow(u, 7) * 0.65);
      const wave = 0.68 + 0.32 * Math.sin(u * 22 + v * 6);
      const a = Math.max(0, Math.min(255, Math.round(255 * across * along * wave)));
      const idx = (y * w + x) * 4;
      img.data[idx] = 242;
      img.data[idx + 1] = 253;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// -----------------------------------------------------------------------------
// Custom Sculpted 3D Funnel Water Shader (Silky Spirals, Caustics & Live Duck Foam!)
// -----------------------------------------------------------------------------

function createWhirlpoolWaterMaterial(arena: ArenaMap, wh: WhirlpoolConfig): THREE.ShaderMaterial {
  const wp = arena.waterpark!;
  const leftDock = wp.docks[0];
  const rightDock = wp.docks[1];

  const obsVecs: THREE.Vector4[] = [];
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.shape !== 'ellipse') continue;
    obsVecs.push(new THREE.Vector4(obs.x + obs.w * 0.5, obs.y + obs.h * 0.5, obs.w * 0.5, 1));
  }
  while (obsVecs.length < 6) obsVecs.push(new THREE.Vector4(-9999, -9999, 1, 0));

  const duckVecs = Array.from({ length: 4 }, () => new THREE.Vector4(-9999, -9999, 1, 0));

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSwirlPhase: { value: 0 },
      uFlowSigned: { value: 1 },
      uFlowStrength: { value: 1 },
      uDepthScale: { value: 1 },
      uWarning: { value: 0 },
      uGeyser: { value: 0 },
      uCenter: { value: new THREE.Vector2(wh.center.x, wh.center.y) },
      uRadii: { value: new THREE.Vector4(wh.outerRadius, wh.midRadius, wh.innerRadius, wh.eyeRadius) },
      uFunnelDepth: { value: wh.funnelDepth },
      uLeftDock: { value: new THREE.Vector4(leftDock.x, leftDock.y, leftDock.x + leftDock.w, leftDock.y + leftDock.h) },
      uRightDock: { value: new THREE.Vector4(rightDock.x, rightDock.y, rightDock.x + rightDock.w, rightDock.y + rightDock.h) },
      uObstacles: { value: obsVecs.slice(0, 6) },
      uDucks: { value: duckVecs },
      uAccentColor: { value: new THREE.Color(0x38ecff) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSwirlPhase;
      uniform float uFlowStrength;
      uniform float uDepthScale;
      uniform float uGeyser;
      uniform vec2 uCenter;
      uniform vec4 uRadii;
      uniform float uFunnelDepth;

      varying vec3 vWorldPos;
      varying float vFunnelU;
      varying float vRadialDist;
      varying float vWave;
      varying vec3 vNormalEst;

      float funnelHeight(vec2 xz) {
        float r = length(xz - uCenter);
        float outerR = uRadii.x;
        float u = clamp(1.0 - r / max(1.0, outerR), 0.0, 1.0);
        float depth = -uFunnelDepth * uDepthScale * pow(u, 2.25);
        // Subtle live spiral water ridges hugging the funnel wall!
        float ang = atan(xz.y - uCenter.y, xz.x - uCenter.x);
        float spiralRipple = sin(ang * 5.0 - uSwirlPhase * 4.6 + r * 0.036) * 2.2 * sin(u * 3.14159) * (0.35 + 0.65 * uFlowStrength);
        float outerWave = (sin(xz.x * 0.015 + uTime * 1.55) + cos(xz.y * 0.017 - uTime * 1.25)) * 1.45 * (1.0 - u * 0.7);
        // Dramatic central surge lift when geyser erupts!
        float geyserLift = uGeyser * exp(-r * r / (uRadii.w * uRadii.w * 1.15)) * 42.0;
        return depth + spiralRipple + outerWave + geyserLift;
      }

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float h0 = funnelHeight(wp.xz);
        float eps = 8.0;
        float hx = funnelHeight(wp.xz + vec2(eps, 0.0));
        float hz = funnelHeight(wp.xz + vec2(0.0, eps));
        vNormalEst = normalize(vec3(h0 - hx, eps, h0 - hz));

        wp.y = h0;
        vWorldPos = wp.xyz;
        vRadialDist = length(wp.xz - uCenter);
        vFunnelU = clamp(1.0 - vRadialDist / max(1.0, uRadii.x), 0.0, 1.0);
        vWave = sin(wp.x * 0.02 + uTime * 1.7) * cos(wp.z * 0.022 - uTime * 1.4);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSwirlPhase;
      uniform float uFlowSigned;
      uniform float uFlowStrength;
      uniform float uWarning;
      uniform float uGeyser;
      uniform vec2 uCenter;
      uniform vec4 uRadii;
      uniform vec4 uLeftDock;
      uniform vec4 uRightDock;
      uniform vec4 uObstacles[6];
      uniform vec4 uDucks[4];
      uniform vec3 uAccentColor;

      varying vec3 vWorldPos;
      varying float vFunnelU;
      varying float vRadialDist;
      varying float vWave;
      varying vec3 vNormalEst;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float sdBox(vec2 p, vec4 b) {
        vec2 c = (b.xy + b.zw) * 0.5;
        vec2 e = (b.zw - b.xy) * 0.5;
        vec2 q = abs(p - c) - e;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        vec2 rel = p - uCenter;
        float r = max(0.001, vRadialDist);
        float ang = atan(rel.y, rel.x);
        float outerR = uRadii.x;
        float midR = uRadii.y;
        float innerR = uRadii.z;
        float eyeR = uRadii.w;

        // 1. Rich Sunlit Mediterranean Crystal Turquoise -> Deep Sapphire Funnel Palette
        vec3 shallowAqua = vec3(0.0, 0.64, 0.80);
        vec3 midTurquoise = vec3(0.0, 0.47, 0.77);
        vec3 deepSapphire = vec3(0.015, 0.26, 0.55);
        vec3 abyssBlue = vec3(0.012, 0.13, 0.30);

        vec3 col = mix(shallowAqua, midTurquoise, smoothstep(0.0, 0.48, vFunnelU));
        col = mix(col, deepSapphire, smoothstep(0.38, 0.82, vFunnelU));
        col = mix(col, abyssBlue, smoothstep(0.76, 1.0, vFunnelU));

        // 2. Animated Sunlit Caustics dancing across the outer & mid resort pool
        vec2 cUv1 = p * 0.017 + vec2(uTime * 0.24, -uTime * 0.19);
        vec2 cUv2 = p * 0.023 + vec2(-uTime * 0.20, uTime * 0.23);
        float n1 = noise2(cUv1);
        float n2 = noise2(cUv2);
        float caustic = pow(clamp(1.0 - abs(n1 - n2) * 2.15, 0.0, 1.0), 3.4);
        col += vec3(0.30, 0.95, 1.0) * caustic * (0.21 - 0.12 * vFunnelU);

        // 3. Silky Multi-Arm Galaxy-Like Spiral Foam Ribbons (driven by integrated uSwirlPhase -> zero jump on reversal!)
        float logR = log(max(r, 24.0) / max(eyeR, 24.0));
        float spiralMask = smoothstep(outerR + 30.0, outerR * 0.86, r) * smoothstep(eyeR * 0.28, eyeR * 0.95, r);
        float twistSign = uFlowSigned >= 0.0 ? 1.0 : -1.0;

        // Primary graceful sweeping foam arms
        float armPhase1 = ang * 4.0 - uSwirlPhase * 3.1 - logR * 5.2 * twistSign;
        float arm1 = pow(max(0.0, sin(armPhase1)), 7.0);
        // Fine secondary silky foam filaments
        float armPhase2 = ang * 7.0 - uSwirlPhase * 4.8 - logR * 7.8 * twistSign;
        float arm2 = pow(max(0.0, sin(armPhase2 + n1 * 1.4)), 9.0);
        // Organic foam breakup
        float foamTex = 0.55 + 0.45 * noise2(vec2(ang * 4.0 - uSwirlPhase * 2.0, r * 0.04));
        float swirlFoam = (arm1 * 0.52 + arm2 * 0.34) * foamTex * spiralMask * (0.36 + 0.64 * uFlowStrength);

        // 4. Crisp Translucent Directional Current Arcs in the Mid-Ring (readable CW/CCW & Reversal cue!)
        float midBand = exp(-pow((r - midR) / 92.0, 2.0));
        float flowStream = pow(max(0.0, sin(ang * 8.0 - uSwirlPhase * 5.4 + sin(r * 0.03) * 0.8)), 10.0);
        float flowLine = flowStream * midBand * (0.28 + 0.55 * uFlowStrength);
        col = mix(col, mix(vec3(0.84, 0.98, 1.0), uAccentColor, 0.42), clamp(flowLine * 0.65, 0.0, 0.62));

        // 5. Glowing Vortex Eye Throat Collar & Underwater LED Glow Bleed
        float eyeRing = exp(-pow((r - eyeR * 1.04) / 22.0, 2.0));
        float eyeCore = smoothstep(eyeR * 1.15, eyeR * 0.2, r);
        float warnPulse = 0.6 + 0.4 * sin(uTime * 11.0);
        col += uAccentColor * (eyeRing * 0.48 + eyeCore * 0.22) * (1.0 + uWarning * 0.55 * warnPulse + uGeyser * 1.4);

        // Frothy swirling white vortex throat foam
        float throatFoam = exp(-pow((r - eyeR * 1.06) / 18.0, 2.0)) * (0.52 + 0.48 * sin(ang * 6.0 - uSwirlPhase * 7.2 + n2 * 2.0));
        throatFoam *= (0.35 + 0.65 * uFlowStrength) + uGeyser * 0.9;

        // 6. Shoreline White Foam Collars around Docks, Corner Umbrella Islands & Orbiting Giant Rubber Ducks!
        float dDock = min(sdBox(p, uLeftDock), sdBox(p, uRightDock));
        float shoreFoam = smoothstep(22.0, 1.0, abs(dDock)) * (0.58 + 0.32 * sin(uTime * 3.0 + dDock * 0.42));

        for (int i = 0; i < 6; i++) {
          vec4 o = uObstacles[i];
          if (o.w < 0.5) continue;
          float dObs = length(p - o.xy) - o.z;
          shoreFoam = max(shoreFoam, smoothstep(22.0, 0.0, abs(dObs)) * (0.62 + 0.28 * sin(uTime * 3.3 - dObs * 0.45)));
        }

        for (int i = 0; i < 4; i++) {
          vec4 dk = uDucks[i];
          if (dk.w < 0.5) continue;
          float dDuck = length(p - dk.xy) - dk.z;
          float duckRing = smoothstep(26.0, 0.0, abs(dDuck)) * (0.68 + 0.28 * sin(uTime * 4.2 - dDuck * 0.55));
          shoreFoam = max(shoreFoam, duckRing);
        }

        // 7. Sun Specular Fresnel Highlights on the Curved Funnel Slope!
        vec3 N = normalize(vNormalEst);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(-0.35, 0.85, 0.42));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0) * 0.85;
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        col += vec3(0.45, 0.92, 1.0) * fresnel * (0.10 + 0.16 * vFunnelU);
        col += vec3(1.0, 0.99, 0.92) * spec;

        // Composite crisp luminous foam
        float totalFoam = clamp(swirlFoam + throatFoam * 0.88 + shoreFoam * 0.92, 0.0, 1.0);
        col = mix(col, vec3(0.95, 0.995, 1.0), totalFoam);

        // Translucent outer pool showing mosaic tiles underneath, richer crystal depth down the funnel
        float alpha = mix(0.83, 0.93, smoothstep(0.1, 0.85, vFunnelU));
        alpha = max(alpha, totalFoam * 0.95);
        // Subtle window in the very center throat so the glowing underwater turbine shines right through!
        alpha = mix(alpha, 0.68, smoothstep(eyeR * 0.85, eyeR * 0.15, r) * (1.0 - uGeyser * 0.6));

        // Gentle saturation lift so the turquoise stays jewel-like after filmic tone mapping
        col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.3), 0.0);

        // Colours above are authored in display (sRGB) space: convert to linear and let three
        // re-encode for the active target, so the direct (Low/Med) and post-FX (High) paths match
        // instead of the composer double-brightening the water into a washed-out haze.
        gl_FragColor = sRGBTransferEOTF(vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 0.98)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createGeyserColumnMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float flare = 1.0 + pow(uv.y, 1.8) * 0.55 + sin(uv.y * 14.0 - uTime * 18.0) * 0.08;
        pos.x *= flare;
        pos.z *= flare;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float streak1 = sin(vUv.x * 37.699 + sin(vUv.y * 6.0 - uTime * 14.0)) * 0.5 + 0.5;
        float streak2 = sin(vUv.x * 62.83 - uTime * 6.0 + vUv.y * 12.0) * 0.5 + 0.5;
        float foam = smoothstep(0.32, 0.9, streak1 * 0.65 + streak2 * 0.45);
        vec3 baseCol = mix(vec3(0.26, 0.88, 1.0), vec3(0.96, 0.995, 1.0), foam * 0.78 + vUv.y * 0.35);
        // Subtle pastel iridescent shimmer near the upper mist crown
        vec3 prism = 0.5 + 0.5 * cos(vec3(0.0, 2.09, 4.18) + vUv.x * 6.283 + uTime * 3.0);
        baseCol = mix(baseCol, mix(vec3(1.0), prism, 0.32), smoothstep(0.55, 0.95, vUv.y) * 0.35);
        float edgeFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
        float alpha = edgeFade * (0.58 + 0.38 * foam) * uIntensity;
        gl_FragColor = sRGBTransferEOTF(vec4(clamp(baseCol, 0.0, 1.0), clamp(alpha, 0.0, 0.95)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

// -----------------------------------------------------------------------------
// Handcrafted Giant Glossy Inflatable Rubber Duck Builder
// -----------------------------------------------------------------------------

interface DuckVisualSlot {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  wakeLeft: THREE.Mesh;
  wakeRight: THREE.Mesh;
  wakeMat: THREE.MeshBasicMaterial;
  yellowMat: THREE.MeshStandardMaterial;
}

function buildGiantRubberDuck(
  variant: 0 | 1 | 2 | 3,
  radius: number,
  wakeTex: THREE.CanvasTexture,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): DuckVisualSlot {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Scale gracefully to match physical collision radius (~54 small / ~60 large)
  const s = radius / 54;

  const yellowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd60a,
      emissive: 0x3b2600,
      emissiveIntensity: 0.12,
      roughness: 0.17,
      metalness: 0.04,
    })
  );
  const wingYellowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffc600,
      roughness: 0.2,
      metalness: 0.04,
    })
  );
  const billMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff6b2b,
      roughness: 0.2,
      metalness: 0.04,
    })
  );
  const eyeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x101828,
      roughness: 0.08,
      metalness: 0.15,
    })
  );
  const glossWhiteMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );

  // Plump rounded inflatable duck torso (facing +X in local space)
  const torso = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 28, 22)), yellowMat);
  torso.scale.set(50 * s, 35 * s, 43 * s);
  torso.position.set(-2 * s, 21 * s, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Smooth inflatable seam ring along the waterline belly
  const bellyRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(42 * s, 5.2 * s, 10, 32)),
    wingYellowMat
  );
  bellyRing.rotation.x = Math.PI / 2;
  bellyRing.scale.set(1.14, 0.98, 1);
  bellyRing.position.set(-2 * s, 7 * s, 0);
  bodyPivot.add(bellyRing);

  // Cute upturned tail tuft at stern (-X)
  const tail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(16 * s, 26 * s, 16)), yellowMat);
  tail.position.set(-46 * s, 32 * s, 0);
  tail.rotation.z = 0.72;
  tail.scale.set(1, 1, 0.85);
  tail.castShadow = true;
  bodyPivot.add(tail);

  // Sculpted cute inflatable side wings nestled snugly against the body
  const wingGeo = trackGeo(new THREE.SphereGeometry(1, 18, 14));
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(wingGeo, wingYellowMat);
    wing.scale.set(27 * s, 14 * s, 10 * s);
    wing.position.set(-5 * s, 26 * s, side * 37 * s);
    wing.rotation.y = side * -0.18;
    wing.rotation.z = 0.16;
    wing.castShadow = true;
    bodyPivot.add(wing);
  }

  // Smooth neck & chubby round head positioned toward the front (+X)
  const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(18 * s, 23 * s, 22 * s, 20)), yellowMat);
  neck.position.set(23 * s, 46 * s, 0);
  neck.rotation.z = -0.14;
  neck.castShadow = true;
  bodyPivot.add(neck);

  const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(24.5 * s, 24, 20)), yellowMat);
  head.scale.set(1.04, 0.98, 1.0);
  head.position.set(27 * s, 66 * s, 0);
  head.castShadow = true;
  bodyPivot.add(head);

  // Adorable rounded double-lip coral-orange bill!
  const upperBill = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 18, 12)), billMat);
  upperBill.scale.set(18 * s, 6.2 * s, 13.5 * s);
  upperBill.position.set(50 * s, 63.5 * s, 0);
  upperBill.rotation.z = -0.08;
  upperBill.castShadow = true;
  const lowerBill = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1, 16, 10)), billMat);
  lowerBill.scale.set(15 * s, 4.6 * s, 11.2 * s);
  lowerBill.position.set(48.5 * s, 58.2 * s, 0);
  lowerBill.rotation.z = 0.08;
  bodyPivot.add(upperBill, lowerBill);

  // Expressive glossy black eyes with bright catchlight specular dots
  const eyeGeo = trackGeo(new THREE.SphereGeometry(4.2 * s, 12, 10));
  const dotGeo = trackGeo(new THREE.SphereGeometry(1.5 * s, 8, 8));
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(43.5 * s, 72 * s, side * 13.8 * s);
    const dot = new THREE.Mesh(dotGeo, glossWhiteMat);
    dot.position.set(46.8 * s, 73.6 * s, side * 14.8 * s);
    bodyPivot.add(eye, dot);
  }

  // Cute signature resort accessory per duck variant!
  if (variant === 0) {
    // Cool Turquoise-Rimmed Summer Sunglasses!
    const frameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x06d6e0, roughness: 0.2 }));
    const lensMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x162447, roughness: 0.06, metalness: 0.55 }));
    const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.5 * s, 2.5 * s, 8 * s)), frameMat);
    bridge.position.set(48.5 * s, 72.5 * s, 0);
    bodyPivot.add(bridge);
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(6.8 * s, 1.6 * s, 8, 18)), frameMat);
      rim.rotation.y = Math.PI / 2;
      rim.position.set(48 * s, 72 * s, side * 10.5 * s);
      const lens = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(6.0 * s, 16)), lensMat);
      lens.rotation.y = Math.PI / 2;
      lens.position.set(48.8 * s, 72 * s, side * 10.5 * s);
      const temple = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22 * s, 2.0 * s, 2.0 * s)), frameMat);
      temple.position.set(37 * s, 73 * s, side * 18.5 * s);
      bodyPivot.add(rim, lens, temple);
    }
  } else if (variant === 1) {
    // Jaunty White-and-Navy Sailor Cap!
    const capWhiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.35 }));
    const capNavyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.3 }));
    const capGroup = new THREE.Group();
    capGroup.position.set(25 * s, 89 * s, 0);
    capGroup.rotation.z = 0.16;
    const crown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(16 * s, 12.5 * s, 10 * s, 20)), capWhiteMat);
    const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(13.2 * s, 2.6 * s, 8, 22)), capNavyMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = -3.6 * s;
    const pom = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(3.4 * s, 10, 8)), capNavyMat);
    pom.position.y = 6.2 * s;
    capGroup.add(crown, band, pom);
    bodyPivot.add(capGroup);
  } else if (variant === 2) {
    // Coral-and-Cream Striped Inflatable Float Collar!
    const stripeTex = makeStripeTexture('#ff6b6b', '#fff9ed', 10);
    const collarMat = trackMat(
      new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.22, metalness: 0.02 })
    );
    const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(23 * s, 6.2 * s, 12, 26)), collarMat);
    collar.rotation.x = Math.PI / 2;
    collar.rotation.y = 0.14;
    collar.position.set(22 * s, 44 * s, 0);
    bodyPivot.add(collar);
  } else {
    // Tropical Coral-Pink Hibiscus Flower perched by the ear!
    const petalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xff5c8a, roughness: 0.32 }));
    const centerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.25 }));
    const flower = new THREE.Group();
    flower.position.set(26 * s, 83 * s, 17 * s);
    flower.rotation.set(0.55, 0.2, -0.35);
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(6.2 * s, 10, 8)), petalMat);
      petal.scale.set(1.15, 0.35, 0.85);
      petal.position.set(Math.cos(a) * 6.5 * s, 0, Math.sin(a) * 6.5 * s);
      petal.rotation.y = -a;
      flower.add(petal);
    }
    const stamen = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(3.5 * s, 10, 8)), centerMat);
    stamen.position.y = 1.5 * s;
    flower.add(stamen);
    bodyPivot.add(flower);
  }

  // Feathered V-shaped swimming wake trailing cleanly behind the duck
  const wakeMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: wakeTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const wakeGeo = trackGeo(new THREE.PlaneGeometry(118 * s, 26 * s));
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeLeft = new THREE.Mesh(wakeGeo, wakeMat);
  wakeLeft.position.set(-76 * s, 2.5, -24 * s);
  wakeLeft.rotation.y = 0.24;
  const wakeRight = new THREE.Mesh(wakeGeo, wakeMat);
  wakeRight.position.set(-76 * s, 2.5, 24 * s);
  wakeRight.rotation.y = -0.24;
  root.add(wakeLeft, wakeRight);

  return { root, bodyPivot, wakeLeft, wakeRight, wakeMat, yellowMat };
}

// -----------------------------------------------------------------------------
// Main Whirlpool Water Park 3D Diorama Scene
// -----------------------------------------------------------------------------

interface FlowBeaconSlot {
  group: THREE.Group;
  vane: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
  baseY: number;
  orbitAngle: number;
  orbitRadius: number;
  phase: number;
}

export class WhirlpoolScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#22b8d4';
  public readonly envIntensity = 0.7;
  public readonly ambientKind = 'sparkles' as const;
  public readonly ambientColorHex = '#ebfeff';

  private readonly wh: WhirlpoolConfig;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly geyserMat: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();

  // Dynamic elements animated in update()
  private readonly turbineBlades: THREE.Group;
  private readonly ledRingMat: THREE.MeshStandardMaterial;
  private readonly innerLedMat: THREE.MeshStandardMaterial;
  private readonly geyserGroup: THREE.Group;
  private readonly geyserCoreMesh: THREE.Mesh;
  private readonly geyserOuterMesh: THREE.Mesh;
  private readonly geyserCrownMesh: THREE.Mesh;
  private readonly geyserMistMesh: THREE.Mesh;
  private readonly geyserDrops: THREE.InstancedMesh;
  private readonly geyserDropSeeds: Array<{ ang: number; rad: number; speed: number; phase: number; size: number }> = [];
  private readonly duckSlots = new Map<number, DuckVisualSlot>();
  private readonly duckWakeTex: THREE.CanvasTexture;
  private readonly flowBeacons: FlowBeaconSlot[] = [];
  private readonly bobbingProps: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  private readonly laneFloats: { mesh: THREE.InstancedMesh; coords: Array<{ x: number; z: number; phase: number; vertical: boolean }> }[] = [];
  private readonly flagMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseRotY: number }> = [];
  private readonly palmTops: Array<{ group: THREE.Group; phase: number }> = [];
  private readonly scratchObj = new THREE.Object3D();
  private readonly colorCyan = new THREE.Color(0x34e8ff);
  private readonly colorMint = new THREE.Color(0x2cf2b8);
  private readonly colorAmber = new THREE.Color(0xffb703);
  private readonly colorWhite = new THREE.Color(0xffffff);
  private readonly colorScratch = new THREE.Color();
  private readonly detail: DetailMaterialSet;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;
    this.wh = wp.whirlpool!;
    this.detail = createDetailMaterials({ woodSeed: 819 });
    this.disposables.push(...this.detail.disposables);

    // --- 1. Luminous Sunlit Mediterranean Resort Lighting ---
    const hemi = new THREE.HemisphereLight(0xdff8ff, 0x157899, 0.94);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff7e2, 1.72);
    this.sunLight.position.set(w * 0.24, 1220, h * 0.96);
    this.sunLight.target.position.set(w * 0.5, -20, h * 0.48);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.bias = -0.00055;
    this.sunLight.shadow.normalBias = 0.03;
    const frustumHalf = Math.max(w, h) * 0.72;
    this.sunLight.shadow.camera.left = -frustumHalf;
    this.sunLight.shadow.camera.right = frustumHalf;
    this.sunLight.shadow.camera.top = frustumHalf;
    this.sunLight.shadow.camera.bottom = -frustumHalf;
    this.sunLight.shadow.camera.near = 250;
    this.sunLight.shadow.camera.far = 2700;
    this.root.add(this.sunLight, this.sunLight.target);

    const rimFill = new THREE.DirectionalLight(0x88f4ff, 0.52);
    rimFill.position.set(w * 0.88, 460, -340);
    this.root.add(rimFill);

    const dynamicNodes: THREE.Object3D[] = [];

    // --- 2. Sculpted 3D Mosaic Pool Floor + Underwater Glowing Turbine Pit ---
    const poolFloorTex = this.trackTex(makeMosaicPoolFloorTexture(arena, this.wh));
    const floorW = w + 1700;
    const floorH = h + 1500;
    const floorGeo = this.trackGeo(new THREE.PlaneGeometry(floorW, floorH, 112, 88));
    floorGeo.rotateX(-Math.PI / 2);
    const fPos = floorGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const lx = fPos.getX(i);
      const lz = fPos.getZ(i);
      const wx = lx + w * 0.5;
      const wz = lz + h * 0.5;
      const r = Math.hypot(wx - this.wh.center.x, wz - this.wh.center.y);
      const u = Math.max(0, Math.min(1, 1 - r / Math.max(1, this.wh.outerRadius)));
      const pitDepth = -28 - (this.wh.funnelDepth + 24) * Math.pow(u, 2.0);
      fPos.setY(i, pitDepth);
    }
    floorGeo.computeVertexNormals();
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: poolFloorTex,
        roughness: 0.62,
        metalness: 0.06,
      })
    );
    const poolFloor = new THREE.Mesh(floorGeo, floorMat);
    poolFloor.position.set(w * 0.5, 0, h * 0.5);
    poolFloor.receiveShadow = true;
    this.root.add(poolFloor);

    // Underwater Recessed Turbine Chamber & Color-Coded Status LED Rings
    const pitY = -this.wh.funnelDepth - 22;
    const pitGroup = new THREE.Group();
    pitGroup.position.set(this.wh.center.x, pitY, this.wh.center.y);
    this.root.add(pitGroup);

    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb8d4e3, roughness: 0.25, metalness: 0.72 })
    );
    const darkChamberMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x052038, roughness: 0.5, metalness: 0.3 })
    );
    const chamberDisc = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(this.wh.eyeRadius * 1.12, this.wh.eyeRadius * 0.92, 16, 36)),
      darkChamberMat
    );
    chamberDisc.position.y = -8;
    const steelRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(this.wh.eyeRadius * 1.06, 6.5, 10, 42)),
      steelMat
    );
    steelRim.rotation.x = Math.PI / 2;
    steelRim.position.y = 2;
    pitGroup.add(chamberDisc, steelRim);

    this.ledRingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x34e8ff,
        emissive: 0x34e8ff,
        emissiveIntensity: 2.1,
        roughness: 0.15,
      })
    );
    this.innerLedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x67f5ff,
        emissiveIntensity: 2.6,
        roughness: 0.12,
      })
    );
    const outerLed = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(this.wh.eyeRadius * 0.96, 4.8, 10, 40)),
      this.ledRingMat
    );
    outerLed.rotation.x = Math.PI / 2;
    outerLed.position.y = 6;
    const innerLed = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(this.wh.eyeRadius * 0.42, 4.0, 10, 28)),
      this.innerLedMat
    );
    innerLed.rotation.x = Math.PI / 2;
    innerLed.position.y = 7;
    pitGroup.add(outerLed, innerLed);

    // Rotating brushed-steel hydro turbine rotor blades
    this.turbineBlades = new THREE.Group();
    this.turbineBlades.position.y = 4;
    const hub = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(18, 22, 10, 18)), steelMat);
    this.turbineBlades.add(hub);
    const bladeGeo = this.trackGeo(new RoundedBoxGeometry(this.wh.eyeRadius * 0.72, 3.2, 14, 2, 1.2));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, steelMat);
      blade.position.set(Math.cos(a) * (this.wh.eyeRadius * 0.46), 0, Math.sin(a) * (this.wh.eyeRadius * 0.46));
      blade.rotation.y = -a;
      blade.rotation.x = 0.28;
      this.turbineBlades.add(blade);
    }
    pitGroup.add(this.turbineBlades);
    dynamicNodes.push(this.turbineBlades);

    // Intake grille, bolted flange and guide vanes around the turbine throat
    const pitKit = new DetailKit();
    const eyeR = this.wh.eyeRadius;
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      pitKit.add('metal', new THREE.SphereGeometry(1.6, 6, 4), trs(Math.cos(a) * eyeR * 1.06, 6.5, Math.sin(a) * eyeR * 1.06), 0x8fa6b4);
    }
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2;
      pitKit.add('metal', new THREE.BoxGeometry(eyeR * 0.5, 2.2, 3), trs(Math.cos(a) * eyeR * 0.72, 9, Math.sin(a) * eyeR * 0.72, 0, -a, 0.35), 0xc3d6e1);
    }
    for (const rr of [0.55, 0.8]) {
      pitKit.add('metal', new THREE.TorusGeometry(eyeR * rr, 1.6, 6, 48), trs(0, 10.5, 0, Math.PI / 2, 0, 0), 0xa9bfcc);
    }
    pitKit.add('metal', new THREE.TorusGeometry(eyeR * 1.2, 3.2, 8, 56), trs(0, 0, 0, Math.PI / 2, 0, 0), 0x6f8796);
    this.flushKit(pitKit, pitGroup, { castShadow: false });

    // --- 3. Sculpted 3D Sunken Funnel Water Surface ---
    const waterGeo = this.trackGeo(new THREE.PlaneGeometry(floorW, floorH, 160, 124));
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = this.trackMat(createWhirlpoolWaterMaterial(arena, this.wh));
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(w * 0.5, 0, h * 0.5);
    waterMesh.renderOrder = 1;
    this.root.add(waterMesh);
    dynamicNodes.push(waterMesh);

    // --- 4. Central Crystal Geyser Eruption Column & Iridescent Mist Crown ---
    const eyeScale = this.wh.eyeRadius / 96;
    this.geyserGroup = new THREE.Group();
    this.geyserGroup.position.set(this.wh.center.x, -this.wh.funnelDepth * 0.8, this.wh.center.y);
    this.geyserGroup.visible = false;
    this.root.add(this.geyserGroup);
    dynamicNodes.push(this.geyserGroup);

    this.geyserMat = this.trackMat(createGeyserColumnMaterial());
    const outerColGeo = this.trackGeo(new THREE.CylinderGeometry(52 * eyeScale, 32 * eyeScale, 300, 28, 20, true));
    outerColGeo.translate(0, 150, 0);
    this.geyserOuterMesh = new THREE.Mesh(outerColGeo, this.geyserMat);
    this.geyserOuterMesh.renderOrder = 4;

    const coreColGeo = this.trackGeo(new THREE.CylinderGeometry(28 * eyeScale, 16 * eyeScale, 290, 20, 12, true));
    coreColGeo.translate(0, 145, 0);
    const coreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4feff,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.geyserCoreMesh = new THREE.Mesh(coreColGeo, coreMat);
    this.geyserCoreMesh.renderOrder = 4;

    const crownGeo = this.trackGeo(new THREE.TorusGeometry(62 * eyeScale, 15 * eyeScale, 12, 32));
    crownGeo.rotateX(Math.PI / 2);
    const crownMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    this.geyserCrownMesh = new THREE.Mesh(crownGeo, crownMat);
    this.geyserCrownMesh.position.y = 54;
    this.geyserCrownMesh.renderOrder = 4;

    const mistGeo = this.trackGeo(new THREE.RingGeometry(48 * eyeScale, 126 * eyeScale, 36));
    mistGeo.rotateX(-Math.PI / 2);
    const mistMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xc2f9ff,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.geyserMistMesh = new THREE.Mesh(mistGeo, mistMat);
    this.geyserMistMesh.position.y = 148;
    this.geyserMistMesh.renderOrder = 4;

    // 28 sparkling flying water droplets soaring around the geyser plume
    const dropGeo = this.trackGeo(new THREE.SphereGeometry(1, 8, 6));
    const dropMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xe8feff, transparent: true, opacity: 0.88 })
    );
    const dropCount = 28;
    this.geyserDrops = new THREE.InstancedMesh(dropGeo, dropMat, dropCount);
    this.geyserDrops.renderOrder = 4;
    const dropRand = mulberry32(319);
    for (let i = 0; i < dropCount; i++) {
      this.geyserDropSeeds.push({
        ang: (i / dropCount) * Math.PI * 2 + dropRand() * 0.3,
        rad: 26 + dropRand() * 68,
        speed: 0.7 + dropRand() * 0.6,
        phase: dropRand(),
        size: 4.5 + dropRand() * 5.5,
      });
    }
    this.geyserGroup.add(
      this.geyserOuterMesh,
      this.geyserCoreMesh,
      this.geyserCrownMesh,
      this.geyserMistMesh,
      this.geyserDrops
    );

    // --- 5. Orbiting Giant Glossy Inflatable Rubber Ducks ---
    this.duckWakeTex = this.trackTex(makeDuckWakeTexture());
    // Pre-build initial duck slots matching config count so even stage previews show the ducks immediately!
    const initCount = Math.max(1, this.wh.duckCount);
    for (let i = 0; i < initCount; i++) {
      const slot = buildGiantRubberDuck(
        (i % 4) as 0 | 1 | 2 | 3,
        this.wh.duckRadius,
        this.duckWakeTex,
        (g) => this.trackGeo(g),
        (m) => this.trackMat(m)
      );
      const ang = -Math.PI * 0.5 + (i / initCount) * Math.PI * 2;
      const dx = this.wh.center.x + Math.cos(ang) * this.wh.midRadius;
      const dy = this.wh.center.y + Math.sin(ang) * this.wh.midRadius;
      const dz = evaluateWhirlpoolSurface(this.wh, { x: dx, y: dy }).z;
      slot.root.position.set(dx, dz, dy);
      slot.root.rotation.y = -(ang + Math.PI * 0.5);
      this.root.add(slot.root);
      this.duckSlots.set(i, slot);
      dynamicNodes.push(slot.root);
    }

    // --- 6. Four Sleek Directional Flow Beacons Ringing the Outer-Mid Funnel Rim ---
    this.buildFlowBeacons(dynamicNodes);

    // --- 7. Left & Right Sunlit Resort Docks, Buoy Perimeter & 4 Corner Umbrella Islands ---
    const plankTex = this.trackTex(makeDockPlankTexture());
    for (const dock of wp.docks) {
      this.buildStartingDock(dock, dynamicNodes);
    }
    this.buildBuoyPerimeter(arena, dynamicNodes);
    for (const obs of arena.obstacles) {
      if (obs.prop === 'sea-float') {
        this.buildFloatingUmbrellaIsland(obs, dynamicNodes);
      }
    }

    // --- 8. Scenic North Water Park Resort Promenade & Pastel Waterslides ---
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

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.disposables.push(t);
    return t;
  }

  private buildFlowBeacons(dynamicNodes: THREE.Object3D[]): void {
    // 4 sleek decorative floating directional flow beacons placed on the 4 diagonals inside the mid-outer funnel slope
    const beaconR = this.wh.innerRadius + (this.wh.outerRadius - this.wh.innerRadius) * 0.56;
    const angles = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25];
    const whiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.25 }));
    const coralMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff7058, roughness: 0.28 }));

    for (let i = 0; i < angles.length; i++) {
      const ang = angles[i];
      const bx = this.wh.center.x + Math.cos(ang) * beaconR;
      const bz = this.wh.center.y + Math.sin(ang) * beaconR;
      const surfZ = evaluateWhirlpoolSurface(this.wh, { x: bx, y: bz }).z;

      const group = new THREE.Group();
      group.position.set(bx, surfZ + 1, bz);

      const floatRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(13, 4.2, 10, 22)), whiteMat);
      floatRing.rotation.x = Math.PI / 2;
      floatRing.position.y = 2;

      const ledMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x34e8ff,
          emissive: 0x34e8ff,
          emissiveIntensity: 1.5,
          roughness: 0.15,
        })
      );
      const collar = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(8.5, 10, 5.5, 16)), ledMat);
      collar.position.y = 5.5;

      // Sleek directional chevron arrow vane swiveling cleanly to match CW/CCW tangent!
      const vane = new THREE.Group();
      vane.position.y = 11;
      const arrowShape = new THREE.Shape();
      arrowShape.moveTo(15, 0);
      arrowShape.lineTo(-9, 9.5);
      arrowShape.lineTo(-4.5, 0);
      arrowShape.lineTo(-9, -9.5);
      arrowShape.closePath();
      const arrowGeo = this.trackGeo(
        new THREE.ExtrudeGeometry(arrowShape, {
          depth: 3.4,
          bevelEnabled: true,
          bevelThickness: 0.8,
          bevelSize: 0.7,
          bevelSegments: 2,
        })
      );
      arrowGeo.rotateX(Math.PI / 2);
      arrowGeo.translate(0, 1.7, 0);
      const arrowMesh = new THREE.Mesh(arrowGeo, coralMat);
      arrowMesh.castShadow = true;
      vane.add(arrowMesh);

      group.add(floatRing, collar, vane);
      this.root.add(group);
      dynamicNodes.push(group);
      this.flowBeacons.push({
        group,
        vane,
        ledMat,
        baseY: 1.2,
        orbitAngle: ang,
        orbitRadius: beaconR,
        phase: i * 1.45,
      });
    }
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
    const { backX, s } = addPier(kit, dock, teamHex, RIVIERA_PIER);
    addLifebuoy(kit, trs(backX + s * 6, topY + 13, cz, 0, Math.PI / 2, 0), { radius: 9.5, tube: 2.8, band: 0xff6b57 });
    addCooler(kit, trs(backX + s * 26, topY, dock.y + 40, 0, isLeft ? 0.25 : -0.25, 0), 0x2ec4b6);
    addRopeCoil(kit, backX + s * 26, topY, dock.y + dock.h - 44, { radius: 9, thick: 1.5, turns: 4, color: 0xf0e6d0 });
    // Folded towel stack & flip-flops by the railing
    for (let k = 0; k < 3; k++) {
      kit.add('fabric', new RoundedBoxGeometry(14, 2.2, 10, 1, 0.9), trs(backX + s * 14, topY + 1.2 + k * 2.3, dock.y + dock.h * 0.66, 0, k * 0.12, 0), [0x4cc9f0, 0xffffff, 0xff8fab][k]);
    }
    addSeagull(kit, trs(isLeft ? dock.x + dock.w - 7 : dock.x + 7, topY + 18.6, dock.y + dock.h - 9, 0, isLeft ? Math.PI : 0, 0), 0.9);
    this.flushKit(kit, dockGroup);

    // Team pennants on slim white masts (flags flutter dynamically)
    const poleKit = new DetailKit();
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.quadraticCurveTo(isLeft ? 15 : -15, -2, isLeft ? 30 : -30, -6);
    flagShape.quadraticCurveTo(isLeft ? 15 : -15, -10, 0, -16);
    flagShape.closePath();
    const flagGeo = this.trackGeo(new THREE.ShapeGeometry(flagShape, 8));
    const flagMat = this.trackMat(new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.7, side: THREE.DoubleSide }));
    for (const fz of [dock.y + 18, dock.y + dock.h - 18]) {
      const poleX = backX + s * 8;
      poleKit.add('metal', new THREE.CylinderGeometry(1.3, 1.8, 64, 8), trs(poleX, topY + 32, fz), 0xfbf8f2);
      poleKit.add('metal', new THREE.CylinderGeometry(3, 3.4, 3, 10), trs(poleX, topY + 1.5, fz), 0xb9bfc3);
      poleKit.add('metal', new THREE.SphereGeometry(2.8, 10, 8), trs(poleX, topY + 64.5, fz), 0xe6b84c);
      poleKit.add('rope', new THREE.CylinderGeometry(0.3, 0.3, 60, 4), trs(poleX + 1.7, topY + 33, fz), 0xe8e0cc);
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(poleX, topY + 61, fz);
      flag.castShadow = true;
      dockGroup.add(flag);
      dynamicNodes.push(flag);
      this.flagMeshes.push({ mesh: flag, phase: fz * 0.015 + dock.side, baseRotY: 0 });
    }
    this.flushKit(poleKit, dockGroup);
  }

  /** Round fibreglass sun-platform: white hull with rub-rail, teak deck, chrome stanchions, parasol & sunbeds. */
  private buildFloatingUmbrellaIsland(obs: RectObstacle, dynamicNodes: THREE.Object3D[]): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;
    const west = cx < this.arena.width * 0.5;
    const north = cz < this.arena.height * 0.5;
    const accent = west ? 0xff7b54 : 0x38bdf8;
    const rand = mulberry32(Math.round(cx * 5 + cz * 9));

    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.root.add(g);
    dynamicNodes.push(g);
    this.bobbingProps.push({ group: g, baseY: 0, phase: cx * 0.011 + cz * 0.013 });

    const kit = new DetailKit();
    // Hull: lathed bowl with waterline boot stripe
    const hull: THREE.Vector2[] = [
      new THREE.Vector2(0.1, -4),
      new THREE.Vector2(r * 0.8, -3.5),
      new THREE.Vector2(r * 0.93, 1),
      new THREE.Vector2(r * 0.97, 8),
      new THREE.Vector2(r * 0.96, 11.5),
      new THREE.Vector2(r * 0.9, 12),
      new THREE.Vector2(0.1, 12),
    ];
    const cWhite = new THREE.Color(0xfbf8f2);
    const cBoot = new THREE.Color(accent);
    kit.add('gloss', new THREE.LatheGeometry(hull, 40), null, (p, _n, out) => {
      out.copy(cWhite);
      if (p.y > 2 && p.y < 4.2) out.copy(cBoot);
      if (p.y < 1.2) out.lerp(new THREE.Color(0x2b4a3a), 0.6);
    });
    kit.add('rubber', new THREE.TorusGeometry(r * 0.975, 2.2, 8, 48), trs(0, 7, 0, Math.PI / 2, 0, 0), accent);
    // Teak deck with caulked seams
    const R = r * 0.86;
    const pitch = 5.4;
    for (let z = -R + pitch * 0.5; z < R; z += pitch) {
      const len = 2 * Math.sqrt(Math.max(0, R * R - z * z));
      if (len < 4) continue;
      kit.add('wood', new THREE.BoxGeometry(len, 1.4, pitch - 0.7), trs(0, 12.6, z), [0xc78f5a, 0xbd8550, 0xcf9a66][Math.floor(rand() * 3)]);
    }
    kit.add('wood', new THREE.TorusGeometry(R, 1.4, 6, 40), trs(0, 13, 0, Math.PI / 2, 0, 0), 0x9a6a40);
    // Chrome stanchions & rail
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      kit.add('metal', new THREE.CylinderGeometry(0.55, 0.55, 9, 6), trs(Math.cos(a) * r * 0.9, 17, Math.sin(a) * r * 0.9), 0xdfe6ea);
    }
    kit.add('metal', new THREE.TorusGeometry(r * 0.9, 0.55, 5, 48), trs(0, 21.4, 0, Math.PI / 2, 0, 0), 0xdfe6ea);
    // Parasol with base, two padded sunbeds, side table with drinks
    const canopyCol = west !== north ? 0xff6b6b : 0x2ec4b6;
    addParasol(kit, trs(0, 13.3, 0), { radius: r * 0.92, height: 56, colorA: canopyCol, colorB: 0xfffdf5, panels: 10, base: true });
    for (const side of [-1, 1]) {
      kit.add('fabric', new RoundedBoxGeometry(12, 3.2, 30, 2, 1.4), trs(side * 12, 15.5, 3, 0, side * 0.18, 0), 0xf6f1e6);
      kit.add('fabric', new RoundedBoxGeometry(12, 3.2, 10, 2, 1.4), trs(side * 12 - side * 2.4, 18, -13, 0.6, side * 0.18, 0), 0xf6f1e6);
      kit.add('fabric', new THREE.BoxGeometry(9, 0.5, 20), trs(side * 12, 17.3, 5, 0, side * 0.18, 0), canopyCol);
    }
    kit.add('wood', new THREE.CylinderGeometry(4, 4, 1, 14), trs(0, 22, 14), 0xc78f5a);
    kit.add('metal', new THREE.CylinderGeometry(0.6, 0.6, 8, 6), trs(0, 17.5, 14), 0xdfe6ea);
    kit.add('glass', new THREE.CylinderGeometry(1.3, 1.0, 3.6, 8), trs(1.5, 24.3, 14), 0xffc8a2);
    kit.add('glass', new THREE.CylinderGeometry(1.3, 1.0, 3.6, 8), trs(-1.8, 24.3, 13), 0xb5f2ea);
    this.flushKit(kit, g);
    this.occlusionFader.addBox(g, obs, 66);
  }

  private buildBuoyPerimeter(arena: ArenaMap, dynamicNodes: THREE.Object3D[]): void {
    const bnd = getWaterParkBuoyBounds(arena);
    const orangeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff6d38, roughness: 0.26 }));
    const whiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfafcff, roughness: 0.26 }));
    const ropeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.85 }));

    const floatGeo = this.trackGeo(makeLaneFloatGeometry(4.8, 7.4));
    const orangeCoords: Array<{ x: number; z: number; phase: number; vertical: boolean }> = [];
    const whiteCoords: Array<{ x: number; z: number; phase: number; vertical: boolean }> = [];

    const addEdge = (x1: number, z1: number, x2: number, z2: number, vertical: boolean) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const rope = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.4, 1.4, len, 8)), ropeMat);
      rope.position.set((x1 + x2) * 0.5, 1.5, (z1 + z2) * 0.5);
      if (vertical) rope.rotation.x = Math.PI / 2;
      else rope.rotation.z = Math.PI / 2;
      rope.receiveShadow = true;
      this.root.add(rope);
      const count = Math.max(8, Math.floor(len / 30));
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const coord = { x: x1 + (x2 - x1) * t, z: z1 + (z2 - z1) * t, phase: i * 0.65 + (vertical ? 1.5 : 0), vertical };
        if (i % 3 !== 0) orangeCoords.push(coord);
        else whiteCoords.push(coord);
      }
    };
    addEdge(bnd.minX, bnd.minY, bnd.maxX, bnd.minY, false);
    addEdge(bnd.minX, bnd.maxY, bnd.maxX, bnd.maxY, false);
    addEdge(bnd.minX, bnd.minY, bnd.minX, bnd.maxY, true);
    addEdge(bnd.maxX, bnd.minY, bnd.maxX, bnd.maxY, true);

    for (const [mat, coords] of [
      [orangeMat, orangeCoords],
      [whiteMat, whiteCoords],
    ] as const) {
      const inst = new THREE.InstancedMesh(floatGeo, mat, coords.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      this.root.add(inst);
      dynamicNodes.push(inst);
      this.laneFloats.push({ mesh: inst, coords: [...coords] });
    }

    // Corner marker buoys
    for (const [i, [cx, cz]] of [
      [bnd.minX, bnd.minY],
      [bnd.maxX, bnd.minY],
      [bnd.minX, bnd.maxY],
      [bnd.maxX, bnd.maxY],
    ].entries()) {
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const kit = new DetailKit();
      addMarkerBuoy(kit, { body: 0xff6d38, band: 0xfafcff, scale: 0.85, heightScale: 0.75, topMark: i % 2 ? 'cone' : 'sphere' });
      this.flushKit(kit, g);
      this.root.add(g);
      dynamicNodes.push(g);
      this.bobbingProps.push({ group: g, baseY: 0, phase: cx * 0.01 + cz * 0.01 });
    }
  }

  private buildResortBackdrop(arena: ArenaMap, plankTex: THREE.CanvasTexture, dynamicNodes: THREE.Object3D[]): void {
    const { width: w, height: h } = arena;
    const promW = w + 180;
    const promH = 148;
    const promZ = -132;
    const deckY = 20;
    const frontZ = promZ + promH * 0.5; // south face of the promenade
    const x0 = w * 0.5 - promW * 0.5 - 9;
    const x1 = w * 0.5 + promW * 0.5 + 9;
    const rand = mulberry32(6203);

    const deckTex = this.trackTex(plankTex.clone());
    deckTex.needsUpdate = true;
    deckTex.repeat.set(14, 1.5);
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.74 }));
    const boardwalk = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(promW, 20, promH, 3, 5)), deckMat);
    boardwalk.position.set(w * 0.5, 10, promZ);
    boardwalk.receiveShadow = true;
    this.root.add(boardwalk);

    const kit = new DetailKit();
    // Whitewashed limestone seawall with a band of blue Mediterranean tiles
    const lime = rockColorFn({ ...LIMESTONE, base: 0xe9e2d2, light: 0xfbf8f0, dark: 0xb9b2a2, wet: 0x8d8a7e }, { waterY: 0, seed: 4, tide: 6 });
    for (let row = 0; row < 2; row++) {
      const y = -6 + row * 10 + 5;
      let x = x0 + (row % 2 ? 0 : -14);
      while (x < x1) {
        const bw = 30 + rand() * 14;
        kit.add('rock', new RoundedBoxGeometry(bw - 1, 9, 8, 1, 1), trs(x + bw * 0.5, y, frontZ + 3), lime);
        x += bw;
      }
    }
    const tileCols = [0x1f5fa8, 0xf6f2e8, 0x2a87c9, 0xf6f2e8];
    let ti = 0;
    for (let x = x0; x < x1; x += 7.5) {
      kit.add('gloss', new THREE.BoxGeometry(7, 7, 1.2), trs(x + 3.75, 17, frontZ + 6.6), tileCols[ti++ % tileCols.length]);
    }
    kit.add('rock', new RoundedBoxGeometry(x1 - x0, 4.5, 18, 1, 1.6), trs((x0 + x1) * 0.5, deckY + 2, frontZ + 1), (p, _n, out) => {
      out.setHex(0xf5f0e6).multiplyScalar(0.94 + vnoise3(p.x * 0.06, 0, p.z * 0.06, 9) * 0.08);
    });
    // Balustrade: turned balusters between plinths, with a moulded handrail
    const balZ = frontZ - 4;
    const balusterPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(2.2, 0),
      new THREE.Vector2(2.2, 1.2),
      new THREE.Vector2(1.3, 2),
      new THREE.Vector2(2.4, 5.5),
      new THREE.Vector2(1.0, 9),
      new THREE.Vector2(1.6, 10.5),
      new THREE.Vector2(2.2, 11.5),
      new THREE.Vector2(2.2, 12.6),
      new THREE.Vector2(0.01, 12.6),
    ];
    for (let x = x0 + 6; x < x1 - 4; x += 6.5) {
      if (Math.round((x - x0) / 6.5) % 12 === 0) {
        kit.add('paint', new THREE.BoxGeometry(6, 15, 6), trs(x, deckY + 11.5, balZ), 0xfbf8f2);
        continue;
      }
      kit.add('paint', new THREE.LatheGeometry(balusterPts, 8), trs(x, deckY + 4.2, balZ), 0xfbf8f2);
    }
    kit.add('paint', new RoundedBoxGeometry(x1 - x0, 2.4, 6, 1, 0.9), trs((x0 + x1) * 0.5, deckY + 18.2, balZ), 0xffffff);
    kit.add('paint', new THREE.BoxGeometry(x1 - x0, 1.6, 5), trs((x0 + x1) * 0.5, deckY + 4.4, balZ), 0xfbf8f2);

    // Twin slide complexes
    const buildSlide = (sx: number, mirror: number, colorHex: number, stripe: number) => {
      const tz = promZ - 40;
      addSlideTower(kit, sx, deckY, tz, { height: 124, size: 34, canopy: colorHex, canopy2: 0xffffff });
      addWaterSlide(
        kit,
        [
          new THREE.Vector3(sx + mirror * 14, deckY + 126, tz + 8),
          new THREE.Vector3(sx + mirror * 66, 128, promZ - 16),
          new THREE.Vector3(sx + mirror * 18, 102, promZ + 18),
          new THREE.Vector3(sx - mirror * 40, 82, promZ + 10),
          new THREE.Vector3(sx - mirror * 30, 62, promZ + 40),
          new THREE.Vector3(sx + mirror * 20, 52, promZ + 58),
          new THREE.Vector3(sx + mirror * 24, 30, promZ + 96),
          new THREE.Vector3(sx + mirror * 20, 6, promZ + 120),
          new THREE.Vector3(sx + mirror * 18, 1, promZ + 132),
        ],
        { color: colorHex, radius: 13, groundY: deckY, stripe }
      );
    };
    buildSlide(w * 0.32, 1, 0xff6b6b, 0xffffff);
    buildSlide(w * 0.68, -1, 0x38bdf8, 0xffffff);

    // Centre vortex-control pavilion: white columns, railing deck, striped hip roof, glowing console
    const px = w * 0.5;
    const pz = promZ - 6;
    const py = deckY;
    for (const [cx, cz] of [
      [-34, -22],
      [34, -22],
      [-34, 22],
      [34, 22],
    ]) {
      kit.add('paint', new THREE.CylinderGeometry(3.2, 3.6, 50, 14), trs(px + cx, py + 25, pz + cz), 0xfffaf0);
      kit.add('paint', new THREE.BoxGeometry(8, 3, 8), trs(px + cx, py + 1.5, pz + cz), 0xf0ebe0);
      kit.add('paint', new THREE.BoxGeometry(8.5, 3, 8.5), trs(px + cx, py + 51, pz + cz), 0xf0ebe0);
    }
    kit.add('wood', new THREE.BoxGeometry(80, 4, 56), trs(px, py + 46, pz), 0xc8a57c);
    kit.add('paint', new THREE.BoxGeometry(84, 5, 60), trs(px, py + 53, pz), 0xffffff);
    const roofStripes = 12;
    for (let k = 0; k < roofStripes; k++) {
      const a = (k / roofStripes) * Math.PI * 2;
      const tri = new THREE.ConeGeometry(60, 26, roofStripes, 1, true, a, (Math.PI * 2) / roofStripes);
      kit.add('fabric', tri, trs(px, py + 68.5, pz, 0, 0, 0, 1, 1, 0.75), k % 2 ? 0x2ec4b6 : 0xffffff);
    }
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      kit.add('fabric', new THREE.ConeGeometry(4, 5, 3), trs(px + Math.cos(a) * 58, py + 53, pz + Math.sin(a) * 58 * 0.75, Math.PI, -a, 0, 1, 1, 0.2), k % 2 ? 0x2ec4b6 : 0xffffff);
    }
    kit.add('gloss', new THREE.SphereGeometry(3.6, 12, 10), trs(px, py + 83, pz), 0xe6b84c);
    kit.add('paint', new RoundedBoxGeometry(30, 12, 10, 2, 1.5), trs(px, py + 6, pz - 4), 0xf4f1ea);
    kit.add('glow', new THREE.BoxGeometry(26, 6, 0.8), trs(px, py + 9, pz + 1.2, -0.3, 0, 0), 0x9ff3ff);
    addLampPost(kit, px - 46, py, pz + 30, 44);
    addLampPost(kit, px + 46, py, pz + 30, 44);

    // Parasol & lounger sets, planters with bougainvillea, a gelato kiosk and beach balls
    const sets: Array<[number, number, number]> = [
      [w * 0.1, 0xff6b6b, 0x4cc9f0],
      [w * 0.21, 0x2ec4b6, 0xffd166],
      [w * 0.79, 0xff6b6b, 0x52e5a8],
      [w * 0.9, 0x2ec4b6, 0xff8fab],
    ];
    for (const [sx, canopy, towel] of sets) {
      const z = promZ + 30;
      addParasol(kit, trs(sx, deckY, z), { radius: 30, height: 56, colorA: canopy, colorB: 0xfffdf5, panels: 10, base: true });
      addLounger(kit, trs(sx - 16, deckY, z + 4, 0, 0.1, 0), { frame: 0xffffff, cushion: 0xf6f1e6, towel });
      addLounger(kit, trs(sx + 16, deckY, z + 4, 0, -0.1, 0), { frame: 0xffffff, cushion: 0xf6f1e6 });
    }
    for (const qx of [w * 0.04, w * 0.42, w * 0.58, w * 0.96]) {
      kit.add('paint', new THREE.CylinderGeometry(9, 7, 13, 16), trs(qx, deckY + 6.5, promZ + 50), 0xd97a4a);
      kit.add('paint', new THREE.TorusGeometry(9, 1.2, 6, 20), trs(qx, deckY + 13, promZ + 50, Math.PI / 2, 0, 0), 0xc0683e);
      addShrub(kit, qx, deckY + 12, promZ + 50, 11, Math.round(qx) + 3, 0x3c7d39);
      for (let k = 0; k < 9; k++) {
        const a = rand() * Math.PI * 2;
        const rr = 4 + rand() * 6;
        kit.add('gloss', new THREE.SphereGeometry(1.4 + rand(), 6, 5), trs(qx + Math.cos(a) * rr, deckY + 17 + rand() * 8, promZ + 50 + Math.sin(a) * rr), rand() > 0.3 ? 0xe83e8c : 0xffffff);
      }
    }
    addKiosk(kit, w * 0.5, deckY, promZ - 60, { body: 0xfffaf0, stripeA: 0x2ec4b6, stripeB: 0xffffff });
    addBeachBall(kit, w * 0.27, deckY, promZ + 48, 5, 3);
    addBeachBall(kit, w * 0.74, deckY, promZ + 40, 4.5, 4);
    for (const gx of [w * 0.15, w * 0.62, w * 0.86]) addSeagull(kit, trs(gx, deckY + 19.4, balZ, 0, rand() * 6, 0), 0.8);
    this.flushKit(kit, this.root);

    // Palms
    const palmKit = new DetailKit();
    const palmXs = [w * 0.08, w * 0.2, w * 0.42, w * 0.58, w * 0.8, w * 0.92];
    for (let i = 0; i < palmXs.length; i++) {
      const top = addPalmTrunk(palmKit, new THREE.Vector3(palmXs[i], deckY, promZ - 16 + (i % 2) * 10), {
        height: 86 + rand() * 12,
        lean: 12 + rand() * 10,
        leanAngle: (i % 2 === 0 ? Math.PI : 0) + (rand() - 0.5) * 0.8,
        seed: 610 + i,
      });
      const crown = new THREE.Group();
      crown.position.copy(top);
      const ck = new DetailKit();
      buildPalmCrown(ck, 1610 + i, 1, { base: 0x2f7a35, tip: 0x8cc04e });
      this.flushKit(ck, crown);
      this.root.add(crown);
      dynamicNodes.push(crown);
      this.palmTops.push({ group: crown, phase: i * 1.1 });
    }
    this.flushKit(palmKit, this.root);

    // Pastel swim rings drifting beyond the side buoy lines
    const raftColors = [0xff70a6, 0xffd166, 0x38bdf8, 0x52e5a8];
    const sideRafts: Array<[number, number]> = [
      [-105, h * 0.24],
      [-105, h * 0.76],
      [w + 105, h * 0.24],
      [w + 105, h * 0.76],
    ];
    for (let i = 0; i < sideRafts.length; i++) {
      const [rx, rz] = sideRafts[i];
      const rg = new THREE.Group();
      rg.position.set(rx, 0, rz);
      const rk = new DetailKit();
      addLifebuoy(rk, trs(0, 4, 0, Math.PI / 2, 0, 0), { radius: 27, tube: 9.5, band: raftColors[i], base: 0xffffff });
      this.flushKit(rk, rg);
      this.root.add(rg);
      dynamicNodes.push(rg);
      this.bobbingProps.push({ group: rg, baseY: 0, phase: i * 1.9 });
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
    const whState = engine?.whirlpoolState ?? null;
    const swirlPhase = whState ? whState.swirlPhase : time;
    const flowSigned = whState ? whState.flowSigned : 1;
    const flowStrength = whState ? whState.flowStrength : 1;
    const depthScale = getWhirlpoolDepthScale(whState);
    const warning = whState?.warningActive ? 1 : 0;
    const geyserU =
      whState && whState.geyserTimer > 0
        ? Math.max(0, Math.min(1, whState.geyserTimer / Math.max(0.01, whState.geyserDuration)))
        : 0;

    // Color-coded underwater turbine LED & shader accent state:
    // CW = Crystal Cyan, CCW = Luminous Mint, Reversal Warning = Warm Golden Amber Pulse, Geyser = Pearl White!
    const baseCol = (whState?.direction ?? 1) >= 0 ? this.colorCyan : this.colorMint;
    this.colorScratch.copy(baseCol);
    if (warning > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 10.5);
      this.colorScratch.lerp(this.colorAmber, 0.72 + 0.28 * pulse);
    }
    if (geyserU > 0) {
      this.colorScratch.lerp(this.colorWhite, Math.min(1, geyserU * 1.35));
    }

    // 1. Update Sculpted 3D Funnel Water Shader Uniforms
    this.waterMat.uniforms.uTime.value = time;
    this.waterMat.uniforms.uSwirlPhase.value = swirlPhase;
    this.waterMat.uniforms.uFlowSigned.value = flowSigned;
    this.waterMat.uniforms.uFlowStrength.value = flowStrength;
    this.waterMat.uniforms.uDepthScale.value = depthScale;
    this.waterMat.uniforms.uWarning.value = warning;
    this.waterMat.uniforms.uGeyser.value = Math.sin(geyserU * Math.PI);
    (this.waterMat.uniforms.uAccentColor.value as THREE.Color).copy(this.colorScratch);

    // 2. Underwater Turbine Blades & Glowing LED Status Rings
    this.turbineBlades.rotation.y = -swirlPhase * 3.4;
    this.ledRingMat.color.copy(this.colorScratch);
    this.ledRingMat.emissive.copy(this.colorScratch);
    this.ledRingMat.emissiveIntensity =
      1.85 + (warning > 0 ? Math.sin(time * 10.5) * 0.9 : 0) + geyserU * 2.5;
    this.innerLedMat.emissive.copy(this.colorScratch);
    this.innerLedMat.emissiveIntensity = 2.2 + geyserU * 3.4;

    // 3. Central Crystal Geyser Eruption Plume + Rainbow Mist + Sparkling Droplets
    if (geyserU > 0.005) {
      this.geyserGroup.visible = true;
      const env = Math.sin(geyserU * Math.PI); // 0 -> 1 -> 0 smooth eruption envelope
      const rise = 1 - geyserU;
      this.geyserMat.uniforms.uTime.value = time;
      this.geyserMat.uniforms.uIntensity.value = env;

      const colScaleY = 0.25 + env * 1.15;
      const colScaleXZ = 0.55 + env * 0.65;
      this.geyserOuterMesh.scale.set(colScaleXZ, colScaleY, colScaleXZ);
      this.geyserOuterMesh.rotation.y = time * 4.5;
      this.geyserCoreMesh.scale.set(colScaleXZ * 0.85, colScaleY * 1.04, colScaleXZ * 0.85);
      (this.geyserCoreMesh.material as THREE.MeshBasicMaterial).opacity = env * 0.78;

      this.geyserCrownMesh.scale.setScalar(0.55 + rise * 1.35);
      (this.geyserCrownMesh.material as THREE.MeshBasicMaterial).opacity = env * 0.82;

      this.geyserMistMesh.position.y = 90 + rise * 135;
      this.geyserMistMesh.scale.setScalar(0.75 + rise * 1.45);
      (this.geyserMistMesh.material as THREE.MeshBasicMaterial).opacity = env * 0.52;

      for (let i = 0; i < this.geyserDropSeeds.length; i++) {
        const s = this.geyserDropSeeds[i];
        const u = (rise * 1.55 * s.speed + s.phase) % 1;
        const r = s.rad * (0.4 + u * 1.55);
        const y = 30 + Math.sin(u * Math.PI) * 265;
        const sz = s.size * (1 - u * 0.55) * env;
        this.scratchObj.position.set(Math.cos(s.ang + time * 1.8) * r, y, Math.sin(s.ang + time * 1.8) * r);
        this.scratchObj.rotation.set(0, 0, 0);
        this.scratchObj.scale.set(sz, sz * 1.4, sz);
        this.scratchObj.updateMatrix();
        this.geyserDrops.setMatrixAt(i, this.scratchObj.matrix);
      }
      this.geyserDrops.instanceMatrix.needsUpdate = true;
    } else {
      this.geyserGroup.visible = false;
    }

    // 4. Orbiting Giant Glossy Inflatable Rubber Ducks + Live Water Foam Uniform Sync!
    const duckUniforms = this.waterMat.uniforms.uDucks.value as THREE.Vector4[];
    const ducks: readonly WhirlpoolDuckEntity[] = whState?.ducks ?? [];
    for (let i = 0; i < 4; i++) {
      const duck = ducks[i];
      if (!duck) {
        if (whState) duckUniforms[i].set(-9999, -9999, 1, 0);
        continue;
      }
      duckUniforms[i].set(duck.pos.x, duck.pos.y, duck.radius, 1);

      let slot = this.duckSlots.get(duck.id);
      if (!slot) {
        slot = buildGiantRubberDuck(
          duck.variant,
          duck.radius,
          this.duckWakeTex,
          (g) => this.trackGeo(g),
          (m) => this.trackMat(m)
        );
        this.root.add(slot.root);
        this.duckSlots.set(duck.id, slot);
      }

      const surf = evaluateWhirlpoolSurface(this.wh, duck.pos, whState);
      const bob = Math.sin(duck.bobPhase) * 2.4;
      slot.root.position.set(duck.pos.x, surf.z + bob, duck.pos.y);
      slot.root.rotation.order = 'YXZ';
      slot.root.rotation.y = -duck.facingAngle;

      // Natural inward bowl tilt + playful gentle side rock
      const fx = Math.cos(duck.facingAngle);
      const fy = Math.sin(duck.facingAngle);
      const rx = -fy;
      const ry = fx;
      const slopeRoll = -(surf.dzdx * rx + surf.dzdy * ry) * 0.9;
      const slopePitch = -(surf.dzdx * fx + surf.dzdy * fy) * 0.9;
      slot.root.rotation.z = slopePitch + Math.sin(duck.bobPhase * 0.75) * 0.04;
      slot.root.rotation.x = slopeRoll + Math.cos(duck.bobPhase * 0.9) * 0.05;

      // Q-bouncy PVC jelly squash & stretch on kayak bump / water jet splash!
      const sq = duck.squash;
      const scaleY = Math.max(0.72, Math.min(1.28, 1 - sq));
      const scaleXZ = Math.max(0.84, Math.min(1.24, 1 + sq * 0.56));
      slot.bodyPivot.scale.set(scaleXZ, scaleY, scaleXZ);
      slot.yellowMat.emissiveIntensity = 0.12 + duck.hitFlash * 2.2;

      // Trailing wake scales smoothly with vortex speed (fades gracefully during calm reversal!)
      slot.wakeMat.opacity = 0.12 + 0.54 * flowStrength;
      const wScale = 0.55 + 0.65 * flowStrength;
      slot.wakeLeft.scale.set(wScale, 1, 0.85 + 0.25 * flowStrength);
      slot.wakeRight.scale.set(wScale, 1, 0.85 + 0.25 * flowStrength);
    }

    // 5. Four Directional Flow Beacons (track live funnel depth + swivel arrows smoothly along CW/CCW tangent!)
    const targetDir = whState?.warningActive && whState.warningProgress > 0.45 ? -(whState.direction) : (whState?.direction ?? 1);
    for (const b of this.flowBeacons) {
      const bx = b.group.position.x;
      const bz = b.group.position.z;
      const surfZ = evaluateWhirlpoolSurface(this.wh, { x: bx, y: bz }, whState).z;
      b.group.position.y = surfZ + b.baseY + Math.sin(time * 2.2 + b.phase) * 1.9;
      const tangentWorld = b.orbitAngle + (targetDir >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const targetRotY = -tangentWorld;
      let diff = targetRotY - b.vane.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      b.vane.rotation.y += diff * 0.12;
      b.ledMat.color.copy(this.colorScratch);
      b.ledMat.emissive.copy(this.colorScratch);
      b.ledMat.emissiveIntensity = 1.45 + (warning > 0 ? Math.sin(time * 10.5) * 0.85 : 0);
    }

    // 6. Gentle bobbing on corner umbrella islands, buoy posts & side rafts
    for (const bp of this.bobbingProps) {
      bp.group.position.y = bp.baseY + Math.sin(time * 2.0 + bp.phase) * 1.8;
      bp.group.rotation.z = Math.sin(time * 1.55 + bp.phase) * 0.04;
      bp.group.rotation.x = Math.cos(time * 1.35 + bp.phase) * 0.035;
    }

    // 7. Bobbing buoy lane floats
    for (const lf of this.laneFloats) {
      for (let i = 0; i < lf.coords.length; i++) {
        const c = lf.coords[i];
        this.scratchObj.position.set(c.x, 1.8 + Math.sin(time * 2.5 + c.phase) * 1.0, c.z);
        this.scratchObj.rotation.set(c.vertical ? Math.PI / 2 : 0, 0, c.vertical ? 0 : Math.PI / 2);
        this.scratchObj.scale.set(1, 1, 1);
        this.scratchObj.updateMatrix();
        lf.mesh.setMatrixAt(i, this.scratchObj.matrix);
      }
      lf.mesh.instanceMatrix.needsUpdate = true;
    }

    // 8. Fluttering dock pennant flags & swaying palm fronds
    for (const fl of this.flagMeshes) {
      fl.mesh.rotation.y = fl.baseRotY + Math.sin(time * 4.5 + fl.phase) * 0.24;
    }
    for (const pt of this.palmTops) {
      pt.group.rotation.z = Math.sin(time * 1.45 + pt.phase) * 0.075;
      pt.group.rotation.x = Math.cos(time * 1.15 + pt.phase) * 0.045;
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
