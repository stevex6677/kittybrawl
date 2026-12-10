import './style.css';
import Peer, { type DataConnection } from 'peerjs';
import {
  PHONE_BTN_DART,
  PHONE_BTN_DASH,
  PHONE_BTN_JUMP,
  PHONE_BTN_MELEE,
  PHONE_BTN_MENU,
  PHONE_CONN_OPTIONS,
  PHONE_LINK_TIMEOUT_MS,
  PHONE_PEER_OPTIONS,
  PHONE_PING_INTERVAL_MS,
  PHONE_ROOM_PARAM,
  PhoneConnectMetadata,
  PhoneFeedbackPayload,
  hostPeerIdForRoom,
} from '../input/phoneProtocol';

const CLIENT_ID_KEY = 'kitty_brawl_phone_client_id_v1';

function getOrCreateClientId(): string {
  try {
    const saved = sessionStorage.getItem(CLIENT_ID_KEY);
    if (saved) return saved;
    const fresh = `ph-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    sessionStorage.setItem(CLIENT_ID_KEY, fresh);
    return fresh;
  } catch {
    return `ph-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore (iOS Safari does not implement Vibration API)
  }
}

const appEl = document.getElementById('pad-app') as HTMLElement;
const badgeEl = document.getElementById('pad-player-badge') as HTMLElement;
const catNameEl = document.getElementById('pad-cat-name') as HTMLElement;
const hpWrapEl = document.getElementById('pad-hp-wrap') as HTMLElement;
const hpFillEl = document.getElementById('pad-hp-fill') as HTMLElement;
const netDotEl = document.getElementById('pad-net-dot') as HTMLElement;
const pingEl = document.getElementById('pad-ping') as HTMLElement;
const rotateHintEl = document.getElementById('pad-rotate-hint') as HTMLElement;
const overlayEl = document.getElementById('pad-overlay') as HTMLElement;
const overlayTitleEl = document.getElementById('pad-overlay-title') as HTMLElement;
const overlaySubEl = document.getElementById('pad-overlay-sub') as HTMLElement;

const stickZoneEl = document.getElementById('stick-zone') as HTMLElement;
const stickBaseEl = document.getElementById('stick-base') as HTMLElement;
const stickKnobEl = document.getElementById('stick-knob') as HTMLElement;
const btnMenuEl = document.getElementById('btn-menu') as HTMLButtonElement;
const btnFullEl = document.getElementById('btn-full') as HTMLButtonElement;
const btnDartEl = document.getElementById('btn-dart') as HTMLButtonElement;
const btnDartLabelEl = document.getElementById('btn-dart-label') as HTMLElement;

const BIT_MAP: Record<string, number> = {
  dash: PHONE_BTN_DASH,
  melee: PHONE_BTN_MELEE,
  dart: PHONE_BTN_DART,
  jump: PHONE_BTN_JUMP,
  menu: PHONE_BTN_MENU,
};

const clientId = getOrCreateClientId();
const roomId = (new URLSearchParams(window.location.search).get(PHONE_ROOM_PARAM) || '')
  .trim()
  .toLowerCase();
let peer: Peer | null = null;
let conn: DataConnection | null = null;
let reconnectTimer: number | null = null;
let reconnectDelay = 600;
let connectTimeout: number | null = null;
let lastHostMessageAt = 0;
let kicked = false;
let seq = 0;
let assignedSlot = 0;

// Live controller state
let stickX = 0;
let stickY = 0;
let buttonMask = 0;
let lastSentX = 0;
let lastSentY = 0;
let lastSentButtons = 0;
let lastSendTime = 0;
let pendingSendTimer: number | null = null;

// Screen Wake Lock (keeps screen awake during matches where supported)
let wakeLock: { release: () => Promise<void> } | null = null;
async function requestWakeLock(): Promise<void> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock && !wakeLock) {
      wakeLock = await nav.wakeLock.request('screen');
    }
  } catch {
    // requires HTTPS on some browsers; safe no-op over LAN HTTP
  }
}

function setOverlay(visible: boolean, title = '', sub = ''): void {
  overlayEl.hidden = !visible;
  if (visible) {
    overlayTitleEl.textContent = title;
    overlaySubEl.textContent = sub;
  }
}

function setNetState(state: 'connecting' | 'ok' | 'err', label?: string): void {
  netDotEl.className = `pad-net-dot ${state === 'ok' ? 'ok' : state === 'err' ? 'err' : ''}`;
  if (label !== undefined) pingEl.textContent = label;
}

function sendToHost(payload: unknown): boolean {
  if (!conn || !conn.open) return false;
  try {
    void conn.send(payload);
    return true;
  } catch {
    return false;
  }
}

function sendState(force = false): void {
  if (!conn || !conn.open) return;
  const now = performance.now();
  const buttonsChanged = buttonMask !== lastSentButtons;
  const stickDelta = Math.hypot(stickX - lastSentX, stickY - lastSentY);
  const stickReturnedToZero =
    stickX === 0 && stickY === 0 && (lastSentX !== 0 || lastSentY !== 0);

  if (!force && !buttonsChanged && !stickReturnedToZero && stickDelta < 0.015) {
    return;
  }

  // Always send button presses/releases and neutral returns immediately; throttle smooth stick drags to ~60Hz
  if (!force && !buttonsChanged && !stickReturnedToZero && now - lastSendTime < 15) {
    if (pendingSendTimer === null) {
      pendingSendTimer = window.setTimeout(() => {
        pendingSendTimer = null;
        sendState(false);
      }, 15);
    }
    return;
  }

  lastSendTime = now;
  lastSentX = stickX;
  lastSentY = stickY;
  lastSentButtons = buttonMask;
  seq += 1;
  sendToHost({
    type: 'state',
    stickX: Math.round(stickX * 1000) / 1000,
    stickY: Math.round(stickY * 1000) / 1000,
    buttons: buttonMask,
    seq,
  });
}

function applyFeedback(fb: PhoneFeedbackPayload): void {
  if (fb.color) {
    document.documentElement.style.setProperty('--pc', fb.color);
  }
  badgeEl.textContent = fb.playerLabel || `P${(fb.playerId ?? assignedSlot) + 1}`;
  if (fb.phase === 'playing') {
    catNameEl.textContent = fb.alive ? fb.breedName : `${fb.breedName} · 已淘汰`;
    hpWrapEl.hidden = false;
    const pct = Math.max(0, Math.min(100, (fb.hp / Math.max(1, fb.maxHp)) * 100));
    hpFillEl.style.width = `${pct}%`;
    hpFillEl.classList.toggle('low', pct <= 30);
    appEl.classList.toggle('eliminated', !fb.alive);
  } else if (fb.phase === 'lobby') {
    catNameEl.textContent = fb.breedName ? `选猫中 · ${fb.breedName}` : '大厅准备中';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else if (fb.phase === 'results') {
    catNameEl.textContent = fb.breedName ? `${fb.breedName} · 本局结束` : '本局结束';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else {
    catNameEl.textContent = '按 A 键加入对战';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  }

  btnDartEl.classList.toggle('skill-ready', Boolean(fb.skillReady && fb.alive));
  btnDartLabelEl.textContent = fb.skillReady ? '长按放大招!' : '弹簧 / 大招';
}

function handleHostMessage(msg: Record<string, unknown>): void {
  lastHostMessageAt = performance.now();

  if (msg.type === 'welcome') {
    assignedSlot = typeof msg.slot === 'number' ? msg.slot : 0;
    badgeEl.textContent = `手机 #${assignedSlot + 1}`;
    setOverlay(false);
    catNameEl.textContent = '已连接 · 按 A 确认加入';
    vibrate(25);
    sendState(true);
    return;
  }

  if (msg.type === 'feedback') {
    setOverlay(false);
    applyFeedback(msg as unknown as PhoneFeedbackPayload);
    return;
  }

  if (msg.type === 'rumble') {
    const dur = typeof msg.durationMs === 'number' ? Math.min(350, Math.max(15, msg.durationMs)) : 80;
    vibrate(Math.round(dur));
    return;
  }

  if (msg.type === 'pong' && typeof msg.t === 'number') {
    const rtt = Math.max(1, Math.round(performance.now() - msg.t));
    setNetState('ok', `${rtt} ms`);
    return;
  }

  if (msg.type === 'kick') {
    kicked = true;
    setNetState('err', '已断开');
    setOverlay(true, '已被主机断开连接', '刷新页面可重新加入');
    return;
  }

  if (msg.type === 'error') {
    setOverlay(true, '连接人数已满', String(msg.message || '请稍后再试'));
  }
}

function clearConnectTimeout(): void {
  if (connectTimeout !== null) {
    window.clearTimeout(connectTimeout);
    connectTimeout = null;
  }
}

function dropConnection(): void {
  clearConnectTimeout();
  const old = conn;
  conn = null;
  if (old) {
    try {
      old.close();
    } catch {
      // ignore
    }
  }
}

function scheduleReconnect(): void {
  if (kicked || reconnectTimer !== null) return;
  const delay = reconnectDelay;
  reconnectDelay = Math.min(4000, Math.round(reconnectDelay * 1.35));
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

/** Dial the game page over a WebRTC DataChannel (creating our own PeerJS identity first if needed). */
function connect(): void {
  if (kicked) return;
  if (!roomId) {
    setNetState('err', '无房间');
    setOverlay(true, '缺少房间号', '请用手机扫描游戏页面上的二维码打开本页');
    return;
  }

  if (!peer || peer.destroyed) {
    startPeer();
    return;
  }
  if (peer.disconnected) {
    // Broker link dropped; re-register before dialing (existing channels are unaffected)
    peer.reconnect();
    return;
  }

  dropConnection();
  setNetState('connecting', '连接中');

  const metadata: PhoneConnectMetadata = { clientId };
  const c = peer.connect(hostPeerIdForRoom(roomId), { ...PHONE_CONN_OPTIONS, metadata });
  conn = c;

  // ICE can stall silently (e.g. AP isolation); give up and retry instead of hanging forever
  connectTimeout = window.setTimeout(() => {
    if (conn !== c || c.open) return;
    dropConnection();
    setOverlay(true, '连接游戏主机超时，正在重试...', '请确认电脑游戏页面已打开，且手机与电脑连接在同一 Wi-Fi');
    scheduleReconnect();
  }, 12000);

  c.on('open', () => {
    if (conn !== c) return;
    clearConnectTimeout();
    reconnectDelay = 600;
    lastHostMessageAt = performance.now();
    setNetState('ok', '-- ms');
    sendState(true);
  });

  c.on('data', (raw) => {
    if (conn !== c) return;
    const msg = raw as Record<string, unknown> | null;
    if (msg && typeof msg === 'object') handleHostMessage(msg);
  });

  const onGone = () => {
    if (conn !== c) return;
    conn = null;
    clearConnectTimeout();
    if (kicked) return;
    setNetState('err', '重连中');
    setOverlay(true, '连接已断开，正在重连...', '电脑游戏页面可能已关闭或正在刷新');
    scheduleReconnect();
  };
  c.on('close', onGone);
  c.on('error', onGone);
}

function startPeer(): void {
  setNetState('connecting', '连接中');
  setOverlay(true, '正在连接游戏主机...', '请确保电脑上的游戏页面已打开');

  const p = new Peer(PHONE_PEER_OPTIONS);
  peer = p;

  p.on('open', () => {
    if (peer !== p) return;
    connect();
  });

  p.on('error', (err) => {
    if (peer !== p) return;
    const type = (err as { type?: string }).type ?? '';
    if (type === 'peer-unavailable') {
      // Host page isn't registered right now (closed / refreshing) — keep polling
      dropConnection();
      setNetState('err', '等待主机');
      setOverlay(true, '等待电脑游戏窗口...', '请在电脑浏览器打开 Kitty Brawl 游戏页面');
      scheduleReconnect();
      return;
    }
    if (type === 'browser-incompatible') {
      setNetState('err', '不支持');
      setOverlay(true, '此浏览器不支持 WebRTC', '请换用系统自带浏览器（Safari / Chrome）打开');
      return;
    }
    setNetState('err', '重连中');
    setOverlay(true, '无法连接握手服务器，正在重试...', '手机需要能访问互联网（仅用于建立连接）');
    if (p.destroyed) peer = null;
    scheduleReconnect();
  });

  p.on('disconnected', () => {
    if (peer !== p || p.destroyed) return;
    // Only matters for new connections; an open DataChannel keeps working
    if (!conn || !conn.open) scheduleReconnect();
  });
}

// Live RTT ping (also serves as the host's liveness signal) + host silence detection
window.setInterval(() => {
  if (!conn || !conn.open) return;
  if (performance.now() - lastHostMessageAt > PHONE_LINK_TIMEOUT_MS) {
    dropConnection();
    setNetState('err', '重连中');
    setOverlay(true, '主机无响应，正在重连...', '请保持在同一局域网');
    scheduleReconnect();
    return;
  }
  sendToHost({ type: 'ping', t: performance.now() });
}, PHONE_PING_INTERVAL_MS);

// ---------------------------------------------------------------------------
// Floating Virtual Joystick (multi-touch pointer tracking)
// ---------------------------------------------------------------------------
let stickPointerId: number | null = null;
let stickOriginX = 0;
let stickOriginY = 0;
const STICK_MAX_RADIUS = 56;

function resetStickVisual(): void {
  stickBaseEl.classList.remove('active');
  stickBaseEl.style.left = '50%';
  stickBaseEl.style.top = '52%';
  stickKnobEl.style.transform = 'translate3d(0, 0, 0)';
}

function updateStickFromPointer(clientX: number, clientY: number): void {
  const dx = clientX - stickOriginX;
  const dy = clientY - stickOriginY;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(STICK_MAX_RADIUS, dist);
  const nx = dist > 1 ? (dx / dist) * clamped : 0;
  const ny = dist > 1 ? (dy / dist) * clamped : 0;

  stickKnobEl.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;

  const normX = nx / STICK_MAX_RADIUS;
  const normY = ny / STICK_MAX_RADIUS;
  // Light inner deadzone to avoid jitter while resting thumb
  const mag = Math.hypot(normX, normY);
  if (mag < 0.08) {
    stickX = 0;
    stickY = 0;
  } else {
    stickX = normX;
    stickY = normY;
  }
  sendState(false);
}

stickZoneEl.addEventListener('pointerdown', (e) => {
  if (stickPointerId !== null) return;
  e.preventDefault();
  void requestWakeLock();
  stickPointerId = e.pointerId;
  stickZoneEl.setPointerCapture(e.pointerId);

  const rect = stickZoneEl.getBoundingClientRect();
  // Anchor floating joystick right where thumb touches (clamped inside safe bounds)
  const pad = 76;
  const relX = Math.max(pad, Math.min(rect.width - pad, e.clientX - rect.left));
  const relY = Math.max(pad, Math.min(rect.height - pad, e.clientY - rect.top));
  stickOriginX = rect.left + relX;
  stickOriginY = rect.top + relY;

  stickBaseEl.style.left = `${relX}px`;
  stickBaseEl.style.top = `${relY}px`;
  stickBaseEl.classList.add('active');
  updateStickFromPointer(e.clientX, e.clientY);
});

stickZoneEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickPointerId) return;
  e.preventDefault();
  updateStickFromPointer(e.clientX, e.clientY);
});

function releaseStick(e: PointerEvent): void {
  if (e.pointerId !== stickPointerId) return;
  e.preventDefault();
  stickPointerId = null;
  stickX = 0;
  stickY = 0;
  resetStickVisual();
  sendState(true);
}

stickZoneEl.addEventListener('pointerup', releaseStick);
stickZoneEl.addEventListener('pointercancel', releaseStick);
stickZoneEl.addEventListener('lostpointercapture', releaseStick);

// ---------------------------------------------------------------------------
// Action Buttons + Menu Button (independent multi-touch per pointerId)
// ---------------------------------------------------------------------------
const activeButtonPointers = new Map<number, { bit: number; el: HTMLElement }>();

function recomputeButtonMask(): void {
  let mask = 0;
  for (const item of activeButtonPointers.values()) {
    mask |= item.bit;
  }
  if (mask !== buttonMask) {
    buttonMask = mask;
    sendState(true);
  }
}

function bindButton(el: HTMLElement, bitKey: string): void {
  const bit = BIT_MAP[bitKey];
  if (!bit) return;

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    void requestWakeLock();
    el.setPointerCapture(e.pointerId);
    activeButtonPointers.set(e.pointerId, { bit, el });
    el.classList.add('pressed');
    vibrate(10);
    recomputeButtonMask();
  });

  const release = (e: PointerEvent) => {
    if (!activeButtonPointers.has(e.pointerId)) return;
    e.preventDefault();
    activeButtonPointers.delete(e.pointerId);
    // Only remove pressed styling if no other finger is holding this same button
    const stillHeld = Array.from(activeButtonPointers.values()).some((item) => item.el === el);
    if (!stillHeld) el.classList.remove('pressed');
    recomputeButtonMask();
  };

  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
}

document.querySelectorAll<HTMLElement>('[data-bit]').forEach((el) => {
  bindButton(el, el.dataset.bit || '');
});
bindButton(btnMenuEl, 'menu');

// Fullscreen toggle (where supported; iOS Safari falls back gracefully)
btnFullEl.addEventListener('click', () => {
  void requestWakeLock();
  const doc = document as Document & {
    webkitFullscreenElement?: Element;
    webkitExitFullscreen?: () => Promise<void>;
  };
  const root = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void>;
  };
  if (doc.fullscreenElement || doc.webkitFullscreenElement) {
    void (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
    btnFullEl.textContent = '全屏';
  } else {
    void (root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.());
    btnFullEl.textContent = '退出';
  }
});

// Orientation hint
function updateOrientationHint(): void {
  rotateHintEl.hidden = window.innerWidth >= window.innerHeight;
}
updateOrientationHint();
window.addEventListener('resize', updateOrientationHint);
window.addEventListener('orientationchange', updateOrientationHint);

// Safety reset when phone locks screen or switches apps so cat never gets stuck moving
function clearAllInputs(): void {
  stickPointerId = null;
  stickX = 0;
  stickY = 0;
  resetStickVisual();
  for (const item of activeButtonPointers.values()) {
    item.el.classList.remove('pressed');
  }
  activeButtonPointers.clear();
  buttonMask = 0;
  sendState(true);
}

window.addEventListener('blur', clearAllInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearAllInputs();
});

// Prevent iOS pinch-zoom gestures
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

connect();
