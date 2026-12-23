import type { GameEngine } from '../engine';
import type {
  ArenaMap,
  GameConfig,
  PlayerControlFrame,
  PlayerState,
  TeamId,
  Vec2,
} from '../types';
import type { ObservedCat, PartialControlFrame, TeamObservation } from './types';

function cloneVec(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

function serializeCat(p: PlayerState, overrideId?: number, mirrorOwner?: PlayerState): ObservedCat {
  const bathSrc = mirrorOwner?.bath ?? p.bath;
  const snowSrc = mirrorOwner?.snowBackyard ?? p.snowBackyard;
  return {
    id: overrideId ?? p.id,
    team: (p.team ?? 0) as TeamId,
    breed: p.breed,
    alive: p.hp > 0,
    pos: cloneVec(p.pos),
    vel: cloneVec(p.vel),
    z: p.z,
    vz: p.vz,
    groundZ: p.groundZ,
    radius: p.radius,
    facingAngle: p.facingAngle,
    hp: p.hp,
    maxHp: p.maxHp,
    energy: p.energy,
    maxEnergy: p.maxEnergy,
    springs: p.springs,
    jumpPhase: p.jumpPhase,
    jumpCooldownTimer: p.jumpCooldownTimer,
    dashTimer: p.dashTimer,
    dashCooldownTimer: p.dashCooldownTimer,
    meleePhase: p.meleePhase,
    meleePhaseTimer: p.meleePhaseTimer,
    meleeCooldownTimer: p.meleeCooldownTimer,
    hitstunTimer: p.hitstunTimer,
    stunTimer: p.stunTimer,
    knockbackLockTimer: p.knockbackLockTimer,
    dartCooldownTimer: p.dartCooldownTimer,
    springHoldTime: p.springHoldTime,
    invulnTimer: p.invulnTimer,
    zoomiesTimer: p.zoomiesTimer,
    zoomiesBonusPct: p.zoomiesBonusPct,
    shieldTimer: p.shieldTimer,
    healPackRemaining: p.healPackRemaining,
    healPackMax: p.healPackMax,
    healPackTimer: p.healPackTimer,
    healPackDuration: p.healPackDuration,
    megaShotCharges: p.megaShotCharges,
    megaShotMax: p.megaShotMax,
    isEating: p.isEating,
    eatingCan: p.eatingCan,
    isHealing: p.isHealing,
    healTargetId: p.healTargetId,
    reviveTargetId: p.reviveTargetId,
    reviveProgress: p.reviveProgress,
    revivedById: p.revivedById,
    skillMeter: p.skillMeter,
    skillActive: p.skillActive,
    skillTimer: p.skillTimer,
    skillDuration: p.skillDuration,
    reversedTimer: p.reversedTimer,
    peeSoakTimer: p.peeSoakTimer,
    hairballSlowTimer: p.hairballSlowTimer,
    shadowSmokeSlowTimer: p.shadowSmokeSlowTimer,
    laserDot: p.skillActive === 'laser-pointer' ? cloneVec(p.laserDot) : null,
    laserDotZ: p.skillActive === 'laser-pointer' ? p.laserDotZ : null,
    laserHookedBy: p.laserHookedBy,
    laserStruggle: p.laserStruggle,
    laserDazeTimer: p.laserDazeTimer,
    bunnyKickPhase: p.bunnyKickPhase,
    bunnyKickTarget: p.bunnyKickTarget,
    bunnyGrabbedBy: p.bunnyGrabbedBy,
    tunnelState: p.tunnelState ? { ...p.tunnelState } : null,
    tunnelCooldown: p.tunnelCooldown,
    trampolineCooldown: p.trampolineCooldown,
    holdingKitchenItem: p.kitchenItem
      ? {
          kind: p.kitchenItem.kind,
          foodAmount: p.kitchenItem.foodAmount,
          state: p.kitchenItem.state,
        }
      : null,
    bath: bathSrc
      ? {
          wet: bathSrc.wet,
          remaining: bathSrc.remaining,
          refill: bathSrc.refill,
          drying: bathSrc.drying,
          sliding: bathSrc.sliding,
          coasting: bathSrc.coasting,
          nearDryer: bathSrc.nearDryer,
          fluff: bathSrc.fluff,
          recoil: bathSrc.recoil,
        }
      : undefined,
    snowBackyard: snowSrc
      ? {
          onSnow: snowSrc.onSnow,
          nearGrill: snowSrc.nearGrill,
          coldExposure: snowSrc.coldExposure,
          frostLevel: snowSrc.frostLevel,
          chilled: snowSrc.chilled,
          packing: snowSrc.packing,
          packProgress: snowSrc.packProgress,
        }
      : undefined,
    treehouse: p.treehouse
      ? {
          ...p.treehouse,
          climb: p.treehouse.climb
            ? { ...p.treehouse.climb, startPos: cloneVec(p.treehouse.climb.startPos) }
            : null,
        }
      : undefined,
  };
}

/** Deep-clones and shallow-freezes arena/config snapshots so competitors cannot mutate engine state. */
export function cloneArenaSnapshot(arena: ArenaMap): Readonly<ArenaMap> {
  return structuredClone(arena);
}

export function cloneConfigSnapshot(config: GameConfig): Readonly<GameConfig> {
  return structuredClone(config);
}

/**
 * Builds an isolated, read-only TeamObservation for `myTeam`.
 * Enemy Yolo shadow clones are disguised indistinguishably alongside the real enemy Yolo
 * with opaque per-cast IDs so no hidden info is leaked.
 */
export function buildTeamObservation(
  engine: GameEngine,
  myTeam: TeamId,
  tick: number,
  dt: number,
  maxSeconds: number,
  cachedArena: Readonly<ArenaMap>,
  cachedConfig: Readonly<GameConfig>,
  cloneShuffleSeed: number
): TeamObservation {
  const myCats: ObservedCat[] = [];
  const enemyCats: ObservedCat[] = [];

  for (const p of engine.players) {
    if (p.team === myTeam) {
      myCats.push(serializeCat(p));
      continue;
    }

    // Check if this enemy has active shadow clones (Yolo's signature skill)
    const activeClones = engine.shadowClones.filter((c) => c.alive && c.ownerId === p.id);
    if (activeClones.length === 0) {
      enemyCats.push(serializeCat(p));
    } else {
      // Mask real Yolo and clones under opaque IDs and deterministic shuffled order
      // so competitors cannot tell which entry is the real Yolo by ID or array position.
      const entries: { key: number; cat: ObservedCat }[] = [];
      const baseId = 100 + p.id * 10;
      const perm = Math.abs((cloneShuffleSeed + p.id * 31 + Math.floor(p.skillDuration * 10)) | 0) % 3;

      const slotOrder = [
        (0 + perm) % 3,
        (1 + perm) % 3,
        (2 + perm) % 3,
      ];

      entries.push({
        key: slotOrder[0],
        cat: serializeCat(p, baseId + slotOrder[0]),
      });
      activeClones.forEach((clone, idx) => {
        const mapped = slotOrder[(idx + 1) % 3];
        entries.push({
          key: mapped,
          cat: serializeCat(clone.state, baseId + mapped, p),
        });
      });
      entries.sort((a, b) => a.key - b.key);
      for (const e of entries) enemyCats.push(e.cat);
    }
  }

  return {
    tick,
    simTime: engine.simTime,
    dt,
    maxSeconds,
    mapId: engine.arena.id,
    arenaSize: engine.arena.size,
    arena: cachedArena,
    config: cachedConfig,
    myTeam,
    myCats,
    enemyCats,
    darts: engine.darts.map((d) => ({
      ...d,
      pos: cloneVec(d.pos),
      vel: cloneVec(d.vel),
      scatterVel: cloneVec(d.scatterVel),
    })),
    bombs: engine.bombs.map((b) => ({ ...b, pos: cloneVec(b.pos) })),
    treats: engine.treats.map((t) => ({ ...t, pos: cloneVec(t.pos) })),
    feeder: engine.feeder
      ? {
          ...engine.feeder,
          pos: cloneVec(engine.feeder.pos),
          bowlPos: cloneVec(engine.feeder.bowlPos),
        }
      : null,
    boxes: engine.boxes.map((b) => ({ ...b, pos: cloneVec(b.pos) })),
    pushableProps: engine.pushableProps.map((pr) => ({
      ...pr,
      pos: cloneVec(pr.pos),
      vel: cloneVec(pr.vel),
      nearestEdgeDir: cloneVec(pr.nearestEdgeDir),
    })),
    tomes: engine.tomes.map((tm) => ({
      ...tm,
      pos: cloneVec(tm.pos),
      vel: cloneVec(tm.vel),
    })),
    kitchenItems: engine.kitchenItems.map((ki) => ({
      ...ki,
      home: cloneVec(ki.home),
      pos: cloneVec(ki.pos),
      rackAccess: ki.rackAccess ? cloneVec(ki.rackAccess) : undefined,
      puffPos: ki.puffPos ? cloneVec(ki.puffPos) : undefined,
    })),
    seesaws: engine.seesaws.map((s) => structuredClone(s)),
    hairballs: engine.hairballs.map((h) => ({ ...h, pos: cloneVec(h.pos) })),
    peePuddles: engine.peePuddles.map((pp) => ({ ...pp, pos: cloneVec(pp.pos) })),
    spaceHeaters: engine.spaceHeaters.map((sh) => ({ ...sh, pos: cloneVec(sh.pos) })),
    hissWaves: engine.hissWaves.map((hw) => ({ ...hw, pos: cloneVec(hw.pos) })),
    slamWaves: engine.slamWaves.map((sw) => ({ ...sw, pos: cloneVec(sw.pos) })),
    yowlWaves: engine.yowlWaves.map((yw) => ({ ...yw, pos: cloneVec(yw.pos) })),
  };
}

export function neutralControlFrame(): PlayerControlFrame {
  return {
    aimVector: null,
    directMoveVector: null,
    rawMoveVector: null,
    moveTaps: 0,
    brakeTaps: 0,
    dashPressed: false,
    jumpPressed: false,
    jumpHeld: false,
    meleePressed: false,
    meleeHeld: false,
    dartPressed: false,
    dartHeld: false,
  };
}

function sanitizeUnitVec(v: Vec2 | null | undefined, maxMag = 1): Vec2 | null {
  if (!v || typeof v.x !== 'number' || typeof v.y !== 'number') return null;
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-6) return null;
  if (len > maxMag) {
    return { x: (v.x / len) * maxMag, y: (v.y / len) * maxMag };
  }
  return { x: v.x, y: v.y };
}

/**
 * Sanitizes an untrusted partial control frame from a competing AI so invalid
 * numbers or oversized vectors cannot exploit movement physics or crash the engine.
 */
export function sanitizeControlFrame(raw: PartialControlFrame | null | undefined): PlayerControlFrame {
  if (!raw || typeof raw !== 'object') return neutralControlFrame();

  const directMoveVector = sanitizeUnitVec(raw.directMoveVector, 1);
  const moveLen = directMoveVector ? Math.hypot(directMoveVector.x, directMoveVector.y) : 0;
  // Single-stick rule: while moving via directMoveVector, aimVector must match movement direction.
  const aimVector =
    directMoveVector && moveLen > 1e-4
      ? { x: directMoveVector.x / moveLen, y: directMoveVector.y / moveLen }
      : sanitizeUnitVec(raw.aimVector, 1);
  // rawMoveVector preserves proportional stick magnitude in [0..1]
  const rawMoveVector =
    raw.rawMoveVector !== undefined
      ? sanitizeUnitVec(raw.rawMoveVector, 1)
      : directMoveVector;

  return {
    aimVector,
    directMoveVector,
    rawMoveVector,
    moveTaps: 0,
    brakeTaps: 0,
    dashPressed: Boolean(raw.dashPressed),
    jumpPressed: Boolean(raw.jumpPressed),
    jumpHeld: Boolean(raw.jumpHeld),
    meleePressed: Boolean(raw.meleePressed),
    meleeHeld: Boolean(raw.meleeHeld),
    dartPressed: Boolean(raw.dartPressed),
    dartHeld: Boolean(raw.dartHeld),
  };
}
