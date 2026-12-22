#!/usr/bin/env node
// Balance lab: plays lab strategies and tournament bots against each other in bulk and reports how
// the matches look. See tournament/lab/README.md.
import fs from 'node:fs';
import path from 'node:path';
import { bundleLab, createPool, duel, entryFile, mirror, removeBundle, summarize } from './pool.mjs';
import { botName, equilibriumPlay, solve } from './search.mjs';

const USAGE = `Usage: npm run tournament:lab -- <command> ... [options]

  show <scenario>...   One table row per scenario and map
  duel <A> <B>         Same as: show A,B
  search               Double-oracle search for the strongest strategies

Scenario:  <bot>            mirror match (bot vs itself)
           <A>,<B>          A vs B, "A win" = A's score with sides swapped
           ...@<git-ref>    play on that commit's game (bots still come from the working tree)
           ...+key=value    game-setting override for this scenario only (repeatable)
Bot:       rush | feast | builtin-difficult | <entry id under tournament/entries> | <strategy>.json

Options:
  --maps a,b,c        maps (default: the 6 tournament maps)
  --games N           games per map and scenario (default 50)
  --set key=value     game-setting override for every scenario (repeatable)
  --seed N            base seed (default 1)
  --max S             time limit per game in seconds (default: tournament default)
  --cols a,b,c        table columns (default: win,dur,actions,boxes,earlyMeals,ults,clump,melee,leads,comeback)
                      also any metric in metrics.ts, dmg.<melee|ranged|ult|item|world>, act.<activity>
  --total             print only the all-maps row of each scenario
  --replays N         save the first N games per map of each scenario to tournament/replays/
  --json FILE         write every number (and per-game rows) to FILE
  --workers N         worker threads (default: CPU cores - 3, at most 14)

Search options:
  --vs a,b            starting pool (default: rush)
  --ref REF           game version (default: working tree)
  --rounds N          best responses to add (default 3)
  --generations N     cross-entropy generations per best response (default 8)
  --population N      candidates per generation (default 18)
  --pairs N           side-swapped pairs per map when scoring a candidate (default 8)
  --matrix-games N    games per map for each payoff-matrix cell (default 60)
  --out FILE          save the strongest found strategy (load it later as a bot: FILE)
`;

const DEFAULT_MAPS = ['living-room', 'bedroom', 'kitchen', 'bathroom', 'snow-backyard', 'treehouse'];
const DEFAULT_COLS = 'win,dur,actions,boxes,earlyMeals,ults,clump,melee,leads,comeback';

const pct = (v) => `${Math.round(v * 100)}%`;
const f1 = (v) => v.toFixed(1);
/** Named columns; any other numeric metric key (see metrics.ts) also works, as do dmg.<kind> and act.<activity>. */
const COLUMNS = {
  win: { label: 'A win', get: (s, sc) => (sc.b ? s.score : null), fmt: pct },
  games: { label: 'games', get: (s) => s.n, fmt: String },
  dur: { label: 'dur(med)', get: (s) => s.medianDuration, fmt: (v) => `${v.toFixed(1)}s` },
  firstHit: { label: '1st hit', get: (s) => s.metrics.firstHitSec, fmt: (v) => `${v.toFixed(1)}s` },
  actions: { label: 'actions', get: (s) => s.metrics.interactions, fmt: f1 },
  clump: { label: 'one-ball', get: (s) => s.metrics.clumpShare, fmt: pct },
  melee: { label: 'melee dmg', get: (s) => s.damageShare.melee, fmt: pct },
  leads: { label: 'lead chg', get: (s) => s.metrics.leadChanges, fmt: (v) => v.toFixed(2) },
  comeback: { label: 'comeback', get: (s) => s.metrics.comeback, fmt: pct },
  timeouts: { label: 'timeouts', get: (s) => s.timeoutShare, fmt: pct },
};
const SHARE_METRICS = new Set(['suspense', 'clumpShare', 'mapCoverage', 'activityEntropy', 'energyScale', 'hungryShare', 'zoomiesShare', 'shieldShare', 'wellFedShare', 'comeback', 'hasWinner']);

function column(key) {
  if (COLUMNS[key]) return COLUMNS[key];
  const [group, sub] = key.split('.');
  if (group === 'dmg' && sub) return { label: key, get: (s) => s.damageShare[sub], fmt: pct };
  if (group === 'act' && sub) return { label: key, get: (s) => s.activity[sub], fmt: pct };
  return { label: key, get: (s) => s.metrics[key], fmt: SHARE_METRICS.has(key) ? pct : f1 };
}

function parseArgs(argv) {
  const opts = { _: [], set: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) opts._.push(a);
    else if (a === '--total' || a === '--help') opts[a.slice(2)] = true;
    else if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
    else if (a === '--set') opts.set.push(argv[++i]);
    else opts[a.slice(2)] = argv[++i];
  }
  return opts;
}

function parseSetting(text) {
  const eq = text.indexOf('=');
  if (eq < 1) throw new Error(`Expected key=value, got "${text}"`);
  const raw = text.slice(eq + 1);
  const value = raw === 'true' ? true : raw === 'false' ? false : raw !== '' && !isNaN(Number(raw)) ? Number(raw) : raw;
  return [text.slice(0, eq), value];
}

/** A bot spec as the workers understand it, plus the tournament entry it needs bundled (if any). */
function parseBot(text) {
  if (['rush', 'feast', 'builtin-difficult'].includes(text)) return { spec: text };
  if (text.endsWith('.json')) {
    const data = JSON.parse(fs.readFileSync(path.resolve(text), 'utf8'));
    return { spec: { name: data.name ?? path.basename(text, '.json'), strategy: data.strategy ?? data } };
  }
  if (!entryFile(text)) throw new Error(`Unknown bot "${text}": not rush/feast/builtin-difficult, a .json strategy or an entry under tournament/entries/`);
  return { spec: text, entry: text };
}

function parseScenario(label, globalRules) {
  const [head, ...overrides] = label.split('+');
  const at = head.lastIndexOf('@');
  const ref = at > 0 ? head.slice(at + 1) : undefined;
  const bots = (at > 0 ? head.slice(0, at) : head).split(',');
  if (bots.length > 2) throw new Error(`Scenario "${label}" has more than two bots`);
  const [a, b] = bots.map(parseBot);
  return { label, ref, a, b, rules: { ...globalRules, ...Object.fromEntries(overrides.map(parseSetting)) } };
}

/** One bundle per game version, holding every entry the scenarios on it need. */
async function bundlesFor(scenarios) {
  const byRef = new Map();
  for (const sc of scenarios) {
    const entries = byRef.get(sc.ref ?? '') ?? new Set();
    for (const bot of [sc.a, sc.b]) if (bot?.entry) entries.add(bot.entry);
    byRef.set(sc.ref ?? '', entries);
  }
  const bundles = new Map();
  for (const [ref, entries] of byRef) bundles.set(ref, await bundleLab({ ref: ref || undefined, entries: [...entries] }));
  return bundles;
}

function printTable(rows, cols) {
  const head = ['map', 'scenario', ...cols.map((c) => column(c).label)];
  const body = rows.map(({ map, sc, s }) => [
    map,
    sc.label,
    ...cols.map((c) => {
      const col = column(c);
      const v = col.get(s, sc);
      return v === null || v === undefined || Number.isNaN(v) ? '-' : col.fmt(v);
    }),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i < 2 ? v.padEnd(widths[i]) : v.padStart(widths[i]))).join('  ');
  console.log(line(head));
  let lastMap = null;
  for (const r of body) {
    if (r[0] !== lastMap && lastMap !== null && rows.length > 1) console.log('');
    console.log(line(r[0] === lastMap ? ['', ...r.slice(1)] : r));
    lastMap = r[0];
  }
}

function startProgress(pool) {
  if (!process.stderr.isTTY) return () => {};
  const timer = setInterval(() => process.stderr.write(`\r  ${pool.stats.done}/${pool.stats.queued} games`), 500);
  return () => {
    clearInterval(timer);
    process.stderr.write('\r\x1b[K');
  };
}

const strip = ({ games, ...s }) => s;

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, text);
}

async function show(opts, scenarios) {
  const maps = opts.maps ? opts.maps.split(',') : DEFAULT_MAPS;
  const games = Math.max(1, Number(opts.games ?? 50));
  const replays = Number(opts.replays ?? 0);
  const cols = (opts.cols ?? DEFAULT_COLS).split(',');
  const bundles = await bundlesFor(scenarios);
  const pool = createPool(opts.workers ? Number(opts.workers) : undefined);
  const stop = startProgress(pool);
  const base = { maps, seed: Number(opts.seed ?? 1), maxSeconds: opts.max ? Number(opts.max) : undefined };
  let results;
  try {
    results = await Promise.all(
      scenarios.map((sc) => {
        const runner = pool.for(bundles.get(sc.ref ?? ''));
        const o = { ...base, rules: sc.rules, replays: sc.ref ? 0 : replays };
        return sc.b ? duel(runner, sc.a.spec, sc.b.spec, { ...o, pairs: Math.ceil(games / 2) }) : mirror(runner, sc.a.spec, { ...o, games });
      })
    );
  } finally {
    stop();
    await pool.close();
    for (const b of bundles.values()) removeBundle(b);
  }

  const rows = [];
  const out = [];
  for (const [i, sc] of scenarios.entries()) {
    const total = results[i];
    const byMap = Object.fromEntries(maps.map((m) => [m, summarize(total.games.filter((g) => g.map === m))]));
    out.push({ label: sc.label, ref: sc.ref ?? null, rules: sc.rules, total: strip(total), byMap: Object.fromEntries(Object.entries(byMap).map(([m, s]) => [m, strip(s)])), games: total.games });
    if (!opts.total) for (const m of maps) rows.push({ map: m, sc, s: byMap[m] });
    if (total.faults > 0) console.warn(`! ${sc.label}: ${total.faults} bot faults (exceptions or timeouts in decide)`);
  }
  if (maps.length > 1 || opts.total) for (const [i, sc] of scenarios.entries()) rows.push({ map: 'ALL', sc, s: results[i] });
  rows.sort((x, y) => (maps.indexOf(x.map) + 1 || 99) - (maps.indexOf(y.map) + 1 || 99));
  console.log(`${games} games per map and scenario; settings: ${JSON.stringify(Object.fromEntries(opts.set.map(parseSetting)))}\n`);
  printTable(rows, cols);

  if (replays > 0) {
    const { saveReplayFile } = await import('../../scripts/tournament-loader.mjs');
    const saved = [];
    for (const sc of out) for (const g of sc.games) if (g.replay) saved.push(saveReplayFile(g.replay).filename);
    if (scenarios.some((sc) => sc.ref)) console.warn('! Replays are only saved for working-tree scenarios (the viewer runs the current game).');
    console.log(`\nSaved ${saved.length} replays to tournament/replays/ (watch: npm run dev -> /play?replay=<file>)`);
  }
  for (const sc of out) {
    for (const g of sc.games) {
      delete g.replay;
      delete g.summary;
    }
  }
  if (opts.json) {
    writeFile(opts.json, JSON.stringify({ args: process.argv.slice(2), maps, games, scenarios: out }, null, 1));
    console.log(`\nWrote ${opts.json}`);
  }
}

async function search(opts) {
  const maps = opts.maps ? opts.maps.split(',') : DEFAULT_MAPS;
  const rules = Object.fromEntries(opts.set.map(parseSetting));
  const seeds = (opts.vs ?? 'rush').split(',').map(parseBot);
  const bundle = await bundleLab({ ref: opts.ref, entries: seeds.filter((b) => b.entry).map((b) => b.entry) });
  const pool = createPool(opts.workers ? Number(opts.workers) : undefined);
  const runner = pool.for(bundle);
  const num = (k, d) => Number(opts[k] ?? d);
  const t0 = Date.now();
  try {
    const result = await solve(runner, seeds.map((b) => b.spec), {
      maps, rules,
      seed: num('seed', 1),
      rounds: num('rounds', 3),
      generations: num('generations', 8),
      population: num('population', 18),
      pairs: num('pairs', 8),
      matrixPairs: Math.ceil(num('matrix-games', 60) / 2),
      log: (m) => console.log(m),
    });
    const names = result.bots.map(botName);
    console.log('\nPayoff matrix (row score vs column):');
    const w = Math.max(...names.map((n) => n.length));
    console.log(' '.repeat(w) + names.map((n) => n.padStart(8)).join(''));
    result.matrix.forEach((row, i) => console.log(names[i].padEnd(w) + row.map((v) => pct(v).padStart(8)).join('')));
    console.log(`\nEquilibrium mix: ${names.map((n, i) => `${n} ${pct(result.mix[i])}`).join(', ')}`);

    const play = await equilibriumPlay(runner, result, { maps, rules, pairs: Math.ceil(num('games', 60) / 2) });
    console.log('\nWhat equilibrium play looks like:');
    printTable([{ map: 'ALL', sc: { label: 'equilibrium' }, s: play }], (opts.cols ?? DEFAULT_COLS).split(',').filter((c) => c !== 'win'));

    const found = result.bots.map((bot, i) => ({ bot, w: result.mix[i] })).filter(({ bot }) => typeof bot !== 'string');
    const best = found.sort((x, y) => y.w - x.w)[0]?.bot;
    if (opts.out && best) {
      writeFile(opts.out, JSON.stringify({ name: path.basename(opts.out, '.json'), strategy: best.strategy }, null, 2) + '\n');
      console.log(`\nSaved ${best.name} (mix weight ${pct(found[0].w)}) to ${opts.out}`);
      const top = result.mix.indexOf(Math.max(...result.mix));
      if (typeof result.bots[top] === 'string') console.log(`Note: the equilibrium prefers the starting bot ${result.bots[top]}; nothing found beats it.`);
    }
    if (opts.json) {
      writeFile(opts.json, JSON.stringify({ args: process.argv.slice(2), maps, rules, ...result, play: strip(play) }, null, 1));
      console.log(`Wrote ${opts.json}`);
    }
    console.log(`\nSearch took ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  } finally {
    await pool.close();
    removeBundle(bundle);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const [cmd, ...rest] = opts._;
  if (!cmd || opts.help) return console.log(USAGE);
  const globalRules = Object.fromEntries(opts.set.map(parseSetting));
  if (cmd === 'show') {
    if (!rest.length) throw new Error('show needs at least one scenario');
    return show(opts, rest.map((s) => parseScenario(s, globalRules)));
  }
  if (cmd === 'duel') {
    if (rest.length !== 2) throw new Error('duel needs two bots: duel <A> <B>');
    const [a, b] = rest.map((text) => text.split('@'));
    if (a[1] !== b[1]) throw new Error('Both bots of a duel play the same game version: use A@ref B@ref');
    return show(opts, [parseScenario(`${a[0]},${b[0]}${a[1] ? `@${a[1]}` : ''}`, globalRules)]);
  }
  if (cmd === 'search') return search(opts);
  throw new Error(`Unknown command "${cmd}"\n\n${USAGE}`);
}

main().catch((err) => {
  console.error(process.env.DEBUG ? err?.stack ?? err : err?.message ?? err);
  process.exit(1);
});
