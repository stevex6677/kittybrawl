// Films one staged shot from the running dev server, frame by frame, with its in-game sound.
//   node trailer/capture.mjs <shotId> --out <dir> [--from s] [--to s] [--fps 60] [--w 1920] [--h 1080] [--dpr 1] [--noaudio]
import fs from 'node:fs';
import path from 'node:path';
import { KB, launch } from './env.mjs';

const argv = process.argv.slice(2);
const [id, seedArg] = argv[0].split('@'); // shot, or shot@seed to try another take
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const has = (k) => argv.includes('--' + k);
const PORT = opt('port', process.env.KB_PORT ?? '5861');
const out = opt('out', `${KB}/frames/${id}`);
const fps = Number(opt('fps', 60)), W = Number(opt('w', 1920)), H = Number(opt('h', 1080)), dpr = Number(opt('dpr', 1));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const browser = await launch(['--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none']);
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: dpr });
page.on('pageerror', (e) => console.log('[pageerror]', String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[trailer]')) console.log('[page]', m.text()); });
await page.addInitScript(fs.readFileSync(new URL('./shim.js', import.meta.url), 'utf8'));
await page.addInitScript(() => {
  localStorage.setItem('kitty_brawl_audio_volumes_v1', JSON.stringify({ master: 1, music: 0, sfx: 0.9, voice: 0.9, ambience: 0, ui: 0 }));
  window.__AUDIO_SECS = 90;
});
// Expose the UI/audio/renderer handles that main.ts keeps private (capture session only; the source is untouched).
await page.route('**/src/main.ts*', async (route) => {
  const res = await route.fetch();
  const body = (await res.text()).replace('__kittyBrawl = { engine, input, ai }', '__kittyBrawl = { engine, input, ai, ui, audio, render3d }');
  await route.fulfill({ response: res, body });
});
await page.goto(`http://localhost:${PORT}/play?q3d=high`);
await page.waitForFunction(() => window.__kittyBrawl?.ui && window.__kittyBrawlDebug?.getRenderer3d(), null, { timeout: 60000 });
await page.waitForFunction(() => !['boot'].includes(window.__kittyBrawl.ui.frontEnd.screen), null, { timeout: 60000 });
await page.addStyleTag({ content: '.r3d-perf-bar,.autosave-pill,.controller-toast,.fe-sound-pill,#btn-fullscreen,.menu-tip,.menu-pill,#btn-menu{display:none!important}*{cursor:none!important}' });

const info = await page.evaluate(async ([id, seed]) => {
  const kb = window.__kittyBrawl;
  const { SHOTS } = await import('/trailer/shots.ts');
  const { Director } = await import('/trailer/director.ts');
  const base = SHOTS.find((s) => s.id === id);
  if (!base) throw new Error('no shot ' + id);
  const shot = seed ? { ...base, seed: Number(seed) } : base;
  kb.audio.unlock();
  const fe = kb.ui.frontEnd;
  fe.roundsToWin = shot.roundsToWin ?? 5;
  fe.enterArena();
  kb.ai.applyFrames = () => {};
  kb.engine.step = () => {};
  const r = window.__kittyBrawlDebug.getRenderer3d();
  const d = new Director(kb.engine, shot);
  r.syncFromEngine(kb.engine);
  const orig = r.computeDramaticFocus.bind(r);
  r.computeDramaticFocus = (e) => (shot.cam ? shot.cam(e, d.t, d) ?? orig(e) : orig(e));
  window.__dir = d;
  // Optional crane lift, so high perches clear the score HUD.
  const rig = r.cameraRig, upd = rig.update.bind(rig);
  rig.update = (...a) => { const v = upd(...a); const y = shot.lift?.(kb.engine, d.t, d) ?? 0; if (y) { rig.camera.position.y += y; rig.camera.updateMatrixWorld(); } return v; };
  // Headless Metal sometimes drops the bloom pass to black; detect that and render the frame again.
  const probe = document.createElement('canvas'); probe.width = 32; probe.height = 18;
  const px = probe.getContext('2d', { willReadFrequently: true });
  const lum = () => { px.drawImage(r.renderer.domElement, 0, 0, 32, 18); const q = px.getImageData(0, 0, 32, 18).data; let s = 0; for (let i = 0; i < q.length; i += 4) s += q[i] + q[i + 1] + q[i + 2]; return s / (q.length / 4); };
  window.__healed = 0; window.__black = 0;
  const hook = () => {
    const c = r.composer; if (!c || c.__hooked) return; c.__hooked = true;
    const render = c.render.bind(c);
    c.render = (...a) => {
      render(...a);
      if (lum() > 12) return;
      window.__healed++;
      r.bloomPass.enabled = false; render(...a); r.bloomPass.enabled = true; render(...a);
      if (lum() <= 12) { window.__black++; r.bloomPass.enabled = false; render(...a); r.bloomPass.enabled = true; }
    };
  };
  const rr = r.render.bind(r);
  r.render = (e) => { hook(); return rr(e); };
  // Load every clip up front so nothing falls back to synth mid-shot.
  const lib = kb.audio.lib;
  await lib.ready;
  await Promise.all([...lib.keys('sfx/'), ...lib.keys('cats/'), ...lib.keys('music/stinger-')].map((k) => lib.load(k)));
  // Wait for Blender arena GLBs, PBR textures, cat rigs and shader warm-up to finish before filming.
  const deadline = Date.now() + 90000;
  while (kb.render3d.waitForScene(kb.engine)) {
    if (Date.now() > deadline) throw new Error('scene failed to become ready for ' + id);
    await new Promise((r) => window.__VT.rt.st(r, 50));
  }
  await new Promise((r) => window.__VT.rt.st(r, 400)); // settle one extra beat after first draw
  return { dur: shot.dur };
}, [id, seedArg]);

const from = Number(opt('from', 0)), to = Number(opt('to', info.dur));
const PRE = 1.2; // rendered but unsaved lead-in so fur, camera and tails are settled
await page.evaluate(async (skip) => {
  const kb = window.__kittyBrawl, d = window.__dir;
  const real = kb.audio.ctx; kb.audio._muted = true;
  while (d.tick < skip) d.step();
  kb.audio._muted = false;
  kb.engine.step = () => { if (window.__hold) return; d.step(); };
  window.__VT.enable();
  // The game loop's pending frame request still belongs to the browser. Wait for it to land in our queue,
  // or the first few captured frames don't advance the sim and the whole clip lags its scouted times.
  const ticks = d.tick;
  while (!window.__VT.rafs.size) await new Promise((r) => window.__VT.rt.st(r, 4));
  if (d.tick !== ticks) throw new Error('sim moved before filming started');
}, Math.max(0, Math.round((from - PRE) * 60)));

const cdp = await page.context().newCDPSession(page);
// --from/--to are frame times (slow motion stretches them relative to sim time).
const startTick = Math.max(0, Math.round((from - PRE) * 60)), fromTick = Math.round(from * 60), toTick = Math.round(to * 60);
const every = Math.max(1, Math.round(60 / fps));
let n = 0, audioFrame = 0;
const t0 = Date.now();
for (let k = startTick; k < toTick; k++) {
  audioFrame++;
  const tick = await page.evaluate(async ([af, snd]) => {
    const V = window.__VT;
    // Slow motion slows the page clock too, so fur, effects and HUD stay in step with the sim.
    const d = window.__dir;
    V.advance((1000 / 60) * Math.max(0.02, Math.min(1, d.shot.speed?.(d.t, d.engine, d) ?? 1)));
    V.syncAnimations();
    if (snd && V.audio) await V.audio.to(af / 60);
    return d.tick;
  }, [audioFrame, !has('noaudio')]);
  if (tick !== k + 1) throw new Error(`${id}: frame ${k} shows sim tick ${tick}`);
  if (k >= fromTick && (k - fromTick) % every === 0) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, optimizeForSpeed: true });
    fs.writeFileSync(path.join(out, `f${String(n++).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
  }
}
if (has('probe')) console.log(JSON.stringify(await page.evaluate(fs.readFileSync(opt('probe'), 'utf8')), null, 1)); // --probe: debug hook
if (!has('noaudio')) {
  const b64 = await page.evaluate(async ([skip, total]) => {
    const buf = await window.__VT.audio.finish();
    const a = Math.round(skip * 48000), len = Math.round(total * 48000) + 48000 * 2; // + 2 s of tails
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const pcm = new Float32Array(len * 2);
    for (let i = 0; i < len; i++) { pcm[i * 2] = L[a + i] ?? 0; pcm[i * 2 + 1] = R[a + i] ?? 0; }
    const u8 = new Uint8Array(pcm.buffer); let s = '';
    for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
    return btoa(s);
  }, [(fromTick - startTick) / 60, to - from]);
  fs.writeFileSync(path.join(out, 'sfx.f32'), Buffer.from(b64, 'base64'));
}
fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ id, from, to, fps, frames: n }));
const [healed, black] = await page.evaluate(() => [window.__healed, window.__black]);
console.log(`${id}: ${n} frames (${healed} re-rendered, ${black} without bloom) in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
await browser.close();
