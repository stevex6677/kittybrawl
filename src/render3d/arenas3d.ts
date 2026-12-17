import { BackyardScene3D } from './backyard';
import { BathroomScene3D } from './bathroom';
import type { ArenaMap } from '../types';
import { BedroomScene3D } from './bedroom';
import { KitchenScene3D } from './kitchen';
import { LivingRoomScene3D } from './livingRoom';
import { PlaygroundScene3D } from './playground';
import type { IArenaScene3D } from './sceneBase3d';
import { SnowBackyardScene3D } from './snowBackyard';
import { WaterParkScene3D } from './waterpark';
import { WhirlpoolScene3D } from './whirlpool';
import { TreehouseScene3D } from './treehouse';

export function createArenaScene3D(arena: ArenaMap): IArenaScene3D {
  if (arena.waterpark?.whirlpool) return new WhirlpoolScene3D(arena);
  if (arena.waterpark) return new WaterParkScene3D(arena);
  if (arena.bath) return new BathroomScene3D(arena);
  if (arena.backyard) return new BackyardScene3D(arena);
  if (arena.snowBackyard) return new SnowBackyardScene3D(arena);
  if (arena.treehouse) return new TreehouseScene3D(arena);
  if (arena.id === 'kitchen') return new KitchenScene3D(arena);
  if (arena.id === 'bedroom') return new BedroomScene3D(arena);
  if (arena.id === 'playground') return new PlaygroundScene3D(arena);
  return new LivingRoomScene3D(arena);
}
