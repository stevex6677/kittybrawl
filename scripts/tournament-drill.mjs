// Replay Fork & Custom Micro-Scenario Drill CLI (`npm run tournament:drill`)
//
// Mode 1 — Replay Fork (re-simulate from exact timestamp t of any saved replay with live bots!):
//   npm run tournament:drill -- --source tournament/results/<run> --game 131 --at 43.5 --duration 15
//   npm run tournament:drill -- --replay <file.replay.json> --at 20 --duration 15 --red <new-bot> --save-replay --trace
//
// Mode 2 — Custom Micro-Scenario (fast targeted 10-20s tactic verification):
//   npm run tournament:drill -- --scenario path/to/drill.json --red <botA> --blue <botB> --runs 5
//   npm run tournament:drill -- --map bathroom --red <botA> --blue builtin-difficult --red-breeds mocha,didi,yolo --blue-breeds maki,hana,coco --duration 20

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  findLatestLeagueJson,
  loadTeamAgentFactory,
  parseCliArgs,
  REPLAYS_DIR,
  resolveEntryId,
  resolveReplaySearchDirs,
  RESULTS_DIR,
  ROOT_DIR,
  saveReplayFile,
  validateCliFlags,
  warnIfSettingsDiverge,
} from './tournament-loader.mjs';

const BOOLEAN_FLAGS = new Set(['help', 'h', 'json', 'save-replay', 'trace', 'events']);

const ALLOWED_FLAGS = new Set([
  ...BOOLEAN_FLAGS,
  'source',
  'league',
  'replays-dir',
  'game',
  'replay',
  'at',
  'duration',
  'red',
  'blue',
  'scenario',
  'map',
  'red-breeds',
  'blue-breeds',
  'seed',
  'runs',
  'out',
]);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Replay Fork & Micro-Scenario Drill Runner

Usage:
  # Mode 1: Fork any saved replay at timestamp --at <sec> and re-simulate with live bots
  npm run tournament:drill -- --source <bundleDir> --game <N> --at <sec> [--duration 15] [--red <bot>] [--blue <bot>]
  npm run tournament:drill -- --replay <file.replay.json> --at <sec> [--duration 15] [--save-replay] [--trace]

  # Mode 2: Custom micro-scenario drill (JSON spec or CLI flags)
  npm run tournament:drill -- --scenario <drill.json> [--red <bot>] [--blue <bot>] [--runs 5]
  npm run tournament:drill -- --map <mapId> --red <botA> --blue <botB> --red-breeds a,b,c --blue-breeds d,e,f [--duration 20]

Options:
  --source <path>          League bundle dir or league.json (for --game <N>)
  --game <N>               1-based game index in --source bundle
  --replay <file>          Direct path or filename of a .replay.json file
  --replays-dir <dir>      Optional replay search directory override
  --at <sec>               Timestamp in seconds to fork from (default: 0)
  --duration <sec>         Window length to simulate in seconds (default: 15; 0 = until match end)
  --red <entryId>          Override live agent for Red (Team 0; default: replay's original Red or _template)
  --blue <entryId>         Override live agent for Blue (Team 1; default: replay's original Blue or builtin-difficult)
  --scenario <jsonFile>    Custom CustomScenarioSpec JSON file (supports catOverrides for revive/ult/wet drills!)
  --map <mapId>            Map ID for CLI custom scenario mode
  --red-breeds <a,b,c>     3 comma-separated breeds for Red in custom scenario mode
  --blue-breeds <d,e,f>    3 comma-separated breeds for Blue in custom scenario mode
  --seed <num>             Base seed for custom scenario mode (default: 20261223)
  --runs <n>               Number of seeds to run in custom scenario mode (default: 1)
  --save-replay            Save full forked/drill replay JSON (viewable in 3D & tournament:analyze!)
  --out <file>             Optional custom output path when --save-replay is set
  --trace                  Record sparse AI frame.debug annotations into saved replay
  --events                 Print detailed timeline events from the simulated segment
  --json                   Emit machine-readable JSON
  --help, -h               Show this help message and exit`);
}

const args = parseCliArgs(process.argv.slice(2), BOOLEAN_FLAGS);
if (args.help || args.h) {
  printHelp();
  process.exit(0);
}
validateCliFlags(args, ALLOWED_FLAGS);

const AS_JSON = Boolean(args.json);
const SAVE_REPLAY = Boolean(args['save-replay'] || args.out);
const RECORD_TRACE = Boolean(args.trace);
const SHOW_EVENTS = Boolean(args.events);
const EXPLICIT_REPLAYS_DIR = typeof args['replays-dir'] === 'string' ? args['replays-dir'] : null;

function resolveReplayFile(ref, searchDirs = [REPLAYS_DIR]) {
  if (!ref) return null;
  const cands = [path.resolve(ref)];
  for (const d of searchDirs) {
    cands.push(path.join(d, ref));
    cands.push(path.join(d, path.basename(ref)));
  }
  cands.push(path.join(REPLAYS_DIR, ref), path.join(ROOT_DIR, ref));
  for (const c of cands) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function resolveReplayFromBundle(sourceArg, gameNum) {
  let target = sourceArg ? path.resolve(sourceArg) : findLatestLeagueJson(RESULTS_DIR);
  if (target && !fs.existsSync(target) && sourceArg) {
    const alt = path.join(RESULTS_DIR, sourceArg);
    if (fs.existsSync(alt)) target = alt;
  }
  if (!target || !fs.existsSync(target)) {
    throw new Error(`Source not found: ${sourceArg ?? '(no latest league found)'}`);
  }
  const leaguePath = fs.statSync(target).isDirectory() ? path.join(target, 'league.json') : target;
  const parsed = JSON.parse(fs.readFileSync(leaguePath, 'utf8'));
  const searchDirs = resolveReplaySearchDirs(leaguePath, parsed, EXPLICIT_REPLAYS_DIR);
  const match = (parsed.matches ?? []).find((m) => (m.game ?? 0) === gameNum);
  if (!match) {
    throw new Error(`Game #${gameNum} not found in ${leaguePath} (total: ${(parsed.matches ?? []).length}).`);
  }
  if (!match.replayFile) {
    throw new Error(`Game #${gameNum} has no saved replayFile.`);
  }
  const rp = resolveReplayFile(match.replayFile, searchDirs);
  if (!rp) {
    throw new Error(`Replay "${match.replayFile}" not found in: ${searchDirs.join(', ')}`);
  }
  return rp;
}

function padR(v, n) {
  return String(v).padEnd(n);
}
function fmtSigned(n, suffix = '') {
  return `${n > 0 ? '+' : ''}${n}${suffix}`;
}

function printBranch(label, b) {
  const t0 = b.teams[0];
  const t1 = b.teams[1];
  const status = b.endedEarly
    ? `ENDED (${b.reason}, winner=${b.winnerAgentId ?? 'DRAW'} at +${b.durationSec}s)`
    : `WINDOW END (+${b.durationSec}s)`;
  console.log(`  [${label}] ${status}`);
  console.log(
    `    RED  ${padR(t0.agentId, 24)} alive ${t0.aliveStart}->${t0.aliveEnd} | hp ${t0.hpPctStart}%->${t0.hpPctEnd}% (${fmtSigned(t0.hpDeltaPct, 'pp')}) | dmg ${t0.damageDealt}/${t0.damageTaken} | heal ${t0.healingDone} | KO ${t0.kosInflicted}/${t0.deathsSuffered} | rev ${t0.revivesCompleted} | ult ${t0.skillsCast}`
  );
  console.log(
    `    BLUE ${padR(t1.agentId, 24)} alive ${t1.aliveStart}->${t1.aliveEnd} | hp ${t1.hpPctStart}%->${t1.hpPctEnd}% (${fmtSigned(t1.hpDeltaPct, 'pp')}) | dmg ${t1.damageDealt}/${t1.damageTaken} | heal ${t1.healingDone} | KO ${t1.kosInflicted}/${t1.deathsSuffered} | rev ${t1.revivesCompleted} | ult ${t1.skillsCast}`
  );
}

const server = await createTournamentViteServer();
await warnIfSettingsDiverge(server);

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');

  const isCustomMode = Boolean(args.scenario || args.map);

  if (isCustomMode) {
    let spec;
    if (args.scenario) {
      const sp = path.resolve(String(args.scenario));
      if (!fs.existsSync(sp)) throw new Error(`Scenario file not found: ${args.scenario}`);
      spec = JSON.parse(fs.readFileSync(sp, 'utf8'));
    } else {
      const redBreeds =
        typeof args['red-breeds'] === 'string'
          ? args['red-breeds'].split(',').map((s) => s.trim()).filter(Boolean)
          : ['mocha', 'didi', 'yolo'];
      const blueBreeds =
        typeof args['blue-breeds'] === 'string'
          ? args['blue-breeds'].split(',').map((s) => s.trim()).filter(Boolean)
          : ['maki', 'hana', 'coco'];
      spec = {
        name: `${args.map} custom drill`,
        mapId: String(args.map),
        redBreeds,
        blueBreeds,
      };
    }

    const redId = resolveEntryId(args.red ?? spec.redAgent ?? '_template');
    const blueId = resolveEntryId(args.blue ?? spec.blueAgent ?? 'builtin-difficult');
    const redFac = await loadTeamAgentFactory(server, redId);
    const blueFac = await loadTeamAgentFactory(server, blueId);
    const durationSec = args.duration !== undefined ? Number(args.duration) : spec.durationSec ?? 15;
    const baseSeed = args.seed !== undefined ? Number(args.seed) >>> 0 : (spec.seed ?? 20261223) >>> 0;
    const runs = Math.max(1, Number(args.runs ?? 1));

    const results = [];
    for (let i = 0; i < runs; i++) {
      const seed = (baseSeed + i * 7919) >>> 0;
      const res = tournament.runCustomScenarioDrill(redFac(), blueFac(), {
        ...spec,
        seed,
        durationSec,
        recordReplay: SAVE_REPLAY && i === 0,
        recordDebugTraces: RECORD_TRACE,
      });
      if (SAVE_REPLAY && i === 0 && res.replay) {
        if (typeof args.out === 'string' && args.out.trim()) {
          const outPath = path.resolve(args.out);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, JSON.stringify(res.replay), 'utf8');
          res.savedReplayPath = outPath;
        } else {
          res.savedReplayPath = saveReplayFile(res.replay).fullPath;
        }
      }
      results.push(res);
    }

    if (AS_JSON) {
      console.log(JSON.stringify(results.map((r) => ({ ...r, replay: undefined })), null, 2));
    } else {
      console.log(`==================== MICRO-SCENARIO DRILL: ${spec.name ?? spec.mapId} ====================`);
      console.log(
        `  Map: ${results[0].mapName} (${results[0].mapId}) | Red: ${redId} [${spec.redBreeds.join(',')}] vs Blue: ${blueId} [${spec.blueBreeds.join(',')}] | Runs: ${runs} | Window: ${durationSec}s\n`
      );
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        printBranch(`RUN #${i + 1} seed=${r.seed}`, r.outcome);
        if (SHOW_EVENTS && r.outcome.events.length > 0) {
          console.log('    Events:');
          for (const ev of r.outcome.events) {
            console.log(`      [${ev.t.toFixed(1).padStart(5)}s] ${ev.summary}`);
          }
        }
        if (r.savedReplayPath) {
          console.log(`    Saved replay: ${path.relative(ROOT_DIR, r.savedReplayPath)}`);
        }
      }
      if (runs > 1) {
        const avgRedDelta =
          results.reduce((s, r) => s + r.outcome.teams[0].hpDeltaPct, 0) / runs;
        const avgBlueDelta =
          results.reduce((s, r) => s + r.outcome.teams[1].hpDeltaPct, 0) / runs;
        const redKoWins = results.filter((r) => r.outcome.winnerTeam === 0).length;
        const blueKoWins = results.filter((r) => r.outcome.winnerTeam === 1).length;
        console.log(
          `\n  Summary (${runs} runs): KO wins R=${redKoWins} B=${blueKoWins} | Avg HP delta R=${fmtSigned(avgRedDelta.toFixed(1), 'pp')} B=${fmtSigned(avgBlueDelta.toFixed(1), 'pp')}`
        );
      }
    }
  } else {
    // Mode 1: Replay Fork
    let replayPath = null;
    if (args.game !== undefined) {
      const gameNum = Number(String(args.game).replace(/^#/, ''));
      replayPath = resolveReplayFromBundle(args.source ?? args.league, gameNum);
    } else if (args.replay) {
      const searchDirs = args.source
        ? resolveReplaySearchDirs(args.source, null, EXPLICIT_REPLAYS_DIR)
        : resolveReplaySearchDirs(null, null, EXPLICIT_REPLAYS_DIR);
      replayPath = resolveReplayFile(String(args.replay), searchDirs);
    } else {
      throw new Error('Provide --replay <file> or --source <dir> --game <N> (or --map / --scenario for custom drill).');
    }

    if (!replayPath) {
      throw new Error(`Replay file not found: ${args.replay}`);
    }

    const replay = JSON.parse(fs.readFileSync(replayPath, 'utf8'));
    const forkAtSec = args.at !== undefined ? Number(args.at) : 0;
    const durationSec = args.duration !== undefined ? Number(args.duration) : 15;
    const redId = resolveEntryId(args.red ?? replay.teams[0].id);
    const blueId = resolveEntryId(args.blue ?? replay.teams[1].id);

    const redFac = await loadTeamAgentFactory(server, redId);
    const blueFac = await loadTeamAgentFactory(server, blueId);

    const result = tournament.runReplayForkDrill(replay, {
      forkAtSec,
      durationSec,
      redAgent: redFac(),
      blueAgent: blueFac(),
      recordReplay: SAVE_REPLAY,
      recordDebugTraces: RECORD_TRACE,
    });

    let savedReplayPath = null;
    if (SAVE_REPLAY && result.forkedReplay) {
      if (typeof args.out === 'string' && args.out.trim()) {
        savedReplayPath = path.resolve(args.out);
        fs.mkdirSync(path.dirname(savedReplayPath), { recursive: true });
        fs.writeFileSync(savedReplayPath, JSON.stringify(result.forkedReplay), 'utf8');
      } else {
        savedReplayPath = saveReplayFile(result.forkedReplay).fullPath;
      }
    }

    if (AS_JSON) {
      console.log(
        JSON.stringify(
          {
            sourceReplay: path.basename(replayPath),
            savedReplayPath,
            ...result,
            forkedReplay: undefined,
          },
          null,
          2
        )
      );
    } else {
      console.log(`==================== REPLAY FORK DRILL ====================`);
      console.log(
        `  Replay:   ${path.basename(replayPath)} | ${result.mapName} (${result.mapId}) | seed=${result.seed}`
      );
      console.log(
        `  Fork at:  t=${result.forkAtSec.toFixed(2)}s (tick ${result.forkTick}) | Window: ${durationSec > 0 ? `+${durationSec}s` : 'to match end'}`
      );
      console.log(
        `  Lineups:  RED=${result.redAgentId}${result.redAgentId !== result.originalRedId ? ` (was ${result.originalRedId})` : ''} vs BLUE=${result.blueAgentId}${result.blueAgentId !== result.originalBlueId ? ` (was ${result.originalBlueId})` : ''}`
      );
      console.log('\n  Start State at Fork:');
      for (const c of result.startCats) {
        const side = c.team === 0 ? 'R' : 'B';
        const st = c.alive ? `${c.hp}/${c.maxHp} (${c.hpPct}%)` : 'KO';
        console.log(
          `    ${side}#${c.id} ${padR(c.breed, 7)} | hp ${padR(st, 16)} | pos(${c.pos.x},${c.pos.y},z=${c.z}) | u=${c.skillMeter}`
        );
      }

      console.log('\n  Comparison (ORIGINAL vs FORKED):');
      printBranch('ORIGINAL', result.original);
      printBranch('FORKED  ', result.forked);

      const dRedHp = +(result.forked.teams[0].hpPctEnd - result.original.teams[0].hpPctEnd).toFixed(1);
      const dBlueHp = +(result.forked.teams[1].hpPctEnd - result.original.teams[1].hpPctEnd).toFixed(1);
      console.log(
        `\n  Fork Delta (FORKED - ORIGINAL): RED endHP ${fmtSigned(dRedHp, 'pp')} (alive ${result.original.teams[0].aliveEnd}->${result.forked.teams[0].aliveEnd}) | BLUE endHP ${fmtSigned(dBlueHp, 'pp')} (alive ${result.original.teams[1].aliveEnd}->${result.forked.teams[1].aliveEnd})`
      );

      if (SHOW_EVENTS || result.forked.events.length <= 24) {
        if (result.forked.events.length > 0) {
          console.log(`\n  Forked Segment Events (${result.forked.events.length}):`);
          for (const ev of result.forked.events) {
            console.log(`    [${ev.t.toFixed(1).padStart(5)}s] ${ev.summary}`);
          }
        }
      } else {
        console.log(`\n  (${result.forked.events.length} forked events — pass --events to display all)`);
      }

      if (savedReplayPath) {
        const rel = path.relative(ROOT_DIR, savedReplayPath);
        console.log(`\n  Saved forked replay: ${rel && !rel.startsWith('..') ? rel : savedReplayPath}`);
      }
    }
  }
} finally {
  await server.close();
}
