import { BathroomScene3D } from './bathroom';
import type { ArenaMap } from '../types';
import { KitchenScene3D } from './kitchen';
import { LivingRoomScene3D } from './livingRoom';
import type { IArenaScene3D } from './sceneBase3d';

export function createArenaScene3D(arena: ArenaMap): IArenaScene3D {
  if (arena.bath) return new BathroomScene3D(arena);
  return arena.id === 'kitchen' ? new KitchenScene3D(arena) : new LivingRoomScene3D(arena);
}
