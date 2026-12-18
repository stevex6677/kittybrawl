// Round-Robin 3v3 AI League Runner
//
// Usage:
//   npm run tournament:league
//   npm run tournament:league -- --entries sdk-tactician,sdk-brawler,builtin-difficult --rounds-per-map 1 --mirror --save-replays
//
// Options:
//   --entries <a,b,c>       Comma-separated entry IDs (defaults to all discovered entries in tournament/entries/)
//   --include-benchmark     Also include `builtin-difficult` in the league
//   --maps <a,b,c>          Comma-separated map list (default: courtyard,playground,treehouse)
//   --rounds-per-map <n>    Rounds per map per pair (default: 1)
//   --mirror                Play mirrored side-swap pairs on each map+seed (default: true; disable with --no-mirror)
//   --seed <num>            Base uint32 seed
//   --max <sec>             Per-game time limit (default: 90)
//   --save-replays          Save every game's replay JSON under tournament/replays/

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  discoverEntryIds,
  loadTeamAgentFactory,
  parseCliArgs,
  RESULTS_DIR,
  saveReplayFile,
} from './tournament-loader.mjs';

const args = parseCliArgs(process.argv.slice(2));
const ROUNDS_PER_MAP = Math.max(1, Number(args['rounds-per-map'] ?? 1));
const MIRROR = args['no-mirror'] ? false : true;
const MAX_SEC = Number(args.max ?? 90);
const SAVE_REPLAYS = Boolean(args['save-replays']);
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

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');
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

  console.log(
    `Starting 3v3 AI League | Entries: ${entryIds.join(', ')} | Maps: ${maps.join(', ')} | Rounds/map: ${ROUNDS_PER_MAP} | Mirror: ${MIRROR}`
  );

  for (let i = 0; i < entryIds.length; i++) {
    for (let j = i + 1; j < entryIds.length; j++) {
      const aId = entryIds[i];
      const bId = entryIds[j];

      for (const mapId of maps) {
        for (let r = 0; r < ROUNDS_PER_MAP; r++) {
          const seed = (BASE_SEED + gameIdx * 104729 + r * 997) >>> 0;
          const sides = MIRROR ? [false, true] : [false];

          for (const swapped of sides) {
            const redId = swapped ? bId : aId;
            const blueId = swapped ? aId : bId;
            const { summary, replay } = tournament.runTournamentMatch(
              factories.get(redId)(),
              factories.get(blueId)(),
              {
                mapId,
                mapPool: maps,
                seed,
                maxSeconds: MAX_SEC,
                firstPickTeam: swapped ? 1 : undefined,
                recordReplay: SAVE_REPLAYS,
              }
            );
            gameIdx++;

            let replayFile = null;
            if (SAVE_REPLAYS && replay) {
              replayFile = saveReplayFile(replay).filename;
            }

            const redSt = standings.get(redId);
            const blueSt = standings.get(blueId);
            redSt.played++;
            blueSt.played++;
            redSt.byMap[mapId].played++;
            blueSt.byMap[mapId].played++;
            redSt.hpLeftSum += summary.teams[0].remainingHpFraction;
            blueSt.hpLeftSum += summary.teams[1].remainingHpFraction;
            redSt.damageDealtSum += summary.teams[0].totalDamageDealt;
            blueSt.damageDealtSum += summary.teams[1].totalDamageDealt;
            redSt.revivesSum += summary.teams[0].totalRevivesCompleted;
            blueSt.revivesSum += summary.teams[1].totalRevivesCompleted;

            if (summary.winnerTeam === 0) {
              redSt.wins++;
              redSt.points += 3;
              redSt.byMap[mapId].wins++;
              blueSt.losses++;
            } else if (summary.winnerTeam === 1) {
              blueSt.wins++;
              blueSt.points += 3;
              blueSt.byMap[mapId].wins++;
              redSt.losses++;
            } else {
              redSt.draws++;
              blueSt.draws++;
              redSt.points += 1;
              blueSt.points += 1;
            }

            // Track breed pick & win rates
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
              mapId,
              seed,
              swapped,
              redId,
              blueId,
              winnerAgentId: summary.winnerAgentId,
              reason: summary.reason,
              durationSec: summary.durationSec,
              bannedBreeds: summary.draft.bannedBreeds,
              teamBreeds: summary.draft.teamBreeds,
              replayFile,
            });

            const wTag = summary.winnerAgentId ?? 'DRAW';
            console.log(
              `  [${String(gameIdx).padStart(2)}] ${mapId.padEnd(11)} ${redId} (${summary.draft.teamBreeds[0].join('/')}) vs ${blueId} (${summary.draft.teamBreeds[1].join('/')}) -> ${wTag} (${summary.durationSec.toFixed(1)}s, ${summary.reason})`
            );
          }
        }
      }
    }
  }

  const ranked = [...standings.values()].sort(
    (a, b) => b.points - a.points || b.wins - a.wins || b.hpLeftSum - a.hpLeftSum
  );

  console.log('\n==================== LEAGUE STANDINGS ====================');
  const header = `${'Rank'.padEnd(5)} ${'Entry'.padEnd(20)} ${'Pts'.padStart(4)} ${'W-L-D'.padStart(9)} ${'Win%'.padStart(6)} ${'AvgHP'.padStart(6)} ${maps.map((m) => m.slice(0, 10).padStart(11)).join('')}`;
  console.log(header);
  console.log('-'.repeat(header.length));

  const mdLines = [
    `# Kitty Brawl 3v3 AI League Results`,
    ``,
    `- Maps: ${maps.join(', ')}`,
    `- Games Played: ${gameIdx}`,
    `- Draft: 3 Random Bans + Snake Draft (A-B-B-A-A-B)`,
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
      `${String(idx + 1).padEnd(5)} ${s.id.padEnd(20)} ${String(s.points).padStart(4)} ${wld.padStart(9)} ${winPct.padStart(6)} ${avgHp.padStart(6)} ${mapCells.map((c) => c.padStart(11)).join('')}`
    );
    mdLines.push(
      `| ${idx + 1} | \`${s.id}\` | ${s.points} | ${wld} | ${winPct} | ${avgHp} | ${mapCells.join(' | ')} |`
    );
  });

  // Breed meta summary
  const breedsRanked = [...breedStats.entries()].sort((a, b) => b[1].picks - a[1].picks);
  console.log('\n--- Breed Pick & Win Rates ---');
  mdLines.push('', '## Breed Pick & Win Rates', '', '| Breed | Picks | Wins | Win% |', '|---|---:|---:|---:|');
  for (const [breed, st] of breedsRanked) {
    const wp = st.picks > 0 ? ((100 * st.wins) / st.picks).toFixed(0) + '%' : '0%';
    console.log(`  ${breed.padEnd(8)} picks=${String(st.picks).padStart(3)}  wins=${String(st.wins).padStart(3)}  (${wp})`);
    mdLines.push(`| ${breed} | ${st.picks} | ${st.wins} | ${wp} |`);
  }

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const jsonPath = path.join(RESULTS_DIR, `${stamp}_league.json`);
  const mdPath = path.join(RESULTS_DIR, `${stamp}_league.md`);
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ createdAt: new Date().toISOString(), maps, entries: entryIds, ranked, matches }, null, 2),
    'utf8'
  );
  fs.writeFileSync(mdPath, mdLines.join('\n') + '\n', 'utf8');
  console.log(`\nSaved league reports:\n  - tournament/results/${path.basename(mdPath)}\n  - tournament/results/${path.basename(jsonPath)}`);
} finally {
  await server.close();
}
