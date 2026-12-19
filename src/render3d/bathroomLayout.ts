import { WALL_THICKNESS } from '../arena';
import type { ArenaMap } from '../types';

/** Height of the glazed wall tiles and of the finished wall in the bathroom. */
export const TILE_TOP = 138;
export const WALL_TOP = 252;
/** The photographic room keeps full-height side walls up to here, like the living room. */
export const SIDE_WALL_END = 490;
/** Cotton dyes, in the order of `arena.bath.mats`. */
export const MAT_DYES = ['#c98066', '#3e7f80', '#d2a060', '#5c9a8d', '#477f92'];

export type BathFurnishing =
  | 'Tub' | 'Caddy' | 'TubWater' | 'TubFoam' | 'TubBubbles' | 'Duck'
  | 'Vanity' | 'VanityMirror' | 'Globe' | 'Toilet' | 'Washer' | 'LinenCabinet'
  | 'Shower' | 'ShowerFrame' | 'ShowerGlass' | 'Hamper' | 'Dryer' | 'BenchSmall' | 'BenchLarge'
  | 'TowelShelf' | 'Stool' | 'FloorPlant' | 'Window' | 'RomanShade' | 'TowelLadder' | 'PegRail'
  | 'Door' | 'Console';

export interface Placement {
  name: BathFurnishing;
  x: number;
  y: number;
  z: number;
  turn: number;
}

/** Furniture that belongs to one collider and fades as a unit when it hides a cat. */
export interface FurnishingGroup {
  items: Placement[];
  fade?: { x: number; y: number; w: number; h: number; top: number; padX?: number };
}

/** Casement openings along the north wall. */
export function bathroomWindows(arena: ArenaMap) {
  const cx = arena.width / 2;
  return {
    centers: arena.size === 'large' ? [cx - 215, cx + 215] : [cx],
    y: 160,
    width: 200,
    height: 128,
  };
}

/** Where every Blender asset stands. The light bake reads the same list. */
export function furnish(arena: ArenaMap): FurnishingGroup[] {
  const at = (name: BathFurnishing, x: number, y: number, z: number, turn = 0): Placement => ({ name, x, y, z, turn });
  const groups: FurnishingGroup[] = [];
  const add = (...items: Placement[]) => groups.push({ items });
  const wall = WALL_THICKNESS;
  const windows = bathroomWindows(arena);

  for (const cx of windows.centers) {
    add(at('Window', cx, windows.y, wall), at('RomanShade', cx, windows.y, wall));
  }
  const reach = windows.width / 2 + 50;
  add(at('TowelLadder', windows.centers[0] - reach, 0, wall));
  add(at('TowelLadder', windows.centers[windows.centers.length - 1] + reach, 0, wall));
  add(at('PegRail', wall, 0, 313, Math.PI / 2));
  add(at('Door', arena.width - wall, 0, 262, -Math.PI / 2));

  const { shower } = arena.bath!;
  const sx = shower.x + shower.w / 2;
  const sz = shower.y + shower.h / 2;
  add(at('Shower', sx, 0, sz));
  groups.push({
    items: [at('ShowerFrame', sx, 0, sz), at('ShowerGlass', sx, 0, sz)],
    fade: { x: shower.x, y: shower.y + shower.h - 12, w: shower.w, h: 16, top: 232 },
  });

  for (const o of arena.obstacles) {
    const x = o.x + o.w / 2;
    const z = o.y + o.h / 2;
    const fade = (top: number, padX?: number) => ({ x: o.x, y: o.y, w: o.w, h: o.h, top, padX });
    switch (o.prop) {
      case 'bath':
        groups.push({
          items: [
            at('Tub', x, 0, z), at('TubWater', x, 0, z), at('TubFoam', x, 0, z), at('TubBubbles', x, 0, z),
            at('Caddy', x, 0, z - 63), at('Duck', x + 14, 47, z + 44, -0.5),
          ],
          fade: fade(96),
        });
        break;
      case 'vanity':
        add(
          at('Vanity', x, 0, z),
          at('VanityMirror', x - 93, 162, wall), at('VanityMirror', x + 93, 162, wall),
          at('Globe', x - 179, 168, wall), at('Globe', x, 168, wall), at('Globe', x + 179, 168, wall)
        );
        break;
      case 'toilet':
        groups.push({
          items: [at('Toilet', x, 0, z)],
          fade: { x: o.x, y: z - 110, w: o.w, h: 110 + o.h / 2, top: 143 },
        });
        break;
      case 'washer':
        add(at('Washer', x, 0, z));
        break;
      case 'linen':
        add(at('LinenCabinet', x, 0, z));
        break;
      case 'hamper':
        groups.push({ items: [at('Hamper', x, 0, z)], fade: fade(72) });
        break;
      case 'dryer-stand':
        groups.push({ items: [at('Dryer', x, 0, z)], fade: fade(103, 24) });
        break;
      case 'bench':
        add(
          at(o.w > 190 ? 'BenchLarge' : 'BenchSmall', x, 0, z),
          at('Duck', x - o.w * 0.31, 45, z + 4, 0.7)
        );
        break;
      case 'towel-shelf':
        groups.push({ items: [at('TowelShelf', x, 0, z)], fade: fade(156) });
        break;
      case 'stool':
        add(at('Stool', x, 0, z));
        break;
      case 'plant-pot':
        groups.push({ items: [at('FloorPlant', x, 0, z)], fade: fade(132) });
        break;
    }
  }
  return groups;
}
