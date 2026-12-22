// Picture compositor: draws finished-film frame n on a 1920x1080 canvas.
import { BEAT, CAPTIONS, CARDS, CLIPS, DROP, FPS, LOBBY, MAP_TAGS, ULTS, VBEAT, WIPES } from '/timeline.mjs';
const c = document.getElementById('c'), g = c.getContext('2d', { alpha: false });
const W = 1920, H = 1080;
const CATS = ['milky', 'maki', 'maodie', 'mocha', 'hana', 'coco', 'pico', 'didi', 'yolo', 'momo'];
const INK = '#2b1420', CREAM = '#fff8e7', HOT = '#ffc83d', ORANGE = '#ff7a2f', RED = '#ef4056', BLUE = '#3b82f6';
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, u) => a + (b - a) * u;
const easeOut = (u) => 1 - (1 - clamp(u)) ** 3;
const back = (u) => { u = clamp(u); const s = 2.2; return 1 + (s + 1) * (u - 1) ** 3 + s * (u - 1) ** 2; };
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const img = {};
const load = async (k, src) => { const i = new Image(); i.src = src; await i.decode(); img[k] = i; };
await Promise.all([
  ...CATS.map((k) => load(k, `/models/${k}-portrait.webp`)), load('logo', '/ui/logo.webp'), load('art', '/ui/title-keyart.webp'), load('phone', '/phone.png'),
  ...['Lilita', 'Titan', 'Play'].map((f) => document.fonts.load(`${f === 'Play' ? 'italic ' : ''}80px ${f}`, 'ABC abc')),
]);
// Tight alpha bounds for portraits, so the cats line up.
const box = {};
for (const k of CATS) {
  const i = img[k], s = 160 / i.width, t = document.createElement('canvas'); t.width = 160; t.height = Math.round(i.height * s);
  const q = t.getContext('2d'); q.drawImage(i, 0, 0, t.width, t.height); const d = q.getImageData(0, 0, t.width, t.height).data;
  let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
  for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) if (d[(y * t.width + x) * 4 + 3] > 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  box[k] = [x0 / s, y0 / s, (x1 - x0 + 1) / s, (y1 - y0 + 1) / s];
}
const cat = (k, cx, base, h) => { const [x, y, w, hh] = box[k], s = h / hh; g.drawImage(img[k], x, y, w, hh, cx - (w * s) / 2, base - h, w * s, h); };

const meta = window.__META; // clip id -> { from, frames }
const cache = new Map();
async function frame(id, t) {
  const m = meta[id], n = clamp(Math.round((t - m.from) * FPS), 0, m.frames - 1), key = id + n;
  if (!cache.has(key)) {
    const i = new Image(); i.src = `/clips/${id}/f${String(n).padStart(5, '0')}.jpg`; await i.decode();
    cache.set(key, i); if (cache.size > 24) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

// ---- text ------------------------------------------------------------------------------------
function outlined(t, x, y, size, { font = 'Lilita', fill = CREAM, stroke = INK, sw = 0.2, shadow = 0.07, spacing = 0 } = {}) {
  g.font = `${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.letterSpacing = `${spacing}px`;
  g.strokeStyle = stroke; g.lineWidth = size * sw; g.strokeText(t, x, y + size * shadow); g.strokeText(t, x, y);
  g.fillStyle = fill; g.fillText(t, x, y); g.letterSpacing = '0px';
}
function grad(y0, y1, ...cs) { const q = g.createLinearGradient(0, y0, 0, y1); cs.forEach((k, i) => q.addColorStop(i / (cs.length - 1), k)); return q; }
/** Two-line captions put the second line on its own pop, half a beat later. */
function shout(cap, b) {
  const lines = cap.t.split('|'), size = cap.size ?? (lines.length > 1 ? 150 : 170), cx = cap.x ?? 960, y0 = cap.y ?? (lines.length > 1 ? 850 : 960);
  lines.forEach((l, i) => {
    const t0 = cap.from + i * 0.5, u = (b - t0) * BEAT / 0.2; if (u <= 0) return;
    const out = clamp((cap.to - b) * BEAT / 0.08), s = lerp(1.9, 1, back(u)) * lerp(0.8, 1, out), a = clamp(u * 3) * out;
    const hot = cap.hot || (lines.length > 1 && i === 1);
    g.save(); g.globalAlpha = a; g.translate(cx, y0 + i * size * 0.98 - size * 0.35); g.rotate(((i ? 1 : -1) * 2 * Math.PI) / 180); g.scale(s, s);
    outlined(l, 0, size * 0.35, size, { fill: hot ? grad(-size * 0.4, size * 0.4, '#ffe680', HOT, ORANGE) : CREAM });
    g.restore();
  });
}
function doc(cap, b, t) {
  const a = clamp((b - cap.from) * BEAT / 0.45) * (cap.to === 0 ? 1 : clamp((cap.to - b) * BEAT / 0.2));
  const x = cap.x ?? 960, y = cap.y ?? 930;
  if (cap.shade) { const q = g.createLinearGradient(0, 700, 0, 1080); q.addColorStop(0, 'rgba(20,14,10,0)'); q.addColorStop(1, `rgba(20,14,10,${0.6 * a})`); g.fillStyle = q; g.fillRect(0, 700, W, 380); }
  g.save(); g.globalAlpha = a; g.font = 'italic 78px Play'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.shadowColor = 'rgba(20,12,16,.85)'; g.shadowBlur = 22; g.fillStyle = '#fffdf5'; g.fillText(cap.t, x, y); g.fillText(cap.t, x, y); g.restore();
}
/** The opening caption gets knocked apart, letter by letter, by the can. */
function shatter(cap, b) {
  const dt = b * BEAT; if (dt < 0 || dt > 1.1) return;
  g.save(); g.font = 'italic 78px Play'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  let x = 960 - g.measureText(cap.t).width / 2;
  [...cap.t].forEach((ch, i) => {
    const w = g.measureText(ch).width, dx = (x + w / 2 - 960) / 960;
    const vx = dx * 1500 + (rnd(i) - 0.5) * 700, vy = -900 - rnd(i + 50) * 900, r = (rnd(i + 99) - 0.5) * 16;
    g.save(); g.globalAlpha = clamp(1.5 - dt * 1.6); g.translate(x + w / 2 + vx * dt, 905 + vy * dt + 2600 * dt * dt); g.rotate(r * dt);
    g.shadowColor = 'rgba(20,12,16,.8)'; g.shadowBlur = 14; g.fillStyle = '#fffdf5'; g.fillText(ch, -w / 2, 25); g.restore(); x += w;
  });
  g.restore();
}
function burst(cap, b) {
  const u = (b - cap.from) * BEAT / 0.16, out = clamp((cap.to - b) * BEAT / 0.1); if (u <= 0) return;
  const s = lerp(0.2, 1, back(u)) * lerp(0.6, 1, out), size = 130;
  g.save(); g.globalAlpha = out; g.translate(cap.x, cap.y); g.rotate((-9 * Math.PI) / 180); g.scale(s, s);
  g.font = `${size}px Titan`; const w = g.measureText(cap.t).width, n = 18;
  const star = (k) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, r = (i % 2 ? 0.74 : 1 + rnd(i) * 0.16) * k; g.lineTo(Math.cos(a) * (w * 0.5 + 105) * r, Math.sin(a) * 165 * r); } g.closePath(); };
  star(1.1); g.fillStyle = INK; g.fill(); star(1); g.fillStyle = HOT; g.fill(); star(0.84); g.fillStyle = '#fff3c4'; g.fill();
  outlined(cap.t, 0, size * 0.36, size, { font: 'Titan', fill: RED, sw: 0.13, shadow: 0.05 });
  g.restore();
}
function ribbon(x, y, w, h, col, skew = 26) { g.beginPath(); g.moveTo(x + skew, y); g.lineTo(x + w + skew, y); g.lineTo(x + w - skew * 0, y + h); g.lineTo(x, y + h); g.closePath(); g.fillStyle = col; g.fill(); }
function mapTag(tag, b) {
  const u = easeOut((b - tag.from) * BEAT / 0.28), o = clamp((tag.to - b) * BEAT / 0.12); if (b < tag.from || b >= tag.to) return;
  g.save(); g.globalAlpha = o; g.font = '92px Lilita'; const w = g.measureText(tag.t).width + 130; g.translate(lerp(-w - 80, 0, u), 0);
  ribbon(-40, 872, w + 48, 128, INK); ribbon(-40, 862, w + 34, 122, ORANGE);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = INK; g.fillText(tag.t, 54, 958); g.fillStyle = CREAM; g.fillText(tag.t, 50, 953); g.restore();
}
function ultTag(u, b) {
  if (b < u.from || b >= u.to) return;
  const k = easeOut((b - u.from) * BEAT / 0.25) - clamp(1 - (u.to - b) * BEAT / 0.18) ** 2, col = u.team ? BLUE : RED;
  g.save(); g.translate(lerp(-1100, 0, k), 0);
  g.font = '104px Lilita'; const w = g.measureText(u.name).width;
  ribbon(150, 888, w + 270, 136, INK); ribbon(150, 878, w + 258, 130, col);
  g.beginPath(); g.arc(170, 930, 122, 0, 7); g.fillStyle = INK; g.fill();
  g.beginPath(); g.arc(170, 930, 110, 0, 7); g.fillStyle = CREAM; g.fill();
  g.save(); g.beginPath(); g.rect(40, 600, 260, 330); g.arc(170, 930, 110, 0, Math.PI); g.clip(); cat(u.cat, 170, 1052, 285); g.restore();
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.font = '104px Lilita'; g.fillStyle = INK; g.fillText(u.name, 314, 984); g.fillStyle = CREAM; g.fillText(u.name, 310, 979);
  g.font = '46px Lilita'; g.lineJoin = 'round'; g.strokeStyle = INK; g.lineWidth = 13; const who = u.cat.toUpperCase(); g.strokeText(who, 318, 866); g.fillStyle = HOT; g.fillText(who, 318, 866);
  g.restore();
}
// ---- graphic backgrounds ------------------------------------------------------------------------
function rays(t, a, b2, cx = 960, cy = 560) {
  g.fillStyle = a; g.fillRect(0, 0, W, H); g.save(); g.translate(cx, cy); g.rotate(t * 0.22); g.fillStyle = b2;
  for (let i = 0; i < 14; i++) { const q = (i / 14) * Math.PI * 2; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 1700, q, q + Math.PI / 14); g.closePath(); g.fill(); }
  g.restore(); const v = g.createRadialGradient(cx, cy, 200, cx, cy, 1200); v.addColorStop(0, 'rgba(255,255,255,.22)'); v.addColorStop(1, 'rgba(60,10,20,.28)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
}
function logo(cx, cy, w, s = 1) { const i = img.logo, h = (w * i.height) / i.width; g.save(); g.translate(cx, cy); g.scale(s, s); g.shadowColor = 'rgba(40,10,10,.55)'; g.shadowBlur = 40; g.shadowOffsetY = 14; g.drawImage(i, -w / 2, -h / 2, w, h); g.restore(); }
function logoCard(b, t) {
  rays(t, '#ff8a3c', '#ffa04f');
  const k = (b - CARDS.logo[0]) * BEAT;
  // Cats shove in from below and the sides.
  const row = ['momo', 'hana', 'didi', 'milky', 'coco', 'maodie', 'pico', 'maki', 'yolo', 'mocha'];
  row.forEach((id, i) => { const u = back((k - 0.14 - Math.abs(i - 4.5) * 0.035) / 0.3), x = 110 + i * 189; cat(id, x, lerp(1500, 1108 + Math.abs(i - 4.5) * 7, u) - Math.abs(Math.sin(b * Math.PI + i)) * 12, 290 + (i % 2) * 20); });
  const s = k < 0.16 ? lerp(3.2, 0.92, easeOut(k / 0.16)) : 0.92 + 0.08 * back((k - 0.16) / 0.25); logo(960, 285, 830, s * (1 + 0.02 * Math.max(0, 1 - ((b % 1) * 3))));
  // What it is, in five words.
  const u = back((b - CARDS.logo[0] - 1) * BEAT / 0.22); if (b > CARDS.logo[0] + 1) { g.save(); g.translate(960, 660); g.rotate(-0.012); g.scale(lerp(1.7, 1, u), lerp(1.7, 1, u)); outlined('COUCH PARTY BRAWLER', 0, 0, 112); g.restore(); }
  const v = back((b - CARDS.logo[0] - 2) * BEAT / 0.22); if (b > CARDS.logo[0] + 2) pill('2–10 PLAYERS', 960, 742, 58, RED, { s: v });
}
/** A rounded label. */
function pill(t, x, y, size, col, { ink = CREAM, s = 1 } = {}) {
  g.save(); g.translate(x, y); g.scale(s, s); g.font = `${size}px Lilita`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const w = g.measureText(t).width + size * 0.9, h = size * 1.34, o = size * 0.13;
  const shape = (e) => { g.beginPath(); g.roundRect(-w / 2 - e, -h / 2 - e, w + e * 2, h + e * 2, h / 2 + e); g.fill(); };
  g.fillStyle = INK; shape(o); g.fillStyle = col; shape(0); g.fillStyle = ink; g.fillText(t, 0, size * 0.35); g.restore();
}
/** Six friends join on the telly, each with whatever they had lying around; then we dive into the screen. */
const SEAT = ['#ff5a5f', '#36a5ff', '#4ade80', '#ffd166', '#c084fc', '#ff9f43']; // the game's own P1-P6 colours
async function lobby(clip, b, t) {
  const q = b - clip.from + clip.in / BEAT, f = await frame('lobby', q * BEAT), dive = clamp((q - LOBBY.teams + 0.55) / 0.55) ** 2;
  if (dive >= 1) { g.drawImage(f, 0, 0, W, H); return; }
  rays(t, '#12a594', '#22b8a6', 960, 380);
  const k = back(q * BEAT / 0.3), tw = 1130, th = (tw * 9) / 16, x0 = 960 - tw / 2, y0 = 44;
  LOBBY.cast.forEach((c, i) => {
    const u = back((q - c.at + 0.45) * BEAT / 0.24); if (q < c.at - 0.45) return;
    const x = 175 + i * 314, hop = q > c.at ? Math.abs(Math.sin((q - c.at) * Math.PI)) * 14 : 0, r = Math.sin(b * Math.PI + i) * 0.05;
    if (c.dev === 'pad') pad(x, 868 - hop, 0.36 * u, r); else if (c.dev === 'keys') keys(x, 868 - hop, 0.46 * u, r, b); else phone(x, 868 - hop, 236 * u, r);
    pill(`P${i + 1}`, x, 1006, 50, SEAT[i], { ink: INK, s: u });
  });
  g.save(); g.translate(960, y0 + th / 2); g.scale(k, k); g.translate(-960, -(y0 + th / 2));
  const x = lerp(x0, 0, dive), y = lerp(y0, 0, dive), w = lerp(tw, W, dive), h = lerp(th, H, dive);
  g.fillStyle = INK; g.fillRect(960 - 200, y + h + 18, 400, 30); g.beginPath(); g.roundRect(x - 26, y - 26, w + 52, h + 52, 36); g.fill();
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, 14); g.clip(); g.drawImage(f, x, y, w, h); g.restore(); g.restore();
}
function pad(cx, cy, s, r) {
  g.save(); g.translate(cx, cy); g.rotate(r); g.scale(s, s);
  const body = (o) => { g.beginPath(); g.moveTo(-150, -100 - o); g.bezierCurveTo(-250 - o, -110 - o, -290 - o, 90, -262 - o, 168 + o); g.bezierCurveTo(-240, 222 + o, -176 + o, 200 + o, -120 + o, 110 + o); g.lineTo(120 - o, 110 + o); g.bezierCurveTo(176 - o, 200 + o, 240, 222 + o, 262 + o, 168 + o); g.bezierCurveTo(290 + o, 90, 250 + o, -110 - o, 150, -100 - o); g.closePath(); };
  body(14); g.fillStyle = INK; g.fill(); body(0); g.fillStyle = grad(-110, 200, '#ffffff', '#e7dfd2'); g.fill();
  const dot = (x, y, q, col) => { g.beginPath(); g.arc(x, y, q, 0, 7); g.fillStyle = col; g.fill(); };
  dot(-150, -18, 46, INK); dot(-150, -22, 34, '#5b4450'); dot(72, 52, 40, INK); dot(72, 48, 29, '#5b4450');
  g.fillStyle = INK; g.beginPath(); g.roundRect(-112, 34, 80, 26, 8); g.roundRect(-85, 7, 26, 80, 8); g.fill();
  dot(152, -62, 23, BLUE); dot(152, 22, 23, '#22b35e'); dot(110, -20, 23, '#8b5cf6'); dot(194, -20, 23, RED); g.restore();
}
function keys(cx, cy, s, r, b) {
  g.save(); g.translate(cx, cy); g.rotate(r); g.scale(s, s);
  [['W', 0, -62], ['A', -124, 62], ['S', 0, 62], ['D', 124, 62]].forEach(([k, x, y], i) => {
    const d = Math.floor(b * 4) % 4 === i ? 10 : 0; g.fillStyle = INK; g.beginPath(); g.roundRect(x - 64, y - 60, 128, 136, 26); g.fill(); g.fillStyle = '#d9cfc0'; g.beginPath(); g.roundRect(x - 54, y - 50, 108, 116, 18); g.fill();
    g.fillStyle = CREAM; g.beginPath(); g.roundRect(x - 54, y - 50 + d, 108, 98, 18); g.fill(); g.font = '72px Lilita'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = INK; g.fillText(k, x, y + 24 + d);
  }); g.restore();
}
function phone(cx, cy, w, r) {
  // The game's own phone controller page (status bar cropped off).
  const i = img.phone, sy = 92, sh = i.height - sy - 10, h = (w * sh) / i.width; g.save(); g.translate(cx, cy); g.rotate(r);
  g.fillStyle = INK; g.beginPath(); g.roundRect(-w / 2 - 30, -h / 2 - 22, w + 60, h + 44, 52); g.fill(); g.strokeStyle = '#8a6f7c'; g.lineWidth = 5; g.stroke();
  g.save(); g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 30); g.clip(); g.drawImage(i, 0, sy, i.width, sh, -w / 2, -h / 2, w, h); g.restore(); g.restore();
}
function endCard(b, t) {
  const k = (b - CARDS.end) * BEAT, z = 1 + k * 0.012, a = img.art;
  // Key art sits low so the logo has the wall to itself.
  const w = W * 1.02 * z, h = (w * a.height) / a.width, x = (W - w) / 2, y = 196 - (h - 1080) * 0.4;
  g.save(); g.translate(0, 2 * y + 2); g.scale(1, -1); g.drawImage(a, x, y, w, h); g.restore(); // mirrored upwards to fill the top
  g.drawImage(a, x, y, w, h);
  const top = g.createLinearGradient(0, 0, 0, 560); top.addColorStop(0, 'rgba(38,14,10,.72)'); top.addColorStop(1, 'rgba(38,14,10,0)'); g.fillStyle = top; g.fillRect(0, 0, W, 560);
  const bot = g.createLinearGradient(0, 690, 0, 1080); bot.addColorStop(0, 'rgba(30,10,14,0)'); bot.addColorStop(0.5, 'rgba(30,10,14,.62)'); bot.addColorStop(1, 'rgba(30,10,14,.92)'); g.fillStyle = bot; g.fillRect(0, 690, W, 390);
  const s = k < 0.16 ? lerp(3, 0.93, easeOut(k / 0.16)) : 0.93 + 0.07 * back((k - 0.16) / 0.3); logo(960, 238, 760, s);
  const line = (d, f) => { const u = (k - d) / 0.24; if (u > 0) f(back(u), clamp(u * 2)); };
  line(2 * VBEAT, (u, al) => { g.save(); g.globalAlpha = al; g.translate(560, 808); g.scale(lerp(1.7, 1, u), lerp(1.7, 1, u)); outlined('NINE LIVES.', 0, 0, 124); g.restore(); });
  line(3 * VBEAT, (u, al) => { g.save(); g.globalAlpha = al; g.translate(1322, 808); g.scale(lerp(1.7, 1, u), lerp(1.7, 1, u)); outlined('ZERO MERCY.', 0, 0, 124, { fill: grad(-95, 20, '#ffe680', HOT, ORANGE) }); g.restore(); });
  const fade = (d) => clamp((k - d) / 0.35);
  g.save(); g.globalAlpha = fade(4 * VBEAT); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = '44px Lilita'; g.letterSpacing = '3px'; g.fillStyle = CREAM; g.fillText('COUCH PARTY BRAWLER   •   RED VS BLUE   •   2–10 PLAYERS', 960, 880); g.letterSpacing = '0px'; g.restore();
  line(5 * VBEAT, (u) => pill('KITTYBRAWL.COM', 960, 958, 70, ORANGE, { s: u * (1 + 0.025 * Math.max(0, 1 - ((k / VBEAT) % 1) * 3)) }));
  g.save(); g.globalAlpha = fade(6 * VBEAT) * 0.92; g.textAlign = 'center'; g.font = 'italic 32px Play'; g.fillStyle = '#ffe9d6'; g.fillText('No cats were harmed. Several friendships were.', 960, 1052); g.restore();
}
function speedLines(alpha) {
  g.save(); g.translate(W / 2, H / 2); g.fillStyle = `rgba(255,248,225,${alpha})`;
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + rnd(i * 7) * 0.07, w = 0.012 + rnd(i + 19) * 0.014, r0 = 760 + rnd(i + 41) * 180;
    g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a - w) * 1450, Math.sin(a - w) * 1450); g.lineTo(Math.cos(a + w) * 1450, Math.sin(a + w) * 1450); g.closePath(); g.fill();
  }
  g.restore();
}
function wipe(b) {
  for (const w of WIPES) {
    const u = (b - w) * BEAT / 0.2 + 0.5; if (u <= 0 || u >= 1) continue; // straddles the cut
    [[INK, 0], [HOT, 0.06], [ORANGE, 0.12]].forEach(([col, lag]) => { const p = clamp((u - lag) / 0.88), x = lerp(-2900, 2500, p); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 2100, 0); g.lineTo(x + 1700, H); g.lineTo(x - 400, H); g.closePath(); g.fillStyle = col; g.fill(); });
  }
}
window.__draw = async (n) => {
  const t = n / FPS, b = (t - DROP) / BEAT + 1e-6;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  const clip = CLIPS.find((k) => b >= k.from && b < k.to);
  if (clip?.id === 'lobby') await lobby(clip, b, t);
  else if (clip) {
    const ct = clip.in + (b - clip.from) * BEAT * clip.rate, f = await frame(clip.id, ct);
    // Impact punch + shake on the marked hits, plus a light kick on every cut.
    let z = 1, sx = 0, sy = 0;
    for (const h of clip.hits) { const d = (b - h) * BEAT; if (d >= 0 && d < 0.5) { const e = Math.exp(-d * 9); z += 0.07 * e; sx += Math.sin(d * 95) * 16 * e; sy += Math.cos(d * 83) * 12 * e; } }
    const d0 = (b - clip.from) * BEAT; if (clip.from > 0) z += 0.035 * Math.exp(-d0 * 11);
    // The documentary opens on a close-up; the can snaps us out to the real game view.
    let py = 0; if (clip.id === 'open') { const e = b < 0 ? 1 : Math.exp(-(b * BEAT) * 22); z *= 1 + (b < 0 ? 0.24 + (t / DROP) * 0.1 : 0.34) * e; py = 40 * e; }
    g.save(); g.translate(W / 2 + sx, H / 2 + sy); g.scale(z, z); g.drawImage(f, -W / 2, -H / 2 - py, W, H); g.restore();
    for (const h of clip.hits) {
      const d = (b - h) * BEAT;
      if (d >= 0 && d < 0.1) { g.fillStyle = `rgba(255,250,235,${0.55 * (1 - d / 0.1)})`; g.fillRect(0, 0, W, H); }
      if (d >= 0 && d < 0.18) speedLines(0.24 * (1 - d / 0.18));
    }
    if (clip.id === 'open') {
      const bar = b < 0 ? 74 : Math.round(74 * Math.exp(-(b * BEAT) * 20));
      if (bar > 1) { g.fillStyle = '#0d090a'; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar); }
      if (b < 0) { const q = g.createLinearGradient(0, 760, 0, 1080); q.addColorStop(0, 'rgba(20,14,10,0)'); q.addColorStop(1, 'rgba(20,14,10,.42)'); g.fillStyle = q; g.fillRect(0, 760, W, 320); const fi = 1 - clamp(t / 0.4); if (fi > 0) { g.fillStyle = `rgba(10,6,8,${fi})`; g.fillRect(0, 0, W, H); } }
    }
  } else if (b < CARDS.logo[1]) logoCard(b, t); else endCard(b, t);
  for (const m of MAP_TAGS) mapTag(m, b);
  for (const u of ULTS) ultTag(u, b);
  for (const k of CAPTIONS) { if (k.style === 'doc' && k.to === 0 && b >= 0) { shatter(k, b); continue; } if (b < k.from || b >= k.to) continue; if (k.style === 'doc') doc(k, b, t); else if (k.style === 'burst') burst(k, b); else shout(k, b); }
  wipe(b);
};
window.__ready = true;
