/// <reference types="vite/client" />

/** Dev-server machine's LAN IPv4 addresses (empty in production builds). See vite.config.js. */
declare const __DEV_LAN_HOSTS__: string[];

interface ImportMetaEnv {
  /** Base URL for static/R2 replay hosting (e.g. `https://replays.kittybrawl.com`). Empty in local dev. */
  readonly VITE_REPLAY_BASE_URL?: string;
  /** Optional season prefix pinned for this build (e.g. `s1`), loading `<base>/<season>/index.json`. */
  readonly VITE_REPLAY_SEASON?: string;
  /** Set to `1` on frozen season snapshot deployments so `/` opens Replays and Exit returns to the main site. */
  readonly VITE_REPLAY_ARCHIVE?: string;
  /** Destination for the Exit button on frozen season snapshot deployments. */
  readonly VITE_MAIN_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
