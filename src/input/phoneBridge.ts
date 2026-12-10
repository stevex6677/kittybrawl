import {
  LanInfoResponse,
  PHONE_LAN_INFO_PATH,
  PHONE_VIRTUAL_INDEX_BASE,
  PHONE_WS_PATH,
  PhoneFeedbackPayload,
  PhoneInputState,
  PhoneSnapshotEntry,
} from './phoneProtocol';

const BUTTON_COUNT = 16;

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
}

function makeButton(pressed: boolean): GamepadButton {
  return {
    pressed,
    touched: pressed,
    value: pressed ? 1 : 0,
  };
}

/**
 * Host-side bridge connecting to the Vite LAN WebSocket relay (`/__ws/controller?role=host`).
 * Exposes every connected phone as a W3C standard-mapped virtual `Gamepad` object
 * (indices 200..215) complete with a `vibrationActuator` shim that forwards rumble
 * back to the player's phone.
 */
export class PhoneControllerBridge {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private reconnectDelayMs = 800;
  private destroyed = false;
  private connectedToRelay = false;

  private readonly slotsByClientId = new Map<string, VirtualPhoneSlot>();
  private readonly clientIdByPadIndex = new Map<number, string>();
  private readonly changeListeners = new Set<() => void>();

  constructor() {
    if (typeof window !== 'undefined' && typeof WebSocket !== 'undefined') {
      this.connect();
    }
  }

  public isRelayConnected(): boolean {
    return this.connectedToRelay;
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

  public async fetchLanInfo(preferredIp?: string): Promise<LanInfoResponse | null> {
    try {
      const qs = preferredIp ? `?ip=${encodeURIComponent(preferredIp)}` : '';
      const res = await fetch(`${PHONE_LAN_INFO_PATH}${qs}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return (await res.json()) as LanInfoResponse;
    } catch {
      return null;
    }
  }

  public sendFeedback(
    padIndex: number,
    feedback: Omit<PhoneFeedbackPayload, 'type' | 'clientId'>
  ): void {
    const clientId = this.clientIdByPadIndex.get(padIndex);
    if (!clientId) return;
    const entry = this.slotsByClientId.get(clientId);
    if (!entry) return;

    // Diff so we only send over WS when something visible on the phone actually changed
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
    ].join('|');
    if (key === entry.lastFeedbackKey) return;
    entry.lastFeedbackKey = key;

    this.sendRaw({
      type: 'feedback',
      clientId,
      ...feedback,
      hp: hpRounded,
      skillMeter: skillRounded,
    });
  }

  public sendRumble(padIndex: number, durationMs = 100, weak = 0.35, strong = 0.6): boolean {
    const clientId = this.clientIdByPadIndex.get(padIndex);
    if (!clientId) return false;
    return this.sendRaw({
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
    this.sendRaw({ type: 'kick', clientId });
  }

  public dispose(): void {
    this.destroyed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private sendRaw(payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private connect(): void {
    if (this.destroyed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}${PHONE_WS_PATH}?role=host`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.connectedToRelay = true;
      this.reconnectDelayMs = 800;
      this.emitChange();
    });

    ws.addEventListener('message', (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleMessage(msg);
    });

    ws.addEventListener('close', () => {
      this.connectedToRelay = false;
      this.ws = null;
      if (this.slotsByClientId.size > 0) {
        this.slotsByClientId.clear();
        this.clientIdByPadIndex.clear();
        this.emitChange();
      }
      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(4000, Math.round(this.reconnectDelayMs * 1.4));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'snapshot' && Array.isArray(msg.phones)) {
      this.slotsByClientId.clear();
      this.clientIdByPadIndex.clear();
      for (const item of msg.phones as PhoneSnapshotEntry[]) {
        this.upsertPhone(item.clientId, item.slot, item.name, item.state);
      }
      this.emitChange();
      return;
    }

    if (type === 'phone_joined' && typeof msg.clientId === 'string') {
      const slot = typeof msg.slot === 'number' ? msg.slot : 0;
      const name = typeof msg.name === 'string' ? msg.name : `Phone ${slot + 1}`;
      const state = (msg.state as PhoneInputState | undefined) ?? {
        stickX: 0,
        stickY: 0,
        buttons: 0,
        seq: 0,
      };
      this.upsertPhone(msg.clientId, slot, name, state);
      this.emitChange();
      return;
    }

    if (type === 'phone_state' && typeof msg.clientId === 'string') {
      const entry = this.slotsByClientId.get(msg.clientId);
      if (!entry) return;
      const stickX = typeof msg.stickX === 'number' ? msg.stickX : 0;
      const stickY = typeof msg.stickY === 'number' ? msg.stickY : 0;
      const buttons = typeof msg.buttons === 'number' ? msg.buttons | 0 : 0;
      const seq = typeof msg.seq === 'number' ? msg.seq : entry.state.seq + 1;
      this.applyStateToSlot(entry, { stickX, stickY, buttons, seq });
      return;
    }

    if (type === 'phone_renamed' && typeof msg.clientId === 'string') {
      const entry = this.slotsByClientId.get(msg.clientId);
      if (!entry || typeof msg.name !== 'string') return;
      entry.name = msg.name;
      this.emitChange();
      return;
    }

    if (type === 'phone_left' && typeof msg.clientId === 'string') {
      const entry = this.slotsByClientId.get(msg.clientId);
      if (entry) {
        this.slotsByClientId.delete(msg.clientId);
        this.clientIdByPadIndex.delete(entry.padIndex);
        this.emitChange();
      }
    }
  }

  private upsertPhone(
    clientId: string,
    slot: number,
    name: string,
    state: PhoneInputState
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
