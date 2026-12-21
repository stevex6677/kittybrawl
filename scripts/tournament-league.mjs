// Round-Robin 3v3 AI League Runner (Plan-A Fixed-Draft Multi-Map Paired Series)
//
// Format (Plan A):
//   Each paired series between Entry A and Entry B consists of 2 sub-series (24 games total on 6 maps):
//     - Sub-series 1: Random 3 bans, Entry A picks first -> fixed 3v3 lineups play ALL maps x Red/Blue swapped (12 games)
//     - Sub-series 2: New random 3 bans, Entry B picks first -> fixed 3v3 lineups play ALL maps x Red/Blue swapped (12 games)
//   For the official 8-team regular season (240 games per pair): pass `--series 10`.
//
// Usage:
//   npm run tournament:league -- --series 1 --include-benchmark
//   npm run tournament:league -- --series 10 --save-replays --seed 20261220
//   npm run tournament:league -- --entries Neon,Helium --series 10 --save-replays --name neon-vs-helium
//
// Options:
//   --entries <a,b,c>       Comma-separated entry IDs (defaults to all discovered entries in tournament/entries/)
//   --include-benchmark     Also include `builtin-difficult` in the league
//   --maps <a,b,c>          Comma-separated map pool (default: courtyard,bedroom,kitchen,bathroom,snow-backyard,treehouse)
//   --series <n>            Plan-A paired series per team pair (default: 1 = 24 games/pair; 10 = 240 games/pair)
//   --single-draft          Run 1 draft (12 games/series) instead of paired A-first + B-first (24 games/series)
//   --seed <num>            Base uint32 seed
//   --max <sec>             Per-game time limit (default: 90)
//   --save-replays          Save every game's replay JSON inside the run bundle (`<runDir>/replays/`)
//   --name <label>          Optional suffix for the output bundle folder under tournament/results/
//   --out <dir>             Optional explicit output bundle directory path
//   --verbose               Print every single game line (by default prints per-series summaries)

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  warnIfSettingsDiverge,
  discoverEntryIds,
  loadTeamAgentFactory,
  parseCliArgs,
  RESULTS_DIR,
  ROOT_DIR,
  saveReplayFile,
} from './tournament-loader.mjs';

const args = parseCliArgs(process.argv.slice(2));
const SERIES_PER_PAIR = Math.max(
  1,
  Number(args.series ?? args['rounds-per-map'] ?? args.rounds ?? 1)
);
const SINGLE_DRAFT = Boolean(args['single-draft']);
const MAX_SEC_ARG = args.max !== undefined ? Number(args.max) : undefined;
const SAVE_REPLAYS = Boolean(args['save-replays']);
const VERBOSE = Boolean(args.verbose);
const BASE_SEED =
  args.seed !== undefined ? Number(args.seed) >>> 0 : (Date.now() ^ 0x12345678) >>> 0;

let entryIds =
  typeof args.entries === 'string'
    ? args.entries
        .split(',')
        .map((s) => s.trim())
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

  const factories = new Map();
  for (const id of entryIds) {
    factories.set(id, await loadTeamAgentFactory(server, id));
  }

  const standings = new Map();
  for (const id of entryIds) {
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

  const breedStats = new Map();
  const matches = [];
  let gameIdx = 0;
  let draftIdx = 0;

  const totalPairs = (entryIds.length * (entryIds.length - 1)) / 2;
  const gamesPerSeries = (SINGLE_DRAFT ? 1 : 2) * maps.length * 2;
  const plannedGames = totalPairs * SERIES_PER_PAIR * gamesPerSeries;

  const startStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const sanitizeLabel = (s) => String(s).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const defaultSuffix =
    entryIds.length === 2
      ? `${sanitizeLabel(entryIds[0])}-vs-${sanitizeLabel(entryIds[1])}`
      : `${entryIds.length}teams`;
  const runLabel = typeof args.name === 'string' && args.name.trim() ? sanitizeLabel(args.name) : defaultSuffix;
  const runDir =
    typeof args.out === 'string' && args.out.trim()
      ? path.resolve(args.out)
      : path.join(RESULTS_DIR, `${startStamp}_${runLabel}`);
  const bundleReplaysDir = path.join(runDir, 'replays');
  fs.mkdirSync(runDir, { recursive: true });
  if (SAVE_REPLAYS) fs.mkdirSync(bundleReplaysDir, { recursive: true });

  console.log(
    `Starting 3v3 AI League (${SINGLE_DRAFT ? 'Single-Draft' : 'Plan-A Paired'} Series)` +
      ` | Entries(${entryIds.length}): ${entryIds.join(', ')}` +
      ` | Maps(${maps.length}): ${maps.join(', ')}` +
      ` | Series/pair: ${SERIES_PER_PAIR} (${SERIES_PER_PAIR * gamesPerSeries}g/pair, ${plannedGames} total games)` +
      ` | Bundle: ${path.relative(ROOT_DIR, runDir) || runDir}`
  );

  let pairNum = 0;
  for (let i = 0; i < entryIds.length; i++) {
    for (let j = i + 1; j < entryIds.length; j++) {
      pairNum++;
      const aId = entryIds[i];
      const bId = entryIds[j];
      const facA = factories.get(aId);
      const facB = factories.get(bId);
      let pairWinsA = 0;
      let pairWinsB = 0;
      let pairDraws = 0;

      for (let s = 0; s < SERIES_PER_PAIR; s++) {
        const seriesSeed = (BASE_SEED + pairNum * 1000003 + s * 104729) >>> 0;
        const subSeriesList = SINGLE_DRAFT
          ? [
              tournament.runTournamentSeries(facA, facB, {
                mapPool: maps,
                seed: seriesSeed,
                maxSeconds: MAX_SEC,
                swapSides: true,
                recordReplay: SAVE_REPLAYS,
              }),
            ]
          : tournament.runPairedTournamentSeries(facA, facB, {
              mapPool: maps,
              seed: seriesSeed,
              maxSeconds: MAX_SEC,
              swapSides: true,
              recordReplay: SAVE_REPLAYS,
            }).series;

        let seriesWinsA = 0;
        let seriesWinsB = 0;

        for (let subIdx = 0; subIdx < subSeriesList.length; subIdx++) {
          const sub = subSeriesList[subIdx];
          draftIdx++;
          seriesWinsA += sub.wins[0];
          seriesWinsB += sub.wins[1];
          pairWinsA += sub.wins[0];
          pairWinsB += sub.wins[1];
          pairDraws += sub.draws;

          for (const g of sub.games) {
            gameIdx++;
            const summary = g.summary;
            const redId = summary.teams[0].agentId;
            const blueId = summary.teams[1].agentId;

            let replayFile = null;
            if (SAVE_REPLAYS && g.replay) {
              replayFile = saveReplayFile(g.replay, undefined, bundleReplaysDir).filename;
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
              pair: pairNum,
              seriesIndex: s + 1,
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
              replayFile,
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

        if (SERIES_PER_PAIR <= 3 || (s + 1) % 2 === 0 || s + 1 === SERIES_PER_PAIR) {
          console.log(
            `  [Pair ${pairNum}/${totalPairs} | Series ${s + 1}/${SERIES_PER_PAIR}] ${aId} vs ${bId}: +${seriesWinsA}-${seriesWinsB} (cum ${pairWinsA}-${pairWinsB}${pairDraws ? `-${pairDraws}D` : ''} | ${gameIdx}/${plannedGames}g)`
          );
        }
      }
    }
  }

  const ranked = [...standings.values()].sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.hpLeftSum - a.hpLeftSum
  );

  console.log('\n==================== LEAGUE STANDINGS ====================');
  const header = `${'Rank'.padEnd(5)} ${'Entry'.padEnd(20)} ${'Pts'.padStart(5)} ${'W-L-D'.padStart(11)} ${'Win%'.padStart(6)} ${'AvgHP'.padStart(6)} ${maps.map((m) => m.slice(0, 10).padStart(11)).join('')}`;
  console.log(header);
  console.log('-'.repeat(header.length));

  const mdLines = [
    `# Kitty Brawl 3v3 AI League Results`,
    ``,
    `- Format: ${SINGLE_DRAFT ? 'Single-Draft' : 'Plan-A Paired'} Fixed-Lineup Multi-Map Series (${SERIES_PER_PAIR} series/pair, ${SERIES_PER_PAIR * gamesPerSeries} games/pair)`,
    `- Maps (${maps.length}): ${maps.join(', ')}`,
    `- Games Played: ${gameIdx} (${draftIdx} drafts)`,
    `- Draft: 3 Random Bans + Snake Draft (A-B-B-A-A-B), then fixed 3v3 lineups play all ${maps.length} maps x Red/Blue swapped`,
    ``,
    `| Rank | Entry | Pts | W-L-D | Win% | Avg HP | ${maps.join(' | ')} |`,
    `|---:|---|---:|---:|---:|---:|${maps.map(() => '---:').join('|')}|`,
  ];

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
    mdLines.push(
      `| ${idx + 1} | \`${s.id}\` | ${s.points} | ${wld} | ${winPct} | ${avgHp} | ${mapCells.join(' | ')} |`
    );
  });

  // Breed meta summary
  const breedsRanked = [...breedStats.entries()].sort((a, b) => b[1].picks - a[1].picks);
  console.log('\n--- Breed Pick & Win Rates (by game appearances) ---');
  mdLines.push('', '## Breed Pick & Win Rates', '', '| Breed | Games | Wins | Win% |', '|---|---:|---:|---:|');
  for (const [breed, st] of breedsRanked) {
    const wp = st.picks > 0 ? ((100 * st.wins) / st.picks).toFixed(0) + '%' : '0%';
    console.log(`  ${breed.padEnd(8)} games=${String(st.picks).padStart(4)}  wins=${String(st.wins).padStart(4)}  (${wp})`);
    mdLines.push(`| ${breed} | ${st.picks} | ${st.wins} | ${wp} |`);
  }

  const jsonPath = path.join(runDir, 'league.json');
  const mdPath = path.join(runDir, 'league.md');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        rulesVersion: tournament.RULES_VERSION,
        seed: BASE_SEED,
        format: SINGLE_DRAFT ? 'single-draft-series' : 'plan-a-paired-series',
        seriesPerPair: SERIES_PER_PAIR,
        replaysDir: SAVE_REPLAYS ? 'replays' : null,
        maps,
        entries: entryIds,
        ranked,
        matches,
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(mdPath, mdLines.join('\n') + '\n', 'utf8');
  const relRunDir = path.relative(ROOT_DIR, runDir);
  const displayRunDir = relRunDir && !relRunDir.startsWith('..') ? relRunDir : runDir;
  console.log(
    `\nSaved self-contained league bundle:\n  - ${displayRunDir}/\n    - league.md\n    - league.json${SAVE_REPLAYS ? `\n    - replays/ (${gameIdx} replay files)` : ''}`
  );
  console.log(
    `\nAnalyze with one path:\n  npm run tournament:analyze -- digest --source ${displayRunDir} --team ${entryIds[0]}`
  );
} finally {
  await server.close();
}
