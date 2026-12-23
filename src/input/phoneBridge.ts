import Peer, { type DataConnection } from 'peerjs';
import { getLocale } from '../i18n';
import { VIEW_CONNECTION_KIND } from '../phoneView/protocol';
import {
  PHONE_LINK_TIMEOUT_MS,
  PHONE_PEER_OPTIONS,
  PHONE_ROOM_PARAM,
  PHONE_VIRTUAL_INDEX_BASE,
  PhoneConnectMetadata,
  PhoneFeedbackPayload,
  PhoneInputState,
  hostPeerIdForRoom,
} from './phoneProtocol';

const BUTTON_COUNT = 16;
const MAX_PHONE_SLOTS = 16;

export interface PhoneBridgeOptions {
  autoConnect?: boolean;
  maxPhones?: number;
  /** Extra fields of the `welcome` message, so a phone knows what it joined. */
  welcome?: Record<string, unknown>;
}

const ROOM_STORAGE_KEY = 'kitty_brawl_phone_room_v1';
const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

interface VirtualPhoneSlot {
  clientId: string;
  slot: number;
  padIndex: number;
  name: string;
  state: PhoneInputState;
  buttons: GamepadButton[];
  axes: number[];
  gamepad: Gamepad;
  lastFeedbackKey: string;
  conn: DataConnection;
  lastSeen: number;
}

function makeButton(pressed: boolean): GamepadButton {
  return {
    pressed,
    touched: pressed,
    value: pressed ? 1 : 0,
  };
}

function generateRoomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ROOM_ALPHABET[b % ROOM_ALPHABET.length];
  return out;
}

function loadOrCreateRoomId(): string {
  try {
    const saved = localStorage.getItem(ROOM_STORAGE_KEY);
    if (saved && /^[a-z0-9]{4,16}$/.test(saved)) return saved;
    const fresh = generateRoomId();
    localStorage.setItem(ROOM_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateRoomId();
  }
}

function clampAxis(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

/**
 * Host-side phone controller hub. The game page registers itself on the public
 * PeerJS broker under a per-browser room id; phones open the QR-code URL
 * (`controller.html?room=…`) and dial the host directly over a WebRTC
 * DataChannel. No game server is involved, so the site stays fully static.
 *
 * Every connected phone is exposed as a W3C standard-mapped virtual `Gamepad`
 * (indices 200..215) complete with a `vibrationActuator` shim that forwards
 * rumble back to the player's phone.
 */
export class PhoneControllerBridge {
  private peer: Peer | null = null;
  private roomId = loadOrCreateRoomId();
  private signalingReady = false;
  private signalingError: string | null = null;
  private retryTimer: number | null = null;
  private retryDelayMs = 1000;
  private idTakenCount = 0;
  private destroyed = false;
  private livenessTimer: number | null = null;

  /** Receives the extra connection a phone opens to show the game itself. */
  public onViewConnection: ((conn: DataConnection) => void) | null = null;
  /** Every stick or button change right as it arrives (polling `getVirtualGamepads` can miss a quick tap). */
  public onPhoneState: ((state: PhoneInputState) => void) | null = null;
  /** Messages that are not part of the controller protocol. */
  public onPhoneMessage: ((msg: Record<string, unknown>) => void) | null = null;

  private readonly slotsByClientId = new Map<string, VirtualPhoneSlot>();
  private readonly clientIdByPadIndex = new Map<number, string>();
  /** Remembers slot preference per clientId across quick reconnects */
  private readonly slotMemory = new Map<string, number>();
  private readonly changeListeners = new Set<() => void>();

  constructor(private readonly options: PhoneBridgeOptions = {}) {
    if (options.autoConnect === false) return;
    if (typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
      this.startPeer();
      this.livenessTimer = window.setInterval(() => this.dropSilentPhones(), 2000);
      // Release the room id right away on reload so the next page load can reclaim it
      window.addEventListener('pagehide', () => this.peer?.destroy());
      window.addEventListener('pageshow', (e) => {
        // Restored from back/forward cache after pagehide destroyed the peer
        if (e.persisted && (!this.peer || this.peer.destroyed)) {
          this.signalingReady = false;
          this.dropAllPhones();
          this.startPeer();
        }
      });
    } else {
      this.signalingError = 'This browser does not support WebRTC';
    }
  }

  /** True once the host is registered on the handshake broker and phones can join. */
  public isSignalingReady(): boolean {
    return this.signalingReady;
  }

  public getSignalingError(): string | null {
    return this.signalingError;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  /** URL phones should open; `hostOverride` swaps the hostname (e.g. localhost → LAN IP in dev). */
  public getControllerUrl(hostOverride?: string): string {
    const url = new URL('controller.html', window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set(PHONE_ROOM_PARAM, this.roomId);
    url.searchParams.set('lang', getLocale());
    if (hostOverride) url.hostname = hostOverride;
    return url.toString();
  }

  public getPhoneCount(): number {
    return this.slotsByClientId.size;
  }

  public getVirtualGamepads(): Gamepad[] {
    const out: Gamepad[] = [];
    for (const entry of this.slotsByClientId.values()) {
      out.push(entry.gamepad);
    }
    out.sort((a, b) => a.index - b.index);
    return out;
  }

  public getClientIdForPadIndex(padIndex: number): string | null {
    return this.clientIdByPadIndex.get(padIndex) ?? null;
  }

  public onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private emitChange(): void {
    for (const fn of this.changeListeners) fn();
  }

  public sendToAll(payload: unknown): void {
    for (const entry of this.slotsByClientId.values()) this.sendTo(entry.conn, payload);
  }

  public sendFeedback(
    padIndex: number,
    feedback: Omit<PhoneFeedbackPayload, 'type' | 'clientId'>
  ): void {
    const clientId = this.clientIdByPadIndex.get(padIndex);
    if (!clientId) return;
    const entry = this.slotsByClientId.get(clientId);
    if (!entry) return;

    // Diff so we only send when something visible on the phone actually changed
    const hpRounded = Math.round(feedback.hp);
    const skillRounded = Math.round(feedback.skillMeter);
    const key = [
      feedback.playerId ?? -1,
      feedback.playerLabel,
      feedback.color,
      feedback.breedName,
      hpRounded,
      feedback.maxHp,
      skillRounded,
      feedback.skillReady ? 1 : 0,
      feedback.alive ? 1 : 0,
      feedback.phase,
      feedback.water,
      feedback.waterReady,
      feedback.snowballs,
      feedback.snowPack ? 1 : 0,
      feedback.waterParkSeat ?? '',
      feedback.canDisembark ? 1 : 0,
    ].join('|');
    if (key === entry.lastFeedbackKey) return;

    const sent = this.sendTo(entry.conn, {
      type: 'feedback',
      clientId,
      ...feedback,
      hp: hpRounded,
      skillMeter: skillRounded,
    });
    if (sent) entry.lastFeedbackKey = key;
  }

  public sendRumble(padIndex: number, durationMs = 100, weak = 0.35, strong = 0.6): boolean {
    const clientId = this.clientIdByPadIndex.get(padIndex);
    if (!clientId) return false;
    const entry = this.slotsByClientId.get(clientId);
    if (!entry) return false;
    return this.sendTo(entry.conn, {
      type: 'rumble',
      clientId,
      durationMs,
      weak,
      strong,
    });
  }

  public kickPhone(padIndex: number): void {
    const clientId = this.clientIdByPadIndex.get(padIndex);
    if (!clientId) return;
    const entry = this.slotsByClientId.get(clientId);
    if (!entry) return;
    this.sendTo(entry.conn, { type: 'kick' });
    const conn = entry.conn;
    this.removePhone(clientId);
    // Give the kick message a moment to flush before tearing down the channel
    window.setTimeout(() => conn.close(), 150);
  }

  public dispose(): void {
    this.destroyed = true;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.livenessTimer !== null) window.clearInterval(this.livenessTimer);
    for (const entry of this.slotsByClientId.values()) entry.conn.close();
    this.slotsByClientId.clear();
    this.clientIdByPadIndex.clear();
    this.peer?.destroy();
    this.peer = null;
  }

  // ---------------------------------------------------------------------------
  // Signaling / peer lifecycle
  // ---------------------------------------------------------------------------

  private startPeer(): void {
    if (this.destroyed) return;
    const peer = new Peer(hostPeerIdForRoom(this.roomId), PHONE_PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.signalingReady = true;
      this.signalingError = null;
      this.retryDelayMs = 1000;
      this.idTakenCount = 0;
      this.emitChange();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) {
        conn.close();
        return;
      }
      const kind = (conn.metadata as { kind?: unknown } | undefined)?.kind;
      if (kind === VIEW_CONNECTION_KIND) this.onViewConnection?.(conn);
      else this.acceptPhone(conn);
    });

    // Lost the broker socket only: existing phone DataChannels keep working,
    // we just can't accept new phones until we re-register.
    peer.on('disconnected', () => {
      if (this.peer !== peer || this.destroyed || peer.destroyed) return;
      this.signalingReady = false;
      this.emitChange();
      this.scheduleRetry(() => {
        if (this.peer === peer && !peer.destroyed && peer.disconnected) peer.reconnect();
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const type = (err as { type?: string }).type ?? '';
      if (type === 'peer-unavailable') return; // not applicable to the host

      this.signalingReady = false;
      if (type === 'unavailable-id') {
        // Our room id is still registered — usually the previous page load that
        // the broker hasn't expired yet, or this game is open in another tab.
        this.idTakenCount += 1;
        if (this.idTakenCount >= 4) {
          this.roomId = generateRoomId();
          this.idTakenCount = 0;
          try {
            localStorage.setItem(ROOM_STORAGE_KEY, this.roomId);
          } catch {
            // ignore
          }
        }
        this.signalingError = 'Room code is in use, retrying…';
      } else if (type === 'browser-incompatible') {
        this.signalingError = 'This browser does not support WebRTC';
        this.emitChange();
        return;
      } else {
        this.signalingError = 'Can\'t reach the pairing server (internet required), retrying…';
      }
      this.emitChange();

      if (peer.destroyed || type === 'unavailable-id') {
        peer.destroy();
        this.peer = null;
        this.dropAllPhones();
        this.scheduleRetry(() => this.startPeer());
      } else if (peer.disconnected) {
        this.scheduleRetry(() => {
          if (this.peer === peer && !peer.destroyed && peer.disconnected) peer.reconnect();
        });
      }
    });
  }

  private scheduleRetry(fn: () => void): void {
    if (this.destroyed || this.retryTimer !== null) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(8000, Math.round(this.retryDelayMs * 1.5));
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      fn();
    }, delay);
  }

  // ---------------------------------------------------------------------------
  // Phone connections
  // ---------------------------------------------------------------------------

  private allocateSlot(clientId: string): number {
    const used = new Set<number>();
    for (const entry of this.slotsByClientId.values()) used.add(entry.slot);
    const remembered = this.slotMemory.get(clientId);
    if (typeof remembered === 'number' && !used.has(remembered)) return remembered;
    for (let s = 0; s < (this.options.maxPhones ?? MAX_PHONE_SLOTS); s++) {
      if (!used.has(s)) {
        this.slotMemory.set(clientId, s);
        return s;
      }
    }
    return -1;
  }

  private acceptPhone(conn: DataConnection): void {
    conn.on('open', () => {
      const meta = (conn.metadata ?? {}) as Partial<PhoneConnectMetadata>;
      const rawId = typeof meta.clientId === 'string' ? meta.clientId.trim() : '';
      const clientId = rawId && rawId.length <= 64 ? rawId : conn.peer;
      const rawName = typeof meta.name === 'string' ? meta.name.trim().slice(0, 24) : '';

      // Same phone reconnecting (page refresh / network blip): replace old link, keep slot
      const existing = this.slotsByClientId.get(clientId);
      if (existing) {
        const oldConn = existing.conn;
        this.removePhone(clientId, false);
        oldConn.close();
      }

      const slot = this.allocateSlot(clientId);
      if (slot < 0) {
        this.sendTo(conn, { type: 'error', code: 'ROOM_FULL', message: 'Controller slots are full.' });
        window.setTimeout(() => conn.close(), 300);
        this.emitChange();
        return;
      }

      const name = rawName || `Phone ${slot + 1}`;
      this.upsertPhone(clientId, slot, name, { stickX: 0, stickY: 0, buttons: 0, seq: 0 }, conn);
      this.sendTo(conn, { ...this.options.welcome, type: 'welcome', clientId, slot, name });
      this.emitChange();
    });

    conn.on('data', (raw) => {
      const msg = raw as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object') return;
      const entry = this.findEntryByConn(conn);
      if (!entry) return;
      entry.lastSeen = performance.now();

      if (msg.type === 'state') {
        const seq = typeof msg.seq === 'number' ? msg.seq : entry.state.seq + 1;
        // Unordered channel: ignore states older than the latest applied one
        if (seq <= entry.state.seq) return;
        this.applyStateToSlot(entry, {
          stickX: clampAxis(msg.stickX),
          stickY: clampAxis(msg.stickY),
          buttons: typeof msg.buttons === 'number' ? msg.buttons | 0 : 0,
          seq,
        });
        this.onPhoneState?.(entry.state);
      } else if (msg.type === 'rename' && typeof msg.name === 'string') {
        const trimmed = msg.name.trim().slice(0, 24);
        if (trimmed) {
          entry.name = trimmed;
          this.emitChange();
        }
      } else if (msg.type === 'ping') {
        this.sendTo(conn, { type: 'pong', t: msg.t });
      } else {
        this.onPhoneMessage?.(msg);
      }
    });

    const onGone = () => {
      const entry = this.findEntryByConn(conn);
      if (entry) this.removePhone(entry.clientId);
    };
    conn.on('close', onGone);
    conn.on('error', onGone);
  }

  private findEntryByConn(conn: DataConnection): VirtualPhoneSlot | null {
    for (const entry of this.slotsByClientId.values()) {
      if (entry.conn === conn) return entry;
    }
    return null;
  }

  private removePhone(clientId: string, notify = true): void {
    const entry = this.slotsByClientId.get(clientId);
    if (!entry) return;
    this.slotsByClientId.delete(clientId);
    this.clientIdByPadIndex.delete(entry.padIndex);
    if (notify) this.emitChange();
  }

  private dropAllPhones(): void {
    if (this.slotsByClientId.size === 0) return;
    for (const entry of this.slotsByClientId.values()) entry.conn.close();
    this.slotsByClientId.clear();
    this.clientIdByPadIndex.clear();
    this.emitChange();
  }

  /** WebRTC can take a long time to notice a vanished phone; phones ping every 2s, so silence means gone. */
  private dropSilentPhones(): void {
    const now = performance.now();
    for (const entry of Array.from(this.slotsByClientId.values())) {
      if (now - entry.lastSeen > PHONE_LINK_TIMEOUT_MS) {
        this.removePhone(entry.clientId);
        entry.conn.close();
      }
    }
  }

  private sendTo(conn: DataConnection, payload: unknown): boolean {
    if (!conn.open || conn.dataChannel?.readyState !== 'open') return false;
    try {
      void conn.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  private upsertPhone(
    clientId: string,
    slot: number,
    name: string,
    state: PhoneInputState,
    conn: DataConnection
  ): void {
    const padIndex = PHONE_VIRTUAL_INDEX_BASE + slot;
    const buttons: GamepadButton[] = Array.from({ length: BUTTON_COUNT }, () => makeButton(false));
    const axes = [0, 0, 0, 0];
    const bridge = this;

    const gamepad = {
      id: `Kitty-Phone (${name}) [${clientId}]`,
      index: padIndex,
      connected: true,
      timestamp: performance.now(),
      mapping: 'standard' as GamepadMappingType,
      axes,
      buttons,
      hapticActuators: [],
      vibrationActuator: {
        playEffect: async (
          _type: string,
          params?: { duration?: number; strongMagnitude?: number; weakMagnitude?: number }
        ) => {
          bridge.sendRumble(
            padIndex,
            params?.duration ?? 100,
            params?.weakMagnitude ?? 0.35,
            params?.strongMagnitude ?? 0.6
          );
          return 'complete';
        },
      },
    } as unknown as Gamepad;

    const entry: VirtualPhoneSlot = {
      clientId,
      slot,
      padIndex,
      name,
      state: { stickX: 0, stickY: 0, buttons: 0, seq: 0 },
      buttons,
      axes,
      gamepad,
      lastFeedbackKey: '',
      conn,
      lastSeen: performance.now(),
    };
    this.applyStateToSlot(entry, state);
    this.slotsByClientId.set(clientId, entry);
    this.clientIdByPadIndex.set(padIndex, clientId);
  }

  private applyStateToSlot(entry: VirtualPhoneSlot, state: PhoneInputState): void {
    entry.state = state;
    entry.axes[0] = Math.max(-1, Math.min(1, state.stickX));
    entry.axes[1] = Math.max(-1, Math.min(1, state.stickY));
    const mask = state.buttons | 0;
    for (let i = 0; i < BUTTON_COUNT; i++) {
      const pressed = (mask & (1 << i)) !== 0;
      const btn = entry.buttons[i] as { pressed: boolean; touched: boolean; value: number };
      btn.pressed = pressed;
      btn.touched = pressed;
      btn.value = pressed ? 1 : 0;
    }
    (entry.gamepad as { timestamp: number }).timestamp = performance.now();
  }
}
