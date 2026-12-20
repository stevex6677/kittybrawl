import { CatAiBrain } from '../ai/catAi';
import type { GameEngine } from '../engine';
import type { CatBreed, PlayerControlFrame, TeamId } from '../types';
import type { InternalEngineAgent } from './matchRunner';
import { TEAM_SLOTS, type DraftPickResult, type DraftState } from './types';

/** Map-aware priority order for the built-in Difficult sparring benchmark. */
const MAP_PICK_PRIORITY: Record<string, readonly CatBreed[]> = {
  courtyard: ['didi', 'pico', 'mocha', 'maki', 'maodie', 'milky', 'coco', 'hana', 'momo', 'yolo'],
  bedroom: ['coco', 'maodie', 'didi', 'pico', 'mocha', 'momo', 'milky', 'hana', 'maki', 'yolo'],
  kitchen: ['didi', 'coco', 'pico', 'maodie', 'mocha', 'hana', 'milky', 'maki', 'momo', 'yolo'],
  bathroom: ['didi', 'hana', 'pico', 'milky', 'momo', 'maodie', 'coco', 'mocha', 'maki', 'yolo'],
  'snow-backyard': ['didi', 'pico', 'hana', 'milky', 'mocha', 'momo', 'maodie', 'coco', 'maki', 'yolo'],
  treehouse: ['didi', 'hana', 'pico', 'mocha', 'milky', 'momo', 'maodie', 'coco', 'maki', 'yolo'],
  playground: ['hana', 'didi', 'pico', 'milky', 'momo', 'maodie', 'yolo', 'mocha', 'coco', 'maki'],
};

const DEFAULT_PRIORITY: readonly CatBreed[] = [
  'didi',
  'pico',
  'mocha',
  'milky',
  'hana',
  'maodie',
  'maki',
  'coco',
  'momo',
  'yolo',
];

/**
 * Official sparring benchmark wrapping the game's built-in Difficult CatAiBrain.
 * Note: This uses an internal engine adapter strictly for benchmarking; competing entries
 * must implement the public `TeamAgent` interface using `TeamObservation`.
 */
export function createBuiltinDifficultBenchmark(): InternalEngineAgent {
  const brains = new Map<number, CatAiBrain>();

  return {
    id: 'builtin-difficult',
    name: 'Builtin Difficult (Benchmark)',
    description: "Wraps Kitty Brawl's built-in Difficult AI as a sparring benchmark.",
    __internalEngineAdapter: true,

    pickCat(state: DraftState): DraftPickResult {
      const order =
        state.mapId === 'series' || state.mapPool.length > 1
          ? DEFAULT_PRIORITY
          : MAP_PICK_PRIORITY[state.mapId] ?? DEFAULT_PRIORITY;
      const pick = order.find((b) => state.availableBreeds.includes(b)) ?? state.availableBreeds[0];
      return {
        breed: pick,
        reason:
          state.mapId === 'series'
            ? `Benchmark all-map series priority (${state.mapPool.length} maps)`
            : `Benchmark map priority (${state.mapId})`,
      };
    },

    onMatchStart(info) {
      brains.clear();
      for (const slot of info.mySlots) {
        brains.set(slot, new CatAiBrain(slot, 'difficult'));
      }
    },

    decide() {
      return {};
    },

    decideWithEngine(engine: GameEngine, team: TeamId, dt: number): Record<number, PlayerControlFrame> {
      const out: Record<number, PlayerControlFrame> = {};
      for (const slot of TEAM_SLOTS[team]) {
        let brain = brains.get(slot);
        if (!brain) {
          brain = new CatAiBrain(slot, 'difficult');
          brains.set(slot, brain);
        }
        out[slot] = brain.buildFrame(engine, dt);
      }
      return out;
    },
  };
}
