/** Bubble Bathroom (bathroom) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, WALL_THICKNESS, outerWalls } from '../arenaGeometry';
import type { ArenaMap } from '../types';
import { BATH } from './bathroom';

export function createBathroomArena(size: ArenaMap['size']): ArenaMap {
  const k = ARENA_LINEAR_SCALE;
  const s = (size === 'small' ? 1 : Math.SQRT2) * k;
  const width = ARENA_WIDTH * s,
    height = ARENA_HEIGHT * s;
  const obstacles = outerWalls(width, height);
  function place(prop: string, x: number, y: number, w: number, h: number, top?: number) {
    obstacles.push({
      prop,
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      kind: top ? 'crate' : 'wall',
      jumpable: !!top,
      surfaceHeight: top,
    });
  }
  // Walk-in shower stall in the top-left corner: the back & left are the room walls, a glass wall
  // closes the right side and a glass panel the front-left, leaving a doorway at the front-right.
  // Cats can duck inside; the glass blocks springs & water jets, so it's a contested hideout.
  const shower = { x: WALL_THICKNESS + 2, y: WALL_THICKNESS + 2, w: 210, h: 220, doorX0: 157, doorX1: 233 };
  const GLASS = 8;
  const showerRight = shower.x + shower.w;
  const showerFront = shower.y + shower.h;
  place('shower-glass', showerRight - GLASS / 2, shower.y + shower.h / 2, GLASS, shower.h);
  place('shower-glass', (WALL_THICKNESS + shower.doorX0) / 2, showerFront - GLASS / 2, shower.doorX0 - WALL_THICKNESS, GLASS);
  place('washer', 315, 100, 126, 134, 96);
  place('linen', 433, 90, 96, 118);
  place('vanity', width - 283, 100, 388, 136, 78);
  place('bath', 130, 486 * s, 172, 312, 56);
  // Toilet: the tall cistern behind the seat is solid; only the lid/bowl in front is jumpable.
  const toiletY = 403 * s;
  place('toilet-tank', width - 108, toiletY - 61, 118, 50);
  place('toilet', width - 108, toiletY + 24.5, 130, 116, 49);
  place('hamper', 760 * s, 535 * s, 105, 96, 64);
  if (size === 'large') {
    // Large is a lot more floor: bigger benches, a central towel shelf to hide behind, bath
    // stools to hop on and potted plants to break up the long open lanes.
    const cx = width / 2;
    place('bench', 433 * s, 428 * s, 210, 112, 45);
    place('bench', width - 317, Math.round(800 * k), 210, 112, 45);
    place('towel-shelf', cx, Math.round(560 * k), 150, 56);
    place('stool', cx - 88, Math.round(330 * k), 70, 70, 34);
    place('stool', cx + 88, Math.round(330 * k), 70, 70, 34);
    place('stool', cx, Math.round(1010 * k), 70, 70, 34);
    place('plant-pot', 180, Math.round(940 * k), 64, 64);
    place('plant-pot', width - 180, Math.round(940 * k), 64, 64);
  } else {
    place('bench', 433 * s, 428 * s, 172, 90, 45);
  }
  // Two fixed hair-dryer stands, mirrored so each team has one on its side.
  const dryers = [
    { x: 356 * s, y: 703 * s },
    { x: width - 356 * s, y: 703 * s },
  ];
  for (const d of dryers) place('dryer-stand', d.x, d.y, BATH.dryerStandSize, BATH.dryerStandSize);
  const spawns = [
    [295, 350],
    [420, 230],
    [532, 610],
    [182, 741],
    [464, 785],
  ].flatMap(([x, y]) => [
    { x: x * s, y: y * s },
    { x: width - x * s, y: y * s },
  ]);
  // Fixed-size fixtures take up a larger fraction of Small. Size mats against
  // the remaining floor so both layouts have about 30% dry floor space.
  const matScale = s * (size === 'small' ? 0.95 : 1.0);
  const mats = [
    [384, 562, 304, 154],
    [1200 - 309 / s, 72 + 176 / s, 391, 144],
    [898, 713, 422, 195],
    [300, 290, 320, 136],
    [491, 760, 310, 147],
  ].map(([x, y, w, h]) => ({ x: x * s, y: y * s, w: w * matScale, h: h * matScale }));
  return {
    id: 'bathroom',
    name: 'Bubble Bathroom',
    size,
    width,
    height,
    obstacles,
    spawns,
    facing: spawns.map((p) => (p.x < width / 2 ? 0 : Math.PI)),
    feeder: { pos: { x: width / 2, y: 54 }, facingAngle: Math.PI / 2 },
    bath: {
      mats,
      // Balanced pair of water refill sources on each side (North + Mid-flank) so neither team
      // must retreat farther from the mid-lane fight to reload their water gun.
      sources: [
        { x: 266, y: 487 * s },
        { x: width - 283, y: 224 },
        { x: 195, y: 278 },
        { x: width - 224, y: 440 * s },
      ],
      dryers,
      shower,
    },
  };
}
