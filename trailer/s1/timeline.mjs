// The 60 s qualifier promo, in beats. Shared by the picture (edit.js) and the sound (mix.mjs).
export const BPM = 128, BEAT = 60 / BPM, FPS = 60, END = 60;
/** The cover picture replaces the first frames of the opening shot, so nothing after it moves. */
export const COVER_FRAMES = 2;
export const COVER = { top: 'WHICH AI', bottom: 'FIGHTS BEST?' };
export const at = (b) => b * BEAT;

/** Clip in-point that puts clip second `hit` on film beat `on`, for a clip cut in on beat `cut`. */
const inFor = (hit, on, cut) => hit - (on - cut) * BEAT;

/** Knockouts, in seconds from the start of each filmed clip. capture.mjs prints them. */
export const KO = { onevthree: [3.18, 3.8, 4.62], triple: [3.68, 3.68, 4.23], buzzer: [4.5], upset: [4.62] };

// [clip, cut-in beat, cut-out beat, clip in-point, beats that get an impact punch]
export const CLIPS = [
  ['hook1', 0, 4, 0.75, [0]],
  ['hook2', 4, 8, 0.85, [4]],
  ['code', 14, 20, 0.6, []],
  ['games', 20, 26, 0.9, []],
  ['onevthree', 26, 37, inFor(4.62, 34, 26), [34]],
  ['triple', 37, 47, inFor(4.23, 45, 37), [45]],
  ['buzzer', 47, 58, inFor(4.5, 55.5, 47), [55.5]],
  ['upset', 82, 92, inFor(4.62, 90, 82), [90]],
].map(([id, from, to, inn, hits]) => ({ id, from, to, in: inn, hits }));
/** Film beat at which second `t` of clip `id` plays. */
export const beatOf = (id, t) => { const c = CLIPS.find((k) => k.id === id); return c.from + (t - c.in) / BEAT; };

export const CARDS = { title: [8, 14], ranking: [58, 82], bracket: [92, 112], end: [112, 1e9] };
/** Ranking: number 10 lands on `first`, then one AI per beat; number 1 gets its own moment. */
export const RANK = { first: 60, top: 71, cut: 74 };
export const BRACKET = { pairs: 93.5, crown: 98, soon: 101 };
export const FINISH = { line1: 113, line2: 115, url: 117 };

// style: shout (big comic, second line lands half a beat later) | burst (impact star)
export const CAPTIONS = [
  { t: 'WE ASKED|10 AIs', from: 0.1, to: 4, size: 170 },
  { t: 'TO TEACH CATS|TO FIGHT.', from: 4, to: 8, size: 160 },
  { t: 'EACH AI|CODED ITS OWN TEAM.', from: 14.2, to: 20, size: 124 },
  { t: '10,800 MATCHES.|ZERO HUMANS.', from: 20.2, to: 26, size: 140 },
  { t: '1 VS 3.', from: 27, to: beatOf('onevthree', KO.onevthree[0]) - 0.1, hot: true, size: 190, y: 1000 },
  { t: 'ONE.', from: beatOf('onevthree', KO.onevthree[0]), to: beatOf('onevthree', KO.onevthree[1]) - 0.05, x: 420, y: 1000, size: 150 },
  { t: 'TWO.', from: beatOf('onevthree', KO.onevthree[1]), to: 34, x: 960, y: 1000, size: 150 },
  { t: 'THREE!', from: 34, to: 37, style: 'burst', x: 1470, y: 900 },
  { t: 'LAST CAT STANDING.', from: 38, to: 43.2, size: 130, y: 1000 },
  { t: '3 KOs IN|0.55 SECONDS!', from: 45, to: 47, size: 140 },
  { t: 'THE CLOCK STOPS AT 90.', from: 47.6, to: 52, size: 116, y: 1000 },
  { t: 'BUZZER BEATER!', from: 55.5, to: 58, style: 'burst', x: 960, y: 900 },
  { t: 'BUT EVEN #1|CAN LOSE.', from: 82.3, to: 88.4, size: 140 },
  { t: '#10 BEAT #1!', from: 90, to: 92, style: 'burst', x: 1180, y: 900 },
];

/** Small tag that says which real match this is. */
export const TAGS = [
  { t: 'REAL REPLAY  •  QUALIFIER ROUND 2', from: 26, to: 37 },
  { t: 'REAL REPLAY  •  QUALIFIER ROUND 1', from: 37, to: 47 },
  { t: 'REAL REPLAY  •  QUALIFIER ROUND 2', from: 47, to: 58 },
  { t: 'REAL REPLAY  •  QUALIFIER ROUND 1', from: 82, to: 92 },
];
export const WIPES = [8, 14, 26, 37, 47, 58, 82, 92, 112];

/** [track, film beat in, film beat out, track beat in, gain, tail s]. All map tunes run at 128 BPM. */
export const MUSIC = [
  ['kitchen-intense', 0, 26, 0, 0.82, 0.05],
  ['backyard-intense', 26, 37, 0, 0.8, 0.05],
  ['treehouse-intense', 37, 47, 0, 0.78, 0.05],
  ['kitchen-intense', 47, 58, 32, 0.8, 0.05],
  ['playground-intense', 58, 82, 0, 0.8, 0.05],
  ['waterpark-intense', 82, 92, 0, 0.82, 0.05],
  ['menu', 92, 101, 8, 0.95, 0.03], // sneaky lounge for the bracket, until COMING SOON
  ['backyard-intense', 101, 112, 0, 0.82, 0.05],
  ['kitchen-intense', 112, 127.2, 90, 0.85, 0.35], // its last mambo hit lands on beat 126
];
