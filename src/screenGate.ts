import { isZh, onLocaleChange, t, toggleLocale } from './i18n';
import {
  enterFullscreen,
  isFullscreenShortcut,
  isFullscreenSupported,
  toggleFullscreen,
} from './ui/fullscreen';

export const MIN_VIEWPORT_WIDTH = 720;
export const MIN_VIEWPORT_HEIGHT = 520;

const ALLOW_SMALL_SCREEN_CLASS = 'allow-small-screen';

let gateActive = false;
let gameBooted = false;
let initialized = false;
let onReadyCallback: (() => void) | null = null;

function isForcedByUrl(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('force') === '1';
  } catch {
    return false;
  }
}

/** True when the physical display itself cannot fit the minimum playable viewport (e.g. a phone). */
function isSmallPhysicalDevice(): boolean {
  const sw = window.screen?.width ?? 0;
  const sh = window.screen?.height ?? 0;
  if (sw <= 0 || sh <= 0) return false;
  return (
    Math.max(sw, sh) < MIN_VIEWPORT_WIDTH ||
    Math.min(sw, sh) < MIN_VIEWPORT_HEIGHT
  );
}

/** True when the current viewport (or coarse-pointer small device) is below the supported size. */
export function isViewportTooSmall(): boolean {
  if (isForcedByUrl()) return false;
  if (window.innerWidth < MIN_VIEWPORT_WIDTH || window.innerHeight < MIN_VIEWPORT_HEIGHT) {
    return true;
  }
  // Catches mobile "Request Desktop Website" where innerWidth is inflated (e.g. 980px) on a phone display
  if (
    isSmallPhysicalDevice() &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  ) {
    return true;
  }
  return false;
}

/** True while the small-screen overlay is blocking gameplay. */
export function isScreenGateActive(): boolean {
  return gateActive;
}

/** Marks that the main game runtime has booted so copy reflects resuming instead of starting. */
export function markGameBooted(): void {
  gameBooted = true;
  if (gateActive) syncGateUi();
}

function syncGateUi(): void {
  const root = document.getElementById('screen-gate');
  if (!root) return;

  root.classList.toggle('active', gateActive);
  root.setAttribute('aria-hidden', gateActive ? 'false' : 'true');
  if (!gateActive) return;

  const titleEl = document.getElementById('screen-gate-title');
  const descEl = document.getElementById('screen-gate-desc');
  const hintEl = document.getElementById('screen-gate-hint');
  const fsBtn = document.getElementById('screen-gate-fullscreen') as HTMLButtonElement | null;
  const langBtn = document.getElementById('screen-gate-lang') as HTMLButtonElement | null;

  if (langBtn) {
    langBtn.textContent = isZh() ? '🌐 中文 / EN' : '🌐 EN / 中文';
  }
  if (fsBtn) {
    fsBtn.textContent = t('gate.enterFullscreen');
  }

  const smallDevice = !gameBooted && isSmallPhysicalDevice();

  if (smallDevice) {
    if (titleEl) titleEl.textContent = t('gate.largerTitle');
    if (descEl) {
      descEl.textContent = t('gate.largerDesc');
    }
    if (hintEl) {
      hintEl.textContent = t('gate.largerHint');
    }
    if (fsBtn) fsBtn.hidden = true;
  } else {
    if (titleEl) titleEl.textContent = t('gate.windowTitle');
    if (descEl) {
      descEl.textContent = gameBooted ? t('gate.windowDescResume') : t('gate.windowDescStart');
    }
    if (hintEl) {
      hintEl.textContent = t('gate.minSize', { w: MIN_VIEWPORT_WIDTH, h: MIN_VIEWPORT_HEIGHT });
    }
    if (fsBtn) fsBtn.hidden = !isFullscreenSupported();
  }
}

function evaluateGate(): void {
  const blocked = isViewportTooSmall();
  gateActive = blocked;
  syncGateUi();

  if (!blocked && onReadyCallback) {
    const cb = onReadyCallback;
    onReadyCallback = null;
    cb();
  }
}

/**
 * Initializes the small-screen gate before heavy game assets are loaded.
 * Calls `onReady` immediately when the screen is large enough, or defers until
 * the window is resized above the minimum threshold.
 */
export function initScreenGate(onReady: () => void): void {
  if (isForcedByUrl()) {
    document.documentElement.classList.add(ALLOW_SMALL_SCREEN_CLASS);
    gateActive = false;
    onReady();
    return;
  }

  onReadyCallback = onReady;

  if (!initialized) {
    initialized = true;

    const fsBtn = document.getElementById('screen-gate-fullscreen');
    fsBtn?.addEventListener('click', () => {
      void enterFullscreen();
    });
    const langBtn = document.getElementById('screen-gate-lang');
    langBtn?.addEventListener('click', () => {
      toggleLocale();
    });
    onLocaleChange(() => {
      if (gateActive) syncGateUi();
    });

    // Prevent keyboard navigation/input from leaking to the game behind the overlay
    window.addEventListener(
      'keydown',
      (e) => {
        if (!gateActive) return;
        if (isFullscreenShortcut(e) && (gameBooted || !isSmallPhysicalDevice())) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) void toggleFullscreen();
          return;
        }
        if (!e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      { capture: true }
    );

    const onViewportChange = () => evaluateGate();
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('orientationchange', onViewportChange, { passive: true });
  }

  evaluateGate();
}
