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
    waterParkShotBlocked,
  } = await server.ssrLoadModule('/src/waterpark.ts');

  const baseWh = ARENA_MAPS.find((a) => a.id === 'whirlpool');
  assert.ok(baseWh, 'Whirlpool Park arena registered in ARENA_MAPS');
  const variants = getArenaVariants(baseWh);
  assert.equal(variants.length, 2, 'Whirlpool Park has small and large variants');

  for (const arena of variants) {
    const wp = arena.waterpark;
    assert.ok(wp?.whirlpool, `${arena.size} whirlpool config exists`);
    const wh = wp.whirlpool;
    const [d0, d1] = wp.docks;
    assert.ok(d1.x - (d0.x + d0.w) > 800, `${arena.size} docks widely separated across whirlpool basin`);
    assert.equal(wh.duckCount, arena.size === 'large' ? 4 : 3, `${arena.size} duck count matches spec`);

    // Verify sculpted sunken funnel elevation profile
    const zOuter = getWaterElevation(arena, { x: wh.center.x + wh.outerRadius + 20, y: wh.center.y });
    const zMid = getWaterElevation(arena, { x: wh.center.x + wh.midRadius, y: wh.center.y });
    const zCenter = getWaterElevation(arena, wh.center);
    assert.equal(zOuter, 0, `${arena.size} outer water is flat z=0`);
    assert.ok(zMid < -5 && zMid > -wh.funnelDepth + 10, `${arena.size} mid funnel slopes down (zMid=${zMid.toFixed(1)})`);
    assert.ok(Math.abs(zCenter + wh.funnelDepth) < 1, `${arena.size} center reaches -funnelDepth (${zCenter.toFixed(1)})`);

    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(isOnDock(d0, sp) || isOnDock(d1, sp), `${arena.size} spawn ${idx} on dock`);
      assert.ok(!outsideArena(arena, sp, 4), `${arena.size} spawn ${idx} inside buoy boundary`);
    }
    console.log(`${arena.size}: funnel depth=${wh.funnelDepth}, ducks=${wh.duckCount}, outerR=${wh.outerRadius}, eyeR=${wh.eyeRadius}`);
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

  function makeEngine(teamSizes, size = 'small') {
    const [redN, blueN] = teamSizes;
    const total = redN + blueN;
    const teams = [...Array(redN).fill(0), ...Array(blueN).fill(1)];
    const hooks = { splash: 0, bump: 0, ready: 0 };
    const eng = new GameEngine(
      { ...DEFAULT_CONFIG, energyDrainMinutes: 0, maxBombs: 2, maxBreakableBoxes: 2 },
      {
        onWaterSplash: () => hooks.splash++,
        onKayakBump: () => hooks.bump++,
        onWaterReady: () => hooks.ready++,
      },
      total
    );
    eng.setTeams(teams);
    eng.setArena('whirlpool', size);
    eng.paused = false;
    return { eng, hooks };
  }

  // 1. Test orbiting giant rubber ducks, periodic reversal, & smooth swirlPhase
  {
    const { eng, hooks } = makeEngine([1, 1], 'small');
    const wh = eng.arena.waterpark.whirlpool;
    const st = eng.whirlpoolState;
    assert.ok(st, 'whirlpoolState initialized');
    assert.equal(st.ducks.length, 3, '3 orbiting ducks spawned on small');
    const initDir = st.direction;
    assert.ok(initDir === 1 || initDir === -1, 'starts with valid swirl direction (+1 or -1)');

    const initAngle0 = st.ducks[0].orbitAngle;
    let sawWarning = false;
    let maxSwirlStep = 0;
    let prevSwirl = st.swirlPhase;
    // Step 30 seconds (> 27.5s cyclePeriod) to verify calm warning -> reversal!
    const dt = 1 / 60;
    for (let i = 0; i < 30 * 60; i++) {
      eng.step(dt, [idle, idle]);
      if (st.warningActive) sawWarning = true;
      maxSwirlStep = Math.max(maxSwirlStep, Math.abs(st.swirlPhase - prevSwirl));
      prevSwirl = st.swirlPhase;
    }
    assert.ok(sawWarning, 'Entered golden calm reversal warning window');
    assert.ok(st.reversalCount >= 1, 'Vortex reversed direction cleanly');
    assert.equal(st.direction, -initDir, 'Direction flipped to opposite swirl');
    assert.ok(maxSwirlStep < 0.05, `swirlPhase remained C1 smooth across reversal (maxStep=${maxSwirlStep.toFixed(4)})`);
    assert.ok(Math.abs(st.ducks[0].orbitAngle - initAngle0) > 0.5, 'Ducks orbited smoothly around center');
    assert.ok(hooks.ready >= 1, 'Reversal warning audio cue fired');

    // Verify unmanned kayaks stay securely moored at their home docks without drifting into the whirlpool!
    for (const k of eng.kayaks) {
      const drift = Math.hypot(k.pos.x - k.homePos.x, k.pos.y - k.homePos.y);
      assert.ok(drift < 12, `Unmanned kayak ${k.id} stayed moored at dock (drift=${drift.toFixed(1)}px)`);
    }

    // Verify waterParkShotBlocked detects duck cover
    const duck0 = st.ducks[0];
    const fromPt = { x: duck0.pos.x - 140, y: duck0.pos.y };
    const toPt = { x: duck0.pos.x + 140, y: duck0.pos.y };
    assert.equal(
      waterParkShotBlocked(eng.arena, fromPt, toPt, 14, 14, st.ducks),
      true,
      'Orbiting giant duck blocks water gun line of sight'
    );
    console.log(`Vortex reversal & duck orbit verified (reversals=${st.reversalCount}, maxSwirlStep=${maxSwirlStep.toFixed(4)})`);
  }

  // 2. Test Vortex Eye Capture -> Crystal Geyser Eruption -> Safe Outer Splashdown!
  {
    const { eng, hooks } = makeEngine([1, 1], 'small');
    const wh = eng.arena.waterpark.whirlpool;
    // Board red kayak
    eng.step(1 / 60, [{ ...idle, jumpPressed: true }, idle]);
    const boat = eng.kayaks[0];
    assert.ok(boat.driverId !== null, 'Red cat boarded kayak');

    // Place boat inside vortex eye to test capture -> geyser eruption -> high arc -> splashdown
    boat.pos.x = wh.center.x + 25;
    boat.pos.y = wh.center.y + 15;
    boat.z = getWaterElevation(eng.arena, boat.pos, eng.whirlpoolState);
    boat.gunWater = 1;
    const hpBefore = eng.players[boat.driverId].hp;

    let sawCapture = false;
    let sawGeyser = false;
    let peakZ = -999;
    let landedAfterGeyser = false;
    for (let i = 0; i < 240; i++) {
      eng.step(1 / 60, [idle, idle]);
      if (boat.vortexCaptureTimer > 0) sawCapture = true;
      if (eng.whirlpoolState.geyserTimer > 0) sawGeyser = true;
      if (boat.z > peakZ) peakZ = boat.z;
      if (sawGeyser && boat.plungeTimer <= 0 && boat.plungeBoostTimer > 0) {
        landedAfterGeyser = true;
        break;
      }
    }
    const distFromCenter = Math.hypot(boat.pos.x - wh.center.x, boat.pos.y - wh.center.y);
    assert.ok(sawCapture, 'Boat was captured by vortex eye');
    assert.ok(sawGeyser, 'Central crystal geyser erupted');
    assert.ok(peakZ > 60, `Kayak soared skyward on geyser (peakZ=${peakZ.toFixed(1)})`);
    assert.ok(landedAfterGeyser, 'Kayak splashed down cleanly with surfing boost');
    assert.equal(boat.gunWater, WATERPARK.gun.capacity, 'Geyser splashdown refilled water tank');
    assert.ok(distFromCenter > wh.eyeRadius + 80, `Landed safely outside eye (r=${distFromCenter.toFixed(1)})`);
    assert.ok(eng.players[boat.driverId].hp < hpBefore && eng.players[boat.driverId].hp > 0, 'Vortex dealt fair non-lethal chip damage');
    assert.ok(hooks.splash >= 2, 'Geyser & splashdown splashes triggered');
    console.log(`Vortex capture -> geyser eruption verified (peakZ=${peakZ.toFixed(1)}, landR=${distFromCenter.toFixed(1)})`);
  }

  // 3. Test Water Jet hitting an Orbiting Rubber Duck (squash wobble + blocks shot!)
  {
    const { eng } = makeEngine([1, 1], 'small');
    eng.step(1 / 60, [{ ...idle, jumpPressed: true }, idle]);
    const boat = eng.kayaks[0];
    const duck = eng.whirlpoolState.ducks[0];
    boat.pos.x = duck.pos.x - 190;
    boat.pos.y = duck.pos.y;
    boat.angle = 0;
    boat.gunRelAngle = 0;
    boat.gunTargetRelAngle = 0;
    boat.z = getWaterElevation(eng.arena, boat.pos, eng.whirlpoolState);
    eng.step(1 / 60, [{ ...idle, dartPressed: true, aimVector: { x: 1, y: 0 } }, idle]);
    let duckSquashed = false;
    for (let i = 0; i < 30; i++) {
      eng.step(1 / 60, [idle, idle]);
      if (Math.abs(duck.squash) > 0.02 || duck.hitFlash > 0) duckSquashed = true;
    }
    assert.ok(duckSquashed, 'Water gun jet splashed against rubber duck and triggered jelly wobble');
    console.log('Water gun vs orbiting rubber duck cover & jelly squash verified');
  }

  // 3b. Test Risk-Reward Tiered Whirlpool Blind Boxes (Tier 3 Jackpot near inner lip grants 3 distinct buffs + full water!)
  {
    const { eng } = makeEngine([1, 1], 'small');
    const wh = eng.arena.waterpark.whirlpool;
    assert.ok(eng.boxes.length >= 2, `Whirlpool spawns initial mystery blind boxes (count=${eng.boxes.length})`);
    const jackpotBox = eng.boxes.find((b) => b.rewardTier === 3);
    assert.ok(jackpotBox, 'A Tier 3 Golden Jackpot Blind Box spawns near the dangerous inner vortex throat');
    const jackpotR = Math.hypot(jackpotBox.pos.x - wh.center.x, jackpotBox.pos.y - wh.center.y);
    assert.ok(
      jackpotR > wh.eyeRadius + 20 && jackpotR <= wh.innerRadius + 16,
      `Jackpot blind box sits on the dangerous inner vortex slope (r=${jackpotR.toFixed(1)})`
    );

    // Board red kayak and ram the Tier 3 Jackpot Blind Box!
    eng.step(1 / 60, [{ ...idle, jumpPressed: true }, idle]);
    const boat = eng.kayaks[0];
    const red = eng.players[boat.driverId];
    red.energy = 40;
    boat.gunWater = 1;
    boat.pos.x = jackpotBox.pos.x;
    boat.pos.y = jackpotBox.pos.y;
    boat.z = getWaterElevation(eng.arena, boat.pos, eng.whirlpoolState);
    eng.step(1 / 60, [idle, idle]);

    let buffCount = 0;
    if (red.zoomiesTimer > 0) buffCount++;
    if (red.shieldTimer > 0) buffCount++;
    if (red.healPackRemaining > 0) buffCount++;
    if (red.megaShotCharges > 0) buffCount++;
    assert.equal(buffCount, 3, `Tier 3 Jackpot Blind Box granted 3 distinct buffs (got ${buffCount})`);
    assert.equal(boat.gunWater, WATERPARK.gun.capacity, 'Tier 3 Jackpot refilled kayak water tank');
    assert.ok(red.energy > 65, `Tier 3 Jackpot boosted Energy (${red.energy.toFixed(1)})`);
    console.log(`Risk-reward Tier 3 Jackpot Blind Box verified (r=${jackpotR.toFixed(1)}, buffs=${buffCount}, energy=${red.energy.toFixed(0)})`);
  }

  // 4. Test 1v1 & 2v2 AI naval battle on Whirlpool Park (zero NaNs, active movement & firing)
  for (const mode of [[1, 1], [2, 2]]) {
    const { eng } = makeEngine(mode, 'small');
    const brains = eng.players.map((p) => new CatAiBrain(p.id, 'difficult'));
    const seenDartIds = new Set();
    let totalDist = 0;
    const prevPos = eng.kayaks.map((k) => ({ ...k.pos }));
    for (let i = 0; i < 60 * 14; i++) {
      const frames = brains.map((b) => b.buildFrame(eng, 1 / 60));
      eng.step(1 / 60, frames);
      for (const d of eng.darts) seenDartIds.add(d.id);
      for (let kIdx = 0; kIdx < eng.kayaks.length; kIdx++) {
        const k = eng.kayaks[kIdx];
        assert.ok(Number.isFinite(k.pos.x) && Number.isFinite(k.pos.y) && Number.isFinite(k.z), 'Kayak coords finite');
        totalDist += Math.hypot(k.pos.x - prevPos[kIdx].x, k.pos.y - prevPos[kIdx].y);
        prevPos[kIdx] = { ...k.pos };
      }
      if (eng.winnerId !== null) break;
    }
    assert.ok(totalDist > 1200, `${mode[0]}v${mode[1]} AI kayaks actively navigated whirlpool (traveled=${Math.round(totalDist)}px)`);
    assert.ok(seenDartIds.size >= 4, `${mode[0]}v${mode[1]} AI kayaks actively fired water guns (shots=${seenDartIds.size})`);
    console.log(`${mode[0]}v${mode[1]} AI Whirlpool battle verified (traveled=${Math.round(totalDist)}px, shots=${seenDartIds.size})`);
  }

  console.log('ALL Whirlpool Park checks PASSED!');
} finally {
  await server.close();
}
