// Composites the film: node trailer/render.mjs [--from s --to s] [--still t1,t2,...] [--out file]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FFMPEG as ff, KB, launch, TOOLS } from './env.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const film = process.env.KB_FILM ? path.join(here, process.env.KB_FILM) : here; // KB_FILM=s1 draws the film in trailer/s1 instead
const { END, FPS } = await import(`${film}/timeline.mjs`);
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const fonts = path.join(TOOLS, 'node_modules/@fontsource');
const files = { '/': `${here}/edit.html`, '/edit.js': `${film}/edit.js`, '/timeline.mjs': `${film}/timeline.mjs`, '/phone.png': `${here}/assets/phone.png`,
  '/font/lilita.woff2': `${fonts}/lilita-one/files/lilita-one-latin-400-normal.woff2`, '/font/titan.woff2': `${fonts}/titan-one/files/titan-one-latin-400-normal.woff2`, '/font/play.woff2': `${fonts}/playfair-display/files/playfair-display-latin-600-italic.woff2` };
const type = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };
const browser = await launch(['--force-color-profile=srgb']);
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e))); page.on('console', (m) => m.type() === 'error' && console.log('[page]', m.text()));
await page.route('http://film.local/**', (r) => {
  const p = new URL(r.request().url()).pathname;
  const f = files[p] ?? (p.startsWith('/clips/') ? path.join(KB, p) : path.join(root, 'public', p));
  return fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ body: fs.readFileSync(f), contentType: type[f.split('.').pop()] }) : r.fulfill({ status: 404, body: '' });
});
const meta = Object.fromEntries(fs.readdirSync(`${KB}/clips`).filter((id) => fs.existsSync(`${KB}/clips/${id}/meta.json`)).map((id) => [id, JSON.parse(fs.readFileSync(`${KB}/clips/${id}/meta.json`))]));
await page.addInitScript(`window.__META=${JSON.stringify(meta)}`);
if (fs.existsSync(`${film}/data.mjs`)) await page.addInitScript(`window.__S1=${JSON.stringify(await (await import(`${film}/data.mjs`)).default)}`);
await page.goto('http://film.local/');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000 });
const cdp = await page.context().newCDPSession(page);
const shot = async (n, q) => { await page.evaluate((k) => window.__draw(k), n); return Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: q, optimizeForSpeed: true })).data, 'base64'); };
if (opt('png')) { // one lossless frame: --png <frame number> --out file.png
  await page.evaluate((k) => window.__draw(k), Number(opt('png')));
  fs.writeFileSync(opt('out'), Buffer.from((await page.evaluate(() => document.getElementById('c').toDataURL('image/png'))).split(',')[1], 'base64'));
} else if (opt('still')) {
  const dir = `${KB}/stills`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let i = 0; for (const t of opt('still').split(',')) fs.writeFileSync(`${dir}/s${String(i++).padStart(3, '0')}.jpg`, await shot(Math.round(Number(t) * FPS), 90));
} else {
  const a = Math.round(Number(opt('from', 0)) * FPS), z = Math.round(Number(opt('to', END)) * FPS), out = opt('out', `${KB}/out/picture.mp4`);
  const enc = spawn(ff, ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let n = a; n < z; n++) { if (!enc.stdin.write(await shot(n, 97))) await new Promise((r) => enc.stdin.once('drain', r)); if (n % 600 === 0) console.log(`frame ${n} (${((Date.now() - t0) / 1000).toFixed(0)}s)`); }
  enc.stdin.end(); await new Promise((r) => enc.on('close', r)); console.log('wrote', out);
}
await browser.close();
