import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});
try {
  const { onFootprint, ARENA_MAPS, getArenaVariants } = await server.ssrLoadModule('/src/arena.ts');
  for (const arena of getArenaVariants(ARENA_MAPS.find((a) => a.bath))) {
    const clear = (p, pad) => !arena.obstacles.some((o) => onFootprint(p, o, pad));
    assert.ok(arena.spawns.every((p) => clear(p, 30)));
    let floor = 0,
      dry = 0;
    for (let y = 28; y < arena.height - 28; y += 5) {
      for (let x = 28; x < arena.width - 28; x += 5) {
        if (!clear({ x, y }, 0)) continue;
        floor++;
        if (arena.bath.mats.some((m) => Math.abs(x - m.x) <= m.w / 2 && Math.abs(y - m.y) <= m.h / 2)) dry++;
      }
    }
    assert.ok(Math.abs(dry / floor - 0.3) < 0.02);
    console.log(arena.size, 'dry floor', ((100 * dry) / floor).toFixed(1) + '%');
  }
  const { GameEngine } = await server.ssrLoadModule('/src/engine.ts');
  const { DEFAULT_CONFIG } = await server.ssrLoadModule('/src/config.ts');
  const { CatAiBrain } = await server.ssrLoadModule('/src/ai/catAi.ts');
  const { nearestKitchenItem } = await server.ssrLoadModule('/src/kitchenItems.ts');
  const { BATH, slippery, waterCharge } = await server.ssrLoadModule('/src/bathroom.ts');
  let readyChimes = 0;
  const e = new GameEngine({ ...DEFAULT_CONFIG, energyDrainMinutes: 0, dartCount: 3, dartBounces: 3 },
    { onWaterReady: () => readyChimes++ }, 4);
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
  const right = { x: 1, y: 0 };
  const paw = { meleeHeld: true };
  const step = (n, frame = {}) => {
    for (let i = 0; i < n; i++) e.step(1 / 60, [{ ...idle, ...frame }]);
  };
  const close = (x, y) => assert.ok(Math.abs(x - y) < 0.0001, `${x} != ${y}`);
  function start() {
    e.setArena('bathroom');
    e.paused = false;
    e.boxes = [];
    e.bombs = [];
    const [p, q] = e.players;
    p.pos = { x: 520, y: 320 };
    q.pos = { x: 690, y: 320 };
    return e.players;
  }
  function lane() {
    const [p, q, c, d] = start();
    p.pos = { x: 320, y: 342 };
    q.pos = { x: 950, y: 342 };
    c.pos = { x: 450, y: 650 };
    d.pos = { x: 850, y: 690 };
    readyChimes = 0;
    return [p, q];
  }
  function aim(n) {
    step(1, { dartPressed: true, dartHeld: true, aimVector: right });
    step(n - 1, { dartHeld: true, aimVector: right });
  }
  {
    const [p, q] = lane();
    aim(35);
    assert.ok(waterCharge(p) < 1);
    step(1, { aimVector: right });
    const normal = e.darts[0];
    assert.equal(readyChimes, 0);
    assert.equal(p.springs, 4);
    assert.equal(normal.powerShot, false);
    close(p.knockbackVel.x, 0);
    step(50);
    assert.equal(q.bath.wet, 0, 'The target is beyond normal range');
    const [cat, target] = lane();
    aim(36);
    close(waterCharge(cat), 1);
    assert.equal(cat.springs, 5);
    assert.equal(e.darts.length, 0);
    const [from, to] = e.springGuide(cat);
    assert.ok(to.x - from.x > 620 && to.x < 1027, 'Guide reaches past the target and stops at the toilet');
    step(1, { aimVector: right });
    assert.equal(readyChimes, 1);
    assert.equal(cat.springs, 3);
    assert.equal(e.darts.length, 1);
    const power = e.darts[0];
    assert.ok(power.powerShot && power.precision && !power.collectible && !power.bouncesLeft);
    close(power.damage, normal.damage * 1.8);
    close(power.maxRange, normal.maxRange * 1.6);
    close(power.radius, normal.radius * 1.8);
    close(cat.knockbackVel.x, -BATH.power.recoil);
    for (let i = 0; i < 50 && !target.bath.wet; i++) step(1);
    assert.equal(target.bath.wet, 2);
    assert.ok(target.knockbackVel.x > BATH.impact);
    assert.ok(cat.pos.x < 290, 'Charged shot slides the shooter back across tiles');
    console.log('Power shot:', power.maxRange, 'range,', power.damage, 'damage,', target.bath.wet, 'drops');
  }
  for (const hz of [30, 60, 120]) {
    const [p] = lane();
    for (let i = 0; i < Math.round(hz * BATH.power.seconds); i++) {
      e.step(1 / hz, [{ ...idle, dartPressed: i === 0, dartHeld: true, aimVector: right }]);
    }
    assert.equal(readyChimes, 1);
    e.step(1 / hz, [{ ...idle, aimVector: right }]);
    assert.equal(p.springs, 3);
  }
  {
    const [p] = lane();
    p.springs = 1;
    aim(90);
    assert.equal(readyChimes, 0);
    close(waterCharge(p), 0);
    step(1, { aimVector: right });
    assert.equal(p.springs, 0);
    assert.ok(e.darts[0].precision && !e.darts[0].powerShot);
    close(e.darts[0].maxRange, DEFAULT_CONFIG.dartRange);
  }
  for (const dash of [false, true]) {
    const [p] = lane();
    aim(75);
    assert.equal(readyChimes, 1);
    if (dash) step(1, { dartHeld: true, aimVector: right, dashPressed: true });
    else step(20, { dartHeld: true });
    step(1);
    assert.equal(p.springs, 5);
    assert.equal(e.darts.length, 0);
    close(waterCharge(p), 0);
  }
  {
    const [p] = lane();
    p.springs = 1;
    aim(40);
    assert.equal(readyChimes, 0);
    p.pos = { ...e.arena.bath.sources[0] };
    step(30, { dartHeld: true, aimVector: right });
    assert.equal(readyChimes, 1);
    step(1, { aimVector: right });
    assert.equal(p.springs, 0);
    assert.equal(p.bath.powerReadyAt, null);
  }
  {
    const [p] = lane();
    p.pos = { ...e.arena.bath.mats[0] };
    aim(36);
    step(1, { aimVector: right });
    assert.ok(e.darts[0].powerShot);
    close(p.knockbackVel.x, 0);
  }
  {
    const [p, q] = lane();
    p.pos = { x: 540, y: 330 };
    q.pos = { x: 760, y: 407 };
    aim(36);
    const [from, to] = e.springGuide(p);
    step(1, { aimVector: right });
    const shot = e.darts[0];
    close(shot.angle, Math.atan2(to.y - from.y, to.x - from.x));
    assert.ok(shot.angle > 0.30, 'Full charge corrects a wider aiming error');
    q.bath.wet = 2;
    q.bath.remaining = 3;
    step(20);
    assert.equal(q.bath.wet, 3);
    assert.ok(q.bath.remaining > 3.5);
  }
  {
    const [p, q] = lane();
    p.pos = { x: 313, y: 424 };
    q.pos = { x: 567, y: 424 };
    aim(36);
    step(1, { aimVector: right });
    assert.equal(p.springs, 3);
    step(30);
    assert.equal(p.springs, 4, 'Recoil can carry the shooter into the refill zone');
    assert.equal(q.bath.wet, 0);
    assert.equal(e.darts.length, 0, 'Charged shots stop on furniture');
  }
  {
    const [p, q] = start();
    assert.equal(p.springs, 5);
    for (let i = 1; i <= 4; i++) {
      step(1, { dartPressed: true });
      assert.equal(e.darts.length, 1);
      assert.equal(e.darts[0].collectible, false);
      assert.equal(e.darts[0].bouncesLeft, 0);
      step(36);
      assert.equal(q.bath.wet, Math.min(i, 3));
    }
    q.shieldTimer = 2;
    const hp = q.hp;
    step(60);
    close(hp - q.hp, (q.maxHp * BATH.wetDamage[3]) / 2);
    step(60 * 3 * BATH.wetLayerTime);
    assert.equal(q.bath.wet, 0);
    assert.equal(e.darts.length, 0);
    p.springs = 0;
    const notices = e.foodNoticeEvents.length;
    step(1, { dartPressed: true });
    assert.equal(e.darts.length, 0);
    assert.equal(e.foodNoticeEvents.length, notices, 'Empty water uses visual feedback only');
    assert.ok(p.emptySpringFlashTimer > 0);
    q.pos = { x: 680, y: 400 }; // Keep the hit target clear of the sink boundary.
    for (const s of e.arena.bath.sources) {
      p.springs = 0;
      p.pos = { x: s.x, y: s.y + BATH.refillRadius + 1 };
      step(31);
      assert.equal(p.springs, 0);
      p.pos.y = s.y + BATH.refillRadius;
      step(30);
      assert.equal(p.springs, 1, 'The painted rim must be inside the refill zone');
      p.pos = { ...s };
      step(130);
      assert.equal(p.springs, 5);
    }
  }
  {
    const [p, q, ally] = start();
    assert.equal(e.kitchenItems.length, 0, 'No handheld dryer in the bathroom');
    const [left, rightStand] = e.arena.bath.dryers;
    close(left.y, rightStand.y);
    close(left.x + rightStand.x, e.arena.width);
    const stands = e.arena.obstacles.filter((o) => o.prop === 'dryer-stand');
    assert.equal(stands.length, 2);
    assert.ok(!e.arena.bath.sources.some((s) =>
      Math.hypot(s.x - left.x, s.y - left.y) < BATH.dryerRadius + BATH.refillRadius), 'Dryers sit apart from refill rings');
    // Wet drops decay one at a time; a new hit restarts only the current drop's timer.
    p.pos = { x: 520, y: 320 };
    q.pos = { x: 1020, y: 680 };
    ally.pos = { x: 450, y: 650 };
    Object.assign(p.bath, { wet: 3, remaining: BATH.wetLayerTime, source: 1 });
    let hp = p.hp;
    step(60);
    close(hp - p.hp, p.maxHp * BATH.wetDamage[3]);
    step(60 * (BATH.wetLayerTime - 1) - 2);
    assert.equal(p.bath.wet, 3);
    step(3);
    assert.equal(p.bath.wet, 2);
    hp = p.hp;
    step(60);
    close(hp - p.hp, p.maxHp * BATH.wetDamage[2]);
    step(60 * (BATH.wetLayerTime - 1));
    assert.equal(p.bath.wet, 1);
    step(60 * BATH.wetLayerTime);
    assert.equal(p.bath.wet, 0);
    assert.equal(p.bath.source, -1);
    // Standing in the warm circle dries one drop per interval without pushing anyone.
    const spot = { x: left.x + BATH.dryerRadius - 4, y: left.y };
    p.pos = { ...spot };
    Object.assign(p.bath, { wet: 3, remaining: BATH.wetLayerTime, source: 1 });
    step(Math.round(60 * BATH.dryInterval) - 2);
    assert.equal(p.bath.wet, 3);
    assert.equal(p.bath.nearDryer, true);
    step(3);
    assert.equal(p.bath.wet, 2);
    step(Math.round(60 * 2 * BATH.dryInterval));
    assert.equal(p.bath.wet, 0);
    close(p.pos.x, spot.x);
    close(p.pos.y, spot.y);
    // Just outside the rim: no drying, only the normal decay.
    p.pos = { x: left.x + BATH.dryerRadius + 2, y: left.y };
    Object.assign(p.bath, { wet: 2, remaining: BATH.wetLayerTime, source: 1 });
    step(60);
    assert.equal(p.bath.nearDryer, false);
    assert.equal(p.bath.wet, 2);
    // The stands are neutral: either team dries at either stand.
    q.pos = { x: rightStand.x - BATH.dryerRadius + 4, y: rightStand.y };
    Object.assign(q.bath, { wet: 1, remaining: BATH.wetLayerTime, source: 0 });
    step(Math.round(60 * BATH.dryInterval) + 1);
    assert.equal(q.bath.wet, 0);
    // The stand itself is solid.
    p.pos = { x: left.x - 60, y: left.y };
    step(60, { directMoveVector: right });
    assert.ok(p.pos.x < left.x - BATH.dryerStandSize / 2, 'Cats cannot walk through the stand');
    console.log('Fixed dryers:', BATH.dryInterval, 's per drop; drops last', BATH.wetLayerTime, 's');
  }
  {
    const [p] = start();
    assert.ok(slippery(e.arena, p));
    step(60, { directMoveVector: right });
    const x = p.pos.x;
    step(12);
    assert.ok(p.pos.x > x + 20);
    assert.equal(p.bath.wet, 0);
    p.pos = { ...e.arena.bath.mats[0] };
    step(1);
    close(p.vel.x, 0);
    p.pos = { x: 600, y: 350 };
    step(12, { dartPressed: true, dartHeld: true, aimVector: right });
    step(20, { dartHeld: true });
    step(1);
    assert.equal(p.springs, 5);
    step(18, { dartPressed: true, dartHeld: true, aimVector: right });
    step(1, { aimVector: right });
    assert.equal(p.springs, 4);
  }
  {
    const [p, q] = start();
    const ai = new CatAiBrain(0);
    p.springs = 0;
    q.pos = { x: 1020, y: 680 };
    for (let i = 0; i < 420 && p.springs < 4; i++) e.step(1 / 60, [ai.buildFrame(e, 1 / 60)]);
    assert.ok(p.springs >= 4, 'AI failed to refill');
    Object.assign(p.bath, { wet: 3, remaining: 4, source: 1 });
    e.setPlayerHp(0, 0.001);
    step(1);
    assert.equal(p.hp, 0);
    assert.equal(p.bath.wet, 0);
    e.setPlayerHp(0, p.maxHp);
    assert.equal(p.springs, BATH.capacity);
  }
  {
    const [p, q] = start();
    q.pos = { x: 940, y: 410 };
    p.pos = { x: 456, y: 326 };
    step(1, { dashPressed: true, directMoveVector: right });
    step(10);
    const afterDash = p.pos.x;
    step(10);
    assert.ok(p.pos.x > afterDash + 10, 'Dash should coast on tiles');
    step(1, { directMoveVector: { x: -1, y: 0 } });
    assert.ok(p.vel.x > 0, 'Turning should retain momentum');
    step(20, { directMoveVector: { x: -1, y: 0 } });
    assert.ok(p.vel.x > 0, 'Dash momentum should survive sustained countersteering');
    step(45, { directMoveVector: { x: -1, y: 0 } });
    assert.ok(p.vel.x < 0);
  }
  {
    const [p, q] = start();
    p.pos = { x: 313, y: 424 };
    q.pos = { x: 567, y: 424 };
    step(1, { dartPressed: true });
    step(30);
    assert.equal(q.bath.wet, 0);
    assert.equal(q.hp, q.maxHp);
    assert.equal(e.darts.length, 0, 'Water must stop at the bench');
  }
  {
    const [p, q] = start();
    q.pos = { x: 940, y: 425 };
    p.pos = { x: 330, y: 342 };
    step(108, { directMoveVector: right });
    const x = p.pos.x;
    const initial = p.vel.x;
    close(initial, e.getPlayerStats(p).maxSpeed * BATH.tileSpeedScale);
    assert.equal(p.bath.coasting, false);
    step(1);
    assert.equal(p.bath.coasting, true);
    step(59);
    assert.equal(p.bath.coasting, true);
    assert.ok(p.pos.x - x > initial * 0.9, 'Tiles should still carry the cat well after release');
    assert.ok(p.vel.x > initial * 0.8);
    console.log('Coast after 1s:', (p.pos.x - x).toFixed(1), 'units from', initial.toFixed(1), 'units/s');
    step(1, { directMoveVector: { x: -1, y: 0 } });
    assert.equal(p.bath.coasting, false);
    assert.ok(p.vel.x > 0, 'Reversing on tiles preserves momentum');
    p.pos = { ...e.arena.bath.mats[0] };
    step(1);
    close(p.vel.x, 0);
  }
  for (const hz of [30, 60, 120]) {
    const [p, q] = start();
    p.pos = { x: 945, y: 342 };
    q.pos = { x: 820, y: 450 };
    const top = e.getPlayerStats(p).maxSpeed * BATH.tileSpeedScale;
    const tick = (dir) => e.step(1 / hz, [{ ...idle, directMoveVector: dir, aimVector: dir }]);
    for (let i = 1; i <= hz * 1.8; i++) {
      tick({ x: -1, y: 0 });
      if (i === 1) assert.ok(p.vel.x < 0 && p.vel.x > -top * 0.03);
      if (i === hz) assert.ok(-p.vel.x > top * 0.5 && -p.vel.x < top * 0.6);
    }
    close(p.vel.x, -top);
    const x = p.pos.x;
    let frames = 0;
    while (p.vel.x < 0 && frames < hz * 2) {
      tick(right);
      frames++;
      if (frames === hz / 2) assert.ok(p.bath.sliding && p.vel.x < -top * 0.5);
    }
    const drift = x - p.pos.x;
    assert.ok(frames / hz > 1.1 && frames / hz < 1.2);
    assert.ok(drift > top * 0.54 && drift < top * 0.58);
    console.log(hz, 'Hz reversal:', (frames / hz).toFixed(2), 's,', drift.toFixed(1), 'units');
    for (let i = 0; i < hz / 2; i++) tick(right);
    assert.ok(p.vel.x > top * 0.25 && p.vel.x < top * 0.35);
    for (let i = 0; i < hz / 4; i++) tick({ x: 0, y: 1 });
    assert.ok(p.vel.x > top * 0.2 && p.vel.y > 0, 'Sideways input adds momentum without snapping');
  }
  {
    const [p] = start();
    const normal = e.getPlayerStats(p).maxSpeed;
    const mat = e.arena.bath.mats[0];
    p.pos = { x: mat.x, y: mat.y };
    step(1, { directMoveVector: right });
    close(p.vel.x, normal);
    const bench = e.arena.obstacles.find(o => o.prop === 'bench');
    p.pos = { x: bench.x + bench.w / 2, y: bench.y + bench.h / 2 };
    p.z = p.groundZ = bench.surfaceHeight;
    step(1, { directMoveVector: right });
    close(p.vel.x, normal);
  }
  {
    const [p, q] = start();
    q.pos = { x: 940, y: 425 };
    const run = { directMoveVector: right, aimVector: right };
    p.selfVel.x = 210;
    step(1, { ...run, dartPressed: true, dartHeld: true });
    assert.equal(e.darts.length, 0);
    step(1, run);
    close(p.dartCooldownTimer, 0.3);
    assert.equal(p.springs, 4);
    assert.ok(e.darts[0].pos.x - p.pos.x >= p.radius + 8);
    assert.ok(e.darts[0].vel.x > DEFAULT_CONFIG.dartSpeed);
    step(13, run);
    assert.ok(p.vel.x > 200, 'Quick shots should not plant the paws');
    step(1, { ...run, dartPressed: true });
    assert.equal(p.springs, 4);
    step(4, run);
    assert.equal(p.springs, 3, 'A tap 67ms before the cooldown ends should fire once');
    step(13, run);
    step(1, { ...run, dartPressed: true });
    step(1, { ...run, dashPressed: true });
    step(8);
    assert.equal(p.springs, 3, 'Dash cancels pending tap');
  }
  {
    e.setArena('kitchen');
    e.paused = false;
    const [p] = e.players;
    p.pos = { x: 520, y: 640 };
    p.z = p.groundZ = 0;
    const [front, behind] = e.kitchenItems.filter((i) => !i.rackAccess);
    for (const item of [front, behind]) item.z = item.homeZ = 0;
    front.pos = { x: p.pos.x + 60, y: p.pos.y };
    behind.pos = { x: p.pos.x - 12, y: p.pos.y };
    for (const sign of [-1, 1]) {
      p.facingAngle = sign * Math.PI / 4;
      assert.equal(nearestKitchenItem(e.arena, e.kitchenItems, p), front);
      p.facingAngle += sign * 0.01;
      assert.equal(nearestKitchenItem(e.arena, e.kitchenItems, p), null);
    }
    p.facingAngle = Math.PI;
    p.selfVel.x = -120;
    step(1, { meleePressed: true, aimVector: right, directMoveVector: right });
    assert.equal(p.kitchenItem, front, 'Face the new direction even when sliding backward');
  }
  {
    e.setArena('kitchen');
    e.paused = false;
    const [p] = e.players;
    p.pos = { x: 520, y: 640 };
    p.z = p.groundZ = 0;
    const item = e.kitchenItems.find((i) => !i.rackAccess);
    item.z = item.homeZ = 0;
    item.pos = { x: p.pos.x + 35, y: p.pos.y };
    p.facingAngle = 0;
    step(1, { meleePressed: true, aimVector: { x: -1, y: 0 } });
    assert.equal(p.kitchenItem, null);
    assert.equal(p.meleePhase, 'windup', 'Turning away leaves Paw available for a swipe');
  }
  {
    const [p, q] = start();
    const ai = new CatAiBrain(0);
    const stand = e.arena.bath.dryers[0];
    p.pos = { x: stand.x + 200, y: stand.y - 120 };
    q.pos = { x: e.arena.width - 120, y: 330 };
    Object.assign(p.bath, { wet: 3, remaining: BATH.wetLayerTime, source: 1 });
    let frames = 0;
    while (p.bath.wet > 0 && frames < 60 * 3 * BATH.wetLayerTime) {
      e.step(1 / 60, [ai.buildFrame(e, 1 / 60)]);
      frames++;
    }
    assert.equal(p.bath.wet, 0);
    assert.ok(frames < 60 * 2 * BATH.wetLayerTime, `AI should dry at the stand (took ${frames} frames)`);
    console.log('AI dried off at stand in', (frames / 60).toFixed(2), 's');
  }
  for (const size of ['small', 'medium']) {
    e.setArena('kitchen', size);
    e.paused = false;
    const [p] = e.players;
    for (const item of e.kitchenItems.filter(i => !i.rackAccess)) {
      p.z = p.groundZ = item.z;
      p.pos = { x: item.pos.x - 35, y: item.pos.y };
      p.facingAngle = Math.PI;
      assert.equal(nearestKitchenItem(e.arena, [item], p), null);
      p.facingAngle = 0;
      assert.equal(nearestKitchenItem(e.arena, [item], p), item);
      p.pos.x -= 40;
      assert.equal(nearestKitchenItem(e.arena, [item], p), null);
    }
    const rack = e.kitchenItems.filter(i => i.rackAccess);
    p.z = p.groundZ = rack[0].homeZ;
    p.pos = { ...rack[0].rackAccess };
    p.facingAngle = Math.PI / 2;
    assert.equal(nearestKitchenItem(e.arena, rack, p), null);
    step(1, { meleePressed: true, aimVector: { x: 0, y: -1 } });
    assert.ok(p.kitchenItem?.rackAccess);
  }
  for (const id of ['bathroom', 'courtyard', 'kitchen'])
    for (const size of ['small', 'medium']) {
      e.setArena(id, size);
      e.paused = false;
      assert.equal(e.arena.size, size);
      assert.equal(e.players[0].springs, id === 'bathroom' ? 5 : 2);
      assert.equal(e.arena.bath?.dryers.length ?? 0, id === 'bathroom' ? 2 : 0);
      if (id !== 'bathroom') {
        step(1, { dartPressed: true });
        close(e.players[0].dartCooldownTimer, DEFAULT_CONFIG.dartCooldown);
        assert.equal(e.darts.length, 3);
        assert.equal(e.darts[0].collectible, true);
        assert.equal(e.darts[0].bouncesLeft, 3);
        step(40);
        aim(45);
        step(1, { aimVector: right });
        assert.equal(e.players[0].springs, 0);
        assert.ok(e.darts.every(d => !d.powerShot && d.maxRange === DEFAULT_CONFIG.dartRange));
      }
    }
  {
    let killer;
    const team = new GameEngine({ ...DEFAULT_CONFIG }, { onKO: (_, owner) => (killer = owner) }, 4);
    team.setTeams([0, 1, 0, 1]);
    team.setArena('bathroom');
    team.paused = false;
    const [p, q, ally, other] = team.players;
    p.pos = { x: 520, y: 320 };
    q.pos = { x: 793, y: 320 };
    ally.pos = { x: 633, y: 320 };
    other.pos = { x: 1015, y: 750 };
    team.bombs = [];
    team.boxes = [];
    team.step(1 / 60, [{ ...idle, dartPressed: true }]);
    for (let i = 0; i < 30; i++) team.step(1 / 60, []);
    assert.equal(ally.hp, ally.maxHp);
    assert.equal(ally.bath.wet, 0);
    assert.equal(q.bath.wet, 1);
    q.hp = 0.001;
    team.step(1 / 60, []);
    assert.equal(killer, p.id);
    assert.equal(team.winnerTeam, null);
    other.hp = 0;
    team.step(1 / 60, []);
    assert.equal(team.winnerTeam, 0);
  }
  {
    const { Overlay2DHud } = await server.ssrLoadModule('/src/render3d/overlay2d.ts');
    const skills = new Set();
    e.setPlayerCount(10);
    for (let i = 0; i < 10; i++) {
      e.setArena('bathroom', i % 2 ? 'medium' : 'small');
      e.paused = false;
      const cat = e.players[i];
      const height = (sit) => Overlay2DHud.prototype.statusHeight(e, cat, sit) - cat.z;
      const standing = height(0);
      cat.bath.recoil = BATH.recoilTime;
      cat.bath.wet = 3;
      cat.springHoldTime = 0.4;
      close(height(1), standing);
      cat.springHoldTime = cat.bath.recoil = cat.bath.wet = 0;
      cat.springs = 0;
      e.fillSkillMeter(i);
      for (let f = 0; f < 180; f++) {
        const frames = [];
        frames[i] = { ...idle, jumpPressed: f === 0, jumpHeld: f < 90 };
        e.step(1 / 60, frames);
      }
      assert.ok(cat.lastSkillCast, cat.breed);
      close(height(0), standing);
      assert.ok(e.darts.every((d) => !d.collectible));
      skills.add(cat.lastSkillCast);
      for (const q of e.players) assert.ok(Number.isFinite(q.hp + q.pos.x + q.pos.y));
    }
    assert.equal(skills.size, 10);
  }
  console.log('Bathroom mechanics and stage transitions passed');
} finally {
  await server.close();
}
