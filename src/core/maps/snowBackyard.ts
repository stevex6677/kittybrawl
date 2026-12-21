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
  /** Seconds spent continuously on ground snow without warmth protection (grace builds to `graceTime`). */
  coldExposure: number;
  /** True once `coldExposure >= graceTime` and HP is actively draining from the cold. */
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
  /** Warm buffer (s) on snow before cold HP drain begins (allows quick dashes/crossings). */
  graceTime: 1.0,
  /** Continuous HP loss per second (fraction of maxHp) while exposed to snow past graceTime. */
  coldDamageRate: 0.025,
  /** How fast cold exposure decays per second once back on dry wood / BBQ warmth. */
  warmupRate: 1.35,
  /** Seconds of holding Spring (neutral stick) on snow to craft 1 snowball. */
  packInterval: 0.55,
  /** Max elevation (world units) considered touching ground snow (dry wooden furniture z > 5 is safe). */
  snowFloorZ: 5,
  /** Attribution window (s) so knocking an enemy into snow credits the freeze KO. */
  hitCreditWindow: 4.0,
  /** AI snow-crafting & warmth thresholds. */
  aiTargetSnowballs: 3,
  aiWarmupHpFrac: 0.52,
} as const;

export function snowBackyardState(): SnowBackyardPlayerState {
  return {
    onSnow: false,
    nearGrill: false,
    coldExposure: 0,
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

/** True if `(pos.x, pos.y)` lies on the dry covered north porch or either shoveled side terrace. */
export function isOnSnowBackyardDeck(arena: ArenaMap, pos: Vec2): boolean {
  const sb = arena.snowBackyard;
  if (!sb) return false;
  if (pos.y <= sb.deckDepth) return true;
  if (pos.y <= sb.sideDeckBottom) {
    const leftEdge = 28 + sb.sideDeckWidth;
    const rightEdge = arena.width - 28 - sb.sideDeckWidth;
    if (pos.x <= leftEdge || pos.x >= rightEdge) return true;
  }
  return false;
}

/** True if `(pos.x, pos.y)` lies inside the outdoor BBQ grill's warm melted-stone heat circle. */
export function isNearSnowGrill(arena: ArenaMap, pos: Vec2): boolean {
  const sb = arena.snowBackyard;
  if (!sb) return false;
  return Math.hypot(pos.x - sb.grillHeatPos.x, pos.y - sb.grillHeatPos.y) <= sb.heatRadius;
}

/**
 * True if `(pos.x, pos.y)` is a snowy floor spot (outside the covered dry decks and outside
 * the BBQ grill's melted-stone heat circle). Used both for ground-level cold checks and
 * deciding where cats can crouch to manually pack snowballs.
 */
export function isSnowFloorAt(arena: ArenaMap, pos: Vec2): boolean {
  if (!arena.snowBackyard) return false;
  return !isOnSnowBackyardDeck(arena, pos) && !isNearSnowGrill(arena, pos);
}

/**
 * True when a cat's paws are actually touching ground snow:
 * - Standing on dry wooden decks, inside the BBQ heat circle, or perched up on dry
 *   jumpable wooden furniture (`z > 5`) keeps paws off the snow!
 */
export function isCatOnSnow(arena: ArenaMap, p: PlayerState): boolean {
  if (!arena.snowBackyard) return false;
  if (p.z > SNOW_BACKYARD.snowFloorZ || p.groundZ > SNOW_BACKYARD.snowFloorZ) return false;
  if (p.jumpPhase === 'airborne') return false;
  return isSnowFloorAt(arena, p.pos);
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
  cb: SnowBackyardStepCallbacks
): void {
  if (!arena.snowBackyard) return;

  for (const p of players) {
    const sb = p.snowBackyard;
    if (!sb) continue;

    if (p.hp <= 0) {
      sb.onSnow = false;
      sb.nearGrill = false;
      sb.chilled = false;
      sb.coldExposure = 0;
      sb.packing = false;
      sb.packProgress = 0;
      sb.warmSteamTimer = 0;
      continue;
    }

    sb.lastAttackerTimer = Math.max(0, sb.lastAttackerTimer - dt);
    if (sb.lastAttackerTimer <= 0) sb.lastAttackerId = -1;

    sb.nearGrill = isNearSnowGrill(arena, p.pos) && p.z < 55;
    sb.onSnow = isCatOnSnow(arena, p);

    const heaterWarm = isWarmedBySpaceHeater(p, players, spaceHeaters);
    const coldExposed = sb.onSnow && !heaterWarm && !p.tunnelState && p.skillActive !== 'roomba-ride';

    if (coldExposed) {
      sb.warmSteamTimer = 0;
      sb.coldExposure = Math.min(SNOW_BACKYARD.graceTime + 1.5, sb.coldExposure + dt);
      sb.chilled = sb.coldExposure >= SNOW_BACKYARD.graceTime;
      if (sb.chilled) {
        const source = sb.lastAttackerId >= 0 ? players[sb.lastAttackerId] : undefined;
        const dmg = p.maxHp * SNOW_BACKYARD.coldDamageRate * dt;
        cb.damageCold(p, source, dmg);
        sb.frostParticleTimer -= dt;
        if (sb.frostParticleTimer <= 0) {
          sb.frostParticleTimer = 0.24;
          cb.onColdParticle?.(p);
        }
      }
    } else {
      const wasChilled = sb.chilled || sb.coldExposure > 0.45;
      sb.chilled = false;
      if (sb.coldExposure > 0) {
        const rate = sb.nearGrill || heaterWarm ? SNOW_BACKYARD.warmupRate * 1.6 : SNOW_BACKYARD.warmupRate;
        sb.coldExposure = Math.max(0, sb.coldExposure - rate * dt);
        if (wasChilled && sb.warmSteamTimer <= 0 && (sb.nearGrill || heaterWarm || isOnSnowBackyardDeck(arena, p.pos))) {
          sb.warmSteamTimer = 0.42;
          cb.onWarmSteam?.(p);
        }
      }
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
