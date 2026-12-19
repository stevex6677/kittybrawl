import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  ARENA_LINEAR_SCALE,
  ARENA_WIDTH,
  evalTunnelPos,
  evalTunnelTangent,
  evalTunnelZ,
  LIVING_OPENING,
  WALL_THICKNESS,
} from '../arena';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, CatTrampoline, CatTunnel, RectObstacle } from '../types';
import { panelMoulding, windowWall } from './livingRoomTrim';
import { OcclusionFader, type CurveSlice } from './occlusionFade';
import { bayWindowSun, PlaygroundPhoto } from './playgroundPhoto';
import { freezeStaticHierarchy, type AmbientKind3D, type IArenaScene3D } from './sceneBase3d';
import {
  createCardboardTextures,
  createFurnitureWoodTextures,
  createRectAoTexture,
  createSisalTextures,
  createSoftShadowTexture,
  createUpholsteryBumpTexture,
} from './textures';

// Refined Scandinavian-Japanese sunlit playroom palette (balanced for ACESFilmic + HDRI + AO)
const BIRCH = 0xc9925a;
const BIRCH_LIGHT = 0xdfb17d;
const BIRCH_DARK = 0x9b683b;
const WALNUT = 0x6f4329;
const CREAM = 0xf2dfc0;
const OAT = 0xdec7a4;
const CORAL = 0xd26b54;
const PEACH = 0xe09479;
const BUTTER = 0xdfa94f;
const MINT = 0x4d988c;
const SAGE = 0x71ad9e;
const LAVENDER = 0x8d6fb3;
const BERRY = 0xc25d7d;
const BRASS = 0xdab160;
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

interface SconceGlowRig {
  mat: THREE.MeshBasicMaterial;
  baseOpacity: number;
  seed: number;
}

// -----------------------------------------------------------------------------
// Procedural Canvas Textures for Classic Fallback, Tactile Play-Mat, Art & Terrain
// -----------------------------------------------------------------------------

function makeWarmHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 224, 168, 0.92)');
  grad.addColorStop(0.35, 'rgba(255, 198, 128, 0.44)');
  grad.addColorStop(0.7, 'rgba(255, 174, 96, 0.12)');
  grad.addColorStop(1, 'rgba(255, 160, 82, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 228, 168, 0.72)');
  grad.addColorStop(0.38, 'rgba(255, 214, 146, 0.34)');
  grad.addColorStop(0.8, 'rgba(255, 200, 126, 0.08)');
  grad.addColorStop(1, 'rgba(255, 192, 118, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  // Subtle horizontal edge fade + 3-bay mullion shadow strips
  g.globalCompositeOperation = 'destination-in';
  const hFade = g.createLinearGradient(0, 0, 256, 0);
  hFade.addColorStop(0, 'rgba(0,0,0,0)');
  hFade.addColorStop(0.12, 'rgba(0,0,0,1)');
  hFade.addColorStop(0.32, 'rgba(0,0,0,0.92)');
  hFade.addColorStop(0.345, 'rgba(0,0,0,0.28)');
  hFade.addColorStop(0.37, 'rgba(0,0,0,0.92)');
  hFade.addColorStop(0.63, 'rgba(0,0,0,0.92)');
  hFade.addColorStop(0.655, 'rgba(0,0,0,0.28)');
  hFade.addColorStop(0.68, 'rgba(0,0,0,0.92)');
  hFade.addColorStop(0.88, 'rgba(0,0,0,1)');
  hFade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = hFade;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeClassicOakPlankTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  const g = c.getContext('2d')!;
  const rand = mulberry32(8421);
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
  return map;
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

function getPlayMatBounds(arena: ArenaMap) {
  const large = arena.size === 'large';
  const matPadX = Math.round((large ? 240 : 156) * ARENA_LINEAR_SCALE);
  const matTop = Math.round((large ? 204 : 148) * ARENA_LINEAR_SCALE);
  const matBottom = arena.height - Math.round((large ? 180 : 130) * ARENA_LINEAR_SCALE);
  return {
    x: matPadX,
    y: matTop,
    w: arena.width - matPadX * 2,
    h: matBottom - matTop,
    cols: large ? 10 : 8,
    rows: large ? 7 : 5,
  };
}

/**
 * Tactile interlocking Scandinavian woven-felt & cork-backed play-mat albedo texture
 * with beveled tile seams, subtle textile grain, tone-on-tone embossed paw medallions,
 * stitched woven edge binding, baked soft contact AO, and stitched hammock bounce guides.
 */
function makeTactilePlayMatTexture(arena: ArenaMap, photoMode: boolean): THREE.CanvasTexture {
  const bounds = getPlayMatBounds(arena);
  const scale = 1.65;
  const pad = 16;
  const fullW = bounds.w + pad * 2;
  const fullH = bounds.h + pad * 2;
  const c = document.createElement('canvas');
  c.width = Math.round(fullW * scale);
  c.height = Math.round(fullH * scale);
  const g = c.getContext('2d')!;
  g.scale(c.width / fullW, c.height / fullH);
  const rand = mulberry32(9917);

  g.clearRect(0, 0, fullW, fullH);

  const ox = pad;
  const oy = pad;
  const { w: matW, h: matH, cols, rows } = bounds;
  const tileW = matW / cols;
  const tileH = matH / rows;

  // Woven walnut-hemp outer binding + stitched cream guard band
  g.fillStyle = photoMode ? '#8c694b' : '#d98f64';
  g.beginPath();
  g.roundRect(ox - 10, oy - 10, matW + 20, matH + 20, 18);
  g.fill();

  g.fillStyle = photoMode ? '#e5d8c0' : '#f1dec0';
  g.beginPath();
  g.roundRect(ox - 4.5, oy - 4.5, matW + 9, matH + 9, 13);
  g.fill();

  // Subtle stitched seam dashed border along outer binding
  g.save();
  g.strokeStyle = 'rgba(104, 72, 46, 0.34)';
  g.lineWidth = 1.3;
  g.setLineDash([4.5, 4.5]);
  g.beginPath();
  g.roundRect(ox - 7.2, oy - 7.2, matW + 14.4, matH + 14.4, 15.5);
  g.stroke();
  g.restore();

  // Muted, realistic Scandinavian designer woven-felt tile palette (matches oak & golden sunlight!)
  const tilePalette = photoMode
    ? ['#eadec8', '#e1bf80', '#96b9ad', '#dca18a']
    : ['#f2dfc0', '#f4cb7c', '#8fd1be', '#f2aa91'];

  // Clip interior play-mat field
  g.save();
  g.beginPath();
  g.roundRect(ox, oy, matW, matH, 9);
  g.clip();

  // Warm cork-linen seam base underneath tiles so beveled tile joints read cleanly
  g.fillStyle = photoMode ? '#b29e86' : '#c8b092';
  g.fillRect(ox, oy, matW, matH);

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const tx = ox + col * tileW;
      const ty = oy + r * tileH;
      const color = tilePalette[(r * 3 + col) % tilePalette.length];

      // Slight per-tile warm tonal variation like real dyed wool-felt tiles
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(tx + 1.4, ty + 1.4, tileW - 2.8, tileH - 2.8, 6);
      g.fill();

      // Top-left sunlit micro-bevel highlight + bottom-right micro-bevel shade
      g.strokeStyle = 'rgba(255, 250, 238, 0.36)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(tx + 5, ty + tileH - 5);
      g.lineTo(tx + 2.4, ty + 5);
      g.lineTo(tx + tileW - 5, ty + 2.4);
      g.stroke();

      g.strokeStyle = 'rgba(84, 56, 36, 0.22)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(tx + tileW - 2.4, ty + 5);
      g.lineTo(tx + tileW - 2.4, ty + tileH - 2.4);
      g.lineTo(tx + 5, ty + tileH - 2.4);
      g.stroke();

      // Interlocking puzzle tab nubs with crisp recessed seam outline
      if (col < cols - 1) {
        const nubCol = (r + col) % 2 === 0 ? color : tilePalette[(r * 3 + col + 1) % tilePalette.length];
        g.fillStyle = nubCol;
        g.beginPath();
        g.arc(tx + tileW, ty + tileH * 0.5, 7.6, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(92, 64, 42, 0.24)';
        g.lineWidth = 1.2;
        g.stroke();
      }
      if (r < rows - 1) {
        const nubCol = (r + col) % 2 === 1 ? color : tilePalette[((r + 1) * 3 + col) % tilePalette.length];
        g.fillStyle = nubCol;
        g.beginPath();
        g.arc(tx + tileW * 0.5, ty + tileH, 7.6, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(92, 64, 42, 0.24)';
        g.lineWidth = 1.2;
        g.stroke();
      }

      // Subtle embossed paw medallion (recessed highlight + shadow)
      if ((r + col) % 2 === 0) {
        drawPawMedallion(g, tx + tileW * 0.5 + 0.8, ty + tileH * 0.5 + 1.0, 0.76, 'rgba(255, 250, 236, 0.24)');
        drawPawMedallion(g, tx + tileW * 0.5, ty + tileH * 0.5, 0.76, 'rgba(98, 66, 42, 0.14)');
      }
    }
  }

  // Fine woven wool-felt textile warp/weft grain across the entire play-mat
  for (let i = 0; i < 4200; i++) {
    const gx = ox + rand() * matW;
    const gy = oy + rand() * matH;
    g.fillStyle = i % 2 ? 'rgba(255, 248, 234, 0.09)' : 'rgba(72, 46, 28, 0.08)';
    g.fillRect(gx, gy, i % 3 ? 6 + rand() * 14 : 1.4, i % 3 ? 1.1 : 6 + rand() * 12);
  }

  // Stitched bounce-guide arrows from primary Hammocks to their Sky Sniper Towers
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
        const x0 = ox + (nearest.pos.x - bounds.x) + ux * (nearest.radius + 10);
        const y0 = oy + (nearest.pos.y - bounds.y) + uy * (nearest.radius + 10);
        const x1 = ox + (sx - bounds.x) - ux * 58;
        const y1 = oy + (sy - bounds.y) - uy * 58;
        g.save();
        g.strokeStyle = '#' + new THREE.Color(nearest.color).multiplyScalar(0.72).getHexString();
        g.globalAlpha = 0.56;
        g.lineWidth = 4.0;
        g.setLineDash([8, 9]);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        g.setLineDash([]);
        const ang = Math.atan2(uy, ux);
        g.translate(x1, y1);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(-10, -7.5);
        g.lineTo(2, 0);
        g.lineTo(-10, 7.5);
        g.stroke();
        g.restore();
      }
    }
  }

  // Soft baked contact AO beneath furniture, trampolines, and tunnels sitting on the play-mat
  g.save();
  g.shadowColor = 'rgba(48, 26, 12, 0.54)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 7;
  g.fillStyle = 'rgba(54, 30, 16, 0.20)';
  for (const o of arena.obstacles) {
    if (!o.prop) continue;
    const rx = ox + (o.x - bounds.x);
    const ry = oy + (o.y - bounds.y);
    g.beginPath();
    if (o.shape === 'ellipse') {
      g.ellipse(rx + o.w / 2, ry + o.h / 2, o.w * 0.45, o.h * 0.45, 0, 0, Math.PI * 2);
    } else {
      g.roundRect(rx + 4, ry + 4, o.w - 8, o.h - 8, 9);
    }
    g.fill();
  }
  if (arena.trampolines) {
    for (const tr of arena.trampolines) {
      g.beginPath();
      g.arc(ox + (tr.pos.x - bounds.x), oy + (tr.pos.y - bounds.y), tr.radius * 0.96, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (arena.tunnels) {
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(54, 30, 16, 0.22)';
    for (const tn of arena.tunnels) {
      g.lineWidth = tn.radius * 1.65;
      g.beginPath();
      g.moveTo(ox + (tn.a.x - bounds.x), oy + (tn.a.y - bounds.y));
      g.quadraticCurveTo(
        ox + (tn.ctrl.x - bounds.x),
        oy + (tn.ctrl.y - bounds.y),
        ox + (tn.b.x - bounds.x),
        oy + (tn.b.y - bounds.y)
      );
      g.stroke();
    }
  }
  g.restore();

  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Fine-art hallway print textures with museum cream matboard (replaces cartoon boxes!) */
function makeHallwayArtTexture(kind: 'botanical' | 'cat-nap' | 'sun-arch' | 'eucalyptus'): THREE.CanvasTexture {
  const W = 256;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f8f2e6';
  g.fillRect(0, 0, W, H);
  const mx = 28;
  const my = 32;
  const mw = W - mx * 2;
  const mh = H - my * 2;
  g.strokeStyle = 'rgba(68, 48, 32, 0.22)';
  g.lineWidth = 2;
  g.strokeRect(mx - 1, my - 1, mw + 2, mh + 2);

  g.save();
  g.beginPath();
  g.rect(mx, my, mw, mh);
  g.clip();

  if (kind === 'botanical') {
    g.fillStyle = '#efe5d4';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#dfa468';
    g.beginPath();
    g.arc(W / 2 + 16, H / 2 - 26, 46, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#36604f';
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(W / 2 - 18, my + mh - 14);
    g.quadraticCurveTo(W / 2 - 4, H / 2, W / 2 + 14, my + 40);
    g.stroke();
    g.fillStyle = '#3f715d';
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const lx = W / 2 - 12 + t * 24 + (i % 2 === 0 ? -23 : 23);
      const ly = my + mh - 36 - t * 155;
      g.beginPath();
      g.ellipse(lx, ly, 22, 11, i % 2 === 0 ? -0.52 : 0.52, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'cat-nap') {
    g.fillStyle = '#eee3d1';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#d47c64';
    g.beginPath();
    g.arc(W / 2, my + 92, 50, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3b2d26';
    g.beginPath();
    g.ellipse(W / 2 - 4, H / 2 + 34, 42, 26, -0.06, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(W / 2 + 24, H / 2 + 24, 18, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(W / 2 + 12, H / 2 + 12);
    g.lineTo(W / 2 + 16, H / 2 - 6);
    g.lineTo(W / 2 + 26, H / 2 + 10);
    g.moveTo(W / 2 + 28, H / 2 + 10);
    g.lineTo(W / 2 + 39, H / 2 - 4);
    g.lineTo(W / 2 + 40, H / 2 + 14);
    g.fill();
  } else if (kind === 'sun-arch') {
    g.fillStyle = '#f2e8d8';
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#477c72';
    g.beginPath();
    g.arc(W / 2, my + mh * 0.62, 62, Math.PI, 0);
    g.lineTo(W / 2 + 62, my + mh);
    g.lineTo(W / 2 - 62, my + mh);
    g.closePath();
    g.fill();
    g.fillStyle = '#e0a952';
    g.beginPath();
    g.arc(W / 2, my + 78, 30, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c86a52';
    g.beginPath();
    g.arc(W / 2, my + mh, 40, Math.PI, 0);
    g.fill();
  } else {
    const sky = g.createLinearGradient(0, my, 0, my + mh);
    sky.addColorStop(0, '#f3dec3');
    sky.addColorStop(0.55, '#faf0e2');
    sky.addColorStop(1, '#dcb795');
    g.fillStyle = sky;
    g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#cf7259';
    g.beginPath();
    g.arc(W / 2 - 18, my + 72, 28, 0, Math.PI * 2);
    g.fill();
    for (const [yf, col] of [
      [0.58, '#95b2a6'],
      [0.72, '#5a8279'],
      [0.86, '#395954'],
    ] as [number, string][]) {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(mx, my + mh);
      g.lineTo(mx, my + mh * yf);
      g.quadraticCurveTo(W * 0.5, my + mh * (yf - 0.1), mx + mw, my + mh * (yf + 0.04));
      g.lineTo(mx + mw, my + mh);
      g.closePath();
      g.fill();
    }
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sunlit garden fallback texture for ?playground=classic */
function makeClassicWindowTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#3b9be0');
  sky.addColorStop(0.55, '#8bcdf6');
  sky.addColorStop(1, '#fff2d4');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#68a862';
  g.fillRect(0, H * 0.64, W, H * 0.36);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Rich woven kilim hallway runner rug texture with subtle yarn texture & border stripes */
function makeHallwayRugTexture(primary: string, border: string, motif: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 768;
  const g = c.getContext('2d')!;
  const rand = mulberry32(primary.charCodeAt(1) * 97);

  g.fillStyle = border;
  g.fillRect(0, 0, 256, 768);
  g.fillStyle = primary;
  g.fillRect(20, 20, 216, 728);
  g.strokeStyle = motif;
  g.lineWidth = 5;
  g.strokeRect(32, 32, 192, 704);
  g.strokeStyle = 'rgba(255, 244, 224, 0.35)';
  g.lineWidth = 2;
  g.strokeRect(42, 42, 172, 684);

  // Woven diamond kilim medallions
  for (let y = 92; y < 700; y += 96) {
    g.save();
    g.translate(128, y);
    g.rotate(Math.PI / 4);
    g.fillStyle = motif;
    g.fillRect(-26, -26, 52, 52);
    g.fillStyle = border;
    g.fillRect(-15, -15, 30, 30);
    g.fillStyle = primary;
    g.fillRect(-7, -7, 14, 14);
    g.restore();
  }
  // Fine horizontal weft weave striations
  for (let y = 0; y < 768; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255, 246, 228, 0.08)' : 'rgba(38, 22, 12, 0.09)';
    g.fillRect(0, y, 256, 1.5);
  }
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,248,236,0.06)' : 'rgba(42,24,14,0.07)';
    g.fillRect(rand() * 256, rand() * 768, 4 + rand() * 8, 1.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Quilted ribbed corduroy-linen striped fabric texture for the curved 3D Cat Tunnels */
function makeTunnelFabricTexture(primaryHex: number, stripeHex: number, photoMode: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  // Slightly muted natural dyed fabric in photo mode so golden sunlight models folds richly
  const baseCol = new THREE.Color(primaryHex);
  if (photoMode) {
    const hsl = { h: 0, s: 0, l: 0 };
    baseCol.getHSL(hsl);
    baseCol.setHSL(hsl.h, hsl.s * 0.72, hsl.l * 0.84);
  } else {
    baseCol.multiplyScalar(0.86);
  }
  const sCol = new THREE.Color(stripeHex).multiplyScalar(photoMode ? 0.90 : 0.92);
  g.fillStyle = '#' + baseCol.getHexString();
  g.fillRect(0, 0, 512, 256);

  for (let x = 0; x < 512; x += 64) {
    // Soft quilted rib shading gradient across each plush tunnel segment
    const grad = g.createLinearGradient(x, 0, x + 64, 0);
    grad.addColorStop(0, 'rgba(38, 22, 12, 0.24)');
    grad.addColorStop(0.14, 'rgba(255, 245, 226, 0.08)');
    grad.addColorStop(0.5, 'rgba(255, 248, 232, 0.03)');
    grad.addColorStop(0.86, 'rgba(42, 24, 14, 0.08)');
    grad.addColorStop(1, 'rgba(38, 22, 12, 0.26)');
    g.fillStyle = grad;
    g.fillRect(x, 0, 64, 256);

    // Cream woven stripe band with double saddle-stitch border
    g.fillStyle = '#' + sCol.getHexString();
    g.fillRect(x + 12, 0, 20, 256);
    g.fillStyle = 'rgba(54, 30, 16, 0.26)';
    g.fillRect(x + 10.5, 0, 2.2, 256);
    g.fillRect(x + 32, 0, 2.2, 256);

    // Tiny dashed quilting stitches along the stripe edges
    g.strokeStyle = 'rgba(68, 42, 24, 0.30)';
    g.lineWidth = 1.4;
    g.setLineDash([5, 5]);
    g.beginPath();
    g.moveTo(x + 14.5, 0);
    g.lineTo(x + 14.5, 256);
    g.moveTo(x + 29.5, 0);
    g.lineTo(x + 29.5, 256);
    g.stroke();
    g.setLineDash([]);
  }

  // Fine woven linen-corduroy grain
  const rand = mulberry32(primaryHex);
  for (let i = 0; i < 2400; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,250,240,0.065)' : 'rgba(44,26,14,0.075)';
    g.fillRect(rand() * 512, rand() * 256, 3 + rand() * 10, 1.4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = 4;
  return tex;
}

/** Tactile woven canvas trampoline mat texture with stitched concentric rings & bold paw emblem */
function makeTrampolineMatTexture(accentHex: number, photoMode: boolean): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(accentHex);
  if (photoMode) {
    const hsl = { h: 0, s: 0, l: 0 };
    base.getHSL(hsl);
    base.setHSL(hsl.h, hsl.s * 0.72, hsl.l * 0.78);
  } else {
    base.multiplyScalar(0.84);
  }
  const dark = base.clone().multiplyScalar(0.76);
  const light = base.clone().lerp(new THREE.Color(0xf6ead4), 0.22);
  const hex = '#' + base.getHexString();
  const darkHex = '#' + dark.getHexString();

  const grad = g.createRadialGradient(S / 2, S / 2, 34, S / 2, S / 2, S / 2);
  grad.addColorStop(0, '#' + light.getHexString());
  grad.addColorStop(0.55, hex);
  grad.addColorStop(1, darkHex);
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Subtle heavy woven canvas crosshatch texture
  const rand = mulberry32(accentHex + 17);
  for (let i = 0; i < 3600; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,248,236,0.06)' : 'rgba(42,24,14,0.07)';
    g.fillRect(rand() * S, rand() * S, 4 + rand() * 10, 1.4);
  }

  g.save();
  g.translate(S / 2, S / 2);
  // Radial stitched canvas webbing seams
  g.strokeStyle = 'rgba(250, 240, 220, 0.28)';
  g.lineWidth = 3.2;
  g.setLineDash([7, 5]);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.beginPath();
    g.moveTo(Math.cos(a) * 116, Math.sin(a) * 116);
    g.lineTo(Math.cos(a) * 244, Math.sin(a) * 244);
    g.stroke();
  }
  g.setLineDash([]);

  // Crisp stitched concentric bounce rings
  for (const [r, w, alpha] of [
    [216, 15, 0.88],
    [164, 5.5, 0.48],
    [112, 9.5, 0.90],
  ]) {
    g.strokeStyle = `rgba(252, 242, 222, ${alpha})`;
    g.lineWidth = w;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // High-contrast embroidered paw bounce icon in center
  drawPawMedallion(g, S / 2, S / 2 + 4, 4.1, darkHex);
  drawPawMedallion(g, S / 2, S / 2 + 4, 3.25, '#f8edd6');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Cardboard Castle facade fallback for ?playground=classic */
function makeClassicCastleFrontTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c48a52';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#311f17';
  g.beginPath();
  g.arc(128, 86, 32, Math.PI, 0);
  g.lineTo(160, 128);
  g.lineTo(96, 128);
  g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp floor entry chevron decal pointing into each Cat Tunnel mouth */
function makeChevronTexture(colorHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const hex = '#' + new THREE.Color(colorHex).multiplyScalar(0.76).getHexString();
  g.clearRect(0, 0, 128, 128);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const offset of [40, 76]) {
    g.strokeStyle = 'rgba(58, 34, 20, 0.50)';
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(28, offset + 18);
    g.lineTo(64, offset - 14);
    g.lineTo(100, offset + 18);
    g.stroke();

    g.strokeStyle = hex;
    g.lineWidth = 9.5;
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
// Photorealistic Golden-Hour Purr Playground (`playground`) 3D Scene Builder
// Scale Anchor: 1 world unit ≈ 1 cm
// -----------------------------------------------------------------------------

export class PlaygroundScene3D implements IArenaScene3D {
  private readonly photo =
    new URLSearchParams(location.search).get('playground') === 'classic'
      ? undefined
      : new PlaygroundPhoto();

  readonly root = new THREE.Group();
  readonly backgroundHex = this.photo ? '#4a311f' : '#4b362f';
  readonly ambientKind: AmbientKind3D = 'dust';
  readonly ambientColorHex = this.photo ? '#8a7459' : '#ffefc4';
  readonly glassTop = new THREE.Box3();

  get loadState() {
    return this.photo?.loadState ?? 'ready';
  }
  get environment() {
    return this.photo?.environment;
  }
  get envIntensity() {
    return this.environment ? 0.37 : 0.44;
  }

  private readonly sun = new THREE.DirectionalLight(0xffce91, 2.34);
  private readonly windowLights: THREE.SpotLight[] = [];
  private readonly sunbeams: THREE.Mesh[] = [];
  private readonly sconceGlows: SconceGlowRig[] = [];
  private readonly sways: SwayRig[] = [];
  private readonly tunnels: TunnelRig[] = [];
  private readonly hammocks: HammockRig[] = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly pendingParents: THREE.Object3D[] = [];

  private readonly haloTex: THREE.CanvasTexture;
  private readonly rectAoMat: THREE.MeshBasicMaterial;
  private readonly roundAoMat: THREE.MeshBasicMaterial;
  private readonly sisalTex = createSisalTextures();
  private readonly plushBump = createUpholsteryBumpTexture();
  private readonly cardboardTex = createCardboardTextures();
  private readonly woodTex = createFurnitureWoodTextures('#c9925a', '#9c6a3c', 'playground-birch');

  constructor(readonly arena: ArenaMap) {
    const { width, height } = arena;
    this.trackMany(
      this.sisalTex.map,
      this.sisalTex.bumpMap,
      this.plushBump,
      this.cardboardTex.sideMap,
      this.cardboardTex.topMap,
      this.woodTex.map,
      this.woodTex.bumpMap
    );

    this.haloTex = this.track(makeWarmHaloTexture());
    const rectAoTex = this.track(createRectAoTexture());
    const softShadowTex = this.track(createSoftShadowTexture());
    this.rectAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: rectAoTex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      })
    );
    this.roundAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: softShadowTex,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      })
    );

    // 1. Golden-hour natural sunlit lighting rig (matches Living Room & Bedroom!)
    const scale = width / ARENA_WIDTH;
    if (this.photo) {
      const hemi = new THREE.HemisphereLight(0xffebd5, 0xce8747, 0.62);
      hemi.position.set(width / 2, 560 * scale, height / 2);

      this.sun.color.set(0xffce91);
      this.sun.intensity = 2.34;
      this.sun.position.set(126 * scale, 438 * scale, -468 * scale);
      this.sun.target.position.set(625 * scale, 0, 465 * scale);
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(1536, 1536);
      this.sun.shadow.camera.near = 120;
      this.sun.shadow.camera.far = 2200 * scale;
      this.sun.shadow.camera.left = -820;
      this.sun.shadow.camera.right = 820;
      this.sun.shadow.camera.top = 740;
      this.sun.shadow.camera.bottom = -740;
      this.sun.shadow.camera.zoom = 1 / scale;
      this.sun.shadow.camera.updateProjectionMatrix();
      this.sun.shadow.bias = -0.00042;
      this.sun.shadow.normalBias = 0.62;
      this.sun.shadow.radius = 3.4;

      const rim = new THREE.DirectionalLight(0xcfe8ff, 0.50);
      rim.position.set(1080 * scale, 320 * scale, -330 * scale);
      rim.target.position.set(600 * scale, 24, 450 * scale);

      const fill = new THREE.DirectionalLight(0xffbe8c, 0.45);
      fill.position.set(490 * scale, 260 * scale, 1200 * scale);
      fill.target.position.set(600 * scale, 18, 450 * scale);

      this.root.add(hemi, this.sun, this.sun.target, rim, rim.target, fill, fill.target);
    } else {
      this.sun.color.set(0xffe9c4);
      this.sun.intensity = 1.62;
      this.sun.target.position.set(width / 2, 0, height / 2);
      this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(-480, 1140, 440));
      const span = width * 0.68;
      Object.assign(this.sun.shadow.camera, {
        left: -span,
        right: span,
        top: span,
        bottom: -span,
        near: 20,
        far: 2600,
      });
      this.sun.shadow.camera.updateProjectionMatrix();
      this.sun.shadow.bias = -0.00035;
      this.sun.shadow.normalBias = 0.65;
      const rim = new THREE.DirectionalLight(0xe0f0ff, 0.56);
      rim.position.set(4, 5, -5);
      const hemi = new THREE.HemisphereLight(0xedf7ff, 0xb87e4d, 0.56);
      this.root.add(this.sun, this.sun.target, rim, hemi);
    }

    // 2. Scanned Oak Plank Floor, Tactile Interlocking Play-Mat & Inlaid Thresholds
    this.buildFloorAndPlayMat(arena);

    // 3. Recessed Plaster Walls, Wainscoting, Grand 3-Bay Sunlit Window, Wall Cubbies, Pegboard & Hallways
    this.buildWallsAndHallways(width, height);

    // 4. Sculpted Blender Playground Furniture (with classic fallback & occlusion fading)
    for (const o of arena.obstacles) {
      if (!o.prop) continue;
      this.buildFurniture(o);
    }

    // 5. Signature Terrain #1: Animated Rising Plush Striped Cat Tunnels (with Blender birch cradles)
    if (arena.tunnels) {
      for (const tunnel of arena.tunnels) {
        this.buildCatTunnel(tunnel);
      }
    }

    // 6. Signature Terrain #2: Animated Bouncy Cat Hammocks (with Blender bent-birch hoop frames)
    if (arena.trampolines) {
      for (const tr of arena.trampolines) {
        this.buildBouncyHammock(tr);
      }
    }

    const dynamicNodes: THREE.Object3D[] = [...this.pendingParents];
    for (const s of this.sways) dynamicNodes.push(s.pivot);
    for (const t of this.tunnels) dynamicNodes.push(t.mesh);
    for (const h of this.hammocks) dynamicNodes.push(h.matMesh, h.pulseRing, h.shockRing);
    freezeStaticHierarchy(this.root, dynamicNodes);
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private trackMany(...items: { dispose: () => void }[]): void {
    for (const item of items) this.disposables.push(item);
  }

  private matStandard(
    color: number | string,
    opts: Partial<THREE.MeshStandardMaterialParameters> = {}
  ): THREE.MeshStandardMaterial {
    return this.track(
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.66,
        metalness: 0.02,
        ...opts,
      })
    );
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
    this.track(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private addRectAo(x: number, y: number, z: number, w: number, d: number, opacity = 0.68) {
    const mat =
      Math.abs(opacity - 0.68) < 0.01
        ? this.rectAoMat
        : this.track(
            new THREE.MeshBasicMaterial({
              map: this.rectAoMat.map,
              transparent: true,
              opacity,
              depthWrite: false,
            })
          );
    const pad = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), mat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, y, z);
    this.root.add(pad);
  }

  private addRoundAo(x: number, y: number, z: number, w: number, d: number, opacity = 0.56) {
    const mat =
      Math.abs(opacity - 0.56) < 0.01
        ? this.roundAoMat
        : this.track(
            new THREE.MeshBasicMaterial({
              map: this.roundAoMat.map,
              transparent: true,
              opacity,
              depthWrite: false,
            })
          );
    const pad = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), mat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, y, z);
    this.root.add(pad);
  }

  private addWarmHalo(x: number, y: number, z: number, size: number, opacity: number, seed: number) {
    const mat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.haloTex,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(size, size)), mat);
    mesh.position.set(x, y, z);
    this.root.add(mesh);
    this.sconceGlows.push({ mat, baseOpacity: opacity, seed });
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
      this.track(new THREE.CylinderGeometry(0.65, 0.65, stringLen, 6)),
      this.matStandard(0xe6d5b8, { roughness: 0.92 })
    );
    string.position.y = -stringLen / 2;
    const ballMat = this.photo
      ? this.matStandard(ballColor, {
          normalMap: this.photo.weave.normalMap,
          normalScale: new THREE.Vector2(0.8, 0.8),
          roughnessMap: this.photo.weave.roughnessMap,
          roughness: 0.96,
        })
      : this.matStandard(ballColor, { roughness: 0.92, bumpMap: this.plushBump, bumpScale: 0.9 });
    const ball = new THREE.Mesh(this.track(new THREE.SphereGeometry(5.5, 14, 10)), ballMat);
    ball.position.y = -stringLen;
    ball.castShadow = true;
    pivot.add(string, ball);
    parent.add(pivot);
    this.sways.push({ pivot, seed, amp });
    return pivot;
  }

  // ---------------------------------------------------------------------------
  // 1. Scanned Oak Plank Floor, Tactile Interlocking Play-Mat & Inlaid Thresholds
  // ---------------------------------------------------------------------------

  private buildFloorAndPlayMat(arena: ArenaMap) {
    const { width: w, height: h } = arena;

    // Continuous Poly Haven Oak Wood Planks across playroom + adjoining hallways
    if (this.photo) {
      const oak = this.photo.surface('oak', w / 400, h / 400, 0.85);

      const marginGeo = this.track(new THREE.PlaneGeometry(w + 2600, h + 900));
      const uv = marginGeo.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(
          i,
          (uv.getX(i) * (w + 2600) - 1300) / w,
          (uv.getY(i) * (h + 900) - 450) / h
        );
      }
      const marginFloor = new THREE.Mesh(
        marginGeo,
        this.track(
          new THREE.MeshStandardMaterial({
            ...oak,
            roughness: 1.0,
            metalness: 0,
            envMapIntensity: 0.56,
          })
        )
      );
      marginFloor.rotation.x = -Math.PI / 2;
      marginFloor.position.set(w / 2, -0.45, h / 2 + 80);
      marginFloor.receiveShadow = true;
      this.root.add(marginFloor);

      const mainFloor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(w, h)),
        this.track(
          new THREE.MeshStandardMaterial({
            ...oak,
            roughness: 1.0,
            metalness: 0,
            envMapIntensity: 0.74,
          })
        )
      );
      mainFloor.rotation.x = -Math.PI / 2;
      mainFloor.position.set(w / 2, 0, h / 2);
      mainFloor.receiveShadow = true;
      this.root.add(mainFloor);
    } else {
      const classicOak = this.track(makeClassicOakPlankTexture());
      classicOak.repeat.set((w + 3400) / 1024, (h * 2) / 640);
      const baseFloor = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(w + 3400, h * 2)),
        this.matStandard(0xffffff, { map: classicOak, roughness: 0.72 })
      );
      baseFloor.rotation.x = -Math.PI / 2;
      baseFloor.position.set(w / 2, -0.5, h);
      baseFloor.receiveShadow = true;
      this.root.add(baseFloor);
    }

    // Tactile beveled interlocking play-mat centered on the oak floor
    const bounds = getPlayMatBounds(arena);
    const matCx = bounds.x + bounds.w / 2;
    const matCz = bounds.y + bounds.h / 2;

    // Soft ambient shadow beneath the beveled play-mat
    this.addRectAo(matCx + 2, 0.08, matCz + 4, bounds.w + 42, bounds.h + 42, 0.62);

    // Subtle 0.65 cm 3D woven-bound base edge slab so oblique views catch real mat thickness
    const edgeSlab = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(bounds.w + 22, 0.65, bounds.h + 22, 2, 0.3)),
      this.matStandard(this.photo ? 0x7b5b42 : 0xc47e54, { roughness: 0.92 })
    );
    edgeSlab.position.set(matCx, 0.25, matCz);
    edgeSlab.receiveShadow = true;
    this.root.add(edgeSlab);

    const matTex = this.track(makeTactilePlayMatTexture(arena, Boolean(this.photo)));
    const matMaterial = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            map: matTex,
            normalMap: this.photo.woolDetail.normalMap,
            normalScale: new THREE.Vector2(0.44, 0.44),
            roughnessMap: this.photo.woolDetail.roughnessMap,
            roughness: 0.94,
            metalness: 0,
            envMapIntensity: 0.38,
            transparent: true,
          })
        )
      : this.matStandard(0xffffff, { map: matTex, transparent: true, roughness: 0.68 });

    const playMat = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(bounds.w + 32, bounds.h + 32)),
      matMaterial
    );
    playMat.rotation.x = -Math.PI / 2;
    playMat.position.set(matCx, 0.62, matCz);
    playMat.receiveShadow = true;
    this.root.add(playMat);

    // Inlaid walnut & brushed brass floor threshold strips along the open side doorways
    const side = WALL_THICKNESS;
    const walnutInlay = this.matStandard(0x52311e, { roughness: 0.62 });
    const brassInlay = this.matStandard(0xe2bc6d, { roughness: 0.32, metalness: 0.78 });
    const spanLen = h - side - LIVING_OPENING;
    const dashPitch = 34;
    const dashLen = 19;
    const dashCount = Math.floor(spanLen / dashPitch);

    for (const tx of [side, w - side]) {
      const strip = new THREE.Mesh(this.track(new THREE.BoxGeometry(9.5, 0.55, spanLen)), walnutInlay);
      strip.position.set(tx, 0.28, LIVING_OPENING + spanLen / 2);
      strip.receiveShadow = true;
      this.root.add(strip);

      for (let i = 0; i < dashCount; i++) {
        const dz = LIVING_OPENING + 12 + i * dashPitch + dashLen / 2;
        if (dz + dashLen / 2 > h - side - 4) break;
        const dash = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.8, 0.68, dashLen)), brassInlay);
        dash.position.set(tx, 0.34, dz);
        dash.receiveShadow = true;
        this.root.add(dash);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Recessed Plaster Architecture, Wainscoting, Grand 3-Bay Sunlit Window & Hallways
  // ---------------------------------------------------------------------------

  private buildWallsAndHallways(w: number, h: number) {
    const cx = w / 2;
    const wallH = 228;
    const winW = 272;
    const winH = 136;
    const winY = 144;

    const plasterMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            ...this.photo.surface('plaster', w / 460, wallH / 460, 0.48),
            color: '#f7f0e3',
            vertexColors: true,
            roughness: 0.94,
            metalness: 0,
          })
        )
      : this.matStandard(0xf2e0c6, { roughness: 0.86 });

    const sidePlasterMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            ...this.photo.surface('plaster', 1.4, 0.7, 0.48),
            color: '#efe4d3',
            roughness: 0.94,
            metalness: 0,
          })
        )
      : this.matStandard(0xf2e0c6, { roughness: 0.86 });

    const wainscotMat = this.matStandard(this.photo ? 0xf2e8d7 : 0xe6d0ae, { roughness: 0.62 });
    const mouldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f4ebdb',
        vertexColors: true,
        roughness: 0.56,
        metalness: 0,
      })
    );
    const birchMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            ...this.photo.walnut,
            color: new THREE.Color('#ffdcb0'),
            roughness: 0.74,
            metalness: 0,
          })
        )
      : this.matStandard(BIRCH, {
          map: this.woodTex.map,
          bumpMap: this.woodTex.bumpMap,
          bumpScale: 0.35,
          roughness: 0.62,
        });
    const trimDarkMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            ...this.photo.walnut,
            color: new THREE.Color('#6f472d'),
            roughness: 0.76,
            metalness: 0,
          })
        )
      : this.matStandard(WALNUT, { roughness: 0.7 });

    // --- NORTH WALL WITH REAL RECESSED 3-BAY WINDOW OPENING & VERTEX AO ---
    if (this.photo) {
      const upperWallGeo = this.track(
        windowWall(w, 68, wallH, 28, { centers: [cx], y: winY, width: winW, height: winH })
      );
      const upperWall = new THREE.Mesh(upperWallGeo, plasterMat);
      upperWall.position.set(cx, (68 + wallH) / 2, 14);
      upperWall.receiveShadow = true;
      this.root.add(upperWall);
    } else {
      this.addMesh(new THREE.BoxGeometry(w, wallH, 28), plasterMat, cx, wallH / 2, 14, this.root, false);
    }

    // Lower wainscoting band + chair rail + baseboard + mitered picture-frame moulding panels
    this.addMesh(new THREE.BoxGeometry(w, 68, 30), wainscotMat, cx, 34, 15, this.root, false);
    this.addMesh(new THREE.BoxGeometry(w + 4, 7.5, 34), birchMat, cx, 70, 16.5);
    this.addMesh(new THREE.BoxGeometry(w, 10, 32), wainscotMat, cx, 5, 16, this.root, false);
    this.addMesh(new THREE.BoxGeometry(w + 10, 11, 34), trimDarkMat, cx, wallH + 4, 14);
    this.addMesh(new THREE.BoxGeometry(w + 4, 6.5, 32), wainscotMat, cx, wallH - 3.5, 16, this.root, false);

    // Mitered wainscot moulding panels across north wall (spacing cleanly around center feeder)
    const panelGeo = this.track(panelMoulding());
    const panelStep = 84;
    for (let px = 68; px < w - 58; px += panelStep) {
      const m = new THREE.Mesh(panelGeo, mouldMat);
      m.position.set(px, 38, 30.2);
      m.scale.set(1.06, 0.88, 1);
      m.receiveShadow = true;
      this.root.add(m);
    }

    // Low foreground cutaway sill lip framing the diorama cleanly
    this.addMesh(new THREE.BoxGeometry(w - 20, 10, 18), trimDarkMat, cx, 5, h - 14, this.root, false);
    this.addMesh(new THREE.BoxGeometry(w - 22, 2.2, 19.5), birchMat, cx, 10.6, h - 14, this.root, false);

    // --- GRAND 3-BAY RECESSED SUNLIT BAY WINDOW + GOLDEN-HOUR GOBO SUNLIGHT ---
    const winGroup = new THREE.Group();
    winGroup.position.set(cx, winY, 24);
    this.pendingParents.push(winGroup);

    // Photographic sunlit garden view recessed behind the 9-lite sash
    const gardenTex = this.photo ? this.photo.picture('garden-west') : this.track(makeClassicWindowTexture());
    const glassBackdrop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(winW + 4, winH + 4)),
      this.track(
        new THREE.MeshBasicMaterial({
          map: gardenTex,
          color: this.photo ? 0xfff5e4 : 0xffffff,
        })
      )
    );
    glassBackdrop.position.set(0, 0, -9.2);
    winGroup.add(glassBackdrop);

    // Subtle reflective window glass sheet catching the HDRI panorama
    if (this.photo) {
      const glassPane = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(winW - 2, winH - 2)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            roughness: 0.08,
            metalness: 0,
            transmission: 0.85,
            transparent: true,
            opacity: 0.16,
            envMapIntensity: 1.4,
          })
        )
      );
      glassPane.position.set(0, 0, -6.8);
      winGroup.add(glassPane);
    }

    const sashStart = winGroup.children.length;
    // Lightweight fallback sash
    const mullionMat = this.matStandard(CREAM, { roughness: 0.55 });
    for (const dx of [-winW / 2 + 2, -winW / 6, winW / 6, winW / 2 - 2]) {
      this.addMesh(new THREE.BoxGeometry(6, winH, 8), mullionMat, dx, 0, -2, winGroup);
    }
    this.addMesh(new THREE.BoxGeometry(winW, 6, 8), mullionMat, 0, 0, -2, winGroup);
    this.addMesh(new RoundedBoxGeometry(winW + 40, 10, 34, 2, 2.5), birchMat, 0, -winH / 2 - 5, 14, winGroup);
    this.photo?.replace('BaySash', winGroup, sashStart);

    const curtainGroup = new THREE.Group();
    curtainGroup.position.set(cx, winY, 24);
    this.pendingParents.push(curtainGroup);
    this.photo?.replace('BayCurtains', curtainGroup, 0);
    this.root.add(winGroup, curtainGroup);

    // Sculpted fluted stoneware cat-grass pots on the sunlit birch window sill!
    this.buildCatGrassPot(cx - 108, 76.5, 42, 'CatGrassCoral', CORAL, 0.92);
    this.buildCatGrassPot(cx + 108, 76.5, 42, 'CatGrassMint', MINT, 0.92);

    // Projected 3x3 (9-lite) golden-hour sunlight beams streaming diagonally SE from the Bay Window!
    if (this.photo) {
      const baySun = bayWindowSun(cx, winY, 24, winW, winH, 3, 3, 7.2);
      baySun.angle = 0.175;
      baySun.shadow.mapSize.set(512, 512);
      baySun.shadow.bias = -0.0004;
      baySun.shadow.normalBias = 0.5;
      this.windowLights.push(baySun);
      this.root.add(baySun, baySun.target);

      // Subtle translucent volumetric sunbeam shaft pouring from the 3-bay window onto the center castle & play-mat
      const beamTex = this.track(makeSunbeamTexture());
      const beamMat = this.track(
        new THREE.MeshBasicMaterial({
          map: beamTex,
          color: 0xffd79b,
          transparent: true,
          opacity: 0.095,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const beam = new THREE.Mesh(this.track(new THREE.PlaneGeometry(winW * 1.12, 460)), beamMat);
      beam.position.set(cx + 96, 94, 212);
      beam.rotation.set(-0.98, 0.24, -0.34);
      this.root.add(beam);
      this.sunbeams.push(beam);
    }

    // --- FESTIVE DRAPED LINEN BUNTING GARLAND ACROSS UPPER NORTH WALL ---
    const buntingGroup = new THREE.Group();
    buntingGroup.position.set(cx, 217, 33.0);
    this.pendingParents.push(buntingGroup);
    const buntingStart = buntingGroup.children.length;
    const buntingColors = [CORAL, BUTTER, MINT, LAVENDER, BERRY];
    const flagCount = this.arena.size === 'large' ? 18 : 14;
    const spanW = this.arena.size === 'large' ? 1480 : 980;
    for (let i = 0; i < flagCount; i++) {
      const u = i / Math.max(1, flagCount - 1);
      const fx = (u - 0.5) * spanW;
      const sag = Math.sin(u * Math.PI) * 18;
      const flag = this.addMesh(
        new THREE.ConeGeometry(12, 22, 3),
        this.matStandard(buntingColors[i % buntingColors.length], { roughness: 0.78 }),
        fx,
        -sag - 8,
        1.5,
        buntingGroup
      );
      flag.rotation.z = Math.PI;
      flag.scale.set(1, 1, 0.2);
    }
    this.photo?.replace(this.arena.size === 'large' ? 'BuntingLarge' : 'BuntingSmall', buntingGroup, buntingStart);
    this.root.add(buntingGroup);

    // --- WEST NORTH WALL: SCULPTED WOODEN HEXAGON WALL CAT CUBBIES ---
    const hexX = Math.round((this.arena.size === 'large' ? 355 : 292) * ARENA_LINEAR_SCALE);
    const hexGroup = new THREE.Group();
    hexGroup.position.set(hexX, 146, 28);
    this.pendingParents.push(hexGroup);
    const hexStart = hexGroup.children.length;
    for (const [dx, dy, col] of [
      [-32, 14, BUTTER],
      [26, -14, CORAL],
      [26, 42, MINT],
    ]) {
      const ring = this.addMesh(new THREE.TorusGeometry(26, 4.5, 6, 6), birchMat, dx, dy, 12, hexGroup);
      ring.rotation.z = Math.PI / 6;
      this.addMesh(new RoundedBoxGeometry(26, 6.5, 18, 2, 2), this.matStandard(col), dx, dy - 15, 11, hexGroup);
    }
    this.photo?.replace('HexCubbies', hexGroup, hexStart);
    this.root.add(hexGroup);

    // --- EAST NORTH WALL: SCULPTED BIRCH PEGBOARD CAT TOY WALL ---
    const pegX = w - Math.round((this.arena.size === 'large' ? 360 : 284) * ARENA_LINEAR_SCALE);
    const pegGroup = new THREE.Group();
    pegGroup.position.set(pegX, 148, 28.5);
    this.pendingParents.push(pegGroup);
    const pegStart = pegGroup.children.length;
    this.addMesh(new RoundedBoxGeometry(152, 92, 7, 2, 3), this.matStandard(BIRCH_LIGHT), 0, 0, 3.5, pegGroup);
    this.photo?.replace('Pegboard', pegGroup, pegStart);
    this.root.add(pegGroup);

    // --- WARM ARCHITECTURAL BRASS WALL SCONCES (cleanly placed clear of Sky Sniper Towers!) ---
    if (this.photo) {
      const sconcePositions: [number, number, number][] =
        this.arena.size === 'large'
          ? [
              [cx - winW / 2 - 72, 152, 28.5],
              [cx + winW / 2 + 72, 152, 28.5],
              [-168, 150, 28.5],
              [w + 168, 150, 28.5],
            ]
          : [
              [-168, 150, 28.5],
              [w + 168, 150, 28.5],
            ];
      for (const [idx, [sx, sy, sz]] of sconcePositions.entries()) {
        const sg = new THREE.Group();
        sg.position.set(sx, sy, sz);
        this.pendingParents.push(sg);
        this.photo.replace('WallSconce', sg, 0);
        this.root.add(sg);

        const pt = new THREE.PointLight(0xffb868, 0.56, 280, 1.7);
        pt.position.set(sx, sy + 12, sz + 18);
        this.root.add(pt);
        this.addWarmHalo(sx, sy + 14, sz + 14, 54, 0.26, idx * 2.1 + 0.5);
      }
    }

    // --- SIDE UPPER WALLS, TURNED-SPINDLE PET GATES & PHOTOREALISTIC ADJOINING HALLWAYS ---
    const leftRugTex = this.track(makeHallwayRugTexture('#b85d46', '#6b3628', '#edd4ac'));
    const rightRugTex = this.track(makeHallwayRugTexture('#45887d', '#2b5851', '#edd4ac'));
    const hallArts = [
      this.track(makeHallwayArtTexture('botanical')),
      this.track(makeHallwayArtTexture('cat-nap')),
      this.track(makeHallwayArtTexture('sun-arch')),
      this.track(makeHallwayArtTexture('eucalyptus')),
    ];

    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      const wx = edge - side * 14;
      this.addMesh(new THREE.BoxGeometry(28, 122, LIVING_OPENING), sidePlasterMat, wx, 61, LIVING_OPENING / 2);
      this.addMesh(new THREE.BoxGeometry(30, 56, LIVING_OPENING), wainscotMat, wx, 28, LIVING_OPENING / 2, this.root, false);
      this.addMesh(new THREE.BoxGeometry(32, 6, LIVING_OPENING + 2), birchMat, wx, 58, LIVING_OPENING / 2);
      this.addMesh(new THREE.BoxGeometry(32, 9, LIVING_OPENING + 4), trimDarkMat, wx, 124, LIVING_OPENING / 2);

      // Mitered wainscoting panels on interior face of upper side walls
      for (let pz = 76; pz < LIVING_OPENING - 42; pz += 92) {
        const pm = new THREE.Mesh(panelGeo, mouldMat);
        pm.position.set(wx - side * 15.2, 30, pz);
        pm.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        pm.scale.set(1.12, 0.72, 1);
        pm.receiveShadow = true;
        this.root.add(pm);
      }

      // Sculpted Blender turned-spindle wooden pet safety gate swung half-open into the hallway
      const gate = new THREE.Group();
      gate.position.set(edge - side * 14, 0, LIVING_OPENING + 4);
      gate.rotation.y = side * -1.22;
      this.pendingParents.push(gate);
      const gateStart = gate.children.length;
      const gateMat = this.matStandard(0xf0e4d2, { roughness: 0.54 });
      this.addMesh(new THREE.BoxGeometry(7, 62, 6), gateMat, 0, 31, 0, gate);
      this.addMesh(new THREE.BoxGeometry(7, 62, 6), gateMat, 0, 31, 78, gate);
      this.addMesh(new THREE.BoxGeometry(6, 7, 80), gateMat, 0, 58, 39, gate);
      this.addMesh(new THREE.BoxGeometry(6, 7, 80), gateMat, 0, 10, 39, gate);
      this.photo?.replace('PetGate', gate, gateStart);
      this.root.add(gate);

      // Adjoining hallway north wall + wainscot + dark cutaway cap
      this.addMesh(new THREE.BoxGeometry(1650, wallH, 28), sidePlasterMat, edge + side * 825, wallH / 2, 14, this.root, false);
      this.addMesh(new THREE.BoxGeometry(1650, 68, 30), wainscotMat, edge + side * 825, 34, 15, this.root, false);
      this.addMesh(new THREE.BoxGeometry(1650, 7.5, 34), birchMat, edge + side * 825, 70, 16.5, this.root, false);
      this.addMesh(new THREE.BoxGeometry(1650, 11, 34), trimDarkMat, edge + side * 825, wallH + 4, 14, this.root, false);

      // Framed museum-matted botanical & cat fine-art prints along each hallway north wall
      for (let j = 0; j < 2; j++) {
        const px = edge + side * (110 + j * 116);
        const artIdx = (side < 0 ? 0 : 2) + j;
        this.addMesh(new THREE.BoxGeometry(82, 100, 6), birchMat, px, 142, 31);
        this.addMesh(
          new THREE.PlaneGeometry(72, 90),
          this.matStandard(0xffffff, { map: hallArts[artIdx], roughness: 0.42 }),
          px,
          142,
          34.4,
          this.root,
          false
        );
      }

      // Woven wool kilim hallway runner rug with real wool normal/roughness & contact shadow
      const hallX = edge + side * 144;
      const rugLen = h * 0.72;
      this.addRectAo(hallX + 2, 0.08, h * 0.62 + 3, 166, rugLen + 18, 0.56);
      const rugMat = this.photo
        ? this.track(
            new THREE.MeshStandardMaterial({
              map: side < 0 ? leftRugTex : rightRugTex,
              normalMap: this.photo.woolDetail.normalMap,
              normalScale: new THREE.Vector2(0.75, 0.75),
              roughnessMap: this.photo.woolDetail.roughnessMap,
              roughness: 0.96,
              metalness: 0,
            })
          )
        : this.matStandard(0xffffff, { map: side < 0 ? leftRugTex : rightRugTex, roughness: 0.9 });
      const rug = this.addMesh(
        new RoundedBoxGeometry(148, 1.8, rugLen, 2, 0.6),
        rugMat,
        hallX,
        0.9,
        h * 0.62,
        this.root,
        false
      );
      rug.receiveShadow = true;

      // Sculpted Blender tall potted parlor palm on mid-century birch stand in each hallway!
      const palmX = edge + side * 112;
      const palmZ = 122;
      this.addRoundAo(palmX, 0.14, palmZ, 78, 78, 0.64);
      const palmG = new THREE.Group();
      palmG.position.set(palmX, 0, palmZ);
      this.pendingParents.push(palmG);
      const palmStart = palmG.children.length;
      this.addMesh(
        new THREE.CylinderGeometry(18, 14, 28, 16),
        this.matStandard(side < 0 ? CORAL : MINT, { roughness: 0.45 }),
        0,
        14,
        0,
        palmG
      );
      this.addMesh(new THREE.SphereGeometry(24, 12, 10), this.matStandard(LEAF, { roughness: 0.68 }), 0, 48, 0, palmG);
      this.photo?.replace('HallPalm', palmG, palmStart);
      this.root.add(palmG);
    }
  }

  private buildCatGrassPot(
    x: number,
    y: number,
    z: number,
    modelName: 'CatGrassCoral' | 'CatGrassMint',
    potColor: number,
    scale = 1
  ) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    this.pendingParents.push(g);
    const start = g.children.length;

    const pot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(13, 9.5, 16, 18)),
      this.matStandard(potColor, { roughness: 0.45 })
    );
    pot.position.y = 8;
    pot.castShadow = pot.receiveShadow = true;
    g.add(pot);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const blade = new THREE.Mesh(
        this.track(new THREE.ConeGeometry(2.4, 22, 5)),
        this.matStandard(i % 2 ? LEAF : LEAF_LIGHT, { roughness: 0.68 })
      );
      blade.position.set(Math.cos(a) * 5, 24, Math.sin(a) * 5);
      blade.rotation.set(Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42);
      g.add(blade);
    }

    this.photo?.replace(modelName, g, start);
    this.root.add(g);
  }

  // ---------------------------------------------------------------------------
  // 3. Sculpted Blender Playground Furniture (exact footprint & surfaceHeight!)
  // ---------------------------------------------------------------------------

  private buildFurniture(o: RectObstacle) {
    const x = o.x + o.w / 2;
    const z = o.y + o.h / 2;
    const top = o.surfaceHeight ?? 48;
    const isWest = x < this.arena.width / 2;
    const accent = isWest ? CORAL : MINT;

    // Grounded soft floor contact AO beneath every furniture piece
    if (o.shape === 'ellipse') {
      this.addRoundAo(x + 2, 0.72, z + 3, o.w * 1.24, o.h * 1.24, 0.56);
    } else {
      this.addRectAo(x + 2, 0.72, z + 3, o.w + 22, o.h + 22, 0.58);
    }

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
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        // Lightweight fallback
        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 2, 3), birchMat, 0, 5, 0, g);
        this.addMesh(new THREE.CylinderGeometry(15, 18, top - 16, 18), sisalMat, 0, top / 2, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w + 4, 12, o.h + 4, 3, 4), birchMat, 0, top - 6, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 8, 4.5, o.h - 8, 3, 2.5), plushMat(CREAM), 0, top - 1.2, 0, g);

        this.photo?.replace(isWest ? 'SkyPerchWest' : 'SkyPerchEast', g, start);
        this.root.add(g);
        this.addSwayingPomPom(x, top - 12, z + o.h * 0.4, 30, BUTTER, x * 0.03 + 0.7, 0.24);
        break;
      }

      case 'cat-tree-top': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 2, 3), birchMat, 0, 5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 14, 46, o.h - 16, 3, 5), plushMat(OAT), 0, 36, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w, 12, o.h, 3, 4), birchMat, 0, top - 6, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 5, o.h - 10, 3, 2.5), plushMat(OAT), 0, top - 1.5, 0, g);

        this.photo?.replace(isWest ? 'CatTreeTopWest' : 'CatTreeTopEast', g, start);
        this.root.add(g);
        this.addSwayingPomPom(
          x + (isWest ? 32 : -32),
          top - 12,
          z + o.h / 2 - 6,
          24,
          isWest ? BUTTER : LAVENDER,
          x * 0.03,
          0.22
        );
        break;
      }

      case 'cat-tree-mid': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const pom = this.addSwayingPomPom(0, top - 11, o.h / 2 - 8, 22, accent, x * 0.05 + 1.4, 0.22, g);
        const start = g.children.length;

        this.addMesh(new RoundedBoxGeometry(o.w, 8, o.h, 2, 3), birchMat, 0, 4, 0, g);
        this.addMesh(new THREE.CylinderGeometry(16, 17, top - 12, 18), sisalMat, 0, (top - 8) / 2 + 4, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w, 11, o.h, 3, 4), birchMat, 0, top - 5.5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4.5, o.h - 10, 3, 2), plushMat(CREAM), 0, top - 1.2, 0, g);

        this.photo?.replace('CatTreeMid', g, start, (model) => {
          model.scale.set(o.w / 96, 1, o.h / 90);
          this.occlusionFader.addBox(model, o, top, { minAlpha: 0.42 });
        });
        this.root.add(g);
        if (!this.photo) {
          this.occlusionFader.addBox(g, o, top, { minAlpha: 0.42 });
        } else {
          this.occlusionFader.addBox(pom, o, top, { minAlpha: 0.42 });
        }
        break;
      }

      case 'cat-tree-step': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        this.addMesh(new RoundedBoxGeometry(o.w, 7, o.h, 2, 3), birchMat, 0, 3.5, 0, g);
        for (const dx of [-o.w * 0.28, o.w * 0.28]) {
          this.addMesh(new THREE.CylinderGeometry(9.5, 9.5, top - 10, 14), sisalMat, dx, (top - 6) / 2 + 2, 0, g);
        }
        this.addMesh(new RoundedBoxGeometry(o.w, 9, o.h, 3, 3.5), birchMat, 0, top - 4.5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4, o.h - 10, 2, 2), plushMat(OAT), 0, top - 1, 0, g);

        this.photo?.replace('CatTreeStep', g, start);
        this.root.add(g);
        break;
      }

      case 'play-tower': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        const cardMat = this.matStandard(0xc88f56, { map: this.cardboardTex.sideMap, roughness: 0.86 });
        const frontTex = this.track(makeClassicCastleFrontTexture());
        const bodyH = top - 8;
        this.addMesh(new RoundedBoxGeometry(o.w, bodyH, o.h, 2, 4), cardMat, 0, bodyH / 2, 0, g);
        this.addMesh(
          new THREE.PlaneGeometry(o.w - 8, 52),
          this.matStandard(0xffffff, { map: frontTex, roughness: 0.86 }),
          0,
          26,
          o.h / 2 + 0.5,
          g,
          false
        );
        this.addMesh(new RoundedBoxGeometry(o.w + 4, 8, o.h + 4, 2, 3), birchMat, 0, top - 4, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 12, 4.5, o.h - 12, 3, 2.2), plushMat(CREAM), 0, top - 1, 0, g);

        const castleName = this.arena.size === 'large' ? 'CastleLarge' : 'CastleSmall';
        this.photo?.replace(castleName, g, start, (model) => {
          this.occlusionFader.addBox(model, o, top, { minAlpha: 0.42 });
        });
        this.root.add(g);
        if (!this.photo) this.occlusionFader.addBox(g, o, top, { minAlpha: 0.42 });
        break;
      }

      case 'castle-step': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        const cardMat = this.matStandard(0xc88f56, { map: this.cardboardTex.sideMap, roughness: 0.86 });
        this.addMesh(new RoundedBoxGeometry(o.w, top - 5, o.h, 2, 3), cardMat, 0, (top - 5) / 2, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w + 2, 6, o.h + 2, 2, 2.5), birchMat, 0, top - 3, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 3.5, o.h - 10, 2, 1.8), plushMat(CREAM), 0, top - 0.5, 0, g);

        this.photo?.replace('CastleStep', g, start);
        this.root.add(g);
        break;
      }

      case 'loft-deck': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;
        const isNorthLoft = z < this.arena.height / 2;

        for (const [dx, dz] of [
          [-o.w * 0.4, -o.h * 0.38],
          [o.w * 0.4, -o.h * 0.38],
          [-o.w * 0.4, o.h * 0.38],
          [o.w * 0.4, o.h * 0.38],
        ]) {
          this.addMesh(new THREE.CylinderGeometry(5.2, 6.2, top - 8, 12), birchMat, dx, (top - 8) / 2, dz, g);
        }
        this.addMesh(new RoundedBoxGeometry(o.w, 10, o.h, 3, 3.5), birchMat, 0, top - 5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 10, 4, o.h - 10, 3, 2), plushMat(CREAM), 0, top - 1, 0, g);

        this.photo?.replace(isNorthLoft ? 'LoftDeckNorth' : 'LoftDeckSouth', g, start, (model) => {
          this.occlusionFader.addBox(model, o, top, { minAlpha: 0.42 });
        });
        this.root.add(g);
        if (!this.photo) this.occlusionFader.addBox(g, o, top, { minAlpha: 0.42 });
        break;
      }

      case 'loft-step': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        this.addMesh(new RoundedBoxGeometry(o.w, 8, o.h, 2, 3), birchMat, 0, top - 4, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 8, 3.5, o.h - 8, 2, 1.8), plushMat(OAT), 0, top - 0.8, 0, g);

        this.photo?.replace('LoftStep', g, start);
        this.root.add(g);
        break;
      }

      case 'plush-bed': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        this.addMesh(new RoundedBoxGeometry(o.w, 9, o.h, 3, 4), birchMat, 0, 4.5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 4, top - 10, o.h - 4, 4, 8), plushMat(CORAL), 0, (top - 6) / 2 + 5, 0, g);
        this.addMesh(new RoundedBoxGeometry(o.w - 22, 5, o.h - 20, 3, 3), plushMat(CREAM), 0, top - 1.5, 0, g);

        const bedName = this.arena.size === 'large' ? 'PlushBedLarge' : 'PlushBedSmall';
        this.photo?.replace(bedName, g, start);
        this.root.add(g);
        break;
      }

      case 'paw-cushion': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;
        const r = o.w / 2;

        this.addMesh(new THREE.CylinderGeometry(r, r * 0.96, top, 24), plushMat(OAT), 0, top / 2, 0, g);
        this.addMesh(new THREE.CylinderGeometry(r * 0.42, r * 0.44, 2.2, 18), plushMat(CORAL), 0, top + 0.5, 6, g);

        this.photo?.replace('PawCushion', g, start);
        this.root.add(g);
        break;
      }

      case 'play-box': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.pendingParents.push(g);
        const start = g.children.length;

        const cardMat = this.matStandard(0xc99056, { map: this.cardboardTex.sideMap, roughness: 0.86 });
        this.addMesh(new RoundedBoxGeometry(o.w, top, o.h, 2, 3), cardMat, 0, top / 2, 0, g);

        this.photo?.replace('PlayBox', g, start);
        this.root.add(g);
        break;
      }

      case 'cubby-step-1':
      case 'cubby-step-2': {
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

      case 'toy-bench':
      case 'sisal-post':
      case 'scratch-divider': {
        this.addMesh(new RoundedBoxGeometry(o.w, top, o.h, 2, 3), birchMat, x, top / 2, z);
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Signature Terrain #1: Animated Rising 3D Plush Striped Cat Tunnels
  // ---------------------------------------------------------------------------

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
    const radialSegments = 18;
    const tubeGeo = this.track(new THREE.TubeGeometry(curve, tubularSegments, r, radialSegments, false));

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

    const fabricTex = this.track(makeTunnelFabricTexture(tunnel.color, tunnel.accentColor, Boolean(this.photo)));
    const arcLen = curve.getLength();
    fabricTex.repeat.set(Math.max(4, Math.round(arcLen / 112)), 1);

    const tubeMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            map: fabricTex,
            normalMap: this.photo.linen.normalMap,
            normalScale: new THREE.Vector2(0.75, 0.75),
            roughnessMap: this.photo.linen.roughnessMap,
            roughness: 0.96,
            metalness: 0,
            side: THREE.DoubleSide,
          })
        )
      : this.matStandard(0xffffff, {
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

    // Precompute occlusion curve slices so both the tube & async Blender stilt cradles fade smoothly!
    const slices: CurveSlice[] = [];
    const sampleCount = 20;
    const samplePt = new THREE.Vector3();
    for (let i = 0; i <= sampleCount; i++) {
      curve.getPointAt(i / sampleCount, samplePt);
      slices.push({ x: samplePt.x, y: samplePt.y, z: samplePt.z, r });
    }

    // Sculpted Blender birch A-frame curved saddle cradles holding up the rising tunnel!
    const stiltFallbackMat = this.matStandard(BIRCH, {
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
      this.pendingParents.push(stilt);
      const stiltStart = stilt.children.length;

      for (const side of [-1, 1]) {
        const leg = this.addMesh(
          new THREE.CylinderGeometry(3.2, 4.0, tz + 6, 10),
          stiltFallbackMat,
          side * (r * 0.62),
          (tz + 4) / 2,
          0,
          stilt
        );
        leg.rotation.z = side * 0.14;
      }
      this.addMesh(new THREE.BoxGeometry(r * 1.45, 4.5, 8), stiltFallbackMat, 0, tz + 1, 0, stilt);

      this.photo?.replace('TunnelStilt', stilt, stiltStart, (model) => {
        model.scale.set(r / 25, tz / 60, r / 25);
        this.occlusionFader.addCurve([model], slices, {
          ignoreTunnelId: tunnel.id,
          minAlpha: 0.42,
        });
      });
      this.root.add(stilt);
      if (!this.photo) fadeParts.push(stilt);
    }

    const chevronTex = this.track(makeChevronTexture(tunnel.color));
    const chevrons: THREE.MeshBasicMaterial[] = [];

    const cuffMat = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            color: 0xefe1c8,
            normalMap: this.photo.pile.normalMap,
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: this.photo.pile.roughnessMap,
            roughness: 0.98,
            metalness: 0,
          })
        )
      : this.matStandard(CREAM, { roughness: 0.88, bumpMap: this.plushBump, bumpScale: 0.65 });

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

      const cuff = new THREE.Mesh(this.track(new THREE.TorusGeometry(r, 4.8, 12, 28)), cuffMat);
      cuff.castShadow = cuff.receiveShadow = true;
      mouth.add(cuff);

      const hole = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(r - 2.4, 24)),
        this.matStandard(0x1e1517, { roughness: 0.98, side: THREE.DoubleSide })
      );
      hole.position.z = 7.5;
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
        0.24
      );
      fadeParts.push(pom);

      const chevMat = this.track(
        new THREE.MeshBasicMaterial({
          map: chevronTex,
          transparent: true,
          opacity: 0.84,
          depthWrite: false,
        })
      );
      chevrons.push(chevMat);
      const chev = new THREE.Mesh(this.track(new THREE.PlaneGeometry(36, 36)), chevMat);
      chev.rotation.x = -Math.PI / 2;
      chev.rotation.z = -Math.atan2(inX, -inY);
      chev.position.set(pt.x - inX * (r + 16), endZ + 1.4, pt.y - inY * (r + 16));
      this.root.add(chev);
    }

    this.occlusionFader.addCurve(fadeParts, slices, {
      ignoreTunnelId: tunnel.id,
      minAlpha: 0.42,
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

  // ---------------------------------------------------------------------------
  // 5. Signature Terrain #2: Animated Bouncy Cat Hammocks (Trampolines)
  // ---------------------------------------------------------------------------

  private buildBouncyHammock(tr: CatTrampoline) {
    const { pos, radius: r, surfaceHeight: h, color } = tr;
    this.addRoundAo(pos.x + 2, 0.72, pos.y + 3, r * 2.45, r * 2.45, 0.58);

    // Sculpted Blender steam-bent birch hoop frame, splayed legs, brass ferrules & 12 canvas straps
    const frameGroup = new THREE.Group();
    frameGroup.position.set(pos.x, 0, pos.y);
    this.pendingParents.push(frameGroup);
    const frameStart = frameGroup.children.length;

    const birchMat = this.matStandard(BIRCH_DARK, {
      map: this.woodTex.map,
      bumpMap: this.woodTex.bumpMap,
      bumpScale: 0.35,
      roughness: 0.58,
    });
    const brassMat = this.matStandard(BRASS, { roughness: 0.3, metalness: 0.72 });

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const leg = this.addMesh(
        new THREE.CylinderGeometry(4.8, 6.4, h + 3, 12),
        birchMat,
        Math.cos(a) * (r - 2),
        h / 2,
        Math.sin(a) * (r - 2),
        frameGroup
      );
      leg.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16);
      this.addMesh(
        new THREE.SphereGeometry(3.4, 10, 8),
        brassMat,
        Math.cos(a) * (r + 2.5),
        h - 1,
        Math.sin(a) * (r + 2.5),
        frameGroup
      );
    }
    const hoopMesh = this.addMesh(new THREE.TorusGeometry(r, 6.0, 12, 36), birchMat, 0, h - 1, 0, frameGroup);
    hoopMesh.rotation.x = Math.PI / 2;

    this.photo?.replace('HammockFrame', frameGroup, frameStart, (model) => {
      model.scale.set(r / 48, h / 18, r / 48);
    });
    this.root.add(frameGroup);

    // Dynamic bouncy woven-canvas trampoline mat
    const matTex = this.track(makeTrampolineMatTexture(color, Boolean(this.photo)));
    const matMaterial = this.photo
      ? this.track(
          new THREE.MeshStandardMaterial({
            map: matTex,
            normalMap: this.photo.linen.normalMap,
            normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: this.photo.linen.roughnessMap,
            roughness: 0.92,
            metalness: 0,
          })
        )
      : this.matStandard(0xffffff, {
          map: matTex,
          bumpMap: this.plushBump,
          bumpScale: 0.45,
          roughness: 0.64,
        });

    const matMesh = this.addMesh(
      new THREE.CylinderGeometry(r - 5.5, r - 6.5, 3.6, 40),
      matMaterial,
      pos.x,
      h - 1.2,
      pos.y
    );

    const pulseMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffd978,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const pulseRing = new THREE.Mesh(this.track(new THREE.RingGeometry(r - 4, r + 1.2, 40)), pulseMat);
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.set(pos.x, h + 2.6, pos.y);
    this.root.add(pulseRing);

    const shockMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xfff4d0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const shockRing = new THREE.Mesh(this.track(new THREE.RingGeometry(r * 0.75, r * 0.92, 40)), shockMat);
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

  // ---------------------------------------------------------------------------
  // Lifecycle: Shadows, Per-Frame Animations & Disposal
  // ---------------------------------------------------------------------------

  setShadows(enabled: boolean, mapSize: number) {
    this.sun.castShadow = enabled;
    for (const light of this.windowLights) {
      light.castShadow = enabled && mapSize >= 2048;
    }
    const targetSize = mapSize === 1024 ? 1536 : mapSize;
    const shadow = this.sun.shadow;
    if (enabled && shadow.mapSize.x !== targetSize) {
      shadow.mapSize.set(targetSize, targetSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  update(time: number, engine?: GameEngine) {
    for (const s of this.sways) {
      s.pivot.rotation.z = Math.sin(time * 2.2 + s.seed) * s.amp;
      s.pivot.rotation.x = Math.cos(time * 1.7 + s.seed * 1.3) * (s.amp * 0.65);
    }

    for (let i = 0; i < this.sunbeams.length; i++) {
      const mat = this.sunbeams[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.084 + 0.016 * Math.sin(time * 0.68 + i * 1.6);
    }

    for (const g of this.sconceGlows) {
      g.mat.opacity = g.baseOpacity + 0.025 * Math.sin(time * 2.4 + g.seed);
    }

    for (const tr of this.tunnels) {
      const pulse = 0.62 + 0.24 * Math.sin(time * 4.2);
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
      h.pulseRing.position.y = h.trampoline.surfaceHeight + 2.4 + idleWave * 1.8;
      h.pulseRing.scale.setScalar(0.98 + 0.035 * idleWave);
      h.pulseMat.opacity = 0.30 + 0.14 * idleWave;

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
    this.photo?.dispose();
    this.occlusionFader.dispose();
    this.sun.shadow.dispose();
    for (const light of this.windowLights) {
      light.map?.dispose();
      light.shadow.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
