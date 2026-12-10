import { themeForArena } from '../render/themes';
import { ArenaMap } from '../types';

/** Tiny top-down thumbnail of an arena layout, tinted with its theme colors. */
export function drawMapPreview(map: ArenaMap): HTMLCanvasElement {
  const theme = themeForArena(map.id);
  const c = document.createElement('canvas');
  const scale = 2;
  c.width = 160 * scale;
  c.height = 120 * scale;
  const g = c.getContext('2d');
  if (!g) return c;
  const k = (160 * scale) / map.width;
  g.scale(k, k * (map.width / map.height) * (120 / 160));

  const bg = g.createLinearGradient(0, 0, map.width, map.height);
  bg.addColorStop(0, theme.floorBase);
  bg.addColorStop(1, theme.floorAlt);
  g.fillStyle = bg;
  g.fillRect(0, 0, map.width, map.height);

  if (map.id === 'courtyard') {
    g.fillStyle = '#efe3d0';
    g.strokeStyle = '#c45a43';
    g.lineWidth = 10;
    g.beginPath();
    g.roundRect(200, 255, 800, 520, 18);
    g.fill();
    g.stroke();
  }

  for (const o of map.obstacles) {
    if (
      o.prop === 'sofa-back-collider' ||
      o.prop === 'armchair-back-collider'
    ) {
      continue;
    }
    let color =
      o.kind === 'pillar'
        ? theme.pillarFront
        : o.kind === 'crate'
          ? theme.crateFront
          : theme.wallTop;
    let drawX = o.x;
    let drawY = o.y;
    let drawW = o.w;
    let drawH = o.h;
    if (o.prop === 'sofa-main') {
      color = '#33847d';
      drawH += 32;
    } else if (o.prop === 'armchair-left') {
      color = '#d6c4ac';
      drawX -= 32;
      drawW += 32;
    } else if (o.prop === 'armchair-right') {
      color = '#d6c4ac';
      drawW += 32;
    } else if (
      o.prop === 'media-cabinet' ||
      o.prop === 'sideboard-left' ||
      o.prop === 'bookcase-cabinet' ||
      o.prop === 'side-table-left' ||
      o.prop === 'side-table-right'
    ) {
      color = '#7a4d2b';
    } else if (o.prop === 'coffee-table') {
      color = '#b3824c';
    } else if (o.prop === 'cat-tree') {
      color = '#dfd2c0';
    } else if (o.prop === 'room-divider') {
      color = '#6b4226';
    } else if (o.prop === 'mid-pillar') {
      color = '#3b7a4b';
    } else if (o.prop === 'pouf-basket') {
      color = '#dfad4c';
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(drawX + 8, drawY + 10, drawW, drawH);
    g.fillStyle = color;
    g.fillRect(drawX, drawY, drawW, drawH);
    if (o.jumpable) {
      g.strokeStyle = 'rgba(255, 245, 214, 0.85)';
      g.lineWidth = 5;
      g.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
    }
  }

  const colors = ['#ff5964', '#35a7ff'];
  map.spawns.forEach((s, i) => {
    g.fillStyle = colors[i];
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.beginPath();
    g.arc(s.x, s.y, 26, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  });
  return c;
}
