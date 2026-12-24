import { isPhone } from '../device';

/** Phones get the small copies made by `scripts/build-mobile-models.mjs`: a page of full ones fills their memory. */
const folder = isPhone() ? 'mobile/' : '';
export const catPicture = (breed: string): string => `/models/${folder}${breed}-portrait.webp`;
export const mapPicture = (map: string): string => `/ui/${folder}arena-${map}.webp`;
