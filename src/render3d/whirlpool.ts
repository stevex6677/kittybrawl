import * as THREE from 'three';
import type { SceneState } from './prefs';
import { WaterParkAssets } from './waterparkAssets';
import { addResortLighting, shadowVertex, waterOptics, waterUniforms } from './waterOptics';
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
  addPier,
  addRopeCoil,
  addSeagull,
  addSlideTower,
  addWaterSlide,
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

// Scalloped edge of the limestone pool deck, outside the buoy ropes.
function copingOffset(z: number) {
  return 64 + 19 * Math.cos(z * .012) + 9 * Math.sin(z * .005);
}

// A repeating, staggered bond. The joints modulate indirect light on the
// scanned limestone without adding geometry to either terrace.
function terraceJoints() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const random = mulberry32(116);
  g.fillStyle = '#494949';
  g.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 4; j++) {
    for (let i = -1; i < 2; i++) {
      const x = 256 * i + (j % 2) * 128, y = 128 * j;
      g.fillStyle = '#ffffff';
      g.fillRect(x + 1, y + 1, 254, 126);
      const v = Math.floor(220 + random() * 34);
      g.fillStyle = `rgb(${v}, ${v}, ${v})`;
      g.fillRect(x + 1, y + 1, 252, 124);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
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

function createWhirlpoolWaterMaterial(arena: ArenaMap, wh: WhirlpoolConfig, assets: WaterParkAssets): THREE.ShaderMaterial {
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
    depthWrite: true,
    lights: true,
    uniforms: {
      ...waterUniforms(assets),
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
      #include <common>
      #include <shadowmap_pars_vertex>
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
      varying float vEdge;
      varying vec3 vNormalEst;

      attribute float edgeDistance;
      float funnelHeight(vec2 xz) {
        float r = length(xz - uCenter);
        float outerR = uRadii.x;
        float u = clamp(1.0 - r / max(1.0, outerR), 0.0, 1.0);
        float depth = -uFunnelDepth * uDepthScale * pow(u, 2.25);
        // Subtle live spiral water ridges hugging the funnel wall!
        float ang = atan(xz.y - uCenter.y, xz.x - uCenter.x + .0001);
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
        vFunnelU = clamp(1.0 - length(wp.xz - uCenter) / max(1.0, uRadii.x), 0.0, 1.0);
        vEdge = edgeDistance;
        ${shadowVertex}
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterOptics}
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
      varying float vEdge;
      varying vec3 vNormalEst;

      mat2 spin(float a) {
        float c = cos(a), s = sin(a);
        return mat2(c, s, -s, c);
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
        float r = max(.001, length(rel));
        float outerR = uRadii.x, midR = uRadii.y, innerR = uRadii.z, eyeR = uRadii.w;
        float ang = atan(rel.y, rel.x + .0001);
        float basin = 1.0 - smoothstep(midR, outerR + 30., r);
        float eye = 1.0 - smoothstep(eyeR * .74, eyeR, r);
        float slope = 1. - smoothstep(eyeR * .65, innerR * 1.18, r);
        float logR = log(max(r, eyeR * .25) / eyeR);

        // Unwind a logarithmic spiral into a rotating texture domain. Use
        // Cartesian coordinates across the atan seam. Integrated phase keeps
        // the crests in place as the engine slows down and reverses.
        float handedness = sign(uFlowSigned);
        float turn = 1.65 * logR * handedness - uSwirlPhase * .55;
        vec2 flowUV = spin(turn) * rel;
        vec4 wash = waves(p);
        vec4 eddy = waves(flowUV);
        vec2 slopes = mix(wash.xy, spin(-turn) * eddy.xy, basin * uFlowStrength);
        float grain = mix(wash.a, eddy.a, basin * uFlowStrength);
        float streaks = texture2D(uRipple, flowUV * .00132).a;
        float swell = texture2D(uRipple, flowUV * .00042).a;
        float phase = ang + turn + .24 * (streaks - .5) + .11 * (eddy.g + eddy.r)
          + .26 * (swell - .5) + .071 * sin(logR * 6. + ang * 2. - uSwirlPhase * 1.1);
        float ridges = sin(phase * 4. + .55 * sin(phase * 3. + logR * 4.));
        float ribbon = smoothstep(.28, 1., ridges);
        float lace = smoothstep(.45, .96, sin(phase * 11. - logR * 4. * handedness + grain * 1.9));
        float surf = smoothstep(eyeR * .64, eyeR * 1.12, r) * (1. - smoothstep(midR * .74, outerR, r));
        float churn = surf * uFlowStrength;
        vec2 radial = rel / r;
        vec3 N = normalize(vNormalEst + vec3(slopes.x, 0., slopes.y) * (1. + .34 * churn)
          + vec3(radial.x, 0., radial.y) * churn * (.073 * ridges + .041 * lace));

        // The walls and deck are shallows. The curved sapphire bowl deepens
        // towards the transparent window above the recessed intake.
        float shore = min(vEdge, min(sdBox(p, uLeftDock), sdBox(p, uRightDock)));
        for (int i = 0; i < 6; ++i) {
          vec4 o = uObstacles[i];
          if (o.w > .5) shore = min(shore, length(p - o.xy) - o.z);
        }
        float wake = 0.;
        for (int i = 0; i < 4; ++i) {
          vec4 duck = uDucks[i];
          if (duck.w < .5) continue;
          vec2 offset = p - duck.xy;
          float dist = length(offset) - duck.z * .91;
          float curl = 1. - smoothstep(0., 24., abs(dist + (grain - .5) * 17.));
          wake = max(wake, curl * (.54 + .27 * sin(dist * .48 - uTime * 4. + 6. * grain)));
        }
        float shallow = 1. - smoothstep(-6., 147., shore + 23. * (wash.a - .5));
        vec3 col = mix(vec3(.003, .284, .41), vec3(.001, .10, .265), smoothstep(.0, .46, vFunnelU));
        col = mix(col, vec3(.002, .022, .082), slope);
        col = mix(col, vec3(.046, .56, .53), shallow * .83);
        col *= .78 + wash.b * (.67 + .3 * shallow) + .28 * (texture2D(uRipple, p / 2620.).a - .5);
        col *= .55 + .45 * smoothstep(-3., 18., shore);
        col += vec3(.002, .135, .185) * churn * (ribbon + .34 * lace);

        // Bright filaments race down the four broad spiral arms. The eye
        // retains an illuminated collar even during the calm warning phase.
        float filaments = smoothstep(.5, .94, streaks * .58 + eddy.a * .45 + eddy.b * .19 + swell * .25);
        float foam = churn * (.72 + .28 * slope) *
          ((.055 + .74 * filaments) * pow(ribbon, 3.65) + .22 * lace * filaments);
        float crest = 1. - smoothstep(1., 17., abs(shore + 14. * (grain - .5)));
        foam = max(foam, max(.78 * crest, wake) * smoothstep(.21, .83, grain + wash.b * .23));
        float throat = abs(r - eyeR * 1.03);
        float cascade = 1. - smoothstep(.0, eyeR * .39, throat + (grain - .5) * 47.);
        foam += cascade * (.16 + .74 * filaments) * (uFlowStrength + uGeyser);
        col = lightWater(col, vWorldPos, N, clamp(foam, .0, .95));
        float pulse = .67 + .33 * sin(uTime * 10.5);
        float collar = 1. - smoothstep(1., 29., abs(throat + 19. * (grain - .5)));
        float midBand = 1. - smoothstep(.0, 52., abs(r - midR + 26. * (grain - .5)));
        float stream = pow(max(.0, sin(ang * 8. - uSwirlPhase * 5.4 + 1.8 * grain)), 8.);
        col += uAccentColor * (.15 * collar + .12 * midBand * stream * uFlowStrength
          + uWarning * pulse * (.95 * collar + .32 * midBand * (.28 + grain + .7 * stream))
          + uGeyser * (.67 * eye + .42 * cascade));
        float alpha = mix(.78, .95, basin) - .38 * eye + .17 * foam + .26 * uGeyser * eye;
        gl_FragColor = vec4(col, clamp(alpha, .38, .99));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createGeyserColumnMaterial(assets: WaterParkAssets): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uRipple: { value: assets.ripples },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float a = uv.x * 6.283185;
        float t = uv.y;
        float flutes = sin(a * 7. - t * 3. + uTime * 4.) + .65 * sin(a * 13. + t * 7. - uTime * 7.);
        pos.xz *= 1. + t * t * 1.14 + flutes * (.088 + t * .15);
        pos.y += 34. * t * t * flutes;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform sampler2D uRipple;
      varying vec2 vUv;
      void main() {
        vec2 uv = vec2(vUv.x, vUv.y * .17 - uTime * .36);
        vec4 spray = texture2D(uRipple, uv);
        vec4 drops = texture2D(uRipple, uv * vec2(2., 3.4) + spray.rg * .018);
        float density = .48 * spray.a + .52 * drops.a + .21 * drops.b;
        float crest = 1. - smoothstep(.51, 1., vUv.y + .42 * (.54 - spray.r));
        float foam = smoothstep(.32, .78, density);
        vec3 tint = mix(vec3(.048, .47, .55), vec3(1.5, 1.77, 1.79), foam);
        gl_FragColor = vec4(tint, uIntensity * crest * (.23 + .68 * foam));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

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
  assets: WaterParkAssets,
  trackTex: (t: THREE.Texture) => void,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): DuckVisualSlot {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Scale gracefully to match physical collision radius (~54 small / ~60 large)
  const s = radius / 54;

  const duck = assets.place(bodyPivot, 'Duck', 0, 0, 0, s);
  if (!(duck instanceof THREE.Mesh)) throw new Error('Expected a single Blender duck mesh');
  // Each bird flashes independently when it takes a hit.
  const yellowMat = trackMat<THREE.MeshStandardMaterial>(duck.material.clone());
  yellowMat.color.multiplyScalar(1.23);
  yellowMat.roughness = .19;
  yellowMat.envMapIntensity = 1.32;
  yellowMat.emissive.setHex(0x3b2600);
  yellowMat.emissiveIntensity = .12;
  duck.material = yellowMat;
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
    trackTex(stripeTex);
    const collarMat = trackMat(
      new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.22, metalness: 0.02 })
    );
    const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(23 * s, 6.2 * s, 12, 26)), collarMat);
    collar.rotation.x = Math.PI / 2;
    collar.rotation.y = 0.14;
    collar.position.set(24 * s, 50 * s, 0);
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
  wakeLeft.renderOrder = wakeRight.renderOrder = 2;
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
  private readonly assets = new WaterParkAssets();
  public loadState: SceneState = 'loading';
  public readonly envIntensity = .32;
  get environment() { return this.assets.environment; }
  public readonly ambientKind = 'sparkles' as const;
  public readonly ambientColorHex = '#ebfeff';

  private readonly wh: WhirlpoolConfig;
  private readonly sunLight: THREE.DirectionalLight;
  private waterMat!: THREE.ShaderMaterial;
  private geyserMat!: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();

  // Dynamic elements animated in update()
  private readonly turbineBlades = new THREE.Group();
  private ledRingMat!: THREE.MeshStandardMaterial;
  private innerLedMat!: THREE.MeshStandardMaterial;
  private readonly geyserGroup = new THREE.Group();
  private readonly duckSlots = new Map<number, DuckVisualSlot>();
  private duckWakeTex!: THREE.CanvasTexture;
  private readonly flowBeacons: FlowBeaconSlot[] = [];
  private readonly bobbingProps: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  private readonly laneFloats: { mesh: THREE.InstancedMesh; coords: Array<{ x: number; z: number; phase: number; vertical: boolean }> }[] = [];
  private readonly flagMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseRotY: number }> = [];
  private readonly palmTops: Array<{ group: THREE.Object3D; phase: number }> = [];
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

    this.sunLight = addResortLighting(this.root, w, h);
    this.assets.load('whirlpool').then(() => {
      if (this.assets.disposed) return;
      this.build(arena);
      this.loadState = 'ready';
    }).catch(error => {
      if (this.assets.disposed) return;
      this.loadState = 'failed';
      console.error('Whirlpool Park loading failed', error);
    });
  }

  private build(arena: ArenaMap): void {
    const { width: w, height: h } = arena;
    const wp = arena.waterpark!;
    this.assets.applyMaterials(this.detail);
    const dynamicNodes: THREE.Object3D[] = [];

    // --- 2. Sculpted 3D Mosaic Pool Floor + Underwater Glowing Turbine Pit ---
    const poolFloorTex = this.trackTex(makeMosaicPoolFloorTexture(arena, this.wh));
    const floorW = w + 1700;
    const floorH = h + 1500;
    const floorGeo = this.trackGeo(new THREE.PlaneGeometry(floorW, floorH, 112, 88));
    floorGeo.rotateX(-Math.PI / 2);
    const fPos = floorGeo.attributes.position as THREE.BufferAttribute;
    const pitY = -this.wh.funnelDepth - 23;
    const eyeR = this.wh.eyeRadius;
    poolFloorTex.wrapS = poolFloorTex.wrapT = THREE.RepeatWrapping;
    poolFloorTex.repeat.set(floorW / w, floorH / h);
    poolFloorTex.offset.set((1 - floorW / w) / 2, (1 - floorH / h) / 2);
    for (let i = 0; i < fPos.count; i++) {
      const lx = fPos.getX(i);
      const lz = fPos.getZ(i);
      const wx = lx + w * 0.5;
      const wz = lz + h * 0.5;
      const r = Math.hypot(wx - this.wh.center.x, wz - this.wh.center.y);
      const u = Math.max(0, Math.min(1, 1 - r / Math.max(1, this.wh.outerRadius)));
      const pitDepth = -28 - (this.wh.funnelDepth + 24) * Math.pow(u, 2.0);
      // Recess the full flange, including the outer bolts, below the water.
      const transition = THREE.MathUtils.smoothstep(r / eyeR, 1.16, 1.46);
      fPos.setY(i, THREE.MathUtils.lerp(pitY - 3, pitDepth, transition));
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
    const pitGroup = new THREE.Group();
    pitGroup.position.set(this.wh.center.x, pitY, this.wh.center.y);
    this.root.add(pitGroup);
    this.assets.place(pitGroup, 'Intake', 0, 0, 0, eyeR / 100);
    this.assets.place(this.turbineBlades, 'Rotor', 0, 0, 0, eyeR / 100);
    pitGroup.add(this.turbineBlades);
    pitGroup.traverse(obj => { obj.castShadow = false; });
    dynamicNodes.push(this.turbineBlades);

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
      this.trackGeo(new THREE.TorusGeometry(eyeR * .94, 3.4, 10, 72)),
      this.ledRingMat
    );
    outerLed.rotation.x = Math.PI / 2;
    outerLed.position.y = eyeR * .096;
    const innerLed = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(eyeR * .24, 2.1, 10, 40)),
      this.innerLedMat
    );
    innerLed.rotation.x = Math.PI / 2;
    innerLed.position.y = eyeR * .122;
    pitGroup.add(outerLed, innerLed);

    // --- 3. Sculpted 3D Sunken Funnel Water Surface ---
    const waterGeo = this.trackGeo(new THREE.PlaneGeometry(floorW, floorH, 160, 124));
    waterGeo.rotateX(-Math.PI / 2);
    const pos = waterGeo.attributes.position;
    const edge = new THREE.BufferAttribute(new Float32Array(pos.count), 1);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i) + h * .5;
      edge.setX(i, Math.min(z + 50, w * .5 + copingOffset(z) - Math.abs(pos.getX(i))));
    }
    waterGeo.setAttribute('edgeDistance', edge);
    this.waterMat = this.trackMat(createWhirlpoolWaterMaterial(arena, this.wh, this.assets));
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(w * 0.5, 0, h * 0.5);
    waterMesh.receiveShadow = true;
    waterMesh.renderOrder = 1;
    this.root.add(waterMesh);
    dynamicNodes.push(waterMesh);

    // Air entrained in the eruption forms a dense core and a ragged outer sheet.
    this.geyserGroup.position.set(this.wh.center.x, pitY, this.wh.center.y);
    this.geyserGroup.visible = false;
    this.root.add(this.geyserGroup);
    dynamicNodes.push(this.geyserGroup);
    this.geyserMat = this.trackMat(createGeyserColumnMaterial(this.assets));
    for (const radius of [26, 52]) {
      const height = radius === 26 ? 440 : 365;
      const geo = this.trackGeo(new THREE.CylinderGeometry(radius, radius * .65, height, 80, 36, true));
      geo.translate(0, height * .5, 0);
      const column = new THREE.Mesh(geo, this.geyserMat);
      column.rotation.y = radius;
      column.renderOrder = 4;
      this.geyserGroup.add(column);
    }
    // Separate ballistic spray. A single draw call follows the rise and
    // collapse of the plume without allocating matrices during an eruption.
    const spray = this.trackGeo(new THREE.BufferGeometry());
    const random = mulberry32(319);
    const seeds = new THREE.BufferAttribute(new Float32Array(1900 * 3), 3);
    for (let i = 0; i < seeds.count; i++) seeds.setXYZ(i, random(), random(), random());
    spray.setAttribute('position', seeds);
    const drops = new THREE.Points(spray, this.trackMat(new THREE.ShaderMaterial({
      uniforms: this.geyserMat.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        varying float opacity;
        void main() {
          float a = position.x * 6.283185;
          float age = fract(uTime * (.65 + position.y * .47) + position.z);
          float r = 14. + age * (78. + 120. * position.y);
          float h = 115. + (185. + 146. * position.y) * 4. * age * (1. - age);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(r * cos(a), h, r * sin(a), 1.);
          gl_PointSize = clamp((3200. + position.z * 6800.) / gl_Position.w, 1., 7.);
          opacity = uIntensity * (.78 - .31 * age);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float opacity;
        void main() {
          float fade = 1. - smoothstep(.09, .5, length(gl_PointCoord - .5));
          gl_FragColor = vec4(1.27, 1.54, 1.71, opacity * fade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
    })));
    spray.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 260, 0), 315);
    drops.renderOrder = 5;
    this.geyserGroup.add(drops);

    // --- 5. Orbiting Giant Glossy Inflatable Rubber Ducks ---
    this.duckWakeTex = this.trackTex(makeDuckWakeTexture());
    // Pre-build initial duck slots matching config count so even stage previews show the ducks immediately!
    const initCount = Math.max(1, this.wh.duckCount);
    for (let i = 0; i < initCount; i++) {
      const slot = this.createDuck(i, (i % 4) as WhirlpoolDuckEntity['variant'], this.wh.duckRadius);
      const ang = -Math.PI * 0.5 + (i / initCount) * Math.PI * 2;
      const dx = this.wh.center.x + Math.cos(ang) * this.wh.midRadius;
      const dy = this.wh.center.y + Math.sin(ang) * this.wh.midRadius;
      const dz = evaluateWhirlpoolSurface(this.wh, { x: dx, y: dy }).z;
      slot.root.position.set(dx, dz, dy);
      slot.root.rotation.y = -(ang + Math.PI * 0.5);
      dynamicNodes.push(slot.root);
    }

    // --- 6. Four Sleek Directional Flow Beacons Ringing the Outer-Mid Funnel Rim ---
    this.buildFlowBeacons(dynamicNodes);

    // --- 7. Left & Right Sunlit Resort Docks, Buoy Perimeter & 4 Corner Umbrella Islands ---
    const plankTex = this.assets.cedar.map;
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
    this.buildPoolTerraces(dynamicNodes);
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

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.disposables.push(t);
    return t;
  }

  private createDuck(id: number, variant: WhirlpoolDuckEntity['variant'], radius: number) {
    const slot = buildGiantRubberDuck(
      variant, radius, this.duckWakeTex, this.assets,
      tex => this.trackTex(tex), geo => this.trackGeo(geo), mat => this.trackMat(mat)
    );
    this.root.add(slot.root);
    this.duckSlots.set(id, slot);
    return slot;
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
    const canopy = this.assets.place(g, 'Parasol', 0, 13.3, 0, r / 45, west ? .23 : -.23, canopyCol);
    canopy.scale.y = .87;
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
    this.occlusionFader.addBox(g, obs, 75);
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
      this.disposables.push(inst);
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

  private buildResortBackdrop(arena: ArenaMap, plankTex: THREE.Texture, dynamicNodes: THREE.Object3D[]): void {
    const { width: w } = arena;
    const promW = w + 184;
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

    const px = w * .5;
    this.assets.place(this.root, 'Rotunda', px, deckY, -132, .94);
    for (const side of [-1, 1]) {
      addLampPost(kit, px + side * 86, deckY, promZ + 37, 47);
      this.assets.place(this.root, 'Amphora', px + side * 112, deckY, promZ + 42, .86);
    }

    // Parasol & lounger sets, planters with bougainvillea, a gelato kiosk and beach balls
    const sets: Array<[number, number, number]> = [
      [w * 0.1, 0xff6b6b, 0x4cc9f0],
      [w * 0.21, 0x2ec4b6, 0xffd166],
      [w * 0.79, 0xff6b6b, 0x52e5a8],
      [w * 0.9, 0x2ec4b6, 0xff8fab],
    ];
    for (const [sx, canopy, towel] of sets) {
      const z = promZ + 30;
      this.assets.place(this.root, 'Parasol', sx, deckY, z - 6, .92, .16, canopy);
      addLounger(kit, trs(sx - 16, deckY, z + 4, 0, 0.1, 0), { frame: 0xffffff, cushion: 0xf6f1e6, towel });
      addLounger(kit, trs(sx + 16, deckY, z + 4, 0, -0.1, 0), { frame: 0xffffff, cushion: 0xf6f1e6 });
    }
    for (const qx of [w * .04, w * .42, w * .58, w * .96]) {
      this.assets.place(this.root, 'Amphora', qx, deckY, promZ + 42, .66, rand() * Math.PI);
    }
    for (let x = 10; x < w; x += 56 + rand() * 36) {
      if (Math.abs(x - px) < 90) continue;
      this.assets.plant(x, deckY, promZ - 60, 1.45 + rand() * .85, rand() * 6);
    }
    addKiosk(kit, w * .15, deckY, promZ - 29, { body: 0xfffaf0, stripeA: 0x237bbb, stripeB: 0xffffff });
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
      const crown = this.assets.place(this.root, 'Crown', top.x, top.y, top.z, 1, i * 2.4);
      dynamicNodes.push(crown);
      this.palmTops.push({ group: crown, phase: i * 1.1 });
    }
    this.flushKit(palmKit, this.root);

  }

  /** A white stone lido around the pool. Each run of coping follows the
   * same profile as the waterline foam, beyond the out-of-bounds rope. */
  private buildPoolTerraces(dynamicNodes: THREE.Object3D[]) {
    const { width: w, height: h } = this.arena;
    const kit = new DetailKit();
    const random = mulberry32(7811);
    const top = 16;
    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({
      map: this.assets.rock.map, normalMap: this.assets.rock.normalMap,
      aoMap: this.trackTex(terraceJoints()),
      normalScale: new THREE.Vector2(.26, .26), roughness: .79,
      color: new THREE.Color(1.58, 1.71, 1.87),
    }));

    for (const side of [-1, 1]) {
      const xAt = (inset: number) => side < 0 ? -inset : w + inset;
      const deckGeo = this.trackGeo(new THREE.PlaneGeometry(850, h + 1500, 1, 160));
      deckGeo.rotateX(-Math.PI / 2);
      const { position, uv } = deckGeo.attributes;
      for (let i = 0; i < position.count; i++) {
        const z = position.getZ(i) + h * .5;
        const offset = position.getX(i) * side < 0 ? copingOffset(z) + 6 : 850;
        position.setX(i, xAt(offset));
        uv.setXY(i, offset / 235, z / 235);
      }
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.set(0, top, h * .5);
      deck.receiveShadow = true;
      this.root.add(deck);

      // Leave a walkway behind the colonnades, with a planted outer edge.
      const planting = mulberry32(650 + side);
      for (let z = -370; z < h + 240; z += 52) {
        this.assets.plant(xAt(305 + 24 * Math.sin(z * .009) + planting() * 37),
          top, z, 1.68 + planting() * .78, planting() * Math.PI * 2);
      }
      for (const z of [-137, 23, h * .305]) {
        const x = xAt(226);
        const color = z > 0 ? 0x2c9eb0 : 0xf46245;
        this.assets.place(this.root, 'Parasol', x, top, z, 1.14, .18, color);
        for (const dz of [-23, 23]) {
          addLounger(kit, trs(x - side * 17, top, z + dz, 0, -side * 1.48, 0),
            { frame: 0xfff8ec, cushion: 0xfffffc, towel: color });
        }
      }

      for (let z = -300; z < h + 400; z += 30) {
        const a = copingOffset(z), b = copingOffset(z + 30);
        const yaw = Math.atan2((b - a) * side, 30);
        const length = Math.hypot(b - a, 30);
        const x = (a + b) / 2;
        kit.add('rock', new THREE.BoxGeometry(31, 44, length + 1.8),
          trs(xAt(x + 14), -6, z + 15, 0, yaw, 0), 0xe7e0d4);
        kit.add('rock', new RoundedBoxGeometry(27, 4, length - .35, 1, .9),
          trs(xAt(x + 8), top + 1.4, z + 15, 0, yaw, 0), random() < .5 ? 0xfffbed : 0xede8da);
        for (let i = 0; i < 4; i++) {
          const u = (i + .5) / 4;
          kit.add('gloss', new THREE.BoxGeometry(2.5, 8, length / 4 - .36),
            trs(xAt(a + (b - a) * u - 1.65), 9, z + u * 30, 0, yaw, 0), i % 2 ? 0x17679f : 0xeaf9f9);
        }
        kit.add('gloss', new THREE.BoxGeometry(6, .7, length - .48),
          trs(xAt(x + 26), top + .2, z + 15, 0, yaw, 0), 0x164e85);
      }

      for (const depth of [.18, .73]) {
        const z = h * depth;
        const x = copingOffset(z) + 100;
        this.assets.place(this.root, 'Rotunda', xAt(x), top, z, 1.12);
        for (const dir of [-1, 1]) {
          this.assets.place(this.root, 'Amphora', xAt(x - 43), top, z + dir * 92, 1, dir * .8);
        }
      }
      for (const depth of [-.095, .038, .32, .504, .61, .866, .99]) {
        const z = h * depth;
        const x = xAt(copingOffset(z) + 65);
        const size = .85 + random() * .33;
        const trunk = this.assets.place(this.root, 'Trunk', x, top, z, size, (side < 0 ? 0 : Math.PI) + random() - .42);
        const tip = trunk.localToWorld(new THREE.Vector3(Math.cos(.4) * 46, 145, Math.sin(.4) * 46));
        const crown = this.assets.place(this.root, 'Crown', tip.x, tip.y, tip.z, size * 1.12, random() * 6);
        dynamicNodes.push(crown);
        this.palmTops.push({ group: crown, phase: z * .09 });
        for (let i = 0; i < 6; i++) {
          this.assets.plant(x + side * (random() * 96 - 23), top, z + random() * 115 - 57, 1.26 + random() * .6, i * 2.4);
        }
      }
      for (let i = 0; i < 4; i++) {
        const z = h * [.41, .56, .94, 1.07][i];
        const x = xAt(copingOffset(z) + 74);
        const tint = i % 2 ? 0xee673f : 0x1479c2;
        this.assets.place(this.root, 'Parasol', x, top, z, 1.23, .24 * i, tint);
        for (const dz of [-26, 26]) {
          addLounger(kit, trs(x - side * 11, top, z + dz, 0, -side * 1.42, 0), { frame: 0xfff6e9, cushion: 0xfff9f5, towel: tint });
        }
      }
      for (const depth of [.28, .48, .81]) {
        const z = h * depth;
        const x = copingOffset(z);
        for (const dz of [-14,14]) {
          kit.add('metal', new THREE.TorusGeometry(12, 1.45, 8, 24, Math.PI),
            trs(xAt(x + 3), top + 3, z + dz), 0xf4f6f7);
          kit.add('metal', new THREE.CylinderGeometry(1.45, 1.45, 36, 10),
            trs(xAt(x - 9), 1, z + dz), 0xf4f6f7);
        }
        for (const y of [8, -2, -12]) {
          kit.add('metal', new THREE.BoxGeometry(6, 1.6, 28), trs(xAt(x - 9), y, z), 0xf4f6f7);
        }
      }
      // Keep the drifting swim rings between the coping and the rope.
      for (const depth of [.23, .78]) {
        const raft = new THREE.Group();
        raft.position.set(xAt(9), 0, h * depth);
        const ring = new DetailKit();
        addLifebuoy(ring, trs(0, 4, 0, Math.PI / 2, 0, 0), {
          radius: 22, tube: 8, band: side < 0 ? 0xff705a : 0x39c2d9, base: 0xffffff,
        });
        this.flushKit(ring, raft);
        this.root.add(raft);
        dynamicNodes.push(raft);
        this.bobbingProps.push({ group: raft, baseY: 0, phase: depth * 11 + side });
      }
    }
    this.flushKit(kit, this.root);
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
    if (this.loadState !== 'ready') return;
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

    this.geyserGroup.visible = geyserU > .005;
    if (this.geyserGroup.visible) {
      const intensity = Math.sin(geyserU * Math.PI);
      this.geyserMat.uniforms.uTime.value = time;
      this.geyserMat.uniforms.uIntensity.value = intensity;
      const width = this.wh.eyeRadius / 132 * (.55 + intensity * .65);
      this.geyserGroup.scale.set(width, .31 + intensity * .78, width);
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

      const slot = this.duckSlots.get(duck.id) ?? this.createDuck(duck.id, duck.variant, duck.radius);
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
    this.sunLight.dispose();
    this.assets.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
