# Balance Laboratory (`tournament/lab`)

Built to answer questions like: **After changing a rule, how will strong teams play? Will matches actually be exciting to watch?**

It runs bulk 3v3 simulations (multi-threaded, ~60 games/sec by default), tracks win rates and spectacle metrics, compares against older git revisions of the game, and can automatically search for optimal strategies under the current rules.

> This is a game-design tool, not a competitor tool. Per `COMPETITION_GUIDE.md`, tournament bots may NOT read, import, or run code in this directory.

## Quick Start

```bash
# Compare rule changes: rush on main vs. map-control on the working tree, plus head-to-head win rate on current code
npm run tournament:lab -- show rush@main feast feast,rush

# Head-to-head duel between two bots, showing Team A's win rate on each map
npm run tournament:lab -- duel feast builtin-difficult

# Test a numeric tweak: same strategy with 8s vs. 6s blind-box buff duration (no code edits)
npm run tournament:lab -- show feast feast+tomeBuffDuration=6

# Override a setting across all scenarios, only on 2 maps, 20 games per map
npm run tournament:lab -- show rush feast --set energyDrainMinutes=1 --maps kitchen,bedroom --games 20

# Automatically search for the strongest strategy under current rules and save it as a reusable bot
npm run tournament:lab -- search --vs rush,feast --out tournament/lab/strategies/my-best.json
npm run tournament:lab -- duel tournament/lab/strategies/my-best.json feast
```

Run `npm run tournament:lab -- --help` to see all options.

## Scenario Syntax (`show`)

| Syntax | Meaning |
|---|---|
| `feast` | Mirror match: `feast` vs. `feast`, showing what matches look like under that playstyle |
| `feast,rush` | `feast` vs. `rush`; the `A win` column is `feast`'s score (side-swapped pairs cancel roster/spawn luck) |
| `rush@HEAD`, `rush@main`, `rush@472760a` | Run against a specific git revision of the game. **Only the game itself changes** (`src/` and `config/`); bots and metrics always come from the working tree so you can directly compare the same playstyle across old vs. new rules. Note that `@HEAD` is the latest commit and excludes uncommitted changes |
| `feast+tomeBuffDuration=6` | Override a game setting for this scenario only; chain multiple `+key=value` overrides as needed |

Modifiers compose freely: `feast,rush@main+tomeDropChancePct=75`.

Setting keys match `GameConfig` fields in `src/core/types.ts`; typos fail fast with an error.
`--set` applies to all scenarios, and per-scenario `+key=value` overrides take precedence.
Hardcoded constants in `src/core/` (such as Well-Fed threshold or revive duration in `src/core/constants.ts`) cannot be overridden this way—edit the code directly and compare against `@<old-rev>`.

## Bots

| Name | Description |
|---|---|
| `rush` | Pure rush playstyle: charges straight in with springs and melee, ignoring map objectives (equivalent to the strongest 2026-12-20 league bot `ds`) |
| `feast` | Map-control playstyle tuned for current rules: opens boxes, eats treats, picks up stage items, and revives teammates, using the exact same combat micro as `rush` |
| `builtin-difficult` | The game's built-in Difficult AI |
| `_template`, `<bot-id>`, `<bot-id>/sparring/<name>` | Tournament entry bots under `tournament/entries/` |
| `xxx.json` | A strategy file saved by `search --out` |

`rush`, `feast`, and JSON strategies all use the same parameterized bot in `strategyBot.ts` with different weights (see comments on the `Strategy` interface).
Combat micro comes from `brawlCore.ts`, so differences between them reflect **what they choose to prioritize**, not better micro execution.

## Table Columns

| Column | Meaning |
|---|---|
| `A win` | Team A's score (win = 1, draw = 0.5); shown only for `A,B` scenarios |
| `dur(med)` | Median match duration |
| `actions` | Map interactions per game: boxes opened + props knocked + meals + item pickups + heals + revives |
| `boxes` | Mystery blind boxes opened per game |
| `earlyMeals` | Meals taken within the first 10 seconds |
| `ults` | Ultimates cast per game |
| `one-ball` | Share of time all living cats are clumped together (lower means less chaotic dogpile) |
| `melee dmg` | Share of total damage dealt by melee |
| `lead chg` | Team HP lead changes per game |
| `comeback` | Fraction of games won by the team that lost the first cat |

Customize columns with `--cols`, e.g. `--cols win,dur,revives,wellFedShare,dmg.ranged,act.eat`:

- Any numeric field in `SpectacleMetrics` (`metrics.ts`) is supported, such as `firstHitSec`, `skirmishes`, `suspense`, `mapCoverage`, `hungryShare`, `zoomiesShare`, `kos`, `revives`, `meals`, `feederMeals`, and `items`.
- `dmg.<melee|ranged|ult|item|world>` gives damage share by category.
- `act.<melee|ranged|ult|eat|heal|revive|item|travel>` gives time share per activity.
- `games`, `firstHit`, and `timeouts` are also available.

Pass `--json <file>` to dump all aggregate stats plus per-game details for further analysis.

## Strategy Search (`search`)

`search` runs a **double-oracle** loop:

1. Start from the initial bot pool given by `--vs` (default: `rush`).
2. Use the cross-entropy method to find parameters that best counter the current equilibrium mixture (best response).
3. Add it to the pool, recompute the Nash equilibrium, and repeat for `--rounds` rounds.
4. Print the payoff matrix, the equilibrium mixture (which strategies strong teams actually play and in what proportions), and match spectacle under that equilibrium.

With default settings, each round runs ~17k games (~15 minutes for 6 maps × 3 rounds, depending on hardware).
Start with a small budget like `--maps living-room,kitchen --rounds 1 --generations 3` to smoke-test.

`--out` saves the highest-weight strategy from the final equilibrium. If the equilibrium is still dominated by an initial bot (e.g., `feast` at 100%), no stronger counter was found and the command will tell you.
To promote a found strategy into the official `feast` preset, copy the JSON weights into `FEAST` in `strategyBot.ts`.

## Saving Replays

`--replays N` saves the first `N` games per map for each scenario into `tournament/replays/`. Run `npm run dev` and open `/?replay=<filename>` to watch them in 3D.

Notes:

- Replays are only saved for working-tree scenarios (the in-browser player runs current code).
- About 2.5% of replays can diverge in the browser due to 1-ULP trig differences between Node and Chrome. Before sharing a replay, verify in the browser that final HP matches.

## Notes

- **Random rosters** (no BP): each game assigns 3 random cats to each team (side-swapped pairs share the same rosters). This isolates playstyle rather than drafting.
- **Maps**: defaults to the 6 tournament maps; `--maps` accepts any comma-separated arena IDs.
- **Deterministic seeds**: the same command reproduces identical results; pass `--seed` for a fresh sample.
- **Game config source**: matches official tournaments by using `DEFAULT_CONFIG` from `src/core/config.ts` (`@<rev>` uses that revision's `DEFAULT_CONFIG`). `config/settings.json` only affects regular play (in-game menu edits save there); `tournament:match` / `tournament:league` warn when it diverges from `DEFAULT_CONFIG`.
- **Cross-version compatibility**: when new rules add constants needed by lab bots, read them in `rules.ts` with fallback defaults for older revisions so `@<old-rev>` continues to run. Lab code also imports through legacy root shims like `src/engine.ts` for compatibility with pre-refactor commits.
- **Built-in AI**: `builtin-difficult` is seeded by the match seed, so repeated runs produce identical outcomes.

## Per-Frame Regression Verification Across Refactors

For refactors or any change that should not alter match outcomes, verify bit-for-bit determinism frame-by-frame:

```bash
# 1. Before your change: record a set of replays (e.g., via show ... --replays N), move them outside the repo, and record a baseline trace
npm run verify:replays -- --record /tmp/my-baseline

# 2. After each change: compare every frame and report the first divergence if any
npm run verify:replays -- --verify /tmp/my-baseline
```

If your change intentionally alters gameplay outcomes, remember to bump `RULES_VERSION` in `src/core/constants.ts`.

## Files

| File | Purpose |
|---|---|
| `cli.mjs` | CLI entry point |
| `pool.mjs` | Bundling (esbuild, supporting any git revision), worker-thread scheduling, `duel` / `mirror` execution, and aggregation |
| `search.mjs` | Best-response search, Nash equilibrium solver, and equilibrium rollout |
| `sim.ts` | Runs a single match inside a worker and collects metrics |
| `metrics.ts` | Spectacle metrics (observes engine state each tick without modifying game code) |
| `strategyBot.ts` | Parameterized strategy bot plus the `RUSH` and `FEAST` presets |
| `brawlCore.ts`, `draft.ts` | Shared combat micro and drafting (derived from `ds`) |
| `rules.ts` | Engine constants used by bots and metrics (with legacy-version fallbacks) |

`tournament/entries/_lab/{rush,feast}.ts` wrap both presets as tournament entries (`_`-prefixed so leagues skip them automatically), allowing single matches and replays via `npm run tournament:match -- --a _lab/feast --b _lab/rush`.
