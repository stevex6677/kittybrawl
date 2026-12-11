#!/usr/bin/env node
/**
 * Generate sound effects with the ElevenLabs Sound Effects API from scripts/sfx-manifest.json.
 *
 *   npm run gen:sfx -- --dry-run          # show what would be generated and the estimated credits
 *   npm run gen:sfx                       # generate every missing file
 *   npm run gen:sfx -- --only cats/american-shorthair   # only ids starting with this prefix
 *   npm run gen:sfx -- --force            # regenerate even if the file already exists
 *
 * The API key is read from ELEVENLABS_API_KEY (loaded from .env by the npm script).
 * This is a build-time tool: the key never reaches the browser bundle.
 */
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSharedEnv } from './load-env.mjs';

const CREDITS_PER_SECOND = 40; // manual duration pricing
const CREDITS_PER_AUTO_GENERATION = 200; // when durationSeconds is omitted

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
loadSharedEnv(root);
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;

const manifest = JSON.parse(await readFile(join(root, 'scripts/sfx-manifest.json'), 'utf8'));
const defaults = manifest.defaults;

const exists = async (p) => access(p).then(() => true, () => false);
const extFor = (fmt) => (fmt.startsWith('mp3') ? 'mp3' : fmt.startsWith('wav') ? 'wav' : fmt.startsWith('opus') ? 'opus' : 'raw');

const jobs = [];
for (const s of manifest.sounds) {
  if (only && !s.id.startsWith(only)) continue;
  const spec = { ...defaults, ...s };
  const file = join(root, spec.outDir, `${s.id}.${extFor(spec.outputFormat)}`);
  if (!force && (await exists(file))) continue;
  jobs.push({ spec, file });
}

const estimate = jobs.reduce(
  (sum, { spec }) => sum + (spec.durationSeconds ? Math.ceil(spec.durationSeconds * CREDITS_PER_SECOND) : CREDITS_PER_AUTO_GENERATION),
  0,
);
console.log(`${jobs.length} sound(s) to generate, estimated ~${estimate} credits.`);
for (const { spec } of jobs) console.log(`  - ${spec.id} (${spec.durationSeconds ?? 'auto'}s)`);
if (dryRun || jobs.length === 0) process.exit(0);

if (!process.env.ELEVENLABS_API_KEY) {
  console.error('ELEVENLABS_API_KEY is not set. Run `npx -y @elevenlabs/cli@latest onboard init` first.');
  process.exit(1);
}

const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');
const client = new ElevenLabsClient();

let failed = 0;
for (const { spec, file } of jobs) {
  try {
    const audio = await client.textToSoundEffects.convert({
      text: spec.text,
      modelId: spec.modelId,
      durationSeconds: spec.durationSeconds,
      promptInfluence: spec.promptInfluence,
      loop: spec.loop ?? false,
      outputFormat: spec.outputFormat,
    });
    const chunks = [];
    for await (const chunk of audio) chunks.push(Buffer.from(chunk));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.concat(chunks));
    // Provenance sidecar: prompt + model + date, used for CREDITS.md
    await writeFile(
      file.replace(/\.[^.]+$/, '.json'),
      JSON.stringify(
        { source: 'ElevenLabs Sound Effects (AI-generated)', model: spec.modelId, prompt: spec.text, durationSeconds: spec.durationSeconds, generatedAt: new Date().toISOString() },
        null,
        2,
      ) + '\n',
    );
    console.log(`✓ ${spec.id}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${spec.id}: ${err?.statusCode ?? ''} ${err?.message ?? err}`);
  }
}
await import('./build-audio-index.mjs');
process.exit(failed ? 1 : 0);
