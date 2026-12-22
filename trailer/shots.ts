import { crane, dirTo, dist, empty, type Actor, type Shot } from './director';
import type { Vec2 } from '../src/types';

const pt = (x: number, y: number): Vec2 => ({ x, y });

// Small-arena landmarks (world units).
const TH = { launchW: pt(266, 493), hammerW: pt(430, 493), stumpW: pt(517, 493), deckW: pt(99, 493), canW: pt(89, 493), canN: pt(657, 138), canS: pt(657, 907), canE: pt(1225, 493), z: 162 };
const PG = { padW: pt(372, 486), padE: pt(942, 486), perchW: pt(425, 99), perchE: pt(889, 99), top: 192 };

type Script = (a: Actor) => Generator<never, void, unknown> | ReturnType<Actor['wait']>;
/** Hold a mark and watch something, then let the AI take over. */
const hold = (sec: number, face?: (a: Actor) => Vec2): Script => function* (a: Actor) { yield* a.wait(sec, face ? () => face(a) : undefined); };
const watch = (sec: number, id: number): Script => hold(sec, (a) => a.cat(id).pos);

/** Floating camera that keeps the whole scrum in frame. */
const follow = (zoom: (t: number) => number, lag: number): NonNullable<Shot['cam']> => {
  let st: { t: number; x: number; y: number } | null = null;
  return (e, t) => {
    const ps = e.players.filter((p) => p.hp > 0), xs = ps.map((p) => p.pos.x), ys = ps.map((p) => p.pos.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
    if (!st || t < st.t - 1e-6 || t - st.t > 0.5) st = { t, x, y };
    else { const k = 1 - Math.exp(-(t - st.t) / lag); st.x += (x - st.x) * k; st.y += (y - st.y) * k; st.t = t; }
    return { x: st.x, z: st.y, zoomFrac: zoom(t), direct: true };
  };
};

// One licks, one guards. Six long seconds.
const REVIVE: Shot = {
  id: 'revive', map: 'backyard', seed: 133, dur: 10, breeds: ['coco', 'pico', 'mocha', 'yolo', 'maodie', 'hana'],
  setup(e, d) {
    d.tidy({ springs: true }); d.score(3, 3);
    e.sprinklers.forEach((sp) => { sp.phase = 'idle'; sp.timer = 60; });
    d.place(4, 630, 300, 0); d.hp(4, 0.05); d.place(0, 440, 330, 0); d.place(2, 520, 215, 20);
    d.place(1, 800, 262, 180); d.place(3, 1010, 240, 180); d.place(5, 1120, 900, 180);
    e.players[1].springs = 3; e.players[2].springs = 3; e.players[3].springs = 3;
  },
  scripts: {
    4: hold(10, (a) => a.cat(a.t < 3 ? 1 : 0).pos),
    *0(a) { yield* a.wait(0.95, () => a.cat(4).pos); yield* a.go(() => a.cat(4).pos, 56, 2); while (a.t < 10) yield { ...empty(), aimVector: dirTo(a.p.pos, a.cat(4).pos) }; },
    // Pico tries to slip past on one side, then the other; Mocha mirrors every step, then swats.
    *1(a) {
      yield* a.wait(0.3, () => a.cat(4).pos); yield* a.toss(() => a.cat(4).pos, 0.1); yield* a.wait(Math.max(0, 3.4 - a.t), () => a.cat(4).pos);
      yield* a.go(pt(792, 352), 8, 1); yield* a.wait(Math.max(0, 4.12 - a.t), () => a.cat(0).pos);
      yield* a.go(pt(792, 222), 8, 1); yield* a.wait(Math.max(0, 4.86 - a.t), () => a.cat(0).pos);
      yield* a.go(pt(690, 262), 14, 0.9); yield* a.wait(0.5, () => a.cat(2).pos); yield* a.go(pt(1010, 200), 14, 2); yield* a.wait(9, () => a.cat(2).pos);
    },
    *2(a) {
      yield* a.wait(1.1, () => a.cat(1).pos); yield* a.go(pt(728, 290), 8, 2); yield* a.wait(Math.max(0, 3.52 - a.t), () => a.cat(1).pos);
      yield* a.go(pt(722, 340), 6, 0.6); yield* a.wait(Math.max(0, 4.24 - a.t), () => a.cat(1).pos);
      yield* a.go(pt(722, 240), 6, 0.8); yield* a.until(() => dist(a.p.pos, a.cat(1).pos) < 74, 2, () => a.cat(1).pos);
      yield* a.paw(a.cat(1).pos); yield* a.wait(9, () => a.cat(1).pos);
    },
    3: watch(10, 2), 5: hold(10),
  },
  cam: crane([{ t: 0, at: pt(690, 300), zoom: 0.31, h: 10 }, { t: 2.2, at: pt(675, 300), zoom: 0.24, h: 10 }, { t: 7, at: pt(675, 300), zoom: 0.22, h: 10 }], 0),
};
const GUARD: Shot = { ...REVIVE, id: 'guard', cam: crane([{ t: 2.8, at: pt(700, 290), zoom: 0.17, h: 10 }, { t: 5.2, at: pt(700, 285), zoom: 0.17, h: 10 }, { t: 6.6, at: pt(640, 300), zoom: 0.14, h: 10 }, { t: 8.5, at: pt(635, 300), zoom: 0.13, h: 10 }], 0) };

export const SHOTS: Shot[] = [
  // ---- Cold open: serene nature-documentary cats... until the can arrives -------------------
  {
    id: 'open', map: 'treehouse', seed: 11, dur: 8, breeds: ['yolo', 'maodie', 'coco', 'milky', 'mocha', 'maki'],
    setup(e, d) {
      d.tidy({ springs: true });
      d.place(1, 657, 590, 90); d.place(3, 578, 612, 80); d.place(5, 736, 612, 100);
      d.place(0, 657, 905, -90, TH.z); d.place(2, 330, 700, 0); d.place(4, 985, 700, 180);
      d.give(0, 'can', (i) => dist(i.home, TH.canS));
    },
    scripts: {
      *0(a) { yield* a.wait(3.6, () => a.cat(1).pos); yield* a.toss(() => a.cat(1).pos, 0.07); },
      *1(a) { yield* a.wait(4.45, () => pt(657, 900)); },
      *3(a) { yield* a.wait(4.55, () => (a.t > 4.25 ? a.cat(1).pos : pt(600, 900))); },
      *5(a) { yield* a.wait(4.55, () => (a.t > 4.25 ? a.cat(1).pos : pt(710, 900))); },
      *2(a) { yield* a.wait(4.35, () => a.cat(3).pos); },
      *4(a) { yield* a.wait(4.35, () => a.cat(5).pos); },
    },
    cam: crane([{ t: 0, at: pt(657, 592), zoom: 0.35, h: 34 }, { t: 4.2, at: pt(657, 600), zoom: 0.3, h: 34 }], 0),
  },

  // ---- Treehouse Park: canopy can barrage ------------------------------------------------------
  {
    id: 'cans', map: 'treehouse', seed: 31, dur: 6, breeds: ['mocha', 'maodie', 'didi', 'coco', 'momo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 1);
      d.place(0, 657, 300, 90); d.place(2, 112, 493, 0, TH.z); d.place(4, 1202, 493, 180, TH.z);
      d.give(2, 'can', (i) => dist(i.home, TH.canW)); d.give(4, 'can', (i) => dist(i.home, TH.canE));
      d.place(1, 640, 400, -90); d.place(3, 330, 590, 160); d.place(5, 1000, 400, 20);
    },
    scripts: {
      0: watch(5, 1), 1: watch(5, 0),
      *2(a) { yield* a.wait(1.2, () => a.cat(3).pos); yield* a.toss(() => a.cat(3).pos, 0.5); yield* a.wait(4, () => a.cat(3).pos); },
      *4(a) { yield* a.wait(3.6, () => a.cat(5).pos); yield* a.toss(() => a.cat(5).pos, 0.5); yield* a.wait(4, () => a.cat(5).pos); },
      3: watch(5, 2), 5: watch(5, 4),
    },
    cam: (e, t) => {
      const west = t < 3.0;
      const k = west ? { at: pt(225, 470), z: 0.45 } : { at: pt(1095, 385), z: 0.45 };
      return { x: k.at.x, z: k.at.y, zoomFrac: k.z - (west ? t - 1 : t - 3.4) * 0.03, direct: true };
    },
  },

  // ---- Treehouse Park: seesaw slam -> catapult -> grab can -> bonk ----------------------------
  {
    id: 'seesaw', map: 'treehouse', seed: 21, dur: 8, breeds: ['maodie', 'pico', 'coco', 'hana', 'yolo', 'milky'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 2);
      d.place(0, TH.stumpW.x, TH.stumpW.y, 180, 64); d.place(2, TH.launchW.x, TH.launchW.y, 0);
      d.place(1, 330, 590, -120); d.place(3, 520, 640, -120); d.place(5, 400, 360, 90); d.place(4, 1000, 620, 180);
    },
    scripts: {
      *2(a) {
        yield* a.until(() => a.p.jumpPhase === 'airborne', 5, () => TH.hammerW);
        yield* a.until(() => a.p.z > 150 && a.p.jumpPhase !== 'airborne', 3);
        yield* a.go(pt(112, 493), 14, 0.4);
        yield* a.paw(TH.canW);
        yield* a.toss(() => a.cat(5).pos, 0.4);
        yield* a.wait(4, () => a.cat(5).pos);
      },
      *0(a) { yield* a.wait(2.0, () => TH.hammerW); yield* a.jump(TH.hammerW); yield* a.wait(5, () => a.cat(2).pos); },
      1: watch(7, 2), 3: watch(7, 2), 4: watch(7, 2), 5: watch(7, 2),
    },
    // Slow motion while the rider is in the air.
    speed: (_t, e) => (e.players[2].jumpPhase === 'airborne' ? 0.42 : 1),
    cam: crane([
      { t: 0, at: pt(392, 500), zoom: 0.4, h: 26 },
      { t: 2.35, at: pt(350, 495), zoom: 0.34, h: 30 },
      { t: 2.85, at: pt(250, 490), zoom: 0.42, h: 130 },
      { t: 3.4, at: pt(205, 490), zoom: 0.4, h: 90 },
      { t: 3.9, at: pt(235, 470), zoom: 0.42, h: 70 },
      { t: 4.6, at: pt(270, 440), zoom: 0.36, h: 70 },
    ], 0.04),
  },

  // ---- Mind games and teamwork: two or three cats in frame, the rest of the 3v3 waits off screen ------------
  // The old bait-and-switch: Mocha picks a fight at the feeder so Didi can eat.
  {
    id: 'feeder', map: 'kitchen', seed: 131, dur: 10, breeds: ['mocha', 'maodie', 'didi', 'coco', 'momo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 1);
      d.place(1, 712, 118, 200); d.place(0, 440, 215, 0); d.place(2, 900, 225, 180);
      d.place(4, 200, 900, 0); d.place(3, 1100, 900, 180); d.place(5, 1000, 950, 180);
      e.players.forEach((p) => { p.energy = p.maxEnergy * 0.35; });
      e.triggerFeederDispense();
    },
    scripts: {
      *1(a) { // the guard
        yield* a.wait(2.25, () => a.e.feeder!.bowlPos);
        while (a.t < 4.2 && a.p.hurtFlashTimer <= 0) yield { ...empty(), aimVector: dirTo(a.p.pos, a.e.feeder!.bowlPos), meleeHeld: true };
        yield* a.wait(0.4, () => a.cat(0).pos);
        yield* a.go(() => a.cat(0).pos, 40, 1.5);
        yield* a.wait(Math.max(0, 6.95 - a.t), () => a.cat(0).pos); yield* a.go(pt(600, 135), 10, 2); yield* a.wait(9, () => a.cat(2).pos);
      },
      *0(a) { // the decoy
        yield* a.wait(2.35, () => a.cat(1).pos); yield* a.go(pt(612, 150), 10, 1.4);
        yield* a.wait(Math.max(0, 3.25 - a.t), () => a.cat(1).pos); yield* a.paw(a.cat(1).pos); yield* a.wait(0.35, () => a.cat(1).pos);
        yield* a.go(pt(500, 225), 14, 1.2); yield* a.go(pt(330, 235), 14, 2); yield* a.wait(9, () => a.cat(1).pos);
      },
      *2(a) { // the diner
        yield* a.wait(4.45, () => a.e.feeder!.bowlPos); yield* a.go(pt(704, 128), 10, 2);
        while (a.t < 10) yield { ...empty(), aimVector: dirTo(a.p.pos, a.e.feeder!.bowlPos), meleeHeld: a.e.feeder!.amount > 0.01 };
      },
      3: hold(10), 4: hold(10), 5: hold(10),
    },
    cam: crane([{ t: 0, at: pt(672, 100), zoom: 0.15, h: 12 }, { t: 2.2, at: pt(668, 105), zoom: 0.17, h: 10 }, { t: 3.1, at: pt(650, 125), zoom: 0.22, h: 10 }, { t: 4.5, at: pt(655, 125), zoom: 0.24, h: 10 }, { t: 5.8, at: pt(668, 108), zoom: 0.17, h: 12 }], 0),
  },
  // Round and round the coffee table: left, right, left... over.
  {
    id: 'feint', map: 'living-room', seed: 132, dur: 6, breeds: ['yolo', 'maki', 'mocha', 'pico', 'didi', 'hana'],
    setup(_e, d) {
      d.tidy({ springs: true }); d.score(2, 2);
      d.place(0, 657, 604, -90); d.place(1, 657, 378, 90);
      d.place(2, 150, 700, 0); d.place(4, 160, 800, 0); d.place(3, 1150, 700, 180); d.place(5, 1160, 800, 180);
    },
    scripts: {
      *0(a) {
        const at = function* (t: number) { yield* a.wait(Math.max(0, t - a.t), () => a.cat(1).pos); };
        yield* at(0.5); yield* a.go(pt(570, 604), 8, 0.8); yield* at(1.4375); yield* a.go(pt(744, 604), 8, 0.8); yield* at(2.375); yield* a.go(pt(600, 604), 8, 0.8);
        yield* at(3.38); yield* a.jump(pt(690, 480)); yield* a.go(() => a.cat(1).pos, 70, 0.8); yield* a.paw(a.cat(1).pos); yield* a.wait(5, () => a.cat(1).pos);
      },
      *1(a) {
        const at = function* (t: number) { yield* a.wait(Math.max(0, t - a.t), () => a.cat(0).pos); };
        yield* at(0.6); yield* a.go(pt(744, 378), 8, 0.8); yield* at(1.54); yield* a.go(pt(570, 378), 8, 0.8); yield* at(2.475); yield* a.go(pt(714, 378), 8, 0.8); yield* a.wait(5, () => a.cat(0).pos);
      },
      2: hold(9), 3: hold(9), 4: hold(9), 5: hold(9),
    },
    cam: crane([{ t: 0, at: pt(657, 500), zoom: 0.3, h: 20 }, { t: 3.2, at: pt(657, 495), zoom: 0.29, h: 20 }, { t: 4.2, at: pt(670, 430), zoom: 0.25, h: 20 }], 0),
  },
  REVIVE,
  // One boat, two jobs: Maodie steers, Coco mans the water cannon. Ducks are bulletproof.
  {
    id: 'crew', map: 'whirlpool', seed: 134, dur: 11, breeds: ['maodie', 'pico', 'coco', 'yolo', 'mocha', 'hana'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(3, 2);
      const park0 = (e as never as { waterPark: { boardKayak(p: unknown, k: unknown): void } }).waterPark;
      const board = (id: number, k: number) => park0.boardKayak(e.players[id], e.kayaks[k]);
      board(0, 0); board(2, 0); board(1, 2); board(3, 2);
      const park = (k: number, x: number, y: number, deg: number) => { const b = e.kayaks[k]; b.pos = pt(x, y); b.angle = (deg * Math.PI) / 180; b.vel = pt(0, 0); };
      park(0, 490, 1080, 5); park(2, 1180, 1000, 180);
      e.whirlpoolState!.ducks.forEach((k, i) => { k.orbitAngle = ([98, 215, 335][i] * Math.PI) / 180; });
    },
    // A lazy current, so the boats hold their marks; it wakes up once the Power Blast lands.
    tick(e, t) { e.whirlpoolState!.cycleTime = e.arena.waterpark!.whirlpool!.spinUpDuration * (t < 6.5 ? 0.2 : Math.min(1, 0.2 + (t - 6.5) * 2)); e.boxes = []; },
    scripts: {
      *0(a) {
        const boat = () => a.e.kayaks[0].pos;
        const sail = function* (to: Vec2, until: number) { while (a.t < until) yield dist(boat(), to) > 34 ? a.move(dirTo(boat(), to)) : empty(); };
        yield* sail(pt(690, 1075), 3.65); yield* sail(pt(800, 1250), 5.2);
        yield a.move(pt(1, -0.1), { dashPressed: true }); yield* sail(pt(1060, 1190), 6.7); yield* a.wait(9);
      },
      *2(a) {
        const aimAt = () => dirTo(a.e.kayaks[0].pos, a.e.kayaks[2].pos);
        const aim = function* (t: number, held = false) { while (a.t < t) yield { ...empty(), aimVector: aimAt(), dartHeld: held }; };
        for (const t of [2.65, 3.12, 3.58]) { yield* aim(t); yield { ...empty(), aimVector: aimAt(), dartPressed: true, dartHeld: true }; }
        yield* aim(5.3); yield { ...empty(), aimVector: aimAt(), dartPressed: true, dartHeld: true }; yield* aim(6.15, true); yield* aim(11);
      },
      *1(a) { const boat = () => a.e.kayaks[2].pos; while (a.t < 6.45) { const to = a.t < 3.2 ? pt(1120, 1010) : a.t < 5.4 ? pt(1066, 978) : pt(1090, 950); yield dist(boat(), to) > 12 ? a.move(dirTo(boat(), to)) : empty(); } yield* a.wait(9); },
      *3(a) {
        const aimAt = () => dirTo(a.e.kayaks[2].pos, a.e.kayaks[0].pos);
        for (const t of [4.0, 4.47, 4.94]) { while (a.t < t) yield { ...empty(), aimVector: aimAt() }; yield { ...empty(), aimVector: aimAt(), dartPressed: true, dartHeld: true }; }
        yield* a.wait(9, () => a.e.kayaks[0].pos);
      },
      4: hold(11), 5: hold(11),
    },
    cam: crane([{ t: 0, at: (e) => pt(e.kayaks[0].pos.x + 60, e.kayaks[0].pos.y), zoom: 0.19 }, { t: 1.7, at: (e) => pt(e.kayaks[0].pos.x + 90, e.kayaks[0].pos.y - 10), zoom: 0.22 }, { t: 3.0, at: pt(890, 1075), zoom: 0.35 }, { t: 5.1, at: pt(915, 1150), zoom: 0.39 }, { t: 6.1, at: pt(985, 1065), zoom: 0.46 }, { t: 7.3, at: pt(980, 985), zoom: 0.52 }, { t: 8.6, at: pt(920, 945), zoom: 0.54 }], 0.12),
  },

  // ---- "Cats push things off tables." -> GOLDEN FUR POWER-UP -> POUNCE! ---------------------------
  {
    id: 'mug', map: 'living-room', seed: 13, dur: 6, breeds: ['coco', 'maodie', 'yolo', 'pico', 'momo', 'hana'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(0, 0);
      d.place(0, 632, 486, 0, 42); d.place(1, 876, 500, 180); d.place(2, 560, 470, 0, 42); d.place(4, 468, 560, -20); d.place(3, 905, 425, 150); d.place(5, 884, 578, 200);
      const spawn = (e as never as { trySpawnPushableProp(): (typeof e.pushableProps)[number] | null });
      const mug = spawn.trySpawnPushableProp();
      if (mug) { mug.kind = 'coffee-mug'; mug.pos = pt(676, 490); mug.spawnAnimTimer = 0; mug.angle = 0.4; e.pushableProps = [mug]; }
    },
    tick(e) { e.pushableProps = e.pushableProps.slice(0, 1); },
    scripts: {
      *0(a) {
        const mug = () => a.e.pushableProps[0]?.pos ?? pt(900, 490);
        yield* a.wait(1.0, mug); yield* a.paw(mug()); yield* a.wait(0.35, mug);
        yield* a.go(() => pt(mug().x - 42, mug().y), 8, 1.0);
        yield* a.wait(Math.max(0, 2.5 - a.t), () => a.cat(1).pos); yield* a.paw(mug());
        // Savour the golden raised-fur Zoomies burst, then leap straight off the table and swat Maodie!
        yield* a.wait(Math.max(0, 3.2 - a.t), () => a.cat(1).pos);
        yield* a.jump(a.cat(1).pos);
        yield* a.go(() => a.cat(1).pos, 68, 0.6);
        yield* a.paw(a.cat(1).pos);
        yield* a.ai(3);
      },
      *1(a) { const mug = () => a.e.pushableProps[0]?.pos ?? pt(835, 490); yield* a.wait(2.95, mug); yield* a.go(pt(855, 502), 8, 0.3); yield* a.wait(Math.max(0, 4.15 - a.t), () => a.cat(0).pos); yield* a.ai(3); },
      *2(a) { yield* a.wait(3.35, () => a.cat(0).pos); yield* a.jump(a.cat(3).pos); yield* a.ai(3); },
      *3(a) { yield* a.wait(4.15, () => a.cat(0).pos); yield* a.ai(3); },
      *4(a) { yield* a.wait(3.35, () => a.cat(5).pos); yield* a.ai(3); },
      *5(a) { yield* a.wait(4.15, () => a.cat(0).pos); yield* a.ai(3); },
    },
    cam: crane([{ t: 0, at: pt(722, 512), zoom: 0.275, h: 5 }, { t: 2.9, at: pt(755, 512), zoom: 0.25, h: 5 }, { t: 3.7, at: pt(780, 505), zoom: 0.27, h: 5 }], 0),
  },
  {
    id: 'ledge', map: 'treehouse', seed: 72, dur: 5, breeds: ['coco', 'maodie', 'yolo', 'pico', 'momo', 'hana'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(0, 0);
      e.kitchenItems = e.kitchenItems.filter((i) => dist(i.home, TH.canN) > 20);
      d.place(1, 657, 172, 90, TH.z); d.place(0, 735, 128, 180, TH.z); d.place(2, 575, 140, 20, TH.z);
      d.place(3, 560, 330, -50); d.place(5, 770, 340, -130); d.place(4, 820, 290, -150);
    },
    scripts: {
      1: hold(6, () => pt(657, 600)),
      *0(a) { yield* a.wait(0.5, () => a.cat(1).pos); yield* a.go(pt(704, 130), 6, 1.4); yield* a.wait(Math.max(0, 2.6 - a.t), () => a.cat(1).pos); yield* a.paw(a.cat(1).pos); yield* a.wait(5, () => a.cat(1).pos); },
      2: watch(6, 1), 3: watch(6, 1), 4: watch(6, 1), 5: watch(6, 1),
    },
    cam: crane([{ t: 0, at: pt(662, 158), zoom: 0.31, h: 128 }, { t: 2.6, at: pt(662, 158), zoom: 0.27, h: 128 }, { t: 3.25, at: pt(640, 215), zoom: 0.32, h: 80 }], 0.04),
    lift: () => 60,
  },
  // ---- 3v3 Canopy Brawl: both full 3-cat teams charge the sky bridges and erupt on the terrace ----
  {
    id: 'brawl3v3', map: 'treehouse', seed: 98, dur: 8, breeds: ['milky', 'maodie', 'mocha', 'hana', 'pico', 'yolo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 2);
      e.kitchenItems = e.kitchenItems.filter((i) => dist(i.home, TH.canS) > 20);
      const R = [[430, 862], [372, 840], [314, 820]];
      [0, 2, 4].forEach((id, i) => d.place(id, R[i][0], R[i][1], 20, TH.z));
      [1, 3, 5].forEach((id, i) => d.place(id, 1314 - R[i][0], R[i][1], 160, TH.z));
      // Battle-worn HP so mid-brawl collisions score 1-2 dramatic KOs without ending the round early!
      d.hp(0, 0.72); d.hp(1, 0.45); d.hp(2, 0.78); d.hp(3, 0.92); d.hp(4, 0.72); d.hp(5, 0.48);
      e.players.forEach((p) => { p.springs = 2; });
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const red = id % 2 === 0, lane = [885, 915, 900][id >> 1], foe = red ? id + 1 : id - 1;
      const r = (n: number) => { const x = Math.sin(a.d.shot.seed * 12.9898 + id * 78.233 + n * 37.719) * 43758.5453; return x - Math.floor(x); };
      yield* a.wait(0.45 + (id >> 1) * 0.1, () => a.cat(foe).pos);
      yield* a.go(pt(red ? 550 : 764, lane), 16, 1.5);
      yield* a.go(() => a.cat(foe).pos, 78, 1.1);
      for (let k = 0; k < 5 && a.p.z > 120; k++) {
        const near = [0, 1, 2, 3, 4, 5].filter((q) => q % 2 !== id % 2 && a.cat(q).hp > 0 && a.cat(q).z > 120).sort((p, q) => dist(a.p.pos, a.cat(p).pos) - dist(a.p.pos, a.cat(q).pos))[0];
        if (near === undefined) break;
        yield* a.go(() => a.cat(near).pos, 66, 0.7); yield* a.wait(r(k) * 0.22, () => a.cat(near).pos); yield* a.paw(a.cat(near).pos); yield* a.wait(0.1, () => a.cat(near).pos);
      }
      yield* a.ai(4);
    }])),
    // A crisp slow-motion beat as the front rows smash together on the treetop deck.
    speed: (t) => (t > 1.88 && t < 2.22 ? 0.38 : 1),
    cam: crane([
      { t: 0, at: pt(657, 610), zoom: 0.92 },
      { t: 0.45, at: pt(657, 640), zoom: 0.86 },
      { t: 1.9, at: pt(657, 900), zoom: 0.42, h: 120 },
      { t: 3.6, at: pt(720, 840), zoom: 0.44, h: 75 },
      { t: 5.5, at: pt(740, 795), zoom: 0.46, h: 45 },
    ], 0),
  },
  // ---- Backyard 3v3: everyone visible, everyone swinging. Ends with Maodie going down, which cuts to `revive` --------
  {
    id: 'brawl', map: 'backyard', seed: 45, dur: 8, breeds: ['coco', 'pico', 'mocha', 'yolo', 'maodie', 'hana'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 3);
      [0, 2, 4].forEach((id, i) => d.place(id, 407, 255 + i * 75, 0));
      [1, 3, 5].forEach((id, i) => d.place(id, 907, 255 + i * 75, 180));
      e.players.forEach((p) => { p.springs = 2; });
      e.sprinklers.forEach((sp) => { sp.phase = 'idle'; sp.timer = 60; });
      d.hp(4, 0.42);
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const foe = id ^ 1;
      yield* a.wait(0.7 + (id >> 1) * 0.12, () => a.cat(foe).pos); yield* a.go(() => a.cat(foe).pos, 72, 1.4); yield* a.paw(a.cat(foe).pos); yield* a.ai(6);
    }])),
    cam: crane([{ t: 0, at: pt(657, 330), zoom: 0.46, h: 20 }, { t: 1.7, at: pt(657, 320), zoom: 0.34, h: 20 }, { t: 6, at: pt(657, 300), zoom: 0.36, h: 20 }], 0),
  },
  // Both teams charge along the sky bridges and meet on the south terrace; nobody stays up there for long.
  {
    id: 'bridge', map: 'treehouse', seed: 98, dur: 7, breeds: ['milky', 'maodie', 'mocha', 'hana', 'pico', 'yolo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 1);
      e.kitchenItems = e.kitchenItems.filter((i) => dist(i.home, TH.canS) > 20);
      const R = [[430, 862], [372, 840], [314, 820]];
      [0, 2, 4].forEach((id, i) => d.place(id, R[i][0], R[i][1], 20, TH.z));
      [1, 3, 5].forEach((id, i) => d.place(id, 1314 - R[i][0], R[i][1], 160, TH.z));
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const red = id % 2 === 0, lane = [885, 915, 900][id >> 1], foe = red ? id + 1 : id - 1;
      const r = (n: number) => { const x = Math.sin(a.d.shot.seed * 12.9898 + id * 78.233 + n * 37.719) * 43758.5453; return x - Math.floor(x); };
      yield* a.wait(0.5 + (id >> 1) * 0.12, () => a.cat(foe).pos);
      yield* a.go(pt(red ? 545 : 769, lane), 16, 1.6);
      yield* a.go(() => a.cat(foe).pos, 78, 1.2);
      for (let k = 0; k < 5 && a.p.z > 120; k++) {
        const near = [0, 1, 2, 3, 4, 5].filter((q) => q % 2 !== id % 2 && a.cat(q).hp > 0 && a.cat(q).z > 120).sort((p, q) => dist(a.p.pos, a.cat(p).pos) - dist(a.p.pos, a.cat(q).pos))[0];
        if (near === undefined) break;
        yield* a.go(() => a.cat(near).pos, 66, 0.8); yield* a.wait(r(k) * 0.3, () => a.cat(near).pos); yield* a.paw(a.cat(near).pos); yield* a.wait(0.12, () => a.cat(near).pos);
      }
      yield* a.wait(0.5, () => pt(657, 900));
    }])),
    // A beat of slow motion as the front rows go flying.
    speed: (t) => (t > 1.93 && t < 2.25 ? 0.35 : 1),
    cam: crane([{ t: 0, at: pt(657, 600), zoom: 0.95 }, { t: 0.5, at: pt(657, 620), zoom: 0.9 }, { t: 2.0, at: pt(657, 905), zoom: 0.42, h: 120 }, { t: 5, at: pt(657, 905), zoom: 0.36, h: 120 }], 0),
  },

  // ---- Purr Playground: trampoline to the top perch --------------------------------------------
  {
    id: 'bounce', map: 'playground', seed: 41, dur: 5, breeds: ['momo', 'hana', 'mocha', 'maodie', 'didi', 'milky'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 2);
      d.place(0, 330, 640, -70); d.place(1, 270, 720, -60); d.place(3, 350, 750, -80);
      d.place(5, 620, 215, 180); d.place(2, 1000, 640, 180); d.place(4, 1050, 700, 180);
      e.players[0].springs = 3;
    },
    scripts: {
      *0(a) {
        yield* a.wait(0.8, () => PG.padW);
        yield* a.go(pt(368, 520), 20, 2);
        yield* a.go(pt(390, 440), 10, 0.3);
        yield* a.until(() => a.p.z > 180 && a.p.jumpPhase !== 'airborne', 3);
        yield* a.wait(3, () => pt(600, 300));
      },
      *1(a) { yield* a.wait(0.75, () => a.cat(0).pos); yield* a.go(pt(290, 560), 12, 1.2); yield* a.wait(5, () => a.cat(0).pos); },
      *3(a) { yield* a.wait(0.75, () => a.cat(0).pos); yield* a.go(pt(430, 600), 12, 1.5); yield* a.wait(5, () => a.cat(0).pos); },
      5: watch(5, 0), 2: watch(5, 0), 4: watch(5, 0),
    },
    speed: (_t, e) => (e.players[0].jumpPhase === 'airborne' && e.players[0].z > 40 ? 0.6 : 1),
    cam: crane([
      { t: 0.6, at: pt(370, 560), zoom: 0.42 },
      { t: 1.15, at: pt(400, 480), zoom: 0.42, h: 20 },
      { t: 1.75, at: pt(545, 265), zoom: 0.46, h: 40 },
      { t: 2.35, at: pt(535, 240), zoom: 0.45, h: 40 },
      { t: 3.3, at: pt(485, 180), zoom: 0.27, h: 40 },
      { t: 4.4, at: pt(482, 180), zoom: 0.24, h: 40 },
    ], 0.04),
    lift: (_e, t) => 95 * Math.max(0, Math.min(1, (t - 1.15) / 0.5)) + 75 * Math.max(0, Math.min(1, (t - 2.2) / 1.0)),
  },
  // ---- ...then rain springs and Mega Shots from the perch ----------------------------------------
  {
    id: 'rain', map: 'playground', seed: 42, dur: 7, breeds: ['momo', 'hana', 'mocha', 'maodie', 'didi', 'milky'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 2);
      // Place Momo right near the southeast lip of the sky perch so springs & Mega Shots clear cleanly!
      d.place(0, PG.perchW.x + 34, PG.perchW.y + 30, 35, PG.top);
      d.place(1, 575, 225, 190); d.place(3, 640, 185, 190); d.place(5, 660, 250, 190);
      d.place(2, 1000, 700, 180); d.place(4, 1060, 620, 180);
      e.players[0].springs = 5;
      e.players[1].hp = 72; e.players[3].hp = 54; e.players[5].hp = 46;
    },
    scripts: {
      *0(a) {
        yield* a.wait(1.35, () => a.cat(1).pos);
        for (const id of [1, 3, 1, 3, 1]) yield* a.toss(() => a.cat(id).pos, 0.16);
        a.e.grantTomeBuff(a.id, 'mega-shot');
        yield* a.wait(0.1, () => a.cat(3).pos);
        yield* a.toss(() => a.cat(5).pos, 0.55); yield* a.toss(() => a.cat(5).pos, 0.62); yield* a.wait(5, () => a.cat(5).pos);
      },
      // The blues mill about underneath, looking for cover.
      *1(a) { yield* a.wait(1.5, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(565, 265), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(620, 220), 12, 0.5); } },
      *3(a) { yield* a.wait(1.9, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(680, 205), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(625, 190), 12, 0.5); } },
      *5(a) { yield* a.wait(1.2, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(605, 255), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(670, 238), 12, 0.5); } },
      2: watch(7, 0), 4: watch(7, 0),
    },
    lift: () => 135,
    cam: crane([{ t: 0, at: pt(560, 215), zoom: 0.4, h: 20 }, { t: 2.6, at: pt(560, 215), zoom: 0.38, h: 20 }, { t: 4.3, at: pt(570, 215), zoom: 0.34, h: 20 }], 0),
  },

  // ---- Sunny Kitchen: the standoff, then every plate at once -------------------------------------
  {
    id: 'standoff', map: 'kitchen', seed: 51, dur: 7, breeds: ['milky', 'yolo', 'maki', 'maodie', 'pico', 'coco'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(3, 3);
      const L = [[430, 520], [400, 640], [470, 740]], R = [[884, 520], [914, 640], [844, 740]];
      [0, 2, 4].forEach((id, i) => d.place(id, L[i][0], L[i][1], 0));
      [1, 3, 5].forEach((id, i) => d.place(id, R[i][0], R[i][1], 180));
      [0, 1, 2, 3, 4, 5].forEach((id) => d.give(id, id === 2 || id === 3 ? 'bowl' : 'plate', (i) => -i.home.y));
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const foe = id % 2 ? id - 1 : id + 1;
      yield* a.wait(2.7, () => a.cat(foe).pos);
      yield* a.toss(() => a.cat(foe).pos, 0.5 + (id % 3) * 0.04);
    }])),
    cam: crane([{ t: 0.2, at: pt(657, 640), zoom: 0.56 }, { t: 3.2, at: pt(657, 640), zoom: 0.45 }, { t: 4.6, at: pt(657, 630), zoom: 0.5 }], 0),
  },
  // Plate one: dodged. Plate two: dodged. Plate three...
  {
    id: 'rack', map: 'kitchen', seed: 61, dur: 6, breeds: ['coco', 'maodie', 'mocha', 'milky', 'yolo', 'didi'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 3);
      d.place(0, 222, 112, 20, 68); d.place(1, 470, 225, 195);
      d.place(3, 1150, 850, 180); d.place(5, 1180, 930, 180); d.place(2, 1000, 900, 0); d.place(4, 1020, 820, 0);
    },
    scripts: {
      *0(a) {
        yield* a.wait(0.5, () => a.cat(1).pos);
        // One plate every two beats of the music.
        for (let i = 0; i < 3; i++) {
          yield* a.until(() => a.p.itemFollowThrough <= 0 && a.p.meleePhase === 'idle', 1, () => pt(222, 40)); yield* a.paw(pt(222, 40));
          yield* a.wait(Math.max(0, 0.8 + i * 0.9375 - a.t), () => a.cat(1).pos);
          const mark = { ...a.cat(1).pos }; // he commits to his aim; Maodie does not
          yield* a.toss(() => (i < 2 ? mark : a.cat(1).pos), 0.3);
        }
        yield* a.wait(4, () => a.cat(1).pos);
      },
      *1(a) {
        const face = () => a.cat(0).pos;
        yield* a.wait(0.98, face); yield* a.go(pt(440, 345), 8, 0.6); yield* a.wait(Math.max(0, 1.92 - a.t), face); yield* a.go(pt(485, 215), 8, 0.6); yield* a.wait(5, face);
      },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(360, 212), zoom: 0.42, h: 24 }, { t: 4, at: pt(365, 200), zoom: 0.36, h: 24 }], 0),
  },
  // Red light, green light. With a frying pan.
  {
    id: 'pan', map: 'kitchen', seed: 62, dur: 5, breeds: ['maki', 'maodie', 'mocha', 'hana', 'yolo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 4);
      d.give(0, 'pan');
      d.place(0, 440, 915, 0); d.place(1, 720, 915, 0); d.place(2, 110, 300, 0); d.place(4, 110, 380, 0); d.place(3, 1200, 300, 180); d.place(5, 1200, 380, 180);
    },
    scripts: {
      *0(a) {
        const at = function* (t: number) { yield* a.wait(Math.max(0, t - a.t), () => a.cat(1).pos); };
        yield* at(0.6); yield* a.go(pt(550, 915), 8, 0.7); yield* at(1.95); yield* a.go(() => a.cat(1).pos, 60, 0.9); yield* at(2.5); yield* a.paw(a.cat(1).pos); yield* a.wait(4, () => a.cat(1).pos);
      },
      *1(a) { yield* a.wait(1.05, () => pt(1300, 915)); yield* a.wait(0.65, () => a.cat(0).pos); yield* a.wait(5, () => pt(1300, 915)); },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(590, 895), zoom: 0.28, h: 15 }, { t: 2.4, at: pt(650, 895), zoom: 0.25, h: 15 }, { t: 3.2, at: pt(700, 895), zoom: 0.27, h: 15 }], 0),
  },

  // ---- Montage: other maps ------------------------------------------------------------------------
  {
    id: 'pillow', map: 'bedroom', seed: 81, dur: 5, breeds: ['coco', 'maodie', 'maki', 'yolo', 'milky', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 1);
      d.give(0, 'pillow'); d.give(1, 'pillow');
      d.place(0, 535, 235, 0, 46); d.place(1, 630, 235, 180, 46);
      d.place(2, 120, 900, 0); d.place(4, 120, 980, 0); d.place(3, 1200, 900, 180); d.place(5, 1200, 980, 180);
    },
    scripts: {
      *0(a) { yield* a.wait(1.0, () => a.cat(1).pos); yield* a.paw(a.cat(1).pos); yield* a.wait(4, () => a.cat(1).pos); },
      *1(a) { yield* a.wait(1.75, () => a.cat(0).pos); yield* a.toss(() => a.cat(0).pos, 0.2); yield* a.wait(4, () => a.cat(0).pos); },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(657, 245), zoom: 0.25, h: 30 }, { t: 3, at: pt(657, 245), zoom: 0.23, h: 30 }], 0),
  },
  {
    id: 'snow', map: 'snow-backyard', seed: 82, dur: 5, breeds: ['momo', 'hana', 'mocha', 'milky', 'maki', 'maodie'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 1);
      d.place(0, 520, 650, 0); d.place(1, 800, 650, 180);
      d.place(2, 100, 950, 0); d.place(4, 180, 980, 0); d.place(3, 1200, 950, 180); d.place(5, 1140, 980, 180);
      e.players.forEach((p) => { p.springs = 5; });
    },
    scripts: {
      *0(a) { yield* a.wait(0.8, () => a.cat(1).pos); yield* a.toss(() => pt(800, 640), 0.12); yield* a.wait(4, () => a.cat(1).pos); },
      *1(a) { yield* a.wait(0.93, () => a.cat(0).pos); yield* a.dash(pt(800, 900)); yield* a.wait(Math.max(0, 1.62 - a.t), () => a.cat(0).pos); yield* a.toss(() => a.cat(0).pos, 0.1); yield* a.wait(4, () => a.cat(0).pos); },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(660, 675), zoom: 0.33 }, { t: 3, at: pt(660, 675), zoom: 0.3 }], 0),
  },
  // ---- Bubble Bathroom: slippery marble tile Water Gun Power Shot duel! --------------------------
  {
    id: 'watergun', map: 'bathroom', seed: 84, dur: 5, breeds: ['didi', 'coco', 'milky', 'yolo', 'hana', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 2);
      // Open glossy marble tile lane between the bathtub, mats, and hamper — both slide freely!
      d.place(0, 560, 620, 0); d.place(1, 800, 620, 180);
      d.place(2, 290, 340, 0); d.place(4, 290, 270, 0); d.place(3, 1080, 300, 180); d.place(5, 1080, 240, 180);
      e.players.forEach((p) => { p.springs = 5; });
    },
    scripts: {
      *0(a) {
        // Hold to charge a full Water Gun Power Shot (0.6s), then blast Coco sliding across the glossy tiles!
        yield* a.wait(0.55, () => a.cat(1).pos);
        yield* a.toss(() => a.cat(1).pos, 0.68);
        yield* a.wait(0.4, () => a.cat(1).pos);
        yield* a.toss(() => a.cat(1).pos, 0.08);
        yield* a.wait(4, () => a.cat(1).pos);
      },
      *1(a) {
        // Coco fires a quick splash, gets soaked & blasted back by the Power Shot, then retaliates!
        yield* a.wait(0.65, () => a.cat(0).pos);
        yield* a.toss(() => a.cat(0).pos, 0.06);
        yield* a.wait(Math.max(0, 1.85 - a.t), () => a.cat(0).pos);
        yield* a.toss(() => a.cat(0).pos, 0.08);
        yield* a.wait(4, () => a.cat(0).pos);
      },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(680, 620), zoom: 0.32, h: 10 }, { t: 2.8, at: pt(695, 620), zoom: 0.3, h: 10 }], 0),
  },
  // Charge, sidestep, swat.
  {
    id: 'bath', map: 'bathroom', seed: 83, dur: 5, breeds: ['didi', 'coco', 'milky', 'yolo', 'hana', 'pico'],
    setup(_e, d) {
      d.tidy({ springs: true }); d.score(0, 1);
      d.place(0, 480, 800, 0); d.place(1, 720, 800, 180);
      d.place(2, 300, 350, 0); d.place(4, 300, 290, 0); d.place(3, 1050, 300, 180); d.place(5, 1050, 240, 180);
    },
    scripts: {
      *0(a) { yield* a.wait(0.85, () => pt(720, 800)); yield* a.dash(pt(720, 800)); yield* a.wait(0.3, () => pt(900, 800)); yield* a.wait(4, () => a.cat(1).pos); },
      *1(a) { yield* a.wait(0.72, () => a.cat(0).pos); yield* a.go(pt(725, 700), 8, 0.6); yield* a.wait(Math.max(0, 1.3 - a.t), () => a.cat(0).pos); yield* a.go(() => a.cat(0).pos, 66, 0.5); yield* a.paw(a.cat(0).pos); yield* a.wait(4, () => a.cat(0).pos); },
      2: hold(6), 3: hold(6), 4: hold(6), 5: hold(6),
    },
    cam: crane([{ t: 0, at: pt(640, 770), zoom: 0.29, h: 10 }, { t: 3, at: pt(660, 780), zoom: 0.27, h: 10 }], 0),
  },
  {
    id: 'duck', map: 'whirlpool', seed: 54, dur: 10, breeds: ['pico', 'maki', 'momo', 'yolo', 'coco', 'maodie'],
    setup(e, d) { d.score(3, 2); },
    cam: follow((t) => (t < 1.1 ? 0.46 : 0.46 - 0.08 * Math.min(1, (t - 1.1) / 1.2)), 0.45),
  },
  {
    id: 'mega', map: 'living-room', seed: 85, dur: 5, breeds: ['yolo', 'hana', 'coco', 'maodie', 'didi', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 3);
      d.place(0, 330, 880, 0); d.place(2, 270, 820, 0); d.place(4, 280, 930, 0);
      d.place(1, 700, 870, 180); d.place(3, 750, 835, 180); d.place(5, 755, 910, 180);
      e.grantTomeBuff(0, 'mega-shot');
    },
    scripts: {
      *0(a) { yield* a.wait(0.8, () => a.cat(1).pos); for (let i = 0; i < 3; i++) yield* a.toss(() => a.cat([1, 5, 3][i]).pos, 0.35); },
      1: watch(1.6, 0), 3: watch(1.6, 0), 5: watch(1.6, 0), 2: watch(2.2, 1), 4: watch(2.2, 5),
    },
    cam: crane([{ t: 0, at: pt(560, 860), zoom: 0.4, h: 20 }, { t: 3, at: pt(600, 860), zoom: 0.38, h: 20 }], 0),
  },
  // Six cats collide in the middle of the treehouse lawn.
  {
    id: 'clash', map: 'treehouse', seed: 86, dur: 6, breeds: ['milky', 'maodie', 'mocha', 'hana', 'pico', 'yolo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 1);
      d.place(0, 340, 585, 0); d.place(2, 300, 630, 0); d.place(4, 350, 675, 0);
      d.place(1, 975, 585, 180); d.place(3, 1015, 630, 180); d.place(5, 965, 675, 180);
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const foe = id % 2 ? id - 1 : id + 1;
      yield* a.wait(0.4, () => a.cat(foe).pos);
      yield* a.go(() => a.cat(foe).pos, 190, 3);
      yield* a.dash(a.cat(foe).pos);
      yield* a.paw(a.cat(foe).pos);
    }])),
    cam: crane([{ t: 0, at: pt(657, 560), zoom: 0.85 }, { t: 1.9, at: pt(657, 610), zoom: 0.4, h: 20 }, { t: 4, at: pt(657, 610), zoom: 0.34, h: 20 }], 0),
  },

  // ---- Signature ultimates ------------------------------------------------------------------------
  {
    id: 'u-mocha', map: 'treehouse', seed: 101, dur: 10, breeds: ['mocha', 'pico', 'milky', 'coco', 'yolo', 'momo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 2); e.fillSkillMeter(0);
      d.place(0, 590, 610, 0); d.place(1, 715, 575, 180); d.place(3, 740, 640, 180); d.place(5, 680, 665, 200); d.place(2, 440, 660, 0); d.place(4, 430, 590, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.6, () => a.cat(3).pos); yield* a.skill(() => a.cat(3).pos); }, 1: watch(3, 0), 3: watch(3, 0), 5: watch(3, 0), 2: watch(4, 1), 4: watch(4, 1) },
    cam: crane([{ t: 0, at: pt(650, 605), zoom: 0.32, h: 40 }, { t: 3, at: pt(660, 600), zoom: 0.34, h: 40 }], 0),
  },
  {
    id: 'u-momo', map: 'living-room', seed: 102, dur: 8, breeds: ['momo', 'pico', 'maki', 'yolo', 'hana', 'maodie'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 3); e.fillSkillMeter(0);
      d.place(0, 330, 880, 0); d.place(1, 560, 862, 180); d.place(3, 690, 905, 180); d.place(5, 820, 868, 180); d.place(2, 220, 830, 0); d.place(4, 225, 930, 0);
    },
    scripts: {
      *0(a) { yield* a.wait(0.5, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); yield* a.go(pt(1010, 885), 24, 4); yield* a.go(pt(560, 880), 24, 4); },
      1: watch(8, 0), 3: watch(8, 0), 5: watch(8, 0), 2: watch(8, 0), 4: watch(8, 0),
    },
    cam: crane([{ t: 0, at: (e) => pt(e.players[0].pos.x + 70, 880), zoom: 0.3, h: 25 }], 0.25),
  },
  {
    id: 'u-hana', map: 'snow-backyard', seed: 103, dur: 8, breeds: ['hana', 'maodie', 'milky', 'coco', 'mocha', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(3, 4); e.fillSkillMeter(0);
      d.place(0, 745, 690, 0); d.place(1, 905, 630, 180); d.place(3, 925, 690, 180); d.place(5, 900, 755, 180); d.place(2, 560, 640, 0); d.place(4, 550, 730, 0);
    },
    scripts: {
      *0(a) {
        const steer = function* (to: () => Vec2, sec: number, mag = 1) {
          const end = a.t + sec;
          while (a.t < end) { const dot = a.p.laserDot, v = to(), l = Math.hypot(v.x - dot.x, v.y - dot.y) || 1, m = mag * Math.min(1, l / 30); yield a.move({ x: ((v.x - dot.x) / l) * m, y: ((v.y - dot.y) / l) * m }); }
        };
        yield* a.wait(0.5, () => pt(900, 690)); yield* a.skill(() => pt(900, 690)); yield* a.wait(0.45, () => pt(900, 690));
        yield* steer(() => pt(835, 690), 0.5);
        // Lead all three of them round and round her...
        const t0 = a.t;
        yield* steer(() => { const q = (a.t - t0) * 3.6 + 0.35; return pt(745 + Math.cos(q) * 120, 690 + Math.sin(q) * 88); }, 1.95, 0.95);
        // ...and straight into the stone lantern.
        yield* steer(() => pt(995, 740), 3);
      },
      1: watch(8, 0), 3: watch(8, 0), 5: watch(8, 0), 2: watch(8, 0), 4: watch(8, 0),
    },
    cam: crane([{ t: 0, at: pt(790, 690), zoom: 0.32, h: 20 }, { t: 3.2, at: pt(790, 690), zoom: 0.32, h: 20 }, { t: 4.4, at: pt(860, 695), zoom: 0.3, h: 20 }], 0),
  },
  {
    id: 'u-milky', map: 'backyard', seed: 104, dur: 8, breeds: ['milky', 'maodie', 'coco', 'yolo', 'maki', 'hana'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(3, 1); e.fillSkillMeter(0);
      d.place(0, 500, 905, 0); d.place(1, 660, 890, 180); d.place(3, 760, 940, 180); d.place(5, 770, 860, 180); d.place(2, 380, 870, 0); d.place(4, 390, 950, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.4, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); }, 1: watch(5, 0), 3: watch(5, 0), 5: watch(5, 0), 2: watch(5, 1), 4: watch(5, 1) },
    cam: crane([{ t: 0, at: pt(620, 900), zoom: 0.38, h: 30 }, { t: 5, at: pt(620, 900), zoom: 0.34, h: 30 }], 0),
  },
  {
    id: 'u-didi', map: 'snow-backyard', seed: 105, dur: 7, breeds: ['didi', 'maodie', 'mocha', 'coco', 'yolo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 2); e.fillSkillMeter(0);
      d.place(0, 500, 830, 0); d.place(1, 660, 735, 180); d.place(3, 440, 930, -60); d.place(5, 420, 740, 60); d.place(2, 560, 930, 0); d.place(4, 380, 860, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.5, () => a.cat(5).pos); yield* a.skill(() => a.cat(5).pos); }, 1: watch(2, 0), 3: watch(2, 0), 5: watch(2, 0) },
    cam: crane([{ t: 0, at: pt(500, 830), zoom: 0.38, h: 20 }], 0),
  },
  {
    id: 'u-yolo', map: 'living-room', seed: 106, dur: 7, breeds: ['yolo', 'maodie', 'maki', 'coco', 'hana', 'momo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 4); e.fillSkillMeter(0);
      d.place(0, 560, 870, 0); d.place(1, 710, 850, 180); d.place(3, 760, 910, 180); d.place(5, 820, 860, 180); d.place(2, 330, 830, 0); d.place(4, 340, 930, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.5, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); }, 1: watch(1.6, 0), 3: watch(1.8, 0), 5: watch(2, 0), 2: watch(6, 1), 4: watch(6, 1) },
    cam: crane([{ t: 0, at: pt(640, 870), zoom: 0.36, h: 20 }], 0),
  },
  {
    id: 'u-maodie', map: 'bedroom', seed: 107, dur: 5, breeds: ['maodie', 'pico', 'milky', 'coco', 'momo', 'yolo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(0, 2); e.fillSkillMeter(0);
      d.place(0, 560, 620, 0); d.place(1, 670, 570, 180); d.place(3, 690, 625, 180); d.place(5, 670, 680, 180); d.place(2, 440, 580, 0); d.place(4, 430, 670, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.9, () => a.cat(3).pos); yield* a.skill(() => a.cat(3).pos); }, 1: watch(1.5, 0), 3: watch(1.5, 0), 5: watch(1.5, 0), 2: watch(2, 1), 4: watch(2, 1) },
    cam: crane([{ t: 0, at: pt(630, 625), zoom: 0.34, h: 20 }, { t: 1.4, at: pt(640, 625), zoom: 0.33, h: 20 }, { t: 2.2, at: pt(690, 625), zoom: 0.36, h: 20 }], 0),
  },
  {
    id: 'u-maki', map: 'bathroom', seed: 108, dur: 7, breeds: ['maki', 'maodie', 'milky', 'coco', 'yolo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 0); e.fillSkillMeter(0);
      d.place(0, 620, 790, 0); d.place(1, 700, 780, 180); d.place(3, 690, 850, 200); d.place(5, 560, 730, 30); d.place(2, 480, 850, 0); d.place(4, 470, 740, 0);
      e.players.forEach((p) => { p.springs = 3; });
    },
    scripts: { *0(a) { yield* a.wait(0.5, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); }, 1: watch(2.2, 0), 3: watch(2.2, 0), 5: watch(2.2, 0) },
    cam: crane([{ t: 0, at: pt(630, 790), zoom: 0.34, h: 20 }], 0),
  },
  {
    id: 'u-coco', map: 'kitchen', seed: 109, dur: 6, breeds: ['coco', 'mocha', 'milky', 'maodie', 'didi', 'momo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 1); e.fillSkillMeter(0);
      d.place(0, 560, 895, 0); d.place(1, 665, 895, 180); d.hp(1, 0.55);
      d.place(3, 860, 845, 180); d.place(5, 875, 945, 180); d.place(2, 395, 860, 0); d.place(4, 395, 945, 0);
    },
    scripts: {
      *0(a) { yield* a.wait(0.55, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); yield* a.wait(3, () => a.cat(1).pos); },
      1: watch(1.4, 0), 3: watch(4.2, 0), 5: watch(4.2, 0), 2: watch(4.2, 1), 4: watch(4.2, 1),
    },
    cam: crane([
      { t: 0, at: pt(625, 895), zoom: 0.28, h: 18 },
      { t: 1.5, at: pt(655, 885), zoom: 0.24, h: 18 },
      { t: 2.8, at: pt(695, 885), zoom: 0.3, h: 18 },
    ], 0),
  },
  {
    id: 'u-pico', map: 'backyard', seed: 110, dur: 7, breeds: ['pico', 'hana', 'milky', 'maodie', 'mocha', 'yolo'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(3, 3); e.fillSkillMeter(0);
      d.place(0, 590, 900, 0); d.place(1, 770, 870, 180); d.place(3, 800, 930, 180); d.place(5, 850, 890, 180); d.place(2, 500, 870, 0); d.place(4, 490, 945, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.5, () => a.cat(3).pos); yield* a.skill(() => a.cat(3).pos); }, 1: watch(1.8, 0), 3: watch(1.8, 0), 5: watch(1.8, 0), 2: watch(1.6, 1), 4: watch(1.6, 1) },
    cam: crane([{ t: 0, at: pt(640, 900), zoom: 0.35, h: 20 }], 0),
  },

  // ---- Finale: match point, giant slam, everyone goes flying ---------------------------------------
  {
    id: 'finale', map: 'treehouse', seed: 121, dur: 12, roundsToWin: 5, breeds: ['mocha', 'yolo', 'milky', 'pico', 'maodie', 'momo', 'coco', 'hana', 'maki', 'didi'],
    config: { rampageDuration: 4.6 }, // grow, stomp over, slam: the whole rampage in one breath
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 4); e.fillSkillMeter(0);
      d.hp(1, 0.12); d.hp(3, 0.12); d.hp(5, 0.12); d.hp(0, 0.95); d.hp(4, 0.3); d.hp(6, 0.25);
      d.place(0, 470, 610, 0); d.place(1, 668, 560, 180); d.place(3, 705, 615, 180); d.place(5, 660, 670, 200); d.place(4, 345, 655, 0); d.place(6, 345, 560, 0);
      // Milky and Maki cheer beside them; two of Blue are already out, off screen, so eight cats at most are in view.
      d.place(2, 430, 685, -15); d.place(8, 505, 715, -25); d.place(7, 1230, 960, 180); d.place(9, 1230, 890, 180); d.hp(7, 0); d.hp(9, 0);
      e.players[1].springs = 1; e.players[3].springs = 1; e.players[5].springs = 1;
    },
    scripts: {
      *0(a) {
        const foe = () => a.cat(3).pos;
        yield* a.wait(0.4, foe); yield* a.skill(foe); yield* a.until(() => a.p.skillTimer > 1.15, 3, foe);
        while (a.p.skillTimer < 3.1) { const v = dist(a.p.pos, foe()); yield v > 120 ? a.move({ x: 0.5, y: 0.02 }) : a.move({ x: 0.05, y: 0 }); }
        yield* a.wait(20, foe);
      },
      // Blue team panics: frantically flinging desperate toy springs at Giant Mocha while backing away!
      ...Object.fromEntries([1, 3, 5].map((id, idx) => [id, function* (a: Actor) {
        yield* a.wait(1.8 + idx * 0.25, () => a.cat(0).pos);
        yield* a.toss(() => a.cat(0).pos, 0.08);
        yield* a.go(pt(a.p.pos.x + 36, a.p.pos.y), 5, 0.48);
        yield* a.wait(0.45, () => a.cat(0).pos);
        yield* a.go(pt(a.p.pos.x + 24, a.p.pos.y), 5, 0.35);
        yield* a.wait(30, () => a.cat(0).pos);
      }])),
      2: watch(30, 0), 4: watch(30, 0), 6: watch(30, 0), 8: watch(30, 0),
    },
    cam: (e, t) => (e.dramaticFinish ? null : { x: 600 + 45 * Math.max(0, Math.min(1, (t - 1.8) / 2)), z: 560, zoomFrac: 0.4 - Math.max(0, Math.min(1, (t - 1) / 3.5)) * 0.06, direct: true }),
  },

  // The same six seconds of licking, seen from closer up.
  GUARD,

  // ---- AI-only looks (scouting / background footage) ---------------------------------------------------
  ...['bedroom', 'bathroom', 'snow-backyard', 'whirlpool', 'waterpark', 'backyard', 'kitchen', 'treehouse', 'playground', 'living-room'].map((map): Shot => ({ id: 'x-' + map, map, seed: 5, dur: 10, breeds: ['pico', 'maki', 'momo', 'yolo', 'coco', 'maodie'] })),
];
