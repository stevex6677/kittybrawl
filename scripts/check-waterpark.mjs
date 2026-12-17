import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});

try {
  const { ARENA_MAPS, getArenaVariants, outsideArena } = await server.ssrLoadModule('/src/arena.ts');
  const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
  const { CatAiBrain } = await server.ssrLoadModule('/src/ai/catAi.ts');
  const {
    WATERPARK,
    getWaterElevation,
    isOnDock,
    isSoloKayak,
    canCatBoardKayak,
    kayakHullClosestPoint,
  } = await server.ssrLoadModule('/src/waterpark.ts');

  const baseWp = ARENA_MAPS.find((a) => a.id === 'waterpark');
  assert.ok(baseWp, 'Water Park arena registered in ARENA_MAPS');
  const variants = getArenaVariants(baseWp);
  assert.equal(variants.length, 2, 'Water Park has small and large variants');

  // Verify expanded open-sea areas:
  const refArena = ARENA_MAPS.find((a) => a.id === 'bathroom');
  const refLarge = getArenaVariants(refArena).find((a) => a.size === 'large');
  const refLargeArea = refLarge.width * refLarge.height;
  const wpSmallArea = variants[0].width * variants[0].height;
  const wpLargeArea = variants[1].width * variants[1].height;
  assert.ok(Math.abs(wpSmallArea / refLargeArea - 1.0) < 0.01, `Water Park small area == other large area`);
  assert.ok(Math.abs(wpLargeArea / refLargeArea - 1.5) < 0.01, `Water Park large area == 1.5x other large area`);

  // 1. Validate terrain, waterfall pool, anti-gravity ramps, rapids & channel widths on Small & Large
  for (const arena of variants) {
    const wp = arena.waterpark;
    assert.ok(wp, `${arena.size} waterpark config exists`);
    const [d0, d1] = wp.docks;
    assert.ok(d1.x - (d0.x + d0.w) > 800, `${arena.size} docks are widely disconnected across open lake`);
    assert.ok(wp.waterfallPool && wp.waterfallPool.elevation > 40, `${arena.size} has elevated north waterfall pool`);
    assert.equal(wp.ramps.length, 2, `${arena.size} has twin symmetric anti-gravity upward ramps`);
    assert.ok(wp.rapids.length >= 2, `${arena.size} has express rapid current lanes`);

    // Check smooth elevation continuity across left ramp -> upper waterfall pool -> right ramp
    const [lRamp, rRamp] = wp.ramps;
    const pool = wp.waterfallPool;
    assert.equal(getWaterElevation(arena, { x: lRamp.x - 10, y: lRamp.y + lRamp.h * 0.5 }), 0);
    const midRampZ = getWaterElevation(arena, { x: lRamp.x + lRamp.w * 0.5, y: lRamp.y + lRamp.h * 0.5 });
    assert.ok(midRampZ > 15 && midRampZ < pool.elevation - 5, `Left ramp climbs smoothly (midZ=${midRampZ.toFixed(1)})`);
    assert.equal(getWaterElevation(arena, { x: pool.x + pool.w * 0.5, y: pool.y + pool.h * 0.5 }), pool.elevation);
    assert.ok(rRamp.x === pool.x + pool.w && lRamp.x + lRamp.w === pool.x, 'Ramps join seamlessly to upper pool');

    const lakeProps = arena.obstacles.filter((o) => o.prop);
    assert.ok(lakeProps.length >= 4, `${arena.size} has sea cover obstacles`);
    assert.ok(lakeProps.every((o) => !o.jumpable), `${arena.size} has ZERO landable islands in the lake`);

    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(isOnDock(d0, sp) || isOnDock(d1, sp), `${arena.size} spawn ${idx} sits on a starting dock`);
      assert.ok(!outsideArena(arena, sp, 4), `${arena.size} spawn ${idx} inside buoy perimeter`);
    }

    const rectGap = (a, b) => {
      const gx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
      const gy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
      return Math.hypot(gx, gy);
    };
    for (let i = 0; i < lakeProps.length; i++) {
      const a = lakeProps[i];
      assert.ok(a.y - wp.buoyInset >= 180, `${arena.size} north buoy lane >= 180px`);
      assert.ok(arena.height - wp.buoyInset - (a.y + a.h) >= 180, `${arena.size} south buoy lane >= 180px`);
      assert.ok(a.x - (d0.x + d0.w) >= 180, `${arena.size} left dock lane >= 180px`);
      assert.ok(d1.x - (a.x + a.w) >= 180, `${arena.size} right dock lane >= 180px`);
      for (let j = i + 1; j < lakeProps.length; j++) {
        const b = lakeProps[j];
        const gap = rectGap(a, b);
        assert.ok(gap >= 180, `${arena.size} obstacle gap (${gap.toFixed(1)}px) >= 180px`);
      }
    }
    console.log(`${arena.size}: waterfall pool (z=${pool.elevation}), 2 upward ramps, ${wp.rapids.length} rapids, ${lakeProps.length} sea cover, all lanes >= 180px`);
  }

  const idle = {
    directMoveVector: null,
    aimVector: null,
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

  function makeEngine(teamSizes, cfgOverride = {}) {
    const [redN, blueN] = teamSizes;
    const total = redN + blueN;
    const teams = [...Array(redN).fill(0), ...Array(blueN).fill(1)];
    const hooks = { paddle: 0, board: 0, swap: 0, splash: 0, fishEat: 0, school: 0, tome: 0 };
    const eng = new GameEngine(
      { ...DEFAULT_CONFIG, energyDrainMinutes: 0, maxBombs: 0, maxBreakableBoxes: 0, ...cfgOverride },
      {
        onPaddleStroke: () => hooks.paddle++,
        onBoatBoard: () => hooks.board++,
        onBoatSwap: () => hooks.swap++,
        onWaterSplash: () => hooks.splash++,
        onFishEat: () => hooks.fishEat++,
        onFishSchoolSpawn: () => hooks.school++,
        onTomePickup: () => hooks.tome++,
      },
      total
    );
    eng.setTeams(teams);
    eng.setArena('waterpark', 'small');
    eng.paused = false;
    return { eng, hooks };
  }

  function stepN(eng, n, perPlayer = {}) {
    for (let i = 0; i < n; i++) {
      const frames = eng.players.map((p) => ({ ...idle, ...(perPlayer[p.id] ?? {}) }));
      eng.step(1 / 60, frames);
    }
  }

  // 2. Verify kayak counts across 1v1 .. 5v5
  for (const n of [1, 2, 3, 4, 5]) {
    const { eng } = makeEngine([n, n]);
    const expectedPerSide = Math.ceil(n / 2);
    assert.equal(eng.kayaks.filter((k) => k.homeSide === 0).length, expectedPerSide);
    assert.equal(eng.kayaks.filter((k) => k.homeSide === 1).length, expectedPerSide);
  }
  console.log('Kayak counts verified for 1v1..5v5');

  // 3. Plan A Solo Full-Control (ZERO seat switching!) + 8-way steering + Paddle Bash + Hold Jump Disembark
  {
    const { eng, hooks } = makeEngine([1, 1]);
    const [r0, b0] = eng.players;
    const boat = eng.kayaks[0];
    const dockL = eng.arena.waterpark.docks[0];

    // On-foot dock clamping
    stepN(eng, 30, { 0: { directMoveVector: { x: 1, y: 0 } } });
    assert.ok(isOnDock(dockL, r0.pos), 'On-foot cat stays clamped on dock planks');

    // Board solo with Jump
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.kayakId, 0);
    assert.equal(isSoloKayak(boat), true);
    assert.ok(hooks.board > 0);

    // Gradual acceleration from 0 & smooth coasting deceleration inertia!
    boat.pos = { x: 700, y: 580 };
    boat.angle = 0;
    boat.vel = { x: 0, y: 0 };
    boat.paddleSpool = 0;
    stepN(eng, 15, { 0: { directMoveVector: { x: 1, y: 0 } } }); // 0.25s from standstill
    const spdEarly = Math.hypot(boat.vel.x, boat.vel.y);
    assert.ok(spdEarly > 10 && spdEarly < WATERPARK.kayak.maxSpeed * 0.45, `Starts gradually from 0 (0.25s spd=${spdEarly.toFixed(1)})`);
    stepN(eng, 85, { 0: { directMoveVector: { x: 1, y: 0 } } }); // steady cruise (~1.67s total)
    const spdCruise = Math.hypot(boat.vel.x, boat.vel.y);
    assert.ok(spdCruise > spdEarly * 3 && spdCruise > 240, `Builds smoothly up to cruise speed (spd=${spdCruise.toFixed(1)})`);
    // Release input -> coasts smoothly and decelerates gradually over water!
    stepN(eng, 30); // 0.5s coasting
    const spdCoastHalf = Math.hypot(boat.vel.x, boat.vel.y);
    assert.ok(spdCoastHalf > spdCruise * 0.6 && spdCoastHalf < spdCruise * 0.8, `Decelerates smoothly with water glide inertia (0.5s coast=${spdCoastHalf.toFixed(1)} vs ${spdCruise.toFixed(1)})`);

    // 8-way steering South!
    boat.pos = { x: 700, y: 580 };
    boat.angle = 0;
    boat.vel = { x: 0, y: 0 };
    stepN(eng, 65, { 0: { directMoveVector: { x: 0, y: 1 } } });
    assert.ok(boat.vel.y > 120 && boat.angle > 0.8, `8-way direct stick turns & propels South (vy=${boat.vel.y.toFixed(1)}, ang=${boat.angle.toFixed(2)})`);

    // Tap Jump in open water while solo -> MUST NOT swap seats or lock out steering!
    stepN(eng, 25);
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'driver', 'Solo tap Jump in open water never disrupts solo full-control');

    // Solo Simultaneous Steer + Fire without swapping seats!
    const blueBoat = eng.kayaks[1];
    stepN(eng, 1, { 1: { jumpPressed: true } });
    boat.pos = { x: 700, y: 580 };
    boat.angle = 0;
    boat.vel = { x: 0, y: 0 };
    blueBoat.pos = { x: 960, y: 580 };
    blueBoat.angle = Math.PI;
    blueBoat.vel = { x: 0, y: 0 };
    const b0HpBefore = b0.hp;
    stepN(eng, 1, { 0: { directMoveVector: { x: 1, y: 0 }, dartPressed: true } });
    stepN(eng, 35, { 0: { directMoveVector: { x: 1, y: 0 } } });
    assert.ok(boat.vel.x > 65, 'Solo captain keeps moving smoothly while firing!');
    assert.ok(b0.hp < b0HpBefore, 'Solo quick-tap water jet hit enemy boat while moving!');
    assert.equal(b0.waterpark.wet, undefined, 'Wetness completely removed from Water Park!');

    // Solo Hold Jump near dock disembarks cleanly!
    boat.pos = { ...boat.homePos };
    boat.vel = { x: 0, y: 0 };
    stepN(eng, 35, { 0: { jumpPressed: false, jumpHeld: false } });
    stepN(eng, 1, { 0: { jumpPressed: true, jumpHeld: true } });
    stepN(eng, 30, { 0: { jumpHeld: true } });
    assert.equal(r0.waterpark.kayakId, null, 'Solo captain disembarks cleanly via Hold Jump near dock');
    console.log('Plan A Solo Full-Control (8-way steer + simultaneous fire + no wetness + dock exit) verified');
  }

  // 4. Anti-Gravity Upward Rapid Ramp Climb -> Upper Waterfall Pool -> One-Way Waterfall Block & Plunge Boost!
  {
    const { eng } = makeEngine([1, 1]);
    const [r0] = eng.players;
    const boat = eng.kayaks[0];
    const wp = eng.arena.waterpark;
    const lRamp = wp.ramps[0];
    const pool = wp.waterfallPool;

    stepN(eng, 1, { 0: { jumpPressed: true } });

    // 4a. Lower boat CANNOT swim up the waterfall face from the south!
    boat.pos = { x: pool.x + pool.w * 0.5, y: pool.dropEdgeY + 45 };
    boat.z = 0;
    boat.angle = -Math.PI / 2;
    boat.vel = { x: 0, y: 0 };
    stepN(eng, 45, { 0: { directMoveVector: { x: 0, y: -1 } } });
    assert.ok(
      boat.pos.y >= pool.dropEdgeY + WATERPARK.kayak.hullRadius - 2 && boat.z < 5,
      `One-way waterfall cliff blocks lower boats from swimming up (y=${boat.pos.y.toFixed(1)}, lip=${pool.dropEdgeY}, z=${boat.z.toFixed(1)})`
    );

    // 4b. Enter the Left Anti-Gravity Upward Rapid Ramp -> climbs smoothly to z = pool.elevation!
    boat.pos = { x: lRamp.x + 25, y: lRamp.y + lRamp.h * 0.5 };
    boat.z = 0;
    boat.angle = 0;
    boat.vel = { x: 0, y: 0 };
    // Even with NO player input, the anti-gravity upward rapid carries the boat right up to the waterfall head!
    stepN(eng, 95);
    assert.ok(
      boat.pos.x > pool.x + 20 && boat.z >= pool.elevation - 4,
      `Anti-gravity upward rapid carried kayak onto the Upper Waterfall Pool! (x=${boat.pos.x.toFixed(1)}, z=${boat.z.toFixed(1)})`
    );

    // 4c. Sail south off the waterfall lip -> triggers Plunge Arc -> Splashdown Boost + Instant Full Water Refill!
    boat.pos = { x: pool.x + pool.w * 0.5, y: pool.dropEdgeY - 25 };
    boat.z = pool.elevation;
    boat.angle = Math.PI / 2;
    boat.vel = { x: 0, y: 120 };
    boat.gunWater = 1;
    boat.gunWaterRefill = 0;
    let sawPlungeAirborne = false;
    for (let i = 0; i < 90; i++) {
      stepN(eng, 1, { 0: { directMoveVector: { x: 0, y: 1 } } });
      if (boat.plungeTimer > 0 && boat.z > 8 && boat.z < pool.elevation - 5) {
        sawPlungeAirborne = true;
      }
      if (sawPlungeAirborne && boat.z === 0 && boat.plungeBoostTimer > 0) break;
    }
    assert.ok(sawPlungeAirborne, 'Kayak plunged airborne down the waterfall drop!');
    assert.equal(boat.z, 0, 'Kayak splashed down into the lower lagoon');
    assert.ok(boat.plungeBoostTimer > 0.8, `Splashdown granted surfing boost (${boat.plungeBoostTimer.toFixed(2)}s)`);
    assert.equal(boat.gunWater, WATERPARK.gun.capacity, 'Waterfall splashdown instantly refilled water tank to 5/5!');
    console.log('Anti-gravity upward ramp climb, one-way waterfall cliff & waterfall plunge splashdown boost verified');
  }

  // 5. South Express Rapid Current Boost & Movement-Coupled Water Tank Refill!
  {
    const { eng } = makeEngine([1, 1]);
    const boat = eng.kayaks[0];
    const rapid = eng.arena.waterpark.rapids[0]; // Eastbound rapid
    stepN(eng, 1, { 0: { jumpPressed: true } });

    // Stationary water refill rate (slow!) vs Rapid water refill rate (super fast!)
    boat.pos = { x: 700, y: 580 };
    boat.vel = { x: 0, y: 0 };
    boat.gunWater = 0;
    boat.gunWaterRefill = 0;
    boat.gunRefillDelay = 0;
    stepN(eng, 60); // 1 second parked
    const idleGain = boat.gunWater + boat.gunWaterRefill;

    boat.pos = { x: rapid.x + 80, y: rapid.y + rapid.h * 0.5 };
    boat.vel = { x: 0, y: 0 };
    boat.angle = 0;
    boat.gunWater = 0;
    boat.gunWaterRefill = 0;
    boat.gunRefillDelay = 0;
    stepN(eng, 60); // 1 second carried by express rapid!
    const rapidGain = boat.gunWater + boat.gunWaterRefill;
    assert.ok(boat.vel.x > 180, `Express rapid accelerated boat East (vx=${boat.vel.x.toFixed(1)})`);
    assert.ok(rapidGain > idleGain * 3.5, `Rapid/moving water refill (${rapidGain.toFixed(2)}) >> idle refill (${idleGain.toFixed(2)})`);
    console.log(`Express rapid boost & movement-coupled pump verified (idle=${idleGain.toFixed(2)}/s vs rapid=${rapidGain.toFixed(2)}/s)`);
  }

  // 6. Tandem 2v2 Cooperation, Optional Swap, and Instant Seamless Solo Takeover on Teammate KO!
  {
    const { eng, hooks } = makeEngine([2, 2]);
    const [r0, r1] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    const boat = eng.kayaks[0];
    r0.pos = { x: dockL.x + dockL.w - 18, y: boat.pos.y };
    r1.pos = { x: dockL.x + dockL.w - 18, y: boat.pos.y + 8 };
    stepN(eng, 1, { 0: { jumpPressed: true } });
    stepN(eng, 1, { 1: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'driver');
    assert.equal(r1.waterpark.seat, 'gunner');

    // Tandem optional swap via Jump
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'gunner');
    assert.equal(r1.waterpark.seat, 'driver');
    assert.ok(hooks.swap > 0);

    // Driver (r1) gets KO'd -> Gunner (r0) INSTANTLY takes over as Solo Captain without losing control!
    r1.hp = 0;
    stepN(eng, 2);
    assert.equal(isSoloKayak(boat), true, 'Boat transitions cleanly to Solo mode after teammate KO');
    assert.equal(boat.driverId, r0.id, 'Surviving Gunner promoted seamlessly to Solo Captain');
    assert.equal(r0.waterpark.seat, 'driver');

    // Skills remain disabled on Water Park
    eng.fillSkillMeter(0);
    stepN(eng, 30, { 0: { jumpHeld: true } });
    assert.equal(r0.skillMeter, 0);
    console.log('Tandem coop, optional swap & instant seamless solo takeover on KO verified');
  }

  // 7. Boat-shared Energy-only fish eating + Supply Crates + Sea Mines + KO fall into water
  {
    const { eng } = makeEngine([2, 2], { maxBombs: 2, maxBreakableBoxes: 2, tomeDropChancePct: 100 });
    const [r0, r1] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    const redBoat = eng.kayaks[0];
    r0.pos = { x: dockL.x + dockL.w - 18, y: redBoat.pos.y };
    r1.pos = { x: dockL.x + dockL.w - 18, y: redBoat.pos.y };
    stepN(eng, 1, { 0: { jumpPressed: true } });
    stepN(eng, 1, { 1: { jumpPressed: true } });

    redBoat.pos = { x: 640, y: 560 };
    r0.hp = 60;
    r1.hp = 60;
    r0.energy = 50;
    r1.energy = 50;
    r0.healPackRemaining = 50;
    r1.healPackRemaining = 50;
    eng.waterFish = [{
      id: 999,
      pos: { x: redBoat.pos.x + 25, y: redBoat.pos.y },
      angle: 0,
      radius: 24,
      amount: 30,
      maxAmount: 30,
      variant: 0,
      spawnAnimTimer: 0,
      pulsePhase: 0,
      hopPhase: 0,
      activeEaters: 0,
    }];
    // Idle near fish with Healing Pack must NOT auto-eat OR auto-heal!
    stepN(eng, 45);
    assert.equal(r0.hp, 60, 'Driver does NOT auto-heal with Healing Pack while idle');
    assert.equal(r1.hp, 60, 'Gunner does NOT auto-heal with Healing Pack while idle');
    assert.equal(r0.energy, 50, 'Boat does NOT auto-eat fish without holding Paw');
    assert.equal(r1.energy, 50, 'Boat does NOT auto-eat fish without holding Paw');

    // Holding Paw near fish eats & shares Energy first (without auto-healing simultaneously)
    stepN(eng, 40, { 0: { meleeHeld: true } });
    assert.equal(r0.hp, 60);
    assert.equal(r1.hp, 60);
    assert.ok(r0.energy > 60 && Math.abs(r0.energy - r1.energy) < 0.1, 'Hold-Paw fish energy shared equally across boat');

    // Away from fish (clear fish), idle still must NOT auto-heal; Hold Paw manually heals both Driver & Gunner!
    eng.waterFish = [];
    stepN(eng, 45);
    assert.equal(r0.hp, 60, 'Driver does NOT auto-heal away from fish while idle');
    assert.equal(r1.hp, 60, 'Gunner does NOT auto-heal away from fish while idle');
    stepN(eng, 45, { 0: { meleeHeld: true }, 1: { meleeHeld: true } });
    assert.ok(r0.hp > 62 && r0.healPackRemaining < 48, 'Driver manually heals with Hold Paw');
    assert.ok(r1.hp > 62 && r1.healPackRemaining < 48, 'Gunner manually heals with Hold Paw');
    // Releasing Paw stops healing immediately
    const r0HpStopped = r0.hp;
    stepN(eng, 30);
    assert.equal(r0.hp, r0HpStopped, 'Releasing Paw stops Healing Pack recovery immediately');
    r0.healPackRemaining = 0;
    r1.healPackRemaining = 0;

    // Supply crate ramming shares buff
    eng.boxes = [{ id: 777, pos: { x: redBoat.pos.x + 10, y: redBoat.pos.y }, radius: 19, angle: 0, spawnAnimTimer: 0, pulsePhase: 0 }];
    stepN(eng, 3);
    assert.equal(eng.boxes.length, 0, 'Kayak ramming breaks floating supply crate');

    // Sea Mine blast
    eng.bombs = [{ id: 888, pos: { x: redBoat.pos.x + 30, y: redBoat.pos.y + 12 }, radius: 20, spawnAnimTimer: 0, pulsePhase: 0 }];
    const hpPreMine = r0.hp;
    stepN(eng, 3);
    assert.equal(eng.bombs.length, 0, 'Sea Mine detonates on kayak hull contact');
    assert.ok(r0.hp < hpPreMine, 'Sea Mine damages kayak crew');

    // OOB buoy drain -> KO falls into water
    r0.hp = 1;
    redBoat.pos = { x: 10, y: 10 };
    stepN(eng, 15);
    assert.equal(r0.hp, 0);
    assert.equal(r0.waterpark.fellInWater, true);
    stepN(eng, 45);
    assert.equal(r0.waterpark.fallSplashed, true);
    console.log('Fish energy sharing, supply crates, sea mines & KO water-fall verified');
  }

  // 8. Full 1v1 (Solo Plan A) AND 2v2 (Tandem) AI Naval Battle Simulations!
  for (const mode of [[1, 1], [2, 2]]) {
    const { eng } = makeEngine(mode, { maxBombs: 2, maxBreakableBoxes: 2, energyDrainMinutes: 1.5 });
    const brains = eng.players.map((p) => new CatAiBrain(p.id, 'difficult'));
    let cumulativeDist = 0;
    let shotsFired = 0;
    const prevPos = eng.kayaks.map((k) => ({ x: k.pos.x, y: k.pos.y }));
    const seenDartIds = new Set();
    for (let i = 0; i < 60 * 12; i++) {
      const frames = brains.map((b) => b.buildFrame(eng, 1 / 60));
      eng.step(1 / 60, frames);
      for (let kIdx = 0; kIdx < eng.kayaks.length; kIdx++) {
        const k = eng.kayaks[kIdx];
        cumulativeDist += Math.hypot(k.pos.x - prevPos[kIdx].x, k.pos.y - prevPos[kIdx].y);
        prevPos[kIdx] = { x: k.pos.x, y: k.pos.y };
      }
      for (const d of eng.darts) {
        if (!seenDartIds.has(d.id)) {
          seenDartIds.add(d.id);
          shotsFired++;
        }
      }
      if (eng.winnerId !== null) break;
    }
    const boardedCount = eng.players.filter((p) => p.waterpark?.kayakId !== null || p.hp <= 0).length;
    assert.ok(boardedCount >= mode[0] + mode[1], `All AI cats boarded kayaks in ${mode[0]}v${mode[1]}`);
    for (const k of eng.kayaks) {
      assert.ok(Number.isFinite(k.pos.x) && Number.isFinite(k.pos.y) && Number.isFinite(k.z) && Number.isFinite(k.angle));
    }
    assert.ok(cumulativeDist > 600, `${mode[0]}v${mode[1]} AI kayaks actively navigated (traveled=${cumulativeDist.toFixed(0)}px)`);
    assert.ok(shotsFired >= 2, `${mode[0]}v${mode[1]} AI actively fired water jets (shots=${shotsFired})`);
    console.log(`${mode[0]}v${mode[1]} AI naval battle verified (traveled=${cumulativeDist.toFixed(0)}px, shots=${shotsFired})`);
  }

  console.log('ALL Water Park checks PASSED!');
} finally {
  await server.close();
}
