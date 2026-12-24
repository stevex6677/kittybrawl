import type { ArenaMap, PlayerState, SpaceHeaterEntity, Vec2 } from '../types';

export interface SnowBackyardArenaConfig {
  /** World-Y depth of the north covered wooden porch (dry, no cold drain). */
  deckDepth: number;
  /** Width of each shoveled West & East side terrace measured inward from WALL_THICKNESS. */
  sideDeckWidth: number;
  /** World-Y bottom edge of the West & East side terraces (aligned with solid side fences). */
  sideDeckBottom: number;
  /** World-space center of the outdoor BBQ grill's warm melted-stone hearth. */
  grillHeatPos: Vec2;
  /** Radius of the BBQ grill's warm heat aura (safe from cold drain). */
  heatRadius: number;
}

export interface SnowBackyardPlayerState {
  /** True when paws are standing directly on ground snow (cold + can pack snowballs). */
  onSnow: boolean;
  /** True when inside the outdoor BBQ grill's warm heat circle. */
  nearGrill: boolean;
  /** Continuous seconds spent on ground snow (builds toward frost tiers 1..3; decays when warming up). */
  coldExposure: number;
  /** Frost tier 0..3 (mirrors Bathroom's 3 wetness layers; increases cold HP drain & slows movement). */
  frostLevel: number;
  /** True once `coldExposure >= graceTime` and HP is actively draining from the cold on snow. */
  chilled: boolean;
  /** Continuous timer for subtle shivering / frost particle emission. */
  frostParticleTimer: number;
  /** Brief timer for cozy warm-up steam puffs after returning from the snow to dry/warm ground. */
  warmSteamTimer: number;
  /** True while actively holding Spring (neutral stick) on snow to pack snowballs. */
  packing: boolean;
  /** 0..1 progress toward the next handcrafted snowball. */
  packProgress: number;
  /** Continuous phase driving the crouching paw-scooping animation while packing. */
  packPhase: number;
  /** Particle cadence timer while scooping snow. */
  packParticleTimer: number;
  /** Sound cadence timer for crunchy snow-scoop audio while packing. */
  packSoundTimer: number;
  /** Last enemy player ID who damaged/knocked this cat (for freeze-KO kill credit). */
  lastAttackerId: number;
  /** Seconds remaining for `lastAttackerId` freeze-KO attribution. */
  lastAttackerTimer: number;
  /** Attacker ID credited if snow cold caused the KO. */
  killedBy?: number;
}

export const SNOW_BACKYARD = {
  /** Players start empty-handed and step into the snow to manually pack snowballs. */
  snowballStart: 0,
  /** Maximum carried snowballs (increased to 5 so players can enjoy throwing snowballs!). */
  snowballMax: 5,
  /** Warm buffer (s) on snow before Tier 1 frost begins (allows quick crossings). */
  graceTime: 1.0,
  /** Continuous exposure thresholds (s) for Frost Tier 1, Tier 2, and Tier 3. */
  tierThresholds: [1.0, 2.5, 4.5] as readonly [number, number, number],
  /** Cap on stored cold exposure (s) so warming up from Tier 3 feels brisk on dry decks/grill. */
  maxExposure: 5.5,
  /** Continuous HP loss per second (fraction of maxHp) at Frost Tier 0..3 while standing on snow. */
  tierDamageRate: [0, 0.015, 0.03, 0.048] as readonly [number, number, number, number],
  /** Move & dash speed multiplier at Frost Tier 0..3 (melee CD unchanged). */
  tierSpeedScale: [1, 0.92, 0.82, 0.7] as readonly [number, number, number, number],
  /** Outgoing melee damage multiplier at Frost Tier 0..3 (Tier 2 -12%, Tier 3 -25%; melee CD unchanged). */
  tierMeleeScale: [1, 1, 0.88, 0.75] as readonly [number, number, number, number],
  /** Legacy reference (Tier 2 rate) kept for backward compatibility with older tooling. */
  coldDamageRate: 0.03,
  /** Exposure build multiplier while standing on snow inside a friendly Didi Space Heater (slows frost ~2.2x instead of full immunity). */
  heaterColdScale: 0.45,
  /** How fast cold exposure decays per second once back on dry wood / BBQ warmth. */
  warmupRate: 1.35,
  /** Seconds of holding Spring (neutral stick) on snow to craft 1 snowball. */
  packInterval: 0.45,
  /** Max elevation (world units) considered touching ground snow (dry wooden furniture z > 5 is safe before blizzard). */
  snowFloorZ: 5,
  /** Seconds into a match when the blizzard begins expanding snow across decks/furniture and shrinking BBQ warmth. */
  blizzardStartSec: 30,
  /** Seconds into a match when the blizzard reaches 100% full-arena coverage (including all high ground) and BBQ warmth fades to 0. */
  blizzardFullSec: 90,
  /** Height band (world units) swept by rising snow cover from 30s -> 90s (covers all stumps 32, benches 34, picnic table 42). */
  blizzardMaxHeight: 50,
  /** Attribution window (s) so knocking an enemy into snow credits the freeze KO. */
  hitCreditWindow: 4.0,
  /** AI snow-crafting & warmth thresholds. */
  aiTargetSnowballs: 3,
  aiWarmupHpFrac: 0.52,
} as const;

export function frostLevelForExposure(coldExposure: number): number {
  const [t1, t2, t3] = SNOW_BACKYARD.tierThresholds;
  if (coldExposure >= t3) return 3;
  if (coldExposure >= t2) return 2;
  if (coldExposure >= t1) return 1;
  return 0;
}

export function snowBackyardState(): SnowBackyardPlayerState {
  return {
    onSnow: false,
    nearGrill: false,
    coldExposure: 0,
    frostLevel: 0,
    chilled: false,
    frostParticleTimer: 0,
    warmSteamTimer: 0,
    packing: false,
    packProgress: 0,
    packPhase: 0,
    packParticleTimer: 0,
    packSoundTimer: 0,
    lastAttackerId: -1,
    lastAttackerTimer: 0,
    killedBy: undefined,
  };
}

/** 0..1 blizzard intensity: 0 for t <= 30s, rises linearly to 1 at t >= 90s. */
export function snowBlizzardProgress(simTime = 0): number {
  const span = Math.max(1, SNOW_BACKYARD.blizzardFullSec - SNOW_BACKYARD.blizzardStartSec);
  return Math.max(0, Math.min(1, (simTime - SNOW_BACKYARD.blizzardStartSec) / span));
}

/** Current effective BBQ grill warm-circle radius (shrinks linearly from full heatRadius at 30s to 0 at 90s). */
export function effectiveSnowGrillRadius(arena: ArenaMap, simTime = 0): number {
  const sb = arena.snowBackyard;
  if (!sb) return 0;
  return Math.max(0, sb.heatRadius * (1 - snowBlizzardProgress(simTime)));
}

/** True if `(pos.x, pos.y)` lies on the dry covered north porch or either shoveled side terrace (shrinks from 30s -> 90s). */
export function isOnSnowBackyardDeck(arena: ArenaMap, pos: Vec2, simTime = 0): boolean {
  const sb = arena.snowBackyard;
  if (!sb) return false;
  const u = snowBlizzardProgress(simTime);
  if (u >= 1) return false;
  const dryScale = 1 - u;
  if (pos.y <= sb.deckDepth * dryScale) return true;
  if (pos.y <= sb.sideDeckBottom * dryScale) {
    const sideW = sb.sideDeckWidth * dryScale;
    const leftEdge = 28 + sideW;
    const rightEdge = arena.width - 28 - sideW;
    if (pos.x <= leftEdge || pos.x >= rightEdge) return true;
  }
  return false;
}

/** True if `(pos.x, pos.y)` lies inside the outdoor BBQ grill's warm melted-stone heat circle (shrinks to 0 at 90s). */
export function isNearSnowGrill(arena: ArenaMap, pos: Vec2, simTime = 0): boolean {
  const sb = arena.snowBackyard;
  if (!sb) return false;
  const r = effectiveSnowGrillRadius(arena, simTime);
  if (r <= 0.5) return false;
  return Math.hypot(pos.x - sb.grillHeatPos.x, pos.y - sb.grillHeatPos.y) <= r;
}

/**
 * True if `(pos.x, pos.y)` is a snowy floor spot (outside the shrinking dry decks and outside
 * the shrinking BBQ grill warm circle). Used for cold checks and packing snowballs.
 */
export function isSnowFloorAt(arena: ArenaMap, pos: Vec2, simTime = 0): boolean {
  if (!arena.snowBackyard) return false;
  return !isOnSnowBackyardDeck(arena, pos, simTime) && !isNearSnowGrill(arena, pos, simTime);
}

/**
 * True when a cat is exposed to snow cold:
 * - For t <= 30s: dry wooden decks, BBQ heat circle, and elevated wooden furniture (`z > 5`) stay safe.
 * - From 30s -> 90s: dry decks and BBQ warmth shrink linearly to 0 while blizzard snow climbs up elevated furniture;
 *   at 90s the entire arena (including all high ground) is snow-covered.
 */
export function isCatOnSnow(arena: ArenaMap, p: PlayerState, simTime = 0): boolean {
  if (!arena.snowBackyard) return false;
  if (p.jumpPhase === 'airborne') return false;
  const u = snowBlizzardProgress(simTime);
  if (u >= 0.999) return true;
  const maxSnowZ = SNOW_BACKYARD.snowFloorZ + u * SNOW_BACKYARD.blizzardMaxHeight;
  if (p.z > maxSnowZ || p.groundZ > maxSnowZ) return false;
  return isSnowFloorAt(arena, p.pos, simTime);
}

/** True if Didi's friendly Space Heater is actively warming this cat in the snow. */
function isWarmedBySpaceHeater(
  p: PlayerState,
  players: PlayerState[],
  heaters: SpaceHeaterEntity[]
): boolean {
  for (const h of heaters) {
    const owner = players[h.ownerId];
    if (!owner) continue;
    const friendly =
      owner.id === p.id || (p.team !== null && owner.team === p.team);
    if (!friendly) continue;
    if (Math.hypot(p.pos.x - h.pos.x, p.pos.y - h.pos.y) <= h.radius) {
      return true;
    }
  }
  return false;
}

export interface SnowBackyardStepCallbacks {
  damageCold: (victim: PlayerState, source: PlayerState | undefined, amount: number) => void;
  onColdParticle?: (cat: PlayerState) => void;
  onWarmSteam?: (cat: PlayerState) => void;
}

/**
 * Updates per-cat snow cold exposure, HP drain, and warm-up recovery on Snowy Backyard.
 */
export function updateSnowBackyard(
  arena: ArenaMap,
  players: PlayerState[],
  spaceHeaters: SpaceHeaterEntity[],
  dt: number,
  cb: SnowBackyardStepCallbacks,
  simTime = 0
): void {
  if (!arena.snowBackyard) return;

  for (const p of players) {
    const sb = p.snowBackyard;
    if (!sb) continue;

    if (p.hp <= 0) {
      sb.onSnow = false;
      sb.nearGrill = false;
      sb.frostLevel = 0;
      sb.chilled = false;
      sb.coldExposure = 0;
      sb.packing = false;
      sb.packProgress = 0;
      sb.warmSteamTimer = 0;
      continue;
    }

    sb.lastAttackerTimer = Math.max(0, sb.lastAttackerTimer - dt);
    if (sb.lastAttackerTimer <= 0) sb.lastAttackerId = -1;

    sb.nearGrill = isNearSnowGrill(arena, p.pos, simTime) && p.z < 55;
    sb.onSnow = isCatOnSnow(arena, p, simTime);

    const heaterWarm = isWarmedBySpaceHeater(p, players, spaceHeaters);
    // Standing on ground snow always accumulates cold (Didi's Space Heater slows it to 0.45x instead of full immunity).
    const coldExposed = sb.onSnow && !p.tunnelState && p.skillActive !== 'roomba-ride';

    if (coldExposed) {
      sb.warmSteamTimer = 0;
      const buildRate = heaterWarm ? SNOW_BACKYARD.heaterColdScale : 1;
      sb.coldExposure = Math.min(SNOW_BACKYARD.maxExposure, sb.coldExposure + dt * buildRate);
      sb.frostLevel = frostLevelForExposure(sb.coldExposure);
      sb.chilled = sb.frostLevel > 0;
      if (sb.frostLevel > 0) {
        const source = sb.lastAttackerId >= 0 ? players[sb.lastAttackerId] : undefined;
        const rate = SNOW_BACKYARD.tierDamageRate[sb.frostLevel] ?? 0;
        const dmg = p.maxHp * rate * dt;
        cb.damageCold(p, source, dmg);
        sb.frostParticleTimer -= dt;
        if (sb.frostParticleTimer <= 0) {
          sb.frostParticleTimer = sb.frostLevel >= 3 ? 0.14 : sb.frostLevel === 2 ? 0.2 : 0.28;
          cb.onColdParticle?.(p);
        }
      }
    } else {
      const wasChilled = sb.chilled || sb.coldExposure > 0.45;
      sb.chilled = false;
      if (sb.coldExposure > 0) {
        const rate = sb.nearGrill || heaterWarm ? SNOW_BACKYARD.warmupRate * 1.6 : SNOW_BACKYARD.warmupRate;
        sb.coldExposure = Math.max(0, sb.coldExposure - rate * dt);
        if (wasChilled && sb.warmSteamTimer <= 0 && (sb.nearGrill || heaterWarm || isOnSnowBackyardDeck(arena, p.pos, simTime))) {
          sb.warmSteamTimer = 0.42;
          cb.onWarmSteam?.(p);
        }
      }
      sb.frostLevel = frostLevelForExposure(sb.coldExposure);
      sb.warmSteamTimer = Math.max(0, sb.warmSteamTimer - dt);
      sb.frostParticleTimer = 0;
    }
  }
}

/** Helper returning the nearest dry/warm safe refuge point for AI pathing on Snowy Backyard. */
export function nearestSnowSafeSpot(arena: ArenaMap, pos: Vec2): Vec2 {
  const sb = arena.snowBackyard;
  if (!sb) return { ...pos };
  const candidates: Vec2[] = [
    // Central BBQ warm hearth (stand slightly south/side of grill body)
    {
      x: sb.grillHeatPos.x + (pos.x < sb.grillHeatPos.x ? -68 : 68),
      y: sb.grillHeatPos.y + 10,
    },
    // North covered wooden deck
    {
      x: Math.max(150, Math.min(arena.width - 150, pos.x)),
      y: Math.max(118, sb.deckDepth - 36),
    },
    // West shoveled side terrace
    {
      x: 28 + sb.sideDeckWidth * 0.55,
      y: Math.max(sb.deckDepth + 36, Math.min(sb.sideDeckBottom - 40, pos.y)),
    },
    // East shoveled side terrace
    {
      x: arena.width - 28 - sb.sideDeckWidth * 0.55,
      y: Math.max(sb.deckDepth + 36, Math.min(sb.sideDeckBottom - 40, pos.y)),
    },
  ];
  let best = candidates[0];
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - pos.x, c.y - pos.y);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}
