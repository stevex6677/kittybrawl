/**
 * Shared protocol constants & types for LAN Phone Controllers (`/__ws/controller`).
 *
 * Button bit positions match W3C Standard Gamepad button indices so virtual phone
 * pads plug directly into InputManager, MenuNavigator, and GamepadProfiles:
 *   0 = Dash / B (Back)
 *   1 = Melee / A (Confirm, hold = lick/eat/heal)
 *   2 = Special / Y (Toy Spring tap, hold = Cat Skill)
 *   3 = Jump / X
 *   9 = Menu / Pause (+)
 */
export const PHONE_WS_PATH = '/__ws/controller';
export const PHONE_LAN_INFO_PATH = '/__api/lan-info';

export const PHONE_BTN_DASH = 1 << 0;
export const PHONE_BTN_MELEE = 1 << 1;
export const PHONE_BTN_DART = 1 << 2;
export const PHONE_BTN_JUMP = 1 << 3;
export const PHONE_BTN_MENU = 1 << 9;

export const PHONE_VIRTUAL_INDEX_BASE = 200;

export interface PhoneInputState {
  stickX: number;
  stickY: number;
  buttons: number;
  seq: number;
}

export interface PhoneSnapshotEntry {
  clientId: string;
  slot: number;
  name: string;
  state: PhoneInputState;
}

export interface LanInfoResponse {
  addresses: string[];
  preferredAddress: string;
  port: number;
  controllerUrl: string;
  qrSvg: string;
  connectedPhones: number;
  maxPlayers: number;
}

export interface PhoneFeedbackPayload {
  type: 'feedback';
  clientId: string;
  playerId: number | null;
  playerLabel: string;
  color: string;
  breedName: string;
  hp: number;
  maxHp: number;
  skillMeter: number;
  skillReady: boolean;
  alive: boolean;
  phase: 'lobby' | 'playing' | 'results' | 'waiting';
}

export interface PhoneRumblePayload {
  type: 'rumble';
  clientId: string;
  durationMs: number;
  weak: number;
  strong: number;
}
