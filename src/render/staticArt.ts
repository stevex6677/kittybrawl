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
  if (theme.backdrop === 'bamboo') drawBambooBackdrop(g, theme, arena, view, rng);
  else if (theme.backdrop === 'shoji') drawShojiBackdrop(g, theme, arena, view, rng);
  else if (theme.backdrop === 'snowpeaks') drawSnowBackdrop(g, arena, view, rng);
  else if (theme.backdrop === 'volcano') drawVolcanoBackdrop(g, arena, view, rng);
  else if (theme.backdrop === 'sea') drawSeaBackdrop(g, arena, view, rng);
  else drawNightBackdrop(g, theme, arena, view, rng);

  // Floor plane space (world x/y, squashed by TILT)
  g.setTransform(view.s, 0, 0, view.s * TILT, view.ox, view.oy);
  g.save();
  g.beginPath();
  g.rect(0, 0, arena.width, arena.height);
  g.clip();
  if (theme.floorStyle === 'flagstone') drawFlagstoneFloor(g, theme, arena, rng);
  else if (theme.floorStyle === 'dojo') drawDojoFloor(g, theme, arena, rng);
  else if (theme.floorStyle === 'snow') drawSnowFloor(g, theme, arena, rng);
  else if (theme.floorStyle === 'basalt') drawBasaltFloor(g, theme, arena, rng);
  else if (theme.floorStyle === 'dock') drawDockFloor(g, theme, arena, rng);
  else drawTempleFloor(g, theme, arena, rng);
  drawFloorLighting(g, theme, arena);
  drawObstacleShadows(g, theme, arena, view);
  g.restore();

  return c;
}

function drawBambooBackdrop(g: Ctx, _theme: ArenaTheme, _arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;

  // Dark garden soil/grass behind everything
  const ground = g.createLinearGradient(0, top, 0, bottom);
  ground.addColorStop(0, '#0f1f15');
  ground.addColorStop(1, '#1d3624');
  g.fillStyle = ground;
  g.fillRect(v.px0 - 10, top, v.px1 - v.px0 + 20, bottom - top);

  const drawStalks = (
    count: number,
    minW: number,
    maxW: number,
    light: string,
    dark: string,
    leafColor: string,
    leafAlpha: number
  ) => {
    for (let i = 0; i < count; i++) {
      const x = v.px0 - 20 + rng() * (v.px1 - v.px0 + 40);
      const w = minW + rng() * (maxW - minW);
      const grad = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      grad.addColorStop(0, light);
      grad.addColorStop(0.55, dark);
      grad.addColorStop(1, shade(dark, -0.35));
      g.fillStyle = grad;
      g.fillRect(x - w / 2, top, w, bottom - top);

      // Segment nodes
      let y = top + rng() * 30;
      while (y < bottom) {
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.fillRect(x - w / 2, y, w, 1.6);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(x - w / 2, y + 1.6, w, 1);
        y += 26 + rng() * 18;
      }

      // Leaf sprays
      g.fillStyle = leafColor;
      g.globalAlpha = leafAlpha;
      const sprays = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < sprays; k++) {
        const ly = top + rng() * (bottom - top);
        const dir = rng() < 0.5 ? -1 : 1;
        for (let l = 0; l < 4; l++) {
          const len = 16 + rng() * 14;
          const ang = dir * (0.35 + l * 0.22) + (dir < 0 ? Math.PI : 0);
          g.save();
          g.translate(x, ly + l * 3);
          g.rotate(ang);
          g.beginPath();
          g.ellipse(len / 2, 0, len / 2, 2.4, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
      g.globalAlpha = 1;
    }
  };

  drawStalks(70, 4, 7, '#2a4c30', '#1a3420', '#24472a', 0.8);
  drawStalks(34, 7, 11, '#6fa456', '#3d7036', '#4f8a3c', 0.9);

  // Atmospheric haze toward the arena wall
  const haze = g.createLinearGradient(0, -78, 0, -28);
  haze.addColorStop(0, 'rgba(20, 38, 27, 0)');
  haze.addColorStop(1, 'rgba(20, 38, 27, 0.55)');
  g.fillStyle = haze;
  g.fillRect(v.px0 - 10, -78, v.px1 - v.px0 + 20, 50);

}

function drawShojiBackdrop(g: Ctx, _theme: ArenaTheme, _arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;
  g.fillStyle = '#24170f';
  g.fillRect(v.px0 - 10, top, v.px1 - v.px0 + 20, bottom - top);

  const panelW = 84;
  const postW = 12;
  const startX = Math.floor((v.px0 - 20) / (panelW + postW)) * (panelW + postW);
  const beamY = -72;
  for (let x = startX; x < v.px1 + 20; x += panelW + postW) {
    // Warm paper glowing from lanterns behind
    const px = x + postW;
    const paper = g.createLinearGradient(0, top, 0, bottom);
    paper.addColorStop(0, '#f6e4bd');
    paper.addColorStop(0.5, '#efd6a2');
    paper.addColorStop(1, '#c9a873');
    g.fillStyle = paper;
    g.fillRect(px, top, panelW, bottom - top);

    // Uneven backlight blooms
    const glowY = top + rng() * (bottom - top);
    const bloom = g.createRadialGradient(px + panelW / 2, glowY, 0, px + panelW / 2, glowY, 120);
    bloom.addColorStop(0, 'rgba(255, 236, 190, 0.55)');
    bloom.addColorStop(1, 'rgba(255, 236, 190, 0)');
    g.fillStyle = bloom;
    g.fillRect(px, top, panelW, bottom - top);

    // Kumiko lattice
    g.strokeStyle = 'rgba(70, 42, 22, 0.75)';
    g.lineWidth = 1.6;
    g.beginPath();
    for (let lx = px + panelW / 4; lx < px + panelW - 1; lx += panelW / 4) {
      g.moveTo(lx, top);
      g.lineTo(lx, bottom);
    }
    for (let ly = beamY - 200; ly < bottom; ly += 22) {
      g.moveTo(px, ly);
      g.lineTo(px + panelW, ly);
    }
    g.stroke();

    // Posts
    const post = g.createLinearGradient(x, 0, x + postW, 0);
    post.addColorStop(0, '#5a3922');
    post.addColorStop(0.5, '#3a2416');
    post.addColorStop(1, '#22150c');
    g.fillStyle = post;
    g.fillRect(x, top, postW, bottom - top);
  }

  // Heavy lintel beam above the north wall
  const beam = g.createLinearGradient(0, beamY, 0, beamY + 14);
  beam.addColorStop(0, '#5f3e27');
  beam.addColorStop(1, '#2b1a10');
  g.fillStyle = beam;
  g.fillRect(v.px0 - 10, beamY, v.px1 - v.px0 + 20, 14);

  // Hanging paper lanterns on the beam
  for (let i = 0; i < 6; i++) {
    const lx = 110 + i * 196;
    const ly = beamY + 30;
    g.strokeStyle = '#1b110a';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(lx, beamY + 14);
    g.lineTo(lx, ly - 13);
    g.stroke();
    const glow = g.createRadialGradient(lx, ly, 0, lx, ly, 46);
    glow.addColorStop(0, 'rgba(255, 190, 100, 0.55)');
    glow.addColorStop(1, 'rgba(255, 190, 100, 0)');
    g.fillStyle = glow;
    g.fillRect(lx - 46, ly - 46, 92, 92);
    const body = g.createRadialGradient(lx - 3, ly - 4, 1, lx, ly, 13);
    body.addColorStop(0, '#fff1c9');
    body.addColorStop(0.6, '#ff9d4d');
    body.addColorStop(1, '#c4452b');
    g.fillStyle = body;
    g.beginPath();
    g.ellipse(lx, ly, 10, 13, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120, 40, 20, 0.6)';
    g.lineWidth = 0.8;
    for (let r = -8; r <= 8; r += 4) {
      g.beginPath();
      g.ellipse(lx, ly + r, Math.sqrt(Math.max(0, 1 - (r * r) / 169)) * 10, 1.2, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#2a1a10';
    g.fillRect(lx - 5, ly - 15, 10, 3);
    g.fillRect(lx - 5, ly + 12, 10, 3);
  }

  // Dim the far edges a little so the arena pops
  const dim = g.createLinearGradient(0, beamY - 40, 0, beamY + 80);
  dim.addColorStop(0, 'rgba(20, 10, 5, 0.25)');
  dim.addColorStop(1, 'rgba(20, 10, 5, 0)');
  g.fillStyle = dim;
  g.fillRect(v.px0 - 10, beamY - 40, v.px1 - v.px0 + 20, 120);
}

function drawNightBackdrop(g: Ctx, _theme: ArenaTheme, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;

  // Stars
  for (let i = 0; i < 180; i++) {
    const x = v.px0 + rng() * (v.px1 - v.px0);
    const y = top + rng() * (bottom - top);
    const r = rng() < 0.9 ? 0.5 + rng() * 0.6 : 1.2 + rng() * 0.6;
    g.fillStyle = `rgba(220, 230, 255, ${0.25 + rng() * 0.6})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Moon
  const mx = arena.width * 0.8;
  const my = Math.max(top + 30, (v.py0 - 34) / 2 - 4);
  const halo = g.createRadialGradient(mx, my, 6, mx, my, 120);
  halo.addColorStop(0, 'rgba(200, 220, 255, 0.35)');
  halo.addColorStop(1, 'rgba(200, 220, 255, 0)');
  g.fillStyle = halo;
  g.fillRect(mx - 120, my - 120, 240, 240);
  const moon = g.createRadialGradient(mx - 6, my - 6, 2, mx, my, 22);
  moon.addColorStop(0, '#fbfdff');
  moon.addColorStop(1, '#c9d6ef');
  g.fillStyle = moon;
  g.beginPath();
  g.arc(mx, my, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(150, 165, 200, 0.35)';
  for (const [cx, cy, cr] of [
    [-6, -4, 4],
    [5, 6, 3],
    [7, -7, 2.2],
  ]) {
    g.beginPath();
    g.arc(mx + cx, my + cy, cr, 0, Math.PI * 2);
    g.fill();
  }

  // Layered mountain silhouettes behind the north wall
  const ridge = (baseY: number, amp: number, color: string, step: number) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(v.px0 - 20, bottom);
    let y = baseY;
    for (let x = v.px0 - 20; x <= v.px1 + 20; x += step) {
      y = baseY - rng() * amp;
      g.lineTo(x, y);
    }
    g.lineTo(v.px1 + 20, bottom);
    g.closePath();
    g.fill();
  };
  ridge(-48, 30, '#151c38', 38);
  ridge(-38, 16, '#1b2344', 24);

  // Pagoda silhouette
  const pgx = arena.width * 0.22;
  g.fillStyle = '#10162e';
  for (let tier = 0; tier < 4; tier++) {
    const ty = -38 - tier * 13;
    const tw = 46 - tier * 8;
    g.beginPath();
    g.moveTo(pgx - tw / 2 - 6, ty);
    g.quadraticCurveTo(pgx, ty - 9, pgx + tw / 2 + 6, ty);
    g.lineTo(pgx + tw / 2 - 2, ty - 4);
    g.lineTo(pgx - tw / 2 + 2, ty - 4);
    g.closePath();
    g.fill();
    g.fillRect(pgx - tw / 2 + 6, ty - 4, tw - 12, 13);
  }
  g.fillRect(pgx - 1, -102, 2, 14);

  // Low mist
  const mist = g.createLinearGradient(0, -68, 0, -28);
  mist.addColorStop(0, 'rgba(120, 140, 200, 0)');
  mist.addColorStop(1, 'rgba(120, 140, 200, 0.22)');
  g.fillStyle = mist;
  g.fillRect(v.px0 - 10, -68, v.px1 - v.px0 + 20, 40);
}

// ---------------------------------------------------------------------------
// Floors (drawn in floor-plane space: world coordinates, y squashed by TILT)
// ---------------------------------------------------------------------------

function drawFlagstoneFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorGrout;
  g.fillRect(0, 0, arena.width, arena.height);

  let y = 0;
  while (y < arena.height) {
    const rowH = 46 + rng() * 22;
    let x = -rng() * 60;
    while (x < arena.width) {
      const sw = 52 + rng() * 72;
      const base = mixColor(t.floorBase, t.floorAlt, rng());
      g.fillStyle = base;
      g.beginPath();
      g.roundRect(x + 2, y + 2, sw - 4, rowH - 4, 7);
      g.fill();

      // Bevel: light top-left, dark bottom-right
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x + 5, y + rowH - 4);
      g.lineTo(x + 4, y + 4);
      g.lineTo(x + sw - 5, y + 4);
      g.stroke();
      g.strokeStyle = 'rgba(60,45,25,0.22)';
      g.beginPath();
      g.moveTo(x + sw - 4, y + 5);
      g.lineTo(x + sw - 4, y + rowH - 4);
      g.lineTo(x + 5, y + rowH - 4);
      g.stroke();

      // Speckles / weathering
      for (let k = 0; k < 7; k++) {
        g.fillStyle = `rgba(90, 75, 50, ${0.08 + rng() * 0.14})`;
        g.beginPath();
        g.arc(x + 6 + rng() * (sw - 12), y + 6 + rng() * (rowH - 12), 0.6 + rng() * 1.6, 0, Math.PI * 2);
        g.fill();
      }
      x += sw;
    }
    y += rowH;
  }

  // Moss creeping along grout
  for (let i = 0; i < 70; i++) {
    const cx = rng() * arena.width;
    const cy = rng() * arena.height;
    for (let k = 0; k < 7; k++) {
      g.fillStyle = `rgba(110, 145, 70, ${0.12 + rng() * 0.22})`;
      g.beginPath();
      g.arc(cx + (rng() - 0.5) * 22, cy + (rng() - 0.5) * 12, 1.5 + rng() * 4, 0, Math.PI * 2);
      g.fill();
    }
  }

  drawCracks(g, arena, rng, 'rgba(80, 62, 38, 0.35)', 22);

  // Zen sand garden circle in the center
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  g.fillStyle = '#e7dec7';
  g.beginPath();
  g.arc(cx, cy, 72, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(150, 132, 100, 0.45)';
  g.lineWidth = 1.4;
  for (let r = 10; r < 72; r += 7) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = 'rgba(120, 104, 76, 0.7)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(cx, cy, 74, 0, Math.PI * 2);
  g.stroke();
  // Two small rocks in the sand
  for (const [rx, ry, rr] of [
    [cx - 18, cy - 8, 8],
    [cx + 20, cy + 12, 6],
  ]) {
    g.fillStyle = 'rgba(80,70,55,0.3)';
    g.beginPath();
    g.ellipse(rx + 3, ry + 3, rr * 1.2, rr, 0, 0, Math.PI * 2);
    g.fill();
    const rock = g.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, rr * 1.2);
    rock.addColorStop(0, '#9aa09a');
    rock.addColorStop(1, '#4f5550');
    g.fillStyle = rock;
    g.beginPath();
    g.ellipse(rx, ry, rr * 1.2, rr, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Fallen leaves
  for (let i = 0; i < 55; i++) {
    const lx = rng() * arena.width;
    const ly = rng() * arena.height;
    g.save();
    g.translate(lx, ly);
    g.rotate(rng() * Math.PI * 2);
    g.fillStyle = t.ambientColors[Math.floor(rng() * t.ambientColors.length)];
    g.globalAlpha = 0.55 + rng() * 0.35;
    g.beginPath();
    g.ellipse(0, 0, 4.5, 2, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.globalAlpha = 1;
}

function drawDojoFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorGrout;
  g.fillRect(0, 0, arena.width, arena.height);

  const rowH = 26;
  for (let y = 0; y < arena.height; y += rowH) {
    let x = -rng() * 200;
    while (x < arena.width) {
      const len = 150 + rng() * 190;
      const base = shade(mixColor(t.floorBase, t.floorAlt, rng()), (rng() - 0.5) * 0.12);
      const grad = g.createLinearGradient(0, y, 0, y + rowH);
      grad.addColorStop(0, shade(base, 0.08));
      grad.addColorStop(1, shade(base, -0.06));
      g.fillStyle = grad;
      g.fillRect(x + 1, y + 1, len - 2, rowH - 2);

      // Grain
      g.strokeStyle = 'rgba(110, 66, 28, 0.16)';
      g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        const gy = y + 5 + rng() * (rowH - 10);
        const phase = rng() * 10;
        g.beginPath();
        g.moveTo(x + 2, gy);
        for (let gx = x + 2; gx < x + len - 2; gx += 14) {
          g.lineTo(gx, gy + Math.sin(gx * 0.05 + phase) * 1.6);
        }
        g.stroke();
      }
      if (rng() < 0.35) {
        g.fillStyle = 'rgba(100, 58, 22, 0.3)';
        g.beginPath();
        g.ellipse(x + 20 + rng() * (len - 40), y + rowH / 2, 5, 2.4, 0, 0, Math.PI * 2);
        g.fill();
      }
      // Nails
      g.fillStyle = 'rgba(50, 30, 15, 0.45)';
      for (const nx of [x + 6, x + len - 6]) {
        g.beginPath();
        g.arc(nx, y + 7, 1.2, 0, Math.PI * 2);
        g.arc(nx, y + rowH - 7, 1.2, 0, Math.PI * 2);
        g.fill();
      }
      x += len;
    }
  }

  // Central tatami training area
  const matW = 120;
  const matH = 60;
  const areaX = 300;
  const cols = 5;
  const rows = Math.round((arena.height * 0.6) / matH);
  const areaY = (arena.height - rows * matH) / 2;
  g.fillStyle = 'rgba(40, 22, 10, 0.45)';
  g.fillRect(areaX - 4, areaY - 4, cols * matW + 8, rows * matH + 8);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const mx = areaX + c * matW;
      const my = areaY + r * matH;
      const base = shade(t.floorAccent, (rng() - 0.5) * 0.08);
      g.fillStyle = base;
      g.fillRect(mx + 1, my + 1, matW - 2, matH - 2);
      // Woven rush texture
      g.strokeStyle = 'rgba(120, 110, 60, 0.18)';
      g.lineWidth = 1;
      g.beginPath();
      for (let lx = mx + 3; lx < mx + matW - 2; lx += 3) {
        g.moveTo(lx, my + 4);
        g.lineTo(lx, my + matH - 4);
      }
      g.stroke();
      // Heri border bands on long edges
      g.fillStyle = '#2f4a37';
      g.fillRect(mx + 1, my + 1, matW - 2, 4);
      g.fillRect(mx + 1, my + matH - 5, matW - 2, 4);
      g.fillStyle = 'rgba(230, 200, 120, 0.5)';
      for (let dx = mx + 6; dx < mx + matW - 4; dx += 8) {
        g.fillRect(dx, my + 2.5, 2, 1);
        g.fillRect(dx, my + matH - 3.5, 2, 1);
      }
    }
  }

  // Ink-brush ensō circle in the center
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  g.strokeStyle = 'rgba(30, 18, 12, 0.55)';
  g.lineCap = 'round';
  const steps = 60;
  for (let i = 0; i < steps; i++) {
    const a0 = -2.2 + (i / steps) * Math.PI * 1.85;
    const a1 = -2.2 + ((i + 1) / steps) * Math.PI * 1.85;
    g.lineWidth = 3 + Math.sin((i / steps) * Math.PI) * 10;
    g.beginPath();
    g.arc(cx, cy, 128, a0, a1);
    g.stroke();
  }
  g.lineCap = 'butt';
}

function drawTempleFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorGrout;
  g.fillRect(0, 0, arena.width, arena.height);

  const slab = 75;
  for (let y = 0; y < arena.height; y += slab) {
    for (let x = 0; x < arena.width; x += slab) {
      const alt = ((x / slab + y / slab) & 1) === 0;
      const base = shade(alt ? t.floorBase : t.floorAlt, (rng() - 0.5) * 0.1);
      g.fillStyle = base;
      g.fillRect(x + 2, y + 2, slab - 4, slab - 4);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(x + 2, y + 2, slab - 4, 3);
      g.fillRect(x + 2, y + 2, 3, slab - 4);
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x + 2, y + slab - 5, slab - 4, 3);
      g.fillRect(x + slab - 5, y + 2, 3, slab - 4);
      if (rng() < 0.18) {
        // Chipped corner
        g.fillStyle = t.floorGrout;
        g.beginPath();
        g.moveTo(x + slab - 2, y + slab - 2);
        g.lineTo(x + slab - 2 - 8 - rng() * 8, y + slab - 2);
        g.lineTo(x + slab - 2, y + slab - 2 - 8 - rng() * 8);
        g.closePath();
        g.fill();
      }
    }
  }

  drawCracks(g, arena, rng, 'rgba(25, 30, 45, 0.45)', 30);

  // Grass tufts between slabs
  for (let i = 0; i < 40; i++) {
    const gx = Math.round(rng() * (arena.width / slab)) * slab;
    const gy = rng() * arena.height;
    g.strokeStyle = `rgba(90, 140, 100, ${0.3 + rng() * 0.3})`;
    g.lineWidth = 1.2;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.moveTo(gx, gy);
      g.lineTo(gx + (rng() - 0.5) * 8, gy - 4 - rng() * 6);
      g.stroke();
    }
  }

  // Moonlit puddles
  for (let i = 0; i < 9; i++) {
    const px = 80 + rng() * (arena.width - 160);
    const py = 80 + rng() * (arena.height - 160);
    const pr = 14 + rng() * 22;
    const grad = g.createRadialGradient(px, py, 0, px, py, pr);
    grad.addColorStop(0, 'rgba(170, 195, 240, 0.22)');
    grad.addColorStop(1, 'rgba(170, 195, 240, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(px, py, pr * 1.5, pr, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Glowing ritual mandala in the center
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  g.save();
  g.shadowColor = t.floorAccent;
  g.shadowBlur = 8;
  g.strokeStyle = 'rgba(127, 216, 255, 0.32)';
  g.lineWidth = 2;
  for (const r of [56, 120, 150]) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 1.4;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 56);
    g.lineTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
    g.stroke();
  }
  // Rune glyphs around the outer ring
  g.strokeStyle = 'rgba(160, 230, 255, 0.55)';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const gx = cx + Math.cos(a) * 135;
    const gy = cy + Math.sin(a) * 135;
    drawGlyph(g, gx, gy, 5, rng);
  }
  g.restore();
}

function drawGlyph(g: Ctx, x: number, y: number, size: number, rng: Rng): void {
  g.beginPath();
  const strokes = 2 + Math.floor(rng() * 3);
  for (let k = 0; k < strokes; k++) {
    const ax = x + (rng() - 0.5) * size * 2;
    const ay = y + (rng() - 0.5) * size * 2;
    g.moveTo(ax, ay);
    g.lineTo(x + (rng() - 0.5) * size * 2, y + (rng() - 0.5) * size * 2);
  }
  g.stroke();
}

function drawCracks(g: Ctx, arena: ArenaMap, rng: Rng, color: string, count: number): void {
  g.strokeStyle = color;
  g.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    let x = rng() * arena.width;
    let y = rng() * arena.height;
    let ang = rng() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    const segs = 3 + Math.floor(rng() * 4);
    for (let k = 0; k < segs; k++) {
      ang += (rng() - 0.5) * 1.4;
      const len = 5 + rng() * 10;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      g.lineTo(x, y);
    }
    g.stroke();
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

  const paintFace = (faceW: number, rng: Rng) => {
    g.beginPath();
    g.rect(0, 0, faceW, H);
    g.clip();
    if (obs.kind === 'crate') crateFace(g, theme, faceW, H);
    else if (obs.kind === 'pillar') pillarFace(g, theme, faceW, H, rng);
    else wallFace(g, theme, faceW, H, rng, role);
  };

  // East side face: local (u = depth along y in world units, v = down from top)
  // maps to (w + v*SKEW, u*TILT + v).
  g.save();
  g.transform(0, TILT, SKEW, 1, w, 0);
  paintFace(obs.h, mulberry32(hashString(seed + ':side')));
  // Side faces turn away from the upper-left key light
  const sideShade = g.createLinearGradient(0, 0, 0, H);
  sideShade.addColorStop(0, 'rgba(0,0,0,0.26)');
  sideShade.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = sideShade;
  g.fillRect(0, 0, obs.h, H);
  g.restore();

  // Front face: local (u along x, v down) maps to (u + v*SKEW, topH + v).
  g.save();
  g.transform(1, 0, SKEW, 1, 0, topH);
  paintFace(w, mulberry32(hashString(seed + ':front')));
  g.restore();

  // Top face
  const topRng = mulberry32(hashString(seed + ':top'));
  if (obs.kind === 'crate') crateTop(g, theme, w, topH, topRng);
  else if (obs.kind === 'pillar') pillarTop(g, theme, w, topH);
  else wallTop(g, theme, w, topH, topRng);
  if (theme.snowCap) snowCover(g, w, topH, topRng);

  // Crisp silhouette + inner edges
  g.strokeStyle = 'rgba(10, 10, 20, 0.55)';
  g.lineWidth = 1.4;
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
  g.strokeStyle = 'rgba(10, 10, 20, 0.35)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, topH);
  g.lineTo(w, topH);
  g.lineTo(w, 0);
  g.moveTo(w, topH);
  g.lineTo(w + lean, topH + H);
  g.stroke();
  // Highlight along the lit top edges
  g.strokeStyle = 'rgba(255,255,255,0.28)';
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

// --- Walls -----------------------------------------------------------------

function wallFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng, role: string): void {
  g.fillStyle = verticalGradient(g, H, t.wallFront, t.wallFrontDark);
  g.fillRect(0, 0, w, H);

  if (t.wallStyle === 'plaster') {
    const baseH = Math.max(5, H * 0.3);
    g.fillStyle = '#857e6e';
    g.fillRect(0, H - baseH, w, baseH);
    const rows = baseH > 9 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const ry = H - baseH + (r * baseH) / rows;
      let bx = -rng() * 20;
      while (bx < w) {
        const bw = 14 + rng() * 16;
        g.fillStyle = shade('#958d7b', (rng() - 0.5) * 0.18);
        g.fillRect(bx + 1, ry + 1, bw - 2, baseH / rows - 2);
        bx += bw;
      }
    }
    g.fillStyle = t.wallTrim;
    g.fillRect(0, 0, 4, H - baseH);
    g.fillRect(w - 4, 0, 4, H - baseH);
    if (role !== 'south') {
      for (let x = 64; x < w - 30; x += 64) g.fillRect(x - 2, 0, 4, H - baseH);
    }
    g.fillRect(0, 2, w, 3);
  } else if (t.wallStyle === 'timber') {
    for (let x = 0; x < w; x += 10) {
      g.fillStyle = (x / 10) % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
      g.fillRect(x, 0, 10, H);
      g.fillStyle = 'rgba(30, 15, 8, 0.4)';
      g.fillRect(x, 0, 1, H);
    }
    for (const fr of [0.28, 0.72]) {
      const by = H * fr - 2.5;
      g.fillStyle = t.wallTrim;
      g.fillRect(0, by, w, 5);
      g.fillStyle = '#b08a55';
      for (let x = 8; x < w - 4; x += 30) {
        g.beginPath();
        g.arc(x, by + 2.5, 1.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  } else if (t.wallStyle === 'palisade') {
    palisadeFace(g, t, w, H, rng);
  } else if (t.wallStyle === 'iron') {
    ironFace(g, t, w, H, rng);
  } else {
    const course = 10;
    for (let y = 0; y < H; y += course) {
      let bx = (y / course) % 2 === 0 ? 0 : -14;
      while (bx < w) {
        const bw = 22 + rng() * 14;
        g.fillStyle = shade(t.wallFront, (rng() - 0.5) * 0.16 + 0.04);
        g.fillRect(bx + 1, y + 1, bw - 2, Math.min(course, H - y) - 2);
        g.fillStyle = 'rgba(255,255,255,0.06)';
        g.fillRect(bx + 1, y + 1, bw - 2, 1);
        bx += bw;
      }
    }
    for (let i = 0; i < w / 40; i++) {
      g.fillStyle = 'rgba(90, 140, 110, 0.35)';
      g.fillRect(rng() * w, 0, 2 + rng() * 3, 3 + rng() * H * 0.4);
    }
  }

  if (t.wallStyle === 'plaster' || t.wallStyle === 'timber') {
    // Shadow under the roof overhang
    const eave = g.createLinearGradient(0, 0, 0, 9);
    eave.addColorStop(0, 'rgba(0,0,0,0.4)');
    eave.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = eave;
    g.fillRect(0, 0, w, 9);
  }
  faceShading(g, w, H);
}

function wallTop(g: Ctx, t: ArenaTheme, w: number, topH: number, rng: Rng): void {
  const horizontal = w >= topH / TILT;
  if (t.wallStyle === 'palisade') {
    palisadeTop(g, t, w, topH, rng);
    return;
  }
  if (t.wallStyle === 'iron') {
    ironTop(g, t, w, topH);
    return;
  }
  if (t.wallStyle === 'stone') {
    g.fillStyle = t.wallTop;
    g.fillRect(0, 0, w, topH);
    g.strokeStyle = t.wallTopDark;
    g.lineWidth = 1;
    g.beginPath();
    if (horizontal) {
      for (let x = 40; x < w; x += 40) {
        g.moveTo(x, 0);
        g.lineTo(x, topH);
      }
    } else {
      for (let y = 40 * TILT; y < topH; y += 40 * TILT) {
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
    }
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(0, topH - 2, w, 2);
    return;
  }

  // Tiled roof cap
  g.fillStyle = t.wallTop;
  g.fillRect(0, 0, w, topH);
  const step = 7;
  if (horizontal) {
    for (let x = 0; x < w; x += step) {
      const grad = g.createLinearGradient(x, 0, x + step, 0);
      grad.addColorStop(0, shade(t.wallTop, 0.16));
      grad.addColorStop(0.6, t.wallTop);
      grad.addColorStop(1, t.wallTopDark);
      g.fillStyle = grad;
      g.fillRect(x, 0, step, topH);
    }
    g.fillStyle = t.wallTopDark;
    g.fillRect(0, topH / 2 - 2.5, w, 5);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(0, topH / 2 - 2.5, w, 1.2);
  } else {
    const sy = step * TILT;
    for (let y = 0; y < topH; y += sy) {
      const grad = g.createLinearGradient(0, y, 0, y + sy);
      grad.addColorStop(0, shade(t.wallTop, 0.16));
      grad.addColorStop(0.6, t.wallTop);
      grad.addColorStop(1, t.wallTopDark);
      g.fillStyle = grad;
      g.fillRect(0, y, w, sy);
    }
    g.fillStyle = t.wallTopDark;
    g.fillRect(w / 2 - 2.5, 0, 5, topH);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.fillRect(w / 2 - 2.5, 0, 1.2, topH);
  }
  // Round tile ends along the front and side eaves
  const tileEnd = (x: number, y: number) => {
    g.fillStyle = t.wallTopDark;
    g.beginPath();
    g.arc(x, y, 3.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.beginPath();
    g.arc(x - 0.8, y - 0.8, 1.2, 0, Math.PI * 2);
    g.fill();
  };
  for (let x = 3.5; x < w; x += 7) tileEnd(x, topH);
  for (let y = 3.5 * TILT; y < topH; y += 7 * TILT) tileEnd(w, y);
}

// --- Pillars ---------------------------------------------------------------

function pillarFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  g.fillStyle = verticalGradient(g, H, t.pillarFront, t.pillarFrontDark);
  g.fillRect(0, 0, w, H);

  if (t.pillarStyle === 'stone') {
    for (const fr of [0.3, 0.62]) {
      const gy = H * fr;
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(0, gy, w, 2);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(0, gy + 2, w, 1.2);
    }
    for (let i = 0; i < 10; i++) {
      g.fillStyle = `rgba(110, 145, 80, ${0.2 + rng() * 0.25})`;
      g.beginPath();
      g.arc(rng() * w, H * (0.6 + rng() * 0.4), 1.5 + rng() * 3, 0, Math.PI * 2);
      g.fill();
    }
  } else if (t.pillarStyle === 'lacquer') {
    for (const by of [5, H * 0.5, H - 15]) {
      g.fillStyle = t.pillarBand;
      g.fillRect(0, by, w, 5);
      g.fillStyle = 'rgba(255,255,255,0.4)';
      g.fillRect(0, by, w, 1.2);
    }
    const gloss = g.createLinearGradient(w * 0.2, 0, w * 0.45, 0);
    gloss.addColorStop(0, 'rgba(255,255,255,0)');
    gloss.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gloss;
    g.fillRect(w * 0.2, 0, w * 0.25, H - 10);
  } else if (t.pillarStyle === 'ice') {
    iceFace(g, t, w, H, rng);
  } else if (t.pillarStyle === 'brazier') {
    brazierFace(g, t, w, H);
  } else if (t.pillarStyle === 'post') {
    postFace(g, t, w, H, rng);
  } else {
    g.save();
    g.shadowColor = t.pillarBand;
    g.shadowBlur = 6;
    g.strokeStyle = 'rgba(150, 230, 255, 0.9)';
    g.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) drawGlyph(g, w / 2, 14 + (i * (H - 24)) / 2.4, 5, rng);
    g.restore();
    g.strokeStyle = 'rgba(15, 20, 35, 0.5)';
    g.lineWidth = 1;
    g.beginPath();
    let cx = rng() * w;
    let cy = 0;
    g.moveTo(cx, cy);
    for (let k = 0; k < 5; k++) {
      cx += (rng() - 0.5) * 10;
      cy += 6 + rng() * 8;
      g.lineTo(cx, cy);
    }
    g.stroke();
  }

  // Capital and plinth bands
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, 0, w, 4);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(0, H - 8, w, 8);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, H - 8, w, 1);
  faceShading(g, w, H);
}

function pillarTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  if (t.pillarStyle === 'ice') return iceTop(g, t, w, topH);
  if (t.pillarStyle === 'brazier') return brazierTop(g, t, w, topH);
  if (t.pillarStyle === 'post') return postTop(g, t, w, topH);
  g.fillStyle = t.pillarTop;
  g.fillRect(0, 0, w, topH);
  g.fillStyle = shade(t.pillarTop, 0.12);
  g.fillRect(4, 4 * TILT, w - 8, topH - 8 * TILT);
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1;
  g.strokeRect(4, 4 * TILT, w - 8, topH - 8 * TILT);
}

// --- Crates ----------------------------------------------------------------

function crateFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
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
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(5, 5);
  g.lineTo(w - 5, H - 5);
  g.moveTo(w - 5, 5);
  g.lineTo(5, H - 5);
  g.stroke();
  g.strokeStyle = shade(t.crateDark, 0.1);
  g.lineWidth = 4;
  g.strokeRect(2, 2, w - 4, H - 4);
  faceShading(g, w, H);
  const c = 7;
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
  g.fillStyle = t.crateTop;
  g.fillRect(0, 0, w, topH);
  const planks = Math.max(3, Math.round(w / 18));
  for (let i = 0; i < planks; i++) {
    const px = (w / planks) * i;
    g.fillStyle = shade(t.crateTop, (rng() - 0.5) * 0.1);
    g.fillRect(px + 0.5, 0, w / planks - 1, topH);
  }
  g.strokeStyle = shade(t.crateDark, 0.05);
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, w - 3, topH - 3);
  const c = 7;
  crateCorner(g, t, 0, 0, c, c * TILT);
  crateCorner(g, t, w - c, 0, c, c * TILT);
  crateCorner(g, t, 0, topH - c * TILT, c, c * TILT);
  crateCorner(g, t, w - c, topH - c * TILT, c, c * TILT);
}

function crateCorner(g: Ctx, t: ArenaTheme, x: number, y: number, w: number, h: number): void {
  g.fillStyle = t.crateMetal;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath();
  g.arc(x + w / 2, y + h / 2, 1.1, 0, Math.PI * 2);
  g.fill();
}

// ===========================================================================
// Frostbite Pass / Ember Forge / Sunset Docks
// ===========================================================================

/** Wall tops sit at projected y = -northWallHeight; the backdrop horizon lives above it. */
const BACK_WALL_TOP = -34;

// --- Backdrops --------------------------------------------------------------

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

function lavaStroke(g: Ctx, pts: [number, number][], width: number): void {
  const path = () => {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    g.lineTo(last[0], last[1]);
  };
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = '#ff5a10';
  g.shadowBlur = width * 1.6;
  g.strokeStyle = '#c4320c';
  g.lineWidth = width;
  path();
  g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = '#ff8a2a';
  g.lineWidth = width * 0.55;
  path();
  g.stroke();
  g.strokeStyle = '#ffe08a';
  g.lineWidth = width * 0.18;
  path();
  g.stroke();
  g.restore();
}

function drawVolcanoBackdrop(g: Ctx, arena: ArenaMap, v: View, rng: Rng): void {
  const top = v.py0 - 10;
  const bottom = v.py1 + 10;
  const room = Math.max(24, BACK_WALL_TOP - top);

  // Ember-lit sky glow near the horizon
  const glow = g.createLinearGradient(0, top, 0, BACK_WALL_TOP);
  glow.addColorStop(0, 'rgba(255, 80, 20, 0)');
  glow.addColorStop(1, 'rgba(255, 80, 20, 0.28)');
  g.fillStyle = glow;
  g.fillRect(v.px0 - 10, top, v.px1 - v.px0 + 20, BACK_WALL_TOP - top);

  drawMountainRange(g, v, rng, BACK_WALL_TOP, Math.min(50, room * 0.55), 60, '#24110d', null);

  // The volcano
  const vx = arena.width * 0.72;
  const peakY = BACK_WALL_TOP - Math.min(110, room * 1.05);
  const baseY = BACK_WALL_TOP + 4;
  const halfBase = 260;
  const crater = 34;
  g.fillStyle = '#1e0d0a';
  g.beginPath();
  g.moveTo(vx - halfBase, baseY);
  g.quadraticCurveTo(vx - crater * 2.2, peakY + 20, vx - crater, peakY);
  g.lineTo(vx + crater, peakY);
  g.quadraticCurveTo(vx + crater * 2.2, peakY + 20, vx + halfBase, baseY);
  g.closePath();
  g.fill();
  const craterGlow = g.createRadialGradient(vx, peakY, 0, vx, peakY, 90);
  craterGlow.addColorStop(0, 'rgba(255, 190, 80, 0.9)');
  craterGlow.addColorStop(0.3, 'rgba(255, 90, 20, 0.45)');
  craterGlow.addColorStop(1, 'rgba(255, 60, 10, 0)');
  g.fillStyle = craterGlow;
  g.fillRect(vx - 90, peakY - 90, 180, 180);
  // Lava running down the flanks
  for (const side of [-1, 1]) {
    lavaStroke(
      g,
      [
        [vx + side * crater * 0.6, peakY + 2],
        [vx + side * 55, peakY + (baseY - peakY) * 0.35],
        [vx + side * 40, peakY + (baseY - peakY) * 0.65],
        [vx + side * 85, baseY],
      ],
      4
    );
  }
  // Smoke plume
  for (let i = 0; i < 9; i++) {
    const sx = vx + i * 9 + rng() * 10;
    const sy = peakY - 8 - i * 11;
    const r = 12 + i * 4;
    const puff = g.createRadialGradient(sx, sy, 0, sx, sy, r);
    puff.addColorStop(0, `rgba(60, 45, 45, ${0.5 - i * 0.04})`);
    puff.addColorStop(1, 'rgba(60, 45, 45, 0)');
    g.fillStyle = puff;
    g.beginPath();
    g.arc(sx, sy, r, 0, Math.PI * 2);
    g.fill();
  }

  // Scorched ground with lava rivers in the margins
  g.fillStyle = '#1b1210';
  g.fillRect(v.px0 - 10, BACK_WALL_TOP, v.px1 - v.px0 + 20, bottom - BACK_WALL_TOP);
  for (let i = 0; i < 70; i++) {
    const x = v.px0 + rng() * (v.px1 - v.px0);
    const y = BACK_WALL_TOP + rng() * (bottom - BACK_WALL_TOP);
    g.fillStyle = `rgba(${50 + rng() * 20}, ${35 + rng() * 10}, 32, 0.9)`;
    g.beginPath();
    g.ellipse(x, y, 4 + rng() * 10, 3 + rng() * 5, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -18 : arena.width + 18;
    const pts: [number, number][] = [];
    for (let y = BACK_WALL_TOP; y <= bottom + 20; y += 40) {
      pts.push([x0 + (rng() - 0.5) * 18, y]);
    }
    lavaStroke(g, pts, 7);
  }
  lavaStroke(
    g,
    [
      [v.px0 - 20, BACK_WALL_TOP + 2],
      [arena.width * 0.3, BACK_WALL_TOP - 3],
      [arena.width * 0.6, BACK_WALL_TOP + 1],
      [v.px1 + 20, BACK_WALL_TOP - 2],
    ],
    5
  );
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

// --- Floors -----------------------------------------------------------------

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

function drawBasaltFloor(g: Ctx, t: ArenaTheme, arena: ArenaMap, rng: Rng): void {
  g.fillStyle = t.floorGrout;
  g.fillRect(0, 0, arena.width, arena.height);

  // Irregular basalt slabs
  let y = 0;
  while (y < arena.height) {
    const rowH = 50 + rng() * 26;
    let x = -rng() * 60;
    while (x < arena.width) {
      const sw = 56 + rng() * 70;
      g.fillStyle = shade(mixColor(t.floorBase, t.floorAlt, rng()), (rng() - 0.5) * 0.12);
      g.beginPath();
      g.moveTo(x + 3 + rng() * 4, y + 3);
      g.lineTo(x + sw - 3 - rng() * 4, y + 3 + rng() * 3);
      g.lineTo(x + sw - 3, y + rowH - 3 - rng() * 4);
      g.lineTo(x + 3 + rng() * 3, y + rowH - 3);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255, 140, 80, 0.07)';
      g.lineWidth = 1.5;
      g.stroke();
      for (let k = 0; k < 6; k++) {
        g.fillStyle = `rgba(0,0,0,${0.1 + rng() * 0.15})`;
        g.beginPath();
        g.arc(x + 8 + rng() * (sw - 16), y + 8 + rng() * (rowH - 16), 0.8 + rng() * 1.8, 0, Math.PI * 2);
        g.fill();
      }
      x += sw;
    }
    y += rowH;
  }

  // Furnace heat in the middle
  const cx = arena.width / 2;
  const cy = arena.height / 2;
  const heat = g.createRadialGradient(cx, cy, 0, cx, cy, 260);
  heat.addColorStop(0, 'rgba(255, 110, 30, 0.3)');
  heat.addColorStop(1, 'rgba(255, 110, 30, 0)');
  g.fillStyle = heat;
  g.fillRect(cx - 260, cy - 260, 520, 520);

  // Glowing lava fissures
  for (let i = 0; i < 22; i++) {
    let x = rng() * arena.width;
    let fy = rng() * arena.height;
    let a = rng() * Math.PI * 2;
    const pts: [number, number][] = [[x, fy]];
    const segs = 5 + Math.floor(rng() * 6);
    for (let k = 0; k < segs; k++) {
      a += (rng() - 0.5) * 1.1;
      x += Math.cos(a) * (12 + rng() * 16);
      fy += Math.sin(a) * (12 + rng() * 16);
      pts.push([x, fy]);
    }
    lavaStroke(g, pts, 2 + rng() * 2.5);
  }

  // Grated vents with fire underneath
  for (const gx of [270, arena.width - 330]) {
    const gy = arena.height / 2 - 30;
    const fire = g.createRadialGradient(gx + 30, gy + 30, 0, gx + 30, gy + 30, 42);
    fire.addColorStop(0, '#ffd27a');
    fire.addColorStop(0.5, '#ff6a1a');
    fire.addColorStop(1, '#3a120a');
    g.fillStyle = fire;
    g.fillRect(gx, gy, 60, 60);
    g.fillStyle = '#26262c';
    for (let k = 0; k <= 60; k += 10) {
      g.fillRect(gx + k - 1.5, gy, 3, 60);
      g.fillRect(gx, gy + k - 1.5, 60, 3);
    }
    g.strokeStyle = '#4a4c55';
    g.lineWidth = 3;
    g.strokeRect(gx, gy, 60, 60);
  }

  // Soot stains
  for (let i = 0; i < 24; i++) {
    const sx = rng() * arena.width;
    const sy = rng() * arena.height;
    const r = 14 + rng() * 30;
    const soot = g.createRadialGradient(sx, sy, 0, sx, sy, r);
    soot.addColorStop(0, 'rgba(0,0,0,0.3)');
    soot.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = soot;
    g.fillRect(sx - r, sy - r, r * 2, r * 2);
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

// --- Walls: log palisade & riveted iron ------------------------------------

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

function ironFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  const panel = 40;
  for (let x = 0; x < w; x += panel) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x, 0, 1.2, H);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(x + 1.2, 0, 1, H);
    // Rivets
    for (const ry of [3.5, H - 3.5]) {
      for (const rx of [x + 4, x + panel - 4]) {
        if (rx > w - 2) continue;
        g.fillStyle = '#6a6e78';
        g.beginPath();
        g.arc(rx, ry, 1.5, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.4)';
        g.fillRect(rx - 0.8, ry - 0.9, 0.8, 0.8);
      }
    }
  }
  // Rust streaks
  for (let i = 0; i < w / 30; i++) {
    const rx = rng() * w;
    const streak = g.createLinearGradient(0, 0, 0, H);
    streak.addColorStop(0, 'rgba(150, 70, 30, 0.45)');
    streak.addColorStop(1, 'rgba(150, 70, 30, 0)');
    g.fillStyle = streak;
    g.fillRect(rx, 2, 2 + rng() * 3, H * (0.4 + rng() * 0.5));
  }
  // Glowing furnace vents
  if (w >= 60) {
    g.save();
    g.shadowColor = t.wallTrim;
    g.shadowBlur = 8;
    for (let x = 20; x < w - 30; x += 70) {
      for (let k = 0; k < 3; k++) {
        g.fillStyle = k === 1 ? '#ffd27a' : t.wallTrim;
        g.fillRect(x, H * 0.32 + k * 4, 18, 2);
      }
    }
    g.restore();
  }
}

function ironTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  g.fillStyle = t.wallTop;
  g.fillRect(0, 0, w, topH);
  // Diamond tread plate
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.lineWidth = 1;
  g.beginPath();
  let row = 0;
  for (let y = 3; y < topH - 2; y += 5 * TILT, row++) {
    for (let x = 3 + (row % 2) * 4; x < w - 3; x += 8) {
      const dir = (row + Math.floor(x / 8)) % 2 === 0 ? 1 : -1;
      g.moveTo(x - 1.8, y - dir * 1.2);
      g.lineTo(x + 1.8, y + dir * 1.2);
    }
  }
  g.stroke();
  g.strokeStyle = t.wallTopDark;
  g.lineWidth = 2;
  g.strokeRect(1, 1, w - 2, topH - 2);
}

// --- Pillars: ice, brazier, mooring post -----------------------------------

function iceFace(g: Ctx, t: ArenaTheme, w: number, H: number, rng: Rng): void {
  // Inner crystal facets
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `rgba(255,255,255,${0.12 + rng() * 0.18})`;
    const x = rng() * w;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 6 + rng() * 10, 0);
    g.lineTo(x + rng() * 8 - 8, H);
    g.lineTo(x - 10 - rng() * 6, H);
    g.closePath();
    g.fill();
  }
  // Sharp glints
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(w * 0.2, 3);
  g.lineTo(w * 0.12, H * 0.55);
  g.moveTo(w * 0.3, 4);
  g.lineTo(w * 0.26, H * 0.3);
  g.stroke();
  // Trapped bubbles
  for (let i = 0; i < 8; i++) {
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 0.7;
    g.beginPath();
    g.arc(rng() * w, rng() * H, 0.8 + rng() * 1.4, 0, Math.PI * 2);
    g.stroke();
  }
  // Snow drift banked against the base
  if (t.snowCap) {
    g.fillStyle = '#f5f9fd';
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= w; x += 6) g.lineTo(x, H - 3 - rng() * 4);
    g.lineTo(w, H);
    g.closePath();
    g.fill();
  }
}

function iceTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  const grad = g.createLinearGradient(0, 0, w, topH);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, t.pillarTop);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, topH);
  g.strokeStyle = 'rgba(120, 180, 220, 0.5)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(w * 0.55, topH * 0.45);
  g.lineTo(w, topH * 0.2);
  g.moveTo(w * 0.55, topH * 0.45);
  g.lineTo(w * 0.4, topH);
  g.stroke();
}

function brazierFace(g: Ctx, t: ArenaTheme, w: number, H: number): void {
  // Grille with fire glowing behind it
  const gx = w * 0.2;
  const gw = w * 0.6;
  const gy = H * 0.28;
  const gh = H * 0.42;
  const fire = g.createLinearGradient(0, gy, 0, gy + gh);
  fire.addColorStop(0, '#ffd27a');
  fire.addColorStop(0.5, '#ff7a1a');
  fire.addColorStop(1, '#8a2a0a');
  g.fillStyle = fire;
  g.fillRect(gx, gy, gw, gh);
  g.fillStyle = '#26282e';
  for (let x = gx; x <= gx + gw; x += 6) g.fillRect(x - 1.2, gy, 2.4, gh);
  g.strokeStyle = t.pillarBand;
  g.lineWidth = 1.5;
  g.strokeRect(gx, gy, gw, gh);
  // Brass bands
  for (const by of [2, H - 12]) {
    g.fillStyle = t.pillarBand;
    g.fillRect(0, by, w, 4);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(0, by, w, 1);
  }
}

function brazierTop(g: Ctx, t: ArenaTheme, w: number, topH: number): void {
  g.fillStyle = t.pillarTop;
  g.fillRect(0, 0, w, topH);
  g.fillStyle = t.pillarBand;
  g.fillRect(0, 0, w, 1.6);
  // Coal bed glowing in the bowl
  const cx = w / 2;
  const cy = topH / 2;
  const rx = w / 2 - 5;
  const ry = topH / 2 - 4;
  g.fillStyle = '#17110f';
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
  const coals = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
  coals.addColorStop(0, 'rgba(255, 210, 120, 0.95)');
  coals.addColorStop(0.5, 'rgba(255, 100, 20, 0.8)');
  coals.addColorStop(1, 'rgba(120, 30, 10, 0.4)');
  g.fillStyle = coals;
  g.beginPath();
  g.ellipse(cx, cy, rx - 2, ry - 1.5, 0, 0, Math.PI * 2);
  g.fill();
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
