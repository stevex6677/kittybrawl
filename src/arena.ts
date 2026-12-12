import { ArenaMap, RectObstacle, Vec2 } from './types';

export const ARENA_WIDTH = 1200;
export const ARENA_HEIGHT = 900;
const WALL_THICKNESS = 28;

function outerWalls(width = ARENA_WIDTH, height = ARENA_HEIGHT): RectObstacle[] {
  return [
    { x: 0, y: 0, w: width, h: WALL_THICKNESS, kind: 'wall' },
    {
      x: 0,
      y: height - WALL_THICKNESS,
      w: width,
      h: WALL_THICKNESS,
      kind: 'wall',
    },
    { x: 0, y: 0, w: WALL_THICKNESS, h: height, kind: 'wall' },
    {
      x: width - WALL_THICKNESS,
      y: 0,
      w: WALL_THICKNESS,
      h: height,
      kind: 'wall',
    },
  ];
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
  {
    id: 'crossroads',
    name: 'Kitchen Crossroads',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 180 },
      { x: 1050, y: 720 },
    ],
    facing: [0, Math.PI],
    // Flush against the North kitchen wall, balanced between both corner spawns
    feeder: { pos: { x: 880, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      // Central fridge
      { x: 550, y: 400, w: 100, h: 100, kind: 'pillar' },
      // Counter dividers with drift gaps
      { x: 582, y: 114, w: 36, h: 156, kind: 'wall' },
      { x: 582, y: 630, w: 36, h: 156, kind: 'wall' },
      // Side cover boxes
      { x: 300, y: 295, w: 72, h: 72, kind: 'crate' },
      { x: 828, y: 533, w: 72, h: 72, kind: 'crate' },
      { x: 300, y: 568, w: 120, h: 40, kind: 'wall' },
      { x: 780, y: 292, w: 120, h: 40, kind: 'wall' },
    ],
  },
  {
    id: 'pillars',
    name: 'Moonlit Bedroom',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 160, y: 450 },
      { x: 1040, y: 450 },
    ],
    facing: [0, Math.PI],
    // Flush against the center North bedroom wall, clear of the north-center pillar
    feeder: { pos: { x: 600, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      { x: 340, y: 229, w: 68, h: 68, kind: 'pillar' },
      { x: 340, y: 603, w: 68, h: 68, kind: 'pillar' },
      { x: 566, y: 416, w: 68, h: 68, kind: 'crate' },
      { x: 566, y: 168, w: 68, h: 56, kind: 'pillar' },
      { x: 566, y: 676, w: 68, h: 56, kind: 'pillar' },
      { x: 792, y: 229, w: 68, h: 68, kind: 'pillar' },
      { x: 792, y: 603, w: 68, h: 68, kind: 'pillar' },
    ],
  },
  {
    // Point-symmetric zig-zag cover: players start in opposite corners and
    // must weave through staggered picket fences around a central fence.
    id: 'frost',
    name: 'Snowy Backyard',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 150, y: 720 },
      { x: 1050, y: 180 },
    ],
    facing: [0, Math.PI],
    // Flush against the North backyard wall, clear of picket fences and snowmen
    feeder: { pos: { x: 440, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      // Central fence
      { x: 530, y: 432, w: 140, h: 36, kind: 'wall' },
      // Snowmen flanking the middle
      { x: 420, y: 246, w: 60, h: 60, kind: 'pillar' },
      { x: 720, y: 594, w: 60, h: 60, kind: 'pillar' },
      // Staggered picket fences
      { x: 250, y: 132, w: 36, h: 180, kind: 'wall' },
      { x: 914, y: 588, w: 36, h: 180, kind: 'wall' },
      { x: 110, y: 364, w: 140, h: 36, kind: 'wall' },
      { x: 950, y: 500, w: 140, h: 36, kind: 'wall' },
      // Wrapped gifts
      { x: 330, y: 630, w: 56, h: 56, kind: 'crate' },
      { x: 814, y: 214, w: 56, h: 56, kind: 'crate' },
      { x: 640, y: 162, w: 56, h: 56, kind: 'crate' },
      { x: 504, y: 682, w: 56, h: 56, kind: 'crate' },
    ],
  },
  {
    // Mirror-symmetric laundry room: a big central washer ringed by four
    // smaller ones, with cabinet brackets guarding each corner.
    id: 'forge',
    name: 'Bubbly Laundry Room',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 140, y: 450 },
      { x: 1060, y: 450 },
    ],
    facing: [0, Math.PI],
    // Flush against the center North laundry wall, clear of the top washer
    feeder: { pos: { x: 600, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      // Central washer
      { x: 560, y: 410, w: 80, h: 80, kind: 'pillar' },
      // Washer diamond
      { x: 575, y: 209, w: 50, h: 50, kind: 'pillar' },
      { x: 575, y: 641, w: 50, h: 50, kind: 'pillar' },
      { x: 400, y: 425, w: 50, h: 50, kind: 'pillar' },
      { x: 750, y: 425, w: 50, h: 50, kind: 'pillar' },
      // Corner cabinet brackets
      { x: 180, y: 159, w: 150, h: 32, kind: 'wall' },
      { x: 180, y: 194, w: 32, h: 108, kind: 'wall' },
      { x: 870, y: 159, w: 150, h: 32, kind: 'wall' },
      { x: 988, y: 194, w: 32, h: 108, kind: 'wall' },
      { x: 180, y: 709, w: 150, h: 32, kind: 'wall' },
      { x: 180, y: 598, w: 32, h: 108, kind: 'wall' },
      { x: 870, y: 709, w: 150, h: 32, kind: 'wall' },
      { x: 988, y: 598, w: 32, h: 108, kind: 'wall' },
      // Laundry baskets
      { x: 430, y: 137, w: 52, h: 52, kind: 'crate' },
      { x: 718, y: 137, w: 52, h: 52, kind: 'crate' },
      { x: 430, y: 711, w: 52, h: 52, kind: 'crate' },
      { x: 718, y: 711, w: 52, h: 52, kind: 'crate' },
    ],
  },
  {
    // Long piers split the arena into three lanes with a crossing in the
    // middle — great for toy spring duels down the lanes.
    id: 'docks',
    name: 'Sunset Fish Pier',
    size: 'small',
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    spawns: [
      { x: 130, y: 450 },
      { x: 1070, y: 450 },
    ],
    facing: [0, Math.PI],
    // Flush against the North pier wall, clear of fish crates and railings
    feeder: { pos: { x: 390, y: 54 }, facingAngle: Math.PI / 2 },
    obstacles: [
      ...outerWalls(),
      // Pier railings
      { x: 260, y: 243, w: 280, h: 30, kind: 'wall' },
      { x: 660, y: 243, w: 280, h: 30, kind: 'wall' },
      { x: 260, y: 627, w: 280, h: 30, kind: 'wall' },
      { x: 660, y: 627, w: 280, h: 30, kind: 'wall' },
      // Mooring posts
      { x: 400, y: 425, w: 44, h: 50, kind: 'pillar' },
      { x: 756, y: 425, w: 44, h: 50, kind: 'pillar' },
      // Fish crates
      { x: 570, y: 420, w: 60, h: 60, kind: 'crate' },
      { x: 575, y: 113, w: 50, h: 50, kind: 'crate' },
      { x: 575, y: 737, w: 50, h: 50, kind: 'crate' },
      { x: 150, y: 138, w: 56, h: 56, kind: 'crate' },
      { x: 994, y: 138, w: 56, h: 56, kind: 'crate' },
      { x: 150, y: 706, w: 56, h: 56, kind: 'crate' },
      { x: 994, y: 706, w: 56, h: 56, kind: 'crate' },
    ],
  },
];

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
    feeder: { ...base.feeder, pos: { x: 223, y: base.feeder.pos.y } },
    obstacles: [...outerWalls(width, height), ...furniture],
  };
}

const livingRoom = ARENA_MAPS.find(m => m.id === 'courtyard')!;
const variants = new Map<string, ArenaMap[]>([
  [livingRoom.id, [livingRoom, mediumLivingRoom(livingRoom)]],
]);

export function getArenaVariants(base: ArenaMap): readonly ArenaMap[] {
  return variants.get(base.id) ?? [base];
}

export function circleIntersectsRect(
  pos: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
  const closestX = Math.max(rect.x, Math.min(pos.x, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(pos.y, rect.y + rect.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Returns the highest jumpable furniture surface height at world floor coordinates `pos`
 * (using an optional edge pad so cats standing near a furniture rim stay supported).
 * Returns 0 when over open floor.
 */
export function getJumpableSurfaceAt(
  arena: ArenaMap,
  pos: Vec2,
  edgePad = 6
): number {
  let maxH = 0;
  for (const obs of arena.obstacles) {
    if (!obs.jumpable || !obs.surfaceHeight) continue;
    if (
      pos.x >= obs.x - edgePad &&
      pos.x <= obs.x + obs.w + edgePad &&
      pos.y >= obs.y - edgePad &&
      pos.y <= obs.y + obs.h + edgePad
    ) {
      if (obs.surfaceHeight > maxH) maxH = obs.surfaceHeight;
    }
  }
  return maxH;
}

/**
 * Pushes a moving circle out of an AABB obstacle and removes inward velocity.
 */
export function resolveCircleRectCollision(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  rect: RectObstacle
): boolean {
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
 * Resolves a quadruped cat's body circle AND optional forward head/snout circle against an AABB.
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
 * Liang-Barsky line-segment vs AABB intersection for melee line-of-sight checks.
 */
export function segmentIntersectsRect(
  p0: Vec2,
  p1: Vec2,
  rect: RectObstacle
): boolean {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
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
    const fdx = p.x - arena.feeder.pos.x;
    const fdy = p.y - arena.feeder.pos.y;
    if (fdx * fdx + fdy * fdy < feederClearance * feederClearance) return false;
    for (const obs of arena.obstacles) {
      if (circleIntersectsRect(p, clearance, obs)) return false;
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
