import { formatButtonForKind, GamepadKind } from '../input/gamepadProfiles';
import { formatKeyCode } from '../input/inputManager';

/** Key cap for a keyboard code. */
export const kbd = (code: string): string => `<kbd>${formatKeyCode(code)}</kbd>`;

/** Button cap in the colors and lettering of the given controller. */
export const gpCap = (btn: number, kind: GamepadKind): string => {
  const fmt = formatButtonForKind(btn, kind);
  return `<span class="gp-cap ${fmt.badgeStyle}">${fmt.short}</span>`;
};
