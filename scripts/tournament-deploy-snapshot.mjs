#!/usr/bin/env node
/**
 * Build and deploy a frozen per-season Cloudflare Pages snapshot whose game engine
 * and 3D assets are permanently pinned to the current git commit, while replays load
 * from Cloudflare R2 (`VITE_REPLAY_BASE_URL`).
 *
 * Usage:
 *   npm run tournament:deploy-snapshot -- --season s1 --replay-base-url https://replays.kittybrawl.com
 *   npm run tournament:deploy-snapshot -- --season s1 --replay-base-url https://replays.kittybrawl.com --build-only
 */
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function printHelp() {
  console.log(`Kitty Brawl Frozen Season Snapshot Deployer (Cloudflare Pages)

Usage:
  npm run tournament:deploy-snapshot -- --season s1 --replay-base-url https://replays.kittybrawl.com

Options:
  --season <id>             Season ID (required, e.g. s1)
  --replay-base-url <url>   Public R2 base URL (or set R2_PUBLIC_URL / VITE_REPLAY_BASE_URL in .env)
  --project <name>          Cloudflare Pages project name (default: kittybrawl)
  --branch <name>           Cloudflare Pages branch name (default: <season>, yields https://<branch>.<project>.pages.dev)
  --main-site-url <url>     Destination for "Back to site" (default: https://kittybrawl.com/#tournament)
  --build-only              Build dist/ with snapshot env vars without running wrangler deploy
  --help, -h                Show this help message`);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--build-only') opts.buildOnly = true;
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

function gitInfo() {
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
    }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
    }).trim();
    return { sha, dirty: dirty.length > 0 };
  } catch {
    return { sha: 'unknown', dirty: false };
  }
}

function runCommand(cmd, args, env) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    env,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.season) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const season = String(opts.season).replace(/^\/+|\/+$/g, '');
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(season)) {
    throw new Error(`--season must be alphanumeric/hyphens (got "${season}")`);
  }

  const replayBaseUrl = (
    opts['replay-base-url'] ??
    process.env.R2_PUBLIC_URL ??
    process.env.VITE_REPLAY_BASE_URL ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  if (!replayBaseUrl) {
    throw new Error(
      'Missing --replay-base-url (or R2_PUBLIC_URL / VITE_REPLAY_BASE_URL env var).'
    );
  }

  const project = (opts.project ?? 'kittybrawl').trim();
  const branch = (opts.branch ?? season).trim().toLowerCase();
  const mainSiteUrl = (opts['main-site-url'] ?? 'https://kittybrawl.com/#tournament').trim();

  const { sha, dirty } = gitInfo();
  console.log(
    `Building frozen snapshot for season "${season}" (commit ${sha}${dirty ? ', dirty working tree' : ''})\n` +
      `  VITE_REPLAY_BASE_URL = ${replayBaseUrl}\n` +
      `  VITE_REPLAY_SEASON   = ${season}\n` +
      `  VITE_REPLAY_ARCHIVE  = 1\n` +
      `  VITE_MAIN_SITE_URL   = ${mainSiteUrl}\n`
  );
  if (dirty) {
    console.warn(
      '! Working tree has uncommitted changes. Consider committing & tagging this exact commit (e.g. `git tag season-' +
        season +
        '`).\n'
    );
  }

  const buildEnv = {
    ...process.env,
    VITE_REPLAY_BASE_URL: replayBaseUrl,
    VITE_REPLAY_SEASON: season,
    VITE_REPLAY_ARCHIVE: '1',
    VITE_MAIN_SITE_URL: mainSiteUrl,
  };

  runCommand('npm', ['run', 'build'], buildEnv);

  if (opts.buildOnly) {
    console.log(
      `\nBuild complete (dist/). Preview locally with:\n  npm run preview\n`
    );
    return;
  }

  console.log(`\nDeploying frozen snapshot to Cloudflare Pages (${project} / branch "${branch}")...`);
  runCommand(
    'npx',
    [
      '--yes',
      'wrangler@4',
      'pages',
      'deploy',
      'dist',
      `--project-name=${project}`,
      `--branch=${branch}`,
    ],
    process.env
  );

  const snapshotUrl = `https://${branch}.${project}.pages.dev/play?replay=1`;
  console.log(
    `\nFrozen snapshot deployed!\n` +
      `  Permanent URL: ${snapshotUrl}\n\n` +
      `To link this season on the main site (src/landing/content.ts), add:\n\n` +
      `  {\n` +
      `    id: '${season}',\n` +
      `    name: 'Season ${season.replace(/^s/i, '')} Replays',\n` +
      `    nameZh: '第 ${season.replace(/^s/i, '')} 届锦标赛回放（${season.toUpperCase()}）',\n` +
      `    url: '${snapshotUrl}',\n` +
      `    note: 'Frozen engine snapshot · Full qualifiers & playoffs',\n` +
      `    noteZh: '比赛原版引擎快照 · 完整资格赛与淘汰赛回放',\n` +
      `  },\n`
  );
}

try {
  main();
} catch (err) {
  console.error(err?.stack ?? err?.message ?? err);
  process.exit(1);
}
