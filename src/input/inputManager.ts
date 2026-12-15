import {
  GamepadBindings,
  InputDeviceSelection,
  InputSettingsBundle,
  KeyboardBindings,
  KeyboardPresetId,
  MAX_PLAYERS,
  PlayerBindings,
  PlayerControlFrame,
  PlayerId,
  StickRotationMode,
  Vec2,
} from '../types';
import { loadInputBundle, resetInputBundle, saveInputBundle } from '../config';
import {
  decodeHidHatSwitch,
  detectGamepadKind,
  formatButtonForKind,
  FormattedGamepadButton,
  GamepadKind,
  GamepadProfile,
  getGamepadProfile,
  getMenuNavButtons,
  MenuNavButtons,
  rotateVec2,
  rumbleGamepad,
} from './gamepadProfiles';
import { PhoneControllerBridge } from './phoneBridge';
import { PhoneFeedbackPayload } from './phoneProtocol';
import { isWebHidSupported, SwitchWebHidBridge } from './switchWebHid';

export type RebindCapture =
  | { source: 'keyboard'; code: string }
  | { source: 'gamepad'; gamepadIndex: number; buttonIndex: number };

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  profile: GamepadProfile;
  /** Friendly unique name (e.g. "Switch Pro", or "Switch Pro #2" when duplicates exist). */
  displayName: string;
  /** Compact name for player cards (e.g. "Joy-Con L", "Switch Pro"). */
  shortName: string;
  buttonsPressed: number[];
  /** Raw unrotated stick/hat vector. */
  stick: Vec2;
  /** True when any button is held or stick is deflected past deadzone. */
  isActive: boolean;
  /** True when the browser exposes a vibrationActuator for haptic identify. */
  canRumble: boolean;
}

/** One controller's state as seen by menu navigation (direction already rotated for sideways Joy-Cons). */
export interface MenuPadState {
  index: number;
  kind: GamepadKind;
  /** Stick / hat / D-pad direction; x and y are each in -1..1 (screen space, +y = down). */
  dir: Vec2;
  /** Right stick vertical axis for scrolling (0 when the pad has none). */
  scroll: number;
  buttons: boolean[];
  nav: MenuNavButtons;
}

export interface PlayerDeviceSummary {
  kind: 'keyboard' | 'gamepad' | 'unassigned';
  preset?: KeyboardPresetId;
  gamepadIndex?: number;
  gamepadKind?: GamepadKind;
  svgKind: GamepadKind | 'keyboard-wasd' | 'keyboard-arrows';
  label: string;
  shortLabel: string;
  connected: boolean;
  accentColor: string;
}

export interface HardwareNoticeEvent {
  type: 'connected' | 'disconnected' | 'reconnected';
  name: string;
  kind: GamepadKind;
  gamepadIndex: number;
  assignedTo?: PlayerId;
}

const STICK_DEADZONE = 0.26;
const BUTTON_PRESS_THRESHOLD = 0.45;
const ALL_PLAYER_IDS: readonly PlayerId[] = Array.from({ length: MAX_PLAYERS }, (_, i) => i);

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    Space: 'Space',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
    Enter: 'Enter',
    Backspace: 'Bksp',
    Tab: 'Tab',
  };
  return map[code] ?? code;
}

export function formatGamepadButton(
  btn: number | null,
  kind: GamepadKind = 'switch-pro'
): string {
  return formatButtonForKind(btn, kind).label;
}

export function formatGamepadButtonSpec(
  btn: number | null,
  kind: GamepadKind = 'switch-pro'
): FormattedGamepadButton {
  return formatButtonForKind(btn, kind);
}

function devicesEqual(a: InputDeviceSelection, b: InputDeviceSelection): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'unassigned') return true;
  if (a.kind === 'keyboard' && b.kind === 'keyboard') return a.preset === b.preset;
  if (a.kind === 'gamepad' && b.kind === 'gamepad') return a.gamepadIndex === b.gamepadIndex;
  return false;
}

function extractVidPid(id: string): string | null {
  const vp = id.match(/vendor:\s*([0-9a-f]{4}).*?product:\s*([0-9a-f]{4})/i);
  if (vp) return `${vp[1].toLowerCase()}:${vp[2].toLowerCase()}`;
  const dash = id.match(/^([0-9a-f]{4})[-:]([0-9a-f]{4})\b/i);
  if (dash) return `${dash[1].toLowerCase()}:${dash[2].toLowerCase()}`;
  return null;
}

function normalizePadName(id: string): string {
  return id
    .replace(/^[0-9a-f]{4}[-:][0-9a-f]{4}[-:\s]*/i, '')
    .replace(/\((standard gamepad|extended gamepad|webhid)[^)]*\)/gi, '')
    .replace(/\((vendor:|product:)[^)]*\)/gi, '')
    .replace(/\b(standard gamepad|extended gamepad)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const OFFICIAL_PRO_NAMES = new Set([
  'pro controller',
  'switch pro controller',
  'nintendo switch pro controller',
]);

function isSamePhysicalGamepad(nativePad: Gamepad, hidPad: Gamepad): boolean {
  const nKind = detectGamepadKind(nativePad);
  const hKind = detectGamepadKind(hidPad);
  if (nKind !== hKind) return false;

  const nVp = extractVidPid(nativePad.id);
  const hVp = extractVidPid(hidPad.id);
  if (nVp && hVp && nVp !== hVp) return false;

  const nName = normalizePadName(nativePad.id);
  const hName = normalizePadName(hidPad.id);
  if (nName && hName && nName === hName) return true;

  if (nVp === '057e:2009' && hVp === '057e:2009') {
    return OFFICIAL_PRO_NAMES.has(nName) && OFFICIAL_PRO_NAMES.has(hName);
  }
  if ((hKind === 'joycon-l' || hKind === 'joycon-r') && nVp && nVp === hVp) {
    return true;
  }
  return false;
}

function applyRadialDeadzone(raw: Vec2, deadzone = STICK_DEADZONE): Vec2 {
  const mag = Math.hypot(raw.x, raw.y);
  if (mag < deadzone) return { x: 0, y: 0 };
  const clamped = Math.min(1, mag);
  const scaled = (clamped - deadzone) / (1 - deadzone);
  return {
    x: (raw.x / mag) * scaled,
    y: (raw.y / mag) * scaled,
  };
}

export class InputManager {
  private bundle: InputSettingsBundle;
  private heldKeys = new Set<string>();
  private keyTapCounts = new Map<string, number>();
  private prevGamepadButtons = new Map<number, boolean[]>();
  private prevMenuButton = new Map<number, boolean>();
  /** Tracks last known connected pads so polling also notices connects/disconnects if events don't fire. */
  private knownPadIds = new Map<number, { id: string; name: string; kind: GamepadKind }>();

  private captureCallback: ((capture: RebindCapture) => void) | null = null;
  private stickCalibrateCallback:
    | ((gamepadIndex: number, rawStick: Vec2) => void)
    | null = null;
  private cancelCallback: (() => void) | null = null;

  private changeListeners = new Set<() => void>();
  private hardwareListeners = new Set<(ev: HardwareNoticeEvent) => void>();
  private readonly webHid = new SwitchWebHidBridge();
  private readonly phoneBridge = new PhoneControllerBridge();
  /** How many player slots are currently active (1..10); synced from lobby/engine. */
  private activeSlotCount = 2;
  private gamepadRouter: (() => void) | null = null;

  /**
   * Optional hook for camera/gesture input provider.
   * When set and returning a non-null frame, merges seamlessly with controller/keyboard.
   */
  private externalGestureProvider:
    | ((playerId: PlayerId) => PlayerControlFrame | null)
    | null = null;

  private externalConfirmProvider: (() => boolean) | null = null;

  public inputBlocked = false;

  constructor() {
    this.bundle = loadInputBundle();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    this.webHid.onChange(() => {
      this.syncKnownPads(this.rawGamepads());
      this.emitChange();
    });
    this.phoneBridge.onChange(() => {
      this.syncKnownPads(this.rawGamepads());
      this.emitChange();
    });
    // Apply controller-first priority immediately if any native pads are already connected at boot
    this.syncKnownPads(this.rawGamepads());
  }

  public getPhoneBridge(): PhoneControllerBridge {
    return this.phoneBridge;
  }

  public getConnectedPhoneCount(): number {
    return this.phoneBridge.getPhoneCount();
  }

  /** A temporary roster can route hot-plugged pads before the first input frame. */
  public setGamepadRouter(route: (() => void) | null): void {
    this.gamepadRouter = route;
    route?.();
  }

  public setActiveSlotCount(count: number): void {
    const clamped = Math.max(1, Math.min(MAX_PLAYERS, Math.round(count)));
    if (this.activeSlotCount === clamped) return;
    this.activeSlotCount = clamped;
    if (!this.gamepadRouter) this.autoAssignAllConnectedPads(this.rawGamepads());
    this.emitChange();
  }

  public getActiveSlotCount(): number {
    return this.activeSlotCount;
  }

  public sendPhoneFeedback(
    playerId: PlayerId,
    feedback: Omit<PhoneFeedbackPayload, 'type' | 'clientId'>
  ): void {
    const dev = this.bundle.players[playerId]?.device;
    if (!dev || dev.kind !== 'gamepad') return;
    this.phoneBridge.sendFeedback(dev.gamepadIndex, feedback);
  }

  public isWebHidSupported(): boolean {
    return isWebHidSupported();
  }

  /**
   * Opens the browser's WebHID Bluetooth/USB picker to connect Nintendo Switch or
   * third-party Switch controllers (like Lic Pro Controller) that macOS/Gamepad API hide.
   */
  public async pairSwitchController(assignToPlayer?: PlayerId): Promise<number[]> {
    const indices = await this.webHid.requestPairController();
    this.syncKnownPads(this.rawGamepads());
    if (indices.length > 0 && assignToPlayer !== undefined) {
      this.assignDevice(assignToPlayer, { kind: 'gamepad', gamepadIndex: indices[0] });
    } else if (indices.length > 0) {
      this.buzzGamepad(indices[0]);
      this.emitChange();
    }
    return indices;
  }

  public onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  public onHardwareEvent(listener: (ev: HardwareNoticeEvent) => void): () => void {
    this.hardwareListeners.add(listener);
    return () => this.hardwareListeners.delete(listener);
  }

  private emitChange(): void {
    for (const fn of this.changeListeners) fn();
  }

  private emitHardwareEvent(ev: HardwareNoticeEvent): void {
    for (const fn of this.hardwareListeners) fn(ev);
  }

  private onGamepadConnected = (e: GamepadEvent): void => {
    this.handlePadConnected(e.gamepad);
  };

  private onGamepadDisconnected = (e: GamepadEvent): void => {
    this.handlePadDisconnected(e.gamepad.index, e.gamepad);
  };

  private handlePadConnected(gp: Gamepad): void {
    const profile = getGamepadProfile(gp);
    const alreadyKnown = this.knownPadIds.has(gp.index);
    this.knownPadIds.set(gp.index, { id: gp.id, name: profile.name, kind: profile.kind });

    const { assignedTo, wasReconnected } = this.assignConnectedPad(gp, profile);
    if (!alreadyKnown) {
      this.emitHardwareEvent({
        type: wasReconnected ? 'reconnected' : 'connected',
        name: profile.name,
        kind: profile.kind,
        gamepadIndex: gp.index,
        assignedTo,
      });
    }
    this.emitChange();
  }

  private assignConnectedPad(gp: Gamepad, profile: GamepadProfile) {
    if (this.gamepadRouter) {
      const device: InputDeviceSelection = { kind: 'gamepad', gamepadIndex: gp.index };
      const previousOwner = this.getDeviceOwner(device);
      this.gamepadRouter();
      const owner = this.getDeviceOwner(device);
      const assignedTo = owner !== null && owner < this.activeSlotCount ? owner : undefined;
      return { assignedTo, wasReconnected: assignedTo === previousOwner };
    }

    const pads = this.rawGamepads();

    // 1. Re-attach if a player had previously used this exact controller (by index or hardware ID)
    let assignedTo: PlayerId | undefined;
    let wasReconnected = false;
    for (const pid of ALL_PLAYER_IDS) {
      const dev = this.bundle.players[pid].device;
      if (dev.kind !== 'gamepad') continue;
      if (dev.gamepadIndex === gp.index) {
        dev.preferredId = gp.id;
        dev.preferredName = profile.name;
        this.bundle.players[pid].gamepad.gamepadIndex = gp.index;
        assignedTo = pid;
        wasReconnected = true;
        break;
      }
      const oldSlotConnected = Boolean(this.findPadByIndex(pads, dev.gamepadIndex)?.connected);
      if (!oldSlotConnected && dev.preferredId && dev.preferredId === gp.id) {
        const ownedByOther = ALL_PLAYER_IDS.some((otherPid) => {
          if (otherPid === pid) return false;
          const otherDev = this.bundle.players[otherPid].device;
          return otherDev.kind === 'gamepad' && otherDev.gamepadIndex === gp.index;
        });
        if (!ownedByOther) {
          dev.gamepadIndex = gp.index;
          dev.preferredName = profile.name;
          this.bundle.players[pid].gamepad.gamepadIndex = gp.index;
          assignedTo = pid;
          wasReconnected = true;
          saveInputBundle(this.bundle);
          break;
        }
      }
    }

    // 2. Controller-first priority: if no player owns this controller yet, automatically assign it
    // to the first eligible player slot (P1..P10) who is on unpinned Keyboard, unassigned, or offline.
    if (assignedTo === undefined) {
      const autoPid = this.autoAssignPadToOpenSlot(gp, pads);
      if (autoPid !== undefined) {
        assignedTo = autoPid;
      }
    }

    return { assignedTo, wasReconnected };
  }

  /**
   * Assigns an unclaimed connected controller to the first eligible player slot (P1 -> P10):
   * prefers players on unpinned Keyboard, unassigned slots, or offline controllers.
   */
  private autoAssignPadToOpenSlot(
    gp: Gamepad,
    pads: readonly Gamepad[]
  ): PlayerId | undefined {
    // Already owned by a player?
    for (const pid of ALL_PLAYER_IDS) {
      const dev = this.bundle.players[pid].device;
      if (dev.kind === 'gamepad' && dev.gamepadIndex === gp.index) return undefined;
    }

    const profile = getGamepadProfile(gp);
    for (const pid of ALL_PLAYER_IDS) {
      const player = this.bundle.players[pid];
      const dev = player.device;
      const eligible =
        dev.kind === 'unassigned' ||
        (dev.kind === 'keyboard' && !player.keyboardPinned) ||
        (dev.kind === 'gamepad' && !this.findPadByIndex(pads, dev.gamepadIndex)?.connected);

      if (eligible) {
        this.applyDeviceDirect(pid, {
          kind: 'gamepad',
          gamepadIndex: gp.index,
          preferredId: gp.id,
          preferredName: profile.name,
        });
        player.keyboardPinned = false;
        saveInputBundle(this.bundle);
        return pid;
      }
    }
    return undefined;
  }

  /** Ensures any unassigned connected controllers fill open P1/P2 slots in controller-first order. */
  private autoAssignAllConnectedPads(pads: readonly Gamepad[]): boolean {
    let changed = false;
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      if (this.autoAssignPadToOpenSlot(gp, pads) !== undefined) {
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Packs connected gamepads into the lowest available player slots (P1..Pn), closing gaps left
   * behind by offline controllers, unassigned slots, or unpinned keyboards from earlier sessions.
   */
  public compactConnectedGamepads(): boolean {
    const pads = this.rawGamepads();
    this.syncKnownPads(pads);
    let changed = this.autoAssignAllConnectedPads(pads);

    for (const pid of ALL_PLAYER_IDS) {
      const player = this.bundle.players[pid];
      const dev = player.device;
      if (dev.kind !== 'gamepad') continue;
      const live = this.findPadByIndex(pads, dev.gamepadIndex);
      if (!live || !live.connected) continue;

      for (let targetPid = 0; targetPid < pid; targetPid++) {
        const target = this.bundle.players[targetPid];
        const tDev = target.device;
        const targetOpen =
          tDev.kind === 'unassigned' ||
          (tDev.kind === 'keyboard' && !target.keyboardPinned) ||
          (tDev.kind === 'gamepad' && !this.findPadByIndex(pads, tDev.gamepadIndex)?.connected);

        if (!targetOpen) continue;

        const movedDev = structuredClone(dev);
        this.applyDeviceDirect(targetPid, movedDev);
        target.keyboardPinned = false;
        this.applyDeviceDirect(pid, { kind: 'unassigned' });
        player.keyboardPinned = false;
        changed = true;
        break;
      }
    }

    if (changed) {
      saveInputBundle(this.bundle);
      this.emitChange();
    }
    return changed;
  }

  private handlePadDisconnected(index: number, gp?: Gamepad): void {
    const prev = this.knownPadIds.get(index);
    const profile = gp ? getGamepadProfile(gp) : null;
    const name = prev?.name ?? profile?.name ?? `Pad #${index + 1}`;
    const kind: GamepadKind = prev?.kind ?? profile?.kind ?? 'generic';
    this.knownPadIds.delete(index);
    this.prevGamepadButtons.delete(index);
    this.prevMenuButton.delete(index);

    let assignedTo: PlayerId | undefined;
    for (const pid of ALL_PLAYER_IDS) {
      const dev = this.bundle.players[pid].device;
      if (dev.kind === 'gamepad' && dev.gamepadIndex === index) {
        assignedTo = pid;
        break;
      }
    }

    this.gamepadRouter?.();
    this.emitHardwareEvent({
      type: 'disconnected',
      name,
      kind,
      gamepadIndex: index,
      assignedTo,
    });
    this.emitChange();
  }

  /**
   * Returns all connected native Gamepad API pads, WebHID Switch pads, and LAN Phone controllers,
   * deduplicating controllers that appear simultaneously in native Gamepad API and WebHID.
   */
  public getAllLiveGamepads(): Gamepad[] {
    const nativePads: Gamepad[] = [];
    const native = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < native.length; i++) {
      const gp = native[i];
      if (gp && gp.connected) nativePads.push(gp);
    }

    const hidPads = this.webHid.getVirtualGamepads().filter((vgp) => vgp.connected);
    const hasHidJoyConL = hidPads.some((p) => detectGamepadKind(p) === 'joycon-l');
    const hasHidJoyConR = hidPads.some((p) => detectGamepadKind(p) === 'joycon-r');

    // On macOS, paired Joy-Con (L+R) can appear as 1 combined native pad AND 2 WebHID pads.
    // When both L & R are opened via WebHID, drop the combined native grip so 2 Joy-Cons = 2 players.
    const filteredNative =
      hasHidJoyConL && hasHidJoyConR
        ? nativePads.filter((gp) => detectGamepadKind(gp) !== 'joycon-dual')
        : nativePads;
    const hasNativeDualJoyCon = filteredNative.some(
      (gp) => detectGamepadKind(gp) === 'joycon-dual'
    );

    const out: Gamepad[] = [...filteredNative];
    const consumedNative = new Set<number>();

    for (const vgp of hidPads) {
      const hKind = detectGamepadKind(vgp);
      if (hasNativeDualJoyCon && (hKind === 'joycon-l' || hKind === 'joycon-r')) {
        continue;
      }
      const matchIdx = filteredNative.findIndex(
        (ngp, idx) => !consumedNative.has(idx) && isSamePhysicalGamepad(ngp, vgp)
      );
      if (matchIdx >= 0) {
        consumedNative.add(matchIdx);
        continue;
      }
      out.push(vgp);
    }

    for (const pgp of this.phoneBridge.getVirtualGamepads()) {
      if (pgp.connected) out.push(pgp);
    }
    return out;
  }

  private rawGamepads(): readonly Gamepad[] {
    return this.getAllLiveGamepads();
  }

  private findPadByIndex(pads: readonly Gamepad[], index: number): Gamepad | null {
    for (let i = 0; i < pads.length; i++) {
      if (pads[i].index === index) return pads[i];
    }
    return null;
  }

  /** Syncs known pads on poll so simulated or already-connected pads are discovered reliably. */
  private syncKnownPads(pads: readonly (Gamepad | null)[]): void {
    const liveIndices = new Set<number>();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      liveIndices.add(gp.index);
      if (!this.knownPadIds.has(gp.index)) {
        this.handlePadConnected(gp);
      }
    }
    for (const idx of [...this.knownPadIds.keys()]) {
      if (!liveIndices.has(idx)) {
        this.handlePadDisconnected(idx);
      }
    }
  }

  /**
   * Raw per-pad state for menu navigation. Uses the owning player's stick rotation (or the
   * hardware's automatic one) so a sideways Joy-Con navigates the way it is held.
   */
  public readMenuPads(): MenuPadState[] {
    const out: MenuPadState[] = [];
    for (const gp of this.rawGamepads()) {
      if (!gp || !gp.connected) continue;
      const profile = getGamepadProfile(gp);
      const owner = this.getDeviceOwner({ kind: 'gamepad', gamepadIndex: gp.index });
      const bind: GamepadBindings =
        owner !== null
          ? this.bundle.players[owner].gamepad
          : {
              gamepadIndex: gp.index,
              stickRotationMode: 'auto',
              stickRotationRad: 0,
              dpadUp: 12,
              dpadDown: 13,
              dpadLeft: 14,
              dpadRight: 15,
              move: -1,
              brake: -1,
              dash: -1,
              jump: -1,
              melee: -1,
              dart: -1,
            };
      const dir = this.readPlayerGamepadDirection(gp, profile, bind);
      const rawScroll = profile.isSingleJoyCon ? 0 : (gp.axes[3] ?? 0);
      out.push({
        index: gp.index,
        kind: profile.kind,
        dir,
        scroll: Math.abs(rawScroll) >= STICK_DEADZONE ? rawScroll : 0,
        buttons: gp.buttons.map((b) => this.isButtonPressed(b)),
        nav: getMenuNavButtons(profile.kind),
      });
    }
    return out;
  }

  /** Rising edge of any controller's Menu button (+ on Switch Pro/Joy-Con R, − or + on Joy-Con L). */
  public pollMenuPressed(): boolean {
    const pads = this.rawGamepads();
    let pressed = false;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const profile = getGamepadProfile(gp);
      const down = profile.menuButtons.some((b) => this.isButtonPressed(gp.buttons[b]));
      if (down && !this.prevMenuButton.get(gp.index)) pressed = true;
      this.prevMenuButton.set(gp.index, down);
    }
    return pressed;
  }

  public getBindings(): PlayerBindings[] {
    return this.bundle.players;
  }

  public getKeyboardPreset(preset: KeyboardPresetId): KeyboardBindings {
    return this.bundle.keyboardPresets[preset];
  }

  public getEffectiveKeyboardBindings(playerId: PlayerId): KeyboardBindings {
    const dev = this.bundle.players[playerId]?.device;
    const preset: KeyboardPresetId =
      dev?.kind === 'keyboard' ? dev.preset : playerId === 0 ? 'wasd' : 'arrows';
    return this.bundle.keyboardPresets[preset];
  }

  public getPlayerDevice(playerId: PlayerId): InputDeviceSelection {
    return this.bundle.players[playerId]?.device ?? { kind: 'unassigned' };
  }

  /** Finds which player currently owns a given device, or null if unassigned. */
  public getDeviceOwner(device: InputDeviceSelection): PlayerId | null {
    if (device.kind === 'unassigned') return null;
    for (const pid of ALL_PLAYER_IDS) {
      if (devicesEqual(this.bundle.players[pid].device, device)) return pid;
    }
    return null;
  }

  /**
   * Assigns an input device to a player (P1..P10).
   * If another player already holds that device, swaps their devices cleanly so
   * two players never collide on the same keyboard layout or controller.
   */
  public assignDevice(
    playerId: PlayerId,
    nextDevice: InputDeviceSelection,
    options?: { rumble?: boolean; persist?: boolean; pinKeyboard?: boolean }
  ): void {
    if (playerId < 0 || playerId >= MAX_PLAYERS) return;
    const prevSelf = structuredClone(this.bundle.players[playerId].device);

    const enriched: InputDeviceSelection = structuredClone(nextDevice);
    if (enriched.kind === 'gamepad') {
      const live = this.getConnectedGamepads().find((p) => p.index === enriched.gamepadIndex);
      if (live) {
        enriched.preferredId = live.id;
        enriched.preferredName = live.displayName;
      }
    }

    // A fallback keyboard stays available for automatic controller takeover.
    const pinKeyboard = enriched.kind === 'keyboard' && options?.pinKeyboard !== false;
    if (devicesEqual(prevSelf, enriched) && Boolean(this.bundle.players[playerId].keyboardPinned) === pinKeyboard) {
      if (enriched.kind === 'gamepad' && options?.rumble !== false) {
        this.buzzGamepad(enriched.gamepadIndex);
      }
      return;
    }

    // Swap if another player currently owns the requested device
    const currentOwner = this.getDeviceOwner(enriched);
    if (currentOwner !== null && currentOwner !== playerId) {
      this.applyDeviceDirect(currentOwner, prevSelf);
      if (prevSelf.kind === 'gamepad' || prevSelf.kind === 'unassigned') {
        this.bundle.players[currentOwner].keyboardPinned = false;
      }
    }
    this.applyDeviceDirect(playerId, enriched);
    // Explicitly picking Keyboard pins it so controller-first priority won't silently override the player's choice;
    // picking a Controller or Unassigned clears the keyboard pin.
    this.bundle.players[playerId].keyboardPinned = pinKeyboard;

    if (options?.persist !== false) saveInputBundle(this.bundle);
    if (enriched.kind === 'gamepad' && options?.rumble !== false) {
      this.buzzGamepad(enriched.gamepadIndex);
    }
    this.emitChange();
  }

  private applyDeviceDirect(playerId: PlayerId, device: InputDeviceSelection): void {
    const p = this.bundle.players[playerId];
    p.device = device;
    if (device.kind === 'gamepad') {
      p.gamepad.gamepadIndex = device.gamepadIndex;
    } else if (device.kind === 'keyboard') {
      p.gamepad.gamepadIndex = null;
      p.keyboard = { ...this.bundle.keyboardPresets[device.preset] };
    } else {
      p.gamepad.gamepadIndex = null;
    }
  }

  public setGamepadStickRotation(
    playerId: PlayerId,
    mode: StickRotationMode,
    rad = 0
  ): void {
    const gp = this.bundle.players[playerId].gamepad;
    gp.stickRotationMode = mode;
    gp.stickRotationRad = mode === 'auto' ? 0 : rad;
    saveInputBundle(this.bundle);
    this.emitChange();
  }

  public rebindKeyboardPreset(
    preset: KeyboardPresetId,
    action: keyof KeyboardBindings,
    code: string
  ): void {
    this.bundle.keyboardPresets[preset][action] = code;
    for (const pid of ALL_PLAYER_IDS) {
      const dev = this.bundle.players[pid].device;
      if (dev.kind === 'keyboard' && dev.preset === preset) {
        this.bundle.players[pid].keyboard = { ...this.bundle.keyboardPresets[preset] };
      }
    }
    saveInputBundle(this.bundle);
    this.emitChange();
  }

  public rebindGamepadAction(
    playerId: PlayerId,
    action:
      | 'move'
      | 'brake'
      | 'dash'
      | 'jump'
      | 'melee'
      | 'dart'
      | 'dpadUp'
      | 'dpadDown'
      | 'dpadLeft'
      | 'dpadRight',
    buttonIndex: number
  ): void {
    this.bundle.players[playerId].gamepad[action] = buttonIndex;
    saveInputBundle(this.bundle);
    this.emitChange();
  }

  public updateBindings(next: PlayerBindings[]): void {
    this.bundle.players = next;
    saveInputBundle(this.bundle);
    this.emitChange();
  }

  public resetToDefaults(): PlayerBindings[] {
    this.bundle = resetInputBundle();
    // Controller-first priority: immediately assign any connected controllers to P1 / P2
    this.autoAssignAllConnectedPads(this.rawGamepads());
    this.emitChange();
    return this.bundle.players;
  }

  /** Brief tactile buzz on a connected controller so players can identify which pad it is. */
  public buzzGamepad(gamepadIndex: number): boolean {
    const gp = this.findPadByIndex(this.rawGamepads(), gamepadIndex);
    return rumbleGamepad(gp, 120, 0.28, 0.5);
  }

  public getPlayerDeviceSummary(playerId: PlayerId): PlayerDeviceSummary {
    const dev = this.bundle.players[playerId]?.device ?? { kind: 'unassigned' };
    if (dev.kind === 'unassigned') {
      return {
        kind: 'unassigned',
        svgKind: 'phone',
        label: 'No Controller',
        shortLabel: 'Open',
        connected: false,
        accentColor: '#94a3b8',
      };
    }
    if (dev.kind === 'keyboard') {
      const isWasd = dev.preset === 'wasd';
      return {
        kind: 'keyboard',
        preset: dev.preset,
        svgKind: isWasd ? 'keyboard-wasd' : 'keyboard-arrows',
        label: isWasd ? 'Keyboard (WASD)' : 'Keyboard (Arrows)',
        shortLabel: isWasd ? 'WASD' : 'Arrows',
        connected: true,
        accentColor: isWasd ? '#ffd166' : '#7dd3fc',
      };
    }

    const live = this.getConnectedGamepads().find((p) => p.index === dev.gamepadIndex);
    if (live) {
      return {
        kind: 'gamepad',
        gamepadIndex: live.index,
        gamepadKind: live.profile.kind,
        svgKind: live.profile.kind,
        label: live.displayName,
        shortLabel: live.shortName,
        connected: true,
        accentColor: live.profile.accentColor,
      };
    }

    const fallbackName = dev.preferredName ?? `Pad #${dev.gamepadIndex + 1}`;
    return {
      kind: 'gamepad',
      gamepadIndex: dev.gamepadIndex,
      gamepadKind: 'generic',
      svgKind: 'generic',
      label: `${fallbackName} (Offline)`,
      shortLabel: 'Offline',
      connected: false,
      accentColor: '#f59e0b',
    };
  }

  public setGestureProvider(
    provider: ((playerId: PlayerId) => PlayerControlFrame | null) | null,
    confirmProvider: (() => boolean) | null = null
  ): void {
    this.externalGestureProvider = provider;
    this.externalConfirmProvider = confirmProvider;
  }

  public startCapture(
    cb: (capture: RebindCapture) => void,
    onCancel?: () => void
  ): void {
    this.captureCallback = cb;
    this.stickCalibrateCallback = null;
    this.cancelCallback = onCancel ?? null;
  }

  public startStickUpCalibration(
    cb: (gamepadIndex: number, rawStick: Vec2) => void,
    onCancel?: () => void
  ): void {
    this.stickCalibrateCallback = cb;
    this.captureCallback = null;
    this.cancelCallback = onCancel ?? null;
  }

  public cancelCapture(): void {
    const onCancel = this.cancelCallback;
    this.captureCallback = null;
    this.stickCalibrateCallback = null;
    this.cancelCallback = null;
    onCancel?.();
  }

  public isCapturing(): boolean {
    return (
      this.captureCallback !== null || this.stickCalibrateCallback !== null
    );
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Enter / Space may have just started rebinding in the menu's capture phase.
    if (e.defaultPrevented || (this.isCapturing() && e.repeat)) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA')
    ) {
      return;
    }

    if (this.captureCallback || this.stickCalibrateCallback) {
      e.preventDefault();
      if (e.code === 'Escape') {
        this.cancelCapture();
        return;
      }
      if (this.captureCallback) {
        const cb = this.captureCallback;
        this.captureCallback = null;
        this.cancelCallback = null;
        cb({ source: 'keyboard', code: e.code });
      }
      return;
    }

    if (this.inputBlocked) return;

    // Prevent arrow keys / space from scrolling the page
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.heldKeys.add(e.code);

    // IMPORTANT: Ignore OS auto-repeat! Holding a button must NOT count as rapid tapping.
    if (!e.repeat) {
      this.keyTapCounts.set(e.code, (this.keyTapCounts.get(e.code) ?? 0) + 1);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.heldKeys.clear();
    this.keyTapCounts.clear();
  };

  public getConnectedGamepads(): ConnectedGamepadInfo[] {
    const pads = this.rawGamepads();
    const rawList: { gp: Gamepad; profile: GamepadProfile }[] = [];
    const nameCounts = new Map<string, number>();

    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const profile = getGamepadProfile(gp);
      rawList.push({ gp, profile });
      nameCounts.set(profile.name, (nameCounts.get(profile.name) ?? 0) + 1);
    }

    const nameSeen = new Map<string, number>();
    return rawList.map(({ gp, profile }) => {
      const count = nameCounts.get(profile.name) ?? 1;
      const ord = (nameSeen.get(profile.name) ?? 0) + 1;
      nameSeen.set(profile.name, ord);
      const displayName = count > 1 ? `${profile.name} #${ord}` : profile.name;
      const shortName = count > 1 ? `${profile.shortName} #${ord}` : profile.shortName;

      const pressed: number[] = [];
      for (let b = 0; b < gp.buttons.length; b++) {
        if (this.isButtonPressed(gp.buttons[b])) {
          pressed.push(b);
        }
      }
      const stick = this.readRawStick(gp, profile);
      const isActive = pressed.length > 0 || Math.hypot(stick.x, stick.y) >= STICK_DEADZONE;
      const canRumble = Boolean(
        (gp as Gamepad & { vibrationActuator?: { playEffect?: unknown } })
          .vibrationActuator?.playEffect
      );

      return {
        index: gp.index,
        id: gp.id,
        profile,
        displayName,
        shortName,
        buttonsPressed: pressed,
        stick,
        isActive,
        canRumble,
      };
    });
  }

  /** Effective stick rotation in radians for a player on a given gamepad profile. */
  public getEffectiveStickRotationRad(
    playerId: PlayerId,
    profile: GamepadProfile
  ): number {
    const gpBind = this.bundle.players[playerId].gamepad;
    return gpBind.stickRotationMode === 'manual'
      ? gpBind.stickRotationRad
      : profile.autoStickRotationRad;
  }

  /** Returns the post-rotation, deadzone-filtered movement vector for a player's gamepad (for live UI radar). */
  public getEffectiveStickForPlayer(playerId: PlayerId): Vec2 {
    const dev = this.bundle.players[playerId].device;
    if (dev.kind !== 'gamepad') return { x: 0, y: 0 };
    const gp = this.findPadByIndex(this.rawGamepads(), dev.gamepadIndex);
    if (!gp || !gp.connected) return { x: 0, y: 0 };
    const profile = getGamepadProfile(gp);
    return this.readPlayerGamepadDirection(gp, profile, this.bundle.players[playerId].gamepad);
  }

  private isButtonPressed(btn: GamepadButton | undefined): boolean {
    if (!btn) return false;
    return btn.pressed || btn.value >= BUTTON_PRESS_THRESHOLD;
  }

  /**
   * Reads primary analog stick (axes 0,1) or POV hat switch (axis 9 on raw HID Joy-Cons / Switch Pro).
   */
  private readRawStick(gp: Gamepad, profile: GamepadProfile): Vec2 {
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    if (Math.hypot(ax, ay) >= STICK_DEADZONE) {
      return { x: ax, y: ay };
    }

    // Fallback to POV hat switch (axis 9) used by raw HID Bluetooth Joy-Cons & Switch Pro D-Pad
    if (gp.axes.length >= 10) {
      const hat = decodeHidHatSwitch(gp.axes[9]);
      if (hat) return hat;
    }

    // Some single Joy-Con drivers expose the stick on axes[0,1] even when slightly below threshold
    if (profile.isSingleJoyCon) {
      return { x: ax, y: ay };
    }
    return { x: ax, y: ay };
  }

  private readPlayerGamepadDirection(
    gp: Gamepad,
    profile: GamepadProfile,
    gpBind: GamepadBindings
  ): Vec2 {
    const rotRad =
      gpBind.stickRotationMode === 'manual'
        ? gpBind.stickRotationRad
        : profile.autoStickRotationRad;

    // 1. Primary analog stick (axes 0,1)
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    const analog = applyRadialDeadzone({ x: ax, y: ay });
    if (Math.hypot(analog.x, analog.y) > 0.01) {
      return rotateVec2(analog, rotRad);
    }

    // 2. POV hat switch (axis 9) — primary stick on raw HID Joy-Con, or D-pad on raw HID Pro Controller
    if (gp.axes.length >= 10) {
      const hat = decodeHidHatSwitch(gp.axes[9]);
      if (hat) {
        return profile.isSingleJoyCon ? rotateVec2(hat, rotRad) : hat;
      }
    }

    // 3. D-Pad buttons (12..15 on standard controllers).
    // IMPORTANT: On raw HID single Joy-Con (L/R), buttons 12..15 are Home/Capture/L/ZL/R/ZR — NOT a D-Pad!
    const allowDpadButtons = !profile.isSingleJoyCon || profile.isStandardMapping;
    if (allowDpadButtons && !profile.isSingleJoyCon) {
      let dx = 0;
      let dy = 0;
      if (gpBind.dpadLeft !== null && this.isButtonPressed(gp.buttons[gpBind.dpadLeft])) dx -= 1;
      if (gpBind.dpadRight !== null && this.isButtonPressed(gp.buttons[gpBind.dpadRight])) dx += 1;
      if (gpBind.dpadUp !== null && this.isButtonPressed(gp.buttons[gpBind.dpadUp])) dy -= 1;
      if (gpBind.dpadDown !== null && this.isButtonPressed(gp.buttons[gpBind.dpadDown])) dy += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        return { x: dx / len, y: dy / len };
      }
    }

    return { x: 0, y: 0 };
  }

  /**
   * Polls active players' control frames (up to MAX_PLAYERS) and clears per-frame tap counters.
   */
  public pollFrames(playerCount = this.activeSlotCount): PlayerControlFrame[] {
    const count = Math.max(1, Math.min(MAX_PLAYERS, Math.round(playerCount)));
    const pads = this.rawGamepads();
    this.syncKnownPads(pads);

    // Handle active gamepad capture or stick calibration first
    if (this.captureCallback || this.stickCalibrateCallback) {
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        const prev = this.prevGamepadButtons.get(gp.index) ?? [];
        const profile = getGamepadProfile(gp);

        if (this.captureCallback) {
          for (let b = 0; b < gp.buttons.length; b++) {
            const now = this.isButtonPressed(gp.buttons[b]);
            if (now && !prev[b]) {
              const cb = this.captureCallback;
              this.captureCallback = null;
              this.cancelCallback = null;
              this.updatePrevGamepadState(pads);
              this.keyTapCounts.clear();
              cb({ source: 'gamepad', gamepadIndex: gp.index, buttonIndex: b });
              return Array.from({ length: count }, () => this.emptyFrame());
            }
          }
        }

        if (this.stickCalibrateCallback) {
          const stick = this.readRawStick(gp, profile);
          if (Math.hypot(stick.x, stick.y) > 0.65) {
            const cb = this.stickCalibrateCallback;
            this.stickCalibrateCallback = null;
            this.cancelCallback = null;
            this.updatePrevGamepadState(pads);
            this.keyTapCounts.clear();
            cb(gp.index, stick);
            return Array.from({ length: count }, () => this.emptyFrame());
          }
        }
      }
    }

    if (this.inputBlocked) {
      this.updatePrevGamepadState(pads);
      this.keyTapCounts.clear();
      return Array.from({ length: count }, () => this.emptyFrame());
    }

    const frames: PlayerControlFrame[] = Array.from({ length: count }, (_, pid) =>
      this.buildPlayerFrame(pid, pads)
    );

    this.updatePrevGamepadState(pads);
    this.keyTapCounts.clear();

    return frames;
  }

  public pollAnyConfirmPressed(): boolean {
    const pads = this.rawGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const prev = this.prevGamepadButtons.get(gp.index) ?? [];
      const profile = getGamepadProfile(gp);
      for (const b of profile.confirmButtons) {
        if (this.isButtonPressed(gp.buttons[b]) && !prev[b]) {
          return true;
        }
      }
    }
    if (this.externalConfirmProvider && this.externalConfirmProvider()) {
      return true;
    }
    return (
      (this.keyTapCounts.get('Space') ?? 0) > 0 ||
      (this.keyTapCounts.get('Enter') ?? 0) > 0
    );
  }

  private updatePrevGamepadState(pads: readonly (Gamepad | null)[]): void {
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const next: boolean[] = new Array(gp.buttons.length);
      for (let b = 0; b < gp.buttons.length; b++) {
        next[b] = this.isButtonPressed(gp.buttons[b]);
      }
      this.prevGamepadButtons.set(gp.index, next);
    }
  }

  private buildPlayerFrame(
    playerId: PlayerId,
    pads: readonly (Gamepad | null)[]
  ): PlayerControlFrame {
    const gestureFrame = this.externalGestureProvider
      ? this.externalGestureProvider(playerId)
      : null;

    const bind = this.bundle.players[playerId];
    const device = bind.device;

    let aimX = 0;
    let aimY = 0;
    let moveTaps = 0;
    let brakeTaps = 0;
    let dashPressed = false;
    let jumpPressed = false;
    let jumpHeld = false;
    let meleePressed = false;
    let meleeHeld = false;
    let rangedLabel: string | undefined;
    let pawLabel: string | undefined;
    let dartPressed = false;
    let dartHeld = false;

    if (device.kind === 'keyboard') {
      // Exclusive Keyboard Preset routing (WASD or Arrows)
      const kb = this.bundle.keyboardPresets[device.preset];
      if (this.heldKeys.has(kb.left)) aimX -= 1;
      if (this.heldKeys.has(kb.right)) aimX += 1;
      if (this.heldKeys.has(kb.up)) aimY -= 1;
      if (this.heldKeys.has(kb.down)) aimY += 1;

      moveTaps = this.keyTapCounts.get(kb.move) ?? 0;
      brakeTaps = this.keyTapCounts.get(kb.brake) ?? 0;
      dashPressed = (this.keyTapCounts.get(kb.dash) ?? 0) > 0;
      jumpPressed = (this.keyTapCounts.get(kb.jump) ?? 0) > 0;
      jumpHeld = this.heldKeys.has(kb.jump);
      meleePressed = (this.keyTapCounts.get(kb.melee) ?? 0) > 0;
      meleeHeld = this.heldKeys.has(kb.melee);
      rangedLabel = formatKeyCode(kb.dart);
      pawLabel = formatKeyCode(kb.melee);
      dartPressed = (this.keyTapCounts.get(kb.dart) ?? 0) > 0;
      dartHeld = this.heldKeys.has(kb.dart);
    } else if (device.kind === 'gamepad') {
      // Exclusive Gamepad routing (Nintendo Switch Pro / Joy-Con / WebHID / Xbox / PS / LAN Phone)
      const gp = this.findPadByIndex(pads as readonly Gamepad[], device.gamepadIndex);
      if (gp && gp.connected) {
        const gpBind = bind.gamepad;
        const profile = getGamepadProfile(gp);
        const prev = this.prevGamepadButtons.get(gp.index) ?? [];

        const dir = this.readPlayerGamepadDirection(gp, profile, gpBind);
        aimX = dir.x;
        aimY = dir.y;

        const justPressed = (btnIdx: number): boolean => {
          if (btnIdx < 0 || btnIdx >= gp.buttons.length) return false;
          return this.isButtonPressed(gp.buttons[btnIdx]) && !prev[btnIdx];
        };

        if (justPressed(gpBind.move)) moveTaps += 1;
        if (justPressed(gpBind.brake)) brakeTaps += 1;
        if (justPressed(gpBind.dash)) dashPressed = true;
        if (justPressed(gpBind.jump)) jumpPressed = true;
        jumpHeld = this.isButtonPressed(gp.buttons[gpBind.jump]);
        if (justPressed(gpBind.melee)) meleePressed = true;
        if (
          gpBind.melee >= 0 &&
          gpBind.melee < gp.buttons.length &&
          this.isButtonPressed(gp.buttons[gpBind.melee])
        ) {
          meleeHeld = true;
        }
        rangedLabel = formatButtonForKind(gpBind.dart, profile.kind).short;
        pawLabel = formatButtonForKind(gpBind.melee, profile.kind).short;
        if (justPressed(gpBind.dart)) dartPressed = true;
        if (
          gpBind.dart >= 0 &&
          gpBind.dart < gp.buttons.length &&
          this.isButtonPressed(gp.buttons[gpBind.dart])
        ) {
          dartHeld = true;
        }
      }
    }

    const aimMag = Math.hypot(aimX, aimY);
    const kbGpAim: Vec2 | null =
      aimMag > 0.01 ? { x: aimX / aimMag, y: aimY / aimMag } : null;
    const kbGpRawMove: Vec2 | null =
      aimMag > 0.01 ? { x: aimX, y: aimY } : null;

    if (!gestureFrame) {
      return {
        aimVector: kbGpAim,
        directMoveVector: kbGpAim,
        rawMoveVector: kbGpRawMove,
        moveTaps,
        brakeTaps,
        dashPressed,
        jumpPressed,
        jumpHeld,
        meleePressed,
        meleeHeld,
        rangedLabel, pawLabel,
        dartPressed,
        dartHeld,
      };
    }

    return {
      aimVector: kbGpAim ?? gestureFrame.aimVector,
      directMoveVector: kbGpAim ?? undefined,
      rawMoveVector: kbGpRawMove ?? undefined,
      angularVelocity: kbGpAim ? undefined : gestureFrame.angularVelocity,
      moveTaps: moveTaps + gestureFrame.moveTaps,
      gestureMoveSpeed: gestureFrame.gestureMoveSpeed,
      gestureStepFrequency: gestureFrame.gestureStepFrequency,
      gestureSpeedRatio: gestureFrame.gestureSpeedRatio,
      brakeTaps: brakeTaps + gestureFrame.brakeTaps,
      gestureBrakeRatio: gestureFrame.gestureBrakeRatio,
      dashPressed: dashPressed || gestureFrame.dashPressed,
      jumpPressed: jumpPressed || gestureFrame.jumpPressed,
      jumpHeld: jumpHeld || gestureFrame.jumpHeld,
      meleePressed: meleePressed || gestureFrame.meleePressed,
      meleeHeld: meleeHeld || Boolean(gestureFrame.meleeHeld),
      rangedLabel, pawLabel,
      dartPressed: dartPressed || gestureFrame.dartPressed,
      dartHeld: dartHeld || Boolean(gestureFrame.dartHeld),
    };
  }

  private emptyFrame(): PlayerControlFrame {
    return {
      aimVector: null,
      directMoveVector: null,
      rawMoveVector: null,
      moveTaps: 0,
      brakeTaps: 0,
      dashPressed: false,
      jumpPressed: false,
      meleePressed: false,
      meleeHeld: false,
      dartPressed: false,
      dartHeld: false,
    };
  }
}
