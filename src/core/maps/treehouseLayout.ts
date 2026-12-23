/** Treehouse Park (treehouse) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, TREEHOUSE_WALL_FRACTION, WALL_THICKNESS, outerWalls } from '../arenaGeometry';
import type { ArenaMap, RectObstacle, Vec2 } from '../types';

export function createTreehouseArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, TREEHOUSE_WALL_FRACTION);
  const canopyZ = large ? 166 : 162;
  // Mossy park boulders are only ~50 tall (the lantern post on top is a thin prop): cans & springs
  // lobbed down from the canopy fly over them instead of bonking an invisible wall
  const BOULDER_LANTERN_TOP = 56;

  function placeRect(
    prop: string,
    x: number,
    y: number,
    w: number,
    h: number,
    kind: RectObstacle['kind'],
    top?: number,
    opts?: { trampolineOnly?: boolean; passUnder?: boolean; angle?: number; solidHeight?: number }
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
      trampolineOnly: opts?.trampolineOnly,
      passUnder: opts?.passUnder,
      angle: opts?.angle,
      solidHeight: opts?.solidHeight,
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

  const bridges: NonNullable<ArenaMap['treehouse']>['bridges'] = [];

  function placeBridge(
    id: string,
    start: Vec2,
    end: Vec2,
    bridgeWidth: number,
    style: 'rope' | 'vine'
  ) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const midX = (start.x + end.x) * 0.5;
    const midY = (start.y + end.y) * 0.5;
    // Extend the walkable collider 16px into the decks/perches at each end so the engine's -10px
    // standing support pad never creates an invisible drop-off seam at bridge entrances!
    const seamOverlap = 16;
    placeRect(
      'rope-bridge',
      midX - (length + seamOverlap * 2) * 0.5,
      midY - bridgeWidth * 0.5,
      length + seamOverlap * 2,
      bridgeWidth,
      'crate',
      canopyZ,
      {
        trampolineOnly: true,
        passUnder: true,
        angle,
      }
    );
    bridges.push({
      id,
      start: { ...start },
      end: { ...end },
      cx: midX,
      cy: midY,
      length,
      width: bridgeWidth,
      angle,
      z: canopyZ,
      style,
    });
  }

  const midY = Math.round((large ? 632 : 450) * k);
  const pivotX = Math.round((large ? 422 : 318) * k);
  const slamX = pivotX + (large ? 189 : 169);
  const slamStumpZ = large ? 66 : 64;

  if (!large) {
    // --- SMALL TREEHOUSE PARK (~1315 x 986) — Perimeter Treetop Canopy Ring (100% Open Central Meadow!) ---
    // 1. North Grand Treehouse (storybook cabin backdrop + spacious sunlit deck)
    placeRect('treehouse-cabin-north', cx - 128, WALL_THICKNESS, 256, 52, 'wall');
    placeRect('treehouse-north', cx - 128, 76, 256, 108, 'crate', canopyZ, { trampolineOnly: true });

    // 2. Twin West & East Canopy Lookouts (flush with WALL_THICKNESS so springs never wedge behind them)
    placeRect('treehouse-west', WALL_THICKNESS, midY - 76, 136, 152, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-east', width - WALL_THICKNESS - 136, midY - 76, 136, 152, 'crate', canopyZ, { trampolineOnly: true });

    // 3. South Sunlit Canopy Terrace (open-air cantilevered terrace hugging the south edge, pass-under!)
    placeRect('treehouse-south', cx - 114, height - 126, 228, 94, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 4. Four Elliptical Mid-Arc Canopy Perches (round pass-under platforms curving smoothly along an oval ring!)
    const arcRx = Math.round((cx - 99) * 0.73);
    const arcRyN = Math.round((midY - 130) * 0.73);
    const arcRyS = Math.round((height - 79 - midY) * 0.73);
    const nwArc = { x: Math.round(cx - arcRx), y: Math.round(midY - arcRyN) };
    const neArc = { x: Math.round(cx + arcRx), y: Math.round(midY - arcRyN) };
    const swArc = { x: Math.round(cx - arcRx), y: Math.round(midY + arcRyS) };
    const seArc = { x: Math.round(cx + arcRx), y: Math.round(midY + arcRyS) };
    const arcDia = 104;
    placeEllipse('treehouse-corner-nw', nwArc.x, nwArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-ne', neArc.x, neArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-sw', swArc.x, swArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-se', seArc.x, seArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 5. Eight Elliptical Arc Sky Bridges (shorter curved path between decks + generous width to prevent accidental falls!)
    placeBridge('bridge-w-north', { x: 112, y: midY - 62 }, { x: nwArc.x - 16, y: nwArc.y + 24 }, 96, 'rope');
    placeBridge('bridge-n-west', { x: nwArc.x + 26, y: nwArc.y - 10 }, { x: cx - 112, y: 132 }, 96, 'rope');
    placeBridge('bridge-n-east', { x: cx + 112, y: 132 }, { x: neArc.x - 26, y: neArc.y - 10 }, 96, 'rope');
    placeBridge('bridge-e-north', { x: neArc.x + 16, y: neArc.y + 24 }, { x: width - 112, y: midY - 62 }, 96, 'rope');
    placeBridge('bridge-e-south', { x: width - 112, y: midY + 62 }, { x: seArc.x + 16, y: seArc.y - 24 }, 96, 'vine');
    placeBridge('bridge-s-east', { x: seArc.x - 26, y: seArc.y + 10 }, { x: cx + 100, y: height - 78 }, 94, 'vine');
    placeBridge('bridge-s-west', { x: cx - 100, y: height - 78 }, { x: swArc.x + 26, y: swArc.y + 10 }, 94, 'vine');
    placeBridge('bridge-w-south', { x: swArc.x - 16, y: swArc.y - 24 }, { x: 112, y: midY + 62 }, 96, 'vine');

    // 6. Single-tier Seesaw Slam Stumps in the wide-open central meadow (directly jumpable from ground!)
    placeRect('stump-tier2', slamX - 43, midY - 46, 86, 92, 'crate', slamStumpZ);
    placeRect('stump-tier2', width - slamX - 43, midY - 46, 86, 92, 'crate', slamStumpZ);

    // 7. Sunlit Open-Meadow Landmarks (low cover & trail lanterns)
    placeRect('fallen-log', cx - 80, Math.round(632 * k), 160, 58, 'crate', 36);
    const mossX = Math.round(318 * k);
    placeEllipse('moss-stump', mossX, Math.round(276 * k), 74, 74, 36);
    placeEllipse('moss-stump', width - mossX, Math.round(276 * k), 74, 74, 36);
    placeRect('park-boulder', cx - 31, Math.round(266 * k), 62, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    const boulderX = Math.round(254 * k);
    placeRect('park-boulder', boulderX, Math.round(622 * k), 60, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', width - boulderX - 60, Math.round(622 * k), 60, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
  } else {
    // --- LARGE TREEHOUSE PARK (~1859 x 1394) — Grand Perimeter Treetop Canopy Ring! ---
    // 1. North Grand Treehouse
    placeRect('treehouse-cabin-north', cx - 178, WALL_THICKNESS, 356, 68, 'wall');
    placeRect('treehouse-north', cx - 178, 92, 356, 140, 'crate', canopyZ, { trampolineOnly: true });

    // 2. Twin West & East Canopy Lookouts (flush with WALL_THICKNESS so springs never wedge behind them)
    placeRect('treehouse-west', WALL_THICKNESS, midY - 106, 176, 212, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-east', width - WALL_THICKNESS - 176, midY - 106, 176, 212, 'crate', canopyZ, { trampolineOnly: true });

    // 3. South Sunlit Canopy Terrace (cantilevered pass-under hugging the south edge!)
    placeRect('treehouse-south', cx - 160, height - 146, 320, 112, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 4. Four Elliptical Mid-Arc Canopy Perches (round pass-under platforms curving smoothly along an oval ring!)
    const arcRx = Math.round((cx - 121) * 0.73);
    const arcRyN = Math.round((midY - 162) * 0.73);
    const arcRyS = Math.round((height - 90 - midY) * 0.73);
    const nwArc = { x: Math.round(cx - arcRx), y: Math.round(midY - arcRyN) };
    const neArc = { x: Math.round(cx + arcRx), y: Math.round(midY - arcRyN) };
    const swArc = { x: Math.round(cx - arcRx), y: Math.round(midY + arcRyS) };
    const seArc = { x: Math.round(cx + arcRx), y: Math.round(midY + arcRyS) };
    const arcDia = 120;
    placeEllipse('treehouse-corner-nw', nwArc.x, nwArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-ne', neArc.x, neArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-sw', swArc.x, swArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeEllipse('treehouse-corner-se', seArc.x, seArc.y, arcDia, arcDia, canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 5. Eight Elliptical Arc Sky Bridges (shorter curved path between decks + generous width to prevent accidental falls!)
    placeBridge('bridge-w-north', { x: 136, y: midY - 88 }, { x: nwArc.x - 18, y: nwArc.y + 28 }, 104, 'rope');
    placeBridge('bridge-n-west', { x: nwArc.x + 30, y: nwArc.y - 12 }, { x: cx - 160, y: 162 }, 104, 'rope');
    placeBridge('bridge-n-east', { x: cx + 160, y: 162 }, { x: neArc.x - 30, y: neArc.y - 12 }, 104, 'rope');
    placeBridge('bridge-e-north', { x: neArc.x + 18, y: neArc.y + 28 }, { x: width - 136, y: midY - 88 }, 104, 'rope');
    placeBridge('bridge-e-south', { x: width - 136, y: midY + 88 }, { x: seArc.x + 18, y: seArc.y - 28 }, 104, 'vine');
    placeBridge('bridge-s-east', { x: seArc.x - 30, y: seArc.y + 12 }, { x: cx + 144, y: height - 90 }, 100, 'vine');
    placeBridge('bridge-s-west', { x: cx - 144, y: height - 90 }, { x: swArc.x + 30, y: swArc.y + 12 }, 100, 'vine');
    placeBridge('bridge-w-south', { x: swArc.x - 18, y: swArc.y - 28 }, { x: 136, y: midY + 88 }, 104, 'vine');

    // 6. Single-tier Seesaw Slam Stumps (directly jumpable from ground!)
    placeRect('stump-tier2', slamX - 49, midY - 52, 98, 104, 'crate', slamStumpZ);
    placeRect('stump-tier2', width - slamX - 49, midY - 52, 98, 104, 'crate', slamStumpZ);

    // 7. Sunlit Open-Meadow Landmarks
    placeRect('fallen-log', cx - 112, Math.round(882 * k), 224, 68, 'crate', 40);
    const upperMossX = Math.round(422 * k);
    placeEllipse('moss-stump', upperMossX, Math.round(396 * k), 84, 84, 38);
    placeEllipse('moss-stump', width - upperMossX, Math.round(396 * k), 84, 84, 38);
    const lowerMossX = Math.round(316 * k);
    placeEllipse('moss-stump', lowerMossX, Math.round(912 * k), 84, 84, 38);
    placeEllipse('moss-stump', width - lowerMossX, Math.round(912 * k), 84, 84, 38);
    const upperBoulderOff = Math.round(196 * k);
    placeRect('park-boulder', cx - upperBoulderOff - 33, Math.round(360 * k), 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', cx + upperBoulderOff - 33, Math.round(360 * k), 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    const lowerBoulderX = Math.round(476 * k);
    placeRect('park-boulder', lowerBoulderX, Math.round(956 * k), 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', width - lowerBoulderX - 66, Math.round(956 * k), 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
  }

  const seesaws: NonNullable<ArenaMap['treehouse']>['seesaws'] = !large
    ? [
        {
          id: 'seesaw-west',
          pivot: { x: pivotX, y: midY },
          angle: Math.PI,
          armLength: 82,
          plankHalfWidth: 25,
          padRadius: 42,
          launchTarget: { x: 99, y: midY },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: slamX, y: midY },
          slamPlatformZ: slamStumpZ,
          stepStumpPos: { x: slamX, y: midY },
        },
        {
          id: 'seesaw-east',
          pivot: { x: width - pivotX, y: midY },
          angle: 0,
          armLength: 82,
          plankHalfWidth: 25,
          padRadius: 42,
          launchTarget: { x: width - 99, y: midY },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: width - slamX, y: midY },
          slamPlatformZ: slamStumpZ,
          stepStumpPos: { x: width - slamX, y: midY },
        },
      ]
    : [
        {
          id: 'seesaw-west',
          pivot: { x: pivotX, y: midY },
          angle: Math.PI,
          armLength: 92,
          plankHalfWidth: 28,
          padRadius: 46,
          launchTarget: { x: 121, y: midY },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: slamX, y: midY },
          slamPlatformZ: slamStumpZ,
          stepStumpPos: { x: slamX, y: midY },
        },
        {
          id: 'seesaw-east',
          pivot: { x: width - pivotX, y: midY },
          angle: 0,
          armLength: 92,
          plankHalfWidth: 28,
          padRadius: 46,
          launchTarget: { x: width - 121, y: midY },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: width - slamX, y: midY },
          slamPlatformZ: slamStumpZ,
          stepStumpPos: { x: width - slamX, y: midY },
        },
      ];

  // Symmetric solo routes to the canopy: twin centered vine ladders on the North & South decks' inward lips.
  const northDeck = obstacles.find((o) => o.prop === 'treehouse-north')!;
  const northFront = northDeck.y + northDeck.h;
  const southDeck = obstacles.find((o) => o.prop === 'treehouse-south')!;
  const southFront = southDeck.y;
  const ladders: NonNullable<ArenaMap['treehouse']>['ladders'] = [
    {
      id: 'vine-ladder-north',
      base: { x: cx, y: northFront + 34 },
      hang: { x: cx, y: northFront + 12 },
      top: { x: cx, y: northFront - 36 },
      topZ: canopyZ,
      faceAngle: -Math.PI / 2,
    },
    {
      id: 'vine-ladder-south',
      base: { x: cx, y: southFront - 34 },
      hang: { x: cx, y: southFront - 12 },
      top: { x: cx, y: southFront + 36 },
      topZ: canopyZ,
      faceAngle: Math.PI / 2,
    },
  ];

  const spawns = (large
    ? [[296, 780], [486, 774], [292, 474], [558, 412], [628, 998]]
    : [[220, 560], [378, 566], [216, 336], [452, 278], [418, 704]]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * k), y: Math.round(y * k) },
    { x: width - Math.round(x * k), y: Math.round(y * k) },
  ]);

  return {
    id: 'treehouse',
    name: 'Treehouse Park',
    openSouth: true,
    wallFraction: TREEHOUSE_WALL_FRACTION,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map((p) => (p.x < cx ? 0 : Math.PI)),
    treehouse: {
      seesaws,
      bridges,
      ladders,
      canopyZ,
    },
  };
}
