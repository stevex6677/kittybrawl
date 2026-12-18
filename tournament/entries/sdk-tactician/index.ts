import {
  boundaryReturnPoint,
  dirTo,
  dist,
  findArenaPath,
  getElevationRangeMult,
  hasClearCombatLOS,
  normalize,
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
 * SDK-only 3v3 reference bot: "Tactician Squad".
 * Demonstrates clean team coordination using ONLY the public Tournament SDK:
 *   - Map-tailored snake-draft composition (frontline + support/utility + carry)
 *   - Coordinated focus-fire target assignment across all 3 cats
 *   - Downed teammate revive assignment + bodyguard peeling
 *   - Projectile / hairball / pee-puddle hazard avoidance
 *   - Objective play (boxes, tomes, dropped springs, treats/feeder, healing)
 */
export default function createAgent(): TeamAgent {
  const ROLE_TAG: Record<CatBreed, 'frontline' | 'support' | 'carry'> = {
    mocha: 'frontline',
    maki: 'frontline',
    coco: 'frontline',
    didi: 'support',
    pico: 'support',
    hana: 'carry',
    milky: 'carry',
    maodie: 'carry',
    yolo: 'carry',
    momo: 'carry',
  };

  const MAP_SCORES: Record<string, Record<CatBreed, number>> = {
    courtyard: {
      didi: 98,
      pico: 95,
      mocha: 90,
      maodie: 88,
      maki: 85,
      milky: 84,
      coco: 80,
      hana: 78,
      momo: 76,
      yolo: 72,
    },
    playground: {
      hana: 98,
      didi: 94,
      milky: 92,
      pico: 90,
      momo: 86,
      maodie: 83,
      yolo: 81,
      coco: 76,
      mocha: 74,
      maki: 72,
    },
    treehouse: {
      didi: 97,
      hana: 95,
      pico: 92,
      milky: 89,
      mocha: 86,
      momo: 84,
      maodie: 82,
      coco: 77,
      maki: 75,
      yolo: 73,
    },
  };

  let skillHoldTicks = new Map<number, number>();
  let mashToggle = false;

  function pickDraftBreed(state: DraftState): DraftPickResult {
    const base = MAP_SCORES[state.mapId] ?? MAP_SCORES.courtyard;
    const myRoles = new Set(state.myPicks.map((b) => ROLE_TAG[b]));

    let bestBreed = state.availableBreeds[0];
    let bestScore = -Infinity;
    let bestNote = 'map value';

    for (const b of state.availableBreeds) {
      let score = base[b] ?? 75;
      let note = `${state.mapId} tier`;

      // Encourage balanced 3v3 comp: at least 1 support/frontline + synergy
      const role = ROLE_TAG[b];
      if (!myRoles.has('support') && role === 'support') {
        score += 14;
        note = 'team sustain/buff anchor';
      } else if (!myRoles.has('frontline') && role === 'frontline' && state.myPicks.length >= 1) {
        score += 11;
        note = 'frontline anchor';
      } else if (myRoles.has(role) && role === 'frontline') {
        score -= 8;
      }

      // Counter enemy sustain (Didi/Pico) with burst/disruption
      if (state.enemyPicks.includes('didi') && (b === 'maodie' || b === 'hana' || b === 'milky')) {
        score += 10;
        note = 'disrupt enemy Didi heater';
      }
      if (state.enemyPicks.includes('mocha') && (b === 'hana' || b === 'maki')) {
        score += 8;
        note = 'kite enemy Mocha';
      }

      if (score > bestScore) {
        bestScore = score;
        bestBreed = b;
        bestNote = note;
      }
    }

    return { breed: bestBreed, reason: `${bestNote} (${Math.round(bestScore)})` };
  }

  function invertIfReversed(v: Vec2 | null, reversed: boolean): Vec2 | null {
    if (!v || !reversed) return v;
    return { x: -v.x, y: -v.y };
  }

  function leadTarget(shooter: ObservedCat, target: ObservedCat, projSpeed: number): Vec2 {
    const d = dist(shooter.pos, target.pos);
    const t = Math.min(0.65, d / Math.max(100, projSpeed));
    return {
      x: target.pos.x + target.vel.x * t * 0.72,
      y: target.pos.y + target.vel.y * t * 0.72,
    };
  }

  function findDodgeVector(obs: TeamObservation, cat: ObservedCat): Vec2 | null {
    // 1. Dodge incoming falling hairballs
    for (const hb of obs.hairballs) {
      if (hb.landed || hb.ownerId === cat.id) continue;
      const d = dist(cat.pos, hb.pos);
      if (d < hb.radius + cat.radius + 36 && hb.fallDuration - hb.timer < 0.75) {
        return dirTo(hb.pos, cat.pos) ?? { x: 1, y: 0 };
      }
    }

    // 2. Step out of enemy Maki pee puddles
    for (const pp of obs.peePuddles) {
      const owner = obs.myCats.find((m) => m.id === pp.ownerId);
      if (owner) continue;
      if (Math.abs(cat.z - pp.z) < 20 && dist(cat.pos, pp.pos) < pp.radius + cat.radius + 14) {
        return dirTo(pp.pos, cat.pos) ?? { x: 1, y: 0 };
      }
    }

    // 3. Sidestep enemy airborne toy springs heading directly toward us
    for (const dart of obs.darts) {
      if (!dart.alive || dart.grounded) continue;
      const isFriendly = obs.myCats.some((m) => m.id === dart.ownerId) && !dart.hasBounced;
      if (isFriendly) continue;
      const speed = Math.hypot(dart.vel.x, dart.vel.y);
      if (speed < 80) continue;
      const rx = cat.pos.x - dart.pos.x;
      const ry = cat.pos.y - dart.pos.y;
      const along = (rx * dart.vel.x + ry * dart.vel.y) / speed;
      if (along < 0 || along > 260) continue;
      const perpX = -dart.vel.y / speed;
      const perpY = dart.vel.x / speed;
      const lat = rx * perpX + ry * perpY;
      if (Math.abs(lat) < cat.radius + dart.radius + 20) {
        const sign = lat >= 0 ? 1 : -1;
        return normalize(perpX * sign, perpY * sign);
      }
    }

    return null;
  }

  function moveToward(
    obs: TeamObservation,
    cat: ObservedCat,
    target: Vec2
  ): { move: Vec2 | null; shouldJump: boolean } {
    const path = findArenaPath(obs.arena, cat.pos, target);
    const wp = path.length > 0 ? path[0] : target;
    const move = dirTo(cat.pos, wp);
    const shouldJump =
      move !== null && shouldJumpAlongDirection(obs.arena, cat.pos, cat.z, move);
    return { move, shouldJump };
  }

  return {
    id: 'sdk-tactician',
    name: 'SDK Tactician',
    description: 'Coordinated 3v3 reference squad using only the public Tournament SDK.',

    onMatchStart() {
      skillHoldTicks = new Map();
      mashToggle = false;
    },

    pickCat(state: DraftState): DraftPickResult {
      return pickDraftBreed(state);
    },

    decide(obs: TeamObservation): TeamControlOutput {
      const out: TeamControlOutput = {};
      mashToggle = !mashToggle;

      const aliveAllies = obs.myCats.filter((c) => c.alive);
      const downedAllies = obs.myCats.filter((c) => !c.alive);
      const aliveEnemies = obs.enemyCats.filter((e) => e.alive);

      // Squad centroid for team cohesion
      const squadCenter: Vec2 =
        aliveAllies.length > 0
          ? {
              x: aliveAllies.reduce((s, c) => s + c.pos.x, 0) / aliveAllies.length,
              y: aliveAllies.reduce((s, c) => s + c.pos.y, 0) / aliveAllies.length,
            }
          : { x: obs.arena.width * 0.5, y: obs.arena.height * 0.5 };

      // Pick shared primary focus target (prefer enemies reviving, low HP, or Didi/Hana)
      let focusTarget: ObservedCat | null = null;
      let focusScore = -Infinity;
      for (const e of aliveEnemies) {
        const hpFrac = e.maxHp > 0 ? e.hp / e.maxHp : 1;
        let sc = (1 - hpFrac) * 110;
        if (e.reviveTargetId !== null) sc += 90; // Interrupt enemy revives immediately!
        if (e.isHealing) sc += 45;
        if (e.breed === 'didi' || e.breed === 'hana') sc += 18;
        if (e.skillActive === 'hairball-storm') sc += 30;
        sc -= dist(squadCenter, e.pos) * 0.06;
        if (sc > focusScore) {
          focusScore = sc;
          focusTarget = e;
        }
      }

      // Assign at most one healthy ally to revive a downed teammate if safe enough
      const reviverMap = new Map<number, ObservedCat>();
      if (downedAllies.length > 0 && aliveAllies.length >= 2) {
        const downed = downedAllies[0];
        const nearestEnemyToDowned = aliveEnemies.reduce(
          (minD, e) => Math.min(minD, dist(e.pos, downed.pos)),
          Infinity
        );
        if (nearestEnemyToDowned > 210) {
          const reviver = [...aliveAllies].sort(
            (a, b) => dist(a.pos, downed.pos) - dist(b.pos, downed.pos)
          )[0];
          if (reviver && reviver.hp / reviver.maxHp > 0.35) {
            reviverMap.set(reviver.id, downed);
          }
        }
      }

      // Friendly active space heaters (Didi's heal/energy zone)
      const friendlyHeaters = obs.spaceHeaters.filter((h) =>
        obs.myCats.some((m) => m.id === h.ownerId)
      );

      for (const cat of obs.myCats) {
        if (!cat.alive) {
          out[cat.id] = {};
          continue;
        }

        const frame: PartialControlFrame = {};
        const reversed = cat.reversedTimer > 0;
        const hpFrac = cat.maxHp > 0 ? cat.hp / cat.maxHp : 1;
        const energyFrac = cat.maxEnergy > 0 ? cat.energy / cat.maxEnergy : 1;

        // 0. If hooked by Hana's laser pointer, mash free!
        if (cat.laserHookedBy !== null) {
          frame.jumpPressed = mashToggle;
          frame.meleePressed = !mashToggle;
          out[cat.id] = frame;
          continue;
        }

        // 1. Return inside arena if pushed out of bounds
        if (outsideArena(obs.arena, cat.pos, 8)) {
          const safe = boundaryReturnPoint(obs.arena, cat.pos);
          const nav = moveToward(obs, cat, safe);
          frame.directMoveVector = invertIfReversed(nav.move, reversed);
          frame.aimVector = nav.move;
          frame.jumpPressed = nav.shouldJump;
          if (cat.dashCooldownTimer <= 0) frame.dashPressed = true;
          out[cat.id] = frame;
          continue;
        }

        // 2. Active skill steering (Hana's laser pointer aims red dot at focus enemy)
        if (cat.skillActive === 'laser-pointer' && focusTarget) {
          const dotDir = dirTo(cat.laserDot ?? cat.pos, focusTarget.pos);
          frame.directMoveVector = invertIfReversed(dotDir, reversed);
          frame.aimVector = dotDir;
          out[cat.id] = frame;
          continue;
        }

        // 3. Skill casting check (hold Jump for skillHoldTime when meter is full)
        const wantCastSkill = (() => {
          if (!obs.config.skillsEnabled || cat.skillActive || cat.skillMeter < SKILL_METER_MAX - 0.1) {
            return false;
          }
          if (aliveEnemies.length === 0) return false;
          const nearestEnemy = aliveEnemies.reduce((best, e) =>
            dist(cat.pos, e.pos) < dist(cat.pos, best.pos) ? e : best
          );
          const dNearest = dist(cat.pos, nearestEnemy.pos);
          switch (cat.breed) {
            case 'didi':
              return (
                hpFrac < 0.78 ||
                aliveAllies.some((a) => a.id !== cat.id && a.hp / a.maxHp < 0.75 && dist(a.pos, cat.pos) < 260)
              );
            case 'pico':
              return aliveAllies.length >= 2 && dNearest < 520;
            case 'maodie':
              return dNearest < obs.config.hissRadius * 0.9;
            case 'coco':
              return dNearest < obs.config.bunnyKickRange * 0.92;
            case 'mocha':
            case 'maki':
            case 'momo':
              return dNearest < 340;
            case 'milky':
              return dNearest > 160 || hpFrac > 0.5;
            default:
              return dNearest < 480;
          }
        })();

        if (wantCastSkill || (skillHoldTicks.get(cat.id) ?? 0) > 0) {
          const held = (skillHoldTicks.get(cat.id) ?? 0) + 1;
          if (cat.skillActive || cat.skillMeter < SKILL_METER_MAX - 0.1 || held > 45) {
            skillHoldTicks.set(cat.id, 0);
          } else {
            skillHoldTicks.set(cat.id, held);
            frame.jumpPressed = held === 1;
            frame.jumpHeld = true;
            if (focusTarget) frame.aimVector = dirTo(cat.pos, focusTarget.pos);
            out[cat.id] = frame;
            continue;
          }
        }

        // 4. Immediate hazard dodge
        const dodge = findDodgeVector(obs, cat);
        if (dodge) {
          frame.directMoveVector = invertIfReversed(dodge, reversed);
          frame.aimVector = focusTarget ? dirTo(cat.pos, focusTarget.pos) : dodge;
          if (cat.dashCooldownTimer <= 0 && cat.energy > 25) {
            frame.dashPressed = true;
          }
          out[cat.id] = frame;
          continue;
        }

        // 5. Revive assigned downed teammate
        const reviveTarget = reviverMap.get(cat.id);
        if (reviveTarget) {
          const d = dist(cat.pos, reviveTarget.pos);
          if (d > 48) {
            const nav = moveToward(obs, cat, reviveTarget.pos);
            frame.directMoveVector = invertIfReversed(nav.move, reversed);
            frame.aimVector = nav.move;
            frame.jumpPressed = nav.shouldJump;
          } else {
            // Stand still to let auto-lick revive progress cleanly
            frame.directMoveVector = null;
          }
          out[cat.id] = frame;
          continue;
        }

        // 6. Step into a nearby friendly Didi Space Heater when hurt or low energy
        if ((hpFrac < 0.72 || energyFrac < 0.55) && friendlyHeaters.length > 0) {
          const heater = friendlyHeaters.reduce((best, h) =>
            dist(cat.pos, h.pos) < dist(cat.pos, best.pos) ? h : best
          );
          const dh = dist(cat.pos, heater.pos);
          if (dh < 380 && dh > heater.radius * 0.55) {
            const nav = moveToward(obs, cat, heater.pos);
            frame.directMoveVector = invertIfReversed(nav.move, reversed);
            frame.aimVector = focusTarget ? dirTo(cat.pos, focusTarget.pos) : nav.move;
            frame.jumpPressed = nav.shouldJump;
            out[cat.id] = frame;
            continue;
          }
        }

        // 7. Use Healing Pack safely if hurt and not in melee range of an enemy
        const nearestEnemy =
          aliveEnemies.length > 0
            ? aliveEnemies.reduce((best, e) =>
                dist(cat.pos, e.pos) < dist(cat.pos, best.pos) ? e : best
              )
            : null;
        const dNearestEnemy = nearestEnemy ? dist(cat.pos, nearestEnemy.pos) : Infinity;

        if (cat.healPackRemaining > 0 && hpFrac < 0.58 && dNearestEnemy > 210) {
          frame.meleeHeld = true;
          out[cat.id] = frame;
          continue;
        }

        // 8. Pick up nearby Meowgic Tome (high value!)
        const nearTome = obs.tomes
          .filter((t) => t.pickupDelay <= 0)
          .sort((a, b) => dist(cat.pos, a.pos) - dist(cat.pos, b.pos))[0];
        if (nearTome && dist(cat.pos, nearTome.pos) < 280) {
          const nav = moveToward(obs, cat, nearTome.pos);
          frame.directMoveVector = invertIfReversed(nav.move, reversed);
          frame.aimVector = focusTarget ? dirTo(cat.pos, focusTarget.pos) : nav.move;
          frame.jumpPressed = nav.shouldJump;
          out[cat.id] = frame;
          continue;
        }

        // 9. Refill springs or break nearby mystery box when safe
        if (cat.springs === 0) {
          const nearSpring = obs.darts
            .filter((d) => d.alive && d.grounded && d.collectible && d.pickupDelay <= 0)
            .sort((a, b) => dist(cat.pos, a.pos) - dist(cat.pos, b.pos))[0];
          if (nearSpring && dist(cat.pos, nearSpring.pos) < 220 && dNearestEnemy > 150) {
            const nav = moveToward(obs, cat, nearSpring.pos);
            frame.directMoveVector = invertIfReversed(nav.move, reversed);
            frame.aimVector = nav.move;
            frame.jumpPressed = nav.shouldJump;
            out[cat.id] = frame;
            continue;
          }
        }

        const nearBox = obs.boxes
          .filter((b) => Math.abs((b.z ?? 0) - cat.z) <= 48)
          .sort((a, b) => dist(cat.pos, a.pos) - dist(cat.pos, b.pos))[0];
        if (nearBox && dist(cat.pos, nearBox.pos) < 170 && dNearestEnemy > 190) {
          const dBox = dist(cat.pos, nearBox.pos);
          const dirBox = dirTo(cat.pos, nearBox.pos);
          frame.aimVector = dirBox;
          if (dBox <= obs.config.meleeRange + nearBox.radius) {
            frame.meleePressed = true;
          } else {
            const nav = moveToward(obs, cat, nearBox.pos);
            frame.directMoveVector = invertIfReversed(nav.move, reversed);
            frame.jumpPressed = nav.shouldJump;
          }
          out[cat.id] = frame;
          continue;
        }

        // 10. Low-energy food check (treats or feeder)
        if (energyFrac < 0.35 && dNearestEnemy > 220) {
          const treat = [...obs.treats].sort((a, b) => dist(cat.pos, a.pos) - dist(cat.pos, b.pos))[0];
          const foodTarget =
            treat && dist(cat.pos, treat.pos) < 280
              ? { pos: treat.pos, opened: treat.opened }
              : obs.feeder && obs.feeder.amount > 15 && dist(cat.pos, obs.feeder.bowlPos) < 260
                ? { pos: obs.feeder.bowlPos, opened: true }
                : null;
          if (foodTarget) {
            const df = dist(cat.pos, foodTarget.pos);
            if (df > 45) {
              const nav = moveToward(obs, cat, foodTarget.pos);
              frame.directMoveVector = invertIfReversed(nav.move, reversed);
              frame.aimVector = nav.move;
              frame.jumpPressed = nav.shouldJump;
            } else if (!foodTarget.opened) {
              frame.aimVector = dirTo(cat.pos, foodTarget.pos);
              frame.meleePressed = true;
            } else {
              frame.meleeHeld = true;
            }
            out[cat.id] = frame;
            continue;
          }
        }

        // 11. Combat engagement: coordinate around shared focusTarget (or nearest threat if pressured)
        const target =
          dNearestEnemy < 145 && nearestEnemy
            ? nearestEnemy
            : focusTarget ?? nearestEnemy;

        if (!target) {
          out[cat.id] = {};
          continue;
        }

        const dTarget = dist(cat.pos, target.pos);
        const leadPos = leadTarget(cat, target, obs.config.dartSpeed);
        const aimDir = dirTo(cat.pos, leadPos) ?? dirTo(cat.pos, target.pos);
        const rangedRole = cat.breed === 'hana' || cat.breed === 'didi' || cat.breed === 'milky';
        const effectiveDartRange = obs.config.dartRange * getElevationRangeMult(cat.z);
        const meleeReach =
          obs.config.meleeRange + cat.radius + target.radius + (cat.skillActive === 'scratcher-rampage' ? 32 : 0);

        // Retreat / kite if low HP and enemy is close, or if ranged sniper with springs
        let moveGoal: Vec2 = target.pos;
        if (hpFrac < 0.32 && dTarget < 210 && aliveAllies.length > 1) {
          // Pull back toward squad center
          moveGoal = squadCenter;
        } else if (rangedRole && cat.springs > 0 && dTarget < 220 && cat.skillActive !== 'scratcher-rampage') {
          const away = dirTo(target.pos, cat.pos) ?? { x: 1, y: 0 };
          moveGoal = {
            x: cat.pos.x + away.x * 160,
            y: cat.pos.y + away.y * 160,
          };
        } else {
          // Slight flank offset per cat slot so allies surround instead of clumping
          const flankIdx = obs.myCats.findIndex((c) => c.id === cat.id) - 1;
          const baseDir = dirTo(target.pos, cat.pos) ?? { x: 1, y: 0 };
          const perp = { x: -baseDir.y, y: baseDir.x };
          moveGoal = {
            x: target.pos.x + perp.x * flankIdx * 52,
            y: target.pos.y + perp.y * flankIdx * 52,
          };
        }

        const nav = moveToward(obs, cat, moveGoal);
        frame.directMoveVector = invertIfReversed(nav.move, reversed);
        frame.aimVector = aimDir ?? nav.move;
        frame.jumpPressed = nav.shouldJump;

        // Offensive dash to close onto wounded focus target
        if (
          !rangedRole &&
          cat.dashCooldownTimer <= 0 &&
          cat.energy > 35 &&
          dTarget > meleeReach + 35 &&
          dTarget < 240 &&
          target.hp / target.maxHp < 0.65
        ) {
          frame.dashPressed = true;
        }

        // Melee swipe in range
        if (dTarget <= meleeReach && Math.abs(cat.z - target.z) < 60 && cat.meleeCooldownTimer <= 0) {
          frame.aimVector = dirTo(cat.pos, target.pos);
          frame.meleePressed = true;
        } else if (
          (cat.springs > 0 || cat.megaShotCharges > 0) &&
          cat.dartCooldownTimer <= 0 &&
          dTarget > meleeReach * 0.9 &&
          dTarget < effectiveDartRange * 0.92 &&
          hasClearCombatLOS(obs.arena, cat.pos, target.pos)
        ) {
          frame.aimVector = aimDir;
          frame.dartPressed = true;
        }

        out[cat.id] = frame;
      }

      return out;
    },
  };
}
