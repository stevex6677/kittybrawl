// Dry-runs a shot without rendering and prints what happens when (clip time, i.e. slow motion included).
//   node trailer/scout.mjs <shotId> [--seeds 1-40] [--quiet]
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom' });
const { SHOTS } = await server.ssrLoadModule('/trailer/shots.ts');
const { Director } = await server.ssrLoadModule('/trailer/director.ts');
const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
const SKIP = new Set(['onStep', 'onJump', 'onLand', 'onFurStep', 'onMelee', 'onSwipe', 'onDash', 'onWallBump', 'onSpringWobble', 'onHealLick']);
function run(shot) {
  const log = [];
  let d;
  const sounds = new Proxy({}, { get: (_, k) => (...a) => { if (d) log.push({ t: +(d.tick / 60).toFixed(2), k: String(k), a }); } });
  const e = new GameEngine({ ...DEFAULT_CONFIG }, sounds, 6);
  d = new Director(e, shot);
  const hp = e.players.map((p) => p.hp);
  const hits = [];
  while (d.t < shot.dur) {
    d.step();
    e.players.forEach((p, i) => { const dmg = hp[i] - p.hp; if (dmg > 2) hits.push({ t: +(d.tick / 60).toFixed(2), id: i, dmg: +dmg.toFixed(0), by: e.lastHitBy?.[i] ?? null, ko: p.hp <= 0, x: Math.round(p.pos.x), y: Math.round(p.pos.y), z: Math.round(p.z) }); hp[i] = p.hp; });
  }
  return { e, d, log, hits };
}
const ids = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
for (const id of ids) {
  const base = SHOTS.find((s) => s.id === id);
  if (!base) { console.log('no shot', id); continue; }
  const [a, b] = opt('seeds', `${base.seed}-${base.seed}`).split('-').map(Number);
  for (let seed = a; seed <= (b ?? a); seed++) {
    const { e, d, log, hits } = run({ ...base, seed });
    const kos = hits.filter((h) => h.ko);
    console.log(`\n# ${id} seed ${seed}: hits ${hits.length}, dmg ${hits.reduce((s, h) => s + h.dmg, 0)}, KO ${kos.length} [${kos.map((k) => k.t + 's P' + (k.id + 1)).join(', ')}] winner ${e.winnerTeam}`);
    if (!argv.includes('--quiet')) {
      const lines = [];
      for (const h of hits) lines.push([h.t, `${h.t.toFixed(2)}  HIT P${h.id + 1}(${e.players[h.id].breed}) -${h.dmg}${h.ko ? ' KO' : ''} by P${(h.by ?? -1) + 1} @${h.x},${h.y},${h.z}`]);
      for (const l of log) if (!SKIP.has(l.k) && !/Step|MoveTap|Crunch|Lick|Pip|HitPlayer/.test(l.k)) lines.push([l.t, `${l.t.toFixed(2)}  ${l.k} ${l.a.slice(1).filter((x) => typeof x !== 'object').join(',')} x=${l.a[0]?.x?.toFixed?.(2) ?? ''}`]);
      for (const n of d.notes) lines.push([parseFloat(n), n]);
      lines.sort((p, q) => p[0] - q[0]);
      console.log(lines.map((l) => l[1]).join('\n'));
    }
  }
}
await server.close();
