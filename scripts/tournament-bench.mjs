// Multi-Rival One-Command Regression Benchmark Runner (Plan-A Paired Series + Auto-Digest / Diff)
//
// Runs a focal bot `--a <bot>` against a comma-separated list of sparring opponents `--vs <opp1,opp2,...>`
// (without playing rivals against each other!), prints a unified per-rival + per-map matrix, writes a
// standard self-contained bundle consumable by `tournament:analyze`, and optionally compares against
// a `--baseline <prevBundleDir>` via `buildDigestDiff`.

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  loadTeamAgentFactory,
  parseCliArgs,
  resolveEntryId,
  resolveWorkerCount,
  RESULTS_DIR,
  ROOT_DIR,
  runWorkerPool,
  saveReplayFile,
  validateCliFlags,
  warnIfSettingsDiverge,
  writeLeagueBundle,
} from './tournament-loader.mjs';

const BOOLEAN_FLAGS = new Set([
  'help',
  'single-draft',
  'save-replays',
  'no-replays',
  'verify-replay',
  'trace',
]);

const ALLOWED_FLAGS = new Set([
  ...BOOLEAN_FLAGS,
  'a',
  'vs',
  'maps',
  'series',
  'seed',
  'max',
  'workers',
  'out',
  'name',
  'baseline',
  'fixed-drafts',
]);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Multi-Rival Benchmark Runner

Usage:
  npm run tournament:bench -- --a <bot-id> --vs builtin-difficult,<bot-id>/sparring/apex --series 2 --workers auto
  npm run tournament:bench -- --a <bot-id> --vs builtin-difficult --series 2 --fixed-drafts --baseline <prevDir>

Options:
  --a <entryId>           Focal bot entry ID (required)
  --vs <o1,o2,...>        Comma-separated opponent IDs (default: builtin-difficult)
  --maps <m1,m2,...>      Comma-separated map pool (default: all 6 tournament maps)
  --series <n>            Plan-A paired series per opponent (default: 1 = 24g/opponent)
  --single-draft          Run 1 draft (12g/series) instead of paired A-first + B-first (24g/series)
  --fixed-drafts [spec]   Skip random Ban/BP to test pure micro & map execution!
                          Omit value or pass "default" for 4 balanced meta presets, pass
                          "a1,a2,a3:b1,b2,b3;..." for custom pairs, or a JSON file path.
                          (Paired mode swaps comps between A & B for 100% lineup symmetry!)
  --seed <num>            Base deterministic uint32 seed (default: 20261220)
  --max <sec>             Match time limit in seconds (default: 90)
  --workers <n|auto>      Parallel worker threads (default: auto)
  --out <dir>             Output self-contained bundle dir (default: tournament/results/<timestamp>_bench-<bot>)
  --name <label>          Optional suffix for default bundle folder
  --save-replays          Save replay JSONs inside bundle (default: true unless --no-replays is set)
  --no-replays            Skip saving replay JSONs (faster, summary stats only)
  --trace                 Record sparse AI frame.debug annotations into saved replays
  --verify-replay         Verify bit-for-bit replay determinism on every game
  --baseline <dir>        Previous bundle path to print an instant paired McNemar Win% delta + diff command
  --help, -h              Show this help message and exit`);
}

const args = parseCliArgs(process.argv.slice(2), BOOLEAN_FLAGS);

if (args.help) {
  printHelp();
  process.exit(0);
}

validateCliFlags(args, ALLOWED_FLAGS);

const FOCAL = typeof args.a === 'string' && args.a.trim() ? resolveEntryId(args.a) : null;
if (!FOCAL) {
  console.error('Missing required --a <bot-id>. Run with --help for usage.');
  process.exit(1);
}

const OPPONENTS =
  typeof args.vs === 'string' && args.vs.trim()
    ? args.vs
        .split(',')
        .map((s) => resolveEntryId(s))
        .filter(Boolean)
    : ['builtin-difficult'];

const SERIES_PER_OPP = Math.max(1, Number(args.series ?? 1));
const SINGLE_DRAFT = Boolean(args['single-draft']);
const MAX_SEC_ARG = args.max !== undefined ? Number(args.max) : undefined;
const SAVE_REPLAYS = args['no-replays'] ? false : true;
const RECORD_TRACE = Boolean(args.trace);
const VERIFY_REPLAY = Boolean(args['verify-replay']);
const BASE_SEED = args.seed !== undefined ? Number(args.seed) >>> 0 : 20261220;
const BASELINE_ARG = typeof args.baseline === 'string' && args.baseline.trim() ? args.baseline.trim() : null;
const FIXED_DRAFTS_ARG = args['fixed-drafts'];

function parseFixedDraftList(rawArg, tournament) {
  if (rawArg === undefined || rawArg === false) return null;
  if (rawArg === true || String(rawArg).trim().toLowerCase() === 'default') {
    return tournament.PRESET_FIXED_DRAFTS.map((p) =>
      tournament.buildFixedDraftRecord(p.teamA, p.teamB, 0, `Preset fixed draft: ${p.id}`)
    );
  }
  const str = String(rawArg).trim();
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
  const pairs = str.split(';').map((s) => s.trim()).filter(Boolean);
  if (pairs.length === 0) {
    throw new Error('Invalid --fixed-drafts specification. Use "default", a JSON file, or "a1,a2,a3:b1,b2,b3".');
  }
  return pairs.map((pair, idx) => {
    const sides = pair.split(':');
    if (sides.length !== 2) {
      throw new Error(`Invalid --fixed-drafts pair "${pair}". Expected "a1,a2,a3:b1,b2,b3".`);
    }
    const teamA = sides[0].split(',').map((s) => s.trim()).filter(Boolean);
    const teamB = sides[1].split(',').map((s) => s.trim()).filter(Boolean);
    return tournament.buildFixedDraftRecord(teamA, teamB, 0, `Custom fixed draft #${idx + 1}`);
  });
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

  // Validate all entries upfront
  const uniqueIds = [FOCAL, ...OPPONENTS.filter((o) => o !== FOCAL)];
  const factories = new Map();
  for (const id of uniqueIds) {
    factories.set(id, await loadTeamAgentFactory(server, id));
  }

  const startStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const sanitizeLabel = (s) => String(s).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const label = typeof args.name === 'string' && args.name.trim() ? sanitizeLabel(args.name) : `bench-${sanitizeLabel(FOCAL)}`;
  const runDir =
    typeof args.out === 'string' && args.out.trim()
      ? path.resolve(args.out)
      : path.join(RESULTS_DIR, `${startStamp}_${label}`);
  const bundleReplaysDir = path.join(runDir, 'replays');
  fs.mkdirSync(runDir, { recursive: true });
  if (SAVE_REPLAYS) fs.mkdirSync(bundleReplaysDir, { recursive: true });

  const fixedDrafts = parseFixedDraftList(FIXED_DRAFTS_ARG, tournament);

  const jobs = [];
  OPPONENTS.forEach((oppId, oppIdx) => {
    for (let s = 0; s < SERIES_PER_OPP; s++) {
      const fixedDraft = fixedDrafts ? fixedDrafts[s % fixedDrafts.length] : null;
      jobs.push({
        type: 'run-series',
        pairNum: oppIdx + 1,
        seriesIndex: s + 1,
        aId: FOCAL,
        bId: oppId,
        mapPool: maps,
        seed: (BASE_SEED + (oppIdx + 1) * 1000003 + s * 104729) >>> 0,
        maxSeconds: MAX_SEC,
        singleDraft: SINGLE_DRAFT,
        fixedDraft,
        saveReplays: SAVE_REPLAYS,
        recordDebugTraces: RECORD_TRACE,
        bundleReplaysDir,
        verifyReplay: VERIFY_REPLAY,
      });
    }
  });

  const gamesPerSeries = (SINGLE_DRAFT ? 1 : 2) * maps.length * 2;
  const plannedGames = jobs.length * gamesPerSeries;
  const workerCount = resolveWorkerCount(args.workers, jobs.length, true);

  console.log(
    `Running Multi-Rival Benchmark for ${FOCAL} vs [${OPPONENTS.join(', ')}]` +
      ` | Series/opp: ${SERIES_PER_OPP} (${plannedGames} total games)` +
      `${fixedDrafts ? ` | FixedDrafts(${fixedDrafts.length})` : ''}` +
      `${RECORD_TRACE ? ' | Trace=ON' : ''}` +
      ` | Workers: ${workerCount}`
  );

  let jobResults;
  if (workerCount > 1) {
    let doneGames = 0;
    jobResults = await runWorkerPool(workerCount, jobs, (msg, done, total) => {
      doneGames += msg.subSeries.reduce((sum, sub) => sum + sub.games.length, 0);
      if (total <= 6 || done % Math.max(1, Math.floor(total / 6)) === 0 || done === total) {
        console.log(`  [Workers x${workerCount}] Completed ${done}/${total} series (${doneGames}/${plannedGames}g)`);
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
              fixedDraft: job.fixedDraft ?? undefined,
              recordReplay: SAVE_REPLAYS || VERIFY_REPLAY,
              recordDebugTraces: RECORD_TRACE,
            }),
          ]
        : tournament.runPairedTournamentSeries(facA, facB, {
            mapPool: maps,
            seed: job.seed,
            maxSeconds: MAX_SEC,
            swapSides: true,
            fixedDraft: job.fixedDraft ?? undefined,
            recordReplay: SAVE_REPLAYS || VERIFY_REPLAY,
            recordDebugTraces: RECORD_TRACE,
          }).series;
      jobResults.push({
        ok: true,
        verifiedCount: 0,
        subSeries: rawList.map((sub) => ({
          ...sub,
          games: sub.games.map((g) => ({
            mapId: g.mapId,
            swapped: g.swapped,
            redEntry: g.redEntry,
            blueEntry: g.blueEntry,
            summary: g.summary,
            replayFile:
              SAVE_REPLAYS && g.replay ? saveReplayFile(g.replay, undefined, bundleReplaysDir).filename : null,
          })),
        })),
      });
    }
  }

  const standings = new Map();
  for (const id of uniqueIds) {
    standings.set(id, {
      id,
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

  const perOpp = new Map();
  for (const oppId of OPPONENTS) {
    perOpp.set(oppId, {
      oppId,
      played: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      hpSum: 0,
      byMap: Object.fromEntries(maps.map((m) => [m, { played: 0, wins: 0 }])),
    });
  }

  const breedStats = new Map();
  const matches = [];
  let gameIdx = 0;
  let draftIdx = 0;

  for (let idx = 0; idx < jobs.length; idx++) {
    const job = jobs[idx];
    const oppRec = perOpp.get(job.bId);
    for (const sub of jobResults[idx].subSeries) {
      draftIdx++;
      for (const g of sub.games) {
        gameIdx++;
        const summary = g.summary;
        const redId = g.redEntry === 0 ? job.aId : job.bId;
        const blueId = g.blueEntry === 0 ? job.aId : job.bId;
        const focalIsRed = g.redEntry === 0;
        const focalWon =
          (focalIsRed && summary.winnerTeam === 0) || (!focalIsRed && summary.winnerTeam === 1);
        const focalLost = summary.winnerTeam !== null && !focalWon;

        oppRec.played++;
        oppRec.byMap[g.mapId].played++;
        oppRec.hpSum += summary.teams[focalIsRed ? 0 : 1].remainingHpFraction;
        if (focalWon) {
          oppRec.wins++;
          oppRec.byMap[g.mapId].wins++;
        } else if (focalLost) {
          oppRec.losses++;
        } else {
          oppRec.draws++;
        }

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
      }
    }
  }

  console.log(`\n==================== BENCHMARK SUMMARY: ${FOCAL} (${gameIdx}g) ====================`);
  const header = `${'Opponent'.padEnd(24)} ${'W-L-D'.padStart(9)} ${'Win%'.padStart(6)} ${'AvgHP'.padStart(6)} ${maps.map((m) => m.slice(0, 9).padStart(10)).join('')}`;
  console.log(header);
  console.log('-'.repeat(header.length));

  let totW = 0;
  let totL = 0;
  let totD = 0;
  let totHp = 0;
  const totByMap = Object.fromEntries(maps.map((m) => [m, { played: 0, wins: 0 }]));

  for (const r of perOpp.values()) {
    totW += r.wins;
    totL += r.losses;
    totD += r.draws;
    totHp += r.hpSum;
    const wp = r.played > 0 ? ((100 * r.wins) / r.played).toFixed(1) + '%' : '0.0%';
    const hp = r.played > 0 ? ((100 * r.hpSum) / r.played).toFixed(0) + '%' : '0%';
    const cells = maps.map((m) => {
      totByMap[m].played += r.byMap[m].played;
      totByMap[m].wins += r.byMap[m].wins;
      return `${r.byMap[m].wins}/${r.byMap[m].played}`.padStart(10);
    });
    console.log(
      `${r.oppId.padEnd(24)} ${`${r.wins}-${r.losses}-${r.draws}`.padStart(9)} ${wp.padStart(6)} ${hp.padStart(6)} ${cells.join('')}`
    );
  }

  console.log('-'.repeat(header.length));
  const totPct = gameIdx > 0 ? ((100 * totW) / gameIdx).toFixed(1) + '%' : '0.0%';
  const totHpPct = gameIdx > 0 ? ((100 * totHp) / gameIdx).toFixed(0) + '%' : '0%';
  const totCells = maps.map((m) => `${totByMap[m].wins}/${totByMap[m].played}`.padStart(10));
  console.log(
    `${'TOTAL'.padEnd(24)} ${`${totW}-${totL}-${totD}`.padStart(9)} ${totPct.padStart(6)} ${totHpPct.padStart(6)} ${totCells.join('')}`
  );

  const ranked = [...standings.values()].sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.hpLeftSum - a.hpLeftSum
  );

  writeLeagueBundle({
    runDir,
    seed: BASE_SEED,
    format: fixedDrafts
      ? SINGLE_DRAFT
        ? 'fixed-draft-single-series'
        : 'fixed-draft-paired-series'
      : SINGLE_DRAFT
        ? 'single-draft-series'
        : 'plan-a-paired-series',
    seriesPerPair: SERIES_PER_OPP,
    saveReplays: SAVE_REPLAYS,
    maps,
    entries: uniqueIds,
    ranked,
    breedStats,
    matches,
    title: `Kitty Brawl 3v3 Benchmark (${FOCAL} vs ${OPPONENTS.join(', ')}${fixedDrafts ? ', Fixed Drafts' : ''})`,
  });

  const relRunDir = path.relative(ROOT_DIR, runDir);
  const displayRunDir = relRunDir && !relRunDir.startsWith('..') ? relRunDir : runDir;
  console.log(`\nSaved benchmark bundle: ${displayRunDir}/`);
  console.log(`  Digest: npm run tournament:analyze -- digest --source ${displayRunDir} --team ${FOCAL}`);
  if (BASELINE_ARG) {
    try {
      const basePath = fs.existsSync(path.resolve(BASELINE_ARG))
        ? path.resolve(BASELINE_ARG)
        : path.join(RESULTS_DIR, BASELINE_ARG);
      const baseLeagueFile =
        fs.existsSync(basePath) && fs.statSync(basePath).isDirectory()
          ? path.join(basePath, 'league.json')
          : basePath;
      if (fs.existsSync(baseLeagueFile)) {
        const baseParsed = JSON.parse(fs.readFileSync(baseLeagueFile, 'utf8'));
        const baseMatches = (baseParsed.matches ?? [])
          .filter((m) => m.summary)
          .map((m, i) => ({ gameIndex: m.game ?? i + 1, summary: m.summary, replayFile: m.replayFile ?? null }));
        const curMatches = matches.map((m) => ({ gameIndex: m.game, summary: m.summary, replayFile: m.replayFile }));
        const paired = tournament.computePairedComparison(baseMatches, curMatches, FOCAL);
        if (paired) {
          const sign = paired.pairedWinDeltaPct > 0 ? '+' : '';
          const sigTag = paired.significantAt05 ? 'SIGNIFICANT (p<0.05)' : 'not significant';
          console.log(
            `\n  Baseline Paired Delta (${paired.matchedGames} matched seeds): ${sign}${paired.pairedWinDeltaPct}pp [95% CI: ${paired.ci95LowPct}..${paired.ci95HighPct}pp] | Flips L->W: +${paired.lossToWin}, W->L: -${paired.winToLoss} (net ${paired.netWinFlip >= 0 ? '+' : ''}${paired.netWinFlip}) | McNemar p=${paired.mcnemarPValue} (${sigTag})`
          );
        }
      }
    } catch {
      // Non-fatal baseline preview
    }
    console.log(
      `  Diff:   npm run tournament:analyze -- diff --before ${BASELINE_ARG} --after ${displayRunDir} --team ${FOCAL}`
    );
  }
} finally {
  await server.close();
}
