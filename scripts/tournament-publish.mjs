#!/usr/bin/env node
/**
 * Export a tournament season's replays into a gzip-compressed static bundle
 * (index.json + *.replay.json) and optionally upload directly to Cloudflare R2.
 *
 * Usage:
 *   # Stage gzipped files locally & print upload commands:
 *   npm run tournament:publish -- --season s1
 *
 *   # Stage + upload directly to Cloudflare R2 (reads R2_* vars from .env / env):
 *   npm run tournament:publish -- --season s1 --upload-r2
 *
 * Required env vars for `--upload-r2`:
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import {
  buildReplayIndex,
  discoverReplayEntries,
  RESULTS_DIR,
} from './replay-manifest.mjs';

const gzipAsync = promisify(zlib.gzip);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function printHelp() {
  console.log(`Kitty Brawl Tournament Replay Publisher (Cloudflare R2)

Usage:
  npm run tournament:publish -- --season s1
  npm run tournament:publish -- --season s1 --upload-r2 [--concurrency 24]

Options:
  --season <id>         Season folder name under tournament/results/ (required, e.g. s1)
  --source <dir>        Override tournament/results root directory
  --out <dir>           Staging directory for gzipped files (default: .publish-replays/<season>)
  --upload-r2           Upload staged files directly to Cloudflare R2 via S3 API
  --bucket <name>       Override R2_BUCKET env var
  --concurrency <n>     Parallel gzip/upload workers (default: 24)
  --force               Re-compress / re-upload files even if cached in staging ledger
  --clean               Delete staging directory after a successful --upload-r2 run
  --help, -h            Show this help message

Environment variables (for --upload-r2, loaded automatically from .env if present):
  R2_ACCOUNT_ID         Cloudflare account ID
  R2_ACCESS_KEY_ID      R2 S3 API Access Key ID
  R2_SECRET_ACCESS_KEY  R2 S3 API Secret Access Key
  R2_BUCKET             Target R2 bucket name (e.g. kittybrawl-replays)
  R2_PUBLIC_URL         Optional public base URL (e.g. https://replays.kittybrawl.com)`);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--upload-r2') opts.uploadR2 = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--clean') opts.clean = true;
    else if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[++i];
      if (val === undefined) throw new Error(`Missing value for ${a}`);
      opts[key] = val;
    } else {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }
  return opts;
}

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function runPool(items, concurrency, worker) {
  let nextIdx = 0;
  let done = 0;
  const total = items.length;
  const limit = Math.max(1, Math.min(concurrency, total || 1));

  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= total) return;
      await worker(items[idx], idx, () => ++done);
    }
  });
  await Promise.all(runners);
}

// --- Minimal AWS SigV4 PUT for Cloudflare R2 S3 API (zero external dependencies) ---

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Segment(seg) {
  return encodeURIComponent(seg).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectPath(bucket, key) {
  const parts = [bucket, ...key.replace(/^\/+/, '').split('/').filter(Boolean)];
  return '/' + parts.map(encodeRfc3986Segment).join('/');
}

async function putR2Object({
  accountId,
  accessKeyId,
  secretAccessKey,
  bucket,
  key,
  body,
  contentType,
  contentEncoding,
  cacheControl,
}) {
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = encodeObjectPath(bucket, key);
  const url = `https://${host}${canonicalUri}`;
  const payloadHash = sha256Hex(body);

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    const headers = {
      'cache-control': cacheControl,
      'content-encoding': contentEncoding,
      'content-type': contentType,
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');
    const canonicalRequest = [
      'PUT',
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, 'auto');
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign)
      .digest('hex');

    const authorization =
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          'Cache-Control': cacheControl,
          'Content-Encoding': contentEncoding,
          'Content-Type': contentType,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': amzDate,
          Authorization: authorization,
        },
        body,
      });

      if (res.ok) return;
      const errText = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        throw new Error(`R2 PUT ${key} failed (${res.status}): ${errText.slice(0, 300)}`);
      }
    } catch (err) {
      if (attempt === maxAttempts) throw err;
    }

    const delayMs = 400 * 2 ** (attempt - 1) + Math.floor(Math.random() * 200);
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

function readJsonIfExists(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.season) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const season = String(opts.season).replace(/^\/+|\/+$/g, '');
  if (!season || season.includes('..') || season.includes('/') || season.includes('\\')) {
    throw new Error(`Invalid --season value: "${opts.season}"`);
  }

  const resultsDir = opts.source ? path.resolve(opts.source) : RESULTS_DIR;
  const outDir = opts.out
    ? path.resolve(opts.out)
    : path.join(ROOT_DIR, '.publish-replays', season);
  const concurrency = Math.max(1, Number(opts.concurrency ?? 24) || 24);
  const force = Boolean(opts.force);

  const t0 = Date.now();
  const entries = discoverReplayEntries({ resultsDir, season });
  if (entries.length === 0) {
    throw new Error(
      `No .replay.json files found for season "${season}" under ${path.join(resultsDir, season)}`
    );
  }

  console.log(`Found ${entries.length.toLocaleString()} replays for season "${season}"`);
  const items = buildReplayIndex(entries);
  if (items.length !== entries.length) {
    console.warn(
      `! Warning: ${entries.length - items.length} replay file(s) could not be indexed and were skipped.`
    );
  }

  const stageCounts = new Map();
  for (const it of items) {
    const st = it.stage ?? '(root)';
    stageCounts.set(st, (stageCounts.get(st) ?? 0) + 1);
  }
  console.log(
    `  Stages: ${[...stageCounts.entries()].map(([k, n]) => `${k}=${n}`).join(', ')}`
  );

  fs.mkdirSync(outDir, { recursive: true });
  const stagingCachePath = path.join(outDir, '.staging-cache.json');
  const stagingCache = force ? {} : readJsonIfExists(stagingCachePath, {});

  // 1. Gzip all replay files into `<outDir>/<key>` (preserving exact R2 object keys)
  let totalRawBytes = 0;
  let totalGzBytes = 0;
  let reusedCount = 0;
  let compressedCount = 0;

  const entryByKey = new Map(entries.map((e) => [e.key, e]));
  const publishList = items.map((it) => entryByKey.get(it.filename)).filter(Boolean);

  await runPool(publishList, concurrency, async (entry, _idx, tickDone) => {
    const destPath = path.join(outDir, entry.key);
    const st = fs.statSync(entry.fullPath);
    const cached = stagingCache[entry.key];

    if (
      cached &&
      cached.mtimeMs === st.mtimeMs &&
      cached.rawBytes === st.size &&
      fs.existsSync(destPath)
    ) {
      totalRawBytes += cached.rawBytes;
      totalGzBytes += cached.gzBytes;
      reusedCount++;
    } else {
      const raw = fs.readFileSync(entry.fullPath);
      const gz = await gzipAsync(raw, { level: 6 });
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, gz);
      stagingCache[entry.key] = {
        mtimeMs: st.mtimeMs,
        rawBytes: raw.byteLength,
        gzBytes: gz.byteLength,
      };
      totalRawBytes += raw.byteLength;
      totalGzBytes += gz.byteLength;
      compressedCount++;
    }

    const done = tickDone();
    if (done % 500 === 0 || done === publishList.length) {
      process.stdout.write(
        `\r  Gzipping replays: ${done.toLocaleString()} / ${publishList.length.toLocaleString()}`
      );
    }
  });
  process.stdout.write('\n');

  // 2. Write gzipped `<season>/index.json`
  const indexKey = `${season}/index.json`;
  const indexPath = path.join(outDir, indexKey);
  const indexRaw = Buffer.from(JSON.stringify(items), 'utf8');
  const indexGz = await gzipAsync(indexRaw, { level: 9 });
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, indexGz);
  fs.writeFileSync(stagingCachePath, JSON.stringify(stagingCache));

  const ratio = totalRawBytes > 0 ? (totalRawBytes / Math.max(1, totalGzBytes)).toFixed(2) : '1.00';
  const stageSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `Staged in ${stageSec}s -> ${outDir}\n` +
      `  Replays: ${publishList.length.toLocaleString()} (${compressedCount} newly gzipped, ${reusedCount} cached)\n` +
      `  Replay size: ${formatBytes(totalRawBytes)} raw -> ${formatBytes(totalGzBytes)} gzip (${ratio}x smaller)\n` +
      `  Index size:  ${formatBytes(indexRaw.byteLength)} raw -> ${formatBytes(indexGz.byteLength)} gzip (${indexKey})`
  );

  // 3. Upload to Cloudflare R2 if requested
  if (opts.uploadR2) {
    const accountId = process.env.R2_ACCOUNT_ID?.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const bucket = (opts.bucket ?? process.env.R2_BUCKET ?? '').trim();

    const missing = [
      !accountId && 'R2_ACCOUNT_ID',
      !accessKeyId && 'R2_ACCESS_KEY_ID',
      !secretAccessKey && 'R2_SECRET_ACCESS_KEY',
      !bucket && 'R2_BUCKET',
    ].filter(Boolean);
    if (missing.length > 0) {
      throw new Error(
        `Missing R2 credentials (${missing.join(', ')}). Add them to .env or your shell environment.`
      );
    }

    const ledgerPath = path.join(outDir, `.r2-uploaded-${bucket}.json`);
    const ledger = force ? {} : readJsonIfExists(ledgerPath, {});
    const toUpload = [];
    let skipped = 0;

    for (const entry of publishList) {
      const meta = stagingCache[entry.key];
      const prev = ledger[entry.key];
      if (prev && prev.mtimeMs === meta.mtimeMs && prev.gzBytes === meta.gzBytes) {
        skipped++;
      } else {
        toUpload.push(entry);
      }
    }

    console.log(
      `Uploading to R2 bucket "${bucket}" (${toUpload.length.toLocaleString()} replay files, ${skipped.toLocaleString()} already uploaded, concurrency=${concurrency})...`
    );
    const u0 = Date.now();
    let uploadedSinceSave = 0;

    if (toUpload.length > 0) {
      await runPool(toUpload, concurrency, async (entry, _idx, tickDone) => {
        const body = fs.readFileSync(path.join(outDir, entry.key));
        await putR2Object({
          accountId,
          accessKeyId,
          secretAccessKey,
          bucket,
          key: entry.key,
          body,
          contentType: 'application/json',
          contentEncoding: 'gzip',
          cacheControl: 'public, max-age=31536000, immutable',
        });
        const meta = stagingCache[entry.key];
        ledger[entry.key] = { mtimeMs: meta.mtimeMs, gzBytes: meta.gzBytes };
        uploadedSinceSave++;
        if (uploadedSinceSave >= 200) {
          uploadedSinceSave = 0;
          fs.writeFileSync(ledgerPath, JSON.stringify(ledger));
        }
        const done = tickDone();
        if (done % 100 === 0 || done === toUpload.length) {
          process.stdout.write(
            `\r  Uploaded replays: ${done.toLocaleString()} / ${toUpload.length.toLocaleString()}`
          );
        }
      });
      process.stdout.write('\n');
      fs.writeFileSync(ledgerPath, JSON.stringify(ledger));
    }

    // Always upload index.json last so visitors never see broken links mid-upload
    await putR2Object({
      accountId,
      accessKeyId,
      secretAccessKey,
      bucket,
      key: indexKey,
      body: indexGz,
      contentType: 'application/json',
      contentEncoding: 'gzip',
      cacheControl: 'public, max-age=300',
    });

    const upSec = ((Date.now() - u0) / 1000).toFixed(1);
    console.log(`Uploaded ${toUpload.length.toLocaleString()} replays + ${indexKey} to R2 in ${upSec}s.`);

    if (opts.clean) {
      fs.rmSync(outDir, { recursive: true, force: true });
      console.log(`Cleaned staging directory: ${outDir}`);
    }

    const publicUrl = (process.env.R2_PUBLIC_URL ?? 'https://replays.kittybrawl.com').replace(/\/+$/, '');
    console.log(
      `\nNext step — deploy the frozen code snapshot for "${season}":\n` +
        `  npm run tournament:deploy-snapshot -- --season ${season} --replay-base-url ${publicUrl}\n`
    );
    return;
  }

  const bucketHint = (opts.bucket ?? process.env.R2_BUCKET ?? 'kittybrawl-replays').trim();
  const relOut = path.relative(ROOT_DIR, outDir) || outDir;
  console.log(
    `\nNext step — upload to Cloudflare R2 using EITHER:\n\n` +
      `  Option A (built-in parallel uploader, requires R2_* in .env):\n` +
      `    npm run tournament:publish -- --season ${season} --upload-r2\n\n` +
      `  Option B (rclone):\n` +
      `    rclone copy ${relOut}/${season} r2:${bucketHint}/${season} \\\n` +
      `      --exclude "index.json" --transfers 64 --checkers 64 --fast-list \\\n` +
      `      --header-upload "Content-Type: application/json" \\\n` +
      `      --header-upload "Content-Encoding: gzip" \\\n` +
      `      --header-upload "Cache-Control: public, max-age=31536000, immutable"\n` +
      `    rclone copyto ${relOut}/${season}/index.json r2:${bucketHint}/${season}/index.json \\\n` +
      `      --header-upload "Content-Type: application/json" \\\n` +
      `      --header-upload "Content-Encoding: gzip" \\\n` +
      `      --header-upload "Cache-Control: public, max-age=300"\n`
  );
}

main().catch((err) => {
  console.error(err?.stack ?? err?.message ?? err);
  process.exit(1);
});
