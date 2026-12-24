import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SNOW_BACKYARD_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import { snowBlizzardProgress } from '../snowBackyard';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { OcclusionFader } from './occlusionFade';
import type { SceneState } from './prefs';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { SnowBackyardAssets } from './snowBackyardAssets';

// -----------------------------------------------------------------------------
// High-Craft Procedural Winter Textures (Heartwood, Tartan Plaid, Snow Micro-Relief)
// -----------------------------------------------------------------------------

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

function makeWinterPlaidTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#992b2b';
  g.fillRect(0, 0, S, S);

  g.fillStyle = 'rgba(24, 62, 48, 0.58)';
  for (let i = 0; i < S; i += 64) {
    g.fillRect(i, 0, 22, S);
    g.fillRect(0, i, S, 22);
  }
  g.fillStyle = 'rgba(255, 240, 214, 0.52)';
  for (let i = 34; i < S; i += 64) {
    g.fillRect(i, 0, 4, S);
    g.fillRect(0, i, S, 4);
  }
  g.fillStyle = 'rgba(238, 186, 84, 0.44)';
  for (let i = 10; i < S; i += 64) {
    g.fillRect(i, 0, 2.5, S);
    g.fillRect(0, i, S, 2.5);
  }

  g.fillStyle = 'rgba(28, 12, 12, 0.11)';
  for (let i = 0; i < S; i += 4) {
    g.fillRect(i, 0, 1, S);
    g.fillRect(0, i, S, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 2.4);
  tex.anisotropy = 4;
  return tex;
}

/** Seamlessly tileable wind-carved winter snow tile (albedo, bump, sparkle roughness). */
function makeSnowTileSet(seed = 505): {
  canvas: HTMLCanvasElement;
  map: THREE.CanvasTexture;
  bumpCanvas: HTMLCanvasElement;
  bumpMap: THREE.CanvasTexture;
  roughCanvas: HTMLCanvasElement;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = bc.height = S;
  const bg = bc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = rc.height = S;
  const rg = rc.getContext('2d')!;

  const rand = mulberry32(seed);

  // Cool natural alpine snow base (allows golden sunlit crests & blue shadows without clipping!)
  g.fillStyle = '#dce8f5';
  g.fillRect(0, 0, S, S);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, S, S);
  rg.fillStyle = '#dedede';
  rg.fillRect(0, 0, S, S);

  // Seamless 3x3 wrapped wind-carved snowdrifts & sastrugi
  for (let i = 0; i < 48; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rx = 56 + rand() * 110;
    const ry = 22 + rand() * 46;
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
          grad.addColorStop(0.58, 'rgba(246, 251, 255, 0.28)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        } else {
          grad.addColorStop(0, 'rgba(146, 178, 218, 0.42)');
          grad.addColorStop(0.55, 'rgba(170, 198, 232, 0.18)');
          grad.addColorStop(1, 'rgba(170, 198, 232, 0)');
        }
        g.fillStyle = grad;
        g.beginPath();
        g.arc(0, 0, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();

        bg.save();
        bg.translate(px, py);
        bg.rotate(ang);
        bg.scale(1, ry / rx);
        const bGrad = bg.createRadialGradient(0, 0, 2, 0, 0, rx);
        bGrad.addColorStop(0, isCrest ? 'rgba(255,255,255,0.48)' : 'rgba(22,22,22,0.44)');
        bGrad.addColorStop(1, 'rgba(128,128,128,0)');
        bg.fillStyle = bGrad;
        bg.beginPath();
        bg.arc(0, 0, rx, 0, Math.PI * 2);
        bg.fill();
        bg.restore();
      }
    }
  }

  // Granular powder snow & sparkling diamond ice crystals
  for (let i = 0; i < 2400; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const sparkle = i % 7 === 0;
    const rad = sparkle ? 0.9 + rand() * 1.4 : 0.8 + rand() * 2.0;
    g.fillStyle = sparkle
      ? 'rgba(255, 255, 255, 0.95)'
      : i % 3 === 0
        ? 'rgba(142, 174, 212, 0.30)'
        : 'rgba(196, 218, 240, 0.34)';
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();

    if (sparkle) {
      rg.fillStyle = '#222222';
      rg.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    }
    if (i % 2 === 0) {
      bg.fillStyle = i % 4 === 0 ? 'rgba(235,235,235,0.22)' : 'rgba(38,38,38,0.20)';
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

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { canvas: c, map, bumpCanvas: bc, bumpMap, roughCanvas: rc, roughnessMap };
}

/**
 * Seamless arena snowfield canvas (phase-aligned to exterior snow tile — ZERO border seam!),
 * with snowdrifts, cool-blue deck & prop contact AO, wind ripples, hearth snow collar,
 * ambient paw tracks, pine needles, and open-south winter-amber dashed boundary.
 */
function buildSnowArenaFloor(
  arena: ArenaMap,
  snowTile: ReturnType<typeof makeSnowTileSet>
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const { width: w, height: h } = arena;
  const W = 2048;
  const H = Math.round((W * h) / w);
  const sx = W / w;
  const sy = H / h;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = Math.round(W * 0.55);
  bc.height = Math.round(H * 0.55);
  const bg = bc.getContext('2d')!;
  const bsx = bc.width / w;
  const bsy = bc.height / h;

  const rc = document.createElement('canvas');
  rc.width = Math.round(W * 0.5);
  rc.height = Math.round(H * 0.5);
  const rg = rc.getContext('2d')!;
  const rsx = rc.width / w;

  const tileWorld = 360;
  const patCol = g.createPattern(snowTile.canvas, 'repeat')!;
  patCol.setTransform(new DOMMatrix().scale((tileWorld * sx) / 512));
  g.fillStyle = patCol;
  g.fillRect(0, 0, W, H);

  const patBump = bg.createPattern(snowTile.bumpCanvas, 'repeat')!;
  patBump.setTransform(new DOMMatrix().scale((tileWorld * bsx) / 512));
  bg.fillStyle = patBump;
  bg.fillRect(0, 0, bc.width, bc.height);

  const patRough = rg.createPattern(snowTile.roughCanvas, 'repeat')!;
  patRough.setTransform(new DOMMatrix().scale((tileWorld * rsx) / 512));
  rg.fillStyle = patRough;
  rg.fillRect(0, 0, rc.width, rc.height);

  const side = WALL_THICKNESS;
  const openY = h * (arena.wallFraction ?? SNOW_BACKYARD_WALL_FRACTION);
  const sb = arena.snowBackyard!;
  const deckY = sb.deckDepth;
  const sideW = sb.sideDeckWidth;
  const sideBot = sb.sideDeckBottom;
  const leftInner = side + sideW;
  const rightInner = w - side - sideW;
  const gp = sb.grillHeatPos;
  const hr = sb.heatRadius;
  const rand = mulberry32(2027);

  // Subtle golden sunlight wash focused cleanly inside the playable snowfield (fades to 0 before edges!)
  const sunWash = g.createRadialGradient(
    w * 0.54 * sx,
    h * 0.56 * sy,
    40 * sx,
    w * 0.52 * sx,
    h * 0.56 * sy,
    Math.min(w * 0.45, h * 0.45) * sx
  );
  sunWash.addColorStop(0, 'rgba(255, 246, 224, 0.16)');
  sunWash.addColorStop(0.7, 'rgba(255, 250, 238, 0.05)');
  sunWash.addColorStop(1, 'rgba(255, 250, 238, 0)');
  g.fillStyle = sunWash;
  g.fillRect(0, deckY * sy, W, H - deckY * sy);

  // Crisp wind-swept snow ripple arcs
  const rippleCount = arena.size === 'large' ? 40 : 26;
  for (let i = 0; i < rippleCount; i++) {
    const rx = side + 48 + rand() * (w - side * 2 - 96);
    const ry = deckY + 28 + rand() * (h - deckY - side - 56);
    if (Math.hypot(rx - gp.x, ry - gp.y) < hr + 36) continue;
    const len = 46 + rand() * 88;
    const bend = (rand() - 0.5) * 18;
    const ang = -0.22 + (rand() - 0.5) * 0.2;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;

    g.save();
    g.strokeStyle = 'rgba(130, 166, 210, 0.34)';
    g.lineWidth = (4.0 + rand() * 3.0) * sx;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo((rx - dx * 0.5) * sx, (ry - dy * 0.5) * sy);
    g.quadraticCurveTo(
      (rx + bend * 0.4) * sx,
      (ry - Math.abs(bend) * 0.55 - 3) * sy,
      (rx + dx * 0.5) * sx,
      (ry + dy * 0.5) * sy
    );
    g.stroke();

    g.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    g.lineWidth = (2.2 + rand() * 1.8) * sx;
    g.beginPath();
    g.moveTo((rx - dx * 0.48 + 1.5) * sx, (ry - dy * 0.48 - 3.2) * sy);
    g.quadraticCurveTo(
      (rx + bend * 0.4 + 1.5) * sx,
      (ry - Math.abs(bend) * 0.55 - 6.2) * sy,
      (rx + dx * 0.48 + 1.5) * sx,
      (ry + dy * 0.48 - 3.2) * sy
    );
    g.stroke();
    g.restore();

    bg.save();
    bg.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    bg.lineWidth = 4.5 * bsx;
    bg.lineCap = 'round';
    bg.beginPath();
    bg.moveTo((rx - dx * 0.5) * bsx, (ry - dy * 0.5 - 2) * bsy);
    bg.quadraticCurveTo(
      (rx + bend * 0.4) * bsx,
      (ry - Math.abs(bend) * 0.55 - 5) * bsy,
      (rx + dx * 0.5) * bsx,
      (ry + dy * 0.5 - 2) * bsy
    );
    bg.stroke();
    bg.restore();
  }

  // Fallen evergreen pine needles & twigs near NW pine and snow edges
  for (let i = 0; i < 200; i++) {
    const nearPine = i < 72;
    const nx = nearPine
      ? leftInner + 10 + rand() * 185
      : side + 26 + rand() * (w - 2 * side - 52);
    const ny = nearPine
      ? deckY + 12 + rand() * 175
      : deckY + 18 + rand() * (h - deckY - side - 36);
    if (Math.hypot(nx - gp.x, ny - gp.y) < hr + 18) continue;
    const ang = rand() * Math.PI * 2;
    const len = 3.5 + rand() * 5.2;
    g.strokeStyle = i % 3 === 0 ? 'rgba(54, 78, 58, 0.52)' : 'rgba(92, 68, 44, 0.44)';
    g.lineWidth = 1.2 * sx;
    g.beginPath();
    g.moveTo(nx * sx, ny * sy);
    g.lineTo((nx + Math.cos(ang) * len) * sx, (ny + Math.sin(ang) * len) * sy);
    g.stroke();
  }

  // Storybook pressed-in blue snow paw tracks near outer flanks
  const trackPaths: Array<Array<[number, number]>> = [
    [
      [leftInner + 28, sideBot + 46],
      [leftInner + 48, sideBot + 66],
      [leftInner + 66, sideBot + 90],
      [leftInner + 80, sideBot + 116],
      [leftInner + 98, sideBot + 138],
    ],
    [
      [w - side - 74, h - side - 125],
      [w - side - 98, h - side - 102],
      [w - side - 126, h - side - 84],
      [w - side - 156, h - side - 70],
    ],
  ];
  for (const trail of trackPaths) {
    for (const [tx, ty] of trail) {
      g.fillStyle = 'rgba(118, 154, 198, 0.44)';
      g.beginPath();
      g.ellipse(tx * sx, ty * sy, 3.8 * sx, 3.0 * sy, 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255, 255, 255, 0.78)';
      g.beginPath();
      g.arc((tx + 1.2) * sx, (ty + 1.5) * sy, 1.6 * sx, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Pushed-up snow collar & melted-slush ring right outside the circular BBQ stone hearth
  const rimGrad = g.createRadialGradient(gp.x * sx, gp.y * sy, (hr - 6) * sx, gp.x * sx, gp.y * sy, (hr + 38) * sx);
  rimGrad.addColorStop(0, 'rgba(72, 102, 142, 0.56)');
  rimGrad.addColorStop(0.26, 'rgba(130, 164, 204, 0.44)');
  rimGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.90)');
  rimGrad.addColorStop(0.80, 'rgba(166, 196, 230, 0.22)');
  rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = rimGrad;
  g.beginPath();
  g.arc(gp.x * sx, gp.y * sy, (hr + 38) * sx, 0, Math.PI * 2);
  g.fill();

  bg.save();
  bg.beginPath();
  bg.arc(gp.x * bsx, gp.y * bsy, (hr + 12) * bsx, 0, Math.PI * 2);
  bg.strokeStyle = 'rgba(248, 248, 248, 0.72)';
  bg.lineWidth = 14 * bsx;
  bg.stroke();
  bg.restore();

  // Shoveled cool-blue deck drop shadows & crisp white snow lip bordering the dry cedar decks
  g.save();
  g.fillStyle = 'rgba(92, 128, 172, 0.42)';
  g.fillRect((leftInner - 4) * sx, deckY * sy, (rightInner - leftInner + 8) * sx, 18 * sy);
  g.fillRect((side - 2) * sx, sideBot * sy, (sideW + 10) * sx, 16 * sy);
  g.fillRect((rightInner - 8) * sx, sideBot * sy, (sideW + 10) * sx, 16 * sy);
  g.fillRect(leftInner * sx, deckY * sy, 16 * sx, (sideBot - deckY + 8) * sy);
  g.fillRect((rightInner - 16) * sx, deckY * sy, 16 * sx, (sideBot - deckY + 8) * sy);

  g.beginPath();
  g.moveTo(side * sx, (sideBot + 2.5) * sy);
  g.lineTo((leftInner + 2.5) * sx, (sideBot + 2.5) * sy);
  g.lineTo((leftInner + 2.5) * sx, (deckY + 2.5) * sy);
  g.lineTo((rightInner - 2.5) * sx, (deckY + 2.5) * sy);
  g.lineTo((rightInner - 2.5) * sx, (sideBot + 2.5) * sy);
  g.lineTo((w - side) * sx, (sideBot + 2.5) * sy);
  g.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  g.lineWidth = 5.5 * sx;
  g.lineJoin = 'round';
  g.stroke();
  g.restore();

  // Soft cool-blue ambient occlusion shadows under snowfield props
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.y + obs.h < deckY - 4) continue;
    const ox = obs.x + obs.w / 2;
    const oz = obs.y + obs.h / 2;
    g.save();
    g.translate((ox + 7) * sx, (oz + 7) * sy);
    g.scale((obs.w * 0.65 + 14) * sx, (obs.h * 0.65 + 14) * sy);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    sh.addColorStop(0, 'rgba(66, 98, 142, 0.50)');
    sh.addColorStop(0.55, 'rgba(92, 128, 174, 0.24)');
    sh.addColorStop(1, 'rgba(92, 128, 174, 0)');
    g.fillStyle = sh;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  // Open-south & lower-side dashed winter-amber boundary line
  const edgeX = side * sx;
  const edgeR = (w - side) * sx;
  const edgeB = (h - side) * sy;
  const edgeOpen = openY * sy;

  g.save();
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(68, 96, 134, 0.60)';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(edgeX, edgeOpen);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, edgeOpen);
  g.stroke();

  g.lineWidth = 7.5;
  g.strokeStyle = '#ffbe55';
  g.setLineDash([34, 24]);
  g.stroke();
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

/**
 * Photorealistic scanned-cedar U-shaped dry timber deck (North Porch + West & East Side Terraces),
 * paired with scanned cedar normal & roughness maps!
 */
function buildWinterDeckMesh(
  arena: ArenaMap,
  assets: SnowBackyardAssets,
  blizzardUniform: { value: number },
  snowMap: THREE.Texture
): {
  mesh: THREE.Mesh;
  disposables: Array<{ dispose(): void }>;
} {
  const { width: w } = arena;
  const side = WALL_THICKNESS;
  const sb = arena.snowBackyard!;
  const deckY = sb.deckDepth;
  const sideW = sb.sideDeckWidth;
  const sideBot = sb.sideDeckBottom;
  const leftInner = side + sideW;
  const rightInner = w - side - sideW;
  const cx = w / 2;

  const deckW = w - 2 * side + 8;
  const deckH = sideBot + 2;
  const W = 2048;
  const H = Math.max(512, Math.round((W * deckH) / deckW));
  const sx = W / deckW;
  const sy = H / deckH;
  const xOff = side - 4;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(7731);

  const woodPat = g.createPattern(assets.cedar.map.image as HTMLImageElement, 'repeat')!;
  woodPat.setTransform(new DOMMatrix().scale((280 * sx) / 1024));
  g.fillStyle = woodPat;
  g.fillRect(0, 0, W, H);

  // Horizontal planks across North covered porch
  const plankH = 22;
  for (let y = 0; y < deckY - 10; y += plankH) {
    const rowIdx = Math.floor(y / plankH);
    const offset = (rowIdx % 3) * 88;
    for (let x = -160 + offset; x < deckW + 160; x += 264) {
      g.fillStyle =
        rowIdx % 3 === 0
          ? 'rgba(208, 124, 58, 0.42)'
          : rowIdx % 3 === 1
            ? 'rgba(168, 92, 38, 0.38)'
            : 'rgba(192, 112, 48, 0.40)';
      g.fillRect(x * sx, y * sy, 262 * sx, (plankH - 2) * sy);
      g.fillStyle = 'rgba(32, 15, 6, 0.78)';
      g.fillRect(x * sx, (y + plankH - 2.3) * sy, 264 * sx, 2.3 * sy);
      g.fillRect((x + 262) * sx, y * sy, 2.2 * sx, plankH * sy);
      g.fillStyle = 'rgba(255, 224, 178, 0.22)';
      g.fillRect(x * sx, y * sy, 262 * sx, 1.5 * sy);
    }
  }

  // Longitudinal planks along West & East shoveled side terraces
  const plankW = 22;
  for (const [xStart, xSpan] of [
    [0, sideW + 6],
    [rightInner - xOff - 2, sideW + 6],
  ] as const) {
    g.save();
    g.beginPath();
    g.rect(xStart * sx, (deckY - 10) * sy, xSpan * sx, (sideBot - deckY + 12) * sy);
    g.clip();
    for (let x = xStart; x < xStart + xSpan; x += plankW) {
      const colIdx = Math.floor((x - xStart) / plankW);
      const offset = (colIdx % 3) * 74;
      for (let y = deckY - 100 + offset; y < sideBot + 100; y += 220) {
        g.fillStyle =
          colIdx % 3 === 0
            ? 'rgba(206, 122, 56, 0.42)'
            : colIdx % 3 === 1
              ? 'rgba(166, 90, 36, 0.38)'
              : 'rgba(190, 110, 48, 0.40)';
        g.fillRect(x * sx, y * sy, (plankW - 2) * sx, 218 * sy);
        g.fillStyle = 'rgba(32, 15, 6, 0.78)';
        g.fillRect((x + plankW - 2.3) * sx, y * sy, 2.3 * sx, 220 * sy);
        g.fillRect(x * sx, (y + 218) * sy, plankW * sx, 2.2 * sy);
      }
    }
    g.restore();
  }

  // Bullnose fascia rim boards bordering the snow
  g.fillStyle = 'rgba(126, 66, 26, 0.56)';
  g.fillRect((leftInner - xOff - 11) * sx, (deckY - 12) * sy, (rightInner - leftInner + 22) * sx, 12 * sy);
  g.fillRect(0, (sideBot - 11) * sy, (sideW + 6) * sx, 11 * sy);
  g.fillRect((rightInner - xOff) * sx, (sideBot - 11) * sy, (sideW + 6) * sx, 11 * sy);
  g.fillRect((leftInner - xOff - 11) * sx, (deckY - 11) * sy, 11 * sx, (sideBot - deckY + 11) * sy);
  g.fillRect((rightInner - xOff) * sx, (deckY - 11) * sy, 11 * sx, (sideBot - deckY + 11) * sy);

  // Subtle house eaves shadow band + warm indoor golden glow spilling out of the French patio doors!
  const eaveSh = g.createLinearGradient(0, 0, 0, 50 * sy);
  eaveSh.addColorStop(0, 'rgba(22, 18, 16, 0.46)');
  eaveSh.addColorStop(1, 'rgba(22, 18, 16, 0)');
  g.fillStyle = eaveSh;
  g.fillRect(0, 0, W, 50 * sy);

  const localCx = (cx - xOff) * sx;
  const patioGlow = g.createRadialGradient(localCx, 36 * sy, 20 * sx, localCx, 98 * sy, 260 * sx);
  patioGlow.addColorStop(0, 'rgba(255, 214, 134, 0.46)');
  patioGlow.addColorStop(0.6, 'rgba(255, 198, 112, 0.16)');
  patioGlow.addColorStop(1, 'rgba(255, 198, 112, 0)');
  g.fillStyle = patioGlow;
  g.fillRect(localCx - 270 * sx, 0, 540 * sx, deckY * sy);

  // Warm lantern glow pools at the ends of both side terraces
  for (const lx of [side + 34, w - side - 34]) {
    const px = (lx - xOff) * sx;
    const py = (sideBot - 32) * sy;
    const lg = g.createRadialGradient(px, py, 8 * sx, px, py, 128 * sx);
    lg.addColorStop(0, 'rgba(255, 204, 114, 0.34)');
    lg.addColorStop(1, 'rgba(255, 204, 114, 0)');
    g.fillStyle = lg;
    g.beginPath();
    g.arc(px, py, 128 * sx, 0, Math.PI * 2);
    g.fill();
  }

  // Soft baked AO under deck props
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.y > deckY) continue;
    const ox = (obs.x + obs.w / 2 - xOff) * sx;
    const oz = (obs.y + obs.h / 2) * sy;
    const rx = (obs.w * 0.62 + 12) * sx;
    const rz = (obs.h * 0.62 + 12) * sy;
    g.save();
    g.translate(ox, oz);
    g.scale(rx, rz);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    sh.addColorStop(0, 'rgba(24, 14, 8, 0.66)');
    sh.addColorStop(0.6, 'rgba(24, 14, 8, 0.28)');
    sh.addColorStop(1, 'rgba(24, 14, 8, 0)');
    g.fillStyle = sh;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  void rand;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  // Build exact U-shaped flat mesh in XZ plane (y = 0.08) with normalized [0..1] UVs matching canvas
  const shape = new THREE.Shape();
  // Shape coordinates (X = worldX, Y = -worldZ) so rotateX(-PI/2) places it cleanly in XZ!
  shape.moveTo(xOff, 0);
  shape.lineTo(xOff + deckW, 0);
  shape.lineTo(xOff + deckW, -sideBot);
  shape.lineTo(rightInner, -sideBot);
  shape.lineTo(rightInner, -deckY);
  shape.lineTo(leftInner, -deckY);
  shape.lineTo(leftInner, -sideBot);
  shape.lineTo(xOff, -sideBot);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wz = -pos.getY(i);
    uv.setXY(i, (wx - xOff) / deckW, 1 - wz / deckH);
  }
  geo.rotateX(-Math.PI / 2);

  const deckNormal = assets.cedar.normalMap.clone();
  deckNormal.needsUpdate = true;
  deckNormal.repeat.set(deckW / 240, deckH / 180);
  const deckRough = assets.cedar.roughnessMap.clone();
  deckRough.needsUpdate = true;
  deckRough.repeat.set(deckW / 240, deckH / 180);

  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: deckNormal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughnessMap: deckRough,
    color: 0xf4c898,
    roughness: 0.86,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBlizzard = blizzardUniform;
    shader.uniforms.uSnowMap = { value: snowMap };
    shader.uniforms.uArenaW = { value: w };
    shader.uniforms.uDeckDepth = { value: deckY };
    shader.uniforms.uSideW = { value: sideW };
    shader.uniforms.uSideBot = { value: sideBot };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDeckWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDeckWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDeckWorld;
        uniform float uBlizzard;
        uniform sampler2D uSnowMap;
        uniform float uArenaW;
        uniform float uDeckDepth;
        uniform float uSideW;
        uniform float uSideBot;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float bSnowMask = 0.0;
        if (uBlizzard > 0.001) {
          float dryScale = 1.0 - uBlizzard;
          float dNorth = vDeckWorld.z - uDeckDepth * dryScale;
          float dWest = max(vDeckWorld.x - (28.0 + uSideW * dryScale), vDeckWorld.z - uSideBot * dryScale);
          float dEast = max((uArenaW - 28.0 - uSideW * dryScale) - vDeckWorld.x, vDeckWorld.z - uSideBot * dryScale);
          float dDry = min(dNorth, min(dWest, dEast));
          float wobble = sin(vDeckWorld.x * 0.034 + vDeckWorld.z * 0.022) * 9.0 + sin(vDeckWorld.x * 0.088 - vDeckWorld.z * 0.064) * 4.5;
          float endPush = smoothstep(0.92, 1.0, uBlizzard) * 32.0;
          bSnowMask = smoothstep(-8.0, 14.0, dDry + wobble + endPush) * smoothstep(0.0, 0.03, uBlizzard);
          vec3 bSnowCol = texture2D(uSnowMap, vec2(vDeckWorld.x / 360.0, 1.0 - vDeckWorld.z / 360.0)).rgb * 1.04;
          diffuseColor.rgb = mix(diffuseColor.rgb, bSnowCol, bSnowMask);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.96, bSnowMask);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, bSnowMask * 0.88));`
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.08;
  mesh.receiveShadow = true;
  return { mesh, disposables: [geo, mat, map, deckNormal, deckRough] };
}

/**
 * Photorealistic scanned-stone circular melted BBQ hearth with hand-laid concentric bluestone pavers,
 * warm radiant ember glow, dashed amber safe-zone border, and real stone normal/roughness relief!
 */
function buildMeltedHearthMesh(
  arena: ArenaMap,
  assets: SnowBackyardAssets,
  blizzardUniform: { value: number },
  snowMap: THREE.Texture
): {
  mesh: THREE.Mesh;
  disposables: Array<{ dispose(): void }>;
} {
  const sb = arena.snowBackyard!;
  const gp = sb.grillHeatPos;
  const hr = sb.heatRadius;
  const S = 1024;
  const half = S / 2;
  const sc = half / hr;

  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(4109);

  // Scanned rock photo base
  const rockPat = g.createPattern(assets.stone.map.image as HTMLImageElement, 'repeat')!;
  rockPat.setTransform(new DOMMatrix().scale(0.55));
  g.fillStyle = rockPat;
  g.fillRect(0, 0, S, S);

  // Deep damp-bluestone slate base contrasting against the warm central fire glow
  const baseGrad = g.createRadialGradient(half, half - 14, 18, half, half, half);
  baseGrad.addColorStop(0, 'rgba(98, 76, 58, 0.70)');
  baseGrad.addColorStop(0.50, 'rgba(62, 66, 74, 0.78)');
  baseGrad.addColorStop(0.88, 'rgba(46, 54, 66, 0.86)');
  baseGrad.addColorStop(1, 'rgba(38, 46, 58, 0.90)');
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, S, S);

  // Concentric hand-laid fan-cobblestone pavers
  const ringStep = 34 * sc;
  const shades = [
    'rgba(116, 108, 98, 0.36)',
    'rgba(88, 86, 84, 0.38)',
    'rgba(130, 120, 108, 0.32)',
    'rgba(74, 76, 82, 0.40)',
  ];
  for (let r = ringStep; r <= half + 12; r += ringStep) {
    const innerR = Math.max(18, r - ringStep + 4);
    const outerR = r - 3;
    const count = Math.max(8, Math.round((2 * Math.PI * ((innerR + outerR) * 0.5)) / (36 * sc)));
    for (let k = 0; k < count; k++) {
      const a0 = (k / count) * Math.PI * 2 + r * 0.015;
      const a1 = ((k + 1) / count) * Math.PI * 2 + r * 0.015 - 0.035;
      g.beginPath();
      g.arc(half, half, outerR, a0, a1);
      g.arc(half, half, innerR, a1, a0, true);
      g.closePath();
      g.fillStyle = shades[Math.floor(rand() * shades.length)];
      g.fill();
      g.strokeStyle = 'rgba(22, 24, 28, 0.74)';
      g.lineWidth = 4.2;
      g.stroke();
    }
  }

  // Center stone medallion directly beneath the BBQ grill
  g.beginPath();
  g.arc(half, half, 27 * sc, 0, Math.PI * 2);
  g.fillStyle = 'rgba(118, 108, 96, 0.55)';
  g.fill();
  g.strokeStyle = 'rgba(22, 24, 28, 0.72)';
  g.lineWidth = 4.6;
  g.stroke();

  // Warm radiant charcoal hearth glow
  const warm = g.createRadialGradient(half, half - 18, 20, half, half, half);
  warm.addColorStop(0, 'rgba(255, 138, 38, 0.56)');
  warm.addColorStop(0.45, 'rgba(255, 168, 66, 0.24)');
  warm.addColorStop(0.82, 'rgba(255, 198, 108, 0.08)');
  warm.addColorStop(1, 'rgba(255, 200, 120, 0)');
  g.fillStyle = warm;
  g.fillRect(0, 0, S, S);

  // Outer stone curb + crisp warm amber dashed safe-zone border
  g.beginPath();
  g.arc(half, half, half - 6, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(34, 38, 44, 0.78)';
  g.lineWidth = 11;
  g.stroke();

  g.setLineDash([28, 20]);
  g.lineWidth = 6.2;
  g.strokeStyle = 'rgba(255, 204, 112, 0.88)';
  g.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const hearthNormal = assets.stone.normalMap.clone();
  hearthNormal.needsUpdate = true;
  hearthNormal.repeat.set(3.2, 3.2);
  const hearthRough = assets.stone.roughnessMap.clone();
  hearthRough.needsUpdate = true;
  hearthRough.repeat.set(3.2, 3.2);

  const geo = new THREE.CircleGeometry(hr, 64);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: hearthNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: hearthRough,
    roughness: 0.76,
    metalness: 0.04,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBlizzard = blizzardUniform;
    shader.uniforms.uSnowMap = { value: snowMap };
    shader.uniforms.uGrillPos = { value: new THREE.Vector2(gp.x, gp.y) };
    shader.uniforms.uHeatRadius = { value: hr };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHearthWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvHearthWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHearthWorld;
        uniform float uBlizzard;
        uniform sampler2D uSnowMap;
        uniform vec2 uGrillPos;
        uniform float uHeatRadius;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float hSnowMask = 0.0;
        if (uBlizzard > 0.001) {
          vec2 rel = vHearthWorld.xz - uGrillPos;
          float r = length(rel);
          float effR = uHeatRadius * (1.0 - uBlizzard);
          float ang = atan(rel.y, rel.x);
          float wobble = sin(ang * 7.0 + r * 0.03) * 8.0 + cos(ang * 13.0) * 4.0;
          float endPush = smoothstep(0.92, 1.0, uBlizzard) * 28.0;
          hSnowMask = smoothstep(effR - 10.0, effR + 12.0, r + wobble + endPush) * smoothstep(0.0, 0.03, uBlizzard);
          vec3 hSnowCol = texture2D(uSnowMap, vec2(vHearthWorld.x / 360.0, 1.0 - vHearthWorld.z / 360.0)).rgb * 1.04;
          diffuseColor.rgb = mix(diffuseColor.rgb, hSnowCol, hSnowMask);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.96, hSnowMask);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, hSnowMask * 0.88));`
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(gp.x, 0.07, gp.y);
  mesh.receiveShadow = true;

  return { mesh, disposables: [geo, mat, map, hearthNormal, hearthRough] };
}

/** Single-draw-call batched dormant golden winter wheat grass tufts poking through the snow. */
function buildWinterGrassGeometry(arena: ArenaMap): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rand = mulberry32(9041);
  const { width: w, height: h } = arena;
  const sb = arena.snowBackyard!;
  const side = WALL_THICKNESS;
  const leftInner = side + sb.sideDeckWidth;
  const rightInner = w - side - sb.sideDeckWidth;

  const palette = [0xb69a68, 0x8f7750, 0xc7af7c, 0xcfdbe6].map((c) => new THREE.Color(c));

  const pushVert = (x: number, y: number, z: number, col: THREE.Color, shade: number) => {
    positions.push(x, y, z);
    colors.push(col.r * shade, col.g * shade, col.b * shade);
  };

  const addBlade = (x: number, z: number, angle: number, len: number, rise: number, width: number, col: THREE.Color) => {
    const i = positions.length / 3;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const mx = x + dx * len * 0.48;
    const mz = z + dz * len * 0.48;
    const my = rise * 0.65;
    pushVert(x, 0, z, col, 0.45);
    pushVert(mx - dz * width, my, mz + dx * width, col, 0.88);
    pushVert(mx, my + width * 0.4, mz, col, 1.08);
    pushVert(mx + dz * width, my, mz - dx * width, col, 0.78);
    pushVert(x + dx * len, rise, z + dz * len, col, 1.15);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3, i + 2, i + 1, i + 4, i + 2, i + 4, i + 3);
  };

  const addTuft = (x: number, z: number, scale: number) => {
    if (Math.hypot(x - sb.grillHeatPos.x, z - sb.grillHeatPos.y) < sb.heatRadius + 24) return;
    for (let k = 0; k < 6; k++) {
      const a = k * 2.4 + rand() * 0.6;
      const col = palette[Math.floor(rand() * palette.length)];
      addBlade(x, z, a, (5.5 + rand() * 7.5) * scale, (6.5 + rand() * 7.5) * scale, 1.5 * scale, col);
    }
  };

  const spots: Array<[number, number, number]> = [
    [leftInner + 40, sb.deckDepth + 34, 0.95],
    [rightInner - 40, sb.deckDepth + 34, 0.95],
    [side + 46, sb.sideDeckBottom + 44, 1.05],
    [w - side - 46, sb.sideDeckBottom + 44, 1.05],
    [side + 62, h - side - 52, 1.1],
    [w - side - 62, h - side - 52, 1.1],
    [w * 0.34, h - side - 46, 0.95],
    [w * 0.66, h - side - 46, 0.95],
  ];
  for (const obs of arena.obstacles) {
    if (obs.prop === 'snow-stump' || obs.prop === 'frost-pillar' || obs.prop === 'snow-trellis') {
      const ox = obs.x + obs.w / 2;
      const oz = obs.y + obs.h / 2;
      spots.push(
        [ox - obs.w * 0.58, oz + obs.h * 0.44, 0.9],
        [ox + obs.w * 0.56, oz - obs.h * 0.38, 0.85]
      );
    }
  }
  for (const [tx, tz, sc] of spots) addTuft(tx, tz, sc);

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

export class SnowBackyardScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#b8d3eb';
  public readonly envIntensity = 0.50;
  public readonly ambientKind = 'snow' as const;
  public readonly ambientColorHex = '#ffffff';

  public loadState: SceneState = 'loading';
  public get environment(): THREE.Texture | undefined {
    return this.assets.environment;
  }

  private readonly assets = new SnowBackyardAssets();
  private readonly sunLight: THREE.DirectionalLight;
  private readonly grillLight: THREE.PointLight;
  private readonly blizzardUniform = { value: 0 };
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private disposed = false;

  // Shared architectural siding & metal materials
  private readonly sidingMat: THREE.MeshStandardMaterial;
  private readonly sidingPlankMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkIronMat: THREE.MeshStandardMaterial;

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;
    const sb = arena.snowBackyard!;

    // 1. Low Golden-Hour Winter Sunlight (long cool-blue snow shadows!) + Crisp Alpine Sky Bounce + Warm Firelight
    const hemi = new THREE.HemisphereLight(0xb8ddff, 0x6782a3, 0.56);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffdca4, 2.40);
    this.sunLight.position.set(cx - 640, 445, h * 0.44 + 280);
    this.sunLight.target.position.set(cx, 10, h * 0.50);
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

    // Warm indoor golden glow spilling out of the French patio doors & coach lanterns onto the North porch
    const porchWarm = new THREE.PointLight(0xffb454, 175, 480, 1.50);
    porchWarm.position.set(cx, 96, 94);
    this.root.add(porchWarm);

    for (const side of [-1, 1]) {
      const coach = new THREE.PointLight(0xffba5c, 110, 280, 1.55);
      coach.position.set(cx + side * 158, 98, 52);
      this.root.add(coach);

      // Warm post-lantern light at the south terminal end of each shoveled side terrace
      const postLamp = new THREE.PointLight(0xffb44d, 95, 250, 1.55);
      postLamp.position.set(side < 0 ? WALL_THICKNESS + 14 : w - WALL_THICKNESS - 14, 104, sb.sideDeckBottom);
      this.root.add(postLamp);
    }

    // Crackling warm amber charcoal firelight centered right over the outdoor melted-stone BBQ hearth!
    this.grillLight = new THREE.PointLight(0xff8c36, 220, sb.heatRadius * 2.5, 1.45);
    this.grillLight.position.set(sb.grillHeatPos.x, 78, sb.grillHeatPos.y - 10);
    this.root.add(this.grillLight);

    // 2. Shared Scanned PBR House Materials
    this.sidingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd6e1eb,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.16, 0.16),
        roughnessMap: this.assets.cedar.roughnessMap,
        roughness: 0.78,
      })
    );
    this.sidingPlankMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xc4d3e0,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.20, 0.20),
        roughnessMap: this.assets.cedar.roughnessMap,
        roughness: 0.80,
      })
    );
    this.trimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf6faff,
        normalMap: this.assets.cedar.normalMap,
        normalScale: new THREE.Vector2(0.12, 0.12),
        roughness: 0.56,
      })
    );
    this.stoneMat = this.track(
      new THREE.MeshStandardMaterial({
        ...this.assets.stone,
        color: 0xd2d6dc,
        roughness: 0.88,
      })
    );
    this.darkIronMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x262a31,
        roughness: 0.40,
        metalness: 0.70,
      })
    );

    const heartwoodTex = this.track(makeStumpTopTexture());
    const plaidTex = this.track(makeWinterPlaidTexture());
    const snowTile = makeSnowTileSet(505);
    this.track(snowTile.map);
    this.track(snowTile.bumpMap);
    this.track(snowTile.roughnessMap);

    // 3. Load Blender winter GLB, scanned PBR textures, and winter HDRI before building
    this.assets
      .load({
        heartwood: heartwoodTex,
        plaid: plaidTex,
        snowBump: snowTile.bumpMap,
      })
      .then(() => {
        if (this.disposed) return;
        this.build(arena, snowTile);
        this.loadState = 'ready';
      })
      .catch((error) => {
        if (this.disposed) return;
        this.loadState = 'failed';
        console.error('Could not load Snowy Backyard assets', error);
      });
  }

  private build(arena: ArenaMap, snowTile: ReturnType<typeof makeSnowTileSet>): void {
    const { width: w, height: h } = arena;
    const cx = w / 2;
    const sb = arena.snowBackyard!;

    // 1. Seamless Exterior Snowfield + Arena Snowfield (phase-aligned to snowTile -> ZERO rectangular seam!)
    const tileWorld = 360;
    const extW = w + 3400;
    const extH = h + 2600;
    const extMap = snowTile.map.clone();
    extMap.needsUpdate = true;
    extMap.repeat.set(extW / tileWorld, extH / tileWorld);
    extMap.offset.set(-1700 / tileWorld, 1 - (h + 1300) / tileWorld);
    const extBump = snowTile.bumpMap.clone();
    extBump.needsUpdate = true;
    extBump.repeat.set(extW / tileWorld, extH / tileWorld);
    extBump.offset.set(-1700 / tileWorld, 1 - (h + 1300) / tileWorld);
    const extRough = snowTile.roughnessMap.clone();
    extRough.needsUpdate = true;
    extRough.repeat.set(extW / tileWorld, extH / tileWorld);
    extRough.offset.set(-1700 / tileWorld, 1 - (h + 1300) / tileWorld);
    this.track(extMap);
    this.track(extBump);
    this.track(extRough);

    const extSnow = this.addMesh(
      this.root,
      this.track(new THREE.PlaneGeometry(extW, extH)),
      this.track(
        new THREE.MeshStandardMaterial({
          map: extMap,
          bumpMap: extBump,
          bumpScale: 2.8,
          roughnessMap: extRough,
          roughness: 0.96,
          metalness: 0.02,
        })
      ),
      cx,
      -0.35,
      h / 2,
      false,
      true
    );
    extSnow.rotation.x = -Math.PI / 2;

    const floorMaps = buildSnowArenaFloor(arena, snowTile);
    this.track(floorMaps.map);
    this.track(floorMaps.bumpMap);
    this.track(floorMaps.roughnessMap);
    const arenaFloor = this.addMesh(
      this.root,
      this.track(new THREE.PlaneGeometry(w, h)),
      this.track(
        new THREE.MeshStandardMaterial({
          map: floorMaps.map,
          bumpMap: floorMaps.bumpMap,
          bumpScale: 3.2,
          roughnessMap: floorMaps.roughnessMap,
          roughness: 0.96,
          metalness: 0.02,
        })
      ),
      cx,
      0,
      h / 2,
      false,
      true
    );
    arenaFloor.rotation.x = -Math.PI / 2;

    // 2. Scanned-PBR U-Shaped Dry Cedar Deck + Scanned-Stone Melted BBQ Hearth
    //    Both dynamically bury under seamless snowTile snow from 30s -> 90s via `blizzardUniform`.
    const deck = buildWinterDeckMesh(arena, this.assets, this.blizzardUniform, snowTile.map);
    for (const d of deck.disposables) this.track(d);
    this.root.add(deck.mesh);

    const hearth = buildMeltedHearthMesh(arena, this.assets, this.blizzardUniform, snowTile.map);
    for (const d of hearth.disposables) this.track(d);
    this.root.add(hearth.mesh);

    // 3. Sculpted 3D Half-Buried Bluestone Stepping Stones + Shoveled Deck-Corner Snow Berms
    this.buildSteppingStonesAndBerms(arena);

    // 4. Batched 3D Dormant Golden Winter Grass Tufts (single draw call)
    const grassGeo = this.track(buildWinterGrassGeometry(arena));
    const grassMat = this.track(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: 0.88,
      })
    );
    const grassMesh = new THREE.Mesh(grassGeo, grassMat);
    grassMesh.receiveShadow = true;
    this.root.add(grassMesh);

    // 5. Winter House Architecture + Cedar Privacy Fences + Exterior Winter Wonderland Wings
    this.buildWinterHouseFacade(w);
    this.buildWinterSideFences(w, h);
    this.buildExteriorWinterWings(w, h);

    // 6. All Sculpted Blender Gameplay Props matching exact footprints & surfaceHeights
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
          this.buildSnowStump(obs);
          break;
        case 'snow-picnic-table':
          this.buildSnowPicnicTable(obs);
          break;
        case 'snow-log-bench':
          this.buildSnowLogBench(obs);
          break;
      }
    }

    // Subtle warm point light inside each cut-stone garden lantern pillar
    for (const obs of arena.obstacles) {
      if (obs.prop !== 'frost-pillar') continue;
      const pl = new THREE.PointLight(0xffa634, 85, 220, 1.6);
      pl.position.set(obs.x + obs.w / 2, 92, obs.y + obs.h / 2);
      this.root.add(pl);
    }

    const dynamicNodes: THREE.Object3D[] = [
      ...this.swayNodes.map((s) => s.obj),
      this.grillLight,
    ];
    freezeStaticHierarchy(this.root, dynamicNodes);
    void sb;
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
    radius = 0
  ): THREE.Mesh {
    const geo =
      radius > 0
        ? this.track(new RoundedBoxGeometry(w, h, d, 2, radius))
        : this.track(new THREE.BoxGeometry(w, h, d));
    return this.addMesh(parent, geo, mat, x, y, z);
  }

  private buildSteppingStonesAndBerms(arena: ArenaMap): void {
    const { width: w } = arena;
    const cx = w / 2;
    const sb = arena.snowBackyard!;
    const side = WALL_THICKNESS;
    const leftInner = side + sb.sideDeckWidth;
    const rightInner = w - side - sb.sideDeckWidth;
    const gp = sb.grillHeatPos;
    const hr = sb.heatRadius;
    const northGap = gp.y - hr - sb.deckDepth;

    const stones: Array<[number, number, number, 'SnowFlagstoneA' | 'SnowFlagstoneB', number]> = [
      [cx - 22, sb.deckDepth + northGap * 0.28, -0.14, 'SnowFlagstoneA', 0.96],
      [cx + 26, sb.deckDepth + northGap * 0.56, 0.18, 'SnowFlagstoneB', 0.94],
      [cx - 12, sb.deckDepth + northGap * 0.82, -0.06, 'SnowFlagstoneA', 1.0],
      [cx - 18, gp.y + hr + 30, 0.12, 'SnowFlagstoneB', 0.94],
      [cx + 24, gp.y + hr + 56, -0.16, 'SnowFlagstoneA', 0.88],
    ];
    if (arena.size === 'large') {
      stones.push(
        [cx - hr - 54, gp.y - 12, 0.12, 'SnowFlagstoneB', 0.90],
        [cx - hr - 118, gp.y - 38, -0.18, 'SnowFlagstoneA', 0.84],
        [cx + hr + 54, gp.y - 12, -0.12, 'SnowFlagstoneB', 0.90],
        [cx + hr + 118, gp.y - 38, 0.18, 'SnowFlagstoneA', 0.84]
      );
    }
    for (const [sx, sz, rot, part, sc] of stones) {
      const st = this.assets.place(this.root, part, sx, 0.02, sz, sc, 0.72, sc, rot);
      st.traverse((n) => {
        if (n instanceof THREE.Mesh) n.castShadow = false;
      });
    }

    // Sculpted 3D shoveled snowbanks tucked right into the inner U-deck corners
    const berms: Array<[number, number, number, number, number, number]> = [
      [leftInner + 28, sb.deckDepth + 14, 1.0, 0.95, 0.95, 0.22],
      [leftInner + 14, sb.deckDepth + 44, 0.55, 0.82, 1.75, -0.12],
      [rightInner - 28, sb.deckDepth + 14, 1.0, 0.95, 0.95, -0.22],
      [rightInner - 14, sb.deckDepth + 44, 0.55, 0.82, 1.75, 0.12],
      [leftInner + 12, sb.sideDeckBottom - 10, 0.68, 0.85, 1.15, 0.4],
      [rightInner - 12, sb.sideDeckBottom - 10, 0.68, 0.85, 1.15, -0.4],
      [side + 22, sb.sideDeckBottom + 14, 0.82, 0.78, 0.85, 0.1],
      [w - side - 22, sb.sideDeckBottom + 14, 0.82, 0.78, 0.85, -0.1],
    ];
    for (const [bx, bz, sx, sy, sz, ry] of berms) {
      this.assets.place(this.root, 'SnowBerm', bx, 0.0, bz, sx, sy, sz, ry);
    }
  }

  private buildWinterHouseFacade(w: number): void {
    const g = new THREE.Group();
    const wallH = 158;
    const cx = w / 2;

    // Stone house foundation plinth
    this.addBox(g, w + 96, 17, WALL_THICKNESS + 8, this.stoneMat, cx, 8.5, WALL_THICKNESS / 2 + 2, 2);

    // Slate-blue winter clapboard siding with overlapping beveled planks
    this.addBox(g, w + 92, wallH - 15, WALL_THICKNESS, this.sidingMat, cx, 15 + (wallH - 15) / 2, WALL_THICKNESS / 2);
    for (let y = 23; y < wallH - 8; y += 14.5) {
      const plank = this.addBox(g, w + 88, 12.2, 3.6, this.sidingPlankMat, cx, y, WALL_THICKNESS + 1.2);
      plank.rotation.x = 0.095;
    }

    // Crisp white corner pilasters & horizontal frieze board
    for (const ex of [-34, w + 34]) {
      this.addBox(g, 20, wallH + 2, WALL_THICKNESS + 8, this.trimMat, ex, wallH / 2, WALL_THICKNESS / 2 + 2, 1.2);
    }
    this.addBox(g, w + 114, 11, 9, this.trimMat, cx, wallH - 3, WALL_THICKNESS + 18, 1);

    // Snow-laden slate Blender roof sections with icicles + centered snow-capped Craftsman porch gable!
    const roofSpan = w + 136;
    const roofSegs = Math.max(6, Math.round(roofSpan / 220));
    const roofStep = roofSpan / roofSegs;
    for (let i = 0; i < roofSegs; i++) {
      const rx = -68 + (i + 0.5) * roofStep;
      this.assets.place(g, 'SnowRoofSection', rx, wallH, WALL_THICKNESS - 18, roofStep / 240, 1, 1);
    }
    this.assets.place(g, 'SnowPorchGable', cx, wallH + 3, WALL_THICKNESS - 6);

    // Corner wrought-iron downspouts
    for (const ex of [-20, w + 20]) {
      this.addBox(g, 5.5, wallH - 8, 5.5, this.darkIronMat, ex, (wallH - 8) / 2 + 4, WALL_THICKNESS + 7, 1);
    }

    // Glowing French Patio Doors with pine wreath & red bow
    this.assets.place(g, 'WinterPatioDoor', cx, 0, WALL_THICKNESS + 1.5);

    // Warm wrought-iron coach lanterns flanking the patio door
    for (const side of [-1, 1]) {
      this.assets.place(g, 'WinterLantern', cx + side * 158, 98, WALL_THICKNESS + 2);
    }

    // Glowing side windows with forest shutters, snow sills & evergreen holly boxes
    for (const wx of [cx - 332, cx + 332]) {
      if (wx < 155 || wx > w - 155) continue;
      this.assets.place(g, 'WinterWindow', wx, 88, WALL_THICKNESS + 1.5);
    }

    // Warm Edison Festoon String Lights twinkling beneath the snow-covered eaves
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

  private buildWinterSideFences(w: number, h: number): void {
    const openY = h * (this.arena.wallFraction ?? SNOW_BACKYARD_WALL_FRACTION);
    const g = new THREE.Group();
    const span = openY - WALL_THICKNESS;
    const segs = Math.max(2, Math.round(span / 100));
    const step = span / segs;

    for (const side of [0, 1]) {
      const x = side === 0 ? WALL_THICKNESS / 2 : w - WALL_THICKNESS / 2;
      for (let i = 0; i < segs; i++) {
        const z = WALL_THICKNESS + (i + 0.5) * step;
        this.assets.place(g, 'WinterFenceSection', x, 0, z, step / 100, 1, 1, Math.PI / 2);
      }
      this.assets.place(g, 'WinterFencePost', x, 0, WALL_THICKNESS + span * 0.34);
      this.assets.place(g, 'WinterFencePost', x, 0, WALL_THICKNESS + span * 0.68);
      this.assets.place(g, 'WinterLanternPost', x, 0, openY);
    }

    this.root.add(g);
  }

  private buildExteriorWinterWings(w: number, h: number): void {
    const g = new THREE.Group();
    const wingLen = 400;
    const segs = 4;
    const step = wingLen / segs;

    for (const side of [-1, 1]) {
      const startX = side < 0 ? -wingLen : w;
      for (let i = 0; i < segs; i++) {
        const sx = startX + (i + 0.5) * step;
        this.assets.place(g, 'WinterFenceSection', sx, 0, WALL_THICKNESS / 2, step / 100, 1, 1, 0);
      }
      this.assets.place(g, 'WinterFencePost', side < 0 ? -200 : w + 200, 0, WALL_THICKNESS / 2);
      this.assets.place(g, 'WinterFencePost', side < 0 ? -396 : w + 396, 0, WALL_THICKNESS / 2);

      // Exterior snow-laden alpine blue spruce trees framing 16:9 margins
      for (const [px, pz, sc, ph] of [
        [side < 0 ? -162 : w + 162, h * 0.26, 1.18, side < 0 ? 0.4 : 2.1],
        [side < 0 ? -258 : w + 258, h * 0.58, 1.05, side < 0 ? 1.5 : 3.2],
        [side < 0 ? -270 : w + 270, -28, 1.10, side < 0 ? 2.4 : 0.9],
      ] as const) {
        this.placeSpruceAt(g, px, pz, sc, ph);
      }

      // Exterior stacked firewood shelter beside the fence
      this.assets.place(g, 'FirewoodShelter', side < 0 ? -128 : w + 128, 0, h * 0.44);

      // Cozy sculpted winter snowman visible in the exterior margins facing gently toward the yard
      this.assets.place(
        g,
        'Snowman',
        side < 0 ? -96 : w + 96,
        0,
        h * 0.72,
        1,
        1,
        1,
        side < 0 ? 0.58 : -0.58
      );

      // Frosted boulders & winterberry holly shrubs framing the lower snowscape
      this.assets.place(g, 'FrostedBoulder', side < 0 ? -92 : w + 92, 0, h * 0.90, 1.05, 1, 1.05, side * 0.6);
      this.assets.place(g, 'WinterShrub', side < 0 ? -156 : w + 156, 0, h * 0.88, 1.15, 1.15, 1.15, side * 0.9);
      this.assets.place(g, 'WinterShrub', side < 0 ? -94 : w + 94, 0, 74, 0.92, 0.92, 0.92, side * 1.4);
    }

    this.root.add(g);
  }

  private placeSpruceAt(parent: THREE.Object3D, x: number, z: number, scale: number, phase: number): void {
    const tg = new THREE.Group();
    tg.position.set(x, 0, z);
    tg.scale.setScalar(scale);
    this.assets.place(tg, 'WinterPineTrunk', 0, 0, 0, 1, 1, 1, phase);
    const crown = this.assets.place(tg, 'WinterPineCrown', 0, 0, 0, 1, 1, 1, phase);
    this.swayNodes.push({ obj: crown, baseRotX: 0, baseRotZ: 0, amp: 0.016, speed: 1.25, phase });
    parent.add(tg);
  }

  private buildSnowPine(obs: RectObstacle): void {
    this.placeSpruceAt(this.root, obs.x + obs.w / 2, obs.y + obs.h / 2, obs.w / 96, 0.3);
  }

  private buildWinterShed(obs: RectObstacle): void {
    this.assets.place(
      this.root,
      'WinterShed',
      obs.x + obs.w / 2,
      0,
      obs.y + obs.h / 2,
      obs.w / 104,
      1,
      obs.h / 84
    );
  }

  private buildPorchBench(obs: RectObstacle): void {
    const topScale = (obs.surfaceHeight ?? 34) / 34;
    this.assets.place(
      this.root,
      'PorchBench',
      obs.x + obs.w / 2,
      0,
      obs.y + obs.h / 2,
      obs.w / 132,
      topScale,
      obs.h / 52
    );
  }

  private buildSnowTrellis(obs: RectObstacle): void {
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);
    this.assets.place(g, 'SnowTrellis', 0, 0, 0, obs.w / 98, 1, obs.h / 28);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 98);
  }

  private buildFrostLanternPillar(obs: RectObstacle): void {
    const g = new THREE.Group();
    g.position.set(obs.x + obs.w / 2, 0, obs.y + obs.h / 2);
    this.assets.place(g, 'FrostLanternPillar', 0, 0, 0, obs.w / 58, 1, obs.h / 58);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, 124);
  }

  private buildSnowStump(obs: RectObstacle): void {
    const topScale = (obs.surfaceHeight ?? 32) / 32;
    this.assets.place(
      this.root,
      'SnowStump',
      obs.x + obs.w / 2,
      0,
      obs.y + obs.h / 2,
      obs.w / 84,
      topScale,
      obs.h / 84,
      obs.x * 0.015
    );
  }

  private buildSnowPicnicTable(obs: RectObstacle): void {
    const topScale = (obs.surfaceHeight ?? 42) / 42;
    this.assets.place(
      this.root,
      'SnowPicnicTable',
      obs.x + obs.w / 2,
      0,
      obs.y + obs.h / 2,
      obs.w / 216,
      topScale,
      obs.h / 102
    );
  }

  private buildSnowLogBench(obs: RectObstacle): void {
    const topScale = (obs.surfaceHeight ?? 34) / 34;
    this.assets.place(
      this.root,
      'SnowLogBench',
      obs.x + obs.w / 2,
      0,
      obs.y + obs.h / 2,
      obs.w / 76,
      topScale,
      obs.h / 160
    );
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
    const blizzardU = engine ? snowBlizzardProgress(engine.simTime) : 0;
    this.blizzardUniform.value = blizzardU;
    const windScale = 1 + blizzardU * 1.85;
    for (const n of this.swayNodes) {
      n.obj.rotation.x = n.baseRotX + Math.sin(time * n.speed * (1 + blizzardU * 0.5) + n.phase) * n.amp * windScale;
      n.obj.rotation.z = n.baseRotZ + Math.cos(time * (n.speed * 0.82) * (1 + blizzardU * 0.5) + n.phase) * n.amp * 0.85 * windScale;
    }
    if (this.assets.lanternGlowMat) {
      this.assets.lanternGlowMat.emissiveIntensity = 1.65 + Math.sin(time * 3.6) * 0.16;
    }
    // Charcoal hearth fire dims gradually from 30s -> 90s as the blizzard shrinks the warm circle
    const grillFade = Math.max(0.2, 1 - blizzardU * 0.75);
    this.grillLight.intensity = (215 + Math.sin(time * 7.5) * 18 + Math.sin(time * 13.1) * 9) * grillFade;
    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.disposed = true;
    this.occlusionFader.dispose();
    this.assets.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
