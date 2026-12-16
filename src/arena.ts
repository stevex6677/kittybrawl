import { ArenaMap, CatTrampoline, CatTunnel, RectObstacle, Vec2 } from './types';
import { BATH } from './bathroom';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 900;
export const WALL_THICKNESS = 28;

// Leave a walkable strip beyond the painted line. Solid stops farther out
// keep a launched cat in camera range, even when there is no visible wall.
export const RUNOFF = 94;
export const LIVING_OPENING = 490;
export const KITCHEN_WALL_FRACTION = 0.24;
export const BEDROOM_WALL_FRACTION = 0.48;
export const BACKYARD_WALL_FRACTION = 0.44;
export const SNOW_BACKYARD_WALL_FRACTION = 0.5;
export const TREEHOUSE_WALL_FRACTION = 0.36;
export const BOUNDARY_HP_PERCENT_PER_SECOND = 5;

function outerWalls(
  width = ARENA_WIDTH,
  height = ARENA_HEIGHT,
  openSouth = false,
  wallFraction?: number
): RectObstacle[] {
  const inset = WALL_THICKNESS;
  const outer = inset - RUNOFF;
  const opening = wallFraction !== undefined ? height * wallFraction : LIVING_OPENING;
  const end = height - inset + (openSouth ? RUNOFF : 0);
  const span = width - 2 * outer;
  return [
    { x: outer, y: 0, w: span, h: inset, kind: 'wall' },
    { x: outer, y: end, w: span, h: 140, kind: 'wall' },
    { x: outer - 140, y: 0, w: 140, h: end + 140, kind: 'wall' },
    { x: width - outer, y: 0, w: 140, h: end + 140, kind: 'wall' },
    // Only the sections behind the openings remain solid at the painted line.
    { x: outer, y: 0, w: RUNOFF, h: opening, kind: 'wall' },
    { x: width - inset, y: 0, w: RUNOFF, h: opening, kind: 'wall' },
  ];
}

export function outsideArena(arena: ArenaMap, p: Vec2, margin = 0): boolean {
  const edge = WALL_THICKNESS + margin;
  const lounge = arena.lounge;
  return p.x < edge || p.x > arena.width - edge || p.y < edge || p.y > arena.height - edge ||
    !!(lounge && p.x < lounge.w + margin && p.y > lounge.y - margin);
}

export const ARENA_MAPS: ArenaMap[] = [
  {
    id: 'courtyard',
    name: 'Cozy Living Room',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 140, y: 566 },
      { x: 1060, y: 566 },
    ],
    facing: [0, Math.PI],
    // Flush against the North wall under the sunlit window right beside the cat tree
    feeder: { pos: { x: 234, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      // --- UNJUMPABLE PERIMETER & ACCENT FURNITURE ---
      // North wall focal media console & 75" widescreen TV (centered, flush with north wall, facing south)
      { x: 416, y: 28, w: 368, h: 74, kind: 'wall', prop: 'media-cabinet', jumpable: false },
      // North corners: tall multi-story cat condo tower (NW by window) & tall bookcase + monstera (NE by window)
      { x: 32, y: 32, w: 120, h: 108, kind: 'pillar', prop: 'cat-tree', jumpable: false },
      { x: 1048, y: 32, w: 120, h: 108, kind: 'pillar', prop: 'bookcase-cabinet', jumpable: false },
      // Left wall cane-webbing vinyl record sideboard flush beneath the gallery art & brass sconce (facing east)
      { x: 28, y: 226, w: 74, h: 176, kind: 'wall', prop: 'sideboard-left', jumpable: false },
      // Matching walnut end tables with glowing ceramic table lamps tucked flush beside the main sofa arms
      { x: 344, y: 678, w: 72, h: 72, kind: 'pillar', prop: 'side-table-left', jumpable: false },
      { x: 784, y: 678, w: 72, h: 72, kind: 'pillar', prop: 'side-table-right', jumpable: false },
      // Foreground corner cat-friendly accents: open corrugated cat box (SW) & woven pouf + toy basket (SE)
      { x: 44, y: 782, w: 82, h: 68, kind: 'crate', prop: 'cardboard-box', jumpable: false },
      { x: 1074, y: 782, w: 82, h: 68, kind: 'crate', prop: 'pouf-basket', jumpable: false },

      // --- MIDFIELD HARD COVER (non-jumpable walls & pillar for footsies, flanking & wall ricochets) ---
      // Symmetric walnut slatted room dividers with planter troughs framing the north-midfield lanes
      { x: 248, y: 196, w: 132, h: 42, kind: 'wall', prop: 'room-divider', jumpable: false },
      { x: 820, y: 196, w: 132, h: 42, kind: 'wall', prop: 'room-divider', jumpable: false },
      // Central freestanding sisal scratching column & botanical planter pillar between TV console and coffee table
      { x: 564, y: 200, w: 72, h: 64, kind: 'pillar', prop: 'mid-pillar', jumpable: false },

      // --- JUMPABLE CONVERSATION-GROUP FURNITURE (classic U-shaped living room facing the TV) ---
      // Central solid white-oak & tempered-glass coffee table on the woven kilim area rug
      {
        x: 456,
        y: 374,
        w: 288,
        h: 144,
        kind: 'crate',
        prop: 'coffee-table',
        jumpable: true,
        surfaceHeight: 42,
      },
      // West mid-century lounge armchair facing east toward the coffee table (tall unjumpable backrest + vaultable armrests + jumpable seat)
      { x: 224, y: 368, w: 32, h: 156, kind: 'wall', prop: 'armchair-back-collider', jumpable: false },
      { x: 256, y: 368, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64 },
      { x: 256, y: 505, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64 },
      {
        x: 256,
        y: 368,
        w: 108,
        h: 156,
        kind: 'wall',
        prop: 'armchair-left',
        jumpable: true,
        surfaceHeight: 46,
      },
      // East mid-century lounge armchair facing west toward the coffee table (jumpable seat + vaultable armrests + tall unjumpable backrest)
      {
        x: 836,
        y: 368,
        w: 108,
        h: 156,
        kind: 'wall',
        prop: 'armchair-right',
        jumpable: true,
        surfaceHeight: 46,
      },
      { x: 836, y: 368, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64 },
      { x: 836, y: 505, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64 },
      { x: 944, y: 368, w: 32, h: 156, kind: 'wall', prop: 'armchair-back-collider', jumpable: false },
      // Hero 3-seater plush teal sofa facing NORTH directly at the coffee table & TV (jumpable seat + vaultable armrests + tall unjumpable backrest)
      {
        x: 416,
        y: 612,
        w: 368,
        h: 112,
        kind: 'wall',
        prop: 'sofa-main',
        jumpable: true,
        surfaceHeight: 48,
      },
      { x: 416, y: 612, w: 20, h: 112, kind: 'wall', prop: 'sofa-arm-collider', jumpable: false, vaultHeight: 62 },
      { x: 764, y: 612, w: 20, h: 112, kind: 'wall', prop: 'sofa-arm-collider', jumpable: false, vaultHeight: 62 },
      { x: 416, y: 724, w: 368, h: 32, kind: 'wall', prop: 'sofa-back-collider', jumpable: false },
    ],
  },
  kitchen('small'),
  bathroom('small'),
  bedroom('small'),
  playground('small'),
  backyard('small'),
  snowBackyard('small'),
  waterpark('small'),
  treehouse('small'),
];

/** Evaluates a point along a quadratic-Bezier cat tunnel for t in [0..1]. */
export function evalTunnelPos(tunnel: CatTunnel, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: u * u * tunnel.a.x + 2 * u * t * tunnel.ctrl.x + t * t * tunnel.b.x,
    y: u * u * tunnel.a.y + 2 * u * t * tunnel.ctrl.y + t * t * tunnel.b.y,
  };
}

/** Evaluates the 3D floor-relative elevation along a cat tunnel for t in [0..1]. */
export function evalTunnelZ(tunnel: CatTunnel, t: number): number {
  const az = tunnel.aZ ?? 0;
  const bz = tunnel.bZ ?? 0;
  const cz = tunnel.ctrlZ ?? (az + bz) * 0.5;
  const u = 1 - t;
  return u * u * az + 2 * u * t * cz + t * t * bz;
}

const ELEVATION_FULL_BONUS_Z = 160;
const ELEVATION_RANGE_BONUS_MAX = 0.3;
const ELEVATION_DAMAGE_BONUS_MAX = 0.2;

/** 0 on the floor -> 1 at the treehouse canopy (z 160+). */
function elevationBonusFrac(z: number): number {
  return z <= 5 ? 0 : Math.min(1, z / ELEVATION_FULL_BONUS_Z);
}

/**
 * Universal high-ground physics bonus across ALL arenas: standing on higher furniture
 * extends Toy Spring / water / snowball / thrown-item range, capped at +30% so a perch is an
 * edge, not a map-wide sniper nest.
 *   Floor (z = 0)             : 1.00x (480px)
 *   Bed / Coffee Table (46)   : ~1.09x
 *   Dining Table (58)         : ~1.11x
 *   Cat Tree Mid / Loft (94)  : ~1.18x
 *   Cat Tree Top (140)        : ~1.26x
 *   Treehouse Canopy (160+)   :  1.30x (624px)
 */
export function getElevationRangeMult(z: number): number {
  return 1 + ELEVATION_RANGE_BONUS_MAX * elevationBonusFrac(z);
}

/** High-ground damage bonus for shots and throws released from a perch (same ramp, capped at +20%). */
export function getElevationDamageMult(z: number): number {
  return 1 + ELEVATION_DAMAGE_BONUS_MAX * elevationBonusFrac(z);
}

/** Evaluates the unit forward tangent (from mouth A toward mouth B) at t in [0..1]. */
export function evalTunnelTangent(tunnel: CatTunnel, t: number): Vec2 {
  const dx = 2 * (1 - t) * (tunnel.ctrl.x - tunnel.a.x) + 2 * t * (tunnel.b.x - tunnel.ctrl.x);
  const dy = 2 * (1 - t) * (tunnel.ctrl.y - tunnel.a.y) + 2 * t * (tunnel.b.y - tunnel.ctrl.y);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function playground(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, false);

  function addMirror(o: RectObstacle) {
    obstacles.push(o, { ...o, x: width - o.x - o.w });
  }

  // --- MULTI-TIER STEPPED CAT TREES (NW & NE corners: 0 -> 46 -> 94 -> 140!) ---
  addMirror({
    x: 40, y: 38, w: 106, h: 100,
    kind: 'pillar', prop: 'cat-tree-top', jumpable: true, surfaceHeight: 140,
  });
  addMirror({
    x: 146, y: 66, w: 96, h: 90,
    kind: 'crate', prop: 'cat-tree-mid', jumpable: true, surfaceHeight: 94,
  });
  addMirror({
    x: 48, y: 144, w: 88, h: 72,
    kind: 'crate', prop: 'cat-tree-step', jumpable: true, surfaceHeight: 46,
  });

  // --- TRAMPOLINE-ONLY ULTRA-HIGH SKY SNIPER TOWERS (h = 192, placed cleanly along the north wall so they occlude NOTHING behind them!) ---
  addMirror({
    x: medium ? 488 : 344, y: medium ? 62 : 56, w: 96, h: 86,
    kind: 'pillar', prop: 'sky-perch', jumpable: true, surfaceHeight: 192, trampolineOnly: true,
  });

  // --- CENTER STEPPED CARDBOARD CAT CASTLE (0 -> 46 -> 94, Cat Can #1 on top!) ---
  const castleW = medium ? 220 : 180;
  const castleH = medium ? 152 : 130;
  const castleY = medium ? height * 0.46 - castleH / 2 : 378;
  obstacles.push({
    x: cx - castleW / 2, y: castleY, w: castleW, h: castleH,
    kind: 'crate', prop: 'play-tower', jumpable: true, surfaceHeight: 94,
  });
  // Flanking step blocks on left & right of Center Castle so cats climb step-by-step (0 -> 46 -> 94)!
  addMirror({
    x: cx - castleW / 2 - 64, y: castleY + castleH * 0.5 - 38, w: 64, h: 76,
    kind: 'crate', prop: 'castle-step', jumpable: true, surfaceHeight: 46,
  });

  // --- ELEVATED 2ND-TIER TUNNEL LOFTS (Point-symmetric! Step 46 -> Loft 94, well clear of corner cat trees!) ---
  // East Upper Loft (docks North Rising Express Tunnel at z = 94!)
  const eastLoftX = medium ? width - 294 : 974;
  const eastLoftY = medium ? 378 : 318;
  obstacles.push(
    {
      x: eastLoftX, y: eastLoftY, w: 112, h: 88,
      kind: 'crate', prop: 'loft-deck', jumpable: true, surfaceHeight: 94,
    },
    {
      x: eastLoftX + 112, y: eastLoftY + 8, w: 66, h: 72,
      kind: 'crate', prop: 'loft-step', jumpable: true, surfaceHeight: 46,
    }
  );
  // West South Loft (docks South Rising Express Tunnel at z = 94!)
  const westLoftX = medium ? 182 : 116;
  const westLoftY = medium ? 1068 : 710;
  obstacles.push(
    {
      x: westLoftX, y: westLoftY, w: 112, h: 88,
      kind: 'crate', prop: 'loft-deck', jumpable: true, surfaceHeight: 94,
    },
    {
      x: westLoftX - 66, y: westLoftY + 8, w: 66, h: 72,
      kind: 'crate', prop: 'loft-step', jumpable: true, surfaceHeight: 46,
    }
  );

  // --- SOUTH PLUSH LOUNGE BED (centered, Tier 1 height 44, Cat Can #2 on Small!) ---
  const bedW = medium ? 256 : 204;
  const bedH = medium ? 114 : 96;
  const bedY = medium ? 956 : 622;
  obstacles.push({
    x: cx - bedW / 2, y: bedY, w: bedW, h: bedH,
    kind: 'crate', prop: 'plush-bed', jumpable: true, surfaceHeight: 44,
  });

  // Extra stepped cat-lofts for Medium (0 -> 46 -> 94)
  if (medium) {
    addMirror({
      x: 244, y: 556, w: 84, h: 84,
      shape: 'ellipse', kind: 'crate', prop: 'paw-cushion', jumpable: true, surfaceHeight: 44,
    });
    addMirror({
      x: 258, y: 794, w: 96, h: 78,
      kind: 'crate', prop: 'play-box', jumpable: true, surfaceHeight: 46,
    });
    addMirror({
      x: 354, y: 794, w: 92, h: 78,
      kind: 'crate', prop: 'cat-tree-mid', jumpable: true, surfaceHeight: 94,
    });
  }

  // --- SIGNATURE TERRAIN #1: 3D RISING CROSS-ARENA EXPRESS CAT TUNNELS (Ground z=0 <-> 2nd-Tier Loft z=94!) ---
  const tunnels: CatTunnel[] = medium
    ? [
        {
          id: 'tunnel-north',
          a: { x: 158, y: 416 },
          b: { x: eastLoftX + 24, y: eastLoftY + 44 },
          ctrl: { x: cx - 30, y: 318 },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 28,
          color: 0xf49a5d,
          accentColor: 0xfff3d6,
        },
        {
          id: 'tunnel-south',
          a: { x: width - 158, y: 1120 },
          b: { x: westLoftX + 88, y: westLoftY + 44 },
          ctrl: { x: cx + 30, y: 1208 },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 28,
          color: 0x67c2b4,
          accentColor: 0xfff3d6,
        },
      ]
    : [
        {
          id: 'tunnel-north',
          a: { x: 132, y: 342 },
          b: { x: eastLoftX + 24, y: eastLoftY + 44 },
          ctrl: { x: cx - 24, y: 276 },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 25,
          color: 0xf49a5d,
          accentColor: 0xfff3d6,
        },
        {
          id: 'tunnel-south',
          a: { x: width - 132, y: 762 },
          b: { x: westLoftX + 88, y: westLoftY + 44 },
          ctrl: { x: cx + 24, y: 842 },
          aZ: 0,
          bZ: 94,
          ctrlZ: 54,
          radius: 25,
          color: 0x67c2b4,
          accentColor: 0xfff3d6,
        },
      ];

  // --- SIGNATURE TERRAIN #2: BOUNCY CAT HAMMOCKS (Launch straight up onto h=192 Sky Sniper Towers!) ---
  const trampolines: CatTrampoline[] = medium
    ? [
        {
          id: 'hammock-nw',
          pos: { x: 504, y: 492 },
          radius: 50,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 420,
          color: 0xf27d65,
        },
        {
          id: 'hammock-ne',
          pos: { x: width - 504, y: 492 },
          radius: 50,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 420,
          color: 0x5ec5b4,
        },
        {
          id: 'hammock-sw',
          pos: { x: 560, y: 896 },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 780,
          launchSpeed: 390,
          color: 0xf6c34f,
        },
        {
          id: 'hammock-se',
          pos: { x: width - 560, y: 896 },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 780,
          launchSpeed: 390,
          color: 0xb188e8,
        },
      ]
    : [
        {
          id: 'hammock-west',
          pos: { x: 340, y: 444 },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 410,
          color: 0xf27d65,
        },
        {
          id: 'hammock-east',
          pos: { x: width - 340, y: 444 },
          radius: 48,
          surfaceHeight: 18,
          launchVz: 890,
          launchSpeed: 410,
          color: 0x5ec5b4,
        },
      ];

  const spawns = (medium
    ? [[118, 636], [286, 224], [620, 210], [640, 740], [340, 1020]]
    : [[112, 536], [250, 214], [500, 174], [430, 580], [340, 686]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);

  return {
    id: 'playground',
    name: 'Purr Playground',
    size,
    width,
    height,
    spawns,
    facing: spawns.map(p => (p.x < cx ? 0 : Math.PI)),
    feeder: { pos: { x: cx, y: 54 }, facingAngle: Math.PI / 2 },
    tunnels,
    trampolines,
    obstacles,
  };
}

function bathroom(size: ArenaMap['size']): ArenaMap {
  const s = size === 'small' ? 1 : Math.SQRT2;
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
  if (size === 'medium') {
    // Medium is a lot more floor: bigger benches, a central towel shelf to hide behind, bath
    // stools to hop on and potted plants to break up the long open lanes.
    const cx = width / 2;
    place('bench', 433 * s, 428 * s, 210, 112, 45);
    place('bench', width - 317, 800, 210, 112, 45);
    place('towel-shelf', cx, 560, 150, 56);
    place('stool', cx - 88, 330, 70, 70, 34);
    place('stool', cx + 88, 330, 70, 70, 34);
    place('stool', cx, 1010, 70, 70, 34);
    place('plant-pot', 180, 940, 64, 64);
    place('plant-pot', width - 180, 940, 64, 64);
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
  const matScale = s * (size === 'small' ? 0.9 : 0.98);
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
      sources: [
        { x: 266, y: 487 * s },
        { x: width - 283, y: 224 },
      ],
      dryers,
      shower,
    },
  };
}

function kitchen(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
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

  const lounge: RectObstacle = {
    x: 0, y: height * 0.57, w: width * 0.27, h: height * 0.43, kind: 'wall',
  };
  // Continue the penalty strip around both edges of the adjacent sitting area.
  obstacles.push({
    x: -RUNOFF, y: lounge.y + RUNOFF, w: lounge.w, h: lounge.h + RUNOFF, kind: 'wall',
  });
  place('pantry', 86, 82, 116, 108, 187);
  place('fridge', width - 86, 82, 116, 108, 183);
  // Keep the rear fixtures solid and leave a clear runway along both counter fronts.
  for (const [prop, x] of [['sink', (cx + 40) / 2], ['range', width - (cx + 40) / 2]] as const) {
    place(prop, x, 84, cx - 248, 112, 68);
    place('backsplash', x, 52, cx - 248, 48);
  }

  // Prep zone along the cabinet run, with a clear aisle to the feeder.
  place('island', medium ? 790 : 554, medium ? 408 : 310,
    medium ? 414 : 350, medium ? 158 : 144, 54);
  place('produce', medium ? 262 : 196, medium ? 350 : 296, 146, 72);
  place('baking', medium ? 1300 : 960, medium ? 404 : 308, 94, 136);

  // Dining zone offset into the wider leg of the L. Leave an 80-unit aisle
  // between each seat and the stone top so cats can both walk and leap across.
  const tableX = medium ? 1060 : 748;
  const tableY = medium ? 800 : 556;
  const tableWidth = medium ? 488 : 416;
  const tableDepth = medium ? 184 : 164;
  const stoolOffset = tableWidth / 2 + 80 + 36;
  place('dining-table', tableX, tableY, tableWidth, tableDepth, 58);
  place('bench', tableX, tableY + tableDepth / 2 + 80 + 38, 252, 76, 34);
  for (const side of [-1, 1]) {
    place('stool', tableX + side * stoolOffset, tableY, 72, 72, 36);
  }

  if (medium) {
    // Bar seats bridge the extra depth between the two zones.
    for (const x of [694, 886]) place('stool', x, 603, 72, 72, 36);
    place('baking', 298, 570, 94, 136);
    place('produce', 1460, 596, 146, 72);
    place('crate', 564, 904, 94, 84, 30);
    place('crate', 1458, 1070, 94, 84, 30);
  }

  // Mirrored team starts stay in the shared section of the floor plan.
  const spawns = (medium
    ? [[108, 524], [246, 210], [495, 358], [536, 636], [624, 1140]]
    : [[118, 421], [204, 196], [324, 296], [436, 428], [514, 680]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);
  return {
    id: 'kitchen', name: 'Sunny Kitchen', lounge, openSouth: true, wallFraction: KITCHEN_WALL_FRACTION,
    size, width, height, obstacles, spawns,
    facing: spawns.map(p => p.x < cx ? 0 : Math.PI),
    feeder: { pos: { x: cx, y: 54 }, facingAngle: Math.PI / 2 },
  };
}

function bedroom(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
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
    top: number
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
    });
  }

  // --- NORTH WALL HERO: KING-SIZE BED + MATCHING NIGHTSTANDS ---
  const bedW = medium ? 436 : 368;
  const bedH = medium ? 316 : 274;
  const headH = medium ? 46 : 42;
  const bedX = cx - bedW / 2;
  const bedY = WALL_THICKNESS + headH;
  placeRect('bed-headboard', bedX, WALL_THICKNESS, bedW, headH, 'wall');
  placeRect('bed-main', bedX, bedY, bedW, bedH, 'crate', 46);
  const nsW = medium ? 88 : 80;
  const nsH = medium ? 84 : 78;
  placeRect('nightstand-left', bedX - nsW, WALL_THICKNESS, nsW, nsH, 'pillar');
  placeRect('nightstand-right', bedX + bedW, WALL_THICKNESS, nsW, nsH, 'pillar');

  // --- NORTH CORNERS: TALL WARDROBE (NW) & VANITY DESK + STOOL (NE) ---
  const wardrobeW = medium ? 184 : 156;
  const wardrobeH = medium ? 104 : 92;
  placeRect('wardrobe', 32, WALL_THICKNESS, wardrobeW, wardrobeH, 'wall');

  const vanityW = medium ? 216 : 188;
  const vanityH = medium ? 96 : 86;
  const vanityX = width - 32 - vanityW;
  placeRect('vanity', vanityX, WALL_THICKNESS, vanityW, vanityH, 'wall');
  placeEllipse('vanity-stool', vanityX + vanityW / 2, WALL_THICKNESS + vanityH + 96, 72, 72, 34);

  // --- UPPER SIDE WALLS: LOW DRESSER (W) & FIDDLE-LEAF PLANT STAND (E) ---
  const dresserH = medium ? 220 : 184;
  const dresserY = medium ? 268 : 224;
  placeRect('dresser', WALL_THICKNESS, dresserY, 82, dresserH, 'crate', 54);
  placeRect(
    'bedroom-plant',
    width - WALL_THICKNESS - 76,
    medium ? 372 : 318,
    74,
    74,
    'pillar'
  );

  // --- MIDFIELD HARD COVER: TWIN RATTAN PRIVACY SCREENS ---
  const screenW = 44;
  const screenH = medium ? 140 : 120;
  const screenOffset = medium ? 448 : 334;
  const screenY = medium ? 370 : 300;
  placeRect('privacy-screen', cx - screenOffset - screenW / 2, screenY, screenW, screenH, 'wall');
  placeRect('privacy-screen', cx + screenOffset - screenW / 2, screenY, screenW, screenH, 'wall');

  // --- CENTER-SOUTH: BED-END BENCH & BLANKET TRUNK ---
  const benchW = medium ? 316 : 256;
  const benchY = bedY + bedH + (medium ? 94 : 88);
  placeRect('bed-bench', cx - benchW / 2, benchY, benchW, 72, 'crate', 36);

  const trunkW = medium ? 264 : 216;
  const trunkY = medium ? 944 : 660;
  placeRect('blanket-trunk', cx - trunkW / 2, trunkY, trunkW, 76, 'crate', 40);

  // --- LOWER FLANK COZY JUMPABLE SEATS: CAT LOUNGER (W) & QUILTED OTTOMAN (E) ---
  const seatOffset = medium ? 488 : 354;
  const seatY = medium ? 780 : 594;
  placeEllipse('cat-lounger', cx - seatOffset, seatY, medium ? 128 : 112, medium ? 128 : 112, 30);
  placeEllipse('ottoman', cx + seatOffset, seatY, medium ? 128 : 112, medium ? 128 : 112, 30);

  if (medium) {
    // Rich multi-zone bedroom layout tuned for 4-8 player brawls:
    // 1) Central sitting nook on the rug (oval tea table + flanking quilted floor cushions)
    placeEllipse('bedroom-coffee-table', cx, 748, 224, 132, 40);
    placeRect('floor-cushion', cx - 266 - 54, 692, 108, 112, 'crate', 32);
    placeRect('floor-cushion', cx + 266 - 54, 692, 108, 112, 'crate', 32);

    // 2) Lower-half hard cover for spring ricochets, flanking & safe treat/heal spots
    placeRect('bedroom-cat-tower', 428, 928, 78, 78, 'pillar');
    placeRect('bedroom-cat-tower', width - 428 - 78, 928, 78, 78, 'pillar');
    placeRect('bedroom-bookcase', 344, 1104, 152, 46, 'wall');
    placeRect('bedroom-bookcase', width - 344 - 152, 1104, 152, 46, 'wall');

    // 3) Upper-wing window seats, stepping-stone poufs & lower side benches
    placeRect('window-seat', 330, WALL_THICKNESS + 4, 174, 72, 'crate', 42);
    placeRect('window-seat', width - 330 - 174, WALL_THICKNESS + 4, 174, 72, 'crate', 42);
    placeEllipse('pouf-stool', 388, 228, 76, 76, 30);
    placeEllipse('pouf-stool', width - 388, 228, 76, 76, 30);
    placeEllipse('pouf-stool', 210, 1020, 86, 86, 30);
    placeEllipse('pouf-stool', width - 210, 1020, 86, 86, 30);
    placeRect('bed-side-bench', 120, 624, 74, 168, 'crate', 36);
    placeRect('bed-side-bench', width - 120 - 74, 624, 74, 168, 'crate', 36);
  }

  // Mirrored team starts for 1v1 up to 5v5, all well clear of furniture, feeder & dashed lines.
  const spawns = (medium
    ? [[214, 530], [524, 244], [526, 594], [240, 886], [612, 1112]]
    : [[154, 500], [362, 232], [372, 474], [150, 738], [384, 756]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);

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
    // Nestled cleanly along the North wall between the Wardrobe and left Nightstand
    feeder: { pos: { x: medium ? 264 : 262, y: 56 }, facingAngle: Math.PI / 2 },
  };
}

function backyard(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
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
    top: number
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
    });
  }

  // --- NORTH WOODEN DECK (DRY SANCTUARY + BBQ GRILL) ---
  const treeSize = medium ? 114 : 96;
  placeRect('yard-tree', 34, 32, treeSize, treeSize, 'pillar');
  const cabW = medium ? 136 : 112;
  const cabH = medium ? 96 : 86;
  placeRect('garden-cabinet', width - 34 - cabW, 32, cabW, cabH, 'wall');

  // Compact timber benches on the left & right wings of the deck (outside sprinkler zone)
  const deckBenchW = medium ? 168 : 136;
  const deckBenchH = medium ? 64 : 58;
  const deckBenchX = medium ? 250 : 204;
  placeRect('deck-bench', deckBenchX, 40, deckBenchW, deckBenchH, 'crate', 34);
  placeRect('deck-bench', width - deckBenchX - deckBenchW, 40, deckBenchW, deckBenchH, 'crate', 34);

  if (!medium) {
    // --- SMALL BACKYARD (1 CENTRAL LAWN SPRINKLER + SCARCE CONTESTED HIGH GROUND) ---
    // Slim tall cedar garden trellises inside spray range -> unmistakable vertical hard cover (dry shadows & ricochets)
    placeRect('garden-hedge', 362, 344, 92, 28, 'wall');
    placeRect('garden-hedge', width - 362 - 92, 344, 92, 28, 'wall');

    // Compact tall terracotta topiary urns at lower flanks inside spray rim
    placeRect('shrub-pillar', 296, 608, 60, 60, 'pillar');
    placeRect('shrub-pillar', width - 296 - 60, 608, 60, 60, 'pillar');

    // Scarce contested high ground inside sprinkler zone: 1 compact picnic table + 2 single-cat stumps
    placeRect('picnic-table', cx - 108, 646, 216, 108, 'crate', 42);
    placeEllipse('tree-stump', 326, 514, 84, 84, 32);
    placeEllipse('tree-stump', width - 326, 514, 84, 84, 32);

    // Flank raised garden beds just outside central spray rim
    placeRect('garden-bed', 84, 396, 78, 146, 'crate', 36);
    placeRect('garden-bed', width - 84 - 78, 396, 78, 146, 'crate', 36);
  } else {
    // --- MEDIUM BACKYARD (2 STAGGERED LAWN SPRINKLERS + CENTER BIRDBATH SHADOW PILLAR) ---
    // Upper slim tall garden trellises blocking sprinklers' north arcs
    placeRect('garden-hedge', cx - 450, 328, 112, 30, 'wall');
    placeRect('garden-hedge', cx + 450 - 112, 328, 112, 30, 'wall');

    // Central stone birdbath pillar between the two sprinklers -> blocks both inner beams!
    placeRect('birdbath-pillar', cx - 34, 564, 68, 68, 'pillar');

    // Lower slim trellises & compact tall topiary urns for ricochets & dry shadows
    placeRect('garden-hedge', 258, 836, 104, 30, 'wall');
    placeRect('garden-hedge', width - 258 - 104, 836, 104, 30, 'wall');
    placeRect('shrub-pillar', 356, 1050, 62, 62, 'pillar');
    placeRect('shrub-pillar', width - 356 - 62, 1050, 62, 62, 'pillar');

    // Contested high ground: 1 central picnic table + 4 tight tree stumps + 2 flank raised garden beds
    placeRect('picnic-table', cx - 132, 856, 264, 116, 'crate', 42);
    placeEllipse('tree-stump', cx - 486, 488, 86, 86, 32);
    placeEllipse('tree-stump', cx + 486, 488, 86, 86, 32);
    placeEllipse('tree-stump', cx - 314, 932, 86, 86, 32);
    placeEllipse('tree-stump', cx + 314, 932, 86, 86, 32);

    placeRect('garden-bed', 92, 566, 84, 176, 'crate', 36);
    placeRect('garden-bed', width - 92 - 84, 566, 84, 176, 'crate', 36);
  }

  const spawns = (medium
    ? [[210, 480], [270, 224], [610, 430], [218, 990], [640, 1084]]
    : [[168, 616], [238, 256], [442, 516], [184, 764], [412, 720]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);

  const deckDepth = medium ? 236 : 196;
  const feederPos = { x: cx, y: medium ? 78 : 74 };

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
      sprinklers: medium
        ? [
            { pos: { x: cx - 324, y: 656 }, range: 365, phaseOffset: 0 },
            { pos: { x: cx + 324, y: 656 }, range: 365, phaseOffset: 0.48 },
          ]
        : [{ pos: { x: cx, y: 526 }, range: 310, phaseOffset: 0 }],
    },
  };
}

function snowBackyard(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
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
    top: number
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
    });
  }

  // --- NORTH COVERED CEDAR PORCH (DRY SAFE ZONE) ---
  // NW snow-dusted blue spruce pine & NE timber garden potting shed
  const pineW = medium ? 112 : 92;
  const pineH = medium ? 108 : 90;
  placeRect('snow-pine', 34, 32, pineW, pineH, 'pillar');
  const shedW = medium ? 132 : 104;
  const shedH = medium ? 98 : 84;
  placeRect('winter-shed', width - 34 - shedW, 32, shedW, shedH, 'wall');

  // Symmetrical dry cedar porch benches flanking the glowing French patio doors
  const benchW = medium ? 168 : 132;
  const benchH = medium ? 62 : 52;
  const benchX = medium ? 266 : 224;
  placeRect('porch-bench', benchX, 38, benchW, benchH, 'crate', 34);
  placeRect('porch-bench', width - benchX - benchW, 38, benchW, benchH, 'crate', 34);

  if (!medium) {
    // --- SMALL SNOWY BACKYARD (1200 x 900) ---
    // Mid-north frosted cedar privacy screens creating tactical lanes to the central BBQ hearth
    placeRect('snow-trellis', 318, 274, 98, 28, 'wall');
    placeRect('snow-trellis', width - 318 - 98, 274, 98, 28, 'wall');

    // Lower-flank snow-capped stone garden lantern pillars (hard cover & warm accents)
    placeRect('frost-pillar', 266, 626, 58, 58, 'pillar');
    placeRect('frost-pillar', width - 266 - 58, 626, 58, 58, 'pillar');

    // Compact swept dry wooden perches in the snowfield (paws off snow = safe, no snowball packing!)
    placeEllipse('snow-stump', 292, 502, 84, 84, 32);
    placeEllipse('snow-stump', width - 292, 502, 84, 84, 32);
    placeRect('snow-picnic-table', cx - 108, 718, 216, 102, 'crate', 42);
  } else {
    // --- MEDIUM SNOWY BACKYARD (~1697 x 1273) ---
    // Mid-north frosted cedar screens
    placeRect('snow-trellis', 422, 356, 116, 30, 'wall');
    placeRect('snow-trellis', width - 422 - 116, 356, 116, 30, 'wall');

    // Lower snowfield hard cover: warm-lantern stone pillars & lower timber screens
    placeRect('frost-pillar', 334, 868, 64, 64, 'pillar');
    placeRect('frost-pillar', width - 334 - 64, 868, 64, 64, 'pillar');
    placeRect('snow-trellis', 248, 1066, 108, 30, 'wall');
    placeRect('snow-trellis', width - 248 - 108, 1066, 108, 30, 'wall');

    // Compact swept dry wooden perches & south picnic table
    placeEllipse('snow-stump', 404, 574, 88, 88, 32);
    placeEllipse('snow-stump', width - 404, 574, 88, 88, 32);
    placeEllipse('snow-stump', 494, 962, 88, 88, 32);
    placeEllipse('snow-stump', width - 494, 962, 88, 88, 32);
    placeRect('snow-picnic-table', cx - 134, 974, 268, 114, 'crate', 42);
    placeRect('snow-log-bench', 102, 760, 76, 160, 'crate', 34);
    placeRect('snow-log-bench', width - 102 - 76, 760, 76, 160, 'crate', 34);
  }

  const deckDepth = medium ? 224 : 182;
  const sideDeckWidth = medium ? 208 : 158;
  const sideDeckBottom = height * SNOW_BACKYARD_WALL_FRACTION;
  const feederPos = { x: cx, y: medium ? 656 : 472 };
  const grillHeatPos = { x: cx, y: feederPos.y + 18 };
  const heatRadius = medium ? 210 : 165;

  // All 10 symmetrical spawns sit cleanly on the dry West/East side terraces & North porch.
  // Sorted outermost-first so 1v1 duels face directly across the snowfield & central BBQ!
  const spawns = (medium
    ? [[124, 548], [132, 390], [140, 250], [330, 168], [568, 168]]
    : [[108, 396], [116, 232], [214, 136], [354, 138], [484, 138]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);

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

function waterpark(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  // Water Park uses expanded open-sea dimensions for sleek tandem kayaks:
  // - Small area == other arenas' Medium area (2x base -> linear scale sqrt(2))
  // - Medium area == 1.5x other arenas' Medium area (3x base -> linear scale sqrt(3))
  const scale = medium ? Math.sqrt(3) : Math.SQRT2;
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

  // Long coastal stone breakwater walls + channel buoys (NO landable islands; every lane >= 200px!):
  // - Small: Central vertical breakwater spine (62x280) + 4 long horizontal wing breakwaters (240x56) + 2 approach buoys
  // - Medium: 3-tier harbor depth — central spine (64x340) + 2 mid-wing baffles (58x210) + 4 long horizontal walls (300x60) + 2 strait buoys
  if (!medium) {
    // Centerpiece vertical reef breakwater wall (splits mid-lane for peek/kite depth!)
    placeWall(cx - 31, cy - 140, 62, 280);
    // Four long horizontal wing breakwaters (create north/south outer flank trenches & sheltered firing corridors!)
    placeWall(430, 255, 240, 56);
    placeWall(width - 670, 255, 240, 56);
    placeWall(430, height - 311, 240, 56);
    placeWall(width - 670, height - 311, 240, 56);
    // Two maritime channel buoys framing dock approaches
    placeRound('sea-buoy', 485, cy, 32);
    placeRound('sea-buoy', width - 485, cy, 32);
  } else {
    // Centerpiece long vertical reef breakwater wall
    placeWall(cx - 32, cy - 170, 64, 340);
    // Mid-wing vertical baffle walls (true multi-layer left-to-right naval depth!)
    placeWall(531, cy - 105, 58, 210);
    placeWall(width - 589, cy - 105, 58, 210);
    // Four long horizontal wing breakwaters (300px long!)
    placeWall(475, 280, 300, 60);
    placeWall(width - 775, 280, 300, 60);
    placeWall(475, height - 340, 300, 60);
    placeWall(width - 775, height - 340, 300, 60);
    // Two central strait bell buoys
    placeRound('sea-buoy', cx, 310, 34);
    placeRound('sea-buoy', cx, height - 310, 34);
  }

  // Left & Right disconnected starting wooden docks (the ONLY walkable land on the map!)
  const dockW = medium ? 160 : 148;
  const dockH = medium ? 660 : 560;
  const dockY = cy - dockH * 0.5;
  const leftDockX = inset + 6;
  const rightDockX = width - inset - 6 - dockW;

  const docks: [
    import('./waterpark').DockZone,
    import('./waterpark').DockZone,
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
  const leftSlots: [number, number][] = medium
    ? [
        [leftDockX + 74, cy],
        [leftDockX + 76, cy - 122],
        [leftDockX + 78, cy + 122],
        [leftDockX + 80, cy - 244],
        [leftDockX + 82, cy + 244],
      ]
    : [
        [leftDockX + 68, cy],
        [leftDockX + 70, cy - 104],
        [leftDockX + 72, cy + 104],
        [leftDockX + 74, cy - 208],
        [leftDockX + 76, cy + 208],
      ];

  const spawns = leftSlots.flatMap(([x, y]) => [
    { x, y },
    { x: width - x, y },
  ]);

  // Contested open-water pockets framed by the breakwater walls (clear of every wall!)
  const schoolSpots: Vec2[] = medium
    ? [
        { x: cx, y: 455 },
        { x: cx, y: height - 455 },
        { x: cx - 235, y: cy },
        { x: cx + 235, y: cy },
        { x: cx, y: 155 },
        { x: cx, y: height - 155 },
      ]
    : [
        { x: cx, y: 315 },
        { x: cx, y: height - 315 },
        { x: cx - 180, y: cy },
        { x: cx + 180, y: cy },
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
      schoolSpots,
      buoyInset: inset,
    },
  };
}

function treehouse(size: ArenaMap['size']): ArenaMap {
  const medium = size === 'medium';
  const scale = medium ? Math.SQRT2 : 1;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const cx = width / 2;
  const obstacles = outerWalls(width, height, true, TREEHOUSE_WALL_FRACTION);
  const canopyZ = medium ? 166 : 162;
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
    top: number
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
    placeRect('rope-bridge', midX - length * 0.5, midY - bridgeWidth * 0.5, length, bridgeWidth, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
      angle,
    });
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

  if (!medium) {
    // --- SMALL TREEHOUSE PARK (1200 x 900) — Perimeter Treetop Canopy Ring (100% Open Central Meadow!) ---
    // 1. North Grand Treehouse (storybook cabin backdrop + spacious sunlit deck)
    placeRect('treehouse-cabin-north', 472, WALL_THICKNESS, 256, 52, 'wall');
    placeRect('treehouse-north', 472, 76, 256, 108, 'crate', canopyZ, { trampolineOnly: true });

    // 2. Twin West & East Canopy Lookouts (seesaw landing platforms hugging outer flanks)
    placeRect('treehouse-west', 34, 374, 130, 152, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-east', width - 34 - 130, 374, 130, 152, 'crate', canopyZ, { trampolineOnly: true });

    // 3. South Sunlit Canopy Terrace (open-air cantilevered terrace hugging the south edge, pass-under!)
    placeRect('treehouse-south', 486, 774, 228, 94, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 4. Four Outer Corner Canopy Perches (clean orthogonal tree-to-tree bridge anchors!)
    placeRect('treehouse-corner-nw', 34, 76, 94, 94, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-corner-ne', width - 34 - 94, 76, 94, 94, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-corner-sw', 34, 778, 92, 90, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeRect('treehouse-corner-se', width - 34 - 92, 778, 92, 90, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 5. Eight Perimeter Edge Sky Bridges hugging the outer border (zero obstruction over central meadow!)
    placeBridge('bridge-n-west', { x: 120, y: 122 }, { x: 480, y: 122 }, 80, 'rope');
    placeBridge('bridge-n-east', { x: width - 480, y: 122 }, { x: width - 120, y: 122 }, 80, 'rope');
    placeBridge('bridge-w-north', { x: 80, y: 162 }, { x: 80, y: 382 }, 80, 'rope');
    placeBridge('bridge-e-north', { x: width - 80, y: 162 }, { x: width - 80, y: 382 }, 80, 'rope');
    placeBridge('bridge-w-south', { x: 80, y: 518 }, { x: 80, y: 786 }, 80, 'vine');
    placeBridge('bridge-e-south', { x: width - 80, y: 518 }, { x: width - 80, y: 786 }, 80, 'vine');
    placeBridge('bridge-s-west', { x: 118, y: 824 }, { x: 494, y: 824 }, 78, 'vine');
    placeBridge('bridge-s-east', { x: width - 494, y: 824 }, { x: width - 118, y: 824 }, 78, 'vine');

    // 6. Tier-2 Seesaw Slam Stumps + Tier-1 Stepping Stumps in the wide-open central meadow
    placeRect('stump-tier2', 444, 404, 86, 92, 'crate', 84);
    placeEllipse('stump-tier1', 487, 550, 78, 78, 42);
    placeRect('stump-tier2', width - 444 - 86, 404, 86, 92, 'crate', 84);
    placeEllipse('stump-tier1', width - 487, 550, 78, 78, 42);

    // 7. Sunlit Open-Meadow Landmarks (low cover & trail lanterns)
    placeRect('fallen-log', cx - 80, 632, 160, 58, 'crate', 36);
    placeEllipse('moss-stump', 318, 276, 74, 74, 36);
    placeEllipse('moss-stump', width - 318, 276, 74, 74, 36);
    placeRect('park-boulder', cx - 31, 266, 62, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', 254, 622, 60, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', width - 254 - 60, 622, 60, 56, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
  } else {
    // --- MEDIUM TREEHOUSE PARK (~1697 x 1273) — Grand Perimeter Treetop Canopy Ring! ---
    // 1. North Grand Treehouse
    placeRect('treehouse-cabin-north', cx - 178, WALL_THICKNESS, 356, 68, 'wall');
    placeRect('treehouse-north', cx - 178, 92, 356, 140, 'crate', canopyZ, { trampolineOnly: true });

    // 2. Twin West & East Canopy Lookouts
    placeRect('treehouse-west', 38, 526, 166, 212, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-east', width - 38 - 166, 526, 166, 212, 'crate', canopyZ, { trampolineOnly: true });

    // 3. South Sunlit Canopy Terrace (cantilevered pass-under hugging the south edge!)
    placeRect('treehouse-south', cx - 160, height - 146, 320, 112, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 4. Four Outer Corner Canopy Perches
    placeRect('treehouse-corner-nw', 38, 92, 112, 112, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-corner-ne', width - 38 - 112, 92, 112, 112, 'crate', canopyZ, { trampolineOnly: true });
    placeRect('treehouse-corner-sw', 38, height - 142, 110, 108, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });
    placeRect('treehouse-corner-se', width - 38 - 110, height - 142, 110, 108, 'crate', canopyZ, {
      trampolineOnly: true,
      passUnder: true,
    });

    // 5. Eight Perimeter Edge Sky Bridges
    placeBridge('bridge-n-west', { x: 142, y: 150 }, { x: cx - 170, y: 150 }, 88, 'rope');
    placeBridge('bridge-n-east', { x: cx + 170, y: 150 }, { x: width - 142, y: 150 }, 88, 'rope');
    placeBridge('bridge-w-north', { x: 94, y: 196 }, { x: 94, y: 534 }, 88, 'rope');
    placeBridge('bridge-e-north', { x: width - 94, y: 196 }, { x: width - 94, y: 534 }, 88, 'rope');
    placeBridge('bridge-w-south', { x: 94, y: 730 }, { x: 94, y: height - 134 }, 88, 'vine');
    placeBridge('bridge-e-south', { x: width - 94, y: 730 }, { x: width - 94, y: height - 134 }, 88, 'vine');
    placeBridge('bridge-s-west', { x: 140, y: height - 88 }, { x: cx - 152, y: height - 88 }, 84, 'vine');
    placeBridge('bridge-s-east', { x: cx + 152, y: height - 88 }, { x: width - 140, y: height - 88 }, 84, 'vine');

    // 6. Tier-2 Seesaw Slam Stumps + Tier-1 Stepping Stumps
    placeRect('stump-tier2', 562, 580, 98, 104, 'crate', 86);
    placeEllipse('stump-tier1', 611, 750, 90, 90, 44);
    placeRect('stump-tier2', width - 562 - 98, 580, 98, 104, 'crate', 86);
    placeEllipse('stump-tier1', width - 611, 750, 90, 90, 44);

    // 7. Sunlit Open-Meadow Landmarks
    placeRect('fallen-log', cx - 112, 882, 224, 68, 'crate', 40);
    placeEllipse('moss-stump', 422, 396, 84, 84, 38);
    placeEllipse('moss-stump', width - 422, 396, 84, 84, 38);
    placeEllipse('moss-stump', 316, 912, 84, 84, 38);
    placeEllipse('moss-stump', width - 316, 912, 84, 84, 38);
    placeRect('park-boulder', cx - 229, 360, 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', cx + 163, 360, 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', 476, 956, 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
    placeRect('park-boulder', width - 476 - 66, 956, 66, 62, 'pillar', undefined, { solidHeight: BOULDER_LANTERN_TOP });
  }

  const seesaws: NonNullable<ArenaMap['treehouse']>['seesaws'] = !medium
    ? [
        {
          id: 'seesaw-west',
          pivot: { x: 318, y: 450 },
          angle: Math.PI,
          armLength: 82,
          plankHalfWidth: 25,
          padRadius: 42,
          launchTarget: { x: 99, y: 450 },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: 487, y: 450 },
          slamPlatformZ: 84,
          stepStumpPos: { x: 487, y: 550 },
        },
        {
          id: 'seesaw-east',
          pivot: { x: width - 318, y: 450 },
          angle: 0,
          armLength: 82,
          plankHalfWidth: 25,
          padRadius: 42,
          launchTarget: { x: width - 99, y: 450 },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: width - 487, y: 450 },
          slamPlatformZ: 84,
          stepStumpPos: { x: width - 487, y: 550 },
        },
      ]
    : [
        {
          id: 'seesaw-west',
          pivot: { x: 422, y: 632 },
          angle: Math.PI,
          armLength: 92,
          plankHalfWidth: 28,
          padRadius: 46,
          launchTarget: { x: 121, y: 632 },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: 611, y: 632 },
          slamPlatformZ: 86,
          stepStumpPos: { x: 611, y: 750 },
        },
        {
          id: 'seesaw-east',
          pivot: { x: width - 422, y: 632 },
          angle: 0,
          armLength: 92,
          plankHalfWidth: 28,
          padRadius: 46,
          launchTarget: { x: width - 121, y: 632 },
          launchTargetZ: canopyZ,
          slamPlatformPos: { x: width - 611, y: 632 },
          slamPlatformZ: 86,
          stepStumpPos: { x: width - 611, y: 750 },
        },
      ];

  // Slow solo route to the canopy: one centered vine ladder on the North Grand Treehouse's front lip.
  const northDeck = obstacles.find((o) => o.prop === 'treehouse-north')!;
  const deckFront = northDeck.y + northDeck.h;
  const ladders: NonNullable<ArenaMap['treehouse']>['ladders'] = [
    {
      id: 'vine-ladder-north',
      base: { x: cx, y: deckFront + 34 },
      hang: { x: cx, y: deckFront + 12 },
      top: { x: cx, y: deckFront - 36 },
      topZ: canopyZ,
      faceAngle: -Math.PI / 2,
    },
  ];

  const spawns = (medium
    ? [[296, 780], [486, 774], [292, 474], [558, 412], [628, 998]]
    : [[220, 560], [378, 566], [216, 336], [452, 278], [418, 704]]
  ).flatMap(([x, y]) => [{ x, y }, { x: width - x, y }]);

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

// Offset each furniture group as a unit. Seats, backs and arms must stay
// aligned with the fixed-size 3D models and keep their original jump heights.
function mediumLivingRoom(base: ArenaMap): ArenaMap {
  const width = base.width * Math.SQRT2;
  const height = base.height * Math.SQRT2;
  const dx = width - base.width;
  const dy = height - base.height;
  const furniture = base.obstacles.filter(o => o.prop).map(o => {
    const move = (fx: number, fy: number) => ({ ...o, x: o.x + dx * fx, y: o.y + dy * fy });
    const left = o.x < base.width / 2;
    switch (o.prop) {
      case 'cat-tree': return move(0, 0);
      case 'bookcase-cabinet': return move(1, 0);
      case 'media-cabinet': return move(0.5, 0);
      case 'sideboard-left': return move(0, 0);
      case 'cardboard-box': return move(0, 1);
      case 'pouf-basket': return move(1, 1);
      case 'room-divider': return move(left ? 0.25 : 0.75, 0.25);
      case 'mid-pillar': return move(0.5, 0.25);
      case 'armchair-left':
      case 'armchair-right':
      case 'armchair-back-collider':
      case 'armchair-arm-collider':
        return move(left ? 0.25 : 0.75, 0.5);
      case 'sofa-main':
      case 'sofa-arm-collider':
      case 'sofa-back-collider':
      case 'side-table-left':
      case 'side-table-right':
        // Keep the sofa within one leap of the coffee table.
        return move(0.5, 0.52);
      default: return move(0.5, 0.5);
    }
  });
  // Furnish the new side lanes in pairs, with open routes around the solid pieces.
  const additions: RectObstacle[] = [
    { x: 294, y: 44, w: 182, h: 72, kind: 'crate', prop: 'window-seat', jumpable: true, surfaceHeight: 42 },
    { x: 148, y: 500, w: 80, h: 180, kind: 'wall', prop: 'low-bookshelf' },
    // A stepping stone between the armchair and table, with a walking lane either side.
    { x: 560, y: 590, w: 72, h: 84, kind: 'crate', prop: 'footstool', jumpable: true, surfaceHeight: 32 },
    { x: 140, y: 928, w: 76, h: 76, kind: 'pillar', prop: 'floor-plant' },
    { x: 324, y: 906, w: 156, h: 96, kind: 'crate', prop: 'cat-bed', jumpable: true, surfaceHeight: 24 },
    { x: 502, y: 1108, w: 158, h: 42, kind: 'wall', prop: 'room-divider' },
  ];
  for (const item of additions) {
    furniture.push(item, { ...item, x: width - item.x - item.w });
  }

  // Mirrored pairs keep both teams in their own lanes, even in 5v5.
  // The original duel pair remains the outermost pair for team selection.
  const spawns = [
    base.spawns[0],
    { x: 175, y: 150 },
    { x: 218, y: 760 },
    { x: 394, y: 306 },
    { x: 382, y: 580 },
  ].flatMap(({ x, y }) => [
    { x: x * Math.SQRT2, y: y * Math.SQRT2 },
    { x: width - x * Math.SQRT2, y: y * Math.SQRT2 },
  ]);

  return {
    ...base,
    size: 'medium',
    width,
    height,
    spawns,
    facing: spawns.map(p => p.x < width / 2 ? 0 : Math.PI),
    // Keep the dispenser in the gap between the cat tower and the new window seat.
    feeder: base.feeder ? { ...base.feeder, pos: { x: 223, y: base.feeder.pos.y } } : undefined,
    obstacles: [...outerWalls(width, height), ...furniture],
  };
}

const [
  livingRoom,
  smallKitchen,
  smallBath,
  smallBedroom,
  smallPlayground,
  smallBackyard,
  smallSnowBackyard,
  smallWaterpark,
  smallTreehouse,
] = ARENA_MAPS;
const variants = new Map<string, ArenaMap[]>([
  [smallBath.id, [smallBath, bathroom('medium')]],
  [smallKitchen.id, [smallKitchen, kitchen('medium')]],
  [livingRoom.id, [livingRoom, mediumLivingRoom(livingRoom)]],
  [smallBedroom.id, [smallBedroom, bedroom('medium')]],
  [smallPlayground.id, [smallPlayground, playground('medium')]],
  [smallBackyard.id, [smallBackyard, backyard('medium')]],
  [smallSnowBackyard.id, [smallSnowBackyard, snowBackyard('medium')]],
  [smallWaterpark.id, [smallWaterpark, waterpark('medium')]],
  [smallTreehouse.id, [smallTreehouse, treehouse('medium')]],
]);

export function getArenaVariants(base: ArenaMap): readonly ArenaMap[] {
  return variants.get(base.id) ?? [base];
}

// The same padded footprint is used for landing, support and walking around the rim.
function ellipseDistanceSq(p: Vec2, o: RectObstacle, pad: number) {
  const dx = (p.x - o.x - o.w / 2) / (o.w / 2 + pad);
  const dy = (p.y - o.y - o.h / 2) / (o.h / 2 + pad);
  return dx * dx + dy * dy;
}

export function onFootprint(p: Vec2, o: RectObstacle, pad = 0): boolean {
  if (o.shape === 'ellipse') return ellipseDistanceSq(p, o, pad) <= 1;
  if (o.angle) {
    const cx = o.x + o.w * 0.5;
    const cy = o.y + o.h * 0.5;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const ca = Math.cos(o.angle);
    const sa = Math.sin(o.angle);
    const lx = dx * ca + dy * sa;
    const ly = -dx * sa + dy * ca;
    return Math.abs(lx) <= o.w * 0.5 + pad && Math.abs(ly) <= o.h * 0.5 + pad;
  }
  return p.x >= o.x - pad && p.x <= o.x + o.w + pad &&
    p.y >= o.y - pad && p.y <= o.y + o.h + pad;
}

export function clampToFootprint(p: Vec2, o: RectObstacle, inset: number): Vec2 {
  if (o.shape === 'ellipse') {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const scale = Math.max(1, Math.sqrt(ellipseDistanceSq(p, o, -inset)));
    return { x: cx + (p.x - cx) / scale, y: cy + (p.y - cy) / scale };
  }
  if (o.angle) {
    const cx = o.x + o.w * 0.5;
    const cy = o.y + o.h * 0.5;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const ca = Math.cos(o.angle);
    const sa = Math.sin(o.angle);
    const hw = Math.max(0, o.w * 0.5 - inset);
    const hh = Math.max(0, o.h * 0.5 - inset);
    const lx = Math.max(-hw, Math.min(hw, dx * ca + dy * sa));
    const ly = Math.max(-hh, Math.min(hh, -dx * sa + dy * ca));
    return {
      x: cx + lx * ca - ly * sa,
      y: cy + lx * sa + ly * ca,
    };
  }
  return {
    x: Math.max(o.x + inset, Math.min(o.x + o.w - inset, p.x)),
    y: Math.max(o.y + inset, Math.min(o.y + o.h - inset, p.y)),
  };
}

function ellipseNormal(p: Vec2, o: RectObstacle, pad: number): Vec2 {
  const x = (p.x - o.x - o.w / 2) / (o.w / 2 + pad) ** 2;
  const y = (p.y - o.y - o.h / 2) / (o.h / 2 + pad) ** 2;
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: -1 };
}

export function circleIntersectsRect(
  pos: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  if (rect.shape === 'ellipse') return ellipseDistanceSq(pos, rect, radius) < 1;
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Returns the highest jumpable furniture surface height at world floor coordinates `pos`
 * (using an optional edge pad so cats standing near a furniture rim stay supported).
 * When `maxZ` is provided, pass-under elevated bridges above `maxZ + 12` are ignored so
 * cats, projectiles, and items beneath a sky bridge stay grounded on the floor below.
 * Returns 0 when over open floor.
 */
export function getJumpableSurfaceAt(
  arena: ArenaMap,
  pos: Vec2,
  edgePad = 6,
  maxZ?: number
): number {
  let maxH = 0;
  for (const obs of arena.obstacles) {
    if (!obs.jumpable || !obs.surfaceHeight) continue;
    if (obs.passUnder && maxZ !== undefined && obs.surfaceHeight > maxZ + 12) continue;
    if (onFootprint(pos, obs, edgePad)) {
      if (obs.surfaceHeight > maxH) maxH = obs.surfaceHeight;
    }
  }
  return maxH;
}

/**
 * Pushes a moving circle out of an obstacle and removes inward velocity.
 */
export function resolveCircleRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  if (rect.shape === 'ellipse') {
    if (!circleIntersectsRect(pos, radius, rect)) return false;
    // Exit along the gradient of the expanded ellipse, preserving tangential motion.
    const n = ellipseNormal(pos, rect, radius);
    const a = rect.w / 2 + radius, b = rect.h / 2 + radius;
    const dx = (pos.x - rect.x - rect.w / 2) / a;
    const dy = (pos.y - rect.y - rect.h / 2) / b;
    const A = (n.x / a) ** 2 + (n.y / b) ** 2;
    const B = dx * n.x / a + dy * n.y / b;
    const distance = (Math.sqrt(B * B + A * (1 - dx * dx - dy * dy)) - B) / A;
    pos.x += n.x * distance;
    pos.y += n.y * distance;
    const inward = Math.min(0, vel.x * n.x + vel.y * n.y);
    vel.x -= inward * n.x;
    vel.y -= inward * n.y;
    return true;
  }
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) return false;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = radius - dist;
    pos.x += nx * overlap;
    pos.y += ny * overlap;

    const vn = vel.x * nx + vel.y * ny;
    if (vn < 0) {
      vel.x -= vn * nx;
      vel.y -= vn * ny;
    }
  } else {
    // Circle center is inside the rectangle; push out nearest edge
    const leftPen = pos.x - rect.x;
    const rightPen = rect.x + rect.w - pos.x;
    const topPen = pos.y - rect.y;
    const bottomPen = rect.y + rect.h - pos.y;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

    if (minPen === leftPen) {
      pos.x = rect.x - radius;
      if (vel.x > 0) vel.x = 0;
    } else if (minPen === rightPen) {
      pos.x = rect.x + rect.w + radius;
      if (vel.x < 0) vel.x = 0;
    } else if (minPen === topPen) {
      pos.y = rect.y - radius;
      if (vel.y > 0) vel.y = 0;
    } else {
      pos.y = rect.y + rect.h + radius;
      if (vel.y < 0) vel.y = 0;
    }
  }

  return true;
}

/**
 * Resolves a quadruped cat's body circle AND optional forward head/snout circle against a furniture footprint.
 * Keeping lateral width at `radius` preserves smooth navigation through corridors while the forward
 * head circle prevents noses from clipping into sofa armrests, backrests, furniture rims, and walls.
 */
export function resolveCatRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  facingAngle: number,
  headOffset: number,
  headRadius: number,
  rect: RectObstacle
): boolean {
  let hit = resolveCircleRectCollision(pos, vel, radius, rect);
  if (headOffset > 0 && headRadius > 0) {
    const hx = pos.x + Math.cos(facingAngle) * headOffset;
    const hy = pos.y + Math.sin(facingAngle) * headOffset;
    const headPos: Vec2 = { x: hx, y: hy };
    if (resolveCircleRectCollision(headPos, vel, headRadius, rect)) {
      pos.x += headPos.x - hx;
      pos.y += headPos.y - hy;
      hit = true;
    }
  }
  return hit;
}

export interface FurnitureSurfaceInfo {
  obstacleIndex: number;
  obs: RectObstacle;
  surfaceHeight: number;
  /** Playable inner bounds for sliding pushable props (inset from armrests/backrests) */
  playMinX: number;
  playMaxX: number;
  playMinY: number;
  playMaxY: number;
  /** Safe spawn bounds (well clear of corners, armrests, backrests, and throw pillows) */
  spawnMinX: number;
  spawnMaxX: number;
  spawnMinY: number;
  spawnMaxY: number;
  /** Which edges are open drop edges where props can fall cleanly to the floor */
  openNorth: boolean;
  openSouth: boolean;
  openWest: boolean;
  openEast: boolean;
}

/**
 * Returns metadata for every jumpable furniture surface in `arena`, including
 * which edges are open drop edges vs blocked by backrests/armrests/walls.
 */
export function getFurnitureSurfaces(arena: ArenaMap): FurnitureSurfaceInfo[] {
  const result: FurnitureSurfaceInfo[] = [];

  for (let i = 0; i < arena.obstacles.length; i++) {
    const obs = arena.obstacles[i];
    if (!obs.jumpable || !obs.surfaceHeight) continue;

    let openNorth = true;
    let openSouth = true;
    let openWest = true;
    let openEast = true;

    let insetNorth = 0;
    let insetSouth = 0;
    let insetWest = 0;
    let insetEast = 0;

    if (obs.prop === 'sofa-main') {
      // Hero sofa faces North: South is backrest, West/East have armrests & side tables
      openNorth = true;
      openSouth = false;
      openWest = false;
      openEast = false;
      insetWest = 30;
      insetEast = 30;
      insetSouth = 26;
    } else if (obs.prop === 'armchair-left') {
      // Faces East: West is backrest, North/South have armrests
      openEast = true;
      openWest = false;
      openNorth = false;
      openSouth = false;
      insetWest = 22;
      insetNorth = 28;
      insetSouth = 28;
    } else if (obs.prop === 'armchair-right') {
      // Faces West: East is backrest, North/South have armrests
      openWest = true;
      openEast = false;
      openNorth = false;
      openSouth = false;
      insetEast = 22;
      insetNorth = 28;
      insetSouth = 28;
    } else {
      // Generic jumpable table: check if any non-jumpable obstacle blocks each edge
      const probeDist = 26;
      const midX = obs.x + obs.w * 0.5;
      const midY = obs.y + obs.h * 0.5;
      const blockedAt = (pt: Vec2) =>
        arena.obstacles.some(
          (other) => !other.jumpable && circleIntersectsRect(pt, 14, other)
        );
      if (blockedAt({ x: midX, y: obs.y - probeDist })) openNorth = false;
      if (blockedAt({ x: midX, y: obs.y + obs.h + probeDist })) openSouth = false;
      if (blockedAt({ x: obs.x - probeDist, y: midY })) openWest = false;
      if (blockedAt({ x: obs.x + obs.w + probeDist, y: midY })) openEast = false;
    }

    const playMinX = obs.x + insetWest;
    const playMaxX = obs.x + obs.w - insetEast;
    const playMinY = obs.y + insetNorth;
    const playMaxY = obs.y + obs.h - insetSouth;

    // Safe spawn bounds keep props away from corners/backrests so they are always inviting & easy to push
    const spawnPadX = Math.min(34, (playMaxX - playMinX) * 0.24);
    const spawnPadY = Math.min(28, (playMaxY - playMinY) * 0.24);

    let spawnMinX = playMinX + (openWest ? Math.min(28, spawnPadX) : Math.max(22, spawnPadX));
    let spawnMaxX = playMaxX - (openEast ? Math.min(28, spawnPadX) : Math.max(22, spawnPadX));
    let spawnMinY = playMinY + (openNorth ? Math.min(18, spawnPadY) : Math.max(22, spawnPadY));
    let spawnMaxY = playMaxY - (openSouth ? Math.min(18, spawnPadY) : Math.max(22, spawnPadY));

    // For sofa, bias spawn into the inviting front half near the open North edge
    if (obs.prop === 'sofa-main') {
      spawnMinY = obs.y + 18;
      spawnMaxY = obs.y + 56;
      spawnMinX = obs.x + 60;
      spawnMaxX = obs.x + obs.w - 60;
    } else if (obs.prop === 'armchair-left') {
      spawnMinX = obs.x + 48;
      spawnMaxX = obs.x + obs.w - 20;
      spawnMinY = obs.y + 46;
      spawnMaxY = obs.y + obs.h - 46;
    } else if (obs.prop === 'armchair-right') {
      spawnMinX = obs.x + 20;
      spawnMaxX = obs.x + obs.w - 48;
      spawnMinY = obs.y + 46;
      spawnMaxY = obs.y + obs.h - 46;
    }

    if (spawnMinX > spawnMaxX) {
      const cx = (playMinX + playMaxX) * 0.5;
      spawnMinX = cx;
      spawnMaxX = cx;
    }
    if (spawnMinY > spawnMaxY) {
      const cy = (playMinY + playMaxY) * 0.5;
      spawnMinY = cy;
      spawnMaxY = cy;
    }

    result.push({
      obstacleIndex: i,
      obs,
      surfaceHeight: obs.surfaceHeight,
      playMinX,
      playMaxX,
      playMinY,
      playMaxY,
      spawnMinX,
      spawnMaxX,
      spawnMinY,
      spawnMaxY,
      openNorth,
      openSouth,
      openWest,
      openEast,
    });
  }

  return result;
}

/**
 * Computes the unit vector from `pos` straight toward the nearest open drop edge
 * of `surf`, along with the distance to that edge.
 */
export function getNearestOpenEdgeDir(
  surf: FurnitureSurfaceInfo,
  pos: Vec2
): { dir: Vec2; dist: number } {
  if (surf.obs.shape === 'ellipse') {
    const o = surf.obs;
    const dir = ellipseNormal(pos, o, 0);
    const x = pos.x - o.x - o.w / 2, y = pos.y - o.y - o.h / 2;
    const extent = Math.hypot(dir.x * o.w / 2, dir.y * o.h / 2);
    return { dir, dist: Math.max(0, extent - x * dir.x - y * dir.y) };
  }
  let bestDist = Infinity;
  let bestDir: Vec2 = { x: 0, y: -1 };

  if (surf.openNorth) {
    const d = Math.max(0, pos.y - surf.playMinY);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 0, y: -1 };
    }
  }
  if (surf.openSouth) {
    const d = Math.max(0, surf.playMaxY - pos.y);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 0, y: 1 };
    }
  }
  if (surf.openWest) {
    const d = Math.max(0, pos.x - surf.playMinX);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: -1, y: 0 };
    }
  }
  if (surf.openEast) {
    const d = Math.max(0, surf.playMaxX - pos.x);
    if (d < bestDist) {
      bestDist = d;
      bestDir = { x: 1, y: 0 };
    }
  }

  return { dir: bestDir, dist: bestDist };
}

/**
 * Line-of-sight test, using Liang-Barsky for rectangles.
 */
export function segmentIntersectsRect(
  p0: Vec2,
  p1: Vec2,
  rect: RectObstacle
): boolean {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (rect.shape === 'ellipse') {
    // Scale to a unit circle and test the closest point on the segment.
    const x = (p0.x - rect.x) * 2 / rect.w - 1;
    const y = (p0.y - rect.y) * 2 / rect.h - 1;
    const vx = dx * 2 / rect.w, vy = dy * 2 / rect.h;
    const t = Math.max(0, Math.min(1, -(x * vx + y * vy) / (vx * vx + vy * vy || 1)));
    return (x + vx * t) ** 2 + (y + vy * t) ** 2 <= 1;
  }
  let t0 = 0;
  let t1 = 1;

  const checks: [number, number][] = [
    [-dx, p0.x - rect.x],
    [dx, rect.x + rect.w - p0.x],
    [-dy, p0.y - rect.y],
    [dy, rect.y + rect.h - p0.y],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1;
}

const arenaSpawnCache = new WeakMap<ArenaMap, { spawns: Vec2[]; facing: number[] }>();

/**
 * Returns up to `count` deterministic, obstacle-free spawn positions & facing angles
 * for any arena (preserving canonical P1/P2 spawns and using farthest-point sampling
 * for P3..P10 so every cat starts well-separated and clear of furniture/feeder).
 */
export function getArenaSpawns(
  arena: ArenaMap,
  count: number
): { spawns: Vec2[]; facing: number[] } {
  const cached = arenaSpawnCache.get(arena);
  if (cached && cached.spawns.length >= count) {
    return {
      spawns: cached.spawns.slice(0, count).map((p) => ({ x: p.x, y: p.y })),
      facing: cached.facing.slice(0, count),
    };
  }

  const targetCount = Math.max(count, 10);
  const spawns: Vec2[] = arena.spawns.map((p) => ({ x: p.x, y: p.y }));
  const facing: number[] = [...arena.facing];

  const clearance = 36;
  const feederClearance = 85;
  const wallPad = 76;
  const cx = arena.width * 0.5;
  const cy = arena.height * 0.5;

  const isPointClear = (p: Vec2): boolean => {
    if (
      p.x < wallPad ||
      p.x > arena.width - wallPad ||
      p.y < wallPad ||
      p.y > arena.height - wallPad
    ) {
      return false;
    }
    if (outsideArena(arena, p, clearance)) return false;
    if (arena.feeder) {
      const fdx = p.x - arena.feeder.pos.x;
      const fdy = p.y - arena.feeder.pos.y;
      if (fdx * fdx + fdy * fdy < feederClearance * feederClearance) return false;
    }
    for (const obs of arena.obstacles) {
      if (obs.passUnder) continue;
      if (circleIntersectsRect(p, clearance, obs)) return false;
    }
    if (arena.treehouse) {
      for (const s of arena.treehouse.seesaws) {
        if (Math.hypot(p.x - s.pivot.x, p.y - s.pivot.y) < s.armLength + s.padRadius + clearance) {
          return false;
        }
      }
    }
    if (arena.trampolines) {
      for (const tr of arena.trampolines) {
        if (Math.hypot(p.x - tr.pos.x, p.y - tr.pos.y) < tr.radius + clearance + 10) return false;
      }
    }
    if (arena.tunnels) {
      for (const tn of arena.tunnels) {
        for (let k = 0; k <= 14; k++) {
          const pt = evalTunnelPos(tn, k / 14);
          if (Math.hypot(p.x - pt.x, p.y - pt.y) < tn.radius + clearance + 8) return false;
        }
      }
    }
    return true;
  };

  // Build candidate grid of valid floor points
  const candidates: Vec2[] = [];
  const step = 36;
  for (let y = wallPad; y <= arena.height - wallPad; y += step) {
    for (let x = wallPad; x <= arena.width - wallPad; x += step) {
      const pt = { x, y };
      if (isPointClear(pt)) candidates.push(pt);
    }
  }

  while (spawns.length < targetCount && candidates.length > 0) {
    let bestPt: Vec2 | null = null;
    let bestScore = -1;
    for (const c of candidates) {
      let minDistSq = Infinity;
      for (const s of spawns) {
        const dx = c.x - s.x;
        const dy = c.y - s.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < minDistSq) minDistSq = d2;
      }
      // Slight preference for outer ring over dead center so cats face inward cleanly
      const centerDist = Math.hypot(c.x - cx, c.y - cy);
      const score = Math.sqrt(minDistSq) + centerDist * 0.08;
      if (score > bestScore) {
        bestScore = score;
        bestPt = c;
      }
    }
    if (!bestPt) break;
    spawns.push({ x: bestPt.x, y: bestPt.y });
    facing.push(Math.atan2(cy - bestPt.y, cx - bestPt.x));
  }

  // Fallback if an unusually crowded arena ever ran out of candidates
  while (spawns.length < targetCount) {
    const idx = spawns.length;
    const angle = (idx / targetCount) * Math.PI * 2;
    const p = {
      x: cx + Math.cos(angle) * 260,
      y: cy + Math.sin(angle) * 200,
    };
    spawns.push(p);
    facing.push(Math.atan2(cy - p.y, cx - p.x));
  }

  arenaSpawnCache.set(arena, { spawns, facing });
  return {
    spawns: spawns.slice(0, count).map((p) => ({ x: p.x, y: p.y })),
    facing: facing.slice(0, count),
  };
}
