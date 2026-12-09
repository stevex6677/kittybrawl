#!/usr/bin/env node
/**
 * Scan public/audio for .mp3 files and write public/audio/index.json, grouping numbered
 * variations under one key so the game can pick between them:
 *
 *   "sfx/combat/swipe": ["sfx/combat/swipe-1.mp3", "sfx/combat/swipe-2.mp3", ...]
 *   "music/menu":       ["music/menu.mp3"]
 *
 * Runs automatically before `npm run dev` / `npm run build` and after the gen scripts.
 */
import { readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const audioDir = join(root, 'public/audio');

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files.push(...(await walk(p)));
    else if (e.name.endsWith('.mp3')) files.push(relative(audioDir, p).split('\\').join('/'));
  }
  return files;
}

const index = {};
for (const file of (await walk(audioDir)).sort()) {
  const key = file.replace(/\.mp3$/, '').replace(/-\d+$/, '');
  (index[key] ??= []).push(file);
}
await writeFile(join(audioDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`audio index: ${Object.keys(index).length} sounds, ${Object.values(index).flat().length} files`);
