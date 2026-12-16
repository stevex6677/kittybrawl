import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TREEHOUSE_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { TREEHOUSE, type VineLadderConfig } from '../treehouse';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';

// -----------------------------------------------------------------------------
// Procedural High-Craft PBR Textures for Treehouse Park
// -----------------------------------------------------------------------------

function makeWoodPlankTexture(
  baseHex: string,
  darkHex: string,
  lightHex: string,
  seed: number,
  planks = 5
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
    g.fillStyle = p % 2 === 0 ? 'rgba(255,244,218,0.065)' : 'rgba(54,28,10,0.065)';
    g.fillRect(0, py, S, plankH);

    for (let i = 0; i < 40; i++) {
      const y = py + rand() * plankH;
      g.strokeStyle = i % 3 === 0 ? lightHex : darkHex;
      g.globalAlpha = 0.08 + rand() * 0.13;
      g.lineWidth = 0.8 + rand() * 2.0;
      g.beginPath();
      g.moveTo(0, y);
      const wave = (rand() - 0.5) * 14;
      g.bezierCurveTo(S * 0.33, y + wave, S * 0.66, y - wave, S, y + (rand() - 0.5) * 6);
      g.stroke();
    }

    if (rand() < 0.62) {
      const kx = 64 + rand() * (S - 128);
      const ky = py + plankH * (0.28 + rand() * 0.44);
      g.globalAlpha = 0.25;
      g.fillStyle = darkHex;
      g.beginPath();
      g.ellipse(kx, ky, 13 + rand() * 9, 4.5 + rand() * 3.5, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = darkHex;
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(kx, ky, 20, 7.5, 0, 0, Math.PI * 2);
      g.stroke();
    }

    // Plank seam + warm upper highlight + tiny wood-peg nailheads
    g.globalAlpha = 0.44;
    g.fillStyle = darkHex;
    g.fillRect(0, py + plankH - 2.6, S, 2.6);
    g.globalAlpha = 0.24;
    g.fillStyle = lightHex;
    g.fillRect(0, py, S, 1.5);
    g.globalAlpha = 0.35;
    g.fillStyle = darkHex;
    for (const nx of [26, S - 26]) {
      g.beginPath();
      g.arc(nx, py + plankH * 0.3, 2.6, 0, Math.PI * 2);
      g.arc(nx, py + plankH * 0.72, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeShingleRoofTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(4321);

  g.fillStyle = '#8b4d2b';
  g.fillRect(0, 0, S, S);

  const rows = 8;
  const cols = 8;
  const rh = S / rows;
  const cw = S / cols;
  const palette = ['#9b5732', '#874827', '#a66039', '#7b4122', '#95532f'];

  for (let r = 0; r < rows; r++) {
    const shift = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + shift;
      const y = r * rh;
      g.fillStyle = palette[Math.floor(rand() * palette.length)];
      g.beginPath();
      g.roundRect(x + 2, y + 2, cw - 4, rh - 3, [2, 2, 10, 10]);
      g.fill();

      // Subtle sunlit highlight & moss fleck
      g.fillStyle = 'rgba(255,226,184,0.14)';
      g.fillRect(x + 4, y + 3, cw - 8, 5);
      g.strokeStyle = 'rgba(42,20,8,0.42)';
      g.lineWidth = 2;
      g.stroke();

      if (rand() < 0.18) {
        g.fillStyle = 'rgba(104,152,66,0.42)';
        g.beginPath();
        g.ellipse(x + cw * 0.5, y + rh - 8, 12 + rand() * 8, 4.5, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeOakBarkTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(9012);

  g.fillStyle = '#5c3c26';
  g.fillRect(0, 0, S, S);

  for (let i = 0; i < 175; i++) {
    const x = rand() * S;
    const w = 4 + rand() * 13;
    g.fillStyle = i % 3 === 0 ? '#3b2415' : i % 3 === 1 ? '#785237' : '#4e321e';
    g.globalAlpha = 0.44 + rand() * 0.36;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(
      x + (rand() - 0.5) * 18,
      S * 0.33,
      x + (rand() - 0.5) * 18,
      S * 0.66,
      x + (rand() - 0.5) * 10,
      S
    );
    g.lineTo(x + w, S);
    g.lineTo(x + w, 0);
    g.closePath();
    g.fill();
  }

  // Lush woodland moss & warm pale lichen accents
  for (let i = 0; i < 72; i++) {
    g.fillStyle = i % 3 === 0 ? '#659642' : i % 3 === 1 ? '#82ab55' : '#a0b572';
    g.globalAlpha = 0.24 + rand() * 0.24;
    g.beginPath();
    g.ellipse(rand() * S, rand() * S, 5 + rand() * 12, 2.5 + rand() * 6, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeStumpRingsTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(3141);
  const cx = S / 2;
  const cy = S / 2;

  const bg = g.createRadialGradient(cx, cy, 12, cx, cy, S * 0.5);
  bg.addColorStop(0, '#f3dcb0');
  bg.addColorStop(0.55, '#e2be84');
  bg.addColorStop(0.86, '#c79658');
  bg.addColorStop(0.95, '#68442a');
  bg.addColorStop(1, '#4d2f1a');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // Organic concentric growth rings
  for (let r = 14; r < S * 0.44; r += 11 + rand() * 6) {
    g.strokeStyle = rand() < 0.5 ? 'rgba(122,74,34,0.34)' : 'rgba(92,52,22,0.22)';
    g.lineWidth = 1.4 + rand() * 2.2;
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.2) {
      const wobble = Math.sin(a * 3 + r * 0.12) * 3.5 + Math.cos(a * 5 - r * 0.08) * 2.2;
      const px = cx + Math.cos(a) * (r + wobble);
      const py = cy + Math.sin(a) * (r + wobble);
      if (a === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.stroke();
  }

  // Fine radial drying checks
  g.strokeStyle = 'rgba(72,38,16,0.34)';
  g.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const len = 60 + rand() * 145;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
    g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFoliageTexture(
  lightHex: string,
  midHex: string,
  deepHex: string,
  seed: number
): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(seed);

  g.fillStyle = midHex;
  g.fillRect(0, 0, S, S);

  for (let i = 0; i < 240; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rx = 6 + rand() * 13;
    const ry = 4 + rand() * 8;
    const a = rand() * Math.PI;
    g.fillStyle = i % 3 === 0 ? lightHex : i % 3 === 1 ? deepHex : midHex;
    g.globalAlpha = 0.52 + rand() * 0.35;
    g.beginPath();
    g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeMossyStoneTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(7741);

  g.fillStyle = '#8b938d';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = i % 3 === 0 ? '#a4aba3' : i % 3 === 1 ? '#6e7570' : '#7b8a6b';
    g.globalAlpha = 0.25 + rand() * 0.3;
    g.beginPath();
    g.arc(rand() * S, rand() * S, 3 + rand() * 11, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Endless dappled forest meadow plane extending far outside the arena for widescreen framing. */
function exteriorForestMeadow(w: number, h: number): THREE.Mesh {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(6610);

  g.fillStyle = '#6da94e';
  g.fillRect(0, 0, S, S);

  // Soft sunlit meadow patches & deeper clover shadows
  for (let i = 0; i < 42; i++) {
    const px = rand() * S;
    const py = rand() * S;
    const rad = 28 + rand() * 58;
    const grad = g.createRadialGradient(px, py, 4, px, py, rad);
    grad.addColorStop(0, i % 2 === 0 ? 'rgba(168,218,96,0.22)' : 'rgba(54,96,38,0.20)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(px, py, rad, 0, Math.PI * 2);
    g.fill();
  }

  for (let i = 0; i < 900; i++) {
    const gx = rand() * S;
    const gy = rand() * S;
    g.fillStyle = i % 3 === 0 ? '#84c25e' : i % 3 === 1 ? '#58933e' : '#74b252';
    g.globalAlpha = 0.35 + rand() * 0.28;
    g.fillRect(gx, gy, 2.2, 5 + rand() * 5);
  }

  // Scattered tiny meadow daisies & buttercups
  g.globalAlpha = 0.82;
  for (let i = 0; i < 28; i++) {
    const fx = rand() * S;
    const fy = rand() * S;
    g.fillStyle = i % 3 === 0 ? '#fff9d6' : i % 3 === 1 ? '#ffe36e' : '#ffffff';
    g.beginPath();
    g.arc(fx, fy, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 12);
  tex.anisotropy = 4;

  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const geo = new THREE.PlaneGeometry(w + 3400, h + 2600);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.7, h / 2 - 80);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * High-resolution 1024px sunlit forest park floor texture:
 * - Rich woodland meadow grass with warm dappled afternoon sunbeams (dapple light)
 * - Charming timber boardwalks & river-stone footpaths curving cleanly under both Rope Bridges
 *   and connecting both Giant Seesaw plazas to the central clearing!
 * - Mossy root rings under treehouses and crisp dashed wooden-peg park boundary line
 */
function treehouseFloorTexture(arena: ArenaMap): THREE.CanvasTexture {
  const { width: w, height: h } = arena;
  const W = 1024;
  const H = Math.round((W * h) / w);
  const sx = W / w;
  const sy = H / h;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(2026);

  // 1. Lush sunlit meadow base gradient (slightly deeper cool-forest green near north trees, warmer golden-green in clearing)
  const lawnGrad = g.createLinearGradient(0, 0, 0, H);
  lawnGrad.addColorStop(0, '#5d9843');
  lawnGrad.addColorStop(0.28, '#72b150');
  lawnGrad.addColorStop(0.65, '#82be5a');
  lawnGrad.addColorStop(1, '#71af4d');
  g.fillStyle = lawnGrad;
  g.fillRect(0, 0, W, H);

  // 2. Organic forest shade & dappled golden sunbeams across the glade
  for (let i = 0; i < 64; i++) {
    const px = rand() * W;
    const py = rand() * H;
    const rad = (44 + rand() * 88) * (W / 1024);
    const warmSun = i % 3 !== 0;
    const grad = g.createRadialGradient(px, py, 6, px, py, rad);
    grad.addColorStop(
      0,
      warmSun ? 'rgba(218, 240, 128, 0.24)' : 'rgba(42, 82, 34, 0.18)'
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(px, py, rad, 0, Math.PI * 2);
    g.fill();
  }

  // Soft canopy shade tint along the very northern trunk strip (makes the sunlit clearing pop!)
  const northShade = g.createLinearGradient(0, 0, 0, 235 * sy);
  northShade.addColorStop(0, 'rgba(34, 68, 28, 0.28)');
  northShade.addColorStop(1, 'rgba(34, 68, 28, 0)');
  g.fillStyle = northShade;
  g.fillRect(0, 0, W, 235 * sy);

  // Fine painted grass blade texture
  for (let i = 0; i < 2400; i++) {
    const bx = rand() * W;
    const by = rand() * H;
    g.fillStyle = i % 3 === 0 ? '#97d16a' : i % 3 === 1 ? '#578f3c' : '#79b853';
    g.globalAlpha = 0.28 + rand() * 0.25;
    g.fillRect(bx, by, 1.8, 4.5 + rand() * 4.5);
  }
  g.globalAlpha = 1;

  // 3. Charming Meandering Woodland Dirt + Timber Boardwalk & Stepping-Stone Footpaths!
  // Curving paths visibly guide players UNDER both pass-under Rope Bridges and around both Seesaws!
  const cx = w / 2;
  const drawSoftPath = (pts: [number, number][], widthWorld: number) => {
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // Soft mossy earth verge
    g.strokeStyle = 'rgba(154, 122, 80, 0.42)';
    g.lineWidth = (widthWorld + 26) * sx;
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x * sx, y * sy) : g.lineTo(x * sx, y * sy)));
    g.stroke();

    // Warm sunlit sandy-trail core
    g.strokeStyle = '#d7ba89';
    g.lineWidth = widthWorld * sx;
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x * sx, y * sy) : g.lineTo(x * sx, y * sy)));
    g.stroke();

    // Inner bright trail highlight
    g.strokeStyle = 'rgba(244, 224, 182, 0.55)';
    g.lineWidth = widthWorld * 0.58 * sx;
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x * sx, y * sy) : g.lineTo(x * sx, y * sy)));
    g.stroke();
    g.restore();
  };

  // Central sunny clearing plaza circle
  const plazaY = h * 0.50;
  const plazaR = w * 0.16;
  const plazaGrad = g.createRadialGradient(cx * sx, plazaY * sy, 10, cx * sx, plazaY * sy, plazaR * sx);
  plazaGrad.addColorStop(0, 'rgba(226, 198, 146, 0.72)');
  plazaGrad.addColorStop(0.65, 'rgba(208, 178, 126, 0.42)');
  plazaGrad.addColorStop(1, 'rgba(208, 178, 126, 0)');
  g.fillStyle = plazaGrad;
  g.beginPath();
  g.arc(cx * sx, plazaY * sy, plazaR * sx, 0, Math.PI * 2);
  g.fill();

  const th = arena.treehouse;
  if (th) {
    // Graceful sunlit meadow cross-paths linking the central clearing to both seesaws, north glade & south pass-under!
    drawSoftPath(
      [
        [cx, h * 0.22],
        [cx, plazaY],
        [cx, h - 58],
      ],
      54
    );
    drawSoftPath(
      [
        [184, plazaY],
        [cx, plazaY],
        [w - 184, plazaY],
      ],
      50
    );

    // Subtle wooden boardwalk sleeper crossings tucked cleanly beneath each perimeter bridge midpoint!
    for (const br of th.bridges) {
      const perpX = -Math.sin(br.angle);
      const perpY = Math.cos(br.angle);
      const plankCount = 5;
      for (let i = 0; i < plankCount; i++) {
        const off = -36 + (i / (plankCount - 1)) * 72;
        const px = br.cx + perpX * off;
        const py = br.cy + perpY * off;
        g.save();
        g.translate(px * sx, py * sy);
        g.rotate(br.angle + (rand() - 0.5) * 0.05);
        g.fillStyle = i % 2 === 0 ? '#b7814c' : '#a8723e';
        g.strokeStyle = '#6f4623';
        g.lineWidth = 1.3;
        const pw = 36 * sx;
        const ph = 9.5 * sy;
        g.beginPath();
        g.roundRect(-pw / 2, -ph / 2, pw, ph, 2.5);
        g.fill();
        g.stroke();
        g.restore();
      }
    }

    // Warm compacted earth & stone rings beneath each Giant Seesaw so its base reads crisply!
    for (const ss of th.seesaws) {
      const px = ss.pivot.x * sx;
      const py = ss.pivot.y * sy;
      g.save();
      g.translate(px, py);
      g.rotate(ss.angle);
      const ovalGrad = g.createRadialGradient(0, 0, 12, 0, 0, (ss.armLength + 54) * sx);
      ovalGrad.addColorStop(0, 'rgba(202, 168, 114, 0.72)');
      ovalGrad.addColorStop(0.68, 'rgba(176, 144, 94, 0.42)');
      ovalGrad.addColorStop(1, 'rgba(176, 144, 94, 0)');
      g.fillStyle = ovalGrad;
      g.beginPath();
      g.ellipse(0, 0, (ss.armLength + 56) * sx, 68 * sy, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // Stepping stones leading from center clearing to each Tier-1 stepping stump
      const sxStep = ss.stepStumpPos.x;
      const syStep = ss.stepStumpPos.y + 46;
      for (let k = 0; k < 4; k++) {
        const u = k / 3;
        const stx = (cx * (1 - u * 0.72) + sxStep * (u * 0.72)) * sx;
        const sty = (plazaY * (1 - u) + syStep * u) * sy;
        g.fillStyle = k % 2 === 0 ? '#d8d3c3' : '#ccc6b5';
        g.strokeStyle = 'rgba(78, 86, 66, 0.42)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.ellipse(stx, sty, 13 * sx, 9.5 * sy, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
  }

  // 4. Soft dark-earth moss rings around every treehouse trunk, stump & boulder footprint
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.passUnder) continue;
    const ocx = (obs.x + obs.w * 0.5) * sx;
    const ocy = (obs.y + obs.h * 0.5) * sy;
    const rx = (obs.w * 0.58 + 14) * sx;
    const ry = (obs.h * 0.58 + 14) * sy;
    const mg = g.createRadialGradient(ocx, ocy, Math.min(rx, ry) * 0.2, ocx, ocy, Math.max(rx, ry));
    mg.addColorStop(0, 'rgba(72, 54, 34, 0.48)');
    mg.addColorStop(0.7, 'rgba(64, 92, 42, 0.25)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = mg;
    g.beginPath();
    g.ellipse(ocx, ocy, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }

  // 5. Tiny clover leaves, daisies & buttercups around the grass clearing
  for (let i = 0; i < 68; i++) {
    const fx = (46 + rand() * (w - 92)) * sx;
    const fy = (240 + rand() * (h - 290)) * sy;
    g.fillStyle = i % 3 === 0 ? '#fffbe2' : i % 3 === 1 ? '#ffe36b' : '#ffffff';
    g.globalAlpha = 0.85;
    g.beginPath();
    g.arc(fx, fy, 2.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f2b830';
    g.beginPath();
    g.arc(fx, fy, 1.0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // 6. Crisp dashed warm-timber-peg out-of-bounds park boundary along lower sides & south edge
  const edgeX = WALL_THICKNESS * sx;
  const edgeR = (w - WALL_THICKNESS) * sx;
  const edgeB = (h - WALL_THICKNESS) * sy;
  const openY = h * TREEHOUSE_WALL_FRACTION * sy;

  g.save();
  g.strokeStyle = 'rgba(62, 40, 18, 0.62)';
  g.lineWidth = 7.5;
  g.lineCap = 'round';
  g.setLineDash([20, 14]);
  g.beginPath();
  g.moveTo(edgeX, openY);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, openY);
  g.stroke();

  g.strokeStyle = '#ffd978';
  g.lineWidth = 4.2;
  g.beginPath();
  g.moveTo(edgeX, openY);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, openY);
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Organic bumpy foliage dome geometry (same lush craft as Backyard oak crowns). */
function makeOrganicCanopyGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 0.14 + seed) * Math.cos(y * 0.16 - seed * 0.6) * 0.13 +
      Math.sin(z * 0.18 + seed * 1.4) * 0.09;
    const s = 1 + n;
    pos.setXYZ(i, x * s, y * s * 0.86, z * s);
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

export class TreehouseScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#88c47e';
  public readonly envIntensity = 0.54;
  public readonly ambientKind = 'dust' as const;
  public readonly ambientColorHex = '#fff6cc';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private readonly bulbMats: THREE.MeshStandardMaterial[] = [];
  private readonly fadeGroups: Array<{ obs: RectObstacle; mats: THREE.Material[]; alpha: number }> = [];

  // Shared PBR Materials
  private readonly cedarDeckMat: THREE.MeshStandardMaterial;
  private readonly darkTimberMat: THREE.MeshStandardMaterial;
  private readonly warmCabinMat: THREE.MeshStandardMaterial;
  private readonly shingleMat: THREE.MeshStandardMaterial;
  private readonly barkMat: THREE.MeshStandardMaterial;
  private readonly stumpTopMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly mossMat: THREE.MeshStandardMaterial;
  private readonly foliageBrightMat: THREE.MeshStandardMaterial;
  private readonly foliageMidMat: THREE.MeshStandardMaterial;
  private readonly foliageDeepMat: THREE.MeshStandardMaterial;
  private readonly pineDarkMat: THREE.MeshStandardMaterial;
  private readonly windowGlowMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;

    // 1. Golden Afternoon Woodland Lighting
    const hemi = new THREE.HemisphereLight(0xdff6ff, 0x4f843a, 0.9);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffeec8, 1.66);
    this.sunLight.position.set(cx + 360, 760, h * 0.42 + 310);
    this.sunLight.target.position.set(cx, 20, h * 0.48);
    const shadowHalf = Math.max(w, h) * 0.74;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.near = 140;
    this.sunLight.shadow.camera.far = 1950;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.85;
    this.root.add(this.sunLight, this.sunLight.target);

    // Warm golden treehouse lantern pools illuminating all 4 Diamond Canopy platforms!
    for (const [lx, lz] of [
      [cx, h * 0.14],
      [cx, h * 0.84],
      [w * 0.12, h * 0.45],
      [w * 0.88, h * 0.45],
    ] as const) {
      const lamp = new THREE.PointLight(0xffc36b, 0.68, 380, 1.5);
      lamp.position.set(lx, 215, lz);
      this.root.add(lamp);
    }

    // 2. Shared Procedural PBR Materials
    const cedarTex = this.track(makeWoodPlankTexture('#cf8e52', '#74421d', '#f5d29f', 301, 5));
    const darkTimberTex = this.track(makeWoodPlankTexture('#7b4b28', '#3e200d', '#ab7548', 302, 4));
    const cabinTex = this.track(makeWoodPlankTexture('#d9a367', '#89562b', '#f8dfb4', 303, 6));
    const shingleTex = this.track(makeShingleRoofTexture());
    const barkTex = this.track(makeOakBarkTexture());
    const stumpTopTex = this.track(makeStumpRingsTexture());
    const stoneTex = this.track(makeMossyStoneTexture());
    const folBrightTex = this.track(makeFoliageTexture('#9ce062', '#6ec049', '#498e33', 401));
    const folMidTex = this.track(makeFoliageTexture('#7bc652', '#529c3a', '#357227', 402));
    const folDeepTex = this.track(makeFoliageTexture('#5ba23f', '#3c7a2d', '#24521e', 403));

    this.cedarDeckMat = this.track(new THREE.MeshStandardMaterial({ map: cedarTex, roughness: 0.68 }));
    this.darkTimberMat = this.track(new THREE.MeshStandardMaterial({ map: darkTimberTex, roughness: 0.76 }));
    this.warmCabinMat = this.track(new THREE.MeshStandardMaterial({ map: cabinTex, roughness: 0.7 }));
    this.shingleMat = this.track(new THREE.MeshStandardMaterial({ map: shingleTex, roughness: 0.78 }));
    this.barkMat = this.track(new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.92 }));
    this.stumpTopMat = this.track(new THREE.MeshStandardMaterial({ map: stumpTopTex, roughness: 0.74 }));
    this.stoneMat = this.track(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.86 }));
    this.mossMat = this.track(new THREE.MeshStandardMaterial({ color: 0x6ca844, roughness: 0.92 }));
    this.foliageBrightMat = this.track(new THREE.MeshStandardMaterial({ map: folBrightTex, roughness: 0.82 }));
    this.foliageMidMat = this.track(new THREE.MeshStandardMaterial({ map: folMidTex, roughness: 0.85 }));
    this.foliageDeepMat = this.track(new THREE.MeshStandardMaterial({ map: folDeepTex, roughness: 0.88 }));
    this.pineDarkMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2f6834, roughness: 0.88 }));
    this.windowGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffe49c,
        emissive: 0xffb84d,
        emissiveIntensity: 0.85,
        roughness: 0.3,
      })
    );
    this.ironMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x34383d, roughness: 0.45, metalness: 0.65 })
    );

    // 3. Endless Exterior Meadow & Park Ground Floor
    const ext = exteriorForestMeadow(w, h);
    this.trackMesh(ext);
    this.root.add(ext);

    const floorTex = this.track(treehouseFloorTexture(arena));
    const floorMat = this.track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.88 }));
    const floorGeo = this.track(new THREE.PlaneGeometry(w, h));
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0, h / 2);
    floor.receiveShadow = true;
    this.root.add(floor);

    // 4. Rustic Split-Rail Timber Perimeter Fence + Lush Woodland Forest Backdrop Ring
    this.buildParkFences(w, h);
    this.buildSurroundingForest(w, h);

    // 5. Build Every Gameplay Landmark & Obstacle with Rich Diorama Craft
    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      switch (obs.prop) {
        case 'treehouse-north':
          this.buildTreehouseDeck(obs, 'north');
          break;
        case 'treehouse-west':
          this.buildTreehouseDeck(obs, 'west');
          this.buildSideLookoutPavilion(obs, 'west');
          break;
        case 'treehouse-east':
          this.buildTreehouseDeck(obs, 'east');
          this.buildSideLookoutPavilion(obs, 'east');
          break;
        case 'treehouse-south':
          this.buildSouthSunlitTerrace(obs);
          break;
        case 'treehouse-corner-nw':
          this.buildCornerCanopyPerch(obs, 'nw');
          break;
        case 'treehouse-corner-ne':
          this.buildCornerCanopyPerch(obs, 'ne');
          break;
        case 'treehouse-corner-sw':
          this.buildCornerCanopyPerch(obs, 'sw');
          break;
        case 'treehouse-corner-se':
          this.buildCornerCanopyPerch(obs, 'se');
          break;
        case 'treehouse-cabin-north':
          this.buildTreehouseCabinAndCanopy(obs, 'center');
          break;
        case 'stump-tier1':
        case 'moss-stump':
          this.buildSteppingStump(obs, false);
          break;
        case 'stump-tier2':
          this.buildTier2SlamPlatform(obs, cx);
          break;
        case 'fallen-log':
          this.buildFallenCedarLog(obs);
          break;
        case 'park-boulder':
          this.buildParkBoulderLantern(obs);
          break;
        // 'rope-bridge' is dynamically built & swayed in TreehouseEffects3D!
      }
    }

    for (const ladder of arena.treehouse?.ladders ?? []) this.buildVineLadder(ladder);

    // 6. Decorative Woodland Accents (mushrooms, ferns, flowers) outside playable colliders
    this.buildParkGroundAccents(w, h);

    const dynamicNodes: THREE.Object3D[] = this.swayNodes.map((s) => s.obj);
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
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = receive;
    parent.add(m);
    return m;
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
    radius = 0
  ): THREE.Mesh {
    const geo =
      radius > 0
        ? this.track(new RoundedBoxGeometry(w, h, d, 2, radius))
        : this.track(new THREE.BoxGeometry(w, h, d));
    const mat =
      typeof matOrColor === 'number'
        ? this.track(new THREE.MeshStandardMaterial({ color: matOrColor, roughness: 0.72 }))
        : matOrColor;
    return this.addMesh(parent, geo, mat, x, y, z);
  }

  /**
   * Tier-3 Walkable Treehouse Deck (`Y = 162..166`):
   * Built cleanly OPEN on top and along the south front lip so cats & Cat Cans are 100% visible!
   * Anchored by a massive gnarled oak trunk + buttress roots + heavy diagonal timber stilts.
   */
  private buildTreehouseDeck(obs: RectObstacle, side: 'west' | 'north' | 'east'): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;
    const deckThick = 13;

    // 1. Massive central oak trunk supporting the treehouse from ground up to deck underside
    const trunkR = side === 'north' ? 46 : 38;
    const trunkShiftX = side === 'west' ? -14 : side === 'east' ? 14 : 0;
    const trunkShiftZ = side === 'north' ? -16 : 0;
    const trunkGeo = this.track(new THREE.CylinderGeometry(trunkR * 0.84, trunkR * 1.18, topY - deckThick + 6, 14));
    const trunk = this.addMesh(
      g,
      trunkGeo,
      this.barkMat,
      ox + trunkShiftX,
      (topY - deckThick) * 0.5,
      oz + trunkShiftZ
    );
    trunk.scale.set(1.06, 1, 0.96);

    // 7 sculpted flared buttress roots gripping the mossy park earth
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.35;
      const rootLen = trunkR * 0.96;
      const rootGeo = this.track(new THREE.CylinderGeometry(7.5, 14.5, rootLen * 1.18, 7));
      const root = this.addMesh(
        g,
        rootGeo,
        this.barkMat,
        ox + trunkShiftX + Math.cos(a) * trunkR * 0.92,
        15,
        oz + trunkShiftZ + Math.sin(a) * trunkR * 0.78
      );
      root.rotation.z = -Math.cos(a) * 0.62;
      root.rotation.x = Math.sin(a) * 0.55;
    }

    // 2. Sturdy timber corner stilts + diagonal knee-braces supporting the overhanging deck corners
    const stiltInsetX = obs.w * 0.5 - 15;
    const stiltInsetZ = obs.h * 0.5 - 14;
    const postGeo = this.track(new THREE.CylinderGeometry(5.6, 6.8, topY - deckThick, 9));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = ox + sx * stiltInsetX;
        const pz = oz + sz * stiltInsetZ;
        this.addMesh(g, postGeo, this.darkTimberMat, px, (topY - deckThick) * 0.5, pz);

        // Diagonal wooden knee brace from corner stilt inward toward the oak trunk
        const brace = this.addBox(
          g,
          7,
          56,
          7,
          this.darkTimberMat,
          px - sx * 22,
          topY - deckThick - 22,
          pz - sz * 12,
          1
        );
        brace.rotation.z = sx * 0.62;
      }
    }

    // Horizontal cross-joists under the deck planks
    this.addBox(g, obs.w - 8, 9, 10, this.darkTimberMat, ox, topY - deckThick - 4, obs.y + 16, 1);
    this.addBox(g, obs.w - 8, 9, 10, this.darkTimberMat, ox, topY - deckThick - 4, obs.y + obs.h - 16, 1);
    this.addBox(g, 10, 9, obs.h - 8, this.darkTimberMat, obs.x + 16, topY - deckThick - 4, oz, 1);
    this.addBox(g, 10, 9, obs.h - 8, this.darkTimberMat, obs.x + obs.w - 16, topY - deckThick - 4, oz, 1);

    // 3. Main sunlit cedar-plank walkable deck surface (exact top at Y = topY!)
    this.addBox(
      g,
      obs.w,
      deckThick,
      obs.h,
      this.cedarDeckMat,
      ox,
      topY - deckThick * 0.5,
      oz,
      2.5
    );

    // Crisp outer dark-timber trim fascia framing the deck perimeter (flush with topY so cats stand cleanly on top!)
    const rimH = 6.5;
    this.addBox(g, obs.w + 4, rimH, 5, this.darkTimberMat, ox, topY - rimH * 0.5 + 1.2, obs.y + obs.h + 1, 1);
    this.addBox(g, obs.w + 4, rimH, 5, this.darkTimberMat, ox, topY - rimH * 0.5 + 1.2, obs.y - 1, 1);
    this.addBox(g, 5, rimH, obs.h + 4, this.darkTimberMat, obs.x - 1, topY - rimH * 0.5 + 1.2, oz, 1);
    this.addBox(g, 5, rimH, obs.h + 4, this.darkTimberMat, obs.x + obs.w + 1, topY - rimH * 0.5 + 1.2, oz, 1);

    // Painted floor medallion (golden seesaw landing-ring on West/East Lookouts, woodland sunburst on North Grand Deck!)
    if (side === 'west' || side === 'east') {
      const matRing = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffe885,
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(24, 32, 28).rotateX(-Math.PI / 2)), matRing);
      ring.position.set(ox, topY + 0.55, oz);
      g.add(ring);
      const innerRing = new THREE.Mesh(this.track(new THREE.RingGeometry(11, 15, 22).rotateX(-Math.PI / 2)), matRing);
      innerRing.position.set(ox, topY + 0.55, oz);
      g.add(innerRing);
    } else {
      const matRing = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffdf80,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(32, 39, 32).rotateX(-Math.PI / 2)), matRing);
      ring.position.set(ox, topY + 0.55, oz + 8);
      g.add(ring);
    }

    // Low rustic wooden corner posts with glowing warm brass lantern caps (keep bridge openings & front sightline wide open!)
    const railH = 22;
    const cornerPostGeo = this.track(new THREE.CylinderGeometry(4.2, 4.8, railH, 8));
    const lanternGeo = this.track(new THREE.BoxGeometry(8, 9, 8));
    const capGeo = this.track(new THREE.ConeGeometry(7.2, 5.5, 4));
    const outerCorners: [number, number][] =
      side === 'west'
        ? [
            [obs.x + 9, obs.y + 9],
            [obs.x + 9, obs.y + obs.h - 9],
          ]
        : side === 'east'
          ? [
              [obs.x + obs.w - 9, obs.y + 9],
              [obs.x + obs.w - 9, obs.y + obs.h - 9],
            ]
          : [
              [obs.x + 11, obs.y + 10],
              [obs.x + obs.w - 11, obs.y + 10],
            ];
    for (const [cxp, czp] of outerCorners) {
      this.addMesh(g, cornerPostGeo, this.darkTimberMat, cxp, topY + railH * 0.5, czp);
      this.addMesh(g, lanternGeo, this.windowGlowMat, cxp, topY + railH + 4.5, czp, false, false);
      this.addMesh(g, capGeo, this.ironMat, cxp, topY + railH + 11.5, czp, false, false);
    }
    // Outer side rail bar for West & East decks (away from the rope bridge side)
    if (side === 'west') {
      this.addBox(g, 4.5, 4.5, obs.h - 20, this.darkTimberMat, obs.x + 9, topY + railH - 4, oz, 1);
      this.addBox(g, 4, 3.5, obs.h - 20, this.darkTimberMat, obs.x + 9, topY + railH * 0.5, oz, 1);
    } else if (side === 'east') {
      this.addBox(g, 4.5, 4.5, obs.h - 20, this.darkTimberMat, obs.x + obs.w - 9, topY + railH - 4, oz, 1);
      this.addBox(g, 4, 3.5, obs.h - 20, this.darkTimberMat, obs.x + obs.w - 9, topY + railH * 0.5, oz, 1);
    }

    this.root.add(g);
    if (side === 'west' || side === 'east') {
      this.occlusionFader.addBox(g, obs, topY + railH + 14, { minAlpha: 0.34 });
    }
  }

  /**
   * Climbable vine ladder hanging off a canopy deck's front lip: two twisted vines, branch rungs,
   * leaf clusters and a soft mint ring at its foot so players spot where to press Jump.
   */
  private buildVineLadder(ladder: VineLadderConfig): void {
    const g = new THREE.Group();
    const x = ladder.hang.x;
    const z = ladder.hang.y - 6;
    const topY = ladder.topZ;
    const vineMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5f7a2e, roughness: 0.9 }));
    const rungMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 }));
    const leafMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x7cc04e, roughness: 0.8, side: THREE.DoubleSide })
    );

    // Two gently wavy vines from the deck lip down to the meadow
    const halfW = 15;
    for (const sx of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        pts.push(new THREE.Vector3(x + sx * halfW + Math.sin(t * 9 + sx) * 1.6, topY - 4 - t * (topY - 2), z + Math.cos(t * 7) * 1.2));
      }
      const geo = this.track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 2.1, 7, false));
      const vine = new THREE.Mesh(geo, vineMat);
      vine.castShadow = true;
      g.add(vine);
    }

    // Branch rungs
    const rungGeo = this.track(new THREE.CylinderGeometry(1.8, 2.1, halfW * 2 + 6, 7));
    const rungs = 9;
    for (let r = 0; r < rungs; r++) {
      const y = 14 + (r * (topY - 30)) / (rungs - 1);
      const rung = this.addMesh(g, rungGeo, rungMat, x, y, z + 0.5);
      rung.rotation.z = Math.PI / 2 + Math.sin(r * 2.3) * 0.06;
    }

    // Leaf clusters along the vines
    const leafGeo = this.track(new THREE.CircleGeometry(4.2, 6));
    for (let i = 0; i < 18; i++) {
      const sx = i % 2 === 0 ? -1 : 1;
      const leaf = this.addMesh(
        g,
        leafGeo,
        leafMat,
        x + sx * (halfW + 3 + (i % 3)),
        10 + ((i * 37) % Math.max(20, topY - 20)),
        z + 2 + (i % 4)
      );
      leaf.rotation.set(-0.4 + (i % 5) * 0.2, sx * 0.7, (i * 1.3) % Math.PI);
      leaf.scale.set(1, 1.6, 1);
    }

    // Soft mint ring at the ladder foot (where cats press Jump)
    const ringMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0x8ff5c0, transparent: true, opacity: 0.45, depthWrite: false })
    );
    const ring = new THREE.Mesh(
      this.track(new THREE.RingGeometry(TREEHOUSE.ladderReach - 14, TREEHOUSE.ladderReach - 6, 32).rotateX(-Math.PI / 2)),
      ringMat
    );
    ring.position.set(ladder.base.x, 0.6, ladder.base.y);
    g.add(ring);

    this.root.add(g);
  }

  /**
   * Charming Outer-Flank Woodland Watch-Pavilion + Shingled Awning + Hanging Lantern + Swaying Oak Plumes
   * for the West & East Canopy Lookouts (positioned STRICTLY on the outer edge so deck visibility stays 100%!).
   */
  private buildSideLookoutPavilion(obs: RectObstacle, side: 'west' | 'east'): void {
    const g = new THREE.Group();
    const isWest = side === 'west';
    const sign = isWest ? -1 : 1;
    const outerX = isWest ? obs.x + 6 : obs.x + obs.w - 6;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;

    // 1. Open Timber Watch-Arch + Slanted Cedar Shingle Canopy Awning hugging the outer edge
    const archH = 56;
    const archSpan = Math.min(obs.h * 0.56, 108);
    for (const sz of [-1, 1]) {
      this.addBox(g, 7.5, archH, 7.5, this.darkTimberMat, outerX + sign * 4, topY + archH * 0.5, oz + sz * (archSpan * 0.5), 1.5);
    }
    // Cross lintel & quaint cedar shingle lookout rooflet tilted outward
    this.addBox(g, 9, 7, archSpan + 18, this.darkTimberMat, outerX + sign * 4, topY + archH + 2, oz, 1.5);
    const awning = this.addBox(
      g,
      36,
      6.5,
      archSpan + 28,
      this.shingleMat,
      outerX + sign * 10,
      topY + archH + 10,
      oz,
      1.5
    );
    awning.rotation.z = -sign * 0.34;
    // Wooden ridge finial
    this.addBox(g, 7, 6, archSpan + 30, this.darkTimberMat, outerX - sign * 3, topY + archH + 16, oz, 1.2);

    // Decorative back wall timber slats behind the watch-arch (strictly outside playable deck!)
    this.addBox(g, 7, archH * 0.68, archSpan - 8, this.warmCabinMat, outerX + sign * 8, topY + archH * 0.34, oz, 1.5);
    // Cute round porthole glow window facing inward
    const portFrame = this.track(new THREE.TorusGeometry(11, 2.2, 8, 18).rotateY(Math.PI / 2));
    this.addMesh(g, portFrame, this.darkTimberMat, outerX + sign * 3.5, topY + 26, oz);
    const portGlass = this.track(new THREE.CylinderGeometry(10, 10, 2.5, 16).rotateZ(Math.PI / 2));
    this.addMesh(g, portGlass, this.windowGlowMat, outerX + sign * 4.2, topY + 26, oz, false, false);

    // 2. Hanging Brass Trail Lantern + Wooden Directional Bridge Signpost!
    this.addBox(g, 20, 3.8, 3.8, this.ironMat, outerX - sign * 6, topY + archH - 4, oz, 0.8);
    const bulbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff2bf,
        emissive: 0xffb84d,
        emissiveIntensity: 1.35,
        roughness: 0.2,
      })
    );
    bulbMat.userData.fadeOwned = true;
    this.bulbMats.push(bulbMat);
    this.addBox(g, 10, 12, 10, bulbMat, outerX - sign * 13, topY + archH - 13, oz, 2);
    this.addMesh(g, this.track(new THREE.ConeGeometry(8.5, 6, 4)), this.ironMat, outerX - sign * 13, topY + archH - 5.5, oz, false, false);

    // Cute colorful pennants hanging beneath the watch-arch eaves
    const flagColors = [0xf26b5b, 0xffd166, 0x67c9a8, 0xff9f5a];
    for (let i = 0; i < 4; i++) {
      const u = (i + 0.5) / 4;
      const fz = oz + (u - 0.5) * (archSpan - 12);
      const fg = this.track(new THREE.ConeGeometry(4.2, 8.5, 3));
      fg.rotateX(Math.PI);
      const fm = this.track(new THREE.MeshStandardMaterial({ color: flagColors[i % flagColors.length], roughness: 0.72 }));
      this.addMesh(g, fg, fm, outerX - sign * 2, topY + archH - 6 - Math.sin(u * Math.PI) * 4, fz, false, false);
    }

    // 3. Billowing Swaying Oak Foliage Plumes tucked strictly to the OUTER flank (x < obs.x or x > obs.x + obs.w)!
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(outerX + sign * 46, topY + 38, oz - 14);
    const seedBase = isWest ? 61 : 83;
    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    const blobs: [number, number, number, number, 0 | 1 | 2][] = [
      [0, 14, -18, 44, 0],
      [sign * 22, -4, 18, 40, 1],
      [sign * 14, -18, -42, 38, 2],
      [-sign * 6, 28, -28, 34, 0],
      [sign * 26, -24, 46, 32, 1],
    ];
    blobs.forEach(([bx, by, bz, br, mIdx], idx) => {
      const geo = this.track(makeOrganicCanopyGeometry(br, seedBase + idx * 4.3));
      this.addMesh(canopyGroup, geo, mats[mIdx], bx, by, bz, true, true);
    });
    g.add(canopyGroup);
    this.swayNodes.push({
      obj: canopyGroup,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.022,
      speed: 1.3,
      phase: seedBase * 0.4,
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, topY + archH + 18, { minAlpha: 0.34 });
  }

  /**
   * Iconic Open-Air Cantilevered South Sunlit Canopy Terrace (`passUnder: true`):
   * - Supported by twin sculpted perimeter oak trunks anchored just outside the south rim + curved timber arch ribs!
   * - ZERO roof & low outer-south balustrade so downward sightlines stay breezy and open!
   * - Uses dedicated fadeable materials (`southFadeMats`) that smoothly turn translucent whenever a ground cat
   *   walks underneath or inside its 46.5° camera occlusion shadow!
   */
  private buildSouthSunlitTerrace(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;
    const deckThick = 11;

    // 1. Twin Sculpted Perimeter Ancient Oak Trunks planted cleanly OUTSIDE the south terrace edge (zero floor obstruction!)
    const trunkZ = obs.y + obs.h + 26;
    const trunkSpread = obs.w * 0.34;
    for (const sx of [-1, 1]) {
      const tx = ox + sx * trunkSpread;
      const trunkGeo = this.track(new THREE.CylinderGeometry(18, 26, topY - 12, 12));
      this.addMesh(g, trunkGeo, this.barkMat, tx, (topY - 12) * 0.5, trunkZ);

      // Flared base roots + cute woodland mushrooms around each south perimeter trunk
      for (let r = 0; r < 4; r++) {
        const a = (r / 4) * Math.PI * 2 + 0.4;
        const root = this.addMesh(
          g,
          this.track(new THREE.CylinderGeometry(5.5, 10.5, 28, 7)),
          this.barkMat,
          tx + Math.cos(a) * 20,
          11,
          trunkZ + Math.sin(a) * 18
        );
        root.rotation.z = -Math.cos(a) * 0.55;
        root.rotation.x = Math.sin(a) * 0.55;
      }
      this.addMushroomCluster(g, tx + sx * 24, trunkZ - 10, 1.0);

      // Sweeping organic cantilever timber arch rib curving northward from perimeter trunk under the floating terrace!
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(tx, topY * 0.48, trunkZ - 6),
        new THREE.Vector3(tx - sx * 10, topY * 0.78, obs.y + obs.h - 14),
        new THREE.Vector3(tx - sx * 18, topY - deckThick - 2, obs.y + 22),
      ]);
      const ribGeo = this.track(new THREE.TubeGeometry(ribCurve, 14, 6.2, 8, false));
      this.addMesh(g, ribGeo, this.darkTimberMat, 0, 0, 0);

      // Warm hanging brass lantern tucked beneath each curved cantilever arch!
      const underLanternMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xfff2bf,
          emissive: 0xffb84d,
          emissiveIntensity: 1.3,
          roughness: 0.2,
        })
      );
      this.bulbMats.push(underLanternMat);
      this.addBox(g, 8, 10, 8, underLanternMat, tx - sx * 10, topY * 0.72 - 8, obs.y + obs.h - 14, 1.8);
      this.addMesh(g, this.track(new THREE.ConeGeometry(7, 5, 4)), this.ironMat, tx - sx * 10, topY * 0.72 - 1, obs.y + obs.h - 14, false, false);

      // Low flanking fern/foliage tufts tucked outside the south edge (strictly south of the deck!)
      const leafPlume = new THREE.Group();
      leafPlume.position.set(tx + sx * 34, topY - 28, trunkZ + 12);
      const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
      const clusters: [number, number, number, number, 0 | 1 | 2][] = [
        [0, 0, 0, 34, 1],
        [sx * 22, -10, 12, 28, 0],
        [-sx * 10, -14, 18, 26, 2],
      ];
      clusters.forEach(([cxp, cyp, czp, cr, mi], idx) => {
        this.addMesh(leafPlume, this.track(makeOrganicCanopyGeometry(cr, 120 + idx * 7 + sx * 9)), mats[mi], cxp, cyp, czp, false, true);
      });
      g.add(leafPlume);
      this.swayNodes.push({
        obj: leafPlume,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.02,
        speed: 1.4,
        phase: sx > 0 ? 1.2 : 3.4,
      });
    }

    // 2. Fadeable Open-Air Octagonal-Trimmed Sunlit Cedar Terrace Deck!
    const terraceFadeMats: THREE.Material[] = [];
    const makeFadeMat = <T extends THREE.Material>(m: T): T => {
      const cloned = m.clone();
      cloned.transparent = true;
      cloned.opacity = 1;
      this.track(cloned);
      terraceFadeMats.push(cloned);
      return cloned;
    };

    const fadeCedar = makeFadeMat(this.cedarDeckMat);
    const fadeDark = makeFadeMat(this.darkTimberMat);
    const fadeGlow = makeFadeMat(this.windowGlowMat);
    const fadeIron = makeFadeMat(this.ironMat);
    const fadeVine = makeFadeMat(
      this.track(new THREE.MeshStandardMaterial({ color: 0x5cb344, roughness: 0.78 }))
    );
    const fadeFlower = makeFadeMat(
      this.track(new THREE.MeshStandardMaterial({ color: 0xffe478, roughness: 0.5 }))
    );

    // Main sunlit terrace deck planks + subtle recessed underside joists
    this.addBox(g, obs.w, deckThick, obs.h, fadeCedar, ox, topY - deckThick * 0.5, oz, 3.0);
    this.addBox(g, obs.w - 14, 7, 8, fadeDark, ox, topY - deckThick - 3, obs.y + 18, 1);
    this.addBox(g, obs.w - 14, 7, 8, fadeDark, ox, topY - deckThick - 3, obs.y + obs.h - 18, 1);

    // Crisp beveled dark-timber trim fascia framing the terrace
    const rimH = 5.5;
    this.addBox(g, obs.w + 4, rimH, 5, fadeDark, ox, topY - rimH * 0.5 + 1.0, obs.y + obs.h + 1, 1);
    this.addBox(g, obs.w + 4, rimH, 5, fadeDark, ox, topY - rimH * 0.5 + 1.0, obs.y - 1, 1);
    this.addBox(g, 5, rimH, obs.h + 4, fadeDark, obs.x - 1, topY - rimH * 0.5 + 1.0, oz, 1);
    this.addBox(g, 5, rimH, obs.h + 4, fadeDark, obs.x + obs.w + 1, topY - rimH * 0.5 + 1.0, oz, 1);

    // Carved sunlit golden medallion ring in the center of the terrace floor
    const medMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe680,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    terraceFadeMats.push(medMat);
    const medOuter = new THREE.Mesh(this.track(new THREE.RingGeometry(28, 35, 32).rotateX(-Math.PI / 2)), medMat);
    medOuter.position.set(ox, topY + 0.55, oz);
    g.add(medOuter);
    const medInner = new THREE.Mesh(this.track(new THREE.RingGeometry(12, 16, 24).rotateX(-Math.PI / 2)), medMat);
    medInner.position.set(ox, topY + 0.55, oz);
    g.add(medInner);

    // Low sculpted open balustrade ONLY along the outer SOUTH rim (keeps bridge entries & north edge 100% open!)
    const railH = 16;
    const southZ = obs.y + obs.h - 7;
    const postGeo = this.track(new THREE.CylinderGeometry(3.5, 4.0, railH, 8));
    const lanternGeo = this.track(new THREE.BoxGeometry(7.5, 8.5, 7.5));
    const capGeo = this.track(new THREE.ConeGeometry(6.8, 5, 4));
    const railPosts = 5;
    for (let i = 0; i < railPosts; i++) {
      const u = i / (railPosts - 1);
      const px = obs.x + 12 + u * (obs.w - 24);
      this.addMesh(g, postGeo, fadeDark, px, topY + railH * 0.5, southZ);
      if (i === 0 || i === railPosts - 1) {
        this.addMesh(g, lanternGeo, fadeGlow, px, topY + railH + 4, southZ, false, false);
        this.addMesh(g, capGeo, fadeIron, px, topY + railH + 10.5, southZ, false, false);
      }
    }
    this.addBox(g, obs.w - 22, 3.8, 4.2, fadeDark, ox, topY + railH - 2, southZ, 1);
    this.addBox(g, obs.w - 22, 3.0, 3.4, fadeDark, ox, topY + railH * 0.48, southZ, 1);

    // Delicate trailing emerald ivy vines & golden woodland blossoms hanging gracefully from the south corners!
    const leafGeo = this.track(new THREE.OctahedronGeometry(3.8, 0));
    const budGeo = this.track(new THREE.SphereGeometry(2.3, 6, 5));
    for (const sx of [-1, 1]) {
      const baseVx = ox + sx * (obs.w * 0.44);
      for (let v = 0; v < 5; v++) {
        const vy = topY - 12 - v * 9.5;
        const vx = baseVx + Math.sin(v * 1.1) * 5;
        const vz = obs.y + obs.h + 2 + Math.cos(v * 0.9) * 2.5;
        const lf = this.addMesh(g, leafGeo, fadeVine, vx, vy, vz, false, false);
        lf.scale.set(1.2, 0.55, 0.9);
        lf.rotation.set(0.3, v * 0.9, 0.4);
        if (v % 2 === 1) {
          this.addMesh(g, budGeo, fadeFlower, vx + sx * 3.5, vy - 1.5, vz + 2, false, false);
        }
      }
    }

    this.fadeGroups.push({ obs, mats: terraceFadeMats, alpha: 1 });
    this.root.add(g);
  }

  /**
   * Compact Architectural Corner Canopy Tree-Perch (`nw`, `ne`, `sw`, `se`):
   * Cleanly anchors the 90-degree turn between orthogonal perimeter bridges!
   * - NW & NE sit atop gnarled corner oak trunks with outer swaying foliage tucked outside the park fence.
   * - SW & SE are cantilevered pass-under perches supported by outer-corner trunks + curved ribs,
   *   with cascading ivy & independent camera-occlusion auto-fade!
   */
  private buildCornerCanopyPerch(obs: RectObstacle, corner: 'nw' | 'ne' | 'sw' | 'se'): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 158;
    const deckThick = 11;
    const isWest = corner === 'nw' || corner === 'sw';
    const isSouth = corner === 'sw' || corner === 'se';
    const sx = isWest ? -1 : 1;
    const sz = isSouth ? 1 : -1;

    // 1. Corner Oak Trunk Support (inside outer corner for NW/NE; planted outside perimeter rim for SW/SE pass-under!)
    const trunkX = isSouth ? (isWest ? obs.x - 14 : obs.x + obs.w + 14) : ox + sx * 10;
    const trunkZ = isSouth ? obs.y + obs.h + 16 : oz + sz * 10;
    const trunkR = isSouth ? 20 : 25;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(trunkR * 0.8, trunkR * 1.15, topY - 10, 12)),
      this.barkMat,
      trunkX,
      (topY - 10) * 0.5,
      trunkZ
    );
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + 0.3;
      const root = this.addMesh(
        g,
        this.track(new THREE.CylinderGeometry(5, 9.5, 24, 7)),
        this.barkMat,
        trunkX + Math.cos(a) * trunkR * 0.9,
        10,
        trunkZ + Math.sin(a) * trunkR * 0.9
      );
      root.rotation.z = -Math.cos(a) * 0.55;
      root.rotation.x = Math.sin(a) * 0.55;
    }

    if (isSouth) {
      // Sweeping cantilevered wooden arch rib curving diagonally inward under the floating SW/SE corner deck
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(trunkX, topY * 0.46, trunkZ),
        new THREE.Vector3(ox + sx * 12, topY * 0.78, oz + 14),
        new THREE.Vector3(ox - sx * 18, topY - deckThick - 2, oz - 18),
      ]);
      this.addMesh(g, this.track(new THREE.TubeGeometry(ribCurve, 12, 5.4, 7, false)), this.darkTimberMat, 0, 0, 0);
    } else {
      // Corner stilts under NW/NE corner deck
      for (const [px, pz] of [
        [obs.x + 12, obs.y + 12],
        [obs.x + obs.w - 12, obs.y + 12],
        [obs.x + 12, obs.y + obs.h - 12],
        [obs.x + obs.w - 12, obs.y + obs.h - 12],
      ]) {
        this.addMesh(
          g,
          this.track(new THREE.CylinderGeometry(4.4, 5.4, topY - deckThick, 8)),
          this.darkTimberMat,
          px,
          (topY - deckThick) * 0.5,
          pz
        );
      }
    }

    // 2. Deck & Outer Corner Lantern (fadeable for SW & SE pass-under corners!)
    const localFadeMats: THREE.Material[] = [];
    const getMat = <T extends THREE.Material>(m: T): T => {
      if (!isSouth) return m;
      const c = m.clone();
      c.transparent = true;
      c.opacity = 1;
      this.track(c);
      localFadeMats.push(c);
      return c;
    };

    const deckMat = getMat(this.cedarDeckMat);
    const trimMat = getMat(this.darkTimberMat);
    const glowMat = getMat(this.windowGlowMat);
    const capIron = getMat(this.ironMat);

    this.addBox(g, obs.w, deckThick, obs.h, deckMat, ox, topY - deckThick * 0.5, oz, 2.5);
    const rimH = 5.5;
    this.addBox(g, obs.w + 4, rimH, 4.5, trimMat, ox, topY - rimH * 0.5 + 1, obs.y + obs.h + 0.5, 1);
    this.addBox(g, obs.w + 4, rimH, 4.5, trimMat, ox, topY - rimH * 0.5 + 1, obs.y - 0.5, 1);
    this.addBox(g, 4.5, rimH, obs.h + 4, trimMat, obs.x - 0.5, topY - rimH * 0.5 + 1, oz, 1);
    this.addBox(g, 4.5, rimH, obs.h + 4, trimMat, obs.x + obs.w + 0.5, topY - rimH * 0.5 + 1, oz, 1);

    // Outer corner lantern post + cozy outer L-railing framing the 90-degree bend!
    const outerX = isWest ? obs.x + 8 : obs.x + obs.w - 8;
    const outerZ = isSouth ? obs.y + obs.h - 8 : obs.y + 8;
    const postH = isSouth ? 16 : 24;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(3.8, 4.4, postH, 8)),
      trimMat,
      outerX,
      topY + postH * 0.5,
      outerZ
    );
    this.addMesh(g, this.track(new THREE.BoxGeometry(7.5, 8.5, 7.5)), glowMat, outerX, topY + postH + 4, outerZ, false, false);
    this.addMesh(g, this.track(new THREE.ConeGeometry(6.8, 5.2, 4)), capIron, outerX, topY + postH + 10.5, outerZ, false, false);

    // Sleek low corner rail bars hugging only the two OUTER edges of the corner perch
    this.addBox(g, obs.w - 18, 3.6, 3.8, trimMat, ox, topY + postH - 3, outerZ, 1);
    this.addBox(g, 3.8, 3.6, obs.h - 18, trimMat, outerX, topY + postH - 3, oz, 1);

    // Outer swaying foliage plume tucked strictly outside the perimeter boundary (zero arena occlusion!)
    const plume = new THREE.Group();
    plume.position.set(trunkX + sx * 24, isSouth ? topY - 24 : topY + 26, trunkZ + sz * 18);
    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    const blobs: [number, number, number, number, 0 | 1 | 2][] = [
      [0, 6, 0, isSouth ? 32 : 40, 0],
      [sx * 20, -8, -sz * 10, isSouth ? 26 : 34, 1],
      [-sx * 8, -10, sz * 18, isSouth ? 24 : 30, 2],
    ];
    blobs.forEach(([bx, by, bz, br, mi], idx) => {
      this.addMesh(plume, this.track(makeOrganicCanopyGeometry(br, (isWest ? 19 : 53) + (isSouth ? 90 : 0) + idx * 6)), mats[mi], bx, by, bz, !isSouth, true);
    });
    g.add(plume);
    this.swayNodes.push({
      obj: plume,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.02,
      speed: 1.35,
      phase: (isWest ? 0.8 : 2.6) + (isSouth ? 1.4 : 0),
    });

    if (isSouth && localFadeMats.length > 0) {
      this.fadeGroups.push({ obs, mats: localFadeMats, alpha: 1 });
    }
    this.root.add(g);
  }

  /**
   * Charming Cozy Treehouse Cabin Wall + Pitched Shingled Roof + Billowing Swaying Oak Canopy
   * positioned STRICTLY NORTH of the walkable deck (`z <= obs.y + obs.h`) so it frames every
   * treehouse heroically from our 46.5° camera with ZERO occlusion of walkable decks, bridges, or cats!
   */
  private buildTreehouseCabinAndCanopy(obs: RectObstacle, side: 'west' | 'center' | 'east'): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const backZ = obs.y + obs.h * 0.36; // firmly on the north half, behind the walkable deck
    const canopyZ = this.arena.treehouse?.canopyZ ?? 162;
    const isCenter = side === 'center';

    // Lower tree trunk base rising up behind the cabin
    const baseTrunkR = isCenter ? 38 : 30;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(baseTrunkR * 0.85, baseTrunkR * 1.12, canopyZ + 52, 12)),
      this.barkMat,
      ox,
      (canopyZ + 52) * 0.5,
      backZ - 12
    );

    // Cozy timber treehouse cabin facade sitting on the north back edge of the deck
    const cabW = isCenter ? obs.w * 0.72 : obs.w * 0.68;
    const cabH = isCenter ? 72 : 58;
    const cabD = 44;
    const cabCenterZ = obs.y + obs.h - cabD * 0.5 - 4;
    this.addBox(
      g,
      cabW,
      cabH,
      cabD,
      this.warmCabinMat,
      ox,
      canopyZ + cabH * 0.5,
      cabCenterZ,
      2
    );

    // Timber corner pilasters on the cabin front
    for (const sx of [-1, 1]) {
      this.addBox(
        g,
        8,
        cabH + 4,
        8,
        this.darkTimberMat,
        ox + sx * (cabW * 0.5 - 3),
        canopyZ + cabH * 0.5,
        cabCenterZ + cabD * 0.5 - 2,
        1
      );
    }

    // Warm glowing cottage window(s) + wooden shutters + cute arched cat-doorway on front cabin wall!
    const frontZ = cabCenterZ + cabD * 0.5 + 0.8;
    if (isCenter) {
      // Cute arched cat doorway in center + flanking warm cottage windows
      this.addBox(g, 28, 34, 4, 0x3b2314, ox, canopyZ + 17, frontZ, 2);
      const archGeo = this.track(new THREE.CylinderGeometry(14, 14, 4, 14));
      archGeo.rotateX(Math.PI / 2);
      this.addMesh(g, archGeo, this.darkTimberMat, ox, canopyZ + 34, frontZ);
      for (const wx of [-cabW * 0.3, cabW * 0.3]) {
        this.addBox(g, 26, 24, 3, this.darkTimberMat, ox + wx, canopyZ + 36, frontZ, 1);
        this.addBox(g, 20, 18, 3.6, this.windowGlowMat, ox + wx, canopyZ + 36, frontZ + 0.5);
        this.addBox(g, 22, 2.2, 4.2, this.darkTimberMat, ox + wx, canopyZ + 36, frontZ + 0.8);
        this.addBox(g, 2.2, 20, 4.2, this.darkTimberMat, ox + wx, canopyZ + 36, frontZ + 0.8);
      }
    } else {
      // Warm round/square lookout cottage window with mullions & little flower box
      this.addBox(g, 32, 26, 3.5, this.darkTimberMat, ox, canopyZ + 31, frontZ, 1);
      this.addBox(g, 26, 20, 4, this.windowGlowMat, ox, canopyZ + 31, frontZ + 0.5);
      this.addBox(g, 28, 2.2, 4.4, this.darkTimberMat, ox, canopyZ + 31, frontZ + 0.8);
      this.addBox(g, 2.2, 22, 4.4, this.darkTimberMat, ox, canopyZ + 31, frontZ + 0.8);
      this.addBox(g, 36, 7, 10, this.darkTimberMat, ox, canopyZ + 16, frontZ + 4, 1);
    }

    // Pitched shingled cedar gable roof (kept strictly over the cabin footprint, NEVER overhanging the walkable deck!)
    const roofW = cabW + 22;
    const slopeDepth = cabD * 0.66;
    const roofPeakY = canopyZ + cabH + (isCenter ? 24 : 20);
    const leftSlope = this.addBox(g, roofW, 7, slopeDepth, this.shingleMat, ox, roofPeakY - 10, cabCenterZ + cabD * 0.2, 1.5);
    leftSlope.rotation.x = 0.44;
    const backSlope = this.addBox(g, roofW, 7, slopeDepth, this.shingleMat, ox, roofPeakY - 10, cabCenterZ - cabD * 0.28, 1.5);
    backSlope.rotation.x = -0.44;
    // Ridge beam + charming miniature stone chimney + whimsical wrought-iron weathervane!
    this.addBox(g, roofW + 6, 7.5, 8.5, this.darkTimberMat, ox, roofPeakY + 1, cabCenterZ - 2, 1.5);
    if (isCenter) {
      // Cobblestone miniature chimney perched on the right roof slope
      const chimX = ox + cabW * 0.28;
      this.addBox(g, 18, 28, 18, this.stoneMat, chimX, roofPeakY + 5, cabCenterZ - 4, 2);
      this.addBox(g, 23, 5, 23, this.stoneMat, chimX, roofPeakY + 20, cabCenterZ - 4, 1.5);

      // Cute cat-ear finial weathervane at the peak center
      this.addMesh(g, this.track(new THREE.CylinderGeometry(1.4, 1.8, 22, 6)), this.ironMat, ox, roofPeakY + 13, cabCenterZ - 2);
      this.addBox(g, 24, 2.2, 2.2, this.ironMat, ox, roofPeakY + 20, cabCenterZ - 2, 0.6);
      this.addMesh(g, this.track(new THREE.SphereGeometry(4.2, 8, 6)), this.ironMat, ox, roofPeakY + 24, cabCenterZ - 2);

      // Blooming woodland flower boxes tucked beneath both glowing front cottage windows!
      const petalColors = [0xff869e, 0xffe478, 0x8cd9ff];
      for (const wx of [-cabW * 0.3, cabW * 0.3]) {
        this.addBox(g, 30, 6.5, 9, this.darkTimberMat, ox + wx, canopyZ + 20, frontZ + 4, 1);
        for (let f = -1; f <= 1; f++) {
          const fm = this.track(
            new THREE.MeshStandardMaterial({ color: petalColors[(f + 2) % petalColors.length], roughness: 0.55 })
          );
          this.addMesh(g, this.track(new THREE.SphereGeometry(3.4, 7, 6)), fm, ox + wx + f * 8, canopyZ + 24.5, frontZ + 4.5, false, false);
        }
      }
    }

    // Festive colorful bunting pennants + warm glowing amber string bulbs strung across the cabin eaves!
    const pennantColors = [0xf26b5b, 0xffd166, 0x67c9a8, 0xff9f5a, 0x8cc9f5];
    const bulbGeo = this.track(new THREE.SphereGeometry(3.2, 8, 6));
    const count = isCenter ? 7 : 5;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const px = ox + (u - 0.5) * (cabW - 14);
      const sag = Math.sin(u * Math.PI) * 8;
      const py = canopyZ + cabH - 6 - sag;
      const pz = frontZ + 5;

      // Tiny triangular cloth flag
      const flagGeo = this.track(new THREE.ConeGeometry(4.5, 9.5, 3));
      flagGeo.rotateX(Math.PI);
      const flagMat = this.track(
        new THREE.MeshStandardMaterial({ color: pennantColors[i % pennantColors.length], roughness: 0.72 })
      );
      this.addMesh(g, flagGeo, flagMat, px, py - 5, pz, false, false);

      // Warm glowing amber fairy bulb
      const bulbMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xfff2bf,
          emissive: 0xffb84d,
          emissiveIntensity: 1.3,
          roughness: 0.2,
        })
      );
      this.bulbMats.push(bulbMat);
      this.addMesh(g, bulbGeo, bulbMat, px, py, pz + 1, false, false);
    }

    // Lush Billowing Stylized Oak Foliage Canopy (placed strictly NORTH & outer sides of the cabin!)
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(ox, canopyZ + cabH + 14, backZ - 24);
    const seedBase = side === 'west' ? 11 : side === 'center' ? 27 : 43;
    const clusters: [number, number, number, number, 0 | 1 | 2][] = isCenter
      ? [
          [-96, -8, -14, 48, 2],
          [96, -8, -14, 48, 2],
          [-54, 16, -24, 52, 1],
          [54, 16, -24, 52, 1],
          [0, 30, -32, 58, 0],
          [-118, -26, 2, 36, 1],
          [118, -26, 2, 36, 1],
          [0, 12, -52, 50, 2],
        ]
      : [
          [side === 'west' ? -72 : 72, -10, -4, 46, 2],
          [side === 'west' ? -46 : 46, 14, -22, 48, 1],
          [side === 'west' ? 44 : -44, 12, -28, 42, 1],
          [0, 26, -34, 50, 0],
          [side === 'west' ? -84 : 84, -28, 14, 34, 0],
        ];

    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    clusters.forEach(([lx, ly, lz, rad, matIdx], idx) => {
      const geo = this.track(makeOrganicCanopyGeometry(rad, seedBase + idx * 3.7));
      this.addMesh(canopyGroup, geo, mats[matIdx], lx, ly, lz, true, true);
    });

    g.add(canopyGroup);
    this.swayNodes.push({
      obj: canopyGroup,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.024,
      speed: 1.35 + (isCenter ? 0.2 : 0),
      phase: seedBase * 0.5,
    });

    this.root.add(g);
  }

  /** Sculpted fluted woodland tree stump (Tier-1 step or clearing stump) with growth rings & moss. */
  private buildSteppingStump(obs: RectObstacle, elevated: boolean): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? (elevated ? 44 : 36);
    const rx = obs.w * 0.5;
    const rz = obs.h * 0.5;
    const r = (rx + rz) * 0.5;

    // Bark body slightly flared at the roots
    const bodyGeo = this.track(new THREE.CylinderGeometry(r * 0.96, r * 1.12, h - 2.5, 16));
    const body = this.addMesh(g, bodyGeo, this.barkMat, ox, (h - 2.5) * 0.5, oz);
    body.scale.set(rx / r, 1, rz / r);

    // Crisp flat concentric growth-ring top cap (exact elevation h!)
    const topGeo = this.track(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 3.2, 18));
    const top = this.addMesh(g, topGeo, this.stumpTopMat, ox, h - 1.6, oz);
    top.scale.set(rx / r, 1, rz / r);

    // 4 subtle flared root buttresses at base
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      const rootGeo = this.track(new THREE.CylinderGeometry(4.5, 9, 18, 7));
      const root = this.addMesh(
        g,
        rootGeo,
        this.barkMat,
        ox + Math.cos(a) * (rx * 0.94),
        7,
        oz + Math.sin(a) * (rz * 0.94)
      );
      root.rotation.z = -Math.cos(a) * 0.55;
      root.rotation.x = Math.sin(a) * 0.55;
    }

    // Cute miniature forest mushrooms tucked against one root
    this.addMushroomCluster(g, ox - rx * 0.85, oz + rz * 0.55, 0.95);
    this.root.add(g);
  }

  /**
   * Tier-2 Seesaw Slam Platform (`surfaceHeight = 84..86`):
   * Thick ancient hollow oak stump crowned with a sturdy plank diving platform & subtle carved
   * jump-direction chevron pointing straight toward the adjacent Giant Seesaw's Hammer End!
   */
  private buildTier2SlamPlatform(obs: RectObstacle, arenaCenterX: number): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? 84;
    const isWest = ox < arenaCenterX;
    const towardSeesaw = isWest ? -1 : 1; // West platform points West to West Seesaw; East points East!

    // Chunky sculpted oak trunk base rising up to the plank deck
    const deckThick = 11;
    const trunkR = Math.min(obs.w, obs.h) * 0.44;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(trunkR * 0.92, trunkR * 1.15, h - deckThick, 14)),
      this.barkMat,
      ox,
      (h - deckThick) * 0.5,
      oz
    );

    // Root flares around the base
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const rootGeo = this.track(new THREE.CylinderGeometry(6, 11.5, 24, 7));
      const root = this.addMesh(
        g,
        rootGeo,
        this.barkMat,
        ox + Math.cos(a) * (trunkR * 1.05),
        10,
        oz + Math.sin(a) * (trunkR * 1.05)
      );
      root.rotation.z = -Math.cos(a) * 0.58;
      root.rotation.x = Math.sin(a) * 0.58;
    }

    // Diagonal timber support struts under the plank platform corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const strut = this.addBox(
          g,
          6,
          36,
          6,
          this.darkTimberMat,
          ox + sx * (obs.w * 0.34),
          h - deckThick - 14,
          oz + sz * (obs.h * 0.34),
          1
        );
        strut.rotation.z = sx * 0.52;
      }
    }

    // Main sturdy cedar diving-board top deck (exact top at Y = h!)
    this.addBox(g, obs.w, deckThick, obs.h, this.cedarDeckMat, ox, h - deckThick * 0.5, oz, 2.5);
    // Warm timber trim rim
    this.addBox(g, obs.w + 3, 5.5, 4.5, this.darkTimberMat, ox, h - 2.2, obs.y + obs.h, 1);
    this.addBox(g, obs.w + 3, 5.5, 4.5, this.darkTimberMat, ox, h - 2.2, obs.y, 1);

    // Painted golden jump-chevron plaque pointing straight toward the Seesaw Hammer End!
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = '#fff5cc';
    ctx.fillStyle = '#ffb84d';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Two bold chevrons pointing along +X (rotated per side)
    for (const dx of [-18, 14]) {
      ctx.beginPath();
      ctx.moveTo(46 + dx, 30);
      ctx.lineTo(80 + dx, 64);
      ctx.lineTo(46 + dx, 98);
      ctx.stroke();
    }
    const arrowTex = this.track(new THREE.CanvasTexture(c));
    arrowTex.colorSpace = THREE.SRGBColorSpace;
    const arrowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: arrowTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    const arrowMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(54, 54).rotateX(-Math.PI / 2)), arrowMat);
    arrowMesh.position.set(ox + towardSeesaw * 8, h + 0.55, oz);
    arrowMesh.rotation.y = towardSeesaw < 0 ? Math.PI : 0;
    g.add(arrowMesh);

    this.addMushroomCluster(g, ox - towardSeesaw * (obs.w * 0.48), oz + obs.h * 0.36, 1.05);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, h);
  }

  /** Horizontal mossy fallen cedar log with a flat hewn walkable top deck. */
  private buildFallenCedarLog(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? 38;
    const r = Math.min(h * 0.55, obs.h * 0.5);

    // Main horizontal bark cylinder
    const logGeo = this.track(new THREE.CylinderGeometry(r, r * 1.04, obs.w - 8, 14));
    logGeo.rotateZ(Math.PI / 2);
    this.addMesh(g, logGeo, this.barkMat, ox, r * 0.92, oz);

    // End growth-ring caps
    const capGeo = this.track(new THREE.CircleGeometry(r * 0.97, 14));
    const capL = this.addMesh(g, capGeo, this.stumpTopMat, obs.x + 3.5, r * 0.92, oz, false, true);
    capL.rotation.y = -Math.PI / 2;
    const capR = this.addMesh(g, capGeo, this.stumpTopMat, obs.x + obs.w - 3.5, r * 0.92, oz, false, true);
    capR.rotation.y = Math.PI / 2;

    // Flat hewn wooden top bench plank (exact walkable height = h!)
    this.addBox(g, obs.w - 4, 8.5, obs.h * 0.84, this.cedarDeckMat, ox, h - 4.25, oz, 2.2);

    // Moss pads & tiny mushrooms along the shady sides
    const mossGeo = this.track(new THREE.SphereGeometry(11, 8, 6));
    for (const [mx, mz] of [
      [-obs.w * 0.28, -obs.h * 0.42],
      [obs.w * 0.22, obs.h * 0.44],
    ]) {
      const m = this.addMesh(g, mossGeo, this.mossMat, ox + mx, 5, oz + mz, false, true);
      m.scale.set(1.5, 0.42, 0.9);
    }
    this.addMushroomCluster(g, obs.x + 18, obs.y + obs.h + 4, 0.9);
    this.root.add(g);
  }

  /** Sculpted mossy park boulder + warm glowing wooden forest lantern post (unmistakable hard cover!). */
  private buildParkBoulderLantern(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const r = Math.min(obs.w, obs.h) * 0.48;

    // Layered natural granite boulders
    const mainGeo = this.track(new THREE.DodecahedronGeometry(r, 1));
    const main = this.addMesh(g, mainGeo, this.stoneMat, ox, r * 0.68, oz);
    main.scale.set(1.12, 0.85, 1.0);
    main.rotation.set(0.25, 0.6, 0.15);

    const subGeo = this.track(new THREE.DodecahedronGeometry(r * 0.62, 0));
    const sub = this.addMesh(g, subGeo, this.stoneMat, ox + r * 0.52, r * 0.44, oz + r * 0.32);
    sub.scale.set(1.1, 0.78, 0.95);

    // Velvety moss cushion on top of the boulder
    const mossCap = this.addMesh(
      g,
      this.track(new THREE.SphereGeometry(r * 0.68, 10, 8)),
      this.mossMat,
      ox - 3,
      r * 1.12,
      oz - 2,
      false,
      true
    );
    mossCap.scale.set(1.1, 0.34, 0.95);

    // Charming tall carved timber trail-lantern post rising cleanly from the rocks (signals non-jumpable!)
    const postH = 92;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(4.5, 6.2, postH, 8)),
      this.darkTimberMat,
      ox,
      postH * 0.5 + 8,
      oz
    );
    // Cross-arm & hanging warm amber lantern
    this.addBox(g, 24, 5, 5, this.darkTimberMat, ox + 7, postH + 4, oz, 1);
    this.addBox(g, 13, 15, 13, this.windowGlowMat, ox + 15, postH - 7, oz, 2);
    this.addMesh(
      g,
      this.track(new THREE.ConeGeometry(11.5, 8, 4)),
      this.ironMat,
      ox + 15,
      postH + 3.5,
      oz
    );
    this.addBox(g, 14, 2.5, 14, this.ironMat, ox + 15, postH - 15, oz);

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, postH + 14);
  }

  /** Rustic split-rail woodland timber fencing along the North & upper side perimeters. */
  private buildParkFences(w: number, h: number): void {
    const g = new THREE.Group();
    const openY = h * TREEHOUSE_WALL_FRACTION;
    const postGeo = this.track(new THREE.CylinderGeometry(4.6, 5.6, 46, 8));

    // North rustic timber rail fence (behind the arena wall line)
    const northPosts = Math.ceil(w / 110);
    for (let i = 0; i <= northPosts; i++) {
      const px = 22 + (i / northPosts) * (w - 44);
      this.addMesh(g, postGeo, this.darkTimberMat, px, 23, 18);
    }
    this.addBox(g, w - 36, 5.5, 6, this.cedarDeckMat, w * 0.5, 34, 18, 1.5);
    this.addBox(g, w - 36, 5.5, 6, this.cedarDeckMat, w * 0.5, 19, 18, 1.5);

    // Upper left & right side timber rail fences terminating cleanly at the dashed park boundary
    for (const sideX of [18, w - 18]) {
      const sidePosts = Math.max(3, Math.round(openY / 92));
      for (let i = 0; i <= sidePosts; i++) {
        const pz = 22 + (i / sidePosts) * (openY - 22);
        this.addMesh(g, postGeo, this.darkTimberMat, sideX, 23, pz);
      }
      const railLen = openY - 20;
      this.addBox(g, 6, 5.5, railLen, this.cedarDeckMat, sideX, 34, 20 + railLen * 0.5, 1.5);
      this.addBox(g, 6, 5.5, railLen, this.cedarDeckMat, sideX, 19, 20 + railLen * 0.5, 1.5);

      // Cute wooden park trailhead end-post cap where the dashed boundary begins!
      this.addBox(g, 16, 14, 16, this.warmCabinMat, sideX, 49, openY, 2);
      this.addBox(g, 19, 4.5, 19, this.shingleMat, sideX, 57, openY, 1);
    }

    this.root.add(g);
  }

  /** Layered stylized pine & oak forest ring outside the park boundary for rich widescreen depth. */
  private buildSurroundingForest(w: number, h: number): void {
    const g = new THREE.Group();
    const rand = mulberry32(5519);

    const addPineTree = (x: number, z: number, scale: number) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const trunkH = 42 * scale;
      this.addMesh(
        tree,
        this.track(new THREE.CylinderGeometry(6 * scale, 9 * scale, trunkH, 7)),
        this.barkMat,
        0,
        trunkH * 0.5,
        0
      );
      const tiers = [
        { y: trunkH + 22 * scale, r: 44 * scale, h: 58 * scale, mat: this.pineDarkMat },
        { y: trunkH + 54 * scale, r: 34 * scale, h: 52 * scale, mat: this.foliageDeepMat },
        { y: trunkH + 84 * scale, r: 23 * scale, h: 42 * scale, mat: this.foliageMidMat },
      ];
      for (const tier of tiers) {
        this.addMesh(
          tree,
          this.track(new THREE.ConeGeometry(tier.r, tier.h, 9)),
          tier.mat,
          0,
          tier.y,
          0
        );
      }
      g.add(tree);
      this.swayNodes.push({
        obj: tree,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.018,
        speed: 1.1 + rand() * 0.5,
        phase: rand() * Math.PI * 2,
      });
    };

    const addOakTree = (x: number, z: number, scale: number) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const trunkH = 62 * scale;
      this.addMesh(
        tree,
        this.track(new THREE.CylinderGeometry(8 * scale, 13 * scale, trunkH, 8)),
        this.barkMat,
        0,
        trunkH * 0.5,
        0
      );
      const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
      const blobs: [number, number, number, number][] = [
        [0, trunkH + 28 * scale, 0, 42 * scale],
        [-24 * scale, trunkH + 14 * scale, 8 * scale, 30 * scale],
        [26 * scale, trunkH + 16 * scale, -6 * scale, 32 * scale],
        [4 * scale, trunkH + 44 * scale, -8 * scale, 28 * scale],
      ];
      blobs.forEach(([bx, by, bz, br], idx) => {
        this.addMesh(
          tree,
          this.track(makeOrganicCanopyGeometry(br, x * 0.03 + idx * 5)),
          mats[idx % mats.length],
          bx,
          by,
          bz
        );
      });
      g.add(tree);
      this.swayNodes.push({
        obj: tree,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.02,
        speed: 1.2 + rand() * 0.45,
        phase: rand() * Math.PI * 2,
      });
    };

    // North woodland backdrop ridge (well behind y = -110 so zero interference with treehouses!)
    const northCols = Math.ceil((w + 700) / 145);
    for (let i = 0; i <= northCols; i++) {
      const tx = -350 + (i / northCols) * (w + 700) + (rand() - 0.5) * 40;
      const tz = -125 - rand() * 115;
      const sc = 0.95 + rand() * 0.45;
      if (i % 2 === 0) addPineTree(tx, tz, sc);
      else addOakTree(tx, tz, sc);
    }

    // West & East forest wings (clear outside the runoff strip x < -145 and x > w + 145)
    const sideRows = Math.ceil((h + 240) / 185);
    for (let r = 0; r <= sideRows; r++) {
      const tz = -40 + (r / sideRows) * (h + 140) + (rand() - 0.5) * 34;
      for (const side of [-1, 1]) {
        const tx = side < 0 ? -168 - rand() * 140 : w + 168 + rand() * 140;
        const sc = 0.85 + rand() * 0.4;
        if ((r + (side > 0 ? 1 : 0)) % 2 === 0) addOakTree(tx, tz, sc);
        else addPineTree(tx, tz, sc);
      }
    }

    // Low flowering forest bushes hugging the outer fence wings
    for (const side of [-1, 1]) {
      for (let b = 0; b < 4; b++) {
        const bx = side < 0 ? -96 - (b % 2) * 34 : w + 96 + (b % 2) * 34;
        const bz = 140 + b * (h * 0.22);
        const bush = this.addMesh(
          g,
          this.track(makeOrganicCanopyGeometry(26 + (b % 2) * 8, bx + bz)),
          b % 2 === 0 ? this.foliageMidMat : this.foliageBrightMat,
          bx,
          16,
          bz
        );
        bush.scale.set(1.2, 0.78, 1.1);
      }
    }

    this.root.add(g);
  }

  /** Cute little spotted red-cap & cream woodland mushroom clusters. */
  private addMushroomCluster(parent: THREE.Object3D, x: number, z: number, scale = 1): void {
    const stemMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf7eed6, roughness: 0.75 }));
    const capRed = this.track(new THREE.MeshStandardMaterial({ color: 0xd9563c, roughness: 0.55 }));
    const capCream = this.track(new THREE.MeshStandardMaterial({ color: 0xe6ad66, roughness: 0.6 }));

    const specs: [number, number, number, boolean][] = [
      [0, 0, 5.2 * scale, true],
      [6.5 * scale, 3.2 * scale, 3.6 * scale, false],
      [-5.2 * scale, 4.4 * scale, 3.1 * scale, true],
    ];
    for (const [dx, dz, rad, isRed] of specs) {
      this.addMesh(
        parent,
        this.track(new THREE.CylinderGeometry(rad * 0.34, rad * 0.44, rad * 1.15, 7)),
        stemMat,
        x + dx,
        rad * 0.55,
        z + dz,
        false,
        true
      );
      const cap = this.addMesh(
        parent,
        this.track(new THREE.SphereGeometry(rad, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
        isRed ? capRed : capCream,
        x + dx,
        rad * 1.05,
        z + dz,
        false,
        true
      );
      cap.scale.set(1.05, 0.75, 1.05);
    }
  }

  /** Subtle meadow corner mushrooms & ferns tucked cleanly near the outer edges. */
  private buildParkGroundAccents(w: number, h: number): void {
    const g = new THREE.Group();
    const spots: [number, number][] = [
      [62, 92],
      [w - 62, 92],
      [58, h * 0.34],
      [w - 58, h * 0.34],
      [56, h - 56],
      [w - 56, h - 56],
    ];
    for (const [sx, sz] of spots) {
      this.addMushroomCluster(g, sx, sz, 1.05);
    }
    this.root.add(g);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    this.sunLight.castShadow = enabled;
    this.sunLight.shadow.mapSize.set(mapSize, mapSize);
  }

  public update(time: number, engine?: GameEngine): void {
    for (const s of this.swayNodes) {
      s.obj.rotation.z = s.baseRotZ + Math.sin(time * s.speed + s.phase) * s.amp;
      s.obj.rotation.x = s.baseRotX + Math.cos(time * s.speed * 0.78 + s.phase) * s.amp * 0.6;
    }
    const glow = 1.15 + 0.25 * Math.sin(time * 2.4);
    for (const bm of this.bulbMats) {
      bm.emissiveIntensity = glow;
    }

    // Independent camera-occlusion auto-fade for South Sunlit Terrace & SW/SE Corner Perches:
    // Whenever any ground cat walks inside a platform's 46.5° screen-projection behind/under it,
    // smoothly ease ONLY that platform translucent so ground combat stays 100% clear!
    if (this.fadeGroups.length > 0 && engine) {
      for (const fg of this.fadeGroups) {
        const obs = fg.obs;
        const occOffset = (obs.surfaceHeight ?? 158) * 0.96;
        let groundCatBehind = false;
        for (const p of engine.players) {
          if (p.hp <= 0 || p.z >= 75) continue;
          if (
            p.pos.x >= obs.x - 28 &&
            p.pos.x <= obs.x + obs.w + 28 &&
            p.pos.y >= obs.y - occOffset - 18 &&
            p.pos.y <= obs.y + obs.h + 18
          ) {
            groundCatBehind = true;
            break;
          }
        }
        const targetAlpha = groundCatBehind ? 0.36 : 1.0;
        fg.alpha += (targetAlpha - fg.alpha) * 0.16;
        for (const m of fg.mats) {
          if (m instanceof THREE.MeshBasicMaterial) {
            m.opacity = 0.34 * fg.alpha;
          } else {
            m.opacity = fg.alpha;
            m.depthWrite = fg.alpha > 0.85;
          }
        }
      }
    }

    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.occlusionFader.dispose();
    this.root.removeFromParent();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
