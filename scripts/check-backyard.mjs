import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});

try {
  const { onFootprint, outsideArena, ARENA_MAPS, getArenaVariants } = await server.ssrLoadModule('/src/arena.ts');
  const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
  const { CatAiBrain } = await server.ssrLoadModule('/src/ai/catAi.ts');
  const { BACKYARD, computeSprinklerArm } = await server.ssrLoadModule('/src/backyard.ts');
  const { BATH } = await server.ssrLoadModule('/src/bathroom.ts');

  const baseBackyard = ARENA_MAPS.find((a) => a.id === 'backyard');
  assert.ok(baseBackyard, 'Backyard arena exists in ARENA_MAPS');
  const variants = getArenaVariants(baseBackyard);
  assert.equal(variants.length, 2, 'Backyard has small and large variants');

  // 1. Validate Small & Large arena geometry, spawns, feeder & sprinkler clearance
  for (const arena of variants) {
    assert.ok(arena.backyard, `${arena.size} backyard config present`);
    assert.equal(arena.backyard.sprinklers.length, arena.size === 'small' ? 1 : 2);
    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(!outsideArena(arena, sp, 10), `${arena.size} spawn ${idx} inside arena`);
      assert.ok(
        !arena.obstacles.some((o) => onFootprint(sp, o, 24)),
        `${arena.size} spawn ${idx} clear of obstacles`
      );
      assert.ok(
        Math.hypot(sp.x - arena.feeder.pos.x, sp.y - arena.feeder.pos.y) > 70,
        `${arena.size} spawn ${idx} clear of BBQ grill`
      );
      for (const s of arena.backyard.sprinklers) {
        assert.ok(
          Math.hypot(sp.x - s.pos.x, sp.y - s.pos.y) > 70,
          `${arena.size} spawn ${idx} clear of sprinkler`
        );
      }
    }
    // Verify hard cover blocks at least one sprinkler angle cleanly
    const sp0 = arena.backyard.sprinklers[0];
    let blockedRays = 0;
    for (let i = 0; i < 72; i++) {
      const arm = computeSprinklerArm(arena, sp0.pos, (i / 72) * Math.PI * 2, sp0.range);
      if (arm.blocked && arm.length < sp0.range - 20) blockedRays++;
    }
    assert.ok(blockedRays >= 6, `${arena.size} hard cover blocks sprinkler rays (got ${blockedRays})`);
    console.log(`${arena.size}: ${arena.spawns.length} valid spawns, ${blockedRays}/72 rays cast dry shadows`);
  }

  let warnCount = 0;
  let startCount = 0;
  let hitCount = 0;
  let soakCount = 0;
  let dryFinishCount = 0;

  const engine = new GameEngine(
    { ...DEFAULT_CONFIG, energyDrainMinutes: 0, maxBombs: 0, maxBreakableBoxes: 0 },
    {
      onSprinklerWarn: () => warnCount++,
      onSprinklerStart: () => startCount++,
      onSprinklerHit: () => hitCount++,
      onSprinklerSoak: () => soakCount++,
      onBbqDryFinish: () => dryFinishCount++,
    },
    2
  );

  const idle = {
    directMoveVector: null,
    aimVector: null,
    moveTaps: 0,
    brakeTaps: 0,
    dashPressed: false,
    jumpPressed: false,
    meleePressed: false,
    dartPressed: false,
  };

  const step = (n, f0 = {}, f1 = {}) => {
    for (let i = 0; i < n; i++) {
      engine.step(1 / 60, [
        { ...idle, ...f0 },
        { ...idle, ...f1 },
      ]);
    }
  };

  function setupSmall() {
    engine.setArena('backyard', 'small');
    engine.paused = false;
    engine.bombs = [];
    engine.boxes = [];
    return engine.players;
  }

  // 2. Cat Grass replaces Treat Sticks: spawns already opened on the lawn & restores Energy ONLY
  {
    const [p, q] = setupSmall();
    assert.ok(engine.treats.length >= 1, 'Cat grass spawns on backyard start');
    const grass = engine.treats[0];
    assert.equal(grass.opened, true, 'Cat grass spawns already ready to nibble (no plastic wrap)');
    assert.ok(
      grass.pos.y >= engine.arena.backyard.deckDepth + 20,
      'Cat grass sprouts on the lawn, not the wooden deck'
    );
    p.energy = 40;
    p.hp = 60;
    p.pos = { x: grass.pos.x - 18, y: grass.pos.y };
    q.pos = { x: 1020, y: 740 };
    engine.sprinklers[0].phase = 'idle';
    engine.sprinklers[0].timer = 20;
    step(45, { meleeHeld: true });
    assert.ok(p.energy > 45, `Cat grass restores energy (now ${p.energy.toFixed(1)})`);
    assert.equal(p.zoomiesTimer, 0, 'Cat grass does NOT grant catnip zoomies buff');
    assert.equal(p.hp, 60, 'Cat grass does NOT heal HP');
    console.log('Cat Grass ready-to-nibble Energy-only verified');
  }

  // 3. Sprinkler cycle + instant wet=3 soak + Bathroom DoT rate + BBQ grill drying & fluff
  {
    const [p, q] = setupSmall();
    const sp = engine.sprinklers[0];
    sp.phase = 'idle';
    sp.timer = 0.05;
    p.pos = { x: sp.pos.x + 120, y: sp.pos.y };
    q.pos = { x: 1040, y: 750 };
    const startWarn = warnCount;
    const startSpray = startCount;
    step(10);
    assert.equal(sp.phase, 'warning', 'Sprinkler enters warning phase');
    assert.ok(warnCount > startWarn, 'Sprinkler warn sound triggered');

    // Step through warning into active
    step(Math.ceil((BACKYARD.sprinkler.warnDuration + 0.1) * 60));
    assert.equal(sp.phase, 'active', 'Sprinkler transitions warning -> active');
    assert.ok(startCount > startSpray, 'Sprinkler start sound triggered');

    // Aim jet directly across player p
    sp.angle = 0;
    const hpBefore = p.hp;
    step(5);
    assert.equal(p.backyard.wet, 3, 'Sprinkler immediately sets wetness to 3');
    assert.ok(soakCount > 0, 'Sprinkler soak hook triggered');
    assert.ok(p.hp < hpBefore, 'Wetness deals Bathroom-rate DoT');

    // Verify exact DoT rate over 1 second away from grill
    p.pos = { x: 1020, y: 260 }; // dry flank, outside sprinkler & outside grill
    p.backyard.wet = 3;
    p.backyard.remaining = BACKYARD.wetDuration;
    const hpAtStart = p.hp;
    step(60);
    const expectedDmg = p.maxHp * BACKYARD.wetDamage[3] * 1.0;
    assert.ok(
      Math.abs((hpAtStart - p.hp) - expectedDmg) < 0.25,
      `Wetness DoT matches Bathroom rate (${(hpAtStart - p.hp).toFixed(2)} vs ${expectedDmg.toFixed(2)})`
    );

    // Move near BBQ Grill -> dries 3 -> 0 in ~1.5s and triggers fluff!
    p.pos = { ...engine.arena.backyard.grillDryPos };
    p.backyard.wet = 3;
    p.backyard.remaining = BACKYARD.wetDuration;
    p.backyard.drying = 0;
    const dryBefore = dryFinishCount;
    step(95); // 1.58s > 3 * 0.5s
    assert.equal(p.backyard.wet, 0, 'BBQ grill dries wet cat completely');
    assert.ok(p.backyard.fluff > 0, 'Finishing drying by BBQ grill triggers fluff animation');
    assert.ok(dryFinishCount > dryBefore, 'BBQ dry finish hook triggered');
    console.log('Sprinkler soak=3, Bathroom DoT & BBQ grill drying+fluff verified');
  }

  // 4. High ground (Picnic Table) immunity & Hard Cover (Hedge) Dry Shadow blocking
  {
    const [p, q] = setupSmall();
    const sp = engine.sprinklers[0];
    sp.phase = 'active';
    sp.timer = 5;
    sp.duration = 6;
    sp.dir = 1;

    // Put p atop the picnic table directly south of the sprinkler
    const table = engine.arena.obstacles.find((o) => o.prop === 'picnic-table');
    p.pos = { x: table.x + table.w / 2, y: table.y + table.h / 2 };
    p.z = table.surfaceHeight;
    p.groundZ = table.surfaceHeight;

    // Put q grounded directly BEHIND the West garden hedge (Dry Shadow!)
    const hedge = engine.arena.obstacles.find((o) => o.prop === 'garden-hedge' && o.x < 600);
    const hedgeAngle = Math.atan2(hedge.y + hedge.h / 2 - sp.pos.y, hedge.x + hedge.w / 2 - sp.pos.x);
    q.pos = {
      x: sp.pos.x + Math.cos(hedgeAngle) * (sp.range - 50),
      y: sp.pos.y + Math.sin(hedgeAngle) * (sp.range - 50),
    };
    q.z = 0;
    q.groundZ = 0;

    // Sweep beam over both picnic table and west trellis
    sp.angle = Math.PI / 2;
    step(4);
    assert.equal(p.backyard.wet, 3, 'High sprinkler arc also soaks cats standing on the picnic table');

    sp.angle = hedgeAngle;
    step(4);
    assert.equal(sp.arms[0].blocked, true, 'West tall trellis blocks the sprinkler jet');
    assert.equal(q.backyard.wet, 0, 'Cat in Dry Shadow behind tall trellis stays dry');
    console.log('High-arc table soaking & tall-trellis Dry Shadow verified');
  }

  // 5. Melee swipe & Toy Spring control of the Lawn Sprinkler (activate + reverse!)
  {
    const [p, q] = setupSmall();
    const sp = engine.sprinklers[0];
    sp.phase = 'idle';
    sp.timer = 15;
    sp.hitCooldown = 0;
    p.pos = { x: sp.pos.x - 56, y: sp.pos.y };
    p.facingAngle = 0;
    q.pos = { x: 1020, y: 740 };
    const hitsBefore = hitCount;

    // Paw swipe activates idle sprinkler!
    step(1, { meleePressed: true, aimVector: { x: 1, y: 0 } });
    step(12);
    assert.equal(sp.phase, 'active', 'Melee swipe activates idle sprinkler immediately');
    assert.ok(hitCount > hitsBefore, 'Sprinkler hit hook triggered on melee');

    // Wait out reverse cooldown, then snipe with a Toy Spring from across the lawn to reverse spin!
    step(60);
    const dirBefore = sp.dir;
    p.pos = { x: sp.pos.x - 160, y: sp.pos.y };
    p.facingAngle = 0;
    p.springs = 2;
    p.dartCooldownTimer = 0;
    step(1, { dartPressed: true, aimVector: { x: 1, y: 0 } });
    step(25);
    assert.equal(sp.dir, -dirBefore, 'Toy spring hitting active sprinkler reverses its spin direction');
    console.log('Melee activation & Toy Spring reversal verified');
  }

  // 6. AI seeks BBQ Grill when soaked & stage switching cleans up state cleanly
  {
    const [p, q] = setupSmall();
    const brain = new CatAiBrain(0, 'difficult');
    p.pos = { x: 600, y: 600 };
    q.pos = { x: 980, y: 720 };
    p.backyard.wet = 3;
    p.backyard.remaining = 7;
    const frame = brain.buildFrame(engine, 1 / 60);
    assert.ok(
      frame.directMoveVector && frame.directMoveVector.y < -0.2,
      `Soaked AI moves north toward BBQ grill (vy=${frame.directMoveVector?.y?.toFixed(2)})`
    );

    // Stage transitions keep other arenas clean
    engine.setArena('living-room', 'small');
    assert.equal(engine.sprinklers.length, 0);
    assert.equal(engine.players[0].backyard, undefined);
    engine.setArena('backyard', 'large');
    assert.equal(engine.sprinklers.length, 2);
    assert.ok(engine.players[0].backyard);
    console.log('AI drying navigation & stage switching verified');
  }

  console.log('All Backyard mechanics passed!');
} finally {
  await server.close();
}
