// Finds dramatic matches to film: re-simulates close games of a league run and lists comebacks, fast triple KOs, clutch wins and upsets.
//   node trailer/s1/highlights.mjs [run folder ...] [--top 12] [--limit n] [--against <agent id>]
// Run folders hold league.json and replays/ (default: both Season 1 qualifier rounds). --against also lists every loss of that AI.
// The printed second is where the moment starts; use it for `from` in shots.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const root = path.resolve(import.meta.dirname, '../..'), sec = (t) => +(t / 60).toFixed(2);

if (!isMainThread) {
  const T = await import(pathToFileURL(workerData.sdk).href);
  for (const file of workerData.files) {
    const rp = JSON.parse(fs.readFileSync(file, 'utf8')), e = T.createReplayEngine(rp), cats = e.players.slice(0, 6);
    const w = rp.summary.winnerTeam, alive = cats.map(() => true), kos = [];
    let tick = 0, worst = 0, at = 0;
    for (const fr of rp.frames) {
      e.step(rp.dt, fr.map((c) => T.decodeControlFrame(c))); tick++;
      cats.forEach((p, i) => { const up = p.hp > 0; if (alive[i] && !up) kos.push([tick, i]); alive[i] = up; });
      const left = (t) => alive.filter((a, i) => a && i % 2 === t).length, gap = left(1 - w) - left(w);
      if (gap > worst) { worst = gap; at = tick; }
    }
    const lost = kos.filter(([, i]) => i % 2 !== w); // the losing side's KOs
    let triple = null;
    for (let i = 0; i + 2 < lost.length; i++) {
      const three = lost.slice(i, i + 3), span = three[2][0] - three[0][0];
      if (new Set(three.map((k) => k[1])).size === 3 && (!triple || span < triple.span)) triple = { span, at: three[0][0] };
    }
    const hp = rp.summary.cats;
    parentPort.postMessage({ file, map: rp.mapId, teams: rp.teams.map((t) => t.id), w, len: tick, worst, at, triple, lastKo: lost.at(-1)?.[0] ?? tick,
      hp: Math.round(hp.filter((c) => c.playerId % 2 === w).reduce((s, c) => s + c.finalHp, 0)),
      ok: hp.every((c) => Math.abs(Math.max(0, cats[c.playerId].hp) - c.finalHp) < 0.1) });
  }
} else {
  const argv = process.argv.slice(2), opts = { top: 12, limit: Infinity, against: '' }, runs = [];
  while (argv.length) { const a = argv.shift(); if (a.startsWith('--')) opts[a.slice(2)] = argv.shift(); else runs.push(a); }
  if (!runs.length) runs.push(...['01-qualifiers', '02-qualifiers-r2'].map((r) => path.join(root, 'tournament/results/s1', r)));
  const files = [];
  for (const run of runs) for (const { summary: s, replayFile } of JSON.parse(fs.readFileSync(path.join(run, 'league.json'), 'utf8')).matches) {
    if (s.winnerTeam === null || s.reason !== 'ko' || !replayFile) continue;
    const t = s.teams[s.winnerTeam];
    if (t.aliveCount === 1 || t.remainingHpFraction < 0.12 || t.totalRevivesCompleted >= 2 || s.teams[1 - s.winnerTeam].agentId === opts.against) files.push(path.join(run, 'replays', replayFile));
  }
  files.splice(Number(opts.limit));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-highlights-')), sdk = path.join(tmp, 'sdk.mjs'), found = [];
  const { build } = await import('esbuild');
  await build({ entryPoints: [path.join(root, 'src/tournament/index.ts')], bundle: true, format: 'esm', platform: 'node', outfile: sdk, logLevel: 'error' });
  const n = Math.max(1, Math.min(12, os.cpus().length - 2));
  console.log(`re-simulating ${files.length} matches on ${n} threads`);
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise((done, fail) => new Worker(new URL(import.meta.url), { workerData: { sdk, files: files.filter((_, k) => k % n === i) } }).on('message', (m) => found.push(m)).on('error', fail).on('exit', done))));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${found.length} done, ${found.filter((m) => !m.ok).length} did not end as recorded (left out)`);
  const good = found.filter((m) => m.ok), top = Number(opts.top);
  const list = (title, rows, note, from) => { console.log(`\n${title}`); for (const m of rows.slice(0, top)) console.log(`  ${note(m)}, from ${sec(from(m))} s of ${sec(m.len)}: ${m.teams[m.w]} beats ${m.teams[1 - m.w]}, ${m.map}\n    ${path.relative(process.cwd(), m.file)}`); };
  list('COMEBACKS', good.filter((m) => m.worst >= 2).sort((a, b) => b.worst - a.worst || (a.len - a.at) - (b.len - b.at)), (m) => `${m.worst} cats behind`, (m) => m.at);
  list('TRIPLE KOs', good.filter((m) => m.triple).sort((a, b) => a.triple.span - b.triple.span), (m) => `3 KOs in ${sec(m.triple.span)} s`, (m) => m.triple.at);
  list('CLUTCH WINS', [...good].sort((a, b) => a.hp - b.hp), (m) => `won with ${m.hp} health`, (m) => m.lastKo);
  list('BUZZER BEATERS', [...good].sort((a, b) => b.len - a.len), () => 'late win', (m) => m.lastKo);
  if (opts.against) list(`LOSSES OF ${opts.against}`, good.filter((m) => m.teams[1 - m.w] === opts.against).sort((a, b) => a.hp - b.hp), (m) => `won with ${m.hp} health`, (m) => m.lastKo);
}
