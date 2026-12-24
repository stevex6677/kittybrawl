import { Vec2 } from '../types';

export type GamepadKind =
  | 'switch-pro'
  | 'joycon-l'
  | 'joycon-r'
  | 'joycon-dual'
  | 'xbox'
  | 'playstation'
  | 'phone'
  | 'generic';

export type ButtonBadgeStyle =
  | 'switch-a'
  | 'switch-b'
  | 'switch-x'
  | 'switch-y'
  | 'joycon-dir'
  | 'shoulder'
  | 'system'
  | 'default';

export interface FormattedGamepadButton {
  /** Compact symbol for button caps (e.g. "A", "ZL", "SL", "▼") */
  short: string;
  /** Descriptive label for rebind tables & tooltips (e.g. "A (East)", "SL") */
  label: string;
  badgeStyle: ButtonBadgeStyle;
}

export interface GamepadProfile {
  kind: GamepadKind;
  /** Friendly hardware name (e.g. "Switch Pro", "Joy-Con (L)") */
  name: string;
  /** Compact label for tight spaces like Fighters player slots */
  shortName: string;
  /** True for Nintendo Switch hardware (Pro, Joy-Con L/R/Dual) */
  isSwitch: boolean;
  /** True for a single sideways Joy-Con (L or R) */
  isSingleJoyCon: boolean;
  /** Accent color matching the hardware (Joy-Con Neon Blue/Red, Switch Pro charcoal, etc.) */
  accentColor: string;
  /** Whether the browser reports the W3C "standard" mapping */
  isStandardMapping: boolean;
  /**
   * Automatic stick rotation (radians) applied when stickRotationMode === 'auto'.
   * - Standard-mapped Joy-Cons (macOS 13+ / Safari / Chrome GameController) are already sideways -> 0.
   * - Raw HID single Joy-Con (L) held sideways with SL/SR on top -> -90 deg (-PI/2).
   * - Raw HID single Joy-Con (R) held sideways with SL/SR on top -> +90 deg (+PI/2).
   */
  autoStickRotationRad: number;
  /** Button indices that should toggle the Pause Menu on this hardware */
  menuButtons: readonly number[];
  /** Button indices that confirm Round Over / Next Round */
  confirmButtons: readonly number[];
}

/** Face buttons that confirm / go back / secondary actions in menus. */
export interface MenuNavButtons {
  confirm: number;
  back: number;
  /** Top / North face button (Switch X / Xbox Y / PS △ / Joy-Con R X) — e.g. + CPU */
  addCpu: number;
  /** Left / West face button (Switch Y / Xbox X / PS □ / Joy-Con R Y) — e.g. − CPU */
  removeCpu: number;
}

/**
 * Menu confirm/back per hardware, following each platform's spatial convention:
 * - Switch Pro / dual Joy-Con / sideways Joy-Con (L & R) / Phone: right button (1) confirms,
 *   bottom button (0) goes back, top (3) adds CPU, left (2) removes CPU — matching Switch's
 *   own horizontal single Joy-Con behavior and matching in-game spatial bindings.
 * - Xbox / PlayStation / generic: bottom (A / ✕) confirms, right (B / ○) goes back, top (Y / △) adds CPU, left (X / □) removes CPU.
 */
export function getMenuNavButtons(kind: GamepadKind): MenuNavButtons {
  switch (kind) {
    case 'switch-pro':
    case 'joycon-dual':
    case 'joycon-l':
    case 'joycon-r':
    case 'phone':
      return { confirm: 1, back: 0, addCpu: 3, removeCpu: 2 };
    default:
      return { confirm: 0, back: 1, addCpu: 3, removeCpu: 2 };
  }
}

/**
 * Identifies Nintendo Switch Pro Controller, single Joy-Con (L)/(R), combined Joy-Con (L+R),
 * Xbox, PlayStation, or generic gamepads from browser Gamepad metadata.
 */
export function detectGamepadKind(gp: Pick<Gamepad, 'id' | 'mapping' | 'buttons'>): GamepadKind {
  const id = gp.id.toLowerCase();

  if (id.includes('kitty-phone')) {
    return 'phone';
  }

  // Nintendo Vendor ID 057e (decimal 1406) or explicit Nintendo/Joy-Con/Pro strings
  const isNintendoVendor =
    id.includes('057e') || id.includes('nintendo') || id.includes('joy-con') || id.includes('joycon');

  // Combined Dual Joy-Con (L+R) — must be checked before single L / R
  if (
    id.includes('200e') ||
    /joy-?con.*(l\s*[+\/&]\s*r|dual|combined|grip)/i.test(gp.id) ||
    /joy-?con\s*\(l\/r\)/i.test(gp.id)
  ) {
    return 'joycon-dual';
  }

  // Single Joy-Con (L) — Product 2006
  if (
    (isNintendoVendor && id.includes('2006')) ||
    /joy-?con\s*\(?l\)?(?!\s*[+\/&]\s*r)/i.test(gp.id) ||
    /joy-?con\s+left/i.test(gp.id)
  ) {
    return 'joycon-l';
  }

  // Single Joy-Con (R) — Product 2007
  if (
    (isNintendoVendor && id.includes('2007')) ||
    /joy-?con\s*\(?r\)?/i.test(gp.id) ||
    /joy-?con\s+right/i.test(gp.id)
  ) {
    return 'joycon-r';
  }

  // Nintendo Switch Pro Controller (Product 2009) or third-party Switch-compatible controllers
  // (e.g. Lic Pro Controller, 8BitDo, GuliKit, Mobapad, PowerA, HORI, NYXI, Binbok)
  if (
    (isNintendoVendor && (id.includes('2009') || id.includes('pro'))) ||
    /switch\s*pro|pro\s*controller|lic\s*pro|8bitdo|gulikit|kingkong|mobapad|horipad|powera.*switch|nyxi|binbok|ns\s*pro/i.test(
      gp.id
    )
  ) {
    return 'switch-pro';
  }

  // Xbox (Vendor 045e) — check before PlayStation's generic "Wireless Controller" fallback
  if (
    id.includes('045e') ||
    id.includes('xbox') ||
    id.includes('xinput') ||
    id.includes('microsoft')
  ) {
    return 'xbox';
  }

  // PlayStation DualSense / DualShock (Vendor 054c)
  if (
    id.includes('054c') ||
    id.includes('dualsense') ||
    id.includes('dualshock') ||
    id.includes('playstation') ||
    (id.includes('wireless controller') && !isNintendoVendor)
  ) {
    return 'playstation';
  }

  return 'generic';
}

/** Strips noisy "(STANDARD GAMEPAD Vendor: xxxx Product: xxxx)" suffixes from raw browser gamepad IDs. */
function cleanGenericId(rawId: string): string {
  const cleaned = rawId
    .replace(/\((standard gamepad|vendor:[^)]*|product:[^)]*|extended gamepad)\)/gi, '')
    .replace(/\bstandard gamepad\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Gamepad';
  return cleaned.length > 22 ? `${cleaned.slice(0, 21)}…` : cleaned;
}

export function getGamepadProfile(
  gp: Pick<Gamepad, 'id' | 'mapping' | 'buttons'>
): GamepadProfile {
  const kind = detectGamepadKind(gp);
  const isStandardMapping = gp.mapping === 'standard';

  switch (kind) {
    case 'switch-pro':
      return {
        kind,
        name: 'Switch Pro',
        shortName: 'Switch Pro',
        isSwitch: true,
        isSingleJoyCon: false,
        accentColor: '#e60012',
        isStandardMapping,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };

    case 'joycon-l':
      return {
        kind,
        name: 'Joy-Con (L)',
        shortName: 'Joy-Con L',
        isSwitch: true,
        isSingleJoyCon: true,
        accentColor: '#00c3e3', // Iconic Nintendo Neon Blue
        isStandardMapping,
        // Raw HID Joy-Con (L) held sideways (SL/SR rail on top) rotates 90 deg CCW -> -PI/2
        autoStickRotationRad: isStandardMapping ? 0 : -Math.PI / 2,
        // Single Joy-Con (L) has only a Minus (-) button, mapped to 8 or 9 depending on OS/browser
        menuButtons: [8, 9],
        confirmButtons: [0, 1, 8, 9],
      };

    case 'joycon-r':
      return {
        kind,
        name: 'Joy-Con (R)',
        shortName: 'Joy-Con R',
        isSwitch: true,
        isSingleJoyCon: true,
        accentColor: '#ff4554', // Iconic Nintendo Neon Red
        isStandardMapping,
        // Raw HID Joy-Con (R) held sideways (SL/SR rail on top) rotates 90 deg CW -> +PI/2
        autoStickRotationRad: isStandardMapping ? 0 : Math.PI / 2,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };

    case 'joycon-dual':
      return {
        kind,
        name: 'Joy-Con (L+R)',
        shortName: 'Joy-Con L+R',
        isSwitch: true,
        isSingleJoyCon: false,
        accentColor: '#00c3e3',
        isStandardMapping,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };

    case 'xbox':
      return {
        kind,
        name: 'Xbox Pad',
        shortName: 'Xbox',
        isSwitch: false,
        isSingleJoyCon: false,
        accentColor: '#22c55e',
        isStandardMapping,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };

    case 'playstation':
      return {
        kind,
        name: 'PlayStation',
        shortName: 'PS Pad',
        isSwitch: false,
        isSingleJoyCon: false,
        accentColor: '#60a5fa',
        isStandardMapping,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };

    case 'phone': {
      const m = gp.id.match(/Kitty-Phone \(([^)]+)\)/i);
      const friendly = m ? m[1].trim() : 'Phone';
      return {
        kind: 'phone',
        name: friendly,
        shortName: friendly.length > 10 ? `${friendly.slice(0, 9)}…` : friendly,
        isSwitch: false,
        isSingleJoyCon: false,
        accentColor: '#38bdf8',
        isStandardMapping: true,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [1, 9],
      };
    }

    default: {
      const label = cleanGenericId(gp.id);
      return {
        kind: 'generic',
        name: label,
        shortName: label.length > 12 ? `${label.slice(0, 11)}…` : label,
        isSwitch: false,
        isSingleJoyCon: false,
        accentColor: '#a78bfa',
        isStandardMapping,
        autoStickRotationRad: 0,
        menuButtons: [9],
        confirmButtons: [0, 1, 9],
      };
    }
  }
}

/**
 * Decodes an 8-way HID POV hat switch axis (commonly axis 9 on raw HID Switch Joy-Cons & Pro).
 * Valid values sit at -1 + k*(2/7) for k = 0..7 (N, NE, E, SE, S, SW, W, NW).
 * Neutral sits outside [-1.05, +1.05] (typically +1.2857 or +3.2857) or exact 0.0 when unused.
 */
export function decodeHidHatSwitch(hat: number | undefined): Vec2 | null {
  if (hat === undefined || Number.isNaN(hat)) return null;
  if (hat < -1.05 || hat > 1.05 || Math.abs(hat) < 0.02) return null;
  const octant = Math.round(((hat + 1) * 7) / 2);
  if (octant < 0 || octant > 7) return null;
  const angleFromNorth = (octant * Math.PI) / 4;
  return {
    x: Math.sin(angleFromNorth),
    y: -Math.cos(angleFromNorth),
  };
}

/** Rotates a 2D vector by `rad` radians (screen coords: +X right, +Y down). */
export function rotateVec2(v: Vec2, rad: number): Vec2 {
  if (Math.abs(rad) < 1e-4) return v;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: v.x * cos - v.y * sin,
    y: v.x * sin + v.y * cos,
  };
}

/**
 * Formats a gamepad button index using hardware-authentic Switch, Xbox, PlayStation,
 * or single sideways Joy-Con labels.
 */
export function formatButtonForKind(
  btn: number | null,
  kind: GamepadKind = 'switch-pro'
): FormattedGamepadButton {
  if (btn === null) {
    return { short: '—', label: 'Unbound', badgeStyle: 'default' };
  }

  if (kind === 'phone') {
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: 'B', label: 'B · Dash', badgeStyle: 'switch-b' },
      1: { short: 'A', label: 'A · Paw', badgeStyle: 'switch-a' },
      2: { short: 'Y', label: 'Y · Skill', badgeStyle: 'switch-y' },
      3: { short: 'X', label: 'X · Jump', badgeStyle: 'switch-x' },
      4: { short: 'L', label: 'L', badgeStyle: 'shoulder' },
      5: { short: 'R', label: 'R', badgeStyle: 'shoulder' },
      6: { short: 'ZL', label: 'ZL', badgeStyle: 'shoulder' },
      7: { short: 'ZR', label: 'ZR', badgeStyle: 'shoulder' },
      8: { short: '−', label: '− (Minus)', badgeStyle: 'system' },
      9: { short: '+', label: '+ (Pause)', badgeStyle: 'system' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  if (kind === 'switch-pro' || kind === 'joycon-dual') {
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: 'B', label: 'B (Bottom)', badgeStyle: 'switch-b' },
      1: { short: 'A', label: 'A (Right)', badgeStyle: 'switch-a' },
      2: { short: 'Y', label: 'Y (Left)', badgeStyle: 'switch-y' },
      3: { short: 'X', label: 'X (Top)', badgeStyle: 'switch-x' },
      4: { short: 'L', label: 'L', badgeStyle: 'shoulder' },
      5: { short: 'R', label: 'R', badgeStyle: 'shoulder' },
      6: { short: 'ZL', label: 'ZL', badgeStyle: 'shoulder' },
      7: { short: 'ZR', label: 'ZR', badgeStyle: 'shoulder' },
      8: { short: '−', label: '− (Minus)', badgeStyle: 'system' },
      9: { short: '+', label: '+ (Plus)', badgeStyle: 'system' },
      10: { short: 'LS', label: 'L-Stick Click', badgeStyle: 'system' },
      11: { short: 'RS', label: 'R-Stick Click', badgeStyle: 'system' },
      12: { short: 'D↑', label: 'D-Pad Up', badgeStyle: 'default' },
      13: { short: 'D↓', label: 'D-Pad Down', badgeStyle: 'default' },
      14: { short: 'D←', label: 'D-Pad Left', badgeStyle: 'default' },
      15: { short: 'D→', label: 'D-Pad Right', badgeStyle: 'default' },
      16: { short: '⌂', label: 'Home', badgeStyle: 'system' },
      17: { short: '▣', label: 'Capture', badgeStyle: 'system' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  if (kind === 'joycon-l') {
    // Sideways Joy-Con (L): 4 directional buttons sit under the right thumb. The printed arrows turn
    // with the controller (printed ▶ is on top and points up), so show each arrow as the player sees it.
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: '▼', label: '▼ (Bottom)', badgeStyle: 'joycon-dir' },
      1: { short: '▶', label: '▶ (Right)', badgeStyle: 'joycon-dir' },
      2: { short: '◀', label: '◀ (Left)', badgeStyle: 'joycon-dir' },
      3: { short: '▲', label: '▲ (Top)', badgeStyle: 'joycon-dir' },
      4: { short: 'SL', label: 'SL', badgeStyle: 'shoulder' },
      5: { short: 'SR', label: 'SR', badgeStyle: 'shoulder' },
      6: { short: 'ZL', label: 'ZL', badgeStyle: 'shoulder' },
      7: { short: 'L', label: 'L', badgeStyle: 'shoulder' },
      8: { short: '−', label: '− (Minus)', badgeStyle: 'system' },
      9: { short: '−', label: '− (Menu)', badgeStyle: 'system' },
      10: { short: 'LS', label: 'Stick Click', badgeStyle: 'system' },
      13: { short: '▣', label: 'Capture', badgeStyle: 'system' },
      14: { short: 'L', label: 'L', badgeStyle: 'shoulder' },
      15: { short: 'ZL', label: 'ZL', badgeStyle: 'shoulder' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  if (kind === 'joycon-r') {
    // Sideways Joy-Con (R): A=Bottom, X=Right, B=Left, Y=Top
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: 'A', label: 'A (Bottom)', badgeStyle: 'switch-a' },
      1: { short: 'X', label: 'X (Right)', badgeStyle: 'switch-x' },
      2: { short: 'B', label: 'B (Left)', badgeStyle: 'switch-b' },
      3: { short: 'Y', label: 'Y (Top)', badgeStyle: 'switch-y' },
      4: { short: 'SL', label: 'SL', badgeStyle: 'shoulder' },
      5: { short: 'SR', label: 'SR', badgeStyle: 'shoulder' },
      6: { short: 'R', label: 'R', badgeStyle: 'shoulder' },
      7: { short: 'ZR', label: 'ZR', badgeStyle: 'shoulder' },
      9: { short: '+', label: '+ (Plus)', badgeStyle: 'system' },
      10: { short: 'RS', label: 'Stick Click', badgeStyle: 'system' },
      11: { short: 'RS', label: 'Stick Click', badgeStyle: 'system' },
      12: { short: '⌂', label: 'Home', badgeStyle: 'system' },
      14: { short: 'R', label: 'R', badgeStyle: 'shoulder' },
      15: { short: 'ZR', label: 'ZR', badgeStyle: 'shoulder' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  if (kind === 'xbox') {
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: 'A', label: 'A', badgeStyle: 'switch-a' },
      1: { short: 'B', label: 'B', badgeStyle: 'switch-b' },
      2: { short: 'X', label: 'X', badgeStyle: 'switch-x' },
      3: { short: 'Y', label: 'Y', badgeStyle: 'switch-y' },
      4: { short: 'LB', label: 'LB', badgeStyle: 'shoulder' },
      5: { short: 'RB', label: 'RB', badgeStyle: 'shoulder' },
      6: { short: 'LT', label: 'LT', badgeStyle: 'shoulder' },
      7: { short: 'RT', label: 'RT', badgeStyle: 'shoulder' },
      8: { short: 'View', label: 'View', badgeStyle: 'system' },
      9: { short: 'Menu', label: 'Menu', badgeStyle: 'system' },
      10: { short: 'LS', label: 'L-Stick', badgeStyle: 'system' },
      11: { short: 'RS', label: 'R-Stick', badgeStyle: 'system' },
      12: { short: 'D↑', label: 'D-Up', badgeStyle: 'default' },
      13: { short: 'D↓', label: 'D-Down', badgeStyle: 'default' },
      14: { short: 'D←', label: 'D-Left', badgeStyle: 'default' },
      15: { short: 'D→', label: 'D-Right', badgeStyle: 'default' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  if (kind === 'playstation') {
    const map: Record<number, FormattedGamepadButton> = {
      0: { short: '✕', label: 'Cross (✕)', badgeStyle: 'switch-x' },
      1: { short: '○', label: 'Circle (○)', badgeStyle: 'switch-b' },
      2: { short: '□', label: 'Square (□)', badgeStyle: 'switch-y' },
      3: { short: '△', label: 'Triangle (△)', badgeStyle: 'switch-a' },
      4: { short: 'L1', label: 'L1', badgeStyle: 'shoulder' },
      5: { short: 'R1', label: 'R1', badgeStyle: 'shoulder' },
      6: { short: 'L2', label: 'L2', badgeStyle: 'shoulder' },
      7: { short: 'R2', label: 'R2', badgeStyle: 'shoulder' },
      8: { short: 'Share', label: 'Share', badgeStyle: 'system' },
      9: { short: 'Opt', label: 'Options', badgeStyle: 'system' },
      10: { short: 'L3', label: 'L3', badgeStyle: 'system' },
      11: { short: 'R3', label: 'R3', badgeStyle: 'system' },
      12: { short: 'D↑', label: 'D-Up', badgeStyle: 'default' },
      13: { short: 'D↓', label: 'D-Down', badgeStyle: 'default' },
      14: { short: 'D←', label: 'D-Left', badgeStyle: 'default' },
      15: { short: 'D→', label: 'D-Right', badgeStyle: 'default' },
    };
    return map[btn] ?? { short: `B${btn}`, label: `Button ${btn}`, badgeStyle: 'default' };
  }

  const generic: Record<number, FormattedGamepadButton> = {
    0: { short: 'B0', label: 'Btn 0 (Bottom)', badgeStyle: 'default' },
    1: { short: 'B1', label: 'Btn 1 (Right)', badgeStyle: 'default' },
    2: { short: 'B2', label: 'Btn 2 (Left)', badgeStyle: 'default' },
    3: { short: 'B3', label: 'Btn 3 (Top)', badgeStyle: 'default' },
    4: { short: 'L1', label: 'Btn 4 (L / SL)', badgeStyle: 'shoulder' },
    5: { short: 'R1', label: 'Btn 5 (R / SR)', badgeStyle: 'shoulder' },
    6: { short: 'L2', label: 'Btn 6 (ZL / LT)', badgeStyle: 'shoulder' },
    7: { short: 'R2', label: 'Btn 7 (ZR / RT)', badgeStyle: 'shoulder' },
    8: { short: 'Sel', label: 'Btn 8 (− / Select)', badgeStyle: 'system' },
    9: { short: 'Start', label: 'Btn 9 (+ / Start)', badgeStyle: 'system' },
    10: { short: 'LS', label: 'L-Stick', badgeStyle: 'system' },
    11: { short: 'RS', label: 'R-Stick', badgeStyle: 'system' },
    12: { short: 'D↑', label: 'D-Up', badgeStyle: 'default' },
    13: { short: 'D↓', label: 'D-Down', badgeStyle: 'default' },
    14: { short: 'D←', label: 'D-Left', badgeStyle: 'default' },
    15: { short: 'D→', label: 'D-Right', badgeStyle: 'default' },
  };
  return generic[btn] ?? { short: `B${btn}`, label: `Btn ${btn}`, badgeStyle: 'default' };
}

/** Triggers a brief haptic buzz on controllers that expose the Web Gamepad vibrationActuator. */
export function rumbleGamepad(
  gp: Gamepad | null | undefined,
  durationMs = 110,
  strong = 0.25,
  weak = 0.45
): boolean {
  if (!gp || !gp.connected) return false;
  const actuator = (
    gp as Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: string,
          params: {
            startDelay: number;
            duration: number;
            strongMagnitude: number;
            weakMagnitude: number;
          }
        ) => Promise<string>;
      };
    }
  ).vibrationActuator;
  if (!actuator?.playEffect) return false;
  try {
    void actuator.playEffect('dual-rumble', {
      startDelay: 0,
      duration: durationMs,
      strongMagnitude: strong,
      weakMagnitude: weak,
    });
    return true;
  } catch {
    return false;
  }
}

/** Returns crisp inline SVG artwork representing a keyboard or specific controller hardware. */
export function renderDeviceSvg(
  kind: GamepadKind | 'keyboard-wasd' | 'keyboard-arrows',
  size = 28
): string {
  const s = `width="${size}" height="${size}" viewBox="0 0 36 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"`;

  if (kind === 'keyboard-wasd' || kind === 'keyboard-arrows') {
    const isWasd = kind === 'keyboard-wasd';
    const hi = isWasd ? '#ffd166' : '#7dd3fc';
    return `<svg ${s}>
      <rect x="2" y="4" width="32" height="20" rx="4" fill="#1e293b" stroke="currentColor" stroke-width="1.6"/>
      <rect x="5.5" y="7.5" width="4" height="3.5" rx="0.9" fill="${isWasd ? hi : '#475569'}"/>
      <rect x="10.5" y="7.5" width="4" height="3.5" rx="0.9" fill="#475569"/>
      <rect x="15.5" y="7.5" width="4" height="3.5" rx="0.9" fill="#475569"/>
      <rect x="20.5" y="7.5" width="4" height="3.5" rx="0.9" fill="#475569"/>
      <rect x="25.5" y="7.5" width="5" height="3.5" rx="0.9" fill="#475569"/>
      <rect x="5" y="12.5" width="3.5" height="3.5" rx="0.9" fill="${isWasd ? hi : '#475569'}"/>
      <rect x="9.5" y="12.5" width="3.5" height="3.5" rx="0.9" fill="${isWasd ? hi : '#475569'}"/>
      <rect x="14" y="12.5" width="3.5" height="3.5" rx="0.9" fill="${isWasd ? hi : '#475569'}"/>
      <rect x="18.5" y="12.5" width="4" height="3.5" rx="0.9" fill="#475569"/>
      <rect x="26" y="12.5" width="4" height="3.5" rx="0.9" fill="${!isWasd ? hi : '#475569'}"/>
      <rect x="9.5" y="17.5" width="11.5" height="3.2" rx="0.9" fill="#64748b"/>
      <rect x="22" y="17.5" width="3.2" height="3.2" rx="0.8" fill="${!isWasd ? hi : '#475569'}"/>
      <rect x="26" y="17.5" width="3.2" height="3.2" rx="0.8" fill="${!isWasd ? hi : '#475569'}"/>
      <rect x="30" y="17.5" width="3.2" height="3.2" rx="0.8" fill="${!isWasd ? hi : '#475569'}"/>
    </svg>`;
  }

  if (kind === 'joycon-l') {
    // Sideways single Joy-Con (L) in Neon Blue with SL/SR rail on top, stick left, 4 buttons right
    return `<svg ${s}>
      <rect x="7" y="4.5" width="6" height="2" rx="1" fill="#64748b"/>
      <rect x="23" y="4.5" width="6" height="2" rx="1" fill="#64748b"/>
      <rect x="3" y="6.5" width="30" height="15" rx="7.5" fill="#00c3e3" stroke="#7ce8ff" stroke-width="1.3"/>
      <circle cx="11.5" cy="14" r="3.6" fill="#111827" stroke="#334155" stroke-width="1.2"/>
      <circle cx="11.5" cy="14" r="1.4" fill="#334155"/>
      <circle cx="24.5" cy="10.8" r="1.45" fill="#0f172a"/>
      <circle cx="24.5" cy="17.2" r="1.45" fill="#0f172a"/>
      <circle cx="21.3" cy="14" r="1.45" fill="#0f172a"/>
      <circle cx="27.7" cy="14" r="1.45" fill="#0f172a"/>
      <rect x="16.5" y="10.2" width="2.4" height="1.1" rx="0.5" fill="#0f172a"/>
    </svg>`;
  }

  if (kind === 'joycon-r') {
    // Sideways single Joy-Con (R) in Neon Red with SL/SR rail on top, stick left, 4 buttons right
    return `<svg ${s}>
      <rect x="7" y="4.5" width="6" height="2" rx="1" fill="#64748b"/>
      <rect x="23" y="4.5" width="6" height="2" rx="1" fill="#64748b"/>
      <rect x="3" y="6.5" width="30" height="15" rx="7.5" fill="#ff4554" stroke="#ff949e" stroke-width="1.3"/>
      <circle cx="11.5" cy="14" r="3.6" fill="#111827" stroke="#334155" stroke-width="1.2"/>
      <circle cx="11.5" cy="14" r="1.4" fill="#334155"/>
      <circle cx="24.5" cy="10.8" r="1.45" fill="#0f172a"/>
      <circle cx="24.5" cy="17.2" r="1.45" fill="#0f172a"/>
      <circle cx="21.3" cy="14" r="1.45" fill="#0f172a"/>
      <circle cx="27.7" cy="14" r="1.45" fill="#0f172a"/>
      <path d="M17.7 9.6v2.6M16.4 10.9h2.6" stroke="#0f172a" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`;
  }

  if (kind === 'joycon-dual') {
    // Paired Neon Blue (L) + Grip + Neon Red (R)
    return `<svg ${s}>
      <rect x="11" y="5" width="14" height="18" rx="3" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>
      <path d="M4 11C4 7.7 6.7 5 10 5h2v18h-2C6.7 23 4 20.3 4 17V11Z" fill="#00c3e3"/>
      <path d="M24 5h2c3.3 0 6 2.7 6 6v6c0 3.3-2.7 6-6 6h-2V5Z" fill="#ff4554"/>
      <circle cx="8" cy="11" r="2" fill="#0f172a"/>
      <circle cx="8" cy="17" r="1.2" fill="#0f172a"/>
      <circle cx="28" cy="11" r="1.2" fill="#0f172a"/>
      <circle cx="28" cy="17" r="2" fill="#0f172a"/>
      <circle cx="16" cy="10" r="1" fill="#94a3b8"/>
      <circle cx="20" cy="10" r="1" fill="#94a3b8"/>
    </svg>`;
  }

  if (kind === 'switch-pro') {
    // Nintendo Switch Pro Controller silhouette with red shoulder accents & offset sticks
    return `<svg ${s}>
      <path d="M9.5 6.5h17c2.4 0 4.3 1.7 4.9 4.1l1.5 7.4c.6 2.9-1.4 5.5-4.1 5.5-1.5 0-2.7-.8-3.6-2.1l-1.5-2.2H12.3l-1.5 2.2c-.9 1.3-2.1 2.1-3.6 2.1-2.7 0-4.7-2.6-4.1-5.5l1.5-7.4c.6-2.4 2.5-4.1 4.9-4.1Z" fill="#232938" stroke="#cbd5e1" stroke-width="1.4"/>
      <rect x="8.5" y="4.2" width="5.5" height="2" rx="1" fill="#e60012"/>
      <rect x="22" y="4.2" width="5.5" height="2" rx="1" fill="#e60012"/>
      <circle cx="10.5" cy="11.8" r="2.6" fill="#0f172a" stroke="#64748b" stroke-width="1"/>
      <path d="M14.3 14.5v3.2M12.7 16.1h3.2" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="22" cy="16" r="2.2" fill="#0f172a" stroke="#64748b" stroke-width="1"/>
      <circle cx="26" cy="9.7" r="1.15" fill="#f8fafc"/>
      <circle cx="28.3" cy="11.8" r="1.15" fill="#ff5964"/>
      <circle cx="26" cy="13.9" r="1.15" fill="#ffd166"/>
      <circle cx="23.7" cy="11.8" r="1.15" fill="#35a7ff"/>
    </svg>`;
  }

  if (kind === 'phone') {
    // Landscape phone controller icon with left virtual stick + right 4-button diamond
    return `<svg ${s}>
      <rect x="2.5" y="5" width="31" height="18" rx="4" fill="#131c2e" stroke="#38bdf8" stroke-width="1.5"/>
      <rect x="4.5" y="7" width="27" height="14" rx="2.2" fill="#0f172a"/>
      <circle cx="11.5" cy="14" r="4" fill="#1e293b" stroke="#38bdf8" stroke-width="1.2"/>
      <circle cx="11.5" cy="14" r="1.8" fill="#7dd3fc"/>
      <circle cx="24.5" cy="10.8" r="1.4" fill="#ffd166"/>
      <circle cx="27.4" cy="14" r="1.55" fill="#ff5964"/>
      <circle cx="24.5" cy="17.2" r="1.4" fill="#4ade80"/>
      <circle cx="21.6" cy="14" r="1.4" fill="#c084fc"/>
      <rect x="16.2" y="8.2" width="3.6" height="1.2" rx="0.6" fill="#64748b"/>
    </svg>`;
  }

  // Xbox / PlayStation / Generic controller silhouette
  const accent = kind === 'xbox' ? '#22c55e' : kind === 'playstation' ? '#60a5fa' : '#a78bfa';
  return `<svg ${s}>
    <path d="M9.5 7h17c2.4 0 4.3 1.7 4.9 4.1l1.5 7.2c.6 2.8-1.4 5.2-4 5.2-1.5 0-2.7-.8-3.6-2.1l-1.5-2.1H12.2l-1.5 2.1c-.9 1.3-2.1 2.1-3.6 2.1-2.6 0-4.6-2.4-4-5.2l1.5-7.2C5.2 8.7 7.1 7 9.5 7Z" fill="#1e293b" stroke="${accent}" stroke-width="1.4"/>
    <path d="M11 11.4v3.6M9.2 13.2h3.6" stroke="#cbd5e1" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="25.5" cy="11" r="1.15" fill="#cbd5e1"/>
    <circle cx="27.7" cy="13.2" r="1.15" fill="${accent}"/>
    <circle cx="25.5" cy="15.4" r="1.15" fill="#cbd5e1"/>
    <circle cx="23.3" cy="13.2" r="1.15" fill="#cbd5e1"/>
    <circle cx="18" cy="12" r="1.3" fill="${accent}"/>
  </svg>`;
}
