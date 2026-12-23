// Checks the phone game view's state sync: plays bot matches, streams them through PhoneViewHost into an
// EngineMirror, and compares the phone's copy with the real match after every update.
//
//   node scripts/check-phone-view.mjs [--seconds 20] [--map waterpark]
import { createServer } from 'vite';

const option = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const SECONDS = Number(option('--seconds') ?? 20);
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});
let failed = false;
const realNow = performance.now.bind(performance);
try {
  const load = (file) => server.ssrLoadModule(file);
  const { GameEngine } = await load('/src/engine.ts');
  const { DEFAULT_CONFIG } = await load('/src/config.ts');
  const { CatAiBrain } = await load('/src/ai/catAi.ts');
  const { PhoneViewHost } = await load('/src/phoneView/host.ts');
  const { EngineMirror } = await load('/src/phoneView/mirror.ts');
  const { VIEW_FIELDS } = await load('/src/phoneView/protocol.ts');
  const { snapshot } = await load('/src/phoneView/treeDiff.ts');
  const { ARENA_MAPS } = await load('/src/arena.ts');

  const rosters = [
    ['milky', 'maki', 'maodie', 'hana', 'mocha', 'coco'],
    ['pico', 'didi', 'yolo', 'momo', 'milky', 'hana'],
  ];
  const maps = ARENA_MAPS.map((m) => m.id).filter((id) => (option('--map') ?? id) === id);
  const runs = maps.flatMap((map) => rosters.map((breeds, n) => ({ map, breeds, n })));
  for (const [run, { map, breeds, n }] of runs.entries()) {
    const name = `${map} ${n + 1}`;
    let clock = 1000; // the host stamps messages with performance.now()
    performance.now = () => clock;
    const engine = new GameEngine({ ...DEFAULT_CONFIG }, {}, 6);
    engine.setTeams([0, 1, 0, 1, 0, 1]);
    breeds.forEach((breed, id) => (engine.breeds[id] = breed));
    engine.setSeed(run + 1);
    engine.setArena(map, n ? 'large' : 'small', true);

    let bytes = 0;
    let biggest = 0;
    let keys = 0;
    let events = 0;
    let mirror = null;
    const inbox = [];
    const conn = {
      open: true,
      on() {},
      send(text) {
        bytes += text.length;
        biggest = Math.max(biggest, text.length);
        inbox.push(text);
      },
    };
    const host = new PhoneViewHost();
    host.addViewer(conn);

    let brains = engine.players.map((p) => new CatAiBrain(p.id, 'difficult'));
    let skills = 0;
    let hostMs = 0;
    let compared = 0;
    for (let i = 0; i < SECONDS * 60 && !failed; i++) {
      clock += 1000 / 60;
      if (engine.winnerId !== null && i % 240 === 0) {
        engine.nextRound(false);
        brains = engine.players.map((p) => new CatAiBrain(p.id, 'difficult'));
      }
      if (i % 600 === 0) for (const p of engine.players) p.skillMeter = 100;
      const active = engine.players.map((p) => p.skillActive);
      engine.step(1 / 60, brains.map((b) => b.buildFrame(engine, 1 / 60)));
      skills += engine.players.filter((p, n) => p.skillActive && !active[n]).length;
      const start = realNow();
      host.tick(engine, true);
      hostMs += realNow() - start;

      for (const text of inbox.splice(0)) {
        const msg = JSON.parse(text);
        if (msg.k === 'key') {
          keys++;
          if (mirror) mirror.restart(msg);
          else mirror = new EngineMirror(msg, clock);
        } else {
          events += msg.e?.length ?? 0;
          mirror.receive(msg, clock);
        }
      }
      mirror.advance(clock, 1 / 60);

      const real = JSON.parse(JSON.stringify(snapshot(Object.fromEntries(VIEW_FIELDS.map((k) => [k, engine[k]])))));
      const diff = firstDifference(real, JSON.parse(JSON.stringify(mirror.head)), 'state');
      compared++;
      if (diff) {
        failed = true;
        console.error(`FAIL ${name}, frame ${i}: ${diff}`);
      }
      const lag = Math.hypot(
        mirror.engine.players[0].pos.x - engine.players[0].pos.x,
        mirror.engine.players[0].pos.y - engine.players[0].pos.y
      );
      if (!Number.isFinite(lag)) {
        failed = true;
        console.error(`FAIL ${name}, frame ${i}: broken position on the phone`);
      }
    }
    performance.now = realNow;
    if (failed) break;
    console.log(
      `${name.padEnd(16)} ${compared} updates identical, ${keys} full states, ${events} events, ${skills} skills | ` +
        `${(bytes / SECONDS / 1024).toFixed(0)} KB/s per phone, biggest ${(biggest / 1024).toFixed(1)} KB | ` +
        `big screen ${((hostMs * 1) / (SECONDS * 60)).toFixed(2)} ms/frame`
    );
  }
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);

function firstDifference(a, b, path) {
  if (a === b) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return `${path}: big screen ${JSON.stringify(a)}, phone ${JSON.stringify(b)}`;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = firstDifference(a[key], b[key], `${path}.${key}`);
    if (found) return found;
  }
  return null;
}
