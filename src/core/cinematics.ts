/**
 * Pre-round spotlight roll-call + 3-2-1 countdown, match-point pre-KO slow-mo,
 * and post-KO dramatic finish / winner-grooming celebration.
 *
 * Part of the simulation, not just presentation: these set the engine's `timeScale`. In particular
 * the pre-KO slow-mo (also active in tournament matches) runs each tick at 22% speed for a moment
 * right before a likely match-winning hit, and the round intro blocks combat until "GO!".
 */
import { WALL_THICKNESS } from './arena';
import type { CoreEvent } from './events';
import { PAN_DAMAGE, PILLOW_MELEE_DAMAGE } from './maps/kitchenItems';
import type {
  ArenaMap,
  DartProjectile,
  GameConfig,
  PlayerId,
  PlayerState,
  TeamId,
  Vec2,
} from './types';

export interface RoundIntroState {
  /** Ordered player IDs to spotlight one-by-one before the countdown (human players). */
  focusPlayerIds: PlayerId[];
  /** Real-time seconds spent focusing each player (1.2s). */
  perPlayerSec: number;
  /** Real-time seconds spent pulling out to full arena with 3-2-1 countdown (3.0s). */
  countdownSec: number;
  /** Real-time seconds the "GO!" flash remains visible once combat unlocks (0.75s). */
  goBannerSec: number;
  /** Unscaled real-time seconds elapsed since the intro started. */
  elapsed: number;
  phase: 'spotlight' | 'countdown' | 'go';
  /** Index into `focusPlayerIds` currently being spotlighted (-1 during countdown/go). */
  currentIndex: number;
  /** Active countdown numeral (3, 2, 1) during 'countdown', or 0 otherwise. */
  countdownNumber: number;
  lastSpotlightSoundIdx: number;
  lastCountdownSoundNum: number;
}

export interface DramaticFinishState {
  isMatchWin: boolean;
  /** Unscaled real-time seconds elapsed since the decisive KO */
  elapsed: number;
  phase: 'hitstop' | 'slowmo' | 'celebrate';
  impactPos: Vec2;
  impactZ: number;
  victimId: PlayerId;
  killerId: PlayerId | null;
  winnerId: PlayerId | 'draw';
  winnerTeam: TeamId | null;
  /** Winning cat(s) close enough to the defeated sleeping cat to lie down beside it and lick it */
  groomingWinnerIds: PlayerId[];
  /** Subset of `groomingWinnerIds` currently arrived beside the sleeping cat and actively licking */
  activelyGroomingIds: PlayerId[];
  /**
   * Where each grooming winner settles to lick: behind / beside the sleeping cat (never in front),
   * so the curled-up sleeper's face toward the camera stays in view.
   */
  groomSpots: Partial<Record<PlayerId, Vec2>>;
  /** Unscaled real-time seconds from KO until the Match Results screen opens */
  resultsDelaySec: number;
  spotlightFired: boolean;
}

export interface PreKoSlowMoState {
  active: boolean;
  /** Remaining unscaled real-time seconds for this pre-impact slow-mo window */
  timer: number;
  focusPos: Vec2;
  victimId: PlayerId;
  attackerId: PlayerId;
}

const PLAYER_RADIUS = 22;
const SLEEPER_LICK_DIST = 57;
const MELEE_MAX_VERTICAL_DIFF = 56;

function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export interface CinematicsHost {
  readonly arena: ArenaMap;
  readonly config: GameConfig;
  readonly players: PlayerState[];
  readonly darts: DartProjectile[];
  readonly winnerId: PlayerId | 'draw' | null;
  readonly winnerTeam: TeamId | null;
  readonly teamWins: [number, number];
  readonly roundsToWin: number;
  readonly lastHitBy: (PlayerId | null)[];
  hitstopTimer: number;
  timeScale: number;
  isTeamMode(): boolean;
  areEnemies(a: PlayerState, b: PlayerState): boolean;
  isScratcherSwinger(p: PlayerState): boolean;
  swingsPan(p: PlayerState): boolean;
  swingsPillow(p: PlayerState): boolean;
  getPlayerStats(p: PlayerState): { meleeDamage: number };
  getEffectiveStatScale(p: PlayerState): number;
  meleeRangeOf(p: PlayerState): number;
  meleeArcOf(p: PlayerState): number;
  incomingDamage(p: PlayerState, dmg: number): number;
  effectiveDartDamage(dart: DartProjectile, targetZ: number): number;
  collidesWithSolidObstacle(pos: Vec2, radius: number): boolean;
  stepIntroParticles(dt: number): void;
  emit(ev: CoreEvent): void;
}

export class CinematicsController {
  public roundIntro: RoundIntroState | null = null;
  public roundIntroPlayed = false;
  public roundIntroEnabled = false;
  public dramaticFinish: DramaticFinishState | null = null;
  public preKoSlowMo: PreKoSlowMoState | null = null;
  private preKoSlowMoCooldown = 0;

  constructor(private readonly host: CinematicsHost) {}

  public reset(): void {
    this.dramaticFinish = null;
    this.preKoSlowMo = null;
    this.preKoSlowMoCooldown = 0;
    this.roundIntro = null;
    this.roundIntroPlayed = false;
    this.host.timeScale = 1;
  }

  public clearPreKoSlowMo(): void {
    this.preKoSlowMo = null;
    this.preKoSlowMoCooldown = 0;
  }

  public startRoundIntro(): void {
    const humans = this.host.players.filter((p) => !p.isAi).map((p) => p.id);
    const hasSpotlights = humans.length > 0;
    const intro: RoundIntroState = {
      focusPlayerIds: humans,
      perPlayerSec: 1.2,
      countdownSec: 3.0,
      goBannerSec: 0.75,
      elapsed: 0,
      phase: hasSpotlights ? 'spotlight' : 'countdown',
      currentIndex: hasSpotlights ? 0 : -1,
      countdownNumber: hasSpotlights ? 0 : 3,
      lastSpotlightSoundIdx: -1,
      lastCountdownSoundNum: 4,
    };
    this.roundIntro = intro;
    this.roundIntroPlayed = true;
    if (hasSpotlights) {
      this.triggerIntroSpotlightCue(intro, 0);
    } else {
      intro.lastCountdownSoundNum = 3;
      this.host.emit({ type: 'intro-countdown', num: 3 });
    }
  }

  public cancelRoundIntro(): void {
    this.roundIntro = null;
  }

  public isRoundIntroBlocking(): boolean {
    return this.roundIntro !== null && this.roundIntro.phase !== 'go';
  }

  private triggerIntroSpotlightCue(intro: RoundIntroState, idx: number): void {
    intro.lastSpotlightSoundIdx = idx;
    const pid = intro.focusPlayerIds[idx];
    const p = this.host.players[pid];
    if (!p) return;
    this.host.emit({
      type: 'intro-spotlight',
      player: p,
      index: idx,
      total: intro.focusPlayerIds.length,
    });
  }

  /** Advances the pre-round intro; returns true while gameplay physics/AI should remain frozen. */
  public updateRoundIntro(dt: number): boolean {
    const intro = this.roundIntro;
    if (!intro) return false;

    intro.elapsed += dt;
    const spotlightTotal = intro.focusPlayerIds.length * intro.perPlayerSec;

    if (intro.elapsed < spotlightTotal) {
      intro.phase = 'spotlight';
      const idx = Math.min(
        intro.focusPlayerIds.length - 1,
        Math.floor(intro.elapsed / intro.perPlayerSec)
      );
      intro.currentIndex = idx;
      intro.countdownNumber = 0;
      if (idx !== intro.lastSpotlightSoundIdx) {
        this.triggerIntroSpotlightCue(intro, idx);
      }
      this.host.stepIntroParticles(dt);
      return true;
    }

    const cdElapsed = intro.elapsed - spotlightTotal;
    if (cdElapsed < intro.countdownSec) {
      intro.phase = 'countdown';
      intro.currentIndex = -1;
      const num = Math.max(1, 3 - Math.floor(cdElapsed));
      intro.countdownNumber = num;
      if (num !== intro.lastCountdownSoundNum) {
        intro.lastCountdownSoundNum = num;
        this.host.emit({ type: 'intro-countdown', num });
      }
      this.host.stepIntroParticles(dt);
      return true;
    }

    const goElapsed = cdElapsed - intro.countdownSec;
    if (goElapsed < intro.goBannerSec) {
      if (intro.phase !== 'go') {
        intro.phase = 'go';
        intro.currentIndex = -1;
        intro.countdownNumber = 0;
        intro.lastCountdownSoundNum = 0;
        this.host.emit({ type: 'intro-countdown', num: 0 });
        this.host.emit({ type: 'round-start' });
      }
      return false;
    }

    this.roundIntro = null;
    return false;
  }

  public updateTimeScale(dt: number): void {
    const h = this.host;
    if (h.winnerId !== null) {
      this.preKoSlowMo = null;
      if (this.dramaticFinish?.isMatchWin) {
        const df = this.dramaticFinish;
        df.elapsed += dt;
        if (df.elapsed < 0.18) {
          df.phase = 'hitstop';
          h.timeScale = 0.08;
        } else if (df.elapsed < 1.25) {
          df.phase = 'slowmo';
          if (df.elapsed < 0.85) {
            h.timeScale = 0.18;
          } else {
            const t = (df.elapsed - 0.85) / (1.25 - 0.85);
            h.timeScale = 0.18 + t * t * 0.82;
          }
        } else {
          df.phase = 'celebrate';
          h.timeScale = 1;
          if (!df.spotlightFired) {
            df.spotlightFired = true;
            const spotPlayer = df.winnerId !== 'draw' ? h.players[df.winnerId] : undefined;
            if (spotPlayer) {
              h.emit({ type: 'victory-spotlight', player: spotPlayer });
            }
          }
        }
      } else {
        h.timeScale = 1;
      }
    } else {
      this.preKoSlowMoCooldown = Math.max(0, this.preKoSlowMoCooldown - dt);
      if (this.preKoSlowMo?.active) {
        this.preKoSlowMo.timer -= dt;
        const victim = h.players[this.preKoSlowMo.victimId];
        const attacker = h.players[this.preKoSlowMo.attackerId];
        if (
          !victim ||
          victim.hp <= 0 ||
          !attacker ||
          attacker.hp <= 0 ||
          this.preKoSlowMo.timer <= 0
        ) {
          this.preKoSlowMo = null;
          this.preKoSlowMoCooldown = 5.5;
        } else {
          this.preKoSlowMo.focusPos = {
            x: (victim.pos.x + attacker.pos.x) * 0.5,
            y: (victim.pos.y + attacker.pos.y) * 0.5,
          };
          h.timeScale = 0.22;
        }
      } else {
        if (this.preKoSlowMoCooldown <= 0 && this.tryTriggerPreKoSlowMo()) {
          h.timeScale = 0.22;
        } else {
          h.timeScale = Math.min(1, h.timeScale + dt * 6.0);
        }
      }
    }
  }

  public clearNonMatchFinishState(): void {
    this.preKoSlowMo = null;
    this.dramaticFinish = null;
    this.host.timeScale = 1;
  }

  private isOnMatchPoint(attacker: PlayerState): boolean {
    const h = this.host;
    if (h.roundsToWin <= 0) return false;
    if (h.isTeamMode()) {
      const team = attacker.team;
      return team !== null && h.teamWins[team] >= h.roundsToWin - 1;
    }
    return attacker.wins >= h.roundsToWin - 1;
  }

  private tryTriggerPreKoSlowMo(): boolean {
    const h = this.host;
    if (h.roundsToWin <= 0 || h.winnerId !== null) return false;
    const alive = h.players.filter((p) => p.hp > 0);
    if (alive.length < 2) return false;

    const isLastLivingEnemy = (attacker: PlayerState, victim: PlayerState): boolean => {
      if (!h.areEnemies(attacker, victim) || victim.hp <= 0) return false;
      for (const other of alive) {
        if (other.id !== victim.id && h.areEnemies(attacker, other)) return false;
      }
      return true;
    };

    for (const attacker of alive) {
      if (!this.isOnMatchPoint(attacker)) continue;
      if (attacker.meleePhase !== 'windup' || attacker.meleePhaseTimer <= 0.012) continue;
      const scratcher = h.isScratcherSwinger(attacker);
      const baseDmg = scratcher
        ? h.config.rampageSwingDamage
        : h.getPlayerStats(attacker).meleeDamage *
          (h.swingsPan(attacker)
            ? PAN_DAMAGE
            : h.swingsPillow(attacker)
              ? PILLOW_MELEE_DAMAGE
              : 1);
      const approxDmg = baseDmg * h.getEffectiveStatScale(attacker);
      const range = h.meleeRangeOf(attacker) + 48;
      const halfArc = h.meleeArcOf(attacker) * 0.55;

      for (const victim of alive) {
        if (!isLastLivingEnemy(attacker, victim)) continue;
        if (victim.tunnelState) continue;
        const effDmg = h.incomingDamage(victim, approxDmg);
        if (victim.hp > effDmg * 1.18) continue;
        if (Math.abs(victim.z - attacker.z) > MELEE_MAX_VERTICAL_DIFF + 14) continue;
        const dx = victim.pos.x - attacker.pos.x;
        const dy = victim.pos.y - attacker.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist - victim.radius > range) continue;
        const angDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - attacker.facingAngle));
        const slack = dist > 1 ? Math.asin(Math.min(1, victim.radius / dist)) : Math.PI;
        if (angDiff > halfArc + slack) continue;

        const focusPos = {
          x: (attacker.pos.x + victim.pos.x) * 0.5,
          y: (attacker.pos.y + victim.pos.y) * 0.5,
        };
        this.preKoSlowMo = {
          active: true,
          timer: 0.42,
          focusPos,
          victimId: victim.id,
          attackerId: attacker.id,
        };
        h.emit({ type: 'dramatic-pre-slowmo', pos: focusPos, attacker });
        return true;
      }
    }

    for (const dart of h.darts) {
      const attacker = h.players[dart.ownerId];
      if (!attacker || !this.isOnMatchPoint(attacker)) continue;
      const speed = Math.hypot(dart.vel.x, dart.vel.y);
      if (speed < 180) continue;
      const dirX = dart.vel.x / speed;
      const dirY = dart.vel.y / speed;

      for (const victim of alive) {
        if (!isLastLivingEnemy(attacker, victim)) continue;
        if (victim.tunnelState) continue;
        const estDmg = h.effectiveDartDamage(dart, victim.z);
        if (victim.hp > h.incomingDamage(victim, estDmg) * 1.2) continue;
        const rx = victim.pos.x - dart.pos.x;
        const ry = victim.pos.y - dart.pos.y;
        const along = rx * dirX + ry * dirY;
        if (along < 12 || along > 145) continue;
        const perp = Math.abs(rx * -dirY + ry * dirX);
        if (perp > victim.radius + dart.radius + 22) continue;

        const focusPos = {
          x: (dart.pos.x + victim.pos.x) * 0.5,
          y: (dart.pos.y + victim.pos.y) * 0.5,
        };
        this.preKoSlowMo = {
          active: true,
          timer: 0.38,
          focusPos,
          victimId: victim.id,
          attackerId: attacker.id,
        };
        h.emit({ type: 'dramatic-pre-slowmo', pos: focusPos, attacker });
        return true;
      }
    }

    return false;
  }

  public beginDramaticFinish(newlyKoIds: PlayerId[]): void {
    const h = this.host;
    this.preKoSlowMo = null;
    if (h.winnerId === null) return;
    const victimId =
      newlyKoIds[newlyKoIds.length - 1] ?? h.players.find((p) => p.hp <= 0)?.id ?? 0;
    const victim = h.players[victimId];
    const killerId = h.lastHitBy[victimId] ?? (h.winnerId !== 'draw' ? h.winnerId : null);
    const impactPos = victim
      ? { x: victim.pos.x, y: victim.pos.y }
      : { x: h.arena.width * 0.5, y: h.arena.height * 0.5 };
    const impactZ = victim ? victim.z + 20 : 20;

    const spawnImpactBurst = Boolean(victim && !victim.waterpark?.fellInWater);
    if (victim && !victim.waterpark?.fellInWater) {
      victim.vel.x = 0;
      victim.vel.y = 0;
      victim.selfVel.x = 0;
      victim.selfVel.y = 0;
      victim.knockbackVel.x = 0;
      victim.knockbackVel.y = 0;
    }

    const groomingWinnerIds: PlayerId[] = [];
    const groomSpots: Partial<Record<PlayerId, Vec2>> = {};
    if (victim && !victim.waterpark?.fellInWater && h.winnerId !== 'draw') {
      const GROOM_NEAR_RANGE = 175;
      const candidates = h.players
        .filter((p) => {
          if (p.hp <= 0) return false;
          const onWinningSide = h.isTeamMode()
            ? p.team === h.winnerTeam
            : p.id === h.winnerId;
          if (!onWinningSide) return false;
          if (p.waterpark && p.waterpark.kayakId !== null) return false;
          if (Math.abs(p.z - victim.z) > 55) return false;
          return Math.hypot(p.pos.x - victim.pos.x, p.pos.y - victim.pos.y) <= GROOM_NEAR_RANGE;
        })
        .sort(
          (a, b) =>
            Math.hypot(a.pos.x - victim.pos.x, a.pos.y - victim.pos.y) -
            Math.hypot(b.pos.x - victim.pos.x, b.pos.y - victim.pos.y)
        );
      const slotDirs: Vec2[] = [
        { x: -0.8, y: -0.6 },
        { x: 0.8, y: -0.6 },
        { x: 0, y: -1 },
        { x: -1, y: 0.1 },
        { x: 1, y: 0.1 },
      ];
      const pad = WALL_THICKNESS + PLAYER_RADIUS + 4;
      const free = slotDirs
        .map((d) => ({
          x: victim.pos.x + d.x * SLEEPER_LICK_DIST,
          y: victim.pos.y + d.y * SLEEPER_LICK_DIST,
        }))
        .filter(
          (spot) =>
            spot.x > pad &&
            spot.x < h.arena.width - pad &&
            spot.y > pad &&
            spot.y < h.arena.height - pad &&
            !h.collidesWithSolidObstacle(spot, PLAYER_RADIUS)
        );
      for (const p of candidates) {
        if (free.length === 0) break;
        let best = 0;
        for (let i = 1; i < free.length; i++) {
          if (
            Math.hypot(free[i].x - p.pos.x, free[i].y - p.pos.y) <
            Math.hypot(free[best].x - p.pos.x, free[best].y - p.pos.y)
          ) {
            best = i;
          }
        }
        groomSpots[p.id] = free.splice(best, 1)[0];
        groomingWinnerIds.push(p.id);
      }
    }

    h.hitstopTimer = Math.max(h.hitstopTimer, 0.18);
    h.timeScale = 0;
    this.dramaticFinish = {
      isMatchWin: true,
      elapsed: 0,
      phase: 'hitstop',
      impactPos,
      impactZ,
      victimId,
      killerId,
      winnerId: h.winnerId,
      winnerTeam: h.winnerTeam,
      groomingWinnerIds,
      activelyGroomingIds: [],
      groomSpots,
      resultsDelaySec: groomingWinnerIds.length > 0 ? 5.4 : 3.95,
      spotlightFired: false,
    };

    h.emit({
      type: 'dramatic-finish',
      pos: impactPos,
      z: impactZ,
      victim,
      killerColor: killerId !== null ? h.players[killerId]?.color : undefined,
      isMatchWin: true,
      spawnImpactBurst,
    });
  }
}
