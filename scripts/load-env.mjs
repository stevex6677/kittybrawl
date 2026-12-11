import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * Loads ELEVENLABS_API_KEY (and any other build-time secrets) without requiring
 * a separate `.env` copy in every git worktree.
 *
 * Lookup order (first existing file wins for unset variables):
 *   1. Already-set `process.env` (e.g. shell / CI)
 *   2. Current worktree's `.env`
 *   3. Main repository's `.env` (via `git rev-parse --git-common-dir`)
 *   4. User-level shared `~/.config/kitty-brawl/.env`
 */
export function loadSharedEnv(worktreeRoot) {
  if (process.env.ELEVENLABS_API_KEY) return;

  const candidates = [join(worktreeRoot, '.env')];

  try {
    const commonDir = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: worktreeRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    if (commonDir) {
      const mainRepoEnv = resolve(dirname(commonDir), '.env');
      if (!candidates.includes(mainRepoEnv)) candidates.push(mainRepoEnv);
    }
  } catch {
    // Not inside a git worktree or git unavailable; fall through to user config
  }

  candidates.push(join(homedir(), '.config', 'kitty-brawl', '.env'));

  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch {
      // Ignore unreadable env file and try next fallback
    }
    if (process.env.ELEVENLABS_API_KEY) return;
  }
}
