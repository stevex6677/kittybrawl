// Agent-Friendly 3v3 AI Tournament Match & Replay Analyzer
//
// Commands:
//   digest             One-command post-match report (stats + BP + per-map mechanics + mortality + anomalies + game picks)
//   diff               Side-by-side A/B comparison of two result bundles (--before <dirA> --after <dirB> --team <id>)
//   games              Filter & list matches (with game indices, replay filenames & box-score stats)
//   stats              Macro win rates & metrics by map (with 1st/2nd pick split), side, pick order, opponent
//   bp                 Draft analysis (Avail%, 1st-pick win%, 1st-pick consequences, Breed x Map matrix, --drafts)
//   profile            Batch re-simulate replays with CoreEvent telemetry (cached + multi-core, supports --by-map & --all)
//   timeline [replay]  Re-simulate one replay into a timestamped event timeline (--game <N>, compact env folding by default)
//   inspect [replay]   Re-simulate one replay and dump per-cat snapshots (--game <N>, --from/--to, --at, or --around)

import fs from 'node:fs';
import path from 'node:path';
import {
  botNameToId,
  createTournamentViteServer,
  findLatestLeagueJson,
  loadProfileCache,
  parseCliArgs,
  replayFileCacheKey,
  REPLAYS_DIR,
  resolveReplaySearchDirs,
  resolveWorkerCount,
  RESULTS_DIR,
  ROOT_DIR,
  runWorkerPool,
  saveProfileCache,
  validateCliFlags,
} from './tournament-loader.mjs';

const rawArgv = process.argv.slice(2);

const BOOLEAN_FLAGS = new Set([
  'json',
  'help',
  'h',
  'desc',
  'by-map',
  'all',
  'drafts',
  'no-cache',
  'raw',
  'compact',
  'matrix',
  'traces',
]);

const ALLOWED_FLAGS = new Set([
  ...BOOLEAN_FLAGS,
  'source',
  'league',
  'replays-dir',
  'before',
  'after',
  'team',
  'vs',
  'map',
  'winner',
  'result',
  'reason',
  'side',
  'pick',
  'breed',
  'enemy-breed',
  'sort',
  'limit',
  'when-banned',
  'vs-breed',
  'game',
  'replay',
  'checkpoint',
  'kinds',
  'from',
  'to',
  'step',
  'at',
  'around',
  'window',
  'cats',
  'workers',
]);

function printHelp() {
  console.log(`Kitty Brawl 3v3 Tournament Analyzer

Usage:
  npm run tournament:analyze -- <command> [replayFile] [options]

Commands:
  digest             One-command post-match diagnostic report (recommended starting point!)
  diff               Compare two bundles A/B (--before <dirA> --after <dirB> --team <id>)
  games              List & filter matches with game indices, replay filenames & summary stats
  stats              Aggregate win rates & metrics by map (incl. 1st/2nd pick), side, opponent
  bp                 Draft preferences, Avail%, 1st-pick consequences, Breed x Map matrix, --drafts
  profile            Batch re-simulate replays for combat/economy/mortality/ult/map telemetry (cached!)
  timeline [replay]  Export tactical event timeline (--game <N>; compacts repeated env pulses by default)
  inspect [replay]   Dump per-cat snapshots (--game <N>; supports --from/--to, --at t1,t2, or --around t)

Common Options:
  --source <path>          League bundle dir, league JSON, replay JSON, or replay dir (default: latest league)
  --replays-dir <dir>      Optional replay directory override (auto-resolved from --source bundle)
  --team <id>              Focus team / agent ID
  --vs <id>                Head-to-head opponent agent ID
  --map <m1,m2>            Map filter (comma-separated)
  --winner <id|draw>       Winner filter
  --result <win|loss|draw> Outcome filter (requires --team)
  --reason <ko|timeout|draw|forfeit>
  --side <red|blue>        Side filter (requires --team)
  --pick <first|second>    Draft order filter (requires --team)
  --breed <breed>          Breed picked filter
  --enemy-breed <breed>    Opponent breed picked filter
  --workers <n|auto>       Parallel workers for uncached replay re-simulation (default: auto for >=24 replays)
  --no-cache               Bypass read-only-safe on-disk telemetry cache
  --json                   Emit machine-readable JSON instead of formatted tables

Command Options:
  digest:   --limit <n|all> (default 240, stratified across maps when capped)
  diff:     --before <dirA>  --after <dirB>  --team <id>  --limit <n|all>
  games:    --sort game|duration|hp|damage|revives|ults  --desc  --limit <n>
  bp:       --when-banned <breed>  --vs-breed <breed>  --drafts  --matrix
  profile:  --by-map  --all  --limit <n|all> (default 60, stratified across maps)
  timeline: --game <N>  --checkpoint <sec> (default 15, 0=disable)  --kinds <k1,k2>  --raw  --traces
  inspect:  --game <N>  --from <sec>  --to <sec>  --step <sec> (default 0.5)  --at <t1,t2,...>  --around <sec>  --window <sec>  --cats <0,2,4>

Examples:
  npm run tournament:analyze -- digest --source tournament/results/<run-id> --team Neon
  npm run tournament:analyze -- diff --before <v11-dir> --after <v14-dir> --team Neon
  npm run tournament:analyze -- bp --source tournament/results/<run-id> --team Neon --drafts
  npm run tournament:analyze -- timeline --source tournament/results/<run-id> --game 22 --checkpoint 10
  npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 22 --at 2,6,10,14
  npm run tournament:analyze -- inspect --source tournament/results/<run-id> --game 25 --around 35 --window 4 --step 1`);
}

// Extract positional arguments while preserving --flag values
const positionals = [];
for (let i = 0; i < rawArgv.length; i++) {
  const cur = rawArgv[i];
  if (cur === '-h') continue;
  if (cur.startsWith('--')) {
    if (cur.includes('=')) continue;
    const flagName = cur.slice(2);
    const next = rawArgv[i + 1];
    if (!BOOLEAN_FLAGS.has(flagName) && next !== undefined && !next.startsWith('--') && next !== '-h') i++;
    continue;
  }
  positionals.push(cur);
}

const args = parseCliArgs(rawArgv, BOOLEAN_FLAGS);
const cmd = positionals[0];

if (!cmd || cmd === 'help' || args.help || args.h) {
  printHelp();
  process.exit(0);
}

validateCliFlags(args, ALLOWED_FLAGS);

const AS_JSON = Boolean(args.json);
const NO_CACHE = Boolean(args['no-cache']);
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
      replaySearchDirs,
      matches,
    };
  }

  throw new Error(`Unrecognized source JSON format: ${target}`);
}

function resolveTeamInMatches(rawRef, matches) {
  if (typeof rawRef !== 'string' || !rawRef.trim() || !Array.isArray(matches) || matches.length === 0) {
    return typeof rawRef === 'string' ? rawRef : undefined;
  }
  const ref = rawRef.trim();
  const seen = new Map();
  for (const m of matches) {
    for (const t of m.summary?.teams ?? []) {
      if (t?.agentId && !seen.has(t.agentId)) {
        seen.set(t.agentId, t.agentName || t.agentId);
      }
    }
  }
  if (seen.has(ref)) return ref;
  const lower = ref.toLowerCase();
  const slug = botNameToId(ref);
  for (const [id, name] of seen.entries()) {
    if (id.toLowerCase() === lower || name.toLowerCase() === lower) return id;
  }
  for (const [id, name] of seen.entries()) {
    if (id.toLowerCase() === slug || botNameToId(id) === slug || botNameToId(name) === slug) return id;
  }
  return ref;
}

function buildFilter(matches = null) {
  const maps =
    typeof args.map === 'string'
      ? args.map
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
  return {
    team: typeof args.team === 'string' ? resolveTeamInMatches(args.team, matches) : undefined,
    vs: typeof args.vs === 'string' ? resolveTeamInMatches(args.vs, matches) : undefined,
    maps,
    winner: typeof args.winner === 'string' ? resolveTeamInMatches(args.winner, matches) : undefined,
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
function fmtSigned(n, suffix = '') {
  const sign = n > 0 ? '+' : '';
  return `${sign}${n}${suffix}`;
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
  const entries = Object.entries(causes ?? {}).slice(0, maxItems);
  if (entries.length === 0) return '-';
  return entries.map(([k, v]) => `${k}:${v}`).join(', ');
}

function formatDeathsTop(deathsByBreed, maxItems = 4) {
  const entries = Object.entries(deathsByBreed ?? {})
    .sort((a, b) => b[1].earlyDeaths - a[1].earlyDeaths || b[1].ultDenied - a[1].ultDenied || b[1].deaths - a[1].deaths)
    .slice(0, maxItems);
  if (entries.length === 0) return '-';
  return entries
    .map(([b, s]) => `${b}(d=${s.deaths},early=${s.earlyDeaths},uDen=${s.ultDenied})`)
    .join(', ');
}

function printTeamProfile(t, mapContext = null) {
  console.log(`=== ${t.agentId} (${t.games}g, ${t.wins}W, ${t.winPct.toFixed(1)}%) ===`);
  console.log(
    `  Damage/g:       dealt=${t.avgDamageDealt}, taken=${t.avgDamageTakenTotal} | env(disjoint): boundary=${t.avgDamageTakenEnv.boundary}, cold=${t.avgDamageTakenEnv.cold}, wet=${t.avgDamageTakenEnv.wet}, pee=${t.avgDamageTakenEnv.pee}`
  );
  console.log(
    `  DmgHP/g:        landed=[${formatCauseTop(t.damageLandedByCausePerGame, 6)}] | taken=[${formatCauseTop(t.damageTakenByCausePerGame, 6)}]`
  );
  console.log(
    `  Survival:       firstBlood=${t.firstBloodRatePct}% (W:${t.firstBloodWinPct}% / L:${t.firstBloodLossWinPct}%) | earlyKO(<10s)=${t.earlyKoBefore10sPerGame}/g | ultDenied=${t.ultDeniedDeathsTotal} | breeds=[${formatDeathsTop(t.deathsByBreed, 4)}]`
  );
  console.log(
    `  Positioning:    highGround(z>=35)=${t.highGroundPct}% | veryHigh(z>=85)=${t.veryHighPct}%` +
      (mapContext === 'living-room' || (!mapContext && t.catLoftReachPct > 0)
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
  const pm = t.projectileMetrics;
  const pt = t.patchMetrics;
  console.log(
    `  RangedHit:      spring=${pm.springHitRatePct}% (norm=${pm.normalSpringHitRatePct}%, pwr=${pm.powerShotHitRatePct}%, mega=${pm.megaShotHitRatePct}%) | pillowThrow=${pm.pillowThrowHitRatePct}% | dish=${pm.dishHitRatePct}%`
  );
  console.log(
    `  PatchMech/g:    antiDash1.5x=+${pt.dashPunishInflictedPerGame}/-${pt.dashPunishTakenPerGame} | hiToLoMelee=${pt.highToLowMeleeHitsPerGame} | loToHiBlocked=${pt.lowToHighMeleeBlockedPerGame} | shieldBlocks=${pt.shieldBlocksPerGame}`
  );
  console.log(
    `  Hits/g:         landed=[${formatCauseTop(t.hitsLandedByCausePerGame, 6)}] | taken=[${formatCauseTop(t.hitsTakenByCausePerGame, 6)}]`
  );
  console.log(
    `  Economy/Cohes:  avgEnergy=${t.avgEnergyPct}% | lowEnergy(<70%)=${t.lowEnergyTimePct}% | wellFed=${t.wellFedPct}% | zoomies=${t.zoomiesTimePct}% | shield=${t.shieldTimePct}% | spread=${t.avgTeamSpreadPx}px | iso1v2=${t.isolated1v2RatePct}%`
  );
  console.log(
    `  Support/Revive: rev=${t.revivesCompleted}/${t.revivesAttempted} (${t.reviveSuccessPct}%, hit=${t.revivesInterruptedByHit}/move=${t.revivesCancelledByMove} [early<15%=${t.revivesCancelledEarly}, late>=50%=${t.revivesCancelledLate}]) | meals=${t.mealsPerGame}/g (feeder=${t.feederEatSecPerGame}s, treat=${t.treatEatSecPerGame}s, can=${t.canEatSecPerGame}s) | healPack=${t.healPackSecPerGame}s (expired=${t.healPackExpiredTotal} [needy=${t.healPackExpiredNeedy}, full=${t.healPackExpiredFullTeam}]) | heater=${t.spaceHeaterSecPerGame}s`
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
      `  Bathroom (${b.games}g):  avgWet=${b.avgWetness} (wet2+=${b.wet2PlusTimePct}%, wet3=${b.wet3TimePct}%), refill=${b.refillTimePct}% (${b.refillsPerGame}/g), powerShots=${b.powerShotsPerGame}/g, dryer=${b.dryerTimePct}% (${b.fluffsPerGame} fluff/g), mat/slip=${b.matTimePct}%/${b.slipperyTimePct}%, shower=${b.showerTimePct}%`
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
      `  Treehouse(${th.games}g):  canopyReach=${th.canopyReachPct}% (${th.canopyTimePct}%t), seesaw=${th.seesawLaunchesPerGame}/g (low=${th.seesawLowSlamsPerGame}, waveHit=${th.seesawWaveHitsPerGame}, waveStun=${th.seesawWaveStunsPerGame}, shld=${th.seesawShieldsGrantedPerGame}), ladder=${th.ladderStartsPerGame}/${th.ladderCompletesPerGame}/${th.ladderDropsPerGame} (start/top/drop), megaSp=${th.canopyMegaSpringsPerGame}/g, canBox=${th.canopyBoxesPerGame}/g, falls=${th.canopyFallsPerGame}/g`
    );
  }
}

/**
 * Resolves replay file paths for `matches`, reuses on-disk per-replay cache when available,
 * and computes any cache misses in parallel across worker threads (when >=24 misses or --workers set).
 */
async function buildProfileCached(tournament, sourcePath, matches, replaySearchDirs, profileOpts) {
  const targets = [];
  for (const m of matches) {
    if (!m.replayFile) continue;
    const rp = resolveReplayPath(m.replayFile, replaySearchDirs);
    if (!rp) continue;
    try {
      const cacheKey = replayFileCacheKey(rp);
      targets.push({ replayPath: rp, cacheKey });
    } catch {
      // skip unreadable
    }
  }
  if (targets.length === 0) {
    return { profile: tournament.mergeReplayProfileAccs([], profileOpts), cacheHits: 0 };
  }

  const cache = NO_CACHE ? {} : loadProfileCache(sourcePath);
  const missing = [];
  const accMap = new Map();
  let cacheHits = 0;

  for (const t of targets) {
    const cached = cache[t.cacheKey];
    if (cached && cached.acc) {
      accMap.set(t.cacheKey, cached.acc);
      cacheHits++;
    } else {
      missing.push(t);
    }
  }

  if (missing.length > 0) {
    const useAuto = args.workers === undefined ? missing.length >= 24 : false;
    const workerCount = resolveWorkerCount(args.workers, Math.ceil(missing.length / 4), useAuto);

    if (workerCount > 1) {
      const chunks = Array.from({ length: workerCount }, () => []);
      missing.forEach((item, idx) => chunks[idx % workerCount].push(item));
      const jobs = chunks
        .filter((items) => items.length > 0)
        .map((items) => ({ type: 'profile-replays', items }));
      const workerOutputs = await runWorkerPool(jobs.length, jobs);
      for (const out of workerOutputs) {
        for (const r of out.results) {
          accMap.set(r.cacheKey, r.acc);
          cache[r.cacheKey] = { acc: r.acc };
        }
      }
    } else {
      for (const item of missing) {
        const parsed = JSON.parse(fs.readFileSync(item.replayPath, 'utf8'));
        if (parsed?.version !== 1 || !Array.isArray(parsed?.frames)) continue;
        const acc = tournament.extractSingleReplayProfileAcc(parsed);
        accMap.set(item.cacheKey, acc);
        cache[item.cacheKey] = { acc };
      }
    }

    if (!NO_CACHE) {
      saveProfileCache(sourcePath, cache);
    }
  }

  const orderedAccs = targets.map((t) => accMap.get(t.cacheKey)).filter(Boolean);
  return {
    profile: tournament.mergeReplayProfileAccs(orderedAccs, profileOpts),
    cacheHits,
  };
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

try {
  const tournament = await server.ssrLoadModule('/src/tournament/index.ts');

  if (cmd === 'games') {
    const { sourceLabel, matches } = loadDataset(args.source ?? args.league);
    const filtered = tournament.filterMatches(matches, buildFilter(matches));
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
    const filter = buildFilter(matches);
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
    const filter = buildFilter(matches);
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

      if (report.firstPickConsequences.length > 0) {
        console.log('\nFirst-Pick Consequences (our Pick #1 -> opponent Pick #2+#3 responses):');
        for (const fp of report.firstPickConsequences) {
          const respStr = fp.topOppResponses
            .map((r) => `${r.oppPair}(${r.drafts}d, ${r.winPct.toFixed(0)}%)`)
            .join(', ');
          console.log(
            `  1st=${padR(fp.firstPickBreed, 7)} ${padL(fp.drafts + 'd', 4)} (${padL(fp.wins + '/' + fp.games, 6)} = ${padL(fp.winPct.toFixed(1) + '%', 5)}) -> opp: ${respStr}`
          );
        }
      }

      const mapIds = Object.keys(report.byMapTopPicks);
      if (mapIds.length > 0) {
        console.log('\nBreed x Map Win-Rate Matrix (Win%(picks)):');
        const activeBreeds = report.breeds.filter((b) => b.picks > 0).map((b) => b.breed);
        const hdr = `  ${padR('Breed', 8)} ${mapIds.map((m) => padL(m.slice(0, 10), 11)).join(' ')}`;
        console.log(hdr);
        for (const br of activeBreeds) {
          const cells = mapIds.map((m) => {
            const found = report.byMapTopPicks[m]?.find((x) => x.breed === br);
            return padL(found ? `${found.winPct.toFixed(0)}%(${found.picks})` : '-', 11);
          });
          console.log(`  ${padR(br, 8)} ${cells.join(' ')}`);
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
    const checkpointSec = args.checkpoint !== undefined ? Number(args.checkpoint) : 15;
    const compact = args.raw ? false : true;
    const report = tournament.extractReplayTimeline(replay, {
      checkpointIntervalSec: checkpointSec,
      compact,
      includeTraces: Boolean(args.traces),
    });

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
        `Timeline: ${gameIndex ? `Game #${gameIndex} | ` : ''}${path.basename(replayPath)} (${report.mapName}, seed=${report.seed})${compact ? ' [compact; pass --raw for every env pulse]' : ''}\n`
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

    const timesSec =
      typeof args.at === 'string'
        ? args.at
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n))
        : undefined;

    let fromSec = args.from !== undefined ? Number(args.from) : 0;
    let toSec = args.to !== undefined ? Number(args.to) : fromSec + 10;
    if (args.around !== undefined) {
      const center = Number(args.around);
      const win = args.window !== undefined ? Number(args.window) : 3;
      fromSec = Math.max(0, center - win);
      toSec = center + win;
    }
    const stepSec = args.step !== undefined ? Number(args.step) : 0.5;
    let catIds =
      typeof args.cats === 'string'
        ? args.cats
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n))
        : undefined;
    if (!catIds && typeof args.team === 'string') {
      const refLower = args.team.trim().toLowerCase();
      const refSlug = botNameToId(args.team);
      const teamMeta = replay.teams.find(
        (t) =>
          t.id === args.team ||
          t.id.toLowerCase() === refLower ||
          (t.name && t.name.toLowerCase() === refLower) ||
          botNameToId(t.id) === refSlug
      );
      if (teamMeta) catIds = teamMeta.slots;
    }

    const report = tournament.inspectReplayWindow(replay, { fromSec, toSec, stepSec, timesSec, catIds });

    if (AS_JSON) {
      console.log(JSON.stringify({ gameIndex, ...report }, null, 2));
    } else {
      const rangeStr =
        timesSec && timesSec.length > 0
          ? `at=[${timesSec.join(',')}s]`
          : `[${report.fromSec}s .. ${report.toSec}s] step=${report.stepSec}s`;
      console.log(
        `Inspect: ${gameIndex ? `Game #${gameIndex} | ` : ''}${path.basename(replayPath)} | ${report.mapName} | ${rangeStr}\n`
      );
      for (const sample of report.samples) {
        console.log(`=== t=${sample.t.toFixed(2)}s (tick ${sample.tick}) ===`);
        for (const c of sample.cats) {
          const side = c.team === 0 ? 'R' : 'B';
          const hp = c.alive ? `${c.hp}/${c.maxHp}` : 'KO';
          const ultTag = c.skillActive
            ? `ULT:${c.skillActive}${c.skillRemaining > 0 ? `(${c.skillRemaining}s)` : ''}`
            : `u=${Math.round(c.skillMeter)}`;
          const extras = [
            ultTag,
            c.holding ? `hold=${c.holding}` : '',
            c.meleePhase && c.meleePhase !== 'idle' ? `melee=${c.meleePhase}` : '',
            c.dashCd > 0 ? `dashCd=${c.dashCd}s` : '',
            c.reviveCd > 0 ? `revCd=${c.reviveCd}s` : '',
            ...c.buffs,
            ...c.status,
            c.bath ? `wet=${c.bath.wet}${c.bath.nearDryer ? ',dryer' : ''}${c.bath.sliding ? ',slide' : ''}` : '',
            c.snow
              ? `${c.snow.onSnow ? 'snow' : c.snow.nearGrill ? 'grill' : 'deck'}(cold=${c.snow.coldExposure}s)${c.snow.chilled ? ',CHILL' : ''}${c.snow.packing ? ',pack' : ''}`
              : '',
          ]
            .filter(Boolean)
            .join(' ');
          const btns = c.input.buttons.length > 0 ? ` [${c.input.buttons.join(',')}]` : '';
          const trParts = [];
          if (c.trace) {
            if (c.trace.task) trParts.push(`task=${c.trace.task}`);
            if (c.trace.targetId !== undefined && c.trace.targetId !== null) trParts.push(`tgt=#${c.trace.targetId}`);
            if (c.trace.note) trParts.push(c.trace.note);
          }
          const traceStr = trParts.length > 0 ? ` {${trParts.join(' ')}}` : '';
          console.log(
            `  ${side}#${c.id} ${padR(c.breed, 7)} | hp ${padL(hp, 9)} en ${padL(c.energy.toFixed(0), 3)} sp ${c.springs} | pos(${padL(c.pos.x, 4)},${padL(c.pos.y, 4)},z=${padL(c.z, 3)}) | ${extras}${btns}${traceStr}`
          );
        }
      }
    }
  } else if (cmd === 'profile') {
    const { sourcePath, sourceLabel, replaySearchDirs, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter(matches);
    const filtered = tournament.filterMatches(matches, filter);
    const limit = parseLimit(args.limit, 60);
    const sampled = tournament.selectStratifiedMatches(filtered, limit);
    const byMap = Boolean(args['by-map']);

    const { profile: report, cacheHits } = await buildProfileCached(
      tournament,
      sourcePath,
      sampled,
      replaySearchDirs,
      { focusTeam: filter.team, byMap }
    );

    if (report.replaysAnalyzed === 0) {
      throw new Error(
        `No replay files found for profile (matched ${filtered.length} games from ${sourceLabel}; searched: ${replaySearchDirs.join(', ')}). Run league/match with --save-replays or --out first, or pass --replays-dir.`
      );
    }

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, totalMatched: filtered.length, cacheHits, ...report }, null, 2));
    } else {
      console.log(
        `Behavior Profile | Source: ${sourceLabel} | Analyzed ${report.replaysAnalyzed}/${filtered.length} replays` +
          `${cacheHits > 0 ? ` (${cacheHits} cached)` : ''}` +
          `${limit > 0 && filtered.length > limit ? ' (stratified across maps)' : ''}\n`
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
    const { sourcePath, sourceLabel, replaySearchDirs, matches } = loadDataset(args.source ?? args.league);
    const filter = buildFilter(matches);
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

    const { profile, cacheHits } = await buildProfileCached(
      tournament,
      sourcePath,
      sampled,
      replaySearchDirs,
      { byMap: true }
    );

    const report = tournament.buildDigestReport(filtered, [], focusTeam, profile);

    if (AS_JSON) {
      console.log(JSON.stringify({ source: sourceLabel, cacheHits, ...report }, null, 2));
    } else {
      const ov = report.stats.overall;
      const meAll = report.profile.teams.find((t) => t.agentId === focusTeam);
      const oppAll = report.profile.teams.find((t) => t.agentId !== focusTeam);

      console.log(
        `==================== POST-MATCH DIGEST: ${focusTeam} ====================\n` +
          `Source: ${sourceLabel} | Matches: ${report.totalMatches} (replays: ${report.replaysAnalyzed}${cacheHits > 0 ? `, ${cacheHits} cached` : ''}) | Opponents: ${report.opponents.join(', ') || '-'}\n`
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
        if (mapId === 'living-room') {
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
            `      mech: refill=${cmp(mMe.bathroom.refillTimePct, mOpp?.bathroom.refillTimePct, '%')} (${cmp(mMe.bathroom.refillsPerGame, mOpp?.bathroom.refillsPerGame, '/g')}) | pwrShots=${cmp(mMe.bathroom.powerShotsPerGame, mOpp?.bathroom.powerShotsPerGame, '/g')} (hit=${mMe.projectileMetrics.powerShotHitRatePct}%) | avgWet=${cmp(mMe.bathroom.avgWetness, mOpp?.bathroom.avgWetness)} (wet2+/3=${mMe.bathroom.wet2PlusTimePct}%/${mMe.bathroom.wet3TimePct}%, wetDmg=${cmp(mMe.avgDamageTakenEnv.wet, mOpp?.avgDamageTakenEnv.wet)}) | dryer=${cmp(mMe.bathroom.dryerTimePct, mOpp?.bathroom.dryerTimePct, '%')}`
          );
        } else if (mapId === 'snow-backyard') {
          console.log(
            `      mech: onSnow=${cmp(mMe.snowBackyard.snowTimePct, mOpp?.snowBackyard.snowTimePct, '%')} | chilled=${cmp(mMe.snowBackyard.chilledTimePct, mOpp?.snowBackyard.chilledTimePct, '%')} (coldDmg=${cmp(mMe.avgDamageTakenEnv.cold, mOpp?.avgDamageTakenEnv.cold)}) | packed=${cmp(mMe.snowBackyard.snowballsPackedPerGame, mOpp?.snowBackyard.snowballsPackedPerGame, '/g')} (inHeater=${cmp(mMe.snowBackyard.snowballsPackedInHeaterPerGame, mOpp?.snowBackyard.snowballsPackedInHeaterPerGame)}) | deck/grill=${mMe.snowBackyard.deckTimePct}%/${mMe.snowBackyard.grillTimePct}%`
          );
        } else if (mapId === 'treehouse') {
          console.log(
            `      mech: canopyReach=${cmp(mMe.treehouse.canopyReachPct, mOpp?.treehouse.canopyReachPct, '%')} (${cmp(mMe.treehouse.canopyTimePct, mOpp?.treehouse.canopyTimePct, '%t')}) | seesaw=${cmp(mMe.treehouse.seesawLaunchesPerGame, mOpp?.treehouse.seesawLaunchesPerGame, '/g')} (stun=${mMe.treehouse.seesawWaveStunsPerGame}, shld=${mMe.treehouse.seesawShieldsGrantedPerGame}) | ladder=${cmp(mMe.treehouse.ladderStartsPerGame, mOpp?.treehouse.ladderStartsPerGame, '/g')} | megaSp=${cmp(mMe.treehouse.canopyMegaSpringsPerGame, mOpp?.treehouse.canopyMegaSpringsPerGame, '/g')} | cans=${cmp(mMe.itemPickupsPerGame.can, mOpp?.itemPickupsPerGame.can, '/g')} (eat=${cmp(mMe.canEatSecPerGame, mOpp?.canEatSecPerGame, 's')})`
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
        console.log('\n4. COMBAT, SURVIVAL, ECONOMY, SUPPORT & ULT HEALTH');
        console.log(
          `  Melee:   hitRate=${cmp(meAll.meleeHitRatePct, oppAll?.meleeHitRatePct, '%')} (${cmp(meAll.meleeHitsPerGame, oppAll?.meleeHitsPerGame, ' hits/g')}, combatWhiffs=${cmp(meAll.meleeCombatWhiffsPerGame, oppAll?.meleeCombatWhiffsPerGame, '/g')})`
        );
        const pm = meAll.projectileMetrics;
        const oppPm = oppAll?.projectileMetrics;
        const pt = meAll.patchMetrics;
        const oppPt = oppAll?.patchMetrics;
        console.log(
          `  Ranged:  springHit=${cmp(pm.springHitRatePct, oppPm?.springHitRatePct, '%')} (pwr=${pm.powerShotHitRatePct}%, mega=${pm.megaShotHitRatePct}%) | pillowThrowHit=${cmp(pm.pillowThrowHitRatePct, oppPm?.pillowThrowHitRatePct, '%')} | dishHit=${cmp(pm.dishHitRatePct, oppPm?.dishHitRatePct, '%')}`
        );
        console.log(
          `  Patch:   antiDash1.5x=+${pt.dashPunishInflictedPerGame}/-${pt.dashPunishTakenPerGame}/g | hiMelee=${cmp(pt.highToLowMeleeHitsPerGame, oppPt?.highToLowMeleeHitsPerGame, '/g')} | loBlocked=${cmp(pt.lowToHighMeleeBlockedPerGame, oppPt?.lowToHighMeleeBlockedPerGame, '/g')} | shieldBlk=${cmp(pt.shieldBlocksPerGame, oppPt?.shieldBlocksPerGame, '/g')}`
        );
        console.log(
          `  Surviv:  firstBlood=${meAll.firstBloodRatePct}% (W:${meAll.firstBloodWinPct}% / L:${meAll.firstBloodLossWinPct}%) | earlyKO<10s=${cmp(meAll.earlyKoBefore10sPerGame, oppAll?.earlyKoBefore10sPerGame, '/g')} | ultDenied=${cmp(meAll.ultDeniedDeathsTotal, oppAll?.ultDeniedDeathsTotal)} | topEarly=[${formatDeathsTop(meAll.deathsByBreed, 3)}]`
        );
        console.log(
          `  Energy:  avg=${cmp(meAll.avgEnergyPct, oppAll?.avgEnergyPct, '%')} | low(<70%)=${cmp(meAll.lowEnergyTimePct, oppAll?.lowEnergyTimePct, '%')} | wellFed=${cmp(meAll.wellFedPct, oppAll?.wellFedPct, '%')} | dashes=${cmp(meAll.avgDashesPerGame, oppAll?.avgDashesPerGame, '/g')}`
        );
        console.log(
          `  Support: revives=${meAll.revivesCompleted}/${meAll.revivesAttempted} (${meAll.reviveSuccessPct}%, hit=${meAll.revivesInterruptedByHit}/move=${meAll.revivesCancelledByMove} [early<15%=${meAll.revivesCancelledEarly}, late>=50%=${meAll.revivesCancelledLate}]) | healPackExpired=${meAll.healPackExpiredTotal} (needy=${meAll.healPackExpiredNeedy}, full=${meAll.healPackExpiredFullTeam}) | feeder/treat/can=${meAll.feederEatSecPerGame}s/${meAll.treatEatSecPerGame}s/${meAll.canEatSecPerGame}s`
        );
        console.log(
          `  Cohes:   spread=${cmp(meAll.avgTeamSpreadPx, oppAll?.avgTeamSpreadPx, 'px')} | iso1v2=${cmp(meAll.isolated1v2RatePct, oppAll?.isolated1v2RatePct, '%')} | zoomies=${cmp(meAll.zoomiesTimePct, oppAll?.zoomiesTimePct, '%')} | shield=${cmp(meAll.shieldTimePct, oppAll?.shieldTimePct, '%')}`
        );
        const um = meAll.ultMetrics;
        console.log(
          `  Ults:    laserCrash=${um.laserCrashes}/${um.laserHooked}(${um.laserCrashRatePct}%) | bunnyGrab=${um.bunnyGrabs}/${um.bunnyGrabs + um.bunnyWhiffs}(${um.bunnyGrabRatePct}%) | hiss=${um.hissHits}/${um.hissBlasts} | rampSlam=${um.rampageSlamHits}/${um.rampageSlams} | roombaZap=${um.roombaZapped}`
        );
        console.log(
          `  DmgHP/g: landed=[${formatCauseTop(meAll.damageLandedByCausePerGame, 6)}] | taken=[${formatCauseTop(meAll.damageTakenByCausePerGame, 6)}]`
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
  } else if (cmd === 'diff') {
    const beforeArg = typeof args.before === 'string' ? args.before : positionals[1];
    const afterArg = typeof args.after === 'string' ? args.after : positionals[2];
    if (!beforeArg || !afterArg) {
      throw new Error('diff requires --before <dirA> --after <dirB> (or two positional bundle paths).');
    }
    const dsBefore = loadDataset(beforeArg);
    const dsAfter = loadDataset(afterArg);
    const filter = buildFilter([...dsAfter.matches, ...dsBefore.matches]);
    const focusTeam =
      filter.team ??
      dsAfter.matches[0]?.summary.teams[0].agentId ??
      dsBefore.matches[0]?.summary.teams[0].agentId;
    if (!focusTeam) {
      throw new Error('Could not determine --team from datasets.');
    }

    const limit = parseLimit(args.limit, 240);
    const filtBefore = tournament.filterMatches(dsBefore.matches, { ...filter, team: focusTeam });
    const filtAfter = tournament.filterMatches(dsAfter.matches, { ...filter, team: focusTeam });
    const sampBefore = tournament.selectStratifiedMatches(filtBefore, limit);
    const sampAfter = tournament.selectStratifiedMatches(filtAfter, limit);

    const profBefore = await buildProfileCached(
      tournament,
      dsBefore.sourcePath,
      sampBefore,
      dsBefore.replaySearchDirs,
      { byMap: true }
    );
    const profAfter = await buildProfileCached(
      tournament,
      dsAfter.sourcePath,
      sampAfter,
      dsAfter.replaySearchDirs,
      { byMap: true }
    );

    const digBefore = tournament.buildDigestReport(filtBefore, [], focusTeam, profBefore.profile);
    const digAfter = tournament.buildDigestReport(filtAfter, [], focusTeam, profAfter.profile);
    const diff = tournament.buildDigestDiff(digBefore, digAfter, {
      beforeMatches: filtBefore,
      afterMatches: filtAfter,
    });

    if (AS_JSON) {
      console.log(
        JSON.stringify(
          { beforeSource: dsBefore.sourceLabel, afterSource: dsAfter.sourceLabel, ...diff },
          null,
          2
        )
      );
    } else {
      console.log(`==================== A/B DIGEST DIFF: ${focusTeam} ====================`);
      console.log(`  BEFORE: ${dsBefore.sourceLabel} (${diff.beforeMatches}g, ${diff.beforeReplays} replays)`);
      console.log(`  AFTER:  ${dsAfter.sourceLabel} (${diff.afterMatches}g, ${diff.afterReplays} replays)\n`);

      if (diff.paired) {
        const p = diff.paired;
        const sigStr = p.significantAt05 ? 'SIGNIFICANT (p < 0.05)' : 'not statistically significant';
        console.log('0. PAIRED SIGNIFICANCE (MATCHED SEEDS)');
        console.log(
          `  Matched:  ${p.matchedGames}g | Same: ${p.bothWin}W / ${p.bothLoss}L${p.bothDraw ? ` / ${p.bothDraw}D` : ''} | Flips: L->W +${p.lossToWin}, W->L -${p.winToLoss}${p.otherFlips ? `, draw-flips ${p.otherFlips}` : ''} (net ${fmtSigned(p.netWinFlip)})`
        );
        console.log(
          `  Paired Δ: ${fmtSigned(p.pairedWinDeltaPct, 'pp')} [95% CI: ${fmtSigned(p.ci95LowPct, 'pp')} .. ${fmtSigned(p.ci95HighPct, 'pp')}] | McNemar exact p=${p.mcnemarPValue} (${sigStr})`
        );
        if (p.topLossToWin.length > 0) {
          console.log(
            `  Improved (L->W):  ${p.topLossToWin.map((x) => `#${x.afterGame} ${x.mapId} vs ${x.opponent} (${x.side})`).join(' | ')}`
          );
        }
        if (p.topWinToLoss.length > 0) {
          console.log(
            `  Regressed (W->L): ${p.topWinToLoss.map((x) => `#${x.afterGame} ${x.mapId} vs ${x.opponent} (${x.side})`).join(' | ')}`
          );
        }
        console.log('');
      }

      const ov = diff.overall;
      console.log('1. OVERALL DELTAS');
      console.log(
        `  Win%:     ${ov.winPct.before}% -> ${ov.winPct.after}% (${fmtSigned(ov.winPct.delta, 'pp')})` +
          ` | 1st-Pick: ${ov.firstPickWinPct.before}% -> ${ov.firstPickWinPct.after}% (${fmtSigned(ov.firstPickWinPct.delta, 'pp')})` +
          ` | 2nd-Pick: ${ov.secondPickWinPct.before}% -> ${ov.secondPickWinPct.after}% (${fmtSigned(ov.secondPickWinPct.delta, 'pp')})`
      );
      console.log(
        `  AvgHP:    ${ov.avgHpPct.before}% -> ${ov.avgHpPct.after}% (${fmtSigned(ov.avgHpPct.delta, 'pp')})` +
          ` | Dur: ${ov.avgDurationSec.before}s -> ${ov.avgDurationSec.after}s (${fmtSigned(ov.avgDurationSec.delta, 's')})` +
          ` | Dmg: ${ov.avgDamageDealt.before}/${ov.avgDamageTaken.before} -> ${ov.avgDamageDealt.after}/${ov.avgDamageTaken.after}` +
          ` | Faults: ${ov.faults.before} -> ${ov.faults.after}`
      );

      console.log('\n2. BY MAP DELTAS');
      for (const m of diff.byMap) {
        const mechParts = Object.entries(m.keyMechanics)
          .map(([k, v]) => `${k} ${v.before}->${v.after}(${fmtSigned(v.delta)})`)
          .join(' | ');
        console.log(
          `  ${padR(m.mapId, 14)} ${padL(`${m.beforeWins}-${m.beforeLosses}`, 7)} (${padL(m.winPct.before + '%', 5)}) -> ${padL(`${m.afterWins}-${m.afterLosses}`, 7)} (${padL(m.winPct.after + '%', 5)}) [${padL(fmtSigned(m.winPct.delta, 'pp'), 7)}]` +
            `  hp ${fmtSigned(m.avgHpPct.delta, 'pp')}  dur ${fmtSigned(m.avgDurationSec.delta, 's')}`
        );
        if (mechParts) console.log(`      ${mechParts}`);
      }

      if (Object.keys(diff.profileDeltas).length > 0) {
        console.log('\n3. PROFILE METRIC DELTAS');
        for (const [k, v] of Object.entries(diff.profileDeltas)) {
          console.log(`  ${padR(k, 20)} ${padL(v.before, 7)} -> ${padL(v.after, 7)}  (${fmtSigned(v.delta)})`);
        }
      }

      console.log(
        `\n4. FINDINGS DELTA (Resolved: ${diff.resolvedFindings.length} | New: ${diff.newFindings.length} | Persisting: ${diff.persistingFindings.length})`
      );
      for (const f of diff.resolvedFindings) {
        console.log(`  [FIXED] (${f.area}) ${f.title}`);
      }
      for (const f of diff.newFindings) {
        console.log(`  [NEW! ] (${f.area}) ${f.title}`);
      }
      for (const f of diff.persistingFindings) {
        console.log(`  [KEEP ] (${f.area}) ${f.title}`);
      }
    }
  } else {
    throw new Error(`Unknown command "${cmd}". Run with --help to see available commands.`);
  }
} finally {
  await server.close();
}
