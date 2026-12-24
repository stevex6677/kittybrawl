/** Below this the physical screen is a phone's. */
export const MIN_VIEWPORT_WIDTH = 720;
export const MIN_VIEWPORT_HEIGHT = 520;

/** True when the physical display itself cannot fit the minimum playable viewport (e.g. a phone). */
export function isSmallPhysicalDevice(): boolean {
  const sw = window.screen?.width ?? 0;
  const sh = window.screen?.height ?? 0;
  if (sw <= 0 || sh <= 0) return false;
  return Math.max(sw, sh) < MIN_VIEWPORT_WIDTH || Math.min(sw, sh) < MIN_VIEWPORT_HEIGHT;
}

/** True on a phone, however it is held; false on tablets and in small desktop windows. */
export function isPhone(): boolean {
  return isSmallPhysicalDevice() && window.matchMedia?.('(pointer: coarse)').matches === true;
}
