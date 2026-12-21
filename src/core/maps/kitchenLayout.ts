/** Sunny Kitchen (kitchen) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, KITCHEN_WALL_FRACTION, outerWalls } from '../arenaGeometry';
import type { ArenaMap } from '../types';

export function createKitchenArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, KITCHEN_WALL_FRACTION);

  // Place furniture by centre. Only clear, flat tops are landing surfaces.
  function place(prop: string, x: number, y: number, w: number, h: number, top?: number) {
    obstacles.push({
      prop, shape: prop === 'dining-table' || prop === 'stool' ? 'ellipse' : undefined,
      x: x - w / 2, y: y - h / 2, w, h,
      kind: top ? 'crate' : 'wall', jumpable: top !== undefined, surfaceHeight: top,
    });
  }

  place('pantry', 86, 82, 116, 108, 187);
  place('fridge', width - 86, 82, 116, 108, 183);
  // Keep the rear fixtures solid and leave a clear runway along both counter fronts.
  for (const [prop, x] of [['sink', (cx + 40) / 2], ['range', width - (cx + 40) / 2]] as const) {
    place(prop, x, 84, cx - 248, 112, 68);
    place('backsplash', x, 52, cx - 248, 48);
  }

  // Centered prep zone along the cabinet run, with a clear aisle to the feeder.
  place('island', cx, Math.round((large ? 396 : 310) * k),
    large ? 414 : 350, large ? 158 : 144, 54);
  place('produce', Math.round((large ? 296 : 196) * k), Math.round((large ? 360 : 304) * k), 146, 72);
  place('baking', width - Math.round((large ? 296 : 196) * k), Math.round((large ? 368 : 308) * k), 94, 136);

  // Centered dining zone spanning the full rectangular floor. Leave an 80-unit aisle
  // between each seat and the stone top so cats can both walk and leap across.
  const tableY = Math.round((large ? 840 : 562) * k);
  const tableWidth = large ? 488 : 416;
  const tableDepth = large ? 184 : 164;
  const stoolOffset = tableWidth / 2 + 80 + 36;
  place('dining-table', cx, tableY, tableWidth, tableDepth, 58);
  place('bench', cx, tableY + tableDepth / 2 + 80 + 38, 252, 76, 34);
  for (const side of [-1, 1]) {
    place('stool', cx + side * stoolOffset, tableY, 72, 72, 36);
  }

  // Symmetric lower-corner supply crates anchor the southwest and southeast lanes.
  const crateInset = Math.round((large ? 310 : 190) * k);
  const crateY = Math.round((large ? 1010 : 742) * k);
  place('crate', crateInset, crateY, 94, 84, 30);
  place('crate', width - crateInset, crateY, 94, 84, 30);

  if (large) {
    // Bar seats bridge the extra depth between the prep island and dining table.
    for (const side of [-1, 1]) place('stool', cx + side * 110, Math.round(608 * k), 72, 72, 36);
    place('baking', Math.round(234 * k), Math.round(650 * k), 94, 136);
    place('produce', width - Math.round(234 * k), Math.round(650 * k), 146, 72);
  }

  // Mirrored team starts across the full rectangular floor plan (1v1 up to 5v5).
  const spawns = (large
    ? [[280, 840], [480, 224], [488, 560], [540, 1080], [118, 490]]
    : [[138, 562], [340, 192], [346, 428], [356, 742], [126, 436]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);
  return {
    id: 'kitchen', name: 'Sunny Kitchen', openSouth: true, wallFraction: KITCHEN_WALL_FRACTION,
    size, width, height, obstacles, spawns,
    facing: spawns.map(p => p.x < cx ? 0 : Math.PI),
    feeder: { pos: { x: cx, y: 54 }, facingAngle: Math.PI / 2 },
  };
}
