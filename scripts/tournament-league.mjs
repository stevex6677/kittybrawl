// Round-Robin 3v3 AI League Runner (Plan-A Fixed-Draft Multi-Map Paired Series)
//
// Format (Plan A):
//   Each paired series between Entry A and Entry B consists of 2 sub-series (24 games total on 6 maps):
//     - Sub-series 1: Random 3 bans, Entry A picks first -> fixed 3v3 lineups play ALL maps x Red/Blue swapped (12 games)
//     - Sub-series 2: New random 3 bans, Entry B picks first -> fixed 3v3 lineups play ALL maps x Red/Blue swapped (12 games)
//   For the official 8-team regular season (240 games per pair): pass `--series 10`.

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  discoverEntryIds,
  loadTeamAgentFactory,
  matchupPairDirName,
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
  writeMatchupSubBundles,
} from './tournament-loader.mjs';

const BOOLEAN_FLAGS = new Set([
  'help',
  'include-benchmark',
  'single-draft',
  'save-replays',
  'split-matchups',
  'no-split-matchups',
  'verbose',
  'verify-replay',
]);

const ALLOWED_FLAGS = new Set([
  ...BOOLEAN_FLAGS,
  'entries',
  'maps',
  'series',
  'rounds-per-map',
  'rounds',
  'seed',
  'max',
  'season',
  'stage',
  'name',
  'out',
  'workers',
]);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Round-Robin AI League Runner (Plan-A Paired Series)

Usage:
  npm run tournament:league -- --series 1 --include-benchmark
  npm run tournament:league -- --season s1 --stage 01-qualifiers --series 5 --workers auto --save-replays --seed 20261223
  npm run tournament:league -- --entries Neon,Helium --series 10 --workers auto --save-replays --name neon-vs-helium

Options:
  --entries <a,b,c>       Comma-separated entry IDs (defaults to all discovered entries in tournament/entries/)
  --include-benchmark     Also include \`builtin-difficult\` in the league
  --maps <a,b,c>          Comma-separated map pool (default: all 6 tournament maps)
  --series <n>            Plan-A paired series per team pair (default: 1 = 24g/pair; Qualifiers: 5 = 120g/pair; Playoffs: 10 = 240g/pair)
  --single-draft          Run 1 draft (12 games/series) instead of paired A-first + B-first (24 games/series)
  --seed <num>            Base uint32 seed
  --max <sec>             Per-game time limit (default: 90)
  --workers <n|auto>      Parallel worker threads across series (default: 1; use "auto" for multi-core)
  --save-replays          Save every game's replay JSON inside the run bundle (\`<runDir>/replays/\`)
  --split-matchups        Also write isolated per-pairing sub-bundles under \`<runDir>/matchups/<A>_vs_<B>/\` (auto-on for >2 teams)
  --no-split-matchups     Disable automatic per-pairing sub-bundle splitting
  --verify-replay         Verify bit-for-bit replay determinism on every game
  --season <label>        Optional season folder under tournament/results/ (e.g. "s1")
  --stage <label>         Optional stage folder under --season (e.g. "01-qualifiers")
  --name <label>          Optional suffix for the output bundle folder under tournament/results/
  --out <dir>             Optional explicit output bundle directory path
  --verbose               Print every single game line (by default prints per-series summaries)
  --help, -h              Show this help message and exit`);
}

const args = parseCliArgs(process.argv.slice(2), BOOLEAN_FLAGS);

if (args.help) {
  printHelp();
  process.exit(0);
}

validateCliFlags(args, ALLOWED_FLAGS);

const SERIES_PER_PAIR = Math.max(
  1,
  Number(args.series ?? args['rounds-per-map'] ?? args.rounds ?? 1)
);
const SINGLE_DRAFT = Boolean(args['single-draft']);
const MAX_SEC_ARG = args.max !== undefined ? Number(args.max) : undefined;
const SAVE_REPLAYS = Boolean(args['save-replays']);
const VERIFY_REPLAY = Boolean(args['verify-replay']);
const VERBOSE = Boolean(args.verbose);
const BASE_SEED =
  args.seed !== undefined ? Number(args.seed) >>> 0 : (Date.now() ^ 0x12345678) >>> 0;

let entryIds =
  typeof args.entries === 'string'
    ? args.entries
        .split(',')
        .map((s) => resolveEntryId(s))
        .filter(Boolean)
    : discoverEntryIds();

if (args['include-benchmark'] && !entryIds.includes('builtin-difficult')) {
  entryIds.push('builtin-difficult');
}

if (entryIds.length < 2) {
  console.error(`Need at least 2 entries to run a league. Found: ${entryIds.join(', ') || '(none)'}`);
  process.exit(1);
}

const server = await createTournamentViteServer();
await warnIfSettingsDiverge(server);

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');
  const MAX_SEC = MAX_SEC_ARG ?? tournament.DEFAULT_MAX_MATCH_SECONDS;
  const maps =
    typeof args.maps === 'string'
      ? args.maps
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [...tournament.DEFAULT_TOURNAMENT_MAPS];

  // Validate all entry paths and warn once if any agent.id diverges from its entry path
  const factories = new Map();
  const displayNames = new Map();
  for (const id of entryIds) {
    const fac = await loadTeamAgentFactory(server, id);
    factories.set(id, fac);
    try {
      const probe = fac();
      displayNames.set(id, probe?.name || id);
    } catch {
      displayNames.set(id, id);
    }
  }

  const standings = new Map();
  for (const id of entryIds) {
    standings.set(id, {
      id,
      name: displayNames.get(id) ?? id,
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      points: 0,
      hpLeftSum: 0,
      damageDealtSum: 0,
      revivesSum: 0,
      byMap: Object.fromEntries(maps.map((m) => [m, { played: 0, wins: 0 }])),
    });
  }

  const pairs = [];
  for (let i = 0; i < entryIds.length; i++) {
    for (let j = i + 1; j < entryIds.length; j++) {
      pairs.push({ pairNum: pairs.length + 1, aId: entryIds[i], bId: entryIds[j] });
    }
  }

  const totalPairs = pairs.length;
  const gamesPerSeries = (SINGLE_DRAFT ? 1 : 2) * maps.length * 2;
  const plannedGames = totalPairs * SERIES_PER_PAIR * gamesPerSeries;

  const startStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const seasonLabel = typeof args.season === 'string' ? sanitizeBundleLabel(args.season) : '';
  const stageLabel = typeof args.stage === 'string' ? sanitizeBundleLabel(args.stage) : '';
  const defaultSuffix =
    entryIds.length === 2
      ? `${sanitizeBundleLabel(entryIds[0])}-vs-${sanitizeBundleLabel(entryIds[1])}`
      : `${entryIds.length}teams`;
  const runLabel =
    typeof args.name === 'string' && args.name.trim() ? sanitizeBundleLabel(args.name) : defaultSuffix;
  const runDir =
    typeof args.out === 'string' && args.out.trim()
      ? path.resolve(args.out)
      : seasonLabel || stageLabel
        ? path.join(
            RESULTS_DIR,
            ...[seasonLabel, stageLabel || runLabel].filter(Boolean)
          )
        : path.join(RESULTS_DIR, `${startStamp}_${runLabel}`);
  const SPLIT_MATCHUPS = args['no-split-matchups']
    ? false
    : Boolean(args['split-matchups']) || entryIds.length > 2;
  const bundleReplaysDir = path.join(runDir, 'replays');
  fs.mkdirSync(runDir, { recursive: true });
  if (SAVE_REPLAYS) fs.mkdirSync(bundleReplaysDir, { recursive: true });

  const jobs = [];
  for (const p of pairs) {
    for (let s = 0; s < SERIES_PER_PAIR; s++) {
      jobs.push({
        type: 'run-series',
        pairNum: p.pairNum,
        seriesIndex: s + 1,
        aId: p.aId,
        bId: p.bId,
        mapPool: maps,
        seed: (BASE_SEED + p.pairNum * 1000003 + s * 104729) >>> 0,
        maxSeconds: MAX_SEC,
        singleDraft: SINGLE_DRAFT,
        saveReplays: SAVE_REPLAYS,
        bundleReplaysDir,
        verifyReplay: VERIFY_REPLAY,
      });
    }
  }

  const workerCount = resolveWorkerCount(args.workers, jobs.length, false);
  console.log(
    `Starting 3v3 AI League (${SINGLE_DRAFT ? 'Single-Draft' : 'Plan-A Paired'} Series)` +
      ` | Entries(${entryIds.length}): ${entryIds.join(', ')}` +
      ` | Maps(${maps.length}): ${maps.join(', ')}` +
      ` | Series/pair: ${SERIES_PER_PAIR} (${SERIES_PER_PAIR * gamesPerSeries}g/pair, ${plannedGames} total games)` +
      `${workerCount > 1 ? ` | Workers: ${workerCount}` : ''}` +
      ` | Bundle: ${path.relative(ROOT_DIR, runDir) || runDir}`
  );

  let jobResults;
  if (workerCount > 1) {
    let finishedGames = 0;
    jobResults = await runWorkerPool(workerCount, jobs, (msg, done, total) => {
      const gCount = msg.subSeries.reduce((s, sub) => s + sub.games.length, 0);
      finishedGames += gCount;
      if (total <= 6 || done % Math.max(1, Math.floor(total / 8)) === 0 || done === total) {
        console.log(`  [Workers x${workerCount}] Completed ${done}/${total} series (${finishedGames}/${plannedGames}g)`);
      }
    });
  } else {
    jobResults = [];
    for (const job of jobs) {
      const facA = factories.get(job.aId);
      const facB = factories.get(job.bId);
      const rawList = SINGLE_DRAFT
        ? [
            tournament.runTournamentSeries(facA, facB, {
              mapPool: maps,
              seed: job.seed,
              maxSeconds: MAX_SEC,
              swapSides: true,
              recordReplay: SAVE_REPLAYS || VERIFY_REPLAY,
            }),
          ]
        : tournament.runPairedTournamentSeries(facA, facB, {
            mapPool: maps,
            seed: job.seed,
            maxSeconds: MAX_SEC,
            swapSides: true,
            recordReplay: SAVE_REPLAYS || VERIFY_REPLAY,
          }).series;

      let verifiedCount = 0;
      const subSeries = rawList.map((sub) => ({
        seed: sub.seed,
        firstPickEntry: sub.firstPickEntry,
        entryBreeds: sub.entryBreeds,
        draft: sub.draft,
        wins: sub.wins,
        draws: sub.draws,
        games: sub.games.map((g) => {
          if (VERIFY_REPLAY && g.replay) {
            const eng = tournament.createReplayEngine(g.replay);
            for (let t = 0; t < g.replay.frames.length; t++) {
              eng.step(
                g.replay.dt,
                g.replay.frames[t].map((c) => tournament.decodeControlFrame(c))
              );
            }
            for (const cat of g.replay.summary.cats) {
              const p = eng.players[cat.playerId];
              if (Math.abs(Math.round(Math.max(0, p.hp) * 10) / 10 - cat.finalHp) > 0.01) {
                throw new Error(`Replay determinism mismatch on slot ${cat.playerId} (${cat.breed})`);
              }
            }
            verifiedCount++;
          }
          let replayFile = null;
          if (SAVE_REPLAYS && g.replay) {
            replayFile = saveReplayFile(g.replay, undefined, bundleReplaysDir).filename;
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
      jobResults.push({ ok: true, subSeries, verifiedCount });
    }
  }

  // Reassemble in exact deterministic (pairNum, seriesIndex, subIdx, gameIdx) order
  const breedStats = new Map();
  const matches = [];
  let gameIdx = 0;
  let draftIdx = 0;
  let totalVerified = 0;

  const pairCum = new Map();
  for (let idx = 0; idx < jobs.length; idx++) {
    const job = jobs[idx];
    const res = jobResults[idx];
    totalVerified += res.verifiedCount ?? 0;
    const cum = pairCum.get(job.pairNum) ?? { a: 0, b: 0, d: 0 };
    let seriesWinsA = 0;
    let seriesWinsB = 0;

    for (const sub of res.subSeries) {
      draftIdx++;
      seriesWinsA += sub.wins[0];
      seriesWinsB += sub.wins[1];
      cum.a += sub.wins[0];
      cum.b += sub.wins[1];
      cum.d += sub.draws;

      for (const g of sub.games) {
        gameIdx++;
        const summary = g.summary;
        const redId = g.redEntry === 0 ? job.aId : job.bId;
        const blueId = g.blueEntry === 0 ? job.aId : job.bId;

        const redSt = standings.get(redId);
        const blueSt = standings.get(blueId);
        redSt.played++;
        blueSt.played++;
        redSt.byMap[g.mapId].played++;
        blueSt.byMap[g.mapId].played++;
        redSt.hpLeftSum += summary.teams[0].remainingHpFraction;
        blueSt.hpLeftSum += summary.teams[1].remainingHpFraction;
        redSt.damageDealtSum += summary.teams[0].totalDamageDealt;
        blueSt.damageDealtSum += summary.teams[1].totalDamageDealt;
        redSt.revivesSum += summary.teams[0].totalRevivesCompleted;
        blueSt.revivesSum += summary.teams[1].totalRevivesCompleted;

        if (summary.winnerTeam === 0) {
          redSt.wins++;
          redSt.points += 3;
          redSt.byMap[g.mapId].wins++;
          blueSt.losses++;
        } else if (summary.winnerTeam === 1) {
          blueSt.wins++;
          blueSt.points += 3;
          blueSt.byMap[g.mapId].wins++;
          redSt.losses++;
        } else {
          redSt.draws++;
          blueSt.draws++;
          redSt.points += 1;
          blueSt.points += 1;
        }

        for (const teamIdx of [0, 1]) {
          for (const breed of summary.draft.teamBreeds[teamIdx]) {
            const bs = breedStats.get(breed) ?? { picks: 0, wins: 0 };
            bs.picks++;
            if (summary.winnerTeam === teamIdx) bs.wins++;
            breedStats.set(breed, bs);
          }
        }

        matches.push({
          game: gameIdx,
          pair: job.pairNum,
          seriesIndex: job.seriesIndex,
          draftId: draftIdx,
          mapId: g.mapId,
          seed: summary.seed,
          swapped: g.swapped,
          redId,
          blueId,
          winnerAgentId: summary.winnerAgentId,
          reason: summary.reason,
          durationSec: summary.durationSec,
          bannedBreeds: summary.draft.bannedBreeds,
          teamBreeds: summary.draft.teamBreeds,
          replayFile: g.replayFile,
          summary,
        });

        if (VERBOSE) {
          const wTag = summary.winnerAgentId ?? 'DRAW';
          console.log(
            `    [${String(gameIdx).padStart(4)}] ${g.mapId.padEnd(13)} ${redId} (${summary.draft.teamBreeds[0].join('/')}) vs ${blueId} (${summary.draft.teamBreeds[1].join('/')}) -> ${wTag} (${summary.durationSec.toFixed(1)}s, ${summary.reason})`
          );
        }
      }
    }

    pairCum.set(job.pairNum, cum);
    if (
      workerCount === 1 &&
      (SERIES_PER_PAIR <= 3 || job.seriesIndex % 2 === 0 || job.seriesIndex === SERIES_PER_PAIR)
    ) {
      console.log(
        `  [Pair ${job.pairNum}/${totalPairs} | Series ${job.seriesIndex}/${SERIES_PER_PAIR}] ${job.aId} vs ${job.bId}: +${seriesWinsA}-${seriesWinsB} (cum ${cum.a}-${cum.b}${cum.d ? `-${cum.d}D` : ''} | ${gameIdx}/${plannedGames}g)`
      );
    }
  }

  const ranked = rankQualifiers([...standings.values()], matches);

  console.log('\n==================== LEAGUE STANDINGS ====================');
  const header = `${'Rank'.padEnd(5)} ${'Entry'.padEnd(20)} ${'Pts'.padStart(5)} ${'W-L-D'.padStart(11)} ${'Win%'.padStart(6)} ${'AvgHP'.padStart(6)} ${maps.map((m) => m.slice(0, 10).padStart(11)).join('')}`;
  console.log(header);
  console.log('-'.repeat(header.length));

  ranked.forEach((s, idx) => {
    const winPct = s.played > 0 ? ((100 * s.wins) / s.played).toFixed(1) + '%' : '0.0%';
    const avgHp = s.played > 0 ? ((100 * s.hpLeftSum) / s.played).toFixed(0) + '%' : '0%';
    const wld = `${s.wins}-${s.losses}-${s.draws}`;
    const mapCells = maps.map((m) => {
      const bm = s.byMap[m];
      return bm.played > 0 ? `${bm.wins}/${bm.played}` : '-';
    });
    console.log(
      `${String(idx + 1).padEnd(5)} ${s.id.padEnd(20)} ${String(s.points).padStart(5)} ${wld.padStart(11)} ${winPct.padStart(6)} ${avgHp.padStart(6)} ${mapCells.map((c) => c.padStart(11)).join('')}`
    );
  });

  const breedsRanked = [...breedStats.entries()].sort((a, b) => b[1].picks - a[1].picks);
  console.log('\n--- Breed Pick & Win Rates (by game appearances) ---');
  for (const [breed, st] of breedsRanked) {
    const wp = st.picks > 0 ? ((100 * st.wins) / st.picks).toFixed(0) + '%' : '0%';
    console.log(`  ${breed.padEnd(8)} games=${String(st.picks).padStart(4)}  wins=${String(st.wins).padStart(4)}  (${wp})`);
  }

  if (VERIFY_REPLAY) {
    console.log(`\nReplay verification: PASSED (${totalVerified}/${gameIdx} games 100% deterministic)`);
  }

  writeLeagueBundle({
    runDir,
    seed: BASE_SEED,
    format: SINGLE_DRAFT ? 'single-draft-series' : 'plan-a-paired-series',
    seriesPerPair: SERIES_PER_PAIR,
    saveReplays: SAVE_REPLAYS,
    maps,
    entries: entryIds,
    ranked,
    breedStats,
    matches,
  });

  let splitBundles = [];
  if (SPLIT_MATCHUPS && pairs.length > 1) {
    splitBundles = writeMatchupSubBundles({
      runDir,
      seed: BASE_SEED,
      format: SINGLE_DRAFT ? 'single-draft-series' : 'plan-a-paired-series',
      seriesPerPair: SERIES_PER_PAIR,
      saveReplays: SAVE_REPLAYS,
      maps,
      matches,
      displayNames,
    });
  }

  const relRunDir = path.relative(ROOT_DIR, runDir);
  const displayRunDir = relRunDir && !relRunDir.startsWith('..') ? relRunDir : runDir;
  console.log(
    `\nSaved self-contained league bundle:\n  - ${displayRunDir}/\n    - league.md\n    - league.json${SAVE_REPLAYS ? `\n    - replays/ (${gameIdx} replay files)` : ''}${splitBundles.length > 0 ? `\n    - matchups/ (${splitBundles.length} isolated per-pairing bundles)` : ''}`
  );

  if (ranked.length >= 8) {
    const qfPairs = [
      ['qf1', 0, 7],
      ['qf2', 3, 4],
      ['qf3', 1, 6],
      ['qf4', 2, 5],
    ];
    console.log('\n--- Top 8 Knockout Quarterfinals Bracket ---');
    for (const [label, hi, lo] of qfPairs) {
      const a = ranked[hi];
      const b = ranked[lo];
      const mDir = path.join(displayRunDir, 'matchups', matchupPairDirName(a.id, b.id));
      console.log(
        `  ${label.toUpperCase()}: #${hi + 1} ${a.id} (${a.wins}W) vs #${lo + 1} ${b.id} (${b.wins}W)${splitBundles.length > 0 ? `  -> prep bundle: ${mDir}` : ''}`
      );
    }
  }

  console.log(
    `\nAnalyze with one path:\n  npm run tournament:analyze -- digest --source ${displayRunDir} --team ${entryIds[0]}`
  );
} finally {
  await server.close();
}
