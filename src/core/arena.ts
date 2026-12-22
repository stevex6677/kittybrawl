/**
 * Arena registry and geometry re-exports.
 *
 * Tournament map layouts live in `./maps/*Layout.ts`; non-tournament map layouts
 * live in `../maps/*Layout.ts`; shared geometry helpers live in `./arenaGeometry.ts`.
 */
import type { ArenaMap } from './types';
import { createLivingRoomArena } from './maps/livingRoomLayout';
import { createKitchenArena } from './maps/kitchenLayout';
import { createBathroomArena } from './maps/bathroomLayout';
import { createBedroomArena } from './maps/bedroomLayout';
import { createSnowBackyardArena } from './maps/snowBackyardLayout';
import { createTreehouseArena } from './maps/treehouseLayout';
import { createPlaygroundArena } from '../maps/playgroundLayout';
import { createBackyardArena } from '../maps/backyardLayout';
import { createWaterparkArena } from '../maps/waterparkLayout';
import { createWhirlpoolArena } from '../maps/whirlpoolLayout';

export * from './arenaGeometry';

export const ARENA_MAPS: ArenaMap[] = [
  createLivingRoomArena('small'),
  createKitchenArena('small'),
  createBathroomArena('small'),
  createBedroomArena('small'),
  createPlaygroundArena('small'),
  createBackyardArena('small'),
  createSnowBackyardArena('small'),
  createWaterparkArena('small'),
  createWhirlpoolArena('small'),
  createTreehouseArena('small'),
];

const [
  smallLivingRoom,
  smallKitchen,
  smallBath,
  smallBedroom,
  smallPlayground,
  smallBackyard,
  smallSnowBackyard,
  smallWaterpark,
  smallWhirlpool,
  smallTreehouse,
] = ARENA_MAPS;

const variants = new Map<string, ArenaMap[]>([
  [smallBath.id, [smallBath, createBathroomArena('large')]],
  [smallKitchen.id, [smallKitchen, createKitchenArena('large')]],
  [smallLivingRoom.id, [smallLivingRoom, createLivingRoomArena('large')]],
  [smallBedroom.id, [smallBedroom, createBedroomArena('large')]],
  [smallPlayground.id, [smallPlayground, createPlaygroundArena('large')]],
  [smallBackyard.id, [smallBackyard, createBackyardArena('large')]],
  [smallSnowBackyard.id, [smallSnowBackyard, createSnowBackyardArena('large')]],
  [smallWaterpark.id, [smallWaterpark, createWaterparkArena('large')]],
  [smallWhirlpool.id, [smallWhirlpool, createWhirlpoolArena('large')]],
  [smallTreehouse.id, [smallTreehouse, createTreehouseArena('large')]],
]);

export function getArenaVariants(base: ArenaMap): readonly ArenaMap[] {
  return variants.get(base.id) ?? [base];
}

const LEGACY_ARENA_IDS: Record<string, string> = {
  courtyard: 'living-room',
};

/** Maps legacy arena IDs (e.g. old replays using `'courtyard'`) to their canonical ID. */
export function normalizeArenaId(mapId: string): string {
  return LEGACY_ARENA_IDS[mapId] ?? mapId;
}
