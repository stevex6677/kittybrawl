import './style.css';
import Peer, { type DataConnection } from 'peerjs';
import { I18nKey, initI18n, isZh, onLocaleChange, t, toggleLocale } from '../i18n';
import {
  PHONE_BTN_DART,
  PHONE_BTN_DASH,
  PHONE_BTN_JUMP,
  PHONE_BTN_L,
  PHONE_BTN_MELEE,
  PHONE_BTN_MENU,
  PHONE_BTN_MINUS,
  PHONE_BTN_R,
  PHONE_BTN_ZL,
  PHONE_BTN_ZR,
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
const overlayEl = document.getElementById('pad-overlay') as HTMLElement;
const overlayTitleEl = document.getElementById('pad-overlay-title') as HTMLElement;
const overlaySubEl = document.getElementById('pad-overlay-sub') as HTMLElement;

const stickZoneEl = document.getElementById('stick-zone') as HTMLElement;
const stickBaseEl = document.getElementById('stick-base') as HTMLElement;
const stickKnobEl = document.getElementById('stick-knob') as HTMLElement;
const btnMenuEl = document.getElementById('btn-menu') as HTMLButtonElement;
const btnLangEl = document.getElementById('btn-lang') as HTMLButtonElement;
const btnFullEl = document.getElementById('btn-full') as HTMLButtonElement;
const rangedLabel = document.querySelector<HTMLElement>('#btn-dart .btn-label')!;
const pawLabel = document.querySelector<HTMLElement>('#btn-melee .btn-label')!;
const dashLabel = document.querySelector<HTMLElement>('#btn-dash .btn-label')!;
const btnJumpEl = document.getElementById('btn-jump') as HTMLButtonElement;
const btnJumpLabelEl = document.getElementById('btn-jump-label') as HTMLElement;

initI18n();
let lastFeedback: PhoneFeedbackPayload | null = null;
let hasReceivedWelcome = false;

function syncPadLocale(): void {
  document.title = t('app.controllerTitle');
  btnLangEl.textContent = isZh() ? 'EN' : '中文';
  btnLangEl.setAttribute('aria-label', isZh() ? 'Switch to English' : '切换为中文');
  const caption = document.querySelector('.zone-caption');
  if (caption) caption.textContent = t('pad.dragToMove');
  dashLabel.textContent = t('pad.dashBack');
  if (!lastFeedback) {
    if (!hasReceivedWelcome) {
      badgeEl.textContent = t('pad.connecting');
      catNameEl.textContent = t('pad.defaultTitle');
    } else {
      badgeEl.textContent = t('pad.phoneNum', { n: assignedSlot + 1 });
      catNameEl.textContent = t('pad.connectedJoin');
    }
    btnJumpLabelEl.textContent = t('pad.jump');
    rangedLabel.textContent = t('pad.springAim');
    pawLabel.textContent = t('pad.swipeOk');
  } else {
    applyFeedback(lastFeedback);
  }
  const setText = (sel: string, key: I18nKey) => {
    const el = document.querySelector(sel);
    if (el) el.textContent = t(key);
  };
  setText('.pad-layout-title', 'pad.customize');
  setText('#tab-layout-buttons', 'pad.tabButtons');
  setText('#tab-layout-stick', 'pad.tabStick');
  setText('#layout-pane-buttons .pad-layout-hint', 'pad.hintButtons');
  setText('#layout-pane-buttons .pad-layout-row:nth-of-type(1) span', 'pad.spacing');
  setText('#layout-pane-buttons .pad-layout-row:nth-of-type(2) span', 'pad.size');
  setText('#layout-pane-stick .pad-layout-hint', 'pad.hintStick');
  setText('#layout-pane-stick .pad-layout-row span', 'pad.travel');
  setText('#layout-reset', 'common.reset');
  setText('#layout-done', 'common.done');
  setText('#btn-room', 'pad.enterRoom');
  setText('#btn-overlay-layout', 'pad.layout');
  setText('#btn-overlay-help', 'pad.help');
  setText('#pad-help-title', 'pad.helpTitle');
  setText('#btn-help-done', 'pad.helpGotIt');
  if (!overlayEl.hidden && !kicked) {
    overlayTitleEl.textContent = t('pad.overlayConnecting');
    overlaySubEl.textContent = t('pad.overlayWifi');
  }
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as I18nKey);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml as I18nKey);
  });
}

btnLangEl.addEventListener('click', () => toggleLocale());
onLocaleChange(() => {
  syncPadLocale();
  syncFullButton();
});

const BIT_MAP: Record<string, number> = {
  dash: PHONE_BTN_DASH,
  melee: PHONE_BTN_MELEE,
  dart: PHONE_BTN_DART,
  jump: PHONE_BTN_JUMP,
  l: PHONE_BTN_L,
  r: PHONE_BTN_R,
  zl: PHONE_BTN_ZL,
  zr: PHONE_BTN_ZR,
  minus: PHONE_BTN_MINUS,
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
  lastFeedback = fb;
  if (fb.color) {
    document.documentElement.style.setProperty('--pc', fb.color);
  }
  badgeEl.textContent = fb.playerLabel || `P${(fb.playerId ?? assignedSlot) + 1}`;
  if (fb.phase === 'playing') {
    catNameEl.textContent = fb.alive ? fb.breedName : t('pad.knockedOut', { breed: fb.breedName });
    hpWrapEl.hidden = false;
    const pct = Math.max(0, Math.min(100, (fb.hp / Math.max(1, fb.maxHp)) * 100));
    hpFillEl.style.width = `${pct}%`;
    hpFillEl.classList.toggle('low', pct <= 30);
    appEl.classList.toggle('eliminated', !fb.alive);
  } else if (fb.phase === 'lobby') {
    catNameEl.textContent = fb.breedName ? t('pad.picking', { breed: fb.breedName }) : t('pad.inLobby');
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else if (fb.phase === 'results') {
    catNameEl.textContent = fb.breedName ? t('pad.roundOverBreed', { breed: fb.breedName }) : t('pad.roundOver');
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  } else {
    catNameEl.textContent = t('pad.pressAToJoin');
    hpWrapEl.hidden = true;
    appEl.classList.remove('eliminated');
  }

  const wpSeat = fb.phase === 'playing' ? fb.waterParkSeat : undefined;
  if (wpSeat === 'solo') {
    pawLabel.textContent = t('pad.paddleBash');
    rangedLabel.textContent =
      fb.water !== undefined
        ? `${fb.waterReady ? t('pad.power') : t('pad.water')} · ${fb.water}`
        : t('pad.waterGun');
    btnJumpEl.classList.remove('skill-ready');
    btnJumpLabelEl.textContent = fb.canDisembark ? t('pad.holdExit') : '—';
  } else if (wpSeat === 'driver') {
    pawLabel.textContent = t('pad.paddleBash');
    rangedLabel.textContent = '—';
    btnJumpEl.classList.remove('skill-ready');
    btnJumpLabelEl.textContent = fb.canDisembark ? t('pad.swapHoldExit') : t('pad.swapSeat');
  } else if (wpSeat === 'gunner') {
    pawLabel.textContent = t('pad.lickFish');
    rangedLabel.textContent =
      fb.water !== undefined
        ? `${fb.waterReady ? t('pad.power') : t('pad.water')} · ${fb.water}`
        : t('pad.waterGun');
    btnJumpEl.classList.remove('skill-ready');
    btnJumpLabelEl.textContent = fb.canDisembark ? t('pad.swapHoldExit') : t('pad.swapSeat');
  } else if (wpSeat === 'dock') {
    pawLabel.textContent = t('pad.boardBoat');
    rangedLabel.textContent = '—';
    btnJumpEl.classList.remove('skill-ready');
    btnJumpLabelEl.textContent = t('pad.boardBoat');
  } else {
    rangedLabel.textContent = fb.water !== undefined ? `${fb.waterReady ? t('pad.power') : t('pad.water')} · ${fb.water}`
      : fb.snowballs !== undefined
        ? fb.snowballs === 0 && fb.snowPack
          ? t('pad.holdPack')
          : `${t('pad.snow')} · ${fb.snowballs}`
        : t('pad.springAim');
    pawLabel.textContent = t('pad.swipeOk');
    btnJumpEl.classList.toggle('skill-ready', Boolean(fb.skillReady && fb.alive));
    btnJumpLabelEl.textContent = fb.skillReady ? t('pad.holdSkill') : t('pad.jump');
  }
}

function handleHostMessage(msg: Record<string, unknown>): void {
  lastHostMessageAt = performance.now();

  if (msg.type === 'welcome') {
    hasReceivedWelcome = true;
    storageSet(LAST_ROOM_KEY, roomId);
    assignedSlot = typeof msg.slot === 'number' ? msg.slot : 0;
    badgeEl.textContent = t('pad.phoneNum', { n: assignedSlot + 1 });
    setOverlay(false);
    catNameEl.textContent = t('pad.connectedJoin');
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
    setNetState('err', t('common.offline'));
    setOverlay(true, t('pad.kickedTitle'), t('pad.kickedSub'));
    return;
  }

  if (msg.type === 'error') {
    setOverlay(true, t('pad.slotsFullTitle'), String(msg.message || t('pad.slotsFullSub')));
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
// Forced-landscape coordinate mapping (when viewport is portrait, .pad-app is
// rotated +90deg clockwise so the gamepad is always landscape)
// ---------------------------------------------------------------------------
let isForcedLandscape = false;

function toLocalPoint(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  if (isForcedLandscape) {
    return {
      x: clientY - rect.top,
      y: rect.right - clientX,
    };
  }
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

function toLocalDelta(dx: number, dy: number): { dx: number; dy: number } {
  if (isForcedLandscape) {
    return { dx: dy, dy: -dx };
  }
  return { dx, dy };
}

// ---------------------------------------------------------------------------
// Floating Virtual Joystick (follow-origin multi-touch pointer tracking)
// ---------------------------------------------------------------------------
let stickPointerId: number | null = null;
let stickOriginX = 0;
let stickOriginY = 0;
const DEFAULT_STICK_TRAVEL_PX = 56;
const STICK_DEADZONE = 0.08;
const STICK_FULL_TILT_RATIO = 0.8;
let activeStickMaxRadius = DEFAULT_STICK_TRAVEL_PX;

function resetStickVisual(): void {
  stickBaseEl.classList.remove('active');
  stickBaseEl.style.left = '';
  stickBaseEl.style.top = '';
  stickKnobEl.style.transform = 'translate3d(0, 0, 0)';
}

function clampStickOrigin(x: number, y: number): { x: number; y: number } {
  const zoneW = stickZoneEl.clientWidth || 1;
  const zoneH = stickZoneEl.clientHeight || 1;
  const minX = Math.min(12, zoneW / 2);
  const maxX = Math.max(minX, zoneW - 24);
  const minY = Math.min(24, zoneH / 2);
  const maxY = Math.max(minY, zoneH - 12);
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

function updateStickFromLocal(localX: number, localY: number): void {
  const maxR = activeStickMaxRadius;
  let dx = localX - stickOriginX;
  let dy = localY - stickOriginY;
  let dist = Math.hypot(dx, dy);

  // Follow-origin: pull the joystick center along behind the thumb once it drags
  // past max travel so reversing direction is always immediate instead of sluggish.
  if (dist > maxR) {
    const ux = dx / dist;
    const uy = dy / dist;
    const nextOrigin = clampStickOrigin(localX - ux * maxR, localY - uy * maxR);
    stickOriginX = nextOrigin.x;
    stickOriginY = nextOrigin.y;
    stickBaseEl.style.left = `${stickOriginX.toFixed(1)}px`;
    stickBaseEl.style.top = `${stickOriginY.toFixed(1)}px`;
    dx = localX - stickOriginX;
    dy = localY - stickOriginY;
    dist = Math.hypot(dx, dy);
  }

  const clamped = Math.min(maxR, dist);
  const nx = dist > 1 ? (dx / dist) * clamped : 0;
  const ny = dist > 1 ? (dy / dist) * clamped : 0;

  stickKnobEl.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;

  const rawMag = dist / maxR;
  // Light inner deadzone to avoid jitter; reach full 1.0 speed at 80% travel so
  // eyes-free thumb drift doesn't unintentionally slow down movement.
  if (rawMag <= STICK_DEADZONE || dist <= 1) {
    stickX = 0;
    stickY = 0;
  } else {
    const scaledMag = Math.min(
      1,
      (rawMag - STICK_DEADZONE) / (STICK_FULL_TILT_RATIO - STICK_DEADZONE)
    );
    stickX = (dx / dist) * scaledMag;
    stickY = (dy / dist) * scaledMag;
  }
  sendState(false);
}

stickZoneEl.addEventListener('pointerdown', (e) => {
  if (layoutEditing || stickPointerId !== null) return;
  e.preventDefault();
  void requestWakeLock();
  stickPointerId = e.pointerId;
  stickZoneEl.setPointerCapture(e.pointerId);

  const pt = toLocalPoint(stickZoneEl, e.clientX, e.clientY);
  // Anchor floating joystick right where thumb touches (avoiding accidental edge lurch)
  const origin = clampStickOrigin(pt.x, pt.y);
  stickOriginX = origin.x;
  stickOriginY = origin.y;

  stickBaseEl.style.left = `${origin.x.toFixed(1)}px`;
  stickBaseEl.style.top = `${origin.y.toFixed(1)}px`;
  stickBaseEl.classList.add('active');
  updateStickFromLocal(pt.x, pt.y);
});

stickZoneEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickPointerId) return;
  e.preventDefault();
  const pt = toLocalPoint(stickZoneEl, e.clientX, e.clientY);
  updateStickFromLocal(pt.x, pt.y);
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
// Action, shoulder (L / R / ZL / ZR) and system (− / +) buttons (independent multi-touch per pointerId)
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
    if (layoutEditing) return; // no game input while customizing the layout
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
// Controls layout: buttons (spacing / size / position) & stick (travel / position)
// ---------------------------------------------------------------------------
const LAYOUT_KEY = 'kitty_brawl_pad_layout_v1';
const DEFAULT_DIST_PX = 86;
const MIN_DIST_PX = 58;
const MAX_DIST_PX = 130;
/** Radius of the biggest button (A) at scale 1 — used for overlap + edge clamping. */
const MAX_BTN_RADIUS_PX = 46;
const MIN_STICK_TRAVEL_PCT = 55;
const MAX_STICK_TRAVEL_PCT = 160;
const STICK_RING_PADDING_PX = 20;

interface PadLayout {
  /** 0..100 slider value mapped onto MIN..MAX centre-to-button distance */
  spacing: number;
  /** Button size in percent (75..130) */
  size: number;
  /** Button cluster centre as a fraction of the buttons zone (0..1) */
  x: number;
  y: number;
  /** Resting joystick centre as a fraction of the stick zone (0..1) */
  stickX: number;
  stickY: number;
  /** Joystick travel radius in percent of DEFAULT_STICK_TRAVEL_PX (55..160) */
  stickTravel: number;
}

const DEFAULT_LAYOUT: PadLayout = {
  spacing: Math.round(((DEFAULT_DIST_PX - MIN_DIST_PX) / (MAX_DIST_PX - MIN_DIST_PX)) * 100),
  size: 100,
  x: 0.5,
  y: 0.5,
  stickX: 0.34,
  stickY: 0.64,
  stickTravel: 100,
};

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
}

function loadLayout(): PadLayout {
  try {
    const raw = JSON.parse(storageGet(LAYOUT_KEY) || 'null') as Partial<PadLayout> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_LAYOUT };
    return {
      spacing: clampNum(raw.spacing, 0, 100, DEFAULT_LAYOUT.spacing),
      size: clampNum(raw.size, 75, 130, DEFAULT_LAYOUT.size),
      x: clampNum(raw.x, 0, 1, DEFAULT_LAYOUT.x),
      y: clampNum(raw.y, 0, 1, DEFAULT_LAYOUT.y),
      stickX: clampNum(raw.stickX, 0, 1, DEFAULT_LAYOUT.stickX),
      stickY: clampNum(raw.stickY, 0, 1, DEFAULT_LAYOUT.stickY),
      stickTravel: clampNum(
        raw.stickTravel,
        MIN_STICK_TRAVEL_PCT,
        MAX_STICK_TRAVEL_PCT,
        DEFAULT_LAYOUT.stickTravel
      ),
    };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

type LayoutTab = 'buttons' | 'stick';

let layout = loadLayout();
let layoutEditing = false;
let layoutTab: LayoutTab = 'buttons';

const buttonsZoneEl = document.querySelector('.buttons-zone') as HTMLElement;
const diamondEl = document.querySelector('.btn-diamond') as HTMLElement;
const layoutPanelEl = document.getElementById('pad-layout-panel') as HTMLElement;
const tabButtonsEl = document.getElementById('tab-layout-buttons') as HTMLButtonElement;
const tabStickEl = document.getElementById('tab-layout-stick') as HTMLButtonElement;
const paneButtonsEl = document.getElementById('layout-pane-buttons') as HTMLElement;
const paneStickEl = document.getElementById('layout-pane-stick') as HTMLElement;
const spacingInput = document.getElementById('layout-spacing') as HTMLInputElement;
const sizeInput = document.getElementById('layout-size') as HTMLInputElement;
const spacingVal = document.getElementById('layout-spacing-val') as HTMLOutputElement;
const sizeVal = document.getElementById('layout-size-val') as HTMLOutputElement;
const stickTravelInput = document.getElementById('layout-stick-travel') as HTMLInputElement;
const stickTravelVal = document.getElementById('layout-stick-travel-val') as HTMLOutputElement;

function layoutMetrics(l: PadLayout): { scale: number; dist: number; extent: number } {
  const scale = l.size / 100;
  const wanted = MIN_DIST_PX + (l.spacing / 100) * (MAX_DIST_PX - MIN_DIST_PX);
  // Neighbouring buttons sit dist·√2 apart; never let them overlap
  const minNoOverlap = ((MAX_BTN_RADIUS_PX + 40) * scale) / Math.SQRT2 + 2;
  const dist = Math.max(wanted, minNoOverlap);
  return { scale, dist, extent: dist + MAX_BTN_RADIUS_PX * scale + 6 };
}

function stickMetrics(l: PadLayout): { travel: number; baseRadius: number; extent: number } {
  const travel = DEFAULT_STICK_TRAVEL_PX * (l.stickTravel / 100);
  const baseRadius = travel + STICK_RING_PADDING_PX;
  return { travel, baseRadius, extent: baseRadius + 10 };
}

/** Keep the whole button cluster on-screen inside the buttons zone. */
function clampedCentre(l: PadLayout): { x: number; y: number } {
  const { extent } = layoutMetrics(l);
  const w = buttonsZoneEl.clientWidth || 1;
  const h = buttonsZoneEl.clientHeight || 1;
  const fit = (v: number, size: number) =>
    size <= extent * 2 ? 0.5 : Math.max(extent / size, Math.min(1 - extent / size, v));
  return { x: fit(l.x, w), y: fit(l.y, h) };
}

/** Keep the resting joystick on-screen inside the stick zone. */
function clampedStickCentre(l: PadLayout): { x: number; y: number } {
  const { extent } = stickMetrics(l);
  const w = stickZoneEl.clientWidth || 1;
  const h = stickZoneEl.clientHeight || 1;
  const fit = (v: number, size: number) =>
    size <= extent * 2 ? 0.5 : Math.max(extent / size, Math.min(1 - extent / size, v));
  return { x: fit(l.stickX, w), y: fit(l.stickY, h) };
}

function applyLayout(): void {
  const { scale, dist } = layoutMetrics(layout);
  const c = clampedCentre(layout);
  diamondEl.style.setProperty('--btn-dist', `${dist.toFixed(1)}px`);
  diamondEl.style.setProperty('--btn-scale', scale.toFixed(3));
  diamondEl.style.setProperty('--cluster-x', c.x.toFixed(4));
  diamondEl.style.setProperty('--cluster-y', c.y.toFixed(4));
  spacingInput.value = String(layout.spacing);
  sizeInput.value = String(layout.size);
  spacingVal.textContent = `${Math.round((dist / DEFAULT_DIST_PX) * 100)}%`;
  sizeVal.textContent = `${layout.size}%`;

  const sm = stickMetrics(layout);
  const sc = clampedStickCentre(layout);
  activeStickMaxRadius = sm.travel;
  stickZoneEl.style.setProperty('--stick-size', `${(sm.baseRadius * 2).toFixed(1)}px`);
  stickZoneEl.style.setProperty('--stick-x', sc.x.toFixed(4));
  stickZoneEl.style.setProperty('--stick-y', sc.y.toFixed(4));
  stickTravelInput.value = String(layout.stickTravel);
  stickTravelVal.textContent = `${layout.stickTravel}%`;
}

function saveLayout(): void {
  storageSet(LAYOUT_KEY, JSON.stringify(layout));
}

function setLayoutTab(tab: LayoutTab): void {
  layoutTab = tab;
  const isButtons = tab === 'buttons';
  tabButtonsEl.classList.toggle('active', isButtons);
  tabButtonsEl.setAttribute('aria-selected', String(isButtons));
  tabStickEl.classList.toggle('active', !isButtons);
  tabStickEl.setAttribute('aria-selected', String(!isButtons));
  paneButtonsEl.hidden = !isButtons;
  paneStickEl.hidden = isButtons;
  appEl.classList.toggle('editing-buttons', layoutEditing && isButtons);
  appEl.classList.toggle('editing-stick', layoutEditing && !isButtons);
}

function setLayoutEditing(on: boolean): void {
  layoutEditing = on;
  if (on) clearAllInputs();
  appEl.classList.toggle('layout-editing', on);
  appEl.classList.toggle('editing-buttons', on && layoutTab === 'buttons');
  appEl.classList.toggle('editing-stick', on && layoutTab === 'stick');
  layoutPanelEl.hidden = !on;
  if (!on) saveLayout();
}

tabButtonsEl.addEventListener('click', () => setLayoutTab('buttons'));
tabStickEl.addEventListener('click', () => setLayoutTab('stick'));

spacingInput.addEventListener('input', () => {
  layout.spacing = Number(spacingInput.value);
  applyLayout();
});
sizeInput.addEventListener('input', () => {
  layout.size = Number(sizeInput.value);
  applyLayout();
});
stickTravelInput.addEventListener('input', () => {
  layout.stickTravel = Number(stickTravelInput.value);
  applyLayout();
});
document.getElementById('btn-layout')!.addEventListener('click', () => setLayoutEditing(!layoutEditing));
document.getElementById('btn-overlay-layout')!.addEventListener('click', () => setLayoutEditing(true));
document.getElementById('layout-done')!.addEventListener('click', () => setLayoutEditing(false));
document.getElementById('layout-reset')!.addEventListener('click', () => {
  if (layoutTab === 'buttons') {
    layout.spacing = DEFAULT_LAYOUT.spacing;
    layout.size = DEFAULT_LAYOUT.size;
    layout.x = DEFAULT_LAYOUT.x;
    layout.y = DEFAULT_LAYOUT.y;
  } else {
    layout.stickTravel = DEFAULT_LAYOUT.stickTravel;
    layout.stickX = DEFAULT_LAYOUT.stickX;
    layout.stickY = DEFAULT_LAYOUT.stickY;
  }
  applyLayout();
});

// Drag-to-move (buttons cluster): capture phase so button handlers never see these touches
let dragPointerId: number | null = null;
let dragStart = { px: 0, py: 0, x: 0, y: 0 };

diamondEl.addEventListener(
  'pointerdown',
  (e) => {
    if (!layoutEditing || layoutTab !== 'buttons') return;
    e.preventDefault();
    e.stopPropagation();
    if (dragPointerId !== null) return;
    dragPointerId = e.pointerId;
    diamondEl.setPointerCapture(e.pointerId);
    diamondEl.classList.add('dragging');
    // Start from where the cluster actually is (it may have been clamped)
    const c = clampedCentre(layout);
    dragStart = { px: e.clientX, py: e.clientY, x: c.x, y: c.y };
  },
  { capture: true }
);

diamondEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragPointerId) return;
  e.preventDefault();
  const { dx, dy } = toLocalDelta(e.clientX - dragStart.px, e.clientY - dragStart.py);
  const w = buttonsZoneEl.clientWidth || 1;
  const h = buttonsZoneEl.clientHeight || 1;
  layout.x = Math.max(0, Math.min(1, dragStart.x + dx / w));
  layout.y = Math.max(0, Math.min(1, dragStart.y + dy / h));
  // Store the clamped centre so "drag past the edge" doesn't leave hidden slack
  const c = clampedCentre(layout);
  layout.x = c.x;
  layout.y = c.y;
  applyLayout();
});

function endDrag(e: PointerEvent): void {
  if (e.pointerId !== dragPointerId) return;
  dragPointerId = null;
  diamondEl.classList.remove('dragging');
}
diamondEl.addEventListener('pointerup', endDrag);
diamondEl.addEventListener('pointercancel', endDrag);
diamondEl.addEventListener('lostpointercapture', endDrag);

// Drag-to-move (virtual joystick)
let stickDragPointerId: number | null = null;
let stickDragStart = { px: 0, py: 0, x: 0, y: 0 };

stickBaseEl.addEventListener(
  'pointerdown',
  (e) => {
    if (!layoutEditing || layoutTab !== 'stick') return;
    e.preventDefault();
    e.stopPropagation();
    if (stickDragPointerId !== null) return;
    stickDragPointerId = e.pointerId;
    stickBaseEl.setPointerCapture(e.pointerId);
    stickBaseEl.classList.add('dragging');
    const sc = clampedStickCentre(layout);
    stickDragStart = { px: e.clientX, py: e.clientY, x: sc.x, y: sc.y };
  },
  { capture: true }
);

stickBaseEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickDragPointerId) return;
  e.preventDefault();
  const { dx, dy } = toLocalDelta(e.clientX - stickDragStart.px, e.clientY - stickDragStart.py);
  const w = stickZoneEl.clientWidth || 1;
  const h = stickZoneEl.clientHeight || 1;
  layout.stickX = Math.max(0, Math.min(1, stickDragStart.x + dx / w));
  layout.stickY = Math.max(0, Math.min(1, stickDragStart.y + dy / h));
  const sc = clampedStickCentre(layout);
  layout.stickX = sc.x;
  layout.stickY = sc.y;
  applyLayout();
});

function endStickDrag(e: PointerEvent): void {
  if (e.pointerId !== stickDragPointerId) return;
  stickDragPointerId = null;
  stickBaseEl.classList.remove('dragging');
}
stickBaseEl.addEventListener('pointerup', endStickDrag);
stickBaseEl.addEventListener('pointercancel', endStickDrag);
stickBaseEl.addEventListener('lostpointercapture', endStickDrag);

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
  btnFullEl.textContent = isFullscreen() ? t('pad.exitFull') : t('pad.full');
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

// Force landscape whenever the viewport is taller than wide (e.g. portrait orientation lock on iOS)
function syncOrientation(): void {
  const vpW = Math.round(window.visualViewport?.width ?? window.innerWidth);
  const vpH = Math.round(window.visualViewport?.height ?? window.innerHeight);
  document.documentElement.style.setProperty('--vp-w', `${vpW}px`);
  document.documentElement.style.setProperty('--vp-h', `${vpH}px`);
  const nextForced = vpH > vpW;
  if (nextForced !== isForcedLandscape) {
    isForcedLandscape = nextForced;
    appEl.classList.toggle('force-landscape', isForcedLandscape);
    clearAllInputs();
  }
  applyLayout();
}
syncOrientation();
window.addEventListener('resize', syncOrientation);
window.addEventListener('orientationchange', syncOrientation);
window.visualViewport?.addEventListener('resize', syncOrientation);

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

syncPadLocale();
connect();
