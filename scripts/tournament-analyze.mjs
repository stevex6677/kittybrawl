// Agent-Friendly 3v3 AI Tournament Match & Replay Analyzer
//
// Usage:
//   npm run tournament:analyze -- <command> [target] [options]
//
// Commands:
//   digest             One-command post-match report (stats + BP + per-map mechanics + anomalies + game picks)
//   games              Filter & list matches (with game indices, replay filenames & box-score stats)
//   stats              Macro win rates & metrics by map (with 1st/2nd pick split), side, pick order, opponent
//   bp                 Draft analysis (true availability pick%, 1st-pick win%, comps, --drafts table)
//   profile            Batch re-simulate replays with full CoreEvent telemetry (supports --by-map & --all)
//   timeline [replay]  Re-simulate one replay into a timestamped tactical event timeline (or use --game <N>)
//   inspect [replay]   Re-simulate one replay and dump per-cat snapshots in [from, to] (or use --game <N>)
//
// Global / Filter Options:
//   --source <path>      League bundle dir, league JSON, replay JSON, or replay dir (default: latest league)
//   --replays-dir <dir>  Optional explicit replay dir (auto-resolved from --source bundle when omitted!)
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
//   digest:   --limit <n|all> (default 240, stratified across maps when capped)
//   games:    --sort game|duration|hp|damage|revives|ults  --desc  --limit <n>
//   bp:       --when-banned <breed>  --vs-breed <breed>  --drafts
//   profile:  --by-map  --all  --limit <n|all> (default 60, stratified across maps)
//   timeline: --game <N>  --checkpoint <sec> (default 15, 0=off)  --kinds <ko,skill_cast,...>
//   inspect:  --game <N>  --from <sec> (default 0)  --to <sec> (default from+10)  --step <sec> (default 0.5)  --cats <0,2,4>

import fs from 'node:fs';
import path from 'node:path';
import {
  createTournamentViteServer,
  findLatestLeagueJson,
  parseCliArgs,
  REPLAYS_DIR,
  resolveReplaySearchDirs,
  RESULTS_DIR,
  ROOT_DIR,
} from './tournament-loader.mjs';

const rawArgv = process.argv.slice(2);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Tournament Analyzer

Usage:
  npm run tournament:analyze -- <command> [replayFile] [options]

Commands:
  digest             One-command post-match diagnostic report (recommended starting point!)
  games              List & filter matches with game indices, replay filenames & summary stats
  stats              Aggregate win rates & metrics by map (incl. 1st/2nd pick), side, opponent
  bp                 Draft preferences, availability pick%, 1st-pick win%, comps, --drafts table
  profile            Batch re-simulate replays for CoreEvent combat/economy/ult/map-mechanic telemetry
  timeline [replay]  Re-simulate a replay into a timestamped tactical event timeline (or pass --game <N>)
  inspect [replay]   Re-simulate a replay and dump per-cat snapshots in [--from, --to] (or pass --game <N>)

Common Options:
  --source <path>        Self-contained league bundle dir, league JSON, replay JSON, or replay dir
  --replays-dir <dir>    Optional replay directory override (auto-resolved from --source bundle)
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
  --json                 Emit machine-readable JSON instead of formatted tables

Command Options:
  digest:   --limit <n|all> (default 240, stratified across maps when capped)
  games:    --sort game|duration|hp|damage|revives|ults  --desc  --limit <n>
  bp:       --when-banned <breed>  --vs-breed <breed>  --drafts
  profile:  --by-map  --all  --limit <n|all> (default 60, stratified across maps)
  timeline: --game <N>  --checkpoint <sec> (default 15, 0=disable)  --kinds <kind1,kind2>
  inspect:  --game <N>  --from <sec>  --to <sec>  --step <sec> (default 0.5)  --cats <0,2,4>

Examples:
  npm run tournament:analyze -- digest --source tournament/results/<run-id> --team Neon
  npm run tournament:analyze -- bp --source tournament/results/<run-id> --team Neon --drafts
  npm run tournament:analyze -- profile --source tournament/results/<run-id> --by-map --all
  npm run tournament:analyze -- timeline --source tournament/results/<run-id> --game 22 --checkpoint 10
  npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 22 --from 0 --to 12 --step 1.5`);
}

// Extract positional arguments (command + optional replay target) while preserving --flag values
const BOOLEAN_FLAGS = new Set(['json', 'help', 'h', 'desc', 'by-map', 'all', 'drafts']);
const positionals = [];
for (let i = 0; i < rawArgv.length; i++) {
  const cur = rawArgv[i];
  if (cur.startsWith('--')) {
    const flagName = cur.slice(2);
    const next = rawArgv[i + 1];
    if (!BOOLEAN_FLAGS.has(flagName) && next !== undefined && !next.startsWith('--')) i++;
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
const EXPLICIT_REPLAYS_DIR = typeof args['replays-dir'] === 'string' ? args['replays-dir'] : null;

function resolveReplayPath(ref, searchDirs = [REPLAYS_DIR]) {
  if (!ref) return null;
  const candidates = [path.resolve(ref)];
  for (const dir of searchDirs) {
    candidates.push(path.join(dir, ref));
    candidates.push(path.join(dir, path.basename(ref)));
  }
  candidates.push(path.join(REPLAYS_DIR, ref));
  candidates.push(path.join(ROOT_DIR, ref));
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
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

function formatSourceLabel(fullPath) {
  const rel = path.relative(ROOT_DIR, fullPath);
  return rel && !rel.startsWith('..') ? rel : fullPath;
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
      const searchDirs = resolveReplaySearchDirs(REPLAYS_DIR, null, EXPLICIT_REPLAYS_DIR);
      return {
        sourcePath: REPLAYS_DIR,
        sourceLabel: formatSourceLabel(REPLAYS_DIR),
        rulesVersion: null,
        replaySearchDirs: searchDirs,
        matches: loadMatchesFromReplayDir(searchDirs[0] ?? REPLAYS_DIR),
      };
    }
  }

  if (!fs.existsSync(target)) {
    throw new Error(`Source path not found: ${sourceArg}`);
  }

  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    // Self-contained league bundle directory (`<run-id>/league.json` + `<run-id>/replays/`)
    const bundleLeague = path.join(target, 'league.json');
    if (fs.existsSync(bundleLeague) && fs.statSync(bundleLeague).isFile()) {
      const ds = loadDataset(bundleLeague);
      return { ...ds, sourceLabel: formatSourceLabel(target), sourcePath: target };
    }
    const replays = loadMatchesFromReplayDir(target);
    if (replays.length > 0) {
      return {
        sourcePath: target,
        sourceLabel: formatSourceLabel(target),
        rulesVersion: null,
        replaySearchDirs: resolveReplaySearchDirs(target, null, EXPLICIT_REPLAYS_DIR),
        matches: replays,
      };
    }
    const nestedReplaysDir = path.join(target, 'replays');
    if (fs.existsSync(nestedReplaysDir) && fs.statSync(nestedReplaysDir).isDirectory()) {
      const nestedReplays = loadMatchesFromReplayDir(nestedReplaysDir);
      if (nestedReplays.length > 0) {
        return {
          sourcePath: target,
          sourceLabel: formatSourceLabel(target),
          rulesVersion: null,
          replaySearchDirs: resolveReplaySearchDirs(target, null, EXPLICIT_REPLAYS_DIR),
          matches: nestedReplays,
        };
      }
    }
    const latestInDir = findLatestLeagueJson(target);
    if (latestInDir) return loadDataset(latestInDir);
    return {
      sourcePath: target,
      sourceLabel: formatSourceLabel(target),
      rulesVersion: null,
      replaySearchDirs: resolveReplaySearchDirs(target, null, EXPLICIT_REPLAYS_DIR),
      matches: [],
    };
  }

  const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
  const replaySearchDirs = resolveReplaySearchDirs(target, parsed, EXPLICIT_REPLAYS_DIR);

  if (parsed?.version === 1 && parsed?.summary) {
    return {
      sourcePath: target,
      sourceLabel: formatSourceLabel(target),
      rulesVersion: parsed.rulesVersion ?? null,
      replaySearchDirs,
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
        const rp = resolveReplayPath(m.replayFile, replaySearchDirs);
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
    return {
      sourcePath: target,
      sourceLabel: formatSourceLabel(target),
      rulesVersion: parsed.rulesVersion ?? null,
      replaySearchDirs,
      matches,
    };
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

function parseLimit(raw, defaultLimit) {
  if (args.all) return 0;
  if (raw === undefined || raw === true) return defaultLimit;
  if (String(raw).toLowerCase() === 'all') return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : defaultLimit;
}

function padL(v, n) {
  return String(v).padStart(n);
}
function padR(v, n) {
  return String(v).padEnd(n);
}

function printSplitRow(label, st, showPickSplit = false) {
  const wld = `${st.wins}-${st.losses}-${st.draws}`;
  const pickCol = showPickSplit
    ? `  1st/2nd ${padL(`${st.firstPickWinPct.toFixed(0)}%/${st.secondPickWinPct.toFixed(0)}%`, 9)}`
    : '';
  console.log(
    `  ${padR(label, 18)} ${padL(st.games, 4)}g  ${padL(wld, 9)}  ${padL(st.winPct.toFixed(1) + '%', 6)}${pickCol}  hp ${padL(st.avgHpPct.toFixed(0) + '%', 4)}  dur ${padL(st.avgDurationSec.toFixed(1) + 's', 5)}  dmg ${padL(st.avgDamageDealt.toFixed(0), 4)}/${padL(st.avgDamageTaken.toFixed(0), 4)}  heal ${padL(st.avgHealingDone.toFixed(0), 3)}  rev ${padL(st.avgRevives.toFixed(2), 4)}  ult ${padL(st.avgUlts.toFixed(2), 4)}`
  );
}

function formatCauseTop(causes, maxItems = 5) {
  const entries = Object.entries(causes).slice(0, maxItems);
  if (entries.length === 0) return '-';
  return entries.map(([k, v]) => `${k}:${v}`).join(', ');
}

function printTeamProfile(t, mapContext = null) {
  console.log(`=== ${t.agentId} (${t.games}g, ${t.wins}W, ${t.winPct.toFixed(1)}%) ===`);
  console.log(
    `  Damage/g:       dealt=${t.avgDamageDealt}, taken=${t.avgDamageTakenTotal} | env(disjoint): boundary=${t.avgDamageTakenEnv.boundary}, cold=${t.avgDamageTakenEnv.cold}, wet=${t.avgDamageTakenEnv.wet}, pee=${t.avgDamageTakenEnv.pee}`
  );
  console.log(
    `  Positioning:    highGround(z>=35)=${t.highGroundPct}% | veryHigh(z>=85)=${t.veryHighPct}%` +
      (mapContext === 'courtyard' || (!mapContext && t.catLoftReachPct > 0)
        ? ` | catLoftReach=${t.catLoftReachPct}%`
        : '') +
      (mapContext === 'kitchen' || (!mapContext && t.kitchenCounterPct > 0)
        ? ` | kitchenCounter=${t.kitchenCounterPct}%, perch(z>=160)=${t.kitchenPerchPct}% (${t.kitchenPerchReachPct}%g)`
        : '') +
      (mapContext === 'treehouse' || (!mapContext && t.treehouse.games > 0)
        ? ` | canopy=${t.treehouse.canopyTimePct}% (${t.treehouse.canopyReachPct}%g)`
        : '')
  );
  console.log(
    `  Combat/g:       melee=${t.avgMeleeSwingsPerGame} (hits=${t.meleeHitsPerGame}, hitRate=${t.meleeHitRatePct}%, combatWhiffs=${t.meleeCombatWhiffsPerGame}) | shots=${t.avgShotsFiredPerGame} (norm=${t.shotsNormalPerGame}, pwr=${t.shotsPowerPerGame}, mega=${t.shotsMegaPerGame}) | dashes=${t.avgDashesPerGame}, jumps=${t.avgJumpsPerGame}`
  );
  console.log(
    `  Hits/g:         landed=[${formatCauseTop(t.hitsLandedByCausePerGame, 6)}] | taken=[${formatCauseTop(t.hitsTakenByCausePerGame, 6)}]`
  );
  console.log(
    `  Economy/Cohes:  avgEnergy=${t.avgEnergyPct}% | lowEnergy(<70%)=${t.lowEnergyTimePct}% | wellFed=${t.wellFedPct}% | zoomies=${t.zoomiesTimePct}% | shield=${t.shieldTimePct}% | spread=${t.avgTeamSpreadPx}px | iso1v2=${t.isolated1v2RatePct}%`
  );
  console.log(
    `  Support/Revive: rev=${t.revivesCompleted}/${t.revivesAttempted} (${t.reviveSuccessPct}%, int=${t.revivesInterrupted}) | meals=${t.mealsPerGame}/g (feeder=${t.feederEatSecPerGame}s, treat=${t.treatEatSecPerGame}s, can=${t.canEatSecPerGame}s) | healPack=${t.healPackSecPerGame}s (expired=${t.healPackExpiredTotal}) | heater=${t.spaceHeaterSecPerGame}s`
  );
  console.log(
    `  Items/Props/g:  boxes=${t.boxesBrokenPerGame} (highPerch=${t.highPerchBoxesBrokenPerGame}, shower=${t.showerBoxesBrokenPerGame}) | props=${t.propsBrokenPerGame} (stuns=${t.propStunHitsInflictedPerGame}) | items: pan=${t.itemPickupsPerGame.pan}, plate=${t.itemPickupsPerGame.plate}(rack=${t.rackPlatePickupsPerGame}), bowl=${t.itemPickupsPerGame.bowl}, pillow=${t.itemPickupsPerGame.pillow}(wallSplat=${t.pillowWallSplatsInflictedPerGame}/${t.pillowWallSplatsTakenPerGame}), can=${t.itemPickupsPerGame.can}(open=${t.cansOpenedPerGame})`
  );
  const um = t.ultMetrics;
  console.log(
    `  Ults:           ${t.avgSkillCastsPerGame}/g | laser=${um.laserCrashes}/${um.laserHooked}(${um.laserCrashRatePct}% crash) | bunny=${um.bunnyGrabs}/${um.bunnyGrabs + um.bunnyWhiffs}(${um.bunnyGrabRatePct}%) | hiss=${um.hissHits}/${um.hissBlasts} | rampSlam=${um.rampageSlamHits}/${um.rampageSlams} | roombaZap=${um.roombaZapped}`
  );
  if ((!mapContext || mapContext === 'bathroom') && t.bathroom.games > 0) {
    const b = t.bathroom;
    console.log(
      `  Bathroom (${b.games}g):  avgWet=${b.avgWetness}, refill=${b.refillTimePct}% (${b.refillsPerGame}/g), powerShots=${b.powerShotsPerGame}/g, dryer=${b.dryerTimePct}% (${b.fluffsPerGame} fluff/g), mat/slip=${b.matTimePct}%/${b.slipperyTimePct}%, shower=${b.showerTimePct}%`
    );
  }
  if ((!mapContext || mapContext === 'snow-backyard') && t.snowBackyard.games > 0) {
    const sb = t.snowBackyard;
    console.log(
      `  SnowYard (${sb.games}g):  onSnow=${sb.snowTimePct}%, chilled=${sb.chilledTimePct}%, grill=${sb.grillTimePct}%, deck=${sb.deckTimePct}%, furn=${sb.furnitureTimePct}%, heater=${sb.inHeaterTimePct}%, packed=${sb.snowballsPackedPerGame}/g (inHeater=${sb.snowballsPackedInHeaterPerGame}/g)`
    );
  }
  if ((!mapContext || mapContext === 'treehouse') && t.treehouse.games > 0) {
    const th = t.treehouse;
    console.log(
      `  Treehouse(${th.games}g):  canopyReach=${th.canopyReachPct}% (${th.canopyTimePct}%t), seesaw=${th.seesawLaunchesPerGame}/g (low=${th.seesawLowSlamsPerGame}, waveHit=${th.seesawWaveHitsPerGame}), ladder=${th.ladderStartsPerGame}/${th.ladderCompletesPerGame}/${th.ladderDropsPerGame} (start/top/drop), megaSp=${th.canopyMegaSpringsPerGame}/g, canBox=${th.canopyBoxesPerGame}/g, falls=${th.canopyFallsPerGame}/g`
    );
  }
}

function loadReplaysForMatches(matches, replaySearchDirs) {
  const replays = [];
  for (const m of matches) {
    if (!m.replayFile) continue;
    const rp = resolveReplayPath(m.replayFile, replaySearchDirs);
    if (!rp) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(rp, 'utf8'));
      if (parsed?.version === 1 && Array.isArray(parsed?.frames)) replays.push(parsed);
    } catch {
      // Skip unreadable replay
    }
  }
  return replays;
}

/** Resolves a single replay either from positional filename OR `--game <N>` against `--source`. */
function resolveSingleReplay(positionalRef) {
  const gameArg = args.game ?? (positionalRef && /^#?\d+$/.test(positionalRef) ? positionalRef : null);
  if (gameArg !== null && gameArg !== undefined && gameArg !== true) {
    const gameNum = Number(String(gameArg).replace(/^#/, ''));
    const ds = loadDataset(args.source ?? args.league);
    const found = ds.matches.find((m) => m.gameIndex === gameNum);
    if (!found) {
      throw new Error(`Game #${gameNum} not found in ${ds.sourceLabel} (available: 1..${ds.matches.length}).`);
    }
    if (!found.replayFile) {
      throw new Error(`Game #${gameNum} in ${ds.sourceLabel} has no saved replayFile.`);
    }
    const rp = resolveReplayPath(found.replayFile, ds.replaySearchDirs);
    if (!rp) {
      throw new Error(
        `Replay "${found.replayFile}" for game #${gameNum} not found in: ${ds.replaySearchDirs.join(', ')}`
      );
    }
    return { replayPath: rp, gameIndex: gameNum };
  }

  const targetRef = positionalRef ?? args.replay ?? args.source;
  const searchDirs = args.source
    ? loadDataset(args.source).replaySearchDirs
    : resolveReplaySearchDirs(null, null, EXPLICIT_REPLAYS_DIR);
  const rp = resolveReplayPath(targetRef, searchDirs);
  if (!rp) {
    throw new Error(`Replay file not found: ${targetRef ?? '(pass a replay filename or --source <dir> --game <N>)'}`);
  }
  return { replayPath: rp, gameIndex: null };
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
    const { sourceLabel, rulesVersion, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    const filtered = tournament.filterMatches(matches, filter);
    const report = tournament.computeStats(filtered, filter.team);

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, rulesVersion, ...report }, null, 2));
    } else {
      console.log(
        `Source: ${sourceLabel}${rulesVersion ? ` (rules v${rulesVersion})` : ''} | Matches: ${report.totalMatches}${report.focusTeam ? ` | Focus: ${report.focusTeam}` : ''}\n`
      );
      if (report.focusTeam) {
        console.log('Overall:');
        printSplitRow(report.focusTeam, report.overall, true);
        console.log(
          `  KO W/L: ${report.overall.koWins}/${report.overall.koLosses} | Timeout W/L: ${report.overall.timeoutWins}/${report.overall.timeoutLosses} | Alive: ${report.overall.avgAlive}/3 | Boxes/g: ${report.overall.avgBoxes} | Tomes/g: ${report.overall.avgTomes} | Avg/Max ms: ${report.overall.avgDecisionMs}/${report.overall.maxDecisionMs} | Faults: ${report.overall.totalFaults}`
        );
      } else {
        console.log('By Team:');
        for (const [id, st] of Object.entries(report.byTeam).sort((a, b) => b[1].winPct - a[1].winPct)) {
          printSplitRow(id, st, true);
        }
      }

      console.log('\nBy Map:');
      for (const [m, st] of Object.entries(report.byMap)) {
        printSplitRow(m, st, Boolean(report.focusTeam));
      }

      console.log('\nBy Side & Draft Order:');
      printSplitRow('RED (Team 0)', report.bySide.red);
      printSplitRow('BLUE (Team 1)', report.bySide.blue);
      printSplitRow('First Pick', report.byPickOrder.first);
      printSplitRow('Second Pick', report.byPickOrder.second);

      if (report.focusTeam && Object.keys(report.byOpponent).length > 0) {
        console.log('\nBy Opponent:');
        for (const [opp, st] of Object.entries(report.byOpponent).sort((a, b) => b[1].winPct - a[1].winPct)) {
          printSplitRow(`vs ${opp}`, st, true);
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
        `Source: ${sourceLabel} | Matches: ${report.totalMatches} (${report.totalDrafts} drafts)${report.focusTeam ? ` | Team: ${report.focusTeam}` : ''}${report.whenBannedFilter ? ` | When banned: ${report.whenBannedFilter}` : ''}${report.vsBreedFilter ? ` | Responding to enemy: ${report.vsBreedFilter}` : ''}\n`
      );
      console.log('Breed Draft Priority & Win Rates (Avail% = drafts picked / drafts available on our turn):');
      console.log(
        `  ${padR('Breed', 8)} ${padL('Drft', 7)} ${padL('Avail%', 7)} ${padL('Unban%', 7)} ${padL('1stPk(W%)', 11)} ${padL('S1/S2/S3', 9)} ${padL('Win%', 6)} ${padL('AvgHP', 6)}`
      );
      for (const b of report.breeds) {
        const drft = `${b.draftPicks}/${b.draftsAvailable}`;
        const fpStr = b.firstPickDrafts > 0 ? `${b.firstPickDrafts}(${b.firstPickWinPct.toFixed(0)}%)` : '-';
        const steps = `${b.stepCounts[0]}/${b.stepCounts[1]}/${b.stepCounts[2]}`;
        console.log(
          `  ${padR(b.breed, 8)} ${padL(drft, 7)} ${padL(b.availPickRatePct.toFixed(1) + '%', 7)} ${padL(b.pickRatePct.toFixed(1) + '%', 7)} ${padL(fpStr, 11)} ${padL(steps, 9)} ${padL(b.winPct.toFixed(1) + '%', 6)} ${padL(b.avgHpLeftPct.toFixed(0) + '%', 6)}`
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
        for (const c of report.topComps.slice(0, 10)) {
          console.log(
            `  ${padR(c.comp, 28)} picks=${padL(c.picks, 3)}  wins=${padL(c.wins, 3)}  (${c.winPct.toFixed(0)}%)`
          );
        }
      }

      if (args.drafts && report.drafts.length > 0) {
        console.log(`\nPer-Draft Breakdown (${report.drafts.length} drafts):`);
        for (const d of report.drafts) {
          const fpTag = d.firstPickAgent === d.teamAgent ? '1st' : '2nd';
          console.log(
            `  D#${padL(d.draftIndex, 2)} [${fpTag}] ban=[${d.bannedBreeds.join(',')}] | ${d.teamAgent}[${d.teamBreeds.join('/')}] vs ${d.oppAgent}[${d.oppBreeds.join('/')}] -> ${d.wins}-${d.losses}${d.draws ? `-${d.draws}D` : ''} (${d.winPct.toFixed(0)}%)`
          );
        }
      }
    }
  } else if (cmd === 'timeline') {
    const { replayPath, gameIndex } = resolveSingleReplay(positionals[1]);
    const replay = JSON.parse(fs.readFileSync(replayPath, 'utf8'));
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
      console.log(JSON.stringify({ gameIndex, ...report, events }, null, 2));
    } else {
      console.log(
        `Timeline: ${gameIndex ? `Game #${gameIndex} | ` : ''}${path.basename(replayPath)} (${report.mapName}, seed=${report.seed})\n`
      );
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
    const { replayPath, gameIndex } = resolveSingleReplay(positionals[1]);
    const replay = JSON.parse(fs.readFileSync(replayPath, 'utf8'));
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
      console.log(JSON.stringify({ gameIndex, ...report }, null, 2));
    } else {
      console.log(
        `Inspect: ${gameIndex ? `Game #${gameIndex} | ` : ''}${path.basename(replayPath)} | ${report.mapName} | [${report.fromSec}s .. ${report.toSec}s] step=${report.stepSec}s\n`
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
    const { sourceLabel, replaySearchDirs, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    const filtered = tournament.filterMatches(matches, filter);
    const limit = parseLimit(args.limit, 60);
    const sampled = tournament.selectStratifiedMatches(filtered, limit);
    const replays = loadReplaysForMatches(sampled, replaySearchDirs);

    if (replays.length === 0) {
      throw new Error(
        `No replay files found for profile (matched ${filtered.length} games from ${sourceLabel}; searched: ${replaySearchDirs.join(', ')}). Run league/match with --save-replays first or pass --replays-dir.`
      );
    }

    warnOldRules(replays, tournament.RULES_VERSION);
    const byMap = Boolean(args['by-map']);
    const report = tournament.profileReplays(replays, { focusTeam: filter.team, byMap });

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, totalMatched: filtered.length, ...report }, null, 2));
    } else {
      console.log(
        `Behavior Profile | Source: ${sourceLabel} | Re-simulated ${report.replaysAnalyzed}/${filtered.length} replays${limit > 0 && filtered.length > limit ? ' (stratified across maps)' : ''}\n`
      );
      for (const t of report.teams) {
        printTeamProfile(t);
      }
      if (byMap && report.byMap) {
        for (const [mapId, list] of Object.entries(report.byMap)) {
          console.log(`\n-------------------- MAP: ${mapId} --------------------`);
          for (const t of list) {
            printTeamProfile(t, mapId);
          }
        }
      }
    }
  } else if (cmd === 'digest') {
    const { sourceLabel, rulesVersion, replaySearchDirs, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter();
    // Auto-detect focus team if omitted and dataset has teams
    let focusTeam = filter.team;
    if (!focusTeam && matches.length > 0) {
      focusTeam = matches[0].summary.teams[0].agentId;
    }
    if (!focusTeam) {
      throw new Error(`No matches found in ${sourceLabel}.`);
    }
    const filtered = tournament.filterMatches(matches, { ...filter, team: focusTeam });
    const limit = parseLimit(args.limit, 240);
    const sampled = tournament.selectStratifiedMatches(filtered, limit);
    const replays = loadReplaysForMatches(sampled, replaySearchDirs);
    if (replays.length > 0) warnOldRules(replays, tournament.RULES_VERSION);

    const report = tournament.buildDigestReport(filtered, replays, focusTeam);

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, rulesVersion, ...report }, null, 2));
    } else {
      const ov = report.stats.overall;
      const meAll = report.profile.teams.find((t) => t.agentId === focusTeam);
      const oppAll = report.profile.teams.find((t) => t.agentId !== focusTeam);

      console.log(
        `==================== POST-MATCH DIGEST: ${focusTeam} ====================\n` +
          `Source: ${sourceLabel}${rulesVersion ? ` (rules v${rulesVersion})` : ''} | Matches: ${report.totalMatches} (replays re-simulated: ${report.replaysAnalyzed}) | Opponents: ${report.opponents.join(', ') || '-'}\n`
      );

      console.log('1. OVERALL & PICK ORDER');
      printSplitRow(focusTeam, ov, true);
      console.log(
        `  KO W/L: ${ov.koWins}/${ov.koLosses} | Timeout W/L: ${ov.timeoutWins}/${ov.timeoutLosses} | Alive: ${ov.avgAlive}/3 | Red/Blue: ${report.stats.bySide.red.winPct}%/${report.stats.bySide.blue.winPct}% | 1st/2nd Pick: ${report.stats.byPickOrder.first.winPct}%/${report.stats.byPickOrder.second.winPct}% | Avg/Max ms: ${ov.avgDecisionMs}/${ov.maxDecisionMs} | Faults: ${ov.totalFaults}`
      );

      console.log('\n2. BY MAP (SCOREBOARD + MECHANIC DELTAS)');
      for (const [mapId, st] of Object.entries(report.stats.byMap)) {
        printSplitRow(mapId, st, true);
        const list = report.profile.byMap?.[mapId];
        const mMe = list?.find((t) => t.agentId === focusTeam);
        const mOpp = list?.find((t) => t.agentId !== focusTeam);
        if (!mMe) continue;
        const cmp = (a, b, unit = '') => (mOpp ? `${a}${unit} vs ${b}${unit}` : `${a}${unit}`);
        if (mapId === 'courtyard') {
          console.log(
            `      mech: highG=${cmp(mMe.highGroundPct, mOpp?.highGroundPct, '%')} | catLoftReach=${cmp(mMe.catLoftReachPct, mOpp?.catLoftReachPct, '%')} | pillows=${cmp(mMe.itemPickupsPerGame.pillow, mOpp?.itemPickupsPerGame.pillow, '/g')} (wallSplat=${cmp(mMe.pillowWallSplatsInflictedPerGame, mOpp?.pillowWallSplatsInflictedPerGame)}) | props=${cmp(mMe.propsBrokenPerGame, mOpp?.propsBrokenPerGame, '/g')} (stuns=${cmp(mMe.propStunHitsInflictedPerGame, mOpp?.propStunHitsInflictedPerGame)})`
          );
        } else if (mapId === 'bedroom') {
          console.log(
            `      mech: highG=${cmp(mMe.highGroundPct, mOpp?.highGroundPct, '%')} | pillows=${cmp(mMe.itemPickupsPerGame.pillow, mOpp?.itemPickupsPerGame.pillow, '/g')} (wallSplat=${cmp(mMe.pillowWallSplatsInflictedPerGame, mOpp?.pillowWallSplatsInflictedPerGame)}) | props=${cmp(mMe.propsBrokenPerGame, mOpp?.propsBrokenPerGame, '/g')} | oobTaken=${cmp(mMe.avgDamageTakenEnv.boundary, mOpp?.avgDamageTakenEnv.boundary)}`
          );
        } else if (mapId === 'kitchen') {
          const myD = +(mMe.itemPickupsPerGame.plate + mMe.itemPickupsPerGame.bowl).toFixed(2);
          const oppD = mOpp ? +(mOpp.itemPickupsPerGame.plate + mOpp.itemPickupsPerGame.bowl).toFixed(2) : 0;
          console.log(
            `      mech: dishes=${cmp(myD, oppD, '/g')} (rack=${cmp(mMe.rackPlatePickupsPerGame, mOpp?.rackPlatePickupsPerGame)}, hits=${cmp(mMe.hitsLandedByCausePerGame.dish ?? 0, mOpp?.hitsLandedByCausePerGame.dish ?? 0)}) | pans=${cmp(mMe.itemPickupsPerGame.pan, mOpp?.itemPickupsPerGame.pan, '/g')} (hits=${cmp(mMe.hitsLandedByCausePerGame.pan ?? 0, mOpp?.hitsLandedByCausePerGame.pan ?? 0)}) | perch(z>=160)=${cmp(mMe.kitchenPerchReachPct, mOpp?.kitchenPerchReachPct, '%g')} | counter=${cmp(mMe.kitchenCounterPct, mOpp?.kitchenCounterPct, '%')}`
          );
        } else if (mapId === 'bathroom') {
          console.log(
            `      mech: refill=${cmp(mMe.bathroom.refillTimePct, mOpp?.bathroom.refillTimePct, '%')} (${cmp(mMe.bathroom.refillsPerGame, mOpp?.bathroom.refillsPerGame, '/g')}) | pwrShots=${cmp(mMe.bathroom.powerShotsPerGame, mOpp?.bathroom.powerShotsPerGame, '/g')} | avgWet=${cmp(mMe.bathroom.avgWetness, mOpp?.bathroom.avgWetness)} (wetDmg=${cmp(mMe.avgDamageTakenEnv.wet, mOpp?.avgDamageTakenEnv.wet)}) | dryer=${cmp(mMe.bathroom.dryerTimePct, mOpp?.bathroom.dryerTimePct, '%')} | meleeHit=${cmp(mMe.meleeHitRatePct, mOpp?.meleeHitRatePct, '%')}`
          );
        } else if (mapId === 'snow-backyard') {
          console.log(
            `      mech: onSnow=${cmp(mMe.snowBackyard.snowTimePct, mOpp?.snowBackyard.snowTimePct, '%')} | chilled=${cmp(mMe.snowBackyard.chilledTimePct, mOpp?.snowBackyard.chilledTimePct, '%')} (coldDmg=${cmp(mMe.avgDamageTakenEnv.cold, mOpp?.avgDamageTakenEnv.cold)}) | packed=${cmp(mMe.snowBackyard.snowballsPackedPerGame, mOpp?.snowBackyard.snowballsPackedPerGame, '/g')} (inHeater=${cmp(mMe.snowBackyard.snowballsPackedInHeaterPerGame, mOpp?.snowBackyard.snowballsPackedInHeaterPerGame)}) | deck/grill=${mMe.snowBackyard.deckTimePct}%/${mMe.snowBackyard.grillTimePct}%`
          );
        } else if (mapId === 'treehouse') {
          console.log(
            `      mech: canopyReach=${cmp(mMe.treehouse.canopyReachPct, mOpp?.treehouse.canopyReachPct, '%')} (${cmp(mMe.treehouse.canopyTimePct, mOpp?.treehouse.canopyTimePct, '%t')}) | seesaw=${cmp(mMe.treehouse.seesawLaunchesPerGame, mOpp?.treehouse.seesawLaunchesPerGame, '/g')} | ladder=${cmp(mMe.treehouse.ladderStartsPerGame, mOpp?.treehouse.ladderStartsPerGame, '/g')} | megaSp=${cmp(mMe.treehouse.canopyMegaSpringsPerGame, mOpp?.treehouse.canopyMegaSpringsPerGame, '/g')} | cans=${cmp(mMe.itemPickupsPerGame.can, mOpp?.itemPickupsPerGame.can, '/g')} (eat=${cmp(mMe.canEatSecPerGame, mOpp?.canEatSecPerGame, 's')})`
          );
        }
      }

      console.log(`\n3. DRAFT / BP SUMMARY (${report.bp.totalDrafts} drafts)`);
      console.log(
        `  ${padR('Breed', 8)} ${padL('Drft', 7)} ${padL('Avail%', 7)} ${padL('1stPk(W%)', 11)} ${padL('Win%', 6)} ${padL('AvgHP', 6)}`
      );
      for (const b of report.bp.breeds) {
        if (b.picks === 0 && b.draftsAvailable === 0) continue;
        const drft = `${b.draftPicks}/${b.draftsAvailable}`;
        const fpStr = b.firstPickDrafts > 0 ? `${b.firstPickDrafts}(${b.firstPickWinPct.toFixed(0)}%)` : '-';
        console.log(
          `  ${padR(b.breed, 8)} ${padL(drft, 7)} ${padL(b.availPickRatePct.toFixed(1) + '%', 7)} ${padL(fpStr, 11)} ${padL(b.winPct.toFixed(1) + '%', 6)} ${padL(b.avgHpLeftPct.toFixed(0) + '%', 6)}`
        );
      }
      if (report.bp.topComps.length > 0) {
        const bestComps = report.bp.topComps
          .slice(0, 5)
          .map((c) => `${c.comp} (${c.wins}/${c.picks}=${c.winPct.toFixed(0)}%)`)
          .join(' | ');
        console.log(`  Top comps: ${bestComps}`);
      }

      if (meAll) {
        const cmp = (a, b, unit = '') => (oppAll ? `${a}${unit} vs ${b}${unit}` : `${a}${unit}`);
        console.log('\n4. COMBAT, ECONOMY, SUPPORT & ULT HEALTH');
        console.log(
          `  Melee:   hitRate=${cmp(meAll.meleeHitRatePct, oppAll?.meleeHitRatePct, '%')} (${cmp(meAll.meleeHitsPerGame, oppAll?.meleeHitsPerGame, ' hits/g')}, combatWhiffs=${cmp(meAll.meleeCombatWhiffsPerGame, oppAll?.meleeCombatWhiffsPerGame, '/g')})`
        );
        console.log(
          `  Energy:  avg=${cmp(meAll.avgEnergyPct, oppAll?.avgEnergyPct, '%')} | low(<70%)=${cmp(meAll.lowEnergyTimePct, oppAll?.lowEnergyTimePct, '%')} | wellFed=${cmp(meAll.wellFedPct, oppAll?.wellFedPct, '%')} | dashes=${cmp(meAll.avgDashesPerGame, oppAll?.avgDashesPerGame, '/g')}`
        );
        console.log(
          `  Support: revives=${meAll.revivesCompleted}/${meAll.revivesAttempted} (${meAll.reviveSuccessPct}%, int=${meAll.revivesInterrupted}) | healPackExpired=${meAll.healPackExpiredTotal} | feeder/treat/can=${meAll.feederEatSecPerGame}s/${meAll.treatEatSecPerGame}s/${meAll.canEatSecPerGame}s`
        );
        console.log(
          `  Cohes:   spread=${cmp(meAll.avgTeamSpreadPx, oppAll?.avgTeamSpreadPx, 'px')} | iso1v2=${cmp(meAll.isolated1v2RatePct, oppAll?.isolated1v2RatePct, '%')} | zoomies=${cmp(meAll.zoomiesTimePct, oppAll?.zoomiesTimePct, '%')} | shield=${cmp(meAll.shieldTimePct, oppAll?.shieldTimePct, '%')}`
        );
        const um = meAll.ultMetrics;
        console.log(
          `  Ults:    laserCrash=${um.laserCrashes}/${um.laserHooked}(${um.laserCrashRatePct}%) | bunnyGrab=${um.bunnyGrabs}/${um.bunnyGrabs + um.bunnyWhiffs}(${um.bunnyGrabRatePct}%) | hiss=${um.hissHits}/${um.hissBlasts} | rampSlam=${um.rampageSlamHits}/${um.rampageSlams} | roombaZap=${um.roombaZapped}`
        );
        console.log(
          `  Causes:  landed=[${formatCauseTop(meAll.hitsLandedByCausePerGame, 6)}] | taken=[${formatCauseTop(meAll.hitsTakenByCausePerGame, 6)}]`
        );
      }

      console.log(`\n5. AUTO-FLAGGED FINDINGS (${report.findings.length})`);
      if (report.findings.length === 0) {
        console.log('  (No major anomalies flagged — drill into per-map profiles & close losses to squeeze further gains.)');
      } else {
        for (const f of report.findings) {
          const badge = f.severity === 'high' ? '[HIGH]' : f.severity === 'medium' ? '[MED ]' : '[INFO]';
          console.log(`  ${badge} (${f.area}) ${f.title}`);
          console.log(`         ${f.detail}`);
        }
      }

      if (report.recommendedGames.length > 0) {
        console.log('\n6. RECOMMENDED GAMES TO INSPECT');
        for (const g of report.recommendedGames) {
          console.log(`  [${g.tag}] ${g.summaryLine}`);
          console.log(
            `      -> npm run tournament:analyze -- timeline --source ${sourceLabel} --game ${g.gameIndex} --checkpoint 10`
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
