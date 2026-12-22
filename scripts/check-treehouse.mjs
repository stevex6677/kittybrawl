import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});

try {
  const {
    ARENA_MAPS,
    circleIntersectsRect,
    getArenaVariants,
    onFootprint,
    outsideArena,
  } = await server.ssrLoadModule('/src/arena.ts');
  const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
  const { CatAiBrain } = await server.ssrLoadModule('/src/ai/catAi.ts');

  const baseTreehouse = ARENA_MAPS.find((a) => a.id === 'treehouse');
  assert.ok(baseTreehouse, 'Treehouse Park exists in ARENA_MAPS');
  assert.equal(baseTreehouse.name, 'Treehouse Park');
  const variants = getArenaVariants(baseTreehouse);
  assert.equal(variants.length, 2, 'Treehouse Park has small and large variants');

  // 1. Validate Small & Large geometry, spawns, no-feeder, seesaws, bridges
  for (const arena of variants) {
    assert.ok(arena.treehouse, `${arena.size} treehouse config present`);
    assert.equal(arena.feeder, undefined, `${arena.size} treehouse omits Automatic Feeder`);
    assert.equal(arena.treehouse.seesaws.length, 2, `${arena.size} has 2 symmetric Giant Seesaws`);
    assert.equal(arena.treehouse.bridges.length, 8, `${arena.size} has 8 Perimeter Edge Sky Bridges`);
    assert.equal(arena.spawns.length, 10, `${arena.size} has 10 mirrored spawns (up to 5v5)`);

    for (const [idx, sp] of arena.spawns.entries()) {
      assert.ok(!outsideArena(arena, sp, 10), `${arena.size} spawn ${idx} inside arena`);
      assert.ok(
        !arena.obstacles.some((o) => !o.passUnder && onFootprint(sp, o, 22)),
        `${arena.size} spawn ${idx} (${sp.x.toFixed(0)},${sp.y.toFixed(0)}) clear of obstacles`
      );
      for (const s of arena.treehouse.seesaws) {
        const dx = Math.cos(s.angle) * s.armLength;
        const dy = Math.sin(s.angle) * s.armLength;
        const launch = { x: s.pivot.x + dx, y: s.pivot.y + dy };
        const hammer = { x: s.pivot.x - dx, y: s.pivot.y - dy };
        assert.ok(
          Math.hypot(sp.x - s.pivot.x, sp.y - s.pivot.y) > 70 &&
            Math.hypot(sp.x - launch.x, sp.y - launch.y) > 58 &&
            Math.hypot(sp.x - hammer.x, sp.y - hammer.y) > 58,
          `${arena.size} spawn ${idx} clear of seesaw ${s.id}`
        );
      }
    }
    console.log(`${arena.size}: ${arena.spawns.length} valid spawns, 2 seesaws, 8 perimeter bridges, no feeder`);
  }

  let canPopCount = 0;
  let highSlamCount = 0;
  let lowSlamCount = 0;

  const engine = new GameEngine(
    { ...DEFAULT_CONFIG, energyDrainMinutes: 0, maxBombs: 0, maxBreakableBoxes: 0 },
    {
      onCanPopOpen: () => canPopCount++,
      onSeesawSlam: (_ev, high) => {
        if (high) highSlamCount++;
        else lowSlamCount++;
      },
    },
    4
  );
  engine.setTeams([0, 1, 0, 1]);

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

  const stepN = (n, perPlayer = []) => {
    for (let i = 0; i < n; i++) {
      const frames = engine.players.map((_, pid) => ({ ...idle, ...(perPlayer[pid] ?? {}) }));
      engine.step(1 / 60, frames);
    }
  };

  function setupTreehouse(size = 'small') {
    engine.setArena('treehouse', size);
    engine.paused = false;
    engine.bombs = [];
    engine.boxes = [];
    engine.pushableProps = [];
    return engine.players;
  }

  // 2. Verify starting springs (1 + scattered floor springs), single-tier slam stump, Cat Can 40 HP heal, Cat Grass & no Auto Feeder on Treehouse Park
  {
    const [p0, p1, p2, p3] = setupTreehouse('small');
    assert.equal(engine.feeder, null, 'Engine feeder is null on Treehouse Park');
    assert.equal(p0.springs, 1, 'Treehouse starts each cat with 1 Toy Spring');
    const initFloorSprings = engine.darts.filter((d) => d.grounded && d.collectible && d.z < 20);
    const initCanopySprings = engine.darts.filter((d) => d.grounded && d.collectible && d.z >= 140);
    assert.equal(initFloorSprings.length, 6, 'Treehouse scatters 6 initial collectible floor springs');
    assert.equal(initCanopySprings.length, 8, 'Treehouse stocks 8 initial collectible canopy springs (6 main decks + 2 mid-arc perches)');
    assert.equal(
      engine.arena.obstacles.filter((o) => o.prop === 'stump-tier1').length,
      0,
      'Single-tier seesaw removes stump-tier1'
    );
    const slamStumps = engine.arena.obstacles.filter((o) => o.prop === 'stump-tier2');
    assert.equal(slamStumps.length, 2, 'Treehouse has 2 single-tier slam stumps');
    assert.ok(slamStumps.every((o) => o.surfaceHeight >= 52 && o.surfaceHeight <= 68), 'Single slam stump is jumpable from ground and above highSlamMinStartZ');
    assert.equal(engine.kitchenItems.filter((i) => i.kind === 'can').length, 4, 'Small Treehouse spawns 4 Cat Cans (1 per canopy platform)');
    assert.equal(engine.treats.length, 0, 'Treehouse removes ground Cat Grass so canopy cans are the sole food/heal prize');

    // Verify Treehouse Cat Can restores up to 40 HP (even when Energy is already full!)
    const thCan = engine.kitchenItems.find((i) => i.kind === 'can');
    thCan.state = 'opened';
    thCan.owner = null;
    thCan.foodAmount = 1;
    thCan.pos = { x: 640, y: 520 };
    thCan.z = 0;
    thCan.age = 0;
    p0.pos = { x: 616, y: 520 };
    p0.z = 0;
    p0.groundZ = 0;
    p0.facingAngle = 0;
    p0.hp = 50;
    p0.energy = p0.maxEnergy;
    p1.pos = { x: 1050, y: 760 };
    p2.pos = { x: 120, y: 760 };
    p3.pos = { x: 980, y: 760 };
    stepN(240, [{ meleeHeld: true }]);
    assert.ok(
      Math.abs(p0.hp - 90) < 1.2,
      `Full Treehouse Cat Can heals up to 40 HP even at full Energy (50 -> ${p0.hp.toFixed(1)})`
    );
    console.log('Treehouse 1 starting spring, scattered springs, single-tier stump, 40 HP can heal & no ground Cat Grass verified');
  }

  // 3. Global Cat Can drop-to-open & multi-cat sharing logic (verified on both Playground & Treehouse!)
  {
    engine.setArena('playground', 'small');
    engine.paused = false;
    engine.bombs = [];
    engine.boxes = [];
    const [p0, p1, p2, p3] = engine.players;
    const can = engine.kitchenItems.find((i) => i.kind === 'can');
    assert.ok(can, 'Playground has a Cat Can');

    // Move p0 onto the surface next to the Cat Can, pick it up by tapping Paw
    p0.pos = { x: can.pos.x - 28, y: can.pos.y };
    p0.z = can.z;
    p0.groundZ = can.z;
    p0.facingAngle = 0;
    p1.pos = { x: 1020, y: 750 };
    p2.pos = { x: 150, y: 750 };
    p3.pos = { x: 980, y: 750 };
    stepN(1, [{ meleePressed: true, meleeHeld: true }]);
    // Keep holding Paw from the pickup press for 4 frames -> must NOT insta-drop!
    stepN(4, [{ meleeHeld: true }]);
    assert.equal(p0.kitchenItem, can, 'Cat holds can cleanly after pickup press');
    assert.equal(can.state, 'held', 'Can stays held until release');

    // Release Paw, move down to open floor, drop-open with Paw while holding -> seamless eat + share!
    p0.pos = { x: 560, y: 560 };
    p0.z = 0;
    p0.groundZ = 0;
    p0.facingAngle = 0;
    p0.hp = 55;
    p0.energy = 40;
    stepN(1, [{ meleeHeld: false }]); // release Paw

    // Place teammate p2 and ENEMY p1 right nearby!
    p2.pos = { x: 606, y: 536 };
    p2.z = 0;
    p2.groundZ = 0;
    p2.hp = 55;
    p2.energy = 40;
    p1.pos = { x: 606, y: 586 };
    p1.z = 0;
    p1.groundZ = 0;
    p1.hp = 55;
    p1.energy = 40;

    const popsBefore = canPopCount;
    // Frame 1: p0 presses & holds Paw -> drops & opens can immediately!
    stepN(1, [{ meleePressed: true, meleeHeld: true }, { meleeHeld: true }, { meleeHeld: true }]);
    assert.equal(p0.kitchenItem, null, 'p0 hands are freed immediately on Paw open');
    assert.equal(can.owner, null, 'Opened can has owner = null');
    assert.equal(can.state, 'opened', 'Can immediately transitions to opened state');
    assert.ok(canPopCount > popsBefore, 'Can pop-open SFX hook fired');
    assert.ok(!outsideArena(engine.arena, can.pos), 'Opened can placed inside arena');
    assert.ok(
      !engine.arena.obstacles.some((o) => !o.jumpable && circleIntersectsRect(can.pos, 10, o)),
      'Opened can never placed inside solid obstacle'
    );
    assert.equal(p0.isEating, true, 'Holding Paw seamlessly starts eating on the very same tick');

    // Continue holding Paw for p0 (carrier), p2 (teammate), and p1 (enemy) -> ALL 3 share Energy ONLY (no HP heal!)
    stepN(45, [{ meleeHeld: true }, { meleeHeld: true }, { meleeHeld: true }]);
    assert.ok(p0.energy > 48 && p0.hp === 55, `Carrier shared can Energy-only (hp=${p0.hp.toFixed(1)}, en=${p0.energy.toFixed(1)})`);
    assert.ok(p2.energy > 48 && p2.hp === 55, `Teammate shared can Energy-only (hp=${p2.hp.toFixed(1)}, en=${p2.energy.toFixed(1)})`);
    assert.ok(p1.energy > 48 && p1.hp === 55, `Enemy also shared can Energy-only (hp=${p1.hp.toFixed(1)}, en=${p1.energy.toFixed(1)})`);

    // Wall-safety check: facing point-blank into the north wall and pressing Paw must NOT clip into wall!
    can.state = 'held';
    can.owner = p0.id;
    can.foodAmount = 1;
    can.waitForRelease = false;
    p0.kitchenItem = can;
    p0.pos = { x: 600, y: 52 };
    p0.facingAngle = -Math.PI / 2;
    stepN(1, [{ meleePressed: true }]);
    assert.equal(can.state, 'opened');
    assert.ok(
      !engine.arena.obstacles.some((o) => !o.jumpable && circleIntersectsRect(can.pos, 10, o)),
      'Wall-adjacent Paw open safely avoids clipping inside north wall'
    );

    // Verify Spring throw still works: missed throw AND direct enemy hit BOTH pop open so anyone can eat!
    can.state = 'held';
    can.owner = p0.id;
    can.foodAmount = 1;
    can.waitForRelease = false;
    p0.kitchenItem = can;
    p0.pos = { x: 300, y: 540 };
    p0.facingAngle = 0;
    p1.pos = { x: 1050, y: 780 };
    p2.pos = { x: 150, y: 780 };
    stepN(1, [{ dartPressed: true, aimVector: { x: 1, y: 0 } }]);
    stepN(48);
    assert.equal(can.state, 'opened', 'Missed Spring throw pops Cat Can open on landing');

    // Direct hit on enemy p1 -> deals bonk damage AND bursts/destroys the can so rivals never get a free meal!
    can.state = 'held';
    can.owner = p0.id;
    can.foodAmount = 1;
    can.waitForRelease = false;
    p0.kitchenItem = can;
    p0.pos = { x: 340, y: 560 };
    p0.facingAngle = 0;
    p1.pos = { x: 470, y: 560 };
    p1.hp = p1.maxHp;
    const enemyHpBefore = p1.hp;
    stepN(1, [{ dartPressed: true, aimVector: { x: 1, y: 0 } }]);
    stepN(36);
    assert.ok(p1.hp < enemyHpBefore, 'Direct Cat Can throw still deals bonk damage to enemy');
    assert.equal(can.state, 'broken', 'Direct Cat Can hit destroys the can so enemies cannot eat it');
    console.log('Cat Can drop-to-open, seamless hold-eat, multi-cat sharing, wall safety & hit-to-destroy throw verified');
  }

  // 4. Giant Seesaw teamwork: plank surface support (no clipping), ground walk/jump NEVER triggers, Tier-2 drop triggers smooth swing!
  {
    const [p0, p1, p2, p3] = setupTreehouse('small');
    const westSeesaw = engine.seesaws[0];
    const westDeck = engine.arena.obstacles.find((o) => o.prop === 'treehouse-west');
    const tier2 = engine.arena.obstacles.find((o) => o.prop === 'stump-tier2' && o.x < 600);
    assert.ok(westDeck && tier2);

    // 4a. Verify normal jump from ground CANNOT reach Tier-3 treehouse
    p0.pos = { x: westDeck.x + westDeck.w / 2, y: westDeck.y + westDeck.h + 24 };
    p0.facingAngle = -Math.PI / 2;
    p1.pos = { x: 1050, y: 760 };
    p2.pos = { x: 960, y: 760 };
    p3.pos = { x: 920, y: 760 };
    stepN(1, [{ jumpPressed: true, aimVector: { x: 0, y: -1 } }]);
    stepN(20);
    assert.equal(p0.z, 0, 'Normal jump from floor cannot reach Tier-3 Treehouse');

    // 4b. Standing on Launch End elevates cat cleanly onto the top of the plank (no clipping!),
    // AND walking right through/under the raised Hammer End OR pressing Jump from flat ground NEVER triggers the seesaw!
    p0.pos = { ...westSeesaw.launchPos };
    p0.z = 0;
    p0.groundZ = 0;
    // Start p2 south of the raised Hammer End and walk straight North right through/under it
    p2.pos = { x: westSeesaw.hammerPos.x, y: westSeesaw.hammerPos.y + 62 };
    p2.z = 0;
    p2.groundZ = 0;
    p2.facingAngle = -Math.PI / 2;
    const highBeforeWalk = highSlamCount;
    const lowBeforeWalk = lowSlamCount;
    stepN(4, [{}, {}, {}]);
    assert.ok(
      p0.z >= 11 && p0.z <= 20 && Math.abs(p0.z - p0.groundZ) < 0.5,
      `Rider standing on Launch End stands cleanly on top of plank (z=${p0.z.toFixed(1)}, groundZ=${p0.groundZ.toFixed(1)})`
    );

    // Walk p2 straight across the raised Hammer End
    for (let i = 0; i < 48; i++) {
      stepN(1, [{}, {}, { directMoveVector: { x: 0, y: -1 }, aimVector: { x: 0, y: -1 } }]);
    }
    assert.equal(highSlamCount, highBeforeWalk, 'Walking under/past raised Hammer End NEVER triggers high slam');
    assert.equal(lowSlamCount, lowBeforeWalk, 'Walking under/past raised Hammer End NEVER triggers low slam');
    assert.equal(westSeesaw.activeSwing, null, 'Seesaw stays idle when walked past');
    assert.ok(westSeesaw.tilt > 0.95, `Seesaw remains undisturbed (tilt=${westSeesaw.tilt.toFixed(2)})`);
    assert.equal(p2.z, 0, 'Walking cat stays cleanly on the ground under raised Hammer End');
    assert.ok(p2.pos.y < westSeesaw.hammerPos.y - 25, 'Walking cat passed completely past the raised Hammer End');

    // Press Jump on flat ground right beside the raised Hammer End -> does NOT hop onto it or trigger!
    p2.pos = { x: westSeesaw.hammerPos.x + 54, y: westSeesaw.hammerPos.y };
    p2.z = 0;
    p2.groundZ = 0;
    p2.facingAngle = Math.PI;
    stepN(1, [{}, {}, { jumpPressed: true, aimVector: { x: -1, y: 0 } }]);
    stepN(28);
    assert.equal(highSlamCount, highBeforeWalk, 'Flat-ground Jump beside Hammer End NEVER triggers seesaw');
    assert.equal(lowSlamCount, lowBeforeWalk, 'Flat-ground Jump beside Hammer End NEVER triggers low slam');
    assert.equal(p2.z, 0, 'Flat-ground Jump beside Hammer End stays on ground');
    assert.ok(westSeesaw.tilt > 0.95, 'Seesaw remains undisturbed after flat-ground Jump');

    // Verify solid fulcrum log collision prevents clipping through central pivot
    p2.pos = { x: westSeesaw.config.pivot.x, y: westSeesaw.config.pivot.y + 46 };
    p2.z = 0;
    p2.groundZ = 0;
    for (let i = 0; i < 20; i++) {
      stepN(1, [{}, {}, { directMoveVector: { x: 0, y: -1 }, aimVector: { x: 0, y: -1 } }]);
    }
    const pivotDist = Math.hypot(p2.pos.x - westSeesaw.config.pivot.x, p2.pos.y - westSeesaw.config.pivot.y);
    assert.ok(
      pivotDist >= p2.radius + 16,
      `Fulcrum log keeps grounded cats from clipping through center pivot (dist=${pivotDist.toFixed(1)})`
    );

    // 4c. Tier-2 Heavy Drop Slam -> catapults BOTH p0 and p3 (multi-rider!) straight onto Tier-3 Treehouse,
    //     unleashes knockback shockwave on nearby enemy p1, and grants grounded slammer p2 a brief shield!
    p0.pos = { x: westSeesaw.launchPos.x - 8, y: westSeesaw.launchPos.y };
    p0.z = 0;
    p0.groundZ = 0;
    p3.pos = { x: westSeesaw.launchPos.x + 10, y: westSeesaw.launchPos.y + 4 };
    p3.z = 0;
    p3.groundZ = 0;
    p1.pos = { x: westSeesaw.hammerPos.x, y: westSeesaw.hammerPos.y + 95 };
    p1.z = 0;
    p1.groundZ = 0;
    const p1StartY = p1.pos.y;
    p2.pos = { x: tier2.x + 28, y: tier2.y + tier2.h / 2 };
    p2.z = tier2.surfaceHeight;
    p2.groundZ = tier2.surfaceHeight;
    p2.facingAngle = Math.PI;
    p2.shieldTimer = 0;

    const highBefore = highSlamCount;
    stepN(1, [{}, {}, { jumpPressed: true, aimVector: { x: -1, y: 0 } }]);
    const midTilts = [];
    let slammerPostImpactZ = 0;
    let slammerShieldSeen = false;
    for (let i = 0; i < 95; i++) {
      // Spam dashPressed on Rider 1 once catapulted to verify mid-catapult Dash cannot overshoot the deck!
      stepN(1, [p0.jumpPhase === 'airborne' ? { dashPressed: true } : {}]);
      if (westSeesaw.activeSwing && westSeesaw.tilt < 0.85 && westSeesaw.tilt > -0.85) {
        midTilts.push(westSeesaw.tilt);
      }
      if (highSlamCount > highBefore && slammerPostImpactZ === 0) {
        slammerPostImpactZ = p2.z;
        if (p2.shieldTimer > 2.5) slammerShieldSeen = true;
      }
    }
    assert.ok(highSlamCount > highBefore, 'Single-stump drop triggers HIGH POWER seesaw slam');
    assert.ok(slammerShieldSeen, 'Teamwork seesaw slam grants brief Nine Lives Shield to grounded slammer');
    assert.ok(p1.pos.y > p1StartY + 40, `Seesaw slam shockwave knocks nearby enemy back (${p1StartY.toFixed(0)} -> ${p1.pos.y.toFixed(0)})`);
    assert.ok(
      midTilts.length >= 5,
      `Seesaw animates continuously across multiple intermediate frames (got ${midTilts.length} mid-swing frames)`
    );
    assert.ok(
      slammerPostImpactZ >= 11 && slammerPostImpactZ <= 20,
      `Slammer settles cleanly on top of downed Hammer End plank (z=${slammerPostImpactZ.toFixed(1)})`
    );
    assert.ok(
      Math.abs(p0.z - westDeck.surfaceHeight) < 2 && onFootprint(p0.pos, westDeck, 8),
      `Rider 1 landed cleanly on Tier-3 West Treehouse (z=${p0.z.toFixed(1)}, pos=${p0.pos.x.toFixed(0)},${p0.pos.y.toFixed(0)})`
    );
    assert.ok(
      Math.abs(p3.z - westDeck.surfaceHeight) < 2 && onFootprint(p3.pos, westDeck, 8),
      `Rider 2 also landed cleanly on Tier-3 West Treehouse (z=${p3.z.toFixed(1)})`
    );
    console.log(`Giant Seesaw anti-clip, high-drop-only trigger & continuous swing (${midTilts.length} mid-frames) verified`);
  }

  // 5. Full 360-degree Perimeter Canopy Ring traversal (8 bridges!) + ground underpass (South Terrace & perimeter bridge!)
  {
    const [p0, p1, p2, p3] = setupTreehouse('small');
    const centerOf = (prop) => {
      const o = engine.arena.obstacles.find((x) => x.prop === prop);
      assert.ok(o, `Missing obstacle ${prop}`);
      return { x: o.x + o.w * 0.5, y: o.y + o.h * 0.5, obs: o };
    };
    const west = centerOf('treehouse-west');
    const nw = centerOf('treehouse-corner-nw');
    const north = centerOf('treehouse-north');
    const ne = centerOf('treehouse-corner-ne');
    const east = centerOf('treehouse-east');
    const se = centerOf('treehouse-corner-se');
    const south = centerOf('treehouse-south');
    const sw = centerOf('treehouse-corner-sw');
    const canopyZ = engine.arena.treehouse.canopyZ;
    const southWestBridge = engine.arena.treehouse.bridges.find((b) => b.id === 'bridge-s-west');

    // 5a. Walk p0 in a FULL 360-degree elliptical arc loop across ALL 8 platforms & ALL 8 curved bridges!
    p0.pos = { x: west.x, y: west.y };
    p0.z = canopyZ;
    p0.groundZ = canopyZ;

    // 5b. Simultaneously walk p1 on the GROUND straight underneath the cantilevered South Sunlit Terrace!
    p1.pos = { x: south.obs.x - 40, y: south.obs.y + south.obs.h * 0.5 };
    p1.z = 0;
    p1.groundZ = 0;

    // 5c. Simultaneously walk p2 on the GROUND straight underneath the South-West Arc Bridge!
    p2.pos = { x: southWestBridge.cx, y: southWestBridge.cy - 65 };
    p2.z = 0;
    p2.groundZ = 0;
    p3.pos = { x: 960, y: 600 };

    const waypoints = [
      { x: nw.x, y: nw.y },
      { x: north.x, y: north.y },
      { x: ne.x, y: ne.y },
      { x: east.x, y: east.y },
      { x: se.x, y: se.y },
      { x: south.x, y: south.y },
      { x: sw.x, y: sw.y },
      { x: west.x, y: west.y },
    ];
    let wpIdx = 0;
    let minLoopZ = Infinity;
    let visitedNorth = false;
    let visitedEast = false;
    let visitedSouth = false;
    let maxUnderSouthZ = 0;
    let maxUnderBridgeZ = 0;

    for (let i = 0; i < 960; i++) {
      const target = waypoints[Math.min(wpIdx, waypoints.length - 1)];
      const dx = target.x - p0.pos.x;
      const dy = target.y - p0.pos.y;
      const d = Math.hypot(dx, dy);
      if (d < 16 && wpIdx < waypoints.length - 1) wpIdx++;
      const dir0 = d > 1e-4 ? { x: dx / d, y: dy / d } : { x: 0, y: 0 };

      stepN(1, [
        { directMoveVector: dir0, aimVector: dir0 },
        { directMoveVector: { x: 1, y: 0 }, aimVector: { x: 1, y: 0 } },
        { directMoveVector: { x: 0, y: 1 }, aimVector: { x: 0, y: 1 } },
      ]);
      if (p0.z < minLoopZ) minLoopZ = p0.z;
      if (onFootprint(p0.pos, north.obs, 4)) visitedNorth = true;
      if (onFootprint(p0.pos, east.obs, 4)) visitedEast = true;
      if (onFootprint(p0.pos, south.obs, 4)) visitedSouth = true;
      if (p1.z > maxUnderSouthZ) maxUnderSouthZ = p1.z;
      if (p2.z > maxUnderBridgeZ) maxUnderBridgeZ = p2.z;
    }

    assert.ok(
      visitedNorth && visitedEast && visitedSouth && onFootprint(p0.pos, west.obs, 12) && Math.abs(minLoopZ - canopyZ) < 1,
      `Canopy cat completed FULL 360-degree Perimeter Ring across all 8 edge bridges (north=${visitedNorth}, east=${visitedEast}, south=${visitedSouth}, minZ=${minLoopZ.toFixed(1)}, end=${p0.pos.x.toFixed(0)},${p0.pos.y.toFixed(0)})`
    );
    assert.ok(
      p1.pos.x > south.obs.x + south.obs.w + 20 && maxUnderSouthZ === 0,
      `Ground cat walked cleanly UNDER the cantilevered South Terrace with zero air wall (endX=${p1.pos.x.toFixed(0)}, maxZ=${maxUnderSouthZ})`
    );
    assert.ok(
      p2.pos.y > southWestBridge.cy + 16 && maxUnderBridgeZ === 0,
      `Ground cat walked cleanly UNDER the South-West Perimeter Bridge with zero air wall (endY=${p2.pos.y.toFixed(0)}, maxZ=${maxUnderBridgeZ})`
    );
    console.log('Full 360-degree Perimeter Canopy Ring (8 edge bridges) + underpasses verified');
  }

  // 6. AI teamwork: Difficult AI hops onto single Slam Stump -> slams Hammer End to launch waiting teammate!
  {
    const [p0, p1, p2, p3] = setupTreehouse('small');
    const westSeesaw = engine.seesaws[0];
    const westDeck = engine.arena.obstacles.find((o) => o.prop === 'treehouse-west');
    const brain2 = new CatAiBrain(2, 'difficult');

    // p0 (Red) waits on West Seesaw Launch End; p2 (Red Difficult AI) starts on ground nearby; enemies far away
    p0.pos = { ...westSeesaw.launchPos };
    p0.z = 0;
    p0.groundZ = 0;
    p2.pos = { x: westSeesaw.config.slamPlatformPos.x + 12, y: westSeesaw.config.slamPlatformPos.y + 84 };
    p2.z = 0;
    p2.groundZ = 0;
    p1.pos = { x: 1080, y: 760 };
    p3.pos = { x: 1020, y: 760 };

    let launchedToTreehouse = false;
    for (let tick = 0; tick < 200; tick++) {
      const f2 = brain2.buildFrame(engine, 1 / 60);
      engine.step(1 / 60, [idle, idle, f2, idle]);
      if (p0.z >= westDeck.surfaceHeight - 2 && onFootprint(p0.pos, westDeck, 8)) {
        launchedToTreehouse = true;
        break;
      }
    }
    assert.ok(
      launchedToTreehouse,
      `Difficult AI teammate autonomously hopped single slam stump & slammed seesaw to launch p0 onto Treehouse (p0 z=${p0.z.toFixed(1)}, p2 pos=${p2.pos.x.toFixed(0)},${p2.pos.y.toFixed(0)} z=${p2.z.toFixed(0)})`
    );
    console.log('Difficult AI single-stump seesaw teamwork launch verified');
  }

  // 7. Stage switching cleanliness (Treehouse -> Living Room -> Treehouse Large)
  {
    engine.setArena('living-room', 'small');
    assert.equal(engine.seesaws.length, 0);
    assert.equal(engine.players[0].treehouse, undefined);
    assert.ok(engine.feeder, 'Living Room restores Automatic Feeder');

    engine.setArena('treehouse', 'large');
    assert.equal(engine.seesaws.length, 2);
    assert.equal(engine.feeder, null);
    assert.equal(engine.kitchenItems.filter((i) => i.kind === 'can').length, 5, 'Large Treehouse spawns 5 Cat Cans');
    assert.ok(engine.players[0].treehouse);
    console.log('Stage switching & Large Treehouse 5-Can setup verified');
  }

  console.log('All Treehouse Park & Cat Can sharing tests passed!');
} finally {
  await server.close();
}
