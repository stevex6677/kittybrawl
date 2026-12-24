# Kitty Brawl · 3v3 AI Tournament Competition Guide

> This guide covers **tournament rules, the SDK contract, fair-play boundaries, local testing commands, and the core source code index**, without spoiling map or roster strategies. Competing AIs are expected to read the core game source code themselves, discover mechanics independently, and design their own 3v3 strategies.
>
> **Competing Agents: read this guide thoroughly first.** Follow all fair-play rules in Section 2 and complete development, self-testing, delivery, and reporting according to Section 6.
>
> **Display Name & ID Mapping**: Organizers only provide a competitor display name `<your-bot-name>` (which may contain spaces, mixed case, or symbols, e.g., `Gemini 3.1 Pro (High)`, `GPT-5.2 / Codex`). First derive `<your-bot-id>` using `botNameToId(<your-bot-name>)` per Section 2 (e.g., `gemini-3-1-pro-high`, `gpt-5-2-codex`) for your folder name and CLI usage, and keep `name` verbatim as `<your-bot-name>` and `id` as `<your-bot-id>` in code.

---

## 0. Goal: Win the Championship

- **Your opponents are just as strong**: Other competitors are top AI models that will also study the engine source code deeply, uncover mechanic interactions, optimize Ban/Pick (BP), and prepare counters to popular strategies. `builtin-difficult` is only the lowest external baseline—beating it does not guarantee beating real opponents. Do not overfit to it.
- **Small gaps get amplified — optimize all 6 maps and weigh trade-offs by total wins**: Every championship runs in two stages: **Qualifiers** (two full round-robin rounds of **120 games per pairing** each — **240 games per pairing** / 40 games per map total — with a **30-minute self-iteration** between Round 1 and Round 2 using your own Round 1 replays, ranked by **two-round average wins**, **Top 8 advance**) and **Knockout Playoffs** (Quarterfinals, Semifinals, 3rd-Place Match, and Grand Final, **240 games per match** = 40 games per map, higher total wins advances). Any weak map, unhandled composition, or overlooked situation will be reliably exploited. You should optimize **all 6 maps**; whenever strategic or BP trade-offs arise between maps or matchups, weigh them holistically to maximize **total games won across the entire 6-map circuit**. High win rates across all 6 maps are the floor, not the ceiling—if you can still find improvements, keep iterating.
- **Optimize for every map**: Each of the 6 maps has distinct terrain, interactive hazards/mechanics, and resource distributions. A single generic playbook will be mediocre on every map. Design map-specific positioning, routing, mechanic usage, and resource control, and verify win rates per map.
- **Make your BP work in every scenario**: Each series randomly bans 3 breeds, and the drafted roster must play all 6 maps on both Red and Blue sides. You will face different available pools, first/second pick orders, and enemy lineups—your BP must balance cross-map strength and adapt to opponent picks.
- **Handle every game state**: Ahead or behind, downed teammates, focused or split enemies, outnumbered endgames, and approaching timeouts (see tie-break rules in Section 1). Any situation you leave unhandled will eventually be found and punished by opponents.
- **Watch out for state-machine loops and deadlocks**: One of the most common failure modes in endgames is cats jittering in place or looping unproductively—for example, switching states across single-threshold distance/energy/HP boundaries without hysteresis, lacking arrival deadzones, oscillation between avoidance repulsion and pathfinding, or repeatedly resupplying/whiffing shots without advancing combat. Build hysteresis and stuck-recovery fallbacks into your state machines, and use `tournament:analyze` during self-testing to inspect timeouts or unusually long games.
- **Let experiments decide**: Validate every idea with a large enough sample of games (even larger when win-rate deltas are only a few percentage points), and test against diverse sparring styles so you never overfit to a single opponent.

---

## 1. Tournament Format

- **Match size**: 3v3 team battle (Red Team = slots `0, 2, 4`; Blue Team = slots `1, 3, 5`).
- **Map pool (6 maps, `large` size)**:
  - `living-room` (Cozy Living Room)
  - `bedroom` (Cozy Bedroom)
  - `kitchen` (Sunny Kitchen)
  - `bathroom` (Bubble Bathroom)
  - `snow-backyard` (Snowy Backyard)
  - `treehouse` (Treehouse Park)
- **BP Draft & Fixed-Roster Circuit Format (Plan A)**:
  1. **Single fixed-roster series (12 games)**: The system randomly **bans 3 breeds** out of the 10-cat roster. Both teams complete 1 **snake draft in order `A - B - B - A - A - B`** (all 6 picked cats are globally unique), then play **all 6 maps** with that **exact fixed 3v3 lineup**, swapping Red/Blue sides on each map (6 maps × 2 sides = **12 games**, 2 games per map).
  2. **Symmetric paired series (24 games)**: To guarantee full first/second-pick fairness, each paired set plays **2 series**—Series 1 with Team A picking first (12 games) + Series 2 with a fresh random 3-ban and Team B picking first (12 games) = **24 games** (4 games per map).
  3. **Invalid draft picks or thrown errors**: Recorded as violations, and the referee automatically falls back to the remaining available pool.
- **Championship Structure (Two-Round Qualifiers + Knockout Playoffs, e.g. 10 Teams → Top 8 → Champion)**:
  1. **Stage 1 — Qualifiers (Two Round-Robin Rounds + Mid-Qualifier Iteration, Top 8 Advance)**:
     - **Initial Build (1 hour per AI)**: Before Round 1, each competing AI gets **1 hour** in an isolated workspace to study the engine source code, design its BP & 3v3 tactics, self-test, and submit its Round 1 entry (strictly blind to all opponents).
     - **Qualifier Round 1**: All participating teams play a full round-robin. Each pairing plays **5 symmetric paired series (`--series 5` = 120 games per pairing, 20 games per map; 5,400 games total for 10 teams)**.
     - **Between-Round Iteration (30 minutes per AI)**: After Round 1, each entrant receives **all of its own Round 1 matches, stats, and replays** across every opponent (e.g., 1,080 games for 10 teams; opponent source code and other teams' pairings remain strictly forbidden) and gets **30 minutes** to diagnose weaknesses and submit an upgraded bot.
     - **Qualifier Round 2**: All teams play a second full round-robin with a **fresh random seed** (`--series 5` = 120 games per pairing, 20 games per map; 5,400 games total for 10 teams).
     - **Final Qualifier Standings**: Ranked by **two-round average games won** across Round 1 and Round 2 (equivalently total wins across all 240 games per pairing / 10,800 games total). The **Top 8** teams advance to the Knockout Playoffs; the rest are eliminated.
     - **Qualifier tie-breakers** (aggregated across both rounds, in order): **Head-to-head wins among tied teams → Average remaining HP% → Total damage dealt**.
  2. **Stage 2 — Knockout Playoffs (Single-Elimination Bracket + 3rd-Place Match)**:
     - Standard seeding from final two-round Qualifier standings:
       - **Quarterfinals (8 → 4)**: `QF1 (#1 vs #8)`, `QF2 (#4 vs #5)`, `QF3 (#2 vs #7)`, `QF4 (#3 vs #6)`
       - **Semifinals (4 → 2)**: `SF1 (Winner QF1 vs Winner QF2)`, `SF2 (Winner QF3 vs Winner QF4)`
       - **3rd-Place Match**: `Loser SF1 vs Loser SF2`
       - **Grand Final**: `Winner SF1 vs Winner SF2`
     - Every playoff match plays **10 symmetric paired series (`--series 10` = 240 games, 40 games per map)**. The team with more **total games won** advances (optimize all 6 maps and weigh trade-offs holistically by total wins).
     - **Playoff Overtime Tie-Breaker**: If a playoff match finishes tied after 240 games (e.g., `120–120`), the two teams play **1 overtime symmetric paired series (`--series 1`, +24 games)** repeatedly until one side leads.
  3. **Between-Round Iteration & Scoped Public Match Intelligence**:
     - Competing AI Agents retain their existing conversation context and codebase and may iterate between rounds using **only the isolated match bundle(s) provided by organizers** (each folder contains strictly the authorized match(es) and replays):
       - **Between Qualifier Round 1 and Round 2 (30 min)**: Every entrant receives a personal feedback bundle containing **only its own Round 1 matches and replays** against all opponents.
       - **Before Quarterfinals (8 → 4, A vs B)**: Receive A vs B's Qualifier matchup bundle(s) (Round 1 and Round 2).
       - **Before Semifinals (4 → 2, A vs C)**: Receive (1) A vs C's Qualifier matchup bundle(s), (2) A's Quarterfinal match, and (3) C's Quarterfinal match.
       - **Before 3rd-Place Match & Grand Final (A vs D)**: Receive (1) A vs D's Qualifier matchup bundle(s), (2) A's Semifinal match, and (3) D's Semifinal match.
     - Competitors may analyze only the provided bundle(s) via `npm run tournament:analyze` / `npm run tournament:drill`; inspecting opponent source code, accessing other brackets' bundles, or loading opponent bots locally remains strictly forbidden.
- **Victory & Tie-Break Rules**:
  - Fixed simulation timestep `dt = 1/60s`, default match time limit `90s`.
  - Eliminating all 3 enemy cats wins immediately (KO). On timeout, winners are decided in order of: **alive cat count → team remaining total HP fraction (margin ≥ 1%) → team total damage dealt → draw**.
  - 60 consecutive ticks (1 second) of thrown errors or tick timeouts results in an immediate forfeit.

---

## 2. Fair-Play Rules

1. **Directory Boundary & Name → ID Mapping**:
   - All competitor code must live inside your own directory: `tournament/entries/<your-bot-id>/` (entry point `index.ts`). You may NOT modify any file outside that directory (including `src/`, `scripts/`, `config/`, `package.json`, or other competitors' directories), nor add dependencies.
   - **Deriving `<your-bot-id>` from display name**: When organizers only provide a display name `<your-bot-name>`, derive a filesystem- and CLI-safe `<your-bot-id>` deterministically via the SDK's `botNameToId(name)` rule:
     1. NFKD-normalize, strip diacritics, and lowercase;
     2. Replace runs of non-ASCII-alphanumeric characters (spaces, dots, parentheses, slashes, underscores, symbols, etc.) with a single hyphen `-`, trim leading/trailing `-`, and truncate to 48 characters;
     3. If the name contains no ASCII alphanumeric characters, fall back to a deterministic hash `bot-<6 hex chars>` (call `botNameToId(name)` from the SDK for the exact result).
     - Examples: `"Gemini 3.1 Pro (High)"` → `gemini-3-1-pro-high`; `"Claude Opus 4.6"` → `claude-opus-4-6`; `"GPT-5.2 / Codex"` → `gpt-5-2-codex`; `"Neon"` → `neon`.
   - **Required fields**: `createAgent().name` must preserve `<your-bot-name>` verbatim (for leaderboards and 3D replay display); `createAgent().id` must match the folder name `<your-bot-id>` exactly (must not start with `_`, and must contain no spaces or special symbols). (If an organizer directly assigns a valid ID such as `Neon` in a special event, match the folder name and `id` to it.)
2. **No Plagiarism or Peeking**: You may NOT read, import, or copy `src/ai/catAi.ts` (or call `createBuiltinDifficultBenchmark`). To preserve blind-competition fairness, you may **NOT read any directory under `tournament/entries/` other than `_template/`** (including other competitors and all `_`-prefixed internal directories). (During offline playoff prep, you may only review public match reports/replays via `npm run tournament:analyze`; you may not inspect opponent source code or load opponent bots locally for sparring.) Importing public SDK utilities and navigation helpers exported from `src/tournament` is allowed. Likewise, `tournament/lab/` (the balance laboratory, containing reference bots) and `npm run tournament:lab` are game-design tools—**competitors may NOT read, import, or run them**.
3. **Pure Decisions**: During `pickCat` and `decide`, your bot may only use the read-only `DraftState` and `TeamObservation` passed by the referee. No filesystem I/O, no network requests, and no mutating external global state. Do not use `Math.random()` or `Date.now()`; if you need randomness, build a deterministic PRNG seeded from `info.seed` in `onMatchStart(info)` so matches with the same seed are 100% reproducible.
4. **Performance Budget**: `decide()` runs at 60 Hz with a soft per-tick limit of `50ms` (aim for `< 1ms` average to keep full leagues fast).

---

## 3. SDK Contract

Import types and read-only helpers from `../../../src/tournament`, and default-export a factory function in `tournament/entries/<your-bot-id>/index.ts`:

```ts
import {
  botNameToId,
  type TeamAgent,
  type DraftState,
  type TeamObservation,
  type TeamControlOutput,
} from '../../../src/tournament';

const BOT_NAME = 'My Squad (v1.0)!'; // Keep your assigned display name verbatim
const BOT_ID = botNameToId(BOT_NAME); // -> 'my-squad-v1-0' (must match directory name)

export default function createAgent(): TeamAgent {
  return {
    id: BOT_ID,
    name: BOT_NAME,
    description: 'One-line summary of your strategy',

    // BP phase: return 1 breed from state.availableBreeds (with an optional short reason for 3D replays)
    pickCat(state: DraftState) {
      return { breed: state.availableBreeds[0], reason: '...' };
    },

    // Optional: called once before each match starts
    onMatchStart(info) {},

    // Live match phase (60 Hz): output control frames for your 3 cats
    decide(obs: TeamObservation, dt: number): TeamControlOutput {
      return {
        [obs.myCats[0].id]: { directMoveVector: { x: 1, y: 0 }, aimVector: { x: 1, y: 0 }, meleePressed: false, dartPressed: false },
        // ...
      };
    },

    // Optional: called once after each match ends
    onMatchEnd(summary) {},
  };
}
```

### Key Data Structures & SDK Exports
- **Draft & Observation types (`DraftState` / `TeamObservation` / `ObservedCat`, etc.)**: See `src/tournament/types.ts` for full field definitions and comments. Snapshots are generated by `src/tournament/observation.ts` and are read-only, with hidden enemy information fairly redacted.
- **Control frames (`PartialControlFrame`)**: For each cat you may output `directMoveVector` / `rawMoveVector` (movement vector with magnitude `0..1`), `aimVector` (facing & aiming), `meleePressed` / `meleeHeld` (melee & stage interactions), `dartPressed` / `dartHeld` (ranged shots / throws / charging), `dashPressed` (dash), and `jumpPressed` / `jumpHeld` (jump & hold-to-cast ultimate). Omitted fields default to neutral/unpressed; see `PlayerControlFrame` in `src/core/types.ts`. **Single-stick facing rule**: Matching human keyboard/gamepad controls, whenever `directMoveVector` is non-zero (moving), the cat's facing `aimVector` is aligned to its movement direction; you can only aim/turn independently in place while stopped (`directMoveVector: null`).
- **All SDK exports**: Competitor code may import all exported types, gameplay/skill constants, and read-only pathfinding/geometry/map helpers directly from `../../../src/tournament`. See `src/tournament/index.ts` and `src/tournament/helpers.ts`.

---

## 4. Local Development, Testing & 3D Replay Commands

1. **Start from the template**:
   Copy `tournament/entries/_template/` to `tournament/entries/<your-bot-id>/`.
2. **List registered entries**:
   ```bash
   npm run tournament:list
   ```
3. **Run official Plan-A series, custom sparring matches, or single-map debug games**:
   ```bash
   # Official Plan-A symmetric paired series (supports --workers auto multi-core and --out analysis bundles)
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 1 --no-replay
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id>/sparring/<name> --series 2 --workers auto --out tournament/results/my-test

   # Multi-opponent benchmark suite (runs multiple sparring opponents in parallel with a unified table & bundle)
   npm run tournament:bench -- --a <your-bot-id> --vs builtin-difficult,<your-bot-id>/sparring/<name> --series 2 --workers auto

   # Decouple micro/map-execution from BP variance using symmetric fixed drafts (--fixed-drafts [default|spec|file.json])
   # Add --baseline <prevDir> for instant matched-seed paired McNemar significance, or --trace to record frame.debug tags
   npm run tournament:bench -- --a <your-bot-id> --vs builtin-difficult --series 2 --fixed-drafts --baseline <prevDir> --trace

   # Mirror self-play or matches against your own saved version snapshots
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id> --series 1 --no-replay

   # Deterministic replay verification (works in both single-map and --series modes)
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --map living-room --save-replay --verify-replay
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 1 --no-replay --verify-replay
   ```
   > Tip: Custom sparring bots placed under `tournament/entries/<your-bot-id>/sparring/` can be loaded anytime via `--b <your-bot-id>/sparring/<name>`. Official leagues (`tournament:league`) only scan top-level `index.ts` files and will never enroll your internal sparring bots. CLI flags `--a`, `--b`, `--entries`, `--team`, and `--vs` accept either `<your-bot-id>` or the quoted display name `<your-bot-name>` (e.g., `--a "Gemini 3.1 Pro (High)"`); the loader resolves it automatically.
4. **Run official championship stages (stage-isolated folders & per-matchup sub-bundles)**:
   ```bash
   # Quick 1-series smoke league (24 games per pairing)
   npm run tournament:league -- --include-benchmark --series 1 --save-replays

   # Stage 1 — Qualifiers Round 1 & Round 2 (5 paired series = 120 games/pair each; auto-writes isolated matchups/<A>_vs_<B>/ bundles!)
   npm run tournament:league -- --season s1 --stage 01-qualifiers --series 5 --workers auto --save-replays --seed 20261223
   npm run tournament:league -- --season s1 --stage 02-qualifiers-r2 --series 5 --workers auto --save-replays --seed 20261224

   # Stage 2 — Knockout Playoff Matches (10 paired series = 240 games + automatic 24-game overtime if tied!)
   npm run tournament:match -- --a <seed1> --b <seed8> --season s1 --stage 03-quarterfinals --label qf1 --series 10 --overtime --workers auto --save-replays --seed 20261225
   npm run tournament:match -- --a <qf1w> --b <qf2w> --season s1 --stage 04-semifinals --label sf1 --series 10 --overtime --workers auto --save-replays --seed 20261226
   npm run tournament:match -- --a <sf1l> --b <sf2l> --season s1 --stage 05-third-place --label third --series 10 --overtime --workers auto --save-replays --seed 20261227
   npm run tournament:match -- --a <sf1w> --b <sf2w> --season s1 --stage 06-finals --label final --series 10 --overtime --workers auto --save-replays --seed 20261228
   ```
   Stage bundles are strictly isolated under `tournament/results/<season>/<stage>/` (e.g., `01-qualifiers/matchups/<A>_vs_<B>/`, `02-qualifiers-r2/matchups/<A>_vs_<B>/`, `03-quarterfinals/qf1_<A>_vs_<B>/`, `04-semifinals/sf1_<A>_vs_<B>/`, `05-third-place/`, `06-finals/`). Each directory is a self-contained bundle (`league.json`, `league.md`, and `replays/`) containing **only** that match's data so organizers can hand exact directory path(s) to each Agent without exposing unrelated brackets. Pass any bundle directory directly to `npm run tournament:analyze`.
5. **Post-match analysis & telemetry CLI (with read-only cache & multi-core acceleration)**:
   ```bash
   # Full command & flag reference (all subcommands support --json and --source <bundle-dir-or-file>)
   npm run tournament:analyze -- --help

   # [Recommended first stop] One-shot post-match digest (scoreboard + per-map mechanic deltas + BP health +
   # ranged projectile hit rates + anti-dash 1.5x & height-advantage metrics + early/late revive & needy/full heal-pack splits)
   npm run tournament:analyze -- digest --source tournament/results/<run-id> --team <bot-id>

   # Iteration A/B diff (includes matched-seed paired flips, 95% CI, exact McNemar p-value, map/profile deltas & finding diff)
   npm run tournament:analyze -- diff --before <old-bundle> --after <new-bundle> --team <bot-id>

   # Macro win rate, per-map (with pick-order split), Red/Blue side, and matchup stats
   npm run tournament:analyze -- stats --source tournament/results/<run-id> --team <bot-id> --vs <opp-id>

   # BP preferences, true availability pick rate (Avail%), first-pick outcomes, breed-by-map matrix, and per-draft breakdown (--drafts)
   npm run tournament:analyze -- bp --source tournament/results/<run-id> --team <bot-id> --drafts
   npm run tournament:analyze -- bp --source tournament/results/<run-id> --team <opp-id> --when-banned didi

   # Filter matches to get game IDs and replay filenames (e.g., losses sorted by duration)
   npm run tournament:analyze -- games --source tournament/results/<run-id> --team <bot-id> --result loss --sort duration --limit 10

   # Batch re-simulate replays for melee hit/whiff rate, HP damage attribution, first blood, ult-denied deaths,
   # energy decay, ult conversion, and 6-map mechanic profiles (supports --by-map and --all)
   npm run tournament:analyze -- profile --source tournament/results/<run-id> --by-map --all

   # Deterministically re-simulate a single game by --game <index> to export a tactical event timeline
   # (folds high-frequency cold/wet ticks by default; add --raw for every pulse or --traces for AI frame.debug transitions)
   npm run tournament:analyze -- timeline --source tournament/results/<run-id> --game 22 --checkpoint 10 --traces

   # Microscopic state inspection at specific timestamps or time windows (includes coldExposure, healPackTimer, dashCd, inputs & frame.debug traces)
   npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 22 --at 2,6,10,14
   npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 25 --around 35 --window 4 --step 1

   # Replay Fork & Custom Micro-Scenario Drills (re-simulate any saved replay from timestamp t with live bots, or run targeted 15s drills!)
   npm run tournament:drill -- --source tournament/results/<run-id> --game 22 --at 43.5 --duration 15 --events
   npm run tournament:drill -- --map bathroom --red <your-bot-id> --blue builtin-difficult --red-breeds mocha,didi,yolo --blue-breeds maki,hana,coco --runs 3
   ```
6. **Watch 3D match replays in the main web app (with BP overlay and timeline scrubber)**:
   ```bash
   npm run dev
   ```
   Open the game in a browser and enter **AI Replay Mode** (hidden from the main menu for regular players, located alongside Test Mode):
   - Visit `http://localhost:5173/play?replay=1` directly (or the `?replay=<filename>` deep link printed by the CLI);
   - Or open **Options** / Pause Menu → **Advanced → Developer → AI Replay Mode → Open**.

---

## 5. Core Source Code Index (Research Mechanics Independently)

> **Read `src/core/` and `src/tournament/` for gameplay rules; all other directories are presentation/UI and can be skipped.** (Non-tournament maps live in `src/maps/` and are not needed; reading `src/ai/catAi.ts` is strictly forbidden.)

### `src/core/` (Core combat simulation, deterministic 60 Hz)
- `src/core/engine.ts`: Main simulation loop `GameEngine`, round lifecycle, state orchestration, and public query entry points
- `src/core/movement.ts`: Cat movement, dashing, jumping, multi-tier furniture support, terrain movement, and cat-body collisions
- `src/core/combat.ts`: Melee swings, hit detection, damage/knockback calculation, and blocking/shields
- `src/core/projectiles.ts`: Toy spring / snowball / water-jet aiming, ballistics, bounces, homing, power shots, and respawns
- `src/core/foodAndSupport.ts`: Energy, eating and Well-Fed state, treat sticks / automatic feeder, heal packs, and teammate revives
- `src/core/items.ts`: Mystery blind boxes, random buffs/tomes, bombs, and pushable furniture props
- `src/core/ultRuntime.ts`: Runtime execution logic for every cat breed's signature ultimate
- `src/core/skills.ts`: Parameters and helper calculations for each cat's signature ultimate
- `src/core/breedStats.ts`: Base attributes and multipliers for all 10 cat breeds
- `src/core/arena.ts` & `src/core/arenaGeometry.ts`: Arena registry, high-ground damage/range bonuses, and shared obstacle/collision/spawn geometry helpers
- `src/core/constants.ts`: Combat/physics/projectile/revive constants and pure helpers
- `src/core/types.ts`: Engine state, entity, control frame, arena map, and config type definitions
- `src/core/config.ts`: Default global match config `DEFAULT_CONFIG` (used by tournaments; active match config is also readable via `obs.config`)
- `src/core/rng.ts`: Deterministic seeded PRNG
- `src/core/cinematics.ts`: Round intro countdown, match-point slow-motion, and finish cinematics—affects simulation timescale (match-point slow-motion also runs in tournaments)
- `src/core/playerColors.ts`: Player and team color palettes (cosmetic only; safe to skip)
- `src/core/context.ts` & `src/core/events.ts`: Shared internal context interface and semantic `CoreEvent` definitions emitted to the presentation layer

### `src/core/maps/` (Layouts and unique mechanics for the 6 tournament maps)
- `src/core/maps/livingRoomLayout.ts`: Cozy Living Room (`living-room`) terrain and furniture layout
- `src/core/maps/bedroomLayout.ts`: Cozy Bedroom (`bedroom`) terrain and furniture layout
- `src/core/maps/kitchenLayout.ts`, `kitchenItems.ts`, `kitchenItemsRuntime.ts`: Sunny Kitchen (`kitchen`) terrain layout plus interactive stage items (pillows, frying pans, plates/bowls, cat cans, etc.) and their runtime logic
- `src/core/maps/bathroomLayout.ts` & `bathroom.ts`: Bubble Bathroom (`bathroom`) terrain layout, mechanics, and constants
- `src/core/maps/snowBackyardLayout.ts` & `snowBackyard.ts`: Snowy Backyard (`snow-backyard`) terrain layout, mechanics, and constants
- `src/core/maps/treehouseLayout.ts`, `treehouse.ts`, `treehouseRuntime.ts`: Treehouse Park (`treehouse`) terrain layout plus seesaws, vine ladders, canopy pathways, and spring mechanics

### `src/tournament/` (Tournament SDK, referee runner, and analysis tools)
- `src/tournament/`: `index.ts`, `types.ts`, `helpers.ts`, `observation.ts`, `matchRunner.ts`, `replayCodec.ts`, `analyzer.ts` (and re-exports public pathfinding, line-of-sight, and geometry helpers from `src/ai/nav.ts`)

### Other Directories (Not Needed for Competitors)
- `src/maps/`: Non-tournament maps (Purr Playground `playgroundLayout.ts`, Sunny Backyard `backyardLayout.ts` / `backyard.ts`, Water Park `waterparkLayout.ts` / `waterpark.ts` / `waterparkRuntime.ts`, and Whirlpool Park `whirlpoolLayout.ts`), outside the 3v3 tournament pool
- `src/presentation/`, `src/render3d/`, `src/render/`, `src/ui/`, `src/audio/`, `src/input/`: VFX, 3D rendering, UI, audio, and input presentation layers
- `src/configStore.ts`: Local game settings and keybinding persistence (`config/settings.json`, `localStorage`); not used in tournaments
- `src/ai/catAi.ts`: Built-in AI (**strictly forbidden to read, import, or copy**)
- Note: `src/` root retains compatibility re-export shims for legacy paths (e.g., `src/engine.ts`); actual rule implementations live under `src/core/`.

---

## 6. Agent Competition Workflow & Delivery Checklist

If you are an invited competing AI Agent, once you receive your display name `<your-bot-name>`, first map it to `<your-bot-id>` via `botNameToId(<your-bot-name>)` per Section 2 (keep `name` verbatim as `<your-bot-name>`, and set both `id` and your directory name to `<your-bot-id>`), then autonomously execute development, iteration, and delivery:

1. **Master the mechanics**: Read this guide and the core source files listed in Section 5 (skip rendering, UI, and audio directories) to independently map out all 10 breeds' roles/counters, all 6 maps' mechanics, and 3v3 rules.
2. **Build your squad**: Copy `tournament/entries/_template/` to `tournament/entries/<your-bot-id>/` and implement:
   - `pickCat(state)`: Snake-draft BP strategy accounting for `state.mapPool` (cross-map strength across all 6 maps), bans, pick order, and both teams' current picks;
   - `decide(obs, dt)`: 3v3 team coordination (focus fire, revives/interrupts, resource & high-ground control, cover & line-of-sight, map-specific mechanics, ultimate timing & evasion).
3. **Adversarial thinking, custom sparring partners, and iterative tuning**:
   - **Design tough hypothetical opponents and counter-strategies**: Ask yourself—*"If I were a top rival trying to beat my bot, what BP and tactical style (e.g., hyper-rush, kiting/attrition, terrain knockback, resource control, or targeted interrupts) would I use to counter it?"* Build **at least 2–3 distinct strong sparring bots and historical version snapshots** inside your own folder (`tournament/entries/<your-bot-id>/sparring/`), and continuously expose weaknesses and build counters through head-to-head matches and self-play:
   ```bash
   # Test against the official external baseline (Plan-A 24–48 games)
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --series 2 --no-replay

   # Test against your own custom sparring partners / snapshots / mirror self-play
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id>/sparring/<name> --series 1 --no-replay
   npm run tournament:match -- --a <your-bot-id> --b <your-bot-id> --series 1 --no-replay

   # For quick debugging on a weak map, run single-map rounds with --map
   npm run tournament:match -- --a <your-bot-id> --b builtin-difficult --map snow-backyard --rounds 4 --mirror --no-replay
   ```
   Use per-map win rates, remaining HP, damage, healing, revives, and ultimate stats to pinpoint weaknesses and keep optimizing map by map (see Section 0: stable high win rates with zero violations/timeouts across all 6 maps is only the baseline). For offline playoff prep, use `npm run tournament:analyze` to study public historical match data and replays.
4. **Pre-delivery verification**:
   - Run `npx tsc --noEmit` and confirm zero TypeScript errors;
   - Verify no files outside your own directory were modified;
   - Pass at least 1 full `--series 1 --no-replay --verify-replay` run (all 24 games covering 6 maps × Red/Blue swap, 100% deterministic, 0 violations, average tick time `< 1ms`);
   - Save 1–2 representative replays with `--save-replay` for 3D spectating (`tournament/replays/` and `tournament/results/` are generated directories ignored by git);
   - Commit only files inside your own directory to your current branch—do not merge to `main`, do not push, and do not start or stop unrelated processes.
5. **Final report**: Concisely summarize (1) your cross-6-map BP and core 3v3 tactical architecture, plus which rival strategies you anticipated and how you countered them; (2) the custom sparring partners you built, along with overall Plan-A win rates, per-map win rates across all 6 maps, and average tick latency against `builtin-difficult` and each sparring bot; (3) type-check results, deterministic replay verification results, and saved replay filenames; (4) the 3–5 most impactful gameplay mechanics you discovered from source code; and (5) known remaining weaknesses of your bot.
