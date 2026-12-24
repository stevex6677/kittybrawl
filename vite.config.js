import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { getLanAddresses } from './scripts/lanAddresses.mjs';
import {
  buildReplayIndex,
  discoverReplayEntries,
  resolveReplayFilePath,
} from './scripts/replay-manifest.mjs';

const SETTINGS_FILE = fileURLToPath(
  new URL('./config/settings.json', import.meta.url)
);

function replayApiPlugin() {
  /** @type {Map<string, { mtimeMs: number; size: number; item: any }>} */
  const metaCache = new Map();
  /** @type {Map<string, { mtimeMs: number; size: number; matches: Map<string, any> }>} */
  const leagueCache = new Map();

  return {
    name: 'kitty-brawl-replay-api',
    configureServer(server) {
      server.middlewares.use('/__api/replays', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        const urlPath = (req.url || '/').split('?')[0];
        if (urlPath === '/' || urlPath === '') {
          try {
            const entries = discoverReplayEntries();
            const items = buildReplayIndex(entries, { metaCache, leagueCache });
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(items));
          } catch (err) {
            res.statusCode = 500;
            res.end(err instanceof Error ? err.message : 'Failed to list replays');
          }
          return;
        }

        const requestedKey = decodeURIComponent(urlPath.slice(1));
        if (!requestedKey.endsWith('.replay.json')) {
          res.statusCode = 400;
          res.end('Invalid replay filename');
          return;
        }
        const fullPath = resolveReplayFilePath(requestedKey);
        if (!fullPath) {
          res.statusCode = 404;
          res.end('Replay not found');
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(fs.readFileSync(fullPath, 'utf8'));
      });
    },
  };
}

/**
 * On frozen season archive deployments (`VITE_REPLAY_ARCHIVE=1`), visiting `/`
 * redirects straight into the Replay Library (`/play?replay=1`) without flashing
 * the marketing homepage. Normal `main` builds are untouched.
 */
function replayArchiveRedirectPlugin() {
  return {
    name: 'kitty-brawl-replay-archive-redirect',
    transformIndexHtml(html, ctx) {
      const isArchive =
        process.env.VITE_REPLAY_ARCHIVE === '1' ||
        process.env.VITE_REPLAY_ARCHIVE === 'true';
      if (!isArchive) return html;
      const filename = ctx.filename ? path.basename(ctx.filename) : '';
      if (filename !== 'index.html') return html;
      const redirectScript =
        `<script>(function(){var p=new URLSearchParams(location.search);if(!p.has('replay'))p.set('replay','1');location.replace('/play?'+p);})();</script>`;
      return html.replace('<head>', `<head>\n    ${redirectScript}`);
    },
  };
}

function readSettingsFromDisk() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      game: parsed && typeof parsed.game === 'object' ? parsed.game : {},
      gesture:
        parsed && typeof parsed.gesture === 'object' ? parsed.gesture : {},
    };
  } catch {
    return { game: {}, gesture: {} };
  }
}

function settingsFileSyncPlugin() {
  let lastApiWrite = { content: '', clientId: '' };

  return {
    name: 'kitty-brawl-settings-sync',
    configureServer(server) {
      server.middlewares.use('/__api/settings', (req, res) => {
        if (req.method === 'GET') {
          const current = readSettingsFromDisk();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(current));
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        let body = '';
        let aborted = false;
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 65536) {
            aborted = true;
            res.statusCode = 413;
            res.end('Payload Too Large');
            req.destroy();
          }
        });

        req.on('end', () => {
          if (aborted) return;
          try {
            const payload = JSON.parse(body || '{}');
            const current = readSettingsFromDisk();

            const nextGame =
              payload.game && typeof payload.game === 'object'
                ? { ...current.game, ...payload.game }
                : current.game;
            const nextGesture =
              payload.gesture && typeof payload.gesture === 'object'
                ? { ...current.gesture, ...payload.gesture }
                : current.gesture;

            if (
              typeof nextGame.maxSpeed === 'number' &&
              !(payload.gesture && 'moveSpeedMax' in payload.gesture)
            ) {
              nextGesture.moveSpeedMax = nextGame.maxSpeed;
            }

            const next = {
              game: nextGame,
              gesture: nextGesture,
            };
            const serialized = JSON.stringify(next, null, 2) + '\n';
            const existingRaw = fs.existsSync(SETTINGS_FILE)
              ? fs.readFileSync(SETTINGS_FILE, 'utf8')
              : '';

            if (serialized !== existingRaw) {
              fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
              lastApiWrite = {
                content: serialized,
                clientId:
                  typeof payload.clientId === 'string' ? payload.clientId : '',
              };
              fs.writeFileSync(SETTINGS_FILE, serialized, 'utf8');
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Invalid JSON',
              })
            );
          }
        });
      });
    },
    async handleHotUpdate(ctx) {
      if (path.resolve(ctx.file) !== path.resolve(SETTINGS_FILE)) {
        return undefined;
      }

      // Invalidate cached JSON module so subsequent page loads serve the updated file
      for (const mod of ctx.modules) {
        ctx.server.moduleGraph.invalidateModule(mod);
      }

      try {
        const raw = await ctx.read();
        if (!raw.trim()) return [];
        const parsed = JSON.parse(raw);
        const sourceClientId =
          raw === lastApiWrite.content ? lastApiWrite.clientId : null;

        ctx.server.ws.send({
          type: 'custom',
          event: 'kitty-brawl:settings-updated',
          data: {
            settings: parsed,
            sourceClientId,
          },
        });
      } catch {
        // Ignore transient or mid-save JSON syntax errors while editing
      }

      // Suppress full-page reload so active webcam / MediaPipe session stays alive
      return [];
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [settingsFileSyncPlugin(), replayApiPlugin(), replayArchiveRedirectPlugin()],
  define: {
    // Lets the phone QR code use a LAN IP when the dev page is opened via localhost.
    // Always empty in builds so the static output contains no machine-specific data.
    __DEV_LAN_HOSTS__: JSON.stringify(command === 'serve' ? getLanAddresses() : []),
  },
  server: {
    host: true,
  },
  preview: {
    host: true,
  },
  build: {
    rollupOptions: {
      input: {
        landing: fileURLToPath(new URL('./index.html', import.meta.url)),
        main: fileURLToPath(new URL('./play.html', import.meta.url)),
        controller: fileURLToPath(new URL('./controller.html', import.meta.url)),
        gamepadTest: fileURLToPath(new URL('./gamepad-test.html', import.meta.url)),
      },
    },
  },
}));
