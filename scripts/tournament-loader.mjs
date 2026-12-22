import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createServer } from 'vite';

export const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
export const ENTRIES_DIR = path.join(ROOT_DIR, 'tournament', 'entries');
export const REPLAYS_DIR = path.join(ROOT_DIR, 'tournament', 'replays');
export const RESULTS_DIR = path.join(ROOT_DIR, 'tournament', 'results');
export const WORKER_SCRIPT_PATH = fileURLToPath(new URL('./tournament-worker.mjs', import.meta.url));
export const PROFILE_CACHE_VERSION = 3;

const VALID_BOT_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;

/** Validates a filesystem- & CLI-safe `<bot-id>` (never starts with `_`, no spaces/symbols). */
export function isValidBotId(id) {
  return typeof id === 'string' && VALID_BOT_ID_RE.test(id);
}

/**
 * Deterministically maps a human-readable competitor display name (which may contain spaces,
 * mixed case, punctuation, or symbols) to a clean `<bot-id>` slug (mirrors `botNameToId` in SDK).
 */
export function botNameToId(name) {
  const trimmed = String(name ?? '').trim();
  const slug = trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  if (slug.length > 0) return slug;
  let h = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `bot-${h.toString(16).padStart(8, '0').slice(0, 6)}`;
}

/**
 * Resolves a CLI entry reference (either an exact `<bot-id>`, a nested sparring subpath like
 * `<bot-id>/sparring/rush`, a case-insensitive ID, or a raw competitor display name with spaces
 * and special characters like `"Gemini 3.1 Pro (High)"`) to its canonical directory/entry ID.
 */
export function resolveEntryId(rawRef) {
  const ref = String(rawRef ?? '').trim();
  if (!ref || ref === 'builtin-difficult' || ref === '_template') return ref;

  // Nested subpath (e.g. `Neon/sparring/frost` or `"Neon Apex"/sparring/frost`): resolve top segment
  if (ref.includes('/') || ref.includes('\\')) {
    const parts = ref.split(/[/\\]+/).filter(Boolean);
    if (parts.length >= 2) {
      const top = resolveEntryId(parts[0]);
      return [top, ...parts.slice(1)].join('/');
    }
  }

  const discovered = discoverEntryIds({ includeTemplate: true });
  if (discovered.includes(ref)) return ref;

  const lower = ref.toLowerCase();
  const ciHit = discovered.find((id) => id.toLowerCase() === lower);
  if (ciHit) return ciHit;

  const slug = botNameToId(ref);
  const slugHit = discovered.find((id) => id.toLowerCase() === slug || botNameToId(id) === slug);
  if (slugHit) return slugHit;

  return ref;
}

export function parseCliArgs(argv, booleanFlags = null) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (cur === '-h') {
      out.help = true;
      continue;
    }
    if (!cur.startsWith('--')) continue;
    const eqIdx = cur.indexOf('=');
    if (eqIdx > 2) {
      out[cur.slice(2, eqIdx)] = cur.slice(eqIdx + 1);
      continue;
    }
    const key = cur.slice(2);
    const next = argv[i + 1];
    if ((booleanFlags && booleanFlags.has(key)) || next === undefined || next.startsWith('--') || next === '-h') {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

/** Throws a descriptive CLI error if any unrecognized `--flag` was supplied. */
export function validateCliFlags(args, allowedFlags, usageHint = 'Run with --help to see valid options.') {
  const unknown = Object.keys(args).filter((k) => !allowedFlags.has(k));
  if (unknown.length > 0) {
    const formatted = unknown.map((k) => `--${k}`).join(', ');
    throw new Error(`Unknown option(s): ${formatted}. ${usageHint}`);
  }
}

/** Resolves `--workers <n|auto>` to a bounded worker count (defaults to 1 when omitted). */
export function resolveWorkerCount(rawArg, jobCount = 1, defaultAuto = false) {
  if (jobCount <= 1) return 1;
  const maxHardware = Math.max(1, Math.min(8, os.cpus().length - 1 || 1));
  if (rawArg === undefined || rawArg === false) {
    return defaultAuto ? Math.min(jobCount, maxHardware) : 1;
  }
  if (rawArg === true || String(rawArg).toLowerCase() === 'auto') {
    return Math.min(jobCount, maxHardware);
  }
  const n = Number(rawArg);
  if (!Number.isFinite(n) || n < 1) {
    throw new Error(`Invalid --workers value "${rawArg}". Use a positive integer or "auto".`);
  }
  return Math.max(1, Math.min(jobCount, Math.min(16, Math.floor(n))));
}

/**
 * Runs an array of independent worker jobs across up to `workerCount` persistent Node worker threads,
 * returning results in the exact original `jobs` index order.
 */
export async function runWorkerPool(workerCount, jobs, onJobDone = null) {
  if (jobs.length === 0) return [];
  const count = Math.max(1, Math.min(workerCount, jobs.length));
  const results = new Array(jobs.length);
  let nextIdx = 0;

  return new Promise((resolve, reject) => {
    let settled = false;
    let completed = 0;
    const workers = [];

    const cleanup = () => {
      for (const w of workers) {
        w.postMessage({ type: 'shutdown' });
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      for (const w of workers) {
        w.terminate().catch(() => {});
      }
      reject(err);
    };

    const dispatch = (worker) => {
      if (settled || nextIdx >= jobs.length) return;
      const idx = nextIdx++;
      worker.postMessage({ ...jobs[idx], jobId: idx });
    };

    for (let i = 0; i < count; i++) {
      const worker = new Worker(WORKER_SCRIPT_PATH);
      workers.push(worker);
      worker.on('message', (msg) => {
        if (settled) return;
        if (!msg || !msg.ok) {
          fail(new Error(msg?.error || 'Tournament worker failed'));
          return;
        }
        results[msg.jobId] = msg;
        completed++;
        if (onJobDone) onJobDone(msg, completed, jobs.length);
        if (completed === jobs.length) {
          settled = true;
          cleanup();
          resolve(results);
        } else {
          dispatch(worker);
        }
      });
      worker.on('error', fail);
      worker.on('exit', (code) => {
        if (!settled && code !== 0) {
          fail(new Error(`Tournament worker exited unexpectedly with code ${code}`));
        }
      });
      dispatch(worker);
    }
  });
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

export async function loadTeamAgentFactory(server, rawEntryId, { warnMismatch = true } = {}) {
  const entryId = resolveEntryId(rawEntryId);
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

  if (warnMismatch && entryId !== '_template') {
    try {
      const probe = factory();
      if (probe && probe.id !== entryId) {
        console.warn(
          `WARNING: Entry "${entryId}" returned agent.id="${probe.id}". Normalizing scoreboard & replay agentId to "${entryId}" (update createAgent().id to match).`
        );
      }
    } catch {
      // Let match runner surface any runtime factory error
    }
  }

  // Ensure canonical slot/entry identity across summaries, replays, and analyzer queries.
  return () => {
    const agent = factory();
    if (agent && entryId !== '_template' && agent.id !== entryId) {
      return { ...agent, id: entryId };
    }
    return agent;
  };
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
 * Writes a standard self-contained tournament bundle (`league.json` + `league.md`, alongside
 * optional `replays/`) consumable by `npm run tournament:analyze -- <cmd> --source <runDir>`.
 */
export function writeLeagueBundle({
  runDir,
  rulesVersion,
  seed,
  format,
  seriesPerPair,
  saveReplays,
  maps,
  entries,
  ranked,
  breedStats,
  matches,
  title = 'Kitty Brawl 3v3 AI League Results',
}) {
  fs.mkdirSync(runDir, { recursive: true });
  const gamesPerSeries = (format === 'single-draft-series' ? 1 : 2) * maps.length * 2;
  const draftCount = new Set(matches.map((m) => m.draftId ?? m.game)).size;

  const mdLines = [
    `# ${title}`,
    ``,
    `- Format: ${format} (${seriesPerPair} series/pair, ${seriesPerPair * gamesPerSeries} games/pair)`,
    `- Maps (${maps.length}): ${maps.join(', ')}`,
    `- Games Played: ${matches.length} (${draftCount} drafts)`,
    `- Draft: 3 Random Bans + Snake Draft (A-B-B-A-A-B), then fixed 3v3 lineups play all ${maps.length} maps x Red/Blue swapped`,
    ``,
    `| Rank | Entry | Pts | W-L-D | Win% | Avg HP | ${maps.join(' | ')} |`,
    `|---:|---|---:|---:|---:|---:|${maps.map(() => '---:').join('|')}|`,
  ];

  ranked.forEach((s, idx) => {
    const winPct = s.played > 0 ? ((100 * s.wins) / s.played).toFixed(1) + '%' : '0.0%';
    const avgHp = s.played > 0 ? ((100 * s.hpLeftSum) / s.played).toFixed(0) + '%' : '0%';
    const wld = `${s.wins}-${s.losses}-${s.draws}`;
    const mapCells = maps.map((m) => {
      const bm = s.byMap[m];
      return bm && bm.played > 0 ? `${bm.wins}/${bm.played}` : '-';
    });
    const entryLabel = s.name && s.name !== s.id ? `${s.name} (\`${s.id}\`)` : `\`${s.id}\``;
    mdLines.push(
      `| ${idx + 1} | ${entryLabel} | ${s.points} | ${wld} | ${winPct} | ${avgHp} | ${mapCells.join(' | ')} |`
    );
  });

  if (breedStats && breedStats.size > 0) {
    const breedsRanked = [...breedStats.entries()].sort((a, b) => b[1].picks - a[1].picks);
    mdLines.push('', '## Breed Pick & Win Rates', '', '| Breed | Games | Wins | Win% |', '|---|---:|---:|---:|');
    for (const [breed, st] of breedsRanked) {
      const wp = st.picks > 0 ? ((100 * st.wins) / st.picks).toFixed(0) + '%' : '0%';
      mdLines.push(`| ${breed} | ${st.picks} | ${st.wins} | ${wp} |`);
    }
  }

  const jsonPath = path.join(runDir, 'league.json');
  const mdPath = path.join(runDir, 'league.md');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        rulesVersion,
        seed,
        format,
        seriesPerPair,
        replaysDir: saveReplays ? 'replays' : null,
        maps,
        entries,
        ranked,
        matches,
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(mdPath, mdLines.join('\n') + '\n', 'utf8');
  return { jsonPath, mdPath };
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

// ============================================================================
// Read-Only-Safe On-Disk Profile Telemetry Cache (stored in os.tmpdir())
// ============================================================================

function profileCacheFilePath(sourcePath, rulesVersion) {
  const resolved = path.resolve(sourcePath || REPLAYS_DIR);
  const hash = crypto.createHash('sha1').update(`${resolved}|v${rulesVersion}`).digest('hex').slice(0, 16);
  return path.join(os.tmpdir(), 'kitty-brawl-analyze-cache', `profile_v${PROFILE_CACHE_VERSION}_${hash}.json`);
}

export function replayFileCacheKey(replayPath) {
  const stat = fs.statSync(replayPath);
  return `${path.basename(replayPath)}:${stat.size}:${Math.floor(stat.mtimeMs)}`;
}

export function loadProfileCache(sourcePath, rulesVersion) {
  const cachePath = profileCacheFilePath(sourcePath, rulesVersion);
  try {
    if (!fs.existsSync(cachePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (
      parsed &&
      parsed.cacheVersion === PROFILE_CACHE_VERSION &&
      parsed.rulesVersion === rulesVersion &&
      parsed.entries &&
      typeof parsed.entries === 'object'
    ) {
      return parsed.entries;
    }
  } catch {
    // Ignore corrupted cache
  }
  return {};
}

export function saveProfileCache(sourcePath, rulesVersion, entries) {
  const cachePath = profileCacheFilePath(sourcePath, rulesVersion);
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify({
        cacheVersion: PROFILE_CACHE_VERSION,
        rulesVersion,
        updatedAt: new Date().toISOString(),
        entries,
      }),
      'utf8'
    );
    fs.renameSync(tmpPath, cachePath);
  } catch {
    // Cache write failures are non-fatal
  }
}
