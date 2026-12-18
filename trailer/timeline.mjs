// The edit, in beats. Shared by the picture compositor (page) and the audio mixer (Node).
export const BPM = 128, BEAT = 60 / BPM, DROP = 3.75, FPS = 60;
/** Beat number (0 = the drop) -> seconds in the finished film. */
export const at = (b) => DROP + b * BEAT;
/** Full-screen graphics: [in, out] beats. `end` runs to the end of the film. */
export const CARDS = { logo: [12, 16], ten: [132, 136], players: [154, 159], inputs: [159, 164], end: 176 };
export const END = 91;

/** Where a clip's in-point must sit so clip time `hit` lands on beat `on` when it is cut in on beat `cut`. */
const inFor = (hit, on, cut, rate = 1) => hit - (on - cut) * BEAT * rate;

// Film clips: [clip, cut-in beat, cut-out beat, clip in-point, options]
export const CLIPS = [
  // Cold open, then two quick duels
  ['open', -8, 4, inFor(4.03, 0, -8), { hits: [0] }],
  ['pillow', 4, 8, inFor(1.13, 5, 4), { hits: [5] }],
  ['snow', 8, 12, inFor(1.28, 9, 8), { hits: [9] }],
  // Sunny Kitchen: bait and switch at the feeder, dodge-dodge-plate, red light green light
  ['feeder', 16, 31, inFor(3.57, 21, 16), { hits: [21] }],
  ['rack', 31, 38, inFor(3.32, 36, 31), { hits: [36] }],
  ['pan', 38, 44, inFor(2.77, 42, 38), { hits: [42] }],
  // Living room: round the coffee table, then cats push things off tables
  ['feint', 44, 54, inFor(4.25, 53, 44), { hits: [53] }],
  ['mug', 54, 60, inFor(2.92, 59, 54), {}],
  // Treehouse Park
  ['ledge', 60, 68, inFor(2.67, 64, 60), { hits: [64] }],
  ['seesaw', 68, 80, inFor(2.55, 72, 68), { hits: [72, 78] }],
  // Backyard: one licks, one guards (two cameras on the same take)
  ['revive', 80, 84, inFor(0.57, 81, 80), { hits: [81] }],
  ['guard', 84, 96, inFor(4.73, 88, 84), { hits: [88] }],
  // Whirlpool: one paddles, one shoots
  ['crew', 96, 114, inFor(6.42, 107, 96), { hits: [107, 109.85] }],
  // Purr Playground
  ['bounce', 114, 122, inFor(1.23, 116, 114), {}],
  ['rain', 122, 132, inFor(5.31, 130, 122), { hits: [127.93, 130] }],
  // Two ultimates, in full
  ['u-momo', 136, 145, 0.9, {}],
  ['u-hana', 145, 154, inFor(4.6, 152, 145), { hits: [152] }],
  // Match point
  ['finale', 164, 176, inFor(4.58, 172, 164), { hits: [172] }],
].map(([id, from, to, inn, o]) => ({ id, from, to, in: inn, rate: 1, hits: o.hits ?? [] }));

export const ULTS = [{ cat: 'momo', name: 'ROOMBA RIDE', from: 136, to: 144.4 }, { cat: 'hana', name: 'LASER POINTER', from: 145, to: 151.4 }].map((u, i) => ({ ...u, n: i + 1 }));

// Captions. style: doc (serif, calm) | shout (big comic) | burst (comic-book impact star)
export const CAPTIONS = [
  { t: 'Cats are gentle, peaceful creatures.', from: -7.2, to: 0, style: 'doc' },
  { t: 'NOPE.', from: 0.12, to: 3.8, style: 'shout', size: 230, y: 965, hot: true },
  { t: 'PILLOW|FIGHTS.', from: 4, to: 8, style: 'shout' },
  { t: 'SNOWBALL|FIGHTS.', from: 8, to: 12, style: 'shout' },
  { t: 'Dinner is served.', from: 16.5, to: 19.3, style: 'doc', x: 1330, y: 950 },
  { t: 'ONE DISTRACTS.', from: 20, to: 23.3, style: 'shout', size: 132, x: 1370, y: 1010 },
  { t: 'ONE DINES.', from: 25, to: 28.8, style: 'shout', size: 150, y: 1010, hot: true },
  { t: "DON'T WASH 'EM.", from: 31.3, to: 33.9, style: 'shout', size: 120, x: 560, y: 1010 },
  { t: "THROW 'EM.", from: 34, to: 37.8, style: 'shout', size: 150, x: 560, y: 1010, hot: true },
  { t: 'PAN!', from: 42, to: 44, style: 'burst', x: 1180, y: 300 },
  { t: 'LEFT.', from: 45, to: 46.8, style: 'shout', x: 330, y: 360, size: 150 },
  { t: 'RIGHT.', from: 47, to: 48.8, style: 'shout', x: 1580, y: 360, size: 150 },
  { t: 'LEFT.', from: 49, to: 50.8, style: 'shout', x: 330, y: 360, size: 150 },
  { t: 'OVER!', from: 51.2, to: 53.9, style: 'shout', hot: true },
  { t: 'Cats push things off tables.', from: 54.6, to: 59.8, style: 'doc', shade: true },
  { t: 'Also, other cats.', from: 60.5, to: 63.9, style: 'doc', shade: true },
  { t: 'SEE SEESAW.', from: 68.3, to: 70, style: 'shout' },
  { t: 'SLAM SEESAW.', from: 70, to: 72, style: 'shout', hot: true },
  { t: 'Majestic.', from: 73.2, to: 76, style: 'doc', x: 1290, y: 900 },
  { t: 'BONK!', from: 78, to: 80, style: 'burst', x: 1000, y: 280 },
  { t: 'Cats are solitary animals.', from: 80.3, to: 83.8, style: 'doc', shade: true },
  { t: 'ONE LICKS.', from: 84.2, to: 87.6, style: 'shout' },
  { t: 'ONE GUARDS.', from: 88, to: 91.8, style: 'shout', hot: true },
  { t: 'NO CAT|LEFT BEHIND.', from: 92.4, to: 96, style: 'shout' },
  { t: 'ONE PADDLES.', from: 96.4, to: 98.9, style: 'shout', size: 132, x: 1440, y: 1010 },
  { t: 'ONE SHOOTS.', from: 99, to: 101.8, style: 'shout', size: 132, x: 1440, y: 1010, hot: true },
  { t: 'DUCK!', from: 102.2, to: 104.8, style: 'burst', x: 1420, y: 800 },
  { t: 'Cats hate water.', from: 110.3, to: 114, style: 'doc', x: 1380, y: 1000, shade: true },
  { t: 'BOUNCE.', from: 116, to: 118.2, style: 'shout', hot: true },
  { t: 'CLAIM THE|HIGH GROUND.', from: 118.5, to: 122, style: 'shout' },
  { t: 'ABUSE IT.', from: 122.5, to: 126, style: 'shout', size: 140, y: 1045, hot: true },
  { t: 'BONK!', from: 152, to: 154, style: 'burst', x: 900, y: 300 },
  { t: 'MATCH POINT.', from: 164.5, to: 169.5, style: 'shout', hot: true, y: 1010, size: 150 },
];
export const MAP_TAGS = [
  { t: 'SUNNY KITCHEN', from: 16.2, to: 19.6 }, { t: 'TREEHOUSE PARK', from: 64.4, to: 67.9 }, { t: 'PURR PLAYGROUND', from: 114.2, to: 115.95 },
];
/** Diagonal paint wipes on chapter changes. */
export const WIPES = [12, 16, 44, 80, 96, 114, 132, 136, 154, 164];

/** Music bed: [track, film beat in, film beat out, track beat in, gain, tail s]. Every track runs at 128 BPM, so each map brings its own tune on the beat. */
export const MUSIC = [
  ['menu', -8, 0, 0, 0.85, 0.01], ['kitchen-intense', 0, 44, 0, 0.8, 0.3], ['menu', 44, 64, 8, 0.72, 0.01],
  ['treehouse-intense', 64, 80, 0, 0.72, 0.15], ['backyard', 80, 96, 0, 0.8, 0.05], ['waterpark-intense', 96, 116, 0, 0.84, 0.05],
  ['playground-intense', 116, 132, 32, 0.88, 0.1], ['kitchen-intense', 132, 175, 64, 0.8, 0.2],
];
