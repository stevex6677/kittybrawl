// Sound for the qualifier promo: map tunes on one beat grid, the sound recorded with every replay, a few hits for the graphics.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FFMPEG as ff, KB } from '../env.mjs';
import { at, BEAT, BRACKET, CARDS, CLIPS, END, FINISH, MUSIC, RANK, WIPES } from './timeline.mjs';
const root = path.resolve(import.meta.dirname, '../..'), SR = 48000, N = END * SR;
const pcm = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const cache = {}, S = (k) => (cache[k] ??= pcm(execFileSync(ff, ['-v', 'error', '-i', `${root}/public/audio/${k}.mp3`, '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 29 })));
const music = new Float32Array(N * 2), sfx = new Float32Array(N * 2);
function add(dst, src, T, { inn = 0, len = 1e9, gain = 1, rate = 1, fi = 0.004, fo = 0.04 } = {}) {
  len = Math.min(len, (src.length / 2 / SR - inn) / rate, END - T); const n = Math.floor(len * SR), o = Math.round(T * SR);
  for (let i = 0; i < n; i++) {
    const j = o + i, p = inn * SR + i * rate, k = Math.floor(p), f = p - k; if (j < 0 || j >= N || k < 0 || (k + 1) * 2 + 1 >= src.length) continue;
    const a = gain * Math.min(1, i / (fi * SR), (n - i) / (fo * SR));
    dst[j * 2] += a * (src[k * 2] * (1 - f) + src[k * 2 + 2] * f); dst[j * 2 + 1] += a * (src[k * 2 + 1] * (1 - f) + src[k * 2 + 3] * f);
  }
}
// Seconds before each tune's first downbeat (same measurements as ../mix.mjs)
const PHASE = { menu: 0.0464, 'kitchen-intense': 0.0319, 'backyard-intense': 0.0319, 'treehouse-intense': 0.0319, 'waterpark-intense': 0.0493, 'playground-intense': 0.029 };
for (const [k, from, to, tb, gain, tail] of MUSIC) add(music, S(`music/${k}`), Math.max(0, at(from) - 0.004), { inn: PHASE[k] + tb * BEAT - (from ? 0.004 : 0), len: (to - from) * BEAT + tail, gain, fi: 0.003, fo: Math.max(0.012, tail) });
for (const c of CLIPS) add(sfx, pcm(fs.readFileSync(`${KB}/clips/${c.id}/sfx.f32`)), at(c.from), { inn: c.in, len: (c.to - c.from) * BEAT + 0.1, gain: 1.15, fi: 0.006, fo: 0.1 });
const hit = (b, k, gain, rate = 1) => add(sfx, S(`sfx/${k}`), at(b), { gain, rate });
for (const w of WIPES) hit(w - 0.2, 'movement/dash-1', 0.5);
const T = CARDS.title[0]; hit(T, 'combat/ko-impact-1', 0.8); hit(T + 1, 'combat/thump-2', 0.8); hit(T + 2, 'combat/thump-1', 0.7);
for (let i = 0; i < 10; i++) hit(T + 2.5 + i * 0.15, 'combat/balloon-spawn-1', 0.22, 0.85 + i * 0.07);
for (let p = 10; p > 1; p--) hit(RANK.first + 10 - p, 'combat/box-break-1', 0.45, 0.8 + (10 - p) * 0.06); // each post thumps up a little higher
hit(RANK.top, 'combat/ko-impact-1', 1); hit(RANK.top + 0.1, 'round/bell-1', 0.4); hit(RANK.cut, 'combat/thump-2', 0.8); hit(RANK.cut + 1, 'combat/thump-1', 0.7);
for (let i = 0; i < 4; i++) hit(BRACKET.pairs + i, 'combat/swipe-1', 0.6, 0.9 + i * 0.06);
hit(BRACKET.crown, 'skills/skill-ready-1', 0.6); hit(BRACKET.soon, 'combat/ko-impact-2', 1); hit(BRACKET.soon, 'round/bell-1', 0.45); hit(BRACKET.soon + 2, 'combat/thump-2', 0.8);
hit(CARDS.end[0], 'combat/ko-impact-1', 0.8); hit(FINISH.line1, 'combat/thump-1', 0.8); hit(FINISH.line2, 'combat/thump-2', 0.9); hit(FINISH.url, 'combat/balloon-spawn-1', 0.4);
add(sfx, S('cats/american-shorthair/win-1'), at(126.4), { gain: 0.8, fo: 0.15 }); // the cat gets the last word
// Duck the music under loud hits, sum, normalise to -14 LUFS, limit.
const out = new Float32Array(N * 2); let env = 0;
for (let i = 0; i < N; i++) {
  const a = Math.max(Math.abs(sfx[i * 2]), Math.abs(sfx[i * 2 + 1])); env = a > env ? env + (a - env) * 0.02 : env * 0.99992; const d = 1 - 0.42 * Math.min(1, env / 0.55);
  out[i * 2] = music[i * 2] * d + sfx[i * 2]; out[i * 2 + 1] = music[i * 2 + 1] * d + sfx[i * 2 + 1];
}
fs.mkdirSync(`${KB}/audio`, { recursive: true }); const raw = `${KB}/audio/mix.f32`; fs.writeFileSync(raw, Buffer.from(out.buffer));
const inp = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw], lim = (v) => `volume=${v.toFixed(2)}dB,alimiter=limit=0.80:attack=3:release=60:level=false`;
const lufs = (af) => { const r = execFileSync('/bin/sh', ['-c', `"${ff}" -hide_banner ${inp.join(' ')} -af "${af}ebur128=peak=true" -f null - 2>&1 | tail -14`]).toString(); return { I: +r.match(/I:\s+(-?[\d.]+) LUFS/)[1], peak: +r.match(/Peak:\s+(-?[\d.]+) dBFS/)[1] }; };
let v = -14 - lufs('').I; for (let i = 0; i < 3; i++) v += -14 - lufs(lim(v) + ',').I;
console.log('loudness', lufs(lim(v) + ','));
execFileSync(ff, ['-y', '-v', 'error', ...inp, '-af', lim(v), '-c:a', 'pcm_s24le', `${KB}/audio/mix.wav`]);
