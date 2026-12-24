// Films a stretch of a real tournament replay in the game's own replay viewer, frame by frame, with its sound.
//   node trailer/s1/capture.mjs <shot> [--out dir] [--fps 60] [--w 1280] [--h 720] [--dpr 1.5] [--from s] [--len s] [--noaudio]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { KB, launch } from '../env.mjs';
import { SHOTS } from './shots.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const argv = process.argv.slice(2), id = argv[0];
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const has = (k) => argv.includes('--' + k);
const PORT = opt('port', process.env.KB_PORT ?? '5871'), shot = SHOTS[id];
if (!shot) throw new Error('no shot ' + id);
const from = Number(opt('from', shot.from)), len = Number(opt('len', shot.len));
const fps = Number(opt('fps', 60)), out = opt('out', `${KB}/clips/${id}`);
// Every filmed match is kept in replays/ (committed); a newly chosen one is copied there from the git-ignored results on first use.
const kept = path.join(import.meta.dirname, 'replays', path.basename(shot.file) + '.gz');
if (!fs.existsSync(kept)) { fs.mkdirSync(path.dirname(kept), { recursive: true }); fs.writeFileSync(kept, zlib.gzipSync(fs.readFileSync(path.join(root, 'tournament/results/s1', shot.file)), { level: 9 })); }
const replay = JSON.parse(zlib.gunzipSync(fs.readFileSync(kept)));
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const browser = await launch(['--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none']);
const page = await browser.newPage({ viewport: { width: Number(opt('w', 1280)), height: Number(opt('h', 720)) }, deviceScaleFactor: Number(opt('dpr', 1.5)) });
page.on('pageerror', (e) => console.log('[pageerror]', String(e)));
await page.addInitScript(fs.readFileSync(path.join(root, 'trailer/shim.js'), 'utf8'));
await page.addInitScript(() => {
  localStorage.setItem('kitty_brawl_audio_volumes_v1', JSON.stringify({ master: 1, music: 0, sfx: 0.9, voice: 0.9, ambience: 0, ui: 0 }));
  localStorage.setItem('kitty_brawl_lang_v1', 'en');
  window.__AUDIO_SECS = 40;
});
await page.route('**/src/main.ts*', async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, body: (await res.text()).replace('__kittyBrawl = { engine, input, ai }', '__kittyBrawl = { engine, input, ai, ui, audio, render3d }') });
});
await page.route('**/__api/replays', (r) => r.fulfill({ json: [] })); // the list of 10,800 matches is not needed
await page.route('**/film-replay.json', (r) => r.fulfill({ json: replay }));
await page.goto(`http://localhost:${PORT}/play?q3d=high`);
await page.waitForFunction(() => window.__kittyBrawl?.ui && window.__kittyBrawlDebug?.getRenderer3d(), null, { timeout: 60000 });
await page.waitForFunction(() => window.__kittyBrawl.ui.frontEnd.screen !== 'boot', null, { timeout: 60000 });
await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'trailer/s1/board.css'), 'utf8') });

const PRE = 1.2;
await page.evaluate(async ([start, cam, families]) => {
  const kb = window.__kittyBrawl, panel = kb.ui.replayPanel, r = window.__kittyBrawlDebug.getRenderer3d();
  const replay = await (await fetch('/film-replay.json')).json();
  kb.audio.unlock();
  kb.ui.frontEnd.enterArena?.();
  panel.enter(replay, null, start);
  const wait = (ms) => new Promise((f) => window.__VT.rt.st(f, ms));
  const lib = kb.audio.lib; await lib.ready;
  await Promise.all([...lib.keys('sfx/'), ...lib.keys('cats/'), ...lib.keys('music/stinger-')].map((k) => lib.load(k)));
  const end = Date.now() + 90000;
  while (kb.render3d.waitForScene(kb.engine)) { if (Date.now() > end) throw new Error('scene not ready'); await wait(50); }
  await wait(400);
  // Purely visual: neither camera setting feeds back into the match.
  Object.assign(kb.engine.config, { cameraDynamicEnabled: true, cameraMinViewPct: 46, cameraCharPadding: 120 });
  // Close broadcast camera: frames the living cats (or cam.ids), and keeps a fresh KO in view for a moment.
  const orig = r.computeDramaticFocus.bind(r), fell = {};
  r.computeDramaticFocus = (e) => {
    const auto = orig(e); if (auto) return auto;
    const cats = e.players.slice(0, 6).filter((p) => {
      if (p.hp > 0) delete fell[p.id]; else fell[p.id] ??= e.simTime;
      return (!cam.ids || cam.ids.includes(p.id)) && (p.hp > 0 || e.simTime - fell[p.id] < 0.7);
    });
    if (!cats.length) return null;
    const xs = cats.map((p) => p.pos.x), zs = cats.map((p) => p.pos.y), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const fit = Math.max((x1 - x0 + 330) / e.arena.width, (z1 - z0 + 330) / e.arena.height);
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 - 20, zoomFrac: Math.min(cam.max ?? 0.8, Math.max(cam.min ?? 0.36, fit)), smoothBoost: 1 };
  };
  document.querySelectorAll('.rm-team h2').forEach((h, i) => { h.innerHTML = `<img src="/ui/brands/${families[i]}.svg"><span>${h.textContent}</span>`; });
  Object.defineProperty(r.overlay, 'letterboxBlend', { get: () => 0, set: () => {} }); // no cinema bars under the captions
  // Headless Metal sometimes drops the bloom pass to black; detect that and render the frame again.
  const probe = document.createElement('canvas'); probe.width = 32; probe.height = 18;
  const px = probe.getContext('2d', { willReadFrequently: true });
  const lum = () => { px.drawImage(r.renderer.domElement, 0, 0, 32, 18); const q = px.getImageData(0, 0, 32, 18).data; let s = 0; for (let i = 0; i < q.length; i += 4) s += q[i] + q[i + 1] + q[i + 2]; return s / (q.length / 4); };
  window.__healed = 0;
  const rr = r.render.bind(r);
  r.render = (e) => {
    const c = r.composer;
    if (c && !c.__hooked) { c.__hooked = true; const go = c.render.bind(c); c.render = (...a) => { go(...a); if (lum() > 12) return; window.__healed++; r.bloomPass.enabled = false; go(...a); r.bloomPass.enabled = true; go(...a); if (lum() <= 12) { r.bloomPass.enabled = false; go(...a); r.bloomPass.enabled = true; } }; }
    return rr(e);
  };
  window.__panel = panel;
  window.__VT.enable();
  while (!window.__VT.rafs.size) await new Promise((f) => window.__VT.rt.st(f, 4));
  panel.setPlaying(true); panel.updateIdle = () => {}; panel.root.classList.add('idle');
}, [Math.max(0.02, from - PRE), shot.cam ?? {}, replay.teams.map((t) => ({ gpt: 'openai', claude: 'claude', gemini: 'gemini', deepseek: 'deepseek' })[t.id.split('-')[0]])]);

const cdp = await page.context().newCDPSession(page);
const pre = Math.round(PRE * 60), total = pre + Math.round(len * 60), every = Math.round(60 / fps);
const log = []; let n = 0, down = null; const t0 = Date.now();
for (let k = 0; k < total; k++) {
  const s = await page.evaluate(async ([af, snd]) => {
    const V = window.__VT; V.advance(1000 / 60); V.syncAnimations(); if (snd && V.audio) await V.audio.to(af / 60);
    return { tick: window.__panel.currentTick, hp: window.__kittyBrawl.engine.players.slice(0, 6).map((p) => Math.max(0, Math.round(p.hp * 10) / 10)) };
  }, [k + 1, !has('noaudio')]);
  const d = s.hp.map((h) => h <= 0); if (down) d.forEach((x, i) => { if (x !== down[i]) log.push([+((k - pre) / 60).toFixed(2), x ? 'KO' : 'revived', i]); }); down = d;
  if (k >= pre && (k - pre) % every === 0) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, optimizeForSpeed: true });
    fs.writeFileSync(path.join(out, `f${String(n++).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
  }
  if (k === total - 1) log.push(s.tick >= replay.frames.length ? (replay.summary.cats.every((c) => Math.abs(c.finalHp - s.hp[c.playerId]) < 0.2) ? 'matches the recorded result' : `DRIFTED: ${s.hp} vs ${replay.summary.cats.map((c) => c.finalHp)}`) : `stopped at tick ${s.tick}/${replay.frames.length}`);
}
if (!has('noaudio')) {
  const b64 = await page.evaluate(async ([skip, dur]) => {
    const buf = await window.__VT.audio.finish(), a = Math.round(skip * 48000), len = Math.round(dur * 48000) + 96000;
    const L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Float32Array(len * 2);
    for (let i = 0; i < len; i++) { pcm[i * 2] = L[a + i] ?? 0; pcm[i * 2 + 1] = R[a + i] ?? 0; }
    const u8 = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
    return btoa(s);
  }, [pre / 60, len]);
  fs.writeFileSync(path.join(out, 'sfx.f32'), Buffer.from(b64, 'base64'));
}
fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ id, from: 0, to: len, fps, frames: n, log, teams: replay.teams.map((t) => t.name), map: replay.mapName }));
console.log(id, replay.teams.map((t) => t.name).join(' v '), replay.mapName, `${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)}s, healed ${await page.evaluate(() => window.__healed)}`, JSON.stringify(log));
await browser.close();
