import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SNOW_BACKYARD_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';

// -----------------------------------------------------------------------------
// Procedural Realistic Winter PBR Textures
// -----------------------------------------------------------------------------

function makeWoodTexture(
  baseHex: string,
  darkHex: string,
  lightHex: string,
  seed: number,
  planks = 4
): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);

  g.fillStyle = baseHex;
  g.fillRect(0, 0, S, S);

  const plankH = S / planks;
  for (let p = 0; p < planks; p++) {
    const py = p * plankH;
    g.fillStyle = p % 2 === 0 ? 'rgba(255,240,215,0.06)' : 'rgba(40,20,10,0.07)';
    g.fillRect(0, py, S, plankH);

    for (let i = 0; i < 40; i++) {
      const y = py + rand() * plankH;
      g.strokeStyle = i % 3 === 0 ? lightHex : darkHex;
      g.globalAlpha = 0.08 + rand() * 0.12;
      g.lineWidth = 0.8 + rand() * 2.0;
      g.beginPath();
      g.moveTo(0, y);
      const wave = (rand() - 0.5) * 14;
      g.bezierCurveTo(S * 0.33, y + wave, S * 0.66, y - wave, S, y + (rand() - 0.5) * 6);
      g.stroke();
    }

    if (rand() < 0.6) {
      const kx = 64 + rand() * (S - 128);
      const ky = py + plankH * (0.3 + rand() * 0.4);
      g.globalAlpha = 0.28;
      g.fillStyle = darkHex;
      g.beginPath();
      g.ellipse(kx, ky, 13 + rand() * 10, 5 + rand() * 4, (rand() - 0.5) * 0.3, 0, Math.PI * 2);
      g.fill();
    }

    g.globalAlpha = 0.44;
    g.fillStyle = darkHex;
    g.fillRect(0, py + plankH - 2.5, S, 2.5);
    g.globalAlpha = 0.2;
    g.fillStyle = lightHex;
    g.fillRect(0, py, S, 1.5);
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeBarkTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(911);

  g.fillStyle = '#4e3526';
  g.fillRect(0, 0, S, S);

  for (let i = 0; i < 160; i++) {
    const x = rand() * S;
    const w = 4 + rand() * 12;
    g.fillStyle = i % 3 === 0 ? '#322015' : i % 3 === 1 ? '#6b4d38' : '#442c1f';
    g.globalAlpha = 0.45 + rand() * 0.35;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + (rand() - 0.5) * 18, S * 0.33, x + (rand() - 0.5) * 18, S * 0.66, x + (rand() - 0.5) * 10, S);
    g.lineTo(x + w, S);
    g.lineTo(x + w, 0);
    g.closePath();
    g.fill();
  }

  // Subtle winter frost rime tucked inside bark crevices
  for (let i = 0; i < 55; i++) {
    g.fillStyle = '#d7e6f5';
    g.globalAlpha = 0.14 + rand() * 0.14;
    g.beginPath();
    g.ellipse(rand() * S, rand() * S, 3 + rand() * 7, 1.8 + rand() * 4, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeStoneTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(723);

  g.fillStyle = '#8b949e';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = i % 3 === 0 ? '#6e7782' : i % 3 === 1 ? '#aeb8c2' : '#7b8490';
    g.globalAlpha = 0.25 + rand() * 0.25;
    g.fillRect(rand() * S, rand() * S, 2 + rand() * 7, 2 + rand() * 5);
  }
  // Faint mortar block lines
  g.globalAlpha = 0.24;
  g.strokeStyle = '#47505a';
  g.lineWidth = 2;
  for (let y = 0; y < S; y += 64) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(S, y);
    g.stroke();
    const off = (Math.floor(y / 64) % 2) * 48;
    for (let x = off; x < S; x += 96) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + 64);
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeSnowSurfaceTextures(seed = 505): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bg = bc.getContext('2d')!;

  const rand = mulberry32(seed);

  // Cool natural winter-shadowed snow base (avoids blown-out pure white under sunLight!)
  g.fillStyle = '#dde9f6';
  g.fillRect(0, 0, S, S);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, S, S);

  // Directional wind-carved snowdrift waves (tiled seamlessly across 3x3 wrap offsets!)
  for (let i = 0; i < 46; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rx = 56 + rand() * 104;
    const ry = 22 + rand() * 44;
    const ang = -0.26 + (rand() - 0.5) * 0.24;
    const isCrest = i % 2 === 0;

    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -rx * 1.4 || px > S + rx * 1.4 || py < -rx * 1.4 || py > S + rx * 1.4) continue;

        g.save();
        g.translate(px, py);
        g.rotate(ang);
        g.scale(1, ry / rx);
        const grad = g.createRadialGradient(0, 0, 4, 0, 0, rx);
        if (isCrest) {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
          grad.addColorStop(0.6, 'rgba(246, 251, 255, 0.26)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        } else {
          grad.addColorStop(0, 'rgba(156, 186, 222, 0.44)');
          grad.addColorStop(0.55, 'rgba(176, 202, 232, 0.18)');
          grad.addColorStop(1, 'rgba(176, 202, 232, 0)');
        }
        g.fillStyle = grad;
        g.beginPath();
        g.arc(0, 0, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();

        // Matching height bump ridge / trough
        bg.save();
        bg.translate(px, py);
        bg.rotate(ang);
        bg.scale(1, ry / rx);
        const bGrad = bg.createRadialGradient(0, 0, 2, 0, 0, rx);
        bGrad.addColorStop(0, isCrest ? 'rgba(255,255,255,0.45)' : 'rgba(24,24,24,0.42)');
        bGrad.addColorStop(1, 'rgba(128,128,128,0)');
        bg.fillStyle = bGrad;
        bg.beginPath();
        bg.arc(0, 0, rx, 0, Math.PI * 2);
        bg.fill();
        bg.restore();
      }
    }
  }

  // Fine granular snow texture & sunlit ice-crystal glints
  for (let i = 0; i < 2200; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = 0.8 + rand() * 2.1;
    g.fillStyle =
      i % 5 === 0
        ? '#ffffff'
        : i % 3 === 0
          ? 'rgba(148, 178, 214, 0.34)'
          : 'rgba(198, 219, 240, 0.38)';
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();

    if (i % 2 === 0) {
      bg.fillStyle = i % 4 === 0 ? 'rgba(235,235,235,0.22)' : 'rgba(40,40,40,0.2)';
      bg.beginPath();
      bg.arc(x, y, rad * 1.1, 0, Math.PI * 2);
      bg.fill();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

function makePineNeedlesTexture(seed = 612): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);

  g.fillStyle = '#1e3c34';
  g.fillRect(0, 0, S, S);

  const colors = ['#1b3831', '#274d44', '#315e52', '#3d6f62', '#17302a'];
  for (let i = 0; i < 900; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const ang = rand() * Math.PI * 2;
    const len = 6 + rand() * 10;
    g.strokeStyle = colors[Math.floor(rand() * colors.length)];
    g.lineWidth = 1.6 + rand() * 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    g.stroke();
  }
  // Delicate frost tips on spruce needles
  for (let i = 0; i < 180; i++) {
    g.fillStyle = 'rgba(232, 244, 255, 0.45)';
    g.beginPath();
    g.arc(rand() * S, rand() * S, 1.2 + rand() * 2.1, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeWinterPlaidTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9e2f2f';
  g.fillRect(0, 0, S, S);

  // Classic cozy winter tartan wool bands
  g.fillStyle = 'rgba(28, 66, 52, 0.56)';
  for (let i = 0; i < S; i += 64) {
    g.fillRect(i, 0, 22, S);
    g.fillRect(0, i, S, 22);
  }
  g.fillStyle = 'rgba(255, 240, 214, 0.52)';
  for (let i = 34; i < S; i += 64) {
    g.fillRect(i, 0, 4, S);
    g.fillRect(0, i, S, 4);
  }
  g.fillStyle = 'rgba(238, 186, 84, 0.42)';
  for (let i = 10; i < S; i += 64) {
    g.fillRect(i, 0, 2.5, S);
    g.fillRect(0, i, S, 2.5);
  }

  // Subtle woven wool fibers
  g.fillStyle = 'rgba(30, 14, 14, 0.1)';
  for (let i = 0; i < S; i += 4) {
    g.fillRect(i, 0, 1, S);
    g.fillRect(0, i, S, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}

function makeStumpTopTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(604);
  const cx = S / 2;
  const cy = S / 2;

  const grad = g.createRadialGradient(cx - 10, cy - 8, 12, cx, cy, S * 0.5);
  grad.addColorStop(0, '#ba824d');
  grad.addColorStop(0.3, '#d49e68');
  grad.addColorStop(0.74, '#e6be8c');
  grad.addColorStop(0.88, '#c89560');
  grad.addColorStop(0.93, '#583724');
  grad.addColorStop(1, '#362014');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  for (let r = 14; r < 224; r += 9 + Math.floor(rand() * 5)) {
    g.beginPath();
    const wobbleAmp = 1.4 + (r / 220) * 4.2;
    const wobbleFreq = 4 + Math.floor(rand() * 4);
    const wobblePh = rand() * Math.PI * 2;
    for (let s = 0; s <= 72; s++) {
      const a = (s / 72) * Math.PI * 2;
      const rad = r + Math.sin(a * wobbleFreq + wobblePh) * wobbleAmp;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (s === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.strokeStyle = r < 110 ? 'rgba(96, 56, 28, 0.36)' : 'rgba(136, 86, 46, 0.25)';
    g.lineWidth = r % 3 === 0 ? 2.6 : 1.5;
    g.stroke();
  }

  for (const [ang, len, lw] of [
    [0.58, 160, 3.0],
    [-1.42, 114, 2.2],
    [2.72, 92, 1.8],
  ] as const) {
    g.beginPath();
    g.moveTo(cx, cy);
    g.quadraticCurveTo(
      cx + Math.cos(ang + 0.08) * len * 0.5,
      cy + Math.sin(ang + 0.08) * len * 0.5,
      cx + Math.cos(ang) * len,
      cy + Math.sin(ang) * len
    );
    g.strokeStyle = 'rgba(68, 38, 18, 0.5)';
    g.lineWidth = lw;
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Continuous winter snowfield extending far past the backyard boundary with sculpted drift relief. */
function exteriorSnowMesh(w: number, h: number): {
  mesh: THREE.Mesh;
  disposables: Array<{ dispose(): void }>;
} {
  const { map, bumpMap } = makeSnowSurfaceTextures(881);
  const rx = (w + 3400) / 360;
  const ry = (h * 2 + 1200) / 360;
  map.repeat.set(rx, ry);
  bumpMap.repeat.set(rx, ry);

  const geo = new THREE.PlaneGeometry(w + 3400, h * 2 + 1200);
  const mat = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 2.6,
    roughness: 0.9,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.6, h * 0.85);
  mesh.receiveShadow = true;
  return { mesh, disposables: [geo, mat, map, bumpMap] };
}

/** Draws grained cedar planks into a clipped region of the floor canvas. */
function drawCedarDeckPlanks(
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  rand: () => number,
  horizontal = true
): void {
  const pal = ['#b47240', '#ab6a39', '#bc7a47', '#a66536', '#b77542'];
  if (horizontal) {
    const plankH = 22;
    for (let y = y0; y < y0 + h; y += plankH) {
      const rowIdx = Math.floor(y / plankH);
      const offset = (rowIdx % 3) * 86;
      for (let x = x0 - 160 + offset; x < x0 + w + 160; x += 260) {
        g.fillStyle = pal[Math.floor(rand() * pal.length)];
        g.fillRect(x, y, 258, plankH - 2.2);
        for (let s = 0; s < 4; s++) {
          g.fillStyle = s % 2 === 0 ? 'rgba(255, 234, 198, 0.11)' : 'rgba(66, 32, 12, 0.14)';
          g.fillRect(x + 6 + rand() * 30, y + 3 + s * 4.1, 145 + rand() * 82, 1.3);
        }
        g.fillStyle = 'rgba(54, 28, 10, 0.56)';
        g.fillRect(x, y + plankH - 2.2, 260, 2.2);
        g.fillRect(x + 258, y, 2, plankH);
        g.fillStyle = 'rgba(52, 28, 12, 0.48)';
        for (const sx of [x + 8, x + 250]) {
          g.beginPath();
          g.arc(sx, y + 5.5, 1.4, 0, Math.PI * 2);
          g.arc(sx, y + plankH - 7.5, 1.4, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  } else {
    const plankW = 22;
    for (let x = x0; x < x0 + w; x += plankW) {
      const colIdx = Math.floor(x / plankW);
      const offset = (colIdx % 3) * 74;
      for (let y = y0 - 120 + offset; y < y0 + h + 120; y += 220) {
        g.fillStyle = pal[Math.floor(rand() * pal.length)];
        g.fillRect(x, y, plankW - 2.2, 218);
        for (let s = 0; s < 4; s++) {
          g.fillStyle = s % 2 === 0 ? 'rgba(255, 234, 198, 0.11)' : 'rgba(66, 32, 12, 0.14)';
          g.fillRect(x + 3 + s * 4.1, y + 8 + rand() * 24, 1.3, 130 + rand() * 64);
        }
        g.fillStyle = 'rgba(54, 28, 10, 0.56)';
        g.fillRect(x + plankW - 2.2, y, 2.2, 220);
        g.fillRect(x, y + 218, plankW, 2);
      }
    }
  }
}

/**
 * High-resolution realistic winter backyard ground textures (albedo + height bump + sparkle roughness):
 *  - Sculpted wind-drifted snowfield with cool periwinkle-blue drift shadows, sunlit snow crests,
 *    wind-carved sastrugi ripples, peeking winter grass/pine needles, half-buried garden flagstones,
 *    and subtle ambient animal snow tracks!
 *  - Dry covered North cedar porch + shoveled West & East side cedar terraces bordered by piled snow berms
 *  - Central circular melted dark-bluestone BBQ fire-hearth with warm glowing edge & recessed cobblestone bump
 *  - Baked ambient occlusion under every prop + open-south winter amber dashed line
 */
function snowBackyardFloorTextures(arena: ArenaMap): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const scale = 1.5;
  const cw = Math.round(arena.width * scale);
  const ch = Math.round(arena.height * scale);

  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  g.scale(cw / arena.width, ch / arena.height);

  const bc = document.createElement('canvas');
  bc.width = Math.round(arena.width * 0.85);
  bc.height = Math.round(arena.height * 0.85);
  const bg = bc.getContext('2d')!;
  bg.scale(bc.width / arena.width, bc.height / arena.height);

  const rc = document.createElement('canvas');
  rc.width = Math.round(arena.width * 0.75);
  rc.height = Math.round(arena.height * 0.75);
  const rg = rc.getContext('2d')!;
  rg.scale(rc.width / arena.width, rc.height / arena.height);

  const { width: w, height: h } = arena;
  const side = WALL_THICKNESS;
  const openY = h * (arena.wallFraction ?? SNOW_BACKYARD_WALL_FRACTION);
  const sb = arena.snowBackyard!;
  const deckY = sb.deckDepth;
  const sideW = sb.sideDeckWidth;
  const sideBot = sb.sideDeckBottom;
  const rand = mulberry32(2027);
  const cx = w / 2;
  const gp = sb.grillHeatPos;
  const hr = sb.heatRadius;

  // 1. Natural winter-blue shadowed snowfield base (rich contrast so highlights never blow out!)
  g.fillStyle = '#dfe9f5';
  g.fillRect(0, 0, w, h);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, w, h);
  rg.fillStyle = '#e8e8e8'; // ~0.91 velvety snow roughness
  rg.fillRect(0, 0, w, h);

  // Broad sweeping sunlight-to-cool-shadow gradient across the yard
  const skyGrad = g.createLinearGradient(0, deckY, w, h);
  skyGrad.addColorStop(0, 'rgba(148, 180, 218, 0.24)');
  skyGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.14)');
  skyGrad.addColorStop(0.75, 'rgba(255, 245, 224, 0.2)');
  skyGrad.addColorStop(1, 'rgba(138, 172, 212, 0.26)');
  g.fillStyle = skyGrad;
  g.fillRect(0, deckY, w, h - deckY);

  // 1b. Sweeping wind-carved snowdrifts & directional sastrugi ridges (paired albedo + 3D bump!)
  const driftCount = arena.size === 'medium' ? 110 : 72;
  for (let i = 0; i < driftCount; i++) {
    const sx = side + rand() * (w - side * 2);
    const sy = deckY + 12 + rand() * (h - deckY - 24);
    const rx = 72 + rand() * 145;
    const ry = 22 + rand() * 52;
    const ang = -0.24 + (rand() - 0.5) * 0.28;
    const isCrest = i % 2 === 0;

    // Albedo crescent: shaded cool-blue lee slope paired with crisp sunlit white crest!
    g.save();
    g.translate(sx, sy);
    g.rotate(ang);
    g.scale(1, ry / rx);
    const grad = g.createRadialGradient(isCrest ? -rx * 0.18 : rx * 0.12, -ry * 0.12, 6, 0, 0, rx);
    if (isCrest) {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
      grad.addColorStop(0.55, 'rgba(246, 251, 255, 0.38)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    } else {
      grad.addColorStop(0, 'rgba(146, 178, 216, 0.44)');
      grad.addColorStop(0.52, 'rgba(168, 198, 230, 0.22)');
      grad.addColorStop(1, 'rgba(176, 204, 234, 0)');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Matching height relief in bumpMap so low golden sun casts real specular & shading!
    bg.save();
    bg.translate(sx, sy);
    bg.rotate(ang);
    bg.scale(1, ry / rx);
    const bGrad = bg.createRadialGradient(0, 0, 4, 0, 0, rx);
    bGrad.addColorStop(0, isCrest ? 'rgba(255, 255, 255, 0.55)' : 'rgba(20, 20, 20, 0.48)');
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bg.fillStyle = bGrad;
    bg.beginPath();
    bg.arc(0, 0, rx, 0, Math.PI * 2);
    bg.fill();
    bg.restore();
  }

  // Crisp wind-swept snow ripple arcs (delicate shadow lines carving natural powder waves!)
  const rippleCount = arena.size === 'medium' ? 46 : 30;
  for (let i = 0; i < rippleCount; i++) {
    const rx = side + 40 + rand() * (w - side * 2 - 80);
    const ry = deckY + 26 + rand() * (h - deckY - side - 52);
    if (Math.hypot(rx - gp.x, ry - gp.y) < hr + 32) continue;
    const len = 48 + rand() * 96;
    const bend = (rand() - 0.5) * 20;
    const ang = -0.22 + (rand() - 0.5) * 0.22;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;

    // Cool-blue shadowed trough side
    g.save();
    g.strokeStyle = 'rgba(142, 174, 214, 0.34)';
    g.lineWidth = 4.2 + rand() * 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(rx - dx * 0.5, ry - dy * 0.5);
    g.quadraticCurveTo(rx + bend * 0.4, ry - Math.abs(bend) * 0.55 - 3, rx + dx * 0.5, ry + dy * 0.5);
    g.stroke();

    // Sunlit pure-white crest rim directly north-east of the trough
    g.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    g.lineWidth = 2.4 + rand() * 2.0;
    g.beginPath();
    g.moveTo(rx - dx * 0.48 + 1.5, ry - dy * 0.48 - 3.2);
    g.quadraticCurveTo(rx + bend * 0.4 + 1.5, ry - Math.abs(bend) * 0.55 - 6.2, rx + dx * 0.48 + 1.5, ry + dy * 0.48 - 3.2);
    g.stroke();
    g.restore();

    // Paired bump ridge
    bg.save();
    bg.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    bg.lineWidth = 5;
    bg.lineCap = 'round';
    bg.beginPath();
    bg.moveTo(rx - dx * 0.5, ry - dy * 0.5 - 2);
    bg.quadraticCurveTo(rx + bend * 0.4, ry - Math.abs(bend) * 0.55 - 5, rx + dx * 0.5, ry + dy * 0.5 - 2);
    bg.stroke();
    bg.restore();
  }

  // 1c. Half-buried natural bluestone garden stepping stones (Porch -> BBQ Hearth & Hearth -> South Picnic Table)
  const northGap = gp.y - hr - deckY;
  const steppingStones: Array<{ x: number; y: number; rx: number; ry: number; rot: number; snowDust: number }> = [
    { x: cx - 22, y: deckY + northGap * 0.28, rx: 32, ry: 19, rot: -0.14, snowDust: 0.42 },
    { x: cx + 26, y: deckY + northGap * 0.56, rx: 30, ry: 18, rot: 0.18, snowDust: 0.48 },
    { x: cx - 12, y: deckY + northGap * 0.82, rx: 34, ry: 20, rot: -0.06, snowDust: 0.36 },
    // Subtle stones stepping south from the BBQ hearth toward the picnic table
    { x: cx - 18, y: gp.y + hr + 30, rx: 31, ry: 18, rot: 0.12, snowDust: 0.46 },
    { x: cx + 24, y: gp.y + hr + 56, rx: 28, ry: 17, rot: -0.16, snowDust: 0.52 },
  ];
  // On Medium, add a few extra stepping stones branching subtly toward the side terraces
  if (arena.size === 'medium') {
    steppingStones.push(
      { x: cx - hr - 54, y: gp.y - 12, rx: 28, ry: 19, rot: 0.12, snowDust: 0.5 },
      { x: cx - hr - 118, y: gp.y - 38, rx: 26, ry: 17, rot: -0.18, snowDust: 0.56 },
      { x: cx + hr + 54, y: gp.y - 12, rx: 28, ry: 19, rot: -0.12, snowDust: 0.5 },
      { x: cx + hr + 118, y: gp.y - 38, rx: 26, ry: 17, rot: 0.18, snowDust: 0.56 }
    );
  }
  for (const st of steppingStones) {
    const poly = new Path2D();
    const verts = 7;
    for (let i = 0; i < verts; i++) {
      const a = (i / verts) * Math.PI * 2;
      const jit = 0.86 + 0.2 * Math.sin(i * 2.7 + st.x * 0.09);
      const px = Math.cos(a) * st.rx * jit;
      const py = Math.sin(a) * st.ry * jit;
      if (i === 0) poly.moveTo(px, py);
      else poly.lineTo(px, py);
    }
    poly.closePath();

    g.save();
    g.translate(st.x, st.y);
    g.rotate(st.rot);

    // Recessed snow hollow shadow around stone
    g.save();
    g.translate(2, 3.5);
    g.fillStyle = 'rgba(116, 148, 186, 0.55)';
    g.fill(poly);
    g.restore();

    // Cool weathered slate-blue flagstone face
    g.fillStyle = '#8b99a8';
    g.fill(poly);
    g.strokeStyle = 'rgba(68, 82, 98, 0.65)';
    g.lineWidth = 2.0;
    g.stroke(poly);

    // Partial snow drift overlapping one half of each stone so it looks naturally half-buried!
    g.save();
    g.clip(poly);
    const bevel = g.createLinearGradient(-st.rx, -st.ry, st.rx, st.ry);
    bevel.addColorStop(0, 'rgba(220, 232, 245, 0.38)');
    bevel.addColorStop(0.6, 'rgba(120, 134, 150, 0.05)');
    bevel.addColorStop(1, 'rgba(54, 66, 80, 0.3)');
    g.fillStyle = bevel;
    g.fillRect(-st.rx - 4, -st.ry - 4, st.rx * 2 + 8, st.ry * 2 + 8);

    const dustGrad = g.createRadialGradient(-st.rx * 0.45, -st.ry * 0.25, 2, -st.rx * 0.25, 0, st.rx * 1.15);
    dustGrad.addColorStop(0, `rgba(248, 252, 255, ${st.snowDust + 0.42})`);
    dustGrad.addColorStop(0.55, `rgba(234, 244, 255, ${st.snowDust})`);
    dustGrad.addColorStop(1, 'rgba(234, 244, 255, 0)');
    g.fillStyle = dustGrad;
    g.fillRect(-st.rx - 4, -st.ry - 4, st.rx * 2 + 8, st.ry * 2 + 8);
    g.restore();
    g.restore();

    // Crisp recessed edge in bumpMap
    bg.save();
    bg.translate(st.x, st.y);
    bg.rotate(st.rot);
    bg.fillStyle = '#686868';
    bg.fill(poly);
    bg.strokeStyle = '#d4d4d4';
    bg.lineWidth = 3;
    bg.stroke(poly);
    bg.restore();
  }

  // 1d. Thin-snow winter garden micro-details: dormant golden grass blades, fallen pine needles & twigs!
  const tuftSpots = arena.size === 'medium' ? 88 : 56;
  for (let i = 0; i < tuftSpots; i++) {
    const fx = side + 22 + rand() * (w - 2 * side - 44);
    const fy = deckY + 18 + rand() * (h - deckY - side - 32);
    if (Math.hypot(fx - gp.x, fy - gp.y) < hr + 20) continue;
    // Slight thin-snow blue-gray dimple where dry grass pokes through
    g.fillStyle = 'rgba(136, 166, 200, 0.3)';
    g.beginPath();
    g.ellipse(fx, fy + 2, 7.5, 4.2, 0, 0, Math.PI * 2);
    g.fill();

    const blades = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < blades; k++) {
      const a = -Math.PI * 0.85 + (k / Math.max(1, blades - 1)) * Math.PI * 0.7 + (rand() - 0.5) * 0.25;
      const len = 5.5 + rand() * 6.5;
      g.strokeStyle = k % 2 === 0 ? '#a88d5c' : '#856e48';
      g.lineWidth = 1.35;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(fx + (k - blades * 0.5) * 1.4, fy);
      g.lineTo(fx + Math.cos(a) * len, fy + Math.sin(a) * len);
      g.stroke();
    }
  }

  // Scattered fallen evergreen pine needles & tiny dark twigs near the NW pine & outer edges
  for (let i = 0; i < 240; i++) {
    const nearPine = i < 80;
    const nx = nearPine
      ? side + sideW + 8 + rand() * 190
      : side + 20 + rand() * (w - 2 * side - 40);
    const ny = nearPine
      ? deckY + 10 + rand() * 185
      : deckY + 14 + rand() * (h - deckY - side - 24);
    if (Math.hypot(nx - gp.x, ny - gp.y) < hr + 16) continue;
    const ang = rand() * Math.PI * 2;
    const len = 3.5 + rand() * 5.5;
    g.strokeStyle = i % 3 === 0 ? 'rgba(64, 88, 66, 0.55)' : 'rgba(98, 72, 48, 0.48)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(nx, ny);
    g.lineTo(nx + Math.cos(ang) * len, ny + Math.sin(ang) * len);
    g.stroke();
  }

  // 1e. Subtle storybook ambient animal tracks meandering near outer corners (tiny pressed-in blue snow prints!)
  const trackPaths: Array<Array<[number, number]>> = [
    [
      [side + sideW + 26, sideBot + 46],
      [side + sideW + 46, sideBot + 66],
      [side + sideW + 64, sideBot + 90],
      [side + sideW + 78, sideBot + 116],
      [side + sideW + 96, sideBot + 138],
    ],
    [
      [w - side - 74, h - side - 125],
      [w - side - 98, h - side - 102],
      [w - side - 126, h - side - 84],
      [w - side - 156, h - side - 70],
    ],
  ];
  for (const trail of trackPaths) {
    for (let i = 0; i < trail.length; i++) {
      const [tx, ty] = trail[i];
      g.fillStyle = 'rgba(130, 164, 204, 0.42)';
      g.beginPath();
      g.ellipse(tx, ty, 3.6, 2.8, 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255, 255, 255, 0.72)';
      g.beginPath();
      g.arc(tx + 1.2, ty + 1.5, 1.5, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 1f. Granular snow powder micro-grain & sparkling ice crystals (albedo + shiny specular specks in roughnessMap!)
  const crystalCount = arena.size === 'medium' ? 4200 : 2800;
  for (let i = 0; i < crystalCount; i++) {
    const gx = rand() * w;
    const gy = deckY + rand() * (h - deckY);
    const sparkle = i % 7 === 0;
    g.fillStyle = sparkle
      ? 'rgba(255, 255, 255, 0.96)'
      : i % 3 === 0
        ? 'rgba(136, 170, 210, 0.28)'
        : 'rgba(196, 218, 242, 0.36)';
    const rad = sparkle ? 1.0 + rand() * 1.4 : 0.8 + rand() * 1.9;
    g.beginPath();
    g.arc(gx, gy, rad, 0, Math.PI * 2);
    g.fill();

    if (sparkle) {
      // Crisp tiny diamond-like snow glint (low roughness = bright sun sparkle!)
      rg.fillStyle = '#242424';
      rg.fillRect(gx - 1.2, gy - 1.2, 2.4, 2.4);
    }
  }

  // 2. Central Circular Melted-Stone BBQ Hearth (exact match to heatRadius!)
  {
    // Pushed-up snow collar & melted-slush ring right outside the warm stone patio
    const rimGrad = g.createRadialGradient(gp.x, gp.y, hr - 6, gp.x, gp.y, hr + 34);
    rimGrad.addColorStop(0, 'rgba(92, 124, 162, 0.52)');
    rimGrad.addColorStop(0.28, 'rgba(148, 178, 212, 0.42)');
    rimGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.88)');
    rimGrad.addColorStop(0.78, 'rgba(170, 198, 230, 0.25)');
    rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = rimGrad;
    g.beginPath();
    g.arc(gp.x, gp.y, hr + 34, 0, Math.PI * 2);
    g.fill();

    // Raised snow berm ridge in bumpMap around the melted hearth perimeter
    bg.save();
    bg.beginPath();
    bg.arc(gp.x, gp.y, hr + 12, 0, Math.PI * 2);
    bg.strokeStyle = 'rgba(245, 245, 245, 0.65)';
    bg.lineWidth = 14;
    bg.stroke();
    bg.restore();

    // Dark warm circular bluestone patio hearth (clipped to exact heatRadius)
    g.save();
    g.beginPath();
    g.arc(gp.x, gp.y, hr, 0, Math.PI * 2);
    g.clip();

    const hearthBase = g.createRadialGradient(gp.x, gp.y - 10, 14, gp.x, gp.y, hr);
    hearthBase.addColorStop(0, '#625b55');
    hearthBase.addColorStop(0.55, '#535152');
    hearthBase.addColorStop(0.9, '#44484f');
    hearthBase.addColorStop(1, '#39414a');
    g.fillStyle = hearthBase;
    g.fillRect(gp.x - hr, gp.y - hr, hr * 2, hr * 2);

    // Damp warm stone roughness inside hearth
    rg.save();
    rg.beginPath();
    rg.arc(gp.x, gp.y, hr, 0, Math.PI * 2);
    rg.fillStyle = '#a8a8a8';
    rg.fill();
    rg.restore();

    // Concentric hand-laid fan-cobble stone pavers inside the hearth (albedo + bump!)
    const ringStep = 34;
    const paverShades = ['#6a635c', '#5e5a57', '#746c63', '#575658', '#686460'];
    bg.save();
    bg.beginPath();
    bg.arc(gp.x, gp.y, hr, 0, Math.PI * 2);
    bg.clip();
    bg.fillStyle = '#a4a4a4';
    bg.fillRect(gp.x - hr, gp.y - hr, hr * 2, hr * 2);

    for (let r = ringStep; r <= hr + 12; r += ringStep) {
      const innerR = Math.max(12, r - ringStep + 3);
      const outerR = r - 2;
      const count = Math.max(8, Math.round((2 * Math.PI * ((innerR + outerR) * 0.5)) / 36));
      for (let k = 0; k < count; k++) {
        const a0 = (k / count) * Math.PI * 2 + r * 0.03;
        const a1 = ((k + 1) / count) * Math.PI * 2 + r * 0.03 - 0.035;
        g.beginPath();
        g.arc(gp.x, gp.y, outerR, a0, a1);
        g.arc(gp.x, gp.y, innerR, a1, a0, true);
        g.closePath();
        g.fillStyle = paverShades[Math.floor(rand() * paverShades.length)];
        g.fill();
        g.strokeStyle = 'rgba(30, 32, 36, 0.58)';
        g.lineWidth = 2.2;
        g.stroke();

        bg.beginPath();
        bg.arc(gp.x, gp.y, outerR, a0, a1);
        bg.arc(gp.x, gp.y, innerR, a1, a0, true);
        bg.closePath();
        bg.strokeStyle = '#282828';
        bg.lineWidth = 3.0;
        bg.stroke();
      }
    }
    bg.restore();

    // Center stone medallion directly beneath the BBQ grill
    g.beginPath();
    g.arc(gp.x, gp.y, 26, 0, Math.PI * 2);
    g.fillStyle = '#736b62';
    g.fill();
    g.strokeStyle = 'rgba(30, 32, 36, 0.58)';
    g.lineWidth = 2.4;
    g.stroke();

    // Warm radiant charcoal glow baked across the hearth pavers
    const warmWash = g.createRadialGradient(gp.x, gp.y - 12, 16, gp.x, gp.y, hr);
    warmWash.addColorStop(0, 'rgba(255, 134, 42, 0.36)');
    warmWash.addColorStop(0.5, 'rgba(255, 168, 74, 0.16)');
    warmWash.addColorStop(0.86, 'rgba(255, 196, 108, 0.07)');
    warmWash.addColorStop(1, 'rgba(255, 200, 120, 0)');
    g.fillStyle = warmWash;
    g.fillRect(gp.x - hr, gp.y - hr, hr * 2, hr * 2);
    g.restore();

    // Crisp outer stone curbing + warm amber dashed safe-zone border
    g.save();
    g.beginPath();
    g.arc(gp.x, gp.y, hr, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(48, 52, 60, 0.65)';
    g.lineWidth = 5;
    g.stroke();

    g.setLineDash([14, 10]);
    g.lineWidth = 3.2;
    g.strokeStyle = 'rgba(255, 198, 102, 0.8)';
    g.stroke();
    g.restore();
  }

  // 3. Dry Covered North Cedar Porch + Shoveled West & East Side Terraces (U-frame dry zone!)
  // Sculpted snow-ledge shadow & hand-shoveled snow berm framing the dry timber deck edges
  const leftInner = side + sideW;
  const rightInner = w - side - sideW;
  g.save();
  g.fillStyle = 'rgba(116, 150, 190, 0.45)';
  g.fillRect(leftInner - 4, deckY, rightInner - leftInner + 8, 18);
  g.fillRect(side - 2, sideBot, sideW + 10, 16);
  g.fillRect(rightInner - 8, sideBot, sideW + 10, 16);
  g.fillRect(leftInner, deckY, 16, sideBot - deckY + 8);
  g.fillRect(rightInner - 16, deckY, 16, sideBot - deckY + 8);
  g.restore();

  const deckPath = new Path2D();
  deckPath.moveTo(side - 2, 0);
  deckPath.lineTo(w - side + 2, 0);
  deckPath.lineTo(w - side + 2, sideBot);
  deckPath.lineTo(rightInner, sideBot);
  deckPath.lineTo(rightInner, deckY);
  deckPath.lineTo(leftInner, deckY);
  deckPath.lineTo(leftInner, sideBot);
  deckPath.lineTo(side - 2, sideBot);
  deckPath.closePath();

  g.save();
  g.clip(deckPath);
  drawCedarDeckPlanks(g, side - 2, 0, w - 2 * side + 4, deckY, rand, true);
  drawCedarDeckPlanks(g, side - 2, deckY, sideW + 4, sideBot - deckY, rand, false);
  drawCedarDeckPlanks(g, rightInner - 2, deckY, sideW + 4, sideBot - deckY, rand, false);

  const patioGlow = g.createRadialGradient(cx, 32, 20, cx, 96, 250);
  patioGlow.addColorStop(0, 'rgba(255, 224, 152, 0.42)');
  patioGlow.addColorStop(0.6, 'rgba(255, 210, 130, 0.14)');
  patioGlow.addColorStop(1, 'rgba(255, 210, 130, 0)');
  g.fillStyle = patioGlow;
  g.fillRect(cx - 260, 0, 520, deckY);

  for (const lx of [side + 36, w - side - 36]) {
    const lg = g.createRadialGradient(lx, sideBot - 38, 10, lx, sideBot - 38, 125);
    lg.addColorStop(0, 'rgba(255, 212, 132, 0.28)');
    lg.addColorStop(1, 'rgba(255, 212, 132, 0)');
    g.fillStyle = lg;
    g.beginPath();
    g.arc(lx, sideBot - 38, 125, 0, Math.PI * 2);
    g.fill();
  }

  const fasciaCol = '#96582a';
  g.fillStyle = fasciaCol;
  g.fillRect(leftInner - 10, deckY - 12, rightInner - leftInner + 20, 12);
  g.fillRect(side - 2, sideBot - 11, sideW + 2, 11);
  g.fillRect(rightInner, sideBot - 11, sideW + 2, 11);
  g.fillRect(leftInner - 11, deckY - 11, 11, sideBot - deckY + 11);
  g.fillRect(rightInner, deckY - 11, 11, sideBot - deckY + 11);

  g.strokeStyle = 'rgba(54, 28, 10, 0.58)';
  g.lineWidth = 2.4;
  g.stroke(deckPath);
  g.restore();

  // Smooth matte-wood roughness & flat plank height on the dry decks
  rg.save();
  rg.fillStyle = '#c0c0c0';
  rg.fill(deckPath);
  rg.restore();
  bg.save();
  bg.fillStyle = '#929292';
  bg.fill(deckPath);
  bg.restore();

  // Crisp piled white snow-rim highlight along the shoveled deck edges!
  g.save();
  g.beginPath();
  g.moveTo(side, sideBot + 2);
  g.lineTo(leftInner + 2, sideBot + 2);
  g.lineTo(leftInner + 2, deckY + 2);
  g.lineTo(rightInner - 2, deckY + 2);
  g.lineTo(rightInner - 2, sideBot + 2);
  g.lineTo(w - side, sideBot + 2);
  g.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.stroke();
  g.restore();

  // Subtle dappled pine shadow on the NW porch & snow edge
  g.save();
  for (const [sx, sy, sr] of [
    [110, 148, 92],
    [175, 192, 72],
    [82, 224, 66],
  ] as const) {
    const sh = g.createRadialGradient(sx, sy, 8, sx, sy, sr);
    sh.addColorStop(0, 'rgba(64, 92, 126, 0.22)');
    sh.addColorStop(1, 'rgba(64, 92, 126, 0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(sx, sy, sr, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // 4. Soft realistic cool-blue ambient occlusion shadows baked under each prop
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    g.save();
    g.fillStyle = 'rgba(72, 102, 138, 0.3)';
    if (obs.shape === 'ellipse') {
      g.beginPath();
      g.ellipse(obs.x + obs.w / 2 + 6, obs.y + obs.h / 2 + 8, obs.w / 2 + 8, obs.h / 2 + 8, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.beginPath();
      g.roundRect(obs.x - 4, obs.y - 2, obs.w + 14, obs.h + 14, 10);
      g.fill();
    }
    g.restore();
  }

  // 5. Open-south & lower-side dashed winter-amber boundary line
  const border = new Path2D();
  border.moveTo(side, openY);
  border.lineTo(side, h - side);
  border.lineTo(w - side, h - side);
  border.lineTo(w - side, openY);

  g.save();
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(78, 106, 138, 0.56)';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(border);

  g.lineWidth = 5.5;
  g.strokeStyle = '#ffbe55';
  g.setLineDash([22, 14]);
  g.stroke(border);
  g.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.anisotropy = 4;

  return { map, bumpMap, roughnessMap };
}

function makeSculptedStumpGeometry(topR: number, bottomR: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, bottomR, height, 28, 6, true);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const downFrac = 0.5 - y / height;
    const rootFlute = Math.pow(Math.max(0, downFrac), 1.8) * (Math.sin(ang * 5 + 0.4) * 5.0 + Math.cos(ang * 3) * 2.8);
    const barkGroove = Math.sin(ang * 13) * 1.1 + Math.cos(ang * 7 + y * 0.08) * 0.8;
    const newR = r + rootFlute + barkGroove;
    const scale = r > 1e-4 ? newR / r : 1;
    pos.setX(i, x * scale);
    pos.setZ(i, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeSnowPillowGeometry(rx: number, ry: number, rz: number, seed = 7): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 1 + Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed) * 0.1;
    const flatY = y < 0 ? y * 0.25 : y;
    pos.setXYZ(i, x * rx * n, flatY * ry * n, z * rz * n);
  }
  geo.computeVertexNormals();
  return geo;
}

interface SwayNode {
  obj: THREE.Object3D;
  baseRotX: number;
  baseRotZ: number;
  amp: number;
  speed: number;
  phase: number;
}

export class SnowBackyardScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#c5dcf0';
  public readonly envIntensity = 0.56;
  public readonly ambientKind = 'snow' as const;
  public readonly ambientColorHex = '#ffffff';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly grillLight: THREE.PointLight;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private readonly bulbMats: THREE.MeshStandardMaterial[] = [];
  private readonly lanternMats: THREE.MeshStandardMaterial[] = [];

  // Shared high-craft winter PBR materials
  private readonly cedarMat: THREE.MeshStandardMaterial;
  private readonly cedarDarkMat: THREE.MeshStandardMaterial;
  private readonly teakMat: THREE.MeshStandardMaterial;
  private readonly barkMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly snowMat: THREE.MeshStandardMaterial;
  private readonly iceMat: THREE.MeshPhysicalMaterial;
  private readonly pineMat: THREE.MeshStandardMaterial;
  private readonly pineDarkMat: THREE.MeshStandardMaterial;
  private readonly plaidMat: THREE.MeshStandardMaterial;
  private readonly darkIronMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly birchMat: THREE.MeshStandardMaterial;
  private readonly hollyBerryMat: THREE.MeshStandardMaterial;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;
    const sb = arena.snowBackyard!;

    // 1. Lighting: crisp winter sky bounce + golden low winter sun + cozy warm porch & BBQ pools!
    const hemi = new THREE.HemisphereLight(0xd9efff, 0x8ea9c4, 0.94);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffe7c2, 1.48);
    this.sunLight.position.set(cx + 380, 680, h * 0.46 + 320);
    this.sunLight.target.position.set(cx, 0, h * 0.5);
    const shadowHalf = Math.max(w, h) * 0.72;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.near = 140;
    this.sunLight.shadow.camera.far = 1820;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.85;
    this.root.add(this.sunLight, this.sunLight.target);

    // Warm indoor patio glow spilling onto the dry North wooden porch
    const porchWarm = new THREE.PointLight(0xffbd66, 1.15, 480, 1.45);
    porchWarm.position.set(cx, 88, 92);
    this.root.add(porchWarm);

    // Crackling warm amber firelight right over the outdoor central BBQ hearth!
    this.grillLight = new THREE.PointLight(0xff8c38, 1.65, sb.heatRadius * 2.5, 1.35);
    this.grillLight.position.set(sb.grillHeatPos.x, 76, sb.grillHeatPos.y - 10);
    this.root.add(this.grillLight);

    // 2. Shared Procedural Winter PBR Materials
    const cedarTex = this.track(makeWoodTexture('#b67340', '#5e3417', '#e5be90', 301, 4));
    const cedarDarkTex = this.track(makeWoodTexture('#7b4825', '#3e1f0c', '#ab7448', 302, 4));
    const teakTex = this.track(makeWoodTexture('#c7874d', '#6f401d', '#f0d0a6', 303, 5));
    const barkTex = this.track(makeBarkTexture());
    const stoneTex = this.track(makeStoneTexture());
    const snowTexPack = makeSnowSurfaceTextures(401);
    const snowTex = this.track(snowTexPack.map);
    const snowBumpTex = this.track(snowTexPack.bumpMap);
    const pineTex = this.track(makePineNeedlesTexture(612));
    const plaidTex = this.track(makeWinterPlaidTexture());

    this.cedarMat = this.track(new THREE.MeshStandardMaterial({ map: cedarTex, roughness: 0.7 }));
    this.cedarDarkMat = this.track(new THREE.MeshStandardMaterial({ map: cedarDarkTex, roughness: 0.76 }));
    this.teakMat = this.track(new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.64 }));
    this.barkMat = this.track(new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.92 }));
    this.stoneMat = this.track(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.86 }));
    this.snowMat = this.track(
      new THREE.MeshStandardMaterial({
        map: snowTex,
        bumpMap: snowBumpTex,
        bumpScale: 1.8,
        color: 0xf6faff,
        roughness: 0.84,
        metalness: 0.02,
      })
    );
    this.iceMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xdff4ff,
        roughness: 0.08,
        metalness: 0.05,
        transmission: 0.55,
        transparent: true,
        opacity: 0.84,
        clearcoat: 1.0,
      })
    );
    this.pineMat = this.track(new THREE.MeshStandardMaterial({ map: pineTex, roughness: 0.86 }));
    this.pineDarkMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1c3a32, roughness: 0.9 }));
    this.plaidMat = this.track(new THREE.MeshStandardMaterial({ map: plaidTex, roughness: 0.88 }));
    this.darkIronMat = this.track(new THREE.MeshStandardMaterial({ color: 0x262b32, roughness: 0.42, metalness: 0.68 }));
    this.brassMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe2b24a, roughness: 0.3, metalness: 0.75 }));
    this.birchMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.82 }));
    this.hollyBerryMat = this.track(new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.34 }));

    // 3. Exterior Endless Snowfield & High-Detail Arena Ground (with 3D bump & sparkle roughness!)
    const ext = exteriorSnowMesh(w, h);
    for (const d of ext.disposables) this.track(d);
    this.root.add(ext.mesh);

    const floorMaps = snowBackyardFloorTextures(arena);
    this.track(floorMaps.map);
    this.track(floorMaps.bumpMap);
    this.track(floorMaps.roughnessMap);
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: floorMaps.map,
        bumpMap: floorMaps.bumpMap,
        bumpScale: 3.4,
        roughnessMap: floorMaps.roughnessMap,
        roughness: 1.0,
        metalness: 0.03,
      })
    );
    const floor = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, h)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0, h / 2);
    floor.receiveShadow = true;
    this.root.add(floor);

    // 4. Winter House Architecture + Snow-Capped Cedar Privacy Fences + Exterior Winter Wings + Snowfield Micro-Details
    this.buildWinterHouseFacade(w);
    this.buildWinterSideFences(w, h);
    this.buildExteriorWinterWings(w, h);
    this.buildSnowFieldDetails(arena);

    // 5. Realistic Winter Props
    const stumpTopTex = this.track(makeStumpTopTexture());
    const stumpTopMat = this.track(new THREE.MeshStandardMaterial({ map: stumpTopTex, roughness: 0.78 }));

    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      switch (obs.prop) {
        case 'snow-pine':
          this.buildSnowPine(obs);
          break;
        case 'winter-shed':
          this.buildWinterShed(obs);
          break;
        case 'porch-bench':
          this.buildPorchBench(obs);
          break;
        case 'snow-trellis':
          this.buildSnowTrellis(obs);
          break;
        case 'frost-pillar':
          this.buildFrostLanternPillar(obs);
          break;
        case 'snow-stump':
          this.buildSnowStump(obs, stumpTopMat);
          break;
        case 'snow-picnic-table':
          this.buildSnowPicnicTable(obs);
          break;
        case 'snow-log-bench':
          this.buildSnowLogBench(obs);
          break;
      }
    }

    const dynamicNodes: THREE.Object3D[] = [
      ...this.swayNodes.map((s) => s.obj),
      this.grillLight,
    ];
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private addMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true,
    receive = true
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }

  private addBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    matOrColor: THREE.Material | number,
    x: number,
    y: number,
    z: number,
    roughness = 0.7,
    radius = 0
  ): THREE.Mesh {
    const geo =
      radius > 0
        ? this.track(new RoundedBoxGeometry(w, h, d, 2, radius))
        : this.track(new THREE.BoxGeometry(w, h, d));
    const mat =
      typeof matOrColor === 'number'
        ? this.track(new THREE.MeshStandardMaterial({ color: matOrColor, roughness }))
        : matOrColor;
    return this.addMesh(parent, geo, mat, x, y, z);
  }

  /** Cozy winter clapboard house with glowing French patio doors, snow-laden roof eaves, icicles & string lights. */
  private buildWinterHouseFacade(w: number): void {
    const g = new THREE.Group();
    const wallH = 158;
    const cx = w / 2;

    const sidingMat = this.track(new THREE.MeshStandardMaterial({ color: 0xdce6ee, roughness: 0.78 }));
    const sidingShadowMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc9d7e2, roughness: 0.82 }));
    const trimMat = this.track(new THREE.MeshStandardMaterial({ color: 0xfafcff, roughness: 0.56 }));
    const roofMat = this.track(new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.78 }));

    // Cut-stone house foundation plinth
    this.addBox(g, w + 96, 16, WALL_THICKNESS + 6, this.stoneMat, cx, 8, WALL_THICKNESS / 2 + 2, 0.88, 2);

    // Slate-blue winter clapboard siding wall with overlapping bevel courses
    this.addBox(g, w + 92, wallH - 14, WALL_THICKNESS, sidingMat, cx, 14 + (wallH - 14) / 2, WALL_THICKNESS / 2);
    for (let y = 22; y < wallH - 10; y += 15) {
      const plank = this.addBox(g, w + 88, 12, 3.2, sidingShadowMat, cx, y, WALL_THICKNESS + 1.1, 0.82);
      plank.rotation.x = 0.08;
    }

    // Crisp white vertical corner trim boards
    for (const ex of [-34, w + 34]) {
      this.addBox(g, 18, wallH, WALL_THICKNESS + 6, trimMat, ex, wallH / 2, WALL_THICKNESS / 2 + 2, 0.58, 1);
    }

    // Pitched slate roof overhang + thick sculpted snow blanket resting on the roof!
    this.addBox(g, w + 124, 12, 58, roofMat, cx, wallH + 6, 28, 0.76, 2);
    this.addBox(g, w + 120, 13, 52, this.snowMat, cx, wallH + 15.5, 29, 0.84, 5.5);
    this.addBox(g, w + 116, 10, 8, trimMat, cx, wallH - 2, WALL_THICKNESS + 18, 0.58);

    // Exposed cedar rafter tails beneath the snow-covered eaves
    for (let rx = 20; rx <= w - 20; rx += 64) {
      this.addBox(g, 8, 10, 32, this.cedarDarkMat, rx, wallH - 4, WALL_THICKNESS + 10, 0.72, 1);
    }

    // Dark iron gutter + realistic translucent hanging icicles along the front roof eave!
    this.addBox(g, w + 120, 6, 6, this.darkIronMat, cx, wallH + 1, WALL_THICKNESS + 26, 0.45, 1);
    const icicleRand = mulberry32(414);
    for (let ix = -16; ix <= w + 16; ix += 22) {
      if (icicleRand() < 0.25) continue;
      const len = 10 + icicleRand() * 19;
      const rad = 1.6 + icicleRand() * 1.5;
      const icicle = this.addMesh(
        g,
        this.track(new THREE.ConeGeometry(rad, len, 6)),
        this.iceMat,
        ix + (icicleRand() - 0.5) * 6,
        wallH - 2 - len * 0.5,
        WALL_THICKNESS + 27.5,
        false,
        false
      );
      icicle.rotation.x = Math.PI;
    }

    // Center Multi-Pane French Sliding Patio Doors (warm cozy golden living room light inside!)
    const doorW = 248;
    const doorH = 118;
    this.addBox(g, doorW + 22, doorH + 14, 8, trimMat, cx, doorH / 2 + 8, WALL_THICKNESS + 1, 0.52, 2);
    this.addBox(g, doorW + 10, doorH + 6, 4, this.darkIronMat, cx, doorH / 2 + 8, WALL_THICKNESS + 4, 0.4);

    // Warm golden lit interior behind the glass panes
    const indoorGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffdf9e,
        emissive: 0xffae42,
        emissiveIntensity: 0.72,
        roughness: 0.7,
      })
    );
    this.addBox(g, doorW - 4, doorH - 4, 1.5, indoorGlowMat, cx, doorH / 2 + 8, WALL_THICKNESS + 6.4);
    // Warm burgundy indoor drapes framing the glowing glass
    this.addBox(g, 32, doorH - 6, 1.8, 0x9b3a3a, cx - doorW / 2 + 19, doorH / 2 + 8, WALL_THICKNESS + 7.2, 0.88);
    this.addBox(g, 32, doorH - 6, 1.8, 0x9b3a3a, cx + doorW / 2 - 19, doorH / 2 + 8, WALL_THICKNESS + 7.2, 0.88);

    const glassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xdff4ff,
        transparent: true,
        opacity: 0.34,
        roughness: 0.12,
        metalness: 0.18,
      })
    );
    const sheenMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42 })
    );
    this.addMesh(
      g,
      this.track(new THREE.BoxGeometry(doorW - 2, doorH - 2, 1.6)),
      glassMat,
      cx,
      doorH / 2 + 8,
      WALL_THICKNESS + 8.4,
      false,
      false
    );
    for (const px of [cx - 60, cx + 60]) {
      const s1 = this.addMesh(g, this.track(new THREE.PlaneGeometry(14, 96)), sheenMat, px, doorH / 2 + 9, WALL_THICKNESS + 9.5, false, false);
      s1.rotation.z = -0.34;
    }

    // French-door mullions & brass handle + festive evergreen pine wreath on the door!
    this.addBox(g, 8, doorH + 2, 4, this.darkIronMat, cx, doorH / 2 + 8, WALL_THICKNESS + 10.2);
    for (const my of [44, 82]) {
      this.addBox(g, doorW, 3.2, 3.5, this.darkIronMat, cx, my, WALL_THICKNESS + 10.0);
    }
    this.addBox(g, 4.5, 28, 5, this.brassMat, cx + 11, 56, WALL_THICKNESS + 12.2, 0.3, 1);

    // Classic winter pine wreath with red bow centered above the patio door
    const wreath = this.addMesh(
      g,
      this.track(new THREE.TorusGeometry(13, 4.2, 10, 22)),
      this.pineMat,
      cx,
      138,
      WALL_THICKNESS + 7.5
    );
    wreath.scale.set(1, 1, 0.72);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      this.addMesh(
        g,
        this.track(new THREE.SphereGeometry(2.1, 8, 6)),
        this.hollyBerryMat,
        cx + Math.cos(a) * 12.5,
        138 + Math.sin(a) * 12.5,
        WALL_THICKNESS + 10.4,
        false,
        false
      );
    }

    // Warm black-iron porch coach lanterns flanking the patio doors
    const lanternGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff5d4,
        emissive: 0xffb347,
        emissiveIntensity: 1.45,
        roughness: 0.18,
      })
    );
    this.lanternMats.push(lanternGlowMat);
    for (const side of [-1, 1]) {
      const lx = cx + side * (doorW / 2 + 28);
      this.addBox(g, 10, 18, 4, this.darkIronMat, lx, 96, WALL_THICKNESS + 3, 0.4, 1);
      this.addBox(g, 4, 4, 12, this.darkIronMat, lx, 100, WALL_THICKNESS + 9);
      this.addMesh(g, this.track(new THREE.ConeGeometry(8.5, 7, 4)), this.darkIronMat, lx, 106, WALL_THICKNESS + 14);
      this.addBox(g, 10, 14, 10, lanternGlowMat, lx, 96, WALL_THICKNESS + 14, 0.2, 2);
      this.addBox(g, 12, 2.5, 12, this.darkIronMat, lx, 88.5, WALL_THICKNESS + 14);
    }

    // Flanking warm-lit winter windows with deep forest shutters, snow sills & holly window boxes
    const shutterMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2a4e42, roughness: 0.72 }));
    for (const wx of [cx - 328, cx + 328]) {
      if (wx < 155 || wx > w - 155) continue;
      this.addBox(g, 124, 76, 10, trimMat, wx, 88, WALL_THICKNESS + 1.5, 0.55, 2);
      this.addBox(g, 134, 7, 16, trimMat, wx, 49, WALL_THICKNESS + 5, 0.55, 1.5);
      // Soft pillow of snow on window sill
      this.addBox(g, 126, 4.5, 12, this.snowMat, wx, 54, WALL_THICKNESS + 8.5, 0.84, 2);
      for (const s of [-1, 1]) {
        const sx = wx + s * 76;
        this.addBox(g, 24, 74, 5, shutterMat, sx, 88, WALL_THICKNESS + 3, 0.68, 1.5);
        for (let ly = 58; ly <= 118; ly += 10) {
          this.addBox(g, 18, 3, 3, 0x1e3b31, sx, ly, WALL_THICKNESS + 5.8);
        }
      }
      this.addBox(g, 106, 60, 1.5, indoorGlowMat, wx, 88, WALL_THICKNESS + 6.8);
      this.addMesh(g, this.track(new THREE.BoxGeometry(106, 60, 1.6)), glassMat, wx, 88, WALL_THICKNESS + 7.8, false, false);
      this.addBox(g, 5, 62, 3.5, trimMat, wx, 88, WALL_THICKNESS + 9.2);
      this.addBox(g, 108, 5, 3.5, trimMat, wx, 88, WALL_THICKNESS + 9.2);

      // Cedar window box with evergreen spruce boughs, snow dusting & red berries
      this.addBox(g, 122, 17, 22, this.cedarMat, wx, 40, WALL_THICKNESS + 12, 0.7, 2);
      const boughGeo = this.track(new THREE.IcosahedronGeometry(9.5, 1));
      for (let i = -3; i <= 3; i++) {
        this.addMesh(g, boughGeo, i % 2 === 0 ? this.pineMat : this.pineDarkMat, wx + i * 15, 53 + (i % 2) * 2.5, WALL_THICKNESS + 12);
        if (Math.abs(i) % 2 === 1) {
          this.addMesh(g, this.track(new THREE.SphereGeometry(2.4, 8, 6)), this.hollyBerryMat, wx + i * 15, 58, WALL_THICKNESS + 17);
        }
      }
    }

    // Warm Edison Festoon String Lights twinkling beneath the snow-capped eaves
    const bulbGeo = this.track(new THREE.SphereGeometry(5.2, 12, 10));
    const socketGeo = this.track(new THREE.CylinderGeometry(2.3, 2.8, 4.5, 8));
    const cordGeo = this.track(new THREE.CylinderGeometry(1.1, 1.1, 1, 6));
    const spans = 12;
    const startX = 104;
    const endX = w - 104;
    for (let i = 0; i <= spans; i++) {
      const u = i / spans;
      const bx = startX + (endX - startX) * u;
      const sag = Math.sin(((u * 3) % 1) * Math.PI) * 15;
      const by = wallH - 14 - sag;
      const bz = WALL_THICKNESS + 24;

      const bMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xfff5cf,
          emissive: 0xffba49,
          emissiveIntensity: 1.15,
          roughness: 0.18,
        })
      );
      this.bulbMats.push(bMat);
      this.addMesh(g, socketGeo, this.darkIronMat, bx, by + 5.5, bz, false, false);
      this.addMesh(g, bulbGeo, bMat, bx, by, bz, false, false);

      if (i < spans) {
        const u2 = (i + 1) / spans;
        const bx2 = startX + (endX - startX) * u2;
        const sag2 = Math.sin(((u2 * 3) % 1) * Math.PI) * 15;
        const by2 = wallH - 14 - sag2;
        const seg = this.addMesh(g, cordGeo, this.darkIronMat, (bx + bx2) / 2, (by + by2) / 2 + 7, bz, false, false);
        seg.scale.set(1, Math.hypot(bx2 - bx, by2 - by), 1);
        seg.rotation.z = Math.atan2(by2 - by, bx2 - bx) - Math.PI / 2;
      }
    }

    this.root.add(g);
  }

  /** Weathered horizontal cedar privacy fences topped with sculpted snow pillows & glowing brass post lanterns. */
  private buildWinterSideFences(w: number, h: number): void {
    const openY = h * (this.arena.wallFraction ?? SNOW_BACKYARD_WALL_FRACTION);
    const fenceH = 74;
    const g = new THREE.Group();
    const span = openY - WALL_THICKNESS;
    const midZ = (openY + WALL_THICKNESS) / 2;

    const postLanternMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff4cf,
        emissive: 0xffb347,
        emissiveIntensity: 1.35,
        roughness: 0.2,
      })
    );
    this.lanternMats.push(postLanternMat);

    for (const side of [0, 1]) {
      const x = side === 0 ? WALL_THICKNESS / 2 : w - WALL_THICKNESS / 2;
      // Stone footer & horizontal cedar privacy fence boards
      this.addBox(g, 20, 6, span, this.stoneMat, x, 3, midZ, 0.88, 1);
      for (let by = 13; by <= fenceH - 6; by += 12) {
        this.addBox(g, 11, 10, span - 6, by % 24 === 13 ? this.cedarMat : this.cedarDarkMat, x, by, midZ, 0.72, 1.2);
      }
      // Top cedar cap rail + continuous soft white snow cap along the fence top!
      this.addBox(g, 18, 5, span, this.cedarDarkMat, x, fenceH + 1, midZ, 0.72, 1.2);
      this.addBox(g, 17, 7, span - 14, this.snowMat, x, fenceH + 6.5, midZ, 0.86, 3.2);

      // Sturdy square fence posts + warm brass post-cap lanterns framing the dry side terraces!
      const postZs = [WALL_THICKNESS + span * 0.34, WALL_THICKNESS + span * 0.68, openY];
      for (let i = 0; i < postZs.length; i++) {
        const pz = postZs[i];
        this.addBox(g, 22, fenceH + 16, 22, this.cedarDarkMat, x, (fenceH + 16) / 2, pz, 0.72, 2);
        this.addBox(g, 26, 5, 26, this.cedarMat, x, fenceH + 16, pz, 0.68, 1.8);
        if (i === postZs.length - 1) {
          // Warm glowing garden lantern perched on the terminal fence post!
          this.addBox(g, 14, 15, 14, postLanternMat, x, fenceH + 26, pz, 0.2, 2);
          this.addMesh(g, this.track(new THREE.ConeGeometry(13, 9, 4)), this.darkIronMat, x, fenceH + 37, pz).rotation.y = Math.PI / 4;
          this.addMesh(g, this.track(makeSnowPillowGeometry(10, 4.5, 10, 19)), this.snowMat, x, fenceH + 41, pz);
        } else {
          this.addMesh(g, this.track(makeSnowPillowGeometry(14, 6.5, 14, i * 11 + side)), this.snowMat, x, fenceH + 20, pz);
        }
      }
    }

    this.root.add(g);
  }

  /** Realistic winter exterior cedar fence wings, snow-laden spruce trees, stacked firewood & cozy exterior snowmen. */
  private buildExteriorWinterWings(w: number, h: number): void {
    const g = new THREE.Group();
    const fenceH = 74;
    const wingLen = 380;

    for (const side of [-1, 1]) {
      const startX = side < 0 ? -wingLen : w;
      const endX = side < 0 ? 0 : w + wingLen;
      const midX = (startX + endX) / 2;

      // Exterior cedar wing fence + snow cap
      for (let by = 13; by <= fenceH - 6; by += 12) {
        this.addBox(g, wingLen, 10, 11, by % 24 === 13 ? this.cedarMat : this.cedarDarkMat, midX, by, WALL_THICKNESS / 2, 0.72, 1.2);
      }
      this.addBox(g, wingLen, 5, 18, this.cedarDarkMat, midX, fenceH + 1, WALL_THICKNESS / 2, 0.72, 1.2);
      this.addBox(g, wingLen - 12, 7.5, 17, this.snowMat, midX, fenceH + 6.8, WALL_THICKNESS / 2, 0.86, 3.2);

      // Exterior snow-laden tall spruce pine trees framing 16:9 margins
      const pineX = side < 0 ? -156 : w + 156;
      const pineZ = h * 0.28;
      this.addSpruceTreeAt(g, pineX, pineZ, 1.15, side < 0 ? 0.5 : 2.1);
      this.addSpruceTreeAt(g, side < 0 ? -245 : w + 245, h * 0.62, 0.92, side < 0 ? 1.4 : 3.2);

      // Exterior stacked winter firewood shelter beside the fence
      const logX = side < 0 ? -125 : w + 125;
      const logZ = h * 0.44;
      this.addBox(g, 82, 5, 42, this.cedarDarkMat, logX, 2.5, logZ, 0.76, 1);
      for (const sx of [-38, 38]) {
        this.addBox(g, 6, 46, 36, this.cedarDarkMat, logX + sx, 24, logZ, 0.76, 1);
      }
      const logGeo = this.track(new THREE.CylinderGeometry(5.5, 5.8, 32, 10));
      for (let row = 0; row < 4; row++) {
        const cols = 6 - (row % 2);
        for (let col = 0; col < cols; col++) {
          const lx = logX + (col - (cols - 1) * 0.5) * 11.5;
          const ly = 9.5 + row * 9.2;
          const log = this.addMesh(g, logGeo, (row + col) % 2 === 0 ? this.barkMat : this.birchMat, lx, ly, logZ);
          log.rotation.x = Math.PI / 2;
        }
      }
      this.addBox(g, 90, 6, 48, this.cedarMat, logX, 49, logZ, 0.72, 1.5);
      this.addBox(g, 88, 7.5, 46, this.snowMat, logX, 54.5, logZ, 0.86, 3.2);

      // Cozy exterior classic backyard snowman (purely decorative outside the arena border!)
      const smX = side < 0 ? -158 : w + 158;
      const smZ = h * 0.76;
      const sm = new THREE.Group();
      sm.position.set(smX, 0, smZ);
      sm.rotation.y = side < 0 ? 0.55 : -0.55;
      this.addMesh(sm, this.track(new THREE.SphereGeometry(26, 16, 12)), this.snowMat, 0, 21, 0);
      this.addMesh(sm, this.track(new THREE.SphereGeometry(19, 16, 12)), this.snowMat, 0, 52, 0);
      this.addMesh(sm, this.track(new THREE.SphereGeometry(13.5, 16, 12)), this.snowMat, 0, 77, 0);
      // Warm knitted scarf
      const scarfMat = this.track(new THREE.MeshStandardMaterial({ color: side < 0 ? 0xc83737 : 0x2b6cb0, roughness: 0.88 }));
      const scarf = this.addMesh(sm, this.track(new THREE.TorusGeometry(13.2, 3.6, 8, 20)), scarfMat, 0, 65, 0);
      scarf.rotation.x = Math.PI / 2;
      this.addBox(sm, 7, 22, 3, scarfMat, 9, 54, 12, 0.88, 1.2);
      // Carrot nose + coal eyes + twig arms + top hat
      const carrot = this.addMesh(
        sm,
        this.track(new THREE.ConeGeometry(2.6, 12, 8)),
        this.track(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 })),
        0,
        77,
        16
      );
      carrot.rotation.x = Math.PI / 2;
      for (const ex of [-4.5, 4.5]) {
        this.addMesh(sm, this.track(new THREE.SphereGeometry(1.9, 8, 6)), this.darkIronMat, ex, 81, 12);
      }
      this.addMesh(sm, this.track(new THREE.CylinderGeometry(16, 16, 2.5, 18)), this.darkIronMat, 0, 88, 0);
      this.addMesh(sm, this.track(new THREE.CylinderGeometry(10.5, 11, 16, 16)), this.darkIronMat, 0, 97, 0);
      this.addMesh(sm, this.track(makeSnowPillowGeometry(10, 3.8, 10, 5)), this.snowMat, 0, 105.5, 0);
      g.add(sm);
    }

    this.root.add(g);
  }

  /** Builds a multi-tiered realistic snow-laden blue spruce evergreen tree. */
  private addSpruceTreeAt(
    parent: THREE.Object3D,
    x: number,
    z: number,
    scale = 1,
    phase = 0
  ): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);

    // Snow collar mound around trunk base
    this.addMesh(g, this.track(makeSnowPillowGeometry(36, 13, 36, Math.round(phase * 10 + 3))), this.snowMat, 0, 5, 0);
    // Textured bark trunk
    this.addMesh(g, this.track(new THREE.CylinderGeometry(10, 15, 58, 12)), this.barkMat, 0, 29, 0);

    const crown = new THREE.Group();
    crown.position.set(0, 32, 0);

    const tiers: Array<[number, number, number]> = [
      [0, 56, 46],
      [30, 46, 42],
      [58, 35, 38],
      [82, 23, 32],
    ];
    for (let i = 0; i < tiers.length; i++) {
      const [ty, rad, th] = tiers[i];
      // Fluted dark spruce needle cone
      const cone = this.addMesh(
        crown,
        this.track(new THREE.ConeGeometry(rad, th, 9)),
        i % 2 === 0 ? this.pineMat : this.pineDarkMat,
        0,
        ty + th * 0.5,
        0
      );
      cone.rotation.y = i * 0.48;
      // Heavy realistic snow mantle draped across the upper half of every evergreen tier!
      const snowCap = this.addMesh(
        crown,
        this.track(new THREE.ConeGeometry(rad * 0.88, th * 0.62, 9)),
        this.snowMat,
        0,
        ty + th * 0.66,
        0
      );
      snowCap.rotation.y = i * 0.48;
    }

    g.add(crown);
    this.swayNodes.push({ obj: crown, baseRotX: 0, baseRotZ: 0, amp: 0.018, speed: 1.25, phase });
    parent.add(g);
  }

  /** NW corner hero snow-dusted spruce pine tree. */
  private buildSnowPine(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    this.addSpruceTreeAt(this.root, cx, cz, obs.w / 96, 0.3);
  }

  /** NE corner rustic cedar winter garden shed with snow-covered pitched roof, icicles & leaning snow shovel. */
  private buildWinterShed(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const bodyH = 74;
    // Raised foundation & weathered timber shed walls
    this.addBox(g, obs.w, 8, obs.h, this.stoneMat, 0, 4, 0, 0.88, 1.5);
    this.addBox(g, obs.w - 4, bodyH, obs.h - 4, this.cedarDarkMat, 0, 8 + bodyH / 2, 0, 0.76, 2.5);

    // Double timber barn doors with X-bracing, dark iron hinges & brass handles
    const doorW = (obs.w - 22) / 2;
    const frontZ = obs.h / 2 - 1;
    for (const side of [-1, 1]) {
      const dx = side * (doorW / 2 + 3);
      this.addBox(g, doorW, 58, 4, this.cedarMat, dx, 41, frontZ, 0.72, 1.5);
      this.addMesh(g, this.track(new THREE.SphereGeometry(2.8, 8, 6)), this.brassMat, side * 5.5, 42, frontZ + 4);
      for (const hy of [24, 58]) {
        this.addBox(g, 8, 3, 2, this.darkIronMat, dx + side * (doorW / 2 - 4), hy, frontZ + 2.5);
      }
    }

    // Sloped slate roof + thick snow pillow + tiny icicles
    const roof = this.addBox(g, obs.w + 14, 9, obs.h + 14, 0x3b4856, 0, 86, 2, 0.78, 2);
    roof.rotation.x = 0.14;
    const roofSnow = this.addBox(g, obs.w + 10, 11, obs.h + 10, this.snowMat, 0, 93.5, 2, 0.85, 4.8);
    roofSnow.rotation.x = 0.14;

    // Leaning crimson-blade winter snow shovel against the west side of the shed!
    const shovel = new THREE.Group();
    shovel.position.set(-obs.w / 2 - 5, 0, 8);
    shovel.rotation.z = -0.14;
    const shovelBladeMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc83737, roughness: 0.45, metalness: 0.2 }));
    this.addBox(shovel, 2.5, 16, 20, shovelBladeMat, 0, 10, 0, 0.45, 1);
    this.addMesh(shovel, this.track(new THREE.CylinderGeometry(1.6, 1.6, 52, 8)), this.teakMat, -1.5, 42, 0);
    this.addBox(shovel, 3, 4, 11, this.darkIronMat, -1.5, 68, 0, 0.4, 1);
    g.add(shovel);

    this.root.add(g);
  }

  /** Dry cedar porch bench with winter plaid cushion flush at `surfaceHeight`. */
  private buildPorchBench(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 34;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    for (const sx of [-obs.w / 2 + 12, obs.w / 2 - 12]) {
      for (const sz of [-obs.h / 2 + 9, obs.h / 2 - 9]) {
        this.addBox(g, 9, top - 10, 9, this.cedarDarkMat, sx, (top - 10) / 2, sz, 0.72, 1.5);
      }
      this.addBox(g, 7, 6, obs.h - 16, this.cedarDarkMat, sx, 10, 0, 0.72, 1);
    }
    this.addBox(g, obs.w - 22, 6, 7, this.cedarDarkMat, 0, 10, 0, 0.72, 1);
    this.addBox(g, obs.w, 8, obs.h, this.teakMat, 0, top - 11, 0, 0.65, 2);

    // Cozy plaid outdoor wool seat cushion (flat walkable surface at `top`)
    this.addBox(g, obs.w - 8, 8.5, obs.h - 8, this.plaidMat, 0, top - 4.3, 0, 0.88, 3.6);
    const pipingMat = this.track(new THREE.MeshStandardMaterial({ color: 0xfff3d8, roughness: 0.82 }));
    this.addBox(g, obs.w - 7, 1.8, obs.h - 7, pipingMat, 0, top - 7.8, 0, 0.85, 0.8);

    this.root.add(g);
  }

  /** Tall frosted cedar garden trellis screen with winter snow cap & drifted snowbank base (non-jumpable cover). */
  private buildSnowTrellis(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const h = 86;
    // Sculpted drifted snowbank pillow wrapping the planter base
    this.addMesh(g, this.track(makeSnowPillowGeometry(obs.w * 0.56, 10, obs.h * 0.82, 13)), this.snowMat, 0, 4, 0);

    // Low cedar planter trough base + tall side posts + top rail
    this.addBox(g, obs.w, 22, obs.h, this.cedarDarkMat, 0, 11, 0, 0.76, 2.5);
    this.addBox(g, obs.w - 8, 6, obs.h - 8, this.snowMat, 0, 23, 0, 0.84, 2.5);
    for (const sx of [-obs.w / 2 + 5, obs.w / 2 - 5]) {
      this.addBox(g, 8, h, 9, this.cedarDarkMat, sx, h / 2, 0, 0.74, 1.5);
    }
    this.addBox(g, obs.w + 4, 8, 12, this.cedarMat, 0, h - 2, 0, 0.7, 1.5);
    // Horizontal & vertical cedar privacy slats
    for (let ly = 34; ly <= h - 14; ly += 14) {
      this.addBox(g, obs.w - 14, 4.5, 4, this.cedarMat, 0, ly, 0, 0.72, 0.8);
    }
    for (let lx = -obs.w / 2 + 22; lx <= obs.w / 2 - 22; lx += 20) {
      this.addBox(g, 4, h - 24, 3.5, this.cedarMat, lx, 22 + (h - 24) / 2, 0, 0.72, 0.8);
    }

    // Thick sculpted white snow cap resting on the top rail + evergreen bough & holly accents!
    this.addBox(g, obs.w + 2, 8.5, 14, this.snowMat, 0, h + 5.5, 0, 0.86, 4.0);
    const boughGeo = this.track(new THREE.IcosahedronGeometry(8, 1));
    for (const bx of [-obs.w * 0.28, obs.w * 0.28]) {
      this.addMesh(g, boughGeo, this.pineMat, bx, h - 12, 6);
      this.addMesh(g, this.track(new THREE.SphereGeometry(2.3, 8, 6)), this.hollyBerryMat, bx + 4, h - 10, 12);
    }

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, h + 10);
  }

  /** Sculpted cut-stone winter lantern pillar with glowing warm amber lamp & peaked snow cap. */
  private buildFrostLanternPillar(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const w = obs.w;
    // Soft snow drift wrapping pillar base
    this.addMesh(g, this.track(makeSnowPillowGeometry(w * 0.64, 10, w * 0.64, 27)), this.snowMat, 0, 4, 0);

    // Cut-stone pedestal plinth & shaft
    this.addBox(g, w, 14, w, this.stoneMat, 0, 7, 0, 0.88, 2);
    this.addBox(g, w * 0.72, 52, w * 0.72, this.stoneMat, 0, 40, 0, 0.86, 2.5);
    this.addBox(g, w * 0.92, 8, w * 0.92, this.stoneMat, 0, 69, 0, 0.84, 2);

    // Dark-iron lantern housing with glowing warm-amber frost glass
    const lanternGlow = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffe49c,
        emissive: 0xffa428,
        emissiveIntensity: 1.9,
        roughness: 0.18,
      })
    );
    lanternGlow.userData.fadeOwned = true;
    this.lanternMats.push(lanternGlow);
    this.addBox(g, w * 0.56, 4, w * 0.56, this.darkIronMat, 0, 74, 0, 0.4, 1);
    this.addBox(g, w * 0.48, 26, w * 0.48, lanternGlow, 0, 88, 0, 0.2, 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addBox(g, 3.6, 28, 3.6, this.darkIronMat, sx * w * 0.25, 88, sz * w * 0.25, 0.4);
      }
    }

    // Crisp overhanging dark-iron lantern eaves + pyramid roof topped with a petite snow cap!
    this.addBox(g, w * 0.72, 4.5, w * 0.72, this.darkIronMat, 0, 102, 0, 0.42, 1);
    const cap = this.addMesh(g, this.track(new THREE.ConeGeometry(w * 0.48, 16, 4)), this.darkIronMat, 0, 111, 0);
    cap.rotation.y = Math.PI / 4;
    const snowCap = this.addMesh(g, this.track(new THREE.ConeGeometry(w * 0.34, 8.5, 4)), this.snowMat, 0, 116.5, 0);
    snowCap.rotation.y = Math.PI / 4;

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 121);
  }

  /** Sculpted oak tree stump with clean SWEPT DRY top flush at `surfaceHeight` & fluffy snow collar around roots. */
  private buildSnowStump(obs: RectObstacle, stumpTopMat: THREE.MeshStandardMaterial): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const r = obs.w * 0.47;
    const top = obs.surfaceHeight ?? 32;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Snow drift collar piled softly around the stump roots
    this.addMesh(g, this.track(makeSnowPillowGeometry(r * 1.28, 9.5, r * 1.28, 31)), this.snowMat, 0, 3.5, 0);

    // Organically fluted gnarled bark trunk
    const barkGeo = this.track(makeSculptedStumpGeometry(r * 0.96, r * 1.1, top - 1));
    this.addMesh(g, barkGeo, this.barkMat, 0, (top - 1) / 2, 0);

    // Flat swept DRY wood-ring top flush at `surfaceHeight` (visual match: safe dry perch!)
    const cap = this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(r * 0.94, r * 0.98, 2.2, 26)),
      stumpTopMat,
      0,
      top - 1.1,
      0,
      false,
      true
    );
    cap.rotation.y = cx * 0.02;

    this.root.add(g);
  }

  /** Swept dry cedar winter picnic table with tartan wool runner & soft snow drifted around the legs. */
  private buildSnowPicnicTable(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 42;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Soft snow drifts banked around both A-frame leg pairs
    for (const sx of [-obs.w * 0.34, obs.w * 0.34]) {
      this.addMesh(g, this.track(makeSnowPillowGeometry(26, 8, obs.h * 0.48, sx > 0 ? 5 : 17)), this.snowMat, sx, 3, 0);
      for (const tilt of [-0.34, 0.34]) {
        const leg = this.addBox(g, 11, top - 6, 12, this.cedarDarkMat, sx, (top - 10) / 2, tilt * 42, 0.72, 2);
        leg.rotation.x = tilt;
      }
      this.addBox(g, 10, 8, obs.h * 0.82, this.cedarDarkMat, sx, 13, 0, 0.72, 1.5);
    }
    this.addBox(g, obs.w * 0.74, 8, 9, this.cedarDarkMat, 0, top - 14, 0, 0.74, 1.5);

    // 5 individually beveled SWEPT DRY cedar tabletop planks flush at `surfaceHeight`
    const plankCount = 5;
    const gap = 2.6;
    const plankD = (obs.h - gap * (plankCount - 1)) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const pz = -obs.h / 2 + plankD / 2 + i * (plankD + gap);
      this.addBox(
        g,
        obs.w,
        9.5,
        plankD,
        i % 2 === 0 ? this.teakMat : this.cedarMat,
        0,
        top - 4.8,
        pz,
        0.64,
        2.2
      );
    }

    // Warm winter tartan wool table runner draped cleanly across the center
    const runnerW = obs.w * 0.34;
    this.addBox(g, runnerW, 1.8, obs.h + 2, this.plaidMat, 0, top - 0.1, 0, 0.88, 0.6);
    for (const side of [-1, 1]) {
      this.addBox(g, runnerW, 13, 2, this.plaidMat, 0, top - 6.5, side * (obs.h / 2 + 1.2), 0.88, 0.6);
    }

    this.root.add(g);
  }

  /** Medium-map dry firewood storage bench with stacked split birch/oak logs underneath & swept cedar top. */
  private buildSnowLogBench(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 34;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.addMesh(g, this.track(makeSnowPillowGeometry(obs.w * 0.62, 7.5, obs.h * 0.56, 43)), this.snowMat, 0, 3, 0);
    // Heavy cedar end frames
    for (const sz of [-obs.h / 2 + 8, obs.h / 2 - 8]) {
      this.addBox(g, obs.w - 4, top - 6, 10, this.cedarDarkMat, 0, (top - 6) / 2, sz, 0.74, 2);
    }
    // Stacked firewood logs tucked snugly beneath the dry seat
    const logGeo = this.track(new THREE.CylinderGeometry(5.5, 5.8, obs.w - 14, 9));
    for (let row = 0; row < 2; row++) {
      for (let z = -obs.h / 2 + 24; z <= obs.h / 2 - 24; z += 14) {
        const log = this.addMesh(g, logGeo, row % 2 === 0 ? this.barkMat : this.birchMat, 0, 8.5 + row * 10, z);
        log.rotation.z = Math.PI / 2;
      }
    }
    // Swept dry cedar plank top flush at `surfaceHeight`
    this.addBox(g, obs.w, 8.5, obs.h, this.teakMat, 0, top - 4.25, 0, 0.64, 2.2);

    this.root.add(g);
  }

  /**
   * Low-profile realistic 3D snowfield micro-details (non-blocking visual craft):
   *  - Sculpted hand-shoveled 3D snowdrifts banked along the dry cedar deck inner corners
   *  - Peeking 3D dormant golden-wheat winter grass tufts & tiny frost sprigs near props & edges
   *  - Fallen 3D pinecones & twigs scattered naturally across the snow
   *  - Exterior frosted boulders & winterberry shrubs framing the lower snowscape
   */
  private buildSnowFieldDetails(arena: ArenaMap): void {
    const g = new THREE.Group();
    const { width: w, height: h } = arena;
    const sb = arena.snowBackyard!;
    const side = WALL_THICKNESS;
    const leftInner = side + sb.sideDeckWidth;
    const rightInner = w - side - sb.sideDeckWidth;
    const rand = mulberry32(9041);

    // 1. Sculpted 3D shoveled snowbanks tucked right against the deck inside corners & outer fence feet
    const cornerBanks: Array<[number, number, number, number, number, number]> = [
      // Inside corners where North Porch meets West & East Side Terraces
      [leftInner + 28, sb.deckDepth + 14, 34, 7.5, 18, 0.25],
      [leftInner + 14, sb.deckDepth + 42, 18, 6.5, 34, -0.15],
      [rightInner - 28, sb.deckDepth + 14, 34, 7.5, 18, -0.25],
      [rightInner - 14, sb.deckDepth + 42, 18, 6.5, 34, 0.15],
      // Shoveled snow mounds beside the south corners of both side terraces
      [leftInner + 12, sb.sideDeckBottom - 10, 22, 6.8, 22, 0.4],
      [rightInner - 12, sb.sideDeckBottom - 10, 22, 6.8, 22, -0.4],
      [side + 22, sb.sideDeckBottom + 14, 28, 6.2, 16, 0.1],
      [w - side - 22, sb.sideDeckBottom + 14, 28, 6.2, 16, -0.1],
    ];
    for (let i = 0; i < cornerBanks.length; i++) {
      const [bx, bz, rx, ry, rz, rotY] = cornerBanks[i];
      const bank = this.addMesh(
        g,
        this.track(makeSnowPillowGeometry(rx, ry, rz, 50 + i * 7)),
        this.snowMat,
        bx,
        1.6,
        bz,
        true,
        true
      );
      bank.rotation.y = rotY;
    }

    // 2. Peeking 3D dormant winter grass tufts & tiny frost-dusted sedges around props & snow corners
    const grassGeo = this.track(new THREE.ConeGeometry(1.4, 13.5, 4));
    grassGeo.translate(0, 6.5, 0);
    const grassMatA = this.track(new THREE.MeshStandardMaterial({ color: 0xb69c6b, roughness: 0.88 }));
    const grassMatB = this.track(new THREE.MeshStandardMaterial({ color: 0x8f7952, roughness: 0.9 }));
    const frostTipMat = this.track(new THREE.MeshStandardMaterial({ color: 0xcfdbe6, roughness: 0.85 }));

    const addGrassTuft = (x: number, z: number, scale = 1): void => {
      const tuft = new THREE.Group();
      tuft.position.set(x, 0.2, z);
      const count = 5 + Math.floor(rand() * 3);
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + rand() * 0.5;
        const blade = new THREE.Mesh(
          grassGeo,
          k % 3 === 0 ? grassMatB : k === count - 1 ? frostTipMat : grassMatA
        );
        blade.position.set(Math.cos(a) * 2.4 * scale, 0, Math.sin(a) * 2.4 * scale);
        blade.rotation.set(Math.sin(a) * (0.28 + rand() * 0.28), a, Math.cos(a) * (0.28 + rand() * 0.28));
        blade.scale.setScalar((0.72 + rand() * 0.48) * scale);
        blade.castShadow = false;
        tuft.add(blade);
      }
      g.add(tuft);
    };

    // Place tufts organically near snowfield props & perimeter borders (never blocking sightlines!)
    const tuftLocations: Array<[number, number, number]> = [
      [leftInner + 38, sb.deckDepth + 32, 0.95],
      [rightInner - 38, sb.deckDepth + 32, 0.95],
      [side + 44, sb.sideDeckBottom + 42, 1.05],
      [w - side - 44, sb.sideDeckBottom + 42, 1.05],
      [side + 58, h - side - 52, 1.1],
      [w - side - 58, h - side - 52, 1.1],
      [w * 0.34, h - side - 44, 0.95],
      [w * 0.66, h - side - 44, 0.95],
    ];
    for (const obs of arena.obstacles) {
      if (obs.prop === 'snow-stump' || obs.prop === 'frost-pillar' || obs.prop === 'snow-trellis') {
        const ox = obs.x + obs.w / 2;
        const oz = obs.y + obs.h / 2;
        tuftLocations.push(
          [ox - obs.w * 0.58, oz + obs.h * 0.42, 0.9],
          [ox + obs.w * 0.56, oz - obs.h * 0.36, 0.85]
        );
      }
    }
    for (const [tx, tz, sc] of tuftLocations) {
      if (Math.hypot(tx - sb.grillHeatPos.x, tz - sb.grillHeatPos.y) < sb.heatRadius + 24) continue;
      addGrassTuft(tx, tz, sc);
    }

    // 3. Fallen 3D pinecones & tiny birch/oak twigs resting naturally in the snow
    const coneGeo = this.track(new THREE.DodecahedronGeometry(3.2, 0));
    coneGeo.scale(0.85, 1.35, 0.85);
    const coneMat = this.track(new THREE.MeshStandardMaterial({ color: 0x613c24, roughness: 0.86 }));
    const twigGeo = this.track(new THREE.CylinderGeometry(0.75, 1.1, 14, 5));

    const coneSpots: Array<[number, number]> = [
      [leftInner + 62, sb.deckDepth + 54],
      [leftInner + 96, sb.deckDepth + 38],
      [leftInner + 48, sb.deckDepth + 108],
      [rightInner - 64, sb.deckDepth + 52],
      [side + 86, sb.sideDeckBottom + 78],
      [w - side - 88, sb.sideDeckBottom + 86],
      [side + 132, h - side - 82],
      [w - side - 138, h - side - 74],
    ];
    for (let i = 0; i < coneSpots.length; i++) {
      const [px, pz] = coneSpots[i];
      const cone = this.addMesh(g, coneGeo, coneMat, px, 2.2, pz, true, false);
      cone.rotation.set(1.1 + rand() * 0.5, rand() * Math.PI * 2, rand() * 0.6);
      if (i % 2 === 0) {
        const twig = this.addMesh(g, twigGeo, this.barkMat, px + 11, 1.2, pz + 7, false, false);
        twig.rotation.set(Math.PI / 2, rand() * Math.PI, 0.08);
      }
    }

    // 4. Exterior snow-dusted garden boulders & frosty holly bushes framing the outer lower snow margins
    const bushGeo = this.track(new THREE.IcosahedronGeometry(18, 1));
    const rockGeo = this.track(new THREE.DodecahedronGeometry(16, 1));
    for (const s of [-1, 1]) {
      const bx = s < 0 ? -92 : w + 92;
      const bz = h * 0.9;
      const rock = this.addMesh(g, rockGeo, this.stoneMat, bx, 8, bz);
      rock.scale.set(1.3, 0.65, 1.0);
      rock.rotation.y = s * 0.6;
      this.addMesh(g, this.track(makeSnowPillowGeometry(19, 6.5, 15, s > 0 ? 11 : 23)), this.snowMat, bx, 15.5, bz);

      const bushX = s < 0 ? -218 : w + 218;
      const bushZ = h * 0.88;
      this.addMesh(g, bushGeo, this.pineMat, bushX, 14, bushZ).scale.set(1.2, 0.85, 1.1);
      this.addMesh(g, this.track(makeSnowPillowGeometry(20, 7, 19, 17)), this.snowMat, bushX, 24, bushZ);
      for (let b = 0; b < 5; b++) {
        const a = (b / 5) * Math.PI * 2;
        this.addMesh(
          g,
          this.track(new THREE.SphereGeometry(2.5, 7, 6)),
          this.hollyBerryMat,
          bushX + Math.cos(a) * 16,
          17 + (b % 2) * 3,
          bushZ + Math.sin(a) * 15,
          false,
          false
        );
      }
    }

    this.root.add(g);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    this.sunLight.castShadow = enabled;
    if (enabled) {
      if (this.sunLight.shadow.mapSize.width !== mapSize) {
        this.sunLight.shadow.mapSize.set(mapSize, mapSize);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  public update(time: number, engine?: GameEngine): void {
    for (const n of this.swayNodes) {
      n.obj.rotation.x = n.baseRotX + Math.sin(time * n.speed + n.phase) * n.amp;
      n.obj.rotation.z = n.baseRotZ + Math.cos(time * (n.speed * 0.82) + n.phase) * n.amp * 0.85;
    }
    for (let i = 0; i < this.bulbMats.length; i++) {
      this.bulbMats[i].emissiveIntensity = 1.0 + Math.sin(time * 2.1 + i * 0.75) * 0.22;
    }
    for (let i = 0; i < this.lanternMats.length; i++) {
      this.lanternMats[i].emissiveIntensity = 1.3 + Math.sin(time * 4.2 + i * 1.9) * 0.18;
    }
    // Gentle organic charcoal hearth fire flicker
    this.grillLight.intensity = 1.58 + Math.sin(time * 7.5) * 0.16 + Math.sin(time * 13.1) * 0.08;
    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.occlusionFader.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
