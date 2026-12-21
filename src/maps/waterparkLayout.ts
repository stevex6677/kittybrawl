/** Water Park (waterpark) non-tournament arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, RUNOFF, WALL_THICKNESS } from '../core/arenaGeometry';
import type { ArenaMap, RectObstacle, Vec2 } from '../core/types';

export function createWaterparkArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  // Water Park uses expanded open-sea dimensions for sleek tandem kayaks:
  // - Small area == other arenas' Large area (2x scaled base -> linear scale sqrt(2) * k)
  // - Large area == 1.5x other arenas' Large area (3x scaled base -> linear scale sqrt(3) * k)
  const scale = (large ? Math.sqrt(3) : Math.SQRT2) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const inset = WALL_THICKNESS;
  const outer = inset - RUNOFF;
  const span = width - 2 * outer;

  // Four-sided open-water buoy perimeter: hard invisible stops sit outside the buoy rope
  // so boats can visibly cross the floating buoy line and suffer out-of-bounds HP drain.
  const obstacles: RectObstacle[] = [
    { x: outer, y: -RUNOFF - 80, w: span, h: 120, kind: 'wall' },
    { x: outer, y: height - inset + RUNOFF, w: span, h: 140, kind: 'wall' },
    { x: outer - 140, y: -RUNOFF - 80, w: 140, h: height + RUNOFF * 2 + 220, kind: 'wall' },
    { x: width - outer, y: -RUNOFF - 80, w: 140, h: height + RUNOFF * 2 + 220, kind: 'wall' },
  ];

  function placeRound(prop: string, x: number, y: number, r: number) {
    obstacles.push({
      prop,
      shape: 'ellipse',
      x: x - r,
      y: y - r,
      w: r * 2,
      h: r * 2,
      kind: 'pillar',
      jumpable: false,
    });
  }

  function placeWall(x: number, y: number, w: number, h: number) {
    obstacles.push({
      prop: 'sea-wall',
      x,
      y,
      w,
      h,
      kind: 'wall',
      jumpable: false,
    });
  }

  // Elevated North Waterfall Terrace Pool + Twin Anti-Gravity Upward Rapid Ramps + South Express Rapids!
  // Camera looks from South -> North so the wide pouring waterfall curtain directly faces the players.
  const poolW = large ? 660 : 540;
  const poolH = large ? 300 : 260;
  const poolX = Math.round(cx - poolW * 0.5);
  const poolY = inset + (large ? 22 : 20);
  const waterfallPool: import('../maps/waterpark').WaterfallPoolZone = {
    x: poolX,
    y: poolY,
    w: poolW,
    h: poolH,
    elevation: 115,
    dropEdgeY: poolY + poolH,
    currentAccel: 95,
  };

  const rampW = large ? 345 : 275;
  const rampH = large ? 220 : 190;
  const rampY = poolY + (large ? 40 : 34);
  const ramps: [
    import('../maps/waterpark').RapidRampZone,
    import('../maps/waterpark').RapidRampZone,
  ] = [
    {
      side: 'left',
      x: poolX - rampW,
      y: rampY,
      w: rampW,
      h: rampH,
      dirX: 1,
      dirY: 0,
      topElevation: waterfallPool.elevation,
      accel: 460,
      speedBonus: 215,
    },
    {
      side: 'right',
      x: poolX + poolW,
      y: rampY,
      w: rampW,
      h: rampH,
      dirX: -1,
      dirY: 0,
      topElevation: waterfallPool.elevation,
      accel: 460,
      speedBonus: 215,
    },
  ];

  // Streamlined midfield breakwaters (leaving a huge open waterfall splash basin & fast kiting lanes!)
  // plus two symmetrical express rapid lanes along the south half framed by twin channel bell buoys.
  const rapidLaneW = large ? 1120 : 880;
  const rapidLaneH = large ? 132 : 118;
  const rapidLaneX = Math.round(cx - rapidLaneW * 0.5);
  const rapidNorthY = Math.round((large ? 995 : 810) * k);
  const rapidSouthY = Math.round(height - inset - (large ? 220 : 195));
  const rapidDividerY = Math.round((rapidNorthY + rapidLaneH + rapidSouthY) * 0.5);

  const rapids: import('../maps/waterpark').RapidCurrentZone[] = [
    {
      x: rapidLaneX,
      y: rapidNorthY,
      w: rapidLaneW,
      h: rapidLaneH,
      dirX: 1,
      dirY: 0,
      accel: 740,
      speedBonus: 340,
      elevation: 0,
    },
    {
      x: rapidLaneX,
      y: rapidSouthY,
      w: rapidLaneW,
      h: rapidLaneH,
      dirX: -1,
      dirY: 0,
      accel: 740,
      speedBonus: 340,
      elevation: 0,
    },
  ];

  if (!large) {
    // Centerpiece sculpted coral reef spire for classic pillar-kiting & line-of-sight breaking!
    placeRound('sea-reef', cx, Math.round(690 * k * 0.91), 56);
    // Twin symmetric midfield stone breakwaters framing the 3-lane lagoon
    const wingX = 395;
    const wingY = 680;
    placeWall(wingX, wingY, 190, 56);
    placeWall(width - wingX - 190, wingY, 190, 56);
    // Twin upper splash-basin sea reefs (instant side cover right after plunging off the waterfall!)
    placeRound('sea-reef', cx - 290, 455, 40);
    placeRound('sea-reef', cx + 290, 455, 40);
    // Central south rapid-divider breakwater (duck behind cover while switching between East/West rapids!)
    placeWall(Math.round(cx - 105), rapidDividerY - 26, 210, 52);
    // Twin vibrant floating Water Park umbrella islands framing the rapid mouths for high-speed slingshot kiting!
    placeRound('sea-float', cx - 440, rapidDividerY, 40);
    placeRound('sea-float', cx + 440, rapidDividerY, 40);
  } else {
    // Centerpiece sculpted coral reef spire in the heart of the lagoon
    placeRound('sea-reef', cx, 835, 66);
    // Twin wide midfield breakwaters flanking the expansive lagoon
    const wingX = 465;
    const wingY = 805;
    placeWall(wingX, wingY, 240, 60);
    placeWall(width - wingX - 240, wingY, 240, 60);
    // Twin upper splash-basin sea reefs framing the tall waterfall drop zone
    placeRound('sea-reef', cx - 355, 550, 48);
    placeRound('sea-reef', cx + 355, 550, 48);
    // Central south rapid-divider breakwater between the Eastbound & Westbound rapids
    placeWall(Math.round(cx - 140), rapidDividerY - 29, 280, 58);
    // Twin vibrant floating Water Park umbrella islands at the rapid mouths
    placeRound('sea-float', cx - 535, rapidDividerY, 46);
    placeRound('sea-float', cx + 535, rapidDividerY, 46);
    // Twin outer maritime bell buoys giving extra cover on the dock approaches
    placeRound('sea-buoy', 420, 1085, 34);
    placeRound('sea-buoy', width - 420, 1085, 34);
  }

  // Left & Right disconnected starting wooden docks (the ONLY walkable land on the map!)
  const dockW = large ? 160 : 148;
  const dockH = Math.round((large ? 660 : 560) * k);
  const dockY = cy - dockH * 0.5;
  const leftDockX = inset + 6;
  const rightDockX = width - inset - 6 - dockW;

  const docks: [
    import('../maps/waterpark').DockZone,
    import('../maps/waterpark').DockZone,
  ] = [
    {
      side: 0,
      x: leftDockX,
      y: dockY,
      w: dockW,
      h: dockH,
      surfaceHeight: 16,
      waterEdgeX: leftDockX + dockW,
      outAngle: 0,
    },
    {
      side: 1,
      x: rightDockX,
      y: dockY,
      w: dockW,
      h: dockH,
      surfaceHeight: 16,
      waterEdgeX: rightDockX,
      outAngle: Math.PI,
    },
  ];

  // Stagger X slightly (by 2px) so getRoundSpawns()'s X-sort picks the centered slots first in 1v1/2v2/3v3!
  const step1 = Math.round((large ? 122 : 104) * k);
  const step2 = Math.round((large ? 244 : 208) * k);
  const baseDockOff = large ? 74 : 68;
  const leftSlots: [number, number][] = [
    [leftDockX + baseDockOff, cy],
    [leftDockX + baseDockOff + 2, cy - step1],
    [leftDockX + baseDockOff + 4, cy + step1],
    [leftDockX + baseDockOff + 6, cy - step2],
    [leftDockX + baseDockOff + 8, cy + step2],
  ];

  const spawns = leftSlots.flatMap(([x, y]) => [
    { x, y },
    { x: width - x, y },
  ]);

  // Contested open-water pockets (clean of every reef/wall/float!):
  // Waterfall splash basin, upper waterfall terrace crown, west/east mid channels & south rapid flanks!
  const schoolSpots: Vec2[] = [
    { x: cx, y: waterfallPool.dropEdgeY + (large ? 225 : 175) },
    { x: cx, y: Math.round(waterfallPool.y + waterfallPool.h * 0.48) },
    { x: cx - (large ? 235 : 195), y: large ? 715 : 595 },
    { x: cx + (large ? 235 : 195), y: large ? 715 : 595 },
    { x: cx - (large ? 345 : 275), y: rapidDividerY },
    { x: cx + (large ? 345 : 275), y: rapidDividerY },
  ];

  return {
    id: 'waterpark',
    name: 'Water Park',
    openSouth: true,
    wallFraction: 0,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map((p) => (p.x < cx ? 0 : Math.PI)),
    // Feeder is replaced by the Automatic Fish School on Water Park (placed off-dock center for fallback refs).
    feeder: { pos: { x: cx, y: cy }, facingAngle: Math.PI / 2 },
    waterpark: {
      docks,
      waterfallPool,
      ramps,
      rapids,
      schoolSpots,
      buoyInset: inset,
    },
  };
}
