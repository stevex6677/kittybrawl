import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPLAYS_DIR = fileURLToPath(new URL('../tournament/replays', import.meta.url));
export const RESULTS_DIR = fileURLToPath(new URL('../tournament/results', import.meta.url));

/**
 * Discovers replay JSON files under `tournament/replays` and `tournament/results`.
 * Skips per-pairing hardlink slices under `matchups/` so replays are never listed twice.
 *
 * @param {{ replaysDir?: string; resultsDir?: string; season?: string | null }} [opts]
 * @returns {Array<{ key: string; fullPath: string; leagueFile?: string }>}
 */
export function discoverReplayEntries(opts = {}) {
  const replaysDir = opts.replaysDir ?? REPLAYS_DIR;
  const resultsDir = opts.resultsDir ?? RESULTS_DIR;
  const seasonFilter = opts.season ? opts.season.replace(/^\/+|\/+$/g, '') : null;

  /** @type {Array<{ key: string; fullPath: string; leagueFile?: string }>} */
  const found = [];

  if (!seasonFilter && fs.existsSync(replaysDir)) {
    for (const f of fs.readdirSync(replaysDir)) {
      if (f.endsWith('.replay.json')) {
        found.push({ key: f, fullPath: path.join(replaysDir, f) });
      }
    }
  }

  const walkRoot = seasonFilter ? path.join(resultsDir, seasonFilter) : resultsDir;
  if (fs.existsSync(walkRoot)) {
    const walkResults = (dir, relParts) => {
      for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!dirent.isDirectory()) continue;
        // Skip per-pairing hardlink slices under `matchups/` so replays aren't listed twice
        if (dirent.name === 'matchups') continue;
        const nextDir = path.join(dir, dirent.name);
        if (dirent.name === 'replays') {
          const bundleKey = relParts.join('/');
          for (const f of fs.readdirSync(nextDir)) {
            if (f.endsWith('.replay.json')) {
              found.push({
                key: bundleKey ? `${bundleKey}/${f}` : f,
                fullPath: path.join(nextDir, f),
                leagueFile: path.join(dir, 'league.json'),
              });
            }
          }
          continue;
        }
        walkResults(nextDir, [...relParts, dirent.name]);
      }
    };
    walkResults(walkRoot, seasonFilter ? [seasonFilter] : []);
  }

  found.sort((a, b) => b.key.localeCompare(a.key));
  return found;
}

/**
 * Resolves a replay key (e.g. `s1/01-qualifiers/foo.replay.json` or bare basename)
 * back to its absolute path on disk.
 *
 * @param {string} rawKey
 * @param {{ replaysDir?: string; resultsDir?: string }} [opts]
 * @returns {string | null}
 */
export function resolveReplayFilePath(rawKey, opts = {}) {
  const replaysDir = opts.replaysDir ?? REPLAYS_DIR;
  const resultsDir = opts.resultsDir ?? RESULTS_DIR;

  const cleaned = rawKey.replace(/^\/+/, '');
  if (!cleaned.endsWith('.replay.json') || cleaned.includes('..') || cleaned.includes('\\')) {
    return null;
  }
  const resultsRoot = path.resolve(resultsDir);
  const isInsideResults = (p) => path.resolve(p).startsWith(resultsRoot + path.sep);

  if (!cleaned.includes('/')) {
    const flat = path.join(replaysDir, path.basename(cleaned));
    if (fs.existsSync(flat)) return flat;
    if (fs.existsSync(resultsDir)) {
      const base = path.basename(cleaned);
      const findByBase = (dir) => {
        for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!dirent.isDirectory() || dirent.name === 'matchups') continue;
          const next = path.join(dir, dirent.name);
          if (dirent.name === 'replays') {
            const candidate = path.join(next, base);
            if (fs.existsSync(candidate)) return candidate;
            continue;
          }
          const hit = findByBase(next);
          if (hit) return hit;
        }
        return null;
      };
      const hit = findByBase(resultsDir);
      if (hit) return hit;
    }
    return null;
  }

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const filename = parts[parts.length - 1];
  const bundleParts = parts.slice(0, -1);

  const directCandidate = path.join(resultsDir, ...bundleParts, filename);
  if (isInsideResults(directCandidate) && fs.existsSync(directCandidate)) {
    return path.resolve(directCandidate);
  }
  const nestedReplaysCandidate = path.join(resultsDir, ...bundleParts, 'replays', filename);
  if (isInsideResults(nestedReplaysCandidate) && fs.existsSync(nestedReplaysCandidate)) {
    return path.resolve(nestedReplaysCandidate);
  }
  return null;
}

export function replayKeyParts(filename) {
  const keyParts = filename.split('/');
  return {
    filename,
    season: keyParts.length >= 2 ? keyParts[0] : null,
    stage: keyParts.length >= 3 ? keyParts[1] : null,
    matchLabel: keyParts.length >= 4 ? keyParts.slice(2, -1).join('/') : null,
  };
}

/** Fields the replay library needs, from a match summary plus the replay (or league match) around it. */
export function replayListFields(summary, teams, source) {
  return {
    matchId: source.matchId ?? summary.matchId ?? '',
    seed: source.seed ?? null,
    draftId: source.draftId ?? null,
    mapId: source.mapId ?? '',
    mapName: source.mapName ?? summary.mapName ?? source.mapId ?? '',
    durationSec: summary.durationSec ?? 0,
    winnerTeam: summary.winnerTeam ?? null,
    reason: summary.reason ?? '',
    bannedBreeds: source.draft?.bannedBreeds ?? source.bannedBreeds ?? [],
    teams: teams.map((t) => ({ id: t.id, name: t.name, breeds: t.breeds })),
    teamStats: (summary.teams ?? []).map((t) => ({
      aliveCount: t.aliveCount ?? 0,
      remainingHpFraction: t.remainingHpFraction ?? 0,
      totalRevivesCompleted: t.totalRevivesCompleted ?? 0,
      totalSkillsCast: t.totalSkillsCast ?? 0,
    })),
  };
}

/**
 * Reads `league.json` next to a `replays/` directory into a map of basename -> list item fields,
 * avoiding opening thousands of replay files when building the index.
 *
 * @param {string} leagueFile
 * @param {Map<string, { mtimeMs: number; size: number; matches: Map<string, any> }>} [leagueCache]
 */
export function readLeagueMatches(leagueFile, leagueCache) {
  const matches = new Map();
  try {
    const st = fs.statSync(leagueFile);
    const cached = leagueCache?.get(leagueFile);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.matches;
    for (const m of JSON.parse(fs.readFileSync(leagueFile, 'utf8')).matches ?? []) {
      if (!m.replayFile || m.summary?.teams?.length !== 2 || m.teamBreeds?.length !== 2) continue;
      const teams = m.summary.teams.map((t, i) => ({
        id: t.agentId,
        name: t.agentName,
        breeds: m.teamBreeds[i],
      }));
      matches.set(m.replayFile, replayListFields(m.summary, teams, m));
    }
    leagueCache?.set(leagueFile, { mtimeMs: st.mtimeMs, size: st.size, matches });
  } catch {
    // No readable league.json: the caller opens the replays themselves
  }
  return matches;
}

/**
 * Builds the `ReplayListItem[]` manifest for the given discovered entries.
 *
 * @param {Array<{ key: string; fullPath: string; leagueFile?: string }>} entries
 * @param {{ metaCache?: Map<string, { mtimeMs: number; size: number; item: any }>; leagueCache?: Map<string, { mtimeMs: number; size: number; matches: Map<string, any> }> }} [caches]
 */
export function buildReplayIndex(entries, caches = {}) {
  const { metaCache, leagueCache } = caches;
  if (metaCache) {
    if (entries.length === 0) {
      metaCache.clear();
    } else {
      const liveSet = new Set(entries.map((e) => e.key));
      for (const key of metaCache.keys()) {
        if (!liveSet.has(key)) metaCache.delete(key);
      }
    }
  }

  const leagues = new Map();
  const items = [];
  for (const { key: filename, fullPath, leagueFile } of entries) {
    try {
      if (leagueFile) {
        if (!leagues.has(leagueFile)) leagues.set(leagueFile, readLeagueMatches(leagueFile, leagueCache));
        const match = leagues.get(leagueFile).get(path.basename(filename));
        if (match) {
          items.push({ ...replayKeyParts(filename), ...match });
          continue;
        }
      }
      // Loose replays, and runs that have not written their league.json yet
      const st = metaCache ? fs.statSync(fullPath) : null;
      const cached = metaCache?.get(filename);
      if (cached && st && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
        items.push(cached.item);
        continue;
      }
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const item = {
        ...replayKeyParts(filename),
        ...replayListFields(parsed.summary ?? {}, parsed.teams ?? [], parsed),
      };
      if (metaCache && st) metaCache.set(filename, { mtimeMs: st.mtimeMs, size: st.size, item });
      items.push(item);
    } catch {
      // Skip unreadable replay files
    }
  }
  return items;
}
