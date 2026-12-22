// Films the game's own menus as trailer clips, frame by frame: friends joining, teams, the VS splash, and the victory shelf.
//   node trailer/menus.mjs <lobby|win> --out <dir> [--every n] [--w 1920] [--h 1080]
import fs from 'node:fs';
import path from 'node:path';
import { KB, launch } from './env.mjs';
import { BEAT, LOBBY } from './timeline.mjs';

const argv = process.argv.slice(2), id = argv[0];
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const out = opt('out', `${KB}/clips/${id}`), every = Number(opt('every', 1)), W = Number(opt('w', 1920)), H = Number(opt('h', 1080));
const dur = { lobby: LOBBY.beats * BEAT + 0.4, win: 4.2 }[id];
if (!dur) throw new Error('lobby or win?');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const browser = await launch(['--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none']);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e)));
await page.addInitScript(fs.readFileSync(new URL('./shim.js', import.meta.url), 'utf8'));
await page.addInitScript(() => {
  localStorage.setItem('kitty_brawl_audio_volumes_v1', JSON.stringify({ master: 1, music: 0, sfx: 0.9, voice: 0.9, ambience: 0, ui: 0.9 }));
  window.__AUDIO_SECS = 30;
  // Pretend controllers: one more is plugged in each time a friend joins.
  window.__pads = 0;
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  navigator.getGamepads = () => Array.from({ length: window.__pads }, (_, index) => ({ id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [0, 0, 0, 0], buttons }));
});
await page.route('**/src/main.ts*', async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, body: (await res.text()).replace('__kittyBrawl = { engine, input, ai }', '__kittyBrawl = { engine, input, ai, ui, audio, render3d }') });
});
await page.goto(`http://localhost:${process.env.KB_PORT ?? '5861'}/play?q3d=low`);
await page.waitForFunction(() => window.__kittyBrawl?.ui && window.__kittyBrawl.ui.frontEnd.screen !== 'boot', null, { timeout: 60000 });
await page.addStyleTag({ content: '.r3d-perf-bar,.autosave-pill,.controller-toast,.fe-sound-pill,.fe-sound-hint,#btn-fullscreen,.menu-tip,.menu-pill,#btn-menu,.fe-hints,.fe-wall-notes,.fe-wall-tools,.fe-side-ai,.fe-side-empty,.fe-teams .fe-go{display:none!important}*{cursor:none!important}' });

await page.evaluate(async ([id, LOBBY, BEAT]) => {
  const kb = window.__kittyBrawl, fe = kb.ui.frontEnd, { engine, audio } = kb;
  audio.unlock();
  const lib = audio.lib; await lib.ready;
  await Promise.all([...lib.keys('sfx/'), ...lib.keys('cats/')].map((k) => lib.load(k)));
  const { BREED_ORDER } = await import('/src/render/cat.ts');
  const events = (window.__events = []), on = (beat, fn) => events.push([beat * BEAT, fn]);
  if (id === 'lobby') {
    const pick = (pid) => { fe.slots[pid].cursor = BREED_ORDER.indexOf(LOBBY.cast[pid].cat); fe.renderSelect(); };
    fe.showScreen('select'); pick(0);
    LOBBY.cast.forEach((c, pid) => {
      if (pid) on(c.at - 0.45, () => { window.__pads = pid; if (!fe.slots[pid]) fe.expandSlotsForConnectedPads(); pick(pid); });
      on(c.at, () => { if (!fe.slots[pid].locked) fe.lockIn(pid); });
    });
    on(LOBBY.teams, () => fe.showScreen('teams'));
    LOBBY.cast.forEach((c, pid) => { on(LOBBY.teams + 1 + pid * 0.33, () => fe.moveTeam(pid, c.team ? 1 : -1)); });
    const { ARENA_MAPS } = await import('/src/core/arena.ts');
    on(LOBBY.vs, () => fe.showVs(ARENA_MAPS.find((m) => m.id === 'kitchen')));
  } else {
    // The finale's winners: Mocha, Milky, Maodie, Coco and Maki take the shelf.
    ['mocha', 'yolo', 'milky', 'pico', 'maodie', 'momo', 'coco', 'hana', 'maki', 'didi'].forEach((b, i) => engine.setBreed(i, b));
    engine.setTeams(Array.from({ length: 10 }, (_, i) => i % 2)); for (let i = 0; i < 10; i++) engine.setPlayerAi(i, null);
    engine.setPlayerCount(10, true);
    engine.teamWins = [5, 4]; engine.winnerTeam = 0; engine.winnerId = 0;
    fe.enterArena(); engine.paused = true;
    while (kb.render3d.waitForScene(engine)) await new Promise((r) => window.__VT.rt.st(r, 50));
    await lib.load('music/victory').catch(() => {});
    on(0.02, () => fe.showResults(0));
  }
  events.sort((a, b) => a[0] - b[0]);
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  await new Promise((r) => window.__VT.rt.st(r, 700));
  window.__VT.enable();
  while (!window.__VT.rafs.size) await new Promise((r) => window.__VT.rt.st(r, 4));
}, [id, LOBBY, BEAT]);

const cdp = await page.context().newCDPSession(page);
const PRE = 30, total = Math.round(dur * 60);
let n = 0; const t0 = Date.now();
for (let k = -PRE; k < total; k++) {
  await page.evaluate(async ([t, af]) => {
    while (window.__events.length && window.__events[0][0] <= t + 1e-6) window.__events.shift()[1]();
    const V = window.__VT; V.advance(1000 / 60); V.syncAnimations(); if (V.audio) await V.audio.to(af / 60);
  }, [k / 60, k + PRE + 1]);
  if (k >= 0 && k % every === 0) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true });
    fs.writeFileSync(path.join(out, `f${String(n++).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
  }
}
const b64 = await page.evaluate(async ([a, len]) => {
  const buf = await window.__VT.audio.finish(), L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Float32Array(len * 2);
  for (let i = 0; i < len; i++) { pcm[i * 2] = L[a + i] ?? 0; pcm[i * 2 + 1] = R[a + i] ?? 0; }
  const u8 = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s);
}, [PRE * 800, Math.round((dur + 2) * 48000)]);
fs.writeFileSync(path.join(out, 'sfx.f32'), Buffer.from(b64, 'base64'));
fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify({ id, from: 0, to: dur, fps: 60 / every, frames: n }));
console.log(`${id}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
await browser.close();
