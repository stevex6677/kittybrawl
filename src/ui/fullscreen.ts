import { onLocaleChange, t } from '../i18n';

type FsDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
};

type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void>;
};

const ICON_ENTER =
  '<svg class="fs-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>' +
  '</svg>';

const ICON_EXIT =
  '<svg class="fs-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/>' +
  '</svg>';

function fsDoc(): FsDocument {
  return document as FsDocument;
}

/** True when the browser supports the Element Fullscreen API. */
export function isFullscreenSupported(): boolean {
  const doc = fsDoc();
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

/** True when the document is currently in DOM Fullscreen mode. */
export function isFullscreen(): boolean {
  const doc = fsDoc();
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/** Enters DOM Fullscreen on the root document element (fills the entire display). */
export function enterFullscreen(): Promise<void> {
  if (!isFullscreenSupported() || isFullscreen()) return Promise.resolve();
  const root = document.documentElement as FsElement;
  try {
    const req = root.requestFullscreen
      ? root.requestFullscreen({ navigationUI: 'hide' })
      : root.webkitRequestFullscreen?.();
    return Promise.resolve(req).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

/** Exits DOM Fullscreen mode. */
export function exitFullscreen(): Promise<void> {
  if (!isFullscreen()) return Promise.resolve();
  const doc = fsDoc();
  try {
    const req = doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
    return Promise.resolve(req).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

/** Sets DOM Fullscreen on or off. */
export function setFullscreen(active: boolean): Promise<void> {
  return active ? enterFullscreen() : exitFullscreen();
}

/** Toggles DOM Fullscreen mode. */
export function toggleFullscreen(): Promise<void> {
  return setFullscreen(!isFullscreen());
}

/** Subscribes to browser fullscreen enter/exit transitions (including Esc / OS shortcuts). */
export function onFullscreenChange(listener: (active: boolean) => void): () => void {
  const handler = () => listener(isFullscreen());
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}

/** True for global fullscreen toggle shortcuts: F11 or Alt+Enter (Option+Enter on Mac). */
export function isFullscreenShortcut(e: KeyboardEvent): boolean {
  if (e.code === 'F11' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    return true;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'Enter' || e.code === 'NumpadEnter')) {
    return true;
  }
  return false;
}

export interface FullscreenButtonOptions {
  /** Stop pointerdown from bubbling (e.g. Title screen "click anywhere to start"). */
  stopPointerDown?: boolean;
  /** Compact HUD label ("Full" / "Exit Full") vs standard ("Fullscreen" / "Exit Fullscreen"). */
  compact?: boolean;
}

/**
 * Wires a button to toggle DOM Fullscreen and stay synced with browser fullscreen state.
 * Hides the button automatically on platforms without Fullscreen API support.
 */
export function bindFullscreenButton(
  btn: HTMLButtonElement,
  opts: FullscreenButtonOptions = {}
): () => void {
  if (!isFullscreenSupported()) {
    btn.classList.add('hidden');
    return () => {};
  }

  const sync = (active: boolean) => {
    const label = opts.compact
      ? active
        ? t('fs.exitCompact')
        : t('fs.enter')
      : active
        ? t('fs.exit')
        : t('fs.enter');
    btn.innerHTML = `${active ? ICON_EXIT : ICON_ENTER}<span class="fs-label">${label}</span>`;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', active ? t('fs.ariaExit') : t('fs.ariaEnter'));
    btn.title = active ? t('fs.exitTitle') : t('fs.enterTitle');
  };

  if (opts.stopPointerDown) {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    btn.blur();
    void toggleFullscreen();
  });

  sync(isFullscreen());
  const unsubFs = onFullscreenChange(sync);
  const unsubLang = onLocaleChange(() => sync(isFullscreen()));
  return () => {
    unsubFs();
    unsubLang();
  };
}
