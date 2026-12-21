/** Snowy Backyard (snow-backyard) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, SNOW_BACKYARD_WALL_FRACTION, outerWalls } from '../arenaGeometry';
import type { ArenaMap, RectObstacle } from '../types';

export function createSnowBackyardArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, SNOW_BACKYARD_WALL_FRACTION);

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

  // --- NORTH COVERED CEDAR PORCH (DRY SAFE ZONE) ---
  // NW snow-dusted blue spruce pine & NE timber garden potting shed
  const pineW = large ? 112 : 92;
  const pineH = large ? 108 : 90;
  placeRect('snow-pine', 34, 32, pineW, pineH, 'pillar');
  const shedW = large ? 132 : 104;
  const shedH = large ? 98 : 84;
  placeRect('winter-shed', width - 34 - shedW, 32, shedW, shedH, 'wall');

  // Symmetrical dry cedar porch benches flanking the glowing French patio doors
  const benchW = large ? 168 : 132;
  const benchH = large ? 62 : 52;
  const benchX = Math.round((large ? 266 : 224) * k);
  placeRect('porch-bench', benchX, 38, benchW, benchH, 'crate', 34);
  placeRect('porch-bench', width - benchX - benchW, 38, benchW, benchH, 'crate', 34);

  if (!large) {
    // --- SMALL SNOWY BACKYARD (~1315 x 986) ---
    // Mid-north frosted cedar privacy screens creating tactical lanes to the central BBQ hearth
    const trellisX = Math.round(318 * k);
    placeRect('snow-trellis', trellisX, Math.round(274 * k), 98, 28, 'wall');
    placeRect('snow-trellis', width - trellisX - 98, Math.round(274 * k), 98, 28, 'wall');

    // Lower-flank snow-capped stone garden lantern pillars (hard cover & warm accents)
    const pillarX = Math.round(266 * k);
    placeRect('frost-pillar', pillarX, Math.round(626 * k), 58, 58, 'pillar');
    placeRect('frost-pillar', width - pillarX - 58, Math.round(626 * k), 58, 58, 'pillar');

    // Compact swept dry wooden perches in the snowfield (paws off snow = safe, no snowball packing!)
    const stumpX = Math.round(292 * k);
    placeEllipse('snow-stump', stumpX, Math.round(502 * k), 84, 84, 32);
    placeEllipse('snow-stump', width - stumpX, Math.round(502 * k), 84, 84, 32);
    placeRect('snow-picnic-table', cx - 108, Math.round(718 * k), 216, 102, 'crate', 42);
  } else {
    // --- LARGE SNOWY BACKYARD (~1859 x 1394) ---
    // Mid-north frosted cedar screens
    const upperTrellisX = Math.round(422 * k);
    placeRect('snow-trellis', upperTrellisX, Math.round(356 * k), 116, 30, 'wall');
    placeRect('snow-trellis', width - upperTrellisX - 116, Math.round(356 * k), 116, 30, 'wall');

    // Lower snowfield hard cover: warm-lantern stone pillars & lower timber screens
    const pillarX = Math.round(334 * k);
    placeRect('frost-pillar', pillarX, Math.round(868 * k), 64, 64, 'pillar');
    placeRect('frost-pillar', width - pillarX - 64, Math.round(868 * k), 64, 64, 'pillar');
    const lowerTrellisX = Math.round(248 * k);
    placeRect('snow-trellis', lowerTrellisX, Math.round(1066 * k), 108, 30, 'wall');
    placeRect('snow-trellis', width - lowerTrellisX - 108, Math.round(1066 * k), 108, 30, 'wall');

    // Compact swept dry wooden perches & south picnic table
    const upperStumpX = Math.round(404 * k);
    placeEllipse('snow-stump', upperStumpX, Math.round(574 * k), 88, 88, 32);
    placeEllipse('snow-stump', width - upperStumpX, Math.round(574 * k), 88, 88, 32);
    const lowerStumpX = Math.round(494 * k);
    placeEllipse('snow-stump', lowerStumpX, Math.round(962 * k), 88, 88, 32);
    placeEllipse('snow-stump', width - lowerStumpX, Math.round(962 * k), 88, 88, 32);
    placeRect('snow-picnic-table', cx - 134, Math.round(974 * k), 268, 114, 'crate', 42);
    const logBenchX = Math.round(102 * k);
    placeRect('snow-log-bench', logBenchX, Math.round(760 * k), 76, 160, 'crate', 34);
    placeRect('snow-log-bench', width - logBenchX - 76, Math.round(760 * k), 76, 160, 'crate', 34);
  }

  const deckDepth = Math.round((large ? 224 : 182) * k);
  const sideDeckWidth = Math.round((large ? 208 : 158) * k);
  const sideDeckBottom = height * SNOW_BACKYARD_WALL_FRACTION;
  const feederPos = { x: cx, y: Math.round((large ? 656 : 472) * k) };
  const grillHeatPos = { x: cx, y: feederPos.y + 18 };
  const heatRadius = Math.round((large ? 210 : 165) * k);

  // All 10 symmetrical spawns sit cleanly on the dry West/East side terraces & North porch.
  // Sorted outermost-first so 1v1 duels face directly across the snowfield & central BBQ!
  const spawns = (large
    ? [[124, 548], [132, 390], [140, 250], [330, 168], [568, 168]]
    : [[108, 396], [116, 232], [214, 136], [354, 138], [484, 138]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);

  return {
    id: 'snow-backyard',
    name: 'Snowy Backyard',
    openSouth: true,
    wallFraction: SNOW_BACKYARD_WALL_FRACTION,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map(p => (p.x < cx ? 0 : Math.PI)),
    feeder: { pos: feederPos, facingAngle: Math.PI / 2 },
    snowBackyard: {
      deckDepth,
      sideDeckWidth,
      sideDeckBottom,
      grillHeatPos,
      heatRadius,
    },
  };
}
