import {
  boundaryReturnPoint,
  dirTo,
  dist,
  findArenaPath,
  hasClearCombatLOS,
  outsideArena,
  shouldJumpAlongDirection,
  SKILL_METER_MAX,
  type CatBreed,
  type DraftPickResult,
  type DraftState,
  type ObservedCat,
  type PartialControlFrame,
  type TeamAgent,
  type TeamControlOutput,
  type TeamObservation,
  type Vec2,
} from '../../../src/tournament';

/**
 * Second SDK-only 3v3 reference bot: "Blitz Brawlers".
 * Contrasts with `sdk-tactician` by prioritizing aggressive melee dive, crowd-control chains,
 * and relentless focus-fire pressure on the nearest or highest-priority squishy enemy.
 */
export default function createAgent(): TeamAgent {
  const MAP_PREFS: Record<string, readonly CatBreed[]> = {
    courtyard: ['maodie', 'mocha', 'pico', 'coco', 'maki', 'didi', 'momo', 'milky', 'yolo', 'hana'],
    playground: ['momo', 'yolo', 'maodie', 'milky', 'pico', 'coco', 'didi', 'hana', 'mocha', 'maki'],
    treehouse: ['mocha', 'maodie', 'pico', 'momo', 'didi', 'coco', 'milky', 'hana', 'maki', 'yolo'],
  };

  const holdCounter = new Map<number, number>();

  return {
    id: 'sdk-brawler',
    name: 'SDK Blitz Brawlers',
    description: 'Aggressive dive & disruption 3v3 reference squad using only the public SDK.',

    onMatchStart() {
      holdCounter.clear();
    },

    pickCat(state: DraftState): DraftPickResult {
      const prefs = MAP_PREFS[state.mapId] ?? MAP_PREFS.courtyard;
      const pick = prefs.find((b) => state.availableBreeds.includes(b)) ?? state.availableBreeds[0];
      return { breed: pick, reason: `Aggressive dive priority on ${state.mapId}` };
    },

    decide(obs: TeamObservation): TeamControlOutput {
      const out: TeamControlOutput = {};
      const aliveEnemies = obs.enemyCats.filter((e) => e.alive);
      const aliveAllies = obs.myCats.filter((c) => c.alive);
      const downedAlly = obs.myCats.find((c) => !c.alive) ?? null;

      // Dive highest-value squishy target (Didi / Hana / Milky / low HP)
      let primaryTarget: ObservedCat | null = null;
      let bestScore = -Infinity;
      for (const e of aliveEnemies) {
        let sc = (1 - e.hp / Math.max(1, e.maxHp)) * 90;
        if (e.breed === 'didi') sc += 38;
        if (e.breed === 'hana') sc += 30;
        if (e.breed === 'pico') sc += 24;
        if (e.reviveTargetId !== null) sc += 100;
        if (sc > bestScore) {
          bestScore = sc;
          primaryTarget = e;
        }
      }

      // Emergency revive only when enemy team is down to 1 cat or nobody is near the downed ally
      let reviverId: number | null = null;
      if (downedAlly && aliveAllies.length >= 2) {
        const minEnemyDist = aliveEnemies.reduce(
          (m, e) => Math.min(m, dist(e.pos, downedAlly.pos)),
          Infinity
        );
        if (minEnemyDist > 260) {
          reviverId = [...aliveAllies].sort(
            (a, b) => dist(a.pos, downedAlly.pos) - dist(b.pos, downedAlly.pos)
          )[0].id;
        }
      }

      for (const cat of obs.myCats) {
        if (!cat.alive) {
          out[cat.id] = {};
          continue;
        }

        const frame: PartialControlFrame = {};
        const rev = cat.reversedTimer > 0;
        const fixDir = (v: Vec2 | null): Vec2 | null => (v && rev ? { x: -v.x, y: -v.y } : v);

        if (cat.laserHookedBy !== null) {
          frame.jumpPressed = obs.tick % 2 === 0;
          frame.meleePressed = obs.tick % 2 === 1;
          out[cat.id] = frame;
          continue;
        }

        if (outsideArena(obs.arena, cat.pos, 8)) {
          const safe = boundaryReturnPoint(obs.arena, cat.pos);
          const dir = dirTo(cat.pos, safe);
          frame.directMoveVector = fixDir(dir);
          frame.aimVector = dir;
          if (cat.dashCooldownTimer <= 0) frame.dashPressed = true;
          out[cat.id] = frame;
          continue;
        }

        if (reviverId === cat.id && downedAlly) {
          const d = dist(cat.pos, downedAlly.pos);
          if (d > 46) {
            const path = findArenaPath(obs.arena, cat.pos, downedAlly.pos);
            const dir = dirTo(cat.pos, path[0] ?? downedAlly.pos);
            frame.directMoveVector = fixDir(dir);
            frame.aimVector = dir;
            if (dir && shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, dir)) {
              frame.jumpPressed = true;
            }
          }
          out[cat.id] = frame;
          continue;
        }

        // Grab nearby dropped tomes aggressively
        const nearTome = obs.tomes
          .filter((t) => t.pickupDelay <= 0)
          .sort((a, b) => dist(cat.pos, a.pos) - dist(cat.pos, b.pos))[0];
        if (nearTome && dist(cat.pos, nearTome.pos) < 220) {
          const path = findArenaPath(obs.arena, cat.pos, nearTome.pos);
          const dir = dirTo(cat.pos, path[0] ?? nearTome.pos);
          frame.directMoveVector = fixDir(dir);
          frame.aimVector = dir;
          if (dir && shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, dir)) {
            frame.jumpPressed = true;
          }
          out[cat.id] = frame;
          continue;
        }

        const target = primaryTarget ?? aliveEnemies[0] ?? null;
        if (!target) {
          out[cat.id] = {};
          continue;
        }

        const d = dist(cat.pos, target.pos);

        // Cast skill aggressively on contact
        const held = holdCounter.get(cat.id) ?? 0;
        if (
          obs.config.skillsEnabled &&
          !cat.skillActive &&
          cat.skillMeter >= SKILL_METER_MAX - 0.1 &&
          (held > 0 || d < 360)
        ) {
          const next = held + 1;
          holdCounter.set(cat.id, next > 45 ? 0 : next);
          frame.jumpPressed = next === 1;
          frame.jumpHeld = true;
          frame.aimVector = dirTo(cat.pos, target.pos);
          out[cat.id] = frame;
          continue;
        } else if (held > 0) {
          holdCounter.set(cat.id, 0);
        }

        if (cat.skillActive === 'laser-pointer') {
          const dotDir = dirTo(cat.laserDot ?? cat.pos, target.pos);
          frame.directMoveVector = fixDir(dotDir);
          frame.aimVector = dotDir;
          out[cat.id] = frame;
          continue;
        }

        const path = findArenaPath(obs.arena, cat.pos, target.pos);
        const moveDir = dirTo(cat.pos, path[0] ?? target.pos);
        const aimDir = dirTo(cat.pos, target.pos);

        frame.directMoveVector = fixDir(moveDir);
        frame.aimVector = aimDir ?? moveDir;

        if (moveDir && shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, moveDir)) {
          frame.jumpPressed = true;
        }

        if (cat.dashCooldownTimer <= 0 && cat.energy > 28 && d > 110 && d < 260) {
          frame.dashPressed = true;
        }

        const reach =
          obs.config.meleeRange + cat.radius + target.radius + (cat.skillActive === 'scratcher-rampage' ? 32 : 0);
        if (d <= reach && Math.abs(cat.z - target.z) < 60) {
          frame.meleePressed = true;
        } else if (
          (cat.springs > 0 || cat.megaShotCharges > 0) &&
          cat.dartCooldownTimer <= 0 &&
          d < obs.config.dartRange * 0.85 &&
          hasClearCombatLOS(obs.arena, cat.pos, target.pos)
        ) {
          frame.dartPressed = true;
        }

        out[cat.id] = frame;
      }

      return out;
    },
  };
}
