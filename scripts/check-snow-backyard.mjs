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
  const {
    SNOW_BACKYARD,
    isCatOnSnow,
    isNearSnowGrill,
    isOnSnowBackyardDeck,
    isSnowFloorAt,
  } = await server.ssrLoadModule('/src/snowBackyard.ts');

  const baseArena = ARENA_MAPS.find((a) => a.id === 'snow-backyard');
  assert.ok(baseArena, 'Snowy Backyard exists in ARENA_MAPS');
  const variants = getArenaVariants(baseArena);
  assert.equal(variants.length, 2, 'Snowy Backyard has small and large variants');

  // 1. Validate Small & Large geometry, dry spawns, central outdoor BBQ, and clearances
  for (const arena of variants) {
    assert.ok(arena.snowBackyard, `${arena.size} snowBackyard config present`);
    assert.ok(arena.feeder, `${arena.size} BBQ grill feeder present`);
    const sb = arena.snowBackyard;
    assert.ok(
      !isOnSnowBackyardDeck(arena, arena.feeder.pos),
      `${arena.size} BBQ grill is located outdoors in the snowy yard (not on the porch)`
    );
    assert.ok(
      isNearSnowGrill(arena, arena.feeder.pos) && isNearSnowGrill(arena, sb.grillHeatPos),
      `${arena.size} BBQ grill & heat center are inside the warm circle`
    );
    assert.ok(
      isSnowFloorAt(arena, { x: sb.grillHeatPos.x + sb.heatRadius + 30, y: sb.grillHeatPos.y }),
      `${arena.size} snow surrounds the BBQ heat circle`
    );

    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(!outsideArena(arena, sp, 10), `${arena.size} spawn ${idx} inside arena`);
      assert.ok(
        !arena.obstacles.some((o) => onFootprint(sp, o, 24)),
        `${arena.size} spawn ${idx} clear of obstacles`
      );
      assert.ok(
        isOnSnowBackyardDeck(arena, sp) && !isSnowFloorAt(arena, sp),
        `${arena.size} spawn ${idx} (${sp.x},${sp.y}) is on dry safe timber deck`
      );
      assert.ok(
        Math.hypot(sp.x - arena.feeder.pos.x, sp.y - arena.feeder.pos.y) > 220,
        `${arena.size} spawn ${idx} cleanly separated from central BBQ`
      );
    }
    console.log(`${arena.size}: ${arena.spawns.length} valid dry spawns, BBQ at (${arena.feeder.pos.x}, ${arena.feeder.pos.y}), heat R=${sb.heatRadius}`);
  }

  let packScoops = 0;
  let packCompletions = 0;
  let splats = 0;

  const engine = new GameEngine(
    { ...DEFAULT_CONFIG, energyDrainMinutes: 0, maxBombs: 0, maxBreakableBoxes: 0 },
    {
      onSnowballPack: (_ev, completed) => {
        if (completed) packCompletions++;
        else packScoops++;
      },
      onSnowballSplat: () => splats++,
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
    engine.setArena('snow-backyard', 'small');
    engine.paused = false;
    engine.bombs = [];
    engine.boxes = [];
    return engine.players;
  }

  // 2. Starting state: 0 snowballs, standard sealed treat sticks, no floor springs ever spawn
  {
    const [p, q] = setupSmall();
    assert.equal(p.springs, 0, 'P1 starts with 0 snowballs');
    assert.equal(q.springs, 0, 'P2 starts with 0 snowballs');
    assert.ok(engine.treats.length >= 1, 'Standard treat sticks spawn on Snowy Backyard');
    assert.equal(engine.treats[0].opened, false, 'Treat sticks spawn sealed (not Cat Grass)');
    // Wait 12 seconds on dry spawn decks: zero floor springs spawn and zero cold HP loss!
    const pHp0 = p.hp;
    step(720);
    assert.equal(engine.darts.length, 0, 'No floor springs spawn on Snowy Backyard');
    assert.equal(p.hp, pHp0, 'Standing on dry side terrace loses 0 HP');
    console.log('✓ Start with 0 snowballs, sealed treat sticks, no floor springs, dry spawn safe');
  }

  // 3. Cold HP drain rules: 1s grace -> 2.5%/s drain; BBQ hearth, dry deck & dry stumps are safe; cold can KO with credit
  {
    const [p, q] = setupSmall();
    const snowSpot = { x: 400, y: 500 };
    assert.ok(isSnowFloorAt(engine.arena, snowSpot), 'Test snow spot is on snow');
    p.pos = { ...snowSpot };
    q.pos = { x: 1080, y: 380 };
    const startHp = p.hp;

    // 0.8s in snow (within 1.0s grace period): 0 HP lost!
    step(48);
    assert.equal(p.hp, startHp, 'No cold HP loss during 1.0s grace buffer');
    assert.equal(p.snowBackyard.chilled, false, 'Not chilled yet during grace buffer');

    // 2.2s more in snow -> ~2.0s of active drain -> ~5% maxHp lost
    step(132);
    assert.equal(p.snowBackyard.chilled, true, 'Cat becomes chilled after 1.0s on snow');
    const lost = startHp - p.hp;
    assert.ok(lost > p.maxHp * 0.04 && lost < p.maxHp * 0.065, `Expected ~5% cold loss, got ${lost.toFixed(2)}`);

    // Move onto outdoor BBQ warm circle: cold drain stops immediately and warms back up!
    p.pos = { x: engine.arena.snowBackyard.grillHeatPos.x - 70, y: engine.arena.snowBackyard.grillHeatPos.y };
    const hpAtBbq = p.hp;
    step(120);
    assert.equal(p.hp, hpAtBbq, 'BBQ grill heat circle completely stops cold HP drain');
    assert.equal(p.snowBackyard.chilled, false, 'BBQ grill clears chill');
    assert.equal(p.snowBackyard.coldExposure, 0, 'BBQ grill resets cold exposure to 0');

    // Stand on dry jumpable wooden tree stump in the snowfield: paws off snow = safe!
    const stump = engine.arena.obstacles.find((o) => o.prop === 'snow-stump');
    assert.ok(stump, 'Snow stump exists');
    p.pos = { x: stump.x + stump.w / 2, y: stump.y + stump.h / 2 };
    p.z = stump.surfaceHeight;
    p.groundZ = stump.surfaceHeight;
    step(150);
    assert.equal(p.hp, hpAtBbq, 'Standing on dry elevated wooden stump does not drain HP');
    assert.equal(isCatOnSnow(engine.arena, p), false, 'Elevated stump is not on snow');

    // Freeze KO attribution when enemy damaged cat recently
    p.pos = { ...snowSpot };
    p.z = 0;
    p.groundZ = 0;
    p.hp = 3;
    p.snowBackyard.lastAttackerId = q.id;
    p.snowBackyard.lastAttackerTimer = SNOW_BACKYARD.hitCreditWindow;
    step(180);
    assert.equal(p.hp, 0, 'Snow cold can freeze-KO a low-HP cat');
    console.log('✓ Cold grace, 2.5%/s drain, BBQ heat circle, dry stump safety, and freeze-KO verified');
  }

  // 4. Manual snowball crafting (Hold Spring neutral stick in snow): up to 5, neutral release never throws,
  //    pushing stick mid-pack seamlessly aims & throws, zero conflict with Healing Pack (Hold Paw)!
  {
    const [p, q] = setupSmall();
    p.pos = { x: 410, y: 500 };
    q.pos = { x: 1080, y: 380 };

    // On dry deck, holding Spring does NOT pack snowballs
    p.pos = { x: 112, y: 360 };
    step(1, { dartPressed: true, dartHeld: true });
    step(60, { dartHeld: true });
    assert.equal(p.springs, 0, 'Cannot pack snowballs on dry cedar deck');
    step(5);

    // Move onto snow and hold Spring with neutral stick to pack all 5 snowballs!
    p.pos = { x: 410, y: 500 };
    packScoops = 0;
    packCompletions = 0;
    step(1, { dartPressed: true, dartHeld: true });
    step(220, { dartHeld: true }); // ~3.6s > 0.16s delay + 5 * 0.55s = 2.91s
    assert.equal(p.springs, 5, 'Holding Spring neutral on snow packs up to 5 snowballs');
    assert.equal(packCompletions, 5, 'Triggered 5 snowball completion cues');
    assert.ok(packScoops >= 5, 'Triggered snow scoop cues while packing');

    // Release Spring with neutral stick -> NO accidental throw!
    step(5);
    assert.equal(engine.darts.length, 0, 'Releasing Spring neutral after packing never throws accidentally');
    assert.equal(p.springs, 5, 'Still carrying all 5 snowballs after neutral release');

    // Test seamless pack -> push stick -> release throw transition!
    p.springs = 0;
    step(1, { dartPressed: true, dartHeld: true });
    step(52, { dartHeld: true }); // ~0.88s -> packed 1 snowball
    assert.equal(p.springs, 1, 'Packed 1 snowball mid-hold');
    step(5, { dartHeld: true, aimVector: { x: 1, y: 0 } });
    assert.ok(p.springAim !== null, 'Pushing stick mid-pack switches seamlessly into precision aim');
    assert.equal(p.snowBackyard.packing, false, 'Packing stops immediately when switching to aim');
    step(1, { dartHeld: false, aimVector: { x: 1, y: 0 } });
    assert.equal(p.springs, 0, 'Releasing after pushing stick throws the freshly packed snowball');
    assert.equal(engine.darts.length, 1, 'Snowball projectile launched');
    assert.equal(engine.darts[0].snowball, true, 'Projectile flagged as snowball');
    assert.equal(engine.darts[0].bouncesLeft, 0, 'Snowball has 0 wall bounces');
    assert.equal(engine.darts[0].collectible, false, 'Snowball is never a floor pickup');

    // Verify Hold Paw groom-healing still works cleanly without any conflict!
    engine.darts = [];
    p.pos = { x: 112, y: 360 };
    p.hp = 60;
    p.healPackRemaining = 40;
    step(1, { meleePressed: true, meleeHeld: true });
    step(60, { meleeHeld: true });
    assert.ok(p.hp > 62, `Hold Paw groom-healing works cleanly (HP=${p.hp.toFixed(1)})`);
    console.log('✓ Manual snowball packing (0 -> 5), neutral cancel, pack-to-aim throw, and zero Heal conflict verified');
  }

  // 5. Snowball NEVER bounces off solid obstacles & shatters cleanly on impact (cat & wall)
  {
    const [p, q] = setupSmall();
    splats = 0;
    // Shoot snowball straight north into the left snow-trellis wall (x: 318..416, y: 274..302)
    p.pos = { x: 365, y: 350 };
    q.pos = { x: 1080, y: 380 };
    p.facingAngle = -Math.PI / 2;
    p.springs = 3;
    step(1, { dartPressed: true, dartHeld: false });
    assert.equal(engine.darts.length, 1, 'Snowball spawned toward trellis');
    step(20);
    assert.equal(engine.darts.length, 0, 'Snowball shattered on wall without bouncing or dropping on floor');
    assert.ok(splats >= 1, 'Snowball wall impact triggered splat cue');

    // Shoot snowball directly at opponent cat (after dart cooldown clears)
    step(25);
    p.pos = { x: 380, y: 500 };
    q.pos = { x: 520, y: 500 };
    p.facingAngle = 0;
    const qHpBefore = q.hp;
    step(1, { dartPressed: true, dartHeld: false });
    step(25);
    assert.ok(q.hp < qHpBefore, `Snowball damaged opponent (${qHpBefore} -> ${q.hp})`);
    assert.equal(engine.darts.length, 0, 'Snowball consumed cleanly on cat hit');
    console.log('✓ Snowball non-bouncing wall shatter and cat hit verified');
  }

  // 6. Outdoor BBQ Grill dispenses food onto platter & restores Energy while keeping cat warm
  {
    const [p, q] = setupSmall();
    engine.triggerFeederDispense();
    step(140);
    assert.ok(engine.feeder.amount > 10, `BBQ grill dispensed grilled food (${engine.feeder.amount.toFixed(1)})`);
    p.energy = 35;
    p.pos = { x: engine.feeder.bowlPos.x, y: engine.feeder.bowlPos.y + 30 };
    q.pos = { x: 1080, y: 380 };
    const hpBefore = p.hp;
    step(90, { meleeHeld: true });
    assert.ok(p.energy > 50, `Eating from outdoor BBQ platter restored energy (${p.energy.toFixed(1)})`);
    assert.equal(p.hp, hpBefore, 'Eating at outdoor BBQ platter takes 0 cold HP drain');
    console.log('✓ Outdoor BBQ grill food dispense + warm eating verified');
  }

  // 7. AI packs snowballs on snow and stays warm when chilled & low HP
  {
    const [p, q] = setupSmall();
    p.isAi = true;
    p.aiDifficulty = 'difficult';
    const brain = new CatAiBrain(p.id, 'difficult');
    q.pos = { x: 1080, y: 380 };
    let maxSpringsSeen = 0;
    for (let i = 0; i < 420; i++) {
      const f = brain.buildFrame(engine, 1 / 60);
      engine.step(1 / 60, [f, idle]);
      if (p.springs > maxSpringsSeen) maxSpringsSeen = p.springs;
    }
    assert.ok(maxSpringsSeen >= 2, `Difficult AI autonomously stepped onto snow & packed snowballs (max=${maxSpringsSeen})`);
    console.log(`✓ Difficult AI autonomously packed snowballs (reached ${maxSpringsSeen})`);

    // Also verify chilled low-HP AI retreats toward warmth (BBQ or dry deck)
    p.pos = { x: 400, y: 500 };
    p.hp = p.maxHp * 0.4;
    p.snowBackyard.chilled = true;
    p.snowBackyard.coldExposure = 2.0;
    const warmFrame = brain.buildFrame(engine, 1 / 60);
    assert.ok(warmFrame.directMoveVector, 'Chilled low-HP AI moves toward warmth');
    console.log('✓ Chilled low-HP AI seeks warmth');
  }

  console.log('\nALL SNOWY BACKYARD CHECKS PASSED!');
} finally {
  await server.close();
}
