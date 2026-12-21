// Agent-Friendly 3v3 AI Tournament Match & Replay Analyzer
//
// Usage:
//   npm run tournament:analyze -- <command> [target] [options]
//
// Commands:
//   games              Filter & list matches (with replay filenames & box-score stats)
//   stats              Macro win rates & metrics by map, side, pick order, and opponent
//   bp                 Draft analysis (pick rates, win rates, comps, ban/counter pivots)
//   timeline <replay>  Re-simulate one replay and output timestamped tactical events
//   inspect <replay>   Re-simulate one replay and dump cat snapshots in [from, to]
//   profile            Re-simulate filtered replays for deep behavioral telemetry
//
// Global / Filter Options:
//   --source <path>      League JSON file, replay JSON file, or directory (default: latest league JSON, else tournament/replays/)
//   --replays-dir <dir>  Directory to resolve replay filenames (default: tournament/replays/)
//   --team <id>          Focus agent ID (or filter to matches played by this agent)
//   --vs <id>            Filter to head-to-head matches against this opponent
//   --map <a,b>          Filter by map ID (comma-separated supported)
//   --winner <id|draw>   Filter by winner agent ID or "draw"
//   --result <w|l|d>     Filter relative to --team: win | loss | draw
//   --reason <r>         Filter by match end reason: ko | timeout | draw | forfeit
//   --side <red|blue>    Filter by side played by --team
//   --pick <first|second>Filter by draft pick order of --team
//   --breed <bId>        Filter to matches where --team (or any team) drafted this breed
//   --enemy-breed <bId>  Filter to matches where opponent of --team drafted this breed
//   --json               Output machine-readable JSON
//   --help               Show this help message
//
// Command-Specific Options:
//   games:    --sort game|duration|hp|damage|revives|ults  --desc  --limit <n>
//   bp:       --when-banned <breed>  --vs-breed <breed>
//   timeline: --checkpoint <sec> (default 15, 0=off)  --kinds <ko,skill_cast,...>
//   inspect:  --from <sec> (default 0)  --to <sec> (default from+10)  --step <sec> (default 0.5)  --cats <0,2,4>
//   profile:  --limit <n> (default 24)

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  parseCliArgs,
  REPLAYS_DIR,
  RESULTS_DIR,
  ROOT_DIR,
} from './tournament-loader.mjs';

const rawArgv = process.argv.slice(2);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Tournament Analyzer

Usage:
  npm run tournament:analyze -- <command> [replayFile] [options]

Commands:
  games              List & filter matches with replay filenames and summary stats
  stats              Aggregate win rates & metrics by map, side, pick order, opponent
  bp                 Draft preferences, unbanned pick rates, comps, ban/counter pivots
  timeline <replay>  Re-simulate a replay into a timestamped tactical event timeline
  inspect <replay>   Re-simulate a replay and dump per-cat snapshots in [--from, --to]
  profile            Batch re-simulate replays for deep behavioral/map-mechanic telemetry

Common Options:
  --source <path>        League JSON, replay JSON, or directory (default: latest league JSON, else tournament/replays/)
  --replays-dir <dir>    Base directory for replay filenames (default: tournament/replays/)
  --team <id>            Focus team / agent ID
  --vs <id>              Head-to-head opponent agent ID
  --map <m1,m2>          Map filter (comma-separated)
  --winner <id|draw>     Winner filter
  --result <win|loss|draw>  Outcome filter (requires --team)
  --reason <ko|timeout|draw|forfeit>
  --side <red|blue>      Side filter (requires --team)
  --pick <first|second>  Draft order filter (requires --team)
  --breed <breed>        Breed picked filter
  --enemy-breed <breed>  Opponent breed picked filter
  --json                 Emit JSON instead of formatted tables

Command Options:
  games:    --sort game|duration|hp|damage|revives|ults  --desc  --limit <n>
  bp:       --when-banned <breed>  --vs-breed <breed>
  timeline: --checkpoint <sec> (default 15, 0=disable)  --kinds <kind1,kind2>
  inspect:  --from <sec>  --to <sec>  --step <sec> (default 0.5)  --cats <0,2,4>
  profile:  --limit <n> (default 24)

Examples:
  npm run tournament:analyze -- stats --team <bot-id> --vs builtin-difficult
  npm run tournament:analyze -- bp --team <opp-id> --map snow-backyard
  npm run tournament:analyze -- games --team <bot-id> --result loss --sort duration --limit 10
  npm run tournament:analyze -- timeline <file.replay.json> --checkpoint 10
  npm run tournament:analyze -- inspect <file.replay.json> --from 12 --to 20 --step 0.5
  npm run tournament:analyze -- profile --team <bot-id> --map bathroom,snow-backyard`);
}

// Extract positional arguments (command + optional replay target) while preserving --flag values
const positionals = [];
for (let i = 0; i < rawArgv.length; i++) {
  const cur = rawArgv[i];
  if (cur.startsWith('--')) {
    const next = rawArgv[i + 1];
    if (next !== undefined && !next.startsWith('--')) i++;
    continue;
  }
  positionals.push(cur);
}

const args = parseCliArgs(rawArgv);
const cmd = positionals[0];

if (!cmd || cmd === 'help' || args.help || args.h) {
  printHelp();
  process.exit(0);
}

const AS_JSON = Boolean(args.json);
const REPLAYS_BASE = args['replays-dir'] ? path.resolve(args['replays-dir']) : REPLAYS_DIR;

function resolveReplayPath(ref) {
  if (!ref) return null;
  const candidates = [
    path.resolve(ref),
    path.join(REPLAYS_BASE, ref),
    path.join(REPLAYS_DIR, ref),
    path.join(ROOT_DIR, ref),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function findLatestLeagueJson(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('_league.json'))
    .sort();
  if (files.length === 0) return null;
  return path.join(dir, files[files.length - 1]);
}

function loadMatchesFromReplayDir(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.replay.json'))
    .sort();
  const out = [];
  let idx = 1;
  for (const f of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (parsed?.summary && parsed?.version === 1) {
        out.push({ gameIndex: idx++, summary: parsed.summary, replayFile: f });
      }
    } catch {
      // Skip unreadable file
    }
  }
  return out;
}

function loadDataset(sourceArg) {
  let target = sourceArg ? path.resolve(sourceArg) : null;
  if (target && !fs.existsSync(target)) {
    const alt = path.join(RESULTS_DIR, sourceArg);
    if (fs.existsSync(alt)) target = alt;
  }

  if (!target) {
    const latestLeague = findLatestLeagueJson(RESULTS_DIR);
    if (latestLeague) {
      target = latestLeague;
    } else {
      return {
        sourceLabel: path.relative(ROOT_DIR, REPLAYS_BASE),
        matches: loadMatchesFromReplayDir(REPLAYS_BASE),
      };
    }
  }

  if (!fs.existsSync(target)) {
    throw new Error(`Source path not found: ${sourceArg}`);
  }

  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    const replays = loadMatchesFromReplayDir(target);
    if (replays.length > 0) {
      return { sourceLabel: path.relative(ROOT_DIR, target), matches: replays };
    }
    const latestInDir = findLatestLeagueJson(target);
    if (latestInDir) return loadDataset(latestInDir);
    return { sourceLabel: path.relative(ROOT_DIR, target), matches: [] };
  }

  const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
  if (parsed?.version === 1 && parsed?.summary) {
    return {
      sourceLabel: path.relative(ROOT_DIR, target),
      matches: [{ gameIndex: 1, summary: parsed.summary, replayFile: path.basename(target) }],
    };
  }

  if (Array.isArray(parsed?.matches)) {
    const matches = [];
    for (const m of parsed.matches) {
      if (m.summary) {
        matches.push({
          gameIndex: m.game ?? matches.length + 1,
          summary: m.summary,
          replayFile: m.replayFile ?? null,
        });
      } else if (m.replayFile) {
        const rp = resolveReplayPath(m.replayFile);
        if (rp) {
          try {
            const rf = JSON.parse(fs.readFileSync(rp, 'utf8'));
            if (rf?.summary) {
              matches.push({
                gameIndex: m.game ?? matches.length + 1,
                summary: rf.summary,
                replayFile: m.replayFile,
              });
            }
          } catch {
            // Skip unreadable replay
          }
        }
      }
    }
    return { sourceLabel: path.relative(ROOT_DIR, target), matches };
  }

  throw new Error(`Unrecognized source JSON format: ${target}`);
}

function buildFilter() {
  const maps =
    typeof args.map === 'string'
      ? args.map
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
  return {
    team: typeof args.team === 'string' ? args.team : undefined,
    vs: typeof args.vs === 'string' ? args.vs : undefined,
    maps,
    winner: typeof args.winner === 'string' ? args.winner : undefined,
    result: typeof args.result === 'string' ? args.result : undefined,
    reason: typeof args.reason === 'string' ? args.reason : undefined,
    side: typeof args.side === 'string' ? args.side : undefined,
    pick: typeof args.pick === 'string' ? args.pick : undefined,
    breed: typeof args.breed === 'string' ? args.breed : undefined,
    enemyBreed: typeof args['enemy-breed'] === 'string' ? args['enemy-breed'] : undefined,
  };
}

function padL(v, n) {
  return String(v).padStart(n);
}
function padR(v, n) {
  return String(v).padEnd(n);
}

function printSplitRow(label, st) {
  const wld = `${st.wins}-${st.losses}-${st.draws}`;
  console.log(
    `  ${padR(label, 20)} ${padL(st.games, 4)}g  ${padL(wld, 9)}  ${padL(st.winPct.toFixed(1) + '%', 6)}  hp ${padL(st.avgHpPct.toFixed(0) + '%', 4)}  dur ${padL(st.avgDurationSec.toFixed(1) + 's', 6)}  dmg ${padL(st.avgDamageDealt.toFixed(0), 4)}  heal ${padL(st.avgHealingDone.toFixed(0), 4)}  rev ${padL(st.avgRevives.toFixed(2), 4)}  ult ${padL(st.avgUlts.toFixed(2), 4)}`
  );
}

const server = await createTournamentViteServer();

/** Replays re-simulate with the current game, so ones recorded under older rules give wrong results. */
function warnOldRules(replays, currentVersion) {
  const old = replays.filter((r) => (r.rulesVersion ?? 1) < currentVersion);
  if (old.length === 0) return;
  console.warn(
    `WARNING: ${old.length}/${replays.length} replay(s) were recorded under older game rules (rulesVersion < ${currentVersion}); re-simulated events and stats will not match the real matches.\n`
  );
}

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');

  if (cmd === 'games') {
    const { sourceLabel, matches } = loadDataset(args.source ?? args.league);
    const filtered = tournament.filterMatches(matches, buildFilter());
    const rows = tournament.listGames(filtered, {
      sort: typeof args.sort === 'string' ? args.sort : 'game',
      desc: Boolean(args.desc),
      limit: args.limit !== undefined ? Number(args.limit) : undefined,
    });

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, total: filtered.length, games: rows }, null, 2));
    } else {
      console.log(`Source: ${sourceLabel} | Showing ${rows.length}/${filtered.length} matches\n`);
      for (const r of rows) {
        const w = r.winnerAgentId ? `${r.winnerSide}:${r.winnerAgentId}` : 'DRAW';
        const fp = r.firstPickTeam === 0 ? 'R-1st' : 'B-1st';
        console.log(
          `#${padL(r.gameIndex, 3)} | ${padR(r.mapId, 13)} | ${fp} | ${r.redId}(${r.redBreeds.join('/')}) vs ${r.blueId}(${r.blueBreeds.join('/')}) -> ${padR(w, 24)} (${padL(r.durationSec.toFixed(1) + 's', 5)}, ${padR(r.reason, 7)}) | alive ${r.redAlive}-${r.blueAlive} hp ${r.redHpPct}%-${r.blueHpPct}% dmg ${r.redDamage}-${r.blueDamage}`
        );
        if (r.replayFile) console.log(`      replay: ${r.replayFile}`);
      }
    }
  } else if (cmd === 'stats') {
    const { sourceLabel, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    const filtered = tournament.filterMatches(matches, filter);
    const report = tournament.computeStats(filtered, filter.team);

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, ...report }, null, 2));
    } else {
      console.log(
        `Source: ${sourceLabel} | Matches: ${report.totalMatches}${report.focusTeam ? ` | Focus: ${report.focusTeam}` : ''}\n`
      );
      if (report.focusTeam) {
        console.log('Overall:');
        printSplitRow(report.focusTeam, report.overall);
        console.log(
          `  KO W/L: ${report.overall.koWins}/${report.overall.koLosses} | Timeout W/L: ${report.overall.timeoutWins}/${report.overall.timeoutLosses} | Boxes/g: ${report.overall.avgBoxes} | Tomes/g: ${report.overall.avgTomes} | Avg/Max ms: ${report.overall.avgDecisionMs}/${report.overall.maxDecisionMs} | Faults: ${report.overall.totalFaults}`
        );
      } else {
        console.log('By Team:');
        for (const [id, st] of Object.entries(report.byTeam).sort((a, b) => b[1].winPct - a[1].winPct)) {
          printSplitRow(id, st);
        }
      }

      console.log('\nBy Map:');
      for (const [m, st] of Object.entries(report.byMap)) {
        printSplitRow(m, st);
      }

      console.log('\nBy Side & Draft Order:');
      printSplitRow('RED (Team 0)', report.bySide.red);
      printSplitRow('BLUE (Team 1)', report.bySide.blue);
      printSplitRow('First Pick', report.byPickOrder.first);
      printSplitRow('Second Pick', report.byPickOrder.second);

      if (report.focusTeam && Object.keys(report.byOpponent).length > 0) {
        console.log('\nBy Opponent:');
        for (const [opp, st] of Object.entries(report.byOpponent).sort((a, b) => b[1].winPct - a[1].winPct)) {
          printSplitRow(`vs ${opp}`, st);
        }
      }
    }
  } else if (cmd === 'bp') {
    const { sourceLabel, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    const filtered = tournament.filterMatches(matches, filter);
    const report = tournament.computeBpAnalysis(filtered, {
      team: filter.team,
      whenBanned: typeof args['when-banned'] === 'string' ? args['when-banned'] : undefined,
      vsBreed: typeof args['vs-breed'] === 'string' ? args['vs-breed'] : undefined,
    });

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, ...report }, null, 2));
    } else {
      console.log(
        `Source: ${sourceLabel} | Matches: ${report.totalMatches}${report.focusTeam ? ` | Team: ${report.focusTeam}` : ''}${report.whenBannedFilter ? ` | When banned: ${report.whenBannedFilter}` : ''}${report.vsBreedFilter ? ` | Responding to enemy: ${report.vsBreedFilter}` : ''}\n`
      );
      console.log('Breed Pick & Win Rates (pick% = picks / unbanned games):');
      console.log(
        `  ${padR('Breed', 8)} ${padL('Picks', 5)} ${padL('Unban', 5)} ${padL('Pick%', 6)} ${padL('1stPk', 5)} ${padL('S1/S2/S3', 9)} ${padL('Win%', 6)} ${padL('AvgHP', 6)}`
      );
      for (const b of report.breeds) {
        const steps = `${b.stepCounts[0]}/${b.stepCounts[1]}/${b.stepCounts[2]}`;
        console.log(
          `  ${padR(b.breed, 8)} ${padL(b.picks, 5)} ${padL(b.unbannedOpportunities, 5)} ${padL(b.pickRatePct.toFixed(1) + '%', 6)} ${padL(b.firstPickCount, 5)} ${padL(steps, 9)} ${padL(b.winPct.toFixed(1) + '%', 6)} ${padL(b.avgHpLeftPct.toFixed(0) + '%', 6)}`
        );
      }

      if (Object.keys(report.byMapTopPicks).length > 0) {
        console.log('\nTop Picks by Map:');
        for (const [m, arr] of Object.entries(report.byMapTopPicks)) {
          const top = arr
            .slice(0, 5)
            .map((x) => `${x.breed}(${x.picks}, ${x.winPct.toFixed(0)}%)`)
            .join(', ');
          console.log(`  ${padR(m, 14)} ${top}`);
        }
      }

      if (report.topComps.length > 0) {
        console.log('\nTop 3-Cat Compositions:');
        for (const c of report.topComps.slice(0, 8)) {
          console.log(
            `  ${padR(c.comp, 28)} picks=${padL(c.picks, 3)}  wins=${padL(c.wins, 3)}  (${c.winPct.toFixed(0)}%)`
          );
        }
      }
    }
  } else if (cmd === 'timeline') {
    const targetRef = positionals[1] ?? args.replay ?? args.source;
    const rp = resolveReplayPath(targetRef);
    if (!rp) {
      throw new Error(`Replay file not found: ${targetRef ?? '(missing replay filename)'}`);
    }
    const replay = JSON.parse(fs.readFileSync(rp, 'utf8'));
    warnOldRules([replay], tournament.RULES_VERSION);
    const checkpointSec = args.checkpoint !== undefined ? Number(args.checkpoint) : 15;
    const report = tournament.extractReplayTimeline(replay, { checkpointIntervalSec: checkpointSec });

    const kindsFilter =
      typeof args.kinds === 'string'
        ? new Set(
            args.kinds
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        : null;
    const events = kindsFilter ? report.events.filter((e) => kindsFilter.has(e.kind)) : report.events;

    if (AS_JSON) {
      console.log(JSON.stringify({ ...report, events }, null, 2));
    } else {
      console.log(`Timeline: ${path.basename(rp)} (${report.mapName}, seed=${report.seed})\n`);
      console.log('Snake Draft:');
      for (const s of report.draft.steps) {
        const side = s.team === 0 ? `RED(${report.teams[0].id})` : `BLUE(${report.teams[1].id})`;
        console.log(`  #${s.step + 1} ${padR(side, 24)} -> ${padR(s.breed, 7)}${s.reason ? ` — ${s.reason}` : ''}`);
      }
      console.log('\nEvents:');
      for (const ev of events) {
        console.log(`  [${padL(ev.t.toFixed(1) + 's', 6)}] ${ev.summary}`);
      }
    }
  } else if (cmd === 'inspect') {
    const targetRef = positionals[1] ?? args.replay ?? args.source;
    const rp = resolveReplayPath(targetRef);
    if (!rp) {
      throw new Error(`Replay file not found: ${targetRef ?? '(missing replay filename)'}`);
    }
    const replay = JSON.parse(fs.readFileSync(rp, 'utf8'));
    warnOldRules([replay], tournament.RULES_VERSION);
    const fromSec = args.from !== undefined ? Number(args.from) : 0;
    const toSec = args.to !== undefined ? Number(args.to) : fromSec + 10;
    const stepSec = args.step !== undefined ? Number(args.step) : 0.5;
    let catIds =
      typeof args.cats === 'string'
        ? args.cats
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n))
        : undefined;
    if (!catIds && typeof args.team === 'string') {
      const teamMeta = replay.teams.find((t) => t.id === args.team);
      if (teamMeta) catIds = teamMeta.slots;
    }

    const report = tournament.inspectReplayWindow(replay, { fromSec, toSec, stepSec, catIds });

    if (AS_JSON) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Inspect: ${path.basename(rp)} | ${report.mapName} | [${report.fromSec}s .. ${report.toSec}s] step=${report.stepSec}s\n`
      );
      for (const sample of report.samples) {
        console.log(`=== t=${sample.t.toFixed(2)}s (tick ${sample.tick}) ===`);
        for (const c of sample.cats) {
          const side = c.team === 0 ? 'R' : 'B';
          const hp = c.alive ? `${c.hp}/${c.maxHp}` : 'KO';
          const extras = [
            c.skillActive ? `ULT:${c.skillActive}` : `u=${Math.round(c.skillMeter)}`,
            c.holding ? `hold=${c.holding}` : '',
            ...c.buffs,
            ...c.status,
            c.bath ? `wet=${c.bath.wet}${c.bath.nearDryer ? ',dryer' : ''}${c.bath.sliding ? ',slide' : ''}` : '',
            c.snow
              ? `${c.snow.onSnow ? 'snow' : c.snow.nearGrill ? 'grill' : 'deck'}${c.snow.chilled ? ',CHILL' : ''}${c.snow.packing ? ',pack' : ''}`
              : '',
          ]
            .filter(Boolean)
            .join(' ');
          const btns = c.input.buttons.length > 0 ? ` [${c.input.buttons.join(',')}]` : '';
          console.log(
            `  ${side}#${c.id} ${padR(c.breed, 7)} | hp ${padL(hp, 9)} en ${padL(c.energy.toFixed(0), 3)} sp ${c.springs} | pos(${padL(c.pos.x, 4)},${padL(c.pos.y, 4)},z=${padL(c.z, 3)}) | ${extras}${btns}`
          );
        }
      }
    }
  } else if (cmd === 'profile') {
    const { sourceLabel, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    const filtered = tournament.filterMatches(matches, filter);
    const limit = args.limit !== undefined ? Math.max(1, Number(args.limit)) : 24;

    const replays = [];
    for (const m of filtered) {
      if (replays.length >= limit) break;
      if (!m.replayFile) continue;
      const rp = resolveReplayPath(m.replayFile);
      if (!rp) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(rp, 'utf8'));
        if (parsed?.version === 1 && Array.isArray(parsed?.frames)) replays.push(parsed);
      } catch {
        // Skip unreadable replay
      }
    }

    if (replays.length === 0) {
      throw new Error(
        `No replay files found for profile (matched ${filtered.length} games from ${sourceLabel}). Run matches/league with --save-replays first or pass --replays-dir.`
      );
    }

    warnOldRules(replays, tournament.RULES_VERSION);
    const report = tournament.profileReplays(replays, filter.team);

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, ...report }, null, 2));
    } else {
      console.log(
        `Behavior Profile | Source: ${sourceLabel} | Re-simulated ${report.replaysAnalyzed}/${filtered.length} replays\n`
      );
      for (const t of report.teams) {
        console.log(`=== ${t.agentId} (${t.games}g, ${t.wins}W, ${t.winPct.toFixed(1)}%) ===`);
        console.log(
          `  Damage taken/g: total=${t.avgDamageTakenTotal} | env: boundary=${t.avgDamageTakenEnv.boundary}, cold=${t.avgDamageTakenEnv.cold}, wet=${t.avgDamageTakenEnv.wet}, pee=${t.avgDamageTakenEnv.pee}`
        );
        console.log(
          `  Positioning:    highGround(z>=35)=${t.highGroundPct}% | treehouseCanopy(z>=140)=${t.canopyPct}%`
        );
        console.log(
          `  Combat/g:       melee=${t.avgMeleeSwingsPerGame}, shots=${t.avgShotsFiredPerGame}, dashes=${t.avgDashesPerGame}, jumps=${t.avgJumpsPerGame}, ults=${t.avgSkillCastsPerGame}`
        );
        console.log(
          `  Team/Items:     revives attempt/done/int=${t.revivesAttempted}/${t.revivesCompleted}/${t.revivesInterrupted} | kitchenPicks/g=${t.kitchenItemsPickedPerGame}, cansOpened/g=${t.cansOpenedPerGame}, seesawLaunches/g=${t.seesawLaunchesPerGame}`
        );
        console.log(`  Food:           meals/g=${t.mealsPerGame} | wellFedTime=${t.wellFedPct}%`);
        if (t.bathroom.games > 0) {
          console.log(
            `  Bathroom (${t.bathroom.games}g):  avgWet=${t.bathroom.avgWetness}, refillTime=${t.bathroom.refillTimePct}%, dryerTime=${t.bathroom.dryerTimePct}%, fluffs/g=${t.bathroom.fluffsPerGame}`
          );
        }
        if (t.snowBackyard.games > 0) {
          console.log(
            `  SnowYard (${t.snowBackyard.games}g):  onSnow=${t.snowBackyard.snowTimePct}%, chilled=${t.snowBackyard.chilledTimePct}%, nearGrill=${t.snowBackyard.grillTimePct}%, snowballsPacked/g=${t.snowBackyard.snowballsPackedPerGame}`
          );
        }
      }
    }
  } else {
    throw new Error(`Unknown command "${cmd}". Run with --help to see available commands.`);
  }
} finally {
  await server.close();
}
