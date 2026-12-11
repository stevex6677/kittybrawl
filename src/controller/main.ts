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

// ---------------------------------------------------------------------------
// Platform detection (fullscreen strategy + which instructions to show)
// ---------------------------------------------------------------------------
type FsDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
const fsDoc = document as FsDocument;

const IS_IOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Launched from a Home Screen icon (no browser UI at all). */
const IS_STANDALONE =
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
/** Element Fullscreen API works here (Android, iPad) — not on iPhone Safari. */
const FS_SUPPORTED = Boolean(document.fullscreenEnabled || fsDoc.webkitFullscreenEnabled);

type HelpPlatform = 'standalone' | 'tap' | 'ios' | 'none';
const HELP_PLATFORM: HelpPlatform = IS_STANDALONE
  ? 'standalone'
  : FS_SUPPORTED
    ? 'tap'
    : IS_IOS
      ? 'ios'
      : 'none';

// ---------------------------------------------------------------------------
// Room code: from the QR URL, remembered for Home Screen launches
// ---------------------------------------------------------------------------
const LAST_ROOM_KEY = 'kitty_brawl_last_room_v1';
const HELP_SEEN_KEY = 'kitty_brawl_pad_help_seen_v1';

function normalizeRoom(raw: string | null | undefined): string {
  const v = (raw || '').trim().toLowerCase();
  return /^[a-z0-9]{4,16}$/.test(v) ? v : '';
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore (private mode)
  }
}

const urlRoom = normalizeRoom(new URLSearchParams(window.location.search).get(PHONE_ROOM_PARAM));
const savedRoom = normalizeRoom(storageGet(LAST_ROOM_KEY));
// A Home Screen app always relaunches its original URL, so a room typed in later
// (saved locally) must win there; in the browser the freshly scanned QR URL wins.
let roomId = IS_STANDALONE ? savedRoom || urlRoom : urlRoom || savedRoom;

const clientId = getOrCreateClientId();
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
    catNameEl.textContent = fb.alive ? fb.breedName : `${fb.breedName} · Knocked out`;
    hpWrapEl.hidden = false;
    const pct = Math.max(0, Math.min(100, (fb.hp / Math.max(1, fb.maxHp)) * 100));
    hpFillEl.style.width = `${pct}%`;
    hpFillEl.classList.toggle('low', pct <= 30);
    appEl.classList.toggle('eliminated', !fb.alive);
  } else if (fb.phase === 'lobby') {
    catNameEl.textContent = fb.breedName ? `Picking · ${fb.breedName}` : 'In the lobby';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else if (fb.phase === 'results') {
    catNameEl.textContent = fb.breedName ? `${fb.breedName} · Round over` : 'Round over';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else {
    catNameEl.textContent = 'Press A to join';
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  }

  btnDartEl.classList.toggle('skill-ready', Boolean(fb.skillReady && fb.alive));
  btnDartLabelEl.textContent = fb.skillReady ? 'Hold for Skill!' : 'Spring / Skill';
}

function handleHostMessage(msg: Record<string, unknown>): void {
  lastHostMessageAt = performance.now();

  if (msg.type === 'welcome') {
    storageSet(LAST_ROOM_KEY, roomId);
    assignedSlot = typeof msg.slot === 'number' ? msg.slot : 0;
    badgeEl.textContent = `Phone ${assignedSlot + 1}`;
    setOverlay(false);
    catNameEl.textContent = 'Connected · Press A to join';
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
    setNetState('err', 'Offline');
    setOverlay(true, 'Disconnected by the host', 'Reload this page to rejoin');
    return;
  }

  if (msg.type === 'error') {
    setOverlay(true, 'All controller slots are full', String(msg.message || 'Please try again later'));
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
    setNetState('err', 'No room');
    setOverlay(
      true,
      'Missing room code',
      'Scan the QR code shown in the game, or tap Enter room code and type the code from the QR window'
    );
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
  setNetState('connecting', 'Connecting');

  const metadata: PhoneConnectMetadata = { clientId };
  const c = peer.connect(hostPeerIdForRoom(roomId), { ...PHONE_CONN_OPTIONS, metadata });
  conn = c;

  // ICE can stall silently (e.g. AP isolation); give up and retry instead of hanging forever
  connectTimeout = window.setTimeout(() => {
    if (conn !== c || c.open) return;
    dropConnection();
    setOverlay(true, 'Connection timed out, retrying...', 'Make sure the game is open on the computer and both devices are on the same Wi-Fi');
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
    setNetState('err', 'Reconnecting');
    setOverlay(true, 'Connection lost, reconnecting...', 'The game page may have been closed or reloaded');
    scheduleReconnect();
  };
  c.on('close', onGone);
  c.on('error', onGone);
}

function startPeer(): void {
  setNetState('connecting', 'Connecting');
  setOverlay(true, 'Connecting to the game...', 'Make sure the game is open on the computer');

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
      setNetState('err', 'Waiting');
      setOverlay(true, 'Waiting for the game...', 'Open Kitty Brawl in the computer\'s browser');
      scheduleReconnect();
      return;
    }
    if (type === 'browser-incompatible') {
      setNetState('err', 'Unsupported');
      setOverlay(true, 'This browser does not support WebRTC', 'Open this page in Safari or Chrome instead');
      return;
    }
    setNetState('err', 'Reconnecting');
    setOverlay(true, 'Can\'t reach the pairing server, retrying...', 'Your phone needs internet access (only to set up the connection)');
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
    setNetState('err', 'Reconnecting');
    setOverlay(true, 'Game not responding, reconnecting...', 'Stay on the same Wi-Fi as the computer');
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

// ---------------------------------------------------------------------------
// Fullscreen: Android / iPad use the Fullscreen API (auto-entered on first tap);
// iPhone Safari can't, so the Full button opens the Add-to-Home-Screen guide.
// ---------------------------------------------------------------------------
let autoFullscreen = true;

function isFullscreen(): boolean {
  return Boolean(document.fullscreenElement || fsDoc.webkitFullscreenElement);
}

function enterFullscreen(): void {
  const root = document.documentElement as FsElement;
  const req = root.requestFullscreen
    ? root.requestFullscreen({ navigationUI: 'hide' })
    : root.webkitRequestFullscreen?.();
  void Promise.resolve(req)
    .then(() => {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      };
      return orientation?.lock?.('landscape');
    })
    .catch(() => {
      // Denied / unsupported — the controller still works in the browser
    });
}

function exitFullscreen(): void {
  void (document.exitFullscreen?.() ?? fsDoc.webkitExitFullscreen?.())?.catch?.(() => {});
}

function syncFullButton(): void {
  if (IS_STANDALONE && !FS_SUPPORTED) {
    btnFullEl.hidden = true; // Home Screen app on iPhone: already fullscreen
    return;
  }
  btnFullEl.textContent = isFullscreen() ? 'Exit' : 'Full';
}

btnFullEl.addEventListener('click', () => {
  void requestWakeLock();
  if (!FS_SUPPORTED) {
    openHelp();
    return;
  }
  if (isFullscreen()) {
    autoFullscreen = false; // respect an explicit exit; don't re-enter on the next tap
    exitFullscreen();
  } else {
    autoFullscreen = true;
    enterFullscreen();
  }
});

if (FS_SUPPORTED) {
  // Browsers only allow fullscreen from a user gesture: piggyback on the first touch
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!autoFullscreen || isFullscreen()) return;
      if (e.target instanceof Node && btnFullEl.contains(e.target)) return;
      enterFullscreen();
    },
    { capture: true }
  );
  document.addEventListener('fullscreenchange', syncFullButton);
  document.addEventListener('webkitfullscreenchange', syncFullButton);
}
syncFullButton();

// ---------------------------------------------------------------------------
// Instructions sheet + manual room code entry
// ---------------------------------------------------------------------------
const helpEl = document.getElementById('pad-help') as HTMLElement;

function openHelp(): void {
  clearAllInputs();
  helpEl.hidden = false;
}

function closeHelp(): void {
  helpEl.hidden = true;
  storageSet(HELP_SEEN_KEY, '1');
}

helpEl.querySelectorAll<HTMLElement>('[data-platform]').forEach((section) => {
  section.hidden = section.dataset.platform !== HELP_PLATFORM;
});

for (const id of ['btn-help', 'btn-overlay-help']) {
  document.getElementById(id)?.addEventListener('click', openHelp);
}
for (const id of ['btn-help-close', 'btn-help-done']) {
  document.getElementById(id)?.addEventListener('click', closeHelp);
}
helpEl.addEventListener('click', (e) => {
  if (e.target === helpEl) closeHelp();
});

// iPhone in Safari: explain Add to Home Screen once, since that's the only way to hide the address bar
if (HELP_PLATFORM === 'ios' && !storageGet(HELP_SEEN_KEY)) {
  openHelp();
}

const btnRoomEl = document.getElementById('btn-room') as HTMLButtonElement;
btnRoomEl.hidden = false;
btnRoomEl.addEventListener('click', () => {
  const entered = window.prompt("Enter the room code shown in the game's QR window:", roomId);
  if (entered === null) return;
  const next = normalizeRoom(entered);
  if (!next) {
    window.alert('Room codes are 4–16 letters or numbers.');
    return;
  }
  roomId = next;
  storageSet(LAST_ROOM_KEY, next);
  const url = new URL(window.location.href);
  url.searchParams.set(PHONE_ROOM_PARAM, next);
  history.replaceState(null, '', url.toString());
  kicked = false;
  reconnectDelay = 600;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  dropConnection();
  connect();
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
