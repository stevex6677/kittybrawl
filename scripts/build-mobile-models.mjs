// Builds the light cat models used by the phone view (public/models/mobile/*.glb), and small copies of
// the pictures its menus show (public/models/mobile/*-portrait.webp, public/ui/mobile/*.webp).
//
//   node scripts/build-mobile-models.mjs [milky-anim coco-anim ...]
//
// The originals carry 4096 px textures and ~50-80k triangles per cat. Six of them need about 1.1 GB of
// texture memory, which a phone browser can't hold. On a phone a cat is ~50 px tall, so 1024 px textures
// and about a quarter of the triangles look the same. Rerun this after replacing a cat GLB.
// gltf-transform and sharp-cli are fetched with npx, so they are not project dependencies.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MODELS = fileURLToPath(new URL('../public/models/', import.meta.url));
const RENDER = fileURLToPath(new URL('../src/render3d/', import.meta.url));
const OUT = path.join(MODELS, 'mobile');
const TEXTURE_SIZE = 1024;
const TRIANGLE_RATIO = 0.25;

/** Every model a cat profile really loads, so a new cat is picked up by itself. */
const inUse = fs
  .readdirSync(RENDER)
  .filter((f) => f.endsWith('Glb.ts'))
  .map((f) => fs.readFileSync(path.join(RENDER, f), 'utf8').match(/modelFile: 'models\/(.+)\.glb'/)?.[1])
  .filter(Boolean);
const names = process.argv.length > 2 ? process.argv.slice(2) : inUse;

fs.mkdirSync(OUT, { recursive: true });
/** Runs `work` on every item, four at a time. */
async function each(items, work) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length > 0) await work(queue.shift());
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

await each(names, async (name) => {
  const src = path.join(MODELS, `${name}.glb`);
  const dst = path.join(OUT, `${name}.glb`);
  // No flatten / join / prune: the rigs look bones up by name, including unskinned marker bones.
  await run('npx', [
    '--yes', '@gltf-transform/cli@4', 'optimize', src, dst,
    '--texture-size', String(TEXTURE_SIZE), '--texture-compress', 'webp',
    '--simplify', 'true', '--simplify-ratio', String(TRIANGLE_RATIO), '--simplify-error', '0.004',
    '--compress', 'meshopt',
    '--flatten', 'false', '--join', 'false', '--prune', 'false', '--palette', 'false', '--instance', 'false',
  ]);
  const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(2);
  console.log(`${name.padEnd(12)} ${mb(src)} MB -> ${mb(dst)} MB`);
});

const pictures = (dir, test, width) =>
  fs.readdirSync(dir).filter((f) => test.test(f)).map((f) => ({ src: path.join(dir, f), out: path.join(dir, 'mobile', f), width }));
const UI = fileURLToPath(new URL('../public/ui/', import.meta.url));
fs.mkdirSync(path.join(UI, 'mobile'), { recursive: true });
const all = [
  ...pictures(MODELS, /-portrait\.webp$/, 480),
  ...pictures(UI, /^arena-.*\.webp$/, 800),
  ...pictures(UI, /^title-keyart\.webp$/, 1920),
];
await each(all, ({ src, out, width }) =>
  run('npx', ['--yes', 'sharp-cli@5', '-i', src, '-o', out, '-f', 'webp', '-q', '82', 'resize', String(width)])
);
