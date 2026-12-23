import { ARENA_MAPS } from '../arena';
import type { CatBreed } from '../types';

/** The pictures of the phone screens. The small copies come from `scripts/build-mobile-models.mjs`. */
export const catPortrait = (breed: CatBreed): string => `/models/mobile/${breed}-portrait.webp`;
export const mapPhoto = (map: string): string => `/ui/mobile/arena-${map}.webp`;
export const MAP_PHOTOS: readonly string[] = ARENA_MAPS.map((m) => mapPhoto(m.id));
