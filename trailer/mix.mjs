// Sound mix: one continuous music bed + the in-game SFX recorded with every clip + a few of the game's own one-shots for the graphics.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FFMPEG as ff, KB } from './env.mjs';
import { at, BEAT, CARDS, CLIPS, END, MUSIC, WIPES } from './timeline.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SR = 48000, N = END * SR;
const decode = (f) => { const b = execFileSync(ff, ['-v', 'error', '-i', f, '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 29 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const bus = () => new Float32Array(N * 2);
const music = bus(), sfx = bus();
/** Adds stereo `src` to `dst`: film time T, source in-point, length, gain, playback rate, fades (s). */
function add(dst, src, T, { inn = 0, len = 1e9, gain = 1, rate = 1, fi = 0.004, fo = 0.02 } = {}) {
  const avail = (src.length / 2 / SR - inn) / rate; len = Math.min(len, avail, END - T); const n = Math.floor(len * SR), o = Math.round(T * SR);
  for (let i = 0; i < n; i++) {
    const j = o + i; if (j < 0 || j >= N) continue;
    const p = inn * SR + i * rate, k = Math.floor(p), f = p - k; if (k < 0 || (k + 1) * 2 + 1 >= src.length) continue;
    const g = gain * Math.min(1, i / (fi * SR + 1), (n - i) / (fo * SR + 1));
    dst[j * 2] += g * (src[k * 2] * (1 - f) + src[k * 2 + 2] * f); dst[j * 2 + 1] += g * (src[k * 2 + 1] * (1 - f) + src[k * 2 + 3] * f);
  }
}
const M = (k) => decode(`${root}/public/audio/music/${k}.mp3`), cache = {}, S = (k) => (cache[k] ??= decode(`${root}/public/audio/${k}.mp3`));
// Music: tea-time lounge for the documentary bits, and every map fights to its own track. The last mambo hit is the winning KO.
const PHASE = { menu: 0.0464, 'kitchen-intense': 0.0319, backyard: 0.0319, 'treehouse-intense': 0.0319, 'waterpark-intense': 0.0493, 'playground-intense': 0.029 };
for (const [k, from, to, tb, gain, tail] of MUSIC) {
  const pre = from === -8 ? 0 : 0.004; // catch the attack of the downbeat
  add(music, M(k), at(from) - pre, { inn: PHASE[k] + tb * BEAT - pre, len: (to - from) * BEAT + tail, gain, fi: from === -8 ? 0.3 : 0.003, fo: Math.max(0.012, tail) });
}
add(music, M('stinger-match-win'), at(CARDS.end) - 0.035, { gain: 0.95, len: END - at(CARDS.end) + 0.035, fo: 0.7 });
// Recorded game audio.
const GAIN = { open: 1.15, watergun: 1.25, seesaw: 1.35, bounce: 1.3, rack: 1.35, finale: 1.15, mug: 1.45, brawl3v3: 1.25, 'u-coco': 1.25, 'u-momo': 0.75 };
for (const c of CLIPS) {
  const m = JSON.parse(fs.readFileSync(`${KB}/clips/${c.id}/meta.json`)), b = fs.readFileSync(`${KB}/clips/${c.id}/sfx.f32`);
  const src = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), tail = [CARDS.end, CARDS.ten[0]].includes(c.to) ? 0.5 : 0.1;
  add(sfx, src, at(c.from), { inn: c.in - m.from, len: (c.to - c.from) * BEAT + tail, rate: c.rate, gain: GAIN[c.id] ?? 1, fi: 0.006, fo: tail });
}
// Graphics foley, all from the game's own library.
const hit = (b, k, gain, rate = 1) => add(sfx, S(k), at(b), { gain, rate, fo: 0.05 });
for (const w of WIPES) hit(w - 0.2, 'sfx/movement/dash-1', 0.55);
const { logo: [L], ten: [T], players: [P], inputs: [I], end: E } = CARDS;
hit(L, 'sfx/combat/ko-impact-1', 0.9); hit(L + 0.1, 'sfx/round/bell-1', 0.35);
hit(T, 'sfx/combat/thump-1', 0.9); hit(T + 1, 'sfx/combat/thump-2', 0.9);
for (let i = 0; i < 10; i++) hit(P + i * 0.375, 'sfx/combat/balloon-spawn-1', 0.5, 0.85 + i * 0.07);
hit(P + 4, 'sfx/combat/thump-1', 0.9); hit(I, 'sfx/combat/thump-1', 0.8); hit(I + 1, 'sfx/combat/thump-2', 0.8); hit(I + 2, 'sfx/combat/thump-3', 0.8); hit(I + 3, 'sfx/combat/ko-impact-2', 0.6);
hit(E, 'sfx/combat/ko-impact-1', 0.8); add(sfx, S('sfx/combat/thump-1'), at(E) + 0.94, { gain: 0.9 }); add(sfx, S('sfx/combat/thump-2'), at(E) + 1.41, { gain: 1 });
add(sfx, S('cats/american-shorthair/win-1'), at(E) + 3.15, { gain: 0.8 }); // the cat gets the last word
// Duck the music under loud hits, sum, normalise, limit.
const out = bus(); let env = 0;
for (let i = 0; i < N; i++) {
  const a = Math.max(Math.abs(sfx[i * 2]), Math.abs(sfx[i * 2 + 1])); env = a > env ? env + (a - env) * 0.02 : env * 0.99992;
  const d = 1 - 0.42 * Math.min(1, env / 0.55); out[i * 2] = music[i * 2] * d + sfx[i * 2]; out[i * 2 + 1] = music[i * 2 + 1] * d + sfx[i * 2 + 1];
}
const raw = `${KB}/audio/mix.f32`; fs.writeFileSync(raw, Buffer.from(out.buffer));
const inp = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw];
const lufs = (af) => { const r = execFileSync('/bin/sh', ['-c', `"${ff}" -hide_banner ${inp.join(' ')} -af "${af}ebur128=peak=true" -f null - 2>&1 | tail -14`]).toString(); return { I: +r.match(/I:\s+(-?[\d.]+) LUFS/)[1], TP: +r.match(/Peak:\s+(-?[\d.]+) dBFS/)[1], LRA: +r.match(/LRA:\s+([\d.]+)/)[1] }; };
const lim = (g) => `volume=${g.toFixed(2)}dB,alimiter=limit=0.80:attack=3:release=60:level=false,`;
let g = -14 - lufs('').I; for (let i = 0; i < 3; i++) g += -14 - lufs(lim(g)).I;
console.log('gain', g.toFixed(2), 'result', lufs(lim(g)));
execFileSync(ff, ['-y', '-v', 'error', ...inp, '-af', lim(g).slice(0, -1), '-c:a', 'pcm_s24le', `${KB}/audio/mix.wav`]);
