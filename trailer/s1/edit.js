// Picture for the qualifier promo: draws finished-film frame n on a 1920x1080 canvas.
// Rankings, names and pairings come straight from the website's data (window.__S1, set by render.mjs).
import { BEAT, BRACKET, CAPTIONS, CARDS, CLIPS, COVER, COVER_FRAMES, FINISH, FPS, KO, RANK, TAGS, WIPES, beatOf } from '/timeline.mjs';
const c = document.getElementById('c'), g = c.getContext('2d', { alpha: false });
const W = 1920, H = 1080, { standings, games, quarterfinals } = window.__S1;
const INK = '#2b1420', CREAM = '#fff4de', HOT = '#ffd166', ORANGE = '#ff8c42', RED = '#ef4056', PLUM = '#3d2140';
const FAM = { gpt: '#34c79a', claude: '#ff9a4d', gemini: '#6cb0ff', deepseek: '#b694ff' };
const BRAND = { gpt: 'openai', claude: 'claude', gemini: 'gemini', deepseek: 'deepseek' };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, u) => a + (b - a) * u;
const easeOut = (u) => 1 - (1 - clamp(u)) ** 3;
const back = (u) => { u = clamp(u); const s = 2.2; return 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2; };
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** Progress of something that starts on beat `from` and takes `sec` seconds. */
const since = (b, from, sec) => clamp(((b - from) * BEAT) / sec);

const img = {};
const load = async (k, src) => { const i = new Image(); i.src = src; await i.decode(); img[k] = i; };
await Promise.all([
  load('logo', '/ui/logo.webp'), load('art', '/ui/title-keyart.webp'), load('wall', '/ui/cat-wall.webp'), load('shelf', '/ui/shelf.webp'),
  ...Object.values(BRAND).map((k) => load(k, `/ui/brands/${k}.svg`)),
  ...['Lilita', 'Titan'].map((f) => document.fonts.load(`80px ${f}`, 'ABC abc 123')),
]);

const meta = window.__META, cache = new Map();
async function frame(id, t) {
  const m = meta[id], n = clamp(Math.round(t * FPS), 0, m.frames - 1), key = id + n;
  if (!cache.has(key)) {
    const i = new Image(); i.src = `/clips/${id}/f${String(n).padStart(5, '0')}.jpg`; await i.decode();
    cache.set(key, i); if (cache.size > 24) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

// ---- drawing helpers -----------------------------------------------------------------------------
const grad = (y0, y1, ...cs) => { const q = g.createLinearGradient(0, y0, 0, y1); cs.forEach((k, i) => q.addColorStop(i / (cs.length - 1), k)); return q; };
const gold = (size) => grad(-size * 0.8, size * 0.1, '#ffe680', HOT, ORANGE);
const set = (size, align = 'center', font = 'Lilita') => { g.font = `${size}px ${font}`; g.textAlign = align; g.textBaseline = 'alphabetic'; };
const text = (t, x, y, size, col, align) => { set(size, align); g.fillStyle = col; g.fillText(t, x, y); };
function outlined(t, x, y, size, { font = 'Lilita', fill = CREAM, sw = 0.2, shadow = 0.07, align = 'center' } = {}) {
  set(size, align, font); g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = size * sw;
  g.strokeText(t, x, y + size * shadow); g.strokeText(t, x, y); g.fillStyle = fill; g.fillText(t, x, y);
}
/** Draws `fn` around (x, y), popping in from beat `from`. */
function pop(b, from, x, y, fn, { sec = 0.24, big = 1.7, rot = 0 } = {}) {
  if (b < from) return; const u = since(b, from, sec), s = lerp(big, 1, back(u));
  g.save(); g.globalAlpha *= clamp(u * 3); g.translate(x, y); g.rotate(rot); g.scale(s, s); fn(); g.restore();
}
function pill(t, x, y, size, col, { ink = CREAM, edge = true } = {}) {
  set(size); const w = g.measureText(t).width + size * 0.95, h = size * 1.38, o = edge ? size * 0.12 : 0;
  g.fillStyle = INK; g.beginPath(); g.roundRect(x - w / 2 - o, y - h / 2 - o, w + 2 * o, h + 2 * o, h / 2 + o); g.fill();
  g.fillStyle = col; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fill(); text(t, x, y + size * 0.35, size, ink);
}
function disc(family, x, y, r) {
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = INK; g.fill(); g.beginPath(); g.arc(x, y, r * 0.92, 0, 7); g.fillStyle = '#fffaf0'; g.fill();
  const s = r * 1.12; g.drawImage(img[BRAND[family]], x - s / 2, y - s / 2, s, s);
}
function logo(cx, cy, w) { const h = (w * img.logo.height) / img.logo.width; g.save(); g.shadowColor = 'rgba(30,8,24,.55)'; g.shadowBlur = 40; g.shadowOffsetY = 14; g.drawImage(img.logo, cx - w / 2, cy - h / 2, w, h); g.restore(); }
function wall(t, dark = 0.35) {
  g.fillStyle = '#5f3b60'; g.fillRect(0, 0, W, H);
  const i = img.wall, s = Math.max(W / i.width, H / i.height) * (1.04 + t * 0.0006); g.drawImage(i, (W - i.width * s) / 2, 0, i.width * s, i.height * s);
  const v = g.createRadialGradient(960, 480, 300, 960, 540, 1250); v.addColorStop(0, `rgba(47,21,48,${dark * 0.5})`); v.addColorStop(1, `rgba(35,12,36,${Math.min(0.85, dark + 0.35)})`); g.fillStyle = v; g.fillRect(0, 0, W, H);
}

// ---- captions --------------------------------------------------------------------------------------
function shout(k, b) {
  const lines = k.t.split('|'), size = k.size ?? 150, y0 = k.y ?? 1010 - (lines.length - 1) * size * 0.98;
  lines.forEach((l, i) => {
    const u = ((b - k.from - i * 0.5) * BEAT) / 0.2; if (u <= 0) return;
    const out = clamp(((k.to - b) * BEAT) / 0.08), s = lerp(1.9, 1, back(u)) * lerp(0.8, 1, out);
    g.save(); g.globalAlpha = clamp(u * 3) * out; g.translate(k.x ?? 960, y0 + i * size * 0.98 - size * 0.35); g.rotate((i ? 1 : -1) * 0.022); g.scale(s, s);
    outlined(l, 0, size * 0.35, size, { fill: k.hot || i === 1 ? grad(-size * 0.4, size * 0.4, '#ffe680', HOT, ORANGE) : CREAM }); g.restore();
  });
}
function burst(k, b) {
  const u = since(b, k.from, 0.16), out = clamp(((k.to - b) * BEAT) / 0.1), s = lerp(0.2, 1, back(u)) * lerp(0.6, 1, out), size = 128;
  g.save(); g.globalAlpha = out; g.translate(k.x, k.y); g.rotate(-0.07); g.scale(s, s); set(size, 'center', 'Titan');
  const w = g.measureText(k.t).width, star = (m, col) => { g.beginPath(); for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, r = (i % 2 ? 0.76 : 1 + rnd(i) * 0.14) * m; g.lineTo(Math.cos(a) * (w * 0.5 + 150) * r, Math.sin(a) * 168 * r); } g.closePath(); g.fillStyle = col; g.fill(); };
  star(1.09, INK); star(1, HOT); star(0.86, '#fff3c4'); outlined(k.t, 0, size * 0.36, size, { font: 'Titan', fill: RED, sw: 0.13, shadow: 0.05 }); g.restore();
}
function tag(k, b) {
  const u = easeOut(since(b, k.from + 0.4, 0.3)); g.save(); g.globalAlpha = u; set(30, 'left'); const w = g.measureText(k.t).width + 74, x = lerp(-w, 30, u), y = 214;
  g.fillStyle = 'rgba(43,20,32,.86)'; g.beginPath(); g.roundRect(x, y - 27, w, 54, 27); g.fill();
  g.beginPath(); g.arc(x + 29, y, 9, 0, 7); g.fillStyle = Math.floor(b) % 2 ? '#ff5964' : '#ff9aa0'; g.fill(); text(k.t, x + 52, y + 11, 30, CREAM, 'left'); g.restore();
}
/** Match clock counting down to the 90 s limit. The recording ends on the winning KO, so it stops there. */
function countdown(b) {
  const clip = CLIPS.find((k) => k.id === 'buzzer'); if (b < clip.from + 1 || b >= clip.to) return;
  const left = 5 - Math.min(clip.in + (b - clip.from) * BEAT, KO.buzzer[0] + 0.02), stop = b >= beatOf('buzzer', KO.buzzer[0]), tick = stop ? 0 : Math.max(0, 1 - ((5 - left) % 1) * 4);
  pop(b, clip.from + 1, 1560, 330, () => { g.scale(1 + tick * 0.12, 1 + tick * 0.12); outlined(`${left.toFixed(1)}s LEFT`, 0, 0, 118, { fill: left < 2 ? '#ff6b6b' : CREAM }); });
}

// ---- cards -----------------------------------------------------------------------------------------
function titleCard(b, t) {
  wall(t, 0.3); const f = CARDS.title[0];
  pop(b, f, 960, 236, () => logo(0, 0, 660), { big: 2.6, sec: 0.3 });
  pop(b, f + 1, 960, 610, () => outlined('AI TOURNAMENT', 0, 0, 176, { fill: gold(176) }), { rot: -0.012 });
  pop(b, f + 2, 960, 704, () => pill('SEASON 1  •  3 VS 3', 0, 0, 58, RED));
  // Alphabetical, so this card doesn't give the ranking away
  [...standings].sort((p, q) => p.id.localeCompare(q.id)).forEach((e, i) => { const x = 960 + (i - 4.5) * 172, from = f + 2.5 + i * 0.15; pop(b, from, x, 900 - Math.abs(Math.sin((b + i * 0.25) * Math.PI)) * 14, () => { disc(e.family, 0, 0, 66); text(e.shortName, 0, 112, 31, CREAM); }, { big: 0.2 }); });
}
/** The website's scratching posts: number 10 first, number 1 last. Post height is the win rate. */
function ranking(b, t) {
  wall(t, 0.3);
  const lane = 178, floor = 912, tall = 610, done = b >= RANK.top;
  g.drawImage(img.shelf, 22, floor - 10, W - 44, 128);
  pop(b, CARDS.ranking[0] + 0.3, 78, 150, () => { outlined('QUALIFIER', 0, 0, 122, { align: 'left' }); g.translate(0, 116); outlined('RANKING', 0, 0, 122, { align: 'left', fill: gold(122) }); });
  if (b >= RANK.first) { g.save(); g.globalAlpha = since(b, CARDS.ranking[0] + 1.3, 0.3); text('Win rate over 2,160 matches each', 82, 326, 40, CREAM, 'left'); g.restore(); }
  standings.forEach((e, i) => {
    const place = i + 1, from = place === 1 ? RANK.top : RANK.first + 10 - place, x = 960 + (4.5 - i) * lane; if (b < from) return;
    const rate = e.wins / games, grow = back(since(b, from, place === 1 ? 0.5 : 0.34)), h = Math.max(4, rate * tall * grow), y = floor - h, out = place > 8 ? since(b, RANK.cut, 0.3) : 0, r = place === 1 ? 74 : 62;
    g.save(); g.globalAlpha = 1 - out * 0.45;
    // Sisal rope post
    g.save(); g.beginPath(); g.roundRect(x - 27, y, 54, h + 2, [5, 5, 0, 0]); g.clip(); g.fillStyle = '#dcb681'; g.fillRect(x - 27, y, 54, h + 2);
    g.strokeStyle = '#a87a48'; g.lineWidth = 2.4; for (let q = floor + 8; q > y - 8; q -= 9) { g.beginPath(); g.moveTo(x - 28, q); g.lineTo(x + 28, q - 4); g.stroke(); }
    const sh = g.createLinearGradient(x - 27, 0, x + 27, 0); sh.addColorStop(0, 'rgba(47,21,48,.6)'); sh.addColorStop(0.42, 'rgba(255,244,222,.2)'); sh.addColorStop(1, 'rgba(47,21,48,.62)'); g.fillStyle = sh; g.fillRect(x - 27, y, 54, h + 2); g.restore();
    const hop = done && place === 1 ? Math.abs(Math.sin((b - RANK.top) * Math.PI)) * 12 : 0;
    disc(e.family, x, y - 34 - r - hop, r);
    const label = `${(100 * rate * clamp(grow)).toFixed(1)}%`, bw = place === 1 ? 150 : 128, bh = place === 1 ? 60 : 52;
    g.fillStyle = INK; g.beginPath(); g.roundRect(x - bw / 2 - 4, y - 50, bw + 8, bh + 8, 16); g.fill(); g.fillStyle = FAM[e.family]; g.beginPath(); g.roundRect(x - bw / 2, y - 46, bw, bh, 13); g.fill(); text(label, x, y - 46 + bh * 0.72, place === 1 ? 45 : 38, INK);
    // Name on the board
    if (place === 1) { g.fillStyle = HOT; g.beginPath(); g.roundRect(x - 86, floor + 13, 172, 88, 12); g.fill(); }
    text(`#${place}`, x, floor + 53, 40, place === 1 ? INK : HOT); text(e.shortName, x, floor + 90, 32, place === 1 ? INK : '#ffe9c6'); g.restore();
  });
  // The cut: numbers 9 and 10 go home, everyone else plays on
  if (b >= RANK.cut) {
    const x = 960 + (4.5 - 7.5) * lane, u = easeOut(since(b, RANK.cut, 0.3)); g.save(); g.setLineDash([16, 12]); g.lineWidth = 7; g.strokeStyle = ORANGE; g.beginPath(); g.moveTo(x, floor); g.lineTo(x, floor - 430 * u); g.stroke(); g.restore();
    pop(b, RANK.cut, x - lane, floor - 412, () => pill('OUT', 0, 0, 44, RED));
    pop(b, RANK.cut + 1, 985, 240, () => outlined('TOP 8 MOVE ON', 0, 0, 92, { fill: gold(84) }), { rot: -0.02 });
  }
}
function bracket(b, t) {
  wall(t, 0.75); const byId = Object.fromEntries(standings.map((e, i) => [e.id, { ...e, seed: i + 1 }])), soon = b >= BRACKET.soon;
  pop(b, CARDS.bracket[0] + 0.3, 960, 142, () => outlined('NEXT: THE KNOCKOUTS', 0, 0, 124), { rot: -0.008 });
  const cw = 430, ch = 108, top = 232, gap = 338, seat = (e, x, y) => { g.fillStyle = '#6d4570'; g.beginPath(); g.roundRect(x, y, cw, ch, 18); g.fill(); disc(e.family, x + 62, y + ch / 2, 41); text(e.shortName, x + 122, y + 53, 46, CREAM, 'left'); text(`Seed ${e.seed}`, x + 122, y + 88, 30, '#dcc4dd', 'left'); };
  const line = (pts, u) => { g.save(); g.globalAlpha = u; g.strokeStyle = '#a987ac'; g.lineWidth = 6; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore(); };
  quarterfinals.forEach((q, i) => {
    const right = i > 1, y = top + (i % 2) * gap, x = right ? W - 70 - cw : 70, from = BRACKET.pairs + i, u = easeOut(since(b, from, 0.3)); if (b < from) return;
    g.save(); g.globalAlpha = clamp(u * 2); g.translate(lerp(right ? 500 : -500, 0, u), 0); seat(byId[q.idA], x, y); seat(byId[q.idB], x, y + ch + 34);
    pill('VS', x + cw - 62, y + ch + 17, 38, RED); g.restore();
  });
  const u = since(b, BRACKET.crown - 0.6, 0.4), mid = [top + ch + 17, top + gap + ch + 17], cy = (mid[0] + mid[1]) / 2;
  for (const s of [-1, 1]) { const X = (x) => 960 + s * x; for (const m of mid) line([[X(460), m], [X(345), m], [X(345), cy], [X(200), cy]], u); }
  pop(b, BRACKET.crown, 960, cy, () => {
    g.beginPath(); g.arc(0, 0, 150, 0, 7); g.fillStyle = PLUM; g.fill(); g.save(); g.rotate(t * 0.5); g.setLineDash([26, 17]); g.lineWidth = 10; g.strokeStyle = HOT; g.beginPath(); g.arc(0, 0, 150, 0, 7); g.stroke(); g.restore();
    const s = 1 + 0.07 * Math.max(0, 1 - (b % 1) * 3); g.scale(s, s); outlined('?', 0, 74, 210, { fill: gold(210), sw: 0.12 });
  }, { big: 0.2 });
  if (soon) {
    pop(b, BRACKET.soon, 960, 924, () => { set(136); const w = g.measureText('COMING SOON').width + 90; g.fillStyle = INK; g.fillRect(-w / 2 - 10, -100, w + 20, 180); g.fillStyle = HOT; g.fillRect(-w / 2, -90, w, 160); text('COMING SOON', 0, 38, 136, INK); }, { big: 3.4, sec: 0.2, rot: -0.035 });
    pop(b, BRACKET.soon + 2, 960, 1052, () => outlined('8 AIs. 1 CROWN.', 0, 0, 72));
  }
}
function endCard(b, t) {
  const f = CARDS.end[0], k = (b - f) * BEAT, a = img.art, w = W * 1.02 * (1 + k * 0.008), h = (w * a.height) / a.width, y = 196 - (h - 1080) * 0.4, x = (W - w) / 2;
  g.save(); g.translate(0, 2 * y + 2); g.scale(1, -1); g.drawImage(a, x, y, w, h); g.restore(); g.drawImage(a, x, y, w, h);
  g.fillStyle = grad(0, 520, 'rgba(38,14,30,.8)', 'rgba(38,14,30,0)'); g.fillRect(0, 0, W, 520); g.fillStyle = grad(600, 1080, 'rgba(30,10,24,0)', 'rgba(30,10,24,.8)', 'rgba(30,10,24,.95)'); g.fillRect(0, 600, W, 480);
  pop(b, f, 960, 200, () => logo(0, 0, 620), { big: 2.6, sec: 0.3 });
  pop(b, FINISH.line1, 960, 806, () => outlined('WHICH AI TAKES THE CROWN?', 0, 0, 116), { rot: -0.008 });
  const beat = 1 + 0.035 * Math.max(0, 1 - (b % 1) * 3);
  pop(b, FINISH.line2, 960, 902, () => { g.scale(beat, beat); pill('FOLLOW TO FIND OUT', 0, 0, 80, RED); });
  pop(b, FINISH.url, 960, 1036, () => outlined('PLAY IT YOURSELF:  KITTYBRAWL.COM', 0, 0, 52, { fill: HOT }));
}
function wipe(b) {
  for (const w of WIPES) {
    const u = ((b - w) * BEAT) / 0.2 + 0.5; if (u <= 0 || u >= 1) continue;
    [[INK, 0], [HOT, 0.06], [ORANGE, 0.12]].forEach(([col, lag]) => { const x = lerp(-2900, 2500, clamp((u - lag) / 0.88)); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 2100, 0); g.lineTo(x + 1700, H); g.lineTo(x - 400, H); g.closePath(); g.fillStyle = col; g.fill(); });
  }
}
/** Cover picture, also the film's first COVER_FRAMES frames. Kept inside the middle 4:3 so cropped thumbnails still read. */
function cover() {
  const a = img.art, k = a.width / 1200, sx = 232 * k, sy = 22 * k, sw = 920 * k; g.drawImage(a, sx, sy, sw, (sw * H) / W, 0, 0, W, H);
  // Light bursting out from between the two leaping cats
  const cx = 850, cy = 560; g.save(); g.globalCompositeOperation = 'screen'; g.translate(cx, cy);
  for (let i = 0; i < 26; i++) { const q = (i / 26) * Math.PI * 2 + rnd(i) * 0.1, w = 0.018 + rnd(i + 9) * 0.03, r = 210 + rnd(i + 40) * 130; g.fillStyle = `rgba(255,196,110,${0.1 + rnd(i + 70) * 0.13})`; g.beginPath(); g.moveTo(Math.cos(q) * r, Math.sin(q) * r); g.lineTo(Math.cos(q - w) * 1500, Math.sin(q - w) * 1500); g.lineTo(Math.cos(q + w) * 1500, Math.sin(q + w) * 1500); g.fill(); }
  const l = g.createRadialGradient(0, 0, 0, 0, 0, 420); l.addColorStop(0, 'rgba(255,214,140,.5)'); l.addColorStop(1, 'rgba(255,170,90,0)'); g.fillStyle = l; g.fillRect(-420, -420, 840, 840); g.restore();
  g.fillStyle = grad(0, 420, 'rgba(47,16,48,.82)', 'rgba(47,16,48,0)'); g.fillRect(0, 0, W, 420); g.fillStyle = grad(640, 1080, 'rgba(47,16,48,0)', 'rgba(47,16,48,.9)'); g.fillRect(0, 640, W, 440);
  // Title: both lines shrink to fit the middle 4:3; the four labs' logos follow the first line
  const fit = (t, size, max) => { set(size); return Math.min(size, (size * max) / g.measureText(t).width); };
  const s1 = fit(COVER.top, 268, 760), s2 = fit(COVER.bottom, 268, 1400); set(s1); const w1 = g.measureText(COVER.top).width, x1 = 960 - (w1 + 690) / 2;
  g.save(); g.translate(x1, 196 + s1 * 0.36); g.rotate(-0.02); outlined(COVER.top, 0, 0, s1, { align: 'left', sw: 0.17 }); g.restore();
  ['gpt', 'claude', 'gemini', 'deepseek'].forEach((f, i) => disc(f, x1 + w1 + 128 + i * 162, 190 + (i % 2) * 12, 74));
  g.save(); g.translate(960, 840 + s2 * 0.36); g.rotate(-0.02); outlined(COVER.bottom, 0, 0, s2, { fill: gold(s2), sw: 0.17 }); g.restore();
  pill('AI TOURNAMENT: QUALIFIER RESULTS', 960, 1026, 52, RED);
}
window.__draw = async (n) => {
  if (n < COVER_FRAMES) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; cover(); return; }
  const t = n / FPS, b = t / BEAT + 1e-6, on = (k) => b >= k.from && b < k.to, card = Object.entries(CARDS).find(([, [i, o]]) => b >= i && b < o)?.[0];
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  const clip = CLIPS.find(on);
  if (clip) {
    const f = await frame(clip.id, clip.in + (b - clip.from) * BEAT);
    let z = 1, sx = 0, sy = 0, flash = 0;
    for (const h of clip.hits) { const d = (b - h) * BEAT; if (d >= 0 && d < 0.5) { const e = Math.exp(-d * 9); z += 0.06 * e; sx += Math.sin(d * 95) * 14 * e; sy += Math.cos(d * 83) * 10 * e; flash = Math.max(flash, 0.5 * (1 - d / 0.1)); } }
    g.save(); g.translate(W / 2 + sx, H / 2 + sy); g.scale(z, z); g.drawImage(f, -W / 2, -H / 2, W, H); g.restore();
    g.fillStyle = grad(700, 1080, 'rgba(35,12,36,0)', 'rgba(35,12,36,.5)'); g.fillRect(0, 700, W, 380); // keeps captions readable on snow and tiles
    if (flash > 0) { g.fillStyle = `rgba(255,250,235,${flash})`; g.fillRect(0, 0, W, H); }
  } else ({ title: titleCard, ranking, bracket, end: endCard })[card](b, t);
  countdown(b);
  for (const k of TAGS) if (on(k)) tag(k, b);
  for (const k of CAPTIONS) if (on(k)) (k.style === 'burst' ? burst : shout)(k, b);
  wipe(b);
};
window.__ready = true;
