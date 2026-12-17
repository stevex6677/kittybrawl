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
        vec3 shallowAqua = vec3(0.19, 0.83, 0.90);
        vec3 midTurquoise = vec3(0.07, 0.62, 0.81);
        vec3 deepSapphire = vec3(0.025, 0.28, 0.52);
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
        col += vec3(0.45, 0.95, 1.0) * caustic * (0.28 - 0.16 * vFunnelU);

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
        col += vec3(0.55, 0.94, 1.0) * fresnel * (0.28 + 0.22 * vFunnelU);
        col += vec3(1.0, 0.99, 0.92) * spec;

        // Composite crisp luminous foam
        float totalFoam = clamp(swirlFoam + throatFoam * 0.88 + shoreFoam * 0.92, 0.0, 1.0);
        col = mix(col, vec3(0.95, 0.995, 1.0), totalFoam);

        // Translucent outer pool showing mosaic tiles underneath, richer crystal depth down the funnel
        float alpha = mix(0.74, 0.91, smoothstep(0.1, 0.85, vFunnelU));
        alpha = max(alpha, totalFoam * 0.95);
        // Subtle window in the very center throat so the glowing underwater turbine shines right through!
        alpha = mix(alpha, 0.68, smoothstep(eyeR * 0.85, eyeR * 0.15, r) * (1.0 - uGeyser * 0.6));

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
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
        gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.95));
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

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;
    this.wh = wp.whirlpool!;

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
      this.buildStartingDock(dock, plankTex, dynamicNodes);
    }
    this.buildBuoyPerimeter(arena, dynamicNodes);
    for (const obs of arena.obstacles) {
      if (obs.prop === 'sea-float') {
        this.buildFloatingUmbrellaIsland(obs, plankTex, dynamicNodes);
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

    const deckTex = this.trackTex(plankTex.clone());
    deckTex.needsUpdate = true;
    deckTex.repeat.set(Math.max(1, dock.w / 110), Math.max(2, dock.h / 115));

    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.76 }));
    const pilingMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x734928, roughness: 0.86 }));
    const trimMat = this.trackMat(new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.36 }));
    const creamMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfaf5eb, roughness: 0.44 }));
    const brassMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.28, metalness: 0.72 }));

    const deck = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(dock.w, 12, dock.h, 3, 3.2)),
      deckMat
    );
    deck.position.set(cx, topY - 6, cz);
    deck.castShadow = true;
    deck.receiveShadow = true;
    dockGroup.add(deck);

    // Crisp colored water-facing edge bumper
    const edgeX = isLeft ? dock.x + dock.w - 4.5 : dock.x + 4.5;
    const bumper = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(9, 10, dock.h - 14, 2, 3)),
      trimMat
    );
    bumper.position.set(edgeX, topY - 4.5, cz);
    dockGroup.add(bumper);

    // Timber pilings & white mooring bollards
    const zSteps = 5;
    for (let i = 0; i < zSteps; i++) {
      const pz = dock.y + 18 + (i / (zSteps - 1)) * (dock.h - 36);
      for (const px of [dock.x + 14, dock.x + dock.w - 14]) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(8.2, 9.2, topY + 34, 12)), pilingMat);
        post.position.set(px, topY * 0.5 - 12, pz);
        post.castShadow = true;
        dockGroup.add(post);
        if (i === 0 || i === zSteps - 1) {
          const cap = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(9.6, 9.6, 5, 12)), creamMat);
          cap.position.set(px, topY + 7.5, pz);
          const band = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(9.2, 9.2, 4, 12)), trimMat);
          band.position.set(px, topY + 3.2, pz);
          dockGroup.add(cap, band);
        }
      }
      if (i > 0 && i < zSteps - 1) {
        const cleat = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(5, 3.5, 18, 2, 1.2)), brassMat);
        cleat.position.set(isLeft ? dock.x + dock.w - 14 : dock.x + 14, topY + 1.8, pz);
        dockGroup.add(cleat);
      }
    }

    // Team pennant flags at north & south dock ends
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(isLeft ? 30 : -30, -6);
    flagShape.lineTo(0, -16);
    flagShape.closePath();
    const flagGeo = this.trackGeo(new THREE.ShapeGeometry(flagShape));
    const flagMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.42, side: THREE.DoubleSide })
    );
    const poleX = isLeft ? dock.x + 18 : dock.x + dock.w - 18;
    for (const fz of [dock.y + 24, dock.y + dock.h - 24]) {
      const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.0, 2.5, 62, 8)), creamMat);
      pole.position.set(poleX, topY + 31, fz);
      const finial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(3.5, 10, 8)), brassMat);
      finial.position.set(poleX, topY + 63, fz);
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(poleX, topY + 60, fz);
      dockGroup.add(pole, finial, flag);
      dynamicNodes.push(flag);
      this.flagMeshes.push({ mesh: flag, phase: fz * 0.015 + dock.side, baseRotY: 0 });
    }

    // Resort life ring mounted on outer edge
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: this.trackTex(makeStripeTexture('#ff6b57', '#ffffff', 8)), roughness: 0.32 })
    );
    const lifeRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(13, 4.2, 10, 22)), ringMat);
    lifeRing.rotation.x = Math.PI / 2;
    lifeRing.position.set(isLeft ? dock.x + 26 : dock.x + dock.w - 26, topY + 4, cz);
    dockGroup.add(lifeRing);
  }

  private buildFloatingUmbrellaIsland(
    obs: RectObstacle,
    plankTex: THREE.CanvasTexture,
    dynamicNodes: THREE.Object3D[]
  ): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;

    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.root.add(g);
    dynamicNodes.push(g);
    this.bobbingProps.push({ group: g, baseY: 0, phase: cx * 0.011 + cz * 0.013 });

    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.72 }));
    const rimMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.3 }));
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: cx < this.arena.width * 0.5 ? 0xff7b54 : 0x38bdf8,
        roughness: 0.28,
      })
    );

    const hull = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(r * 0.96, r * 0.88, 15, 28)), rimMat);
    hull.position.y = 4.5;
    hull.castShadow = true;
    hull.receiveShadow = true;
    const deck = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(r * 0.84, r * 0.84, 3.2, 24)), deckMat);
    deck.position.y = 12.2;
    deck.receiveShadow = true;
    const bumper = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(r * 0.96, 4.5, 10, 30)), accentMat);
    bumper.rotation.x = Math.PI / 2;
    bumper.position.y = 6;
    g.add(hull, deck, bumper);

    // Vibrant Resort Striped Beach Umbrella!
    const poleMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfdf8ef, roughness: 0.35 }));
    const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.6, 3.0, 56, 10)), poleMat);
    pole.position.y = 38;
    pole.castShadow = true;

    const stripeCol = (cx < this.arena.width * 0.5) !== (cz < this.arena.height * 0.5) ? '#ff6b6b' : '#2ec4b6';
    const canopyTex = this.trackTex(makeStripeTexture(stripeCol, '#fffdf5', 10));
    const canopyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: canopyTex, roughness: 0.45, side: THREE.DoubleSide })
    );
    const canopy = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(r * 0.88, 22, 16, 1, true)), canopyMat);
    canopy.position.y = 65;
    canopy.castShadow = true;
    const knob = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(4, 10, 8)), accentMat);
    knob.position.y = 76.5;

    g.add(pole, canopy, knob);
    this.occlusionFader.addBox(g, obs, 66);
  }

  private buildBuoyPerimeter(arena: ArenaMap, dynamicNodes: THREE.Object3D[]): void {
    const bnd = getWaterParkBuoyBounds(arena);
    const orangeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff6d38, roughness: 0.28 }));
    const whiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfafcff, roughness: 0.28 }));
    const ropeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.8 }));

    const floatGeo = this.trackGeo(new THREE.CylinderGeometry(5.2, 5.2, 13, 10));
    const orangeCoords: Array<{ x: number; z: number; phase: number; vertical: boolean }> = [];
    const whiteCoords: Array<{ x: number; z: number; phase: number; vertical: boolean }> = [];

    const addEdge = (x1: number, z1: number, x2: number, z2: number, vertical: boolean) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const rope = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.5, 1.5, len, 6)), ropeMat);
      rope.position.set((x1 + x2) * 0.5, 1.5, (z1 + z2) * 0.5);
      if (vertical) rope.rotation.x = Math.PI / 2;
      else rope.rotation.z = Math.PI / 2;
      this.root.add(rope);

      const count = Math.max(8, Math.floor(len / 44));
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const coord = {
          x: x1 + (x2 - x1) * t,
          z: z1 + (z2 - z1) * t,
          phase: i * 0.65 + (vertical ? 1.5 : 0),
          vertical,
        };
        if (i % 2 === 0) orangeCoords.push(coord);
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
      this.root.add(inst);
      dynamicNodes.push(inst);
      this.laneFloats.push({ mesh: inst, coords: [...coords] });
    }

    // 4 Corner Buoy Posts
    for (const [cx, cz] of [
      [bnd.minX, bnd.minY],
      [bnd.maxX, bnd.minY],
      [bnd.minX, bnd.maxY],
      [bnd.maxX, bnd.maxY],
    ]) {
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const base = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(12, 14, 10, 14)), orangeMat);
      base.position.y = 4;
      const top = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(8.5, 12, 10)), whiteMat);
      top.position.y = 14;
      g.add(base, top);
      this.root.add(g);
      dynamicNodes.push(g);
      this.bobbingProps.push({ group: g, baseY: 0, phase: cx * 0.01 + cz * 0.01 });
    }
  }

  private buildResortBackdrop(
    arena: ArenaMap,
    plankTex: THREE.CanvasTexture,
    dynamicNodes: THREE.Object3D[]
  ): void {
    const { width: w, height: h } = arena;
    const promW = w + 180;
    const promH = 148;
    const promZ = -132;

    // Mediterranean Cream-Stone & Sunlit Teak North Resort Boardwalk
    const deckTex = this.trackTex(plankTex.clone());
    deckTex.needsUpdate = true;
    deckTex.repeat.set(14, 1.5);
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.72 }));
    const stoneMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.65 }));

    const boardwalk = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(promW, 20, promH, 3, 5)),
      deckMat
    );
    boardwalk.position.set(w * 0.5, 10, promZ);
    boardwalk.receiveShadow = true;
    const coping = new THREE.Mesh(
      this.trackGeo(new RoundedBoxGeometry(promW + 18, 22, 16, 2, 4)),
      stoneMat
    );
    coping.position.set(w * 0.5, 11, promZ + promH * 0.5);
    this.root.add(boardwalk, coping);

    // Twin Iconic Translucent Pastel Water Park Slides flanking the north promenade!
    const buildSlide = (sx: number, mirror: number, colorHex: number) => {
      const pts = [
        new THREE.Vector3(sx, 148, promZ - 32),
        new THREE.Vector3(sx + mirror * 62, 118, promZ - 14),
        new THREE.Vector3(sx - mirror * 36, 78, promZ + 22),
        new THREE.Vector3(sx + mirror * 28, 38, promZ + 58),
        new THREE.Vector3(sx + mirror * 16, 8, promZ + 96),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = this.trackGeo(new THREE.TubeGeometry(curve, 36, 18, 14, false));
      const slideMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.16,
          metalness: 0.08,
        })
      );
      const slide = new THREE.Mesh(tubeGeo, slideMat);
      slide.castShadow = true;
      this.root.add(slide);

      // Tower column & parasol top
      const towerMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.45 }));
      const tower = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(16, 20, 152, 14)), towerMat);
      tower.position.set(sx, 76, promZ - 34);
      const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(42, 24, 14)), slideMat);
      roof.position.set(sx, 164, promZ - 34);
      this.root.add(tower, roof);
    };
    buildSlide(w * 0.32, 1, 0xff6b6b);
    buildSlide(w * 0.68, -1, 0x38bdf8);

    // Center Resort Lifeguard / Vortex Control Pavilion on the North Boardwalk
    const pavMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.4 }));
    const roofMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: this.trackTex(makeStripeTexture('#2ec4b6', '#ffffff', 8)), roughness: 0.4 })
    );
    const pav = new THREE.Group();
    pav.position.set(w * 0.5, 20, promZ - 6);
    for (const [px, pz] of [
      [-34, -22],
      [34, -22],
      [-34, 22],
      [34, 22],
    ]) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(3.2, 3.8, 52, 8)), pavMat);
      leg.position.set(px, 26, pz);
      pav.add(leg);
    }
    const pavFloor = new THREE.Mesh(this.trackGeo(new RoundedBoxGeometry(78, 7, 54, 2, 2)), pavMat);
    pavFloor.position.y = 48;
    const pavRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(58, 28, 4)), roofMat);
    pavRoof.rotation.y = Math.PI / 4;
    pavRoof.position.y = 86;
    pav.add(pavFloor, pavRoof);
    this.root.add(pav);

    // Swaying Tropical Palm Trees along the North Promenade
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xa47148, roughness: 0.85 }));
    const frondMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2eb872, roughness: 0.55, side: THREE.DoubleSide })
    );
    const palmXs = [w * 0.08, w * 0.2, w * 0.42, w * 0.58, w * 0.8, w * 0.92];
    for (let i = 0; i < palmXs.length; i++) {
      const px = palmXs[i];
      const trunk = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(5.5, 9.5, 92, 10)), trunkMat);
      trunk.position.set(px, 64, promZ - 12);
      trunk.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.08;
      this.root.add(trunk);

      const crown = new THREE.Group();
      crown.position.set(px + (i % 2 === 0 ? -7 : 7), 108, promZ - 12);
      for (let f = 0; f < 6; f++) {
        const fa = (f / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(1, 10, 6)), frondMat);
        frond.scale.set(30, 3.2, 10);
        frond.position.set(Math.cos(fa) * 20, -4, Math.sin(fa) * 20);
        frond.rotation.y = -fa;
        frond.rotation.z = -0.35;
        crown.add(frond);
      }
      this.root.add(crown);
      dynamicNodes.push(crown);
      this.palmTops.push({ group: crown, phase: i * 1.1 });
    }

    // Scenic pastel swim-ring rafts floating peacefully beyond the side buoy borders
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
      const ringMat = this.trackMat(new THREE.MeshStandardMaterial({ color: raftColors[i], roughness: 0.22 }));
      const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(28, 9.5, 12, 26)), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 4;
      rg.add(ring);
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
