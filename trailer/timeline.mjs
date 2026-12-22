// The edit, in beats. Shared by the picture compositor (page) and the audio mixer (Node).
export const BPM = 128, BEAT = 60 / BPM, DROP = 6 * BEAT, FPS = 60;
/** Beat number (0 = the drop) -> seconds in the finished film. */
export const at = (b) => DROP + b * BEAT;
/** The victory tune runs at 136 BPM, so everything after the `win` cut counts in its beats (s). */
export const VBEAT = 60 / 136;
const WIN = 116, FIN = WIN + (8 * VBEAT) / BEAT;
/** Full-screen graphics: [in, out] beats. `end` runs to the end of the film. */
export const CARDS = { logo: [20, 24], end: FIN };
export const END = 65.6;

/** Friends joining, in beats from the start of the `lobby` clip: their cat, their controls, when they lock in, their team (0 red, 1 blue). */
export const LOBBY = {
  beats: 16, teams: 8, vs: 12,
  cast: [
    { cat: 'maodie', dev: 'keys', at: 1, team: 1 },
    { cat: 'coco', dev: 'pad', at: 2, team: 1 },
    { cat: 'mocha', dev: 'pad', at: 3, team: 0 },
    { cat: 'didi', dev: 'phone', at: 4, team: 0 },
    { cat: 'maki', dev: 'phone', at: 5, team: 0 },
    { cat: 'pico', dev: 'pad', at: 6, team: 1 },
  ],
};

/** Where a clip's in-point must sit so clip time `hit` lands on beat `on` when it is cut in on beat `cut`. */
const inFor = (hit, on, cut, rate = 1) => hit - (on - cut) * BEAT * rate;

// Film clips: [clip, cut-in beat, cut-out beat, clip in-point, options]
export const CLIPS = [
  // Cold open, then an escalation across Bedroom, Snowy Backyard, Bubble Bathroom and Sunny Kitchen
  ['open', -6, 4, inFor(4.03, 0, -6), { hits: [0] }],
  ['pillow', 4, 8, inFor(1.13, 5, 4), { hits: [5] }],
  ['snow', 8, 12, inFor(1.28, 9, 8), { hits: [9] }],
  ['watergun', 12, 16, inFor(1.47, 13, 12), { hits: [13] }],
  ['rack', 16, 20, inFor(3.32, 18, 16), { hits: [18] }],
  // The real menus: six friends join on a television, then straight to the VS splash
  ['lobby', 24, 32, 0, {}],
  ['lobby', 32, 36, (LOBBY.vs + 0.6) * BEAT, {}],
  // Sunny Kitchen: a dinner heist at the auto feeder, then the frying pan
  ['feeder', 36, 48, inFor(3.55, 40, 36), { hits: [40] }],
  ['pan', 48, 54, inFor(2.62, 52, 48), { hits: [52] }],
  // Treehouse Park: seesaw catapult + cat can bonk
  ['seesaw', 54, 64, inFor(2.55, 56, 54), { hits: [56, 62.04] }],
  // Sunny Backyard: a 3v3 where you can see all six cats. Maodie goes down, and the next cut is the rescue
  ['brawl', 64, 72, inFor(4.47, 69, 64), { hits: [66.95, 69] }],
  ['guard', 72, 80, inFor(4.63, 76, 72), { hits: [76] }],
  // Whirlpool Park: tandem kayaks, giant rubber duck, whirlpool geyser
  ['crew', 80, 92, inFor(6.52, 86, 80), { hits: [86, 88.7] }],
  // Two ultimates, each with room for its payoff
  ['u-momo', 92, 99, 0.88, {}],
  ['u-hana', 99, 108, inFor(4.6, 106, 99), { hits: [106] }],
  // Match point: 4:4, giant Mocha wins it with Milky, Maodie, Coco and Maki looking on
  ['finale', 108, WIN, inFor(4.58, 112, 108), { hits: [112] }],
  ['win', WIN, FIN, 0.6, {}],
].map(([id, from, to, inn, o]) => ({ id, from, to, in: inn, rate: 1, hits: o.hits ?? [] }));

export const ULTS = [
  { cat: 'momo', name: 'ROOMBA RIDE', from: 92, to: 98.6, team: 0 },
  { cat: 'hana', name: 'LASER POINTER', from: 99, to: 105.4, team: 0 },
];

// Captions. style: doc (serif, calm) | shout (big comic) | burst (comic-book impact star)
export const CAPTIONS = [
  { t: 'Cats are gentle, peaceful creatures.', from: -5.6, to: 0, style: 'doc' },
  { t: 'NOPE.', from: 0.12, to: 3.8, style: 'shout', size: 230, y: 965, hot: true },
  { t: 'PILLOW|FIGHTS.', from: 4, to: 8, style: 'shout' },
  { t: 'SNOWBALL|FIGHTS.', from: 8, to: 12, style: 'shout' },
  { t: 'WATER GUN|FIGHTS.', from: 12, to: 16, style: 'shout' },
  { t: 'PLATE|FIGHTS.', from: 16, to: 20, style: 'shout' },
  { t: 'GRAB A CONTROLLER.', from: 24.6, to: 27.7, style: 'shout', size: 122, y: 745 },
  { t: 'OR JUST YOUR PHONE.', from: 27.9, to: 31.4, style: 'shout', size: 122, y: 745, hot: true },
  { t: 'LAST TEAM STANDING WINS.', from: 32.7, to: 36, style: 'shout', size: 118, y: 1045, hot: true },
  { t: 'Dinner is served.', from: 36.2, to: 38.7, style: 'doc', x: 1330, y: 950 },
  { t: 'ONE DISTRACTS.', from: 39, to: 42.3, style: 'shout', size: 132, x: 1370, y: 1010 },
  { t: 'ONE DINES.', from: 44, to: 47.8, style: 'shout', size: 150, y: 1010, hot: true },
  { t: 'Friendships will be tested.', from: 48.2, to: 51.8, style: 'doc', shade: true, y: 1000 },
  { t: 'PAN!', from: 52, to: 54, style: 'burst', x: 1180, y: 250 },
  { t: 'SLAM SEESAW.', from: 54.2, to: 56.4, style: 'shout', hot: true },
  { t: 'Majestic.', from: 57.2, to: 60, style: 'doc', x: 1290, y: 900 },
  { t: 'BONK!', from: 62, to: 64, style: 'burst', x: 1000, y: 280 },
  { t: '3 VS 3.|ZERO MANNERS.', from: 64.3, to: 67.6, style: 'shout', size: 128, y: 905 },
  { t: 'OUCH!', from: 69, to: 71.6, style: 'burst', x: 400, y: 260 },
  { t: 'ONE LICKS.', from: 72.2, to: 75.6, style: 'shout' },
  { t: 'ONE GUARDS.', from: 76, to: 80, style: 'shout', hot: true },
  { t: 'ONE PADDLES.', from: 80.2, to: 82.6, style: 'shout', size: 132, x: 1440, y: 1010 },
  { t: 'ONE SHOOTS.', from: 82.7, to: 85.6, style: 'shout', size: 132, x: 470, y: 1010, hot: true },
  { t: 'Cats hate water.', from: 89, to: 92, style: 'doc', x: 960, y: 1000, shade: true },
  { t: '10 CATS.|10 RIDICULOUS ULTIMATES.', from: 92.3, to: 95.8, style: 'shout', size: 104, y: 235 },
  { t: 'BONK!', from: 106, to: 108, style: 'burst', x: 900, y: 300 },
  { t: 'MATCH POINT.', from: 108.2, to: 111.8, style: 'shout', hot: true, x: 1190, y: 1010, size: 150 },
  { t: 'REMATCH?', from: WIN + 4.2, to: FIN, style: 'shout', hot: true, x: 465, y: 1048, size: 112 },
];

export const MAP_TAGS = [];

/** Diagonal paint wipes on chapter changes. */
export const WIPES = [20, 24, 36, 54, 80, 92, 108];

/** Music bed: [track, film beat in, film beat out, track beat in, gain, tail s]. Every map tune runs at 128 BPM, so each map brings its own on the beat. */
export const MUSIC = [
  ['menu', -6, 0, 2, 0.85, 0.01],
  ['kitchen-intense', 0, 24, 0, 0.8, 0.25],
  ['menu', 24, 36, 8, 0.9, 0.05],
  ['kitchen-intense', 36, 56, 0, 0.8, 0.25],
  ['treehouse-intense', 56, 64, 0, 0.78, 0.15], // starts on the seesaw slam
  ['backyard-intense', 64, 72, 0, 0.8, 0.1],
  ['backyard', 72, 80, 0, 0.8, 0.05],
  ['waterpark-intense', 80, 92, 0, 0.84, 0.05],
  ['kitchen-intense', 92, 115, 84, 0.82, 0.2], // its last mambo hit is the winning KO
];
