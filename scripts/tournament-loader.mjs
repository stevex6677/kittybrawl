import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
export const ENTRIES_DIR = path.join(ROOT_DIR, 'tournament', 'entries');
export const REPLAYS_DIR = path.join(ROOT_DIR, 'tournament', 'replays');
export const RESULTS_DIR = path.join(ROOT_DIR, 'tournament', 'results');

export function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (!cur.startsWith('--')) continue;
    const key = cur.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

export function discoverEntryIds({ includeTemplate = false } = {}) {
  if (!fs.existsSync(ENTRIES_DIR)) return [];
  const entries = [];
  for (const dirent of fs.readdirSync(ENTRIES_DIR, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    if (!includeTemplate && dirent.name.startsWith('_')) continue;
    const idxTs = path.join(ENTRIES_DIR, dirent.name, 'index.ts');
    const idxJs = path.join(ENTRIES_DIR, dirent.name, 'index.js');
    if (fs.existsSync(idxTs) || fs.existsSync(idxJs)) {
      entries.push(dirent.name);
    }
  }
  return entries.sort();
}

export async function createTournamentViteServer() {
  return createServer({
    root: ROOT_DIR,
    configFile: false,
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, hmr: false },
    appType: 'custom',
  });
}

/**
 * Tournament matches use DEFAULT_CONFIG (src/core/config.ts); normal play uses config/settings.json, which
 * the in-game settings write to. Both should hold the same rules, so warn when gameplay values drift apart.
 */
export async function warnIfSettingsDiverge(server) {
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/core/config.ts');
  const file = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'settings.json'), 'utf8')).game ?? {};
  const drifted = Object.keys(file).filter(
    (k) => k in DEFAULT_CONFIG && !k.startsWith('camera') && JSON.stringify(file[k]) !== JSON.stringify(DEFAULT_CONFIG[k])
  );
  if (drifted.length === 0) return;
  const list = drifted.map((k) => `${k} ${JSON.stringify(DEFAULT_CONFIG[k])} vs ${JSON.stringify(file[k])}`).join(', ');
  console.warn(
    `WARNING: tournament settings (DEFAULT_CONFIG) differ from normal-play settings (config/settings.json): ${list}\n`
  );
}

export async function loadTeamAgentFactory(server, entryId) {
  const tournamentMod = await server.ssrLoadModule('/src/tournament/index.ts');
  if (entryId === 'builtin-difficult') {
    return () => tournamentMod.createBuiltinDifficultBenchmark();
  }

  // Supports both top-level entries (`<bot-id>` -> `<bot-id>/index.ts`) and nested sparring bots
  // inside a competitor's own directory (`<bot-id>/sparring/rush` -> `<bot-id>/sparring/rush.ts`).
  const resolvedBase = path.resolve(ENTRIES_DIR, entryId);
  const relToEntries = path.relative(ENTRIES_DIR, resolvedBase);
  if (relToEntries.startsWith('..') || path.isAbsolute(relToEntries)) {
    throw new Error(`Invalid tournament entry path "${entryId}" (must stay within tournament/entries/).`);
  }

  const candidates = [
    path.join(resolvedBase, 'index.ts'),
    path.join(resolvedBase, 'index.js'),
    resolvedBase.endsWith('.ts') || resolvedBase.endsWith('.js') ? resolvedBase : null,
    `${resolvedBase}.ts`,
    `${resolvedBase}.js`,
  ].filter(Boolean);

  const filePath = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null;

  if (!filePath) {
    const avail = [...discoverEntryIds(), 'builtin-difficult'].join(', ');
    throw new Error(
      `Unknown tournament entry "${entryId}". Available entries: ${avail} (or subpath under tournament/entries/<bot-id>/...)`
    );
  }

  const rel = '/' + path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
  const mod = await server.ssrLoadModule(rel);
  const factory = mod.default ?? mod.createAgent;
  if (typeof factory !== 'function') {
    throw new Error(
      `Entry "${entryId}" (${rel}) must export a default TeamAgent factory function () => TeamAgent.`
    );
  }
  return factory;
}

export function saveReplayFile(replay, customFilename, targetDir = REPLAYS_DIR) {
  fs.mkdirSync(targetDir, { recursive: true });
  const stamp = replay.createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const safeA = replay.teams[0].id.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeB = replay.teams[1].id.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename =
    customFilename ?? `${stamp}_${replay.mapId}_${safeA}_vs_${safeB}_${replay.matchId.slice(-8)}.replay.json`;
  const fullPath = path.join(targetDir, filename);
  fs.writeFileSync(fullPath, JSON.stringify(replay), 'utf8');
  return { filename, fullPath };
}

/**
 * Finds the newest league JSON across both self-contained run bundles
 * (`tournament/results/<run-id>/league.json`) and legacy flat files (`*_league.json`).
 */
export function findLatestLeagueJson(resultsDir = RESULTS_DIR) {
  if (!fs.existsSync(resultsDir)) return null;
  const candidates = [];
  for (const dirent of fs.readdirSync(resultsDir, { withFileTypes: true })) {
    if (dirent.isDirectory()) {
      const nested = path.join(resultsDir, dirent.name, 'league.json');
      if (fs.existsSync(nested) && fs.statSync(nested).isFile()) {
        candidates.push({ fullPath: nested, sortKey: dirent.name });
      }
    } else if (dirent.isFile() && dirent.name.endsWith('_league.json')) {
      candidates.push({ fullPath: path.join(resultsDir, dirent.name), sortKey: dirent.name });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  return candidates[candidates.length - 1].fullPath;
}

/**
 * Computes ordered candidate directories for resolving replay filenames associated with a
 * `--source` league JSON or bundle directory (supports single-path cross-worktree handoff).
 */
export function resolveReplaySearchDirs(sourcePath, parsedLeague, explicitReplaysDir) {
  const dirs = [];
  const pushUnique = (dir) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    if (!dirs.includes(resolved) && fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      dirs.push(resolved);
    }
  };
  if (explicitReplaysDir) pushUnique(explicitReplaysDir);
  if (sourcePath) {
    const resolvedSource = path.resolve(sourcePath);
    const baseDir =
      fs.existsSync(resolvedSource) && fs.statSync(resolvedSource).isDirectory()
        ? resolvedSource
        : path.dirname(resolvedSource);
    if (typeof parsedLeague?.replaysDir === 'string' && parsedLeague.replaysDir.trim()) {
      pushUnique(path.resolve(baseDir, parsedLeague.replaysDir));
    }
    pushUnique(path.join(baseDir, 'replays'));
    pushUnique(baseDir);
    pushUnique(path.join(baseDir, '..', 'replays'));
  }
  pushUnique(REPLAYS_DIR);
  return dirs;
}
