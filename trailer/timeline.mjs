// The edit, in beats. Shared by the picture compositor (page) and the audio mixer (Node).
export const BPM = 128, BEAT = 60 / BPM, DROP = 3.75, FPS = 60;
/** Beat number (0 = the drop) -> seconds in the finished film. */
export const at = (b) => DROP + b * BEAT;
/** Full-screen graphics: [in, out] beats. `end` runs to the end of the film. */
export const CARDS = { logo: [16, 20], ten: [132, 136], players: [158, 163], inputs: [163, 168], end: 180 };
export const END = 93;

/** Where a clip's in-point must sit so clip time `hit` lands on beat `on` when it is cut in on beat `cut`. */
const inFor = (hit, on, cut, rate = 1) => hit - (on - cut) * BEAT * rate;

// Film clips: [clip, cut-in beat, cut-out beat, clip in-point, options]
export const CLIPS = [
  // Cold open, then a rule-of-three escalation across Bedroom, Snowy Backyard and Bubble Bathroom
  ['open', -8, 4, inFor(4.03, 0, -8), { hits: [0] }],
  ['pillow', 4, 8, inFor(1.13, 5, 4), { hits: [5] }],
  ['snow', 8, 12, inFor(1.28, 9, 8), { hits: [9] }],
  ['watergun', 12, 16, inFor(1.47, 13, 12), { hits: [13] }],
  // Sunny Kitchen: bait and switch at the feeder, dodge-dodge-plate, red light green light
  ['feeder', 20, 35, inFor(3.57, 25, 20), { hits: [25] }],
  ['rack', 35, 42, inFor(3.32, 40, 35), { hits: [40] }],
  ['pan', 42, 48, inFor(2.77, 46, 42), { hits: [46] }],
  // Sunset Living Room: knock a mug off the table -> ignite golden Zoomies fur -> pounce!
  ['mug', 48, 56, inFor(2.92, 52, 48), { hits: [52, 54.05] }],
  // Treehouse Park: full 3v3 sky-bridge collision & canopy brawl, then seesaw catapult + cat can bonk
  ['brawl3v3', 56, 68, inFor(2.23, 60, 56), { hits: [60, 64.42, 65.01] }],
  ['seesaw', 68, 80, inFor(2.55, 72, 68), { hits: [72, 78.04] }],
  // Sunny Backyard: one licks, one guards (two cameras on the same take)
  ['revive', 80, 84, inFor(0.57, 81, 80), { hits: [81] }],
  ['guard', 84, 96, inFor(4.73, 88, 84), { hits: [88] }],
  // Whirlpool Park: tandem kayaks, giant rubber duck cover, whirlpool geyser
  ['crew', 96, 114, inFor(6.42, 107, 96), { hits: [107, 109.88] }],
  // Purr Playground: trampoline to the sky perch, then rain springs & Mega Shots for a triple KO
  ['bounce', 114, 122, inFor(1.23, 116, 114), {}],
  ['rain', 122, 132, inFor(5.15, 130, 122), { hits: [128.08, 130] }],
  // Three signature ultimates, each with full comic payoff
  ['u-momo', 136, 142, 0.88, {}],
  ['u-coco', 142, 149, inFor(2.88, 147, 142), { hits: [147] }],
  ['u-hana', 149, 158, inFor(4.6, 156, 149), { hits: [156] }],
  // Match point: 4:4, blue team panics against Giant Mocha's championship slam
  ['finale', 168, 180, inFor(4.58, 176, 168), { hits: [176] }],
].map(([id, from, to, inn, o]) => ({ id, from, to, in: inn, rate: 1, hits: o.hits ?? [] }));

export const ULTS = [
  { cat: 'momo', name: 'ROOMBA RIDE', from: 136, to: 141.6 },
  { cat: 'coco', name: 'BUNNY KICK', from: 142, to: 148.5 },
  { cat: 'hana', name: 'LASER POINTER', from: 149, to: 155.4 },
].map((u, i) => ({ ...u, n: i + 1 }));

// Captions. style: doc (serif, calm) | shout (big comic) | burst (comic-book impact star)
export const CAPTIONS = [
  { t: 'Cats are gentle, peaceful creatures.', from: -7.2, to: 0, style: 'doc' },
  { t: 'NOPE.', from: 0.12, to: 3.8, style: 'shout', size: 230, y: 965, hot: true },
  { t: 'PILLOW|FIGHTS.', from: 4, to: 8, style: 'shout' },
  { t: 'SNOWBALL|FIGHTS.', from: 8, to: 12, style: 'shout' },
  { t: 'WATER GUN|FIGHTS.', from: 12, to: 16, style: 'shout' },
  { t: 'Dinner is served.', from: 20.5, to: 23.3, style: 'doc', x: 1330, y: 950 },
  { t: 'ONE DISTRACTS.', from: 24, to: 27.3, style: 'shout', size: 132, x: 1370, y: 1010 },
  { t: 'ONE DINES.', from: 29, to: 32.8, style: 'shout', size: 150, y: 1010, hot: true },
  { t: "DON'T WASH 'EM.", from: 35.3, to: 37.9, style: 'shout', size: 120, x: 560, y: 1010 },
  { t: "THROW 'EM.", from: 38, to: 41.8, style: 'shout', size: 150, x: 560, y: 1010, hot: true },
  { t: 'PAN!', from: 46, to: 48, style: 'burst', x: 1180, y: 300 },
  { t: 'Cats push things off tables.', from: 48.3, to: 51.9, style: 'doc', shade: true },
  { t: 'FOR POWER-UPS!', from: 52.05, to: 55.8, style: 'shout', size: 150, y: 995, hot: true },
  { t: '3v3|ALL-OUT BRAWL.', from: 56.4, to: 59.7, style: 'shout', size: 128, y: 345 },
  { t: 'CLASH!', from: 60.0, to: 62.1, style: 'burst', x: 1490, y: 275 },
  { t: 'SEE SEESAW.', from: 68.3, to: 70, style: 'shout' },
  { t: 'SLAM SEESAW.', from: 70, to: 72, style: 'shout', hot: true },
  { t: 'Majestic.', from: 73.2, to: 76, style: 'doc', x: 1290, y: 900 },
  { t: 'BONK!', from: 78, to: 80, style: 'burst', x: 1000, y: 280 },
  { t: 'Cats are solitary animals.', from: 80.3, to: 83.8, style: 'doc', shade: true },
  { t: 'ONE LICKS.', from: 84.2, to: 87.6, style: 'shout' },
  { t: 'ONE GUARDS.', from: 88, to: 91.8, style: 'shout', hot: true },
  { t: 'NO CAT|LEFT BEHIND.', from: 92.4, to: 96, style: 'shout' },
  { t: 'ONE PADDLES.', from: 96.6, to: 99.0, style: 'shout', size: 132, x: 1440, y: 1010 },
  { t: 'ONE SHOOTS.', from: 99.1, to: 101.8, style: 'shout', size: 132, x: 1440, y: 1010, hot: true },
  { t: 'DUCK!', from: 102.2, to: 104.8, style: 'burst', x: 1420, y: 800 },
  { t: 'Cats hate water.', from: 110.3, to: 114, style: 'doc', x: 1380, y: 1000, shade: true },
  { t: 'BOUNCE.', from: 116, to: 118.2, style: 'shout', hot: true },
  { t: 'CLAIM THE|HIGH GROUND.', from: 118.5, to: 122, style: 'shout' },
  { t: 'ABUSE IT.', from: 122.5, to: 126, style: 'shout', size: 140, y: 1045, hot: true },
  { t: 'BONK!', from: 156, to: 158, style: 'burst', x: 900, y: 300 },
  { t: 'MATCH POINT.', from: 168.5, to: 173.5, style: 'shout', hot: true, y: 1010, size: 150 },
];

export const MAP_TAGS = [
  { t: 'SUNNY KITCHEN', from: 20.2, to: 23.6 },
  { t: 'TREEHOUSE PARK', from: 56.2, to: 59.6 },
  { t: 'WHIRLPOOL PARK', from: 96.15, to: 98.4 },
  { t: 'PURR PLAYGROUND', from: 114.2, to: 115.95 },
];

/** Diagonal paint wipes on chapter changes. */
export const WIPES = [16, 20, 48, 56, 80, 96, 114, 132, 136, 158, 168];

/** Music bed: [track, film beat in, film beat out, track beat in, gain, tail s]. Every track runs at 128 BPM, so each map brings its own tune on the beat. */
export const MUSIC = [
  ['menu', -8, 0, 0, 0.85, 0.01],
  ['kitchen-intense', 0, 48, 0, 0.8, 0.25],
  ['menu', 48, 52, 8, 0.72, 0.01],
  ['treehouse-intense', 52, 80, 0, 0.78, 0.15],
  ['backyard', 80, 96, 0, 0.8, 0.05],
  ['waterpark-intense', 96, 116, 0, 0.84, 0.05],
  ['playground-intense', 116, 132, 32, 0.88, 0.1],
  ['kitchen-intense', 132, 179, 60, 0.82, 0.2],
];
