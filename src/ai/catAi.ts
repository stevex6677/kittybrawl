import { BATH, bathTileSlipperiness, effectiveBathDryerRadius, slippery, waterCharge } from '../bathroom';
import { BACKYARD, isNearBbqGrill } from '../backyard';
import {
  SNOW_BACKYARD,
  isCatOnSnow,
  isSnowFloorAt,
  nearestSnowSafeSpot,
} from '../snowBackyard';
import {
  canCatBoardKayak,
  getDockForPos,
  getKayakGunHalfArc,
  getNearestBoardableKayak,
  getWaterElevation,
  getWaterParkBuoyBounds,
  isAngleInGunArc,
  isOnDock,
  isSoloKayak,
  kayakGunMuzzleWorldPos,
  kayakHullClosestPoint,
  normalizeAngle as wpNormalizeAngle,
  WATERPARK,
  waterParkGunCharge,
  waterParkShotBlocked,
} from '../waterpark';
import { CAN_MAX_HP_HEAL, heldDish, itemRangeMult, nearestKitchenItem, nearestOpenedCan, pickupTarget } from '../kitchenItems';
import { TREEHOUSE } from '../treehouse';
import { getElevationRangeMult, getJumpableSurfaceAt, onFootprint, outsideArena, segmentIntersectsRect } from '../arena';
import { FEEDER_HP_PER_FOOD, GameEngine, SPRING_MAX_CARRY } from '../engine';
import { MEGA_SHOT_RANGE_MULT } from '../core/constants';
import type { RngFn } from '../rng';
import {
  BUNNY_KICK,
  HISSTERIA,
  isPlantedNow,
  isSkillImmuneToLaser,
  laserBeats,
  peePuddleSize,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  SKILL_METER_MAX,
  skillForBreed,
} from '../skills';
import {
  AiDifficulty,
  BombEntity,
  BreakableBoxEntity,
  CatSkillKind,
  DartProjectile,
  HairballEntity,
  KitchenItem,
  MagicTomeEntity,
  PlayerControlFrame,
  PlayerId,
  parseAiDifficulty,
  PlayerState,
  PushablePropEntity,
  TreatStickEntity,
  Vec2,
} from '../types';
import {
  boundaryReturnPoint,
  clampToArena,
  findArenaPath,
  hasClearCombatLOS,
  hasClearProjectileLOS,
  shouldJumpAlongDirection,
} from './nav';

/**
 * Footwork during an exchange:
 * - `probe`: step to the edge of reach; `circle`: strafe at mid range; `press`: close in and swing;
 * - `recover`: back off after a swing; `bait` (Difficult): hover just outside the enemy's reach to
 *   draw a whiff, then punish it during their cooldown.
 */
type Footwork = 'probe' | 'circle' | 'press' | 'recover' | 'bait';

type AiMode =
  | 'fight'
  | 'retreat'
  | 'regroup'
  | 'eat'
  | 'heal'
  | 'revive'
  | 'tome'
  | 'spring'
  | 'box'
  | 'prop'
  | 'cast-skill';

/**
 * Per-tier tuning. The three tiers play different strategies, not just different reaction speeds:
 *
 * Easy — a playful house cat. 1v1: walks slower, pauses between swipes, takes short breathers,
 * sometimes swipes from just out of reach, rarely dodges, sits on a full skill meter. Team fights:
 * tunnel-visions on the first cat it picked, never regroups or protects teammates, and only revives
 * when nobody is around.
 *
 * Medium — a solid sparring partner. 1v1: trades swipes, circles while it has springs, punishes
 * obvious whiffs, dodges about half of the springs, uses map items. Team fights: prefers nearby
 * wounded enemies, helps a teammate who is being mauled, flanks from the far side of a teammate,
 * and falls back to a teammate only when it is low on HP and outnumbered.
 *
 * Difficult — plays to win. 1v1: hovers just outside the enemy's reach to bait a swipe, then dashes
 * in during their cooldown; reads every spring, saves its last one for clean shots, heals early,
 * cancels a doomed Hairball Storm, uses trick shots and map hazards. Team fights: focus-fires
 * weakened, busy or isolated enemies, peels for hurt and reviving teammates, regroups whenever it
 * is outnumbered, revives under cover, and holds area skills for a two-for-one.
 */
interface AiProfile {
  /** Full angular jitter window for Toy Spring aim (radians) */
  aimSpreadRad: number;
  /** Fraction of projectile travel time used to lead moving targets (0..1) */
  leadFactor: number;
  /** Randomized cooldown pause between melee swipes (seconds) */
  meleePauseMin: number;
  meleePauseMax: number;
  /** Randomized cooldown pause between Toy Spring shots (seconds) */
  springPauseMin: number;
  springPauseMax: number;
  /** Probability of reacting to dodge an incoming Toy Spring (latched per projectile) */
  dodgeSpringChance: number;
  /** Probability of jumping over a floor-level incoming Toy Spring */
  dodgeJumpChance: number;
  /** Whether the AI dashes defensively out of projectiles / hairballs / the red dot */
  dodgeDashAllowed: boolean;
  /** Whether the AI leaps over Mocha's finale shockwave */
  dodgeSlamEnabled: boolean;
  /** Whether the AI actively backs away from Hana's red dot */
  dodgeLaserEnabled: boolean;
  /** Button presses per second when mashing free of the red dot */
  laserMashRate: number;
  /** Seconds before the AI notices it's hooked and starts mashing */
  laserMashDelay: number;
  /** Whether the AI shoots water balloons near the opponent */
  trickBombEnabled: boolean;
  /** Whether the AI dashes offensively to punish vulnerable targets */
  closeDashAllowed: boolean;
  /** Whether Milky cancels Hairball Storm when pressured at low HP */
  cancelHairballStorm: boolean;
  /** Extra wait after skill meter hits 100 before unleashing (seconds) */
  skillCastDelay: number;
  /** Max distance to chase dropped Meowgic Tomes */
  tomeMaxDist: number;
  /** HP fraction below which the AI tries to groom-heal */
  healHpThreshold: number;
  /** Energy level below which the AI seeks food */
  eatEnergyThreshold: number;
  /** Whether the AI actively breaks boxes and swats furniture props */
  seekBoxesAndProps: boolean;
  /** Whether the AI kites away from Giant Mocha */
  kiteGiantMocha: boolean;
  /** Seconds before the AI starts compensating for Maodie's Hissteria */
  hissteriaAdaptSec: number;
  /** Directional wobble amplitude after adapting to Hissteria (radians) */
  hissteriaWobble: number;
  /** Occasional brief breather pauses so beginners have openings (0 = never) */
  breatherChance: number;
  /** Movement speed multiplier via analog stick magnitude (0..1) */
  moveSpeedScale: number;
  /** Reaction delay after entering melee range before swinging (seconds) */
  meleeReactionDelay: number;

  // --- 1v1 craft ---
  /** Bait swipes from just outside the enemy's reach, then dash in to punish the whiff */
  spacingGame: boolean;
  /** Enemy swipe cooldown (s) above which the AI steps in to punish (Infinity = never) */
  punishWindow: number;
  /** Chance to swipe early from just outside reach (a readable mistake for beginners) */
  whiffChance: number;

  // --- Team fights ---
  /** Seconds the AI stays on its chosen target before it may switch */
  targetCommitSec: number;
  /** A new target must score this many px better than the current one to take focus */
  targetSwitchMargin: number;
  /** Distance discount (px) for an enemy at 0% HP, scaled by missing HP: focus fire */
  focusLowHpWeight: number;
  /** Distance discount (px) for a busy enemy (eating, healing, reviving, planted, hooked, stunned) */
  focusOpportunityWeight: number;
  /** Distance discount (px) for an enemy pressuring a hurt, healing or reviving teammate: peel */
  peelWeight: number;
  /** Distance discount (px) for an enemy already trading with a teammate: gang up */
  gangUpWeight: number;
  /** Distance discount (px) for an enemy with no teammate near it: pick off stragglers */
  isolationWeight: number;
  /** Fall back to a teammate when outnumbered at or below this HP fraction (0 = never) */
  regroupHpFrac: number;
  /** Nearest enemy must be at least this far before walking over to revive a teammate */
  reviveSafeDist: number;
  /** Seconds a full meter may wait to catch 2+ enemies with an area skill in team fights */
  aoeSkillPatience: number;
}

/** Exported so `scripts/sim-ai.mjs` can A/B tuning variants. */
export const AI_PROFILES: Record<AiDifficulty, AiProfile> = {
  easy: {
    aimSpreadRad: 0.72, // ~±20°
    leadFactor: 0.1,
    meleePauseMin: 1.05,
    meleePauseMax: 1.55,
    springPauseMin: 1.4,
    springPauseMax: 2.3,
    dodgeSpringChance: 0.22,
    dodgeJumpChance: 0.08,
    dodgeDashAllowed: false,
    dodgeSlamEnabled: false,
    dodgeLaserEnabled: false,
    laserMashRate: 4.2,
    laserMashDelay: 0.7,
    trickBombEnabled: false,
    closeDashAllowed: false,
    cancelHairballStorm: false,
    skillCastDelay: 2.2,
    tomeMaxDist: 230,
    healHpThreshold: 0.34,
    eatEnergyThreshold: 30,
    seekBoxesAndProps: false,
    kiteGiantMocha: false,
    hissteriaAdaptSec: 3.8,
    hissteriaWobble: 0.55,
    breatherChance: 0.55,
    moveSpeedScale: 0.74,
    meleeReactionDelay: 0.24,
    spacingGame: false,
    punishWindow: Infinity,
    whiffChance: 0.3,
    targetCommitSec: 3.5,
    targetSwitchMargin: 220,
    focusLowHpWeight: 0,
    focusOpportunityWeight: 0,
    peelWeight: 0,
    gangUpWeight: 0,
    isolationWeight: 0,
    regroupHpFrac: 0,
    reviveSafeDist: 330,
    aoeSkillPatience: 0,
  },
  medium: {
    aimSpreadRad: 0.4, // ~±11°
    leadFactor: 0.32,
    meleePauseMin: 0.3,
    meleePauseMax: 0.55,
    springPauseMin: 0.8,
    springPauseMax: 1.35,
    dodgeSpringChance: 0.55,
    dodgeJumpChance: 0.18,
    dodgeDashAllowed: true,
    dodgeSlamEnabled: true,
    dodgeLaserEnabled: true,
    laserMashRate: 5.8,
    laserMashDelay: 0.45,
    trickBombEnabled: false,
    closeDashAllowed: true,
    cancelHairballStorm: false,
    skillCastDelay: 0.8,
    tomeMaxDist: 330,
    healHpThreshold: 0.48,
    eatEnergyThreshold: 40,
    seekBoxesAndProps: true,
    kiteGiantMocha: true,
    hissteriaAdaptSec: 2.4,
    hissteriaWobble: 0.38,
    breatherChance: 0.12,
    moveSpeedScale: 0.9,
    meleeReactionDelay: 0.1,
    spacingGame: false,
    punishWindow: 0.3,
    whiffChance: 0.06,
    targetCommitSec: 1.4,
    targetSwitchMargin: 70,
    focusLowHpWeight: 90,
    focusOpportunityWeight: 60,
    peelWeight: 70,
    gangUpWeight: 25,
    isolationWeight: 0,
    regroupHpFrac: 0.35,
    reviveSafeDist: 210,
    aoeSkillPatience: 0,
  },
  difficult: {
    aimSpreadRad: 0.17, // ~±5°
    leadFactor: 0.55,
    meleePauseMin: 0.06,
    meleePauseMax: 0.14,
    springPauseMin: 0.4,
    springPauseMax: 0.75,
    dodgeSpringChance: 1.0,
    dodgeJumpChance: 0.35,
    dodgeDashAllowed: true,
    dodgeSlamEnabled: true,
    dodgeLaserEnabled: true,
    laserMashRate: 7.5,
    laserMashDelay: 0.3,
    trickBombEnabled: true,
    closeDashAllowed: true,
    cancelHairballStorm: true,
    skillCastDelay: 0,
    tomeMaxDist: 420,
    healHpThreshold: 0.64,
    eatEnergyThreshold: 50,
    seekBoxesAndProps: true,
    kiteGiantMocha: true,
    hissteriaAdaptSec: 1.35,
    hissteriaWobble: 0.24,
    breatherChance: 0,
    moveSpeedScale: 1.0,
    meleeReactionDelay: 0,
    spacingGame: true,
    punishWindow: 0.18,
    whiffChance: 0,
    targetCommitSec: 0.6,
    targetSwitchMargin: 35,
    focusLowHpWeight: 220,
    focusOpportunityWeight: 160,
    peelWeight: 180,
    gangUpWeight: 60,
    isolationWeight: 80,
    regroupHpFrac: 0.5,
    reviveSafeDist: 230,
    aoeSkillPatience: 2.5,
  },
};

/** 0 = Easy, 1 = Medium, 2 = Difficult (for "Medium and up" style checks). */
export const TIER_RANK: Record<AiDifficulty, number> = { easy: 0, medium: 1, difficult: 2 };

function normalize(x: number, y: number): Vec2 | null {
  const m = Math.hypot(x, y);
  if (m < 1e-4) return null;
  return { x: x / m, y: y / m };
}

function rotateVec(v: Vec2, rad: number): Vec2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** True when a cat is stuck motionless in melee whiff recovery with enough time left to punish. */
function isWhiffFrozen(p: PlayerState, minRemaining = 0.14): boolean {
  return p.meleePhase === 'recover' && !p.meleeHitDealt && p.meleePhaseTimer > minRemaining;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}


/** What an AI cat knows about the fight around it this frame. */
interface Battlefield {
  /** Living enemies, including enemy Yolo shadow clones (the AI can't see through decoys) */
  enemies: PlayerState[];
  /** Living teammates (never includes `me`; empty in free-for-all) */
  allies: PlayerState[];
  /** Closest enemy: used for safety checks ("can I eat / heal / revive here?") */
  threat: PlayerState;
  threatDist: number;
}

/**
 * Cat AI brain with `'easy'`, `'medium'` and `'difficult'` strategy profiles (see `AiProfile`).
 * Produces standard `PlayerControlFrame` inputs — obeys the exact same physics,
 * cooldowns, Hissteria confusion, and Laser Pointer rules as a human player.
 */
export class CatAiBrain {
  private readonly id: PlayerId;
  private difficulty: AiDifficulty;

  // Pathfinding cache
  private path: Vec2[] = [];
  private pathGoal: Vec2 | null = null;
  private pathRefreshTimer = 0;

  // Lively strafing & natural reaction cadence
  private strafeSign: -1 | 1;
  private strafeFlipTimer: number;
  private attackPauseTimer = 0;
  private springHesitationTimer = 0;
  private aimNoiseAngle = 0;
  private aimNoiseTimer = 0;
  private skillReadyElapsed = 0;

  // Easy AI breather pauses & melee reaction delay (gives beginners natural openings)
  private breatherCheckTimer = 1.4;
  private breatherTimer = 0;
  private inMeleeRangeTime = 0;
  // Enemies currently inside swipe reach, and how long anyone has been there (reaction delay)
  private swipeTargets: PlayerState[] = [];
  private anyInReachTime = 0;
  private opponent: PlayerState | null = null;
  private targetCommitTimer = 0;
  private footwork: Footwork = 'recover';
  private footworkTimer = 0;
  // Difficult AI reads each opponent: how often do their swipes whiff? (decays toward recent habits)
  private readonly swingReads = new Map<PlayerId, { swings: number; whiffs: number; lastPhase: string }>();
  // Easy AI: occasionally swipes from just outside reach (re-rolled on a timer)
  private whiffRollTimer = 0;
  private whiffArmed = false;

  // Latched per-projectile dodge decision so Easy AI doesn't flicker frame-to-frame
  private dartDodgeDecisions = new Map<number, boolean>();
  // Tracks whether AI is already holding Spring to pack snowballs on Snowy Backyard
  private snowPackingHold = false;

  // Stuck detection & recovery
  private lastCheckPos: Vec2 = { x: 0, y: 0 };
  private stuckCheckTimer = 0;
  private unstuckTimer = 0;
  private unstuckDir: Vec2 = { x: 1, y: 0 };

  // Fair Hissteria adaptation (confused briefly before clumsily compensating)
  private reverseElapsed = 0;

  // Laser Pointer: steering the dot as Hana
  private laserPhase: 'lure' | 'slam' = 'lure';
  private laserPhaseTimer = 0;
  private laserSlamTarget: Vec2 | null = null;
  private laserLureTarget: Vec2 | null = null;
  private laserLastCrash = 0;

  // Track round resets so brain resets cleanly
  private lastSimTime = -1;
  private dockWaitTimer = 0;
  // Keeps AI from burning its entire energy bar on back-to-back routine dashes when dashCooldown is 0
  private dashPaceTimer = 0;

  /**
   * @param rng random source for the brain's decisions. Math.random in normal play; the tournament
   *   benchmark passes a seeded one so its matches can be reproduced from the match seed.
   */
  constructor(
    id: PlayerId,
    difficulty: AiDifficulty = 'medium',
    private readonly rng: RngFn = Math.random
  ) {
    this.id = id;
    // Tolerate legacy values (e.g. `'smart'`) from old saves or scripts
    this.difficulty = parseAiDifficulty(difficulty) ?? 'medium';
    this.strafeSign = id % 2 === 0 ? 1 : -1;
    this.strafeFlipTimer = 1.2 + this.rng() * 1.4;
  }

  private randRange(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  public setDifficulty(raw: AiDifficulty): void {
    const difficulty = parseAiDifficulty(raw) ?? 'medium';
    if (this.difficulty === difficulty) return;
    this.difficulty = difficulty;
    this.reset();
  }

  public getDifficulty(): AiDifficulty {
    return this.difficulty;
  }

  /** 0 = Easy, 1 = Medium, 2 = Difficult */
  private get tier(): number {
    return TIER_RANK[this.difficulty];
  }

  public reset(): void {
    const prof = AI_PROFILES[this.difficulty];
    this.opponent = null;
    this.targetCommitTimer = 0;
    this.whiffRollTimer = 0;
    this.whiffArmed = false;
    this.footworkTimer = 0;
    this.path = [];
    this.pathGoal = null;
    this.pathRefreshTimer = 0;
    this.strafeSign = this.rng() < 0.5 ? 1 : -1;
    this.strafeFlipTimer = 1.1 + this.rng() * 1.4;
    this.attackPauseTimer = this.randRange(prof.meleePauseMin, prof.meleePauseMax) + 0.15;
    this.springHesitationTimer = this.randRange(prof.springPauseMin, prof.springPauseMax);
    this.aimNoiseAngle = 0;
    this.aimNoiseTimer = 0;
    this.skillReadyElapsed = 0;
    this.breatherCheckTimer = 1.2 + this.rng() * 1.1;
    this.breatherTimer = 0;
    this.inMeleeRangeTime = 0;
    this.swipeTargets = [];
    this.anyInReachTime = 0;
    this.dartDodgeDecisions.clear();
    this.stuckCheckTimer = 0;
    this.unstuckTimer = 0;
    this.reverseElapsed = 0;
    this.laserPhase = 'lure';
    this.laserPhaseTimer = 0;
    this.laserSlamTarget = null;
    this.laserLureTarget = null;
    this.dashPaceTimer = 0;
  }

  public buildFrame(engine: GameEngine, dt: number): PlayerControlFrame {
    // Detect round restart automatically
    if (engine.simTime < this.lastSimTime || this.lastSimTime < 0) {
      this.reset();
      this.lastCheckPos = { ...engine.players[this.id].pos };
    }
    this.lastSimTime = engine.simTime;

    const prof = AI_PROFILES[this.difficulty];
    const me = engine.players[this.id];
    if (!me) return this.emptyFrame();
    this.dashPaceTimer = me.dashTimer > 0 ? Math.max(this.dashPaceTimer, 1.0) : Math.max(0, this.dashPaceTimer - dt);

    // Dead or round over: idle. Climbing a vine ladder: hold on (Dash would let go).
    if (engine.winnerId !== null || me.hp <= 0 || me.treehouse?.climb) {
      return this.emptyFrame();
    }

    const field = this.surveyBattlefield(engine, me);
    if (!field) {
      return this.emptyFrame();
    }
    const { threat, threatDist } = field;
    const opp = this.selectTarget(engine, me, field, prof, dt);
    const bestDist = dist(me.pos, opp.pos);
    if (prof.spacingGame) this.readOpponentSwings(me, field);
    // Share the reaction delay with attacks made while chasing pickups or retreating.
    const reach = engine.meleeRangeOf(me);
    const inReach = bestDist <= reach + opp.radius - 6 &&
      Math.abs(opp.z - me.z) <= 52 && hasClearCombatLOS(engine.arena, me.pos, opp.pos);
    this.inMeleeRangeTime = inReach ? this.inMeleeRangeTime + dt : 0;
    // Any enemy in reach (not just the target): Medium+ swipe whoever is in their face in a brawl
    this.swipeTargets = this.tier >= 1 ? this.enemiesInSwipeReach(engine, me, field) : [];
    this.anyInReachTime = this.swipeTargets.length > 0 ? this.anyInReachTime + dt : 0;

    // Hooked on the red dot: the trance is unbreakable until a wall crash, another cat's hit, or the light turns off
    if (me.laserHookedBy !== null) {
      return this.emptyFrame();
    }
    // Hana: steer the red dot
    if (me.skillActive === 'laser-pointer') {
      return this.steerLaser(engine, me, opp, dt);
    }

    // Track Hissteria confusion duration (human-like delayed adaptation)
    if (me.reversedTimer > 0) {
      this.reverseElapsed += dt;
    } else {
      this.reverseElapsed = 0;
    }

    if (outsideArena(engine.arena, me.pos)) {
      const to = boundaryReturnPoint(engine.arena, me.pos);
      const dir = normalize(to.x - me.pos.x, to.y - me.pos.y);
      this.path.length = 0;
      return this.applyHissteriaAdaptation(me, prof, {
        ...this.emptyFrame(), directMoveVector: dir, aimVector: dir,
      });
    }

    // Track how long skill meter has been full (for Easy AI cast delay)
    if (me.skillMeter >= SKILL_METER_MAX && !me.skillActive) {
      this.skillReadyElapsed += dt;
    } else {
      this.skillReadyElapsed = 0;
    }

    // Update timers
    this.footworkTimer = Math.max(0, this.footworkTimer - dt);
    this.pathRefreshTimer = Math.max(0, this.pathRefreshTimer - dt);
    this.attackPauseTimer = Math.max(0, this.attackPauseTimer - dt);
    this.springHesitationTimer = Math.max(0, this.springHesitationTimer - dt);
    this.unstuckTimer = Math.max(0, this.unstuckTimer - dt);
    this.breatherTimer = Math.max(0, this.breatherTimer - dt);
    this.whiffRollTimer = Math.max(0, this.whiffRollTimer - dt);

    if (prof.breatherChance > 0) {
      this.breatherCheckTimer -= dt;
      if (this.breatherCheckTimer <= 0) {
        this.breatherCheckTimer = 1.6 + this.rng() * 1.4;
        if (this.rng() < prof.breatherChance && dist(me.pos, opp.pos) > 105) {
          this.breatherTimer = 0.42 + this.rng() * 0.36;
        }
      }
    }

    // Prune stale dart dodge decisions
    if (this.dartDodgeDecisions.size > 16) {
      const aliveIds = new Set(engine.darts.map((d) => d.id));
      for (const id of this.dartDodgeDecisions.keys()) {
        if (!aliveIds.has(id)) this.dartDodgeDecisions.delete(id);
      }
    }

    this.strafeFlipTimer -= dt;
    if (this.strafeFlipTimer <= 0) {
      this.strafeSign = this.strafeSign === 1 ? -1 : 1;
      this.strafeFlipTimer = 1.3 + this.rng() * 1.7;
    }

    this.aimNoiseTimer -= dt;
    if (this.aimNoiseTimer <= 0) {
      this.aimNoiseAngle = (this.rng() - 0.5) * prof.aimSpreadRad;
      this.aimNoiseTimer = 0.22 + this.rng() * 0.22;
    }

    // If planted in a skill (e.g. Hairball Storm): stay planted unless in lethal close danger
    if (isPlantedNow(me)) {
      let cancelSkill = false;
      if (
        prof.cancelHairballStorm &&
        me.skillActive === 'hairball-storm' &&
        me.skillTimer > 1.2 &&
        dist(me.pos, opp.pos) < 115 &&
        me.hp < me.maxHp * 0.35 &&
        opp.hp > engine.getPlayerStats(me).meleeDamage
      ) {
        cancelSkill = true;
      }
      return {
        ...this.emptyFrame(),
        jumpPressed: cancelSkill,
      };
    }

    // Motionless during melee recovery: don't burn footwork/dash/dodge timers on ignored inputs
    if (me.meleePhase === 'recover') {
      return this.emptyFrame();
    }

    if (me.waterpark && engine.arena.waterpark) {
      return this.buildWaterParkFrame(engine, me, opp, prof, dt);
    }

    if (me.bath && engine.arena.bath && !me.skillActive && !me.skillPending) {
      const nearest = (points: Vec2[]) => [...points].sort((a, b) => dist(me.pos, a) - dist(me.pos, b))[0];
      const approach = (point: Vec2, radius: number) => {
        const lead = slippery(engine.arena, me) ? BATH.aiStopLead * bathTileSlipperiness(engine.simTime) : 0;
        if (Math.hypot(point.x - me.pos.x - lead * me.selfVel.x, point.y - me.pos.y - lead * me.selfVel.y) < radius)
          return this.emptyFrame();
        return this.applyHissteriaAdaptation(
          me,
          prof,
          this.moveTowardGoal(engine, me, opp, point, dt, { allowFurniture: false })
        );
      };
      // Soaked: dry off at the nearest fixed dryer stand (stay in its warm circle until dry, while active).
      const dryer = nearest(engine.arena.bath.dryers);
      const dryerRadius = effectiveBathDryerRadius(engine.simTime);
      if (dryer && dryerRadius > 18 && me.bath.wet > 0 && (me.bath.nearDryer || me.bath.wet >= BATH.aiDryThreshold) &&
          dist(me.pos, dryer) < BATH.aiSeekRange) {
        if (me.bath.nearDryer) {
          // Already drying: keep shooting back if someone is close, otherwise wait it out.
          if (threatDist > reach) return { ...this.emptyFrame(), aimVector: normalize(threat.pos.x - me.pos.x, threat.pos.y - me.pos.y) };
        } else {
          return approach(dryer, dryerRadius * 0.6);
        }
      }
      if (me.megaShotCharges > 0) {
        me.bath.seekingWater = false;
      } else {
        if (me.springs === 0 || (me.springs === 1 && bestDist > BATH.aiLastShotRange)) me.bath.seekingWater = true;
        if (me.springs >= BATH.capacity || (me.springs > 0 && threatDist < reach)) me.bath.seekingWater = false;
      }
      if (me.bath.seekingWater) return approach(nearest(engine.arena.bath.sources), BATH.refillRadius * 0.7);
    }

    if (me.backyard && engine.arena.backyard && !me.skillActive && !me.skillPending) {
      const by = engine.arena.backyard;
      const grillGoal = by.grillDryPos;

      // 1. Soaked cats sprint to the warm BBQ grill on the north deck to dry off!
      if (me.backyard.wet >= BACKYARD.aiDryThreshold) {
        if (isNearBbqGrill(engine.arena, me.pos) && me.z < 50) {
          if (threatDist > reach + 42) {
            const aim = normalize(threat.pos.x - me.pos.x, threat.pos.y - me.pos.y);
            return this.applyHissteriaAdaptation(me, prof, {
              ...this.emptyFrame(),
              aimVector: aim,
            });
          }
        } else {
          return this.applyHissteriaAdaptation(
            me,
            prof,
            this.moveTowardGoal(engine, me, opp, grillGoal, dt, { allowFurniture: false })
          );
        }
      }

      // 2. When a lawn sprinkler warns or sprays around a dry cat, step outside its ring or run ahead of the sweeping arc!
      if (me.backyard.wet === 0) {
        const threat = engine.sprinklers.find(
          (sp) =>
            sp.phase !== 'idle' &&
            Math.hypot(me.pos.x - sp.pos.x, me.pos.y - sp.pos.y) <= sp.range + 16
        );
        if (threat) {
          const dx = me.pos.x - threat.pos.x;
          const dy = me.pos.y - threat.pos.y;
          const d = Math.hypot(dx, dy) || 1;
          // Blend radial exit (step outside the circle) with tangential motion along the spin direction!
          const rx = dx / d;
          const ry = dy / d;
          const tx = -ry * threat.dir;
          const ty = rx * threat.dir;
          const escapeGoal: Vec2 =
            d > threat.range * 0.52
              ? {
                  x: threat.pos.x + rx * (threat.range + 58),
                  y: Math.max(76, Math.min(engine.arena.height - 64, threat.pos.y + ry * (threat.range + 58))),
                }
              : {
                  x: me.pos.x + (rx * 0.55 + tx * 0.85) * 160,
                  y: Math.max(76, Math.min(engine.arena.height - 64, me.pos.y + (ry * 0.55 + ty * 0.85) * 160)),
                };
          return this.applyHissteriaAdaptation(
            me,
            prof,
            this.moveTowardGoal(engine, me, opp, escapeGoal, dt, { allowFurniture: false })
          );
        }
      }

      // 3. Difficult AI opportunistically swats or snipes an idle sprinkler when an enemy is inside its spray ring!
      if (this.tier >= 2) {
        for (const sp of engine.sprinklers) {
          if (sp.phase !== 'idle' || sp.hitCooldown > 0) continue;
          const oppInRange = dist(opp.pos, sp.pos) <= sp.range - 20;
          if (!oppInRange) continue;
          const dSp = dist(me.pos, sp.pos);
          const dirToSp = normalize(sp.pos.x - me.pos.x, sp.pos.y - me.pos.y);
          if (dSp <= reach + BACKYARD.sprinkler.turretRadius + 10) {
            return this.applyHissteriaAdaptation(me, prof, {
              ...this.emptyFrame(),
              aimVector: dirToSp,
              meleePressed: true,
            });
          }
          if (
            me.springs > 0 &&
            me.dartCooldownTimer <= 0 &&
            dSp > 90 &&
            dSp < 420 &&
            dist(me.pos, sp.pos) > sp.range * 0.85 &&
            !engine.arena.obstacles.some((o) => !o.jumpable && segmentIntersectsRect(me.pos, sp.pos, o))
          ) {
            return this.applyHissteriaAdaptation(me, prof, {
              ...this.emptyFrame(),
              aimVector: dirToSp,
              dartPressed: true,
            });
          }
        }
      }
    }

    // Snowy Backyard: stay warm near the central BBQ hearth / dry decks & step onto snow to pack snowballs!
    if (
      me.snowBackyard &&
      engine.arena.snowBackyard &&
      !me.skillActive &&
      !me.skillPending &&
      me.jumpPhase !== 'airborne'
    ) {
      const sb = me.snowBackyard;
      const arenaSb = engine.arena.snowBackyard;
      const hpFrac = me.hp / Math.max(1, me.maxHp);
      const targetBalls =
        this.difficulty === 'easy'
          ? 2
          : threatDist > 340
            ? 4
            : SNOW_BACKYARD.aiTargetSnowballs;

      // 1. Retreat to the warm BBQ hearth or dry wooden deck when chilled and HP is getting low
      const lethalFinish = bestDist < reach + 24 && opp.hp <= 28;
      if (
        sb.chilled &&
        !lethalFinish &&
        (hpFrac < SNOW_BACKYARD.aiWarmupHpFrac || sb.coldExposure > 2.2)
      ) {
        this.snowPackingHold = false;
        const safe = nearestSnowSafeSpot(engine.arena, me.pos);
        return this.applyHissteriaAdaptation(
          me,
          prof,
          this.moveTowardGoal(engine, me, opp, safe, dt, { allowFurniture: false })
        );
      }

      // 2. Continue packing snowballs if already mid-pack and safe
      if (
        sb.packing &&
        me.springs < targetBalls &&
        threatDist > 118 &&
        hpFrac > 0.34
      ) {
        this.snowPackingHold = true;
        return this.applyHissteriaAdaptation(me, prof, {
          ...this.emptyFrame(),
          dartPressed: false,
          dartHeld: true,
        });
      }

      // 3. Proactively step onto nearby snow to manually pack snowballs when empty / low on ammo
      const wantsSnowballs =
        me.megaShotCharges <= 0 &&
        (me.springs === 0 || (this.tier >= 1 && me.springs < 2 && threatDist > 210));
      if (
        wantsSnowballs &&
        threatDist > 145 &&
        hpFrac > 0.42 &&
        !sb.chilled &&
        !me.kitchenItem
      ) {
        if (isCatOnSnow(engine.arena, me, engine.simTime)) {
          const fresh = !this.snowPackingHold;
          this.snowPackingHold = true;
          return this.applyHissteriaAdaptation(me, prof, {
            ...this.emptyFrame(),
            dartPressed: fresh,
            dartHeld: true,
          });
        }
        // Step just off the dry deck or BBQ hearth into the nearest snow patch away from the opponent
        this.snowPackingHold = false;
        const snowCandidates: Vec2[] = [
          { x: arenaSb.grillHeatPos.x - arenaSb.heatRadius - 42, y: arenaSb.grillHeatPos.y },
          { x: arenaSb.grillHeatPos.x + arenaSb.heatRadius + 42, y: arenaSb.grillHeatPos.y },
          { x: engine.arena.width * 0.34, y: arenaSb.deckDepth + 44 },
          { x: engine.arena.width * 0.66, y: arenaSb.deckDepth + 44 },
          { x: arenaSb.grillHeatPos.x, y: arenaSb.deckDepth + 54 },
        ].filter((pt) => isSnowFloorAt(engine.arena, pt, engine.simTime) && !outsideArena(engine.arena, pt, 24));
        if (snowCandidates.length > 0) {
          snowCandidates.sort(
            (a, b) =>
              (dist(me.pos, a) - dist(opp.pos, a) * 0.25) -
              (dist(me.pos, b) - dist(opp.pos, b) * 0.25)
          );
          return this.applyHissteriaAdaptation(
            me,
            prof,
            this.moveTowardGoal(engine, me, opp, snowCandidates[0], dt, { allowFurniture: false })
          );
        }
      }
      this.snowPackingHold = false;
    } else {
      this.snowPackingHold = false;
    }

    // Treehouse Park teamwork: high-canopy Cat Can runner, Seesaw Hammer helper & Seesaw Rider!
    if (
      engine.arena.treehouse &&
      engine.seesaws.length > 0 &&
      !me.skillActive &&
      !me.skillPending &&
      me.jumpPhase !== 'airborne'
    ) {
      const thFrame = this.evaluateTreehouseTeamwork(engine, me, opp, threatDist, prof, dt);
      if (thFrame) {
        return this.applyHissteriaAdaptation(me, prof, thFrame);
      }
    }

    // Check immediate threats (incoming springs, falling hairballs, Mocha slam, Hana's red dot)
    const dodge = this.evaluateImmediateDodge(engine, me, opp, prof);

    // If actively charging a skill (`skillPending`), finish holding unless a lethal dodge interrupts
    if (me.skillPending && !me.skillActive) {
      if (dodge.urgent && dodge.urgency >= 2) {
        return this.applyHissteriaAdaptation(me, prof, {
          aimVector: dodge.moveDir,
          directMoveVector: dodge.moveDir,
          moveTaps: 0,
          brakeTaps: 0,
          dashPressed: dodge.wantDash,
          jumpPressed: dodge.wantJump,
          meleePressed: false,
          meleeHeld: false,
          dartPressed: false,
          dartHeld: false,
        });
      }
      const aimAtOpp = normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y);
      return this.applyHissteriaAdaptation(me, prof, {
        aimVector: aimAtOpp,
        directMoveVector: null,
        moveTaps: 0,
        brakeTaps: 0,
        dashPressed: false,
        jumpPressed: false,
        meleePressed: false,
        meleeHeld: false,
        dartPressed: false,
        jumpHeld: true,
      });
    }

    // If dodging a high-priority projectile/hairball/slam, execute dodge right away
    if (dodge.urgent) {
      const moveDir = dodge.aimOverride ?? dodge.moveDir;
      return this.applyHissteriaAdaptation(me, prof, {
        aimVector: moveDir,
        directMoveVector: moveDir,
        moveTaps: 0,
        brakeTaps: 0,
        dashPressed: dodge.wantDash,
        jumpPressed: dodge.wantJump,
        meleePressed: false,
        meleeHeld: false,
        dartPressed: false,
        dartHeld: false,
      });
    }

    // Track the opponent during a long shot. Urgent dodges still take priority.
    if (me.bath && me.springHoldTime > 0 && !me.kitchenItem) {
      const hold = me.springs >= BATH.power.cost && waterCharge(me) < 1 && !inReach;
      if (!hold) this.springHesitationTimer = this.randRange(prof.springPauseMin, prof.springPauseMax);
      return this.applyHissteriaAdaptation(me, prof, {
        ...this.emptyFrame(),
        aimVector: normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y),
        dartHeld: hold,
      });
    }

    // Easy AI brief casual breather when not in melee range or eating/healing
    if (
      this.breatherTimer > 0 &&
      !me.isEating &&
      !me.isHealing &&
      me.reviveTargetId === null &&
      !me.skillActive &&
      dist(me.pos, opp.pos) > engine.config.meleeRange + 40
    ) {
      const faceOpp = normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y);
      return this.applyHissteriaAdaptation(me, prof, {
        ...this.emptyFrame(),
        aimVector: faceOpp,
      });
    }

    // Use the same Paw pickup and ranged throw as a human. Never spend a
    // dish turn trying to swipe, or drop the pan to fire an unavailable spring.
    if (!me.bath && engine.kitchenItems.length && !me.skillActive && (me.jumpPhase === 'grounded' || me.jumpPhase === 'land') &&
        me.meleePhase === 'idle' && me.hitstunTimer <= 0 && me.dashTimer <= 0) {
      const pickup = this.faceAndPickUp(engine, me, prof);
      if (pickup) return pickup;
      // Held Cat Can: either toss down to a hungry teammate from high ground, OR place & pop open on the ground to eat/share!
      if (me.kitchenItem?.kind === 'can' && me.kitchenItem.state === 'held') {
        const can = me.kitchenItem;
        const canRange = engine.config.dartRange * itemRangeMult('can') * getElevationRangeMult(me.z);
        // On high ground (e.g. Treehouse canopy or high Playground perch), toss the Cat Can near a SAFE hurt/hungry teammate below!
        const canHealsHp = CAN_MAX_HP_HEAL > 0;
        if (engine.config.canLobToAllyEnabled && me.z >= 110 && me.team !== null) {
          const enemiesNow = engine.players.filter((e) => e.hp > 0 && engine.areEnemies(me, e));
          const needyAlly = engine.players
            .filter((a) => {
              if (a.id === me.id || a.hp <= 0 || a.team !== me.team || a.z >= 50) return false;
              const needs =
                a.energy / Math.max(1, a.maxEnergy) < 0.72 ||
                (canHealsHp && a.hp / Math.max(1, a.maxHp) < 0.78);
              if (!needs || dist(me.pos, a.pos) > canRange * 0.92) return false;
              // Never lob a healing can right into an enemy pack where rivals will steal it!
              const nearestEnemyToAlly = enemiesNow.reduce(
                (minD, e) => Math.min(minD, dist(e.pos, a.pos)),
                Infinity
              );
              return nearestEnemyToAlly > 175;
            })
            .sort(
              (a, b) =>
                Math.min(a.energy / Math.max(1, a.maxEnergy), canHealsHp ? a.hp / Math.max(1, a.maxHp) : 1) -
                Math.min(b.energy / Math.max(1, b.maxEnergy), canHealsHp ? b.hp / Math.max(1, b.maxHp) : 1)
            )[0];
          if (needyAlly) {
            // Aim slightly beside the teammate so the can lands near their paws and pops open as a feast!
            const dropPt = { x: needyAlly.pos.x, y: Math.min(engine.arena.height - 64, needyAlly.pos.y + 34) };
            const aimAlly = normalize(dropPt.x - me.pos.x, dropPt.y - me.pos.y);
            return this.applyHissteriaAdaptation(me, prof, {
              ...this.emptyFrame(),
              aimVector: aimAlly,
              dartPressed: can.age > 0.32,
            });
          }
        }
        const safeCanopySelfHeal = Boolean(engine.arena.treehouse && me.z >= 110);
        const iNeedFood =
          me.energy / Math.max(1, me.maxEnergy) < (safeCanopySelfHeal ? 0.72 : 0.62) ||
          (canHealsHp && me.hp / Math.max(1, me.maxHp) < (safeCanopySelfHeal ? 0.84 : 0.76));
        const nearbyNeedyAlly =
          me.team !== null &&
          engine.players.some(
            (a) =>
              a.id !== me.id &&
              a.hp > 0 &&
              a.team === me.team &&
              Math.abs(a.z - me.z) <= 26 &&
              dist(me.pos, a.pos) < 170 &&
              (a.energy / Math.max(1, a.maxEnergy) < 0.68 ||
                (canHealsHp && a.hp / Math.max(1, a.maxHp) < 0.78))
          );
        if ((iNeedFood || nearbyNeedyAlly) && (safeCanopySelfHeal || threatDist > 155)) {
          // Press Paw to drop & pop open on the ground/canopy, then hold Paw seamlessly to eat!
          return { ...this.emptyFrame(), meleePressed: true, meleeHeld: iNeedFood };
        }
      }
      // Eat a popped-open Cat Can on the floor/surface when nearby and needing Energy or HP.
      const canHealsHere = CAN_MAX_HP_HEAL > 0;
      if (
        !me.kitchenItem &&
        (me.energy / Math.max(1, me.maxEnergy) < 0.76 ||
          (canHealsHere && me.hp / Math.max(1, me.maxHp) < 0.88)) &&
        (me.z >= 110 || threatDist > 120) &&
        nearestOpenedCan(engine.arena, engine.kitchenItems, me)
      ) {
        return { ...this.emptyFrame(), meleeHeld: true };
      }
      const dish = heldDish(me);
      const isPillow = dish?.kind === 'pillow';
      const isCan = dish?.kind === 'can';
      const range =
        engine.config.dartRange *
        itemRangeMult(dish?.kind ?? 'plate') *
        getElevationRangeMult(me.z);
      // Stay on the ledge through pickup, windup and recovery while a shot is available.
      // For pillows, throw at mid/long range and let fast long-reach close melee whack foes into walls!
      // For cans, only throw at enemies when close/immobile enough for a reliable bonk-and-destroy (avoid gifting misses!).
      const wantPillowThrow = isPillow && bestDist > engine.meleeRangeOf(me) + 75 && bestDist < range;
      const reliableCanBonk =
        bestDist < range * 0.68 ||
        opp.hitstunTimer > 0 ||
        opp.isEating ||
        opp.isHealing ||
        opp.reviveTargetId !== null;
      const wantDishThrow =
        !isPillow &&
        (!!dish || !!me.kitchenItem?.rackAccess) &&
        bestDist < range &&
        (!isCan || reliableCanBonk);
      if ((wantPillowThrow || wantDishThrow) && hasClearCombatLOS(engine.arena, me.pos, opp.pos)) {
        return this.applyHissteriaAdaptation(me, prof, {
          ...this.emptyFrame(), aimVector: normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y),
          dartPressed: !!dish && dish.age > 0.36,
        });
      }
      // Contest the nearest stocked rack from the nearby aisle, without abandoning a close fight.
      if (this.tier >= 1 && !me.kitchenItem && !me.isEating && !me.isHealing &&
          me.reviveTargetId === null &&
          me.skillMeter < SKILL_METER_MAX && threatDist > engine.config.meleeRange + 40) {
        let access: Vec2 | undefined;
        let bestRackDist = Infinity;
        for (const item of engine.kitchenItems) {
          if (!item.rackAccess || item.state !== 'ready') continue;
          const d = dist(me.pos, item.rackAccess);
          if (d < bestRackDist) {
            bestRackDist = d;
            access = item.rackAccess;
          }
        }
        if (access && bestRackDist < 300 && dist(opp.pos, access) < range &&
            hasClearCombatLOS(engine.arena, access, opp.pos)) {
          return this.applyHissteriaAdaptation(me, prof,
            this.moveTowardGoal(engine, me, opp, access, dt, { allowFurniture: true }));
        }
      }
    }

    // Choose / update tactical mode
    const plan = this.chooseTacticalPlan(engine, me, opp, field, prof);

    // Build action frame from the chosen tactical plan
    const rawFrame = this.executePlan(engine, me, opp, field, plan, prof, dt);
    return this.applyHissteriaAdaptation(me, prof, rawFrame);
  }

  // ---------------------------------------------------------------------------
  // Immediate Dodge & Threat Detection
  // ---------------------------------------------------------------------------

  private evaluateImmediateDodge(
    engine: GameEngine,
    me: PlayerState,
    _opp: PlayerState,
    prof: AiProfile
  ): {
    urgent: boolean;
    urgency: number;
    moveDir: Vec2 | null;
    aimOverride: Vec2 | null;
    wantDash: boolean;
    wantJump: boolean;
  } {
    const none = {
      urgent: false,
      urgency: 0,
      moveDir: null,
      aimOverride: null,
      wantDash: false,
      wantJump: false,
    };

    const grounded =
      (me.jumpPhase === 'grounded' || me.jumpPhase === 'land') &&
      Math.abs(me.z - me.groundZ) <= 6;
    // 1. Mocha's finale ground slam: jump right before impact (check ALL living enemies!)
    if (prof.dodgeSlamEnabled) {
      for (const enemy of engine.players) {
        if (!engine.areEnemyIds(me.id, enemy.id) || enemy.hp <= 0 || enemy.skillActive !== 'scratcher-rampage') {
          continue;
        }
        const finaleStart = enemy.skillDuration - SCRATCHER_RAMPAGE.finaleLen;
        const finaleElapsed = enemy.skillTimer - finaleStart;
        const slamRadius = engine.config.rampageSlamRadius + me.radius + 18;
        const dOpp = dist(me.pos, enemy.pos);
        if (finaleElapsed >= 0 && finaleElapsed < SCRATCHER_RAMPAGE.slamAt + 0.05 && dOpp < slamRadius) {
          const away = normalize(me.pos.x - enemy.pos.x, me.pos.y - enemy.pos.y) ?? { x: 1, y: 0 };
          const timeToSlam = SCRATCHER_RAMPAGE.slamAt - finaleElapsed;
          const canJumpOver =
            grounded &&
            me.jumpCooldownTimer <= 0 &&
            timeToSlam <= 0.34 &&
            engine.canCatJumpToward(me, away);
          const canDashOut =
            prof.dodgeDashAllowed &&
            engine.config.dashEnabled &&
            me.dashCooldownTimer <= 0 &&
            engine.canAffordDash(me) &&
            !canJumpOver;
          return {
            urgent: true,
            urgency: 3,
            moveDir: away,
            aimOverride: away,
            wantDash: canDashOut,
            wantJump: canJumpOver,
          };
        }
      }
    }

    // 1b. Coco's Bunny Kick pounce: dash sideways when any Coco wiggles/pounces at us!
    if (prof.dodgeDashAllowed) {
      for (const enemy of engine.players) {
        if (
          !engine.areEnemyIds(me.id, enemy.id) ||
          enemy.hp <= 0 ||
          enemy.skillActive !== 'bunny-kick' ||
          !(
            enemy.bunnyKickPhase === 'pounce' ||
            (enemy.bunnyKickPhase === 'wiggle' &&
              enemy.bunnyKickPhaseTimer >= BUNNY_KICK.wiggleDur * 0.55)
          ) ||
          dist(me.pos, enemy.pos) > engine.config.bunnyKickRange + 40
        ) {
          continue;
        }
        const toMe = normalize(me.pos.x - enemy.pos.x, me.pos.y - enemy.pos.y) ?? { x: 1, y: 0 };
        const p1 = { x: -toMe.y, y: toMe.x };
        const p2 = { x: toMe.y, y: -toMe.x };
        const side = this.scoreDodgeDir(engine, me, p1) >= this.scoreDodgeDir(engine, me, p2) ? p1 : p2;
        const canDash =
          engine.config.dashEnabled && me.dashCooldownTimer <= 0 && engine.canAffordDash(me);
        return {
          urgent: true,
          urgency: 3,
          moveDir: side,
          aimOverride: side,
          wantDash: canDash,
          wantJump:
            !canDash &&
            grounded &&
            me.jumpCooldownTimer <= 0 &&
            engine.canCatJumpToward(me, side),
        };
      }
    }

    // 2. Falling hairballs (Milky's Hairball Storm)
    let worstHairball: HairballEntity | null = null;
    let worstHbScore = 0;
    const maxHbWarn = this.difficulty === 'easy' ? 0.52 : 0.72;
    for (const hb of engine.hairballs) {
      if (hb.landed || !engine.areEnemyIds(me.id, hb.ownerId)) continue;
      // Easy AI mostly reacts to mega hairballs or very close regular ones
      if (this.difficulty === 'easy' && !hb.mega && dist(me.pos, hb.pos) > hb.radius + 4) continue;
      const timeLeft = hb.fallDuration - hb.timer;
      if (timeLeft > maxHbWarn || timeLeft < -0.05) continue;
      const hitR = hb.radius + me.radius + (hb.mega ? 18 : 10);
      const d = dist(me.pos, hb.pos);
      if (d < hitR) {
        const score = (hb.mega ? 3.5 : 1.5) * (1 - timeLeft / 0.75) + (1 - d / hitR);
        if (score > worstHbScore) {
          worstHbScore = score;
          worstHairball = hb;
        }
      }
    }
    if (worstHairball) {
      const away = this.pickSafeEscapeDir(engine, me, worstHairball.pos);
      const timeLeft = worstHairball.fallDuration - worstHairball.timer;
      const wantDash =
        prof.dodgeDashAllowed &&
        engine.config.dashEnabled &&
        me.dashCooldownTimer <= 0 &&
        engine.canAffordDash(me) &&
        (worstHairball.mega || timeLeft < 0.28);
      return {
        urgent: true,
        urgency: worstHairball.mega ? 3 : 2,
        moveDir: away,
        aimOverride: away,
        wantDash,
        wantJump: false,
      };
    }

    // 3. Incoming toy spring projectiles
    let closestThreat: { dart: DartProjectile; ttc: number; perp: Vec2; distNow: number } | null = null;
    for (const dart of engine.darts) {
      if (!dart.alive || dart.grounded || dart.stuckTimer > 0) continue;
      if (dart.ownerId === me.id ? !dart.hasBounced : !engine.areEnemyIds(me.id, dart.ownerId)) continue;
      const speed = Math.hypot(dart.vel.x, dart.vel.y);
      if (speed < 40) continue;
      if (Math.abs(dart.z - (me.z + 16)) > 32) continue;

      const rx = me.pos.x - dart.pos.x;
      const ry = me.pos.y - dart.pos.y;
      const vx = dart.vel.x;
      const vy = dart.vel.y;
      const ttc = (rx * vx + ry * vy) / (speed * speed);
      if (ttc < 0 || ttc > 0.38) continue;

      const closestX = dart.pos.x + vx * ttc;
      const closestY = dart.pos.y + vy * ttc;
      const missDist = Math.hypot(me.pos.x - closestX, me.pos.y - closestY);
      const dangerR = me.radius + dart.radius + 16;
      if (missDist > dangerR) continue;

      // Latch whether we notice & react to this projectile
      let shouldDodge = this.dartDodgeDecisions.get(dart.id);
      if (shouldDodge === undefined) {
        shouldDodge = this.rng() < prof.dodgeSpringChance;
        this.dartDodgeDecisions.set(dart.id, shouldDodge);
      }
      if (!shouldDodge) continue;

      const dNow = Math.hypot(rx, ry);
      if (!closestThreat || ttc < closestThreat.ttc) {
        const p1 = { x: -vy / speed, y: vx / speed };
        const p2 = { x: vy / speed, y: -vx / speed };
        const side1 = this.scoreDodgeDir(engine, me, p1);
        const side2 = this.scoreDodgeDir(engine, me, p2);
        closestThreat = {
          dart,
          ttc,
          perp: side1 >= side2 ? p1 : p2,
          distNow: dNow,
        };
      }
    }

    if (closestThreat) {
      const canJumpOver =
        grounded &&
        me.jumpCooldownTimer <= 0 &&
        closestThreat.dart.z < me.z + 24 &&
        closestThreat.ttc < 0.24 &&
        closestThreat.ttc > 0.06 &&
        this.rng() < prof.dodgeJumpChance &&
        engine.canCatJumpToward(me, closestThreat.perp);
      const wantDash =
        prof.dodgeDashAllowed &&
        !canJumpOver &&
        engine.config.dashEnabled &&
        me.dashCooldownTimer <= 0 &&
        engine.canAffordDash(me) &&
        closestThreat.ttc < 0.22;

      return {
        urgent: true,
        urgency: 2,
        moveDir: closestThreat.perp,
        aimOverride: closestThreat.perp,
        wantDash,
        wantJump: canJumpOver,
      };
    }

    // 4. Hana's red dot: don't look at it, get away from it (check ALL living enemies!)
    if (prof.dodgeLaserEnabled && me.laserImmuneTimer <= 0.4) {
      for (const enemy of engine.players) {
        if (
          !engine.areEnemyIds(me.id, enemy.id) ||
          enemy.hp <= 0 ||
          enemy.skillActive !== 'laser-pointer' ||
          laserBeats(enemy.skillTimer, enemy.skillDuration).dot <= 0
        ) {
          continue;
        }
        const dDot = dist(me.pos, enemy.laserDot);
        const hookR = engine.config.laserHookRadius;
        if (dDot < hookR + 70 && hasClearCombatLOS(engine.arena, me.pos, enemy.laserDot)) {
          const away = this.pickSafeEscapeDir(engine, me, enemy.laserDot);
          const wantDash =
            prof.dodgeDashAllowed &&
            engine.config.dashEnabled &&
            me.dashCooldownTimer <= 0 &&
            engine.canAffordDash(me) &&
            dDot < hookR + 15;
          return {
            urgent: true,
            urgency: 2,
            moveDir: away,
            aimOverride: away,
            wantDash,
            wantJump: false,
          };
        }
      }
    }

    // 5. Standing inside opponent's pee puddle: step out immediately
    for (const pud of engine.peePuddles) {
      if (!engine.areEnemyIds(me.id, pud.ownerId)) continue;
      const r = pud.radius * peePuddleSize(pud.timer, pud.duration);
      if (r < 8) continue;
      if (Math.abs(me.z - pud.z) <= SCARE_PEE.heightTolerance && dist(me.pos, pud.pos) < r + me.radius * 0.6) {
        const away = this.pickSafeEscapeDir(engine, me, pud.pos);
        return {
          urgent: true,
          urgency: 1,
          moveDir: away,
          aimOverride: null,
          wantDash: false,
          wantJump: false,
        };
      }
    }

    return none;
  }

  private scoreDodgeDir(engine: GameEngine, me: PlayerState, dir: Vec2): number {
    const probe = { x: me.pos.x + dir.x * 78, y: me.pos.y + dir.y * 78 };
    let score = 0;
    const edgeX = Math.min(probe.x, engine.arena.width - probe.x);
    const edgeY = Math.min(probe.y, engine.arena.height - probe.y);
    score += Math.min(edgeX, edgeY) * 0.015;
    if (outsideArena(engine.arena, probe, 20)) {
      score -= 8;
    }
    for (const b of engine.bombs) {
      const d = dist(probe, b.pos);
      if (d < engine.config.bombBlastRadius + 20) score -= 12;
    }
    for (const pud of engine.peePuddles) {
      if (!engine.areEnemyIds(me.id, pud.ownerId)) continue;
      if (dist(probe, pud.pos) < pud.radius + 25) score -= 7;
    }
    if (!hasClearCombatLOS(engine.arena, me.pos, probe)) score -= 10;
    return score;
  }

  private pickSafeEscapeDir(engine: GameEngine, me: PlayerState, threatPos: Vec2): Vec2 {
    const base = normalize(me.pos.x - threatPos.x, me.pos.y - threatPos.y) ?? { x: 1, y: 0 };
    const candidates = [
      base,
      rotateVec(base, 0.55),
      rotateVec(base, -0.55),
      rotateVec(base, 1.15),
      rotateVec(base, -1.15),
    ];
    let best = base;
    let bestScore = -Infinity;
    for (const c of candidates) {
      const s = this.scoreDodgeDir(engine, me, c);
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // High-Level Tactical Planning
  // ---------------------------------------------------------------------------

  private chooseTacticalPlan(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    field: Battlefield,
    prof: AiProfile
  ): {
    mode: AiMode;
    ally?: PlayerState;
    tome?: MagicTomeEntity;
    spring?: DartProjectile;
    treat?: TreatStickEntity;
    openedCan?: KitchenItem;
    useFeeder?: boolean;
    box?: BreakableBoxEntity;
    prop?: PushablePropEntity;
  } {
    // `opp` is who we want to hit; `threat` is whoever is closest to us. Safety checks
    // ("is it calm enough to eat / heal / revive?") look at the threat, not the target.
    const { threat, threatDist: dThreat } = field;
    const dOpp = dist(me.pos, opp.pos);
    const threatLOS = hasClearCombatLOS(engine.arena, me.pos, threat.pos);
    const maxHp = me.maxHp;
    const hpFrac = me.hp / Math.max(1, maxHp);
    const oppHpFrac = opp.hp / Math.max(1, opp.maxHp);
    const myMeleeDmg = engine.getPlayerStats(me).meleeDamage;
    const skillKind = engine.config.skillsEnabled ? skillForBreed(me.breed) : null;
    const isGiantMocha = me.skillActive === 'scratcher-rampage';
    const isRidingRoomba = me.skillActive === 'roomba-ride';

    if (isGiantMocha || isRidingRoomba) {
      return { mode: 'fight' };
    }

    // Opponent is busy chasing the dot (or looking for it): free hits
    if (opp.laserHookedBy !== null || opp.laserLostTimer > 0) {
      return { mode: 'fight' };
    }

    // 1. Cast Cat Signature Skill when meter is full and conditions are right
    if (
      skillKind &&
      !me.skillActive &&
      me.skillMeter >= SKILL_METER_MAX &&
      this.skillReadyElapsed >= prof.skillCastDelay &&
      this.shouldCastSkillNow(engine, me, opp, skillKind, dOpp, field, prof)
    ) {
      return { mode: 'cast-skill' };
    }

    // 1b. Continue active teammate revive unless an enemy rushes right on top of us
    if (me.reviveTargetId !== null) {
      const ally = engine.players[me.reviveTargetId];
      if (
        ally &&
        ally.hp <= 0 &&
        (dThreat > 155 || !threatLOS || ally.reviveProgress > 0.82)
      ) {
        return { mode: 'revive', ally };
      }
    }

    // 2. Continue active healing if safe and not full yet (never walks after teammates)
    if (me.isHealing) {
      const safeDist = dThreat > 190 || !threatLOS;
      if (me.healTargetId !== null) {
        const ally = engine.players[me.healTargetId];
        if (
          ally &&
          ally.hp > 0 &&
          ally.hp < ally.maxHp * 0.94 &&
          me.healPackRemaining > 1 &&
          safeDist
        ) {
          return { mode: 'heal' };
        }
      } else if (me.hp < maxHp * 0.92 && me.healPackRemaining > 1 && safeDist) {
        return { mode: 'heal' };
      }
    }

    // 3. Continue active eating if energy (or HP for Cat Cans / Auto Feeder) isn't full and opponent isn't rushing us
    const continueCanHeal = Boolean(me.eatingCan && CAN_MAX_HP_HEAL > 0 && me.hp < maxHp * 0.94);
    const continueFeederHeal = Boolean(me.eatingFeeder && FEEDER_HP_PER_FOOD > 0 && me.hp < maxHp * 0.94);
    if (me.isEating && (me.energy < me.maxEnergy * 0.92 || continueCanHeal || continueFeederHeal) && dThreat > 155) {
      if (me.eatingCan) {
        const curCan = nearestOpenedCan(engine.arena, engine.kitchenItems, me);
        if (curCan) {
          return { mode: 'eat', openedCan: curCan };
        }
      }
      if (me.eatingFeeder && engine.feeder && engine.feeder.amount > 1) {
        return { mode: 'eat', useFeeder: true };
      }
      if (me.eatingTreatId !== null) {
        const curTreat = engine.treats.find((t) => t.id === me.eatingTreatId && t.amount > 1);
        if (curTreat) {
          return { mode: 'eat', treat: curTreat };
        }
      }
    }

    // 3b. Team fight: outnumbered and hurt? Fall back onto the nearest teammate so it's a fair fight.
    const regroupAlly = this.findRegroupAlly(engine, me, opp, field, prof, hpFrac, myMeleeDmg);
    if (regroupAlly) {
      return { mode: 'regroup', ally: regroupAlly };
    }

    // 4. Grab a dropped Meowgic Tome
    const bestTome = this.findBestTome(engine, me, threat, prof.tomeMaxDist);
    if (bestTome && (dThreat > 110 || dist(me.pos, bestTome.pos) < 130)) {
      return { mode: 'tome', tome: bestTome };
    }

    // 4b. In Team Battle, walk over to auto-lick & revive a downed teammate when we have breathing room
    //     (also when a teammate is already licking: every extra licker speeds the revive up)
    if (
      engine.isTeamMode() &&
      me.team !== null &&
      me.reviveCooldownTimer <= 0 &&
      !me.kitchenItem &&
      !(me.waterpark && me.waterpark.kayakId !== null) &&
      (dThreat > prof.reviveSafeDist || !threatLOS)
    ) {
      const downedAlly = engine.players
        .filter(
          (a) =>
            a.id !== me.id &&
            a.team === me.team &&
            a.hp <= 0 &&
            !a.waterpark?.fellInWater
        )
        .sort((a, b) => dist(me.pos, a.pos) - dist(me.pos, b.pos))[0];
      if (downedAlly) {
        const dAlly = dist(me.pos, downedAlly.pos);
        // Closest enemy to the downed teammate decides whether the lick would get interrupted
        const enemyToAlly = Math.min(...field.enemies.map((e) => dist(e.pos, downedAlly.pos)));
        // Easy only bothers when the teammate is close by; Difficult trusts its team to cover it
        const inReach = this.tier > 0 || dAlly < 260;
        const coverBonus = this.tier >= 2 ? this.alliesNear(field, downedAlly.pos, 220) * 60 : 0;
        if (inReach && (enemyToAlly > 160 - coverBonus || dAlly < enemyToAlly * 0.75)) {
          return { mode: 'revive', ally: downedAlly };
        }
      }
    }

    // 5. Start self-healing if we have a Healing Pack, low HP, and breathing room
    if (
      me.healPackRemaining >= 8 &&
      hpFrac < prof.healHpThreshold &&
      (dThreat > 265 || (dThreat > 195 && !threatLOS))
    ) {
      return { mode: 'heal' };
    }

    // 6. Seek food (Opened Cat Can, Treat Stick / Cat Grass, or Automatic Feeder) when Energy is low (or injured near feeder/can)
    const energyPct = (me.energy / Math.max(1, me.maxEnergy)) * 100;
    const hungry =
      energyPct < prof.eatEnergyThreshold ||
      (this.tier >= 1 && energyPct < 68 && dThreat > 320);
    const wantsCan =
      !me.kitchenItem &&
      (energyPct < 70 || (CAN_MAX_HP_HEAL > 0 && hpFrac < 0.82)) &&
      (oppHpFrac > 0.2 || dThreat > 160);
    const wantsFeederHeal =
      FEEDER_HP_PER_FOOD > 0 &&
      hpFrac < 0.8 &&
      Boolean(engine.feeder && engine.feeder.amount >= 15) &&
      (oppHpFrac > 0.22 || dThreat > 175);
    if ((hungry || wantsCan || wantsFeederHeal) && (oppHpFrac > 0.22 || dThreat > 175)) {
      const food = this.findBestFood(engine, me, threat, wantsCan, hungry, wantsFeederHeal);
      if (food) {
        return { mode: 'eat', treat: food.treat, openedCan: food.openedCan, useFeeder: food.useFeeder };
      }
    }

    // 7. Kite / retreat from Giant Mocha unless Mocha is near KO
    if (
      prof.kiteGiantMocha &&
      threat.skillActive === 'scratcher-rampage' &&
      threat.hp > myMeleeDmg * 1.2
    ) {
      return { mode: 'retreat' };
    }

    // 7b. Scoop up nearby landed floor or two-tier loft Toy Springs (including Mega Springs) within 3 mixed slots
    const totalCarrySprings = me.springs + me.megaShotCharges;
    if ((totalCarrySprings < SPRING_MAX_CARRY || me.megaShotCharges < SPRING_MAX_CARRY) && dThreat > 125) {
      const springRadius =
        this.tier === 0
          ? totalCarrySprings === 0
            ? 165
            : 0
          : totalCarrySprings === 0
            ? 360
            : totalCarrySprings === 1
              ? 260
              : 175;
      if (springRadius > 0) {
        const floorSpring = this.findNearbyFloorSpring(engine, me, threat, springRadius);
        if (floorSpring) {
          return { mode: 'spring', spring: floorSpring };
        }
      }
    }

    // 8. Opportunistically break a nearby mystery box (floor, loft, or high perch) or swat a furniture prop
    if (prof.seekBoxesAndProps && dThreat > 160 && oppHpFrac > 0.25) {
      const highPerchMap = engine.arena.id === 'kitchen' || engine.arena.id === 'playground';
      const boxRange = highPerchMap && dThreat > 190 ? 430 : 310;
      const nearBox = this.findNearbyBox(engine, me, boxRange);
      if (nearBox) {
        return { mode: 'box', box: nearBox };
      }
      const propRange = highPerchMap && dThreat > 190 ? 390 : 290;
      const nearProp = this.findNearbyProp(engine, me, propRange);
      if (nearProp) {
        return { mode: 'prop', prop: nearProp };
      }
    }

    return { mode: 'fight' };
  }

  private shouldCastSkillNow(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    kind: CatSkillKind,
    dOpp: number,
    field: Battlefield,
    prof: AiProfile
  ): boolean {
    const grounded =
      (me.jumpPhase === 'grounded' || me.jumpPhase === 'land') &&
      Math.abs(me.z - me.groundZ) <= 6;
    if (!grounded || me.dashTimer > 0 || me.hitstunTimer > 0) return false;

    // Team fights: hold an area skill a moment longer when a second enemy is about to walk into it
    const aoeRadius =
      kind === 'hissteria' ? engine.config.hissRadius * 0.92 : kind === 'scratcher-rampage' ? 310 : 0;
    if (aoeRadius > 0 && this.skillReadyElapsed < prof.aoeSkillPatience && field.enemies.length >= 2) {
      const caught = this.enemiesNear(field, me.pos, aoeRadius);
      const comingIn = this.enemiesNear(field, me.pos, aoeRadius + 160);
      if (caught < 2 && comingIn >= 2 && me.hp > me.maxHp * 0.4) return false;
    }

    switch (kind) {
      case 'scare-pee':
        return true;
      case 'hairball-storm':
        return dOpp > 175 || !hasClearCombatLOS(engine.arena, me.pos, opp.pos);
      case 'hissteria':
        return (
          opp.reversedTimer <= 0.5 &&
          dOpp <= engine.config.hissRadius * 0.92 &&
          Math.abs(opp.z - me.z) <= HISSTERIA.verticalReach
        );
      case 'scratcher-rampage':
        return dOpp <= 310;
      case 'laser-pointer':
        return (
          opp.laserImmuneTimer <= 0.3 &&
          !isSkillImmuneToLaser(opp) &&
          dOpp <= engine.config.laserHookRadius + 180
        );
      case 'bunny-kick':
        return (
          dOpp <= engine.config.bunnyKickRange * 0.92 &&
          Math.abs(opp.z - me.z) <= BUNNY_KICK.verticalLockReach &&
          hasClearCombatLOS(engine.arena, me.pos, opp.pos)
        );
      case 'zoomies-yowl':
        // Fast 0.5s cast with a close-range beat-2 knockback push — safe to fire whenever Zoomies is low
        return me.zoomiesTimer <= 3;
      case 'space-heater':
        // Place Space Heater when missing HP/Energy or with comfortable space and no active heater
        return (
          !engine.spaceHeaters.some((h) => h.ownerId === me.id) &&
          (me.hp < me.maxHp * 0.9 || me.energy < me.maxEnergy * 0.8 || field.threatDist > 120)
        );
      case 'shadow-clones':
        // Split into 3 identical Yolos once within mid-range combat distance
        return dOpp <= 420;
      case 'roomba-ride':
        // Great anytime on the floor, especially when Energy is low or chasing down an opponent
        return me.energy < me.maxEnergy * 0.7 || dOpp > 90;
    }
  }

  // ---------------------------------------------------------------------------
  // Battlefield Awareness & Target Selection
  // ---------------------------------------------------------------------------

  /** Living enemies (plus enemy decoys), living teammates, and the closest enemy. */
  private surveyBattlefield(engine: GameEngine, me: PlayerState): Battlefield | null {
    const enemies: PlayerState[] = [];
    const allies: PlayerState[] = [];
    let threat: PlayerState | null = null;
    let threatDist = Infinity;
    const consider = (p: PlayerState) => {
      enemies.push(p);
      const d = dist(me.pos, p.pos);
      if (d < threatDist) {
        threatDist = d;
        threat = p;
      }
    };
    for (const p of engine.players) {
      if (p.id === me.id || p.hp <= 0) continue;
      if (engine.areEnemyIds(this.id, p.id)) consider(p);
      else allies.push(p);
    }
    for (const cl of engine.shadowClones) {
      if (cl.alive && engine.areEnemyIds(this.id, cl.ownerId)) consider(cl.state);
    }
    if (!threat) return null;
    return { enemies, allies, threat, threatDist };
  }

  private enemiesNear(field: Battlefield, pos: Vec2, radius: number): number {
    let n = 0;
    for (const e of field.enemies) if (dist(e.pos, pos) <= radius) n++;
    return n;
  }

  private alliesNear(field: Battlefield, pos: Vec2, radius: number): number {
    let n = 0;
    for (const a of field.allies) if (dist(a.pos, pos) <= radius) n++;
    return n;
  }

  /**
   * Lower is better. Easy scores by distance alone; Medium and Difficult discount wounded,
   * busy, isolated enemies and enemies pressuring a teammate, so a team converges on one cat.
   */
  private scoreTarget(
    engine: GameEngine,
    me: PlayerState,
    cand: PlayerState,
    field: Battlefield,
    prof: AiProfile
  ): number {
    let score = dist(me.pos, cand.pos) + Math.abs(cand.z - me.z) * 0.6;
    if (this.tier === 0) return score;
    if (!hasClearCombatLOS(engine.arena, me.pos, cand.pos)) score += 70;

    const hpFrac = Math.max(0, cand.hp) / Math.max(1, cand.maxHp);
    score -= prof.focusLowHpWeight * (1 - hpFrac);

    const busy =
      cand.isEating ||
      cand.isHealing ||
      cand.reviveTargetId !== null ||
      cand.laserHookedBy !== null ||
      isWhiffFrozen(cand, 0.14) ||
      isPlantedNow(cand);
    if (busy) score -= prof.focusOpportunityWeight;
    // Don't waste swipes on a cat that can't be hurt right now
    if (this.tier >= 2 && (cand.invulnTimer > 0.3 || cand.shieldTimer > 0.3)) score += 90;

    if (field.allies.length > 0) {
      let peel = 0;
      let gang = 0;
      for (const ally of field.allies) {
        const d = dist(ally.pos, cand.pos);
        if (d > 150) continue;
        gang = prof.gangUpWeight;
        const allyHp = ally.hp / Math.max(1, ally.maxHp);
        const helpless = ally.reviveTargetId !== null || ally.isHealing || ally.isEating;
        if (helpless) peel = Math.max(peel, prof.peelWeight);
        else if (allyHp < 0.55) peel = Math.max(peel, prof.peelWeight * (1.2 - allyHp));
      }
      score -= peel + gang;
      if (prof.isolationWeight > 0) {
        const friends = field.enemies.filter((e) => e !== cand && dist(e.pos, cand.pos) < 260).length;
        if (friends === 0) score -= prof.isolationWeight;
      }
    }
    return score;
  }

  /** Picks who to fight, with per-tier commitment so the AI doesn't flicker between targets. */
  private selectTarget(
    engine: GameEngine,
    me: PlayerState,
    field: Battlefield,
    prof: AiProfile,
    dt: number
  ): PlayerState {
    this.targetCommitTimer = Math.max(0, this.targetCommitTimer - dt);
    let best = field.threat;
    let bestScore = Infinity;
    let current: PlayerState | null = null;
    let currentScore = Infinity;
    for (const cand of field.enemies) {
      const score = this.scoreTarget(engine, me, cand, field, prof);
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
      if (cand === this.opponent) {
        current = cand;
        currentScore = score;
      }
    }
    let next = best;
    if (current && current !== best) {
      const committed = this.targetCommitTimer > 0;
      if (committed || currentScore - bestScore < prof.targetSwitchMargin) next = current;
    }
    // Self-defense: never chase a far-off target while another cat is swiping at us
    if (
      next !== field.threat &&
      field.threatDist < engine.meleeRangeOf(field.threat) + me.radius + 20 &&
      dist(me.pos, next.pos) > 240
    ) {
      next = field.threat;
    }
    if (next !== this.opponent) {
      this.opponent = next;
      this.targetCommitTimer = prof.targetCommitSec;
      this.footwork = 'recover';
      this.inMeleeRangeTime = 0;
      this.footworkTimer = 0;
    }
    return next;
  }

  /**
   * Watches every enemy swipe aimed our way and remembers how often it whiffs (we were outside its
   * reach). Players who mash swipes get baited; disciplined ones get pressed.
   */
  /**
   * Watches every enemy swipe aimed our way and remembers how often it whiffs (confirmed via
   * real active -> recover whiff freeze or clash/hit outcome). Players who mash swipes get baited;
   * disciplined ones get pressed.
   */
  private readOpponentSwings(me: PlayerState, field: Battlefield): void {
    for (const e of field.enemies) {
      let read = this.swingReads.get(e.id);
      if (!read) {
        read = { swings: 0, whiffs: 0, lastPhase: e.meleePhase };
        this.swingReads.set(e.id, read);
      }
      const prevPhase = read.lastPhase;
      read.lastPhase = e.meleePhase;
      const finishedActive =
        prevPhase === 'active' && (e.meleePhase === 'recover' || e.meleePhase === 'idle');
      if (!finishedActive) continue;
      const d = dist(me.pos, e.pos);
      // Only swipes thrown in our direction from nearby count
      if (d > 240) continue;
      const facing = { x: Math.cos(e.facingAngle), y: Math.sin(e.facingAngle) };
      const toMe = normalize(me.pos.x - e.pos.x, me.pos.y - e.pos.y);
      if (!toMe || facing.x * toMe.x + facing.y * toMe.y < 0.35) continue;
      const whiffed = e.meleePhase === 'recover' && !e.meleeHitDealt;
      read.swings = read.swings * 0.9 + 1;
      if (whiffed) read.whiffs = read.whiffs * 0.9 + 1;
      else read.whiffs *= 0.9;
    }
  }

  /** Effective melee reach trimmed when the target is actively retreating so Medium/Difficult avoid self-whiffing. */
  private safeMeleeReach(engine: GameEngine, me: PlayerState, opp: PlayerState): number {
    const base = engine.meleeRangeOf(me) + opp.radius - 6;
    if (this.tier === 0) return base;
    const toOpp = normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y);
    if (!toOpp) return base;
    const awaySpeed = Math.max(0, opp.vel.x * toOpp.x + opp.vel.y * toOpp.y);
    const margin = this.tier >= 2 ? awaySpeed * 0.06 + 4 : awaySpeed * 0.04;
    return Math.max(36, base - margin);
  }

  private enemiesInSwipeReach(engine: GameEngine, me: PlayerState, field: Battlefield): PlayerState[] {
    return field.enemies.filter(
      (e) =>
        dist(me.pos, e.pos) <= this.safeMeleeReach(engine, me, e) - 2 &&
        Math.abs(e.z - me.z) <= 52 &&
        e.invulnTimer <= 0 &&
        hasClearCombatLOS(engine.arena, me.pos, e.pos)
    );
  }

  /**
   * Swipe direction for the enemies in reach. Medium swipes the closest one; Difficult picks the
   * angle whose arc catches the most cats (counting `primary` extra), preferring wounded ones.
   */
  private swipeAim(engine: GameEngine, me: PlayerState, primary: PlayerState | null): Vec2 | null {
    const targets = this.swipeTargets;
    if (targets.length === 0) return null;
    const dirTo = (e: PlayerState) => normalize(e.pos.x - me.pos.x, e.pos.y - me.pos.y);
    if (this.tier < 2 || targets.length === 1) {
      if (primary && targets.includes(primary)) return dirTo(primary);
      const nearest = targets.reduce((a, b) => (dist(me.pos, a.pos) <= dist(me.pos, b.pos) ? a : b));
      return dirTo(nearest);
    }
    const halfArc = engine.meleeArcOf(me) * 0.5 * 0.85;
    let best: Vec2 | null = null;
    let bestScore = -Infinity;
    for (const c of targets) {
      const dir = dirTo(c);
      if (!dir) continue;
      let score = 0;
      for (const e of targets) {
        const d = dirTo(e);
        if (!d || Math.acos(Math.max(-1, Math.min(1, d.x * dir.x + d.y * dir.y))) > halfArc) continue;
        score += 1 + (e === primary ? 0.5 : 0) + (1 - e.hp / Math.max(1, e.maxHp)) * 0.3;
      }
      if (score > bestScore) {
        bestScore = score;
        best = dir;
      }
    }
    return best;
  }

  /** 0..1 estimate that this enemy throws swipes from out of range (prior: 1 in 3). */
  private whiffTendency(opp: PlayerState): number {
    const read = this.swingReads.get(opp.id);
    return ((read?.whiffs ?? 0) + 1) / ((read?.swings ?? 0) + 3);
  }

  /**
   * Team fights: when more enemies than friends are around us (and we're hurt enough for that to
   * matter), pick a teammate to fall back to. Never abandons a kill that's one swipe away.
   */
  private findRegroupAlly(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    field: Battlefield,
    prof: AiProfile,
    hpFrac: number,
    myMeleeDmg: number
  ): PlayerState | null {
    if (prof.regroupHpFrac <= 0 || hpFrac > prof.regroupHpFrac || field.allies.length === 0) return null;
    if (me.zoomiesTimer > 0 || me.shieldTimer > 0) return null;
    const radius = 300;
    const enemiesHere = this.enemiesNear(field, me.pos, radius);
    const friendsHere = 1 + this.alliesNear(field, me.pos, radius);
    if (enemiesHere < 2 || enemiesHere <= friendsHere) return null;
    const finishing =
      opp.hp <= myMeleeDmg * 1.1 && dist(me.pos, opp.pos) <= engine.meleeRangeOf(me) + opp.radius + 30;
    if (finishing) return null;
    // Nearest teammate who isn't themselves buried under the same pile
    let best: PlayerState | null = null;
    let bestD = Infinity;
    for (const ally of field.allies) {
      const d = dist(me.pos, ally.pos);
      if (d < 140) return null; // already together: fight it out
      if (d < bestD) {
        bestD = d;
        best = ally;
      }
    }
    return best;
  }

  private findBestTome(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    maxDist: number
  ): MagicTomeEntity | null {
    let best: MagicTomeEntity | null = null;
    let bestScore = Infinity;
    for (const tome of engine.tomes) {
      const myD = dist(me.pos, tome.pos);
      const oppD = dist(opp.pos, tome.pos);
      if (myD > maxDist && myD > oppD + 80) continue;
      const score = myD - (myD < oppD ? 70 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = tome;
      }
    }
    return best;
  }

  private findBestFood(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    includeOpenedCan = true,
    includeEnergyFood = true,
    includeFeederHeal = false
  ): { treat?: TreatStickEntity; openedCan?: KitchenItem; useFeeder?: boolean } | null {
    let bestScore = Infinity;
    let result: { treat?: TreatStickEntity; openedCan?: KitchenItem; useFeeder?: boolean } | null = null;

    if (includeOpenedCan) {
      for (const item of engine.kitchenItems) {
        if (item.kind !== 'can' || item.state !== 'opened' || item.foodAmount < 0.06) continue;
        if (Math.abs(item.z - me.z) > 28) continue;
        const d = dist(me.pos, item.pos);
        if (d > 460) continue;
        const dOppToCan = dist(opp.pos, item.pos);
        // Strongly prioritize opened Cat Cans since they restore BOTH HP and Energy!
        const score = d - 135 + (dOppToCan < 120 ? 130 : 0);
        if (score < bestScore) {
          bestScore = score;
          result = { openedCan: item };
        }
      }
    }

    if (includeEnergyFood) {
      for (const treat of engine.treats) {
        if (treat.amount < 8) continue;
        const d = dist(me.pos, treat.pos);
        const dOppToTreat = dist(opp.pos, treat.pos);
        const score = d + (treat.opened ? -65 : 20) + (dOppToTreat < 140 ? 150 : 0);
        if (score < bestScore) {
          bestScore = score;
          result = { treat };
        }
      }
    }

    if ((includeEnergyFood || includeFeederHeal) && engine.feeder && engine.feeder.amount >= 15) {
      const bowl = engine.feeder.bowlPos;
      const d = dist(me.pos, bowl);
      if (includeEnergyFood || d <= 520) {
        const dOppToBowl = dist(opp.pos, bowl);
        const healBonus = FEEDER_HP_PER_FOOD > 0 && me.hp < me.maxHp * 0.85 ? -45 : 0;
        const score = d - 40 + healBonus + (dOppToBowl < 140 ? 150 : 0);
        if (score < bestScore) {
          bestScore = score;
          result = { useFeeder: true };
        }
      }
    }

    return result;
  }

  /** If `(targetPos, targetZ)` sits on a trampoline-only tower (e.g. Playground Sky Sniper Tower), returns the closest Bouncy Hammock that can launch a cat up onto it. */
  private findTrampolineForPerch(
    arena: GameEngine['arena'],
    targetPos: Vec2,
    targetZ: number
  ): { pos: Vec2; radius: number } | null {
    if (!arena.trampolines || arena.trampolines.length === 0 || targetZ < 100) return null;
    const onTrampolinePerch = arena.obstacles.some(
      (o) =>
        o.jumpable &&
        o.trampolineOnly &&
        o.surfaceHeight !== undefined &&
        Math.abs(o.surfaceHeight - targetZ) <= 16 &&
        onFootprint(targetPos, o, 8)
    );
    if (!onTrampolinePerch) return null;
    let best: { pos: Vec2; radius: number } | null = null;
    let bestD = 435;
    for (const tr of arena.trampolines) {
      const d = dist(tr.pos, targetPos);
      if (d >= 90 && d <= bestD) {
        bestD = d;
        best = tr;
      }
    }
    return best;
  }

  /** Guides a grounded cat onto a Bouncy Hammock aimed straight toward an elevated `trampolineOnly` perch. */
  private steerViaTrampoline(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    trampoline: { pos: Vec2; radius: number },
    perchPos: Vec2,
    dt: number
  ): PlayerControlFrame {
    const dirToPerch = normalize(perchPos.x - trampoline.pos.x, perchPos.y - trampoline.pos.y);
    if (!dirToPerch) {
      return this.moveTowardGoal(engine, me, opp, trampoline.pos, dt, { allowFurniture: false });
    }
    const approachPt = {
      x: trampoline.pos.x - dirToPerch.x * (trampoline.radius + 26),
      y: trampoline.pos.y - dirToPerch.y * (trampoline.radius + 26),
    };
    const dTr = dist(me.pos, trampoline.pos);
    const toTr = normalize(trampoline.pos.x - me.pos.x, trampoline.pos.y - me.pos.y);
    const aligned = Boolean(toTr && toTr.x * dirToPerch.x + toTr.y * dirToPerch.y > 0.65);
    if (dTr <= trampoline.radius + 54 && aligned) {
      return {
        ...this.emptyFrame(),
        aimVector: dirToPerch,
        directMoveVector: dirToPerch,
      };
    }
    return this.moveTowardGoal(engine, me, opp, dTr > trampoline.radius + 70 ? approachPt : trampoline.pos, dt, {
      allowFurniture: false,
    });
  }

  private findNearbyFloorSpring(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    maxDist: number
  ): DartProjectile | null {
    let best: DartProjectile | null = null;
    let bestScore = Infinity;
    const totalCarry = me.springs + me.megaShotCharges;
    for (const d of engine.darts) {
      if (!d.alive || !d.grounded || !d.collectible || d.pickupDelay > 0.15) continue;
      if (d.megaShot) {
        if (me.megaShotCharges >= SPRING_MAX_CARRY) continue;
      } else if (totalCarry >= SPRING_MAX_CARRY) {
        continue;
      }
      const dz = Math.abs(d.z - me.z);
      const reachableLoft = d.z <= 105 && dz <= 105;
      const reachableClimbable =
        this.tier >= 1 &&
        d.z > 105 &&
        engine.arena.obstacles.some(
          (o) =>
            o.jumpable &&
            !o.trampolineOnly &&
            o.surfaceHeight !== undefined &&
            Math.abs(o.surfaceHeight - d.z) <= 16 &&
            onFootprint(d.pos, o, 8)
        );
      const reachableHammock =
        this.tier >= 1 && this.findTrampolineForPerch(engine.arena, d.pos, d.z) !== null;
      if (dz > 34 && !(this.tier >= 1 && reachableLoft) && !reachableClimbable && !reachableHammock) {
        continue;
      }
      const myD = dist(me.pos, d.pos);
      const limit = d.megaShot ? maxDist + 140 : reachableHammock || reachableClimbable ? maxDist + 100 : maxDist;
      if (myD > limit) continue;
      const oppD = dist(opp.pos, d.pos);
      // Slight bonus for denying a spring the opponent is closer to, unless it's right in their face
      if (oppD < 65 && myD > 120) continue;
      const score = myD + dz * 0.3 - (myD < oppD ? 30 : 0) - (d.megaShot ? 160 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  private findNearbyBox(
    engine: GameEngine,
    me: PlayerState,
    maxDist: number
  ): BreakableBoxEntity | null {
    let best: BreakableBoxEntity | null = null;
    let bestScore = maxDist;
    for (const box of engine.boxes) {
      const bz = box.z ?? 0;
      const dz = Math.abs(bz - me.z);
      if (bz > 105 && me.z < bz - 60) {
        const climbable = engine.arena.obstacles.some(
          (o) =>
            o.jumpable &&
            !o.trampolineOnly &&
            o.surfaceHeight !== undefined &&
            Math.abs(o.surfaceHeight - bz) <= 12 &&
            onFootprint(box.pos, o, 6)
        );
        const viaHammock =
          this.tier >= 1 && this.findTrampolineForPerch(engine.arena, box.pos, bz) !== null;
        if (!climbable && !viaHammock) continue;
      }
      const d = dist(me.pos, box.pos);
      if (d > maxDist) continue;
      const score = d + dz * 0.22;
      if (score < bestScore) {
        bestScore = score;
        best = box;
      }
    }
    return best;
  }

  private findNearbyProp(
    engine: GameEngine,
    me: PlayerState,
    maxDist: number
  ): PushablePropEntity | null {
    let best: PushablePropEntity | null = null;
    let bestScore = maxDist;
    for (const prop of engine.pushableProps) {
      if (prop.state !== 'on-surface') continue;
      const dz = Math.abs(prop.z - me.z);
      if (prop.z > 105 && me.z < prop.z - 60) {
        const climbable = engine.arena.obstacles.some(
          (o) =>
            o.jumpable &&
            !o.trampolineOnly &&
            o.surfaceHeight !== undefined &&
            Math.abs(o.surfaceHeight - prop.z) <= 12 &&
            onFootprint(prop.pos, o, 8)
        );
        const viaHammock =
          this.tier >= 1 && this.findTrampolineForPerch(engine.arena, prop.pos, prop.z) !== null;
        if (!climbable && !viaHammock) continue;
      }
      const d = dist(me.pos, prop.pos);
      if (d > maxDist) continue;
      const score = d + dz * 0.2;
      if (score < bestScore) {
        bestScore = score;
        best = prop;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Plan Execution
  // ---------------------------------------------------------------------------

  private executePlan(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    field: Battlefield,
    plan: ReturnType<CatAiBrain['chooseTacticalPlan']>,
    prof: AiProfile,
    dt: number
  ): PlayerControlFrame {
    const toOppX = opp.pos.x - me.pos.x;
    const toOppY = opp.pos.y - me.pos.y;
    const dOpp = Math.hypot(toOppX, toOppY) || 1;
    const dirToOpp = { x: toOppX / dOpp, y: toOppY / dOpp };

    // --- CAST SKILL ---
    if (plan.mode === 'cast-skill') {
      return {
        aimVector: dirToOpp,
        directMoveVector: null,
        moveTaps: 0,
        brakeTaps: 0,
        dashPressed: false,
        jumpPressed: true,
        meleePressed: false,
        meleeHeld: false,
        dartPressed: false,
        jumpHeld: true,
      };
    }

    // --- REVIVE DOWNED TEAMMATE (walk close and stay still to auto-lick until revived) ---
    if (plan.mode === 'revive' && plan.ally) {
      const ally = plan.ally;
      const dAlly = dist(me.pos, ally.pos);
      if (
        me.reviveTargetId === ally.id ||
        (dAlly <= 72 && Math.abs(ally.z - me.z) <= 34 && hasClearCombatLOS(engine.arena, me.pos, ally.pos))
      ) {
        return {
          aimVector: normalize(ally.pos.x - me.pos.x, ally.pos.y - me.pos.y),
          directMoveVector: null,
          moveTaps: 0,
          brakeTaps: 0,
          dashPressed: false,
          jumpPressed: false,
          meleePressed: false,
          meleeHeld: false,
          dartPressed: false,
          dartHeld: false,
        };
      }
      return this.moveTowardGoal(engine, me, opp, ally.pos, dt, { allowFurniture: ally.z > 10 });
    }

    // --- SELF HEAL (Healing Pack) ---
    if (plan.mode === 'heal') {
      return {
        aimVector: dirToOpp,
        directMoveVector: null,
        moveTaps: 0,
        brakeTaps: 0,
        dashPressed: false,
        jumpPressed: false,
        meleePressed: false,
        meleeHeld: true,
        dartPressed: false,
        dartHeld: false,
      };
    }

    // --- EAT (Opened Cat Can, Treat Stick / Cat Grass, or Automatic Feeder) ---
    if (plan.mode === 'eat') {
      if (plan.openedCan) {
        const can = plan.openedCan;
        const dCan = dist(me.pos, can.pos);
        const eatReach = 74;
        if (dCan <= eatReach && Math.abs(can.z - me.z) <= 28 && hasClearCombatLOS(engine.arena, me.pos, can.pos)) {
          return {
            aimVector: normalize(can.pos.x - me.pos.x, can.pos.y - me.pos.y),
            directMoveVector: null,
            moveTaps: 0,
            brakeTaps: 0,
            dashPressed: false,
            jumpPressed: false,
            meleePressed: false,
            meleeHeld: true,
            dartPressed: false,
            dartHeld: false,
          };
        }
        return this.moveTowardGoal(engine, me, opp, can.pos, dt, { allowFurniture: can.z > 10 });
      }

      if (plan.useFeeder && engine.feeder) {
        const bowl = engine.feeder.bowlPos;
        const dBowl = dist(me.pos, bowl);
        const eatReach = me.radius + engine.feeder.bowlRadius + 28;
        if (dBowl <= eatReach && me.z < 12 && hasClearCombatLOS(engine.arena, me.pos, bowl)) {
          return {
            aimVector: normalize(bowl.x - me.pos.x, bowl.y - me.pos.y),
            directMoveVector: null,
            moveTaps: 0,
            brakeTaps: 0,
            dashPressed: false,
            jumpPressed: false,
            meleePressed: false,
            meleeHeld: true,
            dartPressed: false,
            dartHeld: false,
          };
        }
        return this.moveTowardGoal(engine, me, opp, bowl, dt, { allowFurniture: false });
      }

      if (plan.treat) {
        const t = plan.treat;
        const tip = engine.getTreatTipPos(t);
        const dTreat = Math.min(dist(me.pos, t.pos), dist(me.pos, tip));
        const aimFood = normalize(tip.x - me.pos.x, tip.y - me.pos.y);

        if (!t.opened) {
          if (dTreat <= engine.config.meleeRange - 6 && me.z < 16 && me.meleeCooldownTimer <= 0) {
            return {
              aimVector: aimFood,
              directMoveVector: null,
              moveTaps: 0,
              brakeTaps: 0,
              dashPressed: false,
              jumpPressed: false,
              meleePressed: true,
              meleeHeld: false,
              dartPressed: false,
              dartHeld: false,
            };
          }
          return this.moveTowardGoal(engine, me, opp, t.pos, dt, { allowFurniture: false });
        }

        const eatReach = me.radius + t.radius + 30;
        if (dTreat <= eatReach && me.z < 12 && hasClearCombatLOS(engine.arena, me.pos, tip)) {
          return {
            aimVector: aimFood,
            directMoveVector: null,
            moveTaps: 0,
            brakeTaps: 0,
            dashPressed: false,
            jumpPressed: false,
            meleePressed: false,
            meleeHeld: true,
            dartPressed: false,
            dartHeld: false,
          };
        }
        return this.moveTowardGoal(engine, me, opp, tip, dt, { allowFurniture: false });
      }
    }

    // --- PICK UP TOME ---
    if (plan.mode === 'tome' && plan.tome) {
      const frame = this.moveTowardGoal(engine, me, opp, plan.tome.pos, dt, {
        allowFurniture: true,
        wantDashIfFar:
          prof.closeDashAllowed &&
          dist(me.pos, plan.tome.pos) > 170 &&
          dist(opp.pos, plan.tome.pos) < 260,
      });
      return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
    }

    // --- PICK UP LANDED FLOOR / HIGH-PERCH SPRING ---
    if (plan.mode === 'spring' && plan.spring) {
      if (me.z < plan.spring.z - 60) {
        const tr = this.findTrampolineForPerch(engine.arena, plan.spring.pos, plan.spring.z);
        if (tr) {
          const frame = this.steerViaTrampoline(engine, me, opp, tr, plan.spring.pos, dt);
          return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
        }
      }
      const frame = this.moveTowardGoal(engine, me, opp, plan.spring.pos, dt, {
        allowFurniture: plan.spring.z > 6,
      });
      return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
    }

    // --- BREAK MYSTERY BOX ---
    if (plan.mode === 'box' && plan.box) {
      const box = plan.box;
      const boxZ = box.z ?? 0;
      const dBox = dist(me.pos, box.pos);
      if (
        dBox <= engine.config.meleeRange - 4 &&
        Math.abs(me.z - boxZ) <= 46 &&
        me.meleeCooldownTimer <= 0
      ) {
        return {
          aimVector: normalize(box.pos.x - me.pos.x, box.pos.y - me.pos.y),
          directMoveVector: null,
          moveTaps: 0,
          brakeTaps: 0,
          dashPressed: false,
          jumpPressed: false,
          meleePressed: true,
          meleeHeld: false,
          dartPressed: false,
          dartHeld: false,
        };
      }
      if (me.z < boxZ - 60) {
        const tr = this.findTrampolineForPerch(engine.arena, box.pos, boxZ);
        if (tr) {
          const frame = this.steerViaTrampoline(engine, me, opp, tr, box.pos, dt);
          return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
        }
      }
      const frame = this.moveTowardGoal(engine, me, opp, box.pos, dt, {
        allowFurniture: boxZ > 10,
      });
      return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
    }

    // --- PUSH FURNITURE PROP OFF EDGE ---
    if (plan.mode === 'prop' && plan.prop) {
      const prop = plan.prop;
      const behindPos = {
        x: prop.pos.x - prop.nearestEdgeDir.x * 26,
        y: prop.pos.y - prop.nearestEdgeDir.y * 26,
      };
      const sameElevation = Math.abs(me.z - prop.z) <= 22;
      const dProp = dist(me.pos, prop.pos);
      if (sameElevation && dProp <= engine.config.meleeRange - 12 && me.meleeCooldownTimer <= 0) {
        const aimDir = normalize(
          prop.nearestEdgeDir.x * 0.7 + ((prop.pos.x - me.pos.x) / Math.max(1, dProp)) * 0.3,
          prop.nearestEdgeDir.y * 0.7 + ((prop.pos.y - me.pos.y) / Math.max(1, dProp)) * 0.3
        );
        return {
          aimVector: aimDir,
          directMoveVector: null,
          moveTaps: 0,
          brakeTaps: 0,
          dashPressed: false,
          jumpPressed: false,
          meleePressed: true,
          meleeHeld: false,
          dartPressed: false,
          dartHeld: false,
        };
      }
      if (me.z < prop.z - 60) {
        const tr = this.findTrampolineForPerch(engine.arena, prop.pos, prop.z);
        if (tr) {
          const frame = this.steerViaTrampoline(engine, me, opp, tr, prop.pos, dt);
          return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
        }
      }
      const goal = sameElevation ? behindPos : prop.pos;
      const frame = this.moveTowardGoal(engine, me, opp, goal, dt, { allowFurniture: true });
      return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
    }

    // --- RETREAT / KITE (e.g. away from Giant Mocha) ---
    if (plan.mode === 'retreat') {
      const { threat, threatDist } = field;
      const away = this.pickSafeEscapeDir(engine, me, threat.pos);
      const kiteGoal = clampToArena(engine.arena, {
        x: me.pos.x + away.x * 260,
        y: me.pos.y + away.y * 260,
      });
      const frame = this.moveTowardGoal(engine, me, threat, kiteGoal, dt, {
        allowFurniture: true,
        wantDashIfFar: prof.dodgeDashAllowed && threatDist < 185,
      });
      return this.augmentWithOpportunisticCombat(engine, me, threat, prof, frame);
    }

    // --- REGROUP (outnumbered: fall back to the far side of a teammate, swatting whoever follows) ---
    if (plan.mode === 'regroup' && plan.ally) {
      const { threat, threatDist } = field;
      const ally = plan.ally;
      const behind = normalize(ally.pos.x - threat.pos.x, ally.pos.y - threat.pos.y) ?? { x: 0, y: 0 };
      const goal = clampToArena(engine.arena, {
        x: ally.pos.x + behind.x * 48,
        y: ally.pos.y + behind.y * 48,
      });
      const frame = this.moveTowardGoal(engine, me, threat, goal, dt, {
        allowFurniture: true,
        wantDashIfFar: prof.dodgeDashAllowed && threatDist < 150,
      });
      return this.augmentWithOpportunisticCombat(engine, me, threat, prof, frame);
    }

    // --- FIGHT (Main Combat Mode) ---
    return this.executeFight(engine, me, opp, prof, dt);
  }

  private setFootwork(next: Footwork, duration: number): void {
    this.footwork = next;
    this.footworkTimer = duration;
    this.pathRefreshTimer = 0;
  }

  /**
   * Commit to a short exchange rather than changing direction on every frame.
   * - Easy walks in fairly straight and lingers after each swipe.
   * - Medium mixes probing and circling, flanks with a teammate, and punishes obvious whiffs.
   * - Difficult plays the spacing game: it hovers just outside the enemy's reach while their swipe
   *   is ready (`bait`), and steps in the moment they whiff or get stunned.
   */
  private engagementGoal(
    engine: GameEngine, me: PlayerState, opp: PlayerState,
    forward: Vec2, distance: number, reach: number, prof: AiProfile
  ): Vec2 {
    const tier = this.tier;
    const vulnerable = me.hp < me.maxHp * 0.35 || me.energy < me.maxEnergy * 0.3;
    const oppReach = engine.meleeRangeOf(opp) + me.radius - 6;
    const oppWhiffFrozen = isWhiffFrozen(opp, 0.14);
    const oppSwingReady = opp.meleePhase === 'idle' && opp.meleeCooldownTimer <= 0.08 && opp.hitstunTimer <= 0;
    const canPunish = distance < reach + 105 && me.meleeCooldownTimer <= 0.1 &&
      opp.invulnTimer <= 0 &&
      ((tier >= 1 && oppWhiffFrozen) ||
        (opp.meleePhase === 'idle' &&
          (opp.meleeCooldownTimer > prof.punishWindow || (tier >= 1 && opp.hitstunTimer > 0.06))));

    // Close real gaps first. Start the exchange when a sidestep can matter.
    if (distance > reach + 225) {
      this.footworkTimer = 0;
      return opp.pos;
    }
    if (canPunish && (this.footwork !== 'press' || !this.footworkTimer)) {
      this.setFootwork('press', 0.55);
    } else if (this.footworkTimer <= 0) {
      const shooting = (me.springs > 0 || me.megaShotCharges > 0) && me.dartCooldownTimer < 0.5;
      const ally = tier >= 1 && engine.players.find((p) =>
        p !== me && p.hp > 0 && !engine.areEnemyIds(me.id, p.id) && dist(p.pos, opp.pos) < reach + 80
      );
      // Approach from the side opposite a nearby teammate.
      if (ally) {
        const cross = forward.x * (ally.pos.y - me.pos.y) - forward.y * (ally.pos.x - me.pos.x);
        this.strafeSign = cross > 0 ? -1 : 1;
      }
      if (distance <= reach && me.meleeCooldownTimer <= 0 && this.attackPauseTimer <= 0) {
        this.setFootwork('press', 0.48);
      } else if (
        prof.spacingGame && oppSwingReady && !ally && this.footwork !== 'bait' &&
        this.rng() < Math.min(0.9, this.whiffTendency(opp) * 1.6)
      ) {
        // Dance at the edge of their reach and make them commit first
        this.setFootwork('bait', this.randRange(0.8, 1.4));
      } else if (this.footwork === 'probe' || this.footwork === 'circle' || this.footwork === 'bait') {
        // Bound time spent at range, including when both bots are trying to bait a swing.
        this.setFootwork('press', tier >= 1 ? 1.15 : 1.55);
      } else if (ally || shooting || (tier >= 1 && vulnerable) || this.rng() < 0.42) {
        this.setFootwork('circle', tier >= 1 ? this.randRange(0.65, 1.12) : this.randRange(0.55, 0.9));
      } else {
        this.setFootwork('probe', tier >= 1 ? 0.46 : 0.72);
      }
    }

    if (this.footwork === 'press') {
      // Cut across a moving opponent's path, but don't overshoot a close swing.
      const lead = tier >= 1 ? Math.min(0.24, Math.max(0, distance - reach) / 500) : 0;
      return clampToArena(engine.arena, {
        x: opp.pos.x + opp.vel.x * lead,
        y: opp.pos.y + opp.vel.y * lead,
      });
    }

    const recovering = this.footwork === 'recover';
    let holdDist: number;
    if (this.footwork === 'bait') {
      // Just outside their swipe; strafe so a lunge whiffs sideways
      holdDist = Math.max(reach, oppReach) + 16;
    } else {
      const gap = recovering ? 62 : this.footwork === 'probe' ? 22 : tier >= 1 && vulnerable ? 128 : 84;
      holdDist = reach + gap;
    }
    const radial = Math.max(-1.2, Math.min(1, (distance - holdDist) / 62));
    const lateral = recovering ? 0.62 : this.footwork === 'bait' ? 0.8 : 1;
    const step = (sign: number) => normalize(
      forward.x * radial - forward.y * sign * lateral,
      forward.y * radial + forward.x * sign * lateral
    ) ?? forward;
    let direction = step(this.strafeSign);
    const other = step(-this.strafeSign);
    if (this.scoreDodgeDir(engine, me, other) > this.scoreDodgeDir(engine, me, direction) + 3) {
      this.strafeSign = this.strafeSign === 1 ? -1 : 1;
      direction = other;
    }
    return clampToArena(engine.arena, {
      x: me.pos.x + direction.x * 108,
      y: me.pos.y + direction.y * 108,
    });
  }

  private executeFight(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    prof: AiProfile,
    dt: number
  ): PlayerControlFrame {
    const toOppX = opp.pos.x - me.pos.x;
    const toOppY = opp.pos.y - me.pos.y;
    const dOpp = Math.hypot(toOppX, toOppY) || 1;
    const dirToOpp = { x: toOppX / dOpp, y: toOppY / dOpp };

    const isGiantMocha = me.skillActive === 'scratcher-rampage';
    const oppDistracted = opp.laserHookedBy !== null || opp.laserLostTimer > 0;
    const isRidingRoomba = me.skillActive === 'roomba-ride';
    const effectiveMeleeReach = this.safeMeleeReach(engine, me, opp);

    const clearLOS = hasClearCombatLOS(engine.arena, me.pos, opp.pos);
    const verticalOk = Math.abs(opp.z - me.z) <= 52;

    // 1. Desired positioning goal
    const myMeleeDmg = engine.getPlayerStats(me).meleeDamage;
    let friendlyHeater: (typeof engine.spaceHeaters)[number] | null = null;
    let bestHeaterDist = Infinity;
    for (const h of engine.spaceHeaters) {
      const isOwn = h.ownerId === me.id;
      if (!isOwn && engine.areEnemyIds(h.ownerId, me.id)) continue;
      if (!isOwn && Math.abs(h.z - me.z) > 64) continue;
      const dh = dist(me.pos, h.pos);
      if (!isOwn && dh > 420) continue;
      if (dh < bestHeaterDist) {
        bestHeaterDist = dh;
        friendlyHeater = h;
      }
    }
    const isOwnHeater = friendlyHeater?.ownerId === me.id;
    const wantWarmth =
      !!friendlyHeater &&
      (isOwnHeater
        ? me.hp < me.maxHp * 0.92 || me.energy < me.maxEnergy * 0.82
        : me.hp < me.maxHp * 0.85 || me.energy < me.maxEnergy * 0.7) &&
      opp.hp > myMeleeDmg * 1.1;

    const rushOpponent =
      isGiantMocha ||
      isRidingRoomba ||
      me.zoomiesTimer > 0 ||
      oppDistracted ||
      opp.isEating ||
      opp.isHealing ||
      opp.reviveTargetId !== null ||
      opp.heaterWarmTimer > 0 ||
      (this.tier >= 1 && isWhiffFrozen(opp, 0.14)) ||
      opp.stunTimer > 0 ||
      isPlantedNow(opp) ||
      opp.hp <= myMeleeDmg * 1.1;

    // Seek a nearby tall high-ground perch (e.g. Living Room two-tier cat lofts, z >= 80) when armed
    // with springs and fighting at mid-range, to kite melee rushers and leverage elevated range/damage.
    let perchGoal: Vec2 | null = null;
    if (
      this.tier >= 1 &&
      !rushOpponent &&
      !wantWarmth &&
      !me.kitchenItem &&
      !me.bath &&
      (me.springs > 0 || me.megaShotCharges > 0) &&
      dOpp > effectiveMeleeReach + 45 &&
      dOpp < 560 &&
      me.meleePhase === 'idle'
    ) {
      let bestPerchScore = Infinity;
      for (const obs of engine.arena.obstacles) {
        if (!obs.jumpable || obs.trampolineOnly || (obs.surfaceHeight ?? 0) < 80) continue;
        const pc = { x: obs.x + obs.w * 0.5, y: obs.y + obs.h * 0.5 };
        const dMe = dist(me.pos, pc);
        if (dMe > (me.z >= 40 ? 340 : 260)) continue;
        const dFromOpp = dist(opp.pos, pc);
        const perchRange = engine.config.dartRange * getElevationRangeMult(obs.surfaceHeight!) * 0.9;
        if (dFromOpp < 130 || dFromOpp > perchRange) continue;
        if (!hasClearProjectileLOS(engine.arena, pc, opp.pos, obs.surfaceHeight!, opp.z)) continue;
        const score = dMe - (me.z >= 75 ? 120 : 0);
        if (score < bestPerchScore) {
          bestPerchScore = score;
          perchGoal = pc;
        }
      }
    }

    let moveGoal: Vec2;
    if (me.meleePhase === 'windup' || me.meleePhase === 'active') {
      // The hit cone follows facing through windup. Finish the swipe before disengaging.
      moveGoal = opp.pos;
    } else if (wantWarmth && friendlyHeater) {
      // Classic Devon Rex: stay cozy inside the Space Heater ring while facing/fighting the intruder
      const dx = opp.pos.x - friendlyHeater.pos.x;
      const dy = opp.pos.y - friendlyHeater.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      const holdR = Math.min(d, friendlyHeater.radius * 0.62);
      moveGoal = clampToArena(engine.arena, {
        x: friendlyHeater.pos.x + (dx / d) * holdR,
        y: friendlyHeater.pos.y + (dy / d) * holdR,
      });
    } else if (perchGoal) {
      moveGoal = perchGoal;
    } else if (rushOpponent || !clearLOS) {
      moveGoal = opp.pos;
    } else {
      moveGoal = this.engagementGoal(engine, me, opp, dirToOpp, dOpp, effectiveMeleeReach, prof);
    }

    // Difficult: they just whiffed from close range → dash in and swipe during their 0.5s freeze
    const whiffPunish =
      prof.spacingGame &&
      (isWhiffFrozen(opp, 0.12) ||
        (opp.meleePhase === 'idle' && opp.meleeCooldownTimer > 0.2)) &&
      opp.invulnTimer <= 0 &&
      me.meleeCooldownTimer <= 0.05 &&
      me.meleePhase === 'idle' &&
      verticalOk &&
      dOpp > effectiveMeleeReach - 4 &&
      dOpp < effectiveMeleeReach + 135;
    if (whiffPunish && clearLOS) moveGoal = opp.pos;

    const wantDashToClose =
      prof.closeDashAllowed &&
      !isGiantMocha &&
      engine.config.dashEnabled &&
      me.dashCooldownTimer <= 0 &&
      this.dashPaceTimer <= 0 &&
      engine.canAffordDash(me) &&
      clearLOS &&
      (whiffPunish ||
        (dOpp > effectiveMeleeReach + 45 &&
          dOpp < 250 &&
          (opp.isEating || opp.isHealing || opp.reviveTargetId !== null || oppDistracted ||
            (rushOpponent && me.meleeCooldownTimer <= 0.1))));

    const frame = this.moveTowardGoal(engine, me, opp, moveGoal, dt, {
      allowFurniture: Boolean(perchGoal) || opp.z > 15 || !clearLOS,
      wantDashIfFar: wantDashToClose,
    });

    if (me.meleePhase !== 'idle') {
      frame.directMoveVector = null;
      frame.aimVector = dirToOpp;
      return frame;
    }

    // 2. Melee attack when in reach + clear LOS (with difficulty-based reaction delay)
    if (
      dOpp <= effectiveMeleeReach &&
      verticalOk &&
      clearLOS &&
      me.meleeCooldownTimer <= 0 &&
      this.attackPauseTimer <= 0 &&
      me.hitstunTimer <= 0 &&
      this.inMeleeRangeTime >= prof.meleeReactionDelay
    ) {
      frame.directMoveVector = null;
      frame.aimVector = this.swipeAim(engine, me, opp) ?? dirToOpp;
      frame.meleePressed = true;
      this.attackPauseTimer = this.randRange(prof.meleePauseMin, prof.meleePauseMax);
      if (!rushOpponent) {
        this.setFootwork('recover', this.tier === 0 ? this.randRange(0.6, 0.94) : this.randRange(0.35, 0.56));
      }
      return frame;
    }

    // 2a. Target is out of reach but another enemy is right here: don't let it swipe for free
    if (
      this.swipeTargets.length > 0 &&
      me.meleeCooldownTimer <= 0 &&
      this.attackPauseTimer <= 0 &&
      me.hitstunTimer <= 0 &&
      this.anyInReachTime >= prof.meleeReactionDelay
    ) {
      const aim = this.swipeAim(engine, me, null);
      if (aim) {
        frame.directMoveVector = null;
        frame.aimVector = aim;
        frame.meleePressed = true;
        this.attackPauseTimer = this.randRange(prof.meleePauseMin, prof.meleePauseMax);
        return frame;
      }
    }

    // 2b. Easy: now and then swipe a step too early, from just outside reach (a readable opening)
    if (prof.whiffChance > 0 && me.meleeCooldownTimer <= 0 && this.attackPauseTimer <= 0 && clearLOS && verticalOk) {
      if (this.whiffRollTimer <= 0) {
        this.whiffRollTimer = 0.7;
        this.whiffArmed = this.rng() < prof.whiffChance;
      }
      if (this.whiffArmed && dOpp > effectiveMeleeReach && dOpp < effectiveMeleeReach + 38) {
        this.whiffArmed = false;
        frame.directMoveVector = null;
        frame.aimVector = dirToOpp;
        frame.meleePressed = true;
        this.attackPauseTimer = this.randRange(prof.meleePauseMin, prof.meleePauseMax);
        this.setFootwork('recover', this.randRange(0.6, 0.94));
        return frame;
      }
    }

    // 3. Ranged Toy Spring
    return this.augmentWithOpportunisticCombat(engine, me, opp, prof, frame);
  }

  private augmentWithOpportunisticCombat(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    prof: AiProfile,
    frame: PlayerControlFrame
  ): PlayerControlFrame {
    if (me.skillActive === 'scratcher-rampage') return frame;
    if (this.attackPauseTimer > 0) return frame;

    const dOpp = dist(me.pos, opp.pos);

    if (
      this.inMeleeRangeTime >= prof.meleeReactionDelay &&
      me.hitstunTimer <= 0 &&
      dOpp <= this.safeMeleeReach(engine, me, opp) - 2 &&
      Math.abs(opp.z - me.z) <= 52 &&
      me.meleeCooldownTimer <= 0 &&
      hasClearCombatLOS(engine.arena, me.pos, opp.pos)
    ) {
      frame.directMoveVector = null;
      frame.aimVector = normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y);
      frame.meleePressed = true;
      this.attackPauseTimer = this.randRange(prof.meleePauseMin, prof.meleePauseMax);
      return frame;
    }

    if (me.kitchenItem) return frame;

    const oppFrozen = this.tier >= 1 && isWhiffFrozen(opp, 0.14);
    if ((me.springs <= 0 && me.megaShotCharges <= 0) || me.dartCooldownTimer > 0 || (!oppFrozen && this.springHesitationTimer > 0)) return frame;

    // A. Difficult trick shot: detonate a water balloon right next to the opponent
    if (prof.trickBombEnabled) {
      const trickBomb = this.findBombNearOpponent(engine, me, opp);
      if (trickBomb) {
        const aimBomb = normalize(trickBomb.pos.x - me.pos.x, trickBomb.pos.y - me.pos.y);
        if (aimBomb) {
          frame.directMoveVector = null;
          frame.aimVector = aimBomb;
          frame.dartPressed = true;
          frame.dartHeld = false;
          this.springHesitationTimer = this.randRange(prof.springPauseMin, prof.springPauseMax);
          return frame;
        }
      }
    }

    // B. Lead-aimed Toy Spring shot at opponent (Difficult AI saves its last spring for cleaner shots,
    //    and snaps an instant direct shot at a whiff-frozen stationary opponent!)
    const charge = me.bath && this.tier >= 1 && (me.springs >= BATH.power.cost || me.megaShotCharges > 0) &&
      dOpp > engine.config.dartRange * BATH.power.aiMinRange && me.jumpPhase === 'grounded' &&
      !me.skillActive && !frame.dashPressed && !frame.jumpPressed;
    const elevRange = getElevationRangeMult(me.z);
    const maxSpringDist = charge ? engine.config.dartRange * BATH.power.range * elevRange :
      this.tier >= 2 && me.springs === 1 && me.megaShotCharges <= 0 && !opp.isEating && !opp.isHealing && opp.reviveTargetId === null && !oppFrozen
        ? engine.config.dartRange * elevRange * 0.76
        : engine.config.dartRange * elevRange * 0.94;
    if (
      dOpp > engine.config.meleeRange * 0.95 &&
      dOpp <= maxSpringDist &&
      hasClearProjectileLOS(engine.arena, me.pos, opp.pos, me.z, opp.z)
    ) {
      const travelTime = dOpp / Math.max(150, engine.config.dartSpeed * (me.bath ? BATH.jetSpeedScale : 1));
      const lead = oppFrozen ? 0 : Math.min(0.45, travelTime * prof.leadFactor);
      const predPos = {
        x: opp.pos.x + opp.vel.x * lead,
        y: opp.pos.y + opp.vel.y * lead,
      };
      const rawAim = normalize(predPos.x - me.pos.x, predPos.y - me.pos.y);
      if (rawAim) {
        // Single-stick rule: pause movement on the fire frame so aimVector sets the shot facing cleanly.
        frame.directMoveVector = null;
        frame.aimVector = rotateVec(rawAim, oppFrozen && this.tier >= 2 ? this.aimNoiseAngle * 0.35 : this.aimNoiseAngle);
        frame.dartPressed = true;
        frame.dartHeld = !!charge;
        if (!charge) this.springHesitationTimer = this.randRange(prof.springPauseMin, prof.springPauseMax);
      }
    }

    return frame;
  }

  private findBombNearOpponent(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState
  ): BombEntity | null {
    const blastR = engine.config.bombBlastRadius;
    const maxRange = engine.config.dartRange * 0.95;
    for (const bomb of engine.bombs) {
      if (dist(opp.pos, bomb.pos) > blastR + opp.radius * 0.5) continue;
      if (dist(me.pos, bomb.pos) < blastR + me.radius + 26) continue;
      if (dist(me.pos, bomb.pos) > maxRange) continue;
      if (!hasClearProjectileLOS(engine.arena, me.pos, bomb.pos, me.z, 0)) continue;
      return bomb;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Navigation, Steering & Jump Triggers
  // ---------------------------------------------------------------------------

  private moveTowardGoal(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    goal: Vec2,
    dt: number,
    options: { allowFurniture?: boolean; wantDashIfFar?: boolean } = {}
  ): PlayerControlFrame {
    const allowFurniture = options.allowFurniture ?? true;
    const isGiantMocha = me.skillActive === 'scratcher-rampage';

    const hazards: { pos: Vec2; radius: number }[] = [];
    for (const bomb of engine.bombs) {
      if (me.z < 34) {
        hazards.push({ pos: bomb.pos, radius: bomb.radius + me.radius + 22 });
      }
    }
    for (const pud of engine.peePuddles) {
      if (!engine.areEnemyIds(me.id, pud.ownerId)) continue;
      const r = pud.radius * peePuddleSize(pud.timer, pud.duration);
      if (r > 8) hazards.push({ pos: pud.pos, radius: r + me.radius + 14 });
    }

    const goalMoved = !this.pathGoal || dist(this.pathGoal, goal) > 48;
    if (this.pathRefreshTimer <= 0 || goalMoved || this.path.length === 0) {
      this.path = findArenaPath(engine.arena, me.pos, goal, {
        allowFurniture,
        avoidPoints: hazards,
      });
      this.pathGoal = { ...goal };
      this.pathRefreshTimer = (this.tier === 0 ? 0.34 : 0.24) + this.rng() * 0.08;
    }

    while (this.path.length > 1 && dist(me.pos, this.path[0]) < 28) {
      this.path.shift();
    }

    const waypoint = this.path[0] ?? goal;
    let moveDir = normalize(waypoint.x - me.pos.x, waypoint.y - me.pos.y);

    if (moveDir && hazards.length > 0) {
      let steerX = moveDir.x;
      let steerY = moveDir.y;
      for (const h of hazards) {
        const dx = me.pos.x - h.pos.x;
        const dy = me.pos.y - h.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.1 && d < h.radius + 22) {
          const push = ((h.radius + 22 - d) / (h.radius + 22)) * 2.4;
          steerX += (dx / d) * push;
          steerY += (dy / d) * push;
        }
      }
      moveDir = normalize(steerX, steerY) ?? moveDir;
    }

    this.stuckCheckTimer += dt;
    if (this.stuckCheckTimer >= 0.42) {
      const moved = dist(me.pos, this.lastCheckPos);
      this.lastCheckPos = { ...me.pos };
      this.stuckCheckTimer = 0;
      if (moved < 12 && dist(me.pos, goal) > 45 && me.jumpPhase === 'grounded') {
        const base = moveDir ?? { x: 1, y: 0 };
        const sign = this.rng() < 0.5 ? 1 : -1;
        this.unstuckDir = { x: -base.y * sign, y: base.x * sign };
        this.unstuckTimer = 0.36;
        this.pathRefreshTimer = 0;
      }
    }

    let jumpPressed = false;
    if (this.unstuckTimer > 0) {
      moveDir = this.unstuckDir;
      if (me.jumpCooldownTimer <= 0 && shouldJumpAlongDirection(engine.arena, me.pos, me.z, moveDir)) {
        jumpPressed = true;
      }
    }

    if (
      !jumpPressed &&
      moveDir &&
      me.jumpCooldownTimer <= 0 &&
      me.jumpPhase === 'grounded' &&
      allowFurniture
    ) {
      const nextH = getJumpableSurfaceAt(engine.arena, waypoint, 4, me.z + 10);
      const goalH = getJumpableSurfaceAt(engine.arena, goal, 4, me.z + 10);
      const wantsFurniture = nextH > 0 || goalH > 0 || me.z > 6;
      if (wantsFurniture && shouldJumpAlongDirection(engine.arena, me.pos, me.z, moveDir)) {
        jumpPressed = true;
      }
    }

    const wantDash =
      Boolean(options.wantDashIfFar) &&
      !jumpPressed &&
      !isGiantMocha &&
      engine.config.dashEnabled &&
      me.dashCooldownTimer <= 0 &&
      this.dashPaceTimer <= 0 &&
      engine.canAffordDash(me) &&
      moveDir !== null &&
      hasClearCombatLOS(engine.arena, me.pos, {
        x: me.pos.x + moveDir.x * 110,
        y: me.pos.y + moveDir.y * 110,
      });

    const aimVec = moveDir ?? normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y);
    const speedScale = AI_PROFILES[this.difficulty].moveSpeedScale;
    const scaledMove =
      moveDir && speedScale < 0.999
        ? { x: moveDir.x * speedScale, y: moveDir.y * speedScale }
        : moveDir;

    return {
      aimVector: aimVec,
      directMoveVector: scaledMove,
      moveTaps: 0,
      brakeTaps: 0,
      dashPressed: wantDash,
      jumpPressed,
      meleePressed: false,
      meleeHeld: false,
      dartPressed: false,
      dartHeld: false,
    };
  }

  /**
   * Treehouse Park cooperative AI:
   * 1) High-canopy runner (z >= 120): walks across treehouses & narrow rope bridges to grab Cat Cans,
   *    throws cans down to hurt/hungry teammates (or hops back down to share).
   * 2) Seesaw Hammer helper: if a teammate stands waiting on a Giant Seesaw's low Launch End,
   *    climbs Step-1 Stump -> Tier-2 Slam Stump -> jumps onto the Hammer End to launch them!
   * 3) Seesaw Launch Rider: when team needs recovery (or Medium+ AI contests canopy cans) and a teammate
   *    is available to slam, steps onto our side's Launch End and waits for liftoff.
   */
  private evaluateTreehouseTeamwork(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    bestDist: number,
    prof: AiProfile,
    dt: number
  ): PlayerControlFrame | null {
    const th = engine.arena.treehouse;
    if (!th) return null;

    const canopyThreshold = th.canopyZ - 32;
    const readyCanopyCans = engine.kitchenItems.filter(
      (i) => i.kind === 'can' && i.state === 'ready' && i.z >= canopyThreshold
    );

    // 1. Up on the Tier-3 Treehouse Canopy / Rope Bridges!
    if (me.z >= canopyThreshold) {
      const canHealsHp = CAN_MAX_HP_HEAL > 0;
      const myHpFrac = me.hp / Math.max(1, me.maxHp);
      const myEnergyFrac = me.energy / Math.max(1, me.maxEnergy);
      const iWantHeal = myEnergyFrac < 0.72 || (canHealsHp && myHpFrac < 0.84);

      // 1a. If already eating an opened canopy can (100% unstealable self-heal!), let normal eat finish cleanly!
      if (me.eatingCan && iWantHeal && nearestOpenedCan(engine.arena, engine.kitchenItems, me)) {
        return null;
      }

      // 1b. Scoop up nearby canopy Toy Springs / Mega Springs on our current deck first!
      const totalCanopyAmmo = me.springs + me.megaShotCharges;
      if (!me.kitchenItem && (totalCanopyAmmo < SPRING_MAX_CARRY || me.megaShotCharges < SPRING_MAX_CARRY)) {
        const deckSpring = engine.darts
          .filter(
            (d) =>
              d.alive &&
              d.grounded &&
              d.collectible &&
              d.pickupDelay <= 0.1 &&
              (d.megaShot
                ? me.megaShotCharges < SPRING_MAX_CARRY
                : totalCanopyAmmo < SPRING_MAX_CARRY) &&
              Math.abs(d.z - me.z) <= 34 &&
              dist(me.pos, d.pos) <= (d.megaShot ? 190 : 135)
          )
          .sort(
            (a, b) =>
              (a.megaShot ? -200 : 0) + dist(me.pos, a.pos) - ((b.megaShot ? -200 : 0) + dist(me.pos, b.pos))
          )[0];
        if (deckSpring) {
          const dir = normalize(deckSpring.pos.x - me.pos.x, deckSpring.pos.y - me.pos.y);
          return {
            ...this.emptyFrame(),
            aimVector: dir,
            directMoveVector: dir,
          };
        }
      }

      // 1b-2. Smash an immediately adjacent canopy Mystery Blind Box on our current perch!
      if (!me.kitchenItem) {
        const localBox = engine.boxes
          .filter((b) => Math.abs((b.z ?? 0) - me.z) <= 44 && dist(me.pos, b.pos) <= 140)
          .sort((a, b) => dist(me.pos, a.pos) - dist(me.pos, b.pos))[0];
        if (localBox) {
          const dir = normalize(localBox.pos.x - me.pos.x, localBox.pos.y - me.pos.y);
          const inSwipe = dist(me.pos, localBox.pos) <= engine.meleeRangeOf(me) + localBox.radius + 4;
          return {
            ...this.emptyFrame(),
            aimVector: dir,
            directMoveVector: inSwipe ? null : dir,
            meleePressed: inSwipe && me.meleeCooldownTimer <= 0,
          };
        }
      }

      // 1c. Holding a can: eat safely on canopy if hurt/tired, lob to a safe needy ally, bonk close enemy, or drop down to rejoin!
      if (me.kitchenItem?.kind === 'can' && me.kitchenItem.state === 'held') {
        const canRange = engine.config.dartRange * itemRangeMult('can') * getElevationRangeMult(me.z);
        const enemiesNow = engine.players.filter((e) => e.hp > 0 && engine.areEnemies(me, e));
        const enemyInReliableBonk =
          bestDist < canRange * 0.68 && hasClearCombatLOS(engine.arena, me.pos, opp.pos);
        const safeAllyInThrow =
          engine.config.canLobToAllyEnabled &&
          me.team !== null &&
          engine.players.some((a) => {
            if (a.id === me.id || a.hp <= 0 || a.team !== me.team || a.z >= 50) return false;
            const needs = a.energy < a.maxEnergy * 0.72 || (canHealsHp && a.hp < a.maxHp * 0.78);
            if (!needs || dist(me.pos, a.pos) > canRange * 0.92) return false;
            return enemiesNow.every((e) => dist(e.pos, a.pos) > 175);
          });
        if (iWantHeal || enemyInReliableBonk || safeAllyInThrow) return null; // handled cleanly by kitchenItem block
        // Carry the can straight down into the meadow toward teammates instead of idling up top
        const toCenter = normalize(engine.arena.width * 0.5 - me.pos.x, engine.arena.height * 0.5 - me.pos.y);
        return {
          ...this.emptyFrame(),
          aimVector: toCenter,
          directMoveVector: toCenter,
        };
      }

      // 1d. Grab an immediately adjacent canopy Cat Can on our current deck
      if (!me.kitchenItem) {
        const localCan = readyCanopyCans
          .filter((c) => dist(me.pos, c.pos) <= 145)
          .sort((a, b) => dist(me.pos, a.pos) - dist(me.pos, b.pos))[0];
        if (localCan && (iWantHeal || me.springs === 0)) {
          const pickup = this.faceAndPickUp(engine, me, prof);
          if (pickup) return pickup;
          const dir = normalize(localCan.pos.x - me.pos.x, localCan.pos.y - me.pos.y);
          return {
            ...this.emptyFrame(),
            aimVector: dir,
            directMoveVector: dir,
          };
        }
      }

      // 1e. High-ground fire support! If we have springs (especially Mega Springs) and any enemy is within elevated range, stay up and snipe!
      const canopySpringRange =
        engine.config.dartRange *
        getElevationRangeMult(me.z) *
        (me.megaShotCharges > 0 ? MEGA_SHOT_RANGE_MULT : 1);
      if (
        (me.springs > 0 || me.megaShotCharges > 0) &&
        bestDist <= canopySpringRange * 0.98 &&
        hasClearCombatLOS(engine.arena, me.pos, opp.pos)
      ) {
        return null; // delegate to normal ranged combat so we fire elevated +20% dmg springs!
      }

      // 1e-2. Curved-bridge hop: prioritize glowing North/South canopy Mega Springs across the ring,
      //       or grab nearby Mystery Blind Boxes / Toy Springs along the curved sky bridges!
      if (!me.kitchenItem) {
        const maxArcHop = engine.arena.size === 'large' ? 540 : 420;
        const arcTargets: Array<{ pos: Vec2; priority: number }> = [];
        if (me.megaShotCharges < SPRING_MAX_CARRY) {
          for (const d of engine.darts) {
            if (
              d.alive &&
              d.grounded &&
              d.collectible &&
              d.megaShot &&
              d.pickupDelay <= 0.1 &&
              Math.abs(d.z - me.z) <= 34
            ) {
              arcTargets.push({ pos: d.pos, priority: 600 });
            }
          }
        }
        for (const b of engine.boxes) {
          if (Math.abs((b.z ?? 0) - me.z) <= 44 && dist(me.pos, b.pos) <= maxArcHop) {
            arcTargets.push({ pos: b.pos, priority: 180 });
          }
        }
        if (totalCanopyAmmo < SPRING_MAX_CARRY) {
          for (const d of engine.darts) {
            if (
              d.alive &&
              d.grounded &&
              d.collectible &&
              !d.megaShot &&
              d.pickupDelay <= 0.1 &&
              Math.abs(d.z - me.z) <= 34 &&
              dist(me.pos, d.pos) <= maxArcHop
            ) {
              arcTargets.push({ pos: d.pos, priority: 120 });
            }
          }
        }
        if (arcTargets.length > 0) {
          const targetPt = arcTargets.reduce((a, b) =>
            dist(me.pos, a.pos) - a.priority <= dist(me.pos, b.pos) - b.priority ? a : b
          ).pos;
          const ringOrder = [
            'treehouse-west',
            'treehouse-corner-nw',
            'treehouse-north',
            'treehouse-corner-ne',
            'treehouse-east',
            'treehouse-corner-se',
            'treehouse-south',
            'treehouse-corner-sw',
          ];
          const ringPts: Vec2[] = [];
          for (const propName of ringOrder) {
            const o = engine.arena.obstacles.find((obs) => obs.prop === propName);
            if (o) ringPts.push({ x: o.x + o.w * 0.5, y: o.y + o.h * 0.5 });
          }
          let steerGoal = targetPt;
          if (ringPts.length === 8 && dist(me.pos, targetPt) > 130) {
            let myIdx = 0;
            let myBest = Infinity;
            let tgtIdx = 0;
            let tgtBest = Infinity;
            for (let i = 0; i < ringPts.length; i++) {
              const dm = dist(me.pos, ringPts[i]);
              if (dm < myBest) {
                myBest = dm;
                myIdx = i;
              }
              const dtg = dist(targetPt, ringPts[i]);
              if (dtg < tgtBest) {
                tgtBest = dtg;
                tgtIdx = i;
              }
            }
            if (myIdx !== tgtIdx) {
              const cw = (tgtIdx - myIdx + 8) % 8;
              const ccw = (myIdx - tgtIdx + 8) % 8;
              const nextIdx = cw <= ccw ? (myIdx + 1) % 8 : (myIdx + 7) % 8;
              steerGoal = ringPts[nextIdx];
            }
          }
          const dir = normalize(steerGoal.x - me.pos.x, steerGoal.y - me.pos.y);
          return {
            ...this.emptyFrame(),
            aimVector: dir,
            directMoveVector: dir,
          };
        }
      }

      // 1f. Finished healing / out of canopy ammo / enemies out of range -> drop straight down to rejoin teamfight!
      const toCenter = normalize(engine.arena.width * 0.5 - me.pos.x, engine.arena.height * 0.5 - me.pos.y);
      return {
        ...this.emptyFrame(),
        aimVector: toCenter,
        directMoveVector: toCenter,
      };
    }

    // 2. Ground / Stump Teamwork (requires a team with at least 1 living teammate!)
    const allies = me.team === null
      ? []
      : engine.players.filter((a) => a.id !== me.id && a.hp > 0 && a.team === me.team);
    // 1b. No teammate to work a seesaw: take the slow vine ladder up when the enemy is far away.
    if (allies.length === 0) return this.evaluateVineLadder(engine, me, opp, bestDist, readyCanopyCans.length, dt);

    // 2a. Priority 1: If a teammate is waiting on ANY seesaw Launch End, ONLY the single closest ground
    //     teammate hops onto the single Slam Stump & slams (leaving the 3rd ally free to fight/screen)!
    if (bestDist > 95) {
      for (const s of engine.seesaws) {
        const waitingAlly = s.waitingRiderIds.some((rid) =>
          allies.some((a) => a.id === rid)
        );
        if (!waitingAlly || s.cooldown > 0.25) continue;

        const plat = s.config.slamPlatformPos;
        const myPlatD = dist(me.pos, plat);
        const closerSlammerExists = allies.some((a) => {
          if (a.z >= canopyThreshold || s.waitingRiderIds.includes(a.id) || a.hitstunTimer > 0) return false;
          const ad = dist(a.pos, plat);
          return ad < myPlatD - 14 || (Math.abs(ad - myPlatD) <= 14 && a.id < me.id);
        });
        if (closerSlammerExists) continue;

        // Already atop the single-tier Slam Stump -> JUMP onto the Hammer End!
        if (me.z >= TREEHOUSE.highSlamMinStartZ && dist(me.pos, plat) <= 76) {
          const toHammer = normalize(s.hammerPos.x - me.pos.x, s.hammerPos.y - me.pos.y);
          return {
            ...this.emptyFrame(),
            aimVector: toHammer,
            directMoveVector: toHammer,
            jumpPressed: me.jumpCooldownTimer <= 0 && me.jumpPhase === 'grounded',
          };
        }

        // On ground: approach the single Slam Stump directly and hop straight onto it!
        if (myPlatD <= 82) {
          const toPlat = normalize(plat.x - me.pos.x, plat.y - me.pos.y);
          return {
            ...this.emptyFrame(),
            aimVector: toPlat,
            directMoveVector: toPlat,
            jumpPressed: me.jumpCooldownTimer <= 0 && me.jumpPhase === 'grounded',
          };
        }
        const approachPt = { x: plat.x, y: plat.y + 62 };
        return this.moveTowardGoal(engine, me, opp, approachPt, dt, { allowFurniture: false });
      }
    }

    // 2b. Priority 2: Smart tactical launch!
    //     Only launch when our side's lookout actually has a ready Can or canopy Springs,
    //     an ally is within fast-slam distance of the stump, and a cat actually benefits
    //     (hurt/low-energy for unstealable +40 HP canopy feast, OR ranged/dry cat grabbing high-ground springs + team shield!).
    if (me.kitchenItem || bestDist < 175) return null;
    const anyAllyOnCanopy = allies.some((a) => a.z >= canopyThreshold);
    const anyAllyWaiting = engine.seesaws.some((s) =>
      s.waitingRiderIds.some((rid) => allies.some((a) => a.id === rid))
    );
    if (anyAllyOnCanopy || anyAllyWaiting) return null;

    const groundAllies = allies.filter((a) => a.z < canopyThreshold && a.hitstunTimer <= 0);
    if (groundAllies.length === 0) return null;

    // Pick preferred seesaw (team side first, then nearest)
    const preferredSeesaw =
      engine.seesaws.find((s) => (me.team === 0 ? s.config.pivot.x < engine.arena.width * 0.5 : s.config.pivot.x >= engine.arena.width * 0.5)) ??
      engine.seesaws[0];
    if (!preferredSeesaw || preferredSeesaw.cooldown > 0.3) return null;

    const lookoutHasCan = readyCanopyCans.some((c) => dist(c.pos, preferredSeesaw.config.launchTarget) < 160);
    const lookoutHasSprings = engine.darts.some(
      (d) =>
        d.alive &&
        d.grounded &&
        d.collectible &&
        d.z >= canopyThreshold &&
        dist(d.pos, preferredSeesaw.config.launchTarget) < 160
    );
    const canopyMegaSprings = engine.darts.filter(
      (d) => d.alive && d.grounded && d.collectible && d.megaShot && d.z >= canopyThreshold
    );
    const canopyHasMegaSpring = canopyMegaSprings.length > 0;
    const northDeck = engine.arena.obstacles.find((o) => o.prop === 'treehouse-north');
    const northHasMegaSpring =
      Boolean(northDeck) &&
      canopyMegaSprings.some(
        (d) =>
          Math.hypot(
            d.pos.x - (northDeck!.x + northDeck!.w * 0.5),
            d.pos.y - (northDeck!.y + northDeck!.h * 0.5)
          ) < 150
      );

    // Quick solo climb up the North vine ladder if a glowing Mega Spring is waiting right on treehouse-north!
    if (northHasMegaSpring && me.megaShotCharges < SPRING_MAX_CARRY && bestDist > 260) {
      const ladderFrame = this.evaluateVineLadder(
        engine,
        me,
        opp,
        bestDist,
        readyCanopyCans.length + 1,
        dt,
        true
      );
      if (ladderFrame) return ladderFrame;
    }

    if (!lookoutHasCan && !lookoutHasSprings && !canopyHasMegaSpring) return null;

    // Require a teammate close enough to the slam stump so the launch executes swiftly (~1-1.5s)
    const nearestSlammerDist = Math.min(
      ...groundAllies.map((a) => dist(a.pos, preferredSeesaw.config.slamPlatformPos))
    );
    if (nearestSlammerDist > 360) return null;

    // Score each ground teammate to pick the BEST rider (prioritize hurt/low-energy cat for unstealable 40 HP heal,
    // or a ranged cat when a glowing Mega Spring or canopy springs are stocked!)
    const riderScore = (cat: PlayerState): number => {
      const hpF = cat.hp / Math.max(1, cat.maxHp);
      const enF = cat.energy / Math.max(1, cat.maxEnergy);
      const rangedBonus = cat.breed === 'hana' || cat.breed === 'didi' || cat.breed === 'milky' || cat.breed === 'momo' ? 38 : 20;
      let score = 0;
      if (lookoutHasCan) {
        if (hpF < 0.72) score += (0.72 - hpF) * 140;
        if (enF < 0.62) score += (0.62 - enF) * 90;
      }
      if (canopyHasMegaSpring && cat.megaShotCharges < SPRING_MAX_CARRY) {
        score += rangedBonus + 22;
      }
      if (lookoutHasSprings && cat.springs + cat.megaShotCharges <= 1) {
        score += rangedBonus;
      }
      score -= dist(cat.pos, preferredSeesaw.launchPos) * 0.08;
      return score;
    };

    const myScore = riderScore(me);
    // Require meaningful value (don't abandon an active full-HP brawl for nothing!)
    if (myScore < 12) return null;
    const betterRiderExists = groundAllies.some((a) => {
      const sA = riderScore(a);
      return sA > myScore + 2 || (Math.abs(sA - myScore) <= 2 && a.id < me.id);
    });
    if (betterRiderExists) return null;

    const myLaunchD = dist(me.pos, preferredSeesaw.launchPos);
    if (myLaunchD > 340) return null;

    if (myLaunchD <= 24) {
      // Stand poised on the Launch End waiting for our teammate to drop-slam the Hammer End!
      return {
        ...this.emptyFrame(),
        aimVector: normalize(opp.pos.x - me.pos.x, opp.pos.y - me.pos.y),
      };
    }
    return this.moveTowardGoal(engine, me, opp, preferredSeesaw.launchPos, dt, {
      allowFurniture: false,
    });
  }

  /** Solo canopy route: walk to a free vine ladder foot and press Jump to climb when safe. */
  private evaluateVineLadder(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    bestDist: number,
    readyCans: number,
    dt: number,
    forMegaSpring = false
  ): PlayerControlFrame | null {
    const ladders = engine.arena.treehouse?.ladders ?? [];
    if ((readyCans === 0 && !forMegaSpring) || ladders.length === 0 || me.kitchenItem || me.z > 6) return null;
    const wantsCan =
      forMegaSpring ||
      me.energy < me.maxEnergy * 0.7 ||
      (this.tier >= 1 && engine.simTime > 4);
    if (!wantsCan || bestDist < (forMegaSpring ? 260 : 300)) return null;
    const free = ladders.filter(
      (l) => !engine.players.some((o) => o.hp > 0 && o.treehouse?.climb?.ladderId === l.id)
    );
    if (free.length === 0) return null;
    const ladder = free.reduce((a, b) => (dist(me.pos, a.base) <= dist(me.pos, b.base) ? a : b));
    // Too far to make the trip safely before the enemy closes in.
    if (dist(me.pos, ladder.base) > (forMegaSpring ? Math.min(380, bestDist * 0.9) : bestDist * 0.8)) return null;
    if (dist(me.pos, ladder.base) <= TREEHOUSE.ladderReach - 8) {
      const toHang = normalize(ladder.hang.x - me.pos.x, ladder.hang.y - me.pos.y);
      return {
        ...this.emptyFrame(),
        aimVector: toHang,
        jumpPressed: me.jumpCooldownTimer <= 0 && me.jumpPhase === 'grounded',
      };
    }
    return this.moveTowardGoal(engine, me, opp, ladder.base, dt, { allowFurniture: false });
  }

  private faceAndPickUp(engine: GameEngine, me: PlayerState, prof: AiProfile): PlayerControlFrame | null {
    if (me.kitchenItem || me.itemFollowThrough > 0) return null;
    if (nearestKitchenItem(engine.arena, engine.kitchenItems, me)) {
      return { ...this.emptyFrame(), meleePressed: true };
    }
    const nearby = nearestKitchenItem(engine.arena, engine.kitchenItems, me, null);
    if (!nearby) return null;
    const target = pickupTarget(nearby);
    return this.applyHissteriaAdaptation(me, prof, {
      ...this.emptyFrame(),
      aimVector: normalize(target.x - me.pos.x, target.y - me.pos.y),
    });
  }

  private applyHissteriaAdaptation(
    me: PlayerState,
    prof: AiProfile,
    frame: PlayerControlFrame
  ): PlayerControlFrame {
    if (me.reversedTimer <= 0) return frame;
    if (this.reverseElapsed < prof.hissteriaAdaptSec) {
      return frame;
    }
    const wobble = Math.sin(this.reverseElapsed * 5.2) * prof.hissteriaWobble;
    const flip = (v: Vec2 | null | undefined): Vec2 | null | undefined => {
      if (!v) return v;
      return rotateVec({ x: -v.x, y: -v.y }, wobble);
    };
    return {
      ...frame,
      aimVector: flip(frame.aimVector) ?? null,
      directMoveVector: flip(frame.directMoveVector),
    };
  }

  /**
   * Hana steering her red dot: hook the opponent, lead them out into open floor for a run-up,
   * then whip the dot onto the nearest wall / solid furniture face in front of them (crash!).
   */
  private steerLaser(engine: GameEngine, me: PlayerState, opp: PlayerState, dt: number): PlayerControlFrame {
    const frame = this.emptyFrame();
    if (!laserBeats(me.skillTimer, me.skillDuration).live) return frame;

    // Medium+ AI: if every living enemy is currently immune / unhookable, click off early to rejoin the fight
    if (this.difficulty !== 'easy' && me.skillTimer >= 0.7) {
      const enemies = engine.players.filter((o) => o.hp > 0 && engine.areEnemies(me, o));
      const anyHookableOrHooked = enemies.some(
        (o) =>
          o.laserHookedBy === me.id ||
          (o.laserImmuneTimer <= 0.45 && !isSkillImmuneToLaser(o) && o.bunnyGrabbedBy === null)
      );
      if (enemies.length > 0 && !anyHookableOrHooked) {
        return { ...frame, jumpPressed: true };
      }
      // Prefer steering toward an actively hooked or hookable enemy instead of an immune one
      const hookedEnemy = enemies.find((o) => o.laserHookedBy === me.id);
      const hookableEnemy =
        hookedEnemy ??
        enemies
          .filter((o) => o.laserImmuneTimer <= 0.45 && !isSkillImmuneToLaser(o) && o.bunnyGrabbedBy === null)
          .sort((a, b) => dist(me.laserDot, a.pos) - dist(me.laserDot, b.pos))[0];
      if (hookableEnemy) opp = hookableEnemy;
    }

    const dot = me.laserDot;
    const hooked = opp.laserHookedBy === me.id;
    let target: Vec2;
    if (!hooked) {
      // Bring the dot into their face
      this.laserPhase = 'lure';
      this.laserPhaseTimer = 0;
      this.laserLureTarget = null;
      target = opp.pos;
    } else {
      this.laserPhaseTimer += dt;
      if (opp.laserCrashCount !== this.laserLastCrash) {
        this.laserLastCrash = opp.laserCrashCount;
        this.laserPhase = 'lure';
        this.laserPhaseTimer = 0;
        this.laserLureTarget = null;
      }
      if (this.laserPhase === 'lure') {
        if (!this.laserLureTarget || dist(dot, this.laserLureTarget) < 40) {
          this.laserLureTarget = this.pickLaserLurePoint(engine, opp);
        }
        target = this.laserLureTarget;
        if (opp.laserDazeTimer <= 0 && (opp.laserRunUp > 0.4 || this.laserPhaseTimer > 1.8)) {
          this.laserSlamTarget = this.pickLaserSlamPoint(engine, opp);
          if (this.laserSlamTarget) {
            this.laserPhase = 'slam';
            this.laserPhaseTimer = 0;
          }
        }
      } else {
        target = this.laserSlamTarget ?? opp.pos;
        if (this.laserPhaseTimer > 1.7) {
          this.laserPhase = 'lure';
          this.laserPhaseTimer = 0;
          this.laserLureTarget = null;
        }
      }
    }
    const dx = target.x - dot.x;
    const dy = target.y - dot.y;
    const d = Math.hypot(dx, dy);
    if (d > 2) {
      const mag = Math.min(1, d / 70) * (this.difficulty === 'easy' ? 0.8 : 1);
      frame.directMoveVector = { x: (dx / d) * mag, y: (dy / d) * mag };
      frame.aimVector = { x: dx / d, y: dy / d };
    } else {
      frame.directMoveVector = { x: 0, y: 0 };
    }
    // Whip it over with a flick when the slam point is far away
    if (
      this.difficulty !== 'easy' &&
      hooked &&
      this.laserPhase === 'slam' &&
      d > 150 &&
      me.laserFlickCooldown <= 0
    ) {
      frame.meleePressed = true;
    }
    return frame;
  }

  /** Open floor ~220 px from the cat, away from the closest solid obstacle, for a long run-up. */
  private pickLaserLurePoint(engine: GameEngine, opp: PlayerState): Vec2 {
    const arena = engine.arena;
    let best: Vec2 = { x: arena.width / 2, y: arena.height / 2 };
    let bestScore = -Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.rng() * 0.3;
      const cand = clampToArena(arena, {
        x: opp.pos.x + Math.cos(a) * 230,
        y: opp.pos.y + Math.sin(a) * 230,
      });
      if (engine.laserDotOnSolid(cand)) continue;
      if (!hasClearCombatLOS(arena, opp.pos, cand)) continue;
      // Prefer long straight runs toward the middle of the room
      const toCenter = -dist(cand, { x: arena.width / 2, y: arena.height / 2 }) * 0.15;
      const score = dist(cand, opp.pos) + toCenter + this.rng() * 25;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best;
  }

  /** A point just inside the face of a wall / solid furniture the cat is already running toward. */
  private pickLaserSlamPoint(engine: GameEngine, opp: PlayerState): Vec2 | null {
    const sp = Math.hypot(opp.vel.x, opp.vel.y);
    const heading = sp > 20 ? { x: opp.vel.x / sp, y: opp.vel.y / sp } : null;
    let best: Vec2 | null = null;
    let bestScore = -Infinity;
    for (const obs of engine.arena.obstacles) {
      if (obs.jumpable) continue;
      const cx = Math.max(obs.x, Math.min(obs.x + obs.w, opp.pos.x));
      const cy = Math.max(obs.y, Math.min(obs.y + obs.h, opp.pos.y));
      const dx = cx - opp.pos.x;
      const dy = cy - opp.pos.y;
      const d = Math.hypot(dx, dy);
      // Needs room for a sprint, but not a cross-room trek
      if (d < 70 || d > 360) continue;
      const dir = { x: dx / d, y: dy / d };
      const ahead = heading ? heading.x * dir.x + heading.y * dir.y : 0.5;
      const pt = { x: cx + dir.x * 12, y: cy + dir.y * 12 };
      if (!engine.laserDotOnSolid(pt)) continue;
      // The straight run there must be clear (otherwise it crashes into something else first: also fine)
      const score = ahead * 160 - Math.abs(d - 180) * 0.5 + this.rng() * 20;
      if (score > bestScore) {
        bestScore = score;
        best = pt;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Water Park Naval AI (Dock Boarding, Tandem/Solo Kayak Driving, Forward-Cone Gunnery & Fish Eating)
  // ---------------------------------------------------------------------------

  private buildWaterParkFrame(
    engine: GameEngine,
    me: PlayerState,
    opp: PlayerState,
    prof: AiProfile,
    dt: number
  ): PlayerControlFrame {
    const wpCfg = engine.arena.waterpark!;
    const wp = me.waterpark!;
    const frame = this.emptyFrame();

    // 1. On the Wooden Starting Dock -> walk to nearest boardable kayak & hop aboard!
    if (wp.kayakId === null) {
      this.dockWaitTimer = 0;
      const immediate = getNearestBoardableKayak(me, engine.kayaks, engine.players);
      if (immediate && wp.boardCooldown <= 0) {
        return { ...frame, jumpPressed: true };
      }

      const dock =
        getDockForPos(engine.arena, me.pos, 48) ??
        wpCfg.docks[me.pos.x < engine.arena.width * 0.5 ? 0 : 1];

      // Pick best boardable kayak (prefer a friendly kayak waiting with a teammate!)
      let targetBoat = engine.kayaks
        .filter((k) => canCatBoardKayak(me, k, engine.players))
        .sort((a, b) => {
          const aHasMate = a.driverId !== null || a.gunnerId !== null ? -160 : 0;
          const bHasMate = b.driverId !== null || b.gunnerId !== null ? -160 : 0;
          return (dist(me.pos, a.pos) + aHasMate) - (dist(me.pos, b.pos) + bHasMate);
        })[0];

      const edgeX = dock.side === 0 ? dock.x + dock.w - 18 : dock.x + 18;
      const goalY = targetBoat
        ? Math.max(dock.y + 24, Math.min(dock.y + dock.h - 24, targetBoat.pos.y))
        : dock.y + dock.h * 0.5;
      const dx = edgeX - me.pos.x;
      const dy = goalY - me.pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 10) {
        const dir = normalize(dx, dy);
        if (dir) {
          const s = prof.moveSpeedScale;
          return {
            ...frame,
            directMoveVector: { x: dir.x * s, y: dir.y * s },
            aimVector: dir,
          };
        }
      }
      return frame;
    }

    const kayak = engine.kayaks.find((k) => k.id === wp.kayakId);
    if (!kayak) return frame;

    const driver = kayak.driverId !== null ? engine.players[kayak.driverId] : null;
    const gunner = kayak.gunnerId !== null ? engine.players[kayak.gunnerId] : null;
    const isSolo = isSoloKayak(kayak);
    const minCrewEnergy = Math.min(
      driver && driver.hp > 0 ? driver.energy : me.energy,
      gunner && gunner.hp > 0 ? gunner.energy : me.energy
    );
    const crewNeedsEnergy = minCrewEnergy <= me.maxEnergy - 15;

    const school = engine.fishSchool;
    const schoolActive = Boolean(school && school.phase === 'active' && school.amount > 0.5);
    const inFishReach = (pos: Vec2, baseReach: number): boolean => {
      if (Math.abs(kayak.z - getWaterElevation(engine.arena, pos, engine.whirlpoolState)) > 32) return false;
      const reach = baseReach + WATERPARK.fish.pawExtraReach;
      return kayakHullClosestPoint(kayak, pos).dist <= reach || dist(me.pos, pos) <= reach;
    };
    const nearFish =
      (crewNeedsEnergy || wp.eatingFish) &&
      minCrewEnergy < me.maxEnergy - 0.5 &&
      ((schoolActive && school && inFishReach(school.pos, WATERPARK.fish.schoolEatReach)) ||
        engine.waterFish.some((f) => f.amount > 0.01 && inFishReach(f.pos, WATERPARK.fish.surfaceEatReach)));

    // Pick best living enemy (preferring enemies actively out on the lake)
    let targetEnemy: PlayerState = opp;
    let bestEnemyScore = Infinity;
    for (const cand of engine.players) {
      if (!engine.areEnemies(me, cand) || cand.hp <= 0) continue;
      const d = dist(kayak.pos, cand.pos);
      const onDockPenalty = cand.waterpark?.kayakId === null ? 160 : 0;
      const score = d + onDockPenalty;
      if (score < bestEnemyScore) {
        bestEnemyScore = score;
        targetEnemy = cand;
      }
    }
    const enemyDist = dist(kayak.pos, targetEnemy.pos);
    const enemyAngle = Math.atan2(
      targetEnemy.pos.y - kayak.pos.y,
      targetEnemy.pos.x - kayak.pos.x
    );

      const pool = wpCfg.waterfallPool;
      const whCfg = wpCfg.whirlpool;
      const whState = engine.whirlpoolState;
      const halfArc = getKayakGunHalfArc(kayak);

    // Helper: compute Water Gun aim & fire controls (used by Tandem Gunner AND Plan A Solo Captain!)
    const computeGunAction = (): {
      aimVector: Vec2;
      dartPressed: boolean;
      dartHeld: boolean;
    } => {
      const muzzle = kayakGunMuzzleWorldPos(kayak);
      const originZ = kayak.z + WATERPARK.kayak.seatZ + 14;
      let aimTargetPos: Vec2 | null = null;
      let aimTargetVel: Vec2 = { x: 0, y: 0 };
      let targetDist = Infinity;
      let isEnemyTarget = false;

      // Difficult AI trick-shot: detonate a Sea Mine right next to an enemy kayak!
      if (prof.trickBombEnabled) {
        for (const b of engine.bombs) {
          const bz = getWaterElevation(engine.arena, b.pos, whState);
          const dMine = dist(muzzle, b.pos);
          if (dMine > WATERPARK.gun.power.range) continue;
          const angM = Math.atan2(b.pos.y - muzzle.y, b.pos.x - muzzle.x);
          if (!isAngleInGunArc(kayak.angle, angM, -0.05, halfArc)) continue;
          if (waterParkShotBlocked(engine.arena, muzzle, b.pos, originZ, bz + 10, whState?.ducks)) continue;
          const hurtsEnemy = engine.players.some(
            (e) =>
              engine.areEnemies(me, e) &&
              e.hp > 0 &&
              dist(e.pos, b.pos) <= engine.config.bombBlastRadius + 44
          );
          if (hurtsEnemy) {
            aimTargetPos = b.pos;
            targetDist = dMine;
            isEnemyTarget = true;
            break;
          }
        }
      }

      if (!aimTargetPos) {
        let bestScore = Infinity;
        for (const cand of engine.players) {
          if (!engine.areEnemies(me, cand) || cand.hp <= 0) continue;
          let pt = cand.pos;
          if (prof.leadFactor > 0.25 && cand.waterpark && cand.waterpark.kayakId !== null) {
            const enemyBoat = engine.kayaks.find((k) => k.id === cand.waterpark!.kayakId);
            if (enemyBoat) {
              const offset = this.strafeSign * 24;
              pt = {
                x: enemyBoat.pos.x + Math.cos(enemyBoat.angle) * offset,
                y: enemyBoat.pos.y + Math.sin(enemyBoat.angle) * offset,
              };
            }
          }
          const d = dist(muzzle, pt);
          if (d > WATERPARK.gun.power.range + 40) continue;
          const ang = Math.atan2(pt.y - muzzle.y, pt.x - muzzle.x);
          if (!isAngleInGunArc(kayak.angle, ang, -0.02, halfArc)) continue;
          if (waterParkShotBlocked(engine.arena, muzzle, pt, originZ, cand.z + 10, whState?.ducks)) continue;
          if (d < bestScore) {
            bestScore = d;
            aimTargetPos = pt;
            aimTargetVel = cand.vel;
            targetDist = d;
            isEnemyTarget = true;
          }
        }
      }

      if (!aimTargetPos && prof.seekBoxesAndProps) {
        for (const bx of engine.boxes) {
          const bxz = getWaterElevation(engine.arena, bx.pos, whState);
          const d = dist(muzzle, bx.pos);
          if (d > WATERPARK.gun.range) continue;
          const ang = Math.atan2(bx.pos.y - muzzle.y, bx.pos.x - muzzle.x);
          if (!isAngleInGunArc(kayak.angle, ang, -0.04, halfArc)) continue;
          if (waterParkShotBlocked(engine.arena, muzzle, bx.pos, originZ, bxz + 10, whState?.ducks)) continue;
          aimTargetPos = bx.pos;
          targetDist = d;
          break;
        }
      }

      const charge = waterParkGunCharge(me, kayak);
      if (!aimTargetPos) {
        const clampedRel =
          halfArc >= Math.PI - 1e-4
            ? wpNormalizeAngle(enemyAngle - kayak.angle)
            : Math.max(-halfArc, Math.min(halfArc, wpNormalizeAngle(enemyAngle - kayak.angle)));
        const waitAng = kayak.angle + clampedRel;
        return {
          aimVector: { x: Math.cos(waitAng), y: Math.sin(waitAng) },
          dartPressed: false,
          dartHeld: false,
        };
      }

      const projSpeed = charge > 0.35 ? WATERPARK.gun.power.speed : WATERPARK.gun.speed;
      const leadT = Math.min(0.55, (targetDist / projSpeed) * prof.leadFactor);
      const predX = aimTargetPos.x + aimTargetVel.x * leadT;
      const predY = aimTargetPos.y + aimTargetVel.y * leadT;
      const aimAng = Math.atan2(predY - muzzle.y, predX - muzzle.x) + this.aimNoiseAngle * 0.65;
      const aimVec = { x: Math.cos(aimAng), y: Math.sin(aimAng) };

      const relGunErr = Math.abs(wpNormalizeAngle(aimAng - (kayak.angle + kayak.gunRelAngle)));
      const aligned = relGunErr < (isSolo ? 0.36 : 0.24);

      const wantsPower =
        isEnemyTarget &&
        (kayak.gunWater >= WATERPARK.gun.power.cost || me.megaShotCharges > 0) &&
        (wp.gunHoldTime > 0 ||
          (targetDist > 260 && aligned && this.springHesitationTimer <= 0 && prof.leadFactor > 0.2));

      if (wantsPower) {
        if (charge >= 1 && aligned) {
          this.springHesitationTimer = this.randRange(prof.springPauseMin * 0.55, prof.springPauseMax * 0.65);
          return { aimVector: aimVec, dartPressed: false, dartHeld: false };
        }
        return { aimVector: aimVec, dartPressed: false, dartHeld: true };
      }

      const fireNow =
        aligned && (kayak.gunWater >= 1 || me.megaShotCharges > 0) && this.springHesitationTimer <= 0;
      if (fireNow) {
        this.springHesitationTimer = this.randRange(prof.springPauseMin * 0.4, prof.springPauseMax * 0.5);
      }
      return { aimVector: aimVec, dartPressed: fireNow, dartHeld: false };
    };

    // 2. DRIVER OR SOLO CAPTAIN (8-way intuitive steering + ramp/waterfall navigation + simultaneous Solo firing!)
    if (isSolo || wp.seat === 'driver') {
      // Cooperative dock wait: if at home dock with an empty Gunner seat and a living teammate on dock, wait up to 2.0s!
      const homeDock = wpCfg.docks[kayak.homeSide];
      const dockMateWaiting =
        kayak.gunnerId === null &&
        dist(kayak.pos, kayak.homePos) < 120 &&
        engine.players.some(
          (t) =>
            t.id !== me.id &&
            t.hp > 0 &&
            t.team !== null &&
            t.team === me.team &&
            t.waterpark?.kayakId === null &&
            isOnDock(homeDock, t.pos, 32)
        );
      if (dockMateWaiting && this.dockWaitTimer < 2.0) {
        this.dockWaitTimer += dt;
        return { ...frame };
      }

      const oobNow = outsideArena(engine.arena, kayak.pos, 26);

      // Find nearest available Fish School or Surface Fish when boat needs energy
      let foodGoal: Vec2 | null = null;
      const wantsFish = minCrewEnergy < prof.eatEnergyThreshold + 12;
      if (wantsFish) {
        let bestD = Infinity;
        if (schoolActive && school) {
          bestD = dist(kayak.pos, school.pos) - 65;
          foodGoal = school.pos;
        }
        for (const f of engine.waterFish) {
          const d = dist(kayak.pos, f.pos);
          if (d < bestD) {
            bestD = d;
            foodGoal = f.pos;
          }
        }
      }

      // Check for nearby floating Supply Crate (prioritizing high-stakes Tier 2 / Tier 3 Whirlpool Blind Boxes!)
      let crateGoal: Vec2 | null = null;
      if (!oobNow && !foodGoal && prof.seekBoxesAndProps && engine.boxes.length > 0) {
        let bestCd = whCfg ? 520 : 310;
        for (const bx of engine.boxes) {
          const tier = bx.rewardTier ?? 1;
          const tierBonus = tier === 3 ? (whState?.warningActive ? 280 : 190) : tier === 2 ? 110 : 0;
          const score = dist(kayak.pos, bx.pos) - tierBonus;
          if (score < bestCd) {
            bestCd = score;
            crateGoal = bx.pos;
          }
        }
      }

      // Choose primary tactical goal (kite/orbit enemy, ride rapids to refill water, climb waterfall for high ground!)
      let goal: Vec2;
      if (oobNow) {
        goal = { x: engine.arena.width * 0.5, y: engine.arena.height * 0.5 };
      } else if (foodGoal) {
        goal = foodGoal;
      } else if (crateGoal) {
        goal = crateGoal;
      } else if (kayak.gunWater <= 1 && whCfg && whState) {
        // Low water on Whirlpool Park: carve smoothly along the mid-ring orbit with the current to supercharge the pump!
        const curAng = Math.atan2(kayak.pos.y - whCfg.center.y, kayak.pos.x - whCfg.center.x);
        const leadAng = curAng + whState.direction * 0.58;
        const orbR = whCfg.midRadius + 55;
        goal = {
          x: whCfg.center.x + Math.cos(leadAng) * orbR,
          y: whCfg.center.y + Math.sin(leadAng) * orbR,
        };
      } else if (kayak.gunWater <= 1 && kayak.z < 20 && wpCfg.rapids.length > 0) {
        // Low water: carve into the nearest express rapid to supercharge the pump!
        const nearestRapid = wpCfg.rapids[kayak.pos.y < engine.arena.height * 0.78 ? 0 : 1] ?? wpCfg.rapids[0];
        goal = {
          x: nearestRapid.x + nearestRapid.w * (nearestRapid.dirX > 0 ? 0.72 : 0.28),
          y: nearestRapid.y + nearestRapid.h * 0.5,
        };
      } else if (enemyDist < 235) {
        // Smooth circular kiting orbit!
        const orbitAng = enemyAngle + this.strafeSign * 1.12;
        goal = {
          x: kayak.pos.x + Math.cos(orbitAng) * 240,
          y: kayak.pos.y + Math.sin(orbitAng) * 240,
        };
      } else if (enemyDist > 360) {
        goal = targetEnemy.pos;
      } else {
        // Mid-range strafing weave to dodge shots & keep water intake pumping!
        const weaveAng = enemyAngle + this.strafeSign * 0.78;
        goal = {
          x: kayak.pos.x + Math.cos(weaveAng) * 220,
          y: kayak.pos.y + Math.sin(weaveAng) * 220,
        };
      }

      // Waterfall Ramp Routing: if our goal sits on the Upper Waterfall Pool while we're in the lower lagoon,
      // route smoothly through the nearest Anti-Gravity Upward Rapid Ramp!
      const goalZ = getWaterElevation(engine.arena, goal, whState);
      if (pool && wpCfg.ramps.length >= 2) {
        if (goalZ >= pool.elevation * 0.55 && kayak.z < pool.elevation * 0.52 && !kayak.onRamp) {
          const leftRamp = wpCfg.ramps[0];
          const rightRamp = wpCfg.ramps[1];
          const leftEntry = { x: leftRamp.x - 40, y: leftRamp.y + leftRamp.h * 0.5 };
          const rightEntry = { x: rightRamp.x + rightRamp.w + 40, y: rightRamp.y + rightRamp.h * 0.5 };
          const useLeft = dist(kayak.pos, leftEntry) <= dist(kayak.pos, rightEntry);
          const ramp = useLeft ? leftRamp : rightRamp;
          const entry = useLeft ? leftEntry : rightEntry;
          if (dist(kayak.pos, entry) > 75) {
            goal = entry;
          } else {
            goal = { x: pool.x + pool.w * 0.5, y: ramp.y + ramp.h * 0.5 };
          }
        } else if (kayak.onRamp) {
          // Already inside an anti-gravity upward rapid ramp -> steer straight up into the upper pool!
          goal = { x: pool.x + pool.w * 0.5, y: pool.y + pool.h * 0.5 };
        }
      }

      let desX = goal.x - kayak.pos.x;
      let desY = goal.y - kayak.pos.y;
      const desLen = Math.hypot(desX, desY) || 1;
      desX /= desLen;
      desY /= desLen;

      // Smooth repulsion from sea mines, breakwaters, buoys, docks, orbiting ducks, whirlpool eye & outer buoy lines!
      let repX = 0;
      let repY = 0;
      let vortexEscapeUrgent = false;
      for (const b of engine.bombs) {
        if (Math.abs(getWaterElevation(engine.arena, b.pos, whState) - kayak.z) > 30) continue;
        const dx = kayak.pos.x - b.pos.x;
        const dy = kayak.pos.y - b.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 1 && d < 150) {
          const w = ((150 - d) / 150) * 2.4;
          repX += (dx / d) * w;
          repY += (dy / d) * w;
        }
      }
      for (const obs of engine.arena.obstacles) {
        if (!obs.prop || obs.jumpable) continue;
        if (obs.shape === 'ellipse') {
          const ocx = obs.x + obs.w * 0.5;
          const ocy = obs.y + obs.h * 0.5;
          const rad = obs.w * 0.5 + 84;
          const dx = kayak.pos.x - ocx;
          const dy = kayak.pos.y - ocy;
          const d = Math.hypot(dx, dy);
          if (d > 1 && d < rad) {
            const w = ((rad - d) / rad) * 1.9;
            const nx = dx / d;
            const ny = dy / d;
            repX += (nx - ny * this.strafeSign * 0.55) * w;
            repY += (ny + nx * this.strafeSign * 0.55) * w;
          }
        } else {
          const closestX = Math.max(obs.x, Math.min(kayak.pos.x, obs.x + obs.w));
          const closestY = Math.max(obs.y, Math.min(kayak.pos.y, obs.y + obs.h));
          const dx = kayak.pos.x - closestX;
          const dy = kayak.pos.y - closestY;
          const d = Math.hypot(dx, dy);
          const marginWall = 88;
          if (d > 1 && d < marginWall) {
            const w = ((marginWall - d) / marginWall) * 2.0;
            const nx = dx / d;
            const ny = dy / d;
            repX += (nx - ny * this.strafeSign * 0.65) * w;
            repY += (ny + nx * this.strafeSign * 0.65) * w;
          }
        }
      }
      // Whirlpool Eye Avoidance & Orbiting Giant Rubber Duck Weaving!
      if (whCfg && whState) {
        const dxC = kayak.pos.x - whCfg.center.x;
        const dyC = kayak.pos.y - whCfg.center.y;
        const dC = Math.hypot(dxC, dyC);
        const dangerR = whCfg.eyeRadius + 115;
        if (dC > 1 && dC < dangerR && whState.flowStrength > 0.25) {
          const w = ((dangerR - dC) / dangerR) * (2.8 + whState.flowStrength * 1.4);
          const rx = dxC / dC;
          const ry = dyC / dC;
          // Blend outward + flow-aligned tangential peel so AI slingshots cleanly out of the throat!
          const tx = -ry * whState.direction;
          const ty = rx * whState.direction;
          repX += (rx * 0.85 + tx * 0.52) * w;
          repY += (ry * 0.85 + ty * 0.52) * w;
          if (dC < whCfg.eyeRadius + 55 && kayak.vortexImmunityTimer <= 0) {
            vortexEscapeUrgent = true;
          }
        }
        for (const dk of whState.ducks) {
          // Predict duck position slightly ahead along its orbital arc
          const predAng = dk.orbitAngle + whCfg.duckAngularSpeed * whState.flowSigned * 0.35;
          const px = whCfg.center.x + Math.cos(predAng) * dk.orbitRadius;
          const py = whCfg.center.y + Math.sin(predAng) * dk.orbitRadius;
          const rad = dk.radius + 88;
          const dx = kayak.pos.x - px;
          const dy = kayak.pos.y - py;
          const d = Math.hypot(dx, dy);
          if (d > 1 && d < rad) {
            const w = ((rad - d) / rad) * 2.1;
            const nx = dx / d;
            const ny = dy / d;
            repX += (nx - ny * this.strafeSign * 0.55) * w;
            repY += (ny + nx * this.strafeSign * 0.55) * w;
          }
        }
      }
      // Low boat repulsion from the one-way waterfall cliff face so AI doesn't bump head-first into the waterfall!
      if (pool && kayak.z < pool.elevation * 0.5 && !kayak.onRamp) {
        const cx = Math.max(pool.x, Math.min(kayak.pos.x, pool.x + pool.w));
        const cy = Math.max(pool.y, Math.min(kayak.pos.y, pool.dropEdgeY));
        const dx = kayak.pos.x - cx;
        const dy = kayak.pos.y - cy;
        const d = Math.hypot(dx, dy);
        if (d > 1 && d < 85) {
          const w = ((85 - d) / 85) * 1.9;
          repX += (dx / d) * w;
          repY += (dy / d) * w;
        }
      }
      for (const dock of wpCfg.docks) {
        const cx = Math.max(dock.x, Math.min(kayak.pos.x, dock.x + dock.w));
        const cy = Math.max(dock.y, Math.min(kayak.pos.y, dock.y + dock.h));
        const dx = kayak.pos.x - cx;
        const dy = kayak.pos.y - cy;
        const d = Math.hypot(dx, dy);
        if (d > 1 && d < 78) {
          const w = ((78 - d) / 78) * 1.6;
          repX += (dx / d) * w;
          repY += (dy / d) * w;
        }
      }
      const bnd = getWaterParkBuoyBounds(engine.arena);
      const margin = 78;
      if (kayak.pos.x < bnd.minX + margin) repX += ((bnd.minX + margin - kayak.pos.x) / margin) * 2.1;
      if (kayak.pos.x > bnd.maxX - margin) repX -= ((kayak.pos.x - (bnd.maxX - margin)) / margin) * 2.1;
      if (kayak.pos.y < bnd.minY + margin) repY += ((bnd.minY + margin - kayak.pos.y) / margin) * 2.1;
      if (kayak.pos.y > bnd.maxY - margin) repY -= ((kayak.pos.y - (bnd.maxY - margin)) / margin) * 2.1;

      const combX = desX + repX;
      const combY = desY + repY;
      const combLen = Math.hypot(combX, combY) || 1;
      const sp = prof.moveSpeedScale;
      const moveVec = { x: (combX / combLen) * sp, y: (combY / combLen) * sp };

      const shouldDash =
        me.dashCooldownTimer <= 0 &&
        this.dashPaceTimer <= 0 &&
        me.energy > 35 &&
        (vortexEscapeUrgent || (me.energy > 55 && desLen > 210 && Math.hypot(repX, repY) < 0.4));

      // Close-range Paddle Bash when a rival boat or mine is hugging our hull!
      const closeMine = engine.bombs.some(
        (b) =>
          Math.abs(getWaterElevation(engine.arena, b.pos) - kayak.z) <= 30 &&
          kayakHullClosestPoint(kayak, b.pos).dist < WATERPARK.kayak.paddleBashRadius + 24
      );
      const closeThreat =
        enemyDist < WATERPARK.kayak.paddleBashRadius - 8 ||
        engine.bombs.some((b) => kayakHullClosestPoint(kayak, b.pos).dist < WATERPARK.kayak.paddleBashRadius);
      const bashNow = me.meleeCooldownTimer <= 0 && closeThreat;

      // Manual Healing Pack grooming when injured and safely clear of threats
      const wantsManualHeal =
        !oobNow &&
        !kayak.onRamp &&
        !nearFish &&
        !closeMine &&
        me.hurtFlashTimer <= 0.04 &&
        me.healPackRemaining > 1 &&
        (me.isHealing
          ? me.hp < me.maxHp - 0.5 && enemyDist > 260
          : me.hp < me.maxHp * 0.85 && enemyDist > 340);
      if (wantsManualHeal) {
        return { ...frame, meleeHeld: true };
      }

      // Manual Hold-Paw Fish Eating when in reach and no immediate danger
      if (nearFish && !oobNow && !closeThreat) {
        return {
          ...frame,
          directMoveVector: null,
          meleeHeld: true,
        };
      }

      if (isSolo) {
        const gunAct = computeGunAction();
        return {
          ...frame,
          directMoveVector: moveVec,
          aimVector: gunAct.aimVector,
          dartPressed: gunAct.dartPressed,
          dartHeld: gunAct.dartHeld,
          dashPressed: shouldDash,
          meleePressed: bashNow,
          meleeHeld: false,
        };
      }

      return {
        ...frame,
        directMoveVector: moveVec,
        dashPressed: shouldDash,
        meleePressed: bashNow,
        meleeHeld: false,
      };
    }

    // 3. TANDEM GUNNER: Manual Hold-Paw Healing / Fish Eating when safe, otherwise 360° swivel turret combat!
    const gunnerWantsHeal =
      !nearFish &&
      me.hurtFlashTimer <= 0.04 &&
      me.healPackRemaining > 1 &&
      (me.isHealing
        ? me.hp < me.maxHp - 0.5 && enemyDist > 240
        : me.hp < me.maxHp * 0.85 && enemyDist > 320);
    if (gunnerWantsHeal || nearFish) {
      return {
        ...frame,
        meleeHeld: true,
      };
    }

    const gunAct = computeGunAction();
    return {
      ...frame,
      aimVector: gunAct.aimVector,
      dartPressed: gunAct.dartPressed,
      dartHeld: gunAct.dartHeld,
      meleeHeld: false,
    };
  }

  private emptyFrame(): PlayerControlFrame {
    return {
      aimVector: null,
      directMoveVector: null,
      moveTaps: 0,
      brakeTaps: 0,
      dashPressed: false,
      jumpPressed: false,
      meleePressed: false,
      meleeHeld: false,
      dartPressed: false,
      dartHeld: false,
    };
  }
}
