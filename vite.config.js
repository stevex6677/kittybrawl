import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { getLanAddresses } from './scripts/lanAddresses.mjs';

const SETTINGS_FILE = fileURLToPath(
  new URL('./config/settings.json', import.meta.url)
);
const REPLAYS_DIR = fileURLToPath(
  new URL('./tournament/replays', import.meta.url)
);
const RESULTS_DIR = fileURLToPath(
  new URL('./tournament/results', import.meta.url)
);

function discoverReplayEntries() {
  /** @type {Array<{ key: string; fullPath: string; leagueFile?: string }>} */
  const found = [];
  if (fs.existsSync(REPLAYS_DIR)) {
    for (const f of fs.readdirSync(REPLAYS_DIR)) {
      if (f.endsWith('.replay.json')) {
        found.push({ key: f, fullPath: path.join(REPLAYS_DIR, f) });
      }
    }
  }
  if (fs.existsSync(RESULTS_DIR)) {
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
    walkResults(RESULTS_DIR, []);
  }
  found.sort((a, b) => b.key.localeCompare(a.key));
  return found;
}

function resolveReplayFilePath(rawKey) {
  const cleaned = rawKey.replace(/^\/+/, '');
  if (!cleaned.endsWith('.replay.json') || cleaned.includes('..') || cleaned.includes('\\')) {
    return null;
  }
  const resultsRoot = path.resolve(RESULTS_DIR);
  const isInsideResults = (p) => path.resolve(p).startsWith(resultsRoot + path.sep);

  if (!cleaned.includes('/')) {
    const flat = path.join(REPLAYS_DIR, path.basename(cleaned));
    if (fs.existsSync(flat)) return flat;
    // Also search nested stage/league bundles by basename for convenience
    if (fs.existsSync(RESULTS_DIR)) {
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
      const hit = findByBase(RESULTS_DIR);
      if (hit) return hit;
    }
    return null;
  }

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const filename = parts[parts.length - 1];
  const bundleParts = parts.slice(0, -1);

  // Supports both `<bundle-path>/<file>.replay.json` and `<bundle-path>/replays/<file>.replay.json`
  const directCandidate = path.join(RESULTS_DIR, ...bundleParts, filename);
  if (isInsideResults(directCandidate) && fs.existsSync(directCandidate)) {
    return path.resolve(directCandidate);
  }
  const nestedReplaysCandidate = path.join(RESULTS_DIR, ...bundleParts, 'replays', filename);
  if (isInsideResults(nestedReplaysCandidate) && fs.existsSync(nestedReplaysCandidate)) {
    return path.resolve(nestedReplaysCandidate);
  }
  return null;
}

function replayKeyParts(filename) {
  const keyParts = filename.split('/');
  return {
    filename,
    season: keyParts.length >= 2 ? keyParts[0] : null,
    stage: keyParts.length >= 3 ? keyParts[1] : null,
    matchLabel: keyParts.length >= 4 ? keyParts.slice(2, -1).join('/') : null,
  };
}

/** Fields the replay library needs, from a match summary plus the replay (or league match) around it. */
function replayListFields(summary, teams, source) {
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

function replayApiPlugin() {
  /** @type {Map<string, { mtimeMs: number; size: number; item: any }>} */
  const metaCache = new Map();
  /** @type {Map<string, { mtimeMs: number; size: number; matches: Map<string, any> }>} */
  const leagueCache = new Map();

  /** One league.json describes every replay beside it, so the list need not open thousands of replays. */
  function readLeagueMatches(leagueFile) {
    const matches = new Map();
    try {
      const st = fs.statSync(leagueFile);
      const cached = leagueCache.get(leagueFile);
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
      leagueCache.set(leagueFile, { mtimeMs: st.mtimeMs, size: st.size, matches });
    } catch {
      // No readable league.json: the caller opens the replays themselves
    }
    return matches;
  }

  return {
    name: 'kitty-brawl-replay-api',
    configureServer(server) {
      server.middlewares.use('/__api/replays', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        const urlPath = (req.url || '/').split('?')[0];
        if (urlPath === '/' || urlPath === '') {
          try {
            const entries = discoverReplayEntries();
            if (entries.length === 0) {
              metaCache.clear();
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end('[]');
              return;
            }

            const liveSet = new Set(entries.map((e) => e.key));
            for (const key of metaCache.keys()) {
              if (!liveSet.has(key)) metaCache.delete(key);
            }

            const leagues = new Map();
            const items = [];
            for (const { key: filename, fullPath, leagueFile } of entries) {
              try {
                if (leagueFile) {
                  if (!leagues.has(leagueFile)) leagues.set(leagueFile, readLeagueMatches(leagueFile));
                  const match = leagues.get(leagueFile).get(path.basename(filename));
                  if (match) {
                    items.push({ ...replayKeyParts(filename), ...match });
                    continue;
                  }
                }
                // Loose replays, and runs that have not written their league.json yet
                const st = fs.statSync(fullPath);
                const cached = metaCache.get(filename);
                if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
                  items.push(cached.item);
                  continue;
                }
                const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                const item = {
                  ...replayKeyParts(filename),
                  ...replayListFields(parsed.summary ?? {}, parsed.teams ?? [], parsed),
                };
                metaCache.set(filename, { mtimeMs: st.mtimeMs, size: st.size, item });
                items.push(item);
              } catch {
                // Skip unreadable replay files
              }
            }
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(items));
          } catch (err) {
            res.statusCode = 500;
            res.end(err instanceof Error ? err.message : 'Failed to list replays');
          }
          return;
        }

        const requestedKey = decodeURIComponent(urlPath.slice(1));
        if (!requestedKey.endsWith('.replay.json')) {
          res.statusCode = 400;
          res.end('Invalid replay filename');
          return;
        }
        const fullPath = resolveReplayFilePath(requestedKey);
        if (!fullPath) {
          res.statusCode = 404;
          res.end('Replay not found');
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(fs.readFileSync(fullPath, 'utf8'));
      });
    },
  };
}

function readSettingsFromDisk() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      game: parsed && typeof parsed.game === 'object' ? parsed.game : {},
      gesture:
        parsed && typeof parsed.gesture === 'object' ? parsed.gesture : {},
    };
  } catch {
    return { game: {}, gesture: {} };
  }
}

function settingsFileSyncPlugin() {
  let lastApiWrite = { content: '', clientId: '' };

  return {
    name: 'kitty-brawl-settings-sync',
    configureServer(server) {
      server.middlewares.use('/__api/settings', (req, res) => {
        if (req.method === 'GET') {
          const current = readSettingsFromDisk();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(current));
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        let body = '';
        let aborted = false;
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 65536) {
            aborted = true;
            res.statusCode = 413;
            res.end('Payload Too Large');
            req.destroy();
          }
        });

        req.on('end', () => {
          if (aborted) return;
          try {
            const payload = JSON.parse(body || '{}');
            const current = readSettingsFromDisk();

            const nextGame =
              payload.game && typeof payload.game === 'object'
                ? { ...current.game, ...payload.game }
                : current.game;
            const nextGesture =
              payload.gesture && typeof payload.gesture === 'object'
                ? { ...current.gesture, ...payload.gesture }
                : current.gesture;

            if (
              typeof nextGame.maxSpeed === 'number' &&
              !(payload.gesture && 'moveSpeedMax' in payload.gesture)
            ) {
              nextGesture.moveSpeedMax = nextGame.maxSpeed;
            }

            const next = {
              game: nextGame,
              gesture: nextGesture,
            };
            const serialized = JSON.stringify(next, null, 2) + '\n';
            const existingRaw = fs.existsSync(SETTINGS_FILE)
              ? fs.readFileSync(SETTINGS_FILE, 'utf8')
              : '';

            if (serialized !== existingRaw) {
              fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
              lastApiWrite = {
                content: serialized,
                clientId:
                  typeof payload.clientId === 'string' ? payload.clientId : '',
              };
              fs.writeFileSync(SETTINGS_FILE, serialized, 'utf8');
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Invalid JSON',
              })
            );
          }
        });
      });
    },
    async handleHotUpdate(ctx) {
      if (path.resolve(ctx.file) !== path.resolve(SETTINGS_FILE)) {
        return undefined;
      }

      // Invalidate cached JSON module so subsequent page loads serve the updated file
      for (const mod of ctx.modules) {
        ctx.server.moduleGraph.invalidateModule(mod);
      }

      try {
        const raw = await ctx.read();
        if (!raw.trim()) return [];
        const parsed = JSON.parse(raw);
        const sourceClientId =
          raw === lastApiWrite.content ? lastApiWrite.clientId : null;

        ctx.server.ws.send({
          type: 'custom',
          event: 'kitty-brawl:settings-updated',
          data: {
            settings: parsed,
            sourceClientId,
          },
        });
      } catch {
        // Ignore transient or mid-save JSON syntax errors while editing
      }

      // Suppress full-page reload so active webcam / MediaPipe session stays alive
      return [];
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [settingsFileSyncPlugin(), replayApiPlugin()],
  define: {
    // Lets the phone QR code use a LAN IP when the dev page is opened via localhost.
    // Always empty in builds so the static output contains no machine-specific data.
    __DEV_LAN_HOSTS__: JSON.stringify(command === 'serve' ? getLanAddresses() : []),
  },
  server: {
    host: true,
  },
  preview: {
    host: true,
  },
  build: {
    rollupOptions: {
      input: {
        landing: fileURLToPath(new URL('./index.html', import.meta.url)),
        main: fileURLToPath(new URL('./play.html', import.meta.url)),
        controller: fileURLToPath(new URL('./controller.html', import.meta.url)),
        gamepadTest: fileURLToPath(new URL('./gamepad-test.html', import.meta.url)),
      },
    },
  },
}));
