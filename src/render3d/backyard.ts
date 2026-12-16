import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BACKYARD_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import { BACKYARD } from '../backyard';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';

// -----------------------------------------------------------------------------
// Procedural High-Detail PBR Textures (Wood Grain, Bark, Foliage, Soil, Fabric, Stone)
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
    // Slight per-plank tonal shift
    g.fillStyle = p % 2 === 0 ? 'rgba(255,240,210,0.06)' : 'rgba(60,30,10,0.06)';
    g.fillRect(0, py, S, plankH);

    // Fine flowing wood grain fibers
    for (let i = 0; i < 42; i++) {
      const y = py + rand() * plankH;
      g.strokeStyle = i % 3 === 0 ? lightHex : darkHex;
      g.globalAlpha = 0.08 + rand() * 0.12;
      g.lineWidth = 0.8 + rand() * 2.1;
      g.beginPath();
      g.moveTo(0, y);
      const wave = (rand() - 0.5) * 14;
      g.bezierCurveTo(S * 0.33, y + wave, S * 0.66, y - wave, S, y + (rand() - 0.5) * 6);
      g.stroke();
    }

    // Occasional organic wood knot
    if (rand() < 0.65) {
      const kx = 64 + rand() * (S - 128);
      const ky = py + plankH * (0.28 + rand() * 0.44);
      g.globalAlpha = 0.28;
      g.fillStyle = darkHex;
      g.beginPath();
      g.ellipse(kx, ky, 14 + rand() * 10, 5 + rand() * 4, (rand() - 0.5) * 0.3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = darkHex;
      g.lineWidth = 1.5;
      g.beginPath();
      g.ellipse(kx, ky, 22, 8, 0, 0, Math.PI * 2);
      g.stroke();
    }

    // Crisp plank seam groove + warm top bevel highlight
    g.globalAlpha = 0.42;
    g.fillStyle = darkHex;
    g.fillRect(0, py + plankH - 2.5, S, 2.5);
    g.globalAlpha = 0.22;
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
  const rand = mulberry32(819);

  g.fillStyle = '#5e3d28';
  g.fillRect(0, 0, S, S);

  // Deep vertical bark furrows & warm ridged plates
  for (let i = 0; i < 160; i++) {
    const x = rand() * S;
    const w = 4 + rand() * 12;
    g.fillStyle = i % 3 === 0 ? '#3c2416' : i % 3 === 1 ? '#755038' : '#4e3220';
    g.globalAlpha = 0.45 + rand() * 0.35;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + (rand() - 0.5) * 18, S * 0.33, x + (rand() - 0.5) * 18, S * 0.66, x + (rand() - 0.5) * 10, S);
    g.lineTo(x + w, S);
    g.lineTo(x + w, 0);
    g.closePath();
    g.fill();
  }

  // Subtle lichen & moss speckles near bark crevices
  for (let i = 0; i < 65; i++) {
    g.fillStyle = i % 2 === 0 ? '#668847' : '#859c62';
    g.globalAlpha = 0.22 + rand() * 0.22;
    g.beginPath();
    g.ellipse(rand() * S, rand() * S, 4 + rand() * 10, 2 + rand() * 6, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeFoliageTexture(lightHex: string, midHex: string, darkHex: string, seed: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);

  g.fillStyle = darkHex;
  g.fillRect(0, 0, S, S);

  // Hundreds of layered individual oval leaves creating authentic botanical depth
  const colors = [darkHex, midHex, midHex, lightHex];
  for (let i = 0; i < 420; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rx = 5 + rand() * 8;
    const ry = 3 + rand() * 4.5;
    const ang = rand() * Math.PI * 2;
    const col = colors[Math.floor(rand() * colors.length)];

    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.fillStyle = 'rgba(18, 42, 16, 0.28)';
    g.beginPath();
    g.ellipse(1.5, 2, rx, ry, 0, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = col;
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    g.fill();

    // Fine bright center leaf vein
    g.strokeStyle = 'rgba(235, 255, 195, 0.25)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(-rx * 0.6, 0);
    g.lineTo(rx * 0.6, 0);
    g.stroke();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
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

  g.fillStyle = '#4a3120';
  g.fillRect(0, 0, S, S);

  // Subtle tilled garden soil rows
  for (let y = 0; y < S; y += 24) {
    const grad = g.createLinearGradient(0, y, 0, y + 24);
    grad.addColorStop(0, 'rgba(30, 18, 10, 0.35)');
    grad.addColorStop(0.5, 'rgba(110, 76, 48, 0.22)');
    grad.addColorStop(1, 'rgba(30, 18, 10, 0.35)');
    g.fillStyle = grad;
    g.fillRect(0, y, S, 24);
  }

  // Organic earth crumbs, mulch chips & tiny mineral pebbles
  for (let i = 0; i < 900; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 1 + rand() * 3.2;
    g.fillStyle = i % 5 === 0 ? '#785a40' : i % 9 === 0 ? '#9c8c78' : i % 2 === 0 ? '#362215' : '#5e412c';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeGinghamTexture(baseHex: string, stripeHex: string): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = baseHex;
  g.fillRect(0, 0, S, S);
  g.fillStyle = stripeHex;
  g.globalAlpha = 0.45;
  const step = 32;
  for (let i = 0; i < S; i += step * 2) {
    g.fillRect(i, 0, step, S);
    g.fillRect(0, i, S, step);
  }
  // Fine woven linen thread texture
  g.globalAlpha = 0.08;
  g.fillStyle = '#3b2416';
  for (let i = 0; i < S; i += 4) {
    g.fillRect(i, 0, 1, S);
    g.fillRect(0, i, S, 1);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  return tex;
}

function makeStoneTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(411);
  g.fillStyle = '#d9ceb9';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = i % 3 === 0 ? '#c4b79f' : i % 3 === 1 ? '#ebe4d5' : '#afa38d';
    g.globalAlpha = 0.25 + rand() * 0.25;
    g.fillRect(rand() * S, rand() * S, 2 + rand() * 6, 2 + rand() * 5);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeStumpTopTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(552);
  const cx = S / 2;
  const cy = S / 2;

  // Rich radial heartwood -> sapwood -> thick bark rim gradient
  const grad = g.createRadialGradient(cx - 10, cy - 8, 12, cx, cy, S * 0.5);
  grad.addColorStop(0, '#c68d55');
  grad.addColorStop(0.28, '#dba770');
  grad.addColorStop(0.72, '#ecc592');
  grad.addColorStop(0.88, '#d4a36c');
  grad.addColorStop(0.93, '#633f28');
  grad.addColorStop(1, '#3f2617');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Organic wavy tree growth rings
  for (let r = 14; r < 224; r += 9 + Math.floor(rand() * 5)) {
    g.beginPath();
    const wobbleAmp = 1.5 + (r / 220) * 4.5;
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
    g.strokeStyle = r < 110 ? 'rgba(112, 66, 34, 0.36)' : 'rgba(148, 96, 52, 0.25)';
    g.lineWidth = r % 3 === 0 ? 2.8 : 1.6;
    g.stroke();
  }

  // Fine radial drying cracks from pith outward
  for (const [ang, len, lw] of [
    [0.62, 165, 3.2],
    [-1.45, 118, 2.2],
    [2.75, 92, 1.8],
  ] as const) {
    g.beginPath();
    g.moveTo(cx, cy);
    g.quadraticCurveTo(
      cx + Math.cos(ang + 0.08) * len * 0.5,
      cy + Math.sin(ang + 0.08) * len * 0.5,
      cx + Math.cos(ang) * len,
      cy + Math.sin(ang) * len
    );
    g.strokeStyle = 'rgba(78, 44, 22, 0.52)';
    g.lineWidth = lw;
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Continuous sunlit meadow grass extending well past the backyard boundary. */
function exteriorLawnMesh(w: number, h: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  const rand = mulberry32(731);

  g.fillStyle = '#5c9c44';
  g.fillRect(0, 0, 512, 512);

  // Soft natural sunlit mowing lanes
  g.fillStyle = 'rgba(128, 192, 84, 0.22)';
  for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 64, 512);

  // Dense individual grass blades & clover tufts
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    g.strokeStyle = i % 3 === 0 ? '#7fc25a' : i % 3 === 1 ? '#447a32' : '#6cb04c';
    g.globalAlpha = 0.48;
    g.lineWidth = 1.2 + rand() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 6, y - 3 - rand() * 6);
    g.stroke();
  }
  g.globalAlpha = 1;

  // Delicate tiny daisies
  for (let i = 0; i < 24; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    g.fillStyle = i % 3 === 0 ? '#fff6a6' : '#fffef8';
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(x + Math.cos(a) * 2.1, y + Math.sin(a) * 2.1, 1.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#e8a82e';
    g.beginPath();
    g.arc(x, y, 1.2, 0, Math.PI * 2);
    g.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((w + 3400) / 340, (h * 2 + 1200) / 340);

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3400, h * 2 + 1200),
    new THREE.MeshStandardMaterial({ map, roughness: 0.94 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.6, h * 0.85);
  mesh.receiveShadow = true;
  return mesh;
}

/** High-resolution realistic lawn + detailed timber deck + carved natural flagstones + dappled foliage shadow. */
function backyardFloorTexture(arena: ArenaMap): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round(arena.width * 1.6);
  c.height = Math.round(arena.height * 1.6);
  const g = c.getContext('2d')!;
  g.scale(c.width / arena.width, c.height / arena.height);

  const { width: w, height: h } = arena;
  const side = WALL_THICKNESS;
  const openY = h * (arena.wallFraction ?? BACKYARD_WALL_FRACTION);
  const deckY = arena.backyard?.deckDepth ?? 196;
  const rand = mulberry32(2026);
  const cx = w / 2;

  // 1. Natural sunlit summer turf base
  g.fillStyle = '#62a447';
  g.fillRect(0, 0, w, h);

  // Subtle wide lawnmower bands
  const stripeW = 92;
  for (let x = 0; x < w; x += stripeW * 2) {
    g.fillStyle = 'rgba(136, 202, 88, 0.22)';
    g.fillRect(x, deckY, stripeW, h - deckY);
  }

  // Organic sun-warmed and cool-shaded meadow patches
  const sunWash = g.createRadialGradient(w * 0.56, h * 0.56, 40, w * 0.52, h * 0.54, w * 0.72);
  sunWash.addColorStop(0, 'rgba(255, 244, 168, 0.18)');
  sunWash.addColorStop(0.55, 'rgba(220, 238, 130, 0.06)');
  sunWash.addColorStop(1, 'rgba(34, 72, 28, 0.18)');
  g.fillStyle = sunWash;
  g.fillRect(0, deckY, w, h - deckY);

  // Fine dense grass blade strokes for realistic turf texture
  for (let i = 0; i < 3600; i++) {
    const gx = rand() * w;
    const gy = deckY + 4 + rand() * (h - deckY - 4);
    g.strokeStyle = i % 3 === 0 ? 'rgba(148, 212, 98, 0.45)' : i % 3 === 1 ? 'rgba(54, 102, 36, 0.34)' : 'rgba(96, 168, 66, 0.4)';
    g.lineWidth = 1.1 + rand() * 1.1;
    g.beginPath();
    g.moveTo(gx, gy);
    g.lineTo(gx + (rand() - 0.5) * 6, gy - 3 - rand() * 6);
    g.stroke();
  }

  // Delicate multi-petal lawn daisies near borders
  for (let i = 0; i < 38; i++) {
    const fx = side + 20 + rand() * (w - 2 * side - 40);
    const fy = deckY + 28 + rand() * (h - deckY - side - 36);
    if (Math.abs(fx - cx) < 210 && Math.abs(fy - h * 0.55) < 170) continue;
    g.fillStyle = i % 4 === 0 ? '#fff59d' : '#fffef8';
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(fx + Math.cos(a) * 2.4, fy + Math.sin(a) * 2.4, 1.7, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#ebaa2e';
    g.beginPath();
    g.arc(fx, fy, 1.4, 0, Math.PI * 2);
    g.fill();
  }

  // Natural hand-laid irregular bluestone & sandstone flagstones with dark mossy seams
  const stones: Array<{ x: number; y: number; rx: number; ry: number; rot: number; col: string }> = [
    { x: cx - 38, y: deckY + 44, rx: 38, ry: 22, rot: -0.14, col: '#cfc5b2' },
    { x: cx + 38, y: deckY + 54, rx: 34, ry: 21, rot: 0.16, col: '#d8ceb9' },
    { x: cx - 14, y: deckY + 96, rx: 42, ry: 24, rot: 0.08, col: '#c7beac' },
    { x: cx + 44, y: deckY + 136, rx: 34, ry: 21, rot: -0.18, col: '#d6ccb6' },
    { x: cx - 42, y: deckY + 148, rx: 36, ry: 22, rot: 0.22, col: '#d1c7b2' },
    { x: cx + 4, y: deckY + 188, rx: 38, ry: 22, rot: -0.06, col: '#cbc2af' },
  ];
  for (const st of stones) {
    g.save();
    g.translate(st.x, st.y);
    g.rotate(st.rot);
    // Natural polygonal rounded flagstone silhouette (7 irregular vertices)
    const poly = new Path2D();
    const verts = 7;
    for (let i = 0; i < verts; i++) {
      const a = (i / verts) * Math.PI * 2;
      const jitter = 0.88 + 0.2 * Math.sin(i * 2.9 + st.x * 0.1);
      const px = Math.cos(a) * st.rx * jitter;
      const py = Math.sin(a) * st.ry * jitter;
      if (i === 0) poly.moveTo(px, py);
      else poly.lineTo(px, py);
    }
    poly.closePath();

    // Earth/moss depression shadow under stone
    g.save();
    g.translate(2, 3.5);
    g.fillStyle = 'rgba(34, 60, 24, 0.42)';
    g.fill(poly);
    g.restore();

    // Stone body + subtle mineral speckles
    g.fillStyle = st.col;
    g.fill(poly);
    g.strokeStyle = 'rgba(92, 84, 68, 0.55)';
    g.lineWidth = 2;
    g.stroke(poly);

    g.save();
    g.clip(poly);
    const bevel = g.createLinearGradient(-st.rx, -st.ry, st.rx, st.ry);
    bevel.addColorStop(0, 'rgba(255, 252, 242, 0.32)');
    bevel.addColorStop(0.6, 'rgba(255, 255, 255, 0)');
    bevel.addColorStop(1, 'rgba(72, 64, 52, 0.24)');
    g.fillStyle = bevel;
    g.fillRect(-st.rx - 4, -st.ry - 4, st.rx * 2 + 8, st.ry * 2 + 8);
    g.restore();
    g.restore();
  }

  // Organic dappled tree canopy shadow cast onto the NW lawn
  g.save();
  for (const [sx, sy, sr] of [
    [118, 165, 110],
    [195, 205, 86],
    [95, 255, 78],
    [168, 272, 64],
  ] as const) {
    const sh = g.createRadialGradient(sx, sy, 10, sx, sy, sr);
    sh.addColorStop(0, 'rgba(28, 56, 24, 0.22)');
    sh.addColorStop(0.7, 'rgba(28, 56, 24, 0.08)');
    sh.addColorStop(1, 'rgba(28, 56, 24, 0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(sx, sy, sr, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // Recessed stone/mulch ring socket beneath each lawn sprinkler
  if (arena.backyard) {
    for (const sp of arena.backyard.sprinklers) {
      g.save();
      g.beginPath();
      g.arc(sp.pos.x, sp.pos.y, 26, 0, Math.PI * 2);
      g.fillStyle = 'rgba(42, 74, 30, 0.45)';
      g.fill();
      g.beginPath();
      g.arc(sp.pos.x, sp.pos.y, 20, 0, Math.PI * 2);
      g.fillStyle = '#4e7e3c';
      g.fill();
      g.strokeStyle = 'rgba(210, 232, 192, 0.35)';
      g.lineWidth = 1.6;
      g.stroke();
      g.restore();
    }
  }

  // 2. North Cedar Timber Deck (rich grained planks, joist screw pairs, wide rim board & subtle step shadow)
  g.fillStyle = 'rgba(30, 52, 20, 0.42)';
  g.fillRect(side - 6, deckY, w - 2 * side + 12, 14);

  g.save();
  g.beginPath();
  g.roundRect(side - 2, 0, w - 2 * side + 4, deckY, [0, 0, 8, 8]);
  g.clip();

  const plankH = 22;
  const plankPal = ['#c58149', '#bc7841', '#cc884f', '#b8743e', '#c7834b'];
  for (let y = 0; y < deckY - 12; y += plankH) {
    const rowIdx = Math.floor(y / plankH);
    const offset = (rowIdx % 3) * 86;
    for (let x = side - 160 + offset; x < w - side + 160; x += 260) {
      g.fillStyle = plankPal[Math.floor(rand() * plankPal.length)];
      g.fillRect(x, y, 258, plankH - 2.2);

      // Multi-stroke realistic wood grain
      for (let s = 0; s < 5; s++) {
        g.fillStyle = s % 2 === 0 ? 'rgba(255, 234, 194, 0.12)' : 'rgba(84, 44, 16, 0.14)';
        g.fillRect(x + 6 + rand() * 30, y + 3 + s * 3.4, 150 + rand() * 80, 1.3);
      }
      // Plank gap seam + bevel shadow
      g.fillStyle = 'rgba(66, 34, 12, 0.56)';
      g.fillRect(x, y + plankH - 2.2, 260, 2.2);
      g.fillRect(x + 258, y, 2, plankH);
      // Countersunk brass deck screw pairs
      g.fillStyle = 'rgba(62, 34, 16, 0.52)';
      for (const sx of [x + 8, x + 250]) {
        g.beginPath();
        g.arc(sx, y + 5.5, 1.5, 0, Math.PI * 2);
        g.arc(sx, y + plankH - 7.5, 1.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Wide bullnose cedar border fascia plank along deck front edge
  const fasciaGrad = g.createLinearGradient(0, deckY - 14, 0, deckY);
  fasciaGrad.addColorStop(0, '#d29055');
  fasciaGrad.addColorStop(0.55, '#b6733b');
  fasciaGrad.addColorStop(1, '#7e4820');
  g.fillStyle = fasciaGrad;
  g.fillRect(side - 2, deckY - 14, w - 2 * side + 4, 14);
  g.fillStyle = 'rgba(66, 34, 12, 0.5)';
  g.fillRect(side - 2, deckY - 14.5, w - 2 * side + 4, 2);

  // Subtle warm sunlight reflection spilling out of the glass patio doors onto the timber planks
  const patioGlow = g.createRadialGradient(cx, 36, 18, cx, 92, 220);
  patioGlow.addColorStop(0, 'rgba(255, 245, 206, 0.28)');
  patioGlow.addColorStop(1, 'rgba(255, 245, 206, 0)');
  g.fillStyle = patioGlow;
  g.fillRect(cx - 240, 0, 480, deckY);
  g.restore();

  // Subtle baked warm amber drying zone ring around the BBQ grill
  if (arena.backyard) {
    const gp = arena.backyard.grillDryPos;
    const dr = BACKYARD.dryRadius;
    const warmGrad = g.createRadialGradient(gp.x, gp.y, 16, gp.x, gp.y, dr);
    warmGrad.addColorStop(0, 'rgba(255, 148, 52, 0.22)');
    warmGrad.addColorStop(0.65, 'rgba(255, 178, 86, 0.08)');
    warmGrad.addColorStop(1, 'rgba(255, 178, 86, 0)');
    g.save();
    g.beginPath();
    g.arc(gp.x, gp.y, dr, 0, Math.PI * 2);
    g.fillStyle = warmGrad;
    g.fill();
    g.setLineDash([12, 10]);
    g.lineWidth = 2.6;
    g.strokeStyle = 'rgba(255, 198, 104, 0.55)';
    g.stroke();
    g.restore();
  }

  // 3. Soft realistic ambient occlusion shadows baked under each prop
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    g.save();
    g.fillStyle = 'rgba(26, 48, 20, 0.30)';
    if (obs.shape === 'ellipse') {
      g.beginPath();
      g.ellipse(obs.x + obs.w / 2 + 5, obs.y + obs.h / 2 + 7, obs.w / 2 + 7, obs.h / 2 + 7, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      g.beginPath();
      g.roundRect(obs.x - 4, obs.y - 2, obs.w + 13, obs.h + 13, 10);
      g.fill();
    }
    g.restore();
  }

  // 4. Open-south & lower-side dashed sunlit amber boundary line
  const border = new Path2D();
  border.moveTo(side, openY);
  border.lineTo(side, h - side);
  border.lineTo(w - side, h - side);
  border.lineTo(w - side, openY);

  g.save();
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(52, 82, 28, 0.58)';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(border);

  g.lineWidth = 5.5;
  g.strokeStyle = '#ffcf5c';
  g.setLineDash([22, 14]);
  g.stroke(border);
  g.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Creates a subtly sculpted organic tree-stump cylinder with gnarled vertical bark ridges and root flare. */
function makeSculptedStumpGeometry(topR: number, bottomR: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, bottomR, height, 28, 6, true);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const r = Math.hypot(x, z);
    const downFrac = 0.5 - y / height; // 0 at top, 1 at ground
    // Organic root buttress flutes toward the bottom + vertical bark crevices
    const rootFlute = Math.pow(Math.max(0, downFrac), 1.8) * (Math.sin(ang * 5 + 0.4) * 5.2 + Math.cos(ang * 3) * 3.0);
    const barkGroove = Math.sin(ang * 13) * 1.1 + Math.cos(ang * 7 + y * 0.08) * 0.8;
    const newR = r + rootFlute + barkGroove;
    const scale = r > 1e-4 ? newR / r : 1;
    pos.setX(i, x * scale);
    pos.setZ(i, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Creates a soft organic leaf-cluster geometry (perturbed icosahedron) so foliage never looks like plastic beach balls. */
function makeOrganicClusterGeometry(radius: number, detail = 1, seed = 11): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 0.24 + seed) * Math.cos(y * 0.22 + seed * 0.7) * 0.14 +
      Math.sin(z * 0.31 - seed) * 0.08;
    const s = 1 + n;
    pos.setXYZ(i, x * s, y * s * 0.92, z * s);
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

export class BackyardScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#96cf8e';
  public readonly envIntensity = 0.52;
  public readonly ambientKind = 'dust' as const;
  public readonly ambientColorHex = '#fffbe0';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private readonly bulbMats: THREE.MeshStandardMaterial[] = [];
  private readonly waterRipples: THREE.Mesh[] = [];

  // Shared high-craft PBR materials
  private readonly cedarMat: THREE.MeshStandardMaterial;
  private readonly cedarDarkMat: THREE.MeshStandardMaterial;
  private readonly teakMat: THREE.MeshStandardMaterial;
  private readonly barkMat: THREE.MeshStandardMaterial;
  private readonly soilMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly foliageBrightMat: THREE.MeshStandardMaterial;
  private readonly foliageMidMat: THREE.MeshStandardMaterial;
  private readonly foliageDeepMat: THREE.MeshStandardMaterial;
  private readonly ginghamMat: THREE.MeshStandardMaterial;
  private readonly terracottaMat: THREE.MeshStandardMaterial;
  private readonly picketMat: THREE.MeshStandardMaterial;
  private readonly darkIronMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;

    // 1. Lighting: warm late-afternoon golden sunlight + crisp sky/lawn bounce
    const hemi = new THREE.HemisphereLight(0xe5f6ff, 0x5c9640, 0.88);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1cf, 1.62);
    this.sunLight.position.set(cx + 340, 720, h * 0.4 + 280);
    this.sunLight.target.position.set(cx, 0, h * 0.5);
    const shadowHalf = Math.max(w, h) * 0.72;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.near = 140;
    this.sunLight.shadow.camera.far = 1780;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.85;
    this.root.add(this.sunLight, this.sunLight.target);

    // Subtle warm patio porch glow near the BBQ & sliding glass doors
    const deckWarm = new THREE.PointLight(0xffc574, 0.9, 440, 1.55);
    deckWarm.position.set(cx, 92, 108);
    this.root.add(deckWarm);

    // 2. Shared Procedural PBR Materials
    const cedarTex = this.track(makeWoodTexture('#c47f46', '#693918', '#f2cea0', 101, 4));
    const cedarDarkTex = this.track(makeWoodTexture('#8a5128', '#47230d', '#bd8352', 102, 4));
    const teakTex = this.track(makeWoodTexture('#d69658', '#7d4922', '#fae0b8', 103, 5));
    const barkTex = this.track(makeBarkTexture());
    const soilTex = this.track(makeSoilTexture());
    const stoneTex = this.track(makeStoneTexture());
    const folBrightTex = this.track(makeFoliageTexture('#88d15b', '#5fb045', '#3e8431', 201));
    const folMidTex = this.track(makeFoliageTexture('#71bd4b', '#4d973a', '#316e28', 202));
    const folDeepTex = this.track(makeFoliageTexture('#589e3c', '#3c7a2e', '#24521f', 203));
    const ginghamTex = this.track(makeGinghamTexture('#fff4de', '#e2745c'));
    const picketTex = this.track(makeWoodTexture('#faf5eb', '#d8cfbe', '#ffffff', 109, 2));

    this.cedarMat = this.track(new THREE.MeshStandardMaterial({ map: cedarTex, roughness: 0.68 }));
    this.cedarDarkMat = this.track(new THREE.MeshStandardMaterial({ map: cedarDarkTex, roughness: 0.74 }));
    this.teakMat = this.track(new THREE.MeshStandardMaterial({ map: teakTex, roughness: 0.62 }));
    this.barkMat = this.track(new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.92 }));
    this.soilMat = this.track(new THREE.MeshStandardMaterial({ map: soilTex, roughness: 0.96 }));
    this.stoneMat = this.track(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.84 }));
    this.foliageBrightMat = this.track(new THREE.MeshStandardMaterial({ map: folBrightTex, roughness: 0.82 }));
    this.foliageMidMat = this.track(new THREE.MeshStandardMaterial({ map: folMidTex, roughness: 0.85 }));
    this.foliageDeepMat = this.track(new THREE.MeshStandardMaterial({ map: folDeepTex, roughness: 0.88 }));
    this.ginghamMat = this.track(new THREE.MeshStandardMaterial({ map: ginghamTex, roughness: 0.86 }));
    this.terracottaMat = this.track(new THREE.MeshStandardMaterial({ color: 0xcf6544, roughness: 0.76 }));
    this.picketMat = this.track(new THREE.MeshStandardMaterial({ map: picketTex, roughness: 0.64 }));
    this.darkIronMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.42, metalness: 0.65 }));
    this.brassMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.3, metalness: 0.72 }));

    // 3. Floor & exterior sunlit lawn
    const ext = exteriorLawnMesh(w, h);
    this.trackMesh(ext);
    this.root.add(ext);

    const floorTex = this.track(backyardFloorTexture(arena));
    const floorMat = this.track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.86 }));
    const floorGeo = this.track(new THREE.PlaneGeometry(w, h));
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0, h / 2);
    floor.receiveShadow = true;
    this.root.add(floor);

    // 4. North House Architecture + Upper Side White Picket Fences + Widescreen Exterior Garden Wings
    this.buildNorthHouseFacade(w);
    this.buildSidePicketFences(w, h);
    this.buildExteriorGardenWings(w, h);

    // 5. Detailed Backyard Props & Botanical Models
    const stumpTopTex = this.track(makeStumpTopTexture());
    const stumpTopMat = this.track(new THREE.MeshStandardMaterial({ map: stumpTopTex, roughness: 0.78 }));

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
          this.buildTreeStump(obs, stumpTopMat);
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

  private trackMesh(mesh: THREE.Mesh): void {
    this.disposables.push(mesh.geometry);
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) this.disposables.push(m);
    } else {
      this.disposables.push(mesh.material);
    }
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
    roughness = 0.68,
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

  /** Builds a realistic multi-floret hydrangea blossom cluster (7 miniature petals per dome). */
  private addHydrangeaCluster(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    radius: number,
    palette: number[]
  ): void {
    const petalGeo = this.track(new THREE.SphereGeometry(radius * 0.44, 8, 6));
    const mats = palette.map((col) =>
      this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.62 }))
    );
    const offsets: [number, number, number][] = [
      [0, 0.35, 0],
      [0.65, 0.05, 0],
      [-0.65, 0.05, 0],
      [0.32, 0.12, 0.58],
      [-0.32, 0.12, 0.58],
      [0.32, 0.12, -0.58],
      [-0.32, 0.12, -0.58],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, oz] = offsets[i];
      const m = new THREE.Mesh(petalGeo, mats[i % mats.length]);
      m.position.set(x + ox * radius, y + oy * radius, z + oz * radius);
      m.castShadow = true;
      parent.add(m);
    }
  }

  private buildNorthHouseFacade(w: number): void {
    const g = new THREE.Group();
    const wallH = 156;
    const cx = w / 2;

    const sidingMat = this.track(new THREE.MeshStandardMaterial({ color: 0xfdf2de, roughness: 0.78 }));
    const trimMat = this.track(new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.58 }));
    const roofTileMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8f4e32, roughness: 0.72 }));

    // Stone house foundation plinth along bottom of wall
    this.addBox(g, w + 92, 16, WALL_THICKNESS + 6, this.stoneMat, cx, 8, WALL_THICKNESS / 2 + 2, 0.85, 2);

    // Main clapboard siding wall with realistic overlapping horizontal bevel boards
    this.addBox(g, w + 88, wallH - 14, WALL_THICKNESS, sidingMat, cx, 14 + (wallH - 14) / 2, WALL_THICKNESS / 2);
    for (let y = 22; y < wallH - 10; y += 15) {
      const plank = this.addBox(g, w + 84, 12, 3.2, 0xf6e8cf, cx, y, WALL_THICKNESS + 1.1, 0.82);
      plank.rotation.x = 0.08;
    }

    // Corner vertical white trim boards on both house ends
    for (const ex of [-34, w + 34]) {
      this.addBox(g, 18, wallH, WALL_THICKNESS + 6, trimMat, ex, wallH / 2, WALL_THICKNESS / 2 + 2, 0.58, 1);
    }

    // Pitched roof overhang fascia, cedar rafter tails & dark aluminum gutter
    this.addBox(g, w + 120, 12, 54, roofTileMat, cx, wallH + 6, 26, 0.72, 2);
    this.addBox(g, w + 114, 10, 8, trimMat, cx, wallH - 2, WALL_THICKNESS + 18, 0.58);
    // Exposed decorative cedar rafter tails beneath the eaves!
    for (let rx = 20; rx <= w - 20; rx += 64) {
      this.addBox(g, 8, 10, 32, this.cedarDarkMat, rx, wallH - 4, WALL_THICKNESS + 10, 0.72, 1);
    }
    // Rain gutter lip along front eave
    this.addBox(g, w + 118, 6, 6, this.darkIronMat, cx, wallH + 1, WALL_THICKNESS + 24, 0.45, 1);

    // Center Multi-Pane French Sliding Patio Door (dark bronze frame + sky-reflecting glass + indoor warm curtain depth!)
    const doorW = 248;
    const doorH = 118;
    this.addBox(g, doorW + 22, doorH + 14, 8, trimMat, cx, doorH / 2 + 8, WALL_THICKNESS + 1, 0.52, 2);
    // Dark bronze outer perimeter casing sitting behind the glass panes
    this.addBox(g, doorW + 10, doorH + 6, 4, this.darkIronMat, cx, doorH / 2 + 8, WALL_THICKNESS + 4, 0.4);
    // Warm sunlit indoor backdrop & drapery visible through the translucent patio glass
    this.addBox(g, doorW - 4, doorH - 4, 1.5, 0xf6dfba, cx, doorH / 2 + 8, WALL_THICKNESS + 6.4, 0.88);
    this.addBox(g, 30, doorH - 6, 1.8, 0xe4a782, cx - doorW / 2 + 19, doorH / 2 + 8, WALL_THICKNESS + 7.2, 0.88);
    this.addBox(g, 30, doorH - 6, 1.8, 0xe4a782, cx + doorW / 2 - 19, doorH / 2 + 8, WALL_THICKNESS + 7.2, 0.88);

    const glassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x7bc8e2,
        transparent: true,
        opacity: 0.56,
        roughness: 0.1,
        metalness: 0.24,
      })
    );
    const sheenMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xf6fdff, transparent: true, opacity: 0.46 })
    );
    this.addMesh(g, this.track(new THREE.BoxGeometry(doorW - 2, doorH - 2, 1.6)), glassMat, cx, doorH / 2 + 8, WALL_THICKNESS + 8.4, false, false);

    // Diagonal sky reflection streaks across both door panels
    for (const px of [cx - 60, cx + 60]) {
      const s1 = this.addMesh(g, this.track(new THREE.PlaneGeometry(16, 98)), sheenMat, px, doorH / 2 + 9, WALL_THICKNESS + 9.5, false, false);
      s1.rotation.z = -0.34;
      const s2 = this.addMesh(g, this.track(new THREE.PlaneGeometry(5, 86)), sheenMat, px + 18, doorH / 2 + 5, WALL_THICKNESS + 9.5, false, false);
      s2.rotation.z = -0.34;
    }

    // Crisp French-door grid mullions & brass vertical door pull
    this.addBox(g, 8, doorH + 2, 4, this.darkIronMat, cx, doorH / 2 + 8, WALL_THICKNESS + 10.2);
    for (const my of [44, 82]) {
      this.addBox(g, doorW, 3.2, 3.5, this.darkIronMat, cx, my, WALL_THICKNESS + 10.0);
    }
    this.addBox(g, 4.5, 28, 5, this.brassMat, cx + 11, 56, WALL_THICKNESS + 12.2, 0.3, 1);

    // Pair of classic black-iron porch wall coach lanterns flanking the patio door!
    const lanternGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff5d4,
        emissive: 0xffbe55,
        emissiveIntensity: 1.15,
        roughness: 0.2,
      })
    );
    for (const side of [-1, 1]) {
      const lx = cx + side * (doorW / 2 + 28);
      this.addBox(g, 10, 18, 4, this.darkIronMat, lx, 96, WALL_THICKNESS + 3, 0.4, 1);
      this.addBox(g, 4, 4, 12, this.darkIronMat, lx, 100, WALL_THICKNESS + 9);
      this.addMesh(g, this.track(new THREE.ConeGeometry(8.5, 7, 4)), this.darkIronMat, lx, 106, WALL_THICKNESS + 14);
      this.addBox(g, 10, 14, 10, lanternGlowMat, lx, 96, WALL_THICKNESS + 14, 0.2, 2);
      this.addBox(g, 12, 2.5, 12, this.darkIronMat, lx, 88.5, WALL_THICKNESS + 14);
    }

    // Side sunlit windows with wooden shutters, glass muntins & lush terracotta window boxes
    for (const wx of [cx - 328, cx + 328]) {
      if (wx < 155 || wx > w - 155) continue;
      // Molded white window casing & sill
      this.addBox(g, 124, 76, 10, trimMat, wx, 88, WALL_THICKNESS + 1.5, 0.55, 2);
      this.addBox(g, 134, 7, 16, trimMat, wx, 49, WALL_THICKNESS + 5, 0.55, 1.5);
      // Sage-green louvered shutters flanking each window!
      const shutterMat = this.track(new THREE.MeshStandardMaterial({ color: 0x629674, roughness: 0.68 }));
      for (const s of [-1, 1]) {
        const sx = wx + s * 76;
        this.addBox(g, 24, 74, 5, shutterMat, sx, 88, WALL_THICKNESS + 3, 0.68, 1.5);
        for (let ly = 58; ly <= 118; ly += 10) {
          this.addBox(g, 18, 3, 3, 0x4b785c, sx, ly, WALL_THICKNESS + 5.8);
        }
      }
      // Glass + reflection + white cross muntins (all cleanly forward of the window casing face at +6.5!)
      this.addBox(g, 106, 60, 1.5, 0xf2dfc0, wx, 88, WALL_THICKNESS + 6.8);
      this.addMesh(g, this.track(new THREE.BoxGeometry(106, 60, 1.6)), glassMat, wx, 88, WALL_THICKNESS + 7.8, false, false);
      const ws = this.addMesh(g, this.track(new THREE.PlaneGeometry(12, 52)), sheenMat, wx - 16, 88, WALL_THICKNESS + 8.8, false, false);
      ws.rotation.z = -0.34;
      this.addBox(g, 5, 62, 3.5, trimMat, wx, 88, WALL_THICKNESS + 9.2);
      this.addBox(g, 108, 5, 3.5, trimMat, wx, 88, WALL_THICKNESS + 9.2);

      // Cedar window planter box overflowing with trailing ivy & colorful geranium blooms
      this.addBox(g, 122, 17, 22, this.cedarMat, wx, 42, WALL_THICKNESS + 12, 0.7, 2);
      this.addBox(g, 114, 3, 16, this.soilMat, wx, 50, WALL_THICKNESS + 12);
      const clGeo = this.track(makeOrganicClusterGeometry(9.5, 1, 7));
      for (let i = -3; i <= 3; i++) {
        this.addMesh(
          g,
          clGeo,
          i % 2 === 0 ? this.foliageBrightMat : this.foliageMidMat,
          wx + i * 15,
          55 + (i % 2) * 3,
          WALL_THICKNESS + 12 + (i % 2) * 3
        );
        if (Math.abs(i) % 2 === 1) {
          this.addHydrangeaCluster(
            g,
            wx + i * 15,
            61,
            WALL_THICKNESS + 15,
            4.5,
            i < 0 ? [0xf26d6b, 0xff9a8b] : [0xffd86b, 0xfff0a6]
          );
        }
      }
    }

    // Realistic Edison Festoon String Lights with brass bulb sockets & draped catenary wire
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
          emissive: 0xffc454,
          emissiveIntensity: 0.85,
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

  private buildSidePicketFences(w: number, h: number): void {
    const openY = h * (this.arena.wallFraction ?? BACKYARD_WALL_FRACTION);
    const fenceH = 74;
    const g = new THREE.Group();

    const picketGeo = this.track(new RoundedBoxGeometry(11, fenceH, 13, 2, 1.5));
    const tipGeo = this.track(new THREE.ConeGeometry(7.2, 12, 4));

    for (const side of [0, 1]) {
      const x = side === 0 ? WALL_THICKNESS / 2 : w - WALL_THICKNESS / 2;
      // Low gravel/stone footer strip beneath fence
      this.addBox(g, 20, 5, openY - WALL_THICKNESS, this.stoneMat, x, 2.5, (openY + WALL_THICKNESS) / 2, 0.88, 1);

      // Horizontal beveled rails
      this.addBox(g, 9, 8, openY - WALL_THICKNESS, this.picketMat, x, 24, (openY + WALL_THICKNESS) / 2, 0.65, 1.5);
      this.addBox(g, 9, 8, openY - WALL_THICKNESS, this.picketMat, x, 56, (openY + WALL_THICKNESS) / 2, 0.65, 1.5);

      // Individual wood-grained pointed pickets
      for (let z = WALL_THICKNESS + 14; z < openY - 12; z += 21) {
        this.addMesh(g, picketGeo, this.picketMat, x, fenceH / 2 + 2, z);
        const cap = this.addMesh(g, tipGeo, this.picketMat, x, fenceH + 6.5, z);
        cap.rotation.y = Math.PI / 4;
      }

      // Intermediate & terminal molded cedar-capped square fence posts
      for (const pz of [openY * 0.52, openY]) {
        this.addBox(g, 22, fenceH + 16, 22, this.picketMat, x, (fenceH + 16) / 2, pz, 0.6, 2);
        this.addBox(g, 28, 6, 28, this.cedarMat, x, fenceH + 17, pz, 0.64, 2);
        const finial = this.addMesh(g, this.track(new THREE.ConeGeometry(13, 8, 4)), this.cedarDarkMat, x, fenceH + 23, pz);
        finial.rotation.y = Math.PI / 4;
      }
    }

    this.root.add(g);
  }

  /** Lush realistic exterior picket wings, multi-layered garden beds & blooming hydrangeas framing 16:9 edges. */
  private buildExteriorGardenWings(w: number, h: number): void {
    const g = new THREE.Group();
    const fenceH = 74;
    const wingLen = 360;
    const picketGeo = this.track(new RoundedBoxGeometry(13, fenceH, 11, 2, 1.5));
    const tipGeo = this.track(new THREE.ConeGeometry(7.2, 12, 4));
    const clSmall = this.track(makeOrganicClusterGeometry(16, 1, 17));
    const clMed = this.track(makeOrganicClusterGeometry(23, 1, 29));
    const clLarge = this.track(makeOrganicClusterGeometry(30, 1, 41));

    for (const side of [-1, 1]) {
      const startX = side < 0 ? -wingLen : w;
      const endX = side < 0 ? 0 : w + wingLen;
      const midX = (startX + endX) / 2;

      this.addBox(g, wingLen, 8, 9, this.picketMat, midX, 24, WALL_THICKNESS / 2, 0.65, 1.5);
      this.addBox(g, wingLen, 8, 9, this.picketMat, midX, 56, WALL_THICKNESS / 2, 0.65, 1.5);
      for (let x = startX + 14; x < endX - 6; x += 21) {
        this.addMesh(g, picketGeo, this.picketMat, x, fenceH / 2 + 2, WALL_THICKNESS / 2);
        const cap = this.addMesh(g, tipGeo, this.picketMat, x, fenceH + 6.5, WALL_THICKNESS / 2);
        cap.rotation.y = Math.PI / 4;
      }

      // Framed stacked-timber exterior garden planter with lush multi-layered shrubs & hydrangea blooms
      const bedX = side < 0 ? -158 : w + 158;
      const bedZ = h * 0.34;
      this.addBox(g, 138, 12, 176, this.cedarDarkMat, bedX, 6, bedZ, 0.74, 2.5);
      this.addBox(g, 134, 12, 172, this.cedarMat, bedX, 17, bedZ, 0.68, 2.5);
      this.addBox(g, 142, 4.5, 180, this.teakMat, bedX, 24, bedZ, 0.64, 1.5);
      this.addBox(g, 116, 4, 154, this.soilMat, bedX, 24.4, bedZ);

      // 14 overlapping textured foliage clusters + hydrangea florets (zero cartoon beach balls!)
      const spots: Array<[number, number, number, THREE.BufferGeometry, THREE.MeshStandardMaterial]> = [
        [-22, -42, 34, clMed, this.foliageDeepMat],
        [16, -30, 38, clMed, this.foliageMidMat],
        [-14, 10, 42, clLarge, this.foliageMidMat],
        [24, 24, 38, clMed, this.foliageBrightMat],
        [-24, 48, 34, clMed, this.foliageDeepMat],
        [10, 56, 32, clSmall, this.foliageBrightMat],
        [-2, -16, 48, clMed, this.foliageBrightMat],
        [28, -52, 30, clSmall, this.foliageMidMat],
        [-32, -8, 32, clSmall, this.foliageBrightMat],
      ];
      for (const [bx, bz, by, geo, mat] of spots) {
        const m = this.addMesh(g, geo, mat, bedX + bx, by, bedZ + bz);
        m.rotation.set(bx * 0.05, bz * 0.04, 0);
      }
      this.addHydrangeaCluster(g, bedX - 18, 56, bedZ - 26, 9, [0xffa8bc, 0xffcbd6, 0xff8ea6]);
      this.addHydrangeaCluster(g, bedX + 20, 54, bedZ + 18, 10, [0x92ceff, 0xbfe2ff, 0x74b8f5]);
      this.addHydrangeaCluster(g, bedX - 8, 50, bedZ + 46, 8, [0xfff2a6, 0xffe278, 0xffffff]);

      // Lower lush exterior shrub cluster
      const lowX = side < 0 ? -176 : w + 176;
      const lowZ = h * 0.78;
      for (const [bx, bz, by, geo, mat] of [
        [0, 0, 28, clLarge, this.foliageMidMat],
        [side * 34, 22, 24, clMed, this.foliageBrightMat],
        [-side * 24, -22, 24, clMed, this.foliageDeepMat],
        [side * 10, -30, 22, clSmall, this.foliageBrightMat],
        [-side * 12, 28, 22, clSmall, this.foliageMidMat],
      ] as const) {
        this.addMesh(g, geo, mat, lowX + bx, by, lowZ + bz);
      }
    }

    this.root.add(g);
  }

  /** Realistic multi-bough backyard oak/maple tree with textured gnarled bark & 24 layered foliage clusters. */
  private buildYardTree(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Gnarled fluted bark trunk (sculpted geometry + fissured bark texture)
    const trunkGeo = this.track(makeSculptedStumpGeometry(18, 30, 108));
    this.addMesh(g, trunkGeo, this.barkMat, 0, 54, 0);

    // Exposed root buttresses gripping the wooden deck / garden edge
    const rootGeo = this.track(new THREE.CylinderGeometry(5, 11, 34, 10));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.35;
      const root = this.addMesh(g, rootGeo, this.barkMat, Math.cos(a) * 24, 7, Math.sin(a) * 24);
      root.rotation.order = 'YXZ';
      root.rotation.y = -a + Math.PI / 2;
      root.rotation.x = 1.18;
    }

    // Three diverging main wooden limbs visible beneath the canopy
    const boughSpecs: [number, number, number, number, number][] = [
      [0.35, 0.52, 16, 98, 12],
      [2.45, 0.56, -14, 96, 10],
      [-1.55, 0.48, 4, 100, -14],
    ];
    const boughGeo = this.track(new THREE.CylinderGeometry(7, 13, 46, 10));
    for (const [yaw, tilt, bx, by, bz] of boughSpecs) {
      const limb = this.addMesh(g, boughGeo, this.barkMat, bx, by, bz);
      limb.rotation.order = 'YXZ';
      limb.rotation.y = yaw;
      limb.rotation.z = tilt;
    }

    // Lush organically layered swaying foliage crown (20 sculpted leaf-textured sub-clusters!)
    const crown = new THREE.Group();
    crown.position.set(10, 114, 14);
    const clLg = this.track(makeOrganicClusterGeometry(32, 2, 3));
    const clMd = this.track(makeOrganicClusterGeometry(24, 2, 9));
    const clSm = this.track(makeOrganicClusterGeometry(18, 1, 15));

    const clusters: Array<[number, number, number, THREE.BufferGeometry, THREE.MeshStandardMaterial]> = [
      [0, 18, 0, clLg, this.foliageMidMat],
      [-28, 6, -12, clMd, this.foliageDeepMat],
      [34, 10, 18, clLg, this.foliageBrightMat],
      [-12, 28, 28, clMd, this.foliageBrightMat],
      [24, 28, -20, clMd, this.foliageMidMat],
      [6, 44, 4, clMd, this.foliageBrightMat],
      [-36, 14, 16, clSm, this.foliageMidMat],
      [44, 18, -6, clSm, this.foliageBrightMat],
      [14, 6, 38, clMd, this.foliageBrightMat],
      [-18, 4, -32, clSm, this.foliageDeepMat],
      [26, 38, 16, clSm, this.foliageBrightMat],
      [-16, 38, -8, clSm, this.foliageMidMat],
      [48, 2, 24, clSm, this.foliageBrightMat],
      [-4, 14, -34, clSm, this.foliageMidMat],
      [22, 2, 28, clSm, this.foliageDeepMat],
    ];
    for (let i = 0; i < clusters.length; i++) {
      const [px, py, pz, geo, mat] = clusters[i];
      const m = this.addMesh(crown, geo, mat, px, py, pz);
      m.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    }

    // Delicate white tree blossoms tucked into the sunlit outer boughs
    for (const [bx, by, bz] of [[38, 22, 36], [14, 48, 24], [-22, 30, 32], [46, 14, 6]]) {
      this.addHydrangeaCluster(crown, bx, by, bz, 5.5, [0xfffbf0, 0xfff0cc]);
    }

    g.add(crown);
    this.swayNodes.push({ obj: crown, baseRotX: 0, baseRotZ: 0, amp: 0.024, speed: 1.4, phase: 0.2 });
    this.root.add(g);
  }

  /** Realistic slatted garden potting cabinet with slate counter, LatheGeometry pots, watering can & hose reel. */
  private buildGardenCabinet(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    const sageTex = this.track(makeWoodTexture('#6fa682', '#447255', '#9ccba9', 301, 4));
    const sageMat = this.track(new THREE.MeshStandardMaterial({ map: sageTex, roughness: 0.68 }));
    const sageDeepMat = this.track(new THREE.MeshStandardMaterial({ color: 0x457557, roughness: 0.74 }));

    // Raised cedar feet & slatted sage-green cabinet carcass
    for (const sx of [-obs.w / 2 + 10, obs.w / 2 - 10]) {
      for (const sz of [-obs.h / 2 + 10, obs.h / 2 - 10]) {
        this.addBox(g, 10, 10, 10, this.cedarDarkMat, sx, 5, sz, 0.74, 1.5);
      }
    }
    this.addBox(g, obs.w - 4, 70, obs.h - 4, sageMat, 0, 44, 0, 0.68, 3);
    // Beveled stone/slate potting worktop
    this.addBox(g, obs.w + 6, 9, obs.h + 6, this.stoneMat, 0, 82, 0, 0.78, 2.5);

    // Double louvered doors with wood trim frames, dark iron strap hinges & brass handles
    const doorW = (obs.w - 22) / 2;
    for (const side of [-1, 1]) {
      const dx = side * (doorW / 2 + 3);
      const frontZ = obs.h / 2 - 1;
      this.addBox(g, doorW, 56, 4, sageDeepMat, dx, 43, frontZ, 0.72, 1.5);
      for (let ly = 22; ly <= 64; ly += 8) {
        this.addBox(g, doorW - 10, 3.2, 3, sageMat, dx, ly, frontZ + 2);
      }
      // Brass pull knob & iron hinges
      this.addMesh(g, this.track(new THREE.SphereGeometry(3.2, 10, 8)), this.brassMat, side * 6, 46, frontZ + 4.5);
      for (const hy of [26, 60]) {
        this.addBox(g, 8, 3, 2, this.darkIronMat, dx + side * (doorW / 2 - 4), hy, frontZ + 2.6);
      }
    }

    // LatheGeometry realistic rolled-rim terracotta pot + leafy rosemary herb on top
    const potPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(9.5, 0),
      new THREE.Vector2(13.5, 16),
      new THREE.Vector2(15, 16.5),
      new THREE.Vector2(15, 20),
      new THREE.Vector2(12.2, 20),
      new THREE.Vector2(11.5, 16),
    ];
    const potGeo = this.track(new THREE.LatheGeometry(potPts, 18));
    this.addMesh(g, potGeo, this.terracottaMat, -26, 86.5, -4);
    this.addMesh(g, this.track(new THREE.CylinderGeometry(11, 11, 2, 14)), this.soilMat, -26, 103.5, -4);
    const herbGeo = this.track(makeOrganicClusterGeometry(10, 1, 5));
    this.addMesh(g, herbGeo, this.foliageBrightMat, -26, 111, -4);
    this.addMesh(g, herbGeo, this.foliageMidMat, -20, 108, 2).scale.setScalar(0.75);

    // Realistic galvanized-teal metal watering can with curved handle, angled spout & rose sprinkler head!
    const canMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4caea8, roughness: 0.32, metalness: 0.42 }));
    this.addMesh(g, this.track(new THREE.CylinderGeometry(10.5, 12.2, 20, 18)), canMat, 20, 96.5, 2);
    this.addMesh(g, this.track(new THREE.TorusGeometry(8.5, 1.5, 8, 16, Math.PI)), canMat, 30, 96.5, 2).rotation.z = -Math.PI / 2;
    const spout = this.addMesh(g, this.track(new THREE.CylinderGeometry(1.8, 3.6, 22, 10)), canMat, 6, 100, 6);
    spout.rotation.z = 0.92;
    const rose = this.addMesh(g, this.track(new THREE.CylinderGeometry(4.5, 2.0, 3.5, 12)), this.brassMat, -3, 107, 7);
    rose.rotation.z = 0.92;

    // Coiled green garden hose hung neatly on the west side of the cabinet
    const hoseMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2f8f54, roughness: 0.45 }));
    for (let i = 0; i < 3; i++) {
      const coil = this.addMesh(g, this.track(new THREE.TorusGeometry(13 + i * 2.2, 2.2, 8, 20)), hoseMat, -obs.w / 2 - 3 - i * 1.6, 46, 0);
      coil.rotation.y = Math.PI / 2;
    }

    this.root.add(g);
  }

  /** Realistic slatted teak deck bench with stitched outdoor cushion, piping & corner throw pillow. */
  private buildDeckBench(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 34;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Tapered mitered teak bench legs + lower stretcher rail
    for (const sx of [-obs.w / 2 + 12, obs.w / 2 - 12]) {
      for (const sz of [-obs.h / 2 + 9, obs.h / 2 - 9]) {
        this.addBox(g, 9, top - 10, 9, this.cedarDarkMat, sx, (top - 10) / 2, sz, 0.72, 1.5);
      }
      this.addBox(g, 7, 6, obs.h - 16, this.cedarDarkMat, sx, 10, 0, 0.72, 1);
    }
    this.addBox(g, obs.w - 22, 6, 7, this.cedarDarkMat, 0, 10, 0, 0.72, 1);

    // Slatted teak bench apron & seat frame
    this.addBox(g, obs.w, 8, obs.h, this.teakMat, 0, top - 11, 0, 0.65, 2);

    // Plush stitched outdoor canvas seat cushion (flat walkable top flush at `surfaceHeight`)
    const cushionMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe27d64, roughness: 0.85 }));
    this.addBox(g, obs.w - 8, 8.5, obs.h - 8, cushionMat, 0, top - 4.3, 0, 0.85, 3.8);
    // Crisp woven cream piping cord & button tufts
    const pipingMat = this.track(new THREE.MeshStandardMaterial({ color: 0xfff3d8, roughness: 0.82 }));
    this.addBox(g, obs.w - 7, 1.8, obs.h - 7, pipingMat, 0, top - 7.8, 0, 0.85, 0.8);
    for (const tx of [-obs.w * 0.25, 0, obs.w * 0.25]) {
      this.addMesh(g, this.track(new THREE.CylinderGeometry(2.6, 2.6, 1.4, 10)), pipingMat, tx, top - 0.3, 0, false, true);
    }

    this.root.add(g);
  }

  /** Realistic cedar picnic table with wood-grained planks, carriage bolts, diagonal braces & woven gingham runner. */
  private buildPicnicTable(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 42;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Heavy A-frame cedar legs with galvanized carriage bolts & diagonal under-table cleats
    for (const sx of [-obs.w * 0.34, obs.w * 0.34]) {
      for (const tilt of [-0.34, 0.34]) {
        const leg = this.addBox(g, 11, top + 6, 12, this.cedarDarkMat, sx, (top - 4) / 2, tilt * 44, 0.72, 2);
        leg.rotation.x = tilt;
      }
      // Crossbeam & diagonal center brace
      this.addBox(g, 10, 8, obs.h * 0.82, this.cedarDarkMat, sx, 13, 0, 0.72, 1.5);
      // Galvanized carriage bolt heads on leg joints
      for (const bz of [-18, 18]) {
        this.addMesh(g, this.track(new THREE.SphereGeometry(2.3, 8, 6)), this.darkIronMat, sx + (sx > 0 ? 5.6 : -5.6), 13, bz, false, false);
      }
    }
    // Longitudinal center beam underneath tabletop
    this.addBox(g, obs.w * 0.74, 8, 9, this.cedarDarkMat, 0, top - 14, 0, 0.74, 1.5);

    // 5 individually beveled cedar-grain tabletop planks flush at `surfaceHeight`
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

    // Woven gingham linen table runner with soft draped overhang on front & back edges!
    const runnerW = obs.w * 0.34;
    this.addBox(g, runnerW, 1.8, obs.h + 2, this.ginghamMat, 0, top - 0.1, 0, 0.88, 0.6);
    for (const side of [-1, 1]) {
      this.addBox(g, runnerW, 13, 2, this.ginghamMat, 0, top - 6.5, side * (obs.h / 2 + 1.2), 0.88, 0.6);
    }

    this.root.add(g);
  }

  /** Sculpted gnarled-bark tree stump with root buttresses, growth rings, velvet moss & shelf fungi. */
  private buildTreeStump(obs: RectObstacle, stumpTopMat: THREE.MeshStandardMaterial): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const r = obs.w * 0.47;
    const top = obs.surfaceHeight ?? 32;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Organically fluted gnarled bark trunk
    const barkGeo = this.track(makeSculptedStumpGeometry(r * 0.96, r * 1.1, top - 1));
    this.addMesh(g, barkGeo, this.barkMat, 0, (top - 1) / 2, 0);

    // Flat walkable ring-grained sawn wood cut flush at `surfaceHeight`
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

    // Realistic mossy root patch & layered shelf mushrooms clinging to bark
    const mossGeo = this.track(makeOrganicClusterGeometry(9, 1, 21));
    const moss = this.addMesh(g, mossGeo, this.foliageBrightMat, -r * 0.78, 4, r * 0.56);
    moss.scale.set(1.4, 0.45, 1.0);

    const fungiMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe6c89c, roughness: 0.72 }));
    const fungiTop = this.track(new THREE.MeshStandardMaterial({ color: 0xb8663b, roughness: 0.65 }));
    for (const [fy, fs] of [[12, 1.0], [17, 0.72]] as const) {
      const shelf = this.addMesh(g, this.track(new THREE.CylinderGeometry(7.5 * fs, 5 * fs, 2.4, 12)), fungiTop, r * 0.88, fy, r * 0.34);
      shelf.scale.set(1.2, 1, 0.8);
      this.addMesh(g, this.track(new THREE.CylinderGeometry(6.8 * fs, 4 * fs, 1.4, 12)), fungiMat, r * 0.88, fy - 1.2, r * 0.34);
    }

    this.root.add(g);
  }

  /** Stacked-timber raised vegetable garden bed with metal corner brackets, tilled soil & leafy herbs/tomatoes. */
  private buildRaisedGardenBed(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const top = obs.surfaceHeight ?? 36;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Three stacked horizontal cedar timber courses
    const tiers = 3;
    const tierH = (top - 5) / tiers;
    for (let t = 0; t < tiers; t++) {
      this.addBox(
        g,
        obs.w - (t === 1 ? 1.5 : 0),
        tierH - 0.8,
        obs.h - (t === 1 ? 1.5 : 0),
        t % 2 === 0 ? this.cedarMat : this.cedarDarkMat,
        0,
        tierH * (t + 0.5),
        0,
        0.72,
        2
      );
    }
    // Dark iron corner brackets bolted to all four corners
    for (const sx of [-obs.w / 2 + 1, obs.w / 2 - 1]) {
      for (const sz of [-obs.h / 2 + 1, obs.h / 2 - 1]) {
        this.addBox(g, 8, top - 6, 8, this.darkIronMat, sx, (top - 6) / 2, sz, 0.45, 1);
      }
    }

    // Wide beveled top ledge boards flush at `surfaceHeight`
    this.addBox(g, obs.w + 5, 5, obs.h + 5, this.teakMat, 0, top - 2.5, 0, 0.65, 1.8);
    // Rich tilled garden soil inset
    this.addBox(g, obs.w - 14, 3, obs.h - 14, this.soilMat, 0, top - 1.1, 0, 0.95, 1);

    // Multi-leaf garden herb rosettes & bright cherry tomatoes tucked cleanly near the bed edges
    const leafGeo = this.track(new THREE.SphereGeometry(5.5, 8, 6));
    const berryRed = this.track(new THREE.MeshStandardMaterial({ color: 0xe6463e, roughness: 0.32 }));
    const berryGold = this.track(new THREE.MeshStandardMaterial({ color: 0xf59f29, roughness: 0.35 }));
    const rows = Math.max(3, Math.floor(obs.h / 40));

    for (let i = 0; i < rows; i++) {
      const pz = -obs.h / 2 + 22 + (i / Math.max(1, rows - 1)) * (obs.h - 44);
      const px = i % 2 === 0 ? -obs.w * 0.24 : obs.w * 0.24;
      const plant = new THREE.Group();
      plant.position.set(px, top, pz);

      // 5 radiating flat-ish herb leaves per rosette
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + i * 0.5;
        const leaf = this.addMesh(
          plant,
          leafGeo,
          k % 2 === 0 ? this.foliageBrightMat : this.foliageMidMat,
          Math.cos(a) * 5.2,
          2.8,
          Math.sin(a) * 5.2,
          true,
          false
        );
        leaf.scale.set(1.35, 0.38, 0.72);
        leaf.rotation.y = -a;
        leaf.rotation.z = -0.25;
      }
      // Two glossy cherry tomatoes nestled in the leaves
      this.addMesh(plant, this.track(new THREE.SphereGeometry(2.8, 8, 6)), i % 2 === 0 ? berryRed : berryGold, 3.2, 4.6, 2.2);
      this.addMesh(plant, this.track(new THREE.SphereGeometry(2.3, 8, 6)), i % 2 === 0 ? berryRed : berryGold, -2.5, 4.2, 3.5);

      g.add(plant);
      this.swayNodes.push({ obj: plant, baseRotX: 0, baseRotZ: 0, amp: 0.035, speed: 2.1, phase: i * 1.3 + cx * 0.01 });
    }

    this.root.add(g);
  }

  /**
   * Slim, tall cedar garden lattice trellis with climbing ivy & blooming roses.
   * Tall vertical silhouette (~102u) with a narrow base unmistakably reads as unjumpable hard cover!
   */
  private buildGardenHedge(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const totalH = 102;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Narrow cedar planter trough at ground level
    this.addBox(g, obs.w, 18, obs.h, this.cedarMat, 0, 9, 0, 0.72, 2);
    this.addBox(g, obs.w + 3, 4, obs.h + 3, this.teakMat, 0, 19, 0, 0.65, 1.5);
    this.addBox(g, obs.w - 8, 3, obs.h - 8, this.soilMat, 0, 20, 0);

    // Tall vertical cedar side posts + peaked top pergola header beam
    for (const side of [-1, 1]) {
      this.addBox(g, 8, totalH - 8, 8, this.cedarDarkMat, side * (obs.w / 2 - 5), (totalH - 8) / 2 + 4, 0, 0.7, 1.5);
      const finial = this.addMesh(
        g,
        this.track(new THREE.ConeGeometry(5.5, 8, 4)),
        this.teakMat,
        side * (obs.w / 2 - 5),
        totalH + 2,
        0
      );
      finial.rotation.y = Math.PI / 4;
    }
    this.addBox(g, obs.w + 6, 7, 10, this.cedarDarkMat, 0, totalH - 4, 0, 0.68, 1.8);
    this.addBox(g, obs.w - 6, 4.5, 6, this.cedarMat, 0, 56, 0, 0.7);

    // Crisp diagonal wooden diamond lattice bars inside the tall trellis frame
    const latticeW = obs.w - 16;
    const slats = Math.max(4, Math.round(latticeW / 18));
    for (let i = 0; i < slats; i++) {
      const px = -latticeW / 2 + ((i + 0.5) / slats) * latticeW;
      const barA = this.addBox(g, 3.2, totalH - 26, 3.2, this.teakMat, px, 58, 0, 0.72);
      barA.rotation.z = 0.28;
      const barB = this.addBox(g, 3.2, totalH - 26, 3.2, this.teakMat, px, 58, 0, 0.72);
      barB.rotation.z = -0.28;
    }

    // Lush climbing ivy & coral/cream garden roses weaving up the tall trellis!
    const vineGroup = new THREE.Group();
    const clSm = this.track(makeOrganicClusterGeometry(10.5, 1, 37));
    const clXs = this.track(makeOrganicClusterGeometry(8.2, 1, 49));
    const spots: Array<[number, number, number, boolean]> = [
      [-obs.w * 0.34, 28, 6, true],
      [-obs.w * 0.12, 42, -5, false],
      [obs.w * 0.16, 32, 6, true],
      [obs.w * 0.34, 52, -5, false],
      [-obs.w * 0.28, 66, 5, false],
      [0, 74, 6, true],
      [obs.w * 0.26, 82, 5, true],
      [-obs.w * 0.16, 92, 4, false],
      [obs.w * 0.08, 96, -4, true],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [vx, vy, vz, useMed] = spots[i];
      const leaf = this.addMesh(
        vineGroup,
        useMed ? clSm : clXs,
        i % 3 === 0 ? this.foliageBrightMat : i % 3 === 1 ? this.foliageMidMat : this.foliageDeepMat,
        vx,
        vy,
        vz
      );
      leaf.scale.set(1.15, 0.9, 0.75);
      leaf.rotation.set(i * 0.6, i * 0.9, 0);
      if (i % 2 === 0) {
        this.addHydrangeaCluster(
          vineGroup,
          vx + (i % 4 === 0 ? 4 : -4),
          vy + 4,
          vz + (vz >= 0 ? 5 : -5),
          4.4,
          i % 4 === 0 ? [0xff8c94, 0xffb8be] : [0xfff6d6, 0xffe49c]
        );
      }
    }

    g.add(vineGroup);
    this.swayNodes.push({ obj: vineGroup, baseRotX: 0, baseRotZ: 0, amp: 0.014, speed: 1.9, phase: cx * 0.015 });
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, totalH + 6);
  }

  /** Compact tall sculpted terracotta topiary spire (height ~98u) — unmistakably a tall garden column, not a seat! */
  private buildShrubPillar(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Compact LatheGeometry Tuscan terracotta urn
    const urnPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(21, 0),
      new THREE.Vector2(23, 3.2),
      new THREE.Vector2(17, 4.5),
      new THREE.Vector2(22, 16),
      new THREE.Vector2(26, 26),
      new THREE.Vector2(29, 28),
      new THREE.Vector2(29, 32.5),
      new THREE.Vector2(25, 32.5),
      new THREE.Vector2(24, 27),
    ];
    this.addMesh(g, this.track(new THREE.LatheGeometry(urnPts, 24)), this.terracottaMat, 0, 0, 0);
    this.addMesh(g, this.track(new THREE.CylinderGeometry(23, 23, 2.5, 20)), this.soilMat, 0, 29.5, 0);

    // Tall narrow sculpted boxwood/cypress topiary spire (3 tapered tiers reaching y = 98!)
    const spire = new THREE.Group();
    spire.position.y = 31;
    // Woody central trunk stem peeking cleanly between sculpted tiers
    this.addMesh(spire, this.track(new THREE.CylinderGeometry(3.2, 4.5, 56, 10)), this.barkMat, 0, 28, 0);

    const tier1 = this.addMesh(spire, this.track(makeOrganicClusterGeometry(20, 2, 53)), this.foliageMidMat, 0, 15, 0);
    tier1.scale.set(1.0, 1.15, 1.0);
    const tier2 = this.addMesh(spire, this.track(makeOrganicClusterGeometry(15.5, 2, 61)), this.foliageBrightMat, 0, 38, 0);
    tier2.scale.set(0.95, 1.25, 0.95);
    const tier3 = this.addMesh(spire, this.track(makeOrganicClusterGeometry(10.5, 1, 67)), this.foliageBrightMat, 0, 58, 0);
    tier3.scale.set(0.85, 1.45, 0.85);

    // Delicate pastel hydrangea blooms tucked around the lower collar of the urn
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      this.addHydrangeaCluster(
        spire,
        Math.cos(a) * 16,
        7,
        Math.sin(a) * 16,
        5.8,
        i % 2 === 0 ? [0x82c6ff, 0xb8e0ff] : [0xffa8bd, 0xffd2de]
      );
    }

    g.add(spire);
    this.swayNodes.push({ obj: spire, baseRotX: 0, baseRotZ: 0, amp: 0.022, speed: 2.0, phase: cx * 0.02 });
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 100);
  }

  /** Sculpted LatheGeometry classical stone garden birdbath with sparkling rippled basin water (Medium map). */
  private buildBirdbathPillar(obs: RectObstacle): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Classical turned-stone LatheGeometry pedestal & scalloped basin profile
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(30, 0),
      new THREE.Vector2(29, 6),
      new THREE.Vector2(23, 10),
      new THREE.Vector2(17, 16),
      new THREE.Vector2(13, 30),
      new THREE.Vector2(15, 42),
      new THREE.Vector2(11, 52),
      new THREE.Vector2(22, 58),
      new THREE.Vector2(37, 65),
      new THREE.Vector2(38, 72),
      new THREE.Vector2(34, 73),
      new THREE.Vector2(31, 66),
      new THREE.Vector2(0, 64),
    ];
    this.addMesh(g, this.track(new THREE.LatheGeometry(pts, 28)), this.stoneMat, 0, 0, 0);

    // Sparkling translucent turquoise water pool + concentric ripple ring
    const water = this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(31.5, 29, 2.2, 24)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: 0x4fd2f0,
          emissive: 0x1a7da2,
          emissiveIntensity: 0.22,
          roughness: 0.1,
          metalness: 0.2,
        })
      ),
      0,
      69.5,
      0,
      false,
      false
    );
    void water;

    const ripple = this.addMesh(
      g,
      this.track(new THREE.RingGeometry(7, 9.2, 28).rotateX(-Math.PI / 2)),
      this.track(
        new THREE.MeshBasicMaterial({
          color: 0xeaffff,
          transparent: true,
          opacity: 0.65,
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
    this.occlusionFader.addBox(g, obs, 75);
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

    for (let i = 0; i < this.bulbMats.length; i++) {
      this.bulbMats[i].emissiveIntensity = 0.76 + 0.18 * Math.sin(time * 2.4 + i * 0.7);
    }

    for (const r of this.waterRipples) {
      const u = (time * 0.55) % 1;
      r.scale.setScalar(0.45 + u * 2.2);
      (r.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI) * 0.65;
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
