import { crane, dist, type Actor, type Shot } from './director';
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

export const SHOTS: Shot[] = [
  // ---- Cold open: serene nature-documentary cats... until the can arrives -------------------
  {
    id: 'open', map: 'treehouse', seed: 11, dur: 8, breeds: ['yolo', 'maodie', 'milky', 'coco', 'mocha', 'momo'],
    setup(e, d) {
      d.tidy({ springs: true });
      d.place(1, 657, 590, 90); d.place(3, 578, 612, 80); d.place(5, 736, 612, 100);
      d.place(0, 657, 905, -90, TH.z); d.place(2, 330, 700, 0); d.place(4, 985, 700, 180);
      d.give(0, 'can', (i) => dist(i.home, TH.canS));
    },
    scripts: {
      *0(a) { yield* a.wait(3.6, () => a.cat(1).pos); yield* a.toss(() => a.cat(1).pos, 0.07); },
      *1(a) { yield* a.wait(4.6, () => pt(657, 900)); },
      *3(a) { yield* a.wait(4.75, () => (a.t > 4.35 ? a.cat(1).pos : pt(600, 900))); },
      *5(a) { yield* a.wait(4.75, () => (a.t > 4.35 ? a.cat(1).pos : pt(710, 900))); },
      *2(a) { yield* a.wait(5.2, () => a.cat(3).pos); },
      *4(a) { yield* a.wait(5.2, () => a.cat(5).pos); },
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

  // ---- "Cats push things off tables." / "Also, other cats." ---------------------------------------
  {
    id: 'mug', map: 'courtyard', seed: 71, dur: 5, breeds: ['coco', 'maodie', 'yolo', 'pico', 'momo', 'hana'],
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
        yield* a.wait(Math.max(0, 2.5 - a.t), () => a.cat(1).pos); yield* a.paw(mug()); yield* a.wait(4, () => a.cat(1).pos);
      },
      *1(a) { const mug = () => a.e.pushableProps[0]?.pos ?? pt(840, 490); yield* a.wait(2.95, mug); yield* a.go(pt(905, 520), 6, 0.3); yield* a.wait(5, () => pt(830, 490)); },
      *2(a) { yield* a.wait(5, () => a.cat(0).pos); }, *3(a) { yield* a.wait(5, () => a.e.pushableProps[0]?.pos ?? pt(830, 490)); }, *4(a) { yield* a.wait(5, () => a.cat(0).pos); }, *5(a) { yield* a.wait(5, () => a.e.pushableProps[0]?.pos ?? pt(830, 490)); },
    },
    cam: crane([{ t: 0, at: pt(722, 512), zoom: 0.275, h: 5 }, { t: 3.6, at: pt(762, 516), zoom: 0.245, h: 5 }], 0),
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
      d.place(0, PG.perchW.x + 10, PG.perchW.y + 14, 30, PG.top);
      d.place(1, 575, 215, 190); d.place(3, 640, 175, 190); d.place(5, 660, 245, 190);
      d.place(2, 1000, 700, 180); d.place(4, 1060, 620, 180);
      e.players[0].springs = 5;
      e.players[1].hp = 80; e.players[3].hp = 57; e.players[5].hp = 47;
    },
    scripts: {
      *0(a) {
        yield* a.wait(1.35, () => a.cat(1).pos);
        for (const id of [1, 3, 1, 3, 1]) yield* a.toss(() => a.cat(id).pos, 0.16);
        a.e.grantTomeBuff(a.id, 'mega-shot');
        yield* a.wait(0.1, () => a.cat(3).pos);
        yield* a.toss(() => a.cat(5).pos, 0.6); yield* a.toss(() => a.cat(5).pos, 0.69); yield* a.wait(5, () => a.cat(5).pos);
      },
      // The blues mill about underneath, looking for cover.
      *1(a) { yield* a.wait(1.5, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(560, 260), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(620, 215), 12, 0.5); } },
      *3(a) { yield* a.wait(1.9, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(690, 200), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(625, 180), 12, 0.5); } },
      *5(a) { yield* a.wait(1.2, () => a.cat(0).pos); while (a.t < 7) { yield* a.go(pt(600, 255), 12, 0.5); yield* a.wait(0.15, () => a.cat(0).pos); yield* a.go(pt(680, 235), 12, 0.5); } },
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
  {
    id: 'rack', map: 'kitchen', seed: 61, dur: 7, breeds: ['coco', 'momo', 'mocha', 'milky', 'yolo', 'didi'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 3);
      d.place(0, 222, 112, -90, 68); d.place(1, 470, 215, 190); d.place(3, 370, 265, 220); d.place(5, 480, 320, 210);
      d.place(2, 900, 420, 0); d.place(4, 960, 560, -20);
    },
    scripts: {
      *0(a) {
        yield* a.wait(0.6, () => a.cat(1).pos);
        // One plate every two beats of the music.
        for (let i = 0; i < 5; i++) { yield* a.paw(pt(222, 40)); yield* a.wait(Math.max(0, 0.95 + i * 0.9375 - a.t), () => a.cat([3, 1, 5, 3, 1][i]).pos); yield* a.toss(() => a.cat([3, 1, 5, 3, 1][i]).pos, 0.14); }
      },
      1: watch(6, 0), 3: watch(6, 0), 5: watch(6, 0), 2: watch(6, 0), 4: watch(6, 0),
    },
    cam: crane([{ t: 0, at: pt(390, 230), zoom: 0.46, h: 10 }, { t: 5, at: pt(390, 240), zoom: 0.4, h: 10 }], 0),
  },
  {
    id: 'pan', map: 'kitchen', seed: 62, dur: 5, breeds: ['maki', 'maodie', 'mocha', 'hana', 'yolo', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 4);
      d.give(0, 'pan'); d.give(3, 'plate'); d.give(4, 'plate');
      d.place(0, 560, 880, 0); d.place(1, 640, 885, 180); d.place(2, 500, 940, 0); d.place(3, 790, 900, 180); d.place(4, 420, 860, 0); d.place(5, 760, 960, 180);
    },
    scripts: {
      *0(a) { yield* a.wait(1.0, () => a.cat(1).pos); yield* a.paw(a.cat(1).pos); yield* a.wait(0.3, () => a.cat(1).pos); yield* a.go(() => a.cat(1).pos, 62, 1.2); yield* a.paw(a.cat(1).pos); },
      1: watch(1.2, 0), 2: watch(1.4, 5), 3: watch(1.4, 0), 4: watch(1.4, 3), 5: watch(1.4, 2),
    },
    cam: crane([{ t: 0, at: pt(615, 890), zoom: 0.34, h: 20 }, { t: 4, at: pt(660, 890), zoom: 0.36, h: 20 }], 0),
  },

  // ---- Montage: other maps ------------------------------------------------------------------------
  {
    id: 'pillow', map: 'bedroom', seed: 81, dur: 5, breeds: ['coco', 'pico', 'maki', 'yolo', 'milky', 'maodie'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(1, 1);
      d.give(0, 'pillow'); d.give(1, 'pillow'); d.give(2, 'pillow');
      d.place(0, 560, 250, 0, 46); d.place(5, 650, 245, 180, 46); d.place(1, 760, 250, 180, 46);
      d.place(2, 470, 600, 0); d.place(3, 570, 600, 180); d.place(4, 400, 660, 0);
    },
    scripts: {
      *0(a) { yield* a.wait(1.0, () => a.cat(5).pos); yield* a.paw(a.cat(5).pos); yield* a.wait(0.2, () => a.cat(1).pos); yield* a.toss(() => a.cat(1).pos, 0.2); },
      *1(a) { yield* a.wait(1.5, () => a.cat(0).pos); yield* a.toss(() => a.cat(0).pos, 0.2); },
      *2(a) { yield* a.wait(1.25, () => a.cat(3).pos); yield* a.paw(a.cat(3).pos); },
      3: watch(1.5, 2), 4: watch(2.4, 3), 5: watch(1.3, 0),
    },
    cam: crane([{ t: 0, at: pt(655, 270), zoom: 0.38, h: 30 }, { t: 3, at: pt(655, 280), zoom: 0.36, h: 30 }], 0),
  },
  {
    id: 'snow', map: 'snow-backyard', seed: 82, dur: 5, breeds: ['momo', 'hana', 'mocha', 'milky', 'maki', 'maodie'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(2, 1);
      d.place(0, 470, 740, 0); d.place(2, 430, 850, 0); d.place(4, 480, 950, 0);
      d.place(1, 845, 740, 180); d.place(3, 885, 850, 180); d.place(5, 835, 950, 180);
      e.players.forEach((p) => { p.springs = 5; });
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const foe = id % 2 ? id - 1 : id + 1;
      yield* a.wait(0.8 + (id % 3) * 0.1, () => a.cat(foe).pos);
      for (let i = 0; i < 5; i++) yield* a.toss(() => a.cat(foe).pos, 0.12 + ((id * 7 + i * 5) % 4) * 0.05);
    }])),
    cam: crane([{ t: 0, at: pt(657, 845), zoom: 0.46 }, { t: 3, at: pt(657, 845), zoom: 0.42 }], 0),
  },
  {
    id: 'bath', map: 'bathroom', seed: 83, dur: 5, breeds: ['didi', 'coco', 'milky', 'yolo', 'hana', 'pico'],
    setup(e, d) {
      d.tidy({ springs: true }); d.score(0, 1);
      d.place(0, 520, 670, 0); d.place(2, 480, 770, 0); d.place(4, 530, 870, 0);
      d.place(1, 800, 690, 180); d.place(3, 840, 780, 180); d.place(5, 790, 870, 180);
      e.players.forEach((p) => { p.springs = 5; });
    },
    scripts: Object.fromEntries([0, 1, 2, 3, 4, 5].map((id) => [id, function* (a: Actor) {
      const foe = id % 2 ? id - 1 : id + 1;
      yield* a.wait(0.5 + (id % 3) * 0.12, () => a.cat(foe).pos);
      yield* a.toss(() => a.cat(foe).pos, 0.65);
      for (let i = 0; i < 3; i++) yield* a.toss(() => a.cat(foe).pos, i % 2 ? 0.65 : 0.1);
    }])),
    cam: crane([{ t: 0, at: pt(657, 775), zoom: 0.42 }, { t: 3, at: pt(657, 775), zoom: 0.38 }], 0),
  },
  {
    id: 'duck', map: 'whirlpool', seed: 54, dur: 10, breeds: ['pico', 'maki', 'momo', 'yolo', 'coco', 'maodie'],
    setup(e, d) { d.score(3, 2); },
    cam: follow((t) => (t < 1.1 ? 0.46 : 0.46 - 0.08 * Math.min(1, (t - 1.1) / 1.2)), 0.45),
  },
  {
    id: 'mega', map: 'courtyard', seed: 85, dur: 5, breeds: ['yolo', 'hana', 'coco', 'maodie', 'didi', 'pico'],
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
    id: 'u-momo', map: 'courtyard', seed: 102, dur: 8, breeds: ['momo', 'pico', 'maki', 'yolo', 'hana', 'maodie'],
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
        yield* steer(() => pt(995, 712), 3);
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
    id: 'u-yolo', map: 'courtyard', seed: 106, dur: 7, breeds: ['yolo', 'maodie', 'maki', 'coco', 'hana', 'momo'],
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
      d.place(0, 560, 890, 0); d.place(1, 650, 885, 180); d.place(3, 780, 860, 180); d.place(5, 800, 940, 180); d.place(2, 440, 870, 0); d.place(4, 430, 950, 0);
    },
    scripts: { *0(a) { yield* a.wait(0.6, () => a.cat(1).pos); yield* a.skill(() => a.cat(1).pos); }, 1: watch(1.2, 0), 3: watch(2.6, 0), 5: watch(2.6, 0), 2: watch(2.6, 1), 4: watch(2.6, 1) },
    cam: crane([{ t: 0, at: pt(620, 890), zoom: 0.33, h: 20 }], 0),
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
    id: 'finale', map: 'treehouse', seed: 121, dur: 12, roundsToWin: 5, breeds: ['mocha', 'yolo', 'maodie', 'pico', 'coco', 'momo'],
    config: { rampageDuration: 4.6 }, // grow, stomp over, slam: the whole rampage in one breath
    setup(e, d) {
      d.tidy({ springs: true }); d.score(4, 4); e.fillSkillMeter(0);
      d.hp(1, 0.12); d.hp(3, 0.12); d.hp(5, 0.12); d.hp(0, 0.4); d.hp(2, 0.3); d.hp(4, 0.25);
      d.place(0, 470, 610, 0); d.place(1, 668, 560, 180); d.place(3, 705, 615, 180); d.place(5, 660, 670, 200); d.place(2, 345, 655, 0); d.place(4, 345, 560, 0);
    },
    scripts: {
      *0(a) {
        const foe = () => a.cat(3).pos;
        yield* a.wait(0.4, foe); yield* a.skill(foe); yield* a.until(() => a.p.skillTimer > 1.15, 3, foe);
        while (a.p.skillTimer < 3.1) { const v = dist(a.p.pos, foe()); yield v > 120 ? a.move({ x: 0.5, y: 0.02 }) : a.move({ x: 0.05, y: 0 }); }
        yield* a.wait(20, foe);
      },
      ...Object.fromEntries([1, 3, 5].map((id) => [id, function* (a: Actor) {
        yield* a.wait(2.0 + id * 0.08, () => a.cat(0).pos); yield* a.go(pt(a.p.pos.x + 38, a.p.pos.y), 5, 0.5);
        yield* a.wait(0.55, () => a.cat(0).pos); yield* a.go(pt(a.p.pos.x + 26, a.p.pos.y), 5, 0.4); yield* a.wait(30, () => a.cat(0).pos);
      }])),
      2: watch(30, 0), 4: watch(30, 0),
    },
    cam: (e, t) => (e.dramaticFinish ? null : { x: 600 + 45 * Math.max(0, Math.min(1, (t - 1.8) / 2)), z: 560, zoomFrac: 0.4 - Math.max(0, Math.min(1, (t - 1) / 3.5)) * 0.06, direct: true }),
  },

  // ---- AI-only looks (scouting / background footage) ---------------------------------------------------
  ...['bedroom', 'bathroom', 'snow-backyard', 'whirlpool', 'waterpark', 'backyard', 'kitchen', 'treehouse', 'playground', 'courtyard'].map((map): Shot => ({ id: 'x-' + map, map, seed: 5, dur: 10, breeds: ['pico', 'maki', 'momo', 'yolo', 'coco', 'maodie'] })),
];
