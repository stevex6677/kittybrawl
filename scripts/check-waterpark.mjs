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
    isOnDock,
    canCatBoardKayak,
    kayakHullClosestPoint,
  } = await server.ssrLoadModule('/src/waterpark.ts');

  const baseWp = ARENA_MAPS.find((a) => a.id === 'waterpark');
  assert.ok(baseWp, 'Water Park arena registered in ARENA_MAPS');
  const variants = getArenaVariants(baseWp);
  assert.equal(variants.length, 2, 'Water Park has small and large variants');

  // Verify expanded open-sea areas:
  // Small area == other arenas' Large area (2x scaled base); Large area == 1.5x other arenas' Large (3x scaled base)
  const refArena = ARENA_MAPS.find((a) => a.id === 'bathroom');
  const refLarge = getArenaVariants(refArena).find((a) => a.size === 'large');
  const refLargeArea = refLarge.width * refLarge.height;
  const wpSmallArea = variants[0].width * variants[0].height;
  const wpLargeArea = variants[1].width * variants[1].height;
  assert.ok(Math.abs(wpSmallArea / refLargeArea - 1.0) < 0.01, `Water Park small area == other large area (ratio=${(wpSmallArea / refLargeArea).toFixed(3)})`);
  assert.ok(Math.abs(wpLargeArea / refLargeArea - 1.5) < 0.01, `Water Park large area == 1.5x other large area (ratio=${(wpLargeArea / refLargeArea).toFixed(3)})`);

  // 1. Validate terrain & channel widths on Small & Large
  for (const arena of variants) {
    assert.ok(arena.waterpark, `${arena.size} waterpark config exists`);
    const [d0, d1] = arena.waterpark.docks;
    assert.ok(d1.x - (d0.x + d0.w) > 800, `${arena.size} docks are widely disconnected across open lake`);
    const lakeProps = arena.obstacles.filter((o) => o.prop);
    assert.ok(lakeProps.length >= 4, `${arena.size} has sea cover obstacles`);
    assert.ok(
      lakeProps.every((o) => !o.jumpable),
      `${arena.size} has ZERO landable islands in the lake`
    );

    // Check every spawn sits cleanly inside one of the two starting docks
    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(
        isOnDock(d0, sp) || isOnDock(d1, sp),
        `${arena.size} spawn ${idx} sits on a starting dock`
      );
      assert.ok(!outsideArena(arena, sp, 4), `${arena.size} spawn ${idx} inside buoy perimeter`);
    }

    // Check channel clearances >= 180px across all breakwater walls, buoys, docks & buoy perimeter!
    const rectGap = (a, b) => {
      const gx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)));
      const gy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
      return Math.hypot(gx, gy);
    };
    for (let i = 0; i < lakeProps.length; i++) {
      const a = lakeProps[i];
      assert.ok(a.y - arena.waterpark.buoyInset >= 180, `${arena.size} north buoy lane >= 180px`);
      assert.ok(arena.height - arena.waterpark.buoyInset - (a.y + a.h) >= 180, `${arena.size} south buoy lane >= 180px`);
      assert.ok(a.x - (d0.x + d0.w) >= 180, `${arena.size} left dock lane >= 180px`);
      assert.ok(d1.x - (a.x + a.w) >= 180, `${arena.size} right dock lane >= 180px`);
      for (let j = i + 1; j < lakeProps.length; j++) {
        const b = lakeProps[j];
        const gap = rectGap(a, b);
        assert.ok(gap >= 180, `${arena.size} obstacle gap (${gap.toFixed(1)}px) >= 180px`);
      }
    }
    console.log(`${arena.size}: docks disconnected, 0 landable islands, ${lakeProps.length} sea obstacles, all lanes >= 180px`);
  }

  const idle = {
    directMoveVector: null,
    aimVector: null,
    moveTaps: 0,
    brakeTaps: 0,
    dashPressed: false,
    jumpPressed: false,
    meleePressed: false,
    meleeHeld: false,
    dartPressed: false,
    dartHeld: false,
  };

  function makeEngine(teamSizes, cfgOverride = {}) {
    const [redN, blueN] = teamSizes;
    const total = redN + blueN;
    const teams = [...Array(redN).fill(0), ...Array(blueN).fill(1)];
    const hooks = {
      paddle: 0,
      board: 0,
      swap: 0,
      splash: 0,
      fishEat: 0,
      school: 0,
      tome: 0,
    };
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
    const leftBoats = eng.kayaks.filter((k) => k.homeSide === 0).length;
    const rightBoats = eng.kayaks.filter((k) => k.homeSide === 1).length;
    assert.equal(leftBoats, expectedPerSide, `${n}v${n} left kayaks = ${expectedPerSide}`);
    assert.equal(rightBoats, expectedPerSide, `${n}v${n} right kayaks = ${expectedPerSide}`);
  }
  console.log('Kayak counts verified for 1v1..5v5');

  // 3. Dock clamping, boarding, disembarking, enemy hijack, anti-enemy boarding, unmanned drift-back
  {
    const { eng, hooks } = makeEngine([2, 2]);
    const [r0, r1, b0, b1] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    // Try walking straight east off left dock into open lake -> must stay clamped to dock!
    stepN(eng, 40, { 0: { directMoveVector: { x: 1, y: 0 } } });
    assert.ok(isOnDock(dockL, r0.pos), 'On-foot cat stays clamped on dock planks');

    // Board Red kayak with Jump (r0 -> driver, r1 -> gunner!)
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.kayakId, 0, 'r0 boarded left kayak');
    assert.equal(r0.waterpark.seat, 'driver', 'first boarder takes driver seat');
    assert.ok(hooks.board > 0, 'board sound hook fired');

    // Move r1 close to kayak & board -> takes gunner seat
    r1.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    stepN(eng, 1, { 1: { jumpPressed: true } });
    assert.equal(r1.waterpark.kayakId, 0, 'r1 boarded same team kayak');
    assert.equal(r1.waterpark.seat, 'gunner', 'second teammate takes gunner seat');

    // Enemy b0 CANNOT board occupied Red kayak!
    assert.equal(canCatBoardKayak(b0, eng.kayaks[0], eng.players), false, 'Enemy cannot board occupied kayak');

    // Tapping Dash alone near dock MUST NOT accidentally disembark (triggers Kayak Dash instead)!
    stepN(eng, 25); // clear boardCooldown
    stepN(eng, 1, { 0: { dashPressed: true } });
    assert.equal(r0.waterpark.kayakId, 0, 'Plain Dash near dock does NOT accidentally disembark');

    // Deliberate disembark combo (Hold Paw + Press Dash near dock) -> disembarks cleanly!
    eng.kayaks[0].pos = { ...eng.kayaks[0].homePos };
    eng.kayaks[0].vel = { x: 0, y: 0 };
    r0.dashTimer = 0;
    r0.dashCooldownTimer = 0;
    stepN(eng, 1, {
      0: { meleeHeld: true, dashPressed: true },
      1: { meleeHeld: true, dashPressed: true },
    });
    assert.equal(r0.waterpark.kayakId, null, 'r0 disembarked back onto dock via Hold Paw + Dash');
    assert.equal(r1.waterpark.kayakId, null, 'r1 disembarked back onto dock via Hold Paw + Dash');
    assert.equal(canCatBoardKayak(b0, eng.kayaks[0], eng.players), true, 'Empty kayak can be hijacked by enemy');

    // Unmanned kayak left in middle of lake auto-drifts back to its home dock!
    const boat = eng.kayaks[0];
    const homeX = boat.homePos.x;
    boat.pos = { x: 600, y: 450 };
    boat.vel = { x: 0, y: 0 };
    boat.emptyTimer = 0;
    // Step 8 seconds (delay + drift)
    stepN(eng, 60 * 8);
    assert.ok(boat.pos.x < 520, `Unmanned kayak auto-drifted back toward home dock (x=${boat.pos.x.toFixed(1)}, home=${homeX.toFixed(1)})`);
    console.log('Dock clamping, boarding/disembarking, hijack & unmanned auto-drift verified');
  }

  // 4. Boat-relative Driver controls, water glide inertia & realistic paddle animation modes!
  {
    const { eng, hooks } = makeEngine([1, 1]);
    const [r0] = eng.players;
    const boat = eng.kayaks[0];
    stepN(eng, 1, { 0: { jumpPressed: true } });
    boat.pos = { x: 600, y: 450 };
    boat.angle = 0; // facing East (+X)
    boat.vel = { x: 0, y: 0 };
    boat.angVel = 0;

    // Straight forward (W -> y = -1): accelerates along +X, alternating paddles!
    stepN(eng, 35, { 0: { directMoveVector: { x: 0, y: -1 } } });
    assert.ok(boat.vel.x > 100 && Math.abs(boat.vel.y) < 5, `Forward paddles along bow (+X): vx=${boat.vel.x.toFixed(1)}`);
    assert.equal(boat.paddleMode, 'forward', 'Straight forward uses alternating paddle mode');
    assert.ok(hooks.paddle > 0, 'Paddle splash sound triggered');

    // Release input -> glides with water inertia (does NOT stop instantaneously!)
    const vxBeforeCoast = boat.vel.x;
    stepN(eng, 10);
    assert.ok(boat.vel.x > vxBeforeCoast * 0.5 && boat.vel.x < vxBeforeCoast, 'Kayak glides smoothly with water inertia');

    // Turn LEFT (A -> x = -1): decreases angle (CCW), ONLY right paddle dips!
    boat.vel = { x: 0, y: 0 };
    boat.angVel = 0;
    boat.angle = 0;
    let sawRightDip = false;
    let sawLeftDipDuringLeftTurn = false;
    for (let i = 0; i < 45; i++) {
      stepN(eng, 1, { 0: { directMoveVector: { x: -1, y: 0 } } });
      if (boat.rightBladeDip > 0.3) sawRightDip = true;
      if (i > 12 && boat.leftBladeDip > 0.05) sawLeftDipDuringLeftTurn = true;
    }
    assert.equal(boat.paddleMode, 'turn-left');
    assert.ok(boat.angle < -0.3 && boat.angVel < -0.5, `Left steer turns CCW smoothly (ang=${boat.angle.toFixed(2)})`);
    assert.ok(sawRightDip && !sawLeftDipDuringLeftTurn, 'Turning LEFT strokes ONLY right paddle');

    // Turn RIGHT (D -> x = +1): increases angle (CW), ONLY left paddle dips!
    boat.angVel = 0;
    boat.angle = 0;
    let sawLeftDip = false;
    let sawRightDipDuringRightTurn = false;
    for (let i = 0; i < 45; i++) {
      stepN(eng, 1, { 0: { directMoveVector: { x: 1, y: 0 } } });
      if (boat.leftBladeDip > 0.3) sawLeftDip = true;
      if (i > 12 && boat.rightBladeDip > 0.05) sawRightDipDuringRightTurn = true;
    }
    assert.equal(boat.paddleMode, 'turn-right');
    assert.ok(boat.angle > 0.3 && boat.angVel > 0.5, `Right steer turns CW smoothly (ang=${boat.angle.toFixed(2)})`);
    assert.ok(sawLeftDip && !sawRightDipDuringRightTurn, 'Turning RIGHT strokes ONLY left paddle');

    // Boat-relative forward when facing South (angle = +PI/2): pressing Up (y = -1) moves along +Y!
    boat.angle = Math.PI / 2;
    boat.vel = { x: 0, y: 0 };
    boat.angVel = 0;
    stepN(eng, 30, { 0: { directMoveVector: { x: 0, y: -1 } } });
    assert.ok(boat.vel.y > 90 && Math.abs(boat.vel.x) < 10, `Boat-relative forward moves along bow (+Y when facing South): vy=${boat.vel.y.toFixed(1)}`);

    // Verify 50% longer kayak hull & Driver Kayak Power-Stroke Dash surge!
    const totalLen = 2 * (WATERPARK.kayak.spineHalf + WATERPARK.kayak.hullRadius);
    assert.ok(totalLen >= 170, `Kayak length scaled +50% (len=${totalLen})`);
    boat.pos = { x: 600, y: 450 };
    boat.angle = 0;
    boat.vel = { x: 0, y: 0 };
    r0.energy = 100;
    r0.dashCooldownTimer = 0;
    r0.dashTimer = 0;
    stepN(eng, 1, { 0: { dashPressed: true } });
    assert.ok(boat.dashTimer > 0.2, 'Driver Dash activates Kayak Power-Stroke surge timer');
    assert.ok(boat.vel.x > 300, `Driver Dash surges forward along bow (vx=${boat.vel.x.toFixed(1)})`);
    assert.ok(r0.energy < 100 && r0.dashCooldownTimer > 0, 'Driver Dash spends energy and triggers cooldown');
    stepN(eng, 8);
    assert.equal(boat.paddleMode, 'forward', 'Active forward Kayak Dash drives rapid power-paddling');

    // Gunner Water-Jet Evasive Recoil Dash (pushes opposite gun aim direction!)
    stepN(eng, 45); // clear dash cooldown & timer
    stepN(eng, 1, { 0: { jumpPressed: true } }); // solo-switch to Gunner
    assert.equal(r0.waterpark.seat, 'gunner');
    boat.pos = { x: 600, y: 450 };
    boat.angle = 0;
    boat.gunRelAngle = 0;
    boat.vel = { x: 0, y: 0 };
    r0.energy = 100;
    r0.dashCooldownTimer = 0;
    r0.dashTimer = 0;
    stepN(eng, 1, { 0: { dashPressed: true } });
    assert.ok(boat.vel.x < -200, `Gunner Dash fires evasive water-jet recoil opposite aim (vx=${boat.vel.x.toFixed(1)})`);
    assert.ok(boat.gunRecoil > 0.1, 'Gunner Dash triggers water-gun recoil visual');
    console.log('Boat-relative controls, Kayak Dash (Driver + Gunner), water glide inertia & realistic paddles verified');
  }

  // 5. Gunner forward-sector clamping (non-360°!) + Rigid-Body Torque Physics (bow vs stern vs midship!)
  {
    const { eng } = makeEngine([1, 1]);
    const [r0, b0] = eng.players;
    // Board both boats
    stepN(eng, 1, { 0: { jumpPressed: true }, 1: { jumpPressed: true } });
    // Solo-switch r0 to Gunner with Jump!
    stepN(eng, 20);
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'gunner', 'Solo Jump switched r0 to Gunner');

    const redBoat = eng.kayaks[0];
    const blueBoat = eng.kayaks[1];
    redBoat.pos = { x: 600, y: 240 };
    redBoat.angle = Math.PI / 2; // facing South toward blueBoat!
    redBoat.vel = { x: 0, y: 0 };
    redBoat.angVel = 0;

    // Test forward-cone clamping: try aiming straight North (-PI/2 = behind the kayak!)
    stepN(eng, 30, { 0: { aimVector: { x: 0, y: -1 } } });
    assert.ok(
      Math.abs(redBoat.gunRelAngle) <= WATERPARK.gun.halfArc + 1e-4,
      `Gunner turret strictly clamped inside ±${Math.round((WATERPARK.gun.halfArc * 180) / Math.PI)}° forward arc (got ${(redBoat.gunRelAngle * 180 / Math.PI).toFixed(1)}°)`
    );

    // Helper: fire a water jet straight South (angle = +PI/2) at a target X offset along blueBoat in open water
    const testX = eng.arena.width * 0.5;
    const testHitAtOffset = (xOffset) => {
      blueBoat.pos = { x: testX - xOffset, y: 345 };
      blueBoat.angle = 0; // facing East (+X): bow is at +X, stern is at -X
      blueBoat.vel = { x: 0, y: 0 };
      blueBoat.angVel = 0;
      b0.hp = b0.maxHp;
      redBoat.pos = { x: testX, y: 205 };
      redBoat.angle = Math.PI / 2;
      redBoat.gunRelAngle = 0;
      redBoat.gunTargetRelAngle = 0;
      r0.dartCooldownTimer = 0;
      eng.darts = [];
      stepN(eng, 1, { 0: { aimVector: { x: 0, y: 1 }, dartPressed: true } });
      stepN(eng, 15);
      return { angVel: blueBoat.angVel, vy: blueBoat.vel.y, hpLost: b0.maxHp - b0.hp, wet: b0.waterpark.wet };
    };

    const bowHit = testHitAtOffset(+58);   // jet hits blueBoat's BOW (+X) moving South (+Y) -> r×I > 0 (CW)
    const sternHit = testHitAtOffset(-58); // jet hits blueBoat's STERN (-X) moving South (+Y) -> r×I < 0 (CCW fishtail!)
    const midHit = testHitAtOffset(0);     // jet hits blueBoat's MIDSHIP -> ~0 torque, pure +Y push!

    assert.ok(bowHit.angVel > 0.4, `Bow hit creates CW torque deflection (angVel=${bowHit.angVel.toFixed(2)})`);
    assert.ok(sternHit.angVel < -0.4, `Stern hit creates CCW fishtail torque (angVel=${sternHit.angVel.toFixed(2)})`);
    assert.ok(Math.abs(midHit.angVel) < 0.25 && midHit.vy > 40, `Midship hit pushes linearly with minimal spin (angVel=${midHit.angVel.toFixed(2)}, vy=${midHit.vy.toFixed(1)})`);
    assert.ok(bowHit.hpLost > 0 && bowHit.wet >= 1, 'Water gun jet deals damage & soaks target cat');
    // Verify zero firing CD + 5-cell water tank consumption & automatic lake-pump refill!
    redBoat.gunWater = WATERPARK.gun.capacity;
    redBoat.gunWaterRefill = 0;
    redBoat.gunRefillDelay = 0;
    stepN(eng, 1, { 0: { aimVector: { x: 0, y: 1 }, dartPressed: true } });
    stepN(eng, 1, { 0: { aimVector: { x: 0, y: 1 }, dartPressed: true } });
    assert.equal(redBoat.gunWater, WATERPARK.gun.capacity - 2, 'Back-to-back zero-CD shots consume 2 water tank cells immediately');
    stepN(eng, 120); // 2.0s -> pause clears & lake pump refills cells back to full!
    assert.equal(redBoat.gunWater, WATERPARK.gun.capacity, 'Lake-intake pump automatically refills water tank');
    console.log(`Rigid-body torque & 5-cell water tank verified: bow ω=${bowHit.angVel.toFixed(2)}, mid ω=${midHit.angVel.toFixed(2)}, stern ω=${sternHit.angVel.toFixed(2)}`);
  }

  // 6. Tandem 2-player Jump swap with anti-spam cooldown + No Cat Skills!
  {
    const { eng, hooks } = makeEngine([2, 2]);
    const [r0, r1] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    r0.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    r1.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y + 10 };
    stepN(eng, 1, { 0: { jumpPressed: true } });
    stepN(eng, 1, { 1: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'driver');
    assert.equal(r1.waterpark.seat, 'gunner');

    // Both press Jump simultaneously -> swaps ONCE cleanly, cooldown prevents double-swap bounce!
    stepN(eng, 1, { 0: { jumpPressed: true }, 1: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'gunner', 'Tandem swap moved r0 to gunner');
    assert.equal(r1.waterpark.seat, 'driver', 'Tandem swap moved r1 to driver');
    assert.ok(hooks.swap > 0, 'Swap SFX fired');

    // Immediate mash during cooldown -> ignored!
    stepN(eng, 1, { 0: { jumpPressed: true } });
    assert.equal(r0.waterpark.seat, 'gunner', 'Swap cooldown prevents jittery double-trigger');

    // Verify skills are 100% disabled on Water Park!
    eng.fillSkillMeter(0);
    stepN(eng, 60, { 0: { jumpHeld: true } });
    assert.equal(r0.skillMeter, 0, 'Skill meter never charges on Water Park');
    assert.equal(r0.skillActive, null, 'Cat skills are disabled on Water Park');
    console.log('Tandem Jump swap cooldown & disabled cat skills verified');
  }

  // 7. Direct boat fish eating: Energy ONLY (no HP heal!), shared equally with overflow + both seats can eat!
  {
    const { eng } = makeEngine([2, 2]);
    const [r0, r1] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    r0.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    r1.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    stepN(eng, 1, { 0: { jumpPressed: true } });
    stepN(eng, 1, { 1: { jumpPressed: true } });
    const boat = eng.kayaks[0];
    boat.pos = { x: 600, y: 450 };
    boat.angle = 0;

    // Equal split test: both at 50 energy, 60 HP
    r0.hp = 60;
    r1.hp = 60;
    r0.energy = 50;
    r1.energy = 50;
    eng.waterFish = [{
      id: 999,
      pos: { x: boat.pos.x + 25, y: boat.pos.y }, // right beside gunner bow!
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
    stepN(eng, 40, { 1: { meleeHeld: true } }); // Gunner eats fish!
    assert.equal(r0.hp, 60, 'Eating fish does NOT heal driver HP');
    assert.equal(r1.hp, 60, 'Eating fish does NOT heal gunner HP');
    assert.ok(r0.energy > 60 && Math.abs(r0.energy - r1.energy) < 0.1, `Fish energy shared equally across boat (${r0.energy.toFixed(1)} vs ${r1.energy.toFixed(1)})`);

    // Overflow test: driver nearly full (98), gunner low (40), eat 20 energy -> driver caps at maxEnergy, overflow goes to gunner!
    r0.energy = r0.maxEnergy - 2;
    r1.energy = 40;
    eng.waterFish = [{
      id: 1000,
      pos: { x: boat.pos.x - 25, y: boat.pos.y }, // right beside driver stern!
      angle: 0,
      radius: 24,
      amount: 20,
      maxAmount: 20,
      variant: 1,
      spawnAnimTimer: 0,
      pulsePhase: 0,
      hopPhase: 0,
      activeEaters: 0,
    }];
    stepN(eng, 50, { 0: { meleeHeld: true } }); // Driver eats fish!
    assert.ok(Math.abs(r0.energy - r0.maxEnergy) < 0.05, 'Near-full teammate caps cleanly at maxEnergy');
    assert.ok(Math.abs(r1.energy - 58) < 0.5, `Overflow energy transferred to partner (expected ~58, got ${r1.energy.toFixed(2)})`);

    // Automatic Fish School triggers & feeds boat smoothly all the way to 100% (even from 92% or 60%)!
    eng.fishSchool.phase = 'warning';
    eng.fishSchool.timer = 0.05;
    stepN(eng, 10);
    assert.equal(eng.fishSchool.phase, 'active', 'Automatic Fish School spawns cleanly');
    assert.ok(eng.fishSchool.amount > 0, 'Fish School has energy pool');

    // Non-full cat (e.g. 92% energy — above 85%!) approaching active Fish School MUST auto-eat all the way to 100%!
    const { eng: schoolEng } = makeEngine([1, 1], { energyDrainMinutes: 2 });
    const [sCat] = schoolEng.players;
    stepN(schoolEng, 1, { 0: { jumpPressed: true } });
    const sBoat = schoolEng.kayaks[0];
    schoolEng.fishSchool.phase = 'active';
    schoolEng.fishSchool.amount = 100;
    schoolEng.fishSchool.maxAmount = 100;
    sBoat.pos = { x: schoolEng.fishSchool.pos.x + 80, y: schoolEng.fishSchool.pos.y };
    sBoat.vel = { x: 0, y: 0 };
    sCat.energy = sCat.maxEnergy * 0.92;
    let peakEnergy = sCat.energy;
    for (let i = 0; i < 30; i++) {
      stepN(schoolEng, 1);
      peakEnergy = Math.max(peakEnergy, sCat.energy);
    }
    assert.ok(peakEnergy >= sCat.maxEnergy - 0.05, `Cat at 92% near Fish School auto-refills to 100% (peak ${peakEnergy.toFixed(2)})`);
    assert.ok(schoolEng.fishSchool.amount < 100, 'Fish School pool depleted as cat ate');

    // Staying parked right beside the Fish School after reaching 100% must stay completely calm!
    let postFullEatTicks = 0;
    for (let i = 0; i < 60; i++) {
      stepN(schoolEng, 1);
      if (sCat.waterpark.eatingFish || sCat.waterpark.fishEatTimer > 0) postFullEatTicks++;
    }
    assert.equal(postFullEatTicks, 0, 'Cat stays calm beside Fish School after topping up to 100%');

    // Driving away, losing energy to 60%, and returning to Fish School refills past 85% all the way to 100%!
    sBoat.pos = { x: schoolEng.fishSchool.pos.x + 260, y: schoolEng.fishSchool.pos.y };
    stepN(schoolEng, 2);
    sCat.energy = sCat.maxEnergy * 0.6;
    sBoat.pos = { x: schoolEng.fishSchool.pos.x + 70, y: schoolEng.fishSchool.pos.y };
    let peakEnergy2 = sCat.energy;
    for (let i = 0; i < 120; i++) {
      stepN(schoolEng, 1);
      peakEnergy2 = Math.max(peakEnergy2, sCat.energy);
    }
    assert.ok(peakEnergy2 >= sCat.maxEnergy - 0.05, `Cat at 60% near Fish School refills continuously past 85% to 100% (peak ${peakEnergy2.toFixed(2)})`);

    // Full-cat calm hysteresis check: parked beside a fish with real energy drain -> must NOT loop eating animation!
    const { eng: drainEng } = makeEngine([1, 1], { energyDrainMinutes: 1.5 });
    const [fCat] = drainEng.players;
    stepN(drainEng, 1, { 0: { jumpPressed: true } });
    const fBoat = drainEng.kayaks[0];
    fBoat.pos = { x: drainEng.arena.width * 0.5, y: 315 };
    fBoat.vel = { x: 0, y: 0 };
    fCat.energy = fCat.maxEnergy;
    drainEng.waterFish = [{
      id: 9998,
      pos: { x: fBoat.pos.x + 25, y: fBoat.pos.y },
      angle: 0,
      radius: 24,
      amount: 40,
      maxAmount: 40,
      variant: 0,
      spawnAnimTimer: 0,
      pulsePhase: 0,
      hopPhase: 0,
      activeEaters: 0,
    }];
    let falseEatTicks = 0;
    for (let i = 0; i < 60; i++) {
      stepN(drainEng, 1);
      if (fCat.waterpark.eatingFish || fCat.waterpark.fishEatTimer > 0) falseEatTicks++;
    }
    assert.equal(falseEatTicks, 0, 'Full cat beside a fish stays calm and does not loop eating animation');
    console.log('Boat-shared Energy-only fish eating + overflow + Fish School auto-refill (92%/60%->100%) + full-cat calm satiety verified');
  }

  // 8. Floating Supply Crate boat-wide buff sharing + KO fall-into-water + Sea Mine blast!
  {
    const { eng } = makeEngine([2, 2], { maxBombs: 2, maxBreakableBoxes: 2, tomeDropChancePct: 100 });
    const [r0, r1, b0] = eng.players;
    const dockL = eng.arena.waterpark.docks[0];
    r0.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    r1.pos = { x: dockL.x + dockL.w - 18, y: eng.kayaks[0].pos.y };
    stepN(eng, 1, { 0: { jumpPressed: true } });
    stepN(eng, 1, { 1: { jumpPressed: true } });

    // Place floating supply crate right on Red kayak -> ramming breaks it & shares buff to BOTH r0 and r1!
    const redBoat = eng.kayaks[0];
    redBoat.pos = { x: 520, y: 450 };
    eng.boxes = [{
      id: 777,
      pos: { x: 530, y: 450 },
      radius: 19,
      angle: 0,
      spawnAnimTimer: 0,
      pulsePhase: 0,
    }];
    stepN(eng, 3);
    assert.equal(eng.boxes.length, 0, 'Kayak ramming breaks floating supply crate');
    const r0Got = r0.zoomiesTimer > 0 || r0.shieldTimer > 0 || r0.healPackRemaining > 0;
    const r1Got = r1.zoomiesTimer > 0 || r1.shieldTimer > 0 || r1.healPackRemaining > 0;
    assert.ok(r0Got && r1Got, 'Floating supply crate buff is shared to BOTH crewmates aboard the kayak');
    assert.equal(r0.zoomiesTimer > 0, r1.zoomiesTimer > 0, 'Same Zoomies buff shared');
    assert.equal(r0.shieldTimer > 0, r1.shieldTimer > 0, 'Same Shield buff shared');
    assert.equal(r0.healPackRemaining > 0, r1.healPackRemaining > 0, 'Same Healing Pack shared');

    // Sea Mine contact detonation blasts & spins the kayak + damages crew
    eng.bombs = [{
      id: 888,
      pos: { x: redBoat.pos.x + 36, y: redBoat.pos.y + 18 },
      radius: 20,
      spawnAnimTimer: 0,
      pulsePhase: 0,
    }];
    const hpPreMine = r0.hp;
    stepN(eng, 3);
    assert.equal(eng.bombs.length, 0, 'Sea Mine detonates on kayak hull contact');
    assert.ok(r0.hp < hpPreMine, 'Sea Mine damages kayak crew');

    // KO fall into water!
    r0.hp = 1;
    // Out-of-bounds buoy drain KOs r0
    redBoat.pos = { x: 10, y: 10 };
    stepN(eng, 15);
    assert.equal(r0.hp, 0, 'Out-of-bounds buoy line drains HP to KO');
    assert.equal(r0.waterpark.kayakId, null, 'KO cat is ejected from kayak');
    assert.equal(r0.waterpark.fellInWater, true, 'KO cat falls into lake water');
    stepN(eng, 45);
    assert.equal(r0.waterpark.fallSplashed, true, 'KO cat splashes down into water');
    assert.ok(b0.hp > 0);
    console.log('Floating crate boat-wide buff sharing, Sea Mine blast, OOB buoy drain & KO water-fall verified');
  }

  // 9. Full 2v2 AI naval battle simulation (12 seconds) + clean arena switching!
  {
    const { eng } = makeEngine([2, 2], { maxBombs: 2, maxBreakableBoxes: 2, energyDrainMinutes: 1.5 });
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
    assert.ok(boardedCount >= 4, `All 4 AI cats boarded kayaks in 2v2 (got ${boardedCount})`);
    for (const k of eng.kayaks) {
      assert.ok(Number.isFinite(k.pos.x) && Number.isFinite(k.pos.y) && Number.isFinite(k.angle), 'Kayak physics stays finite');
    }
    assert.ok(cumulativeDist > 600, `AI kayaks actively navigated open lake (traveled=${cumulativeDist.toFixed(0)}px)`);
    assert.ok(shotsFired >= 2, `AI gunners actively aimed & fired water jets (shots=${shotsFired})`);

    // Stage switching cleanly resets Water Park state
    eng.setArena('courtyard', 'small');
    assert.equal(eng.kayaks.length, 0);
    assert.equal(eng.players[0].waterpark, undefined);
    eng.setArena('waterpark', 'large');
    assert.equal(eng.kayaks.length, 2);
    assert.ok(eng.players[0].waterpark);
    console.log(`2v2 AI naval battle & stage switching verified (traveled=${cumulativeDist.toFixed(0)}px, shots=${shotsFired})`);
  }

  console.log('ALL Water Park checks PASSED!');
} finally {
  await server.close();
}
