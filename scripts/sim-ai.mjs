// Headless AI-vs-AI simulator for tuning the Easy / Medium / Difficult cat AI tiers.
//
//   node scripts/sim-ai.mjs [--size 1|2|3...] [--a easy] [--b difficult] [--rounds 40]
//                           [--map living-room|kitchen|...|random] [--arena small|large] [--max 75]
//
// `--size N` runs N v N: Red (slots 0,2,4..) uses tier A, Blue (1,3,5..) uses tier B.
// Size 1 is a plain free-for-all 1v1 (no teams). Breeds are randomized but mirrored across
// both sides each round so neither tier gets a roster advantage.
import { createServer } from 'vite';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, [])
);
const SIZE = Number(args.size ?? 1);
const TIER_A = args.a ?? 'easy';
const TIER_B = args.b ?? 'difficult';
const ROUNDS = Number(args.rounds ?? 40);
const MAP = args.map ?? 'random';
const ARENA_SIZE = args.arena ?? (SIZE >= 3 ? 'large' : 'small');
const MAX_SEC = Number(args.max ?? 75);
const QUIET = args.quiet === '1';
// Either side may be a tuning variant: `--b "difficult:regroupHpFrac=0,spacingGame=false"`
// plays the Difficult tier with those profile overrides.

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});

try {
  const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
  const { CatAiBrain, AI_PROFILES, TIER_RANK } = await server.ssrLoadModule('/src/ai/catAi.ts');
  const registerVariant = (spec, name) => {
    if (!spec.includes(':')) return spec;
    const [base, overrides] = spec.split(':');
    const prof = { ...AI_PROFILES[base] };
    for (const kv of overrides.split(',').filter(Boolean)) {
      const [k, v] = kv.split('=');
      prof[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
    }
    AI_PROFILES[name] = prof;
    TIER_RANK[name] = TIER_RANK[base];
    return name;
  };
  const tierA = registerVariant(TIER_A, 'variantA');
  const tierB = registerVariant(TIER_B, 'variantB');
  const realTier = (t) => (t === 'variantA' ? TIER_A : t === 'variantB' ? TIER_B : t).split(':')[0];
  const { ARENA_MAPS } = await server.ssrLoadModule('/src/arena.ts');

  const BREEDS = ['milky', 'maki', 'maodie', 'hana', 'mocha', 'coco', 'pico', 'didi', 'yolo', 'momo'];
  const playerCount = SIZE * 2;
  const engine = new GameEngine({ ...DEFAULT_CONFIG }, {}, playerCount);
  const teamMode = SIZE > 1;
  engine.setTeams(teamMode ? Array.from({ length: playerCount }, (_, i) => (i % 2 === 0 ? 0 : 1)) : null);
  const tierOf = (id) => (id % 2 === 0 ? tierA : tierB);
  // Maps where the generic fight loop applies (waterpark is a separate naval mode)
  const maps = ARENA_MAPS.map((m) => m.id).filter((id) => id !== 'waterpark');

  const result = { a: 0, b: 0, draw: 0, timeout: 0 };
  const hpLeft = { a: 0, b: 0 };
  let totalSec = 0;
  const shuffle = (arr) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  for (let r = 0; r < ROUNDS; r++) {
    const mapId = MAP === 'random' ? maps[r % maps.length] : MAP;
    // Mirror the roster: Red slot 2k and Blue slot 2k+1 share a breed
    const picks = shuffle(BREEDS).slice(0, SIZE);
    for (let k = 0; k < SIZE; k++) {
      engine.setBreed(2 * k, picks[k]);
      engine.setBreed(2 * k + 1, picks[k]);
    }
    engine.setPlayerCount(playerCount, true);
    engine.setArena(mapId, ARENA_SIZE, true);
    engine.paused = false;
    // Alternate which tier gets the even (Red / first-spawn) slots to cancel spawn bias
    const swap = r % 2 === 1;
    const tierFor = (id) => (swap ? (id % 2 === 0 ? tierB : tierA) : tierOf(id));
    const sideOf = (id) => (tierFor(id) === tierA ? 'a' : 'b');
    engine.players.forEach((p) => engine.setPlayerAi(p.id, realTier(tierFor(p.id))));
    const brains = engine.players.map((p) => {
      const brain = new CatAiBrain(p.id, realTier(tierFor(p.id)));
      // The constructor only accepts real tiers; point a variant brain at its tuning directly
      if (tierFor(p.id) !== realTier(tierFor(p.id))) brain.difficulty = tierFor(p.id);
      return brain;
    });
    const dt = 1 / 60;
    let t = 0;
    while (engine.winnerId === null && t < MAX_SEC) {
      const frames = brains.map((b) => b.buildFrame(engine, dt));
      engine.step(dt, frames);
      t += dt;
    }
    totalSec += t;
    const sideLabel = (id) => (tierA === tierB ? (((id % 2 === 0) !== swap) ? 'a' : 'b') : sideOf(id));
    let winner;
    if (engine.winnerId === null) {
      // Timeout: judge by remaining team HP fraction
      const frac = { a: 0, b: 0 };
      for (const p of engine.players) frac[sideLabel(p.id)] += Math.max(0, p.hp) / p.maxHp;
      winner = Math.abs(frac.a - frac.b) < 0.05 ? 'draw' : frac.a > frac.b ? 'a' : 'b';
      result.timeout++;
    } else if (engine.winnerId === 'draw') {
      winner = 'draw';
    } else {
      winner = sideLabel(engine.winnerId);
    }
    result[winner]++;
    for (const p of engine.players) hpLeft[sideLabel(p.id)] += Math.max(0, p.hp) / p.maxHp / SIZE;
    if (!QUIET) {
      console.log(
        `round ${String(r + 1).padStart(2)} ${mapId.padEnd(14)} ${picks.join(',').padEnd(24)} ` +
          `${t.toFixed(1).padStart(5)}s -> ${winner === 'draw' ? 'draw' : winner === 'a' ? TIER_A : TIER_B}` +
          `${engine.winnerId === null ? ' (timeout)' : ''}`
      );
    }
  }

  const pct = (n) => ((100 * n) / ROUNDS).toFixed(0) + '%';
  console.log(
    `\n${SIZE}v${SIZE} ${ARENA_SIZE} · ${TIER_A} vs ${TIER_B} · ${ROUNDS} rounds · avg ${(totalSec / ROUNDS).toFixed(1)}s`
  );
  console.log(
    `  ${TIER_A}: ${result.a} (${pct(result.a)})  ${TIER_B}: ${result.b} (${pct(result.b)})  draw: ${result.draw}  timeouts: ${result.timeout}`
  );
  console.log(
    `  avg HP left per cat — ${TIER_A}: ${((100 * hpLeft.a) / ROUNDS).toFixed(0)}%  ${TIER_B}: ${((100 * hpLeft.b) / ROUNDS).toFixed(0)}%`
  );
} finally {
  await server.close();
}
