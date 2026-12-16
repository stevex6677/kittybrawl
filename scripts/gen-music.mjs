#!/usr/bin/env node
/**
 * Generate music with the ElevenLabs Music API from scripts/music-manifest.json.
 *
 *   npm run gen:music -- --dry-run      # list tracks + estimated credits
 *   npm run gen:music -- --only menu    # ids starting with this prefix
 *   npm run gen:music -- --force        # regenerate existing files
 *
 * Tracks with `chunks` use a composition plan (section-by-section control); tracks with
 * `prompt` use plain prompt mode with forced instrumental (used for short stingers).
 * Build-time only: ELEVENLABS_API_KEY is loaded from .env by the npm script.
 */
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSharedEnv } from './load-env.mjs';

const CREDITS_PER_MINUTE = 900; // approximate, from the ElevenLabs pricing FAQ

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
loadSharedEnv(root);
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;

const m = JSON.parse(await readFile(join(root, 'scripts/music-manifest.json'), 'utf8'));
const exists = async (p) => access(p).then(() => true, () => false);
const lengthMs = (t) => t.lengthMs ?? t.chunks.reduce((s, c) => s + c.durationMs, 0);

const jobs = [];
for (const t of m.tracks) {
  if (only && !t.id.startsWith(only)) continue;
  const file = join(root, m.defaults.outDir, `${t.id}.mp3`);
  if (!force && (await exists(file))) continue;
  jobs.push({ t, file });
}
const totalMs = jobs.reduce((s, { t }) => s + lengthMs(t), 0);
console.log(`${jobs.length} track(s), ${(totalMs / 1000).toFixed(0)} s total, estimated ~${Math.ceil((totalMs / 60000) * CREDITS_PER_MINUTE)} credits.`);
for (const { t } of jobs) console.log(`  - ${t.id} (${(lengthMs(t) / 1000).toFixed(0)} s)`);
if (dryRun || jobs.length === 0) process.exit(0);

if (!process.env.ELEVENLABS_API_KEY) {
  console.error('ELEVENLABS_API_KEY is not set. Run `npx -y @elevenlabs/cli@latest onboard init` first.');
  process.exit(1);
}
const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');
const client = new ElevenLabsClient();

function planFor(t) {
  return {
    chunks: t.chunks.map((c, i) => {
      // Never pass bare prose in `text` for instrumental tracks — ElevenLabs music_v2_5
      // sings any plain text outside [Section] / {direction} brackets as lyrics!
      const raw = (c.text ?? '').trim();
      const bracketMatch = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
      const sectionTag = bracketMatch ? `[Instrumental ${bracketMatch[1].replace(/^Instrumental\s+/i, '')}]` : '[Instrumental]';
      const direction = bracketMatch ? bracketMatch[2].trim() : '';
      const baseStyles = i === 0
        ? [...(t.themeStyles ?? m.themeStyles), ...c.styles, 'great production quality']
        : ['instrumental', 'no vocals', ...c.styles];
      if (direction) baseStyles.push(direction);
      return {
        text: sectionTag,
        durationMs: c.durationMs,
        positiveStyles: [...new Set(baseStyles)],
        negativeStyles: m.negativeStyles,
        contextAdherence: 'high',
      };
    }),
  };
}

let failed = 0;
for (const { t, file } of jobs) {
  try {
    const request = t.chunks
      ? { compositionPlan: planFor(t), seed: t.seed, modelId: m.defaults.modelId, outputFormat: m.defaults.outputFormat }
      : { prompt: t.prompt, musicLengthMs: t.lengthMs, forceInstrumental: true, modelId: m.defaults.modelId, outputFormat: m.defaults.outputFormat };
    const audio = await client.music.compose(request);
    const chunks = [];
    for await (const chunk of audio) chunks.push(Buffer.from(chunk));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.concat(chunks));
    await writeFile(
      file.replace(/\.mp3$/, '.json'),
      JSON.stringify(
        { source: 'ElevenLabs Music (AI-generated)', model: m.defaults.modelId, loop: !!t.loop, request: t.chunks ? { chunks: t.chunks, themeStyles: m.themeStyles, seed: t.seed } : { prompt: t.prompt }, generatedAt: new Date().toISOString() },
        null,
        2,
      ) + '\n',
    );
    console.log(`✓ ${t.id}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${t.id}: ${err?.statusCode ?? ''} ${err?.message ?? err} ${err?.body ? JSON.stringify(err.body) : ''}`);
  }
}
await import('./build-audio-index.mjs');
process.exit(failed ? 1 : 0);
