/** Whirlpool (whirlpool) non-tournament arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, RUNOFF, WALL_THICKNESS } from '../core/arenaGeometry';
import type { ArenaMap, RectObstacle, Vec2 } from '../core/types';

export function createWhirlpoolArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.sqrt(3) : Math.SQRT2) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const inset = WALL_THICKNESS;
  const outer = inset - RUNOFF;
  const span = width - 2 * outer;

  // Four-sided open-water buoy perimeter with invisible outer safety stops
  const obstacles: RectObstacle[] = [
    { x: outer, y: -RUNOFF - 80, w: span, h: 120, kind: 'wall' },
    { x: outer, y: height - inset + RUNOFF, w: span, h: 140, kind: 'wall' },
    { x: outer - 140, y: -RUNOFF - 80, w: 140, h: height + RUNOFF * 2 + 220, kind: 'wall' },
    { x: width - outer, y: -RUNOFF - 80, w: 140, h: height + RUNOFF * 2 + 220, kind: 'wall' },
  ];

  // 4 symmetric outer-corner floating tropical resort umbrella islands (calm safe cover just outside the huge funnel rim)
  const cornerDx = large ? 675 : 540;
  const cornerDy = large ? 635 : 515;
  const islandR = large ? 52 : 44;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const ix = cx + sx * cornerDx;
      const iy = cy + sy * cornerDy;
      obstacles.push({
        prop: 'sea-float',
        shape: 'ellipse',
        x: ix - islandR,
        y: iy - islandR,
        w: islandR * 2,
        h: islandR * 2,
        kind: 'pillar',
        jumpable: false,
      });
    }
  }

  // Left & Right starting sunlit wooden resort docks
  const dockW = large ? 156 : 144;
  const dockH = Math.round((large ? 640 : 540) * k);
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

  const step1 = Math.round((large ? 118 : 100) * k);
  const step2 = Math.round((large ? 236 : 200) * k);
  const baseDockOff = large ? 72 : 66;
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

  const whirlpoolCfg: import('../maps/waterpark').WhirlpoolConfig = {
    center: { x: cx, y: cy },
    outerRadius: large ? 890 : 720,
    midRadius: large ? 575 : 465,
    innerRadius: large ? 380 : 310,
    eyeRadius: large ? 158 : 132,
    funnelDepth: large ? 128 : 112,
    tangentialAccel: large ? 485 : 455,
    inwardAccel: large ? 385 : 355,
    speedBonus: 255,
    cyclePeriod: 27.5,
    calmDuration: 4.0,
    spinUpDuration: 3.5,
    duckCount: large ? 4 : 3,
    duckRadius: large ? 62 : 56,
    duckAngularSpeed: large ? 0.24 : 0.27,
  };

  // Contested Fish School pockets ringing the funnel slope (never inside the vortex capture eye!)
  const ringInner = large ? 425 : 345;
  const ringDiag = large ? 510 : 415;
  const schoolSpots: Vec2[] = [
    { x: cx, y: cy - ringInner },
    { x: cx, y: cy + ringInner },
    { x: cx - ringDiag, y: cy - ringDiag * 0.72 },
    { x: cx + ringDiag, y: cy + ringDiag * 0.72 },
    { x: cx + ringDiag, y: cy - ringDiag * 0.72 },
    { x: cx - ringDiag, y: cy + ringDiag * 0.72 },
  ];

  return {
    id: 'whirlpool',
    name: 'Whirlpool Park',
    openSouth: true,
    wallFraction: 0,
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map((p) => (p.x < cx ? 0 : Math.PI)),
    feeder: { pos: { x: cx, y: cy }, facingAngle: Math.PI / 2 },
    waterpark: {
      docks,
      ramps: [],
      rapids: [],
      whirlpool: whirlpoolCfg,
      schoolSpots,
      buoyInset: inset,
    },
  };
}
