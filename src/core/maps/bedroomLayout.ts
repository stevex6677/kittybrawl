/** Cozy Bedroom (bedroom) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, BEDROOM_WALL_FRACTION, WALL_THICKNESS, outerWalls } from '../arenaGeometry';
import type { ArenaMap, RectObstacle } from '../types';

export function createBedroomArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, BEDROOM_WALL_FRACTION);

  function placeRect(
    prop: string,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: RectObstacle['kind'],
    top?: number
  ) {
    obstacles.push({
      prop,
      x,
      y,
      w,
      h,
      kind,
      jumpable: top !== undefined,
      surfaceHeight: top,
    });
  }

  function placeEllipse(
    prop: string,
    cxPos: number,
    cyPos: number,
    w: number,
    h: number,
    top: number,
    opts?: { trampolineOnly?: boolean; passUnder?: boolean }
  ) {
    obstacles.push({
      prop,
      shape: 'ellipse',
      x: cxPos - w / 2,
      y: cyPos - h / 2,
      w,
      h,
      kind: 'crate',
      jumpable: true,
      surfaceHeight: top,
      trampolineOnly: opts?.trampolineOnly,
      passUnder: opts?.passUnder,
    });
  }

  // --- NORTH WALL HERO: KING-SIZE BED + MATCHING NIGHTSTANDS ---
  const bedW = large ? 436 : 368;
  const bedH = large ? 316 : 274;
  const headH = large ? 46 : 42;
  const bedX = cx - bedW / 2;
  const bedY = WALL_THICKNESS + headH;
  placeRect('bed-headboard', bedX, WALL_THICKNESS, bedW, headH, 'wall');
  placeRect('bed-main', bedX, bedY, bedW, bedH, 'crate', 46);
  const nsW = large ? 88 : 80;
  const nsH = large ? 84 : 78;
  placeRect('nightstand-left', bedX - nsW, WALL_THICKNESS, nsW, nsH, 'pillar');
  placeRect('nightstand-right', bedX + bedW, WALL_THICKNESS, nsW, nsH, 'pillar');

  // --- NORTH CORNERS: TALL WARDROBE (NW) & VANITY DESK + STOOL (NE) ---
  const wardrobeW = large ? 184 : 156;
  const wardrobeH = large ? 104 : 92;
  placeRect('wardrobe', 32, WALL_THICKNESS, wardrobeW, wardrobeH, 'wall');

  const vanityW = large ? 216 : 188;
  const vanityH = large ? 96 : 86;
  const vanityX = width - 32 - vanityW;
  placeRect('vanity', vanityX, WALL_THICKNESS, vanityW, vanityH, 'wall');
  placeEllipse('vanity-stool', vanityX + vanityW / 2, WALL_THICKNESS + vanityH + 96, 72, 72, 34);

  // --- UPPER SIDE WALLS: LOW DRESSER (W) & FIDDLE-LEAF PLANT STAND (E) ---
  const dresserH = large ? 220 : 184;
  const dresserY = Math.round((large ? 268 : 224) * k);
  placeRect('dresser', WALL_THICKNESS, dresserY, 82, dresserH, 'crate', 54);
  placeRect(
    'bedroom-plant',
    width - WALL_THICKNESS - 76,
    Math.round((large ? 372 : 318) * k),
    74,
    74,
    'pillar'
  );

  // --- MIDFIELD HARD COVER: TWIN RATTAN PRIVACY SCREENS ---
  const screenW = 44;
  const screenH = large ? 140 : 120;
  const screenOffset = Math.round((large ? 448 : 334) * k);
  const screenY = Math.round((large ? 370 : 300) * k);
  placeRect('privacy-screen', cx - screenOffset - screenW / 2, screenY, screenW, screenH, 'wall');
  placeRect('privacy-screen', cx + screenOffset - screenW / 2, screenY, screenW, screenH, 'wall');

  // --- CENTER-SOUTH: BED-END BENCH & BLANKET TRUNK ---
  const benchW = large ? 316 : 256;
  const benchY = bedY + bedH + Math.round((large ? 94 : 88) * k);
  placeRect('bed-bench', cx - benchW / 2, benchY, benchW, 72, 'crate', 36);

  const trunkW = large ? 264 : 216;
  const trunkY = Math.round((large ? 944 : 660) * k);
  placeRect('blanket-trunk', cx - trunkW / 2, trunkY, trunkW, 76, 'crate', 40);

  // --- LOWER FLANK COZY JUMPABLE SEATS: CAT LOUNGER (W) & QUILTED OTTOMAN (E) ---
  const seatOffset = Math.round((large ? 488 : 354) * k);
  const seatY = Math.round((large ? 780 : 594) * k);
  placeEllipse('cat-lounger', cx - seatOffset, seatY, large ? 128 : 112, large ? 128 : 112, 30);
  placeEllipse('ottoman', cx + seatOffset, seatY, large ? 128 : 112, large ? 128 : 112, 30);

  if (large) {
    // Rich multi-zone bedroom layout tuned for 4-8 player brawls:
    // 1) Central sitting nook on the rug (oval tea table + flanking quilted floor cushions)
    placeEllipse('bedroom-coffee-table', cx, Math.round(748 * k), 224, 132, 40);
    const cushionOff = Math.round(266 * k);
    placeRect('floor-cushion', cx - cushionOff - 54, Math.round(692 * k), 108, 112, 'crate', 32);
    placeRect('floor-cushion', cx + cushionOff - 54, Math.round(692 * k), 108, 112, 'crate', 32);

    // 2) Lower-half hard cover for spring ricochets, flanking & safe treat/heal spots
    const towerX = Math.round(428 * k);
    placeRect('bedroom-cat-tower', towerX, Math.round(928 * k), 78, 78, 'pillar');
    placeRect('bedroom-cat-tower', width - towerX - 78, Math.round(928 * k), 78, 78, 'pillar');
    const bookcaseX = Math.round(344 * k);
    placeRect('bedroom-bookcase', bookcaseX, Math.round(1104 * k), 152, 46, 'wall');
    placeRect('bedroom-bookcase', width - bookcaseX - 152, Math.round(1104 * k), 152, 46, 'wall');

    // 3) Upper-wing window seats, stepping-stone poufs & lower side benches
    const winSeatX = Math.round(330 * k);
    placeRect('window-seat', winSeatX, WALL_THICKNESS + 4, 174, 72, 'crate', 42);
    placeRect('window-seat', width - winSeatX - 174, WALL_THICKNESS + 4, 174, 72, 'crate', 42);
    const upperPoufX = Math.round(388 * k);
    placeEllipse('pouf-stool', upperPoufX, Math.round(228 * k), 76, 76, 30);
    placeEllipse('pouf-stool', width - upperPoufX, Math.round(228 * k), 76, 76, 30);
    const lowerPoufX = Math.round(210 * k);
    placeEllipse('pouf-stool', lowerPoufX, Math.round(1020 * k), 86, 86, 30);
    placeEllipse('pouf-stool', width - lowerPoufX, Math.round(1020 * k), 86, 86, 30);
    const sideBenchX = Math.round(120 * k);
    placeRect('bed-side-bench', sideBenchX, Math.round(624 * k), 74, 168, 'crate', 36);
    placeRect('bed-side-bench', width - sideBenchX - 74, Math.round(624 * k), 74, 168, 'crate', 36);
  }

  // Mirrored team starts for 1v1 up to 5v5, all well clear of furniture, feeder & dashed lines.
  const spawns = (large
    ? [[214, 530], [524, 244], [526, 594], [240, 886], [612, 1112]]
    : [[154, 500], [362, 232], [372, 474], [150, 738], [384, 756]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);

  return {
    id: 'bedroom',
    name: 'Cozy Bedroom',
    openSouth: true,
    wallFraction: BEDROOM_WALL_FRACTION,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map(p => (p.x < cx ? 0 : Math.PI)),
    // Nestled cleanly along the North wall under either sunlit window (randomly mirrored L/R per round)
    feeder: {
      pos: { x: large ? 288 : 290, y: 56 },
      mirrorPos: { x: large ? 1555 : 1008, y: 56 },
      facingAngle: Math.PI / 2,
    },
  };
}
