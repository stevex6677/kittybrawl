import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BACKYARD_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import { BACKYARD } from '../backyard';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { BackyardAssets } from './backyardAssets';
import { OcclusionFader } from './occlusionFade';
import type { SceneState } from './prefs';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';

// -----------------------------------------------------------------------------
// High-Craft Procedural Accent Textures (Heartwood Rings, Gingham, Soil)
// -----------------------------------------------------------------------------

function makeStumpTopTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(552);
  const cx = S / 2;
  const cy = S / 2;

  const grad = g.createRadialGradient(cx - 8, cy - 6, 12, cx, cy, S * 0.5);
  grad.addColorStop(0, '#c68a50');
  grad.addColorStop(0.28, '#dda870');
  grad.addColorStop(0.72, '#efd09e');
  grad.addColorStop(0.88, '#cfa068');
  grad.addColorStop(0.94, '#5f3c25');
  grad.addColorStop(1, '#3c2315');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  for (let r = 14; r < 228; r += 9 + Math.floor(rand() * 5)) {
    g.beginPath();
    const wobbleAmp = 1.5 + (r / 220) * 4.2;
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
    g.strokeStyle = r < 110 ? 'rgba(104, 60, 28, 0.38)' : 'rgba(138, 88, 46, 0.28)';
    g.lineWidth = r % 3 === 0 ? 2.6 : 1.5;
    g.stroke();
  }

  for (const [ang, len, lw] of [
    [0.62, 165, 3.0],
    [-1.45, 118, 2.2],
    [2.75, 92, 1.8],
    [1.82, 74, 1.5],
  ] as const) {
    g.beginPath();
    g.moveTo(cx, cy);
    g.quadraticCurveTo(
      cx + Math.cos(ang + 0.08) * len * 0.5,
      cy + Math.sin(ang + 0.08) * len * 0.5,
      cx + Math.cos(ang) * len,
      cy + Math.sin(ang) * len
    );
    g.strokeStyle = 'rgba(72, 40, 18, 0.52)';
    g.lineWidth = lw;
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGinghamTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fbf1de';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#c85a46';
  g.globalAlpha = 0.44;
  const step = 32;
  for (let i = 0; i < S; i += step * 2) {
    g.fillRect(i, 0, step, S);
    g.fillRect(0, i, S, step);
  }
  // Fine woven linen threads
  g.globalAlpha = 0.09;
  g.fillStyle = '#3b2416';
  for (let i = 0; i < S; i += 4) {
    g.fillRect(i, 0, 1, S);
    g.fillRect(0, i, S, 1);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 2.4);
  tex.anisotropy = 4;
  return tex;
}

function makeSoilTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(317);

  g.fillStyle = '#5e3f2a';
  g.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += 24) {
    const grad = g.createLinearGradient(0, y, 0, y + 24);
    grad.addColorStop(0, 'rgba(34, 20, 11, 0.36)');
    grad.addColorStop(0.5, 'rgba(128, 88, 56, 0.28)');
    grad.addColorStop(1, 'rgba(34, 20, 11, 0.36)');
    g.fillStyle = grad;
    g.fillRect(0, y, S, 24);
  }

  for (let i = 0; i < 960; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 1 + rand() * 3.0;
    g.fillStyle =
      i % 5 === 0 ? '#8c694a' : i % 11 === 0 ? '#ab9a84' : i % 2 === 0 ? '#422919' : '#735036';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Photorealistic scanned-grass lawn canvas with natural mowing bands, golden sun wash,
 * dappled shade, baked prop contact AO, sprinkler rings, and crisp open-south boundary.
 */
function backyardLawnTexture(arena: ArenaMap, assets: BackyardAssets): THREE.CanvasTexture {
  const { width: w, height: h } = arena;
  const W = 2048;
  const H = Math.round((W * h) / w);
  const sx = W / w;
  const sy = H / h;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(2026);
  const side = WALL_THICKNESS;
  const openY = h * (arena.wallFraction ?? BACKYARD_WALL_FRACTION);
  const deckY = arena.backyard?.deckDepth ?? 196;
  const cx = w / 2;

  // 1. Scanned grass photo tiling, phase-aligned to the exterior meadow
  const turf = g.createPattern(assets.grass.image as HTMLImageElement, 'repeat')!;
  turf.setTransform(new DOMMatrix().scale((360 * sx) / 1024));
  g.fillStyle = turf;
  g.fillRect(0, 0, W, H);

  // Subtle manicured vertical mowing bands ONLY inside the playable lawn interior (zero edge seam!)
  const stripeW = 94 * sx;
  const padX = (side + 8) * sx;
  const padB = (h - side - 8) * sy;
  g.save();
  g.beginPath();
  g.rect(padX, deckY * sy, W - padX * 2, padB - deckY * sy);
  g.clip();
  for (let x = padX; x < W - padX; x += stripeW * 2) {
    g.fillStyle = 'rgba(226, 240, 152, 0.085)';
    g.fillRect(x, deckY * sy, stripeW, padB - deckY * sy);
  }
  g.restore();

  // Warm golden afternoon sunlight pool focused cleanly inside the center lawn (fades to 0 before arena border!)
  const sunWash = g.createRadialGradient(
    w * 0.54 * sx,
    h * 0.58 * sy,
    30 * sx,
    w * 0.52 * sx,
    h * 0.58 * sy,
    Math.min(w * 0.44, h * 0.44) * sx
  );
  sunWash.addColorStop(0, 'rgba(255, 232, 148, 0.17)');
  sunWash.addColorStop(0.65, 'rgba(232, 236, 134, 0.06)');
  sunWash.addColorStop(1, 'rgba(232, 236, 134, 0)');
  g.fillStyle = sunWash;
  g.fillRect(0, deckY * sy, W, H - deckY * sy);

  // Soft earth & moss seam pad beneath the 3D stepping-stone flagstone path
  const soil = g.createPattern(assets.dirt.image as HTMLImageElement, 'repeat')!;
  soil.setTransform(new DOMMatrix().scale((220 * sx) / 512));
  const flagCenters = getFlagstoneSpots(arena);
  for (const st of flagCenters) {
    g.save();
    g.translate(st.x * sx, st.y * sy);
    g.rotate(st.rot);
    const pad = g.createRadialGradient(0, 0, 8 * sx, 0, 0, 50 * sx);
    pad.addColorStop(0, 'rgba(54, 44, 28, 0.52)');
    pad.addColorStop(0.65, 'rgba(64, 58, 34, 0.24)');
    pad.addColorStop(1, 'rgba(54, 44, 28, 0)');
    g.fillStyle = pad;
    g.beginPath();
    g.ellipse(0, 0, 50 * sx, 34 * sy, 0, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 0.22;
    g.fillStyle = soil;
    g.beginPath();
    g.ellipse(0, 0, 42 * sx, 28 * sy, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Contact shade helper (anchors every prop cleanly even when shadow maps are disabled)
  function shade(x: number, z: number, rx: number, rz: number, strength: number) {
    g.save();
    g.translate(x * sx, z * sy);
    g.scale(rx * sx, rz * sy);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    sh.addColorStop(0, '#1a2211');
    sh.addColorStop(0.54, 'rgba(28, 42, 18, 0.72)');
    sh.addColorStop(1, 'rgba(28, 42, 18, 0)');
    g.globalAlpha = strength;
    g.fillStyle = sh;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  // Dappled oak canopy shade spilling across NW lawn + soft natural dappled verge shade
  for (const [dx, dy, sr, str] of [
    [122, deckY + 34, 138, 0.30],
    [212, deckY + 66, 98, 0.22],
    [92, deckY + 112, 92, 0.22],
    [186, deckY + 132, 74, 0.16],
    [w - 92, deckY + 54, 88, 0.18],
    [82, h - 108, 108, 0.14],
    [w - 86, h - 102, 108, 0.14],
  ] as const) {
    shade(dx, dy, sr, sr * 0.82, str);
  }

  // Soft deck drop shadow onto the grass along deck front edge
  const deckDrop = g.createLinearGradient(0, deckY * sy, 0, (deckY + 26) * sy);
  deckDrop.addColorStop(0, 'rgba(22, 34, 14, 0.56)');
  deckDrop.addColorStop(0.45, 'rgba(22, 34, 14, 0.22)');
  deckDrop.addColorStop(1, 'rgba(22, 34, 14, 0)');
  g.fillStyle = deckDrop;
  g.fillRect((side - 8) * sx, deckY * sy, (w - 2 * side + 16) * sx, 26 * sy);

  // Recessed mulch & moss collar around each lawn sprinkler
  if (arena.backyard) {
    for (const sp of arena.backyard.sprinklers) {
      shade(sp.pos.x, sp.pos.y, 32, 30, 0.42);
      g.save();
      g.beginPath();
      g.arc(sp.pos.x * sx, sp.pos.y * sy, 21 * sx, 0, Math.PI * 2);
      g.fillStyle = 'rgba(52, 68, 34, 0.65)';
      g.fill();
      g.strokeStyle = 'rgba(182, 204, 152, 0.28)';
      g.lineWidth = 2.0;
      g.stroke();
      g.restore();
    }
  }

  // Soft contact AO under every lawn prop
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.y + obs.h < deckY - 6) continue;
    const ox = obs.x + obs.w / 2;
    const oz = obs.y + obs.h / 2;
    shade(ox + 6, oz + 7, obs.w * 0.62 + 12, obs.h * 0.62 + 12, 0.46);
  }

  // Subtle organic soil & pebble flecks + tiny lawn clover/daisies near edges
  for (let i = 0; i < 64; i++) {
    const fx = (side + 22 + rand() * (w - 2 * side - 44)) * sx;
    const fy = (deckY + 34 + rand() * (h - deckY - side - 42)) * sy;
    if (Math.abs(fx - cx * sx) < 220 * sx && Math.abs(fy - h * 0.56 * sy) < 170 * sy) continue;
    g.fillStyle = i % 4 === 0 ? '#fff2a4' : '#fffdf4';
    g.globalAlpha = 0.82;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(fx + Math.cos(a) * 3.0, fy + Math.sin(a) * 3.0, 2.0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#e5a42c';
    g.beginPath();
    g.arc(fx, fy, 1.7, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // Crisp sunlit amber dashed boundary line along open south & lower flanks
  const edgeX = side * sx;
  const edgeR = (w - side) * sx;
  const edgeB = (h - side) * sy;
  const edgeOpen = openY * sy;

  g.save();
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(42, 62, 22, 0.64)';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(edgeX, edgeOpen);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, edgeOpen);
  g.stroke();

  g.lineWidth = 7.6;
  g.strokeStyle = '#ffd56a';
  g.setLineDash([34, 24]);
  g.stroke();
  g.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/**
 * Photorealistic scanned-cedar timber deck texture (color + plank seams + screw heads +
 * patio sunlight spill + warm BBQ drying ring) paired with scanned cedar normal & roughness maps!
 */
function backyardDeckTexture(arena: ArenaMap, assets: BackyardAssets): THREE.CanvasTexture {
  const { width: w } = arena;
  const side = WALL_THICKNESS;
  const deckW = w - 2 * side + 8;
  const deckD = arena.backyard?.deckDepth ?? 196;
  const W = 2048;
  const H = Math.max(256, Math.round((W * deckD) / deckW));
  const sx = W / deckW;
  const sy = H / deckD;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(9042);

  // Scanned real cedar wood base
  const woodPat = g.createPattern(assets.cedar.map.image as HTMLImageElement, 'repeat')!;
  woodPat.setTransform(new DOMMatrix().scale((280 * sx) / 1024));
  g.fillStyle = woodPat;
  g.fillRect(0, 0, W, H);

  // Warm honey-cedar sunlit board variation per staggered plank
  const plankH = 22;
  for (let y = 0; y < deckD - 14; y += plankH) {
    const rowIdx = Math.floor(y / plankH);
    const offset = (rowIdx % 3) * 88;
    for (let x = -160 + offset; x < deckW + 160; x += 268) {
      const tint =
        rowIdx % 3 === 0
          ? 'rgba(218, 134, 62, 0.38)'
          : rowIdx % 3 === 1
            ? 'rgba(176, 98, 42, 0.34)'
            : 'rgba(202, 120, 54, 0.36)';
      g.fillStyle = tint;
      g.fillRect(x * sx, y * sy, 266 * sx, (plankH - 2) * sy);

      // Crisp dark recessed board gap & butt joint
      g.fillStyle = 'rgba(34, 16, 6, 0.78)';
      g.fillRect(x * sx, (y + plankH - 2.3) * sy, 268 * sx, 2.3 * sy);
      g.fillRect((x + 266) * sx, y * sy, 2.2 * sx, plankH * sy);

      // Warm upper edge bevel highlight
      g.fillStyle = 'rgba(255, 224, 174, 0.24)';
      g.fillRect(x * sx, y * sy, 266 * sx, 1.5 * sy);

      // Countersunk bronze deck screw pairs
      g.fillStyle = 'rgba(42, 22, 10, 0.68)';
      for (const bx of [x + 9, x + 257]) {
        g.beginPath();
        g.arc(bx * sx, (y + 5.5) * sy, 1.7 * sx, 0, Math.PI * 2);
        g.arc(bx * sx, (y + plankH - 7.5) * sy, 1.7 * sx, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Wide bullnose cedar fascia rim plank along south deck edge
  const rimGrad = g.createLinearGradient(0, (deckD - 15) * sy, 0, H);
  rimGrad.addColorStop(0, 'rgba(228, 162, 96, 0.42)');
  rimGrad.addColorStop(0.65, 'rgba(154, 92, 42, 0.34)');
  rimGrad.addColorStop(1, 'rgba(62, 32, 12, 0.65)');
  g.fillStyle = rimGrad;
  g.fillRect(0, (deckD - 15) * sy, W, 15 * sy);
  g.fillStyle = 'rgba(36, 18, 8, 0.68)';
  g.fillRect(0, (deckD - 15.5) * sy, W, 2.2 * sy);

  // Subtle house eaves shadow band along the north edge of the deck
  const eaveSh = g.createLinearGradient(0, 0, 0, 52 * sy);
  eaveSh.addColorStop(0, 'rgba(32, 20, 12, 0.44)');
  eaveSh.addColorStop(1, 'rgba(32, 20, 12, 0)');
  g.fillStyle = eaveSh;
  g.fillRect(0, 0, W, 52 * sy);

  // Warm sunlight reflection spilling out of the French patio doors
  const localCx = deckW / 2;
  const patioGlow = g.createRadialGradient(
    localCx * sx,
    38 * sy,
    18 * sx,
    localCx * sx,
    94 * sy,
    235 * sx
  );
  patioGlow.addColorStop(0, 'rgba(255, 240, 194, 0.28)');
  patioGlow.addColorStop(1, 'rgba(255, 240, 194, 0)');
  g.fillStyle = patioGlow;
  g.fillRect((localCx - 250) * sx, 0, 500 * sx, H);

  // Subtle warm amber BBQ drying zone ring around the grill
  if (arena.backyard) {
    const gp = arena.backyard.grillDryPos;
    const gx = (gp.x - (side - 4)) * sx;
    const gy = gp.y * sy;
    const dr = BACKYARD.dryRadius * sx;
    const warmGrad = g.createRadialGradient(gx, gy, 16 * sx, gx, gy, dr);
    warmGrad.addColorStop(0, 'rgba(255, 146, 52, 0.24)');
    warmGrad.addColorStop(0.62, 'rgba(255, 182, 88, 0.08)');
    warmGrad.addColorStop(1, 'rgba(255, 182, 88, 0)');
    g.save();
    g.beginPath();
    g.arc(gx, gy, dr, 0, Math.PI * 2);
    g.fillStyle = warmGrad;
    g.fill();
    g.setLineDash([18, 14]);
    g.lineWidth = 3.2;
    g.strokeStyle = 'rgba(255, 204, 114, 0.56)';
    g.stroke();
    g.restore();
  }

  // Soft baked AO shadows under deck props (yard-tree, garden-cabinet, deck-benches)
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.y > deckD) continue;
    const ox = (obs.x + obs.w / 2 - (side - 4)) * sx;
    const oz = (obs.y + obs.h / 2) * sy;
    const rx = (obs.w * 0.62 + 12) * sx;
    const rz = (obs.h * 0.62 + 12) * sy;
    g.save();
    g.translate(ox, oz);
    g.scale(rx, rz);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    sh.addColorStop(0, 'rgba(28, 16, 8, 0.65)');
    sh.addColorStop(0.6, 'rgba(28, 16, 8, 0.28)');
    sh.addColorStop(1, 'rgba(28, 16, 8, 0)');
    g.fillStyle = sh;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  void rand;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

interface FlagstoneSpot {
  x: number;
  y: number;
  rot: number;
  variant: 'FlagstoneA' | 'FlagstoneB' | 'FlagstoneC';
  scale: number;
}

function getFlagstoneSpots(arena: ArenaMap): FlagstoneSpot[] {
  const cx = arena.width / 2;
  const deckY = arena.backyard?.deckDepth ?? 196;
  return [
    { x: cx - 36, y: deckY + 46, rot: -0.18, variant: 'FlagstoneA', scale: 1.0 },
    { x: cx + 36, y: deckY + 56, rot: 0.22, variant: 'FlagstoneB', scale: 0.96 },
    { x: cx - 12, y: deckY + 98, rot: 0.10, variant: 'FlagstoneC', scale: 1.02 },
    { x: cx + 42, y: deckY + 138, rot: -0.20, variant: 'FlagstoneB', scale: 0.94 },
    { x: cx - 40, y: deckY + 150, rot: 0.26, variant: 'FlagstoneA', scale: 0.96 },
    { x: cx + 4, y: deckY + 190, rot: -0.08, variant: 'FlagstoneC', scale: 0.98 },
  ];
}

/** Single-draw-call batched grass tufts, clover & delicate wildflowers framing fences & prop bases. */
function buildGroundCoverGeometry(arena: ArenaMap): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = mulberry32(4812);
  const { width: w, height: h } = arena;
  const deckY = arena.backyard?.deckDepth ?? 196;
  const openY = h * (arena.wallFraction ?? BACKYARD_WALL_FRACTION);

  const greens = [0x3d6d2d, 0x528436, 0x6b9b3e, 0x80ab46, 0x457834].map((c) => new THREE.Color(c));
  const blooms = [0xfff6d4, 0xffd25a, 0xffa6b8, 0x9cd2ff].map((c) => new THREE.Color(c));

  const pushVert = (x: number, y: number, z: number, col: THREE.Color, shade: number) => {
    positions.push(x, y, z);
    colors.push(col.r * shade, col.g * shade, col.b * shade);
  };

  const addBlade = (
    x: number,
    y: number,
    z: number,
    angle: number,
    len: number,
    rise: number,
    width: number,
    col: THREE.Color
  ) => {
    const i = positions.length / 3;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const mx = x + dx * len * 0.48;
    const mz = z + dz * len * 0.48;
    const my = y + rise * 0.65 + width * 0.55;
    pushVert(x, y, z, col, 0.36);
    pushVert(mx - dz * width, my, mz + dx * width, col, 0.84);
    pushVert(mx, my + width * 0.42, mz, col, 1.08);
    pushVert(mx + dz * width, my, mz - dx * width, col, 0.74);
    pushVert(x + dx * len, y + rise, z + dz * len, col, 1.18);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3, i + 2, i + 1, i + 4, i + 2, i + 4, i + 3);
  };

  const addTuft = (x: number, z: number, scale: number, allowFlower = true) => {
    const col = greens[Math.floor(rand() * greens.length)];
    for (let j = 0; j < 7; j++) {
      addBlade(
        x,
        0,
        z,
        j * 2.4 + x * 0.1,
        (5 + rand() * 8) * scale,
        (4 + rand() * 6) * scale,
        2.2 * scale,
        col
      );
    }
    if (allowFlower && rand() < 0.26) {
      const fl = blooms[Math.floor(rand() * blooms.length)];
      for (let j = 0; j < 5; j++) {
        addBlade(x, 8.5 * scale, z, j * 1.257 + rand() * 0.3, 3.8 * scale, 1.4 * scale, 1.8 * scale, fl);
      }
    }
  };

  // Tufts tucked along the side picket fences (inside & outside edges)
  for (const side of [0, 1]) {
    const fx = side === 0 ? WALL_THICKNESS : w - WALL_THICKNESS;
    const dir = side === 0 ? 1 : -1;
    for (let z = deckY + 12; z < openY + 16; z += 22) {
      addTuft(fx + dir * (4 + rand() * 10), z + rand() * 8, 0.72 + rand() * 0.55, true);
      addTuft(fx - dir * (18 + rand() * 14), z + rand() * 8, 0.85 + rand() * 0.65, true);
    }
  }

  // Tufts along the exterior north picket wings & flanking garden beds
  for (const side of [-1, 1]) {
    const startX = side < 0 ? -360 : w + 16;
    const endX = side < 0 ? -16 : w + 360;
    for (let x = startX; x < endX; x += 26) {
      addTuft(x + rand() * 10, WALL_THICKNESS + 10 + rand() * 16, 0.85 + rand() * 0.7, true);
    }
    const edge = side < 0 ? -42 : w + 42;
    for (let z = 60; z < h + 180; z += 44) {
      addTuft(edge + side * (24 + rand() * 210), z + rand() * 20, 0.8 + rand() * 0.85, true);
    }
  }

  // Subtle grass & clover collar around lawn props (stumps, trellises, garden beds, urns)
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.y < deckY - 4) continue;
    const ox = obs.x + obs.w / 2;
    const oz = obs.y + obs.h / 2;
    const rx = obs.w / 2 + 4;
    const rz = obs.h / 2 + 4;
    const count = obs.prop === 'picnic-table' ? 6 : 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand() * 0.35;
      addTuft(ox + Math.cos(a) * rx, oz + Math.sin(a) * rz, 0.52 + rand() * 0.36, false);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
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

export class BackyardScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#75aa5e';
  public readonly envIntensity = 0.58;
  public readonly ambientKind = 'dust' as const;
  public readonly ambientColorHex = '#fff4c2';

  public loadState: SceneState = 'loading';
  public get environment(): THREE.Texture | undefined {
    return this.assets.environment;
  }

  private readonly assets = new BackyardAssets();
  private readonly sunLight: THREE.DirectionalLight;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private readonly waterRipples: THREE.Mesh[] = [];
  private disposed = false;

  // Shared materials built from scanned PBR maps
  private readonly cedarDarkMat: THREE.MeshStandardMaterial;
  private readonly sidingMat: THREE.MeshStandardMaterial;
  private readonly sidingPlankMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkIronMat: THREE.MeshStandardMaterial;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;

    // 1. Golden Late-Afternoon Sunlight (long diagonal shadows!) + Cool Sky / Meadow Bounce + Porch Warmth
    const hemi = new THREE.HemisphereLight(0xcbe6ff, 0x5c6e42, 0.48);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffdda8, 2.55);
    this.sunLight.position.set(cx - 620, 485, h * 0.42 + 275);
    this.sunLight.target.position.set(cx, 12, h * 0.48);
    const shadowHalf = Math.max(w, h) * 0.76;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.near = 140;
    this.sunLight.shadow.camera.far = 2150;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.85;
    this.root.add(this.sunLight, this.sunLight.target);

    // Warm golden porch & BBQ deck accent lights + glowing coach lantern pools
    const patioWarm = new THREE.PointLight(0xffb85e, 145, 450, 1.55);
    patioWarm.position.set(cx, 108, 96);
    this.root.add(patioWarm);

    for (const side of [-1, 1]) {
      const lamp = new THREE.PointLight(0xffbe62, 110, 290, 1.55);
      lamp.position.set(cx + side * 158, 98, 52);
      this.root.add(lamp);
    }

    // 2. Shared Scanned PBR Architectural Materials
    this.cedarDarkMat = this.track(
      new THREE.MeshStandardMaterial({
        ...this.assets.cedar,
        color: 0xa6724c,
        roughness: 0.92,
      })
    );
    this.sidingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf6ead4,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughnessMap: this.assets.cedar.roughnessMap,
        roughness: 0.78,
      })
    );
    this.sidingPlankMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xefe0c6,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.assets.cedar.roughnessMap,
        roughness: 0.80,
      })
    );
    this.trimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfbf7ee,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.14, 0.14),
        roughness: 0.58,
      })
    );
    this.stoneMat = this.track(
      new THREE.MeshStandardMaterial({
        ...this.assets.stone,
        color: 0xe6dfd2,
        roughness: 0.88,
      })
    );
    this.darkIronMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x2a2e34,
        roughness: 0.42,
        metalness: 0.68,
      })
    );

    const heartwoodTex = this.track(makeStumpTopTexture());
    const ginghamTex = this.track(makeGinghamTexture());
    const soilTex = this.track(makeSoilTexture());

    // 3. Load Blender GLB, scanned PBR textures, and outdoor HDRI before building the scene
    this.assets
      .load({
        heartwood: heartwoodTex,
        gingham: ginghamTex,
        soil: soilTex,
      })
      .then(() => {
        if (this.disposed) return;
        this.build(arena);
        this.loadState = 'ready';
      })
      .catch((error) => {
        if (this.disposed) return;
        this.loadState = 'failed';
        console.error('Could not load Sunny Backyard assets', error);
      });
  }

  private build(arena: ArenaMap): void {
    const { width: w, height: h } = arena;
    const cx = w / 2;

    // 1. Seamless Exterior Meadow + Photorealistic Arena Lawn + Scanned-Normal Timber Deck
    const { grass, grassNormal } = this.assets;
    grass.repeat.set((w + 3400) / 360, (h + 2600) / 360);
    grass.offset.set(-1700 / 360, 1 - (h + 1300) / 360);
    grassNormal.repeat.set(w / 360, h / 360);
    grassNormal.offset.y = 1 - h / 360;

    const extGrassNormal = grassNormal.clone();
    extGrassNormal.needsUpdate = true;
    extGrassNormal.repeat.set((w + 3400) / 360, (h + 2600) / 360);
    extGrassNormal.offset.set(-1700 / 360, 1 - (h + 1300) / 360);
    this.track(extGrassNormal);

    const meadowMat = this.track(
      new THREE.MeshStandardMaterial({
        map: grass,
        normalMap: extGrassNormal,
        normalScale: new THREE.Vector2(0.46, 0.46),
        roughness: 0.94,
      })
    );
    const meadow = this.addMesh(
      this.root,
      this.track(new THREE.PlaneGeometry(w + 3400, h + 2600)),
      meadowMat,
      cx,
      -0.35,
      h / 2,
      false,
      true
    );
    meadow.rotation.x = -Math.PI / 2;

    const lawnTex = this.track(backyardLawnTexture(arena, this.assets));
    const lawnMat = this.track(
      new THREE.MeshStandardMaterial({
        map: lawnTex,
        normalMap: grassNormal,
        normalScale: new THREE.Vector2(0.46, 0.46),
        roughness: 0.94,
      })
    );
    const lawn = this.addMesh(
      this.root,
      this.track(new THREE.PlaneGeometry(w, h)),
      lawnMat,
      cx,
      0,
      h / 2,
      false,
      true
    );
    lawn.rotation.x = -Math.PI / 2;

    // Elevated-feel scanned-cedar timber deck flush at y = 0.08 with real cedar normal/roughness relief
    const deckD = arena.backyard?.deckDepth ?? 196;
    const deckW = w - 2 * WALL_THICKNESS + 8;
    const deckTex = this.track(backyardDeckTexture(arena, this.assets));
    const deckNormal = this.assets.cedar.normalMap.clone();
    deckNormal.needsUpdate = true;
    deckNormal.repeat.set(deckW / 240, deckD / 160);
    this.track(deckNormal);
    const deckRough = this.assets.cedar.roughnessMap.clone();
    deckRough.needsUpdate = true;
    deckRough.repeat.set(deckW / 240, deckD / 160);
    this.track(deckRough);

    const deckMat = this.track(
      new THREE.MeshStandardMaterial({
        map: deckTex,
        normalMap: deckNormal,
        normalScale: new THREE.Vector2(0.62, 0.62),
        roughnessMap: deckRough,
        color: 0xf7cfa0,
        roughness: 0.86,
      })
    );
    const deckPlane = this.addMesh(
      this.root,
      this.track(new THREE.PlaneGeometry(deckW, deckD)),
      deckMat,
      cx,
      0.08,
      deckD / 2,
      false,
      true
    );
    deckPlane.rotation.x = -Math.PI / 2;

    // Subtle 3D bullnose cedar rim lip along the front edge of the deck
    this.addBox(this.root, deckW + 4, 2.2, 5.5, this.cedarDarkMat, cx, 0.8, deckD + 1.5, 0.82, 0.8);

    // 2. Sculpted 3D Natural Flagstone Path stepping from the deck onto the lawn
    for (const st of getFlagstoneSpots(arena)) {
      const stone = this.assets.place(
        this.root,
        st.variant,
        st.x,
        0.02,
        st.y,
        st.scale,
        0.72,
        st.scale,
        st.rot
      );
      stone.traverse((n) => {
        if (n instanceof THREE.Mesh) n.castShadow = false;
      });
    }

    // 3. Batched 3D Grass Tufts & Meadow Wildflowers (single draw call)
    const groundCoverGeo = this.track(buildGroundCoverGeometry(arena));
    const groundCoverMat = this.track(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: 0.88,
      })
    );
    const groundCover = new THREE.Mesh(groundCoverGeo, groundCoverMat);
    groundCover.receiveShadow = true;
    this.root.add(groundCover);

    // 4. North House Architecture + Modular Picket Fences + Lush Exterior Garden Framing
    this.buildNorthHouseFacade(w);
    this.buildSidePicketFences(w, h);
    this.buildExteriorGardenWings(w, h);

    // 5. All Sculpted Blender Backyard Props matching exact arena obstacle footprints & surfaceHeights
    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      switch (obs.prop) {
        case 'yard-tree':
          this.buildYardTree(obs);
          break;
        case 'garden-cabinet':
          this.buildGardenCabinet(obs);
          break;
        case 'deck-bench':
          this.buildDeckBench(obs);
          break;
        case 'picnic-table':
          this.buildPicnicTable(obs);
          break;
        case 'tree-stump':
          this.buildTreeStump(obs);
          break;
        case 'garden-bed':
          this.buildRaisedGardenBed(obs);
          break;
        case 'garden-hedge':
          this.buildGardenHedge(obs);
          break;
        case 'shrub-pillar':
          this.buildShrubPillar(obs);
          break;
        case 'birdbath-pillar':
          this.buildBirdbathPillar(obs);
          break;
      }
    }

    const dynamicNodes: THREE.Object3D[] = [
      ...this.swayNodes.map((s) => s.obj),
      ...this.waterRipples,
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
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    _roughness = 0.72,
    radius = 0
  ): THREE.Mesh {
    const geo =
      radius > 0
        ? this.track(new RoundedBoxGeometry(w, h, d, 2, radius))
        : this.track(new THREE.BoxGeometry(w, h, d));
    return this.addMesh(parent, geo, mat, x, y, z);
  }

  private buildNorthHouseFacade(w: number): void {
    const g = new THREE.Group();
    const wallH = 158;
    const cx = w / 2;

    // Carved stone house foundation plinth
    this.addBox(g, w + 96, 17, WALL_THICKNESS + 8, this.stoneMat, cx, 8.5, WALL_THICKNESS / 2 + 2, 0.88, 2);

    // Main clapboard house wall with overlapping beveled horizontal siding courses
    this.addBox(g, w + 90, wallH - 15, WALL_THICKNESS, this.sidingMat, cx, 15 + (wallH - 15) / 2, WALL_THICKNESS / 2);
    for (let y = 23; y < wallH - 8; y += 14.5) {
      const plank = this.addBox(g, w + 86, 12.2, 3.6, this.sidingPlankMat, cx, y, WALL_THICKNESS + 1.2, 0.8);
      plank.rotation.x = 0.095;
    }

    // Corner white architectural pilasters & horizontal frieze board
    for (const ex of [-34, w + 34]) {
      this.addBox(g, 20, wallH + 2, WALL_THICKNESS + 8, this.trimMat, ex, wallH / 2, WALL_THICKNESS / 2 + 2, 0.58, 1.2);
    }
    this.addBox(g, w + 114, 11, 9, this.trimMat, cx, wallH - 3, WALL_THICKNESS + 18, 0.58, 1);

    // Pitched staggered-shingle Blender RoofSection modules + centered Craftsman PorchGable pediment
    const roofSpan = w + 136;
    const roofSegs = Math.max(6, Math.round(roofSpan / 220));
    const roofStep = roofSpan / roofSegs;
    for (let i = 0; i < roofSegs; i++) {
      const rx = -68 + (i + 0.5) * roofStep;
      this.assets.place(g, 'RoofSection', rx, wallH, WALL_THICKNESS - 18, roofStep / 240, 1, 1);
    }
    this.assets.place(g, 'PorchGable', cx, wallH + 3, WALL_THICKNESS - 6);
    // Vertical corner iron downspouts
    for (const ex of [-20, w + 20]) {
      this.addBox(g, 5.5, wallH - 8, 5.5, this.darkIronMat, ex, (wallH - 8) / 2 + 4, WALL_THICKNESS + 7, 0.42, 1);
    }

    // Center Blender French Patio Door (with recessed warm interior, pleated curtains, mullions & brass handles)
    this.assets.place(g, 'PatioDoor', cx, 0, WALL_THICKNESS + 1.5);

    // Pair of Blender Wrought-Iron Coach Lanterns flanking the patio door
    for (const side of [-1, 1]) {
      this.assets.place(g, 'CoachLantern', cx + side * 158, 98, WALL_THICKNESS + 2);
    }

    // Pair of Blender Recessed Sash Windows + Louvered Sage Shutters + Overflowing Geranium Window Boxes
    for (const wx of [cx - 332, cx + 332]) {
      if (wx < 155 || wx > w - 155) continue;
      this.assets.place(g, 'HouseWindow', wx, 88, WALL_THICKNESS + 1.5);
    }

    // Draped catenary Edison festoon string lights using Blender EdisonBulb + thin wire segments
    const cordGeo = this.track(new THREE.CylinderGeometry(1.0, 1.0, 1, 6));
    const spans = 12;
    const startX = 104;
    const endX = w - 104;
    for (let i = 0; i <= spans; i++) {
      const u = i / spans;
      const bx = startX + (endX - startX) * u;
      const sag = Math.sin(((u * 3) % 1) * Math.PI) * 16;
      const by = wallH - 16 - sag;
      const bz = WALL_THICKNESS + 25;

      this.assets.place(g, 'EdisonBulb', bx, by - 5.5, bz);

      if (i < spans) {
        const u2 = (i + 1) / spans;
        const bx2 = startX + (endX - startX) * u2;
        const sag2 = Math.sin(((u2 * 3) % 1) * Math.PI) * 16;
        const by2 = wallH - 16 - sag2;
        const seg = this.addMesh(
          g,
          cordGeo,
          this.darkIronMat,
          (bx + bx2) / 2,
          (by + by2) / 2 + 7.5,
          bz,
          false,
          false
        );
        seg.scale.set(1, Math.hypot(bx2 - bx, by2 - by), 1);
        seg.rotation.z = Math.atan2(by2 - by, bx2 - bx) - Math.PI / 2;
      }
    }

    this.root.add(g);
  }

  private buildSidePicketFences(w: number, h: number): void {
    const openY = h * (this.arena.wallFraction ?? BACKYARD_WALL_FRACTION);
    const g = new THREE.Group();
    const spanLen = openY - WALL_THICKNESS;
    const segCount = Math.max(2, Math.round(spanLen / 100));
    const segStep = spanLen / segCount;

    for (const side of [0, 1]) {
      const x = side === 0 ? WALL_THICKNESS / 2 : w - WALL_THICKNESS / 2;
      const rotY = side === 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let i = 0; i < segCount; i++) {
        const z = WALL_THICKNESS + (i + 0.5) * segStep;
        this.assets.place(g, 'FenceSection', x, 0, z, segStep / 100, 1, 1, rotY);
      }
      // Molded cedar-capped square fence posts at midpoint & open end
      this.assets.place(g, 'FencePost', x, 0, WALL_THICKNESS + spanLen * 0.5);
      this.assets.place(g, 'FencePost', x, 0, openY);
    }

    this.root.add(g);
  }

  /** Lush exterior white picket wings, blooming hydrangea planters, garden shrubs & perimeter shade trees. */
  private buildExteriorGardenWings(w: number, h: number): void {
    const g = new THREE.Group();
    const wingLen = 400;
    const segs = 4;
    const step = wingLen / segs;

    for (const side of [-1, 1]) {
      const startX = side < 0 ? -wingLen : w;
      for (let i = 0; i < segs; i++) {
        const sx = startX + (i + 0.5) * step;
        this.assets.place(g, 'FenceSection', sx, 0, WALL_THICKNESS / 2, step / 100, 1, 1, 0);
      }
      this.assets.place(g, 'FencePost', side < 0 ? -200 : w + 200, 0, WALL_THICKNESS / 2);
      this.assets.place(g, 'FencePost', side < 0 ? -396 : w + 396, 0, WALL_THICKNESS / 2);

      // Framed cedar hydrangea planter bed flanking each side
      const bedX = side < 0 ? -162 : w + 162;
      this.assets.place(g, 'ExteriorPlanter', bedX, 0, h * 0.34, 1, 1, 1, side < 0 ? 0 : Math.PI);

      // Layered flowering garden shrubs lining the outer lawn perimeter
      const shrubSpots: Array<[number, number, number, number]> = [
        [side < 0 ? -128 : w + 128, h * 0.68, 1.32, 0.4],
        [side < 0 ? -196 : w + 196, h * 0.56, 1.15, 1.8],
        [side < 0 ? -102 : w + 102, 72, 0.98, 2.5],
        [side < 0 ? -245 : w + 245, h * 0.16, 1.36, 1.1],
        [side < 0 ? -170 : w + 170, h * 0.88, 1.26, 3.2],
        [side < 0 ? -115 : w + 115, h * 0.94, 0.95, 2.1],
        [side < 0 ? -215 : w + 215, -36, 1.22, 0.9],
      ];
      for (const [bx, bz, sc, ry] of shrubSpots) {
        const bush = this.assets.place(g, 'ShrubBush', bx, 0, bz, sc, sc, sc, ry);
        this.swayNodes.push({
          obj: bush,
          baseRotX: 0,
          baseRotZ: 0,
          amp: 0.016,
          speed: 1.7,
          phase: bx * 0.012 + bz * 0.008,
        });
      }

      // Mature framing shade trees in the exterior flanks & behind the north picket fence
      for (const [tx, tz, sc] of [
        [side < 0 ? -268 : w + 268, h * 0.48, 1.18],
        [side < 0 ? -255 : w + 255, h * 0.82, 1.08],
        [side < 0 ? -285 : w + 285, -32, 1.12],
      ] as const) {
        const tg = new THREE.Group();
        tg.position.set(tx, 0, tz);
        this.assets.place(tg, 'YardTreeTrunk', 0, 0, 0, sc, sc, sc, side < 0 ? 0.8 : -0.6);
        const crown = this.assets.place(tg, 'TreeCrown', 0, 128 * sc, 0, 76 * sc, 64 * sc, 76 * sc, tx * 0.01);
        this.swayNodes.push({
          obj: crown,
          baseRotX: 0,
          baseRotZ: 0,
          amp: 0.022,
          speed: 1.3,
          phase: tx * 0.02,
        });
        g.add(tg);
      }
    }

    this.root.add(g);
  }

  private buildYardTree(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const s = obs.w / 96;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.assets.place(g, 'YardTreeTrunk', 0, 0, 0, s, s, s);
    const crown = this.assets.place(g, 'TreeCrown', 12 * s, 128 * s, 14 * s, 68 * s, 56 * s, 68 * s);
    this.swayNodes.push({ obj: crown, baseRotX: 0, baseRotZ: 0, amp: 0.024, speed: 1.4, phase: 0.2 });

    this.root.add(g);
  }

  private buildGardenCabinet(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    this.assets.place(this.root, 'GardenCabinet', cx, 0, cz, obs.w / 112, 1, obs.h / 86);
  }

  private buildDeckBench(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const topScale = (obs.surfaceHeight ?? 34) / 34;
    this.assets.place(this.root, 'DeckBench', cx, 0, cz, obs.w / 136, topScale, obs.h / 58);
  }

  private buildPicnicTable(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const topScale = (obs.surfaceHeight ?? 42) / 42;
    this.assets.place(this.root, 'PicnicTable', cx, 0, cz, obs.w / 216, topScale, obs.h / 108);
  }

  private buildTreeStump(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const topScale = (obs.surfaceHeight ?? 32) / 32;
    this.assets.place(this.root, 'TreeStump', cx, 0, cz, obs.w / 84, topScale, obs.h / 84, cx * 0.015);
  }

  private buildRaisedGardenBed(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const topScale = (obs.surfaceHeight ?? 36) / 36;
    this.assets.place(this.root, 'GardenBed', cx, 0, cz, obs.w / 78, topScale, obs.h / 146);
  }

  private buildGardenHedge(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.assets.place(g, 'GardenTrellis', 0, 0, 0, obs.w / 92, 1, obs.h / 28);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 110);
  }

  private buildShrubPillar(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    this.assets.place(g, 'TopiaryUrn', 0, 0, 0, obs.w / 60, 1, obs.h / 60, cx * 0.02);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 102);
  }

  private buildBirdbathPillar(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    this.assets.place(g, 'Birdbath', 0, 0, 0, obs.w / 68, 1, obs.h / 68);

    // Sunlit reflective turquoise basin water + gentle expanding ripple ring
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(31.5, 29, 2.0, 28)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: 0x3ebfd9,
          emissive: 0x125e7a,
          emissiveIntensity: 0.16,
          roughness: 0.08,
          metalness: 0.24,
          envMapIntensity: 1.5,
        })
      ),
      0,
      69.6,
      0,
      false,
      false
    );

    const ripple = this.addMesh(
      g,
      this.track(new THREE.RingGeometry(7, 9.0, 28).rotateX(-Math.PI / 2)),
      this.track(
        new THREE.MeshBasicMaterial({
          color: 0xeaffff,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        })
      ),
      0,
      71.0,
      0,
      false,
      false
    );
    this.waterRipples.push(ripple);

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 76);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    this.sunLight.castShadow = enabled;
    if (enabled) {
      this.sunLight.shadow.mapSize.set(mapSize, mapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public update(time: number, engine?: GameEngine): void {
    for (const s of this.swayNodes) {
      s.obj.rotation.z = s.baseRotZ + Math.sin(time * s.speed + s.phase) * s.amp;
      s.obj.rotation.x = s.baseRotX + Math.cos(time * (s.speed * 0.78) + s.phase) * s.amp * 0.6;
    }

    if (this.assets.glassGlowMat) {
      this.assets.glassGlowMat.emissiveIntensity = 1.55 + 0.18 * Math.sin(time * 2.2);
    }

    for (const r of this.waterRipples) {
      const u = (time * 0.52) % 1;
      r.scale.setScalar(0.45 + u * 2.15);
      (r.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI) * 0.58;
    }

    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.disposed = true;
    this.occlusionFader.dispose();
    this.assets.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
