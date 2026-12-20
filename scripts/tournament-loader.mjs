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

export function saveReplayFile(replay, customFilename) {
  fs.mkdirSync(REPLAYS_DIR, { recursive: true });
  const stamp = replay.createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const safeA = replay.teams[0].id.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeB = replay.teams[1].id.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename =
    customFilename ?? `${stamp}_${replay.mapId}_${safeA}_vs_${safeB}_${replay.matchId.slice(-8)}.replay.json`;
  const fullPath = path.join(REPLAYS_DIR, filename);
  fs.writeFileSync(fullPath, JSON.stringify(replay), 'utf8');
  return { filename, fullPath };
}
