import * as THREE from 'three';
import type { SceneState } from './prefs';
import { addResortLighting, shadowVertex, waterOptics, waterUniforms } from './waterOptics';
import { WaterParkAssets } from './waterparkAssets';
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

const FLUME_X = 165;
const FLUME_Z = 171;
// End of the Blender path is 57 cm inboard of the axis, 92 cm south.
const FLUME_OUTLET = new THREE.Vector2(FLUME_X - 57, FLUME_Z + 92);

function sandLine(z: number, side: number) {
  return 97 + 31 * Math.sin(z * .007 + side) + 24 * Math.cos(z * .014) +
    172 * Math.exp(-(((z - FLUME_Z) / 155) ** 2)) + 19 * vnoise3(0, 0, z * .023, 114);
}

function createLagoonWaterMaterial(arena: ArenaMap, assets: WaterParkAssets): THREE.ShaderMaterial {
  const wp = arena.waterpark!;
  const leftDock = wp.docks[0];
  const rightDock = wp.docks[1];

  // Use the collision footprints to place foam at the waterline.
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
    lights: true,
    uniforms: {
      ...waterUniforms(assets),
      uOutlet: { value: FLUME_OUTLET },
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
      #include <common>
      #include <shadowmap_pars_vertex>
      uniform float uTime;
      varying vec3 vWorldPos;
      attribute float beachDistance;
      varying float vBeach;

      void main() {
        vBeach = beachDistance;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.022 + uTime * 1.9 + wp.z * 0.011);
        float w2 = cos(wp.z * 0.026 - uTime * 1.55 + wp.x * 0.014);
        float w3 = sin((wp.x - wp.z) * 0.018 + uTime * 2.35);
        float wave = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18);
        wp.y += wave * 1.15;
        vWorldPos = wp.xyz;
        ${shadowVertex}
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterOptics}
      varying float vBeach;
      uniform vec2 uOutlet;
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

      float boxSdf(vec2 p, vec4 b) {
        vec2 c = 0.5 * (b.xy + b.zw);
        vec2 e = 0.5 * (b.zw - b.xy);
        vec2 q = abs(p - c) - e;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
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

        vec4 ripple = waves(xz);
        vec3 N = normalize(vec3(ripple.x, 1.0, ripple.y));
        float grain = ripple.a - .5;
        float shoal = texture2D(uRipple, xz / 3490.0).a;
        float outside = max(max(uBuoyBounds.x - xz.x, xz.x - uBuoyBounds.z),
                            max(uBuoyBounds.y - xz.y, xz.y - uBuoyBounds.w));
        float offshore = smoothstep(-18.0, 105.0, outside);
        float beach = 1.0 - smoothstep(-14.0, 135.0, vBeach + grain * 15.0);
        float shallowMix = 1.0 - smoothstep(-6.0, 145.0, dShore + 54.0 * (shoal - .5) + grain * 14.0);
        float depth = clamp(.38 + distCenter * .26 + (shoal - .5) * .65 - offshore * .52, 0.0, 1.0);
        vec3 col = mix(vec3(.003, .072, .15), vec3(.002, .37, .45), depth);
        col = mix(col, vec3(.034, .52, .46), shallowMix * .81);
        col = mix(col, vec3(.16, .64, .50), beach);
        col *= .78 + ripple.b * (.39 + shallowMix * .67);
        col *= .49 + .51 * smoothstep(-8.0, 23.0, dShore + grain * 8.0);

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

            vec4 current = waves(vec2(flowX * .58 - uTime * 163.0, flowY * 1.6));
            col = mix(col, vec3(.01, .42, .51) * (.86 + current.b * .52), streamMask * .77);

            // Multi-layered braided whitewater foam ribbons (domain-warped FBM stretched 6:1 along flow!)
            float warp = fbm(vec2(flowX * 0.012 - uTime * 3.8, flowY * 0.042)) * 18.0;
            float streakA = fbm(vec2(flowX * 0.009 - uTime * 5.4, (flowY + warp) * 0.085));
            float streakB = fbm(vec2(flowX * 0.015 - uTime * 7.2, (flowY - warp * 0.6) * 0.13));
            float ribbons = smoothstep(0.54, 0.80, streakA) * 0.72 + smoothstep(0.59, 0.84, streakB) * 0.52;

            // Sleek natural V-shaped standing-wave current crests (tip leads forward along flow, wings trail back!)
            float vDist = flowX + abs(flowY) * 1.15 - uTime * 395.0 + current.a * 13.0;
            float waveCrest = smoothstep(0.58, 0.95, sin(vDist * 0.068)) * (1.0 - smoothstep(0.55, 0.96, acrossNorm));
            float crestNoise = 0.55 + 0.45 * vnoise(vec2(flowX * 0.025 - uTime * 3.5, flowY * 0.055));
            float naturalChevrons = waveCrest * crestNoise * current.a * .74;

            // Turbulent frothy edge eddies along the stream banks
            float bankEdge = smoothstep(0.52, 0.88, acrossNorm) * bankFade;
            float bankFroth = bankEdge * smoothstep(0.44, 0.74, fbm(vec2(flowX * 0.018 - uTime * 2.9, flowY * 0.07)));

            // Perturb surface normal along the swift ripples for realistic specular sparkle!
            N = normalize(N + vec3(-dir * waveCrest * streamMask * 0.11, 0.0, sin(flowY * 0.12) * streamMask * 0.14));

            float localFoam = clamp((ribbons * 0.72 + naturalChevrons + bankFroth * 0.85) * streamMask, 0.0, 0.92);
            rapidFoamTotal = max(rapidFoamTotal, localFoam);
          }
        }

        // --- WATERFALL PLUNGE BASIN: Churning Aerated Turquoise & Radiating Surf Rings! ---
        float wfCenterX = 0.5 * (uWaterfallPool.x + uWaterfallPool.z);
        float wfHalfW = 0.5 * (uWaterfallPool.z - uWaterfallPool.x);
        float wfSplashZ = uWaterfallPool.w + 58.0;
        float wfDx = max(0.0, abs(xz.x - wfCenterX) - (wfHalfW - 18.0));
        float wfDz = xz.y - wfSplashZ;
        float wfDist = length(vec2(wfDx, max(0.0, wfDz)));
        float wfPlungeMask = (1.0 - smoothstep(0.0, 175.0, wfDist)) * smoothstep(-36.0, 12.0, wfDz);
        float wfBoilFoam = 0.0;
        if (wfPlungeMask > 0.005) {
          // Luminous oxygenated aquamarine plunge-pool glow!
          col = mix(col, vec3(.036, .46, .47), wfPlungeMask * 0.68);
          vec4 boil = waves(vec2(xz.x * 1.7, wfDz * 1.5 - uTime * 86.0));
          float spread = wfDist + boil.a * 42.0 + (shoal - .5) * 35.0;
          float impact = (1.0 - smoothstep(18.0, 85.0, spread)) * smoothstep(-27.0, 2.0, wfDz);
          float surf = sin(spread * .145 - uTime * 6.0 + grain * 4.0 + sin(xz.x * .059) * 1.9);
          wfBoilFoam = clamp(impact * (.46 + boil.a + boil.b * .34) +
              smoothstep(.48, .99, surf) * wfPlungeMask * boil.a * .48, 0.0, 1.0);
        }

        // Organic scalloped double-band breaking surf foam hugging every dock, breakwater, cliff & buoy!
        float jitter = sin(xz.x * 0.055 + xz.y * 0.045 + uTime * 1.4) * 3.2
                     + cos(xz.x * 0.11 - xz.y * 0.09 - uTime * 1.9) * 1.6;
        float dFoam = dShore + jitter + grain * 16.0;
        float contactFoam = 1.0 - smoothstep(0.0, 7.5, max(0.0, dFoam));
        float waveBand1 = (1.0 - smoothstep(3.0, 26.0, max(0.0, dShore))) *
          smoothstep(0.32, 0.82, sin(dFoam * 0.34 - uTime * 3.1));
        float waveBand2 = (1.0 - smoothstep(14.0, 38.0, max(0.0, dShore))) *
          smoothstep(0.52, 0.92, sin(dFoam * 0.24 - uTime * 2.2 + 1.8));
        float shoreFoam = (contactFoam * .78 + waveBand1 * .38 + waveBand2 * .21) *
            smoothstep(.31, .83, ripple.a);
        if (vBeach < 110.0) {
          // The surge and ebb follow the same irregular contour as the shelf.
          float wet = vBeach + grain * 11.0 + sin(.048 * xz.y + uTime * 1.6) * 3.;
          float swash = 1.0 - smoothstep(0.0, 19.0, abs(wet));
          float border = max(0.0, max(-xz.x, xz.x - uArenaSize.x));
          vec2 runout = (vec2(border, xz.y) - uOutlet - vec2(0., 9.)) * vec2(1.3, .78);
          float spray = 1.0 - smoothstep(3., 32., length(runout) + grain * 24.);
          shoreFoam = max(shoreFoam, (.84 * swash + spray) * smoothstep(.2, .68, ripple.a + .15 * ripple.b));
        }
        float totalFoam = clamp(max(max(shoreFoam, rapidFoamTotal), wfBoilFoam), 0.0, 1.0);
        col = lightWater(col, vWorldPos, N, totalFoam);
        float alpha = .94 - shallowMix * .16 - beach * .51 + totalFoam * .22 + rapidMaskTotal * .04;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, .99));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

// -----------------------------------------------------------------------------
// Custom Optical GLSL Shaders for Elevated Waterfall Pool, Pouring Falls,
// Volumetric Spray Mist & Anti-Gravity Upward Rapid Flumes!
// -----------------------------------------------------------------------------

function createUpperPoolWaterMaterial(pool: WaterfallPoolZone, assets: WaterParkAssets): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    lights: true,
    uniforms: {
      ...waterUniforms(assets),
      uPoolBounds: { value: new THREE.Vector4(pool.x, pool.y, pool.x + pool.w, pool.dropEdgeY) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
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
        ${shadowVertex}
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterOptics}
      uniform vec4 uPoolBounds;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec2 xz = vWorldPos.xz;
        float southFrac = clamp((xz.y - uPoolBounds.y) / max(1.0, uPoolBounds.w - uPoolBounds.y), 0.0, 1.0);
        float edgeX = min(xz.x - uPoolBounds.x, uPoolBounds.z - xz.x);
        float edgeNorth = xz.y - uPoolBounds.y;

        vec4 ripple = waves(xz - vec2(0.0, uTime * 38.0));
        vec3 col = mix(vec3(.006, .24, .33), vec3(.036, .52, .49), southFrac);
        col *= .78 + ripple.b * .88;
        // Southward laminar foam streaks stretching as water accelerates over the falls lip!
        float streakNoise = fbm(vec2(xz.x * 0.055, xz.y * 0.018 - uTime * 2.6));
        float pullStreaks = smoothstep(0.55, 0.82, streakNoise) * smoothstep(0.22, 0.95, southFrac);

        // Gentle southward wave-crest current lines
        float southRip = smoothstep(0.64, 0.95, sin(xz.y * 0.095 - uTime * 4.4 + streakNoise * 2.2)) * smoothstep(0.15, 0.85, southFrac);

        // North rock-wall contact foam & glistening white waterfall-lip roller crest!
        float northFoam = (1.0 - smoothstep(0.0, 22.0, edgeNorth)) * (0.55 + 0.45 * vnoise(vec2(xz.x * 0.08, uTime * 1.6)));
        float lipRoller = smoothstep(.77, 1.0, southFrac) * (.16 + ripple.a * .58 + ripple.b * .38);
        float cornerFoam = (1.0 - smoothstep(0.0, 18.0, edgeX)) * smoothstep(0.62, 0.96, southFrac) * 0.65;

        float foam = clamp(pullStreaks * .36 + southRip * ripple.a * .24 + northFoam * .82 + lipRoller + cornerFoam, 0.0, 1.0);
        vec3 N = normalize(vec3(ripple.x, 1.0, ripple.y));
        col = lightWater(col, vWorldPos, N, foam);
        float join = 1.0 - smoothstep(4.0, 46.0, edgeX);
        gl_FragColor = vec4(col, mix(.84 + foam * .14, 1.0, join));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

/** Dual-layer realistic curved parabolic Waterfall Curtain GLSL shader (Layer 0 = aqua sheet, Layer 1 = outer spray veil). */
function createWaterfallCurtainMaterial(outerVeil: boolean, assets: WaterParkAssets): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    lights: true,
    uniforms: {
      ...waterUniforms(assets),
      uOuterVeil: { value: outerVeil ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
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
        ${shadowVertex}
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterOptics}
      uniform float uOuterVeil;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;

      void main() {
        // The mesh drops quadratically, so constant UV velocity accelerates
        // each filament as it falls. Break up the sheet at three scales.
        float fall = 1.0 - vUv.y;
        float x = vWorldPos.x;
        float travel = fall - uTime * .94;
        vec4 surge = texture2D(uRipple, vec2(x * .0015, travel * .056));
        vec4 lace = texture2D(uRipple, vec2(x * .004 + surge.r * .008, travel * .143));
        vec4 spray = texture2D(uRipple, vec2(x * .009 + lace.g * .013, travel * .48));
        float line = .43 * surge.a + .32 * lace.a + .25 * spray.a;
        float side = smoothstep(.0, .036, min(vUv.x, 1.0 - vUv.x));
        float plunge = smoothstep(.48, 1.0, fall + (surge.r - .5) * .35);
        float crest = 1.0 - smoothstep(0.0, .35, fall);
        float strands = smoothstep(.43, .73, line + .08 * spray.b);
        if (uOuterVeil > .5) {
          float alpha = smoothstep(.53, .84, line + .19 * spray.b + .15 * plunge);
          gl_FragColor = vec4(1.02, 1.24, 1.31, .72 * alpha * side * smoothstep(.0, .14, fall));
        } else {
          vec3 tint = mix(vec3(.006, .14, .17), vec3(.055, .61, .63), surge.r);
          vec3 N = normalize(vNormalW + vec3((lace.r - .5) * .69, (spray.g - .5) * .31, 0.0));
          float foam = clamp(.72 * strands + .31 * plunge + .34 * crest, 0.0, 1.0);
          vec3 col = lightWater(tint, vWorldPos, N, foam);
          if (side < .02) discard;
          gl_FragColor = vec4(col, (.94 + .06 * foam) * side);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: !outerVeil,
    side: THREE.FrontSide,
  });
}

/** Volumetric billowing whitewater mist & spray plume shader along the waterfall splashdown base (zero hard edges!). */
function createWaterfallMistMaterial(ripples: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uRipple: { value: ripples } },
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

      uniform sampler2D uRipple;

      void main() {
        vec2 uv = vUv * vec2(.68, .092) - vec2(.017, .082) * uTime;
        vec4 cloud = texture2D(uRipple, uv * .43);
        vec4 mist = texture2D(uRipple, uv + cloud.rg * .043);
        float edge = smoothstep(0.0, .1, min(vUv.x, 1.0 - vUv.x));
        float height = vUv.y + (cloud.r - .5) * .46 + (mist.g - .5) * .21;
        float density = smoothstep(.08, .45, height) * (1.0 - smoothstep(.47, .96, height));
        float foam = smoothstep(.24, .79, mist.a * .64 + cloud.a * .36 + mist.b * .24);
        gl_FragColor = vec4(1.14, 1.37, 1.42, edge * density * foam * .51);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

/** Custom GLSL Anti-Gravity Upward Rapid Flume shader: crystal-aqua water, uphill-racing foam ribbons & hydro V-waves! */
function createUpwardRapidMaterial(ramp: RapidRampZone, assets: WaterParkAssets): THREE.ShaderMaterial {
  const uphillSign = ramp.side === 'left' ? 1.0 : -1.0;
  return new THREE.ShaderMaterial({
    lights: true,
    uniforms: {
      ...waterUniforms(assets),
      uUphillSign: { value: uphillSign },
      uRampLen: { value: ramp.w },
      uRampWidth: { value: ramp.h },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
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
        float endCalm = smoothstep(0.0, 0.1, along) * (1.0 - smoothstep(0.9, 1.0, along));
        pos.y += swell * endCalm;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        ${shadowVertex}
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterOptics}
      uniform float uUphillSign;
      uniform float uRampLen;
      uniform float uRampWidth;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      void main() {
        // along: 0 = lower lagoon intake mouth -> 1 = crest joining upper waterfall pool!
        float along = (uUphillSign > 0.0 ? vUv.x : (1.0 - vUv.x));
        float across = (vUv.y - 0.5) * 2.0; // -1..+1 across flume width
        float absAcross = abs(across);

        vec4 ripple = waves(vec2(vWorldPos.x - uTime * uUphillSign * 183.0, vWorldPos.z * 1.6));
        // Blend into the same southward drift as the upper pool at the crest.
        float crest = smoothstep(.77, .975, along);
        vec4 poolWave = waves(vWorldPos.xz - vec2(0.0, uTime * 38.0));
        ripple = mix(ripple, poolWave, crest);
        vec3 col = mix(vec3(.005, .17, .25), vec3(.014, .45, .51), 1.0 - absAcross);
        col = mix(col, mix(vec3(.006, .24, .33), vec3(.036, .52, .49), .5 - across * .38), crest);
        col *= .79 + ripple.b * .78;
        // Domain-warped braided whitewater ribbons surging UPHILL against gravity!
        float px = along * uRampLen;
        float py = across * uRampWidth * 0.5;
        float warp = fbm(vec2(px * 0.015 - uTime * 3.4, py * 0.045)) * 16.0;
        float streak1 = fbm(vec2(px * 0.012 - uTime * 4.8, (py + warp) * 0.075));
        float streak2 = fbm(vec2(px * 0.020 - uTime * 6.4, (py - warp * 0.5) * 0.11));
        float ribbons = smoothstep(0.50, 0.80, streak1) * 0.72 + smoothstep(0.56, 0.84, streak2) * 0.52;

        // Crisp organic uphill V-shaped hydro-jet standing waves (tip leads uphill, wings sweep back!)
        float vPhase = px + abs(py) * 1.05 - uTime * 320.0 + ripple.a * 12.0;
        float vWave = smoothstep(0.56, 0.96, sin(vPhase * 0.075)) * (1.0 - smoothstep(0.55, 0.95, absAcross));
        float vMod = 0.58 + 0.42 * vnoise(vec2(px * 0.025 - uTime * 3.8, py * 0.05));
        float standingWaves = vWave * vMod * 0.68;

        // Thick aerated white foam collars hugging both canyon rock walls + bubbling entry intake!
        float wallFoam = smoothstep(0.72, 0.98, absAcross) * (0.65 + 0.35 * fbm(vec2(px * 0.03 - uTime * 4.2, py * 0.08)));
        float intakeBoil = (1.0 - smoothstep(0.0, 0.16, along)) * (0.42 + 0.45 * fbm(vec2(px * 0.04 - uTime * 3.5, py * 0.06)));

        vec3 N = normalize(vNormalW + vec3(ripple.x - uUphillSign * vWave * .15, 0.0, ripple.y));
        float foam = clamp(ribbons * .58 + standingWaves * ripple.a + wallFoam * .8 + intakeBoil * .51, 0.0, 1.0);
        foam *= 1.0 - .9 * crest;
        col = lightWater(col, vWorldPos, N, foam);
        // Feather the lower intake into the lagoon.
        float endAlpha = smoothstep(0.0, 0.09, along);
        float alpha = mix((.84 + foam * .14) * endAlpha, 1.0, crest);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: true,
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
  private readonly assets = new WaterParkAssets();
  public loadState: SceneState = 'loading';
  get environment() { return this.assets.environment; }
  public readonly envIntensity = .32;
  public readonly ambientKind = 'sparkles' as const;
  public readonly ambientColorHex = '#e6fdff';

  private readonly sunLight: THREE.DirectionalLight;
  private waterMat?: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly bobbingBuoys: BobbingBuoy[] = [];
  private readonly laneFloats: { mesh: THREE.InstancedMesh; coords: Array<{ x: number; z: number; phase: number; vertical: boolean }> }[] = [];
  private readonly flagMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseRotY: number }> = [];
  private readonly palmTops: Array<{ group: THREE.Object3D; phase: number }> = [];
  private readonly slideSplashes: Array<{ mesh: THREE.Mesh; phase: number; baseScale: number }> = [];
  private readonly animatedShaders: THREE.ShaderMaterial[] = [];
  private readonly scratchObj = new THREE.Object3D();
  private readonly detail: DetailMaterialSet;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    this.detail = createDetailMaterials({ woodSeed: 417 });
    this.disposables.push(...this.detail.disposables);

    // --- 1. Sunlit Coastal Resort Lighting ---
    this.sunLight = addResortLighting(this.root, w, h);
    this.assets.load().then(() => {
      if (this.assets.disposed) return;
      this.build(arena);
      this.loadState = 'ready';
    }).catch(error => {
      if (this.assets.disposed) return;
      this.loadState = 'failed';
      console.error('Water Park loading failed', error);
    });
  }

  private build(arena: ArenaMap): void {
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;
    this.assets.applyMaterials(this.detail);

    // --- 2. Sunlit Sandy Seabed + Animated Translucent Lagoon Water ---
    const seabedGeo = new THREE.PlaneGeometry(w + 1700, h + 1500);
    const seabedMat = new THREE.MeshStandardMaterial({
      map: this.assets.sand, color: 0x268c98, roughness: 1,
    });
    const uv = seabedGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 12);
    this.disposables.push(seabedGeo, seabedMat);
    const seabed = new THREE.Mesh(seabedGeo, seabedMat);
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.set(w * 0.5, -22, h * 0.5);
    seabed.receiveShadow = true;
    this.root.add(seabed);

    const waterGeo = new THREE.PlaneGeometry(w + 1700, h + 1500, 156, 142);
    waterGeo.rotateX(-Math.PI / 2);
    const pos = waterGeo.attributes.position;
    const beachDistance = new THREE.BufferAttribute(new Float32Array(pos.count), 1);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const edge = sandLine(pos.getZ(i) + h * .5, Math.sign(x));
      beachDistance.setX(i, edge + w * .5 - Math.abs(x));
    }
    waterGeo.setAttribute('beachDistance', beachDistance);
    this.waterMat = createLagoonWaterMaterial(arena, this.assets);
    this.disposables.push(waterGeo, this.waterMat);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(w * 0.5, 0, h * 0.5);
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 1;
    this.root.add(waterMesh);

    // --- 3. Disconnected Left & Right Starting Timber Docks ---
    const dynamicNodes: THREE.Object3D[] = [waterMesh];
    for (const dock of wp.docks) {
      this.buildStartingDock(dock, dynamicNodes);
    }

    // --- 4. Four-Sided Floating Buoy Boundary Line ---
    this.buildBuoyPerimeter(arena, dynamicNodes);

    // --- 5. Long Stone Reef Breakwater Walls, Sea Reefs & Maritime Channel Buoys ---
    const rockTex = this.assets.rock.map;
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
    this.buildResortBackdrop(arena, this.assets.cedar.map, dynamicNodes);
    this.buildShore(arena, dynamicNodes);
    this.assets.buildPlants(this.root);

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
    return this.assets.flush(kit, parent, this.detail, opts);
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
    this.disposables.push(inst);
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

  /** Blender limestone outcrop with procedural tide-line corals. */
  private buildSeaReef(obs: RectObstacle): void {
    const cx = obs.x + obs.w * 0.5;
    const cz = obs.y + obs.h * 0.5;
    const r = obs.w * 0.5;
    const seed = Math.round(cx * 17 + cz * 31);
    const rand = mulberry32(seed);

    const group = new THREE.Group();
    this.root.add(group);
    const kit = new DetailKit();
    const reef = this.assets.place(group, 'Reef', cx, 0, cz, r / 50, rand() * Math.PI * 2);
    reef.scale.y = .94;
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
    this.flushKit(kit, group);
    this.occlusionFader.addBox(group, obs, 82);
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
    const canopy = this.assets.place(group, 'Parasol', 0, 10, 0, r / 44, .24, isLeft ? 0xff8516 : 0x00a999);
    canopy.scale.y = .84;
    kit.add('fabric', new THREE.BoxGeometry(14, 0.7, 24), trs(isLeft ? 10 : -10, 10.9, 4, 0, isLeft ? 0.3 : -0.3, 0), isLeft ? 0x4cc9f0 : 0xff8fab);
    kit.add('glass', new THREE.CylinderGeometry(1.8, 1.4, 5, 10), trs(isLeft ? -12 : 12, 13, -8), 0xffd6a5);
    kit.add('paint', new THREE.CylinderGeometry(0.3, 0.3, 6, 4), trs(isLeft ? -11.4 : 11.4, 16, -8, 0, 0, 0.3), 0xff4d6d);
    kit.add('gloss', new THREE.SphereGeometry(1.6, 8, 6), trs(isLeft ? -12 : 12, 15.2, -8.3), 0xffe066);
    for (const fz of [-1, 1]) kit.add('rubber', new RoundedBoxGeometry(3.6, 0.8, 9, 1, 0.4), trs(isLeft ? -4 + fz * 2.6 : 4 + fz * 2.6, 10.9, 14, 0, fz * 0.15, 0), 0xff5d8f);
    addLifebuoy(kit, trs(isLeft ? -r * 0.34 : r * 0.34, 12, -r * 0.24, Math.PI / 2, 0, 0), { radius: 6.6, tube: 2.1, band: 0xff4d4f });
    this.flushKit(kit, group);

    this.bobbingBuoys.push({ group, baseY: 2, phase: cx * 0.015 + cz * 0.012 });
    this.occlusionFader.addBox(group, obs, 72);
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
    const jetty = this.assets.place(group, 'Jetty', 0, 0, 0);
    jetty.scale.set(length / 190, 1, thickness / 56);
    if (cx > this.arena.width * .5) jetty.rotation.y = Math.PI;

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

  private buildResortBackdrop(arena: ArenaMap, plankTex: THREE.Texture, dynamicNodes: THREE.Object3D[]): void {
    const { width: w } = arena;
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
  }

  /** Islands stay outside the buoy ropes, including on the large course. */
  private buildShore(arena: ArenaMap, dynamicNodes: THREE.Object3D[]): void {
    const { width: w, height: h } = arena;
    const rand = mulberry32(1754);
    const kit = new DetailKit();
    const beach = this.trackMat(new THREE.MeshStandardMaterial({ map: this.assets.sand, roughness: .96, vertexColors: true }));
    const palm = (x: number, y: number, z: number, size: number, yaw: number) => {
      const trunk = this.assets.place(this.root, 'Trunk', x, y, z, size, yaw);
      const tip = trunk.localToWorld(new THREE.Vector3(Math.cos(.4) * 46, 145, Math.sin(.4) * 46));
      this.addPalmCrown(tip, rand() * 50, size * 1.14, dynamicNodes, rand() * 6);
    };
    for (const side of [-1, 1]) {
      const X = (inset: number) => side < 0 ? -inset : w + inset;
      for (const px of [316, 411]) {
        palm(X(px), 14, -13 + rand() * 66, 1.18, rand() * 6);
        this.assets.place(this.root, 'Reef', X(px), 6, -24, 1.87, rand() * 6);
      }
      for (let i = 0; i < 11; i++) {
        this.assets.plant(X(310 + i * 26), 14, -80 - i * 15, 2 + .46 * Math.sin(i), i * 2.4);
      }
      const x = X(FLUME_X);
      const z = FLUME_Z;
      const color = side < 0 ? 0xff5522 : 0x00b6c9;
      const flume = this.assets.place(this.root, 'Flume', x, 0, z, 1, 0, color);
      flume.scale.x = -side;
      addSlideTower(kit, X(266), 10, z - 96, { size: 58, height: 143, canopy: color, canopy2: 0xfffcec });

      // A gently scalloped sand shelf with a darker band of wet intertidal sand.
      const geo = this.trackGeo(new THREE.PlaneGeometry(850, h + 1500, 68, 168).rotateX(-Math.PI / 2));
      const { position, uv } = geo.attributes;
      const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
      for (let i = 0; i < position.count; i++) {
        const depth = position.getZ(i) + h * .5;
        const inland = 425 + side * position.getX(i);
        const edge = sandLine(depth, side);
        const elevation = 21 * Math.tanh((inland - edge) * .022) - 2;
        position.setY(i, elevation);
        const dry = THREE.MathUtils.smoothstep(elevation, -1, 13);
        const shelf = THREE.MathUtils.smoothstep(elevation, -21, 1);
        colors.setXYZ(i, .02 + shelf * .46 + dry * .67, .26 + shelf * .18 + dry * .64, .31 + shelf * .07 + dry * .61);
        uv.setXY(i, (X(inland) + 850) / (w + 1700) * 14, (h + 750 - depth) / (h + 1500) * 12);
      }
      geo.setAttribute('color', colors);
      geo.computeVertexNormals();
      const island = new THREE.Mesh(geo, beach);
      island.position.set(X(425), 0, h * .5);
      island.receiveShadow = true;
      this.root.add(island);
      for (let j = 0; j < 3; j++) {
        const depth = h * (.3 + j * .28);
        const px = X(185);
        this.assets.place(this.root, 'Parasol', px, 18, depth, 1.4, j, j === 1 ? 0xffbe35 : color);
        for (const dz of [-28, 28]) {
          addLounger(kit, trs(px - side * 18, 18, depth + dz, 0, -side * 1.29, 0), { frame: 0xfdf3dd, cushion: 0xfff7ef, towel: color });
        }
      }
      for (const depth of [-92, h * .41, h * .69, h * .96]) {
        const px = X(158 + rand() * 34);
        this.assets.place(this.root, 'Reef', px, 6, depth, 1.55, rand() * 6);
        palm(px, 16, depth, 1.18, side < 0 ? .63 : 2.94);
        palm(px + side * 52, 13, depth + 56, .88, side < 0 ? -.8 : 4.6);
        for (let i = 0; i < 6; i++) {
          this.assets.plant(px + rand() * 100 * side, 12, depth + rand() * 156 - 78, 1.6, rand() * 6);
        }
      }
    }
    for (let x = -480; x <= w + 480; x += 44 + rand() * 53) {
      this.assets.plant(x, x < -280 || x > w + 280 ? 14 : 24, -206 + rand() * 24, 1.23 + rand() * 1.47, rand() * 6);
    }
    this.flushKit(kit, this.root);
  }

  private addPalmCrown(top: THREE.Vector3, seed: number, size: number, dynamicNodes: THREE.Object3D[], phase: number): void {
    const crown = this.assets.place(this.root, 'Crown', top.x, top.y, top.z, size, seed * 2.4);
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
    rockTex: THREE.Texture,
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
      this.assets.plant(top.x, top.y - 7, top.z, .95 + (i % 3) * .22, i * 2.4);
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
      this.assets.plant(top.x, top.y - 7, top.z, 1.08, side);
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
    const upperPoolMat = this.trackMat(createUpperPoolWaterMaterial(pool, this.assets));
    this.animatedShaders.push(upperPoolMat);
    const upperWaterGeo = this.trackGeo(new THREE.PlaneGeometry(pool.w + 6, pool.h + 4, 54, 26));
    upperWaterGeo.rotateX(-Math.PI / 2);
    const upperWaterMesh = new THREE.Mesh(upperWaterGeo, upperPoolMat);
    upperWaterMesh.position.set(cx, elev, cz);
    upperWaterMesh.receiveShadow = true;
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
        posAttr.setY(i, elev - 2.7 - u * u * (elev + 5));
        posAttr.setZ(i, bulgeZ);
      }
      geo.computeVertexNormals();
      return this.trackGeo(geo);
    };
    const innerFallMat = this.trackMat(createWaterfallCurtainMaterial(false, this.assets));
    this.animatedShaders.push(innerFallMat);
    const innerFall = new THREE.Mesh(buildFallGeo(0, 10), innerFallMat);
    innerFall.position.set(cx, 0, pool.dropEdgeY);
    innerFall.receiveShadow = true;
    innerFall.renderOrder = 4;
    g.add(innerFall);
    dynamicNodes.push(innerFall);
    const outerVeilMat = this.trackMat(createWaterfallCurtainMaterial(true, this.assets));
    this.animatedShaders.push(outerVeilMat);
    const outerVeil = new THREE.Mesh(buildFallGeo(7.0, 12), outerVeilMat);
    outerVeil.position.set(cx, 0, pool.dropEdgeY + 2);
    outerVeil.receiveShadow = true;
    outerVeil.renderOrder = 5;
    g.add(outerVeil);
    dynamicNodes.push(outerVeil);

    // Spray thrown forward from the impact line, with a range of launch angles.
    const dropCount = Math.ceil(pool.w * 2.4);
    const drops = this.trackGeo(new THREE.BufferGeometry());
    const start = new THREE.BufferAttribute(new Float32Array(dropCount * 3), 3);
    const speed = new THREE.BufferAttribute(new Float32Array(dropCount * 3), 3);
    for (let i = 0; i < dropCount; i++) {
      start.setXYZ(i, (rand() - .5) * pool.w, rand() * 3, rand() * 17);
      speed.setXYZ(i, (rand() - .5) * 105, 48 + rand() * 148, 15 + rand() * 115);
    }
    drops.setAttribute('position', start);
    drops.setAttribute('velocity', speed);
    const spray = this.trackMat(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec3 velocity;
        varying float opacity;
        void main() {
          float duration = velocity.y / 310.0;
          float phase = fract(uTime / duration + position.z);
          float t = phase * duration;
          vec3 p = position + velocity * t;
          p.y -= 310.0 * t * t;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(3600.0 / gl_Position.w, 1.0, 4.0);
          opacity = .68 * sin(phase * 3.14159);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float opacity;
        void main() {
          float d = length(gl_PointCoord - .5);
          gl_FragColor = vec4(1.4, 1.61, 1.64, opacity * (1.0 - smoothstep(.12, .5, d)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
    }));
    this.animatedShaders.push(spray);
    const sprayMesh = new THREE.Points(drops, spray);
    sprayMesh.position.set(cx, 0, pool.dropEdgeY + 54);
    sprayMesh.renderOrder = 8;
    g.add(sprayMesh);

    // The mist planes sit in front of the fall and feather into the impact foam.
    const mistMat = this.trackMat(createWaterfallMistMaterial(this.assets.ripples));
    this.animatedShaders.push(mistMat);
    for (let layer = 0; layer < 2; layer++) {
      const mistPlane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(pool.w + 54, 68 + layer * 22)), mistMat);
      mistPlane.position.set(cx, 12 + layer * 6, pool.dropEdgeY + 74 + layer * 12);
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
  private buildRapidRamp(ramp: RapidRampZone, rockTex: THREE.Texture, dynamicNodes: THREE.Object3D[]): void {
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

    const rapidMat = this.trackMat(createUpwardRapidMaterial(ramp, this.assets));
    this.animatedShaders.push(rapidMat);
    const waterMesh = new THREE.Mesh(buildCurveSurface(0.6, 14, 44, 16), rapidMat);
    waterMesh.position.set(cx, 0, cz);
    waterMesh.receiveShadow = true;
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
        if (i % 2 === 0) this.assets.plant(top.x, top.y - 7, top.z, .75, i);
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
    if (this.waterMat) this.waterMat.uniforms.uTime.value = time;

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

    this.assets.update(time);
    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.occlusionFader.dispose();
    this.sunLight.dispose();
    this.assets.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
