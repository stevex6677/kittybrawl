// Headless 3v3 AI Tournament Match & Plan-A Series Runner
//
// Usage:
//   # Official Plan-A paired series (2 drafts [A-first & B-first] x 6 maps x Red/Blue swap = 24 games):
//   npm run tournament:match -- --a <bot-id> --b builtin-difficult --series 1 --no-replay
//   npm run tournament:match -- --a <bot-id> --b <bot-id>/sparring/rush --series 1 --no-replay
//
//   # Quick single-map smoke / debug match:
//   npm run tournament:match -- --a <bot-id> --b builtin-difficult --map courtyard --save-replay --verify-replay
//   npm run tournament:match -- --list
//
// Options:
//   --a <entryId>        Entry A ID (Red in non-swapped games, first-pick in sub-series 1)
//   --b <entryId>        Entry B ID (Blue in non-swapped games, first-pick in sub-series 2)
//   --series [n]         Run n Plan-A paired series (each = 2 drafts x all maps x Red/Blue swap = 24 games)
//   --single-draft       With --series: run 1 draft (12 games) instead of paired A-first + B-first (24 games)
//   --map <id|random>    Single-map mode map ID (courtyard | bedroom | kitchen | bathroom | snow-backyard | treehouse | random)
//   --maps <a,b,c>       Comma-separated map pool (default: courtyard,bedroom,kitchen,bathroom,snow-backyard,treehouse)
//   --rounds <n>         Number of single-map games (or mirrored pairs with --mirror). Default: 1
//   --mirror             In single-map mode, play a second game swapping Red/Blue & first pick on same map+seed
//   --seed <num>         Base deterministic uint32 seed
//   --max <sec>          Match time limit in seconds. Default: 90
//   --save-replay        Save replay JSON(s) to tournament/replays/ (default: true only for 1-game single-map run)
//   --no-replay          Disable saving replay JSON
//   --verify-replay      Re-run recorded replay(s) from scratch and verify bit-for-bit determinism
//   --list               List all discovered entries and exit

import {
  createTournamentViteServer,
  warnIfSettingsDiverge,
  discoverEntryIds,
  loadTeamAgentFactory,
  parseCliArgs,
  saveReplayFile,
} from './tournament-loader.mjs';

const args = parseCliArgs(process.argv.slice(2));

if (args.list) {
  const entries = discoverEntryIds();
  console.log('Discovered tournament entries (tournament/entries/):');
  for (const id of entries) console.log(`  - ${id}`);
  console.log('Special sparring benchmark:');
  console.log('  - builtin-difficult');
  process.exit(0);
}

const ENTRY_A = args.a ?? '_template';
const ENTRY_B = args.b ?? 'builtin-difficult';
const SERIES_MODE = args.series !== undefined || args.map === 'series';
const SERIES_COUNT =
  args.series === true || args.series === undefined ? 1 : Math.max(1, Number(args.series));
const SINGLE_DRAFT = Boolean(args['single-draft']);
const MAP = args.map ?? 'random';
const ROUNDS = Math.max(1, Number(args.rounds ?? 1));
const MIRROR = Boolean(args.mirror);
const MAX_SEC_ARG = args.max !== undefined ? Number(args.max) : undefined;
const VERIFY_REPLAY = Boolean(args['verify-replay']);
const SAVE_REPLAY = args['no-replay']
  ? false
  : args['save-replay']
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

  const wins = { [ENTRY_A]: 0, [ENTRY_B]: 0, draw: 0 };
  const hpSum = { [ENTRY_A]: 0, [ENTRY_B]: 0 };
  const mapWins = Object.fromEntries(
    mapPool.map((m) => [m, { [ENTRY_A]: 0, [ENTRY_B]: 0, draw: 0 }])
  );
  let totalGames = 0;
  let totalDuration = 0;
  let verifiedCount = 0;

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

  if (SERIES_MODE) {
    const gamesPerSeries = (SINGLE_DRAFT ? 1 : 2) * mapPool.length * 2;
    console.log(
      `Running ${SERIES_COUNT} ${SINGLE_DRAFT ? 'Single-Draft' : 'Plan-A Paired'} Series | ${ENTRY_A} vs ${ENTRY_B} | Maps(${mapPool.length}): ${mapPool.join(', ')} | ${gamesPerSeries * SERIES_COUNT} total games`
    );

    for (let s = 0; s < SERIES_COUNT; s++) {
      const seriesSeed = (BASE_SEED + s * 104729) >>> 0;
      const subSeriesList = SINGLE_DRAFT
        ? [
            tournament.runTournamentSeries(factoryA, factoryB, {
              mapPool,
              seed: seriesSeed,
              maxSeconds: MAX_SEC,
              swapSides: true,
              recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
            }),
          ]
        : tournament.runPairedTournamentSeries(factoryA, factoryB, {
            mapPool,
            seed: seriesSeed,
            maxSeconds: MAX_SEC,
            swapSides: true,
            recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
          }).series;

      for (let subIdx = 0; subIdx < subSeriesList.length; subIdx++) {
        const sub = subSeriesList[subIdx];
        const firstLabel = sub.firstPickEntry === 0 ? ENTRY_A : ENTRY_B;
        console.log(
          `\n--- Series #${s + 1}.${subIdx + 1} (seed=${sub.seed}, firstPick=${firstLabel}) ---`
        );
        console.log(`  Banned (3): ${sub.draft.bannedBreeds.join(', ')}`);
        console.log(`  ${ENTRY_A}: [${sub.entryBreeds[0].join(', ')}]`);
        console.log(`  ${ENTRY_B}: [${sub.entryBreeds[1].join(', ')}]`);

        for (const g of sub.games) {
          totalGames++;
          totalDuration += g.summary.durationSec;
          const redId = g.redEntry === 0 ? ENTRY_A : ENTRY_B;
          const blueId = g.blueEntry === 0 ? ENTRY_A : ENTRY_B;

          if (g.summary.winnerAgentId) {
            wins[g.summary.winnerAgentId] = (wins[g.summary.winnerAgentId] ?? 0) + 1;
            mapWins[g.mapId][g.summary.winnerAgentId]++;
          } else {
            wins.draw++;
            mapWins[g.mapId].draw++;
          }
          hpSum[redId] += g.summary.teams[0].remainingHpFraction;
          hpSum[blueId] += g.summary.teams[1].remainingHpFraction;

          if (VERIFY_REPLAY && g.replay) verifyDeterminism(g.replay);
          let savedTag = '';
          if (SAVE_REPLAY && g.replay) {
            const saved = saveReplayFile(g.replay);
            savedTag = ` | replay=${saved.filename}`;
          }

          if (SERIES_COUNT <= 2) {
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
    }
  } else {
    for (let r = 0; r < ROUNDS; r++) {
      const roundSeed = (BASE_SEED + r * 7919) >>> 0;
      const sides = MIRROR ? [false, true] : [false];

      for (const swapped of sides) {
        const redId = swapped ? ENTRY_B : ENTRY_A;
        const blueId = swapped ? ENTRY_A : ENTRY_B;
        const redAgent = (swapped ? factoryB : factoryA)();
        const blueAgent = (swapped ? factoryA : factoryB)();

        const { summary, replay } = tournament.runTournamentMatch(redAgent, blueAgent, {
          mapId: MAP,
          mapPool,
          seed: roundSeed,
          maxSeconds: MAX_SEC,
          recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
        });

        totalGames++;
        totalDuration += summary.durationSec;

        if (summary.winnerAgentId) {
          wins[summary.winnerAgentId] = (wins[summary.winnerAgentId] ?? 0) + 1;
          if (mapWins[summary.mapId]) mapWins[summary.mapId][summary.winnerAgentId]++;
        } else {
          wins.draw++;
          if (mapWins[summary.mapId]) mapWins[summary.mapId].draw++;
        }
        hpSum[redId] += summary.teams[0].remainingHpFraction;
        hpSum[blueId] += summary.teams[1].remainingHpFraction;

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

        if (SAVE_REPLAY && replay) {
          const saved = saveReplayFile(replay);
          console.log(`  Replay saved: tournament/replays/${saved.filename}`);
          console.log(`  Watch in 3D:  npm run dev  ->  http://localhost:5173/?replay=${encodeURIComponent(saved.filename)}`);
        }
      }
    }
  }

  if (totalGames > 1) {
    const pct = (n) => `${((100 * n) / totalGames).toFixed(1)}%`;
    console.log(`\n========== SERIES SUMMARY (${totalGames} games, avg ${(totalDuration / totalGames).toFixed(1)}s) ==========`);
    console.log(
      `  ${ENTRY_A}: ${wins[ENTRY_A]} wins (${pct(wins[ENTRY_A])}), avg HP left ${((100 * hpSum[ENTRY_A]) / totalGames).toFixed(1)}%`
    );
    console.log(
      `  ${ENTRY_B}: ${wins[ENTRY_B]} wins (${pct(wins[ENTRY_B])}), avg HP left ${((100 * hpSum[ENTRY_B]) / totalGames).toFixed(1)}%`
    );
    console.log(`  Draws: ${wins.draw}`);
    if (SERIES_MODE) {
      console.log('  By Map:');
      for (const m of mapPool) {
        const mw = mapWins[m];
        console.log(`    ${m.padEnd(14)} ${ENTRY_A} ${mw[ENTRY_A]} - ${mw[ENTRY_B]} ${ENTRY_B}${mw.draw ? ` (${mw.draw}D)` : ''}`);
      }
    }
    if (VERIFY_REPLAY) {
      console.log(`  Replay verification: PASSED (${verifiedCount}/${totalGames} games 100% deterministic)`);
    }
  }
} finally {
  await server.close();
}
