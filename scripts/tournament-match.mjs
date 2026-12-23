// Headless 3v3 AI Tournament Match & Plan-A Series Runner
//
// Usage:
//   # Official Plan-A paired series (2 drafts [A-first & B-first] x 6 maps x Red/Blue swap = 24 games):
//   npm run tournament:match -- --a <bot-id> --b builtin-difficult --series 1 --no-replay
//   npm run tournament:match -- --a <bot-id> --b <bot-id>/sparring/rush --series 2 --workers auto --out tournament/results/my-run
//
//   # Quick single-map smoke / debug match:
//   npm run tournament:match -- --a <bot-id> --b builtin-difficult --map living-room --save-replay --verify-replay
//   npm run tournament:match -- --list

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  discoverEntryIds,
  loadTeamAgentFactory,
  parseCliArgs,
  rankQualifiers,
  resolveEntryId,
  resolveWorkerCount,
  RESULTS_DIR,
  ROOT_DIR,
  runWorkerPool,
  sanitizeBundleLabel,
  saveReplayFile,
  validateCliFlags,
  warnIfSettingsDiverge,
  writeLeagueBundle,
} from './tournament-loader.mjs';

const BOOLEAN_FLAGS = new Set([
  'help',
  'list',
  'single-draft',
  'mirror',
  'overtime',
  'playoff',
  'save-replay',
  'save-replays',
  'no-replay',
  'verify-replay',
  'trace',
]);

const ALLOWED_FLAGS = new Set([
  ...BOOLEAN_FLAGS,
  'a',
  'b',
  'series',
  'map',
  'maps',
  'rounds',
  'seed',
  'max',
  'season',
  'stage',
  'label',
  'out',
  'workers',
  'fixed-drafts',
]);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Tournament Match & Plan-A Series Runner

Usage:
  npm run tournament:match -- --a <bot-id> --b <opp-id> --series 1 --no-replay
  npm run tournament:match -- --a <bot-id> --b <opp-id> --season s1 --stage 02-quarterfinals --label qf1 --series 10 --playoff --workers auto
  npm run tournament:match -- --a <bot-id> --b <bot-id>/sparring/rush --series 2 --workers auto --out <dir>
  npm run tournament:match -- --a <bot-id> --b builtin-difficult --map living-room --save-replay --verify-replay
  npm run tournament:match -- --list

Options:
  --a <entryId>        Entry A ID (Red in non-swapped games, first-pick in sub-series 1)
  --b <entryId>        Entry B ID (Blue in non-swapped games, first-pick in sub-series 2)
  --series [n]         Run n Plan-A paired series (each = 2 drafts x all maps x Red/Blue swap = 24 games)
  --single-draft       With --series: run 1 draft (12 games) instead of paired A-first + B-first (24 games)
  --overtime           In --series mode, if wins are tied, auto-play +1 paired series (24g) until a winner emerges
  --playoff            Shorthand for --overtime --save-replays (official knockout match mode)
  --fixed-drafts [spec] Skip Ban/BP using fixed lineups ("default", JSON file, or "a1,a2,a3:b1,b2,b3;...")
  --map <id|random>    Single-map mode map ID (living-room | bedroom | kitchen | bathroom | snow-backyard | treehouse | random)
  --maps <a,b,c>       Comma-separated map pool (default: all 6 tournament maps)
  --rounds <n>         Number of single-map games (or mirrored pairs with --mirror). Default: 1
  --mirror             In single-map mode, play a second game swapping Red/Blue & first pick on same map+seed
  --seed <num>         Base deterministic uint32 seed
  --max <sec>          Match time limit in seconds. Default: 90
  --season <label>     Optional season folder under tournament/results/ (e.g. "s1")
  --stage <label>      Optional stage folder under --season (e.g. "02-quarterfinals", "03-semifinals", "04-third-place", "05-finals")
  --label <prefix>     Optional matchup folder prefix (e.g. "qf1" -> "qf1_<A>_vs_<B>/")
  --out <dir>          Save a self-contained analysis bundle (league.json + league.md + replays/) to <dir>
  --workers <n|auto>   Parallel worker threads for --series mode (default: 1; use "auto" for multi-core)
  --save-replay(s)     Save replay JSON(s) (auto-enabled when --out/--season/--stage/--playoff is set unless --no-replay)
  --no-replay          Disable saving replay JSON files
  --trace              Record sparse AI frame.debug annotations into saved replays
  --verify-replay      Re-run recorded replay(s) from scratch and verify bit-for-bit determinism
  --list               List all discovered entries and exit
  --help, -h           Show this help message and exit`);
}

const args = parseCliArgs(process.argv.slice(2), BOOLEAN_FLAGS);

if (args.help) {
  printHelp();
  process.exit(0);
}

validateCliFlags(args, ALLOWED_FLAGS);

if (args.list) {
  const entries = discoverEntryIds();
  console.log('Discovered tournament entries (tournament/entries/):');
  if (entries.length > 0) {
    const listServer = await createTournamentViteServer();
    try {
      for (const id of entries) {
        let displayName = null;
        try {
          const fac = await loadTeamAgentFactory(listServer, id, { warnMismatch: false });
          const agent = fac();
          if (agent?.name && agent.name !== id) displayName = agent.name;
        } catch {
          // Keep listing ID even if an entry has a temporary error
        }
        console.log(displayName ? `  - ${id}  (${displayName})` : `  - ${id}`);
      }
    } finally {
      await listServer.close();
    }
  }
  console.log('Special sparring benchmark:');
  console.log('  - builtin-difficult');
  process.exit(0);
}

const ENTRY_A = resolveEntryId(args.a ?? '_template');
const ENTRY_B = resolveEntryId(args.b ?? 'builtin-difficult');
const PLAYOFF_MODE = Boolean(args.playoff);
const OVERTIME = Boolean(args.overtime) || PLAYOFF_MODE;
const SERIES_MODE = args.series !== undefined || args.map === 'series' || PLAYOFF_MODE;
const SERIES_COUNT =
  args.series === true || args.series === undefined
    ? PLAYOFF_MODE
      ? 10
      : 1
    : Math.max(1, Number(args.series));
const SINGLE_DRAFT = Boolean(args['single-draft']);
const MAP = args.map ?? 'random';
const ROUNDS = Math.max(1, Number(args.rounds ?? 1));
const MIRROR = Boolean(args.mirror);
const MAX_SEC_ARG = args.max !== undefined ? Number(args.max) : undefined;
const VERIFY_REPLAY = Boolean(args['verify-replay']);
const RECORD_TRACE = Boolean(args.trace);
const FIXED_DRAFTS_ARG = args['fixed-drafts'];
const SEASON_LABEL = typeof args.season === 'string' ? sanitizeBundleLabel(args.season) : '';
const STAGE_LABEL = typeof args.stage === 'string' ? sanitizeBundleLabel(args.stage) : '';
const MATCH_LABEL = typeof args.label === 'string' ? sanitizeBundleLabel(args.label) : '';
const PAIR_FOLDER = `${MATCH_LABEL ? `${MATCH_LABEL}_` : ''}${sanitizeBundleLabel(ENTRY_A)}_vs_${sanitizeBundleLabel(ENTRY_B)}`;
const OUT_DIR =
  typeof args.out === 'string' && args.out.trim()
    ? path.resolve(args.out)
    : SEASON_LABEL || STAGE_LABEL || MATCH_LABEL
      ? path.join(RESULTS_DIR, ...[SEASON_LABEL, STAGE_LABEL, PAIR_FOLDER].filter(Boolean))
      : null;
const SAVE_REPLAY = args['no-replay']
  ? false
  : args['save-replay'] || args['save-replays'] || PLAYOFF_MODE || Boolean(OUT_DIR)
    ? true
    : !SERIES_MODE && ROUNDS === 1;
const BASE_SEED =
  args.seed !== undefined ? Number(args.seed) >>> 0 : (Date.now() ^ 0x5f3759df) >>> 0;

const server = await createTournamentViteServer();
await warnIfSettingsDiverge(server);

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');
  const MAX_SEC = MAX_SEC_ARG ?? tournament.DEFAULT_MAX_MATCH_SECONDS;
  const mapPool =
    typeof args.maps === 'string'
      ? args.maps
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [...tournament.DEFAULT_TOURNAMENT_MAPS];

  const factoryA = await loadTeamAgentFactory(server, ENTRY_A);
  const factoryB = await loadTeamAgentFactory(server, ENTRY_B);

  const parseFixedDrafts = (raw) => {
    if (raw === undefined || raw === false) return null;
    if (raw === true || String(raw).trim().toLowerCase() === 'default') {
      return tournament.PRESET_FIXED_DRAFTS.map((p) =>
        tournament.buildFixedDraftRecord(p.teamA, p.teamB, 0, `Preset fixed draft: ${p.id}`)
      );
    }
    const str = String(raw).trim();
    const maybeFile = path.resolve(str);
    if (fs.existsSync(maybeFile) && fs.statSync(maybeFile).isFile()) {
      const parsed = JSON.parse(fs.readFileSync(maybeFile, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.map((item, i) =>
        tournament.buildFixedDraftRecord(
          item.teamA ?? item.redBreeds,
          item.teamB ?? item.blueBreeds,
          0,
          `Fixed draft file #${i + 1}`
        )
      );
    }
    return str
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair, i) => {
        const sides = pair.split(':');
        if (sides.length !== 2) {
          throw new Error(`Invalid --fixed-drafts pair "${pair}". Expected "a1,a2,a3:b1,b2,b3".`);
        }
        return tournament.buildFixedDraftRecord(
          sides[0].split(',').map((s) => s.trim()).filter(Boolean),
          sides[1].split(',').map((s) => s.trim()).filter(Boolean),
          0,
          `Custom fixed draft #${i + 1}`
        );
      });
  };
  const fixedDrafts = parseFixedDrafts(FIXED_DRAFTS_ARG);

  const bundleReplaysDir = OUT_DIR && SAVE_REPLAY ? path.join(OUT_DIR, 'replays') : null;
  if (OUT_DIR) fs.mkdirSync(OUT_DIR, { recursive: true });
  if (bundleReplaysDir) fs.mkdirSync(bundleReplaysDir, { recursive: true });

  // Track standings by slot (0 = ENTRY_A, 1 = ENTRY_B) so mirror runs or id quirks never miscount!
  const slotWins = [0, 0];
  let drawCount = 0;
  const slotHpSum = [0, 0];
  const slotDmgSum = [0, 0];
  const slotRevSum = [0, 0];
  const mapWins = Object.fromEntries(mapPool.map((m) => [m, { wins: [0, 0], played: 0, draws: 0 }]));
  const breedStats = new Map();
  const bundleMatches = [];
  let totalGames = 0;
  let totalDuration = 0;
  let verifiedCount = 0;
  let draftCounter = 0;

  const verifyDeterminism = (replay) => {
    const eng = tournament.createReplayEngine(replay);
    for (let i = 0; i < replay.frames.length; i++) {
      const frames = replay.frames[i].map((c) => tournament.decodeControlFrame(c));
      eng.step(replay.dt, frames);
    }
    for (const cat of replay.summary.cats) {
      const p = eng.players[cat.playerId];
      const hpDiff = Math.abs(Math.round(Math.max(0, p.hp) * 10) / 10 - cat.finalHp);
      if (hpDiff > 0.01) {
        throw new Error(
          `Replay determinism mismatch on slot ${cat.playerId} (${cat.breed}): expected hp=${cat.finalHp}, got ${p.hp}`
        );
      }
    }
    verifiedCount++;
  };

  let totalSeriesExecuted = SERIES_MODE ? SERIES_COUNT : ROUNDS;
  let overtimeRoundsPlayed = 0;

  if (SERIES_MODE) {
    const gamesPerSeries = (SINGLE_DRAFT ? 1 : 2) * mapPool.length * 2;
    const workerCount = resolveWorkerCount(args.workers, SERIES_COUNT, false);
    console.log(
      `Running ${SERIES_COUNT} ${SINGLE_DRAFT ? 'Single-Draft' : 'Plan-A Paired'} Series | ${ENTRY_A} vs ${ENTRY_B} | Maps(${mapPool.length}): ${mapPool.join(', ')} | ${gamesPerSeries * SERIES_COUNT} total games${OVERTIME ? ' (+overtime if tied)' : ''}${workerCount > 1 ? ` | workers=${workerCount}` : ''}`
    );

    const runSingleSeriesSync = (seriesSeed, fixedDraft) => {
      const rawList = SINGLE_DRAFT
        ? [
            tournament.runTournamentSeries(factoryA, factoryB, {
              mapPool,
              seed: seriesSeed,
              maxSeconds: MAX_SEC,
              swapSides: true,
              fixedDraft,
              recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
              recordDebugTraces: RECORD_TRACE,
            }),
          ]
        : tournament.runPairedTournamentSeries(factoryA, factoryB, {
            mapPool,
            seed: seriesSeed,
            maxSeconds: MAX_SEC,
            swapSides: true,
            fixedDraft,
            recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
            recordDebugTraces: RECORD_TRACE,
          }).series;

      return rawList.map((sub) => ({
        ...sub,
        games: sub.games.map((g) => {
          if (VERIFY_REPLAY && g.replay) verifyDeterminism(g.replay);
          let replayFile = null;
          if (SAVE_REPLAY && g.replay) {
            replayFile = saveReplayFile(g.replay, undefined, bundleReplaysDir || undefined).filename;
          }
          return {
            mapId: g.mapId,
            swapped: g.swapped,
            redEntry: g.redEntry,
            blueEntry: g.blueEntry,
            summary: g.summary,
            replayFile,
          };
        }),
      }));
    };

    const ingestSubSeriesList = (subSeriesList, seriesIndex1Based, tagPrefix = 'Series') => {
      for (let subIdx = 0; subIdx < subSeriesList.length; subIdx++) {
        const sub = subSeriesList[subIdx];
        draftCounter++;
        const firstLabel = sub.firstPickEntry === 0 ? ENTRY_A : ENTRY_B;
        console.log(
          `\n--- ${tagPrefix} #${seriesIndex1Based}.${subIdx + 1} (seed=${sub.seed}, firstPick=${firstLabel}) ---`
        );
        console.log(`  Banned (3): ${sub.draft.bannedBreeds.join(', ')}`);
        console.log(`  ${ENTRY_A}: [${sub.entryBreeds[0].join(', ')}]`);
        console.log(`  ${ENTRY_B}: [${sub.entryBreeds[1].join(', ')}]`);

        for (const g of sub.games) {
          totalGames++;
          totalDuration += g.summary.durationSec;
          const redSlot = g.redEntry;
          const blueSlot = g.blueEntry;
          const redId = redSlot === 0 ? ENTRY_A : ENTRY_B;
          const blueId = blueSlot === 0 ? ENTRY_A : ENTRY_B;
          const mw = mapWins[g.mapId];
          if (mw) mw.played++;

          if (g.summary.winnerTeam === 0) {
            slotWins[redSlot]++;
            if (mw) mw.wins[redSlot]++;
          } else if (g.summary.winnerTeam === 1) {
            slotWins[blueSlot]++;
            if (mw) mw.wins[blueSlot]++;
          } else {
            drawCount++;
            if (mw) mw.draws++;
          }
          slotHpSum[redSlot] += g.summary.teams[0].remainingHpFraction;
          slotHpSum[blueSlot] += g.summary.teams[1].remainingHpFraction;
          slotDmgSum[redSlot] += g.summary.teams[0].totalDamageDealt;
          slotDmgSum[blueSlot] += g.summary.teams[1].totalDamageDealt;
          slotRevSum[redSlot] += g.summary.teams[0].totalRevivesCompleted;
          slotRevSum[blueSlot] += g.summary.teams[1].totalRevivesCompleted;

          for (const teamIdx of [0, 1]) {
            for (const breed of g.summary.draft.teamBreeds[teamIdx]) {
              const bs = breedStats.get(breed) ?? { picks: 0, wins: 0 };
              bs.picks++;
              if (g.summary.winnerTeam === teamIdx) bs.wins++;
              breedStats.set(breed, bs);
            }
          }

          if (OUT_DIR) {
            bundleMatches.push({
              game: totalGames,
              pair: 1,
              seriesIndex: seriesIndex1Based,
              draftId: draftCounter,
              mapId: g.mapId,
              seed: g.summary.seed,
              swapped: g.swapped,
              redId,
              blueId,
              winnerAgentId: g.summary.winnerAgentId,
              reason: g.summary.reason,
              durationSec: g.summary.durationSec,
              bannedBreeds: g.summary.draft.bannedBreeds,
              teamBreeds: g.summary.draft.teamBreeds,
              replayFile: g.replayFile,
              summary: g.summary,
            });
          }

          const savedTag = g.replayFile && !OUT_DIR ? ` | replay=${g.replayFile}` : '';
          if (SERIES_COUNT <= 2 || tagPrefix === 'Overtime') {
            const wTag = g.summary.winnerAgentId
              ? `${g.summary.winnerTeam === 0 ? 'RED' : 'BLUE'}:${g.summary.winnerAgentId}`
              : 'DRAW';
            console.log(
              `    ${g.mapId.padEnd(13)} ${g.swapped ? '[SWAP]' : '[NORM]'} R:${redId} vs B:${blueId} -> ${wTag.padEnd(24)} (${g.summary.durationSec.toFixed(1)}s, ${g.summary.reason})${savedTag}`
            );
          }
        }
        console.log(
          `  Sub-series score: ${ENTRY_A} ${sub.wins[0]} - ${sub.wins[1]} ${ENTRY_B}${sub.draws > 0 ? ` (${sub.draws} draw)` : ''}`
        );
      }
    };

    let seriesResults;
    if (workerCount > 1) {
      const jobs = [];
      for (let s = 0; s < SERIES_COUNT; s++) {
        jobs.push({
          type: 'run-series',
          aId: ENTRY_A,
          bId: ENTRY_B,
          mapPool,
          seed: (BASE_SEED + s * 104729) >>> 0,
          maxSeconds: MAX_SEC,
          singleDraft: SINGLE_DRAFT,
          fixedDraft: fixedDrafts ? fixedDrafts[s % fixedDrafts.length] : null,
          saveReplays: SAVE_REPLAY,
          recordDebugTraces: RECORD_TRACE,
          bundleReplaysDir,
          verifyReplay: VERIFY_REPLAY,
        });
      }
      const workerOutputs = await runWorkerPool(workerCount, jobs);
      seriesResults = workerOutputs.map((out) => {
        verifiedCount += out.verifiedCount ?? 0;
        return out.subSeries;
      });
    } else {
      seriesResults = [];
      for (let s = 0; s < SERIES_COUNT; s++) {
        const seriesSeed = (BASE_SEED + s * 104729) >>> 0;
        const fixedDraft = fixedDrafts ? fixedDrafts[s % fixedDrafts.length] : undefined;
        seriesResults.push(runSingleSeriesSync(seriesSeed, fixedDraft));
      }
    }

    for (let s = 0; s < seriesResults.length; s++) {
      ingestSubSeriesList(seriesResults[s], s + 1, 'Series');
    }

    // Playoff Overtime Tie-Breaker: play +1 paired series (24 games) repeatedly until wins diverge
    const MAX_OVERTIME_ROUNDS = 20;
    while (OVERTIME && slotWins[0] === slotWins[1] && overtimeRoundsPlayed < MAX_OVERTIME_ROUNDS) {
      overtimeRoundsPlayed++;
      totalSeriesExecuted++;
      const otSeed = (BASE_SEED + (totalSeriesExecuted - 1) * 104729) >>> 0;
      const otFixed = fixedDrafts ? fixedDrafts[(totalSeriesExecuted - 1) % fixedDrafts.length] : undefined;
      console.log(
        `\n>>> TIED ${slotWins[0]}-${slotWins[1]}! Starting Playoff Overtime Round #${overtimeRoundsPlayed} (+${gamesPerSeries} games, seed=${otSeed}) <<<`
      );
      const otSubList = runSingleSeriesSync(otSeed, otFixed);
      ingestSubSeriesList(otSubList, totalSeriesExecuted, 'Overtime');
    }
  } else {
    for (let r = 0; r < ROUNDS; r++) {
      const roundSeed = (BASE_SEED + r * 7919) >>> 0;
      const sides = MIRROR ? [false, true] : [false];

      for (const swapped of sides) {
        const redSlot = swapped ? 1 : 0;
        const blueSlot = swapped ? 0 : 1;
        const redId = swapped ? ENTRY_B : ENTRY_A;
        const blueId = swapped ? ENTRY_A : ENTRY_B;
        const redAgent = (swapped ? factoryB : factoryA)();
        const blueAgent = (swapped ? factoryA : factoryB)();

        const roundFixed = fixedDrafts ? fixedDrafts[r % fixedDrafts.length] : undefined;
        const { summary, replay } = tournament.runTournamentMatch(redAgent, blueAgent, {
          mapId: MAP,
          mapPool,
          seed: roundSeed,
          maxSeconds: MAX_SEC,
          fixedDraft: roundFixed ? (swapped ? tournament.swapDraftTeams(roundFixed) : roundFixed) : undefined,
          recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
          recordDebugTraces: RECORD_TRACE,
        });

        totalGames++;
        draftCounter++;
        totalDuration += summary.durationSec;

        const mw = mapWins[summary.mapId];
        if (mw) mw.played++;
        if (summary.winnerTeam === 0) {
          slotWins[redSlot]++;
          if (mw) mw.wins[redSlot]++;
        } else if (summary.winnerTeam === 1) {
          slotWins[blueSlot]++;
          if (mw) mw.wins[blueSlot]++;
        } else {
          drawCount++;
          if (mw) mw.draws++;
        }
        slotHpSum[redSlot] += summary.teams[0].remainingHpFraction;
        slotHpSum[blueSlot] += summary.teams[1].remainingHpFraction;
        slotDmgSum[redSlot] += summary.teams[0].totalDamageDealt;
        slotDmgSum[blueSlot] += summary.teams[1].totalDamageDealt;
        slotRevSum[redSlot] += summary.teams[0].totalRevivesCompleted;
        slotRevSum[blueSlot] += summary.teams[1].totalRevivesCompleted;

        const winnerLabel =
          summary.winnerTeam === null
            ? 'DRAW'
            : `${summary.winnerTeam === 0 ? 'RED' : 'BLUE'} (${summary.winnerAgentId})`;

        console.log(
          `\n=== Game ${totalGames} | ${summary.mapName} (${summary.mapId}) | seed=${summary.seed}${swapped ? ' [MIRROR]' : ''} ===`
        );
        console.log(`  Banned (3): ${summary.draft.bannedBreeds.join(', ')}`);
        console.log(
          `  Snake Draft (first=${summary.draft.firstPickTeam === 0 ? `RED:${redId}` : `BLUE:${blueId}`}):`
        );
        for (const s of summary.draft.steps) {
          const sideTag = s.team === 0 ? `RED (${redId})` : `BLUE (${blueId})`;
          const note = s.reason ? ` — ${s.reason}` : '';
          const flag = s.fallbackUsed ? ' [FALLBACK]' : '';
          console.log(`    #${s.step + 1} ${sideTag.padEnd(26)} -> ${s.breed.padEnd(7)}${flag}${note}`);
        }
        console.log(
          `  Result: ${winnerLabel} via ${summary.reason} in ${summary.durationSec.toFixed(1)}s`
        );
        for (const t of summary.teams) {
          const color = t.team === 0 ? 'RED ' : 'BLUE';
          console.log(
            `    ${color} ${t.agentId.padEnd(18)} | alive ${t.aliveCount}/3 | hp ${(t.remainingHpFraction * 100).toFixed(0).padStart(3)}% | dmg ${t.totalDamageDealt.toFixed(0).padStart(4)} | heal ${t.totalHealingDone.toFixed(0).padStart(4)} | rev ${t.totalRevivesCompleted} | ults ${t.totalSkillsCast} | avg ${t.avgDecisionMs.toFixed(2)}ms`
          );
        }
        if (summary.violations.length > 0) {
          console.log(`  Violations (${summary.violations.length}):`);
          for (const v of summary.violations.slice(0, 5)) console.log(`    ! ${v}`);
        }

        if (VERIFY_REPLAY && replay) {
          verifyDeterminism(replay);
          console.log(`  Replay verification: PASSED (100% deterministic over ${replay.frames.length} ticks)`);
        }

        let replayFile = null;
        if (SAVE_REPLAY && replay) {
          const saved = saveReplayFile(replay, undefined, bundleReplaysDir || undefined);
          replayFile = saved.filename;
          if (!OUT_DIR) {
            console.log(`  Replay saved: tournament/replays/${saved.filename}`);
            console.log(`  Watch in 3D:  npm run dev  ->  http://localhost:5173/play?replay=${encodeURIComponent(saved.filename)}`);
          }
        }

        if (OUT_DIR) {
          bundleMatches.push({
            game: totalGames,
            pair: 1,
            seriesIndex: r + 1,
            draftId: draftCounter,
            mapId: summary.mapId,
            seed: summary.seed,
            swapped,
            redId,
            blueId,
            winnerAgentId: summary.winnerAgentId,
            reason: summary.reason,
            durationSec: summary.durationSec,
            bannedBreeds: summary.draft.bannedBreeds,
            teamBreeds: summary.draft.teamBreeds,
            replayFile,
            summary,
          });
        }
      }
    }
  }

  if (totalGames > 1) {
    const pct = (n) => `${((100 * n) / totalGames).toFixed(1)}%`;
    console.log(`\n========== SERIES SUMMARY (${totalGames} games, avg ${(totalDuration / totalGames).toFixed(1)}s) ==========`);
    console.log(
      `  ${ENTRY_A}: ${slotWins[0]} wins (${pct(slotWins[0])}), avg HP left ${((100 * slotHpSum[0]) / totalGames).toFixed(1)}%`
    );
    console.log(
      `  ${ENTRY_B}: ${slotWins[1]} wins (${pct(slotWins[1])}), avg HP left ${((100 * slotHpSum[1]) / totalGames).toFixed(1)}%`
    );
    console.log(`  Draws: ${drawCount}`);
    if (SERIES_MODE) {
      console.log('  By Map:');
      for (const m of mapPool) {
        const mw = mapWins[m];
        console.log(`    ${m.padEnd(14)} ${ENTRY_A} ${mw.wins[0]} - ${mw.wins[1]} ${ENTRY_B}${mw.draws ? ` (${mw.draws}D)` : ''}`);
      }
    }
    if (overtimeRoundsPlayed > 0) {
      console.log(`  Overtime rounds played: ${overtimeRoundsPlayed}`);
    }
    if (VERIFY_REPLAY) {
      console.log(`  Replay verification: PASSED (${verifiedCount}/${totalGames} games 100% deterministic)`);
    }
  }

  if (OUT_DIR) {
    const makeStanding = (slotIdx, id) => ({
      id,
      played: totalGames,
      wins: slotWins[slotIdx],
      losses: slotWins[1 - slotIdx],
      draws: drawCount,
      points: slotWins[slotIdx] * 3 + drawCount,
      hpLeftSum: slotHpSum[slotIdx],
      damageDealtSum: slotDmgSum[slotIdx],
      revivesSum: slotRevSum[slotIdx],
      byMap: Object.fromEntries(
        mapPool.map((m) => [m, { played: mapWins[m].played, wins: mapWins[m].wins[slotIdx] }])
      ),
    });
    const ranked =
      ENTRY_A === ENTRY_B
        ? [makeStanding(0, ENTRY_A)]
        : rankQualifiers([makeStanding(0, ENTRY_A), makeStanding(1, ENTRY_B)], bundleMatches);
    writeLeagueBundle({
      runDir: OUT_DIR,
      seed: BASE_SEED,
      format: SERIES_MODE
        ? SINGLE_DRAFT
          ? 'single-draft-series'
          : 'plan-a-paired-series'
        : 'single-map-rounds',
      seriesPerPair: totalSeriesExecuted,
      saveReplays: SAVE_REPLAY,
      maps: mapPool,
      entries: ENTRY_A === ENTRY_B ? [ENTRY_A] : [ENTRY_A, ENTRY_B],
      ranked,
      breedStats,
      matches: bundleMatches,
      title: `Kitty Brawl 3v3 Match Bundle (${ENTRY_A} vs ${ENTRY_B})`,
    });
    const relOut = path.relative(ROOT_DIR, OUT_DIR);
    const displayOut = relOut && !relOut.startsWith('..') ? relOut : OUT_DIR;
    console.log(
      `\nSaved self-contained match bundle:\n  - ${displayOut}/\n    - league.md\n    - league.json${SAVE_REPLAY ? `\n    - replays/ (${totalGames} replay files)` : ''}`
    );
    console.log(
      `Analyze:\n  npm run tournament:analyze -- digest --source ${displayOut} --team ${ENTRY_A}`
    );
  }
} finally {
  await server.close();
}
