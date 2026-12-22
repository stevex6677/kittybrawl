import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ARENA_WIDTH, LIVING_OPENING, WALL_THICKNESS } from '../arena';
import { hashString, mulberry32 } from '../render/view';
import { ArenaMap, RectObstacle } from '../types';
import {
  AmbientKind3D,
  freezeStaticHierarchy,
  getArenaSurfaceY,
  livingRoomRug,
  IArenaScene3D,
} from './sceneBase3d';
import { panelMoulding, windowWall } from './livingRoomTrim';
import { LivingRoomPhoto, windowSun } from './livingRoomPhoto';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';
import {
  createCaneWebbingTextures,
  createCardboardTextures,
  createFurnitureWoodTextures,
  createHardwoodTextures,
  createLivingRoomRugTextures,
  createRectAoTexture,
  createSoftShadowTexture,
  createSisalTextures,
  createUpholsteryBumpTexture,
} from './textures';

interface PomPomRig {
  pivot: THREE.Group;
  seed: number;
}

interface LampGlowRig {
  mat: THREE.MeshBasicMaterial;
  baseOpacity: number;
  seed: number;
}

// -----------------------------------------------------------------------------
// Procedural Canvas Textures for Windows, Plaster Walls, Fine Art, TV & Props
// -----------------------------------------------------------------------------

function makeWindowGardenTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 384;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Clear golden-afternoon sky gradient
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#3b95de');
  sky.addColorStop(0.52, '#8ecbf5');
  sky.addColorStop(0.82, '#d8f0ff');
  sky.addColorStop(1, '#fff6e4');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  // Warm sun flare in upper-left sky
  const sunGlow = g.createRadialGradient(88, 68, 8, 88, 68, 220);
  sunGlow.addColorStop(0, 'rgba(255, 252, 232, 0.98)');
  sunGlow.addColorStop(0.32, 'rgba(255, 236, 182, 0.52)');
  sunGlow.addColorStop(1, 'rgba(255, 236, 182, 0)');
  g.fillStyle = sunGlow;
  g.fillRect(0, 0, W, H);

  // Soft layered cumulus clouds with warm sunlit tops
  for (const [cx, cy, s] of [
    [148, 102, 1.15],
    [368, 84, 0.96],
    [264, 152, 0.78],
  ]) {
    g.fillStyle = 'rgba(220, 236, 250, 0.7)';
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(cx + (k - 1.5) * 28 * s, cy + 6 * s, 24 * s, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(255, 253, 246, 0.95)';
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(
        cx + (k - 1.5) * 28 * s,
        cy + (k % 2) * -10 * s,
        25 * s,
        0,
        Math.PI * 2
      );
      g.fill();
    }
  }

  // Distant atmospheric blue-green treeline
  g.fillStyle = '#7ca899';
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 24) {
    const y = H * 0.56 + Math.sin(x * 0.014) * 16 + Math.cos(x * 0.032) * 8;
    g.lineTo(x, y);
  }
  g.lineTo(W, H);
  g.closePath();
  g.fill();

  // Warm sunlit stone/brick garden wall & cedar trellis in mid-ground
  const wallY = H - 86;
  const stoneGrad = g.createLinearGradient(0, wallY, 0, H);
  stoneGrad.addColorStop(0, '#d8be9e');
  stoneGrad.addColorStop(1, '#ab8a68');
  g.fillStyle = stoneGrad;
  g.fillRect(0, wallY, W, 86);
  g.fillStyle = '#ede0cc';
  g.fillRect(0, wallY - 4, W, 5);

  // Graceful white-bark birch tree trunks rising outside the window
  const rng = mulberry32(hashString('window-birch-garden-v4'));
  for (const [bx, lean, bw] of [
    [94, 0.06, 13],
    [116, -0.09, 9],
    [402, -0.05, 14],
  ]) {
    g.save();
    g.translate(bx, H);
    g.rotate(lean);
    const bark = g.createLinearGradient(-bw, 0, bw, 0);
    bark.addColorStop(0, '#fffdf8');
    bark.addColorStop(0.65, '#e8e2d6');
    bark.addColorStop(1, '#b5ada0');
    g.fillStyle = bark;
    g.fillRect(-bw / 2, -H * 0.88, bw, H * 0.88);
    g.fillStyle = 'rgba(65, 58, 52, 0.55)';
    for (let ny = -24; ny > -H * 0.84; ny -= 22) {
      g.fillRect(-bw / 2 + (rng() * bw * 0.4), ny, bw * 0.45, 2.4);
    }
    g.restore();
  }

  // Sun-dappled birch canopy boughs (upper corners) & lush garden shrubs + pastel hydrangea blooms below
  for (const [cx, cy, rx, ry, cLight, cDark] of [
    [76, 52, 95, 52, '#a8e374', '#3c8743'],
    [164, 28, 78, 38, '#bce884', '#4a964c'],
    [426, 48, 98, 48, '#9ed96c', '#367d3f'],
    [54, H - 36, 76, 48, '#7ec962', '#2b6b35'],
    [176, H - 28, 82, 42, '#92d66c', '#33753b'],
    [310, H - 32, 88, 44, '#7dc45e', '#2a6633'],
    [442, H - 34, 84, 48, '#8fd46a', '#317039'],
  ] as [number, number, number, number, string, string][]) {
    for (let p = 0; p < 14; p++) {
      const a = (p / 14) * Math.PI * 2 + rng() * 0.5;
      const d = rng() * 0.68;
      const lx = cx + Math.cos(a) * rx * d;
      const ly = cy + Math.sin(a) * ry * d;
      const lr = (16 + rng() * 18);
      const lg = g.createRadialGradient(lx - 4, ly - 5, 2, lx, ly, lr);
      lg.addColorStop(0, cLight);
      lg.addColorStop(1, cDark);
      g.fillStyle = lg;
      g.beginPath();
      g.arc(lx, ly, lr, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Soft cream & blush garden hydrangea flower clusters along the hedge
  for (const [fx, fy, col] of [
    [136, H - 44, '#fff6eb'],
    [224, H - 38, '#ffd9e2'],
    [356, H - 42, '#fff6eb'],
    [468, H - 48, '#ffd9e2'],
  ] as [number, number, string][]) {
    g.fillStyle = col;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      g.beginPath();
      g.arc(fx + Math.cos(a) * 7, fy + Math.sin(a) * 5, 6.5, 0, Math.PI * 2);
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlasterWallTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#e5d1b5');
  grad.addColorStop(0.22, '#efe0c9');
  grad.addColorStop(1, '#f7ecdc');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Subtle designer woven grasscloth / linen wallpaper texture
  const rng = mulberry32(hashString('linen-plaster-wall-v3'));
  for (let y = 0; y < S; y += 3) {
    g.fillStyle =
      y % 6 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(150,118,84,0.045)';
    g.fillRect(0, y, S, 1.4);
  }
  for (let i = 0; i < 1800; i++) {
    g.fillStyle =
      rng() < 0.5 ? 'rgba(255,252,246,0.12)' : 'rgba(138,105,72,0.06)';
    g.fillRect(rng() * S, rng() * S, 2 + rng() * 4, 1.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

function makeFineArtTexture(
  kind: 'botanical' | 'landscape' | 'cat-silhouette' | 'abstract'
): THREE.CanvasTexture {
  const W = 256;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Crisp museum archival cream matboard + inner bevel shadow
  g.fillStyle = '#faf6ee';
  g.fillRect(0, 0, W, H);
  const mx = 28;
  const my = 32;
  const mw = W - mx * 2;
  const mh = H - my * 2;

  g.strokeStyle = 'rgba(60, 45, 30, 0.18)';
  g.lineWidth = 2;
  g.strokeRect(mx - 1, my - 1, mw + 2, mh + 2);

  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();

  if (kind === 'botanical') {
    g.fillStyle = '#efe5d4';
    g.fillRect(mx, my, mw, mh);
    // Terracotta sun circle + lush monstera/olive botanical stem
    g.fillStyle = '#dda36a';
    g.beginPath();
    g.arc(W / 2 + 16, H / 2 - 26, 48, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = '#2d5444';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(W / 2 - 18, my + mh - 14);
    g.quadraticCurveTo(W / 2 - 4, H / 2, W / 2 + 14, my + 42);
    g.stroke();

    g.fillStyle = '#336350';
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const lx = W / 2 - 12 + t * 24 + (i % 2 === 0 ? -24 : 24);
      const ly = my + mh - 36 - t * 155;
      const rot = i % 2 === 0 ? -0.55 : 0.55;
      g.beginPath();
      g.ellipse(lx, ly, 24, 11, rot, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'landscape') {
    const sky = g.createLinearGradient(0, my, 0, my + mh);
    sky.addColorStop(0, '#f0d8b8');
    sky.addColorStop(0.55, '#f7ead6');
    sky.addColorStop(1, '#d8b48e');
    g.fillStyle = sky;
    g.fillRect(mx, my, mw, mh);

    g.fillStyle = '#d97a54';
    g.beginPath();
    g.arc(W / 2 - 22, my + 74, 28, 0, Math.PI * 2);
    g.fill();

    const layers: [number, string][] = [
      [0.56, '#8ea89d'],
      [0.68, '#4e756e'],
      [0.82, '#2d4a47'],
    ];
    layers.forEach(([yFrac, col], idx) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(mx, my + mh);
      g.lineTo(mx, my + mh * yFrac);
      g.quadraticCurveTo(
        mx + mw * (0.35 + idx * 0.15),
        my + mh * (yFrac - 0.11),
        mx + mw,
        my + mh * (yFrac + 0.04)
      );
      g.lineTo(mx + mw, my + mh);
      g.closePath();
      g.fill();
    });
  } else if (kind === 'cat-silhouette') {
    g.fillStyle = '#e8dcc8';
    g.fillRect(mx, my, mw, mh);
    // Minimalist Matisse/mid-century sitting cat print
    g.fillStyle = '#c86448';
    g.beginPath();
    g.arc(W / 2, my + 86, 54, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = '#2b2826';
    // Sitting cat body
    g.beginPath();
    g.ellipse(W / 2 - 4, my + 178, 34, 52, 0.05, 0, Math.PI * 2);
    g.fill();
    // Cat head
    g.beginPath();
    g.arc(W / 2 + 4, my + 114, 24, 0, Math.PI * 2);
    g.fill();
    // Pointed ears
    g.beginPath();
    g.moveTo(W / 2 - 16, my + 102);
    g.lineTo(W / 2 - 12, my + 76);
    g.lineTo(W / 2 + 2, my + 94);
    g.moveTo(W / 2 + 8, my + 94);
    g.lineTo(W / 2 + 22, my + 76);
    g.lineTo(W / 2 + 25, my + 104);
    g.fill();
    // Curled tail
    g.strokeStyle = '#2b2826';
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(W / 2 - 26, my + 216);
    g.quadraticCurveTo(W / 2 - 62, my + 205, W / 2 - 48, my + 164);
    g.stroke();
  } else {
    g.fillStyle = '#f2e8d8';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#2f6b64';
    g.fillRect(mx + 22, my + 28, 78, 110);
    g.fillStyle = '#d49b45';
    g.beginPath();
    g.arc(mx + 124, my + 162, 52, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#bf5b43';
    g.beginPath();
    g.arc(mx + 66, my + 184, 38, 0, Math.PI);
    g.fill();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTvScreenTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 288;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Cozy "Cat TV" 4K Nature Aquarium / Koi & Water-Lily Pond Channel
  const pond = g.createRadialGradient(W * 0.45, H * 0.42, 20, W * 0.5, H * 0.5, W * 0.65);
  pond.addColorStop(0, '#1e7888');
  pond.addColorStop(0.55, '#135566');
  pond.addColorStop(1, '#0b3240');
  g.fillStyle = pond;
  g.fillRect(0, 0, W, H);

  // Caustic water ripples
  g.strokeStyle = 'rgba(155, 238, 250, 0.18)';
  g.lineWidth = 2;
  for (const [rx, ry, rr] of [
    [170, 125, 48],
    [170, 125, 76],
    [350, 185, 54],
  ]) {
    g.beginPath();
    g.arc(rx, ry, rr, 0, Math.PI * 2);
    g.stroke();
  }

  // Graceful swimming orange-and-white Koi fish (prime cat entertainment!)
  const drawKoi = (x: number, y: number, ang: number, s: number, col: string) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.scale(s, s);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath();
    g.ellipse(3, 6, 30, 11, 0, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = '#fff9f0';
    g.beginPath();
    g.ellipse(0, 0, 30, 11, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-26, 0);
    g.lineTo(-46, -14);
    g.quadraticCurveTo(-36, 0, -46, 14);
    g.closePath();
    g.fill();

    g.fillStyle = col;
    g.beginPath();
    g.ellipse(6, -1, 14, 8, 0.2, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(-12, 2, 6, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };

  drawKoi(195, 132, 0.28, 1.15, '#f26430');
  drawKoi(332, 180, -2.55, 0.95, '#ff8c3b');
  drawKoi(265, 86, -0.45, 0.75, '#e84a35');

  // Floating green lily pads & pink lotus bloom
  for (const [lx, ly, lr, notch] of [
    [92, 74, 34, 0.4],
    [418, 96, 40, 2.3],
    [118, 224, 38, -0.8],
    [438, 230, 28, 1.2],
  ]) {
    g.fillStyle = '#3d9956';
    g.beginPath();
    g.moveTo(lx, ly);
    g.arc(lx, ly, lr, notch + 0.22, notch + Math.PI * 2 - 0.22);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(190, 245, 175, 0.35)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  // Pink water lily flower
  g.fillStyle = '#ff9ec4';
  for (let a = 0; a < 8; a++) {
    g.beginPath();
    g.ellipse(
      412 + Math.cos((a * Math.PI) / 4) * 10,
      88 + Math.sin((a * Math.PI) / 4) * 10,
      10,
      4.5,
      (a * Math.PI) / 4,
      0,
      Math.PI * 2
    );
    g.fill();
  }
  g.fillStyle = '#ffe169';
  g.beginPath();
  g.arc(412, 88, 5, 0, Math.PI * 2);
  g.fill();

  // Subtle diagonal glass screen reflection sheen
  const sheen = g.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeClockFaceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.fillStyle = '#fcf8f0';
  g.beginPath();
  g.arc(64, 64, 61, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#3a2e25';
  g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const r0 = i % 3 === 0 ? 45 : 49;
    g.lineWidth = i % 3 === 0 ? 3.2 : 1.8;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a) * 55, 64 + Math.sin(a) * 55);
    g.stroke();
  }
  // Hands at ~4:10 (golden hour!)
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.cos(0.72) * 30, 64 + Math.sin(0.72) * 30);
  g.stroke();

  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.cos(-0.52) * 43, 64 + Math.sin(-0.52) * 43);
  g.stroke();

  g.fillStyle = '#c98838';
  g.beginPath();
  g.arc(64, 64, 4.2, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    const vFade =
      Math.sin(Math.min(1, v * 3.5) * Math.PI * 0.5) * Math.pow(1 - v, 1.35);
    for (let x = 0; x < 128; x++) {
      const u = (x / 127) * 2 - 1;
      const hFade = Math.pow(Math.max(0, 1 - u * u), 1.85);
      const a = Math.round(255 * vFade * hFade);
      const idx = (y * 128 + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 236;
      img.data[idx + 2] = 184;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWindowFloorGoboTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.clearRect(0, 0, W, H);
  // 2x3 casement window pane sun rectangles with soft gaussian-like penumbra
  const cols = 2;
  const rows = 3;
  const padX = 28;
  const padY = 24;
  const gap = 14;
  const pw = (W - padX * 2 - gap * (cols - 1)) / cols;
  const ph = (H - padY * 2 - gap * (rows - 1)) / rows;

  for (let r = 0; r < rows; r++) {
    const rowFade = 1 - r * 0.24;
    for (let col = 0; col < cols; col++) {
      const px = padX + col * (pw + gap);
      const py = padY + r * (ph + gap);
      const grad = g.createRadialGradient(
        px + pw / 2,
        py + ph / 2,
        4,
        px + pw / 2,
        py + ph / 2,
        Math.max(pw, ph) * 0.72
      );
      grad.addColorStop(0, `rgba(255, 240, 198, ${(0.42 * rowFade).toFixed(3)})`);
      grad.addColorStop(0.75, `rgba(255, 232, 178, ${(0.24 * rowFade).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 228, 170, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(px, py, pw, ph, 10);
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWarmHaloTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 232, 178, 0.95)');
  grad.addColorStop(0.38, 'rgba(255, 195, 112, 0.44)');
  grad.addColorStop(0.75, 'rgba(255, 168, 82, 0.12)');
  grad.addColorStop(1, 'rgba(255, 155, 65, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// -----------------------------------------------------------------------------
// Cozy Living Room (`living-room`) Realistic-Scale 3D Scene Builder
// Scale Anchor: 1 world unit ≈ 1 cm (Cat body length ~48, shoulder ~30, sitting ears ~59)
// -----------------------------------------------------------------------------

export class LivingRoomScene3D implements IArenaScene3D {
  public readonly backgroundHex = '#4a311f';
  private readonly photo = new URLSearchParams(location.search).get('livingRoom') === 'classic'
    ? undefined : new LivingRoomPhoto();
  private readonly windowLights: THREE.SpotLight[] = [];
  readonly glassTop = new THREE.Box3();
  private legShadow?: THREE.MeshBasicMaterial;

  get loadState() { return this.photo?.loadState ?? 'ready'; }
  get environment() { return this.photo?.environment; }
  get envIntensity() { return this.environment ? 0.36 : 0.46; }
  public readonly ambientKind: AmbientKind3D = 'dust';
  public readonly ambientColorHex = this.photo ? '#806f57' : '#fff2cf';
  public readonly root = new THREE.Group();
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly pomPoms: PomPomRig[] = [];
  private readonly sunbeams: THREE.Mesh[] = [];
  private readonly lampGlows: LampGlowRig[] = [];
  private turntableDisc: THREE.Object3D | null = null;
  private readonly haloTex: THREE.CanvasTexture;
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly occlusionFader = new OcclusionFader();

  // Shared wood & brass materials across room furniture
  private readonly walnutMat: THREE.MeshStandardMaterial;
  private readonly darkWalnutMat: THREE.MeshStandardMaterial;
  private readonly whiteOakMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;

  constructor(public readonly arena: ArenaMap) {
    this.haloTex = this.track(makeWarmHaloTexture());

    const walnutTex = createFurnitureWoodTextures(
      '#784a2a',
      '#3d1f0d',
      'living-walnut-v3'
    );
    this.track(walnutTex.map);
    this.track(walnutTex.bumpMap);

    const oakTex = createFurnitureWoodTextures(
      '#b88754',
      '#704822',
      'living-white-oak-v3'
    );
    this.track(oakTex.map);
    this.track(oakTex.bumpMap);

    this.walnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.45,
        roughness: 0.4,
        metalness: 0.04,
        envMapIntensity: 0.7,
      })
    );
    this.darkWalnutMat = this.track(
      new THREE.MeshStandardMaterial({
        map: walnutTex.map,
        color: '#b89882',
        bumpMap: walnutTex.bumpMap,
        bumpScale: 0.4,
        roughness: 0.44,
        metalness: 0.04,
      })
    );
    this.whiteOakMat = this.track(
      new THREE.MeshStandardMaterial({
        map: oakTex.map,
        bumpMap: oakTex.bumpMap,
        bumpScale: 0.45,
        roughness: 0.38,
        metalness: 0.03,
        envMapIntensity: 0.72,
      })
    );
    this.brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e2b563',
        roughness: 0.22,
        metalness: 0.85,
        envMapIntensity: 1.0,
      })
    );

    if (this.photo) {
      for (const wood of [this.walnutMat, this.darkWalnutMat]) {
        wood.bumpMap = null;
        Object.assign(wood, this.photo.walnut);
        wood.color.multiply(new THREE.Color('#ffb67b'));
        wood.roughness = 0.9;
        wood.metalness = 0;
      }
    }

    // 1. Golden-hour natural interior lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xdff0ff, 0x8f582c, 0.45);
    this.hemiLight.position.set(600, 560, 450);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe6c2, 1.92);
    this.keyLight.position.set(130, 580, -200);
    this.keyLight.target.position.set(625, 0, 465);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);
    this.keyLight.shadow.camera.near = 120;
    this.keyLight.shadow.camera.far = 1850;
    this.keyLight.shadow.camera.left = -780;
    this.keyLight.shadow.camera.right = 780;
    this.keyLight.shadow.camera.top = 710;
    this.keyLight.shadow.camera.bottom = -710;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.65;
    this.keyLight.shadow.radius = 2.4;
    this.root.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0xcce8ff, 0.82);
    this.rimLight.position.set(1080, 320, -330);
    this.rimLight.target.position.set(600, 24, 450);
    this.root.add(this.rimLight, this.rimLight.target);

    this.fillLight = new THREE.DirectionalLight(0xffcfa6, 0.3);
    this.fillLight.position.set(490, 260, 1200);
    this.fillLight.target.position.set(600, 18, 450);
    this.root.add(this.fillLight, this.fillLight.target);

    if (this.photo) {
      // Low western sun with warm oak bounce and a little cool skylight in shade.
      this.hemiLight.color.set(0xffebd5);
      this.hemiLight.groundColor.set(0xce8747);
      this.hemiLight.intensity = 0.62;
      this.keyLight.position.set(126, 432, -471);
      this.keyLight.color.set(0xffce91);
      this.keyLight.intensity = 2.4;
      this.keyLight.shadow.radius = 3.6;
      this.rimLight.intensity = 0.52;
      this.fillLight.color.set(0xffbb89);
      this.fillLight.intensity = 0.46;
    }
    const scale = arena.width / ARENA_WIDTH;
    for (const light of [this.keyLight, this.rimLight, this.fillLight]) {
      light.position.multiplyScalar(scale);
      light.target.position.multiplyScalar(scale);
    }
    const shadow = this.keyLight.shadow.camera;
    shadow.zoom = 1 / scale;
    shadow.far *= scale;
    shadow.updateProjectionMatrix();

    // 2. Build Hardwood Floor, Woven Kilim Area Rug, Cutaway Room Architecture & Furniture
    this.buildFloorAndRug(arena);
    this.buildRoomArchitecture(arena);
    this.buildObstacles(arena);

    const dynamicNodes: THREE.Object3D[] = this.pomPoms.map((p) => p.pivot);
    if (this.turntableDisc) dynamicNodes.push(this.turntableDisc);
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    if (this.keyLight.castShadow !== enabled) {
      this.keyLight.castShadow = enabled;
    }
    for (const light of this.windowLights) light.castShadow = enabled && mapSize >= 2048;
    const targetSize = mapSize === 1024 ? 1536 : mapSize;
    if (
      enabled &&
      (this.keyLight.shadow.mapSize.x !== targetSize ||
        this.keyLight.shadow.mapSize.y !== targetSize)
    ) {
      this.keyLight.shadow.mapSize.set(targetSize, targetSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  public update(time: number, engine?: GameEngine): void {
    for (const p of this.pomPoms) {
      p.pivot.rotation.z = Math.sin(time * 2.05 + p.seed) * 0.28;
      p.pivot.rotation.x = Math.cos(time * 1.55 + p.seed * 1.7) * 0.18;
    }
    for (let i = 0; i < this.sunbeams.length; i++) {
      const mat = this.sunbeams[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.105 + Math.sin(time * 0.72 + i * 1.9) * 0.022;
    }
    for (const g of this.lampGlows) {
      g.mat.opacity =
        g.baseOpacity + Math.sin(time * 2.8 + g.seed) * (g.baseOpacity * 0.08);
    }
    if (this.turntableDisc) {
      this.turntableDisc.rotation.y = -time * 1.8;
    }
    this.occlusionFader.update(engine);
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  // ---------------------------------------------------------------------------
  // 1. European White-Oak Floor, Floor Register Vent, Woven Area Rug & Sun Patches
  // ---------------------------------------------------------------------------

  private buildFloorAndRug(arena: ArenaMap): void {
    const scale = arena.width / ARENA_WIDTH;
    const hw = this.photo
      ? this.photo.surface('oak', arena.width / 400, arena.height / 400, 0.85)
      : createHardwoodTextures();
    if ('bumpMap' in hw) {
      for (const tex of [hw.map, hw.bumpMap, hw.roughnessMap]) {
        this.track(tex);
        if (scale !== 1) {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(scale, scale);
        }
      }
    }

    // Outer house sub-floor margin framing the cutaway living room
    const marginGeo = this.track(new THREE.PlaneGeometry(arena.width + 1840, arena.height + 680));
    // Share the floor texture, including its asynchronous GPU upload. Expand
    // UVs instead of cloning a texture whose placeholder is still being replaced.
    const uv = marginGeo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i,
        (uv.getX(i) * (arena.width + 1840) - (this.photo ? 920 : 0)) / arena.width,
        (uv.getY(i) * (arena.height + 680) - (this.photo ? 400 : 0)) / arena.height
      );
    }
    const marginMesh = new THREE.Mesh(
      marginGeo,
      this.track(
        new THREE.MeshStandardMaterial({
          map: hw.map,
          color: this.photo ? '#ffffff' : '#e3c095',
          roughness: 0.76,
          metalness: 0.02,
          envMapIntensity: 0.3,
        })
      )
    );
    marginMesh.rotation.x = -Math.PI / 2;
    marginMesh.position.set(arena.width / 2, -0.7, arena.height / 2 + 60);
    marginMesh.receiveShadow = true;
    this.root.add(marginMesh);

    // Main satin-varnished narrow-plank white-oak floor
    const floorMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(arena.width, arena.height)),
      this.track(
        new THREE.MeshStandardMaterial({
          ...hw,
          bumpScale: 1.15,
          roughness: this.photo ? 1 : 0.9,
          metalness: this.photo ? 0 : 0.03,
          envMapIntensity: 0.76,
        })
      )
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(arena.width / 2, 0, arena.height / 2);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    // Realistic brushed-brass HVAC floor register vent set flush into the oak floor near windows
    const ventZ = arena.size === 'large' ? 148 : 62;
    this.buildFloorRegisterVent(284 * scale, ventZ);
    this.buildFloorRegisterVent(916 * scale, ventZ);

    const { width: rugW, depth: rugD, x: rugCx, z: rugCz } = livingRoomRug(arena);

    const aoTex = this.track(createRectAoTexture());
    const rugShadow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(rugW + 24, rugD + 24)),
      this.track(
        new THREE.MeshBasicMaterial({
          map: aoTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      )
    );
    rugShadow.rotation.x = -Math.PI / 2;
    rugShadow.position.set(rugCx + 2, 0.08, rugCz + 3);
    this.root.add(rugShadow);

    // Raised terracotta woven edge binding slab
    const rugBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(rugW, 1.42, rugD, 2, 0.7)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: this.photo ? '#795644' : '#b8563f',
          roughness: 0.9,
          sheen: 0.65,
          sheenRoughness: 0.6,
          sheenColor: new THREE.Color('#ffcab8'),
        })
      )
    );
    // Leave enough depth separation for oblique views of the woven top.
    rugBase.position.set(rugCx, 0.31, rugCz);
    rugBase.receiveShadow = true;
    this.root.add(rugBase);

    const rugTex = this.photo
      ? this.photo.surface('wool', rugW / 40, rugD / 52, 0.65)
      : createLivingRoomRugTextures();
    if ('bumpMap' in rugTex) {
      this.track(rugTex.map);
      this.track(rugTex.bumpMap);
    }

    const rugTop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(rugW - 3.2, rugD - 3.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          ...rugTex,
          bumpScale: 1.9,
          roughness: 0.92,
          metalness: 0,
          envMapIntensity: 0.38,
          sheen: 0.42,
          sheenRoughness: 0.68,
          sheenColor: new THREE.Color('#fff0db'),
        })
      )
    );
    rugTop.rotation.x = -Math.PI / 2;
    rugTop.position.set(rugCx, 1.45, rugCz);
    rugTop.receiveShadow = true;
    this.root.add(rugTop);

    // Knotted cream cotton fringe tassels along left & right short ends of the rug
    const perSide = Math.round(68 * scale);
    const fringeGeo = this.track(new THREE.CapsuleGeometry(0.95, 7.2, 3, 6));
    fringeGeo.rotateZ(Math.PI / 2);
    const fringeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f7ecda',
        roughness: 0.9,
      })
    );
    const fringes = new THREE.InstancedMesh(fringeGeo, fringeMat, perSide * 2);
    const dummy = new THREE.Object3D();
    const rng = mulberry32(hashString('rug-tassel-jitter'));
    let idx = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        const zOff = -rugD / 2 + 6 + (i / (perSide - 1)) * (rugD - 12);
        dummy.position.set(
          rugCx + side * (rugW / 2 + 3.8),
          0.55,
          rugCz + zOff + (rng() - 0.5) * 0.8
        );
        dummy.rotation.set(0, (rng() - 0.5) * 0.14, 0);
        dummy.updateMatrix();
        fringes.setMatrixAt(idx++, dummy.matrix);
      }
    }
    fringes.receiveShadow = true;
    this.root.add(fringes);

    if (this.photo) return;

    // Slanted golden window-pane sunlight patches projected onto the floorboards
    const goboTex = this.track(makeWindowFloorGoboTexture());
    const goboMat = this.track(
      new THREE.MeshBasicMaterial({
        map: goboTex,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (const wx of [276, 924]) {
      const patch = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(176, 210)),
        goboMat
      );
      patch.rotation.x = -Math.PI / 2;
      patch.rotation.z = -0.18;
      patch.position.set(wx * scale + 42, 0.14, 150);
      this.root.add(patch);
    }
  }

  private buildFloorRegisterVent(x: number, z: number): void {
    const ventGroup = new THREE.Group();
    ventGroup.position.set(x, 0.25, z);
    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(28, 0.6, 12, 1, 0.3)),
      this.brassMat
    );
    const recess = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(24.5, 8.8)),
      this.track(new THREE.MeshBasicMaterial({ color: '#1b140e' }))
    );
    recess.rotation.x = -Math.PI / 2;
    recess.position.y = 0.32;
    ventGroup.add(frame, recess);

    const louverGeo = this.track(new THREE.BoxGeometry(1.1, 0.5, 8.4));
    for (let lx = -10.5; lx <= 10.5; lx += 3.0) {
      const slat = new THREE.Mesh(louverGeo, this.brassMat);
      slat.position.set(lx, 0.35, 0);
      ventGroup.add(slat);
    }
    this.root.add(ventGroup);
  }

  // ---------------------------------------------------------------------------
  // 2. Full-Scale 8-Foot (Y = 244) Cutaway Living Room Architecture
  // ---------------------------------------------------------------------------

  private buildRoomArchitecture(arena: ArenaMap): void {
    const W = arena.width;
    const scale = W / ARENA_WIDTH;
    const D = arena.height;
    const wallT = WALL_THICKNESS;
    const ceilingY = 264; // Tall realistic living-room ceiling proportional to plush cats
    const chairRailY = 98; // Realistic wainscot chair rail
    const baseH = 16; // Realistic architectural baseboard

    const plaster = this.photo
      ? this.photo.surface('plaster', W / 100, (ceilingY - chairRailY) / 100, 0.35)
      : { map: this.track(makePlasterWallTexture()) };
    const upperWallMat = this.track(
      new THREE.MeshStandardMaterial({
        ...plaster,
        roughness: 0.84,
        envMapIntensity: 0.4,
      })
    );
    const wainscotMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#efe5d6',
        roughness: 0.58,
        envMapIntensity: 0.45,
      })
    );
    const trimWhiteMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#faf6ee',
        roughness: 0.38,
        envMapIntensity: 0.5,
      })
    );
    // Crisp dark architectural cutaway section cap (classic diorama wall cross-section)
    const cutawayCapMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#463223',
        roughness: 0.65,
      })
    );

    const windows = { centers: [272 * scale, 928 * scale], y: 148, width: 148, height: 138 };
    const { centers: winCentersX, width: winW, height: winH, y: winCenterY } = windows;
    const tinted = <T extends THREE.Material>(mat: T) => {
      if (!this.photo) return mat;
      const copy = this.track(mat.clone());
      copy.vertexColors = true;
      return copy;
    };
    // Lower wainscot wall (casts grounded contact shadow)
    const northLower = new THREE.Mesh(
      this.track(this.photo ? windowWall(W, 0, chairRailY, wallT, windows)
        : new THREE.BoxGeometry(W, chairRailY, wallT)),
      tinted(wainscotMat)
    );
    northLower.position.set(W / 2, chairRailY / 2, wallT / 2);
    northLower.castShadow = true;
    northLower.receiveShadow = true;
    this.root.add(northLower);

    // Upper wallpapered plaster wall (castShadow=false so roofless cutaway top never stripes sofas)
    const upperH = ceilingY - chairRailY;
    const northUpper = new THREE.Mesh(
      this.track(this.photo ? windowWall(W, chairRailY, ceilingY, wallT, windows)
        : new THREE.BoxGeometry(W, upperH, wallT)),
      tinted(upperWallMat)
    );
    northUpper.position.set(W / 2, chairRailY + upperH / 2, wallT / 2);
    northUpper.receiveShadow = true;
    this.root.add(northUpper);

    // Outer house backdrop wings beyond X = 0 and X = 1200 so wide viewports look grounded
    for (const wingX of [-190, W + 190]) {
      const wing = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(380, ceilingY, 16)),
        upperWallMat
      );
      wing.position.set(wingX, ceilingY / 2, 8);
      this.root.add(wing);
    }

    // North baseboard, Shaker wainscot frames, chair rail & crown molding
    const northBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W - wallT * 2 + 2, baseH, 3.2, 2, 0.8)),
      trimWhiteMat
    );
    northBase.position.set(W / 2, baseH / 2, wallT + 0.8);
    northBase.receiveShadow = true;
    this.root.add(northBase);

    // Stop the rail at the casings so it never runs through the bottom panes.
    const ends = this.photo
      ? [wallT - 2, ...winCentersX.flatMap(cx => [cx - winW / 2 - 3, cx + winW / 2 + 3]), W - wallT + 2]
      : [wallT - 2, W - wallT + 2];
    for (let i = 0; i < ends.length; i += 2) {
      const rail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(ends[i + 1] - ends[i], 4.8, 4.4, 2, 1.3)), trimWhiteMat
      );
      rail.position.set((ends[i + 1] + ends[i]) / 2, chairRailY + .5, wallT + 1.2);
      this.root.add(rail);
    }

    // Stepped crown molding + cutaway top cap along North Wall
    const northCrown1 = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W + 760, 6.5, 5.2, 2, 1.4)),
      trimWhiteMat
    );
    northCrown1.position.set(W / 2, ceilingY - 3.5, wallT + 1.6);
    const northCap = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(W + 760, 2.4, wallT + 4)),
      cutawayCapMat
    );
    northCap.position.set(W / 2, ceilingY + 1.2, wallT / 2 + 1);
    this.root.add(northCrown1, northCap);

    // Shaker wainscot raised panel frames across North Wall
    const nPanelGeo = this.track(this.photo ? panelMoulding() : new RoundedBoxGeometry(58, 52, 2.2, 2, 0.7));
    const nPanelCount = Math.round(16 * scale);
    const nPanels = new THREE.InstancedMesh(nPanelGeo, tinted(trimWhiteMat), nPanelCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < nPanelCount; i++) {
      const px = 68 + (i / (nPanelCount - 1)) * (W - 136);
      const underSill = this.photo && winCentersX.some(cx => Math.abs(px - cx) < winW / 2 + 28);
      dummy.scale.y = underSill ? .8 : 1;
      dummy.position.set(px, underSill ? 44 : baseH + 35.5, wallT + 0.6);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      nPanels.setMatrixAt(i, dummy.matrix);
    }
    nPanels.receiveShadow = true;
    this.root.add(nPanels);

    this.buildPassages(W, D, upperWallMat, trimWhiteMat);
    this.buildCutawaySideWall(0, wallT, ceilingY, chairRailY, baseH, upperWallMat, wainscotMat, trimWhiteMat, cutawayCapMat, true);
    this.buildCutawaySideWall(W - wallT, wallT, ceilingY, chairRailY, baseH, upperWallMat, wainscotMat, trimWhiteMat, cutawayCapMat, false);

    // --- C. Low Front South Cutaway Sill (z = 872..900, H = 13) ---
    const southH = 13;
    const southBody = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W, southH, wallT, 2, 1.4)),
      wainscotMat
    );
    southBody.position.set(W / 2, southH / 2, D - wallT / 2);
    southBody.receiveShadow = true;
    const southCap = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W + 1, 2.2, wallT - 2, 1, 0.6)),
      cutawayCapMat
    );
    southCap.position.set(W / 2, southH + 0.6, D - wallT / 2);
    const southInnerBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(W - wallT * 2 + 2, southH - 1, 2.6, 1, 0.6)),
      trimWhiteMat
    );
    southInnerBase.position.set(W / 2, (southH - 1) / 2, D - wallT - 0.5);
    this.root.add(southBody, southCap, southInnerBase);

    // --- D. Two Grand Recessed Double-Casement Windows + Floor-to-Ceiling Drapes ---
    const winSky = this.photo ? null : this.track(makeWindowGardenTexture());

    for (let wi = 0; wi < winCentersX.length; wi++) {
      this.buildGrandCasementWindow(
        winCentersX[wi],
        winCenterY,
        wallT,
        winW,
        winH,
        winSky ?? this.photo!.picture(wi === 0 ? 'garden-west' : 'garden-east'),
        trimWhiteMat,
        wi === 0
      );
    }

    // Soft golden sunbeam shafts slanting from the tall casement windows
    const beamTex = this.track(makeSunbeamTexture());
    for (const wx of winCentersX) {
      if (this.photo) {
        const sun = windowSun(wx, winCenterY, wallT, winW, winH);
        sun.shadow.mapSize.set(512, 512);
        sun.shadow.camera.near = 1320;
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.normalBias = 0.45;
        sun.shadow.radius = 2.5;
        this.track(sun.map!);
        this.track(sun.shadow);
        this.windowLights.push(sun);
        this.root.add(sun, sun.target);
      }
      const beam = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(175, 520)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: beamTex,
            transparent: true,
            opacity: 0.12,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        )
      );
      if (this.photo) {
        beam.position.set(wx + 102, 60, wallT + 191);
        beam.rotation.set(-1.18, -0.2, 0.5);
      } else {
        beam.position.set(wx + 88, 66, 240);
        beam.rotation.set(-1.14, 0.22, -0.28);
      }
      this.sunbeams.push(beam);
      this.root.add(beam);
    }

    // --- E. Full-Size 6-Panel Wooden Interior Door on Right Wall (H = 204!) ---
    this.buildInteriorDoor(W - wallT, 340, trimWhiteMat);

    // --- F. North & Left Wall Gallery Fine Art, Mid-Century Wall Clock, Sconce & Outlets ---
    this.buildWallArtAndFixtures(wallT, W, trimWhiteMat);
  }

  /** A gallery corridor to the west and a glimpse of the tiled kitchen to the east. */
  private buildPassages(w: number, d: number, plaster: THREE.Material, trim: THREE.Material) {
    const mat = (color: number) => this.track(new THREE.MeshStandardMaterial({ color }));
    const box = (x: number, y: number, z: number, width: number, height: number, depth: number,
      material: THREE.Material) => {
      const mesh = new THREE.Mesh(this.track(new THREE.BoxGeometry(width, height, depth)), material);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };
    const green = mat(0x78ae98);
    const linen = mat(0xffebc4);
    const end = d - WALL_THICKNESS;
    const length = end - LIVING_OPENING;
    const middle = LIVING_OPENING + length / 2;
    const dash = this.track(new THREE.BoxGeometry(4, 0.6, 22));
    const gold = this.track(new THREE.MeshBasicMaterial({ color: 0xffdd86 }));
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      // The back walls and skirting continue across the adjoining rooms.
      box(edge + side * 460, 121, 14, 920, 242, 28, plaster);
      box(edge + side * 460, 12, 29, 920, 24, 5, trim);
      box(edge + side * 460, 243, 14, 920, 6, 30, this.walnutMat);
      const x = edge - side * WALL_THICKNESS;
      box(x, 0.35, middle, 9, 0.7, length, this.darkWalnutMat);
      for (let z = LIVING_OPENING + 14; z < end - 10; z += 34) {
        const mark = new THREE.Mesh(dash, gold);
        mark.position.set(x, 1, z);
        this.root.add(mark);
      }
    }

    // Long runner, framed prints and a floor plant in the hall.
    const rust = mat(0xa95138);
    box(-114, 0.6, d / 2, 148, 2, d - 136, rust);
    for (const dx of [-62, -54, 54, 62]) box(-114 + dx, 2, d / 2, 3, 1, d - 152, linen);
    for (let z = 118; z < d - 88; z += 90) {
      const diamond = new THREE.Mesh(this.track(new THREE.BoxGeometry(41, 1, 41)), linen);
      diamond.position.set(-114, 1.9, z);
      diamond.rotation.y = Math.PI / 4;
      this.root.add(diamond);
    }
    this.addFramedArtwork(-98, 142, 30, 110, 132, 0, 'landscape');
    this.addFramedArtwork(-242, 142, 30, 110, 132, 0, 'botanical');
    this.addLushHouseplant(this.root, -107, 0, 146, '#cc7651', 5, false);

    // Tiled floor extends up to the threshold. The cabinets and cart sit
    // beyond the walkable strip, leaving a clear path back into the room.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#b6a891';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#f1e4c7' : '#abcbba';
      g.fillRect(i * 64, j * 64, 63, 63);
    }
    const tiles = this.track(new THREE.CanvasTexture(c));
    tiles.colorSpace = THREE.SRGBColorSpace;
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
    tiles.repeat.set(3, d / 300);
    const floor = new THREE.Mesh(this.track(new THREE.PlaneGeometry(900, d)),
      this.track(new THREE.MeshStandardMaterial({ map: tiles })));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(w + 450, 0, d / 2);
    floor.receiveShadow = true;
    this.root.add(floor);
    box(w + 215, 34, 76, 424, 68, 94, green);
    box(w + 215, 71, 76, 428, 8, 98, this.whiteOakMat);
    for (let i = 0; i < 5; i++) {
      const x = w + 46 + i * 84;
      box(x, 38, 124, 78, 55, 5, green);
      box(x, 53, 129, 22, 4, 5, this.brassMat);
      box(x, 183, 57, 81, 83, 54, green);
      box(x, 159, 86, 16, 4, 5, this.brassMat);
    }
    this.addLushHouseplant(this.root, w + 62, 76, 76, '#ce693b', 1.9, false);
    for (let i = 0; i < 3; i++) {
      const h = 38 - i * 5;
      const jar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(13, 13, h, 20)), linen);
      jar.position.set(w + 120 + i * 32, 75 + h / 2, 77);
      this.root.add(jar);
      box(jar.position.x, 76 + h, 77, 25, 4, 25, this.walnutMat);
    }
    box(w + 139, 32, 330, 100, 64, 178, green);
    box(w + 139, 67, 330, 106, 8, 186, this.whiteOakMat);
    this.addLushHouseplant(this.root, w + 132, 71, 274, '#ffedc7', 2, false);
    box(w + 138, 72, 368, 74, 3, 59, this.walnutMat);
  }

  private buildCutawaySideWall(
    x: number,
    wallT: number,
    ceilingY: number,
    chairRailY: number,
    baseH: number,
    upperWallMat: THREE.Material,
    wainscotMat: THREE.Material,
    trimWhiteMat: THREE.Material,
    cutawayCapMat: THREE.Material,
    isLeft: boolean
  ): void {
    const cx = x + wallT / 2;
    const innerX = isLeft ? x + wallT : x;
    const dir = isLeft ? 1 : -1;

    // Segment 1: Full height room corner wall (z = 28..490)
    const s1Z0 = wallT;
    const s1Len = LIVING_OPENING - wallT;
    const s1Cz = s1Z0 + s1Len / 2;

    const s1Lower = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(wallT, chairRailY, s1Len)),
      wainscotMat
    );
    s1Lower.position.set(cx, chairRailY / 2, s1Cz);
    s1Lower.receiveShadow = true;

    const s1UpperH = ceilingY - chairRailY;
    const s1Upper = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(wallT, s1UpperH, s1Len)),
      upperWallMat
    );
    if (this.photo) {
      // Match the plaster scale to the shorter side walls.
      const uv = s1Upper.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * s1Len / this.arena.width);
    }
    s1Upper.position.set(cx, chairRailY + s1UpperH / 2, s1Cz);
    s1Upper.receiveShadow = true; // castShadow intentionally false to keep room brightly lit

    const s1Crown = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.8, 6.5, s1Len + 2, 2, 1.3)),
      trimWhiteMat
    );
    s1Crown.position.set(innerX + dir * 1.4, ceilingY - 3.5, s1Cz);

    const s1Cap = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(wallT + 2, 2.4, s1Len + wallT)),
      cutawayCapMat
    );
    s1Cap.position.set(cx, ceilingY + 1.2, (s1Len + wallT) / 2);
    const s1EndCapV = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(wallT + 1, ceilingY, 2.4)),
      cutawayCapMat
    );
    s1EndCapV.position.set(cx, ceilingY / 2, s1Z0 + s1Len);

    this.root.add(s1Lower, s1Upper, s1Crown, s1Cap, s1EndCapV);

    const sideChair = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.2, 4.6, s1Len, 2, 1.2)),
      trimWhiteMat
    );
    sideChair.position.set(innerX + dir * 1.1, chairRailY + 0.4, s1Cz);
    this.root.add(sideChair);

    // Continuous 15-cm white baseboard along inner face (skipping door opening z=292..388 on right wall)
    if (isLeft) {
      const base = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.0, baseH, s1Len, 2, 0.7)),
        trimWhiteMat
      );
      base.position.set(innerX + dir * 0.8, baseH / 2, s1Cz);
      this.root.add(base);
    } else {
      const b1Len = 292 - wallT;
      const b1 = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.0, baseH, b1Len, 2, 0.7)),
        trimWhiteMat
      );
      b1.position.set(innerX + dir * 0.8, baseH / 2, wallT + b1Len / 2);
      const b2Start = 388;
      const b2Len = LIVING_OPENING - b2Start;
      const b2 = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.0, baseH, b2Len, 2, 0.7)),
        trimWhiteMat
      );
      b2.position.set(innerX + dir * 0.8, baseH / 2, b2Start + b2Len / 2);
      this.root.add(b1, b2);
    }

    // Shaker wainscot panel moldings on inner side walls
    const pGeo = this.track(this.photo ? panelMoulding().rotateY(dir * Math.PI / 2)
      : new RoundedBoxGeometry(2.2, 52, 56, 2, 0.7));
    const panelMat = this.photo ? this.track(trimWhiteMat.clone()) : trimWhiteMat;
    if (this.photo) panelMat.vertexColors = true;
    for (let pz = 78; pz <= LIVING_OPENING - 28; pz += 74) {
      if (!isLeft && pz > 255 && pz < 425) continue; // skip doorway on right wall
      const panel = new THREE.Mesh(pGeo, panelMat);
      panel.position.set(innerX + dir * 0.6, baseH + 35.5, pz);
      panel.receiveShadow = true;
      this.root.add(panel);
    }
  }

  private buildGrandCasementWindow(
    wx: number,
    wy: number,
    wallZ: number,
    winW: number,
    winH: number,
    skyTex: THREE.Texture,
    trimMat: THREE.Material,
    isLeftWindow: boolean
  ): void {
    const g = new THREE.Group();
    g.position.set(wx, wy, wallZ);

    // Outer mitered casing surround
    const casingW = 8.5;
    const topCasing = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2 + 4, casingW, 4.2, 2, 1.2)),
      trimMat
    );
    topCasing.position.set(0, winH / 2 + casingW / 2 - 1, 1.4);
    g.add(topCasing);

    for (const side of [-1, 1]) {
      const sideCasing = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(casingW, winH + 4, 4.0, 2, 1.1)),
        trimMat
      );
      sideCasing.position.set(side * (winW / 2 + casingW / 2 - 1), 0, 1.3);
      g.add(sideCasing);
    }

    // Projecting wooden window sill + apron molding underneath
    const sill = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2 + 12, 5.2, 11.5, 2, 1.6)),
      trimMat
    );
    sill.position.set(0, -winH / 2 - 2.2, 4.2);
    sill.castShadow = true;
    sill.receiveShadow = true;
    const apron = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(winW + casingW * 2, 5.5, 3.6, 2, 1.1)),
      trimMat
    );
    apron.position.set(0, -winH / 2 - 7.0, 1.2);
    g.add(sill, apron);

    // Sunlit window glass recessed slightly into casing
    const glassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: skyTex,
        emissiveMap: skyTex,
        color: this.photo ? '#ffdfb3' : '#ffffff',
        emissive: new THREE.Color(this.photo ? '#ffc47f' : '#ffffff'),
        emissiveIntensity: this.photo ? 1.12 : 0.65,
        roughness: 0.06,
        clearcoat: 1.0,
      })
    );
    const glassPane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(winW - 2, winH - 2)),
      glassMat
    );
    glassPane.position.z = this.photo ? -9 : 0.6;
    g.add(glassPane);

    // Double-casement center meeting stile + 2 horizontal muntin bars (6-lite grid) + brass cremone latch
    const sashStart = g.children.length;
    const centerStile = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.6, winH - 2, 3.4, 2, 0.9)),
      trimMat
    );
    centerStile.position.z = 1.8;
    g.add(centerStile);

    for (const ry of [-winH / 6, winH / 6]) {
      const muntin = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(winW - 4, 2.5, 2.6, 2, 0.7)),
        trimMat
      );
      muntin.position.set(0, ry, 1.5);
      g.add(muntin);
    }

    const latchPlate = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(2.2, 8.5, 1.6, 1, 0.5)),
      this.brassMat
    );
    latchPlate.position.set(0, -4, 3.6);
    const latchHandle = new THREE.Mesh(
      this.track(new THREE.CapsuleGeometry(0.85, 5.5, 4, 8)),
      this.brassMat
    );
    latchHandle.position.set(0.6, -6.5, 4.6);
    latchHandle.rotation.z = 0.25;
    this.photo?.replace('Sash', g, sashStart);
    if (this.photo) {
      latchPlate.position.z -= 5;
      latchHandle.position.z -= 5;
    }
    g.add(latchPlate, latchHandle);

    // Cute window-sill detail: miniature terracotta succulent pot on the projecting sill
    const miniPot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.4, 3.2, 7.6, 12)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: isLeftWindow ? '#c96a4b' : '#dfd6c7',
          roughness: 0.55,
        })
      )
    );
    miniPot.position.set(isLeftWindow ? -34 : 32, -winH / 2 + 4.1, 5.6);
    const miniPlant = new THREE.Mesh(
      this.track(new THREE.DodecahedronGeometry(4.8, 1)),
      this.track(new THREE.MeshStandardMaterial({ color: '#4d9658', roughness: 0.6 }))
    );
    miniPlant.scale.set(1.1, 0.85, 1.1);
    miniPlant.position.set(miniPot.position.x, -winH / 2 + 9.2, 5.6);
    g.add(miniPot, miniPlant);
    this.photo?.replace('Pothos', g, g.children.length - 1, model => {
      model.position.set(miniPot.position.x, -winH / 2 + .4, 5.2);
      model.scale.setScalar(.59);
    });

    // Full-Length Floor-to-Ceiling Pleated Linen/Terracotta Drapes (Y = 215 down to Y = 7!)
    // In local window coords (wy = 134): rod at yLoc = +81 (Y = 215), hem at yLoc = -127 (Y = 7), drapeH = 206!
    const rodYLoc = 81;
    const drapeH = 206;
    const drapeCenterYLoc = rodYLoc - drapeH / 2 - 1;

    const curtainStart = g.children.length;
    // Sheer ivory translucent linen voile inner curtains filtering daylight inside outer drapes
    const sheerMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#fffcf5',
        roughness: 0.72,
        transparent: true,
        opacity: 0.42,
        sheen: 0.85,
        sheenColor: new THREE.Color('#ffffff'),
        depthWrite: false,
      })
    );
    const sheerPleatGeo = this.track(
      new THREE.CylinderGeometry(3.4, 4.0, drapeH - 2, 10)
    );
    for (const side of [-1, 1]) {
      const sheerBaseX = side * (winW / 2 - 8);
      for (let sp = 0; sp < 3; sp++) {
        const sOff = (sp - 1) * 5.2;
        const sheer = new THREE.Mesh(sheerPleatGeo, sheerMat);
        sheer.position.set(sheerBaseX + sOff, drapeCenterYLoc, 4.1 + (sp % 2) * 0.5);
        sheer.scale.set(1, 1, 0.5);
        g.add(sheer);
      }
    }

    const curtainMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#d97559', // Rich warm terracotta-linen
        roughness: 0.84,
        sheen: 0.82,
        sheenRoughness: 0.52,
        sheenColor: new THREE.Color('#ffd9c8'),
      })
    );
    const pleatGeo = this.track(new THREE.CylinderGeometry(4.2, 5.0, drapeH, 12));
    const ringGeo = this.track(new THREE.TorusGeometry(2.4, 0.52, 8, 14));

    for (const side of [-1, 1]) {
      const panelBaseX = side * (winW / 2 + 16);
      for (let p = 0; p < 4; p++) {
        const pOff = (p - 1.5) * 6.2;
        const zWave = 3.2 + (p % 2 === 0 ? 0.85 : -0.35);
        const pleat = new THREE.Mesh(pleatGeo, curtainMat);
        pleat.position.set(panelBaseX + pOff, drapeCenterYLoc, zWave);
        pleat.scale.set(1, 1, 0.52);
        pleat.castShadow = true;
        pleat.receiveShadow = true;
        g.add(pleat);

        // Brass curtain ring on the rod above each pleat
        const ring = new THREE.Mesh(ringGeo, this.brassMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(panelBaseX + pOff, rodYLoc, 4.0);
        g.add(ring);
      }

      // Woven fabric tie-back strap around waist height (Y ≈ 96 -> yLoc = -38)
      const tie = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(27, 4.4, 5.6, 2, 1.4)),
        trimMat
      );
      tie.position.set(panelBaseX, -38, 4.0);
      g.add(tie);
    }

    this.photo?.replace('Curtains', g, curtainStart);

    // Brushed-brass curtain rod, wall brackets & turned spherical finials
    const rodLen = winW + 78;
    const rod = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(1.7, 1.7, rodLen, 14)),
      this.brassMat
    );
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, rodYLoc, 3.8);
    g.add(rod);

    for (const side of [-1, 1]) {
      const bracket = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.1, 1.1, 4.2, 8)),
        this.brassMat
      );
      bracket.rotation.x = Math.PI / 2;
      bracket.position.set(side * (rodLen / 2 - 10), rodYLoc, 2.0);

      const finial = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(3.6, 14, 12)),
        this.brassMat
      );
      finial.position.set(side * (rodLen / 2 + 2), rodYLoc, 3.8);
      g.add(bracket, finial);
    }

    this.root.add(g);
  }

  private buildInteriorDoor(
    innerWallX: number,
    doorCz: number,
    trimMat: THREE.Material
  ): void {
    // True residential 6-panel wood interior door on Right Wall (facing -X into room)
    const doorW = 104;
    const doorH = 222;
    const g = new THREE.Group();
    g.position.set(innerWallX, 0, doorCz);

    const casingW = 7.5;
    // Left, right & header molded door architrave casings
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.8, doorH + casingW, casingW, 2, 1.0)),
        trimMat
      );
      jamb.position.set(-1.2, (doorH + casingW) / 2, side * (doorW / 2 + casingW / 2 - 1));
      jamb.receiveShadow = true;
      g.add(jamb);
    }
    const header = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(4.4, casingW + 1.5, doorW + casingW * 2 + 4, 2, 1.2)),
      trimMat
    );
    header.position.set(-1.5, doorH + casingW / 2, 0);
    g.add(header);

    const slabStart = g.children.length;
    // Solid white-oak / warm painted door slab recessed 1.2 units inside casing
    const doorSlab = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.6, doorH, doorW)),
      this.whiteOakMat
    );
    doorSlab.position.set(-0.2, doorH / 2, 0);
    doorSlab.receiveShadow = true;
    g.add(doorSlab);

    // 6 recessed/raised colonial panels (2 columns x 3 rows)
    const panelSpecs: [number, number][] = [
      [164, 34], // top pair
      [108, 52], // mid pair
      [44, 46], // bottom pair
    ];
    const recessMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#94673b', roughness: 0.52 })
    );
    for (const [py, ph] of panelSpecs) {
      for (const sz of [-1, 1]) {
        const recess = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(0.8, ph, 30)),
          recessMat
        );
        recess.position.set(-1.4, py, sz * 22);
        const raised = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(1.1, ph - 5.5, 24.5, 1, 0.5)),
          this.whiteOakMat
        );
        raised.position.set(-1.65, py, sz * 22);
        g.add(recess, raised);
      }
    }

    this.photo?.replace('Door', g, slabStart, model => {
      model.rotation.y = -Math.PI / 2;
    });

    // 3 brass mortise door hinges along north jamb
    for (const hy of [34, 102, 174]) {
      const hinge = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.95, 0.95, 8.5, 8)),
        this.brassMat
      );
      hinge.position.set(-1.8, hy, -doorW / 2 + 0.5);
      g.add(hinge);
    }

    // Polished brass rosette, lever handle & keyhole escutcheon at human waist height (Y = 98!)
    const handleZ = doorW / 2 - 11;
    const rosette = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.4, 3.4, 1.2, 14)),
      this.brassMat
    );
    rosette.rotation.z = Math.PI / 2;
    rosette.position.set(-2.0, 98, handleZ);

    const neck = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(1.1, 1.1, 4.2, 10)),
      this.brassMat
    );
    neck.rotation.z = Math.PI / 2;
    neck.position.set(-3.8, 98, handleZ);

    const lever = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(1.8, 2.1, 12.5, 2, 0.8)),
      this.brassMat
    );
    lever.position.set(-5.4, 98, handleZ - 4.8);

    const keyhole = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(0.9, 4.6, 2.6, 1, 0.6)),
      this.brassMat
    );
    keyhole.position.set(-1.9, 89.5, handleZ);
    if (this.photo) {
      for (const part of [rosette, neck, lever, keyhole]) part.position.x -= 2.7;
    }
    g.add(rosette, neck, lever, keyhole);

    // Oak threshold saddle at floor
    const threshold = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(5.5, 1.4, doorW + 4, 1, 0.5)),
      this.walnutMat
    );
    threshold.position.set(-1.2, 0.7, 0);
    g.add(threshold);

    this.root.add(g);
  }

  private buildWallArtAndFixtures(
    wallT: number,
    W: number,
    trimMat: THREE.Material
  ): void {
    // 1. Framed Gallery Prints on North Wall (centered cleanly between curtains and the Widescreen TV)
    const northArt: {
      x: number;
      y: number;
      w: number;
      h: number;
      kind: 'botanical' | 'landscape' | 'cat-silhouette' | 'abstract';
    }[] = [
      { x: 434, y: 166, w: 48, h: 64, kind: 'botanical' },
      { x: 766, y: 166, w: 48, h: 64, kind: 'cat-silhouette' },
    ];
    for (const a of northArt) {
      this.addFramedArtwork(a.x * W / ARENA_WIDTH, a.y, wallT + 1.4, a.w, a.h, 0, a.kind);
    }

    // 2. Round Walnut & Brass Wall Clock on North Wall cleanly centered above the TV
    const clockGroup = new THREE.Group();
    clockGroup.position.set(W / 2, 234, wallT + 1.6);
    const clockRim = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(18, 18, 2.8, 28)),
      this.walnutMat
    );
    clockRim.rotation.x = Math.PI / 2;
    const brassRing = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(16.6, 0.85, 8, 28)),
      this.brassMat
    );
    brassRing.position.z = 1.4;
    const clockFace = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(16.2, 28)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: this.track(makeClockFaceTexture()),
          roughness: 0.18,
          clearcoat: 0.9,
        })
      )
    );
    clockFace.position.z = 1.55;
    clockGroup.add(clockRim, brassRing, clockFace);
    this.root.add(clockGroup);

    // 3. Botanical & Landscape Gallery Pair + Warm Brass Globe Wall Sconce on Left Side Wall (X = 28)
    this.addFramedArtwork(wallT + 1.4, 148, 248, 58, 74, Math.PI / 2, 'landscape');
    this.addFramedArtwork(wallT + 1.4, 148, 378, 58, 74, Math.PI / 2, 'abstract');
    this.buildWallSconce(wallT + 0.5, 162, 313, 1);

    // Matching brass wall sconce & light switch beside the door on Right Side Wall (X = 1172)
    this.buildWallSconce(W - wallT - 0.5, 162, 232, -1);

    // Rocker light switch plate next to interior door (Y = 114, Z = 414)
    const switchPlate = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(1.2, 12.5, 8.2, 1, 0.4)),
      trimMat
    );
    switchPlate.position.set(W - wallT - 0.5, 114, 414);
    const rocker = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.8, 5.8, 3.2)),
      trimMat
    );
    rocker.position.set(W - wallT - 1.0, 114, 414);
    this.root.add(switchPlate, rocker);

    // Duplex ivory power outlets along North & Side walls (Y = 26)
    const outletMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#f5efe4', roughness: 0.35 })
    );
    const socketDarkMat = this.track(
      new THREE.MeshBasicMaterial({ color: '#2b241e' })
    );
    for (const ox of [162, 444, 756, 1038]) {
      const plate = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(8.2, 13.0, 1.1, 1, 0.35)),
        outletMat
      );
      plate.position.set(ox * W / ARENA_WIDTH, 26, wallT + 0.5);
      this.root.add(plate);
      for (const dy of [-2.8, 2.8]) {
        const sock = new THREE.Mesh(
          this.track(new THREE.PlaneGeometry(4.4, 3.4)),
          socketDarkMat
        );
        sock.position.set(ox * W / ARENA_WIDTH, 26 + dy, wallT + 1.12);
        this.root.add(sock);
      }
    }
  }

  private addFramedArtwork(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY: number,
    kind: 'botanical' | 'landscape' | 'cat-silhouette' | 'abstract'
  ): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    const frame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, h, 2.8, 2, 0.6)),
      this.walnutMat
    );
    frame.castShadow = true;
    const artTex = this.track(makeFineArtTexture(kind));
    const canvasPlane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w - 5.2, h - 5.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: artTex,
          roughness: 0.2,
          clearcoat: 0.85,
        })
      )
    );
    canvasPlane.position.z = 1.5;
    g.add(frame, canvasPlane);
    this.root.add(g);
  }

  private buildWallSconce(x: number, y: number, z: number, dirX: 1 | -1): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const backplate = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.8, 4.8, 1.4, 14)),
      this.brassMat
    );
    backplate.rotation.z = Math.PI / 2;
    const arm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.9, 0.9, 8.5, 8)),
      this.brassMat
    );
    arm.rotation.z = Math.PI / 2;
    arm.position.x = dirX * 4.2;

    const globe = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(7.2, 16, 14)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff6e3',
          emissive: '#ffbe6b',
          emissiveIntensity: 0.95,
          roughness: 0.35,
        })
      )
    );
    globe.position.set(dirX * 8.4, 4.8, 0);

    const haloMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const halo = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(46, 46)),
      haloMat
    );
    halo.rotation.y = Math.PI / 2;
    halo.position.set(dirX * 2.2, 4.8, 0);
    this.lampGlows.push({ mat: haloMat, baseOpacity: 0.32, seed: z * 0.1 });

    g.add(backplate, arm, globe, halo);
    this.root.add(g);
  }

  // ---------------------------------------------------------------------------
  // 3. Realistic-Scale Living Room Furniture & Lived-In Details
  // ---------------------------------------------------------------------------

  private addFurnitureAoPad(
    cx: number,
    y: number,
    cz: number,
    w: number,
    d: number,
    aoMat: THREE.Material
  ): void {
    const pad = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(w + 26, d + 26)),
      aoMat
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(cx + 1.8, y, cz + 2.8);
    this.root.add(pad);
  }

  private buildObstacles(arena: ArenaMap): void {
    if (this.photo) {
      this.legShadow = this.track(new THREE.MeshBasicMaterial({
        map: this.track(createSoftShadowTexture()), transparent: true,
        opacity: 0.8, depthWrite: false,
      }));
    }
    const fabricBump = this.track(createUpholsteryBumpTexture());
    const sisal = createSisalTextures();
    this.track(sisal.map);
    this.track(sisal.bumpMap);
    const cane = createCaneWebbingTextures();
    this.track(cane.map);
    this.track(cane.bumpMap);
    const cardboard = createCardboardTextures();
    this.track(cardboard.sideMap);
    this.track(cardboard.topMap);

    const rectAoTex = this.track(createRectAoTexture());
    const furnitureAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: rectAoTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );

    for (const obs of arena.obstacles) {
      if (!obs.prop) continue; // Perimeter handled by buildRoomArchitecture
      if (
        obs.prop === 'sofa-back-collider' ||
        obs.prop === 'sofa-arm-collider' ||
        obs.prop === 'armchair-back-collider' ||
        obs.prop === 'armchair-arm-collider'
      ) {
        continue; // Unified visually inside sofa-main / armchair-left / armchair-right
      }

      const cx = obs.x + obs.w / 2;
      const cz = obs.y + obs.h / 2;
      const surfY = getArenaSurfaceY(arena, cx, cz);

      if (obs.prop === 'sofa-main') {
        const backExtra = 32;
        this.addFurnitureAoPad(
          cx,
          surfY + 0.1,
          obs.y + (obs.h + backExtra) / 2,
          obs.w,
          obs.h + backExtra,
          furnitureAoMat
        );
      } else if (obs.prop === 'armchair-left') {
        const backExtra = 32;
        const fullW = obs.w + backExtra;
        this.addFurnitureAoPad(
          obs.x - backExtra + fullW / 2,
          surfY + 0.1,
          cz,
          fullW,
          obs.h,
          furnitureAoMat
        );
      } else if (obs.prop === 'armchair-right') {
        const backExtra = 32;
        const fullW = obs.w + backExtra;
        this.addFurnitureAoPad(
          obs.x + fullW / 2,
          surfY + 0.1,
          cz,
          fullW,
          obs.h,
          furnitureAoMat
        );
      } else {
        this.addFurnitureAoPad(cx, surfY + 0.1, cz, obs.w, obs.h, furnitureAoMat);
      }

      switch (obs.prop) {
        case 'media-cabinet':
          this.buildMediaCabinet(obs);
          break;
        case 'sofa-main':
          this.buildNorthFacingMainSofa(obs, surfY, fabricBump);
          break;
        case 'armchair-left':
          this.buildAccentArmchair(obs, 'left', surfY, fabricBump);
          break;
        case 'armchair-right':
          this.buildAccentArmchair(obs, 'right', surfY, fabricBump);
          break;
        case 'side-table-left':
          this.buildSideTable(obs, '#c96a4b', surfY, -1);
          break;
        case 'side-table-right':
          this.buildSideTable(obs, '#2f6e66', surfY, 1);
          break;
        case 'footstool':
        case 'window-seat':
        case 'cat-bed':
          this.buildSoftSeat(obs, surfY, fabricBump);
          break;
        case 'cat-loft-step':
          this.buildCatLoftStep(obs, surfY, fabricBump, sisal);
          break;
        case 'cat-loft-top':
          this.buildCatLoftTop(obs, surfY, fabricBump, sisal);
          break;
        case 'low-bookshelf':
          this.buildLowBookshelf(obs, surfY);
          break;
        case 'floor-plant': {
          const pg = new THREE.Group();
          this.addLushHouseplant(pg, cx, surfY, cz, '#c97755', obs.w / 16, false, obs);
          this.root.add(pg);
          this.occlusionFader.addBox(pg, obs, 108);
          break;
        }
        case 'coffee-table':
          this.buildCoffeeTable(obs, surfY);
          break;
        case 'sideboard-left':
          this.buildWallVinylSideboard(obs, cane);
          break;
        case 'cat-tree':
          this.buildMultiStoryCatTree(obs, fabricBump, sisal);
          break;
        case 'bookcase-cabinet':
          this.buildBookcaseAndMonstera(obs);
          break;
        case 'cardboard-box':
          this.buildOpenCardboardBox(obs, cardboard, fabricBump);
          break;
        case 'pouf-basket':
          this.buildPoufAndToyBasket(obs, fabricBump);
          break;
        case 'room-divider':
          this.buildMidRoomDivider(obs, surfY);
          break;
        case 'mid-pillar':
          this.buildMidCatPillar(obs, surfY, sisal, fabricBump);
          break;
        default:
          this.buildOpenCardboardBox(obs, cardboard, fabricBump);
          break;
      }
    }
  }

  private buildSoftSeat(obs: RectObstacle, surfY: number, fabric: THREE.Texture): void {
    const w = obs.w;
    const d = obs.h;
    const top = obs.surfaceHeight! - surfY;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);
    this.root.add(g);

    const bed = obs.prop === 'cat-bed';
    const bench = obs.prop === 'window-seat';
    const cloth = this.track(new THREE.MeshStandardMaterial({
      color: bed ? '#f9dca6' : bench ? '#6eada0' : '#e4a34b',
      bumpMap: fabric, bumpScale: 1.1, roughness: 0.9,
    }));
    const bedRim = obs.x < this.arena.width / 2 ? '#bc604c' : '#5478a2';
    const trim = this.track(new THREE.MeshStandardMaterial({
      color: bed ? bedRim : bench ? '#326860' : '#9d542e',
      bumpMap: fabric, bumpScale: 0.85, roughness: 0.85,
    }));
    const cushion = (width: number, height: number, depth: number, radius: number,
      y: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(width, height, depth, 3, radius)), mat
      );
      mesh.position.y = y;
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    };

    if (bed) {
      // Team-colored borders surround the cream sleeping pads.
      cushion(w, top - 2, d, 10, (top - 2) / 2, trim);
      cushion(w - 22, 12, d - 22, 6, top - 6, cloth);
      const padGeo = this.track(new THREE.SphereGeometry(1, 12, 8));
      const paw = (x: number, z: number, rx: number, rz: number) => {
        const patch = new THREE.Mesh(padGeo, trim);
        patch.scale.set(rx, 0.5, rz);
        patch.position.set(x, top, z);
        g.add(patch);
      };
      paw(0, 6, 14, 10);
      for (const side of [-1, 1]) {
        paw(side * 7, -12, 5, 7);
        paw(side * 19, -5, 4.5, 6);
      }
      return;
    }

    const legH = bench ? 19 : 8;
    this.addTaperedLegs(g, w, d, legH, 10, 10);
    cushion(w - 4, 5, d - 4, 2, legH + 2.5, this.walnutMat);
    const thick = top - legH - 5;
    cushion(w, thick, d, 8, top - thick / 2, cloth);
    cushion(w + 0.6, 1.4, d + 0.6, 0.7, top - thick / 2, trim);
    const buttonGeo = this.track(new THREE.CylinderGeometry(2, 2, 0.8, 10));
    const cols = bench ? 5 : 2;
    for (let i = 0; i < cols; i++) {
      for (const z of [-d / 5, d / 5]) {
        const button = new THREE.Mesh(buttonGeo, trim);
        button.position.set(w * ((i + 0.5) / cols - 0.5), top, z);
        g.add(button);
      }
    }
  }

  /** Mid-century walnut, sisal & cream sherpa Tier-1 stepping condo (Y = 46). */
  private buildCatLoftStep(
    obs: RectObstacle,
    surfY: number,
    fabric: THREE.Texture,
    sisal: { map: THREE.Texture; bumpMap: THREE.Texture }
  ): void {
    const w = obs.w;
    const d = obs.h;
    const top = (obs.surfaceHeight ?? 46) - surfY;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    const sherpaMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f2e6d5',
        ...(this.photo?.linen ?? { bumpMap: fabric, bumpScale: 1.25 }),
        roughness: 0.88,
        sheen: 0.82,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color('#fffaf2'),
      })
    );
    const sisalMat = this.track(
      new THREE.MeshStandardMaterial({
        map: sisal.map,
        bumpMap: sisal.bumpMap,
        bumpScale: 2.0,
        roughness: 0.88,
      })
    );

    const base = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, 6, d - 2, 2, 2.2)),
      this.walnutMat
    );
    base.position.y = 3;
    base.castShadow = base.receiveShadow = true;
    g.add(base);

    // Twin wound-sisal scratching columns supporting the oak deck
    const postH = Math.max(12, top - 14);
    const postGeo = this.track(new THREE.CylinderGeometry(8.5, 9.0, postH, 16));
    for (const [px, pz] of [
      [-w * 0.26, -d * 0.24],
      [w * 0.26, d * 0.24],
      [-w * 0.26, d * 0.24],
      [w * 0.26, -d * 0.24],
    ]) {
      const post = new THREE.Mesh(postGeo, sisalMat);
      post.position.set(px, 6 + postH / 2, pz);
      post.castShadow = post.receiveShadow = true;
      g.add(post);
    }

    // Beveled white-oak deck + plush sherpa top cushion flush at `top`
    const deck = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, 6.5, d, 3, 2.4)),
      this.whiteOakMat
    );
    deck.position.y = top - 6.2;
    deck.castShadow = deck.receiveShadow = true;
    g.add(deck);

    const pad = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 8, 4.2, d - 8, 3, 2.0)),
      sherpaMat
    );
    pad.position.y = top - 2.1;
    pad.castShadow = pad.receiveShadow = true;
    g.add(pad);

    this.root.add(g);
  }

  /** Mid-century two-story walnut & sherpa cat lookout loft (Y = 94) with occlusion fade. */
  private buildCatLoftTop(
    obs: RectObstacle,
    surfY: number,
    fabric: THREE.Texture,
    sisal: { map: THREE.Texture; bumpMap: THREE.Texture }
  ): void {
    const w = obs.w;
    const d = obs.h;
    const top = (obs.surfaceHeight ?? 94) - surfY;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    const sherpaMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f4e9d8',
        ...(this.photo?.linen ?? { bumpMap: fabric, bumpScale: 1.3 }),
        roughness: 0.88,
        sheen: 0.85,
        sheenRoughness: 0.48,
        sheenColor: new THREE.Color('#fffaf2'),
      })
    );
    const accentTrimMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#b8684c',
        ...(this.photo?.linen ?? { bumpMap: fabric, bumpScale: 0.9 }),
        roughness: 0.82,
        sheen: 0.72,
      })
    );
    const sisalMat = this.track(
      new THREE.MeshStandardMaterial({
        map: sisal.map,
        bumpMap: sisal.bumpMap,
        bumpScale: 2.1,
        roughness: 0.88,
      })
    );
    const darkInsideMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b2119', roughness: 0.95 })
    );

    // 1. Heavy walnut plinth base + lower open cat cubby condo (Y = 6..46)
    const base = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, 6.5, d - 2, 2, 2.4)),
      this.walnutMat
    );
    base.position.y = 3.25;
    base.castShadow = base.receiveShadow = true;
    g.add(base);

    const cubbyW = w - 18;
    const cubbyD = d - 18;
    const cubbyH = 38;
    const cubby = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(cubbyW, cubbyH, cubbyD, 3, 3.4)),
      this.walnutMat
    );
    cubby.position.y = 6.5 + cubbyH / 2;
    cubby.castShadow = cubby.receiveShadow = true;
    g.add(cubby);

    // Cozy arched cat doorway on the front (+Z) face of the cubby
    const doorRect = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(26, 16)),
      darkInsideMat
    );
    doorRect.position.set(0, 15, cubbyD / 2 + 0.35);
    const doorArch = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(13, 18, 0, Math.PI)),
      darkInsideMat
    );
    doorArch.position.set(0, 23, cubbyD / 2 + 0.35);
    g.add(doorRect, doorArch);

    // Mid-level oak gallery rim at Y = 46 (aligns cleanly with adjacent cat-loft-step!)
    const midShelf = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 4, 5.5, d - 4, 2, 2.0)),
      this.whiteOakMat
    );
    midShelf.position.y = 46;
    midShelf.castShadow = midShelf.receiveShadow = true;
    g.add(midShelf);

    // 2. Four sturdy upper wound-sisal scratching columns rising from Y = 48.5 to the lookout deck
    const upperPostH = Math.max(18, top - 57);
    const upperPostGeo = this.track(new THREE.CylinderGeometry(8.2, 8.8, upperPostH, 16));
    for (const [px, pz] of [
      [-w * 0.32, -d * 0.28],
      [w * 0.32, -d * 0.28],
      [-w * 0.32, d * 0.28],
      [w * 0.32, d * 0.28],
    ]) {
      const post = new THREE.Mesh(upperPostGeo, sisalMat);
      post.position.set(px, 48.5 + upperPostH / 2, pz);
      post.castShadow = post.receiveShadow = true;
      g.add(post);
    }

    // 3. Elevated beveled white-oak lookout deck + plush terracotta-piped sherpa mat (exact top = Y = 94)
    const topDeck = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, 7.2, d, 3, 2.8)),
      this.whiteOakMat
    );
    topDeck.position.y = top - 6.6;
    topDeck.castShadow = topDeck.receiveShadow = true;
    g.add(topDeck);

    const matBorder = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 8, 3.6, d - 8, 3, 1.8)),
      accentTrimMat
    );
    matBorder.position.y = top - 2.3;
    matBorder.castShadow = matBorder.receiveShadow = true;
    g.add(matBorder);

    const matInner = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 18, 4.2, d - 18, 3, 2.0)),
      sherpaMat
    );
    matInner.position.y = top - 2.1;
    matInner.castShadow = matInner.receiveShadow = true;
    g.add(matInner);

    // 4. Playful dangling pom-pom toy under the front corner overhang
    const pivot = new THREE.Group();
    pivot.position.set(w * 0.34, top - 10, d * 0.36);
    const cordLen = 20;
    const cord = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.55, 0.55, cordLen, 6)),
      this.track(new THREE.MeshBasicMaterial({ color: '#f5efe6' }))
    );
    cord.position.y = -cordLen / 2;
    const pom = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(5.0, 12, 10)),
      accentTrimMat
    );
    pom.position.y = -cordLen - 2.4;
    pom.castShadow = true;
    pivot.add(cord, pom);
    g.add(pivot);
    this.pomPoms.push({ pivot, seed: obs.x * 0.04 + obs.y * 0.02 });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, top + 6, { minAlpha: 0.42 });
  }

  private buildLowBookshelf(obs: RectObstacle, surfY: number): void {
    // Both bookcases open toward the seating group.
    const g = new THREE.Group();
    const w = obs.h;
    const d = obs.w;
    g.position.set(obs.x + d / 2, surfY, obs.y + w / 2);
    g.rotation.y = obs.x < this.arena.width / 2 ? Math.PI / 2 : -Math.PI / 2;
    this.root.add(g);
    this.addTaperedLegs(g, w, d, 10, 12, 10);
    const shelf = this.track(new RoundedBoxGeometry(w, 5, d, 2, 1.5));
    const upright = this.track(new THREE.BoxGeometry(4, 42, d - 4));
    for (const y of [12.5, 59.5]) {
      const slab = new THREE.Mesh(shelf, this.whiteOakMat);
      slab.position.y = y;
      slab.castShadow = slab.receiveShadow = true;
      g.add(slab);
    }
    for (const x of [-w / 2 + 4, 0, w / 2 - 4]) {
      const panel = new THREE.Mesh(upright, this.walnutMat);
      panel.position.set(x, 36, 0);
      panel.castShadow = true;
      g.add(panel);
    }
    const books = ['#cf724b', '#e4b456', '#417d78', '#657896', '#f6d8ab'].map(color =>
      this.track(new THREE.MeshStandardMaterial({ color, roughness: 0.74 }))
    );
    const bookGeo = this.track(new RoundedBoxGeometry(8, 32, 27, 1, 0.7));
    for (let i = 0; i < 7; i++) {
      const book = new THREE.Mesh(bookGeo, books[i % books.length]);
      book.scale.y = 0.8 + (i % 4) * 0.08;
      book.position.set(-w / 2 + 11 + i * 9, 15 + 16 * book.scale.y, d / 2 - 18);
      g.add(book);
    }
    for (let i = 0; i < 3; i++) {
      const book = new THREE.Mesh(bookGeo, books[i + 1]);
      book.rotation.set(0, i * 0.13, Math.PI / 2, 'YXZ');
      book.scale.y = 1.35;
      book.position.set(40, 66 + i * 8, 4);
      book.castShadow = true;
      g.add(book);
    }
    this.addLushHouseplant(g, -46, 62, 0, '#faf0de', 2.5, true);
    this.occlusionFader.addBox(g, obs, 112);
  }

  private addTaperedLegs(
    parent: THREE.Group,
    w: number,
    d: number,
    legH: number,
    insetX: number,
    insetZ: number,
    topR = 2.6,
    botR = 1.55
  ): void {
    const legGeo = this.track(new THREE.CylinderGeometry(topR, botR, legH, 10));
    const tipGeo = this.track(
      new THREE.CylinderGeometry(botR * 1.12, botR * 0.96, 2.2, 10)
    );
    const hx = Math.max(4, w / 2 - insetX);
    const hz = Math.max(4, d / 2 - insetZ);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, this.walnutMat);
        leg.position.set(sx * hx, legH / 2, sz * hz);
        leg.rotation.set(sz * 0.08, 0, -sx * 0.08);
        leg.castShadow = true;

        const tip = new THREE.Mesh(tipGeo, this.brassMat);
        tip.position.set(sx * (hx + 0.3), 1.1, sz * (hz + 0.3));
        tip.rotation.copy(leg.rotation);
        parent.add(leg, tip);
        if (this.legShadow) {
          const contact = new THREE.Mesh(
            this.track(new THREE.PlaneGeometry(botR * 9, botR * 9)), this.legShadow
          );
          contact.rotation.x = -Math.PI / 2;
          contact.position.set(tip.position.x, 0.18, tip.position.z);
          parent.add(contact);
        }
      }
    }
  }

  // --- A. Hero North-Facing 3-Seater Mid-Century Plush Sofa (368 x 144, Seat Y = 48, Arm 62, Tall Back 99) ---
  private buildNorthFacingMainSofa(
    obs: RectObstacle,
    surfY: number,
    fabricBump: THREE.Texture
  ): void {
    const backExtra = 32; // South backrest strip collider (obs.y + obs.h .. obs.y + obs.h + 32)
    const w = obs.w; // 368
    const d = obs.h + backExtra; // 144 total depth
    const cx = obs.x + w / 2;
    const cz = obs.y + d / 2;
    const seatTopY = (obs.surfaceHeight ?? 48) - surfY;

    const g = new THREE.Group();
    g.position.set(cx, surfY, cz);
    // Built facing +Z in local coords, then rotated 180° to face NORTH (-Z) toward Coffee Table & TV!
    g.rotation.y = Math.PI;

    const frameMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: this.photo ? '#435e59' : '#246660',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 0.95 }),
        roughness: 0.84,
        sheen: 0.78,
        sheenRoughness: 0.52,
        sheenColor: new THREE.Color(this.photo ? '#c1d0c5' : '#98ede3'),
      })
    );
    const cushionMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: this.photo ? '#68857b' : '#369087',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 1.05 }),
        roughness: 0.78,
        sheen: 0.9,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color(this.photo ? '#dde3db' : '#c8fff8'),
      })
    );
    const pipingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: this.photo ? '#364d45' : '#1a4d48',
        roughness: 0.75,
      })
    );

    // 1. Mid-century tapered walnut legs (H = 13) + center support legs + walnut plinth rail
    const legH = 13;
    this.addTaperedLegs(g, w, d, legH, 16, 13, 3.6, 2.1);
    for (const mx of [-w * 0.18, w * 0.18]) {
      const centerLeg = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(2.6, 1.7, legH, 8)),
        this.walnutMat
      );
      centerLeg.position.set(mx, legH / 2, 0);
      g.add(centerLeg);
    }
    const plinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 6, 4.6, d - 6, 2, 1.4)),
      this.walnutMat
    );
    plinth.position.y = legH + 2.0;
    plinth.castShadow = true;
    g.add(plinth);

    // 2. Upholstered lower seat deck
    const deckH = 11.5;
    const deck = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, deckH, d - 2, 3, 3.4)),
      frameMat
    );
    deck.position.y = legH + 2.0 + deckH / 2;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    const upholsteryStart = g.children.length;
    // 3. Tall Mid-Century High-Back Panel along local -Z (World South edge; top Y ≈ 99)
    // Put tall backrest + rear cushions + throw blanket in a dedicated sub-group so only the
    // high south backrest fades translucent when a cat sits on the sofa or passes behind it.
    const backGroup = new THREE.Group();
    g.add(backGroup);
    const backFrameT = 18;
    const backFrameH = 84;
    const backFrame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, backFrameH, backFrameT, 3, 5.2)),
      frameMat
    );
    backFrame.position.set(0, legH + 2 + backFrameH / 2, -d / 2 + backFrameT / 2);
    backFrame.castShadow = true;
    backFrame.receiveShadow = true;
    backGroup.add(backFrame);

    // Tailored rear upholstery panel seams & exposed walnut top/lower trim visible from camera (local -Z face)
    const rearWalnutTrim = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 8, 3.4, 2.2, 1, 0.7)),
      this.walnutMat
    );
    rearWalnutTrim.position.set(0, legH + 5.2, -d / 2 - 0.3);
    backGroup.add(rearWalnutTrim);

    for (const sx of [-w / 6, w / 6]) {
      const seam = new THREE.Mesh(
        this.track(new THREE.CapsuleGeometry(0.95, backFrameH - 12, 3, 6)),
        pipingMat
      );
      seam.position.set(sx, legH + 2 + backFrameH / 2, -d / 2 - 0.15);
      backGroup.add(seam);
    }

    // 4. Sleek Low-Profile Track Armrests on Left & Right (w = 20, top Y ≈ 64)
    const armW = 20;
    const armH = 47;
    const armGeo = this.track(
      new RoundedBoxGeometry(armW, armH, d - 2, 4, 5.8)
    );
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(armGeo, frameMat);
      arm.position.set(side * (w / 2 - armW / 2), legH + 2 + armH / 2, 0.5);
      arm.castShadow = true;
      arm.receiveShadow = true;
      g.add(arm);
    }

    // 5. Three Wide, Deep, Inviting Plush Seat Cushions (exact flat top at world Y = 48.0!)
    const innerSpan = w - armW * 2; // 328 wide -> 3 generous cushions!
    const nSeats = 3;
    const seatW = innerSpan / nSeats - 2.0;
    const seatD = d - backExtra + 3; // ~115 deep lounge seat
    const seatH = 20;
    const seatY = seatTopY - seatH / 2;
    const seatZ = backExtra / 2 - 1;

    const seatGeo = this.track(
      new RoundedBoxGeometry(seatW, seatH, seatD, 4, 5.8)
    );
    const backCushH = 56;
    const backCushGeo = this.track(
      new RoundedBoxGeometry(seatW - 1.5, backCushH, 15.0, 4, 5.2)
    );
    const tuftBtnGeo = this.track(new THREE.SphereGeometry(2.0, 8, 6));

    for (let i = 0; i < nSeats; i++) {
      const cxOff = -innerSpan / 2 + ((i + 0.5) * innerSpan) / nSeats;

      const seat = new THREE.Mesh(seatGeo, cushionMat);
      seat.position.set(cxOff, seatY, seatZ);
      seat.castShadow = true;
      seat.receiveShadow = true;
      g.add(seat);

      // Front welt seam piping detail along cushion front edge
      const welt = new THREE.Mesh(
        this.track(new THREE.CapsuleGeometry(1.05, seatW - 10, 4, 8)),
        pipingMat
      );
      welt.rotation.z = Math.PI / 2;
      welt.position.set(cxOff, seatTopY - 1.5, seatZ + seatD / 2 - 1.5);
      g.add(welt);

      // Reclined Tall Plush Tufted Back Cushion tucked cleanly behind backrest collider (y >= 724)
      const backCush = new THREE.Mesh(backCushGeo, cushionMat);
      backCush.position.set(cxOff, seatTopY + 23.5, -d / 2 + backFrameT + 4.0);
      backCush.rotation.x = -0.09;
      backCush.castShadow = true;
      backCush.receiveShadow = true;
      backGroup.add(backCush);

      for (const tx of [-19, 19]) {
        const btn = new THREE.Mesh(tuftBtnGeo, pipingMat);
        btn.scale.set(1, 1, 0.45);
        btn.position.set(cxOff + tx, seatTopY + 25.5, -d / 2 + backFrameT + 11.4);
        backGroup.add(btn);
      }
    }

    // 6. Accent Throw Pillows tucked snugly into the rear corners clear of cat collision arcs
    const pillow1Mat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: this.photo ? '#c49255' : '#e5a93c',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 0.7 }),
        roughness: 0.78,
        sheen: 0.8,
        sheenColor: new THREE.Color('#fff2d6'),
      })
    );
    const pillow2Mat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: this.photo ? '#b46d51' : '#cf6a4c',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 0.75 }),
        roughness: 0.8,
        sheen: 0.75,
        sheenColor: new THREE.Color('#ffd8c9'),
      })
    );

    const sqPillowGeo = this.track(new RoundedBoxGeometry(26, 26, 8.5, 4, 3.8));
    const pLeft = new THREE.Mesh(sqPillowGeo, pillow1Mat);
    pLeft.position.set(-innerSpan / 2 + 13.5, seatTopY + 13, -d / 2 + backExtra - 1.5);
    pLeft.rotation.set(-0.18, 0.68, 0.08);
    pLeft.castShadow = true;
    pLeft.receiveShadow = true;

    const pRight = new THREE.Mesh(sqPillowGeo, pillow2Mat);
    pRight.position.set(innerSpan / 2 - 13.5, seatTopY + 13, -d / 2 + backExtra - 1.5);
    pRight.rotation.set(-0.18, -0.68, -0.08);
    pRight.castShadow = true;
    pRight.receiveShadow = true;
    g.add(pLeft, pRight);

    // 7. Draped Woven Cream Throw Blanket casually folded over the rear-left backrest/arm corner
    const throwMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f2e6d5',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 1.45 }),
        roughness: 0.88,
        sheen: 0.75,
        sheenColor: new THREE.Color('#fff5e8'),
      })
    );
    const blanketW = 58;
    const blanketX = w / 2 - armW - 46; // World-left side after rotY = PI

    const throwBackCrown = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(blanketW, 3.2, backFrameT + 5, 3, 1.4)),
      throwMat
    );
    throwBackCrown.position.set(blanketX, legH + 2 + backFrameH + 1.0, -d / 2 + backFrameT / 2);
    throwBackCrown.castShadow = true;

    const throwRearFall = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(blanketW - 2, 52, 3.2, 3, 1.4)),
      throwMat
    );
    throwRearFall.position.set(blanketX, legH + 2 + backFrameH - 25, -d / 2 - 1.2);
    throwRearFall.rotation.x = 0.04;
    throwRearFall.castShadow = true;

    const throwInnerFall = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(blanketW - 4, 22, 2.8, 2, 1.2)),
      throwMat
    );
    throwInnerFall.position.set(blanketX, legH + 2 + backFrameH - 10, -d / 2 + backFrameT + 1.2);
    backGroup.add(throwBackCrown, throwRearFall, throwInnerFall);

    const tasselGeo = this.track(new THREE.CapsuleGeometry(0.95, 5.4, 3, 6));
    const tasselMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#faf3e8', roughness: 0.9 })
    );
    for (let t = -4; t <= 4; t++) {
      const tassel = new THREE.Mesh(tasselGeo, tasselMat);
      tassel.position.set(blanketX + t * 5.8, legH + 2 + backFrameH - 52.5, -d / 2 - 2.0);
      tassel.rotation.x = 0.08;
      backGroup.add(tassel);
    }

    const bounds = { x: obs.x, y: obs.y, w: obs.w, h: obs.h + backExtra };
    this.photo?.replace('Sofa', g, upholsteryStart, model => {
      this.occlusionFader.addBox(model, bounds, 100, { minAlpha: 0.42 });
    });
    this.root.add(g);
    this.occlusionFader.addBox(g, bounds, 100, { minAlpha: 0.42 });
  }

  // --- A2. Mid-Century Danish Walnut & Oatmeal-Bouclé Accent Lounge Armchairs (156 x 140, Seat Y = 46) ---
  private buildAccentArmchair(
    obs: RectObstacle,
    side: 'left' | 'right',
    surfY: number,
    fabricBump: THREE.Texture
  ): void {
    const isLeft = side === 'left';
    const backExtra = 32; // Backrest collider strip along outer X edge
    const chairW = obs.h; // 156 width across seat (along world Z)
    const chairD = obs.w + backExtra; // 140 depth front-to-back (along world X)
    const cx = isLeft ? obs.x - backExtra + chairD / 2 : obs.x + chairD / 2;
    const cz = obs.y + chairW / 2;
    const seatTopY = (obs.surfaceHeight ?? 46) - surfY;

    const g = new THREE.Group();
    g.position.set(cx, surfY, cz);
    // Built facing +Z in local coords; left chair rotates +90° (faces East), right rotates -90° (faces West)
    g.rotation.y = isLeft ? Math.PI / 2 : -Math.PI / 2;

    const frameFabricMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#c2ad91',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 1.0 }),
        roughness: 0.85,
        sheen: 0.78,
        sheenRoughness: 0.52,
        sheenColor: new THREE.Color('#fff5e6'),
      })
    );
    const cushionMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#e0cfb6',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 1.1 }),
        roughness: 0.8,
        sheen: 0.9,
        sheenRoughness: 0.46,
        sheenColor: new THREE.Color('#fffaf2'),
      })
    );
    const pipingMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#9c866b', roughness: 0.78 })
    );

    // 1. Splayed Mid-Century Walnut Legs + Exposed Walnut Cradle Base Frame
    const legH = 14;
    this.addTaperedLegs(g, chairW, chairD, legH, 13, 13, 3.3, 1.95);

    const cradle = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(chairW - 6, 4.8, chairD - 6, 2, 1.4)),
      this.walnutMat
    );
    cradle.position.y = legH + 2.0;
    cradle.castShadow = true;
    g.add(cradle);

    // 2. Upholstered seat deck
    const deckH = 10.5;
    const deck = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(chairW - 4, deckH, chairD - 4, 3, 3.2)),
      frameFabricMat
    );
    deck.position.y = legH + 2.0 + deckH / 2;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    const upholsteryStart = g.children.length;
    // 3. Tall Structural High-Back Frame along local -Z (inside backExtra = 32 collider; top Y ≈ 104 vs 64px armrests!)
    const backFrameT = 18;
    const backFrameH = 88;
    const backFrame = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(chairW - 2, backFrameH, backFrameT, 3, 5.4)),
      frameFabricMat
    );
    backFrame.position.set(0, legH + 2 + backFrameH / 2, -chairD / 2 + backFrameT / 2);
    backFrame.castShadow = true;
    backFrame.receiveShadow = true;
    g.add(backFrame);

    // Sculpted Mid-Century Walnut Armrests capping upholstered side panels
    const armW = 18;
    const armH = 44;
    const armPanelGeo = this.track(
      new RoundedBoxGeometry(armW - 2, armH, chairD - 8, 3, 4.6)
    );
    const armCapGeo = this.track(
      new RoundedBoxGeometry(armW + 2, 4.6, chairD - 2, 3, 2.0)
    );
    for (const sx of [-1, 1]) {
      const ax = sx * (chairW / 2 - armW / 2);
      const panel = new THREE.Mesh(armPanelGeo, frameFabricMat);
      panel.position.set(ax, legH + 2 + armH / 2, 0);
      panel.castShadow = true;
      panel.receiveShadow = true;

      const woodCap = new THREE.Mesh(armCapGeo, this.walnutMat);
      woodCap.position.set(ax, legH + 2 + armH + 1.5, 0.5);
      woodCap.castShadow = true;
      woodCap.receiveShadow = true;
      g.add(panel, woodCap);
    }

    // 4. Wide Plump Single-Bench Seat Cushion (exact walkable flat top at world Y = 46.0!)
    const innerSpan = chairW - armW * 2; // 120 wide cozy club seat
    const seatD = chairD - backExtra + 3; // ~111 deep
    const seatH = 19;
    const seatY = seatTopY - seatH / 2;
    const seatZ = backExtra / 2 - 1;

    const seat = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(innerSpan - 2, seatH, seatD, 4, 5.8)),
      cushionMat
    );
    seat.position.set(0, seatY, seatZ);
    seat.castShadow = true;
    seat.receiveShadow = true;
    g.add(seat);

    const welt = new THREE.Mesh(
      this.track(new THREE.CapsuleGeometry(1.05, innerSpan - 12, 4, 8)),
      pipingMat
    );
    welt.rotation.z = Math.PI / 2;
    welt.position.set(0, seatTopY - 1.5, seatZ + seatD / 2 - 1.5);
    g.add(welt);

    // 5. Tall Plush Reclined Button-Tufted Back Cushion (tucked cleanly behind backrest collider!)
    const backCushH = 60;
    const backCush = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(innerSpan - 4, backCushH, 15.0, 4, 5.2)),
      cushionMat
    );
    backCush.position.set(0, seatTopY + 26, -chairD / 2 + backFrameT + 3.8);
    backCush.rotation.x = -0.09;
    backCush.castShadow = true;
    backCush.receiveShadow = true;
    g.add(backCush);

    const tuftBtnGeo = this.track(new THREE.SphereGeometry(2.0, 8, 6));
    for (const tx of [-24, 24]) {
      const btn = new THREE.Mesh(tuftBtnGeo, pipingMat);
      btn.scale.set(1, 1, 0.45);
      btn.position.set(tx, seatTopY + 28, -chairD / 2 + backFrameT + 11.4);
      g.add(btn);
    }

    // 6. Accent Throw Pillow tucked snugly into the rear-north corner clear of cat collision arcs
    const pillowMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: isLeft ? (this.photo ? '#b46d51' : '#cf6a4c') : '#e2a83e',
        ...(this.photo?.linen ?? { bumpMap: fabricBump, bumpScale: 0.75 }),
        roughness: 0.8,
        sheen: 0.8,
        sheenColor: new THREE.Color('#fff2dc'),
      })
    );
    // North corner in local coords: +X for left chair (rot +PI/2), -X for right chair (rot -PI/2)
    const northLocalSign = isLeft ? 1 : -1;
    const pillow = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(25, 25, 8.5, 4, 3.8)),
      pillowMat
    );
    pillow.position.set(
      northLocalSign * (innerSpan / 2 - 13.5),
      seatTopY + 13.5,
      -chairD / 2 + backExtra - 1.5
    );
    pillow.rotation.set(-0.18, -northLocalSign * 0.68, -northLocalSign * 0.08);
    pillow.castShadow = true;
    pillow.receiveShadow = true;
    g.add(pillow);

    this.photo?.replace('Chair', g, upholsteryStart, model => {
      if (!isLeft) model.scale.x = -1;
      this.occlusionFader.addBox(model, obs, 102, { minAlpha: 0.42 });
    });

    // 7. Sleek Brushed-Brass Standing Reading Floor Lamp tucked behind the NW backrest corner of left armchair
    if (isLeft) {
      const flX = chairW / 2 - 14; // World north corner inside backrest footprint
      const flZ = -chairD / 2 + 11;
      const flBase = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(10.5, 11.5, 2.2, 18)),
        this.brassMat
      );
      flBase.position.set(flX, 1.1, flZ);
      const flPole = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.4, 1.7, 158, 10)),
        this.brassMat
      );
      flPole.position.set(flX, 80, flZ);
      flPole.castShadow = true;
      const flArm = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.1, 1.1, 24, 8)),
        this.brassMat
      );
      flArm.position.set(flX - 8, 161, flZ + 8);
      flArm.rotation.z = 1.05;
      flArm.rotation.y = -0.6;
      const flShade = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(12.5, 17, 20, 20)),
        this.track(
          new THREE.MeshStandardMaterial({
            color: '#fff5e0',
            emissive: '#ffbc63',
            emissiveIntensity: 0.85,
            roughness: 0.65,
          })
        )
      );
      flShade.position.set(flX - 15, 156, flZ + 15);
      flShade.castShadow = true;
      g.add(flBase, flPole, flArm, flShade);
    }

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, side === 'right' ? 166 : 96, { minAlpha: 0.42 });
  }

  // --- B. Giant Solid Oak & Tempered-Glass Coffee Table (312 x 158, Exact Top Y = 50) ---
  private buildCoffeeTable(obs: RectObstacle, surfY: number): void {
    const w = obs.w; // 312
    const d = obs.h; // 158
    const targetTopY = obs.surfaceHeight ?? 50;
    const H = targetTopY - surfY; // exact top flush at world Y = 50!
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    // 1. 4 sturdy splayed white-oak legs + lower magazine rack frame
    const legGeo = this.track(new THREE.CylinderGeometry(4.2, 2.5, H - 2, 12));
    const hx = w / 2 - 16;
    const hz = d / 2 - 14;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, this.whiteOakMat);
        leg.position.set(sx * hx, (H - 2) / 2, sz * hz);
        leg.rotation.set(sz * 0.06, 0, -sx * 0.06);
        leg.castShadow = true;
        g.add(leg);
      }
    }

    // Slatted lower magazine shelf (Y = 16) visible through the tempered-glass top!
    const shelfY = 16;
    for (const sz of [-1, 1]) {
      const stretcher = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w - 30, 3.4, 4.4, 1, 0.8)),
        this.whiteOakMat
      );
      stretcher.position.set(0, shelfY, sz * (hz - 2));
      g.add(stretcher);
    }
    const slatGeo = this.track(new RoundedBoxGeometry(w - 36, 2.0, 5.4, 1, 0.5));
    for (let zOff = -hz + 10; zOff <= hz - 10; zOff += 12.5) {
      const slat = new THREE.Mesh(slatGeo, this.whiteOakMat);
      slat.position.set(0, shelfY + 1.0, zOff);
      slat.receiveShadow = true;
      g.add(slat);
    }

    // Magazines & woven rattan basket tucked cleanly on the LOWER shelf (out of cats' way on top!)
    const shelfStart = g.children.length;
    const mag1 = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(44, 3.4, 32, 1, 0.5)),
      this.track(new THREE.MeshStandardMaterial({ color: '#dfd6c7', roughness: 0.45 }))
    );
    mag1.position.set(-56, shelfY + 3.2, 4);
    mag1.rotation.y = 0.14;
    const mag2 = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(40, 2.8, 30, 1, 0.5)),
      this.track(new THREE.MeshStandardMaterial({ color: '#c86a51', roughness: 0.4 }))
    );
    mag2.position.set(-52, shelfY + 6.0, 2);
    mag2.rotation.y = -0.08;

    const lowBasket = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(56, 17, 40, 2, 2.6)),
      this.track(new THREE.MeshStandardMaterial({ color: '#c49a62', roughness: 0.82 }))
    );
    lowBasket.position.set(60, shelfY + 9.8, 0);
    lowBasket.castShadow = true;
    g.add(mag1, mag2, lowBasket);
    this.photo?.replace('Shelf', g, shelfStart, model => model.position.y = shelfY + 2);

    const railsStart = g.children.length;
    // 2. Beveled Solid White-Oak Tabletop Frame + Clear Recessed Tempered-Glass Deck (top at H)
    const rimW = 22;
    const glassW = w - rimW * 2; // 268
    const glassD = d - rimW * 2; // 114
    const railH = 5.6;
    const topY = H - railH / 2;

    for (const sz of [-1, 1]) {
      const longRail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w, railH, rimW, 2, 1.8)),
        this.whiteOakMat
      );
      longRail.position.set(0, topY, sz * (d / 2 - rimW / 2));
      longRail.castShadow = true;
      longRail.receiveShadow = true;
      g.add(longRail);
    }
    for (const sx of [-1, 1]) {
      const shortRail = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(rimW, railH, glassD + 1, 2, 1.8)),
        this.whiteOakMat
      );
      shortRail.position.set(sx * (w / 2 - rimW / 2), topY, 0);
      shortRail.castShadow = true;
      shortRail.receiveShadow = true;
      g.add(shortRail);
    }

    this.photo?.replace('Rails', g, railsStart, model => model.position.y = H);
    if (this.photo) {
      this.glassTop.setFromCenterAndSize(
        new THREE.Vector3(g.position.x, targetTopY, g.position.z),
        new THREE.Vector3(glassW, .46, glassD)
      );
    }
    const glassPanel = new THREE.Mesh(
      this.track(this.photo ? new RoundedBoxGeometry(glassW + 1, 2.4, glassD + 1, 2, .92)
        : new THREE.BoxGeometry(glassW + 1, 2.4, glassD + 1)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: this.photo ? '#a6c5bc' : '#dcefe9',
          roughness: 0.08,
          metalness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          transparent: true,
          opacity: this.photo ? 0.26 : 0.56,
          envMapIntensity: this.photo ? 1.55 : 1.25,
        })
      )
    );
    glassPanel.position.set(0, H - 1.2, 0);
    glassPanel.receiveShadow = true;
    g.add(glassPanel);

    // Tabletop stays clean of static mugs/remotes so every cup, mug, and TV remote
    // placed on the table is unambiguously interactive and pushable!

    this.root.add(g);
  }

  // --- C. Mid-Century Walnut Media Console & Giant 75" Smart TV (368 x 74, H = 72 + TV to 204) ---
  private buildMediaCabinet(obs: RectObstacle): void {
    const w = obs.w; // 368
    const d = obs.h; // 74
    const H = 72;
    const legH = 16;
    const bodyH = H - legH; // 56
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, 0, obs.y + d / 2);

    this.addTaperedLegs(g, w, d, legH, 18, 11, 3.4, 1.9);

    const midLeg = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(2.8, 1.8, legH, 8)),
      this.walnutMat
    );
    midLeg.position.set(0, legH / 2, 0);
    g.add(midLeg);

    const consoleStart = g.children.length;
    // Main walnut credenza case (Y = 16..72)
    const carcase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, bodyH, d, 3, 2.8)),
      this.walnutMat
    );
    carcase.position.y = legH + bodyH / 2;
    carcase.castShadow = true;
    carcase.receiveShadow = true;
    g.add(carcase);

    // Dark recessed open center media bay on front (+Z) face + walnut shelf
    const bayW = 116;
    const bayH = bodyH - 8;
    const darkBayMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#1e130c', roughness: 0.85 })
    );
    const bayRecess = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(bayW, bayH, 4)),
      darkBayMat
    );
    bayRecess.position.set(0, legH + bodyH / 2, d / 2 - 1.2);
    const midShelf = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(bayW - 1, 2.8, 6)),
      this.walnutMat
    );
    midShelf.position.set(0, legH + bodyH / 2, d / 2 - 0.8);
    g.add(bayRecess, midShelf);

    // Game console with glowing cyan LED strip in open media bay
    const consoleBox = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(46, 8.6, 12, 2, 1.2)),
      this.track(new THREE.MeshStandardMaterial({ color: '#f0eee9', roughness: 0.32 }))
    );
    consoleBox.position.set(-18, legH + bodyH / 2 + 6.2, d / 2 - 1.5);
    const consoleCore = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(44, 5.0, 12.6)),
      this.track(new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.35 }))
    );
    consoleCore.position.copy(consoleBox.position);
    const consoleLed = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(24, 1.2, 13.0)),
      this.track(new THREE.MeshBasicMaterial({ color: '#5ce1e6' }))
    );
    consoleLed.position.set(-18, legH + bodyH / 2 + 7.6, d / 2 - 1.5);
    g.add(consoleBox, consoleCore, consoleLed);

    // Left & Right Slatted Tambour Walnut Doors
    const doorW = (w - bayW - 18) / 2;
    const slatGeo = this.track(new RoundedBoxGeometry(4.2, bayH, 2.4, 1, 0.7));
    for (const side of [-1, 1]) {
      const doorCx = side * (bayW / 2 + 5 + doorW / 2);
      const backer = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(doorW, bayH)),
        darkBayMat
      );
      backer.position.set(doorCx, legH + bodyH / 2, d / 2 + 0.15);
      g.add(backer);

      const nSlats = 18;
      for (let s = 0; s < nSlats; s++) {
        const sx = doorCx - doorW / 2 + 3.6 + (s / (nSlats - 1)) * (doorW - 7.2);
        const slat = new THREE.Mesh(slatGeo, this.whiteOakMat);
        slat.position.set(sx, legH + bodyH / 2, d / 2 + 0.7);
        g.add(slat);
      }

      const pull = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(2.6, 18, 3.2, 1, 0.6)),
        this.brassMat
      );
      pull.position.set(
        doorCx - side * (doorW / 2 - 8),
        legH + bodyH / 2,
        d / 2 + 2.2
      );
      g.add(pull);
    }

    this.photo?.replace('Console', g, consoleStart);

    // --- 75-Inch Ultra-Thin Bezel 4K Smart TV on Top of Media Console (w = 212, h = 118, top Y = 202!) ---
    const tvW = 212;
    const tvH = 118;
    const tvZ = -6;
    const standBase = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(74, 2.4, 28, 2, 0.8)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#3a3d42',
          roughness: 0.28,
          metalness: 0.75,
        })
      )
    );
    standBase.position.set(0, H + 1.2, tvZ);
    const standNeck = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(20, 12, 5.4, 1, 0.8)),
      standBase.material
    );
    standNeck.position.set(0, H + 7.0, tvZ - 2);

    const tvBezel = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(tvW, tvH, 4.0, 2, 1.0)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#191b1f',
          roughness: 0.3,
          metalness: 0.5,
        })
      )
    );
    tvBezel.position.set(0, H + 11 + tvH / 2, tvZ);
    tvBezel.castShadow = true;

    const tvScreenTex = this.photo?.picture('television') ?? this.track(makeTvScreenTexture());
    const tvScreen = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(tvW - 5.2, tvH - 5.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          map: tvScreenTex,
          emissiveMap: tvScreenTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: this.photo ? 0.94 : 0.44,
          roughness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
        })
      )
    );
    tvScreen.position.set(0, H + 11 + tvH / 2, tvZ + 2.1);
    g.add(standBase, standNeck, tvBezel, tvScreen);

    // Sleek acoustic-fabric Dolby Soundbar in front of TV stand
    const soundbar = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(132, 7.6, 11, 2, 1.8)),
      this.track(new THREE.MeshStandardMaterial({ color: '#26282e', roughness: 0.72 }))
    );
    soundbar.position.set(0, H + 3.8, tvZ + 23);
    soundbar.castShadow = true;
    g.add(soundbar);

    const vaseStart = g.children.length;
    // Left of TV: Tall ribbed ceramic vase with fluffy dried pampas stems
    const vase = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(8.2, 11.2, 30, 16)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#f2eadc',
          roughness: 0.32,
          clearcoat: 0.5,
        })
      )
    );
    vase.position.set(-144, H + 15, 3);
    vase.castShadow = true;
    g.add(vase);

    const plumeMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#e6d4b8', roughness: 0.92 })
    );
    for (const [ang, tilt, hAdd] of [
      [-0.22, -0.18, 38],
      [0.05, 0.12, 46],
      [0.25, 0.22, 34],
    ]) {
      const stem = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.6, 0.7, hAdd, 6)),
        this.walnutMat
      );
      stem.position.set(-144 + tilt * 18, H + 30 + hAdd / 2, 3 + ang * 8);
      stem.rotation.z = -tilt;
      const plume = new THREE.Mesh(
        this.track(new THREE.CapsuleGeometry(3.4, 18, 5, 10)),
        plumeMat
      );
      plume.position.set(-144 + tilt * 30, H + 32 + hAdd, 3 + ang * 10);
      plume.rotation.z = -tilt * 1.2;
      g.add(stem, plume);
    }

    this.photo?.replace('Vase', g, vaseStart, model => model.position.set(-144, H, 3));

    // Right of TV: Lush Trailing Pothos houseplant in matte sage ceramic pot
    this.addLushHouseplant(g, 142, H, 5, '#4c7c73', 1.48, true);

    this.root.add(g);
  }

  // --- D. Walnut Accent End Tables with Glowing Ceramic & Linen Table Lamps (72 x 72, H = 52, Lamp to 92) ---
  private buildSideTable(
    obs: RectObstacle,
    lampBaseHex: string,
    surfY: number,
    sideSign: -1 | 1
  ): void {
    const w = obs.w; // 72
    const d = obs.h; // 72
    const H = 52;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    this.addTaperedLegs(g, w, d, H - 3, 9, 9, 2.5, 1.45);

    const topSlab = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, 4.6, d, 3, 2.2)),
      this.walnutMat
    );
    topSlab.position.y = H - 2.3;
    topSlab.castShadow = true;
    topSlab.receiveShadow = true;

    const lowerShelf = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 16, 2.4, d - 16, 2, 1.0)),
      this.walnutMat
    );
    lowerShelf.position.y = 16;
    lowerShelf.receiveShadow = true;
    g.add(topSlab, lowerShelf);

    // Stacked books on lower shelf
    const shelfBook = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(30, 4.6, 22, 1, 0.6)),
      this.track(new THREE.MeshStandardMaterial({ color: '#d89b44', roughness: 0.5 }))
    );
    shelfBook.position.set(0, 19.5, 0);
    shelfBook.rotation.y = sideSign * -0.2;
    g.add(shelfBook);

    // Turned Ceramic Table Lamp + Glowing Pleated Linen Drum Shade (Y = 52..92)
    // Lamp sits slightly toward outer edge, coaster & tumbler sit cleanly toward the sofa arm!
    const lampX = sideSign * 4;
    const coasterX = -sideSign * 16;

    const lampBase = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(9.8, 16, 14)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: lampBaseHex,
          roughness: 0.24,
          clearcoat: 0.82,
        })
      )
    );
    lampBase.scale.set(1, 1.2, 1);
    lampBase.position.set(lampX, H + 10.5, 4);
    lampBase.castShadow = true;

    const lampNeck = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(1.4, 1.9, 8, 10)),
      this.brassMat
    );
    lampNeck.position.set(lampX, H + 22, 4);

    const lampShade = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(12.2, 16.4, 18.0, 22)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff3db',
          emissive: '#ffba5c',
          emissiveIntensity: 0.92,
          roughness: 0.68,
        })
      )
    );
    lampShade.position.set(lampX, H + 31.0, 4);
    lampShade.castShadow = true;

    const haloMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const lampHalo = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(58, 58)),
      haloMat
    );
    lampHalo.rotation.x = -Math.PI / 2;
    lampHalo.position.set(lampX, H + 0.4, 4);
    this.lampGlows.push({ mat: haloMat, baseOpacity: 0.36, seed: obs.x * 0.05 });

    // Small brass coaster + water tumbler beside the lamp (toward front/sofa side)
    const coaster = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.0, 5.0, 0.8, 12)),
      this.brassMat
    );
    coaster.position.set(coasterX, H + 0.4, -14);
    const glass = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.8, 3.2, 9.2, 14)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#d6eff7',
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.55,
        })
      )
    );
    glass.position.set(coasterX, H + 5.0, -14);

    const lampStart = g.children.length;
    g.add(lampBase, lampNeck, lampShade);
    this.photo?.replace('Lamp', g, lampStart, model => {
      model.position.set(lampX, H, 4);
      this.occlusionFader.addBox(model, obs, 93);
    });
    g.add(lampHalo, coaster, glass);
    if (this.photo) {
      const bulb = new THREE.PointLight(0xffb15e, 1850, 125, 2);
      bulb.position.set(lampX, H + 30, 4);
      g.add(bulb);
    }
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 92);
  }

  // --- E. Left-Wall Cane-Webbing Vinyl Record Sideboard (Flush at X = 28, Facing East +X, H = 66) ---
  private buildWallVinylSideboard(
    obs: RectObstacle,
    cane: { map: THREE.Texture; bumpMap: THREE.Texture }
  ): void {
    // Built in local coords with length along local X (obs.h = 176) and depth along local Z (obs.w = 74),
    // then rotated +90° around Y so the cane doors face East (+X) into the living room!
    const L = obs.h; // 176
    const D = obs.w; // 74
    const H = 66;
    const legH = 14;
    const bodyH = H - legH; // 52
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);
    g.rotation.y = Math.PI / 2;

    this.addTaperedLegs(g, L, D, legH, 14, 11, 3.0, 1.7);

    const body = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(L, bodyH, D, 3, 2.6)),
      this.walnutMat
    );
    body.position.y = legH + bodyH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const caneMat = this.track(
      new THREE.MeshStandardMaterial({
        map: cane.map,
        bumpMap: cane.bumpMap,
        bumpScale: 1.2,
        roughness: 0.62,
      })
    );

    // Three woven rattan/cane inset doors framed by beveled white-oak stiles/rails
    const nDoors = 3;
    const doorGap = 4.5;
    const doorW = (L - 16 - doorGap * (nDoors - 1)) / nDoors;
    const doorH = bodyH - 10;
    const doorCy = legH + bodyH / 2;
    const frameBarW = 4.2;
    for (let i = 0; i < nDoors; i++) {
      const dx = -L / 2 + 8 + doorW / 2 + i * (doorW + doorGap);
      const canePanel = new THREE.Mesh(
        this.track(
          new THREE.PlaneGeometry(
            doorW - frameBarW * 2 + 1,
            doorH - frameBarW * 2 + 1
          )
        ),
        caneMat
      );
      canePanel.position.set(dx, doorCy, D / 2 + 0.65);
      g.add(canePanel);

      for (const sy of [-1, 1]) {
        const hRail = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(doorW, frameBarW, 1.5, 1, 0.4)),
          this.whiteOakMat
        );
        hRail.position.set(dx, doorCy + sy * (doorH / 2 - frameBarW / 2), D / 2 + 0.8);
        g.add(hRail);
      }
      for (const sx of [-1, 1]) {
        const vStile = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(frameBarW, doorH - frameBarW * 2, 1.5, 1, 0.4)),
          this.whiteOakMat
        );
        vStile.position.set(dx + sx * (doorW / 2 - frameBarW / 2), doorCy, D / 2 + 0.8);
        g.add(vStile);
      }

      const knob = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.9, 1.9, 2.6, 10)),
        this.brassMat
      );
      knob.rotation.x = Math.PI / 2;
      knob.position.set(
        dx + (i === 1 ? -doorW / 2 + 4 : i === 0 ? doorW / 2 - 4 : -doorW / 2 + 4),
        doorCy,
        D / 2 + 2.0
      );
      g.add(knob);
    }

    // --- Curated Tabletop (cleanly below the Left Wall gallery frames at Y = 111 & brass sconce at Y = 162) ---
    // 1. Center spinning vinyl turntable (aligned right beneath the warm brass wall sconce!)
    const ttGroup = new THREE.Group();
    ttGroup.position.set(0, H, 4);
    const plinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(48, 7.0, 42, 2, 1.2)),
      this.whiteOakMat
    );
    plinth.position.y = 3.5;
    plinth.castShadow = true;

    const platter = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(16.0, 16.4, 1.5, 24)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#cfd4da',
          roughness: 0.25,
          metalness: 0.85,
        })
      )
    );
    platter.position.set(-2.5, 7.6, 0);

    const discPivot = new THREE.Group();
    discPivot.position.set(-2.5, 8.5, 0);
    const vinyl = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(15.2, 15.2, 0.6, 28)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#141518',
          roughness: 0.16,
          clearcoat: 0.9,
        })
      )
    );
    const label = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.0, 5.0, 0.75, 16)),
      this.track(new THREE.MeshStandardMaterial({ color: '#e06448', roughness: 0.4 }))
    );
    const labelDot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.9, 0.9, 1.0, 8)),
      this.brassMat
    );
    discPivot.add(vinyl, label, labelDot);
    this.turntableDisc = discPivot;
    ttGroup.add(plinth, platter, discPivot);
    this.photo?.replace('Tonearm', ttGroup, ttGroup.children.length, model => {
      this.occlusionFader.addBox(model, obs, H + 14);
    });
    g.add(ttGroup);

    // 2. Upright LP vinyl record sleeves at North end (local +X -> world -Z, top Y = 100 < art Y = 111)
    const sleeveColors = ['#d96b43', '#2e6f67', '#e3ad46', '#3d4c63', '#ebe0cf'];
    sleeveColors.forEach((col, i) => {
      const sleeve = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(2.2, 34, 34, 1, 0.3)),
        this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 }))
      );
      sleeve.position.set(44 + i * 5.4, H + 17.0, -4);
      sleeve.rotation.z = -0.08 - i * 0.015;
      sleeve.castShadow = true;
      g.add(sleeve);
    });

    // 3. Lush trailing pothos houseplant + celadon ceramic vessel at South end (local -X -> world +Z)
    this.addLushHouseplant(g, -58, H, 6, '#efe7da', 1.22, true);
    const celadonVessel = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(9.2, 16, 12)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#88b3a2',
          roughness: 0.2,
          clearcoat: 0.88,
        })
      )
    );
    celadonVessel.scale.set(1, 0.88, 1);
    celadonVessel.position.set(-36, H + 8.5, -12);
    celadonVessel.castShadow = true;
    g.add(celadonVessel);

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 112);
  }

  // --- G. Deluxe Multi-Story Sherpa & Sisal Cat Condo Tower (NW Corner: 98 x 88, H = 146) ---
  private buildMultiStoryCatTree(
    obs: RectObstacle,
    fabricBump: THREE.Texture,
    sisal: { map: THREE.Texture; bumpMap: THREE.Texture }
  ): void {
    const w = 98;
    const d = 88;
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);
    g.scale.set(obs.w / w, 1.24, obs.h / d);

    const sherpaMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ebe0d0',
        bumpMap: fabricBump,
        bumpScale: 1.4,
        roughness: 0.9,
        sheen: 0.85,
        sheenRoughness: 0.55,
        sheenColor: new THREE.Color('#fffaf2'),
      })
    );
    const taupeTrimMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#917f6e',
        bumpMap: fabricBump,
        bumpScale: 1.1,
        roughness: 0.88,
        sheen: 0.72,
      })
    );
    const sisalMat = this.track(
      new THREE.MeshStandardMaterial({
        map: sisal.map,
        bumpMap: sisal.bumpMap,
        bumpScale: 2.2,
        roughness: 0.88,
      })
    );
    const darkInsideMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b2119', roughness: 0.95 })
    );

    // 1. Heavy sturdy 96 x 86 base plate (Y = 0..9)
    const base = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, 9, d - 2, 3, 3.2)),
      taupeTrimMat
    );
    base.position.y = 4.5;
    base.castShadow = true;
    base.receiveShadow = true;
    const basePad = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 10, 2.4, d - 10, 2, 1.0)),
      sherpaMat
    );
    basePad.position.y = 9.4;
    g.add(base, basePad);

    // 2. Level 1 Plush Cat Condo House (52 x 44 x 48, Y = 9..53) with cat-sized arched doorway!
    const condoX = -15;
    const condoZ = -10;
    const condo = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(52, 44, 48, 3, 4.2)),
      sherpaMat
    );
    condo.position.set(condoX, 31, condoZ);
    condo.castShadow = true;
    condo.receiveShadow = true;

    const doorHoleRect = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(26, 19)),
      darkInsideMat
    );
    doorHoleRect.position.set(condoX, 21, condoZ + 24.2);
    const doorHoleArch = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(13, 18, 0, Math.PI)),
      darkInsideMat
    );
    doorHoleArch.position.set(condoX, 30.5, condoZ + 24.2);
    g.add(condo, doorHoleRect, doorHoleArch);

    // Angled sisal scratching ramp leaning from front-right floor up to condo roof!
    const ramp = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(25, 4.6, 54, 2, 1.4)),
      this.whiteOakMat
    );
    ramp.position.set(25, 26, 18);
    ramp.rotation.x = 0.62;
    ramp.castShadow = true;
    const rampSisal = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(19, 1.8, 45, 1, 0.6)),
      sisalMat
    );
    rampSisal.position.set(25, 27.6, 17.5);
    rampSisal.rotation.x = 0.62;
    g.add(ramp, rampSisal);

    // 3. Three Thick Wound-Sisal Scratching Columns rising to Y = 136
    const postSpecs: [number, number, number, number, number][] = [
      [21, 9, 60, -14, 9.2], // Rear-right post to Level 2 (Y = 9..69)
      [-18, 53, 52, -12, 8.8], // Above condo to Level 3 (Y = 53..105)
      [8, 69, 66, -6, 9.5], // Central tall column to Top Donut Bed (Y = 69..135)
    ];
    for (const [px, y0, ph, pz, pr] of postSpecs) {
      const post = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(pr, pr, ph, 20)),
        sisalMat
      );
      post.position.set(px, y0 + ph / 2, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }

    // 4. Level 2 Lounging Platform (Y = 69) + Cozy Slung Sherpa Basket Hammock!
    const plat2 = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(58, 6.5, 52, 3, 2.8)),
      taupeTrimMat
    );
    plat2.position.set(14, 69, -6);
    plat2.castShadow = true;
    plat2.receiveShadow = true;
    g.add(plat2);

    const hammockRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(19.5, 2.4, 10, 24)),
      this.brassMat
    );
    hammockRim.rotation.x = Math.PI / 2;
    hammockRim.position.set(-22, 69, 19);
    const hammockBowl = new THREE.Mesh(
      this.track(
        new THREE.SphereGeometry(19.3, 18, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5)
      ),
      sherpaMat
    );
    hammockBowl.position.set(-22, 69, 19);
    hammockBowl.castShadow = true;
    g.add(hammockRim, hammockBowl);

    // 5. Level 3 Observation Perch (Y = 105)
    const plat3 = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(52, 6.2, 46, 3, 2.6)),
      sherpaMat
    );
    plat3.position.set(-16, 105, -10);
    plat3.castShadow = true;
    plat3.receiveShadow = true;
    g.add(plat3);

    // 6. Top Oversized Cuddle Donut Lounger Bed (Y = 138, outer diameter 62cm!)
    const bedY = 138;
    const bedR = 23.5; // outer diameter = 2 * (23.5 + 7.2) = 61.4 cm!
    const bedBase = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(bedR + 2, bedR + 2, 5.0, 24)),
      taupeTrimMat
    );
    bedBase.position.set(8, bedY - 2.8, -6);

    const donutRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(bedR, 7.2, 16, 30)),
      sherpaMat
    );
    donutRim.rotation.x = Math.PI / 2;
    donutRim.scale.set(1, 1, 0.84);
    donutRim.position.set(8, bedY + 1, -6);
    donutRim.castShadow = true;
    donutRim.receiveShadow = true;

    const donutCushion = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(bedR * 0.88, 18, 12)),
      taupeTrimMat
    );
    donutCushion.scale.set(1, 0.28, 1);
    donutCushion.position.set(8, bedY - 0.5, -6);
    g.add(bedBase, donutRim, donutCushion);

    this.photo?.replace('Tower', g, 0, model => this.occlusionFader.addBox(model, obs, 182));

    // 7. Two Animated Dangling Elastic-Cord Cat Toys
    const cordMat = this.track(new THREE.MeshBasicMaterial({ color: '#f5efe6' }));
    for (const [tx, ty, tz, cordLen, col, seed] of [
      [8 + bedR + 3, bedY - 2, -2, 26, '#e06b53', 1.1],
      [-16, 102, 11, 22, '#558b84', 3.7],
    ] as [number, number, number, number, string, number][]) {
      const pivot = new THREE.Group();
      pivot.position.set(tx, ty, tz);
      const cord = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.6, 0.6, cordLen, 6)),
        cordMat
      );
      cord.position.y = -cordLen / 2;
      const toyBall = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(5.6, 12, 10)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: col,
            roughness: 0.86,
            sheen: 0.9,
          })
        )
      );
      toyBall.scale.set(1, 1.25, 1);
      toyBall.position.y = -cordLen - 2.8;
      toyBall.castShadow = true;
      pivot.add(cord, toyBall);
      g.add(pivot);
      this.pomPoms.push({ pivot, seed });
    }

    this.root.add(g);
  }

  // --- H. Tall Walnut Display Bookcase & Floor Monstera (NE Corner: 120 x 108, H = 236) ---
  private buildBookcaseAndMonstera(obs: RectObstacle): void {
    const w = 98;
    const d = 88;
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);
    g.scale.set(obs.w / w, 1.22, obs.h / d);

    // 1. Tall Walnut Bookcase matching interior door header height (w = 88, d = 46, H = 194!)
    const bcW = 88;
    const bcD = 46;
    const bcH = 194;
    const bcZ = -d / 2 + bcD / 2 + 2;
    const legH = 12;

    const bcGroup = new THREE.Group();
    bcGroup.position.set(3, 0, bcZ);
    this.addTaperedLegs(bcGroup, bcW, bcD, legH, 9, 8, 2.5, 1.5);

    // Lower closed cabinet (Y = 12..66)
    const lowH = 54;
    const lowBox = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(bcW, lowH, bcD, 2, 2.2)),
      this.walnutMat
    );
    lowBox.position.y = legH + lowH / 2;
    lowBox.castShadow = true;
    lowBox.receiveShadow = true;
    bcGroup.add(lowBox);

    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(bcW / 2 - 4.5, lowH - 6, 1.5, 1, 0.5)),
        this.darkWalnutMat
      );
      door.position.set(side * (bcW / 4 - 0.5), legH + lowH / 2, bcD / 2 + 0.35);
      const knob = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(1.9, 10, 8)),
        this.brassMat
      );
      knob.position.set(side * 6.0, legH + lowH / 2, bcD / 2 + 2.0);
      bcGroup.add(door, knob);
    }

    // Upper open 4-tier bookcase frame (Y = 66..194)
    const upH = bcH - (legH + lowH); // 128
    const sidePanelGeo = this.track(new RoundedBoxGeometry(4.2, upH, bcD - 2, 1, 0.8));
    for (const side of [-1, 1]) {
      const sp = new THREE.Mesh(sidePanelGeo, this.walnutMat);
      sp.position.set(side * (bcW / 2 - 2.1), legH + lowH + upH / 2, 0);
      sp.castShadow = true;
      bcGroup.add(sp);
    }
    const backPanel = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(bcW - 4, upH, 2.6)),
      this.darkWalnutMat
    );
    backPanel.position.set(0, legH + lowH + upH / 2, -bcD / 2 + 2.2);
    bcGroup.add(backPanel);

    const shelfHeights = [66, 98, 130, 162, 192];
    const shelfGeo = this.track(
      new RoundedBoxGeometry(bcW - 2, 3.4, bcD - 2, 1, 0.8)
    );
    for (const sy of shelfHeights) {
      const sh = new THREE.Mesh(shelfGeo, this.walnutMat);
      sh.position.set(0, sy, 0);
      sh.castShadow = true;
      sh.receiveShadow = true;
      bcGroup.add(sh);
    }

    // Populate 4 open shelves with realistic 22-27cm hardcover books & ceramics!
    const rng = mulberry32(hashString('ne-bookcase-books-v4'));
    const jacketCols = [
      '#c75b43',
      '#2d6a62',
      '#dfa444',
      '#ebe0cf',
      '#394a61',
      '#8f5b3c',
      '#637d5c',
    ];
    for (let sIdx = 0; sIdx < 4; sIdx++) {
      const sy = shelfHeights[sIdx] + 1.7;
      let curX = -bcW / 2 + 7 + (sIdx === 1 ? 26 : 0);
      const maxX = sIdx === 2 ? bcW / 2 - 26 : bcW / 2 - 8;
      while (curX < maxX) {
        const bw = 3.6 + rng() * 2.6;
        const bh = 21.5 + rng() * 6.0;
        const col = jacketCols[Math.floor(rng() * jacketCols.length)];
        const book = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(bw, bh, 24, 1, 0.4)),
          this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }))
        );
        book.position.set(curX + bw / 2, sy + bh / 2, 3);
        bcGroup.add(book);
        curX += bw + 0.5;
      }
    }

    // Ceramic sculptural bowl on shelf 2 & brass globe object on shelf 3
    const bowl = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(9.5, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55)),
      this.track(new THREE.MeshStandardMaterial({ color: '#f2eadc', roughness: 0.35 }))
    );
    bowl.position.set(-25, 98 + 9.5, 4);
    const globeObj = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(7.2, 14, 12)),
      this.brassMat
    );
    globeObj.position.set(25, 130 + 9.0, 4);
    bcGroup.add(bowl, globeObj);
    g.add(bcGroup);

    // 2. Grand 112-cm Floor-Standing Monstera Deliciosa in Ribbed Cream Ceramic Planter!
    const plantGroup = new THREE.Group();
    plantGroup.position.set(-18, 0, 22);

    for (const rot of [0, Math.PI / 2]) {
      const crossbar = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(36, 4.5, 3.6, 1, 0.6)),
        this.walnutMat
      );
      crossbar.position.y = 7;
      crossbar.rotation.y = rot;
      plantGroup.add(crossbar);
    }
    const planter = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(16.5, 13.8, 32, 20)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#f5efe4',
          roughness: 0.32,
          clearcoat: 0.45,
        })
      )
    );
    planter.position.y = 24;
    planter.castShadow = true;
    planter.receiveShadow = true;

    const soil = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(15.6, 18)),
      this.track(new THREE.MeshStandardMaterial({ color: '#382516', roughness: 0.95 }))
    );
    soil.rotation.x = -Math.PI / 2;
    soil.position.y = 40.1;
    plantGroup.add(planter, soil);
    const palmStart = plantGroup.children.length;

    const leafMatDark = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#2c6e3b',
        roughness: 0.34,
        clearcoat: 0.45,
        side: THREE.DoubleSide,
      })
    );
    const leafMatBright = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#3f8a4c',
        roughness: 0.36,
        clearcoat: 0.4,
        side: THREE.DoubleSide,
      })
    );
    const stemMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b5e34', roughness: 0.55 })
    );
    const frondGeo = this.track(new THREE.SphereGeometry(1, 12, 10));

    for (let i = 0; i < 11; i++) {
      const ang = (i / 11) * Math.PI * 2 + 0.3;
      const tier = i % 3;
      const stemH = 30 + tier * 15;
      const spread = 14 + (2 - tier) * 6;

      const stem = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.95, 1.3, stemH, 6)),
        stemMat
      );
      const sx = Math.cos(ang) * spread * 0.45;
      const sz = Math.sin(ang) * spread * 0.45;
      stem.position.set(sx, 39 + stemH / 2, sz);
      stem.rotation.set(Math.sin(ang) * 0.35, 0, -Math.cos(ang) * 0.35);

      const leaf = new THREE.Mesh(
        frondGeo,
        i % 2 === 0 ? leafMatDark : leafMatBright
      );
      leaf.scale.set(11.2, 1.3, 15.8);
      leaf.position.set(
        Math.cos(ang) * spread,
        39 + stemH + 2.5,
        Math.sin(ang) * spread
      );
      leaf.rotation.set(0.32, -ang + Math.PI / 2, 0.25);
      leaf.castShadow = true;
      plantGroup.add(stem, leaf);
    }

    this.photo?.replace('Palm', plantGroup, palmStart);
    g.add(plantGroup);
    this.root.add(g);
  }

  private addLushHouseplant(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    potHex: string,
    scale: number,
    trailing: boolean,
    obstacle?: RectObstacle
  ): void {
    const pg = new THREE.Group();
    pg.position.set(x, y, z);
    pg.scale.setScalar(scale);

    const pot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(7.6, 5.8, 13.5, 14)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: potHex,
          roughness: 0.35,
          clearcoat: 0.45,
        })
      )
    );
    pot.position.y = 6.75;
    pot.castShadow = true;
    pg.add(pot);

    const leafMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#3d8f4c', roughness: 0.44 })
    );
    const leafGeo = this.track(new THREE.SphereGeometry(1, 10, 8));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.scale.set(3.8, 1.1, 6.6);
      leaf.position.set(Math.cos(a) * 5.2, 16 + (i % 3) * 2.5, Math.sin(a) * 5.2);
      leaf.rotation.set(0.4, -a, 0.2);
      leaf.castShadow = true;
      pg.add(leaf);
    }

    if (trailing) {
      for (let v = 0; v < 5; v++) {
        const vineLeaf = new THREE.Mesh(leafGeo, leafMat);
        vineLeaf.scale.set(2.8, 0.9, 4.2);
        vineLeaf.position.set(6.5 + v * 1.4, 11 - v * 4.4, 5.2 + (v % 2) * 1.5);
        vineLeaf.rotation.set(0.9, 0.3, -0.3);
        pg.add(vineLeaf);
      }
    }
    this.photo?.replace('Pothos', pg, 1, model => {
      if (!trailing) {
        // Keep the crown within the floor planter's 108 cm occlusion volume.
        model.scale.set(0.78, 0.68, 0.78);
        model.position.y = 4;
        model.rotation.y = x < this.arena.width / 2 ? 0.65 : -0.85;
      }
      if (obstacle) this.occlusionFader.addBox(model, obstacle, 108);
    });
    parent.add(pg);
  }

  // --- I. Open Corrugated Cardboard Cat Shipping Box (SW Corner: 82 x 68 collider, H = 44) ---
  private buildOpenCardboardBox(
    obs: RectObstacle,
    cardboard: { sideMap: THREE.Texture; topMap: THREE.Texture },
    fabricBump: THREE.Texture
  ): void {
    // Inset carton body slightly inside the collider so the open top flaps stay strictly within obs bounds
    const w = Math.max(40, obs.w - 12);
    const d = Math.max(36, obs.h - 12);
    const H = 44;
    const wallT = 2.6;
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);

    const outerMat = this.track(
      new THREE.MeshStandardMaterial({
        map: cardboard.sideMap,
        roughness: 0.8,
      })
    );
    const kraftPlainMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#c2915c',
        roughness: 0.82,
      })
    );
    const innerKraftMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#8c6033',
        roughness: 0.9,
      })
    );
    const tapeGlossMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f2dcb0',
        roughness: 0.14,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.62,
      })
    );

    // Bottom floor of carton + 4 real 3D corrugated walls enclosing a cozy hollow interior!
    const bottom = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(w, 2.4, d)),
      innerKraftMat
    );
    bottom.position.y = 1.2;

    const frontWall = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, H, wallT, 1, 0.6)),
      outerMat
    );
    frontWall.position.set(0, H / 2, d / 2 - wallT / 2);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;

    const backWall = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, H, wallT, 1, 0.6)),
      kraftPlainMat
    );
    backWall.position.set(0, H / 2, -d / 2 + wallT / 2);
    backWall.castShadow = true;
    backWall.receiveShadow = true;

    const sideGeo = this.track(
      new RoundedBoxGeometry(wallT, H, d - wallT * 2, 1, 0.6)
    );
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(sideGeo, sx > 0 ? outerMat : kraftPlainMat);
      sw.position.set(sx * (w / 2 - wallT / 2), H / 2, 0);
      sw.castShadow = true;
      sw.receiveShadow = true;
      g.add(sw);
    }
    g.add(bottom, frontWall, backWall);

    // Cozy folded coral/cream fleece cat blanket + toy ball tucked inside the open box!
    const blanket = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 11, 12, d - 11, 3, 4.2)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#e07a5f',
          bumpMap: fabricBump,
          bumpScale: 1.2,
          roughness: 0.88,
          sheen: 0.8,
        })
      )
    );
    blanket.position.set(-2, 8.2, 1);
    blanket.rotation.y = 0.08;
    const toyMouse = new THREE.Mesh(
      this.track(new THREE.CapsuleGeometry(3.2, 5.5, 4, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: '#f5efe6', roughness: 0.85 }))
    );
    toyMouse.rotation.z = Math.PI / 2;
    toyMouse.rotation.y = 0.5;
    toyMouse.position.set(12, 16.5, -4);
    g.add(blanket, toyMouse);

    // 4 Open Flaring Corrugated Top Flaps draped steeply down the sides (staying within collider footprint!)
    const fbFlapLen = 17;
    const fbFlapGeo = this.track(
      new RoundedBoxGeometry(w - 1, 1.9, fbFlapLen, 1, 0.5)
    );
    for (const sz of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(0, H, sz * (d / 2 - 0.8));
      // Folded ~70 deg downward-outward -> projects only ~5.8 units (< 6px inset inside collider)
      pivot.rotation.x = sz * 1.22;
      const flap = new THREE.Mesh(fbFlapGeo, kraftPlainMat);
      flap.position.z = sz * (fbFlapLen / 2);
      flap.castShadow = true;
      flap.receiveShadow = true;

      const tapeStrip = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(w - 6, 5.5)),
        tapeGlossMat
      );
      tapeStrip.rotation.x = -Math.PI / 2;
      tapeStrip.position.set(0, 1.05, sz * (fbFlapLen - 3.0));
      pivot.add(flap, tapeStrip);
      g.add(pivot);
    }

    const lrFlapLen = 15;
    const lrFlapGeo = this.track(
      new RoundedBoxGeometry(lrFlapLen, 1.9, d - 2, 1, 0.5)
    );
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (w / 2 - 0.8), H, 0);
      pivot.rotation.z = -sx * 1.22;
      const flap = new THREE.Mesh(lrFlapGeo, kraftPlainMat);
      flap.position.x = sx * (lrFlapLen / 2);
      flap.castShadow = true;
      flap.receiveShadow = true;
      pivot.add(flap);
      g.add(pivot);
    }

    this.root.add(g);
  }

  // --- J. Woven Bouclé Floor Pouf Ottoman & Seagrass Cat-Toy Basket (SE Corner: 78 x 66) ---
  private buildPoufAndToyBasket(
    obs: RectObstacle,
    fabricBump: THREE.Texture
  ): void {
    const w = obs.w; // 78
    const d = obs.h; // 66
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, 0, obs.y + d / 2);

    // 1. Plump Round Chunky-Bouclé Floor Pouf Ottoman (diameter 48, H = 35)
    const poufMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#dfad4c',
        bumpMap: fabricBump,
        bumpScale: 1.5,
        roughness: 0.86,
        sheen: 0.8,
        sheenColor: new THREE.Color('#fff4d6'),
      })
    );
    const pouf = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(22.5, 23.5, 25, 24)),
      poufMat
    );
    pouf.position.set(-12, 15.5, 4);
    pouf.castShadow = true;
    pouf.receiveShadow = true;

    const poufCrown = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(23.0, 24, 14)),
      poufMat
    );
    poufCrown.scale.set(1, 0.36, 1);
    poufCrown.position.set(-12, 27.5, 4);
    poufCrown.castShadow = true;
    const poufBtn = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(2.5, 10, 8)),
      this.walnutMat
    );
    poufBtn.scale.set(1, 0.5, 1);
    poufBtn.position.set(-12, 35.4, 4);
    g.add(pouf, poufCrown, poufBtn);

    // 2. Braided Seagrass Cat-Toy Basket overflowing with yarn balls, plush fish & feather wand!
    const basketX = 21;
    const basketZ = -10;
    const basketMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#c9a068',
        bumpMap: fabricBump,
        bumpScale: 1.2,
        roughness: 0.85,
      })
    );
    const basket = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(14.5, 11.8, 24, 18)),
      basketMat
    );
    basket.position.set(basketX, 12, basketZ);
    basket.castShadow = true;
    basket.receiveShadow = true;

    const basketRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(14.5, 1.6, 8, 20)),
      this.walnutMat
    );
    basketRim.rotation.x = Math.PI / 2;
    basketRim.position.set(basketX, 24, basketZ);
    g.add(basket, basketRim);

    for (const [ox, oy, oz, col] of [
      [-5, 25, -2, '#e0644f'],
      [5, 26, 2, '#368a80'],
      [0, 28, -3, '#f2e6d5'],
    ] as [number, number, number, string][]) {
      const ball = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(5.5, 12, 10)),
        this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 }))
      );
      ball.position.set(basketX + ox, oy, basketZ + oz);
      ball.castShadow = true;
      g.add(ball);
    }

    const wand = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.7, 0.85, 36, 8)),
      this.whiteOakMat
    );
    wand.position.set(basketX + 6, 31, basketZ + 2);
    wand.rotation.set(0.18, 0, -0.34);
    const featherTip = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(3.6, 11, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: '#e86f88', roughness: 0.8 }))
    );
    featherTip.position.set(basketX + 13, 48, basketZ + 5.5);
    featherTip.rotation.z = -0.5;
    g.add(wand, featherTip);

    this.root.add(g);
  }

  // --- K. Midfield Slatted Walnut Room Divider & Planter Trough (132 x 42, H = 86; hard cover) ---
  private buildMidRoomDivider(obs: RectObstacle, surfY: number): void {
    const w = obs.w;
    const d = obs.h;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    // Tapered walnut legs with brass tips
    const legH = 12;
    this.addTaperedLegs(g, w, d, legH, 10, 7, 2.2, 1.4);

    // Low walnut planter credenza trough
    const troughH = 22;
    const trough = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, troughH, d - 2, 3, 2.6)),
      this.walnutMat
    );
    trough.position.set(0, legH + troughH / 2, 0);
    trough.castShadow = true;
    trough.receiveShadow = true;
    g.add(trough);

    // Dark soil bed recessed inside the top of the trough
    const soilMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#3b2b20', roughness: 0.95 })
    );
    const soil = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(w - 10, 2, d - 10)),
      soilMat
    );
    soil.position.set(0, legH + troughH - 0.4, 0);
    g.add(soil);

    // Subtle brass accent strip wrapping the trough front & back
    const trim = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(w - 0.6, 1.8, d - 0.6)),
      this.brassMat
    );
    trim.position.set(0, legH + 4.5, 0);
    g.add(trim);

    // Mid-century vertical white-oak slats framed in walnut (H = 86: unmistakably solid cover!)
    const screenBottomY = legH + troughH - 1;
    const screenH = 52;
    const topRailY = screenBottomY + screenH;

    // End posts
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(5.2, screenH + 2, 5.2, 2, 1.0)),
        this.darkWalnutMat
      );
      post.position.set(sx * (w / 2 - 4.5), screenBottomY + screenH / 2, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
    }

    // Top walnut cap rail
    const topRail = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 3, 4.4, 6.2, 2, 1.2)),
      this.darkWalnutMat
    );
    topRail.position.set(0, topRailY, 0);
    topRail.castShadow = true;
    topRail.receiveShadow = true;
    g.add(topRail);

    // Vertical oak louver slats (allows warm afternoon sunlight streaks while blocking cats & springs)
    const slatCount = 9;
    const innerSpan = w - 22;
    for (let i = 0; i < slatCount; i++) {
      const u = slatCount > 1 ? i / (slatCount - 1) - 0.5 : 0;
      const slat = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(3.2, screenH - 1, 5.2, 2, 0.7)),
        this.whiteOakMat
      );
      slat.position.set(u * innerSpan, screenBottomY + screenH / 2, 0);
      slat.rotation.y = 0.24;
      slat.castShadow = true;
      slat.receiveShadow = true;
      g.add(slat);
    }

    // Lush snake-plant blades & trailing greenery tucked in the planter trough on both sides
    const leavesStart = g.children.length;
    const leafDark = this.track(
      new THREE.MeshStandardMaterial({ color: '#2f6d42', roughness: 0.65 })
    );
    const leafLight = this.track(
      new THREE.MeshStandardMaterial({ color: '#4d9359', roughness: 0.6 })
    );
    const rng = mulberry32(hashString(`mid-divider-${obs.x}-${obs.y}`));
    for (const clusterX of [-w * 0.3, 0, w * 0.3]) {
      for (let b = 0; b < 5; b++) {
        const bladeH = 14 + rng() * 14;
        const blade = new THREE.Mesh(
          this.track(new THREE.ConeGeometry(2.6 + rng() * 1.1, bladeH, 5)),
          b % 2 === 0 ? leafDark : leafLight
        );
        const ox = (rng() - 0.5) * 18;
        const oz = (b % 2 === 0 ? 1 : -1) * (6 + rng() * 5);
        blade.position.set(clusterX + ox, screenBottomY + bladeH * 0.45, oz);
        blade.rotation.set((rng() - 0.5) * 0.28, rng() * Math.PI, (rng() - 0.5) * 0.24);
        blade.castShadow = true;
        g.add(blade);
      }
    }

    this.photo?.replace('Planter', g, leavesStart, model => {
      model.scale.x = w / 132;
      if (obs.x > this.arena.width / 2) model.rotation.y = Math.PI;
      this.occlusionFader.addBox(model, obs, topRailY + 4);
    });
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, topRailY + 4);
  }

  // --- L. Midfield Sisal Scratching & Botanical Planter Pillar (72 x 64, H = 102; hard cover) ---
  private buildMidCatPillar(
    obs: RectObstacle,
    surfY: number,
    sisal: { map: THREE.Texture; bumpMap: THREE.Texture },
    fabricBump: THREE.Texture
  ): void {
    const w = obs.w;
    const d = obs.h;
    const g = new THREE.Group();
    g.position.set(obs.x + w / 2, surfY, obs.y + d / 2);

    // Heavy chamfered walnut plinth base with brass foot accent
    const plinthH = 11;
    const plinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 2, plinthH, d - 2, 3, 2.8)),
      this.walnutMat
    );
    plinth.position.set(0, plinthH / 2, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const brassBand = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 1, 1.8, d - 1, 2, 0.8)),
      this.brassMat
    );
    brassBand.position.set(0, plinthH - 1.5, 0);
    g.add(brassBand);

    // Tall sisal-wrapped cat scratching column (offset slightly West)
    const sisalMat = this.track(
      new THREE.MeshStandardMaterial({
        map: sisal.map,
        bumpMap: sisal.bumpMap,
        bumpScale: 1.2,
        roughness: 0.9,
      })
    );
    const colH = 74;
    const col = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(11.5, 12.2, colH, 18)),
      sisalMat
    );
    col.position.set(-12, plinthH + colH / 2, -2);
    col.castShadow = true;
    col.receiveShadow = true;
    g.add(col);
    this.photo?.replace('Post', g, g.children.length - 1, model => {
      this.occlusionFader.addBox(model, obs, 102);
    });

    // Small decorative walnut finial cap (too narrow/tall to jump onto — reads clearly as a pillar)
    const capMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#efe4d3',
        bumpMap: fabricBump,
        bumpScale: 0.6,
        roughness: 0.88,
      })
    );
    const cap = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(14, 12.5, 6.5, 18)),
      this.darkWalnutMat
    );
    cap.position.set(-12, plinthH + colH + 2.5, -2);
    cap.castShadow = true;
    g.add(cap);

    const topper = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(7.5, 14, 10)),
      capMat
    );
    topper.scale.set(1.1, 0.72, 1.1);
    topper.position.set(-12, plinthH + colH + 8.2, -2);
    topper.castShadow = true;
    g.add(topper);

    // Dangling brass toy arm + animated plush pom-pom
    const arm = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.9, 0.9, 18, 8)),
      this.brassMat
    );
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-22, plinthH + colH - 2, -2);
    g.add(arm);

    const pomPivot = new THREE.Group();
    pomPivot.position.set(-30, plinthH + colH - 2, -2);
    const cord = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.45, 0.45, 16, 6)),
      capMat
    );
    cord.position.set(0, -8, 0);
    const pom = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(4.4, 12, 10)),
      this.track(new THREE.MeshStandardMaterial({ color: '#e47a5e', roughness: 0.85 }))
    );
    pom.position.set(0, -17, 0);
    pom.castShadow = true;
    pomPivot.add(cord, pom);
    g.add(pomPivot);
    this.pomPoms.push({ pivot: pomPivot, seed: obs.x * 0.13 + obs.y * 0.07 });

    // Ribbed cream-terracotta architectural planter & lush fiddle-leaf fig beside the scratching column
    const potMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#c87354', roughness: 0.62, metalness: 0.05 })
    );
    const pot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(14.5, 11.8, 30, 18)),
      potMat
    );
    pot.position.set(14, plinthH + 15, 4);
    pot.castShadow = true;
    pot.receiveShadow = true;
    g.add(pot);

    const potRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(14.5, 1.5, 8, 20)),
      potMat
    );
    potRim.rotation.x = Math.PI / 2;
    potRim.position.set(14, plinthH + 29.5, 4);
    g.add(potRim);

    const foliageStart = g.children.length;
    // Woody stems + sculpted fiddle-leaf foliage rising up to ~98 units
    const stemMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#5b4330', roughness: 0.85 })
    );
    const leafMatA = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b6b3e', roughness: 0.5 })
    );
    const leafMatB = this.track(
      new THREE.MeshStandardMaterial({ color: '#3f8751', roughness: 0.48 })
    );
    for (const [ox, oz, h, tiltX, tiltZ] of [
      [0, 0, 44, 0.08, -0.06],
      [4, -3, 36, -0.14, 0.18],
      [-4, 4, 32, 0.16, -0.15],
    ] as [number, number, number, number, number][]) {
      const stem = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.1, 1.8, h, 8)),
        stemMat
      );
      stem.position.set(14 + ox, plinthH + 28 + h / 2, 4 + oz);
      stem.rotation.set(tiltX, 0, tiltZ);
      stem.castShadow = true;
      g.add(stem);
    }

    const leafSpecs: [number, number, number, number, number, number][] = [
      [14, plinthH + 74, 4, 12, 0.35, 0.2],
      [22, plinthH + 66, 0, 11, -0.3, 1.2],
      [6, plinthH + 64, 9, 10.5, 0.4, 2.4],
      [18, plinthH + 58, 12, 10, 0.5, 3.7],
      [9, plinthH + 56, -4, 10.5, -0.42, 4.9],
      [20, plinthH + 49, -6, 9.5, -0.45, 0.7],
      [12, plinthH + 80, 2, 9.5, 0.15, 2.1],
    ];
    leafSpecs.forEach(([lx, ly, lz, rad, pitch, yaw], idx) => {
      const leaf = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(rad, 12, 8)),
        idx % 2 === 0 ? leafMatA : leafMatB
      );
      leaf.scale.set(1.0, 0.14, 1.32);
      leaf.position.set(lx, ly, lz);
      leaf.rotation.set(pitch, yaw, 0);
      leaf.castShadow = true;
      g.add(leaf);
    });

    this.photo?.replace('Palm', g, foliageStart, model => {
      model.position.set(14, plinthH - 4, 4);
      model.scale.setScalar(0.86);
      this.occlusionFader.addBox(model, obs, 102);
    });
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 102);
  }

  public dispose(): void {
    this.photo?.dispose();
    this.keyLight.shadow.dispose();
    this.occlusionFader.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
