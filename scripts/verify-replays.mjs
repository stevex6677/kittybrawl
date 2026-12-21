#!/usr/bin/env node
/**
 * Deterministic per-frame replay regression verifier.
 *
 * Uses the tournament SDK's `createReplayEngine` and `decodeControlFrame` to step
 * every `.replay.json` frame-by-frame in Node and verify bit-for-bit identical
 * gameplay state across refactors.
 *
 * Usage:
 *   # 1. Record a per-frame baseline before refactoring:
 *   node scripts/verify-replays.mjs --record /tmp/refactor-baseline
 *
 *   # 2. Verify every frame matches the recorded baseline after each change:
 *   node scripts/verify-replays.mjs --verify /tmp/refactor-baseline
 *
 *   # 3. Standalone summary check (without a trace baseline):
 *   node scripts/verify-replays.mjs tournament/replays
 *
 * Options:
 *   --record <dir>      Record per-frame gameplay digests for all replays in <dir>
 *   --verify <dir>      Compare every frame against the recorded baseline trace
 *   --baseline <file>   Trace file path (default: <dir>/baseline.trace.bin)
 *   --workers <N>       Worker threads (default: CPU cores - 2, capped at 12)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');

const CHANNEL_NAMES = [
  'meta',
  'cat#0',
  'cat#1',
  'cat#2',
  'cat#3',
  'cat#4',
  'cat#5',
  'darts',
  'boxes',
  'tomes',
  'world',
];
const NUM_CHANNELS = CHANNEL_NAMES.length; // 11 uint32 hashes per tick

// Exact IEEE-754 float64 -> two uint32 words converter for bit-exact hashing
const f64View = new Float64Array(1);
const u32View = new Uint32Array(f64View.buffer);

class ChannelHasher {
  constructor() {
    this.h1 = 0x811c9dc5;
    this.h2 = 0x9e3779b9;
  }
  reset() {
    this.h1 = 0x811c9dc5;
    this.h2 = 0x9e3779b9;
  }
  u32(v) {
    const x = v >>> 0;
    this.h1 = Math.imul(this.h1 ^ x, 0x01000193) >>> 0;
    this.h2 = Math.imul(this.h2 ^ ((x << 13) | (x >>> 19)), 0x85ebca6b) >>> 0;
  }
  num(v) {
    if (v === undefined || v === null) {
      this.u32(0xdead0001);
      return;
    }
    if (Number.isNaN(v)) {
      this.u32(0xdead0002);
      return;
    }
    f64View[0] = v === 0 ? 0 : v; // normalize -0 to +0
    this.u32(u32View[0]);
    this.u32(u32View[1]);
  }
  bool(v) {
    this.u32(v ? 0x51a10001 : 0x51a10000);
  }
  str(v) {
    if (v === undefined || v === null) {
      this.u32(0xdead0003);
      return;
    }
    const s = String(v);
    this.u32(s.length);
    for (let i = 0; i < s.length; i++) this.u32(s.charCodeAt(i));
  }
  digest() {
    let x = (this.h1 ^ this.h2) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  }
}

const hasher = new ChannelHasher();

function hashTickInto(engine, out, offset) {
  // Channel 0: meta
  hasher.reset();
  hasher.num(engine.simTime);
  hasher.str(engine.winnerId);
  hasher.num(engine.winnerTeam);
  out[offset + 0] = hasher.digest();

  // Channels 1..6: cats 0..5
  for (let i = 0; i < 6; i++) {
    hasher.reset();
    const p = engine.players[i];
    if (p) {
      hasher.num(p.pos.x);
      hasher.num(p.pos.y);
      hasher.num(p.vel.x);
      hasher.num(p.vel.y);
      hasher.num(p.z);
      hasher.num(p.vz);
      hasher.num(p.groundZ);
      hasher.num(p.facingAngle);
      hasher.num(p.hp);
      hasher.num(p.maxHp);
      hasher.num(p.energy);
      hasher.num(p.maxEnergy);
      hasher.num(p.springs);
      hasher.str(p.jumpPhase);
      hasher.num(p.jumpCooldownTimer);
      hasher.num(p.dashTimer);
      hasher.num(p.dashCooldownTimer);
      hasher.str(p.meleePhase);
      hasher.num(p.meleePhaseTimer);
      hasher.num(p.meleeCooldownTimer);
      hasher.num(p.hitstunTimer);
      hasher.num(p.knockbackLockTimer);
      hasher.num(p.dartCooldownTimer);
      hasher.num(p.springHoldTime);
      hasher.num(p.invulnTimer);
      hasher.num(p.zoomiesTimer);
      hasher.num(p.shieldTimer);
      hasher.num(p.healPackRemaining);
      hasher.num(p.megaShotCharges);
      hasher.bool(p.isEating);
      hasher.bool(p.eatingCan);
      hasher.bool(p.eatingFeeder);
      hasher.bool(p.isHealing);
      hasher.num(p.healTargetId);
      hasher.num(p.reviveTargetId);
      hasher.num(p.reviveProgress);
      hasher.num(p.revivedById);
      hasher.num(p.reviveCompleteCount);
      hasher.num(p.skillMeter);
      hasher.str(p.skillActive);
      hasher.num(p.skillTimer);
      hasher.num(p.skillDuration);
      hasher.num(p.reversedTimer);
      hasher.num(p.peeSoakTimer);
      hasher.num(p.hairballSlowTimer);
      if (p.skillActive === 'laser-pointer') {
        hasher.num(p.laserDot?.x);
        hasher.num(p.laserDot?.y);
        hasher.num(p.laserDotZ);
      }
      hasher.num(p.laserHookedBy);
      hasher.num(p.laserDazeTimer);
      hasher.str(p.bunnyKickPhase);
      hasher.num(p.bunnyKickTarget);
      hasher.num(p.bunnyGrabbedBy);
      if (p.tunnelState) {
        hasher.num(p.tunnelState.tunnelIndex);
        hasher.num(p.tunnelState.t);
        hasher.num(p.tunnelState.dir);
      } else {
        hasher.u32(0);
      }
      hasher.num(p.tunnelCooldown);
      hasher.num(p.trampolineCooldown);
      if (p.kitchenItem) {
        hasher.str(p.kitchenItem.kind);
        hasher.str(p.kitchenItem.state);
        hasher.num(p.kitchenItem.foodAmount);
      } else {
        hasher.u32(0);
      }
      if (p.bath) {
        hasher.num(p.bath.wet);
        hasher.num(p.bath.remaining);
        hasher.num(p.bath.refill);
        hasher.num(p.bath.drying);
        hasher.bool(p.bath.sliding);
        hasher.bool(p.bath.coasting);
        hasher.bool(p.bath.nearDryer);
        hasher.num(p.bath.fluff);
        hasher.num(p.bath.recoil);
      }
      if (p.snowBackyard) {
        hasher.bool(p.snowBackyard.onSnow);
        hasher.bool(p.snowBackyard.nearGrill);
        hasher.num(p.snowBackyard.coldExposure);
        hasher.bool(p.snowBackyard.chilled);
        hasher.bool(p.snowBackyard.packing);
        hasher.num(p.snowBackyard.packProgress);
      }
      if (p.treehouse) {
        hasher.num(p.treehouse.launchShieldTimer);
        hasher.bool(p.treehouse.landingSlamReady);
        if (p.treehouse.climb) {
          hasher.num(p.treehouse.climb.ladderIdx);
          hasher.num(p.treehouse.climb.progress);
        } else {
          hasher.u32(0);
        }
      }
    }
    out[offset + 1 + i] = hasher.digest();
  }

  // Channel 7: darts (springs / snowballs / water jets)
  hasher.reset();
  hasher.u32(engine.darts.length);
  for (const d of engine.darts) {
    hasher.num(d.ownerId);
    hasher.num(d.pos.x);
    hasher.num(d.pos.y);
    hasher.num(d.z);
    hasher.num(d.vz);
    hasher.num(d.vel.x);
    hasher.num(d.vel.y);
    hasher.bool(d.grounded);
    hasher.bool(d.collectible);
    hasher.bool(d.alive);
    hasher.num(d.bouncesLeft);
    hasher.bool(d.hasBounced);
    hasher.num(d.damage);
    hasher.num(d.radius);
    hasher.bool(d.megaShot);
    hasher.bool(d.snowball);
    hasher.bool(d.waterJet);
    hasher.bool(d.powerShot);
  }
  out[offset + 7] = hasher.digest();

  // Channel 8: breakable mystery boxes
  hasher.reset();
  hasher.u32(engine.boxes.length);
  for (const b of engine.boxes) {
    hasher.num(b.pos.x);
    hasher.num(b.pos.y);
    hasher.num(b.z ?? 0);
    hasher.num(b.radius);
  }
  out[offset + 8] = hasher.digest();

  // Channel 9: tomes (buff drops)
  hasher.reset();
  hasher.u32(engine.tomes.length);
  for (const tm of engine.tomes) {
    hasher.num(tm.pos.x);
    hasher.num(tm.pos.y);
    hasher.num(tm.z);
    hasher.num(tm.vz);
    hasher.num(tm.groundZ);
    hasher.num(tm.pickupDelay);
  }
  out[offset + 9] = hasher.digest();

  // Channel 10: world entities (treats, feeder, bombs, props, kitchenItems, seesaws, skills)
  hasher.reset();
  hasher.u32(engine.treats.length);
  for (const t of engine.treats) {
    hasher.num(t.pos.x);
    hasher.num(t.pos.y);
    hasher.num(t.angle);
    hasher.bool(t.opened);
    hasher.num(t.amount);
    hasher.num(t.activeEaters);
  }
  if (engine.feeder) {
    const f = engine.feeder;
    hasher.u32(1);
    hasher.num(f.pos.x);
    hasher.num(f.pos.y);
    hasher.num(f.bowlPos.x);
    hasher.num(f.bowlPos.y);
    hasher.num(f.amount);
    hasher.num(f.timer);
    hasher.num(f.dispenseTimer);
    hasher.bool(f.isFull);
  } else {
    hasher.u32(0);
  }
  hasher.u32(engine.bombs.length);
  for (const bm of engine.bombs) {
    hasher.num(bm.pos.x);
    hasher.num(bm.pos.y);
    hasher.num(bm.radius);
  }
  hasher.u32(engine.pushableProps.length);
  for (const pr of engine.pushableProps) {
    hasher.str(pr.kind);
    hasher.num(pr.surfaceIndex);
    hasher.num(pr.pos.x);
    hasher.num(pr.pos.y);
    hasher.num(pr.vel.x);
    hasher.num(pr.vel.y);
    hasher.num(pr.z);
    hasher.num(pr.vz);
    hasher.str(pr.state);
    hasher.num(pr.swatCount);
    hasher.num(pr.lastSwattedBy);
  }
  hasher.u32(engine.kitchenItems.length);
  for (const ki of engine.kitchenItems) {
    hasher.str(ki.kind);
    hasher.str(ki.state);
    hasher.num(ki.pos.x);
    hasher.num(ki.pos.y);
    hasher.num(ki.z);
    hasher.num(ki.owner);
    hasher.num(ki.foodAmount);
    hasher.num(ki.age);
  }
  hasher.u32(engine.seesaws.length);
  for (const sw of engine.seesaws) {
    hasher.num(sw.tilt);
    hasher.num(sw.angVel);
    hasher.str(sw.state);
    hasher.num(sw.activeSide);
    hasher.num(sw.slammerId);
    hasher.num(sw.lastSlamAge);
  }
  hasher.u32(engine.hairballs.length);
  for (const hb of engine.hairballs) {
    hasher.num(hb.ownerId);
    hasher.num(hb.pos.x);
    hasher.num(hb.pos.y);
    hasher.num(hb.landZ);
    hasher.num(hb.timer);
    hasher.num(hb.fallDuration);
    hasher.num(hb.radius);
    hasher.num(hb.damage);
    hasher.bool(hb.mega);
    hasher.bool(hb.landed);
  }
  hasher.u32(engine.peePuddles.length);
  for (const pp of engine.peePuddles) {
    hasher.num(pp.ownerId);
    hasher.num(pp.pos.x);
    hasher.num(pp.pos.y);
    hasher.num(pp.z);
    hasher.num(pp.radius);
    hasher.num(pp.timer);
    hasher.num(pp.duration);
  }
  hasher.u32(engine.spaceHeaters.length);
  for (const sh of engine.spaceHeaters) {
    hasher.num(sh.ownerId);
    hasher.num(sh.pos.x);
    hasher.num(sh.pos.y);
    hasher.num(sh.z);
    hasher.num(sh.radius);
    hasher.num(sh.timer);
    hasher.num(sh.duration);
  }
  hasher.u32(engine.shadowClones.length);
  for (const cl of engine.shadowClones) {
    hasher.num(cl.ownerId);
    hasher.num(cl.slot);
    hasher.num(cl.realHp);
    hasher.bool(cl.alive);
    hasher.num(cl.state.pos.x);
    hasher.num(cl.state.pos.y);
    hasher.num(cl.state.z);
    hasher.num(cl.state.facingAngle);
    hasher.str(cl.state.meleePhase);
  }
  out[offset + 10] = hasher.digest();
}

function summarizeCatState(p) {
  return `pos=(${p.pos.x.toFixed(3)},${p.pos.y.toFixed(3)},z=${p.z.toFixed(3)}) hp=${p.hp.toFixed(3)} en=${p.energy.toFixed(3)} spr=${p.springs} ult=${p.skillMeter.toFixed(2)}/${p.skillActive ?? '-'} rev=${p.reviveProgress.toFixed(3)}`;
}

// Worker thread execution
if (!isMainThread && workerData?.verifyWorker) {
  let sdk = null;
  parentPort.on('message', async ({ id, bundle, filePath, mode, expectedBuf }) => {
    try {
      if (!sdk) sdk = await import(pathToFileURL(bundle).href);
      const replay = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const engine = sdk.createReplayEngine(replay);
      const tickCount = replay.frames.length;
      const hashes = new Uint32Array(tickCount * NUM_CHANNELS);

      let hadRevive = false;
      let hadEat = false;
      let hadBoxBreak = false;
      let hadUlt = false;
      let prevBoxes = engine.boxes.length;
      const expected = expectedBuf ? new Uint32Array(expectedBuf) : null;

      let firstDiff = null;

      for (let t = 0; t < tickCount; t++) {
        const frames = replay.frames[t].map((cf) => sdk.decodeControlFrame(cf));
        engine.step(replay.dt, frames);
        const off = t * NUM_CHANNELS;
        hashTickInto(engine, hashes, off);

        if (mode === 'record') {
          if (engine.boxes.length < prevBoxes) hadBoxBreak = true;
          prevBoxes = engine.boxes.length;
          for (const p of engine.players) {
            if (p.reviveProgress > 0 || p.reviveCompleteCount > 0) hadRevive = true;
            if (p.isEating) hadEat = true;
            if (p.skillActive !== null) hadUlt = true;
          }
        } else if (mode === 'verify' && expected) {
          const diffChannels = [];
          for (let c = 0; c < NUM_CHANNELS; c++) {
            if (hashes[off + c] !== expected[off + c]) {
              diffChannels.push(CHANNEL_NAMES[c]);
            }
          }
          if (diffChannels.length > 0) {
            firstDiff = {
              tick: t,
              simTime: engine.simTime,
              channels: diffChannels,
              cats: engine.players.map((p) => `#${p.id}(${p.breed}): ${summarizeCatState(p)}`),
              counts: {
                darts: engine.darts.length,
                boxes: engine.boxes.length,
                tomes: engine.tomes.length,
                treats: engine.treats.length,
                props: engine.pushableProps.length,
              },
            };
            break;
          }
        }
      }

      if (mode === 'record') {
        parentPort.postMessage(
          {
            id,
            result: {
              file: path.basename(filePath),
              mapId: replay.mapId,
              ticks: tickCount,
              rulesVersion: replay.rulesVersion ?? 1,
              hadRevive,
              hadEat,
              hadBoxBreak,
              hadUlt,
              buf: hashes.buffer,
            },
          },
          [hashes.buffer]
        );
      } else if (mode === 'verify') {
        const lengthMismatch = expected && expected.length !== hashes.length;
        parentPort.postMessage({
          id,
          result: {
            file: path.basename(filePath),
            mapId: replay.mapId,
            ticks: tickCount,
            ok: !firstDiff && !lengthMismatch,
            firstDiff,
            lengthMismatch,
          },
        });
      } else {
        // Standalone summary verification
        const mismatches = [];
        for (const c of replay.summary.cats) {
          const p = engine.players[c.playerId];
          if (!p) continue;
          const actualHp = Math.max(0, p.hp);
          if (Math.abs(actualHp - c.finalHp) > 0.05) {
            mismatches.push(`cat#${c.playerId}(${c.breed}) hp=${actualHp.toFixed(2)} expected=${c.finalHp.toFixed(2)}`);
          }
        }
        parentPort.postMessage({
          id,
          result: {
            file: path.basename(filePath),
            mapId: replay.mapId,
            ticks: tickCount,
            ok: mismatches.length === 0,
            mismatches,
          },
        });
      }
    } catch (err) {
      parentPort.postMessage({
        id,
        error: { message: err?.message ?? String(err), stack: err?.stack },
      });
    }
  });
}

async function bundleSdk() {
  const { build } = await import('esbuild');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kitty-verify-')), 'sdk.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'src/tournament/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out,
    logLevel: 'error',
    define: { 'import.meta.hot': 'undefined', 'import.meta.env': '{"DEV":false}' },
  });
  return out;
}

function writeBaselineFile(outPath, records) {
  // Binary format:
  // [4 bytes magic "KBRV"] [4 bytes version=1] [4 bytes headerLen] [header JSON] [concatenated uint32 buffers]
  const meta = {
    nodeVersion: process.version,
    channels: CHANNEL_NAMES,
    entries: [],
  };
  const buffers = [];
  let byteOffset = 0;
  for (const r of records) {
    const buf = Buffer.from(r.buf);
    meta.entries.push({
      file: r.file,
      mapId: r.mapId,
      ticks: r.ticks,
      byteOffset,
      byteLength: buf.byteLength,
    });
    buffers.push(buf);
    byteOffset += buf.byteLength;
  }
  const headerBuf = Buffer.from(JSON.stringify(meta), 'utf8');
  const prefix = Buffer.alloc(12);
  prefix.write('KBRV', 0, 'ascii');
  prefix.writeUInt32LE(1, 4);
  prefix.writeUInt32LE(headerBuf.byteLength, 8);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, Buffer.concat([prefix, headerBuf, ...buffers]));
}

function readBaselineFile(inPath) {
  const raw = fs.readFileSync(inPath);
  if (raw.subarray(0, 4).toString('ascii') !== 'KBRV') {
    throw new Error(`Invalid baseline file magic: ${inPath}`);
  }
  const version = raw.readUInt32LE(4);
  if (version !== 1) throw new Error(`Unsupported baseline version ${version}`);
  const headerLen = raw.readUInt32LE(8);
  const meta = JSON.parse(raw.subarray(12, 12 + headerLen).toString('utf8'));
  const dataStart = 12 + headerLen;
  const byFile = new Map();
  for (const entry of meta.entries) {
    const slice = raw.subarray(dataStart + entry.byteOffset, dataStart + entry.byteOffset + entry.byteLength);
    // Copy into an aligned ArrayBuffer so Uint32Array works cleanly and can be transferred
    const ab = new ArrayBuffer(slice.byteLength);
    new Uint8Array(ab).set(slice);
    byFile.set(entry.file, { ...entry, buf: ab });
  }
  return { meta, byFile };
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) opts._.push(a);
    else if (a === '--help') opts.help = true;
    else if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
    else opts[a.slice(2)] = argv[++i];
  }
  return opts;
}

async function runPool(tasks, workerCount) {
  const workers = Array.from({ length: Math.min(workerCount, Math.max(1, tasks.length)) }, () =>
    new Worker(SELF, { workerData: { verifyWorker: true } })
  );
  const results = new Array(tasks.length);
  let nextIdx = 0;
  let completed = 0;

  return new Promise((resolve, reject) => {
    let failed = false;
    const dispatch = (w) => {
      if (failed || nextIdx >= tasks.length) return;
      const idx = nextIdx++;
      const { msg, transfer } = tasks[idx];
      w.postMessage({ ...msg, id: idx }, transfer ?? []);
    };
    for (const w of workers) {
      w.on('message', ({ id, result, error }) => {
        if (error) {
          failed = true;
          Promise.all(workers.map((x) => x.terminate())).finally(() =>
            reject(Object.assign(new Error(error.message), { stack: error.stack }))
          );
          return;
        }
        results[id] = result;
        completed++;
        if (completed === tasks.length) {
          Promise.all(workers.map((x) => x.terminate())).then(() => resolve(results));
        } else {
          dispatch(w);
        }
      });
      w.on('error', (err) => {
        if (!failed) {
          failed = true;
          Promise.all(workers.map((x) => x.terminate())).finally(() => reject(err));
        }
      });
      dispatch(w);
    }
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.record && !opts.verify && opts._.length === 0)) {
    console.log(
      'Usage:\n' +
        '  node scripts/verify-replays.mjs --record <dir> [--baseline <file>]\n' +
        '  node scripts/verify-replays.mjs --verify <dir> [--baseline <file>]\n' +
        '  node scripts/verify-replays.mjs <dir>'
    );
    process.exit(0);
  }

  let mode;
  let dir;
  if (opts.record) {
    mode = 'record';
    dir = path.resolve(opts.record);
  } else if (opts.verify) {
    mode = 'verify';
    dir = path.resolve(opts.verify);
  } else {
    dir = path.resolve(opts._[0]);
    const defaultTrace = path.join(dir, 'baseline.trace.bin');
    mode = opts.baseline || fs.existsSync(defaultTrace) ? 'verify' : 'summary';
  }

  const baselinePath = path.resolve(opts.baseline ?? path.join(dir, 'baseline.trace.bin'));
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.replay.json'))
    .sort()
    .map((f) => path.join(dir, f));

  if (files.length === 0) {
    throw new Error(`No .replay.json files found in ${dir}`);
  }

  const workerCount = opts.workers
    ? Number(opts.workers)
    : Math.max(1, Math.min(12, os.cpus().length - 2));

  const t0 = Date.now();
  const bundle = await bundleSdk();
  try {
    let baseline = null;
    if (mode === 'verify') {
      baseline = readBaselineFile(baselinePath);
      if (baseline.meta.nodeVersion !== process.version) {
        console.warn(
          `! Warning: baseline recorded with Node ${baseline.meta.nodeVersion}, running with ${process.version}`
        );
      }
    }

    const tasks = files.map((filePath) => {
      const name = path.basename(filePath);
      if (mode === 'verify') {
        const entry = baseline.byFile.get(name);
        if (!entry) throw new Error(`Replay ${name} missing from baseline ${baselinePath}`);
        return {
          msg: { bundle, filePath, mode, expectedBuf: entry.buf },
          transfer: [entry.buf],
        };
      }
      return { msg: { bundle, filePath, mode } };
    });

    const results = await runPool(tasks, workerCount);
    const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
    const totalFrames = results.reduce((sum, r) => sum + r.ticks, 0);

    if (mode === 'record') {
      writeBaselineFile(baselinePath, results);
      const byMap = {};
      let revives = 0;
      let eats = 0;
      let boxes = 0;
      let ults = 0;
      for (const r of results) {
        byMap[r.mapId] = (byMap[r.mapId] ?? 0) + 1;
        if (r.hadRevive) revives++;
        if (r.hadEat) eats++;
        if (r.hadBoxBreak) boxes++;
        if (r.hadUlt) ults++;
      }
      console.log(
        `RECORDED ${results.length} replays (${totalFrames.toLocaleString()} frames) -> ${baselinePath} in ${elapsedSec}s`
      );
      console.log(
        `  Maps: ${Object.entries(byMap).map(([m, n]) => `${m}=${n}`).join(', ')}`
      );
      console.log(
        `  Coverage: revives=${revives}, eating=${eats}, boxes=${boxes}, ults=${ults}`
      );
    } else if (mode === 'verify') {
      const failures = results.filter((r) => !r.ok);
      if (failures.length > 0) {
        console.error(
          `FAIL: ${failures.length}/${results.length} replays diverged from baseline (${elapsedSec}s)`
        );
        for (const f of failures.slice(0, 10)) {
          if (f.firstDiff) {
            console.error(
              `\n  ${f.file} (${f.mapId}) FIRST DIVERGENCE at tick ${f.firstDiff.tick} (t=${f.firstDiff.simTime.toFixed(4)}s):`
            );
            console.error(`    Diverged channels: ${f.firstDiff.channels.join(', ')}`);
            console.error(`    Entity counts: ${JSON.stringify(f.firstDiff.counts)}`);
            for (const line of f.firstDiff.cats) console.error(`      ${line}`);
          } else if (f.lengthMismatch) {
            console.error(`  ${f.file} (${f.mapId}): tick count mismatch`);
          }
        }
        process.exit(1);
      }
      console.log(
        `PASS: ${results.length} replays verified, ${totalFrames.toLocaleString()} frames 100% identical (${elapsedSec}s)`
      );
    } else {
      const failures = results.filter((r) => !r.ok);
      if (failures.length > 0) {
        console.error(`FAIL: ${failures.length}/${results.length} replays mismatched recorded summary`);
        for (const f of failures.slice(0, 10)) {
          console.error(`  ${f.file}: ${f.mismatches.join('; ')}`);
        }
        process.exit(1);
      }
      console.log(
        `PASS (summary): ${results.length} replays verified, ${totalFrames.toLocaleString()} frames (${elapsedSec}s)`
      );
    }
  } finally {
    fs.rmSync(path.dirname(bundle), { recursive: true, force: true });
  }
}

if (isMainThread) {
  main().catch((err) => {
    console.error(err?.stack ?? err?.message ?? err);
    process.exit(1);
  });
}
