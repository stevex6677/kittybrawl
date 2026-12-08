/**
 * One-time localStorage migration from earlier game names to Kitty Brawl.
 *
 * Imported for its side effect as the first module in main.ts, so it runs before
 * any other module reads saved settings.
 * For each key: if the new key is empty, copy the newest legacy value into it.
 * Then delete the legacy keys so they don't linger.
 */

/** New key → legacy keys, newest name first (Body Brawl, then Dart Fu). */
const KEY_MIGRATIONS: Record<string, string[]> = {
  kitty_brawl_bindings_v1: ['body_brawl_bindings_v1', 'dart_fu_bindings_v1'],
  kitty_brawl_breeds_v1: ['body_brawl_breeds_v1'],
  kitty_brawl_show_telemetry: [
    'body_brawl_show_telemetry',
    'dart_fu_show_telemetry',
  ],
  kitty_brawl_debug_lab_state_v1: [
    'body_brawl_debug_lab_state_v1',
    'dart_fu_debug_lab_state_v1',
  ],
  kitty_brawl_r3d_quality_v1: ['body_brawl_r3d_quality_v1'],
};

function migrateLegacyStorageKeys(): void {
  try {
    for (const [newKey, legacyKeys] of Object.entries(KEY_MIGRATIONS)) {
      if (localStorage.getItem(newKey) === null) {
        for (const legacyKey of legacyKeys) {
          const value = localStorage.getItem(legacyKey);
          if (value !== null) {
            localStorage.setItem(newKey, value);
            break;
          }
        }
      }
      for (const legacyKey of legacyKeys) localStorage.removeItem(legacyKey);
    }
  } catch {
    // Storage unavailable (private mode, blocked cookies): nothing to migrate.
  }
}

migrateLegacyStorageKeys();
