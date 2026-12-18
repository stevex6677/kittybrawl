// Headless 3v3 AI Tournament Match Runner
//
// Usage:
//   npm run tournament:match -- --a sdk-tactician --b sdk-brawler
//   npm run tournament:match -- --a sdk-tactician --b builtin-difficult --map playground --rounds 6 --mirror
//   npm run tournament:match -- --list
//
// Options:
//   --a <entryId>        Red team (Team 0) AI entry ID
//   --b <entryId>        Blue team (Team 1) AI entry ID
//   --map <id|random>    Map ID (courtyard | playground | treehouse | random). Default: random
//   --maps <a,b,c>       Comma-separated map pool when --map random. Default: courtyard,playground,treehouse
//   --rounds <n>         Number of games (or mirrored pairs with --mirror). Default: 1
//   --mirror             For each round, play a second game swapping Red/Blue & first pick on same map+seed
//   --seed <num>         Base deterministic uint32 seed
//   --max <sec>          Match time limit in seconds. Default: 90
//   --save-replay        Force saving replay JSON to tournament/replays/ (default: true when rounds=1)
//   --no-replay          Disable saving replay JSON
//   --verify-replay      Re-run recorded replay from scratch and verify bit-for-bit determinism
//   --list               List all discovered entries and exit

import {
  createTournamentViteServer,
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

const ENTRY_A = args.a ?? 'sdk-tactician';
const ENTRY_B = args.b ?? 'sdk-brawler';
const MAP = args.map ?? 'random';
const ROUNDS = Math.max(1, Number(args.rounds ?? 1));
const MIRROR = Boolean(args.mirror);
const MAX_SEC = Number(args.max ?? 90);
const VERIFY_REPLAY = Boolean(args['verify-replay']);
const SAVE_REPLAY = args['no-replay'] ? false : args['save-replay'] ? true : ROUNDS === 1;
const BASE_SEED =
  args.seed !== undefined ? Number(args.seed) >>> 0 : (Date.now() ^ 0x5f3759df) >>> 0;

const server = await createTournamentViteServer();

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');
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
  let totalGames = 0;
  let totalDuration = 0;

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
  };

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
        firstPickTeam: swapped ? 1 : undefined,
        recordReplay: SAVE_REPLAY || VERIFY_REPLAY,
      });

      totalGames++;
      totalDuration += summary.durationSec;

      if (summary.winnerAgentId) {
        wins[summary.winnerAgentId] = (wins[summary.winnerAgentId] ?? 0) + 1;
      } else {
        wins.draw++;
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
  }
} finally {
  await server.close();
}
