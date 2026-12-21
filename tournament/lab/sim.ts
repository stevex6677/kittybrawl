import { DEFAULT_CONFIG } from '../../src/config';
import { GameEngine } from '../../src/engine';
import { createSeededRng, deriveSeed } from '../../src/rng';
import {
  ALL_BREEDS,
  createBuiltinDifficultBenchmark,
  runTournamentMatch,
  type CatBreed,
  type DraftRecord,
  type GameConfig,
  type MatchSummary,
  type ReplayFile,
  type TeamAgent,
} from '../../src/tournament';
import { createStrategyBot, FEAST, RUSH, type Strategy } from './strategyBot';
import { SpectacleCollector, type SpectacleMetrics } from './metrics';

/** 'rush', 'feast', 'builtin-difficult', a tournament entry id or a parameterized strategy. */
export type BotSpec = string | { name: string; strategy: Partial<Strategy> };

export interface Job {
  red: BotSpec;
  blue: BotSpec;
  map: string;
  seed: number;
  /** GameConfig overrides */
  rules?: Partial<GameConfig>;
  maxSeconds?: number;
  replay?: boolean;
}

export interface JobResult {
  winner: 0 | 1 | null;
  reason: string;
  hp: [number, number];
  metrics: SpectacleMetrics;
  breeds: [CatBreed[], CatBreed[]];
  faults: number;
  summary?: MatchSummary;
  replay?: ReplayFile;
}

export type BotFactories = Record<string, () => TeamAgent>;

function makeBot(spec: BotSpec, entries: BotFactories): TeamAgent {
  if (typeof spec !== 'string') return createStrategyBot(spec.name, spec.strategy);
  if (spec === 'rush') return createStrategyBot('rush', RUSH);
  if (spec === 'feast') return createStrategyBot('feast', FEAST);
  if (spec === 'builtin-difficult') return createBuiltinDifficultBenchmark();
  const make = entries[spec];
  if (!make) throw new Error(`Bot "${spec}" was not bundled (have: ${Object.keys(entries).join(', ')})`);
  return make();
}

/** Random lineups shared by both games of a side-swapped pair, so cats and sides cancel out. */
export function randomDraft(seed: number): DraftRecord {
  const rng = createSeededRng(deriveSeed(seed, 'lab-draft'));
  const pool: CatBreed[] = [...ALL_BREEDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const teamBreeds: [CatBreed[], CatBreed[]] = [pool.slice(0, 3), pool.slice(3, 6)];
  return { banCount: 4, bannedBreeds: pool.slice(6), firstPickTeam: 0, pickOrder: [], steps: [], teamBreeds };
}

export function runJob(job: Job, entries: BotFactories): JobResult {
  for (const key of Object.keys(job.rules ?? {})) {
    if (!(key in DEFAULT_CONFIG)) throw new Error(`Unknown game setting "${key}" (see GameConfig in src/core/types.ts)`);
  }
  const collector = new SpectacleCollector();
  let engineRef: GameEngine | null = null;
  let tick = 0;
  // Watch every simulation step without touching the match runner (one match per worker at a time)
  const step = GameEngine.prototype.step;
  GameEngine.prototype.step = function (this: GameEngine, ...args: Parameters<GameEngine['step']>) {
    if (tick === 0) collector.onTick(this, 0);
    step.apply(this, args);
    engineRef = this;
    collector.onTick(this, ++tick);
  };
  let match: ReturnType<typeof runTournamentMatch>;
  try {
    match = runTournamentMatch(makeBot(job.red, entries), makeBot(job.blue, entries), {
      mapId: job.map,
      seed: job.seed,
      fixedDraft: randomDraft(job.seed),
      recordReplay: job.replay ?? false,
      maxSeconds: job.maxSeconds,
      configOverrides: job.rules,
      tickTimeLimitMs: 1e9,
    });
  } finally {
    GameEngine.prototype.step = step;
  }
  const { summary, replay } = match;
  return {
    winner: summary.winnerTeam,
    reason: summary.reason,
    hp: [summary.teams[0].remainingHpFraction, summary.teams[1].remainingHpFraction],
    metrics: collector.finish(engineRef!, summary.winnerTeam),
    breeds: summary.draft.teamBreeds,
    faults: summary.teams[0].faultCount + summary.teams[1].faultCount,
    ...(job.replay ? { summary, replay: replay ?? undefined } : {}),
  };
}
