import type { ReplayFile } from '../tournament';
import type { ReplayListItem } from './replayLibrary';

const DEFAULT_MAIN_SITE_URL = 'https://kittybrawl.com/#tournament';

function trimmedEnv(value: string | undefined): string {
  return (value ?? '').trim();
}

const REPLAY_BASE_URL = trimmedEnv(import.meta.env.VITE_REPLAY_BASE_URL).replace(/\/+$/, '');
const REPLAY_SEASON = trimmedEnv(import.meta.env.VITE_REPLAY_SEASON).replace(/^\/+|\/+$/g, '');
const REPLAY_ARCHIVE =
  trimmedEnv(import.meta.env.VITE_REPLAY_ARCHIVE) === '1' ||
  trimmedEnv(import.meta.env.VITE_REPLAY_ARCHIVE).toLowerCase() === 'true';
const MAIN_SITE_URL = trimmedEnv(import.meta.env.VITE_MAIN_SITE_URL) || DEFAULT_MAIN_SITE_URL;

export function isReplayModeUrl(url: URL): boolean {
  const shortcut = /^replay(?:%20|[ +_-])?(?:mode)?$/i;
  const path = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  return (
    shortcut.test(path) ||
    shortcut.test(url.hash.slice(1)) ||
    url.searchParams.has('replay')
  );
}

/** True when replays are fetched from static/R2 storage rather than the Vite dev middleware. */
export function isRemoteReplaySource(): boolean {
  return REPLAY_BASE_URL.length > 0;
}

/** True on frozen per-season Cloudflare Pages snapshot deployments (`VITE_REPLAY_ARCHIVE=1`). */
export function isArchiveBuild(): boolean {
  return REPLAY_ARCHIVE;
}

export function getMainSiteUrl(): string {
  return MAIN_SITE_URL;
}

function encodePathSegments(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function replayIndexUrl(): string {
  if (!REPLAY_BASE_URL) return '/__api/replays';
  return REPLAY_SEASON
    ? `${REPLAY_BASE_URL}/${encodePathSegments(REPLAY_SEASON)}/index.json`
    : `${REPLAY_BASE_URL}/index.json`;
}

export function replayFileUrl(filename: string): string {
  const cleaned = filename.replace(/^\/+/, '');
  if (!REPLAY_BASE_URL) return `/__api/replays/${encodeURIComponent(cleaned)}`;
  return `${REPLAY_BASE_URL}/${encodePathSegments(cleaned)}`;
}

let cachedRemoteList: ReplayListItem[] | null = null;
let inflightRemoteList: Promise<ReplayListItem[]> | null = null;

/**
 * Fetches the replay list. In remote/R2 mode the manifest is immutable for a
 * frozen season, so we cache it in memory instead of re-downloading ~600 KB on
 * every return to the library. Local dev re-fetches so new runs show up live.
 */
export async function fetchReplayIndex(): Promise<ReplayListItem[]> {
  if (REPLAY_BASE_URL) {
    if (cachedRemoteList) return cachedRemoteList;
    if (inflightRemoteList) return inflightRemoteList;
    inflightRemoteList = (async () => {
      try {
        const res = await fetch(replayIndexUrl());
        if (!res.ok) return [];
        const items = (await res.json()) as ReplayListItem[];
        cachedRemoteList = Array.isArray(items) ? items : [];
        return cachedRemoteList;
      } catch {
        return [];
      } finally {
        inflightRemoteList = null;
      }
    })();
    return inflightRemoteList;
  }

  try {
    const res = await fetch('/__api/replays');
    if (!res.ok) return [];
    const items = (await res.json()) as ReplayListItem[];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

async function fetchJsonReplay(url: string): Promise<ReplayFile | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as ReplayFile;
  } catch {
    return null;
  }
}

/**
 * Fetches a single `.replay.json` file. In remote/R2 mode, if a caller passes a
 * bare basename (no `/`), falls back to resolving its full key via `index.json`.
 */
export async function fetchReplayData(filename: string): Promise<ReplayFile | null> {
  const cleaned = filename.replace(/^\/+/, '');
  if (!cleaned.endsWith('.replay.json') || cleaned.includes('..') || cleaned.includes('\\')) {
    return null;
  }

  const direct = await fetchJsonReplay(replayFileUrl(cleaned));
  if (direct) return direct;

  if (REPLAY_BASE_URL && !cleaned.includes('/')) {
    const list = await fetchReplayIndex();
    const match = list.find(
      (it) => it.filename === cleaned || it.filename.endsWith(`/${cleaned}`)
    );
    if (match) return fetchJsonReplay(replayFileUrl(match.filename));
  }

  return null;
}
