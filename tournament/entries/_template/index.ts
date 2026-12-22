import {
  botNameToId,
  dirTo,
  dist,
  findArenaPath,
  hasClearProjectileLOS,
  shouldJumpAlongDirection,
  SKILL_METER_MAX,
  type CatBreed,
  type DraftPickResult,
  type DraftState,
  type ObservedCat,
  type PartialControlFrame,
  type TeamAgent,
  type TeamControlOutput,
  type TeamObservation,
} from '../../../src/tournament';

/**
 * Starter template for a 3v3 Kitty Brawl AI Tournament entry.
 *
 * 1. Set `BOT_NAME` to your assigned competitor name verbatim (spaces/symbols allowed,
 *    e.g. `'Gemini 3.1 Pro (High)'`).
 * 2. Derive `<your-bot-id>` via `botNameToId(BOT_NAME)` (e.g. `'gemini-3-1-pro-high'`)
 *    and place this folder at `tournament/entries/<your-bot-id>/index.ts`.
 * 3. Run:
 *    npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 1 --no-replay
 */
const BOT_NAME = 'Starter Template';
const BOT_ID = botNameToId(BOT_NAME);

export default function createAgent(): TeamAgent {
  const MAP_PREFS: Record<string, readonly CatBreed[]> = {
    series: ['didi', 'pico', 'coco', 'hana', 'mocha', 'maodie', 'milky', 'momo', 'maki', 'yolo'],
    'living-room': ['didi', 'pico', 'mocha', 'maodie', 'milky', 'maki', 'coco', 'hana', 'momo', 'yolo'],
    bedroom: ['coco', 'maodie', 'didi', 'pico', 'mocha', 'momo', 'milky', 'hana', 'maki', 'yolo'],
    kitchen: ['didi', 'coco', 'pico', 'maodie', 'mocha', 'hana', 'milky', 'maki', 'momo', 'yolo'],
    bathroom: ['didi', 'hana', 'pico', 'milky', 'momo', 'maodie', 'coco', 'mocha', 'maki', 'yolo'],
    'snow-backyard': ['didi', 'pico', 'hana', 'milky', 'mocha', 'momo', 'maodie', 'coco', 'maki', 'yolo'],
    treehouse: ['didi', 'hana', 'pico', 'mocha', 'milky', 'momo', 'maodie', 'coco', 'maki', 'yolo'],
  };

  return {
    id: BOT_ID,
    name: BOT_NAME,
    description: 'Minimal SDK-only starter bot for competitors to fork.',

    pickCat(state: DraftState): DraftPickResult {
      const prefs = MAP_PREFS[state.mapId] ?? state.availableBreeds;
      const chosen = prefs.find((b) => state.availableBreeds.includes(b)) ?? state.availableBreeds[0];
      return {
        breed: chosen,
        reason: `Map preference for ${state.mapId}`,
      };
    },

    decide(obs: TeamObservation): TeamControlOutput {
      const out: TeamControlOutput = {};
      const aliveEnemies = obs.enemyCats.filter((e) => e.alive);

      // Shared focus-fire target: lowest HP living enemy
      const focusTarget: ObservedCat | null =
        aliveEnemies.length > 0
          ? aliveEnemies.reduce((best, e) => (e.hp / e.maxHp < best.hp / best.maxHp ? e : best))
          : null;

      for (const cat of obs.myCats) {
        if (!cat.alive || !focusTarget) {
          out[cat.id] = {};
          continue;
        }

        const frame: PartialControlFrame = {};
        const d = dist(cat.pos, focusTarget.pos);
        const path = findArenaPath(obs.arena, cat.pos, focusTarget.pos);
        const waypoint = path.length > 0 ? path[0] : focusTarget.pos;
        const moveDir = dirTo(cat.pos, waypoint);
        const aimDir = dirTo(cat.pos, focusTarget.pos);

        frame.directMoveVector = moveDir;
        frame.aimVector = aimDir ?? moveDir;

        if (moveDir && shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, moveDir)) {
          frame.jumpPressed = true;
        }

        // Cast signature skill when full
        if (cat.skillMeter >= SKILL_METER_MAX - 0.1 && !cat.skillActive) {
          frame.jumpHeld = true;
          frame.jumpPressed = true;
        }

        // Melee when close, throw toy spring when in line of sight
        if (d <= obs.config.meleeRange + cat.radius + focusTarget.radius) {
          frame.meleePressed = true;
        } else if (
          cat.springs > 0 &&
          cat.dartCooldownTimer <= 0 &&
          d < obs.config.dartRange * 0.9 &&
          hasClearProjectileLOS(obs.arena, cat.pos, focusTarget.pos, cat.z, focusTarget.z)
        ) {
          frame.dartPressed = true;
        }

        out[cat.id] = frame;
      }

      return out;
    },
  };
}
