import { ArenaMap, RectObstacle } from '../types';
import { ArenaTheme } from './themes';
import {
  SKEW,
  TILT,
  View,
  hashString,
  mixColor,
  mulberry32,
  obstacleHeight,
  obstacleRole,
  shade,
} from './view';

type Ctx = CanvasRenderingContext2D;
type Rng = () => number;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas context unavailable');
  return [c, g];
}

/** Wall tops sit at projected y = -northWallHeight; the backdrop lives above it. */
const BACK_WALL_TOP = -34;

// ---------------------------------------------------------------------------
// Background: backdrop scenery + floor + baked static shadows
// ---------------------------------------------------------------------------

export function buildBackground(
  theme: ArenaTheme,
  arena: ArenaMap,
  view: View
): HTMLCanvasElement {
  const [c, g] = makeCanvas(view.cw, view.ch);
  const rng = mulberry32(hashString(arena.id));

  const sky = g.createLinearGradient(0, 0, 0, view.ch);
  sky.addColorStop(0, theme.skyTop);
  sky.addColorStop(1, theme.skyBottom);
  g.fillStyle = sky;
  g.fillRect(0, 0, view.cw, view.ch);

  // Projected space for backdrop scenery
  g.setTransform(view.s, 0, 0, view.s, view.ox, view.oy);
  switch (theme.backdrop) {
    case 'livingroom':
      drawLivingRoomBackdrop(g, theme, arena, view, rng);
      break;
    case 'kitchen':
      drawKitchenBackdrop(g, theme, arena, view, rng);
      break;
    case 'bedroom':
      drawBedroomBackdrop(g, theme, arena, view, rng);
      break;
    case 'backyard':
      drawBackyardBackdrop(g, arena, view, rng);
      break;
    case 'laundry':
      drawLaundryBackdrop(g, theme, arena, view, rng);
      break;
    default:
      drawSeaBackdrop(g, arena, view, rng);
  }

  // Floor plane space (world x/y, squashed by TILT)
  g.setTransform(view.s, 0, 0, view.s * TILT, view.ox, view.oy);
  g.save();
  g.beginPath();
  g.rect(0, 0, arena.width, arena.height);
  g.clip();
  switch (theme.floorStyle) {
    case 'hardwood':
      drawHardwoodFloor(g, theme, arena, rng);
      break;
    case 'checker':
      drawCheckerFloor(g, theme, arena, rng);
      break;
    case 'carpet':
      drawCarpetFloor(g, theme, arena, rng);
      break;
    case 'snow':
      drawSnowFloor(g, theme, arena, rng);
      break;
    case 'tile':
      drawTileFloor(g, theme, arena, rng);
      break;
    default:
      drawDockFloor(g, theme, arena, rng);
  }
  drawFloorLighting(g, theme, arena);
  drawObstacleShadows(g, theme, arena, view);
  g.restore();

  return c;
}

// --- Shared indoor scenery helpers -----------------------------------------

/** Floor visible outside the arena walls (left, right and bottom margins). */
function fillRoomMargins(g: Ctx, t: ArenaTheme, v: View): void {
  g.fillStyle = shade(t.floorBase, -0.38);
  g.fillRect(v.px0 - 10, BACK_WALL_TOP, v.px1 - v.px0 + 20, v.py1 - BACK_WALL_TOP + 10);
}

/** Upper room wall behind the north wall, with soft vertical wallpaper stripes. */
function fillUpperWall(
  g: Ctx,
  v: View,
  top: number,
  light: string,
  dark: string,
  stripe: string | null,
  stripeW = 18
): void {
  const grad = g.createLinearGradient(0, top, 0, BACK_WALL_TOP);
  grad.addColorStop(0, dark);
  grad.addColorStop(1, light);
  g.fillStyle = grad;
  g.fillRect(v.px0 - 10, top, v.px1 - v.px0 + 20, BACK_WALL_TOP + 4 - top);
  if (stripe) {
    g.fillStyle = stripe;
    for (let x = Math.floor((v.px0 - 10) / (stripeW * 2)) * stripeW * 2; x < v.px1 + 10; x += stripeW * 2) {
      g.fillRect(x, top, stripeW, BACK_WALL_TOP + 4 - top);
    }
  }
}

interface WindowStyle {
  sky: 'day' | 'night' | 'snow';
  frame: string;
  curtain: string | null;
  curtainDark?: string;
}

/** A sash window with a view outside, optional curtains, and a sill. */
function drawWindow(g: Ctx, x: number, y: number, w: number, h: number, s: WindowStyle, rng: Rng): void {
  // Outside view
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const outside = g.createLinearGradient(0, y, 0, y + h);
  if (s.sky === 'night') {
    outside.addColorStop(0, '#0d1033');
    outside.addColorStop(1, '#2b2a6b');
  } else if (s.sky === 'snow') {
    outside.addColorStop(0, '#9cc3e6');
    outside.addColorStop(1, '#e6f1fa');
  } else {
    outside.addColorStop(0, '#5bb8f0');
    outside.addColorStop(1, '#bfe6ff');
  }
  g.fillStyle = outside;
  g.fillRect(x, y, w, h);
  if (s.sky === 'night') {
    for (let i = 0; i < 26; i++) {
      const sx = x + rng() * w;
      const sy = y + rng() * h * 0.85;
      const r = 0.4 + rng() * 0.9;
      g.fillStyle = `rgba(255, 250, 220, ${0.5 + rng() * 0.5})`;
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fill();
    }
    // Crescent moon
    const mx = x + w * 0.68;
    const my = y + h * 0.3;
    const mr = Math.min(w, h) * 0.16;
    const halo = g.createRadialGradient(mx, my, 0, mx, my, mr * 3);
    halo.addColorStop(0, 'rgba(255, 245, 200, 0.45)');
    halo.addColorStop(1, 'rgba(255, 245, 200, 0)');
    g.fillStyle = halo;
    g.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    g.fillStyle = '#fff3c2';
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1a1a4c';
    g.beginPath();
    g.arc(mx + mr * 0.45, my - mr * 0.25, mr * 0.88, 0, Math.PI * 2);
    g.fill();
  } else {
    // Puffy clouds
    for (let i = 0; i < 3; i++) {
      const cx = x + w * (0.15 + rng() * 0.7);
      const cy = y + h * (0.15 + rng() * 0.3);
      g.fillStyle = 'rgba(255,255,255,0.9)';
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.arc(cx + (k - 1.5) * 5, cy + (k % 2) * -2.5, 4 + rng() * 2.5, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Leafy tree tops or snowy rooftops along the bottom of the view
    if (s.sky === 'snow') {
      g.fillStyle = '#f4f8fc';
      g.fillRect(x, y + h * 0.78, w, h * 0.22);
    } else {
      for (let i = 0; i < 7; i++) {
        const tx = x + (i / 6) * w + (rng() - 0.5) * 8;
        const tr = 7 + rng() * 6;
        g.fillStyle = i % 2 === 0 ? '#5fb85a' : '#4aa24a';
        g.beginPath();
        g.arc(tx, y + h - tr * 0.4, tr, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // Glass sheen
  const sheen = g.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(0.4, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(x, y, w, h);
  g.restore();

  // Frame and muntins
  g.strokeStyle = s.frame;
  g.lineWidth = 3;
  g.strokeRect(x, y, w, h);
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(x + w / 2, y);
  g.lineTo(x + w / 2, y + h);
  g.moveTo(x, y + h / 2);
  g.lineTo(x + w, y + h / 2);
  g.stroke();
  // Sill
  g.fillStyle = s.frame;
  g.fillRect(x - 4, y + h, w + 8, 3);
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(x - 4, y + h + 3, w + 8, 1.5);

  // Curtains gathered at both sides
  if (s.curtain) {
    const dark = s.curtainDark ?? shade(s.curtain, -0.25);
    for (const side of [-1, 1]) {
      const cx = side < 0 ? x - 3 : x + w + 3;
      const cw = Math.max(8, w * 0.2);
      const grad = g.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
      grad.addColorStop(0, dark);
      grad.addColorStop(0.35, s.curtain);
      grad.addColorStop(0.65, dark);
      grad.addColorStop(1, s.curtain);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(cx - cw / 2, y - 5);
      g.lineTo(cx + cw / 2, y - 5);
      g.quadraticCurveTo(cx + cw * 0.15 * side, y + h * 0.55, cx + cw / 2, y + h + 6);
      g.lineTo(cx - cw / 2, y + h + 6);
      g.quadraticCurveTo(cx - cw * 0.15 * side, y + h * 0.55, cx - cw / 2, y - 5);
      g.fill();
      // Tie-back
      g.fillStyle = shade(s.curtain, 0.35);
      g.fillRect(cx - cw / 2, y + h * 0.55, cw, 2);
    }
    // Curtain rod
    g.fillStyle = '#b8894f';
    g.fillRect(x - w * 0.3, y - 7, w * 1.6, 2.2);
    g.beginPath();
    g.arc(x - w * 0.3, y - 5.9, 2.2, 0, Math.PI * 2);
    g.arc(x + w * 1.3, y - 5.9, 2.2, 0, Math.PI * 2);
    g.fill();
  }
}

/** Little picture frame on the wall with simple cute art inside. */
function drawFrame(
  g: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  frame: string,
  art: 'fish' | 'yarn' | 'paw' | 'mouse',
  bg: string
): void {
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x + 1.5, y + 2, w, h);
  g.fillStyle = frame;
  g.fillRect(x, y, w, h);
  g.fillStyle = bg;
  g.fillRect(x + 2.5, y + 2.5, w - 5, h - 5);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const s = Math.min(w, h) * 0.3;
  if (art === 'fish') {
    g.fillStyle = '#ff8f5a';
    g.beginPath();
    g.ellipse(cx - s * 0.2, cy, s, s * 0.55, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(cx + s * 0.6, cy);
    g.lineTo(cx + s * 1.25, cy - s * 0.5);
    g.lineTo(cx + s * 1.25, cy + s * 0.5);
    g.closePath();
    g.fill();
    g.fillStyle = '#2b2233';
    g.beginPath();
    g.arc(cx - s * 0.75, cy - s * 0.1, s * 0.12, 0, Math.PI * 2);
    g.fill();
  } else if (art === 'yarn') {
    g.fillStyle = '#ff6f91';
    g.beginPath();
    g.arc(cx, cy, s, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 0.8;
    for (let k = -2; k <= 2; k++) {
      g.beginPath();
      g.ellipse(cx, cy, s * 0.95, s * (0.25 + Math.abs(k) * 0.15), k * 0.5, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = '#ff6f91';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx + s * 0.8, cy + s * 0.6);
    g.quadraticCurveTo(cx + s * 1.4, cy + s * 1.2, cx + s * 0.6, cy + s * 1.4);
    g.stroke();
  } else if (art === 'paw') {
    drawPawPrint(g, cx, cy, s * 1.1, '#3c3352');
  } else {
    // Toy mouse
    g.fillStyle = '#b9b2c9';
    g.beginPath();
    g.ellipse(cx, cy + s * 0.1, s, s * 0.6, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffb3c4';
    g.beginPath();
    g.arc(cx - s * 0.5, cy - s * 0.45, s * 0.32, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8e86a3';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx + s, cy + s * 0.1);
    g.quadraticCurveTo(cx + s * 1.5, cy - s * 0.6, cx + s * 1.3, cy - s);
    g.stroke();
  }
}

/** Four toe beans + a heart-shaped main pad. */
function drawPawPrint(g: Ctx, x: number, y: number, s: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y + s * 0.28, s * 0.42, s * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  const toes: [number, number][] = [
    [-0.48, -0.12],
    [-0.18, -0.42],
    [0.18, -0.42],
    [0.48, -0.12],
  ];
  for (const [tx, ty] of toes) {
    g.beginPath();
    g.ellipse(x + tx * s, y + ty * s, s * 0.15, s * 0.19, tx * 0.6, 0, Math.PI * 2);
    g.fill();
  }
}

function drawPottedPlant(g: Ctx, x: number, baseY: number, h: number, pot: string, rng: Rng): void {
  const pw = h * 0.42;
  // Leaves first so the pot overlaps their stems
  for (let i = 0; i < 7; i++) {
    const ang = -Math.PI / 2 + (i - 3) * 0.32 + (rng() - 0.5) * 0.2;
    const len = h * (0.55 + rng() * 0.35);
    const lx = x + Math.cos(ang) * len * 0.5;
    const ly = baseY - h * 0.4 + Math.sin(ang) * len * 0.5;
    g.save();
    g.translate(lx, ly);
    g.rotate(ang);
    const leaf = g.createLinearGradient(-len / 2, 0, len / 2, 0);
    leaf.addColorStop(0, '#2f8f4e');
    leaf.addColorStop(1, '#6ccf6a');
    g.fillStyle = leaf;
    g.beginPath();
    g.ellipse(0, 0, len / 2, len * 0.17, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(20, 70, 35, 0.5)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.lineTo(len / 2, 0);
    g.stroke();
    g.restore();
  }
  const potGrad = g.createLinearGradient(x - pw / 2, 0, x + pw / 2, 0);
  potGrad.addColorStop(0, shade(pot, 0.25));
  potGrad.addColorStop(1, shade(pot, -0.25));
  g.fillStyle = potGrad;
  g.beginPath();
  g.moveTo(x - pw / 2, baseY - h * 0.42);
  g.lineTo(x + pw / 2, baseY - h * 0.42);
  g.lineTo(x + pw * 0.38, baseY);
  g.lineTo(x - pw * 0.38, baseY);
  g.closePath();
  g.fill();
  g.fillStyle = shade(pot, 0.1);
  g.fillRect(x - pw / 2 - 1, baseY - h * 0.45, pw + 2, h * 0.08);
}

function drawShelf(g: Ctx, x: number, y: number, w: number, wood: string): void {
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.fillRect(x + 1, y + 3, w, 2.5);
  g.fillStyle = wood;
  g.fillRect(x, y, w, 3);
  g.fillStyle = shade(wood, 0.25);
  g.fillRect(x, y, w, 0.8);
}

function drawBooks(g: Ctx, x: number, baseY: number, count: number, rng: Rng): void {
  const colors = ['#ff6b6b', '#4ecdc4', '#ffd166', '#7b6cf6', '#ff9f68', '#5fb85a'];
  let bx = x;
  for (let i = 0; i < count; i++) {
    const bw = 2.6 + rng() * 1.6;
    const bh = 9 + rng() * 5;
    g.fillStyle = colors[Math.floor(rng() * colors.length)];
    g.fillRect(bx, baseY - bh, bw, bh);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(bx + 0.5, baseY - bh + 2, bw - 1, 0.8);
    bx += bw + 0.4;
  }
}

/** Places backdrop features evenly across the visible strip above the north wall. */
function backdropSlots(v: View, arena: ArenaMap, count: number): number[] {
  const x0 = Math.max(v.px0 + 30, -10);
  const x1 = Math.min(v.px1 - 30, arena.width + 10);
  return Array.from({ length: count }, (_, i) => x0 + ((i + 0.5) / count) * (x1 - x0));
}

// --- Backdrops --------------------------------------------------------------

function drawLivingRoomBackdrop(g: Ctx, t: ArenaTheme, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  fillRoomMargins(g, t, v);
  fillUpperWall(g, v, top, '#fbe9d0', '#f3d6b3', 'rgba(255, 255, 255, 0.22)', 14);
  const room = BACK_WALL_TOP - top;
  const winH = Math.min(58, room - 16);
  const winW = winH * 1.25;
  const slots = backdropSlots(v, arena, 6);

  // Two big sunny windows
  for (const k of [1, 4]) {
    drawWindow(g, slots[k] - winW / 2, BACK_WALL_TOP - winH - 8, winW, winH, {
      sky: 'day',
      frame: '#ffffff',
      curtain: '#ff8a80',
      curtainDark: '#e5605a',
    }, rng);
  }
  // Picture frames gallery
  const fh = Math.min(22, room * 0.36);
  drawFrame(g, slots[0] - fh * 0.6, BACK_WALL_TOP - fh - 22, fh * 1.2, fh, '#c08a4f', 'fish', '#d9f2ff');
  drawFrame(g, slots[2] - fh * 0.45, BACK_WALL_TOP - fh * 2 - 10, fh * 0.9, fh * 1.1, '#2f2f3a', 'paw', '#fff1d6');
  drawFrame(g, slots[3] - fh * 0.5, BACK_WALL_TOP - fh - 20, fh, fh, '#c08a4f', 'yarn', '#fff7e6');
  // Floating shelf with books and a plant
  const shelfY = BACK_WALL_TOP - 12;
  drawShelf(g, slots[5] - 34, shelfY, 68, '#a66c3a');
  drawBooks(g, slots[5] - 30, shelfY, 9, rng);
  drawPottedPlant(g, slots[5] + 18, shelfY, 26, '#f2a65a', rng);
  drawShelf(g, slots[2] - 30, BACK_WALL_TOP - 8, 60, '#a66c3a');
  drawPottedPlant(g, slots[2] - 14, BACK_WALL_TOP - 8, 20, '#7fc8e6', rng);
  drawBooks(g, slots[2] + 2, BACK_WALL_TOP - 8, 7, rng);
}

function drawKitchenBackdrop(g: Ctx, t: ArenaTheme, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  fillRoomMargins(g, t, v);
  fillUpperWall(g, v, top, '#fffaf2', '#f4ecdf', null);
  const room = BACK_WALL_TOP - top;

  // Subway-tile backsplash on the lower half
  const tileTop = BACK_WALL_TOP - Math.min(30, room * 0.5);
  g.fillStyle = '#ffffff';
  g.fillRect(v.px0 - 10, tileTop, v.px1 - v.px0 + 20, BACK_WALL_TOP + 4 - tileTop);
  g.strokeStyle = 'rgba(143, 211, 199, 0.55)';
  g.lineWidth = 0.6;
  for (let y = tileTop, row = 0; y < BACK_WALL_TOP + 4; y += 5, row++) {
    g.beginPath();
    g.moveTo(v.px0 - 10, y);
    g.lineTo(v.px1 + 10, y);
    for (let x = v.px0 - 10 + (row % 2) * 5; x < v.px1 + 10; x += 10) {
      g.moveTo(x, y);
      g.lineTo(x, y + 5);
    }
    g.stroke();
  }

  // Upper cabinets along the top
  const cabH = Math.min(30, Math.max(12, room - 36));
  const cabY = top + 2;
  const doorW = 46;
  for (let x = Math.floor((v.px0 - 10) / doorW) * doorW; x < v.px1 + 10; x += doorW) {
    g.fillStyle = t.furnitureMain;
    g.fillRect(x + 1, cabY, doorW - 2, cabH);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(x + 5, cabY + 4, doorW - 10, cabH - 8);
    g.fillStyle = t.furnitureDark;
    g.fillRect(x + 1, cabY + cabH - 2, doorW - 2, 2);
    g.fillStyle = t.furnitureAccent;
    g.beginPath();
    g.arc(x + doorW - 8, cabY + cabH - 7, 1.6, 0, Math.PI * 2);
    g.fill();
  }

  // Window with café curtains over the sink
  const slots = backdropSlots(v, arena, 5);
  const winH = Math.min(36, tileTop - cabY - cabH - 4 + 22);
  if (winH > 12) {
    drawWindow(g, slots[2] - winH * 0.8, BACK_WALL_TOP - winH - 6, winH * 1.6, winH, {
      sky: 'day',
      frame: '#ffffff',
      curtain: '#ffb3b3',
    }, rng);
  }
  // Hanging utensils, a wall clock and a fruit-print towel
  const railY = tileTop + 3;
  g.fillStyle = '#c9a36a';
  g.fillRect(slots[0] - 26, railY, 52, 1.6);
  const utensil = ['#d8dde3', '#c97b4a', '#d8dde3', '#7ec4b7'];
  utensil.forEach((col, i) => {
    const ux = slots[0] - 18 + i * 12;
    g.strokeStyle = col;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(ux, railY + 1);
    g.lineTo(ux, railY + 14);
    g.stroke();
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(ux, railY + 17, 3, 4, 0, 0, Math.PI * 2);
    g.fill();
  });
  // Round wall clock with cat ears
  const ckX = slots[4];
  const ckY = tileTop - 4 - Math.min(10, room * 0.1);
  const ckR = 8;
  if (ckY - ckR > top) {
    g.fillStyle = '#2f2f3a';
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(ckX + side * 3, ckY - ckR + 1);
      g.lineTo(ckX + side * 8.5, ckY - ckR - 5);
      g.lineTo(ckX + side * 8, ckY - 2);
      g.closePath();
      g.fill();
    }
    g.beginPath();
    g.arc(ckX, ckY, ckR, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fffaf0';
    g.beginPath();
    g.arc(ckX, ckY, ckR - 1.6, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2f2f3a';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(ckX, ckY);
    g.lineTo(ckX, ckY - 4.5);
    g.moveTo(ckX, ckY);
    g.lineTo(ckX + 3.2, ckY + 1.2);
    g.stroke();
  }
  drawPottedPlant(g, slots[1], BACK_WALL_TOP - 4, 20, '#f2c14e', rng);
  drawPottedPlant(g, slots[3], BACK_WALL_TOP - 4, 16, '#ff8fab', rng);
}

function drawBedroomBackdrop(g: Ctx, t: ArenaTheme, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  fillRoomMargins(g, t, v);
  fillUpperWall(g, v, top, '#3d3580', '#2a2463', null);
  // Tiny printed stars on the wallpaper
  for (let i = 0; i < 160; i++) {
    const x = v.px0 + rng() * (v.px1 - v.px0);
    const y = top + rng() * (BACK_WALL_TOP - top);
    g.fillStyle = `rgba(255, 236, 170, ${0.18 + rng() * 0.25})`;
    drawStarShape(g, x, y, 1.2 + rng() * 1.3);
  }
  const room = BACK_WALL_TOP - top;
  const slots = backdropSlots(v, arena, 5);
  const winH = Math.min(56, room - 14);
  const winW = winH * 1.1;
  drawWindow(g, slots[2] - winW / 2, BACK_WALL_TOP - winH - 8, winW, winH, {
    sky: 'night',
    frame: '#e8e2ff',
    curtain: '#9c8cf0',
    curtainDark: '#6e5fd0',
  }, rng);
  drawFrame(g, slots[0] - 11, BACK_WALL_TOP - 34, 22, 18, '#e8c07a', 'mouse', '#ffe9f3');
  drawFrame(g, slots[4] - 9, BACK_WALL_TOP - 36, 18, 22, '#e8c07a', 'paw', '#dff4ff');

  // Fairy lights strung along the wall in gentle swags
  const lightY = top + Math.min(16, room * 0.25);
  const bulbColors = ['#ffe08a', '#ff9ccf', '#9cf0ff', '#b6ff9c'];
  g.strokeStyle = 'rgba(30, 25, 60, 0.8)';
  g.lineWidth = 0.7;
  const swag = 70;
  for (let x = v.px0 - 10; x < v.px1 + 10; x += swag) {
    g.beginPath();
    g.moveTo(x, lightY);
    g.quadraticCurveTo(x + swag / 2, lightY + 12, x + swag, lightY);
    g.stroke();
    for (let k = 1; k < 6; k++) {
      const u = k / 6;
      const bx = x + u * swag;
      const by = lightY + 2 * u * (1 - u) * 12 * 1.0 + 2;
      const col = bulbColors[(Math.floor(x / swag) + k) % bulbColors.length];
      const glow = g.createRadialGradient(bx, by, 0, bx, by, 7);
      glow.addColorStop(0, col);
      glow.addColorStop(0.3, rgbaHex(col, 0.45));
      glow.addColorStop(1, rgbaHex(col, 0));
      g.fillStyle = glow;
      g.beginPath();
      g.arc(bx, by, 7, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function drawBackyardBackdrop(g: Ctx, arena: ArenaMap, v: View, rng: Rng): void {
  drawSnowBackdrop(g, arena, v, rng);
  // A cozy cottage peeking over the fence with warm windows
  const room = BACK_WALL_TOP - (v.py0 - 10);
  const hh = Math.min(46, room - 6);
  const hx = arena.width * 0.22;
  const baseY = BACK_WALL_TOP + 2;
  const hw = hh * 1.6;
  g.fillStyle = '#e8a87c';
  g.fillRect(hx - hw / 2, baseY - hh * 0.6, hw, hh * 0.6);
  g.fillStyle = '#b5523b';
  g.beginPath();
  g.moveTo(hx - hw / 2 - 6, baseY - hh * 0.58);
  g.lineTo(hx, baseY - hh);
  g.lineTo(hx + hw / 2 + 6, baseY - hh * 0.58);
  g.closePath();
  g.fill();
  // Snow on the roof
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(hx - hw / 2 - 6, baseY - hh * 0.58);
  g.lineTo(hx, baseY - hh - 1.5);
  g.lineTo(hx + hw / 2 + 6, baseY - hh * 0.58);
  g.quadraticCurveTo(hx + hw / 4, baseY - hh * 0.7, hx, baseY - hh * 0.86);
  g.quadraticCurveTo(hx - hw / 4, baseY - hh * 0.7, hx - hw / 2 - 6, baseY - hh * 0.58);
  g.fill();
  for (const wx of [-0.25, 0.25]) {
    const glow = g.createRadialGradient(hx + wx * hw, baseY - hh * 0.32, 0, hx + wx * hw, baseY - hh * 0.32, 12);
    glow.addColorStop(0, 'rgba(255, 210, 120, 0.9)');
    glow.addColorStop(1, 'rgba(255, 210, 120, 0)');
    g.fillStyle = glow;
    g.fillRect(hx + wx * hw - 12, baseY - hh * 0.32 - 12, 24, 24);
    g.fillStyle = '#ffd98a';
    g.fillRect(hx + wx * hw - 5, baseY - hh * 0.42, 10, 9);
    g.strokeStyle = '#7a3b2a';
    g.lineWidth = 1;
    g.strokeRect(hx + wx * hw - 5, baseY - hh * 0.42, 10, 9);
  }
  // Chimney with a curl of smoke
  g.fillStyle = '#8f4a39';
  g.fillRect(hx + hw * 0.22, baseY - hh * 0.98, 6, hh * 0.22);
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(hx + hw * 0.22 + 3, baseY - hh * 0.98);
  g.bezierCurveTo(hx + hw * 0.22 - 4, baseY - hh * 1.1, hx + hw * 0.22 + 10, baseY - hh * 1.2, hx + hw * 0.22 + 2, baseY - hh * 1.32);
  g.stroke();
}

function drawLaundryBackdrop(g: Ctx, t: ArenaTheme, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  fillRoomMargins(g, t, v);
  fillUpperWall(g, v, top, '#e3f5fb', '#cdeaf4', null);
  // Square tiles
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 0.6;
  g.beginPath();
  for (let x = Math.floor(v.px0 / 9) * 9; x < v.px1 + 10; x += 9) {
    g.moveTo(x, top);
    g.lineTo(x, BACK_WALL_TOP + 4);
  }
  for (let y = BACK_WALL_TOP; y > top; y -= 9) {
    g.moveTo(v.px0 - 10, y);
    g.lineTo(v.px1 + 10, y);
  }
  g.stroke();

  const room = BACK_WALL_TOP - top;
  const slots = backdropSlots(v, arena, 6);
  // Round porthole window
  const pr = Math.min(18, room * 0.32);
  const px = slots[4];
  const py = BACK_WALL_TOP - pr - 10;
  g.save();
  g.beginPath();
  g.arc(px, py, pr, 0, Math.PI * 2);
  g.clip();
  const sky = g.createLinearGradient(0, py - pr, 0, py + pr);
  sky.addColorStop(0, '#6cc4f2');
  sky.addColorStop(1, '#d4f0ff');
  g.fillStyle = sky;
  g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  g.arc(px - pr * 0.3, py - pr * 0.2, pr * 0.25, 0, Math.PI * 2);
  g.arc(px, py - pr * 0.3, pr * 0.3, 0, Math.PI * 2);
  g.arc(px + pr * 0.3, py - pr * 0.15, pr * 0.22, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(px, py, pr, 0, Math.PI * 2);
  g.stroke();

  // Shelf of colorful detergent bottles
  const shelfY = BACK_WALL_TOP - 14;
  drawShelf(g, slots[1] - 36, shelfY, 72, '#ffffff');
  const bottleColors = ['#ff7eb6', '#5ec8f2', '#ffd166', '#8be28b', '#b48cf2'];
  for (let i = 0; i < 5; i++) {
    const bx = slots[1] - 28 + i * 14;
    const bh = 12 + rng() * 5;
    const col = bottleColors[i];
    const bg = g.createLinearGradient(bx - 4, 0, bx + 4, 0);
    bg.addColorStop(0, shade(col, 0.3));
    bg.addColorStop(1, shade(col, -0.2));
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(bx - 4.5, shelfY - bh, 9, bh, 2.5);
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(bx - 1.5, shelfY - bh - 3, 3, 3);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.roundRect(bx - 3, shelfY - bh * 0.65, 6, bh * 0.35, 1);
    g.fill();
  }

  // Clothesline with socks, a fish shirt and a tiny sweater
  const lineY = top + Math.min(14, room * 0.22);
  g.strokeStyle = '#8a7f74';
  g.lineWidth = 0.6;
  const span = v.px1 - v.px0 + 20;
  g.beginPath();
  g.moveTo(v.px0 - 10, lineY);
  g.quadraticCurveTo(v.px0 + span / 2, lineY + 8, v.px1 + 10, lineY);
  g.stroke();
  const items = 9;
  for (let i = 0; i < items; i++) {
    const u = (i + 0.5) / items;
    const cx = v.px0 - 10 + u * span;
    const cy = lineY + 4 * u * (1 - u) * 8;
    const col = bottleColors[i % bottleColors.length];
    g.fillStyle = col;
    if (i % 3 === 0) {
      // Sock
      g.beginPath();
      g.moveTo(cx - 3, cy);
      g.lineTo(cx + 3, cy);
      g.lineTo(cx + 3, cy + 10);
      g.quadraticCurveTo(cx + 8, cy + 11, cx + 7, cy + 15);
      g.lineTo(cx - 1, cy + 15);
      g.quadraticCurveTo(cx - 4, cy + 13, cx - 3, cy + 9);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(cx - 3, cy, 6, 2.5);
    } else {
      // Little shirt
      g.beginPath();
      g.moveTo(cx - 7, cy + 1);
      g.lineTo(cx + 7, cy + 1);
      g.lineTo(cx + 10, cy + 6);
      g.lineTo(cx + 6, cy + 7);
      g.lineTo(cx + 6, cy + 16);
      g.lineTo(cx - 6, cy + 16);
      g.lineTo(cx - 6, cy + 7);
      g.lineTo(cx - 10, cy + 6);
      g.closePath();
      g.fill();
      if (i % 3 === 1) {
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.beginPath();
        g.ellipse(cx - 1, cy + 10, 3.2, 1.8, 0, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.moveTo(cx + 2, cy + 10);
        g.lineTo(cx + 4.5, cy + 8.5);
        g.lineTo(cx + 4.5, cy + 11.5);
        g.closePath();
        g.fill();
      }
    }
    // Clothes peg
    g.fillStyle = '#c99a6a';
    g.fillRect(cx - 0.8, cy - 2, 1.6, 4);
  }
  drawPottedPlant(g, slots[0], BACK_WALL_TOP - 4, 18, '#ffffff', rng);
}

function drawStarShape(g: Ctx, x: number, y: number, r: number): void {
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? r : r * 0.45;
    if (k === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

function rgbaHex(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// --- Floors -----------------------------------------------------------------

function drawHardwoodFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  const rowH = 30;
  for (let y = 0; y < arena.height; y += rowH) {
    let x = -rng() * 200;
    while (x < arena.width) {
      const len = 120 + rng() * 160;
      const tone = mixColor(t.floorBase, t.floorAlt, rng());
      const plank = g.createLinearGradient(0, y, 0, y + rowH);
      plank.addColorStop(0, shade(tone, 0.08));
      plank.addColorStop(1, shade(tone, -0.06));
      g.fillStyle = plank;
      g.fillRect(x, y, len, rowH);
      // Wood grain
      g.strokeStyle = `rgba(110, 60, 25, ${0.12 + rng() * 0.1})`;
      g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const gy = y + 5 + rng() * (rowH - 10);
        g.beginPath();
        g.moveTo(x, gy);
        g.bezierCurveTo(x + len * 0.3, gy + (rng() - 0.5) * 6, x + len * 0.7, gy + (rng() - 0.5) * 6, x + len, gy);
        g.stroke();
      }
      if (rng() < 0.25) {
        g.fillStyle = 'rgba(110, 60, 25, 0.22)';
        g.beginPath();
        g.ellipse(x + rng() * len, y + rowH / 2, 4, 2.2, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = t.floorGrout;
      g.fillRect(x, y, 1.5, rowH);
      x += len;
    }
    g.fillStyle = shade(t.floorGrout, -0.1);
    g.fillRect(0, y + rowH - 1.5, arena.width, 1.5);
    g.fillStyle = 'rgba(255, 235, 200, 0.18)';
    g.fillRect(0, y, arena.width, 1.5);
  }
  // Glossy varnish sheen
  const sheen = g.createLinearGradient(0, 0, arena.width, arena.height);
  sheen.addColorStop(0, 'rgba(255, 240, 210, 0.16)');
  sheen.addColorStop(0.5, 'rgba(255, 240, 210, 0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, arena.width, arena.height);

  // Big oval area rug with a paw-print medallion
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  const rx = arena.width * 0.3;
  const ry = arena.height * 0.29;
  g.fillStyle = 'rgba(70, 35, 10, 0.25)';
  g.beginPath();
  g.ellipse(cx + 4, cy + 6, rx + 6, ry + 6, 0, 0, Math.PI * 2);
  g.fill();
  const rings: [number, string][] = [
    [1.0, t.floorAccent],
    [0.93, '#fff1dc'],
    [0.86, shade(t.floorAccent, -0.12)],
    [0.8, '#ffe3c4'],
  ];
  for (const [k, col] of rings) {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(cx, cy, rx * k, ry * k, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Scalloped pattern band
  g.fillStyle = t.floorDetail;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * rx * 0.89, cy + Math.sin(a) * ry * 0.89, 7, 0, Math.PI * 2);
    g.fill();
  }
  // Fringe
  g.strokeStyle = '#fff1dc';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 140; i++) {
    const a = (i / 140) * Math.PI * 2;
    const x0 = cx + Math.cos(a) * rx;
    const y0 = cy + Math.sin(a) * ry;
    g.moveTo(x0, y0);
    g.lineTo(x0 + Math.cos(a) * 7, y0 + Math.sin(a) * 7);
  }
  g.stroke();
  // Woolly texture
  for (let i = 0; i < 700; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng());
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(120, 40, 30, 0.08)';
    g.fillRect(cx + Math.cos(a) * rx * r * 0.98, cy + Math.sin(a) * ry * r * 0.98, 2, 2);
  }
  drawPawPrint(g, cx, cy, 70, rgbaHex(t.floorAccent, 0.75));
  // Small paw trails wandering across the boards
  for (let i = 0; i < 10; i++) {
    const px = 80 + i * 110;
    const py = i % 2 === 0 ? 90 : 120;
    drawPawPrint(g, px, py, 14, 'rgba(110, 60, 25, 0.12)');
  }
}

function drawCheckerFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  const size = 75;
  for (let y = 0; y < arena.height; y += size) {
    for (let x = 0; x < arena.width; x += size) {
      const alt = (Math.floor(x / size) + Math.floor(y / size)) % 2 === 1;
      const base = alt ? t.floorAlt : t.floorBase;
      const tile = g.createLinearGradient(x, y, x + size, y + size);
      tile.addColorStop(0, shade(base, 0.06));
      tile.addColorStop(1, shade(base, -0.04));
      g.fillStyle = tile;
      g.fillRect(x, y, size, size);
      // Specular glint on the glossy vinyl
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.beginPath();
      g.moveTo(x + 4, y + 4);
      g.lineTo(x + size * 0.45, y + 4);
      g.lineTo(x + 4, y + size * 0.45);
      g.closePath();
      g.fill();
    }
  }
  g.strokeStyle = t.floorGrout;
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= arena.width; x += size) {
    g.moveTo(x, 0);
    g.lineTo(x, arena.height);
  }
  for (let y = 0; y <= arena.height; y += size) {
    g.moveTo(0, y);
    g.lineTo(arena.width, y);
  }
  g.stroke();

  // Fish-shaped placemat with food & water bowls in the top-left nook
  const mx = 150;
  const my = 110;
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.beginPath();
  g.ellipse(mx + 4, my + 6, 70, 34, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#7fc8e6';
  g.beginPath();
  g.ellipse(mx, my, 70, 34, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(mx + 58, my);
  g.lineTo(mx + 96, my - 30);
  g.lineTo(mx + 96, my + 30);
  g.closePath();
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(mx - 46, my - 8, 5, 0, Math.PI * 2);
  g.fill();
  for (const [bx, food] of [
    [mx - 18, true],
    [mx + 24, false],
  ] as const) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath();
    g.ellipse(bx + 3, my + 5, 20, 15, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = food ? '#ff6b8b' : '#c9d6df';
    g.beginPath();
    g.ellipse(bx, my, 20, 15, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = food ? '#b5703a' : '#8fd3f5';
    g.beginPath();
    g.ellipse(bx, my - 1, 14, 10, 0, 0, Math.PI * 2);
    g.fill();
    if (food) {
      for (let k = 0; k < 9; k++) {
        g.fillStyle = k % 2 ? '#8e5426' : '#c98444';
        g.beginPath();
        g.arc(bx + (rng() - 0.5) * 20, my - 1 + (rng() - 0.5) * 12, 2.4, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.beginPath();
      g.ellipse(bx - 4, my - 4, 5, 2.5, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // A few escaped kibbles
  for (let k = 0; k < 14; k++) {
    g.fillStyle = k % 2 ? '#8e5426' : '#c98444';
    g.beginPath();
    g.arc(260 + rng() * 260, 140 + rng() * 160, 3, 0, Math.PI * 2);
    g.fill();
  }
}

function drawCarpetFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorBase;
  g.fillRect(0, 0, arena.width, arena.height);
  // Plush pile texture
  for (let i = 0; i < 9000; i++) {
    const x = rng() * arena.width;
    const y = rng() * arena.height;
    g.fillStyle = rng() < 0.5 ? rgbaHex(t.floorDetail, 0.35) : rgbaHex(t.floorGrout, 0.3);
    g.fillRect(x, y, 2, 3);
  }
  // Round star rug
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  const r = arena.height * 0.36;
  g.fillStyle = 'rgba(10, 5, 40, 0.3)';
  g.beginPath();
  g.ellipse(cx + 4, cy + 6, r * 1.33 + 4, r + 4, 0, 0, Math.PI * 2);
  g.fill();
  const rug = g.createRadialGradient(cx, cy, 0, cx, cy, r * 1.3);
  rug.addColorStop(0, '#fff4fb');
  rug.addColorStop(1, '#ffd9f2');
  g.fillStyle = rug;
  g.beginPath();
  g.ellipse(cx, cy, r * 1.33, r, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#f7a8d4';
  g.lineWidth = 6;
  g.beginPath();
  g.ellipse(cx, cy, r * 1.33 - 12, r - 12, 0, 0, Math.PI * 2);
  g.stroke();
  const starCols = ['#ffd35c', '#9ee3ff', '#c3a6ff', '#ff9ccf'];
  for (let i = 0; i < 30; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * 0.85;
    g.fillStyle = starCols[i % starCols.length];
    drawStarShape(g, cx + Math.cos(a) * r * 1.33 * d, cy + Math.sin(a) * r * d, 8 + rng() * 8);
  }
  // Fluffy fibers on the rug
  for (let i = 0; i < 900; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng());
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(cx + Math.cos(a) * r * 1.3 * d, cy + Math.sin(a) * r * d * 0.98, 1.5, 2.5);
  }
  // Scattered yarn and a toy mouse lying around
  const toys: [number, number, string][] = [
    [140, 120, '#ff7eb6'],
    [1060, 780, '#7fd8ff'],
    [210, 790, '#ffd35c'],
  ];
  for (const [x, y, col] of toys) {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath();
    g.ellipse(x + 4, y + 6, 16, 12, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, 15, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1.3;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.ellipse(x, y, 14, 5 + k * 2.5, k * 0.8, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = col;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x + 12, y + 8);
    g.bezierCurveTo(x + 40, y + 30, x + 10, y + 50, x + 50, y + 60);
    g.stroke();
  }
}

function drawTileFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  const size = 50;
  for (let y = 0; y < arena.height; y += size) {
    for (let x = 0; x < arena.width; x += size) {
      const r = rng();
      const base = r < 0.12 ? t.floorAccent : r < 0.55 ? t.floorBase : t.floorAlt;
      g.fillStyle = base;
      g.fillRect(x, y, size, size);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 3, y + 3, size - 6, 2);
    }
  }
  g.strokeStyle = t.floorGrout;
  g.lineWidth = 2.5;
  g.beginPath();
  for (let x = 0; x <= arena.width; x += size) {
    g.moveTo(x, 0);
    g.lineTo(x, arena.height);
  }
  for (let y = 0; y <= arena.height; y += size) {
    g.moveTo(0, y);
    g.lineTo(arena.width, y);
  }
  g.stroke();

  // Fluffy round bath mats
  const mats: [number, number, number, string][] = [
    [190, 450, 70, '#ffb3c7'],
    [1010, 450, 70, '#ffe08a'],
  ];
  for (const [x, y, r, col] of mats) {
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.beginPath();
    g.ellipse(x + 4, y + 6, r * 1.2, r, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      g.fillStyle = col;
      g.beginPath();
      g.arc(x + Math.cos(a) * r * 1.12, y + Math.sin(a) * r * 0.92, 9, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.ellipse(x, y, r * 1.15, r * 0.95, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 400; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng());
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.fillRect(x + Math.cos(a) * r * 1.1 * d, y + Math.sin(a) * r * 0.9 * d, 1.5, 2.5);
    }
  }
  // Soapy puddles with bubbles
  for (let i = 0; i < 6; i++) {
    const x = 120 + rng() * (arena.width - 240);
    const y = 100 + rng() * (arena.height - 200);
    blobPath(g, x, y, 26 + rng() * 22, rng);
    g.fillStyle = 'rgba(150, 220, 245, 0.35)';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 1.5;
    g.stroke();
    for (let k = 0; k < 5; k++) {
      const bx = x + (rng() - 0.5) * 40;
      const by = y + (rng() - 0.5) * 30;
      const br = 2 + rng() * 4;
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(bx, by, br, 0, Math.PI * 2);
      g.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// Obstacle sprites: extruded boxes seen by an oblique camera.
//
// Each box shows three faces: the top, the south-facing front, and the east
// side (the camera sits slightly to the right, so tops lean left by z * SKEW).
// Sprite-local layout (projected units):
//   top face   : rect  (0, 0) .. (w, topH)
//   front face : parallelogram, top edge (0..w, topH), bottom edge shifted by +H*SKEW
//   side face  : parallelogram from the top face's right edge down to the base
// ---------------------------------------------------------------------------

export interface ObstacleSprite {
  obs: RectObstacle;
  canvas: HTMLCanvasElement;
  /** Projected-space position of the sprite's top-left corner */
  px: number;
  py: number;
  height: number;
}

const SPRITE_PAD = 4;

export function buildObstacleSprite(
  theme: ArenaTheme,
  arena: ArenaMap,
  obs: RectObstacle,
  view: View
): ObstacleSprite {
  const H = obstacleHeight(obs, arena);
  const topH = obs.h * TILT;
  const lean = H * SKEW;
  const { w } = obs;
  const [c, g] = makeCanvas(
    (w + lean + SPRITE_PAD * 2) * view.s,
    (topH + H + SPRITE_PAD * 2) * view.s
  );
  g.setTransform(view.s, 0, 0, view.s, SPRITE_PAD * view.s, SPRITE_PAD * view.s);
  const seed = `${arena.id}:${obs.x},${obs.y},${obs.w},${obs.h}`;
  const role = obstacleRole(obs, arena);
  const wallStyle = role === 'inner' ? theme.furnitureStyle : theme.perimeterStyle;

  const paintFace = (faceW: number, rng: Rng, isSide: boolean) => {
    g.beginPath();
    g.rect(0, 0, faceW, H);
    g.clip();
    if (obs.kind === 'crate') crateFace(g, theme, faceW, H, rng, isSide);
    else if (obs.kind === 'pillar') pillarFace(g, theme, faceW, H, rng, isSide);
    else wallFace(g, theme, wallStyle, faceW, H, rng, role);
  };

  // East side face: local (u = depth along y in world units, v = down from top)
  // maps to (w + v*SKEW, u*TILT + v).
  g.save();
  g.transform(0, TILT, SKEW, 1, w, 0);
  paintFace(obs.h, mulberry32(hashString(seed + ':side')), true);
  // Side faces turn away from the upper-left key light
  const sideShade = g.createLinearGradient(0, 0, 0, H);
  sideShade.addColorStop(0, 'rgba(0,0,0,0.2)');
  sideShade.addColorStop(1, 'rgba(0,0,0,0.32)');
  g.fillStyle = sideShade;
  g.fillRect(0, 0, obs.h, H);
  g.restore();

  // Front face: local (u along x, v down) maps to (u + v*SKEW, topH + v).
  g.save();
  g.transform(1, 0, SKEW, 1, 0, topH);
  paintFace(w, mulberry32(hashString(seed + ':front')), false);
  g.restore();

  // Top face
  const topRng = mulberry32(hashString(seed + ':top'));
  if (obs.kind === 'crate') crateTop(g, theme, w, topH, topRng);
  else if (obs.kind === 'pillar') pillarTop(g, theme, w, topH);
  else wallTop(g, theme, wallStyle, w, topH, topRng);
  if (theme.snowCap) snowCover(g, w, topH, topRng);

  // Soft silhouette + inner edges
  g.strokeStyle = 'rgba(40, 22, 30, 0.45)';
  g.lineWidth = 1.3;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(w, 0);
  g.lineTo(w + lean, H);
  g.lineTo(w + lean, topH + H);
  g.lineTo(lean, topH + H);
  g.lineTo(0, topH);
  g.closePath();
  g.stroke();
  g.strokeStyle = 'rgba(40, 22, 30, 0.25)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, topH);
  g.lineTo(w, topH);
  g.lineTo(w, 0);
  g.moveTo(w, topH);
  g.lineTo(w + lean, topH + H);
  g.stroke();
  // Highlight along the lit top edges
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.beginPath();
  g.moveTo(0.8, topH - 0.5);
  g.lineTo(0.8, 0.8);
  g.lineTo(w - 0.5, 0.8);
  g.stroke();

  return {
    obs,
    canvas: c,
    px: obs.x - lean - SPRITE_PAD,
    py: obs.y * TILT - H - SPRITE_PAD,
    height: H,
  };
}

// --- Walls & furniture -------------------------------------------------------

function wallFace(
  g: Ctx,
  t: ArenaTheme,
  style: ArenaTheme['perimeterStyle'] | ArenaTheme['furnitureStyle'],
  w: number,
  H: number,
  rng: Rng,
  role: string
): void {
  if (style === 'palisade') {
    g.fillStyle = verticalGradient(g, H, t.wallFront, t.wallFrontDark);
    g.fillRect(0, 0, w, H);
    palisadeFace(g, t, w, H, rng);
  } else if (style === 'sofa') {
    sofaFace(g, t, w, H);
  } else if (style === 'cabinet') {
    cabinetFace(g, t, w, H, role === 'inner');
  } else if (style === 'fence') {
    fenceFace(g, t, w, H);
  } else {
    wainscotFace(g, t, w, H, role);
  }
  faceShading(g, w, H);
}

function wainscotFace(g: Ctx, t: ArenaTheme, w: number, H: number, role: string): void {
  g.fillStyle = verticalGradient(g, H, t.wallFront, t.wallFrontDark);
  g.fillRect(0, 0, w, H);
  const baseH = Math.max(3, H * 0.18);
  // Raised panels between the chair rail and the baseboard
  if (H > 14) {
    const panelW = role === 'south' ? 70 : 54;
    for (let x = 6; x + 12 < w; x += panelW) {
      const pw = Math.min(panelW - 10, w - x - 6);
      const py = 6;
      const ph = H - baseH - 10;
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(x, py, pw, 1.4);
      g.fillRect(x, py, 1.4, ph);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x, py + ph - 1.4, pw, 1.4);
      g.fillRect(x + pw - 1.4, py, 1.4, ph);
    }
  }
  // Chair rail and baseboard trim
  g.fillStyle = t.wallTrim;
  g.fillRect(0, 0, w, 3);
  g.fillRect(0, H - baseH, w, baseH);
  g.fillStyle = 'rgba(0,0,0,0.1)';
  g.fillRect(0, H - baseH, w, 1);
  g.fillRect(0, 3, w, 1);
}

function sofaFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
  const legH = Math.min(4, H * 0.18);
  // Dark gap under the sofa between the stubby legs
  g.fillStyle = 'rgba(30, 15, 10, 0.55)';
  g.fillRect(0, H - legH, w, legH);
  for (const lx of [4, w - 8]) {
    g.fillStyle = '#8a5a34';
    g.fillRect(lx, H - legH, 4, legH);
  }
  const body = g.createLinearGradient(0, 0, 0, H - legH);
  body.addColorStop(0, shade(t.furnitureMain, 0.18));
  body.addColorStop(0.5, t.furnitureMain);
  body.addColorStop(1, t.furnitureDark);
  g.fillStyle = body;
  g.beginPath();
  g.roundRect(0, 0, w, H - legH, Math.min(6, H * 0.3));
  g.fill();
  // Piping along the seat edge and tufted seams
  g.strokeStyle = shade(t.furnitureMain, 0.32);
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(2, 3);
  g.lineTo(w - 2, 3);
  g.stroke();
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.lineWidth = 1;
  const seams = Math.max(1, Math.round(w / 40));
  for (let i = 1; i < seams; i++) {
    const sx = (w * i) / seams;
    g.beginPath();
    g.moveTo(sx, 5);
    g.quadraticCurveTo(sx + 1.5, (H - legH) / 2, sx, H - legH - 2);
    g.stroke();
  }
  // Soft fabric weave
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 4; y < H - legH; y += 2.5) g.fillRect(0, y, w, 0.8);
}

function cabinetFace(g: Ctx, t: ArenaTheme, w: number, H: number, inner: boolean): void {
  const kick = Math.min(4, H * 0.16);
  g.fillStyle = shade(t.furnitureDark, -0.35);
  g.fillRect(0, H - kick, w, kick);
  g.fillStyle = verticalGradient(g, H - kick, shade(t.furnitureMain, 0.08), t.furnitureMain);
  g.fillRect(0, 0, w, H - kick);
  // Countertop lip
  g.fillStyle = '#f4f1ec';
  g.fillRect(0, 0, w, 3);
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(0, 3, w, 1);
  if (H < 12) return;
  const doorW = inner ? 30 : 40;
  for (let x = 2; x + 8 < w; x += doorW) {
    const dw = Math.min(doorW - 4, w - x - 2);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, 6, dw, H - kick - 9);
    g.fillStyle = shade(t.furnitureMain, 0.12);
    g.fillRect(x + 1, 7, dw - 2, H - kick - 11);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(x + 1, 7, dw - 2, 1);
    // Knob
    g.fillStyle = t.furnitureAccent;
    g.beginPath();
    g.arc(x + dw - 5, 11, 1.5, 0, Math.PI * 2);
    g.fill();
  }
}

function fenceFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
  // Snowy gap visible between pickets
  g.fillStyle = '#c9d9e8';
  g.fillRect(0, 0, w, H);
  const pw = 7;
  for (let x = 1; x < w; x += pw + 3) {
    const grad = g.createLinearGradient(x, 0, x + pw, 0);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, t.wallFrontDark);
    g.fillStyle = grad;
    g.fillRect(x, 1, pw, H - 1);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(x + pw - 1, 1, 1, H - 1);
  }
  // Horizontal rails
  for (const fr of [0.28, 0.72]) {
    const y = H * fr - 2;
    g.fillStyle = '#ffffff';
    g.fillRect(0, y, w, 4);
    g.fillStyle = 'rgba(0,0,0,0.1)';
    g.fillRect(0, y + 4, w, 1);
  }
  // Holiday ribbon tied around the fence
  g.fillStyle = t.furnitureAccent;
  g.fillRect(0, H * 0.28 - 1, w, 1.5);
}

function wallTop(
  g: Ctx,
  t: ArenaTheme,
  style: ArenaTheme['perimeterStyle'] | ArenaTheme['furnitureStyle'],
  w: number,
  topH: number,
  rng: Rng
): void {
  if (style === 'palisade') {
    palisadeTop(g, t, w, topH, rng);
    return;
  }
  const horizontal = w >= topH / TILT;
  if (style === 'sofa') {
    // Seat cushions with button tufts and a throw pillow
    g.fillStyle = t.furnitureDark;
    g.fillRect(0, 0, w, topH);
    const n = Math.max(1, Math.round((horizontal ? w : topH / TILT) / 46));
    for (let i = 0; i < n; i++) {
      const x0 = horizontal ? (w * i) / n : 0;
      const y0 = horizontal ? 0 : (topH * i) / n;
      const cw = horizontal ? w / n : w;
      const ch = horizontal ? topH : topH / n;
      const cush = g.createLinearGradient(x0, y0, x0 + cw, y0 + ch);
      cush.addColorStop(0, shade(t.furnitureMain, 0.3));
      cush.addColorStop(1, shade(t.furnitureMain, 0.02));
      g.fillStyle = cush;
      g.beginPath();
      g.roundRect(x0 + 1.5, y0 + 1.5, cw - 3, ch - 3, 4);
      g.fill();
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      g.arc(x0 + cw / 2, y0 + ch / 2, 1.2, 0, Math.PI * 2);
      g.fill();
    }
    // Throw pillow
    const pw = Math.min(16, w * 0.4);
    const ph = Math.min(12, topH * 0.7);
    const px = horizontal ? w - pw - 4 : (w - pw) / 2;
    const py = horizontal ? (topH - ph) / 2 : 3;
    g.fillStyle = t.furnitureAccent;
    g.beginPath();
    g.roundRect(px, py, pw, ph, 4);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fillRect(px + 2, py + 2, pw - 4, 1.2);
    g.fillStyle = shade(t.furnitureAccent, -0.25);
    drawPawPrint(g, px + pw / 2, py + ph / 2, Math.min(pw, ph) * 0.5, shade(t.furnitureAccent, -0.22));
    return;
  }
  if (style === 'cabinet') {
    // Marble countertop
    g.fillStyle = '#f6f4f0';
    g.fillRect(0, 0, w, topH);
    g.strokeStyle = 'rgba(150, 150, 165, 0.35)';
    g.lineWidth = 0.7;
    for (let i = 0; i < Math.max(2, (w * topH) / 400); i++) {
      let x = rng() * w;
      let y = rng() * topH;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (rng() - 0.3) * 14;
        y += (rng() - 0.5) * 6;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(0, topH - 1.5, w, 1.5);
    return;
  }
  if (style === 'fence') {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, topH);
    g.fillStyle = 'rgba(150, 170, 195, 0.35)';
    if (horizontal) {
      for (let x = 10; x < w; x += 10) g.fillRect(x, 0, 1, topH);
    } else {
      for (let y = 10 * TILT; y < topH; y += 10 * TILT) g.fillRect(0, y, w, 1);
    }
    return;
  }
  // Wainscot cap: a narrow painted ledge
  g.fillStyle = t.wallTop;
  g.fillRect(0, 0, w, topH);
  g.fillStyle = t.wallTopDark;
  if (horizontal) g.fillRect(0, topH - 2, w, 2);
  else g.fillRect(w - 2, 0, 2, topH);
}

// --- Pillars -----------------------------------------------------------------

function pillarFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng, isSide: boolean): void {
  switch (t.pillarStyle) {
    case 'cattree':
      catTreeFace(g, t, w, H, rng);
      break;
    case 'fridge':
      fridgeFace(g, t, w, H, isSide);
      break;
    case 'nightstand':
      nightstandFace(g, t, w, H, isSide);
      break;
    case 'snowman':
      snowPedestalFace(g, t, w, H, rng);
      break;
    case 'washer':
      washerFace(g, t, w, H, isSide);
      break;
    default:
      g.fillStyle = verticalGradient(g, H, t.pillarFront, t.pillarFrontDark);
      g.fillRect(0, 0, w, H);
      postFace(g, t, w, H, rng);
  }
  faceShading(g, w, H);
}

function catTreeFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  // Sisal rope wrapped around the post
  g.fillStyle = verticalGradient(g, H, t.pillarFront, t.pillarFrontDark);
  g.fillRect(0, 0, w, H);
  for (let y = 4; y < H - 6; y += 2.4) {
    g.fillStyle = `rgba(255, 240, 210, ${0.35 + rng() * 0.2})`;
    g.fillRect(0, y, w, 1.1);
    g.fillStyle = 'rgba(110, 70, 30, 0.45)';
    g.fillRect(0, y + 1.4, w, 0.8);
  }
  // Scratch marks — this post has seen some action
  g.strokeStyle = 'rgba(120, 80, 40, 0.5)';
  g.lineWidth = 0.8;
  for (let k = 0; k < 3; k++) {
    const x = w * (0.3 + k * 0.12);
    g.beginPath();
    g.moveTo(x, H * 0.35);
    g.lineTo(x + 2, H * 0.62);
    g.stroke();
  }
  // Carpeted base and top bands
  g.fillStyle = t.pillarBand;
  g.fillRect(0, H - 6, w, 6);
  g.fillRect(0, 0, w, 4);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = 0; x < w; x += 2) {
    g.fillRect(x, H - 6 + rng() * 5, 1, 1);
    g.fillRect(x, rng() * 3, 1, 1);
  }
}

function fridgeFace(g: Ctx, t: ArenaTheme, w: number, H: number, isSide: boolean): void {
  const body = g.createLinearGradient(0, 0, w, 0);
  body.addColorStop(0, shade(t.pillarFront, 0.2));
  body.addColorStop(0.7, t.pillarFront);
  body.addColorStop(1, t.pillarFrontDark);
  g.fillStyle = body;
  g.beginPath();
  g.roundRect(0, 0, w, H, 4);
  g.fill();
  if (isSide) return;
  // Freezer / fridge door split
  const split = H * 0.34;
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(2, split, w - 4, 1.4);
  // Chrome handles
  for (const [y0, y1] of [
    [split * 0.35, split * 0.85],
    [split + 4, split + (H - split) * 0.5],
  ]) {
    const hg = g.createLinearGradient(w - 8, 0, w - 4, 0);
    hg.addColorStop(0, '#ffffff');
    hg.addColorStop(1, t.pillarBand);
    g.fillStyle = hg;
    g.beginPath();
    g.roundRect(w - 8, y0, 3.5, y1 - y0, 1.5);
    g.fill();
  }
  // Fun magnets: fish, heart, paw
  const mx = w * 0.3;
  g.fillStyle = '#4fb3ff';
  g.beginPath();
  g.ellipse(mx, split + 7, 4, 2.2, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(mx + 3, split + 7);
  g.lineTo(mx + 6, split + 5);
  g.lineTo(mx + 6, split + 9);
  g.closePath();
  g.fill();
  g.fillStyle = '#ff4d6d';
  g.beginPath();
  g.arc(mx + 10, split + 13, 1.6, 0, Math.PI * 2);
  g.arc(mx + 12.6, split + 13, 1.6, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(mx + 8.5, split + 13.6);
  g.lineTo(mx + 11.3, split + 17);
  g.lineTo(mx + 14.1, split + 13.6);
  g.closePath();
  g.fill();
  // A child's drawing of a cat taped on
  g.fillStyle = '#fffdf5';
  g.fillRect(w * 0.12, split + 15, 14, 11);
  g.strokeStyle = '#ff8a3d';
  g.lineWidth = 0.9;
  g.beginPath();
  g.arc(w * 0.12 + 7, split + 21.5, 3, 0, Math.PI * 2);
  g.moveTo(w * 0.12 + 4.6, split + 19.5);
  g.lineTo(w * 0.12 + 4.4, split + 17);
  g.lineTo(w * 0.12 + 6.2, split + 18.6);
  g.moveTo(w * 0.12 + 9.4, split + 19.5);
  g.lineTo(w * 0.12 + 9.6, split + 17);
  g.lineTo(w * 0.12 + 7.8, split + 18.6);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.fillRect(w * 0.08, 3, 2.5, H - 6);
}

function nightstandFace(g: Ctx, t: ArenaTheme, w: number, H: number, isSide: boolean): void {
  g.fillStyle = verticalGradient(g, H, t.pillarFront, t.pillarFrontDark);
  g.fillRect(0, 0, w, H);
  // Wood grain
  g.strokeStyle = 'rgba(110, 70, 35, 0.2)';
  g.lineWidth = 0.8;
  for (let y = 3; y < H; y += 4) {
    g.beginPath();
    g.moveTo(0, y);
    g.quadraticCurveTo(w / 2, y + 1.5, w, y);
    g.stroke();
  }
  if (isSide) return;
  // Two drawers with round knobs
  for (const [y0, h] of [
    [4, H * 0.38],
    [H * 0.46, H * 0.38],
  ]) {
    g.fillStyle = 'rgba(0,0,0,0.14)';
    g.fillRect(4, y0, w - 8, h);
    g.fillStyle = shade(t.pillarFront, 0.1);
    g.fillRect(5, y0 + 1, w - 10, h - 2);
    g.fillStyle = t.pillarBand;
    g.beginPath();
    g.arc(w / 2, y0 + h / 2, 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.arc(w / 2 - 0.6, y0 + h / 2 - 0.6, 0.7, 0, Math.PI * 2);
    g.fill();
  }
  // Short legs
  g.fillStyle = 'rgba(20, 10, 30, 0.6)';
  g.fillRect(0, H - 3, w, 3);
  g.fillStyle = t.pillarFrontDark;
  g.fillRect(2, H - 3, 4, 3);
  g.fillRect(w - 6, H - 3, 4, 3);
}

function snowPedestalFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, t.pillarFrontDark);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, H);
  // Packed-snow lumps and sparkles
  for (let i = 0; i < 14; i++) {
    const x = rng() * w;
    const y = rng() * H;
    const r = 3 + rng() * 6;
    const lump = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    lump.addColorStop(0, 'rgba(255,255,255,0.8)');
    lump.addColorStop(1, 'rgba(180, 205, 230, 0)');
    g.fillStyle = lump;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 18; i++) {
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fillRect(rng() * w, rng() * H, 1, 1);
  }
}

function washerFace(g: Ctx, t: ArenaTheme, w: number, H: number, isSide: boolean): void {
  const body = g.createLinearGradient(0, 0, w, 0);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(1, t.pillarFrontDark);
  g.fillStyle = body;
  g.beginPath();
  g.roundRect(0, 0, w, H, 3);
  g.fill();
  if (isSide) return;
  // Control panel strip
  const panelH = Math.min(7, H * 0.2);
  g.fillStyle = '#e8f1f4';
  g.fillRect(0, 0, w, panelH);
  g.fillStyle = 'rgba(0,0,0,0.1)';
  g.fillRect(0, panelH, w, 1);
  g.fillStyle = '#2b3a44';
  g.beginPath();
  g.roundRect(w * 0.55, panelH * 0.25, w * 0.25, panelH * 0.5, 1);
  g.fill();
  g.fillStyle = '#7dff9a';
  g.fillRect(w * 0.58, panelH * 0.38, w * 0.08, panelH * 0.22);
  g.fillStyle = t.pillarBand;
  g.beginPath();
  g.arc(w * 0.2, panelH / 2, Math.min(2.6, panelH * 0.36), 0, Math.PI * 2);
  g.fill();
  // Porthole door with swirling water and colorful laundry inside
  const cx = w / 2;
  const cy = panelH + (H - panelH) / 2;
  const r = Math.min(w * 0.36, (H - panelH) * 0.42);
  g.fillStyle = '#b9c7ce';
  g.beginPath();
  g.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.clip();
  const water = g.createLinearGradient(0, cy - r, 0, cy + r);
  water.addColorStop(0, '#bfe9ff');
  water.addColorStop(1, '#3aa0d8');
  g.fillStyle = water;
  g.fillRect(cx - r, cy - r, r * 2, r * 2);
  const clothes = ['#ff7eb6', '#ffd166', '#8be28b'];
  clothes.forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(cx + Math.cos(i * 2.1) * r * 0.4, cy + Math.sin(i * 2.1) * r * 0.4 + r * 0.2, r * 0.42, r * 0.22, i, 0, Math.PI * 2);
    g.fill();
  });
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    g.arc(cx - r * 0.4 + k * r * 0.28, cy - r * 0.35 + (k % 2) * 3, 1.3 + (k % 2), 0, Math.PI * 2);
    g.fill();
  }
  // Glass glare
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath();
  g.ellipse(cx - r * 0.35, cy - r * 0.4, r * 0.45, r * 0.2, -0.6, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.strokeStyle = '#7c8c94';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  g.stroke();
}

function pillarTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  if (t.pillarStyle === 'post') return postTop(g, t, w, topH);
  if (t.pillarStyle === 'cattree') {
    // Plush carpeted platform with a darker plush rim and a few paw prints
    g.fillStyle = shade(t.pillarTop, -0.22);
    g.fillRect(0, 0, w, topH);
    const carpet = g.createLinearGradient(0, 0, w, topH);
    carpet.addColorStop(0, shade(t.pillarTop, 0.15));
    carpet.addColorStop(1, t.pillarTop);
    g.fillStyle = carpet;
    g.beginPath();
    g.roundRect(3, 3 * TILT, w - 6, topH - 6 * TILT, 5);
    g.fill();
    for (let i = 0; i < (w * topH) / 5; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.22)' : 'rgba(80, 40, 120, 0.12)';
      g.fillRect(((i * 37.3) % w) + 0.5, ((i * 13.7) % Math.max(1, topH)) + 0.5, 1, 1.4);
    }
    drawPawPrint(g, w * 0.25, topH * 0.75, 6, 'rgba(90, 50, 130, 0.25)');
    drawPawPrint(g, w * 0.78, topH * 0.28, 6, 'rgba(90, 50, 130, 0.25)');
    return;
  }
  if (t.pillarStyle === 'nightstand') {
    const wood = g.createLinearGradient(0, 0, w, topH);
    wood.addColorStop(0, shade(t.pillarTop, 0.15));
    wood.addColorStop(1, t.pillarTop);
    g.fillStyle = wood;
    g.fillRect(0, 0, w, topH);
    // A lace doily under the lamp
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath();
    g.ellipse(w / 2, topH / 2, w * 0.34, topH * 0.34, 0, 0, Math.PI * 2);
    g.fill();
    return;
  }
  const top = g.createLinearGradient(0, 0, w, topH);
  top.addColorStop(0, '#ffffff');
  top.addColorStop(1, t.pillarTop);
  g.fillStyle = top;
  g.fillRect(0, 0, w, topH);
  if (t.pillarStyle === 'washer' || t.pillarStyle === 'fridge') {
    g.strokeStyle = 'rgba(0,0,0,0.08)';
    g.lineWidth = 1;
    g.strokeRect(3, 2, w - 6, topH - 4);
  }
}

// --- Crates ------------------------------------------------------------------

function crateFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng, isSide: boolean): void {
  switch (t.crateStyle) {
    case 'box':
      boxFace(g, t, w, H, isSide);
      break;
    case 'basket':
      basketFace(g, t, w, H);
      break;
    case 'gift':
      giftFace(g, t, w, H, rng);
      break;
    default:
      fishCrateFace(g, t, w, H);
  }
  faceShading(g, w, H);
}

function boxFace(g: Ctx, t: ArenaTheme, w: number, H: number, isSide: boolean): void {
  g.fillStyle = verticalGradient(g, H, t.crateFront, shade(t.crateFront, -0.12));
  g.fillRect(0, 0, w, H);
  // Corrugated cardboard ribs
  g.fillStyle = 'rgba(255, 235, 200, 0.08)';
  for (let x = 0; x < w; x += 3) g.fillRect(x, 0, 1.2, H);
  // Packing tape
  g.fillStyle = 'rgba(235, 210, 160, 0.85)';
  g.fillRect(w / 2 - 4, 0, 8, H * 0.35);
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.fillRect(w / 2 - 4, 0, 8, 1);
  if (isSide) return;
  // "This side up" arrows and a cat-face stamp
  g.strokeStyle = 'rgba(70, 40, 15, 0.55)';
  g.lineWidth = 1.2;
  const ax = 7;
  for (const dx of [0, 5]) {
    g.beginPath();
    g.moveTo(ax + dx, H * 0.75);
    g.lineTo(ax + dx, H * 0.45);
    g.moveTo(ax + dx - 2, H * 0.52);
    g.lineTo(ax + dx, H * 0.45);
    g.lineTo(ax + dx + 2, H * 0.52);
    g.stroke();
  }
  const sx = w * 0.62;
  const sy = H * 0.62;
  g.beginPath();
  g.arc(sx, sy, 4.5, 0, Math.PI * 2);
  g.moveTo(sx - 3.8, sy - 2.5);
  g.lineTo(sx - 3.2, sy - 7);
  g.lineTo(sx - 0.8, sy - 4.3);
  g.moveTo(sx + 3.8, sy - 2.5);
  g.lineTo(sx + 3.2, sy - 7);
  g.lineTo(sx + 0.8, sy - 4.3);
  g.stroke();
  g.fillStyle = 'rgba(70, 40, 15, 0.55)';
  g.beginPath();
  g.arc(sx - 1.6, sy - 0.5, 0.7, 0, Math.PI * 2);
  g.arc(sx + 1.6, sy - 0.5, 0.7, 0, Math.PI * 2);
  g.fill();
}

function basketFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
  g.fillStyle = verticalGradient(g, H, t.crateFront, t.crateDark);
  g.fillRect(0, 0, w, H);
  // Woven strands
  const rowH = 3.2;
  for (let y = 4, row = 0; y < H - 2; y += rowH, row++) {
    for (let x = (row % 2) * 4 - 4; x < w; x += 8) {
      g.fillStyle = 'rgba(255, 245, 220, 0.28)';
      g.beginPath();
      g.ellipse(x + 2, y + rowH / 2, 3.6, rowH * 0.42, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Vertical stakes
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let x = 4; x < w; x += 8) g.fillRect(x, 3, 1, H - 5);
  // Rim
  g.fillStyle = shade(t.crateFront, 0.15);
  g.fillRect(0, 0, w, 3.5);
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(0, 0, w, 1);
}

function giftFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  g.fillStyle = verticalGradient(g, H, t.crateFront, t.crateDark);
  g.fillRect(0, 0, w, H);
  // Polka dots
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < (w * H) / 40; i++) {
    g.beginPath();
    g.arc(rng() * w, rng() * H, 1.4, 0, Math.PI * 2);
    g.fill();
  }
  // Ribbon
  const rb = g.createLinearGradient(w / 2 - 3, 0, w / 2 + 3, 0);
  rb.addColorStop(0, shade(t.crateMetal, 0.3));
  rb.addColorStop(1, shade(t.crateMetal, -0.15));
  g.fillStyle = rb;
  g.fillRect(w / 2 - 3, 0, 6, H);
}

function fishCrateFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
  g.fillStyle = verticalGradient(g, H, t.crateFront, shade(t.crateFront, -0.18));
  g.fillRect(0, 0, w, H);
  g.strokeStyle = 'rgba(70, 38, 14, 0.5)';
  g.lineWidth = 1;
  g.beginPath();
  for (let k = 1; k < 3; k++) {
    g.moveTo(0, (H * k) / 3);
    g.lineTo(w, (H * k) / 3);
  }
  g.stroke();
  g.strokeStyle = t.crateDark;
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, w - 3, H - 3);
  // Stenciled fish logo
  g.fillStyle = 'rgba(40, 60, 80, 0.45)';
  g.beginPath();
  g.ellipse(w / 2 - 2, H / 2, 7, 3.5, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(w / 2 + 4, H / 2);
  g.lineTo(w / 2 + 9, H / 2 - 3.5);
  g.lineTo(w / 2 + 9, H / 2 + 3.5);
  g.closePath();
  g.fill();
  const c = 6;
  for (const [cx, cy] of [
    [0, 0],
    [w - c, 0],
    [0, H - c],
    [w - c, H - c],
  ]) {
    crateCorner(g, t, cx, cy, c, c);
  }
}

function crateTop(g: Ctx, t: ArenaTheme, w: number, topH: number, rng: Rng): void {
  if (t.crateStyle === 'box') {
    g.fillStyle = t.crateTop;
    g.fillRect(0, 0, w, topH);
    // Flap seam and tape
    g.fillStyle = 'rgba(90, 55, 20, 0.35)';
    g.fillRect(0, topH / 2 - 0.6, w, 1.2);
    g.fillStyle = 'rgba(235, 210, 160, 0.9)';
    g.fillRect(w / 2 - 4, 0, 8, topH);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(w / 2 - 4, 0, 1, topH);
    return;
  }
  if (t.crateStyle === 'basket') {
    // Open basket stuffed with soft things (yarn balls / folded laundry)
    g.fillStyle = shade(t.crateDark, -0.2);
    g.fillRect(0, 0, w, topH);
    const colors = [t.crateMetal, '#9ee3ff', '#ffe08a', '#b9f5a5'];
    for (let i = 0; i < 5; i++) {
      const x = 6 + rng() * (w - 12);
      const y = 3 + rng() * (topH - 6);
      const r = Math.min(9, w * 0.17);
      const col = colors[i % colors.length];
      const ball = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
      ball.addColorStop(0, shade(col, 0.35));
      ball.addColorStop(1, shade(col, -0.15));
      g.fillStyle = ball;
      g.beginPath();
      g.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 0.7;
      g.beginPath();
      g.ellipse(x, y, r * 0.85, r * 0.35, rng() * Math.PI, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = shade(t.crateFront, 0.15);
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, w - 3, topH - 3);
    return;
  }
  if (t.crateStyle === 'gift') {
    g.fillStyle = t.crateTop;
    g.fillRect(0, 0, w, topH);
    g.fillStyle = t.crateMetal;
    g.fillRect(w / 2 - 3, 0, 6, topH);
    g.fillRect(0, topH / 2 - 2.2, w, 4.4);
    // Bow loops
    const cx = w / 2;
    const cy = topH / 2;
    for (const side of [-1, 1]) {
      g.fillStyle = shade(t.crateMetal, 0.1);
      g.beginPath();
      g.ellipse(cx + side * 6, cy - 1, 6, 4, side * 0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = shade(t.crateMetal, -0.2);
      g.beginPath();
      g.ellipse(cx + side * 6, cy - 1, 2.4, 1.6, side * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = t.crateMetal;
    g.beginPath();
    g.arc(cx, cy, 2.6, 0, Math.PI * 2);
    g.fill();
    return;
  }
  // Fish crate: crushed ice with silver fish peeking out
  g.fillStyle = t.crateTop;
  g.fillRect(0, 0, w, topH);
  g.fillStyle = '#e6f6ff';
  g.fillRect(3, 2, w - 6, topH - 4);
  for (let i = 0; i < 14; i++) {
    g.fillStyle = 'rgba(180, 220, 240, 0.8)';
    g.fillRect(4 + rng() * (w - 8), 3 + rng() * (topH - 6), 2.5, 2);
  }
  for (let i = 0; i < 3; i++) {
    const fx = 10 + (i * (w - 20)) / 2;
    const fy = topH * (0.3 + (i % 2) * 0.35);
    const fish = g.createLinearGradient(fx - 8, fy - 3, fx + 8, fy + 3);
    fish.addColorStop(0, '#f3f8fc');
    fish.addColorStop(1, '#8aa3b8');
    g.fillStyle = fish;
    g.beginPath();
    g.ellipse(fx, fy, 8, 3, i * 0.3 - 0.3, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(fx + 6, fy);
    g.lineTo(fx + 11, fy - 3);
    g.lineTo(fx + 11, fy + 3);
    g.closePath();
    g.fill();
    g.fillStyle = '#20262e';
    g.beginPath();
    g.arc(fx - 5, fy - 0.5, 0.8, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = shade(t.crateDark, 0.05);
  g.lineWidth = 2.5;
  g.strokeRect(1.2, 1.2, w - 2.4, topH - 2.4);
}

// ===========================================================================
// Shared scenery helpers (snowy backyard & fish pier)
// ===========================================================================

function drawPine(g: Ctx, x: number, y: number, h: number, dark: string, light: string): void {
  g.fillStyle = '#4a3527';
  g.fillRect(x - 1.5, y - h * 0.18, 3, h * 0.18);
  for (let tier = 0; tier < 3; tier++) {
    const ty = y - h * 0.15 - tier * h * 0.26;
    const tw = h * (0.42 - tier * 0.1);
    const th = h * 0.42;
    g.fillStyle = dark;
    g.beginPath();
    g.moveTo(x, ty - th);
    g.lineTo(x + tw, ty);
    g.lineTo(x - tw, ty);
    g.closePath();
    g.fill();
    // Snow resting on each tier's lower edge
    g.fillStyle = light;
    g.beginPath();
    g.moveTo(x - tw, ty);
    g.quadraticCurveTo(x, ty - th * 0.22, x + tw, ty);
    g.quadraticCurveTo(x, ty - th * 0.08, x - tw, ty);
    g.fill();
    g.beginPath();
    g.moveTo(x, ty - th);
    g.lineTo(x + tw * 0.25, ty - th * 0.7);
    g.lineTo(x - tw * 0.1, ty - th * 0.72);
    g.closePath();
    g.fill();
  }
}

function drawMountainRange(
  g: Ctx,
  v: View,
  rng: Rng,
  baseY: number,
  amp: number,
  step: number,
  body: string,
  cap: string | null
): void {
  const pts: [number, number][] = [];
  let peak = true;
  for (let x = v.px0 - 60; x <= v.px1 + 60; x += step * (0.6 + rng() * 0.8)) {
    pts.push([x, peak ? baseY - amp * (0.55 + rng() * 0.45) : baseY - amp * rng() * 0.25]);
    peak = !peak;
  }
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(pts[0][0], baseY + 20);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.lineTo(pts[pts.length - 1][0], baseY + 20);
  g.closePath();
  g.fill();
  if (!cap) return;
  g.fillStyle = cap;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const [lx, ly] = pts[i - 1];
    const [rx, ry] = pts[i + 1];
    if (py > ly || py > ry) continue;
    const k = 0.32;
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + (rx - px) * k, py + (ry - py) * k);
    g.lineTo(px + (rx - px) * k * 0.5, py + (ry - py) * k * 0.75);
    g.lineTo(px, py + (ly - py) * k * 0.9);
    g.lineTo(px + (lx - px) * k * 0.5, py + (ly - py) * k * 0.7);
    g.lineTo(px + (lx - px) * k, py + (ly - py) * k);
    g.closePath();
    g.fill();
  }
}

function drawSnowBackdrop(g: Ctx, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;
  const room = Math.max(20, BACK_WALL_TOP - top);

  drawMountainRange(g, v, rng, BACK_WALL_TOP - 4, Math.min(90, room * 0.95), 70, '#9fb5cc', '#f4f8fc');
  drawMountainRange(g, v, rng, BACK_WALL_TOP + 2, Math.min(55, room * 0.6), 46, '#7f98b2', '#eef4fa');

  // Snowfield around the arena
  const field = g.createLinearGradient(0, BACK_WALL_TOP - 8, 0, bottom);
  field.addColorStop(0, '#dfe8f1');
  field.addColorStop(1, '#eef3f8');
  g.fillStyle = field;
  g.fillRect(v.px0 - 10, BACK_WALL_TOP - 8, v.px1 - v.px0 + 20, bottom - BACK_WALL_TOP + 8);

  // Pine forest (sorted so nearer trees overlap farther ones)
  const trees: [number, number, number][] = [];
  for (let i = 0; i < 160; i++) {
    const x = v.px0 - 20 + rng() * (v.px1 - v.px0 + 40);
    const y = BACK_WALL_TOP - 6 + rng() * (bottom - BACK_WALL_TOP + 6);
    // Keep the arena interior clear of pointless overdraw
    if (x > 10 && x < arena.width - 10 && y > 0 && y < arena.height * TILT) continue;
    trees.push([x, y, 22 + rng() * 22]);
  }
  for (let i = 0; i < 26; i++) {
    trees.push([v.px0 + rng() * (v.px1 - v.px0), BACK_WALL_TOP - 4 - rng() * 6, 16 + rng() * 12]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, h] of trees) {
    g.fillStyle = 'rgba(80, 110, 150, 0.22)';
    g.beginPath();
    g.ellipse(x + h * 0.15, y, h * 0.4, h * 0.1, 0, 0, Math.PI * 2);
    g.fill();
    drawPine(g, x, y, h, rng() < 0.5 ? '#2c5145' : '#335c4c', '#f2f7fb');
  }

  // Cold haze at the mountain foot
  const haze = g.createLinearGradient(0, BACK_WALL_TOP - 40, 0, BACK_WALL_TOP);
  haze.addColorStop(0, 'rgba(230, 240, 250, 0)');
  haze.addColorStop(1, 'rgba(230, 240, 250, 0.6)');
  g.fillStyle = haze;
  g.fillRect(v.px0 - 10, BACK_WALL_TOP - 40, v.px1 - v.px0 + 20, 40);
}

function drawSeaBackdrop(g: Ctx, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;
  const horizon = Math.min(BACK_WALL_TOP - 14, (top + BACK_WALL_TOP) / 2 + 6);

  const sky = g.createLinearGradient(0, top, 0, horizon);
  sky.addColorStop(0, '#3b2c63');
  sky.addColorStop(0.55, '#d46a6a');
  sky.addColorStop(1, '#ffb86b');
  g.fillStyle = sky;
  g.fillRect(v.px0 - 10, top, v.px1 - v.px0 + 20, horizon - top);

  // Low sun on the horizon
  const sunX = arena.width * 0.32;
  const halo = g.createRadialGradient(sunX, horizon, 0, sunX, horizon, 140);
  halo.addColorStop(0, 'rgba(255, 230, 160, 0.8)');
  halo.addColorStop(1, 'rgba(255, 200, 120, 0)');
  g.fillStyle = halo;
  g.fillRect(sunX - 140, horizon - 140, 280, 140);
  g.fillStyle = '#fff0c4';
  g.beginPath();
  g.arc(sunX, horizon, 22, Math.PI, 0);
  g.fill();

  // Streaky sunset clouds
  for (let i = 0; i < 9; i++) {
    const cx = v.px0 + rng() * (v.px1 - v.px0);
    const cy = top + 6 + rng() * Math.max(6, horizon - top - 16);
    g.fillStyle = `rgba(255, ${150 + rng() * 60}, ${150 + rng() * 40}, ${0.25 + rng() * 0.25})`;
    g.beginPath();
    g.ellipse(cx, cy, 40 + rng() * 60, 2.5 + rng() * 2.5, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Sea
  const sea = g.createLinearGradient(0, horizon, 0, bottom);
  sea.addColorStop(0, '#e0896a');
  sea.addColorStop(0.08, '#7a5f7e');
  sea.addColorStop(0.3, '#2e5873');
  sea.addColorStop(1, '#123845');
  g.fillStyle = sea;
  g.fillRect(v.px0 - 10, horizon, v.px1 - v.px0 + 20, bottom - horizon);

  // Sun glitter path and wave lines
  for (let i = 0; i < 40; i++) {
    const y = horizon + 2 + Math.pow(rng(), 1.6) * (BACK_WALL_TOP + 40 - horizon);
    const spread = 6 + (y - horizon) * 0.9;
    g.fillStyle = `rgba(255, 225, 160, ${0.35 + rng() * 0.35})`;
    g.fillRect(sunX + (rng() - 0.5) * spread, y, 6 + rng() * 14, 1.2);
  }
  g.strokeStyle = 'rgba(200, 230, 255, 0.18)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 160; i++) {
    const x = v.px0 + rng() * (v.px1 - v.px0);
    const y = horizon + 6 + rng() * (bottom - horizon);
    const w = 6 + rng() * 14;
    g.beginPath();
    g.moveTo(x - w, y);
    g.quadraticCurveTo(x, y - 2.5, x + w, y);
    g.stroke();
  }

  // Sailboat silhouettes on the horizon
  for (const [bx, sz] of [
    [arena.width * 0.62, 1],
    [arena.width * 0.85, 0.7],
  ]) {
    g.fillStyle = '#3a2a45';
    g.beginPath();
    g.moveTo(bx - 9 * sz, horizon - 1);
    g.lineTo(bx + 9 * sz, horizon - 1);
    g.lineTo(bx + 6 * sz, horizon + 2);
    g.lineTo(bx - 6 * sz, horizon + 2);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(bx, horizon - 2);
    g.lineTo(bx, horizon - 20 * sz);
    g.lineTo(bx + 8 * sz, horizon - 3);
    g.closePath();
    g.fill();
  }

  // Wooden pilings standing in the water around the pier
  const piling = (x: number, y: number) => {
    g.fillStyle = 'rgba(200, 230, 255, 0.2)';
    g.beginPath();
    g.ellipse(x, y + 1, 9, 3, 0, 0, Math.PI * 2);
    g.fill();
    const grad = g.createLinearGradient(x - 5, 0, x + 5, 0);
    grad.addColorStop(0, '#7a5b3e');
    grad.addColorStop(1, '#3b2a1c');
    g.fillStyle = grad;
    g.fillRect(x - 5, y - 26, 10, 26);
    g.fillStyle = '#a3825e';
    g.beginPath();
    g.ellipse(x, y - 26, 5, 2.2, 0, 0, Math.PI * 2);
    g.fill();
  };
  for (let y = BACK_WALL_TOP + 30; y < bottom + 26; y += 64) {
    piling(-14, y);
    piling(arena.width + 14, y);
  }
}

function blobPath(g: Ctx, cx: number, cy: number, r: number, rng: Rng): void {
  const n = 11;
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.75 + rng() * 0.4);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * 0.75;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
}

function drawSnowFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorBase;
  g.fillRect(0, 0, arena.width, arena.height);

  // Soft drifts: blue-shadowed hollows and bright crests
  for (let i = 0; i < 80; i++) {
    const x = rng() * arena.width;
    const y = rng() * arena.height;
    const r = 30 + rng() * 70;
    const hollow = rng() < 0.55;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, hollow ? 'rgba(150, 175, 205, 0.18)' : 'rgba(255, 255, 255, 0.55)');
    grad.addColorStop(1, hollow ? 'rgba(150, 175, 205, 0)' : 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(x, y, r * 1.4, r, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Frozen pond in the middle plus scattered ice patches
  const icePatch = (cx: number, cy: number, r: number) => {
    blobPath(g, cx, cy, r, rng);
    const grad = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, '#d9f0fb');
    grad.addColorStop(1, t.floorAccent);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 2.5;
    for (let k = 0; k < 3; k++) {
      const ox = cx - r + rng() * r * 2;
      g.beginPath();
      g.moveTo(ox, cy - r);
      g.lineTo(ox + r * 0.5, cy + r);
      g.stroke();
    }
    g.strokeStyle = 'rgba(120, 160, 200, 0.35)';
    g.lineWidth = 0.8;
    for (let k = 0; k < 4; k++) {
      let x = cx + (rng() - 0.5) * r;
      let y = cy + (rng() - 0.5) * r * 0.6;
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 4; j++) {
        x += (rng() - 0.5) * 22;
        y += (rng() - 0.5) * 16;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.restore();
  };
  icePatch(arena.width / 2, arena.height / 2, 140);
  for (let i = 0; i < 6; i++) {
    icePatch(90 + rng() * (arena.width - 180), 80 + rng() * (arena.height - 160), 26 + rng() * 34);
  }

  // Footprint trails
  for (let trail = 0; trail < 6; trail++) {
    let x = rng() * arena.width;
    let y = rng() * arena.height;
    let a = rng() * Math.PI * 2;
    for (let step = 0; step < 16; step++) {
      a += (rng() - 0.5) * 0.4;
      x += Math.cos(a) * 16;
      y += Math.sin(a) * 16;
      const side = step % 2 === 0 ? 1 : -1;
      g.fillStyle = 'rgba(120, 145, 180, 0.28)';
      g.beginPath();
      g.ellipse(x - Math.sin(a) * 5 * side, y + Math.cos(a) * 5 * side, 3.6, 2.2, a, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Rocks poking through the snow
  for (let i = 0; i < 26; i++) {
    const x = rng() * arena.width;
    const y = rng() * arena.height;
    const r = 3 + rng() * 6;
    g.fillStyle = '#7d8896';
    g.beginPath();
    g.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f7fbff';
    g.beginPath();
    g.ellipse(x - r * 0.2, y - r * 0.4, r * 1.1, r * 0.55, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Sparkles
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rng() < 0.7 ? 'rgba(255,255,255,0.95)' : 'rgba(180, 220, 255, 0.9)';
    g.fillRect(rng() * arena.width, rng() * arena.height, 1.2, 1.2);
  }
}

function drawDockFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  // Water visible between the boards
  g.fillStyle = t.floorGrout;
  g.fillRect(0, 0, arena.width, arena.height);
  g.strokeStyle = 'rgba(140, 210, 230, 0.25)';
  g.lineWidth = 1;
  for (let i = 0; i < 120; i++) {
    const x = rng() * arena.width;
    const y = rng() * arena.height;
    g.beginPath();
    g.moveTo(x - 5, y);
    g.quadraticCurveTo(x, y - 2, x + 5, y);
    g.stroke();
  }

  const rowH = 24;
  for (let y = 0; y < arena.height; y += rowH) {
    let x = -rng() * 150;
    while (x < arena.width) {
      const len = 120 + rng() * 150;
      if (rng() < 0.04 && y > 60 && y < arena.height - 60) {
        // A missing board: leave a gap with a lapping highlight
        g.strokeStyle = 'rgba(180, 230, 240, 0.4)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + 10, y + rowH / 2);
        g.quadraticCurveTo(x + len / 2, y + rowH / 2 - 3, x + len - 10, y + rowH / 2);
        g.stroke();
        x += len;
        continue;
      }
      const base = shade(mixColor(t.floorBase, t.floorAlt, rng()), (rng() - 0.5) * 0.14);
      const grad = g.createLinearGradient(0, y, 0, y + rowH);
      grad.addColorStop(0, shade(base, 0.1));
      grad.addColorStop(1, shade(base, -0.08));
      g.fillStyle = grad;
      g.fillRect(x + 1.5, y + 2, len - 3, rowH - 4);
      // Weathered grain
      g.strokeStyle = 'rgba(80, 55, 30, 0.2)';
      g.lineWidth = 0.9;
      for (let k = 0; k < 3; k++) {
        const gy = y + 5 + rng() * (rowH - 10);
        g.beginPath();
        g.moveTo(x + 4, gy);
        g.lineTo(x + len - 4, gy + (rng() - 0.5) * 2);
        g.stroke();
      }
      // Salt-bleached patch
      if (rng() < 0.3) {
        g.fillStyle = 'rgba(255, 250, 235, 0.12)';
        g.fillRect(x + 10 + rng() * (len - 50), y + 3, 30, rowH - 6);
      }
      // Nails
      g.fillStyle = 'rgba(40, 30, 25, 0.6)';
      for (const nx of [x + 6, x + len - 6]) {
        g.beginPath();
        g.arc(nx, y + 7, 1.2, 0, Math.PI * 2);
        g.arc(nx, y + rowH - 7, 1.2, 0, Math.PI * 2);
        g.fill();
      }
      x += len;
    }
  }

  // Tar stains
  for (let i = 0; i < 14; i++) {
    const sx = rng() * arena.width;
    const sy = rng() * arena.height;
    const r = 8 + rng() * 18;
    const tar = g.createRadialGradient(sx, sy, 0, sx, sy, r);
    tar.addColorStop(0, 'rgba(30, 20, 15, 0.35)');
    tar.addColorStop(1, 'rgba(30, 20, 15, 0)');
    g.fillStyle = tar;
    g.fillRect(sx - r, sy - r, r * 2, r * 2);
  }

  // Coiled ropes
  for (const [rx, ry] of [
    [90, 80],
    [arena.width - 90, arena.height - 80],
    [arena.width / 2 - 120, arena.height / 2 + 60],
    [arena.width / 2 + 120, arena.height / 2 - 60],
  ]) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(rx + 2, ry + 3, 17, 0, Math.PI * 2);
    g.fill();
    for (let r = 16; r > 2; r -= 3) {
      g.strokeStyle = '#7a6440';
      g.lineWidth = 3.2;
      g.beginPath();
      g.arc(rx, ry, r, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = t.floorAccent;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(rx, ry, r, 0, Math.PI * 2);
      g.stroke();
    }
  }

  // Fishing net draped near a corner
  g.save();
  g.translate(arena.width - 160, 70);
  g.rotate(0.2);
  g.strokeStyle = 'rgba(60, 80, 70, 0.45)';
  g.lineWidth = 1;
  g.beginPath();
  for (let k = 0; k <= 70; k += 7) {
    g.moveTo(k, 0);
    g.lineTo(k + 10, 50);
    g.moveTo(0, k * 0.7);
    g.lineTo(80, k * 0.7 + 4);
  }
  g.stroke();
  g.restore();
}

function palisadeFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  const logW = 10;
  for (let x = 0; x < w; x += logW) {
    const tone = shade(t.wallFront, (rng() - 0.5) * 0.16);
    const grad = g.createLinearGradient(x, 0, x + logW, 0);
    grad.addColorStop(0, shade(tone, 0.22));
    grad.addColorStop(0.5, tone);
    grad.addColorStop(1, shade(tone, -0.35));
    g.fillStyle = grad;
    g.fillRect(x, 0, logW, H);
    g.fillStyle = 'rgba(30, 18, 10, 0.5)';
    g.fillRect(x + logW - 1, 0, 1, H);
    if (rng() < 0.35) {
      g.fillStyle = 'rgba(40, 25, 12, 0.45)';
      g.beginPath();
      g.ellipse(x + logW / 2, H * (0.2 + rng() * 0.6), 1.6, 2.4, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Rope lashings
  for (const fr of [0.3, 0.72]) {
    const by = H * fr - 2;
    g.fillStyle = shade(t.wallTrim, -0.25);
    g.fillRect(0, by, w, 4.5);
    g.strokeStyle = t.wallTrim;
    g.lineWidth = 1.3;
    g.beginPath();
    for (let x = 0; x < w; x += 3.5) {
      g.moveTo(x, by + 4.5);
      g.lineTo(x + 3, by);
    }
    g.stroke();
  }
}

function palisadeTop(g: Ctx, t: ArenaTheme, w: number, topH: number, rng: Rng): void {
  g.fillStyle = t.wallTopDark;
  g.fillRect(0, 0, w, topH);
  const d = 10;
  const rows = Math.max(1, Math.round(topH / TILT / d));
  const rowStep = topH / rows;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 === 0 ? 0 : d / 2;
    for (let x = d / 2 - off; x < w + d / 2; x += d) {
      const cx = Math.min(w - d / 2, Math.max(d / 2, x));
      const cy = rowStep * (r + 0.5);
      const rx = d / 2;
      const ry = Math.min(rowStep / 2, (d / 2) * TILT + 0.5);
      g.fillStyle = shade(t.wallTop, -0.25);
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = shade('#c9a27a', (rng() - 0.5) * 0.15);
      g.beginPath();
      g.ellipse(cx, cy, rx - 1.4, ry - 1, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(110, 75, 40, 0.5)';
      g.lineWidth = 0.6;
      g.beginPath();
      g.ellipse(cx, cy, (rx - 1.4) * 0.55, (ry - 1) * 0.55, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
}

function postFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  g.strokeStyle = 'rgba(40, 25, 12, 0.35)';
  g.lineWidth = 0.8;
  for (let i = 0; i < w / 5; i++) {
    const x = rng() * w;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (rng() - 0.5) * 3, H);
    g.stroke();
  }
  // Rope wraps
  for (const by of [H * 0.25, H * 0.25 + 7]) {
    g.fillStyle = shade(t.pillarBand, -0.3);
    g.fillRect(0, by, w, 5);
    g.strokeStyle = t.pillarBand;
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x < w; x += 3) {
      g.moveTo(x, by + 5);
      g.lineTo(x + 3, by);
    }
    g.stroke();
  }
  // Wet, algae-darkened base
  const wet = g.createLinearGradient(0, H * 0.6, 0, H);
  wet.addColorStop(0, 'rgba(30, 60, 50, 0)');
  wet.addColorStop(1, 'rgba(30, 60, 50, 0.5)');
  g.fillStyle = wet;
  g.fillRect(0, H * 0.6, w, H * 0.4);
}

function postTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  g.fillStyle = shade(t.pillarTop, 0.25);
  g.fillRect(0, 0, w, topH);
  g.strokeStyle = 'rgba(90, 60, 30, 0.45)';
  g.lineWidth = 0.8;
  for (let k = 1; k <= 4; k++) {
    g.beginPath();
    g.ellipse(w / 2, topH / 2, (w / 2) * (k / 4.6), (topH / 2) * (k / 4.6), 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(w / 2, topH / 2);
  g.lineTo(w * 0.9, topH * 0.15);
  g.stroke();
}

/** Snow piled on top of an object, drooping a little over the front and side edges. */
function snowCover(g: Ctx, w: number, topH: number, rng: Rng): void {
  const grad = g.createLinearGradient(0, 0, 0, topH);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#dde9f4');
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(1.5, 1, w - 3, topH - 1, Math.min(5, topH / 3));
  g.fill();
  for (let x = 3; x < w - 1; x += 5 + rng() * 3) {
    g.beginPath();
    g.arc(x, topH, 1.8 + rng() * 1.8, 0, Math.PI);
    g.fill();
  }
  for (let y = 3; y < topH - 1; y += 4) {
    g.beginPath();
    g.arc(w, y, 1.4 + rng() * 1.2, -Math.PI / 2, Math.PI / 2);
    g.fill();
  }
  for (let i = 0; i < (w * topH) / 60; i++) {
    g.fillStyle = 'rgba(160, 200, 240, 0.6)';
    g.fillRect(2 + rng() * (w - 4), 1 + rng() * (topH - 2), 1, 1);
  }
}

function drawFloorLighting(g: Ctx, t: ArenaTheme, arena: ArenaMap): void {
  // Broad key light from the upper-left
  const key = g.createLinearGradient(0, 0, arena.width, arena.height);
  key.addColorStop(0, `rgba(${t.sunRgb}, ${t.night ? 0.06 : 0.14})`);
  key.addColorStop(0.55, 'rgba(0,0,0,0)');
  key.addColorStop(1, `rgba(0,0,0,${t.night ? 0.22 : 0.14})`);
  g.fillStyle = key;
  g.fillRect(0, 0, arena.width, arena.height);

  // Ambient occlusion where the floor meets the outer walls
  const ao = 46;
  const edges: [number, number, number, number, number, number, number, number][] = [
    [0, 28, 0, 28 + ao, 0, 28, arena.width, ao],
    [0, arena.height - 28, 0, arena.height - 28 - ao, 0, arena.height - 28 - ao, arena.width, ao],
    [28, 0, 28 + ao, 0, 28, 0, ao, arena.height],
    [arena.width - 28, 0, arena.width - 28 - ao, 0, arena.width - 28 - ao, 0, ao, arena.height],
  ];
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, 'rgba(0,0,0,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(rx, ry, rw, rh);
  }
}

/** Directional cast shadows of every static obstacle, softened with shadowBlur. */
function drawObstacleShadows(g: Ctx, t: ArenaTheme, arena: ArenaMap, view: View): void {
  const far = 20000;
  g.save();
  g.shadowColor = t.castShadow;
  g.shadowBlur = Math.max(2, 7 * view.s);
  g.shadowOffsetX = far * view.s;
  g.fillStyle = '#000';
  for (const obs of arena.obstacles) {
    const H = obstacleHeight(obs, arena);
    const dx = H * 0.5;
    const dy = H * 0.62;
    const x = obs.x - far;
    const { y, w, h } = obs;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w + dx, y + dy);
    g.lineTo(x + w + dx, y + h + dy);
    g.lineTo(x + dx, y + h + dy);
    g.lineTo(x, y + h);
    g.closePath();
    g.fill();
  }
  g.restore();

  // Tight contact shadow hugging each footprint
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (const obs of arena.obstacles) {
    g.fillRect(obs.x - 2, obs.y + obs.h - 2, obs.w + 6, 7);
  }
}

/** Screen-space outline of an obstacle (used for x-ray clipping). */
export function obstacleOutline(sp: ObstacleSprite): [number, number][] {
  const o = sp.obs;
  const H = sp.height;
  const lean = H * SKEW;
  const x0 = o.x - lean;
  const y0 = o.y * TILT - H;
  const topH = o.h * TILT;
  return [
    [x0, y0],
    [x0 + o.w, y0],
    [x0 + o.w + lean, y0 + H],
    [x0 + o.w + lean, y0 + topH + H],
    [x0 + lean, y0 + topH + H],
    [x0, y0 + topH],
  ];
}

function verticalGradient(g: Ctx, h: number, light: string, dark: string): CanvasGradient {
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, light);
  grad.addColorStop(1, dark);
  return grad;
}

function faceShading(g: Ctx, w: number, h: number): void {
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
}

function crateCorner(g: Ctx, t: ArenaTheme, x: number, y: number, w: number, h: number): void {
  g.fillStyle = t.crateMetal;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath();
  g.arc(x + w / 2, y + h / 2, 1.1, 0, Math.PI * 2);
  g.fill();
}
