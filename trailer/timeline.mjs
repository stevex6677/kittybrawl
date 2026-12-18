// The edit, in beats. Shared by the picture compositor (page) and the audio mixer (Node).
export const BPM = 128, BEAT = 60 / BPM, DROP = 3.75, FPS = 60;
/** Beat number (0 = the drop) -> seconds in the finished film. */
export const at = (b) => DROP + b * BEAT;
/** Full-screen graphics: [in, out] beats. `end` runs to the end of the film. */
export const CARDS = { logo: [20, 25], ten: [124, 128], players: [148, 154], inputs: [154, 160], end: 174 };
export const END = 92;

/** Where a clip's in-point must sit so clip time `hit` lands on beat `on` when it is cut in on beat `cut`. */
const inFor = (hit, on, cut, rate = 1) => hit - (on - cut) * BEAT * rate;

// Film clips: [clip, cut-in beat, cut-out beat, clip in-point, options]
export const CLIPS = [
  // Cold open, then the "fights" montage
  ['open', -8, 4, inFor(4.03, 0, -8), { hits: [0] }],
  ['pillow', 4, 8, inFor(1.13, 5, 4), { hits: [5] }],
  ['snow', 8, 12, inFor(1.35, 9, 8), {}],
  ['bath', 12, 16, inFor(1.4, 13, 12), {}],
  ['mega', 16, 20, inFor(1.48, 17, 16), { hits: [17] }],
  // Sunny Kitchen
  ['standoff', 25, 36, inFor(3.65, 32, 25), { hits: [32] }],
  ['rack', 36, 43, inFor(1.38, 37, 36), { hits: [37, 39, 41] }],
  ['pan', 43, 48, inFor(1.13, 45, 43), { hits: [45] }],
  // Cats push things off ledges -> Treehouse Park
  ['mug', 48, 55, inFor(2.92, 53.5, 48), {}],
  ['ledge', 55, 65, inFor(2.67, 60, 55), { hits: [60] }],
  ['bridge', 65, 75, inFor(1.92, 69, 65), { hits: [69] }],
  ['seesaw', 75, 88, inFor(2.55, 80, 75), { hits: [80, 86] }],
  // Rubber ducks
  ['duck', 88, 102, inFor(6.05, 99, 88), { hits: [99] }],
  // Purr Playground
  ['bounce', 102, 111, inFor(1.23, 104, 102), {}],
  ['rain', 111, 124, inFor(5.31, 122, 111), { hits: [119.93, 122] }],
  // Two ultimates, in full
  ['u-momo', 128, 138, 0.9, {}],
  ['u-hana', 138, 148, inFor(4.6, 146, 138), { hits: [146] }],
  // Match point
  ['finale', 160, 174, inFor(4.58, 168, 160), { hits: [168] }],
].map(([id, from, to, inn, o]) => ({ id, from, to, in: inn, rate: 1, hits: o.hits ?? [] }));

export const ULTS = [{ cat: 'momo', name: 'ROOMBA RIDE', from: 128, to: 137 }, { cat: 'hana', name: 'LASER POINTER', from: 138, to: 145.4 }].map((u, i) => ({ ...u, n: i + 1 }));

// Captions. style: doc (serif, calm) | shout (big comic) | burst (comic-book impact star)
export const CAPTIONS = [
  { t: 'Cats are gentle, peaceful creatures.', from: -7.2, to: 0, style: 'doc' },
  { t: 'NOPE.', from: 0.12, to: 3.8, style: 'shout', size: 230, y: 965, hot: true },
  { t: 'PILLOW|FIGHTS.', from: 4, to: 8, style: 'shout' },
  { t: 'SNOWBALL|FIGHTS.', from: 8, to: 12, style: 'shout' },
  { t: 'BATH TIME|FIGHTS.', from: 12, to: 16, style: 'shout' },
  { t: 'JUST...|FIGHTS.', from: 16, to: 20, style: 'shout' },
  { t: 'Dinner is served.', from: 26.5, to: 31.7, style: 'doc', x: 1330, y: 950 },
  { t: "DON'T WASH 'EM.", from: 32.5, to: 36, style: 'shout' },
  { t: "THROW 'EM.", from: 36, to: 41, style: 'shout', hot: true },
  { t: 'PAN!', from: 45, to: 47.6, style: 'burst', x: 1180, y: 300 },
  { t: 'Cats push things off tables.', from: 48.6, to: 54.8, style: 'doc', shade: true },
  { t: 'Also, other cats.', from: 55.6, to: 59.9, style: 'doc', shade: true },
  { t: 'NO CAT IS SAFE.', from: 70, to: 74.8, style: 'shout', hot: true },
  { t: 'SEE SEESAW.', from: 75.5, to: 78, style: 'shout' },
  { t: 'SLAM SEESAW.', from: 78, to: 80, style: 'shout', hot: true },
  { t: 'Majestic.', from: 81.2, to: 84, style: 'doc', x: 1290, y: 900 },
  { t: 'BONK!', from: 86, to: 88, style: 'burst', x: 1000, y: 280 },
  { t: 'Cats hate water.', from: 88.6, to: 92, style: 'doc', shade: true },
  { t: 'RUBBER DUCK|FIGHTS!', from: 92, to: 97, style: 'shout' },
  { t: 'OVERBOARD!', from: 99, to: 101.8, style: 'burst', x: 1440, y: 400, size: 96 },
  { t: 'BOUNCE.', from: 104, to: 106.5, style: 'shout', hot: true },
  { t: 'CLAIM THE|HIGH GROUND.', from: 107, to: 111, style: 'shout' },
  { t: 'ABUSE IT.', from: 111.5, to: 115.5, style: 'shout', hot: true },
  { t: 'BONK!', from: 146, to: 148, style: 'burst', x: 900, y: 300 },
  { t: 'MATCH POINT.', from: 160.5, to: 165.5, style: 'shout', hot: true, y: 1010, size: 150 },
];
export const MAP_TAGS = [
  { t: 'SUNNY KITCHEN', from: 25.2, to: 30.5 }, { t: 'TREEHOUSE PARK', from: 65.2, to: 69.6 }, { t: 'PURR PLAYGROUND', from: 102.2, to: 103.95 },
];
/** Diagonal paint wipes on chapter changes. */
export const WIPES = [20, 25, 88, 102, 124, 128, 148, 160];

/** Music bed: [track, film beat in, film beat out, track beat in, gain, tail s]. Every track runs at 128 BPM, so each map brings its own tune on the beat. */
export const MUSIC = [
  ['menu', -8, 0, 0, 0.85, 0.01], ['kitchen-intense', 0, 48, 0, 0.8, 0.3], ['menu', 48, 60, 8, 0.72, 0.01],
  ['treehouse-intense', 60, 88, 0, 0.72, 0.15], ['waterpark-intense', 88, 104, 0, 0.84, 0.05], ['playground-intense', 104, 124, 32, 0.88, 0.1],
  ['kitchen-intense', 124, 173, 60, 0.8, 0.2],
];
