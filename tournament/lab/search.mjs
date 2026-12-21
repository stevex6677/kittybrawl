// Finds strong strategies for the current rules: cross-entropy best responses inside a double-oracle loop.
import { duel, summarize } from './pool.mjs';

export const botName = (bot) => (typeof bot === 'string' ? bot : bot.name);

/** Search range of every Strategy field (see strategyBot.ts). */
export const RANGES = {
  box: [0, 900], food: [0, 900], ult: [0, 20], prop: [0, 600], item: [0, 600], revive: [0, 1200], reviveSafe: [60, 420], heal: [0, 600],
  eatBelow: [0.2, 0.95], eatUntil: [0.5, 1], wellFed: [0, 600], safe: [120, 420], contest: [0, 3], support: [0, 500],
  engage: [0, 0.6], retreat: [0, 0.5], fleeHp: [0, 0.6], standoff: [200, 600], boxSpring: [0, 1], errandDash: [0.3, 1.2],
};
const KEYS = Object.keys(RANGES);

export const decode = (x) =>
  Object.fromEntries(
    KEYS.map((k, i) => {
      const [lo, hi] = RANGES[k];
      const v = lo + Math.max(0, Math.min(1, x[i])) * (hi - lo);
      return [k, Math.round(v * 1000) / 1000];
    })
  );
export const encode = (s) => KEYS.map((k) => ((s[k] ?? RANGES[k][0]) - RANGES[k][0]) / (RANGES[k][1] - RANGES[k][0]));

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** Average score of `bot` against a weighted mix of opponents. */
export async function scoreVsMix(pool, bot, mix, { maps, pairs, rules, seed }) {
  const used = mix.filter((m) => m.weight > 0.01);
  const total = used.reduce((s, m) => s + m.weight, 0);
  const parts = await Promise.all(
    used.map((m) =>
      duel(pool, bot, m.bot, { maps, pairs: Math.max(1, Math.round((pairs * m.weight) / total)), rules, seed })
    )
  );
  let n = 0;
  let s = 0;
  for (const p of parts) {
    n += p.n;
    s += p.n * p.score;
  }
  return s / n;
}

export async function bestResponse(pool, mix, opts) {
  const { maps, rules, seed = 1, generations = 8, population = 18, pairs = 8, start, spread = 0.3, log } = opts;
  const rand = rngFrom(seed * 7717 + 13);
  let mean = start ? encode(start) : KEYS.map(() => 0.5);
  let sigma = KEYS.map(() => spread);
  let elitePool = [];
  for (let g = 0; g < generations; g++) {
    const cands = Array.from({ length: population }, (_, i) =>
      i === 0 && g > 0 ? [...mean] : mean.map((m, k) => Math.max(0, Math.min(1, m + sigma[k] * gauss(rand))))
    );
    const scores = await Promise.all(
      cands.map((x) =>
        scoreVsMix(pool, { name: 'cand', strategy: decode(x) }, mix, { maps, pairs, rules, seed: seed * 1000 + g })
      )
    );
    const ranked = cands.map((x, i) => ({ x, s: scores[i] })).sort((a, b) => b.s - a.s);
    const elite = ranked.slice(0, Math.max(4, Math.round(population * 0.28)));
    elitePool = elitePool.concat(elite.slice(0, 2));
    const keep = 0.25;
    mean = mean.map((m, k) => keep * m + (1 - keep) * (elite.reduce((s, e) => s + e.x[k], 0) / elite.length));
    sigma = sigma.map((sd, k) => {
      const v = elite.reduce((s, e) => s + (e.x[k] - mean[k]) ** 2, 0) / elite.length;
      return Math.max(0.05, keep * sd + (1 - keep) * Math.sqrt(v));
    });
    log?.(`   gen ${g + 1}: best ${ranked[0].s.toFixed(3)} elite ${(elite.reduce((s, e) => s + e.s, 0) / elite.length).toFixed(3)}`);
  }
  // Re-test the distribution mean and the most promising individuals on fresh seeds
  const finalists = [mean, ...elitePool.slice(-6).map((e) => e.x)];
  const final = await Promise.all(
    finalists.map((x) =>
      scoreVsMix(pool, { name: 'cand', strategy: decode(x) }, mix, { maps, pairs: pairs * 4, rules, seed: seed * 1000 + 500 })
    )
  );
  const best = final.indexOf(Math.max(...final));
  // One more unbiased look at the winner
  const strategy = decode(finalists[best]);
  const score = await scoreVsMix(pool, { name: 'cand', strategy }, mix, { maps, pairs: pairs * 6, rules, seed: seed * 1000 + 900 });
  return { strategy, score };
}

/** Equilibrium mix of a symmetric zero-sum game given the score matrix (row's average score vs column). */
export function nash(matrix) {
  const n = matrix.length;
  const regret = new Array(n).fill(0);
  const total = new Array(n).fill(0);
  for (let it = 0; it < 60000; it++) {
    const pos = regret.map((r) => Math.max(0, r));
    const sum = pos.reduce((a, b) => a + b, 0);
    const p = sum > 0 ? pos.map((x) => x / sum) : pos.map(() => 1 / n);
    const u = matrix.map((row) => row.reduce((s, v, j) => s + (v - 0.5) * p[j], 0));
    const ev = u.reduce((s, v, i) => s + v * p[i], 0);
    for (let i = 0; i < n; i++) {
      regret[i] = Math.max(0, regret[i] + u[i] - ev);
      total[i] += p[i] * it;
    }
  }
  const s = total.reduce((a, b) => a + b, 0);
  return total.map((x) => x / s);
}

/**
 * Starts from `seeds` (normally just the rush) and keeps adding best responses to the current
 * equilibrium. What survives in the final mix is what strong teams would actually play.
 */
export async function solve(pool, seeds, opts) {
  const { maps, rules, rounds = 3, matrixPairs = 30, log } = opts;
  const bots = [...seeds];
  const table = new Map();
  const fill = async () => {
    const todo = [];
    for (let i = 0; i < bots.length; i++)
      for (let j = i + 1; j < bots.length; j++) {
        const key = `${i}:${j}`;
        if (table.has(key)) continue;
        todo.push(duel(pool, bots[i], bots[j], { maps, pairs: matrixPairs, rules, seed: 77 }).then((r) => table.set(key, r.score)));
      }
    await Promise.all(todo);
    return bots.map((_, i) => bots.map((_, j) => (i === j ? 0.5 : i < j ? table.get(`${i}:${j}`) : 1 - table.get(`${j}:${i}`))));
  };
  let matrix = await fill();
  let mix = nash(matrix);
  const gains = [];
  for (let r = 0; r < rounds; r++) {
    const br = await bestResponse(pool, bots.map((bot, i) => ({ bot, weight: mix[i] })), {
      ...opts, seed: (opts.seed ?? 1) + r * 31, log,
    });
    gains.push(br.score);
    bots.push({ name: `br${r + 1}`, strategy: br.strategy });
    matrix = await fill();
    mix = nash(matrix);
    log?.(`  round ${r + 1}: best response scores ${br.score.toFixed(3)}; mix ${mix.map((x, i) => `${botName(bots[i])}:${x.toFixed(2)}`).join(' ')}`);
  }
  return { bots, matrix, mix, gains };
}

/** Spectacle metrics of equilibrium play: both teams draw a strategy from the mix. */
export async function equilibriumPlay(pool, { bots, mix }, { maps, rules, pairs = 60, seed = 4242 }) {
  const games = [];
  const jobs = [];
  for (let i = 0; i < bots.length; i++)
    for (let j = 0; j < bots.length; j++) {
      const n = Math.round(pairs * mix[i] * mix[j]);
      if (n > 0) jobs.push(duel(pool, bots[i], bots[j], { maps, pairs: n, rules, seed: seed + i * 17 + j }));
    }
  for (const r of await Promise.all(jobs)) games.push(...r.games);
  return summarize(games);
}
