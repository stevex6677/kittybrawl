import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  ARENA_LINEAR_SCALE,
  evalTunnelPos,
  evalTunnelTangent,
  evalTunnelZ,
  LIVING_OPENING,
  WALL_THICKNESS,
} from '../arena';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, CatTrampoline, CatTunnel, RectObstacle } from '../types';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader, type CurveSlice } from './occlusionFade';
import {
  createCardboardTextures,
  createFurnitureWoodTextures,
  createSisalTextures,
  createUpholsteryBumpTexture,
} from './textures';

// Rich sunlit Scandinavian-Japanese cat playroom palette (tuned for ACESFilmic + Bloom)
const BIRCH = 0xc9925a;
const BIRCH_LIGHT = 0xdfb17d;
const BIRCH_DARK = 0x9b683b;
const WALNUT = 0x6f4329;
const CREAM = 0xf2dfc0;
const OAT = 0xdec7a4;
const CORAL = 0xe45e45;
const PEACH = 0xee967a;
const BUTTER = 0xebb643;
const MINT = 0x3ba89a;
const SAGE = 0x6fbba8;
const LAVENDER = 0x9268d6;
const BERRY = 0xc85782;
const CHARCOAL = 0x2f292c;
const BRASS = 0xe2a238;
const LEAF = 0x4b8e46;
const LEAF_LIGHT = 0x73b353;

interface SwayRig {
  pivot: THREE.Group;
  seed: number;
  amp: number;
}

interface TunnelRig {
  tunnel: CatTunnel;
  tubeGeo: THREE.BufferGeometry;
  basePos: Float32Array;
  ringCenters: Float32Array;
  tubularSegments: number;
  radialSegments: number;
  mesh: THREE.Mesh;
  chevrons: THREE.MeshBasicMaterial[];
}

interface HammockRig {
  trampoline: CatTrampoline;
  matMesh: THREE.Mesh;
  baseY: number;
  pulseRing: THREE.Mesh;
  pulseMat: THREE.MeshBasicMaterial;
  shockRing: THREE.Mesh;
  shockMat: THREE.MeshBasicMaterial;
}

// -----------------------------------------------------------------------------
// Procedural Canvas Textures for Floor, Play-Mat, Window, Tunnels & Trampolines
// -----------------------------------------------------------------------------

function makeOakPlankFloor(w: number, h: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  const g = c.getContext('2d')!;
  const rand = mulberry32(8421);
  // Warm golden honey-oak boards matching Courtyard & Kitchen so pastel furniture pops!
  const planks = ['#b9814e', '#c28a56', '#b37a48', '#c6905c', '#ba824f'];
  g.fillStyle = '#7e4e2e';
  g.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y += 40) {
    for (let x = -256 + Math.round(rand() * 240); x < c.width; x += 256) {
      g.fillStyle = planks[Math.floor(rand() * planks.length)];
      g.fillRect(x, y, 255, 39);
      for (let i = 0; i < 15; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,228,175,0.14)' : 'rgba(92,48,22,0.12)';
        g.fillRect(x + rand() * 60, y + rand() * 38, 60 + rand() * 140, 1);
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((w + 3400) / 1024, (h * 2) / 640);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3400, h * 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.72 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.5, h);
  mesh.receiveShadow = true;
  return mesh;
}

function drawPawMedallion(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string
) {
  g.save();
  g.translate(cx, cy);
  g.scale(scale, scale);
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(0, 6, 13, 10, 0, 0, Math.PI * 2);
  g.fill();
  for (const [tx, ty, rot] of [
    [-13, -6, -0.35],
    [-4.8, -12, -0.12],
    [4.8, -12, 0.12],
    [13, -6, 0.35],
  ]) {
    g.beginPath();
    g.ellipse(tx, ty, 4.4, 5.6, rot, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

/**
 * Baked playroom floor overlay: warm honey-oak interior with a rich interlocking
 * pastel foam play-mat, embossed paw prints, soft contact AO shadows, and crisp
 * dashed gold boundary strips across open side doorways.
 */
function makePlayroomFloorTexture(arena: ArenaMap): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round(arena.width * 1.5);
  c.height = Math.round(arena.height * 1.5);
  const g = c.getContext('2d')!;
  g.scale(c.width / arena.width, c.height / arena.height);
  const { width: w, height: h } = arena;
  const rand = mulberry32(9917);

  g.clearRect(0, 0, w, h);

  const side = WALL_THICKNESS;
  g.save();
  g.beginPath();
  g.rect(side, 0, w - 2 * side, h - side);
  g.clip();

  // Warm golden-oak interior boards
  const boardColors = ['#c9925c', '#cf9a65', '#c38b54', '#d4a06b'];
  g.fillStyle = '#8d5b36';
  g.fillRect(side, 0, w - 2 * side, h - side);
  for (let y = 0; y < h; y += 34) {
    for (let x = side - 120 + Math.round(rand() * 140); x < w - side; x += 210) {
      g.fillStyle = boardColors[Math.floor(rand() * boardColors.length)];
      g.fillRect(x, y, 209, 33);
      for (let i = 0; i < 9; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,232,185,0.16)' : 'rgba(98,54,24,0.11)';
        g.fillRect(x + rand() * 50, y + rand() * 32, 40 + rand() * 110, 1);
      }
    }
  }

  // Centered interlocking pastel EVA foam play-mat (richer saturated hues!)
  const large = arena.size === 'large';
  const matPadX = Math.round((large ? 240 : 156) * ARENA_LINEAR_SCALE);
  const matTop = Math.round((large ? 204 : 148) * ARENA_LINEAR_SCALE);
  const matBottom = h - Math.round((large ? 180 : 130) * ARENA_LINEAR_SCALE);
  const matX = matPadX;
  const matY = matTop;
  const matW = w - matPadX * 2;
  const matH = matBottom - matTop;
  const cols = large ? 10 : 8;
  const rows = large ? 7 : 5;
  const tileW = matW / cols;
  const tileH = matH / rows;

  // Crisp drop shadow under foam mat
  g.save();
  g.shadowColor = 'rgba(72, 38, 18, 0.36)';
  g.shadowBlur = 20;
  g.shadowOffsetY = 6;
  g.fillStyle = '#d9b583';
  g.beginPath();
  g.roundRect(matX - 10, matY - 10, matW + 20, matH + 20, 22);
  g.fill();
  g.restore();

  // Warm woven border piping around play-mat
  g.fillStyle = '#d98f64';
  g.beginPath();
  g.roundRect(matX - 9, matY - 9, matW + 18, matH + 18, 20);
  g.fill();
  g.fillStyle = '#f1dec0';
  g.beginPath();
  g.roundRect(matX - 4, matY - 4, matW + 8, matH + 8, 15);
  g.fill();

  const tilePalette = ['#f2dfc0', '#f4cb7c', '#8fd1be', '#f2aa91'];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const tx = matX + col * tileW;
      const ty = matY + r * tileH;
      const color = tilePalette[(r * 3 + col) % tilePalette.length];
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(tx + 2, ty + 2, tileW - 4, tileH - 4, 8);
      g.fill();
      g.strokeStyle = 'rgba(128, 86, 52, 0.14)';
      g.lineWidth = 1.6;
      g.stroke();

      // Interlocking puzzle tab nubs
      if (col < cols - 1) {
        g.fillStyle =
          (r + col) % 2 === 0 ? color : tilePalette[(r * 3 + col + 1) % tilePalette.length];
        g.beginPath();
        g.arc(tx + tileW, ty + tileH * 0.5, 7.5, 0, Math.PI * 2);
        g.fill();
      }
      if (r < rows - 1) {
        g.fillStyle =
          (r + col) % 2 === 1 ? color : tilePalette[((r + 1) * 3 + col) % tilePalette.length];
        g.beginPath();
        g.arc(tx + tileW * 0.5, ty + tileH, 7.5, 0, Math.PI * 2);
        g.fill();
      }

      // Alternating crisp embossed paw medallions
      if ((r + col) % 2 === 0) {
        drawPawMedallion(g, tx + tileW * 0.5, ty + tileH * 0.5, 0.78, 'rgba(116, 72, 42, 0.14)');
      }
    }
  }

  // Warm sunlit pool pouring south from the north bay window + gentle edge vignette
  const sunPool = g.createRadialGradient(w * 0.5, h * 0.3, h * 0.1, w * 0.5, h * 0.48, w * 0.62);
  sunPool.addColorStop(0, 'rgba(255, 244, 196, 0.14)');
  sunPool.addColorStop(0.55, 'rgba(165, 112, 68, 0.04)');
  sunPool.addColorStop(1, 'rgba(64, 34, 22, 0.32)');
  g.fillStyle = sunPool;
  g.fillRect(0, 0, w, h);

  // Soft baked contact AO beneath every furniture piece, trampoline, and tunnel
  g.save();
  g.shadowColor = 'rgba(58, 30, 14, 0.62)';
  g.shadowBlur = 24;
  g.shadowOffsetY = 8;
  g.fillStyle = 'rgba(62, 34, 18, 0.24)';
  for (const o of arena.obstacles) {
    if (!o.prop) continue;
    g.beginPath();
    if (o.shape === 'ellipse') {
      g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w * 0.46, o.h * 0.46, 0, 0, Math.PI * 2);
    } else {
      g.roundRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8, 10);
    }
    g.fill();
  }
  if (arena.trampolines) {
    for (const tr of arena.trampolines) {
      g.beginPath();
      g.arc(tr.pos.x, tr.pos.y, tr.radius * 0.96, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (arena.tunnels) {
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(62, 34, 18, 0.28)';
    for (const tn of arena.tunnels) {
      g.lineWidth = tn.radius * 1.72;
      g.beginPath();
      g.moveTo(tn.a.x, tn.a.y);
      g.quadraticCurveTo(tn.ctrl.x, tn.ctrl.y, tn.b.x, tn.b.y);
      g.stroke();
    }
  }
  g.restore();

  // Subtle color-matched dotted bounce guide on the play-mat from each primary Hammock to its Sky Sniper Tower!
  if (arena.trampolines) {
    const skyTowers = arena.obstacles.filter((o) => o.prop === 'sky-perch');
    for (const sky of skyTowers) {
      const sx = sky.x + sky.w / 2;
      const sy = sky.y + sky.h / 2;
      let nearest: CatTrampoline | null = null;
      let bestD = Infinity;
      for (const tr of arena.trampolines) {
        const d = Math.hypot(tr.pos.x - sx, tr.pos.y - sy);
        if (d < bestD) {
          bestD = d;
          nearest = tr;
        }
      }
      if (nearest && bestD < 460) {
        const dx = sx - nearest.pos.x;
        const dy = sy - nearest.pos.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const x0 = nearest.pos.x + ux * (nearest.radius + 10);
        const y0 = nearest.pos.y + uy * (nearest.radius + 10);
        const x1 = sx - ux * 58;
        const y1 = sy - uy * 58;
        g.save();
        g.strokeStyle = '#' + new THREE.Color(nearest.color).multiplyScalar(0.85).getHexString();
        g.globalAlpha = 0.52;
        g.lineWidth = 4.5;
        g.setLineDash([9, 9]);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        // Little directional arrowhead pointing toward the Sky Tower
        g.setLineDash([]);
        const ang = Math.atan2(uy, ux);
        g.translate(x1, y1);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(-10, -8);
        g.lineTo(2, 0);
        g.lineTo(-10, 8);
        g.stroke();
        g.restore();
      }
    }
  }

  // Crisp dashed yellow boundary strips across the open lower side thresholds
  const drawThreshold = (x: number) => {
    g.save();
    g.strokeStyle = '#6b3e24';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(x, LIVING_OPENING);
    g.lineTo(x, h - side);
    g.stroke();
    g.setLineDash([22, 12]);
    g.strokeStyle = '#ffe08a';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x, LIVING_OPENING);
    g.lineTo(x, h - side);
    g.stroke();
    g.restore();
  };
  drawThreshold(side);
  drawThreshold(w - side);

  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Sunlit garden view through the wide north playroom bay window */
function makePlayroomWindowTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#3b9be0');
  sky.addColorStop(0.55, '#8bcdf6');
  sky.addColorStop(0.88, '#d4f0ff');
  sky.addColorStop(1, '#fff2d4');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  const sun = g.createRadialGradient(410, 62, 10, 410, 62, 180);
  sun.addColorStop(0, 'rgba(255,250,210,0.98)');
  sun.addColorStop(0.35, 'rgba(255,226,155,0.48)');
  sun.addColorStop(1, 'rgba(255,226,155,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);

  for (const [cx, cy, s] of [
    [118, 78, 1.05],
    [296, 62, 0.85],
    [220, 122, 0.7],
  ]) {
    g.fillStyle = 'rgba(255,252,240,0.92)';
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(cx + (k - 1.5) * 24 * s, cy + (k % 2 ? -7 * s : 2 * s), 22 * s, 0, Math.PI * 2);
      g.fill();
    }
  }

  g.fillStyle = '#68a862';
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 20) {
    g.lineTo(x, H * 0.64 + Math.sin(x * 0.018) * 14 + Math.cos(x * 0.04) * 7);
  }
  g.lineTo(W, H);
  g.closePath();
  g.fill();

  g.fillStyle = '#c49b6a';
  g.fillRect(0, H - 56, W, 56);
  g.fillStyle = '#d7b283';
  for (let x = 6; x < W; x += 28) {
    g.fillRect(x, H - 64, 20, 64);
  }
  const flowerColors = ['#f06e58', '#f6c844', '#fff5de', '#aa7ce0'];
  for (let i = 0; i < 14; i++) {
    const fx = 22 + i * 36;
    const fy = H - 56 - (i % 3) * 8;
    g.fillStyle = '#447d3f';
    g.beginPath();
    g.arc(fx, fy + 10, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = flowerColors[i % flowerColors.length];
    g.beginPath();
    g.arc(fx, fy, 6.5, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Rich woven hallway runner rug texture (prevents bloom blowout & matches Courtyard/Kitchen!) */
function makeHallwayRugTexture(primary: string, border: string, motif: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = border;
  g.fillRect(0, 0, 160, 512);
  g.fillStyle = primary;
  g.fillRect(14, 14, 132, 484);
  g.strokeStyle = motif;
  g.lineWidth = 4;
  g.strokeRect(22, 22, 116, 468);
  // Repeating woven diamond medallions
  for (let y = 58; y < 470; y += 64) {
    g.save();
    g.translate(80, y);
    g.rotate(Math.PI / 4);
    g.fillStyle = motif;
    g.fillRect(-18, -18, 36, 36);
    g.fillStyle = border;
    g.fillRect(-9, -9, 18, 18);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Striped plush fabric texture for the curved Cat Tunnels */
function makeTunnelFabricTexture(primaryHex: number, stripeHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  // Slightly deepen colors so plush tunnels stay vivid under daylight
  const pCol = new THREE.Color(primaryHex).multiplyScalar(0.86);
  const sCol = new THREE.Color(stripeHex).multiplyScalar(0.92);
  g.fillStyle = '#' + pCol.getHexString();
  g.fillRect(0, 0, 256, 128);

  for (let x = 0; x < 256; x += 32) {
    g.fillStyle = '#' + sCol.getHexString();
    g.fillRect(x + 6, 0, 10, 128);
    g.fillStyle = 'rgba(54, 28, 16, 0.2)';
    g.fillRect(x + 5, 0, 1.8, 128);
    g.fillRect(x + 16, 0, 1.8, 128);
  }
  const rand = mulberry32(primaryHex);
  for (let i = 0; i < 650; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(50,30,15,0.08)';
    g.fillRect(rand() * 256, rand() * 128, 2 + rand() * 6, 1.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

/** Vivid elastic trampoline canvas texture with concentric bounce rings & bold paw emblem */
function makeTrampolineMatTexture(accentHex: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(accentHex).multiplyScalar(0.84);
  const dark = new THREE.Color(accentHex).multiplyScalar(0.66);
  const hex = '#' + base.getHexString();
  const darkHex = '#' + dark.getHexString();

  const grad = g.createRadialGradient(S / 2, S / 2, 18, S / 2, S / 2, S / 2);
  grad.addColorStop(0, '#' + new THREE.Color(accentHex).lerp(new THREE.Color(0xfff2dc), 0.25).getHexString());
  grad.addColorStop(0.55, hex);
  grad.addColorStop(1, darkHex);
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Radial elastic webbing stitches
  g.save();
  g.translate(S / 2, S / 2);
  g.strokeStyle = 'rgba(255, 245, 224, 0.28)';
  g.lineWidth = 2.2;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.beginPath();
    g.moveTo(Math.cos(a) * 58, Math.sin(a) * 58);
    g.lineTo(Math.cos(a) * 122, Math.sin(a) * 122);
    g.stroke();
  }

  // Crisp concentric cream bounce rings
  for (const [r, w, alpha] of [
    [108, 9, 0.9],
    [82, 3.5, 0.52],
    [56, 5.5, 0.92],
  ]) {
    g.strokeStyle = `rgba(255, 245, 222, ${alpha})`;
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // Bold high-contrast paw bounce icon right in the center
  drawPawMedallion(g, S / 2, S / 2 + 2, 2.1, darkHex);
  drawPawMedallion(g, S / 2, S / 2 + 2, 1.65, '#fff3d6');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Cardboard Castle facade texture with cute cat-ear doorway & paw windows */
function makeCastleFrontTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c48a52';
  g.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 6) {
    g.fillStyle = x % 12 === 0 ? 'rgba(255,240,210,0.12)' : 'rgba(92,52,20,0.12)';
    g.fillRect(x, 0, 3, 128);
  }
  // Cute dark cat-ear arched doorway in center
  g.fillStyle = '#311f17';
  g.beginPath();
  g.arc(128, 86, 32, Math.PI, 0);
  g.lineTo(160, 128);
  g.lineTo(96, 128);
  g.closePath();
  g.fill();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(128 + s * 14, 58);
    g.lineTo(128 + s * 28, 36);
    g.lineTo(128 + s * 32, 66);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = '#f6e4c4';
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(128, 86, 35, Math.PI, 0);
  g.stroke();

  for (const wx of [44, 212]) {
    g.fillStyle = '#3b261d';
    g.beginPath();
    g.arc(wx, 68, 16, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#f6e4c4';
    g.lineWidth = 3;
    g.stroke();
  }
  const flagCols = ['#e45e45', '#ebb643', '#3ba89a', '#9268d6'];
  for (let i = 0; i < 8; i++) {
    const fx = 16 + i * 32;
    g.fillStyle = flagCols[i % flagCols.length];
    g.beginPath();
    g.moveTo(fx - 13, 6);
    g.lineTo(fx + 13, 6);
    g.lineTo(fx, 24);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** High-contrast floor entry chevron decal pointing into each Cat Tunnel mouth */
function makeChevronTexture(colorHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const hex = '#' + new THREE.Color(colorHex).multiplyScalar(0.82).getHexString();
  g.clearRect(0, 0, 128, 128);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const offset of [40, 76]) {
    // Dark outline for instant floor contrast
    g.strokeStyle = 'rgba(65, 38, 22, 0.55)';
    g.lineWidth = 17;
    g.beginPath();
    g.moveTo(28, offset + 18);
    g.lineTo(64, offset - 14);
    g.lineTo(100, offset + 18);
    g.stroke();

    g.strokeStyle = hex;
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(28, offset + 18);
    g.lineTo(64, offset - 14);
    g.lineTo(100, offset + 18);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// -----------------------------------------------------------------------------
// Purr Playground 3D Scene Builder
// -----------------------------------------------------------------------------

export class PlaygroundScene3D implements IArenaScene3D {
  readonly root = new THREE.Group();
  readonly backgroundHex = '#4b362f';
  readonly envIntensity = 0.39;
  readonly ambientKind = 'dust' as const;
  readonly ambientColorHex = '#ffefc4';

  private readonly sun = new THREE.DirectionalLight(0xffe9c4, 1.62);
  private readonly sways: SwayRig[] = [];
  private readonly tunnels: TunnelRig[] = [];
  private readonly hammocks: HammockRig[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly occlusionFader = new OcclusionFader();

  private readonly sisalTex = createSisalTextures();
  private readonly plushBump = createUpholsteryBumpTexture();
  private readonly cardboardTex = createCardboardTextures();
  private readonly woodTex = createFurnitureWoodTextures('#c9925a', '#9c6a3c', 'playground-birch');

  constructor(readonly arena: ArenaMap) {
    const { width, height } = arena;
    this.ownedTextures.push(
      this.sisalTex.map,
      this.sisalTex.bumpMap,
      this.plushBump,
      this.cardboardTex.sideMap,
      this.cardboardTex.topMap,
      this.woodTex.map,
      this.woodTex.bumpMap
    );

    // 1. Continuous honey-oak hardwood house floor + baked pastel play-mat overlay
    const baseFloor = makeOakPlankFloor(width, height);
    const matTex = makePlayroomFloorTexture(arena);
    this.ownedTextures.push(matTex);
    const playFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshStandardMaterial({ map: matTex, transparent: true, roughness: 0.64 })
    );
    playFloor.rotation.x = -Math.PI / 2;
    playFloor.position.set(width / 2, 0.1, height / 2);
    playFloor.receiveShadow = true;
    this.root.add(baseFloor, playFloor);

    // 2. Warm balanced sunlit lighting rig (no highlight blowout, rich cozy shadows!)
    const sun = this.sun;
    sun.target.position.set(width / 2, 0, height / 2);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-480, 1140, 440));
    const span = width * 0.68;
    Object.assign(sun.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near: 20,
      far: 2600,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.65;
    const rim = new THREE.DirectionalLight(0xe0f0ff, 0.56);
    rim.position.set(4, 5, -5);
    const hemi = new THREE.HemisphereLight(0xedf7ff, 0xb87e4d, 0.56);
    this.root.add(sun, sun.target, rim, hemi);

    // 3. Architecture, North Bay Window, Wall Cat Cubbies, Pegboard & Adjoining Hallways
    this.buildWallsAndHallways(width, height);

    // 4. Sculpted Playground Furniture
    for (const o of arena.obstacles) {
      if (!o.prop) continue;
      this.buildFurniture(o);
    }

    // 5. Signature Terrain #1: Animated Plush Striped Cat Tunnels
    if (arena.tunnels) {
      for (const tunnel of arena.tunnels) {
        this.buildCatTunnel(tunnel);
      }
    }

    // 6. Signature Terrain #2: Animated Bouncy Cat Hammocks (Trampolines)
    if (arena.trampolines) {
      for (const tr of arena.trampolines) {
        this.buildBouncyHammock(tr);
      }
    }

    const dynamicNodes: THREE.Object3D[] = [];
    for (const s of this.sways) dynamicNodes.push(s.pivot);
    for (const t of this.tunnels) dynamicNodes.push(t.mesh);
    for (const h of this.hammocks) dynamicNodes.push(h.matMesh, h.pulseRing, h.shockRing);
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  private matStandard(
    color: number,
    opts: Partial<THREE.MeshStandardMaterialParameters> = {}
  ): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.66,
      metalness: 0.02,
      ...opts,
    });
  }

  private addMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = this.root,
    cast = true
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private addSwayingPomPom(
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    stringLen: number,
    ballColor: number,
    seed: number,
    amp = 0.2,
    parent: THREE.Object3D = this.root
  ) {
    const pivot = new THREE.Group();
    pivot.position.set(anchorX, anchorY, anchorZ);
    const string = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, stringLen, 6),
      this.matStandard(CREAM, { roughness: 0.9 })
    );
    string.position.y = -stringLen / 2;
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(5.8, 12, 10),
      this.matStandard(ballColor, { roughness: 0.92, bumpMap: this.plushBump, bumpScale: 0.9 })
    );
    ball.position.y = -stringLen;
    ball.castShadow = true;
    pivot.add(string, ball);
    parent.add(pivot);
    this.sways.push({ pivot, seed, amp });
    return pivot;
  }

  private buildPottedCatGrass(x: number, y: number, z: number, potColor = CORAL, scale = 1) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 9.5, 16, 18),
      this.matStandard(potColor, { roughness: 0.55 })
    );
    pot.position.y = 8;
    pot.castShadow = pot.receiveShadow = true;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(13, 1.6, 8, 22),
      this.matStandard(CREAM, { roughness: 0.5 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 15.5;
    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(11.5, 11.5, 2, 16),
      this.matStandard(WALNUT, { roughness: 0.95 })
    );
    soil.position.y = 15;
    g.add(pot, rim, soil);

    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 22 + (i % 3) * 5, 5),
        this.matStandard(i % 2 ? LEAF : LEAF_LIGHT, { roughness: 0.72 })
      );
      blade.position.set(Math.cos(a) * 5, 24, Math.sin(a) * 5);
      blade.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
      blade.castShadow = true;
      g.add(blade);
    }
    this.root.add(g);
  }

  private buildWallsAndHallways(w: number, h: number) {
    const cx = w / 2;
    const wallH = 228;
    const plasterMat = this.matStandard(0xf2e0c6, { roughness: 0.86 });
    const wainscotMat = this.matStandard(0xe6d0ae, { roughness: 0.78 });
    const birchMat = this.matStandard(BIRCH, {
      map: this.woodTex.map,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.35,
      roughness: 0.62,
    });
    const trimDarkMat = this.matStandard(WALNUT, { roughness: 0.7 });

    // Main north wall + wainscot + birch molding + crisp dark cutaway wall cap (matches Living Room!)
    this.addMesh(new THREE.BoxGeometry(w, wallH, 28), plasterMat, cx, wallH / 2, 14, this.root, false);
    this.addMesh(new THREE.BoxGeometry(w, 68, 31), wainscotMat, cx, 34, 15, this.root, false);
    this.addMesh(new THREE.BoxGeometry(w + 6, 8, 34), birchMat, cx, 70, 16);
    this.addMesh(new THREE.BoxGeometry(w + 10, 12, 34), trimDarkMat, cx, wallH + 4, 14);

    // Low foreground cutaway sill lip (clean diorama frame matching Cozy Living Room)
    this.addMesh(
      new THREE.BoxGeometry(w - 24, 10, 18),
      trimDarkMat,
      cx,
      5,
      h - 14,
      this.root,
      false
    );

    // Side solid upper walls down to LIVING_OPENING, then open doorways into adjoining hallways
    const leftRugTex = makeHallwayRugTexture('#cf6249', '#7d3a2c', '#f3cfa0');
    const rightRugTex = makeHallwayRugTexture('#45998c', '#2a5f58', '#f3cfa0');
    this.ownedTextures.push(leftRugTex, rightRugTex);

    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      const wx = edge - side * 14;
      this.addMesh(
        new THREE.BoxGeometry(28, 122, LIVING_OPENING),
        plasterMat,
        wx,
        61,
        LIVING_OPENING / 2
      );
      this.addMesh(
        new THREE.BoxGeometry(32, 9, LIVING_OPENING + 4),
        trimDarkMat,
        wx,
        124,
        LIVING_OPENING / 2
      );

      // White wooden pet safety gate swung half-open into the hallway (classic cat-room charm!)
      const gatePivotX = edge - side * 14;
      const gateZ = LIVING_OPENING + 4;
      const gate = new THREE.Group();
      gate.position.set(gatePivotX, 0, gateZ);
      gate.rotation.y = side * -1.22;
      const gateMat = this.matStandard(0xf0e4d2, { roughness: 0.58 });
      this.addMesh(new THREE.BoxGeometry(8, 62, 6), gateMat, 0, 31, 0, gate);
      this.addMesh(new THREE.BoxGeometry(8, 62, 6), gateMat, 0, 31, 78, gate);
      this.addMesh(new THREE.BoxGeometry(6, 7, 82), gateMat, 0, 58, 39, gate);
      this.addMesh(new THREE.BoxGeometry(6, 7, 82), gateMat, 0, 10, 39, gate);
      for (let b = 14; b < 70; b += 13) {
        this.addMesh(new THREE.CylinderGeometry(1.7, 1.7, 46, 8), gateMat, 0, 34, b, gate);
      }
      this.root.add(gate);

      // Extended adjoining hallway north wall + framed pastel cat art
      this.addMesh(
        new THREE.BoxGeometry(1650, wallH, 28),
        this.matStandard(0xe6d0b4, { roughness: 0.86 }),
        edge + side * 825,
        wallH / 2,
        14,
        this.root,
        false
      );
      this.addMesh(
        new THREE.BoxGeometry(1650, 12, 34),
        trimDarkMat,
        edge + side * 825,
        wallH + 4,
        14,
        this.root,
        false
      );
      for (let j = 0; j < 2; j++) {
        const px = edge + side * (110 + j * 116);
        this.addMesh(new THREE.BoxGeometry(78, 96, 6), birchMat, px, 140, 31);
        this.addMesh(new THREE.BoxGeometry(68, 86, 3), this.matStandard(CREAM), px, 140, 34);
        this.addMesh(
          new THREE.BoxGeometry(52, 68, 2),
          this.matStandard(j % 2 ? SAGE : PEACH),
          px,
          140,
          36
        );
        this.addMesh(new THREE.SphereGeometry(14, 14, 10), this.matStandard(CREAM), px, 134, 38);
      }

      // Rich woven patterned hallway runner rug + tall potted cat-palm
      const hallX = edge + side * 144;
      const rug = this.addMesh(
        new THREE.BoxGeometry(148, 2.2, h * 0.7),
        this.matStandard(0xffffff, {
          map: side < 0 ? leftRugTex : rightRugTex,
          roughness: 0.9,
        }),
        hallX,
        1.1,
        h * 0.62,
        this.root,
        false
      );
      rug.receiveShadow = true;
      this.buildPottedCatGrass(edge + side * 112, 0, 120, side < 0 ? CORAL : MINT, 1.85);
    }

    // Center Sunlit Bay Window above the Automatic Feeder
    const winW = 286;
    const winH = 140;
    const winY = 144;
    const winTex = makePlayroomWindowTexture();
    this.ownedTextures.push(winTex);
    this.addMesh(new THREE.BoxGeometry(winW + 22, winH + 22, 10), birchMat, cx, winY, 31);
    this.addMesh(
      new THREE.PlaneGeometry(winW, winH),
      new THREE.MeshBasicMaterial({ map: winTex }),
      cx,
      winY,
      36.8,
      this.root,
      false
    );
    const mullionMat = this.matStandard(CREAM, { roughness: 0.55 });
    for (const dx of [-winW / 2 + 2, -winW / 6, winW / 6, winW / 2 - 2]) {
      this.addMesh(new THREE.BoxGeometry(7, winH, 8), mullionMat, cx + dx, winY, 39);
    }
    this.addMesh(new THREE.BoxGeometry(winW, 7, 8), mullionMat, cx, winY + 12, 39);
    // Deep sunlit window sill + potted cat-grass
    this.addMesh(new RoundedBoxGeometry(winW + 40, 11, 34, 2, 2.5), birchMat, cx, 74, 42);
    this.buildPottedCatGrass(cx - 108, 79, 44, CORAL, 0.92);
    this.buildPottedCatGrass(cx + 108, 79, 44, MINT, 0.92);

    // Festive colorful bunting pennant garland strung across upper north wall!
    const buntingColors = [CORAL, BUTTER, MINT, LAVENDER, BERRY];
    const flagCount = this.arena.size === 'large' ? 18 : 14;
    const spanStart = 170;
    const spanEnd = w - 170;
    for (let i = 0; i < flagCount; i++) {
      const u = i / Math.max(1, flagCount - 1);
      const fx = spanStart + u * (spanEnd - spanStart);
      const sag = Math.sin(u * Math.PI) * 18;
      const fy = 208 - sag;
      const flag = this.addMesh(
        new THREE.ConeGeometry(13, 24, 3),
        this.matStandard(buntingColors[i % buntingColors.length], { roughness: 0.78 }),
        fx,
        fy,
        34
      );
      flag.rotation.z = Math.PI;
      flag.scale.set(1, 1, 0.2);
    }

    // West upper north wall: 3 clustered Wooden Hexagon Wall Cat Cubbies (cleanly placed in the open bay between West Cat Tree & West Sky Tower!)
    const hexBaseX = Math.round((this.arena.size === 'large' ? 290 : 212) * ARENA_LINEAR_SCALE);
    const hexPositions: [number, number, number][] = [
      [hexBaseX, 152, BUTTER],
      [hexBaseX + 64, 126, CORAL],
      [hexBaseX + 64, 180, MINT],
    ];
    for (const [hx, hy, padCol] of hexPositions) {
      const ring = this.addMesh(new THREE.TorusGeometry(27, 4.8, 6, 6), birchMat, hx, hy, 40);
      ring.rotation.z = Math.PI / 6;
      this.addMesh(
        new THREE.CylinderGeometry(23, 23, 22, 6),
        this.matStandard(OAT, { roughness: 0.85 }),
        hx,
        hy,
        32
      ).rotation.x = Math.PI / 2;
      this.addMesh(
        new RoundedBoxGeometry(28, 7, 18, 2, 2),
        this.matStandard(padCol, { roughness: 0.88 }),
        hx,
        hy - 15,
        39
      );
    }

    // East upper north wall: Birch Pegboard Toy Wall cleanly framed in the open bay!
    const pegX = w - Math.round((this.arena.size === 'large' ? 340 : 238) * ARENA_LINEAR_SCALE);
    this.addMesh(new RoundedBoxGeometry(156, 94, 8, 2, 3), this.matStandard(BIRCH_LIGHT), pegX, 146, 33);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        this.addMesh(
          new THREE.CylinderGeometry(2.2, 2.2, 8, 8),
          this.matStandard(BIRCH_DARK),
          pegX - 54 + c * 27,
          122 + r * 24,
          38
        ).rotation.x = Math.PI / 2;
      }
    }
    this.addMesh(new RoundedBoxGeometry(74, 6, 18, 2, 2), birchMat, pegX - 28, 158, 42);
    this.addMesh(new THREE.SphereGeometry(8.5, 12, 10), this.matStandard(CORAL), pegX - 44, 169, 43);
    this.addMesh(new THREE.SphereGeometry(7.5, 12, 10), this.matStandard(MINT), pegX - 22, 168, 43);
    this.addMesh(new THREE.SphereGeometry(8, 12, 10), this.matStandard(LAVENDER), pegX - 2, 168, 43);
    const wand = this.addMesh(new THREE.CylinderGeometry(1.4, 1.4, 66, 8), birchMat, pegX + 38, 146, 40);
    wand.rotation.z = 0.28;
    const feather = this.addMesh(new THREE.ConeGeometry(9, 22, 6), this.matStandard(BERRY), pegX + 48, 114, 41);
    feather.rotation.z = Math.PI + 0.25;
  }

  private buildFurniture(o: RectObstacle) {
    const x = o.x + o.w / 2;
    const z = o.y + o.h / 2;
    const top = o.surfaceHeight ?? 48;
    const isWest = x < this.arena.width / 2;
    const accent = isWest ? CORAL : MINT;

    const birchMat = this.matStandard(BIRCH, {
      map: this.woodTex.map,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.35,
      roughness: 0.62,
    });
    const sisalMat = this.matStandard(0xd6b582, {
      map: this.sisalTex.map,
      bumpMap: this.sisalTex.bumpMap,
      bumpScale: 1.4,
      roughness: 0.92,
    });
    const plushMat = (col: number) =>
      this.matStandard(col, {
        roughness: 0.88,
        bumpMap: this.plushBump,
        bumpScale: 0.8,
      });

    switch (o.prop) {
      case 'sky-perch': {
        // TRAMPOLINE-ONLY ULTRA-HIGH SKY SNIPER TOWER (h = 192)!
        // Dramatic towering birch stilts + tall central sisal column + dual cross-collars + golden watchtower deck!
        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 2, 3), birchMat, x, 5, z);
        this.addMesh(new THREE.CylinderGeometry(15, 18, top - 16, 20), sisalMat, x, top / 2, z);
        for (const [dx, dz] of [
          [-o.w * 0.38, -o.h * 0.36],
          [o.w * 0.38, -o.h * 0.36],
          [-o.w * 0.38, o.h * 0.36],
          [o.w * 0.38, o.h * 0.36],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(4.2, 5.4, top - 14, 12), birchMat, x + dx, top / 2, z + dz);
        }
        // Two decorative structural collar rings so the soaring height reads unmistakably!
        for (const frac of [0.34, 0.67]) {
          const cy = top * frac;
          this.addMesh(new RoundedBoxGeometry(o.w - 8, 6.5, o.h - 8, 2, 2), birchMat, x, cy, z);
          this.addMesh(new RoundedBoxGeometry(o.w - 5, 3.8, o.h - 5, 2, 1.5), plushMat(accent), x, cy + 4, z);
        }
        // High panoramic lookout deck flush at `top` (192) with gleaming gold brass rim & matching bullseye pad
        this.addMesh(new RoundedBoxGeometry(o.w + 4, 12, o.h + 4, 3, 4), birchMat, x, top - 6, z);
        this.addMesh(new RoundedBoxGeometry(o.w + 8, 5, o.h + 8, 2, 1.5), this.matStandard(BRASS, { roughness: 0.3, metalness: 0.68 }), x, top - 11, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 8, 4.5, o.h - 8, 3, 2.5), plushMat(CREAM), x, top - 1.2, z);
        this.addMesh(new THREE.CylinderGeometry(26, 26, 1.8, 24), plushMat(accent), x, top + 0.5, z, this.root, false);
        this.addMesh(new THREE.CylinderGeometry(14, 14, 2.1, 24), plushMat(BUTTER), x, top + 0.7, z, this.root, false);
        // Tall lookout flagpole pennant on rear-outer corner
        const poleX = x + (isWest ? -o.w * 0.4 : o.w * 0.4);
        const poleZ = z - o.h * 0.38;
        this.addMesh(new THREE.CylinderGeometry(1.8, 2.2, 34, 8), this.matStandard(BRASS, { roughness: 0.3, metalness: 0.7 }), poleX, top + 16, poleZ);
        const flag = this.addMesh(new THREE.ConeGeometry(9, 20, 3), plushMat(accent), poleX + (isWest ? 9 : -9), top + 27, poleZ);
        flag.rotation.z = isWest ? -Math.PI / 2 : Math.PI / 2;
        flag.scale.set(1, 1, 0.2);
        this.addSwayingPomPom(x, top - 12, z + o.h * 0.4, 30, BUTTER, x * 0.03 + 0.7, 0.26);
        break;
      }

      case 'cubby-step-1':
      case 'cubby-step-2': {
        // Stepped Scandinavian Birch Cat Bookshelf Cubbies (Tier 1 = 46 [1 tall row], Tier 2 = 94 [3 stacked rows]!)
        const tiers = o.prop === 'cubby-step-2' ? 3 : 1;
        const rowPitch = (top - 14) / tiers;
        this.addMesh(new RoundedBoxGeometry(o.w, top - 5, o.h, 2, 3), birchMat, x, (top - 5) / 2, z);
        for (let t = 0; t < tiers; t++) {
          const cy = 9 + (t + 0.5) * rowPitch;
          this.addMesh(
            new THREE.BoxGeometry(o.w - 14, Math.min(22, rowPitch - 5), 10),
            this.matStandard(WALNUT, { roughness: 0.9 }),
            x,
            cy,
            z + o.h / 2 - 4,
            this.root,
            false
          );
          const cols = isWest ? [CORAL, BUTTER, MINT] : [MINT, BUTTER, LAVENDER];
          for (let b = -1; b <= 1; b++) {
            this.addMesh(
              new THREE.BoxGeometry(11, Math.min(16, rowPitch - 9) + (b === 0 ? 2 : 0), 10),
              plushMat(cols[(b + 1 + t) % cols.length]),
              x + b * 15,
              cy - 2,
              z + o.h / 2 - 2
            );
          }
        }
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 6, o.h + 2, 2, 2.5), birchMat, x, top - 3, z);
        this.addMesh(
          new RoundedBoxGeometry(o.w - 10, 3.5, o.h - 10, 2, 1.8),
          plushMat(o.prop === 'cubby-step-2' ? (isWest ? PEACH : SAGE) : CREAM),
          x,
          top - 0.5,
          z
        );
        break;
      }

      case 'castle-step': {
        // Corrugated cardboard flanking stepping cube (Tier 1, h = 46) beside the 2-story Center Cat Castle!
        const cardMat = this.matStandard(0xc88f56, {
          map: this.cardboardTex.sideMap,
          roughness: 0.86,
        });
        this.addMesh(new RoundedBoxGeometry(o.w, top - 5, o.h, 2, 3), cardMat, x, (top - 5) / 2, z);
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 6, o.h + 2, 2, 2.5), birchMat, x, top - 3, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 3.5, o.h - 10, 2, 1.8), plushMat(CREAM), x, top - 0.5, z);
        this.addMesh(
          new THREE.CylinderGeometry(8.5, 8.5, 3, 14),
          this.matStandard(CHARCOAL, { roughness: 0.95 }),
          x,
          top * 0.44,
          z + o.h / 2
        ).rotation.x = Math.PI / 2;
        break;
      }

      case 'loft-deck': {
        // Elevated 2nd-Tier Tunnel Docking Loft (h = 94 — clearly open-air stilt loft towering above its h=46 step!)
        const g = new THREE.Group();
        const loftAccent = z < this.arena.height / 2 ? CORAL : MINT;
        for (const [dx, dz] of [
          [-o.w * 0.4, -o.h * 0.38],
          [o.w * 0.4, -o.h * 0.38],
          [-o.w * 0.4, o.h * 0.38],
          [o.w * 0.4, o.h * 0.38],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(5.2, 6.2, top - 8, 12), birchMat, x + dx, (top - 8) / 2, z + dz, g);
        }
        // Mid-height open wooden bracing frame so the tall 94-unit stilt elevation reads instantly
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 5, o.h - 12, 2, 2), birchMat, x, top * 0.45, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 3, 3.5), birchMat, x, top - 5, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 5, o.h + 2, 2, 1.5), plushMat(loftAccent), x, top - 9.5, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4, o.h - 10, 3, 2), plushMat(CREAM), x, top - 1, z, g);
        this.root.add(g);
        this.occlusionFader.addBox(g, o, top, { minAlpha: 0.28 });
        break;
      }

      case 'loft-step': {
        // Cute birch cat-stair ottoman right beside each Elevated Tunnel Loft (0 -> 30 -> 60)!
        for (const [dx, dz] of [
          [-o.w * 0.34, -o.h * 0.34],
          [o.w * 0.34, -o.h * 0.34],
          [-o.w * 0.34, o.h * 0.34],
          [o.w * 0.34, o.h * 0.34],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(4.2, 4.8, top - 7, 10), birchMat, x + dx, (top - 7) / 2, z + dz);
        }
        this.addMesh(new RoundedBoxGeometry(o.w, 8, o.h, 2, 3), birchMat, x, top - 4, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 8, 3.5, o.h - 8, 2, 1.8), plushMat(OAT), x, top - 0.8, z);
        break;
      }

      case 'cat-tree-top': {
        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 2, 3), birchMat, x, 5, z);
        for (const [dx, dz] of [
          [-o.w * 0.3, -o.h * 0.26],
          [o.w * 0.3, -o.h * 0.26],
          [-o.w * 0.3, o.h * 0.26],
          [o.w * 0.3, o.h * 0.26],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(8.5, 8.5, top - 14, 16), sisalMat, x + dx, (top - 10) / 2 + 4, z + dz);
        }
        // Cozy mid-level enclosed plush cat condo cubby
        this.addMesh(new RoundedBoxGeometry(o.w - 14, 46, o.h - 16, 3, 5), plushMat(OAT), x, 36, z);
        this.addMesh(
          new THREE.CylinderGeometry(17, 17, 6, 18),
          this.matStandard(CHARCOAL, { roughness: 0.95 }),
          x,
          31,
          z + o.h / 2 - 7
        ).rotation.x = Math.PI / 2;
        for (const s of [-1, 1]) {
          const ear = this.addMesh(
            new THREE.ConeGeometry(7, 12, 3),
            this.matStandard(CHARCOAL, { roughness: 0.95 }),
            x + s * 11,
            46,
            z + o.h / 2 - 7
          );
          ear.scale.z = 0.35;
        }
        // Plush crown lookout platform flush at `top` with rich accent trim
        this.addMesh(new RoundedBoxGeometry(o.w, 12, o.h, 3, 4), birchMat, x, top - 6, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 5, o.h - 10, 3, 2.5), plushMat(OAT), x, top - 1.5, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 28, 1.5, o.h - 28, 2, 1), plushMat(accent), x, top + 0.3, z, this.root, false);
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 5, o.h + 2, 2, 1.5), plushMat(accent), x, top - 11, z);
        const domeRim = this.addMesh(
          new THREE.TorusGeometry(20, 2.8, 8, 24),
          birchMat,
          x + (isWest ? -20 : 20),
          top - 10,
          z + o.h / 2 - 4
        );
        domeRim.rotation.x = Math.PI / 2;
        this.addSwayingPomPom(
          x + (isWest ? 32 : -32),
          top - 12,
          z + o.h / 2 - 6,
          24,
          isWest ? BUTTER : LAVENDER,
          x * 0.03
        );
        break;
      }

      case 'cat-tree-mid': {
        const g = new THREE.Group();
        this.addMesh(new RoundedBoxGeometry(o.w, 8, o.h, 2, 3), birchMat, x, 4, z, g);
        this.addMesh(new THREE.CylinderGeometry(16, 17, top - 12, 20), sisalMat, x, (top - 8) / 2 + 4, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w, 11, o.h, 3, 4), birchMat, x, top - 5.5, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4.5, o.h - 10, 3, 2), plushMat(CREAM), x, top - 1.2, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 4.5, o.h + 2, 2, 1.5), plushMat(BUTTER), x, top - 10, z, g);
        this.addSwayingPomPom(x, top - 11, z + o.h / 2 - 8, 22, accent, x * 0.05 + 1.4, 0.24, g);
        this.root.add(g);
        this.occlusionFader.addBox(g, o, top, { minAlpha: 0.28 });
        break;
      }

      case 'cat-tree-step': {
        this.addMesh(new RoundedBoxGeometry(o.w, 7, o.h, 2, 3), birchMat, x, 3.5, z);
        for (const dx of [-o.w * 0.28, o.w * 0.28]) {
          this.addMesh(new THREE.CylinderGeometry(9.5, 9.5, top - 10, 14), sisalMat, x + dx, (top - 6) / 2 + 2, z);
        }
        this.addMesh(new RoundedBoxGeometry(o.w, 9, o.h, 3, 3.5), birchMat, x, top - 4.5, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4, o.h - 10, 2, 2), plushMat(OAT), x, top - 1, z);
        break;
      }

      case 'play-tower': {
        // Center Hero: Tall 2-Story Corrugated Cardboard Cat Castle (h = 94 — clearly 2x taller than its h=46 steps!)
        const g = new THREE.Group();
        const cardMat = this.matStandard(0xc88f56, {
          map: this.cardboardTex.sideMap,
          roughness: 0.86,
        });
        const frontTex = makeCastleFrontTexture();
        this.ownedTextures.push(frontTex);
        const bodyH = top - 8;
        this.addMesh(new RoundedBoxGeometry(o.w, bodyH, o.h, 2, 4), cardMat, x, bodyH / 2, z, g);
        // Ground-floor castle facade (doorway + windows)
        this.addMesh(
          new THREE.PlaneGeometry(o.w - 8, 52),
          this.matStandard(0xffffff, { map: frontTex, roughness: 0.86 }),
          x,
          26,
          z + o.h / 2 + 0.5,
          g,
          false
        );
        // 2nd-story horizontal birch floor divider + upper castle windows so the 2-story height is unmistakable!
        this.addMesh(new RoundedBoxGeometry(o.w + 5, 5.5, o.h + 5, 2, 2), birchMat, x, 50, z, g);
        for (const wx of [-46, 0, 46]) {
          this.addMesh(
            new THREE.CylinderGeometry(10.5, 10.5, 3, 16),
            this.matStandard(CHARCOAL, { roughness: 0.95 }),
            x + wx,
            68,
            z + o.h / 2,
            g
          ).rotation.x = Math.PI / 2;
        }
        const merlonCount = 5;
        for (let i = 0; i < merlonCount; i++) {
          const mx = o.x + 18 + (i / (merlonCount - 1)) * (o.w - 36);
          this.addMesh(new THREE.BoxGeometry(20, 8, 6), cardMat, mx, top - 7, z + o.h / 2 + 1, g);
          this.addMesh(new THREE.BoxGeometry(20, 8, 6), cardMat, mx, top - 7, z - o.h / 2 - 1, g);
        }
        // Honey-birch roof rim + rich mint-teal quilted rooftop landing pad
        this.addMesh(new RoundedBoxGeometry(o.w + 4, 8, o.h + 4, 2, 3), birchMat, x, top - 4, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 12, 4.5, o.h - 12, 3, 2.2), plushMat(CREAM), x, top - 1, z, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 26, 2, o.h - 26, 2, 1), plushMat(SAGE), x, top + 0.4, z, g, false);
        this.root.add(g);
        this.occlusionFader.addBox(g, o, top, { minAlpha: 0.28 });
        break;
      }

      case 'plush-bed': {
        // South Cozy Tufted Cat Lounge Bed! Warm coral-terracotta bolster + butter-cream tufted mat
        this.addMesh(new RoundedBoxGeometry(o.w, 9, o.h, 3, 4), birchMat, x, 4.5, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 4, top - 10, o.h - 4, 4, 8), plushMat(CORAL), x, (top - 6) / 2 + 5, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 22, 5, o.h - 20, 3, 3), plushMat(CREAM), x, top - 1.5, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 42, 1.8, o.h - 36, 2, 1), plushMat(BUTTER), x, top + 0.2, z, this.root, false);
        // Soft coral bolster rim along South edge
        this.addMesh(
          new THREE.CapsuleGeometry(7.5, o.w - 44, 6, 12),
          plushMat(CORAL),
          x,
          top + 2.5,
          z + o.h / 2 - 10
        ).rotation.z = Math.PI / 2;
        // Cute plush mint fish pillow tucked at corner
        const fish = this.addMesh(
          new THREE.SphereGeometry(11, 12, 10),
          plushMat(MINT),
          x + o.w * 0.32,
          top + 4,
          z + o.h * 0.24
        );
        fish.scale.set(1.5, 0.55, 0.85);
        fish.rotation.y = -0.35;
        break;
      }

      case 'toy-bench': {
        this.addMesh(new RoundedBoxGeometry(o.w, 8, o.h, 2, 3), birchMat, x, top - 4, z);
        this.addMesh(new RoundedBoxGeometry(o.w - 12, 4, o.h - 12, 2, 2), plushMat(OAT), x, top - 0.8, z);
        this.addMesh(new THREE.BoxGeometry(8, top - 6, o.h - 6), birchMat, o.x + 6, (top - 6) / 2, z);
        this.addMesh(new THREE.BoxGeometry(8, top - 6, o.h - 6), birchMat, o.x + o.w - 6, (top - 6) / 2, z);
        this.addMesh(new THREE.BoxGeometry(o.w - 12, 5, o.h - 8), birchMat, x, 5, z);
        const binColors = isWest ? [CORAL, BUTTER, MINT] : [MINT, BUTTER, LAVENDER];
        const binW = (o.w - 30) / 3;
        for (let i = 0; i < 3; i++) {
          const bx = o.x + 15 + (i + 0.5) * binW;
          this.addMesh(
            new RoundedBoxGeometry(binW - 6, top - 16, o.h - 12, 2, 3),
            plushMat(binColors[i]),
            bx,
            (top - 10) / 2 + 2,
            z + 2
          );
          this.addMesh(
            new THREE.BoxGeometry(14, 3.2, 4),
            this.matStandard(BRASS, { roughness: 0.32, metalness: 0.65 }),
            bx,
            top * 0.52,
            z + o.h / 2 - 3
          );
        }
        break;
      }

      case 'sisal-post': {
        const r = o.w * 0.46;
        const postH = 88;
        this.addMesh(new THREE.CylinderGeometry(r + 3, r + 4, 10, 24), birchMat, x, 5, z);
        this.addMesh(new THREE.CylinderGeometry(r * 0.72, r * 0.78, postH - 16, 22), sisalMat, x, postH / 2 + 2, z);
        this.addMesh(new THREE.CylinderGeometry(r * 0.88, r * 0.88, 9, 24), plushMat(accent), x, postH - 4, z);
        this.addMesh(new THREE.SphereGeometry(r * 0.55, 16, 12), plushMat(CREAM), x, postH + 4, z).scale.set(1, 0.75, 1);
        for (const s of [-1, 1]) {
          const ear = this.addMesh(new THREE.ConeGeometry(6.5, 13, 8), plushMat(accent), x + s * 10, postH + 14, z);
          ear.rotation.z = -s * 0.28;
        }
        this.addSwayingPomPom(x + (isWest ? 16 : -16), postH - 8, z + 10, 26, BUTTER, x * 0.04 + 2.2, 0.25);
        break;
      }

      case 'play-box': {
        const cardMat = this.matStandard(0xc99056, {
          map: this.cardboardTex.sideMap,
          roughness: 0.86,
        });
        this.addMesh(new RoundedBoxGeometry(o.w, top, o.h, 2, 3), cardMat, x, top / 2, z);
        this.addMesh(new THREE.BoxGeometry(16, top + 0.6, o.h + 0.6), this.matStandard(CREAM), x, top / 2, z);
        this.addMesh(
          new THREE.CylinderGeometry(11, 11, 3, 16),
          this.matStandard(CHARCOAL, { roughness: 0.95 }),
          x,
          top * 0.48,
          z + o.h / 2
        ).rotation.x = Math.PI / 2;
        break;
      }

      case 'paw-cushion': {
        const r = o.w / 2;
        this.addMesh(new THREE.CylinderGeometry(r, r * 0.96, top, 24), plushMat(OAT), x, top / 2, z);
        this.addMesh(new THREE.CylinderGeometry(r * 0.42, r * 0.44, 2.2, 18), plushMat(CORAL), x, top + 0.5, z + 6);
        for (const [dx, dz] of [
          [-18, -8],
          [-6, -16],
          [6, -16],
          [18, -8],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(6.8, 7.2, 2.2, 14), plushMat(CORAL), x + dx, top + 0.5, z + dz);
        }
        break;
      }

      case 'scratch-divider': {
        this.addMesh(new RoundedBoxGeometry(o.w, 66, o.h, 2, 4), birchMat, x, 33, z);
        this.addMesh(
          new RoundedBoxGeometry(o.w - 14, 52, o.h - 10, 2, 3),
          this.matStandard(0xc88f56, { map: this.cardboardTex.sideMap, roughness: 0.88 }),
          x,
          34,
          z
        );
        this.addMesh(new RoundedBoxGeometry(o.w + 4, 8, o.h + 4, 2, 3), plushMat(accent), x, 66, z);
        break;
      }
    }
  }

  /**
   * Builds Signature Terrain #1: 3D Rising Plush Striped Express Cat Tunnel!
   * Smoothly climbs from floor level (aZ = 0) up to an elevated 2nd-tier loft (bZ = 60)
   * supported by cute birch stilt cradles, with live 3D traveling bulge animation!
   */
  private buildCatTunnel(tunnel: CatTunnel) {
    const r = tunnel.radius;
    const aZ = tunnel.aZ ?? 0;
    const bZ = tunnel.bZ ?? 0;
    const ctrlZ = tunnel.ctrlZ ?? (aZ + bZ) * 0.5;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(tunnel.a.x, aZ + r * 0.92, tunnel.a.y),
      new THREE.Vector3(tunnel.ctrl.x, ctrlZ + r * 0.92, tunnel.ctrl.y),
      new THREE.Vector3(tunnel.b.x, bZ + r * 0.92, tunnel.b.y)
    );
    const tubularSegments = 64;
    const radialSegments = 16;
    const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, r, radialSegments, false);

    const posAttr = tubeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const py = posAttr.getY(i);
      if (py < 1.5) posAttr.setY(i, 1.5);
    }
    posAttr.needsUpdate = true;
    tubeGeo.computeVertexNormals();

    const basePos = new Float32Array(posAttr.array.length);
    basePos.set(posAttr.array as Float32Array);
    const ringCenters = new Float32Array((tubularSegments + 1) * 3);
    const tmp = new THREE.Vector3();
    for (let s = 0; s <= tubularSegments; s++) {
      curve.getPointAt(s / tubularSegments, tmp);
      ringCenters[s * 3] = tmp.x;
      ringCenters[s * 3 + 1] = tmp.y;
      ringCenters[s * 3 + 2] = tmp.z;
    }

    const fabricTex = makeTunnelFabricTexture(tunnel.color, tunnel.accentColor);
    const arcLen = curve.getLength();
    fabricTex.repeat.set(Math.max(4, Math.round(arcLen / 115)), 1);
    this.ownedTextures.push(fabricTex);
    const tubeMat = this.matStandard(0xffffff, {
      map: fabricTex,
      bumpMap: this.plushBump,
      bumpScale: 0.75,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    const fadeParts: THREE.Object3D[] = [mesh];

    // Cute birch wooden support stilts holding up the elevated portion of the 3D rising tunnel!
    const stiltMat = this.matStandard(BIRCH, {
      map: this.woodTex.map,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.3,
      roughness: 0.62,
    });
    for (const st of [0.38, 0.62, 0.84]) {
      const tz = evalTunnelZ(tunnel, st);
      if (tz < 12) continue;
      const pt = evalTunnelPos(tunnel, st);
      const tan = evalTunnelTangent(tunnel, st);
      const yaw = Math.atan2(tan.x, tan.y);
      const stilt = new THREE.Group();
      stilt.position.set(pt.x, 0, pt.y);
      stilt.rotation.y = yaw;
      // Twin slender birch A-frame legs + curved saddle cradle right beneath the plush tube
      for (const side of [-1, 1]) {
        const leg = this.addMesh(
          new THREE.CylinderGeometry(3.2, 4.0, tz + 6, 10),
          stiltMat,
          side * (r * 0.62),
          (tz + 4) / 2,
          0,
          stilt
        );
        leg.rotation.z = side * 0.14;
      }
      this.addMesh(
        new THREE.BoxGeometry(r * 1.45, 4.5, 8),
        stiltMat,
        0,
        tz + 1,
        0,
        stilt
      );
      this.root.add(stilt);
      fadeParts.push(stilt);
    }

    const chevronTex = makeChevronTexture(tunnel.color);
    this.ownedTextures.push(chevronTex);
    const chevrons: THREE.MeshBasicMaterial[] = [];

    for (const end of ['a', 'b'] as const) {
      const pt = end === 'a' ? tunnel.a : tunnel.b;
      const endZ = end === 'a' ? aZ : bZ;
      const rawTan = evalTunnelTangent(tunnel, end === 'a' ? 0 : 1);
      const inX = end === 'a' ? rawTan.x : -rawTan.x;
      const inY = end === 'a' ? rawTan.y : -rawTan.y;
      const yaw = Math.atan2(inX, inY);

      const mouth = new THREE.Group();
      mouth.position.set(pt.x, endZ + r * 0.92, pt.y);
      mouth.rotation.y = yaw;

      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(r, 4.6, 10, 24),
        this.matStandard(CREAM, { roughness: 0.88, bumpMap: this.plushBump, bumpScale: 0.65 })
      );
      cuff.castShadow = true;
      mouth.add(cuff);

      const hole = new THREE.Mesh(
        new THREE.CircleGeometry(r - 2.5, 20),
        this.matStandard(0x21181c, { roughness: 0.98, side: THREE.DoubleSide })
      );
      hole.position.z = 7;
      mouth.add(hole);
      this.root.add(mouth);
      fadeParts.push(mouth);

      const pom = this.addSwayingPomPom(
        pt.x - inX * 4,
        endZ + r * 1.78,
        pt.y - inY * 4,
        10,
        tunnel.color,
        pt.x * 0.02 + pt.y * 0.01,
        0.26
      );
      fadeParts.push(pom);

      const chevMat = new THREE.MeshBasicMaterial({
        map: chevronTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      chevrons.push(chevMat);
      const chev = new THREE.Mesh(new THREE.PlaneGeometry(38, 38), chevMat);
      chev.rotation.x = -Math.PI / 2;
      chev.rotation.z = -Math.atan2(inX, -inY);
      chev.position.set(pt.x - inX * (r + 16), endZ + 1.4, pt.y - inY * (r + 16));
      this.root.add(chev);
    }

    // Sample centerline slices so any cat occluded behind/under this tunnel turns it translucent
    const slices: CurveSlice[] = [];
    const sampleCount = 20;
    const samplePt = new THREE.Vector3();
    for (let i = 0; i <= sampleCount; i++) {
      curve.getPointAt(i / sampleCount, samplePt);
      slices.push({ x: samplePt.x, y: samplePt.y, z: samplePt.z, r });
    }
    this.occlusionFader.addCurve(fadeParts, slices, {
      ignoreTunnelId: tunnel.id,
      minAlpha: 0.25,
    });

    this.tunnels.push({
      tunnel,
      tubeGeo,
      basePos,
      ringCenters,
      tubularSegments,
      radialSegments,
      mesh,
      chevrons,
    });
  }

  /**
   * Builds Signature Terrain #2: Bouncy Cat Hammock / Trampoline!
   */
  private buildBouncyHammock(tr: CatTrampoline) {
    const { pos, radius: r, surfaceHeight: h, color } = tr;
    const birchMat = this.matStandard(BIRCH_DARK, {
      map: this.woodTex.map,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.35,
      roughness: 0.58,
    });
    const brassMat = this.matStandard(BRASS, { roughness: 0.3, metalness: 0.72 });

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const lx = pos.x + Math.cos(a) * (r - 2);
      const lz = pos.y + Math.sin(a) * (r - 2);
      const leg = this.addMesh(new THREE.CylinderGeometry(4.8, 6.4, h + 3, 12), birchMat, lx, h / 2, lz);
      leg.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16);
      this.addMesh(
        new THREE.SphereGeometry(3.4, 10, 8),
        brassMat,
        pos.x + Math.cos(a) * (r + 2.5),
        h - 1,
        pos.y + Math.sin(a) * (r + 2.5)
      );
    }

    const hoop = this.addMesh(new THREE.TorusGeometry(r, 6.0, 12, 36), birchMat, pos.x, h - 1, pos.y);
    hoop.rotation.x = Math.PI / 2;

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const strap = this.addMesh(
        new THREE.BoxGeometry(8, 2.2, 4),
        this.matStandard(CREAM, { roughness: 0.7 }),
        pos.x + Math.cos(a) * (r - 5),
        h - 1.2,
        pos.y + Math.sin(a) * (r - 5)
      );
      strap.rotation.y = -a;
    }

    const matTex = makeTrampolineMatTexture(color);
    this.ownedTextures.push(matTex);
    const matMesh = this.addMesh(
      new THREE.CylinderGeometry(r - 5.5, r - 6.5, 3.6, 36),
      this.matStandard(0xffffff, {
        map: matTex,
        bumpMap: this.plushBump,
        bumpScale: 0.45,
        roughness: 0.64,
      }),
      pos.x,
      h - 1.2,
      pos.y
    );

    const pulseMat = new THREE.MeshBasicMaterial({
      color: 0xffd966,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pulseRing = new THREE.Mesh(new THREE.RingGeometry(r - 4, r + 1.5, 36), pulseMat);
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.set(pos.x, h + 3, pos.y);
    this.root.add(pulseRing);

    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xfff4d0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing = new THREE.Mesh(new THREE.RingGeometry(r * 0.75, r * 0.92, 36), shockMat);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.position.set(pos.x, h + 4, pos.y);
    shockRing.visible = false;
    this.root.add(shockRing);

    this.hammocks.push({
      trampoline: tr,
      matMesh,
      baseY: h - 1.2,
      pulseRing,
      pulseMat,
      shockRing,
      shockMat,
    });
  }

  setShadows(enabled: boolean, mapSize: number) {
    this.sun.castShadow = enabled;
    const shadow = this.sun.shadow;
    if (enabled && shadow.mapSize.x !== mapSize) {
      shadow.mapSize.set(mapSize, mapSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  update(time: number, engine?: GameEngine) {
    for (const s of this.sways) {
      s.pivot.rotation.z = Math.sin(time * 2.2 + s.seed) * s.amp;
      s.pivot.rotation.x = Math.cos(time * 1.7 + s.seed * 1.3) * (s.amp * 0.65);
    }

    for (const tr of this.tunnels) {
      const pulse = 0.68 + 0.28 * Math.sin(time * 4.2);
      for (const cm of tr.chevrons) cm.opacity = pulse;

      const activeBulges: number[] = [];
      if (engine) {
        for (const p of engine.players) {
          if (p.tunnelState && p.tunnelState.tunnelId === tr.tunnel.id) {
            const t =
              p.tunnelState.fromEnd === 'a'
                ? p.tunnelState.progress
                : 1 - p.tunnelState.progress;
            activeBulges.push(t);
          }
        }
      }

      const posAttr = tr.tubeGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const base = tr.basePos;
      const centers = tr.ringCenters;
      const ringVerts = tr.radialSegments + 1;

      if (activeBulges.length === 0) {
        if (tr.mesh.userData.wasBulged) {
          arr.set(base);
          posAttr.needsUpdate = true;
          tr.tubeGeo.computeVertexNormals();
          tr.mesh.userData.wasBulged = false;
        }
      } else {
        tr.mesh.userData.wasBulged = true;
        for (let s = 0; s <= tr.tubularSegments; s++) {
          const u = s / tr.tubularSegments;
          let bulge = 0;
          for (const bt of activeBulges) {
            const d = (u - bt) / 0.075;
            bulge = Math.max(bulge, Math.exp(-d * d));
          }
          const cx = centers[s * 3];
          const cy = centers[s * 3 + 1];
          const cz = centers[s * 3 + 2];
          const scale = 1 + bulge * 0.5;
          const wiggleY = bulge * Math.sin(time * 32 + u * 22) * 4.2;

          for (let r = 0; r < ringVerts; r++) {
            const vi = (s * ringVerts + r) * 3;
            arr[vi] = cx + (base[vi] - cx) * scale;
            arr[vi + 1] = Math.max(1.5, cy + (base[vi + 1] - cy) * scale + wiggleY);
            arr[vi + 2] = cz + (base[vi + 2] - cz) * scale;
          }
        }
        posAttr.needsUpdate = true;
        tr.tubeGeo.computeVertexNormals();
      }
    }

    for (const h of this.hammocks) {
      const idleWave = Math.sin(time * 3.4 + h.trampoline.pos.x * 0.01);
      h.pulseRing.position.y = h.trampoline.surfaceHeight + 2.6 + idleWave * 2.2;
      h.pulseRing.scale.setScalar(0.98 + 0.04 * idleWave);
      h.pulseMat.opacity = 0.36 + 0.18 * idleWave;

      const age = engine?.trampolineBounceAge.get(h.trampoline.id);
      if (age !== undefined && age < 0.75) {
        const damped = Math.exp(-age * 6.5) * Math.sin(age * 28);
        h.matMesh.position.y = h.baseY - damped * 8.5;
        const stretch = 1 + damped * 0.08;
        h.matMesh.scale.set(stretch, 1, stretch);

        const shockU = Math.min(1, age / 0.36);
        if (shockU < 1) {
          h.shockRing.visible = true;
          h.shockRing.scale.setScalar(1 + shockU * 0.75);
          h.shockRing.position.y = h.trampoline.surfaceHeight + 4 + shockU * 14;
          h.shockMat.opacity = 0.75 * (1 - shockU);
        } else {
          h.shockRing.visible = false;
        }
      } else {
        h.matMesh.position.y = h.baseY;
        h.matMesh.scale.set(1, 1, 1);
        h.shockRing.visible = false;
      }
    }
    this.occlusionFader.update(engine);
  }

  dispose() {
    this.occlusionFader.dispose();
    this.sun.shadow.dispose();
    const materials = new Set<THREE.Material>();
    this.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      const mat = node.material;
      if (Array.isArray(mat)) {
        for (const m of mat) materials.add(m);
      } else {
        materials.add(mat);
      }
    });
    for (const mat of materials) mat.dispose();
    for (const tex of this.ownedTextures) tex.dispose();
  }
}
