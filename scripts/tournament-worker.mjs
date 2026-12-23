// Persistent worker_threads executor for parallel Plan-A series runs & replay profiling.
import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import {
  createTournamentViteServer,
  loadTeamAgentFactory,
  saveReplayFile,
} from './tournament-loader.mjs';

if (!parentPort) {
  throw new Error('tournament-worker.mjs must be run inside worker_threads.');
}

let server = null;
let tournament = null;
const factoryCache = new Map();

async function ensureBooted() {
  if (server && tournament) return;
  server = await createTournamentViteServer();
  tournament = await server.ssrLoadModule('/src/tournament/index.ts');
}

async function getFactory(entryId) {
  let fac = factoryCache.get(entryId);
  if (!fac) {
    fac = await loadTeamAgentFactory(server, entryId, { warnMismatch: false });
    factoryCache.set(entryId, fac);
  }
  return fac;
}

function verifyDeterminism(replay) {
  const eng = tournament.createReplayEngine(replay);
  for (let i = 0; i < replay.frames.length; i++) {
    const frames = replay.frames[i].map((c) => tournament.decodeControlFrame(c));
    eng.step(replay.dt, frames);
  }
  for (const cat of replay.summary.cats) {
    const p = eng.players[cat.playerId];
    const hpDiff = Math.abs(Math.round(Math.max(0, p.hp) * 10) / 10 - cat.finalHp);
    if (hpDiff > 0.01) {
      throw new Error(
        `Replay determinism mismatch on slot ${cat.playerId} (${cat.breed}): expected hp=${cat.finalHp}, got ${p.hp}`
      );
    }
  }
}

parentPort.on('message', async (msg) => {
  if (!msg || msg.type === 'shutdown') {
    if (server) {
      try {
        await server.close();
      } catch {
        // ignore
      }
    }
    process.exit(0);
  }

  try {
    await ensureBooted();

    if (msg.type === 'run-series') {
      const facA = await getFactory(msg.aId);
      const facB = await getFactory(msg.bId);
      const recordReplay = Boolean(msg.saveReplays || msg.verifyReplay);

      const subSeriesList = msg.singleDraft
        ? [
            tournament.runTournamentSeries(facA, facB, {
              mapPool: msg.mapPool,
              seed: msg.seed,
              maxSeconds: msg.maxSeconds,
              swapSides: true,
              fixedDraft: msg.fixedDraft ?? undefined,
              recordReplay,
              recordDebugTraces: Boolean(msg.recordDebugTraces),
            }),
          ]
        : tournament.runPairedTournamentSeries(facA, facB, {
            mapPool: msg.mapPool,
            seed: msg.seed,
            maxSeconds: msg.maxSeconds,
            swapSides: true,
            fixedDraft: msg.fixedDraft ?? undefined,
            recordReplay,
            recordDebugTraces: Boolean(msg.recordDebugTraces),
          }).series;

      let verifiedCount = 0;
      const compactSubSeries = subSeriesList.map((sub) => ({
        seed: sub.seed,
        firstPickEntry: sub.firstPickEntry,
        entryBreeds: sub.entryBreeds,
        draft: sub.draft,
        wins: sub.wins,
        draws: sub.draws,
        games: sub.games.map((g) => {
          if (msg.verifyReplay && g.replay) {
            verifyDeterminism(g.replay);
            verifiedCount++;
          }
          let replayFile = null;
          if (msg.saveReplays && g.replay) {
            replayFile = saveReplayFile(g.replay, undefined, msg.bundleReplaysDir || undefined).filename;
          }
          return {
            mapId: g.mapId,
            swapped: g.swapped,
            redEntry: g.redEntry,
            blueEntry: g.blueEntry,
            summary: g.summary,
            replayFile,
          };
        }),
      }));

      parentPort.postMessage({
        ok: true,
        jobId: msg.jobId,
        subSeries: compactSubSeries,
        verifiedCount,
      });
      return;
    }

    if (msg.type === 'profile-replays') {
      const results = [];
      for (const item of msg.items) {
        const parsed = JSON.parse(fs.readFileSync(item.replayPath, 'utf8'));
        const acc = tournament.extractSingleReplayProfileAcc(parsed);
        results.push({
          cacheKey: item.cacheKey,
          replayPath: item.replayPath,
          acc,
        });
      }
      parentPort.postMessage({
        ok: true,
        jobId: msg.jobId,
        results,
      });
      return;
    }

    throw new Error(`Unknown worker message type: ${msg.type}`);
  } catch (err) {
    parentPort.postMessage({
      ok: false,
      jobId: msg.jobId,
      error: err instanceof Error ? err.stack || err.message : String(err),
    });
  }
});
