import type { PeerOptions } from 'peerjs';

/**
 * Shared protocol constants & types for Phone Controllers.
 *
 * Transport is a direct WebRTC DataChannel (PeerJS) between the game page (host)
 * and each phone, so the site can be deployed as pure static files. The public
 * PeerJS broker is only used for the initial handshake; gameplay traffic flows
 * peer-to-peer over the local network.
 *
 * Button bit positions match W3C Standard Gamepad button indices so virtual phone
 * pads plug directly into InputManager, MenuNavigator, and GamepadProfiles:
 *   0 = Dash / B (Back)
 *   1 = Melee / A (Confirm, hold = lick/eat/heal)
 *   2 = Toy Spring / Y (hold to aim)
 *   3 = Jump / X (hold for Cat Skill)
 *   9 = Menu / Pause (+)
 */

/** Query param on controller.html carrying the host's room code. */
export const PHONE_ROOM_PARAM = 'room';

const HOST_PEER_PREFIX = 'kittybrawl-v1-';

export function hostPeerIdForRoom(room: string): string {
  return `${HOST_PEER_PREFIX}${room}`;
}

/** Shared PeerJS options for host + phones (public PeerJS cloud broker + default STUN/TURN). */
export const PHONE_PEER_OPTIONS: PeerOptions = {
  debug: 0,
};

/** DataConnection options used by phones when dialing the host. */
export const PHONE_CONN_OPTIONS = {
  serialization: 'json',
  // Unordered (but still retransmitted) channel: no head-of-line blocking on
  // lossy Wi-Fi. Stale input states are discarded on the host by `seq`.
  reliable: false,
} as const;

/** Phone sends `ping` every PHONE_PING_INTERVAL_MS; either side drops the link after PHONE_LINK_TIMEOUT_MS of silence. */
export const PHONE_PING_INTERVAL_MS = 2000;
export const PHONE_LINK_TIMEOUT_MS = 8000;

/** Metadata a phone attaches when opening its DataConnection. */
export interface PhoneConnectMetadata {
  clientId: string;
  name?: string;
}

export const PHONE_BTN_DASH = 1 << 0;
export const PHONE_BTN_MELEE = 1 << 1;
export const PHONE_BTN_DART = 1 << 2;
export const PHONE_BTN_JUMP = 1 << 3;
/** Shoulder / trigger / system buttons use the same bit = W3C standard gamepad index as a Switch Pro pad. */
export const PHONE_BTN_L = 1 << 4;
export const PHONE_BTN_R = 1 << 5;
export const PHONE_BTN_ZL = 1 << 6;
export const PHONE_BTN_ZR = 1 << 7;
export const PHONE_BTN_MINUS = 1 << 8;
/** `+` button (pause / start), same bit as the old Menu button */
export const PHONE_BTN_MENU = 1 << 9;
export const PHONE_BTN_PLUS = PHONE_BTN_MENU;

export const PHONE_VIRTUAL_INDEX_BASE = 200;

export interface PhoneInputState {
  stickX: number;
  stickY: number;
  buttons: number;
  seq: number;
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
  water?: number;
  waterReady?: boolean;
  snowballs?: number;
  snowPack?: boolean;
  dryerSeconds?: number;
  waterParkSeat?: 'driver' | 'gunner' | 'dock';
  canDisembark?: boolean;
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
