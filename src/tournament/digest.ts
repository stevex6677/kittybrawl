import { normalizeArenaId } from '../core/arena';
import type { ReplayFile } from './types';
import {
  computeBpAnalysis,
  computeStats,
  profileReplays,
  type AnalyzableMatch,
  type BpAnalysisReport,
  type ProfileReport,
  type StatsReport,
  type TeamBehaviorProfile,
} from './analyzer';

export interface DigestFinding {
  severity: 'high' | 'medium' | 'info';
  area: string;
  title: string;
  detail: string;
}

export interface RecommendedGame {
  gameIndex: number;
  mapId: string;
  tag: string;
  durationSec: number;
  reason: string;
  replayFile: string | null;
  summaryLine: string;
}

export interface DigestReport {
  focusTeam: string;
  opponents: string[];
  totalMatches: number;
  replaysAnalyzed: number;
  stats: StatsReport;
  bp: BpAnalysisReport;
  profile: ProfileReport;
  findings: DigestFinding[];
  recommendedGames: RecommendedGame[];
}

export interface MetricDelta {
  before: number;
  after: number;
  delta: number;
}

export interface MapDiffRow {
  mapId: string;
  beforeGames: number;
  afterGames: number;
  beforeWins: number;
  beforeLosses: number;
  afterWins: number;
  afterLosses: number;
  winPct: MetricDelta;
  avgHpPct: MetricDelta;
  avgDurationSec: MetricDelta;
  dmgDealt: MetricDelta;
  dmgTaken: MetricDelta;
  keyMechanics: Record<string, MetricDelta>;
}

export interface PairedFlipSample {
  mapId: string;
  opponent: string;
  seed: number;
  side: 'red' | 'blue';
  beforeGame: number;
  afterGame: number;
  beforeResult: 'win' | 'loss' | 'draw';
  afterResult: 'win' | 'loss' | 'draw';
}

export interface PairedComparisonStats {
  matchedGames: number;
  bothWin: number;
  bothLoss: number;
  bothDraw: number;
  /** Games that flipped from Loss (before) -> Win (after). */
  lossToWin: number;
  /** Games that flipped from Win (before) -> Loss (after). */
  winToLoss: number;
  /** Flips involving a Draw. */
  otherFlips: number;
  /** Net wins gained on matched seeds: lossToWin - winToLoss. */
  netWinFlip: number;
  /** Paired win-rate delta on matched games (percentage points). */
  pairedWinDeltaPct: number;
  /** 95% confidence interval lower bound on paired win-rate delta (pp). */
  ci95LowPct: number;
  /** 95% confidence interval upper bound on paired win-rate delta (pp). */
  ci95HighPct: number;
  /** Exact two-sided McNemar binomial p-value on discordant pairs (L->W vs W->L). */
  mcnemarPValue: number;
  significantAt05: boolean;
  topLossToWin: PairedFlipSample[];
  topWinToLoss: PairedFlipSample[];
}

export interface DigestDiffReport {
  focusTeam: string;
  beforeMatches: number;
  afterMatches: number;
  beforeReplays: number;
  afterReplays: number;
  paired?: PairedComparisonStats;
  overall: {
    winPct: MetricDelta;
    firstPickWinPct: MetricDelta;
    secondPickWinPct: MetricDelta;
    avgHpPct: MetricDelta;
    avgDurationSec: MetricDelta;
    avgDamageDealt: MetricDelta;
    avgDamageTaken: MetricDelta;
    faults: MetricDelta;
  };
  byMap: MapDiffRow[];
  profileDeltas: Record<string, MetricDelta>;
  resolvedFindings: DigestFinding[];
  newFindings: DigestFinding[];
  persistingFindings: DigestFinding[];
}

/**
 * Selects up to `limit` items evenly stratified across `mapId` (and evenly spaced within each map)
 * so capped replay profiling covers all maps and drafts fairly instead of only the first draft.
 * Pass `limit <= 0` to keep all items.
 */
export function selectStratifiedMatches(
  matches: readonly AnalyzableMatch[],
  limit: number
): AnalyzableMatch[] {
  if (limit <= 0 || matches.length <= limit) return [...matches];
  const byMap = new Map<string, AnalyzableMatch[]>();
  for (const m of matches) {
    const id = m.summary.mapId;
    let list = byMap.get(id);
    if (!list) {
      list = [];
      byMap.set(id, list);
    }
    list.push(m);
  }
  const maps = [...byMap.keys()];
  const baseQuota = Math.floor(limit / Math.max(1, maps.length));
  let remainder = limit - baseQuota * maps.length;
  const selected: AnalyzableMatch[] = [];

  for (const mapId of maps) {
    const list = byMap.get(mapId)!;
    const quota = Math.min(list.length, baseQuota + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder--;
    if (quota >= list.length) {
      selected.push(...list);
    } else if (quota > 0) {
      const step = list.length / quota;
      for (let i = 0; i < quota; i++) {
        selected.push(list[Math.min(list.length - 1, Math.floor(i * step))]);
      }
    }
  }
  return selected.sort((a, b) => a.gameIndex - b.gameIndex);
}

function findProfile(
  list: readonly TeamBehaviorProfile[] | undefined,
  teamId: string
): TeamBehaviorProfile | null {
  if (!list) return null;
  return list.find((t) => t.agentId === teamId) ?? null;
}

function averageOppProfile(
  list: readonly TeamBehaviorProfile[] | undefined,
  teamId: string
): TeamBehaviorProfile | null {
  if (!list) return null;
  const opps = list.filter((t) => t.agentId !== teamId);
  if (opps.length === 0) return null;
  // When there is 1 opponent (head-to-head), return it directly; else pick highest-games opponent
  opps.sort((a, b) => b.games - a.games);
  return opps[0];
}

/**
 * Produces a compact, objective, cross-metric diagnostic report for `focusTeam` combining
 * macro stats, BP analysis, per-map CoreEvent behavioral profiles, auto-flagged anomalies,
 * and recommended representative games to inspect via `timeline`/`inspect`.
 */
export function buildDigestReport(
  matches: readonly AnalyzableMatch[],
  replays: readonly ReplayFile[],
  focusTeam: string,
  precomputedProfile?: ProfileReport
): DigestReport {
  const stats = computeStats(matches, focusTeam);
  const bp = computeBpAnalysis(matches, { team: focusTeam });
  const profile = precomputedProfile ?? profileReplays(replays, { byMap: true });

  const opponents = Object.keys(stats.byOpponent).sort(
    (a, b) => stats.byOpponent[b].games - stats.byOpponent[a].games
  );

  const findings: DigestFinding[] = [];
  const meAll = findProfile(profile.teams, focusTeam);
  const oppAll = averageOppProfile(profile.teams, focusTeam);

  // 1. Weak maps relative to overall win rate (never flag a team's clearly strongest map as "weak")
  const mapEntries = Object.entries(stats.byMap).sort((a, b) => a[1].winPct - b[1].winPct);
  for (const [mapId, st] of mapEntries) {
    if (st.games < 4) continue;
    const isLaggingOverall = st.winPct <= stats.overall.winPct - 10;
    const isLosingMapNotOutlierBest =
      st.winPct <= 50 && st.winPct <= stats.overall.winPct + 6;
    if (isLaggingOverall || isLosingMapNotOutlierBest) {
      findings.push({
        severity: st.winPct <= 45 || st.winPct <= stats.overall.winPct - 15 ? 'high' : 'medium',
        area: `map:${mapId}`,
        title: `Weak map: ${mapId} (${st.wins}-${st.losses}, ${st.winPct}% vs overall ${stats.overall.winPct}%)`,
        detail: `Avg HP ${st.avgHpPct}%, dmg ${st.avgDamageDealt} dealt vs ${st.avgDamageTaken} taken, 1st-pick ${st.firstPickWinPct}% vs 2nd-pick ${st.secondPickWinPct}%.`,
      });
    }
  }

  // 2. Pick-order inversion & underperforming 1st-pick breed
  const fp = stats.byPickOrder.first;
  const sp = stats.byPickOrder.second;
  if (fp.games >= 6 && sp.games >= 6 && Math.abs(fp.winPct - sp.winPct) >= 8) {
    const weaker = fp.winPct < sp.winPct ? 'First Pick' : 'Second Pick';
    findings.push({
      severity: Math.abs(fp.winPct - sp.winPct) >= 10 ? 'high' : 'medium',
      area: 'bp',
      title: `Draft pick-order gap: First Pick ${fp.winPct}% vs Second Pick ${sp.winPct}%`,
      detail: `${weaker} trails by ${Math.abs(fp.winPct - sp.winPct).toFixed(1)}pp. Inspect per-breed 1st-pick win rates and snake-draft counter exposure.`,
    });
  }
  for (const b of bp.breeds) {
    if (b.firstPickDrafts >= 3 && b.firstPickWinPct <= stats.overall.winPct - 8) {
      findings.push({
        severity: 'high',
        area: 'bp',
        title: `First-pick trap candidate: ${b.breed} (${b.firstPickWinPct}% WR when 1st-picked across ${b.firstPickDrafts} drafts)`,
        detail: `Overall ${b.breed} WR is ${b.winPct}% (${b.picks}g, avg HP ${b.avgHpLeftPct}%) vs team overall ${stats.overall.winPct}%.`,
      });
    }
  }

  // 3. Per-map mechanic telemetry gaps (objective comparisons against opponent & engine thresholds)
  const byMapProf = profile.byMap ?? {};

  const snowMe = findProfile(byMapProf['snow-backyard'], focusTeam);
  const snowOpp = averageOppProfile(byMapProf['snow-backyard'], focusTeam);
  if (snowMe && snowMe.games >= 2) {
    if (
      snowMe.snowBackyard.chilledTimePct >= 18 ||
      (snowOpp && snowMe.avgDamageTakenEnv.cold >= snowOpp.avgDamageTakenEnv.cold + 18)
    ) {
      findings.push({
        severity: 'high',
        area: 'map:snow-backyard',
        title: `Excessive snow cold drain: ${snowMe.snowBackyard.chilledTimePct}% chilled, ${snowMe.avgDamageTakenEnv.cold} cold dmg/g`,
        detail: `Snow time ${snowMe.snowBackyard.snowTimePct}%, deck ${snowMe.snowBackyard.deckTimePct}%, grill ${snowMe.snowBackyard.grillTimePct}%, packed ${snowMe.snowBackyard.snowballsPackedPerGame}/g` +
          (snowOpp
            ? ` (opp: ${snowOpp.snowBackyard.chilledTimePct}% chilled, ${snowOpp.avgDamageTakenEnv.cold} cold dmg/g, ${snowOpp.snowBackyard.snowballsPackedPerGame} packed/g).`
            : '.'),
      });
    } else if (snowOpp && snowMe.snowBackyard.snowballsPackedPerGame + 4 < snowOpp.snowBackyard.snowballsPackedPerGame) {
      findings.push({
        severity: 'medium',
        area: 'map:snow-backyard',
        title: `Low snowball production: ${snowMe.snowBackyard.snowballsPackedPerGame}/g vs opp ${snowOpp.snowBackyard.snowballsPackedPerGame}/g`,
        detail: `Snowball hits landed ${snowMe.hitsLandedByCausePerGame.spring ?? 0}/g vs opp ${snowOpp.hitsLandedByCausePerGame.spring ?? 0}/g.`,
      });
    }
  }

  const bathMe = findProfile(byMapProf.bathroom, focusTeam);
  const bathOpp = averageOppProfile(byMapProf.bathroom, focusTeam);
  if (bathMe && bathMe.games >= 2) {
    if (
      bathMe.bathroom.refillTimePct < 20 ||
      (bathOpp && bathMe.bathroom.refillsPerGame + 20 < bathOpp.bathroom.refillsPerGame)
    ) {
      findings.push({
        severity: 'high',
        area: 'map:bathroom',
        title: `Bathroom water starvation: refill ${bathMe.bathroom.refillTimePct}% (${bathMe.bathroom.refillsPerGame} cells/g), Power Shots ${bathMe.bathroom.powerShotsPerGame}/g`,
        detail: `Avg wetness ${bathMe.bathroom.avgWetness} (${bathMe.avgDamageTakenEnv.wet} wet DoT/g), melee hit rate ${bathMe.meleeHitRatePct}%` +
          (bathOpp
            ? ` (opp: refill ${bathOpp.bathroom.refillTimePct}% / ${bathOpp.bathroom.refillsPerGame} cells/g, Power Shots ${bathOpp.bathroom.powerShotsPerGame}/g).`
            : '.'),
      });
    }
    if (bathMe.bathroom.dryerTimePct < 3 && bathMe.avgDamageTakenEnv.wet >= 40) {
      findings.push({
        severity: 'info',
        area: 'map:bathroom',
        title: `Low Bathroom dryer usage: ${bathMe.bathroom.dryerTimePct}% time (${bathMe.bathroom.fluffsPerGame} fluffs/g) despite ${bathMe.avgDamageTakenEnv.wet} wet DoT/g`,
        detail: `Avg wetness ${bathMe.bathroom.avgWetness}; opportunistically drying when safe could save HP in long ${stats.byMap.bathroom?.avgDurationSec ?? 0}s fights.`,
      });
    }
  }

  const treeMe = findProfile(byMapProf.treehouse, focusTeam);
  const treeOpp = averageOppProfile(byMapProf.treehouse, focusTeam);
  if (treeMe && treeMe.games >= 2) {
    if (treeMe.treehouse.canopyReachPct < 60) {
      findings.push({
        severity: 'high',
        area: 'map:treehouse',
        title: `Low Treehouse canopy control: reached canopy in only ${treeMe.treehouse.canopyReachPct}% of games (${treeMe.treehouse.canopyTimePct}% time)`,
        detail: `Seesaw launches ${treeMe.treehouse.seesawLaunchesPerGame}/g, ladder ${treeMe.treehouse.ladderStartsPerGame} start / ${treeMe.treehouse.ladderCompletesPerGame} top, canopy Mega Springs ${treeMe.treehouse.canopyMegaSpringsPerGame}/g` +
          (treeOpp
            ? ` (opp: reached ${treeOpp.treehouse.canopyReachPct}%, ${treeOpp.treehouse.seesawLaunchesPerGame} launches/g, ${treeOpp.treehouse.canopyMegaSpringsPerGame} Mega Springs/g).`
            : '.'),
      });
    } else {
      if (treeMe.treehouse.ladderStartsPerGame === 0) {
        findings.push({
          severity: 'info',
          area: 'map:treehouse',
          title: `Treehouse 2.4s vine ladder unused (0.00 starts/g)`,
          detail: `Seesaw opening is strong (${treeMe.treehouse.seesawLaunchesPerGame}/g, ${treeMe.treehouse.canopyReachPct}% reach), but solo ladder climbs could help retake canopy or contest North Mega Springs.`,
        });
      }
      if (treeOpp && treeOpp.canEatSecPerGame > treeMe.canEatSecPerGame + 0.6) {
        findings.push({
          severity: 'medium',
          area: 'map:treehouse',
          title: `Dropped Cat Cans feeding opponent: opp ate cans ${treeOpp.canEatSecPerGame}s/g vs yours ${treeMe.canEatSecPerGame}s/g`,
          detail: `Missed canopy Cat Can throws pop open on the ground (+40 HP / +118.8 Energy). Tighten throw accuracy or contest dropped cans.`,
        });
      }
    }
  }

  const kitMe = findProfile(byMapProf.kitchen, focusTeam);
  const kitOpp = averageOppProfile(byMapProf.kitchen, focusTeam);
  if (kitMe && kitMe.games >= 2) {
    const myDishes = kitMe.itemPickupsPerGame.plate + kitMe.itemPickupsPerGame.bowl;
    const oppDishes = kitOpp ? kitOpp.itemPickupsPerGame.plate + kitOpp.itemPickupsPerGame.bowl : 0;
    if (kitOpp && myDishes + 2.5 < oppDishes) {
      findings.push({
        severity: 'high',
        area: 'map:kitchen',
        title: `Underusing Kitchen dishes: ${myDishes.toFixed(2)} dishes/g (rack ${kitMe.rackPlatePickupsPerGame}/g) vs opp ${oppDishes.toFixed(2)}/g`,
        detail: `Dish hits landed ${kitMe.hitsLandedByCausePerGame.dish ?? 0}/g vs taken ${kitMe.hitsTakenByCausePerGame.dish ?? 0}/g; pan pickups ${kitMe.itemPickupsPerGame.pan}/g.`,
      });
    }
    if (kitMe.kitchenPerchReachPct < 30) {
      findings.push({
        severity: 'info',
        area: 'map:kitchen',
        title: `Kitchen high perches (pantry/fridge z>=183) rarely climbed (${kitMe.kitchenPerchReachPct}% of games)`,
        detail: `High-perch boxes broken: ${kitMe.highPerchBoxesBrokenPerGame}/g; counter time ${kitMe.kitchenCounterPct}%.`,
      });
    }
  }

  const livingRoomMe = findProfile(byMapProf['living-room'], focusTeam);
  const livingRoomOpp = averageOppProfile(byMapProf['living-room'], focusTeam);
  if (livingRoomMe && livingRoomMe.games >= 2) {
    if (livingRoomOpp && livingRoomMe.itemPickupsPerGame.pillow + 2 < livingRoomOpp.itemPickupsPerGame.pillow) {
      findings.push({
        severity: 'medium',
        area: 'map:living-room',
        title: `Underusing Living Room Pillows: ${livingRoomMe.itemPickupsPerGame.pillow}/g (${livingRoomMe.pillowWallSplatsInflictedPerGame} Wall Splats/g) vs opp ${livingRoomOpp.itemPickupsPerGame.pillow}/g (${livingRoomOpp.pillowWallSplatsInflictedPerGame} Wall Splats/g)`,
        detail: `Closed Living Room walls & dividers turn pillow throws/melee into frequent Wall Splats (+12 dmg + 0.4s stun).`,
      });
    }
    if (livingRoomOpp && livingRoomMe.propsBrokenPerGame + 0.7 < livingRoomOpp.propsBrokenPerGame) {
      findings.push({
        severity: 'medium',
        area: 'map:living-room',
        title: `Falling behind on Living Room pushable props: ${livingRoomMe.propsBrokenPerGame}/g (${livingRoomMe.propStunHitsInflictedPerGame} stun hits/g) vs opp ${livingRoomOpp.propsBrokenPerGame}/g (${livingRoomOpp.propStunHitsInflictedPerGame} stun hits/g)`,
        detail: `Knocking cups/remotes off furniture grants +25 skill meter, a buff, and 18 dmg + 0.5s stun to ground foes.`,
      });
    }
  }

  // 4. Cross-map micro, energy economy, heals, revives, and ults
  if (meAll) {
    if (meAll.meleeHitRatePct < 32) {
      findings.push({
        severity: 'high',
        area: 'combat',
        title: `Low melee hit rate: ${meAll.meleeHitRatePct}% (${meAll.meleeHitsPerGame} hits / ${meAll.avgMeleeSwingsPerGame} swings/g)`,
        detail: `Combat whiffs: ${meAll.meleeCombatWhiffsPerGame}/g` +
          (oppAll ? ` (opp melee hit rate: ${oppAll.meleeHitRatePct}%). Check single-stick facing lock through windup+active ticks.` : '.'),
      });
    }
    if (meAll.lowEnergyTimePct >= 62) {
      findings.push({
        severity: meAll.lowEnergyTimePct >= 70 ? 'high' : 'medium',
        area: 'economy',
        title: `High low-Energy (<70%) penalty time: ${meAll.lowEnergyTimePct}% (avg energy ${meAll.avgEnergyPct}%, dashes ${meAll.avgDashesPerGame}/g)`,
        detail: `Below 70% Energy linearly penalizes speed, attack damage, and passive skill recharge. Well-Fed time: ${meAll.wellFedPct}%.`,
      });
    }
    if (meAll.healPackExpiredNeedy >= Math.max(3, Math.round(meAll.games * 0.08))) {
      findings.push({
        severity: 'medium',
        area: 'support',
        title: `${meAll.healPackExpiredNeedy} needy Healing Packs expired unused (${meAll.healPackExpiredTotal} total, ${meAll.healPackExpiredFullTeam} while team healthy)`,
        detail: `Team dropped below 85% self / 80% ally HP while holding a pack. Tighten self-groom / ally-groom thresholds so +50 HP packs aren't wasted.`,
      });
    }
    if (meAll.revivesAttempted >= 12 && meAll.reviveSuccessPct < 20) {
      const byHit = meAll.revivesInterruptedByHit;
      const byMove = meAll.revivesCancelledByMove;
      const earlyC = meAll.revivesCancelledEarly;
      const lateC = meAll.revivesCancelledLate;
      const cancelHint =
        byMove > byHit
          ? earlyC >= lateC
            ? `Mostly early (<15%) move-cancels (early=${earlyC}, late>=50%=${lateC}, hit=${byHit}) — likely accidental walk-past 0.35s auto-revive lockouts near downed allies!`
            : `Frequent late (>=50%) move-aborts (late=${lateC}, early=${earlyC}, hit=${byHit}) — raise commitment hysteresis once a revive is past halfway!`
          : `Mostly enemy-interrupted (${byHit} hit vs ${byMove} move) — widen enemy intercept/dash radius before committing.`;
      findings.push({
        severity: meAll.revivesAttempted / Math.max(1, meAll.games) > 1.5 ? 'high' : 'medium',
        area: 'teamplay',
        title: `Low revive conversion: ${meAll.revivesCompleted}/${meAll.revivesAttempted} (${meAll.reviveSuccessPct}%, hit=${byHit} / move=${byMove} [early=${earlyC}, late=${lateC}])`,
        detail: cancelHint,
      });
    }
    if (meAll.games >= 8 && meAll.patchMetrics.dashPunishTakenPerGame >= 1.5) {
      findings.push({
        severity: 'medium',
        area: 'combat',
        title: `Frequent 1.5x anti-dash spring punishes suffered: ${meAll.patchMetrics.dashPunishTakenPerGame}/g (inflicted ${meAll.patchMetrics.dashPunishInflictedPerGame}/g)`,
        detail: `Avoid dashing through open projectile LOS of enemies holding springs/water/snowballs (1.5x dmg + instant dash interrupt).`,
      });
    }
    if (meAll.games >= 8 && meAll.patchMetrics.lowToHighMeleeBlockedPerGame >= 1.5) {
      findings.push({
        severity: 'medium',
        area: 'combat',
        title: `Upward melee swings blocked by 34px height protection: ${meAll.patchMetrics.lowToHighMeleeBlockedPerGame}/g (high-to-low hits ${meAll.patchMetrics.highToLowMeleeHitsPerGame}/g)`,
        detail: `Jump onto enemy furniture perches before meleeing or punish perched foes with ranged springs/pillows.`,
      });
    }
    if (meAll.games >= 8 && meAll.ultDeniedDeathsTotal / meAll.games >= 0.65) {
      const topDenied = Object.entries(meAll.deathsByBreed)
        .filter(([, s]) => s.ultDenied > 0)
        .sort((a, b) => b[1].ultDenied - a[1].ultDenied)
        .slice(0, 3)
        .map(([b, s]) => `${b}:${s.ultDenied}`)
        .join(', ');
      findings.push({
        severity: 'medium',
        area: 'ults',
        title: `Frequent ult-denied deaths: ${meAll.ultDeniedDeathsTotal} deaths at >=85% skill meter (${(meAll.ultDeniedDeathsTotal / meAll.games).toFixed(2)}/g)`,
        detail: `Top affected breeds: ${topDenied || '-'}. Cast ults earlier under pressure or protect high-meter carries.`,
      });
    }
    if (meAll.games >= 8 && meAll.earlyKoBefore10sPerGame >= 0.45) {
      const topEarly = Object.entries(meAll.deathsByBreed)
        .filter(([, s]) => s.earlyDeaths > 0)
        .sort((a, b) => b[1].earlyDeaths - a[1].earlyDeaths)
        .slice(0, 3)
        .map(([b, s]) => `${b}:${s.earlyDeaths}`)
        .join(', ');
      findings.push({
        severity: 'medium',
        area: 'survival',
        title: `High early-death (<10s) rate: ${meAll.earlyKoBefore10sPerGame}/g (First-Blood rate ${meAll.firstBloodRatePct}%)`,
        detail: `Early-KO victims: ${topEarly || '-'}. Check opening box routes, 1v2 overextension, and squishy carry spacing.`,
      });
    }
    const um = meAll.ultMetrics;
    if (um.bunnyGrabs + um.bunnyWhiffs >= 10 && um.bunnyGrabRatePct < 45) {
      findings.push({
        severity: 'medium',
        area: 'ults',
        title: `Low Coco Bunny Kick grab rate: ${um.bunnyGrabs}/${um.bunnyGrabs + um.bunnyWhiffs} (${um.bunnyGrabRatePct}%)`,
        detail: `Opponents dash out of pounces reliably; prefer targets on dash cooldown, stunned, reviving, or cornered.`,
      });
    }
    if (um.rampageSlams >= 10 && um.rampageSlamHits / um.rampageSlams < 0.25) {
      findings.push({
        severity: 'info',
        area: 'ults',
        title: `Low Mocha Rampage finale slam hit rate: ${um.rampageSlamHits}/${um.rampageSlams} (${((100 * um.rampageSlamHits) / um.rampageSlams).toFixed(1)}%)`,
        detail: `Position tighter onto targets in the final second before the automatic shockwave slam.`,
      });
    }
  }

  // Sort findings high -> medium -> info
  const sevRank = { high: 0, medium: 1, info: 2 };
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  // 5. Pick up to 6 diverse, high-signal games to inspect via `timeline` / `inspect`
  const recommendedGames: RecommendedGame[] = [];
  const usedGameIdx = new Set<number>();

  const pushGame = (m: AnalyzableMatch | undefined, tag: string) => {
    if (!m || usedGameIdx.has(m.gameIndex)) return;
    usedGameIdx.add(m.gameIndex);
    const s = m.summary;
    const t0 = s.teams[0];
    const t1 = s.teams[1];
    recommendedGames.push({
      gameIndex: m.gameIndex,
      mapId: s.mapId,
      tag,
      durationSec: s.durationSec,
      reason: s.reason,
      replayFile: m.replayFile,
      summaryLine: `#${m.gameIndex} ${s.mapId} | ${t0.agentId}(${s.draft.teamBreeds[0].join('/')}) vs ${t1.agentId}(${s.draft.teamBreeds[1].join('/')}) -> ${s.winnerAgentId ?? 'DRAW'} (${s.durationSec.toFixed(1)}s, ${s.reason}, hp ${Math.round(t0.remainingHpFraction * 100)}%-${Math.round(t1.remainingHpFraction * 100)}%)`,
    });
  };

  const myLosses = matches.filter((m) => {
    const s = m.summary;
    const myIdx = s.teams[0].agentId === focusTeam ? 0 : s.teams[1].agentId === focusTeam ? 1 : -1;
    return myIdx >= 0 && s.winnerTeam !== null && s.winnerTeam !== myIdx;
  });

  // Worst loss (highest remaining enemy HP) on each of the 2 weakest maps
  for (const [mapId] of mapEntries.slice(0, 2)) {
    const mapLosses = myLosses
      .filter((m) => m.summary.mapId === mapId)
      .sort((a, b) => {
        const oppHp = (m: AnalyzableMatch) => {
          const oppIdx = m.summary.teams[0].agentId === focusTeam ? 1 : 0;
          return m.summary.teams[oppIdx].remainingHpFraction;
        };
        return oppHp(b) - oppHp(a);
      });
    pushGame(mapLosses[0], `heaviest-loss:${mapId}`);
  }

  // Fastest loss overall (catches early burst / 1st-pick squishy blowups)
  const fastestLoss = [...myLosses].sort((a, b) => a.summary.durationSec - b.summary.durationSec)[0];
  pushGame(fastestLoss, 'fastest-loss');

  // Timeout loss or longest loss (catches stalls / endgame pacing issues)
  const timeoutOrLongestLoss = [...myLosses].sort(
    (a, b) =>
      (b.summary.reason === 'timeout' ? 1 : 0) - (a.summary.reason === 'timeout' ? 1 : 0) ||
      b.summary.durationSec - a.summary.durationSec
  )[0];
  pushGame(timeoutOrLongestLoss, 'longest-or-timeout-loss');

  // Close loss (narrowest HP margin)
  const closeLoss = [...myLosses].sort((a, b) => {
    const margin = (m: AnalyzableMatch) =>
      Math.abs(m.summary.teams[0].remainingHpFraction - m.summary.teams[1].remainingHpFraction);
    return margin(a) - margin(b);
  })[0];
  pushGame(closeLoss, 'closest-loss');

  return {
    focusTeam,
    opponents,
    totalMatches: matches.length,
    replaysAnalyzed: profile.replaysAnalyzed,
    stats,
    bp,
    profile,
    findings,
    recommendedGames,
  };
}

function deltaOf(before: number, after: number, decimals: 1 | 2 = 1): MetricDelta {
  const factor = decimals === 2 ? 100 : 10;
  return {
    before: Math.round(before * factor) / factor,
    after: Math.round(after * factor) / factor,
    delta: Math.round((after - before) * factor) / factor,
  };
}

function findingKey(f: DigestFinding): string {
  // Stable key by area + prefix before colon so slight numeric shifts match as "persisting"
  const prefix = f.title.split(':')[0].trim().toLowerCase();
  return `${f.area}::${prefix}`;
}

function logFactorial(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/** Exact two-sided McNemar binomial p-value for discordant pairs (b = L->W, c = W->L). */
function exactMcNemarPValue(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const kMax = Math.min(b, c);
  const logN = logFactorial(n);
  const logHalfN = -n * Math.LN2;
  let pOneTail = 0;
  for (let k = 0; k <= kMax; k++) {
    pOneTail += Math.exp(logN - logFactorial(k) - logFactorial(n - k) + logHalfN);
  }
  return Math.min(1, Math.round(2 * pOneTail * 10000) / 10000);
}

/**
 * Computes exact seed-matched paired win/loss flips, 95% paired CI, and McNemar significance
 * between two sets of matches for `focusTeam`.
 */
export function computePairedComparison(
  beforeMatches: readonly AnalyzableMatch[],
  afterMatches: readonly AnalyzableMatch[],
  focusTeam: string
): PairedComparisonStats | undefined {
  const keyAndOutcome = (m: AnalyzableMatch) => {
    const s = m.summary;
    const myIdx = s.teams[0].agentId === focusTeam ? 0 : s.teams[1].agentId === focusTeam ? 1 : -1;
    if (myIdx < 0) return null;
    const oppId = s.teams[myIdx === 0 ? 1 : 0].agentId;
    const side: 'red' | 'blue' = myIdx === 0 ? 'red' : 'blue';
    const firstPick = s.draft.firstPickTeam === myIdx ? '1st' : '2nd';
    const result: 'win' | 'loss' | 'draw' =
      s.winnerTeam === null ? 'draw' : s.winnerTeam === myIdx ? 'win' : 'loss';
    const mapId = normalizeArenaId(s.mapId);
    const key = `${oppId}|${mapId}|${s.seed}|${side}|${firstPick}`;
    return { key, mapId, opponent: oppId, seed: s.seed, side, result, gameIndex: m.gameIndex };
  };

  const beforeBuckets = new Map<string, ReturnType<typeof keyAndOutcome>[]>();
  for (const m of beforeMatches) {
    const info = keyAndOutcome(m);
    if (!info) continue;
    let q = beforeBuckets.get(info.key);
    if (!q) {
      q = [];
      beforeBuckets.set(info.key, q);
    }
    q.push(info);
  }

  let matchedGames = 0;
  let bothWin = 0;
  let bothLoss = 0;
  let bothDraw = 0;
  let lossToWin = 0;
  let winToLoss = 0;
  let otherFlips = 0;
  const diffs: number[] = [];
  const topLossToWin: PairedFlipSample[] = [];
  const topWinToLoss: PairedFlipSample[] = [];

  for (const m of afterMatches) {
    const afterInfo = keyAndOutcome(m);
    if (!afterInfo) continue;
    const bucket = beforeBuckets.get(afterInfo.key);
    if (!bucket || bucket.length === 0) continue;
    const beforeInfo = bucket.shift()!;
    matchedGames++;

    const wBefore = beforeInfo.result === 'win' ? 1 : 0;
    const wAfter = afterInfo.result === 'win' ? 1 : 0;
    diffs.push(wAfter - wBefore);

    if (beforeInfo.result === 'win' && afterInfo.result === 'win') {
      bothWin++;
    } else if (beforeInfo.result === 'loss' && afterInfo.result === 'loss') {
      bothLoss++;
    } else if (beforeInfo.result === 'draw' && afterInfo.result === 'draw') {
      bothDraw++;
    } else if (beforeInfo.result === 'loss' && afterInfo.result === 'win') {
      lossToWin++;
      if (topLossToWin.length < 6) {
        topLossToWin.push({
          mapId: afterInfo.mapId,
          opponent: afterInfo.opponent,
          seed: afterInfo.seed,
          side: afterInfo.side,
          beforeGame: beforeInfo.gameIndex,
          afterGame: afterInfo.gameIndex,
          beforeResult: beforeInfo.result,
          afterResult: afterInfo.result,
        });
      }
    } else if (beforeInfo.result === 'win' && afterInfo.result === 'loss') {
      winToLoss++;
      if (topWinToLoss.length < 6) {
        topWinToLoss.push({
          mapId: afterInfo.mapId,
          opponent: afterInfo.opponent,
          seed: afterInfo.seed,
          side: afterInfo.side,
          beforeGame: beforeInfo.gameIndex,
          afterGame: afterInfo.gameIndex,
          beforeResult: beforeInfo.result,
          afterResult: afterInfo.result,
        });
      }
    } else {
      otherFlips++;
    }
  }

  if (matchedGames === 0) return undefined;

  const meanD = diffs.reduce((s, x) => s + x, 0) / matchedGames;
  const varD =
    matchedGames > 1
      ? diffs.reduce((s, x) => s + (x - meanD) * (x - meanD), 0) / (matchedGames - 1)
      : 0;
  const se = Math.sqrt(varD / matchedGames);
  const halfWidth = 1.96 * se;
  const mcnemarPValue = exactMcNemarPValue(lossToWin, winToLoss);

  return {
    matchedGames,
    bothWin,
    bothLoss,
    bothDraw,
    lossToWin,
    winToLoss,
    otherFlips,
    netWinFlip: lossToWin - winToLoss,
    pairedWinDeltaPct: Math.round(meanD * 1000) / 10,
    ci95LowPct: Math.round((meanD - halfWidth) * 1000) / 10,
    ci95HighPct: Math.round((meanD + halfWidth) * 1000) / 10,
    mcnemarPValue,
    significantAt05: mcnemarPValue < 0.05,
    topLossToWin,
    topWinToLoss,
  };
}

/**
 * Compares two DigestReports (`before` vs `after`) for the same team, producing overall/map
 * metric deltas, optional seed-matched McNemar significance stats, and resolved vs new findings.
 */
export function buildDigestDiff(
  before: DigestReport,
  after: DigestReport,
  options?: {
    beforeMatches?: readonly AnalyzableMatch[];
    afterMatches?: readonly AnalyzableMatch[];
  }
): DigestDiffReport {
  const focusTeam = after.focusTeam;
  const ovB = before.stats.overall;
  const ovA = after.stats.overall;

  const mapIds = [...new Set([...Object.keys(before.stats.byMap), ...Object.keys(after.stats.byMap)])];
  const byMap: MapDiffRow[] = mapIds.map((mapId) => {
    const sb = before.stats.byMap[mapId];
    const sa = after.stats.byMap[mapId];
    const pb = findProfile(before.profile.byMap?.[mapId], before.focusTeam);
    const pa = findProfile(after.profile.byMap?.[mapId], after.focusTeam);
    const keyMechanics: Record<string, MetricDelta> = {};
    if (pb && pa) {
      if (mapId === 'snow-backyard') {
        keyMechanics.coldDmg = deltaOf(pb.avgDamageTakenEnv.cold, pa.avgDamageTakenEnv.cold);
        keyMechanics.chilledPct = deltaOf(pb.snowBackyard.chilledTimePct, pa.snowBackyard.chilledTimePct);
        keyMechanics.packedPerG = deltaOf(
          pb.snowBackyard.snowballsPackedPerGame,
          pa.snowBackyard.snowballsPackedPerGame,
          2
        );
        keyMechanics.spreadPx = deltaOf(pb.avgTeamSpreadPx, pa.avgTeamSpreadPx);
      } else if (mapId === 'living-room') {
        keyMechanics.pillowsPerG = deltaOf(pb.itemPickupsPerGame.pillow, pa.itemPickupsPerGame.pillow, 2);
        keyMechanics.wallSplats = deltaOf(
          pb.pillowWallSplatsInflictedPerGame,
          pa.pillowWallSplatsInflictedPerGame,
          2
        );
        keyMechanics.propsPerG = deltaOf(pb.propsBrokenPerGame, pa.propsBrokenPerGame, 2);
      } else if (mapId === 'bedroom') {
        keyMechanics.pillowsPerG = deltaOf(pb.itemPickupsPerGame.pillow, pa.itemPickupsPerGame.pillow, 2);
        keyMechanics.propsPerG = deltaOf(pb.propsBrokenPerGame, pa.propsBrokenPerGame, 2);
        keyMechanics.highGroundPct = deltaOf(pb.highGroundPct, pa.highGroundPct);
      } else if (mapId === 'kitchen') {
        const dB = pb.itemPickupsPerGame.plate + pb.itemPickupsPerGame.bowl;
        const dA = pa.itemPickupsPerGame.plate + pa.itemPickupsPerGame.bowl;
        keyMechanics.dishesPerG = deltaOf(dB, dA, 2);
        keyMechanics.pansPerG = deltaOf(pb.itemPickupsPerGame.pan, pa.itemPickupsPerGame.pan, 2);
      } else if (mapId === 'bathroom') {
        keyMechanics.refillPct = deltaOf(pb.bathroom.refillTimePct, pa.bathroom.refillTimePct);
        keyMechanics.powerShots = deltaOf(pb.bathroom.powerShotsPerGame, pa.bathroom.powerShotsPerGame, 2);
        keyMechanics.wet2PlusPct = deltaOf(pb.bathroom.wet2PlusTimePct, pa.bathroom.wet2PlusTimePct);
        keyMechanics.wetDmg = deltaOf(pb.avgDamageTakenEnv.wet, pa.avgDamageTakenEnv.wet);
      } else if (mapId === 'treehouse') {
        keyMechanics.canopyReachPct = deltaOf(pb.treehouse.canopyReachPct, pa.treehouse.canopyReachPct);
        keyMechanics.waveStuns = deltaOf(pb.treehouse.seesawWaveStunsPerGame, pa.treehouse.seesawWaveStunsPerGame, 2);
        keyMechanics.megaSpPerG = deltaOf(
          pb.treehouse.canopyMegaSpringsPerGame,
          pa.treehouse.canopyMegaSpringsPerGame,
          2
        );
        keyMechanics.canEatSec = deltaOf(pb.canEatSecPerGame, pa.canEatSecPerGame, 2);
      }
    }

    return {
      mapId,
      beforeGames: sb?.games ?? 0,
      afterGames: sa?.games ?? 0,
      beforeWins: sb?.wins ?? 0,
      beforeLosses: sb?.losses ?? 0,
      afterWins: sa?.wins ?? 0,
      afterLosses: sa?.losses ?? 0,
      winPct: deltaOf(sb?.winPct ?? 0, sa?.winPct ?? 0),
      avgHpPct: deltaOf(sb?.avgHpPct ?? 0, sa?.avgHpPct ?? 0),
      avgDurationSec: deltaOf(sb?.avgDurationSec ?? 0, sa?.avgDurationSec ?? 0),
      dmgDealt: deltaOf(sb?.avgDamageDealt ?? 0, sa?.avgDamageDealt ?? 0),
      dmgTaken: deltaOf(sb?.avgDamageTaken ?? 0, sa?.avgDamageTaken ?? 0),
      keyMechanics,
    };
  });

  const meB = findProfile(before.profile.teams, before.focusTeam);
  const meA = findProfile(after.profile.teams, after.focusTeam);
  const profileDeltas: Record<string, MetricDelta> = {};
  if (meB && meA) {
    profileDeltas.meleeHitRatePct = deltaOf(meB.meleeHitRatePct, meA.meleeHitRatePct);
    profileDeltas.springHitRatePct = deltaOf(
      meB.projectileMetrics.springHitRatePct,
      meA.projectileMetrics.springHitRatePct
    );
    profileDeltas.pillowHitRatePct = deltaOf(
      meB.projectileMetrics.pillowThrowHitRatePct,
      meA.projectileMetrics.pillowThrowHitRatePct
    );
    profileDeltas.dashPunishNet = deltaOf(
      meB.patchMetrics.dashPunishInflictedPerGame - meB.patchMetrics.dashPunishTakenPerGame,
      meA.patchMetrics.dashPunishInflictedPerGame - meA.patchMetrics.dashPunishTakenPerGame,
      2
    );
    profileDeltas.lowToHighBlocked = deltaOf(
      meB.patchMetrics.lowToHighMeleeBlockedPerGame,
      meA.patchMetrics.lowToHighMeleeBlockedPerGame,
      2
    );
    profileDeltas.firstBloodRatePct = deltaOf(meB.firstBloodRatePct, meA.firstBloodRatePct);
    profileDeltas.earlyKoPerGame = deltaOf(meB.earlyKoBefore10sPerGame, meA.earlyKoBefore10sPerGame, 2);
    profileDeltas.ultDeniedPerGame = deltaOf(
      meB.ultDeniedDeathsTotal / Math.max(1, meB.games),
      meA.ultDeniedDeathsTotal / Math.max(1, meA.games),
      2
    );
    profileDeltas.lowEnergyTimePct = deltaOf(meB.lowEnergyTimePct, meA.lowEnergyTimePct);
    profileDeltas.wellFedPct = deltaOf(meB.wellFedPct, meA.wellFedPct);
    profileDeltas.spreadPx = deltaOf(meB.avgTeamSpreadPx, meA.avgTeamSpreadPx);
    profileDeltas.iso1v2Pct = deltaOf(meB.isolated1v2RatePct, meA.isolated1v2RatePct);
    profileDeltas.reviveSuccessPct = deltaOf(meB.reviveSuccessPct, meA.reviveSuccessPct);
    profileDeltas.revLateAbortPerG = deltaOf(
      meB.revivesCancelledLate / Math.max(1, meB.games),
      meA.revivesCancelledLate / Math.max(1, meA.games),
      2
    );
    profileDeltas.healExpiredNeedy = deltaOf(
      meB.healPackExpiredNeedy / Math.max(1, meB.games),
      meA.healPackExpiredNeedy / Math.max(1, meA.games),
      2
    );
    profileDeltas.bunnyGrabRatePct = deltaOf(
      meB.ultMetrics.bunnyGrabRatePct,
      meA.ultMetrics.bunnyGrabRatePct
    );
    profileDeltas.laserCrashRatePct = deltaOf(
      meB.ultMetrics.laserCrashRatePct,
      meA.ultMetrics.laserCrashRatePct
    );
  }

  const beforeKeys = new Map(before.findings.map((f) => [findingKey(f), f]));
  const afterKeys = new Map(after.findings.map((f) => [findingKey(f), f]));
  const resolvedFindings: DigestFinding[] = [];
  const newFindings: DigestFinding[] = [];
  const persistingFindings: DigestFinding[] = [];

  for (const [k, f] of beforeKeys) {
    if (!afterKeys.has(k)) resolvedFindings.push(f);
  }
  for (const [k, f] of afterKeys) {
    if (beforeKeys.has(k)) persistingFindings.push(f);
    else newFindings.push(f);
  }

  const paired =
    options?.beforeMatches && options?.afterMatches
      ? computePairedComparison(options.beforeMatches, options.afterMatches, focusTeam)
      : undefined;

  return {
    focusTeam,
    beforeMatches: before.totalMatches,
    afterMatches: after.totalMatches,
    beforeReplays: before.replaysAnalyzed,
    afterReplays: after.replaysAnalyzed,
    ...(paired ? { paired } : {}),
    overall: {
      winPct: deltaOf(ovB.winPct, ovA.winPct),
      firstPickWinPct: deltaOf(before.stats.byPickOrder.first.winPct, after.stats.byPickOrder.first.winPct),
      secondPickWinPct: deltaOf(before.stats.byPickOrder.second.winPct, after.stats.byPickOrder.second.winPct),
      avgHpPct: deltaOf(ovB.avgHpPct, ovA.avgHpPct),
      avgDurationSec: deltaOf(ovB.avgDurationSec, ovA.avgDurationSec),
      avgDamageDealt: deltaOf(ovB.avgDamageDealt, ovA.avgDamageDealt),
      avgDamageTaken: deltaOf(ovB.avgDamageTaken, ovA.avgDamageTaken),
      faults: deltaOf(ovB.totalFaults, ovA.totalFaults),
    },
    byMap,
    profileDeltas,
    resolvedFindings,
    newFindings,
    persistingFindings,
  };
}
