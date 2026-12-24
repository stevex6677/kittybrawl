import { isPhone } from '../device';

/**
 * Keeps a page sideways on a phone however it is held. Browsers can't lock the screen's rotation outside
 * full screen (iPhones not at all), so play.html turns the whole page with CSS while the phone is upright.
 */
export function setPhoneLandscape(on: boolean): void {
  document.documentElement.classList.toggle('phone-landscape', on && isPhone());
}
