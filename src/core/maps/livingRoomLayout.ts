/** Cozy Living Room (living-room) arena layout. */
import { ARENA_HEIGHT, ARENA_LINEAR_SCALE, ARENA_WIDTH, outerWalls } from '../arenaGeometry';
import type { ArenaMap, RectObstacle } from '../types';

const LIVING_ROOM_BASE_OBSTACLES: RectObstacle[] = [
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
  { x: 256, y: 368, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64, solidHeight: 45 },
  { x: 256, y: 505, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64, solidHeight: 45 },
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
  { x: 836, y: 368, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64, solidHeight: 45 },
  { x: 836, y: 505, w: 108, h: 19, kind: 'wall', prop: 'armchair-arm-collider', jumpable: false, vaultHeight: 64, solidHeight: 45 },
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
  { x: 416, y: 612, w: 20, h: 112, kind: 'wall', prop: 'sofa-arm-collider', jumpable: false, vaultHeight: 62, solidHeight: 47 },
  { x: 764, y: 612, w: 20, h: 112, kind: 'wall', prop: 'sofa-arm-collider', jumpable: false, vaultHeight: 62, solidHeight: 47 },
  { x: 416, y: 724, w: 368, h: 32, kind: 'wall', prop: 'sofa-back-collider', jumpable: false },
];

// Offset each furniture group as a unit. Seats, backs and arms must stay
// aligned with the fixed-size 3D models and keep their original jump heights.
export function createLivingRoomArena(size: ArenaMap['size']): ArenaMap {
  const large = size === 'large';
  const k = ARENA_LINEAR_SCALE;
  const scale = (large ? Math.SQRT2 : 1) * k;
  const width = ARENA_WIDTH * scale;
  const height = ARENA_HEIGHT * scale;
  const dx = width - ARENA_WIDTH;
  const dy = height - ARENA_HEIGHT;
  const furniture = LIVING_ROOM_BASE_OBSTACLES.map(o => {
    const move = (fx: number, fy: number) => ({ ...o, x: o.x + dx * fx, y: o.y + dy * fy });
    const left = o.x < ARENA_WIDTH / 2;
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

  if (large) {
    // Furnish the new side lanes in pairs, with open routes around the solid pieces.
    const additions: RectObstacle[] = [
      { x: Math.round(294 * k), y: 44, w: 182, h: 72, kind: 'crate', prop: 'window-seat', jumpable: true, surfaceHeight: 42 },
      { x: Math.round(148 * k), y: Math.round(500 * k), w: 80, h: 180, kind: 'wall', prop: 'low-bookshelf' },
      // A stepping stone between the armchair and table, with a walking lane either side.
      { x: Math.round(560 * k), y: Math.round(590 * k), w: 72, h: 84, kind: 'crate', prop: 'footstool', jumpable: true, surfaceHeight: 32 },
      { x: Math.round(140 * k), y: Math.round(928 * k), w: 76, h: 76, kind: 'pillar', prop: 'floor-plant' },
      { x: Math.round(324 * k), y: Math.round(906 * k), w: 156, h: 96, kind: 'crate', prop: 'cat-bed', jumpable: true, surfaceHeight: 24 },
      { x: Math.round(502 * k), y: Math.round(1108 * k), w: 158, h: 42, kind: 'wall', prop: 'room-divider' },
      // Two-tier stepped cat lofts (0 -> 46 -> 94) flanking the north midfield with clear sightlines over the coffee table.
      { x: 646, y: 276, w: 68, h: 84, kind: 'crate', prop: 'cat-loft-step', jumpable: true, surfaceHeight: 46 },
      { x: 714, y: 272, w: 104, h: 92, kind: 'crate', prop: 'cat-loft-top', jumpable: true, surfaceHeight: 94 },
    ];
    for (const item of additions) {
      furniture.push(item, { ...item, x: width - item.x - item.w });
    }
    // Symmetric dual-step two-tier cat loft (0 -> 46 -> 94) behind the main sofa, commanding the south lanes.
    const cx = width / 2;
    furniture.push(
      { x: Math.round(cx - 132), y: 1160, w: 68, h: 84, kind: 'crate', prop: 'cat-loft-step', jumpable: true, surfaceHeight: 46 },
      { x: Math.round(cx - 64), y: 1152, w: 128, h: 92, kind: 'crate', prop: 'cat-loft-top', jumpable: true, surfaceHeight: 94 },
      { x: Math.round(cx + 64), y: 1160, w: 68, h: 84, kind: 'crate', prop: 'cat-loft-step', jumpable: true, surfaceHeight: 46 }
    );
  } else {
    // Compact symmetric two-tier stepped cat lofts (0 -> 46 -> 94) on the lower flanks for small-arena high ground.
    const smallLofts: RectObstacle[] = [
      { x: 186, y: 698, w: 62, h: 72, kind: 'crate', prop: 'cat-loft-step', jumpable: true, surfaceHeight: 46 },
      { x: 248, y: 694, w: 88, h: 76, kind: 'crate', prop: 'cat-loft-top', jumpable: true, surfaceHeight: 94 },
    ];
    for (const item of smallLofts) {
      furniture.push(item, { ...item, x: width - item.x - item.w });
    }
  }

  // Mirrored pairs keep both teams in their own lanes, even in 5v5.
  // The original duel pair remains the outermost pair for team selection.
  const spawns = (large
    ? [
        [140, 566],
        [175, 150],
        [218, 760],
        [394, 306],
        [382, 580],
      ]
    : [
        [140, 566],
        [175, 165],
        [215, 760],
        [390, 304],
        [382, 580],
      ]
  ).flatMap(([x, y]) => [
    { x: Math.round(x * scale), y: Math.round(y * scale) },
    { x: width - Math.round(x * scale), y: Math.round(y * scale) },
  ]);

  return {
    id: 'living-room',
    name: 'Cozy Living Room',
    size,
    width,
    height,
    spawns,
    facing: spawns.map(p => (p.x < width / 2 ? 0 : Math.PI)),
    // Flush against the North wall under either sunlit window (randomly mirrored L/R per round)
    feeder: {
      pos: { x: 234, y: 54 },
      mirrorPos: { x: width - 234, y: 54 },
      facingAngle: Math.PI / 2,
    },
    obstacles: [...outerWalls(width, height), ...furniture],
  };
}
