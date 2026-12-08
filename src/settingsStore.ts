import rawFileSettings from '../config/settings.json';
import type { GestureControlConfig } from './input/gesture/gestureTypes';
import type { GameConfig } from './types';

export interface SettingsFilePayload {
  game?: Record<string, unknown>;
  gesture?: Record<string, unknown>;
}

export interface SettingsPatch {
  game?: Partial<GameConfig>;
  gesture?: Partial<GestureControlConfig>;
}

const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

const SAVE_DEBOUNCE_MS = 90;

let pendingGame: Partial<GameConfig> | null = null;
let pendingGesture: Partial<GestureControlConfig> | null = null;
let flushTimer: number | null = null;
let inFlight = false;

export function getBundledSettings(): SettingsFilePayload {
  return rawFileSettings as SettingsFilePayload;
}

function takePendingPayload(): {
  clientId: string;
  game?: Partial<GameConfig>;
  gesture?: Partial<GestureControlConfig>;
} | null {
  if (!pendingGame && !pendingGesture) return null;
  const payload: {
    clientId: string;
    game?: Partial<GameConfig>;
    gesture?: Partial<GestureControlConfig>;
  } = { clientId: CLIENT_ID };
  if (pendingGame) payload.game = pendingGame;
  if (pendingGesture) payload.gesture = pendingGesture;
  pendingGame = null;
  pendingGesture = null;
  return payload;
}

async function flushPendingSettings(keepalive = false): Promise<void> {
  if (!import.meta.env.DEV) return;
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (inFlight && !keepalive) return;

  const payload = takePendingPayload();
  if (!payload) return;

  inFlight = true;
  try {
    await fetch('/__api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive,
    });
  } catch {
    // Ignore transient network errors when dev server stops
  } finally {
    inFlight = false;
    if (pendingGame || pendingGesture) {
      void flushPendingSettings(false);
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void flushPendingSettings(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingSettings(true);
    }
  });
}

/**
 * Queues a settings update to write directly back to `config/settings.json`
 * via the Vite dev server (`/__api/settings`). No-op in static production builds.
 */
export function persistSettingsToFile(
  patch: SettingsPatch,
  immediate = false
): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;

  if (patch.game) {
    pendingGame = { ...(pendingGame ?? {}), ...patch.game };
  }
  if (patch.gesture) {
    pendingGesture = { ...(pendingGesture ?? {}), ...patch.gesture };
  }

  const delay = immediate ? 0 : SAVE_DEBOUNCE_MS;
  if (flushTimer !== null) {
    if (!immediate) return;
    window.clearTimeout(flushTimer);
  }
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushPendingSettings(false);
  }, delay);
}

/**
 * Subscribes to external edits to `config/settings.json` (e.g. from an editor,
 * git checkout/merge, or another browser tab) over Vite HMR without reloading the page.
 */
export function onExternalSettingsFileChange(
  listener: (settings: SettingsFilePayload) => void
): () => void {
  if (!import.meta.hot) {
    return () => {};
  }

  const handler = (data: {
    settings?: SettingsFilePayload;
    sourceClientId?: string | null;
  }) => {
    if (!data?.settings) return;
    if (data.sourceClientId && data.sourceClientId === CLIENT_ID) return;
    listener(data.settings);
  };

  import.meta.hot.on('kitty-brawl:settings-updated', handler);
  return () => {
    import.meta.hot?.off('kitty-brawl:settings-updated', handler);
  };
}
