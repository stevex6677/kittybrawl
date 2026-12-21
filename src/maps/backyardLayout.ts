/** Backyard (backyard) non-tournament arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, BACKYARD_WALL_FRACTION, outerWalls } from '../core/arenaGeometry';
import type { ArenaMap, RectObstacle } from '../core/types';

export function createBackyardArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, BACKYARD_WALL_FRACTION);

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

  // --- NORTH WOODEN DECK (DRY SANCTUARY + BBQ GRILL) ---
  const treeSize = large ? 114 : 96;
  placeRect('yard-tree', 34, 32, treeSize, treeSize, 'pillar');
  const cabW = large ? 136 : 112;
  const cabH = large ? 96 : 86;
  placeRect('garden-cabinet', width - 34 - cabW, 32, cabW, cabH, 'wall');

  // Compact timber benches on the left & right wings of the deck (outside sprinkler zone)
  const deckBenchW = large ? 168 : 136;
  const deckBenchH = large ? 64 : 58;
  const deckBenchX = Math.round((large ? 250 : 204) * k);
  placeRect('deck-bench', deckBenchX, 40, deckBenchW, deckBenchH, 'crate', 34);
  placeRect('deck-bench', width - deckBenchX - deckBenchW, 40, deckBenchW, deckBenchH, 'crate', 34);

  if (!large) {
    // --- SMALL BACKYARD (1 CENTRAL LAWN SPRINKLER + SCARCE CONTESTED HIGH GROUND) ---
    // Slim tall cedar garden trellises inside spray range -> unmistakable vertical hard cover (dry shadows & ricochets)
    const hedgeX = Math.round(362 * k);
    placeRect('garden-hedge', hedgeX, Math.round(344 * k), 92, 28, 'wall');
    placeRect('garden-hedge', width - hedgeX - 92, Math.round(344 * k), 92, 28, 'wall');

    // Compact tall terracotta topiary urns at lower flanks inside spray rim
    const shrubX = Math.round(296 * k);
    placeRect('shrub-pillar', shrubX, Math.round(608 * k), 60, 60, 'pillar');
    placeRect('shrub-pillar', width - shrubX - 60, Math.round(608 * k), 60, 60, 'pillar');

    // Scarce contested high ground inside sprinkler zone: 1 compact picnic table + 2 single-cat stumps
    placeRect('picnic-table', cx - 108, Math.round(646 * k), 216, 108, 'crate', 42);
    const stumpX = Math.round(326 * k);
    placeEllipse('tree-stump', stumpX, Math.round(514 * k), 84, 84, 32);
    placeEllipse('tree-stump', width - stumpX, Math.round(514 * k), 84, 84, 32);

    // Flank raised garden beds just outside central spray rim
    const bedX = Math.round(84 * k);
    placeRect('garden-bed', bedX, Math.round(396 * k), 78, 146, 'crate', 36);
    placeRect('garden-bed', width - bedX - 78, Math.round(396 * k), 78, 146, 'crate', 36);
  } else {
    // --- LARGE BACKYARD (2 STAGGERED LAWN SPRINKLERS + CENTER BIRDBATH SHADOW PILLAR) ---
    // Upper slim tall garden trellises blocking sprinklers' north arcs
    const upperHedgeOff = Math.round(450 * k);
    placeRect('garden-hedge', cx - upperHedgeOff, Math.round(328 * k), 112, 30, 'wall');
    placeRect('garden-hedge', cx + upperHedgeOff - 112, Math.round(328 * k), 112, 30, 'wall');

    // Central stone birdbath pillar between the two sprinklers -> blocks both inner beams!
    placeRect('birdbath-pillar', cx - 34, Math.round(564 * k), 68, 68, 'pillar');

    // Lower slim trellises & compact tall topiary urns for ricochets & dry shadows
    const lowerHedgeX = Math.round(258 * k);
    placeRect('garden-hedge', lowerHedgeX, Math.round(836 * k), 104, 30, 'wall');
    placeRect('garden-hedge', width - lowerHedgeX - 104, Math.round(836 * k), 104, 30, 'wall');
    const shrubX = Math.round(356 * k);
    placeRect('shrub-pillar', shrubX, Math.round(1050 * k), 62, 62, 'pillar');
    placeRect('shrub-pillar', width - shrubX - 62, Math.round(1050 * k), 62, 62, 'pillar');

    // Contested high ground: 1 central picnic table + 4 tight tree stumps + 2 flank raised garden beds
    placeRect('picnic-table', cx - 132, Math.round(856 * k), 264, 116, 'crate', 42);
    const upperStumpOff = Math.round(486 * k);
    placeEllipse('tree-stump', cx - upperStumpOff, Math.round(488 * k), 86, 86, 32);
    placeEllipse('tree-stump', cx + upperStumpOff, Math.round(488 * k), 86, 86, 32);
    const lowerStumpOff = Math.round(314 * k);
    placeEllipse('tree-stump', cx - lowerStumpOff, Math.round(932 * k), 86, 86, 32);
    placeEllipse('tree-stump', cx + lowerStumpOff, Math.round(932 * k), 86, 86, 32);

    const bedX = Math.round(92 * k);
    placeRect('garden-bed', bedX, Math.round(566 * k), 84, 176, 'crate', 36);
    placeRect('garden-bed', width - bedX - 84, Math.round(566 * k), 84, 176, 'crate', 36);
  }

  const spawns = (large
    ? [[210, 480], [270, 224], [610, 430], [218, 990], [640, 1084]]
    : [[168, 616], [238, 256], [442, 516], [184, 764], [412, 720]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);

  const deckDepth = Math.round((large ? 236 : 196) * k);
  const feederPos = { x: cx, y: large ? 78 : 74 };

  return {
    id: 'backyard',
    name: 'Sunny Backyard',
    openSouth: true,
    wallFraction: BACKYARD_WALL_FRACTION,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map(p => (p.x < cx ? 0 : Math.PI)),
    feeder: { pos: feederPos, facingAngle: Math.PI / 2 },
    backyard: {
      deckDepth,
      grillDryPos: { x: feederPos.x, y: feederPos.y + 38 },
      sprinklers: large
        ? [
            { pos: { x: cx - Math.round(324 * k), y: Math.round(656 * k) }, range: Math.round(365 * k), phaseOffset: 0 },
            { pos: { x: cx + Math.round(324 * k), y: Math.round(656 * k) }, range: Math.round(365 * k), phaseOffset: 0.48 },
          ]
        : [{ pos: { x: cx, y: Math.round(526 * k) }, range: Math.round(310 * k), phaseOffset: 0 }],
    },
  };
}
