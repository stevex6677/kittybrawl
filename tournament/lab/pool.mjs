// Bundles the lab simulation with esbuild (for the working tree or any git commit) and fans matches
// out over worker threads.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const LAB = fileURLToPath(new URL('.', import.meta.url));
export const ROOT = path.resolve(LAB, '../..');
const ENTRIES = path.join(ROOT, 'tournament/entries');
const SELF = fileURLToPath(import.meta.url);

if (!isMainThread && workerData?.labWorker) {
  const labs = new Map();
  parentPort.on('message', async ({ id, job, bundle }) => {
    try {
      if (!labs.has(bundle)) labs.set(bundle, await import(pathToFileURL(bundle).href));
      parentPort.postMessage({ id, result: labs.get(bundle).runLabJob(job) });
    } catch (err) {
      parentPort.postMessage({ id, error: { message: err?.message ?? String(err), stack: err?.stack } });
    }
  });
}

/** File of a tournament entry: `<id>` -> `<id>/index.ts`, `<id>/sparring/x` -> `<id>/sparring/x.ts`. */
export function entryFile(spec) {
  const base = path.resolve(ENTRIES, spec);
  const rel = path.relative(ENTRIES, base);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  for (const f of [path.join(base, 'index.ts'), path.join(base, 'index.js'), `${base}.ts`, `${base}.js`]) {
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return path.relative(ENTRIES, f);
  }
  return null;
}

/** The game (src/ and config/) of `ref` in a cached temp dir, with node_modules linked from here. */
function checkout(ref) {
  const sha = execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
  const dir = path.join(os.tmpdir(), 'kitty-lab-refs', sha);
  if (!fs.existsSync(path.join(dir, '.complete'))) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', sha, 'src', 'config', 'tsconfig.json'], { cwd: ROOT, maxBuffer: 1 << 30 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
    fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, '.complete'), sha);
  }
  return { dir, sha };
}

/**
 * Builds the lab into one ES module. With `ref` the game comes from that commit while the lab and
 * the bots always come from the working tree, so the same bots can be compared across game versions.
 * `entries` lists the tournament entries (ids under tournament/entries/) to include.
 */
export async function bundleLab({ ref, entries = [] } = {}) {
  const { build } = await import('esbuild');
  let root = ROOT;
  if (ref) {
    root = checkout(ref).dir;
    const tour = path.join(root, 'tournament');
    fs.rmSync(tour, { recursive: true, force: true });
    fs.cpSync(LAB, path.join(tour, 'lab'), { recursive: true });
    for (const top of new Set(entries.map((e) => entryFile(e).split(path.sep)[0]))) {
      fs.cpSync(path.join(ENTRIES, top), path.join(tour, 'entries', top), { recursive: true });
    }
  }
  const imports = entries.map((e) => JSON.stringify(path.join(root, 'tournament/entries', entryFile(e))));
  const contents = [
    `import { runJob } from ${JSON.stringify(path.join(root, 'tournament/lab/sim.ts'))};`,
    ...imports.map((file, i) => `import bot${i} from ${file};`),
    `const entries = { ${entries.map((e, i) => `${JSON.stringify(e)}: bot${i}`).join(', ')} };`,
    'export const runLabJob = (job) => runJob(job, entries);',
  ].join('\n');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kitty-lab-')), 'lab.mjs');
  await build({
    stdin: { contents, resolveDir: root, loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    define: { 'import.meta.hot': 'undefined', 'import.meta.env': '{"DEV":false}' },
  });
  return out;
}

/** Deletes a build made by bundleLab. */
export const removeBundle = (bundle) => fs.rmSync(path.dirname(bundle), { recursive: true, force: true });

/** Worker pool. `pool.for(bundle)` gives a runner bound to one build: `{ run(job) }`. */
export function createPool(size = Math.max(1, Math.min(14, os.cpus().length - 3))) {
  const workers = Array.from({ length: size }, () => new Worker(SELF, { workerData: { labWorker: true } }));
  const waiting = new Map();
  const queue = [];
  const idle = [...workers];
  const stats = { queued: 0, done: 0 };
  let nextId = 0;
  const pump = () => {
    while (idle.length && queue.length) idle.pop().postMessage(queue.shift());
  };
  for (const w of workers) {
    w.on('message', ({ id, result, error }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      idle.push(w);
      stats.done++;
      pump();
      if (error) reject(Object.assign(new Error(error.message), { stack: error.stack }));
      else resolve(result);
    });
  }
  const run = (job, bundle) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      queue.push({ id, job, bundle });
      stats.queued++;
      pump();
    });
  return {
    size,
    stats,
    for: (bundle) => ({ run: (job) => run(job, bundle) }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}

/** Deterministic seed of the i-th side-swapped pair. */
export const pairSeed = (seed, i) => (seed * 1000003 + i * 7919) >>> 0;

/**
 * Plays A vs B: for every map and seed two games with the same cats on the same sides and the bots
 * swapped, so lineup and side luck cancel out. Returns A's score plus averaged spectacle metrics.
 * The first `replays` pairs of every map also record a replay.
 */
export async function duel(pool, a, b, { maps, pairs, rules, seed = 1, maxSeconds, replays = 0 }) {
  const jobs = [];
  for (const map of maps) {
    for (let i = 0; i < pairs; i++) {
      const s = pairSeed(seed, i);
      const replay = i < replays;
      jobs.push({ aTeam: 0, map, p: pool.run({ red: a, blue: b, map, seed: s, rules, maxSeconds, replay }) });
      jobs.push({ aTeam: 1, map, p: pool.run({ red: b, blue: a, map, seed: s, rules, maxSeconds, replay }) });
    }
  }
  const games = [];
  for (const j of jobs) games.push({ ...(await j.p), aTeam: j.aTeam, map: j.map });
  return summarize(games);
}

/** `bot` against itself, `games` different seeds per map (a side swap would replay the same game). */
export async function mirror(pool, bot, { maps, games: count, rules, seed = 1, maxSeconds, replays = 0 }) {
  const jobs = [];
  for (const map of maps) {
    for (let i = 0; i < count; i++) {
      const job = { red: bot, blue: bot, map, seed: pairSeed(seed, i), rules, maxSeconds, replay: i < replays };
      jobs.push({ map, p: pool.run(job) });
    }
  }
  const games = [];
  for (const j of jobs) games.push({ ...(await j.p), aTeam: 0, map: j.map });
  return summarize(games);
}

export function summarize(games) {
  const score = (g) => (g.winner === null ? 0.5 : g.winner === g.aTeam ? 1 : 0);
  const n = games.length;
  const mean = (f) => games.reduce((s, g) => s + f(g), 0) / n;
  const metrics = {};
  for (const key of Object.keys(games[0].metrics)) {
    if (typeof games[0].metrics[key] === 'number') metrics[key] = mean((g) => g.metrics[key]);
  }
  delete metrics.winnerTeam;
  const dmg = { melee: 0, ranged: 0, ult: 0, item: 0, world: 0 };
  const activity = {};
  for (const g of games) {
    for (const k in dmg) dmg[k] += g.metrics.damageBy[k];
    for (const k in g.metrics.activity) activity[k] = (activity[k] ?? 0) + g.metrics.activity[k] / n;
  }
  const dmgTotal = Object.values(dmg).reduce((x, y) => x + y, 0) || 1;
  const durations = games.map((g) => g.metrics.durationSec).sort((x, y) => x - y);
  const byMap = {};
  for (const g of games) {
    const m = (byMap[g.map] ??= { n: 0, score: 0 });
    m.n++;
    m.score += score(g);
  }
  for (const m of Object.values(byMap)) m.score /= m.n;
  return {
    n,
    score: mean(score),
    timeoutShare: mean((g) => (g.reason === 'timeout' ? 1 : 0)),
    medianDuration: durations[Math.floor(n / 2)],
    myInteractions: mean((g) => g.metrics.teamInteractions[g.aTeam]),
    oppInteractions: mean((g) => g.metrics.teamInteractions[1 - g.aTeam]),
    faults: games.reduce((s, g) => s + g.faults, 0),
    byMap,
    metrics,
    activity,
    damageShare: Object.fromEntries(Object.entries(dmg).map(([k, v]) => [k, v / dmgTotal])),
    games,
  };
}
