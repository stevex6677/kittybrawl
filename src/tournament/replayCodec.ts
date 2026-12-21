import { DEFAULT_CONFIG } from '../core/config';
import { GameEngine, type SoundHooks } from '../engine';
import type { PlayerControlFrame, Vec2 } from '../types';
import { neutralControlFrame } from './observation';
import type { CompactFrame, ReplayFile } from './types';

// Bitmask flags for compact replay storage
const FLAG_DASH = 1 << 0;
const FLAG_JUMP_PRESS = 1 << 1;
const FLAG_JUMP_HELD = 1 << 2;
const FLAG_MELEE_PRESS = 1 << 3;
const FLAG_MELEE_HELD = 1 << 4;
const FLAG_DART_PRESS = 1 << 5;
const FLAG_DART_HELD = 1 << 6;
const FLAG_HAS_AIM = 1 << 7;
const FLAG_HAS_DIR = 1 << 8;
const FLAG_HAS_RAW = 1 << 9;
const FLAG_RAW_SAME_AS_DIR = 1 << 10;

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function sameVec(a: Vec2 | null | undefined, b: Vec2 | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) < 1e-5 && Math.abs(a.y - b.y) < 1e-5;
}

/**
 * Encodes a sanitized PlayerControlFrame into a compact tuple for replay JSON.
 * Rounding to 4 decimals keeps replays small while preserving deterministic playback
 * (both simulation and replay feed the decoded frame to GameEngine!).
 */
export function encodeControlFrame(f: PlayerControlFrame): CompactFrame {
  let flags = 0;
  if (f.dashPressed) flags |= FLAG_DASH;
  if (f.jumpPressed) flags |= FLAG_JUMP_PRESS;
  if (f.jumpHeld) flags |= FLAG_JUMP_HELD;
  if (f.meleePressed) flags |= FLAG_MELEE_PRESS;
  if (f.meleeHeld) flags |= FLAG_MELEE_HELD;
  if (f.dartPressed) flags |= FLAG_DART_PRESS;
  if (f.dartHeld) flags |= FLAG_DART_HELD;

  const hasAim = Boolean(f.aimVector);
  const hasDir = Boolean(f.directMoveVector);
  const rawSame = hasDir && sameVec(f.directMoveVector, f.rawMoveVector);
  const hasRaw = Boolean(f.rawMoveVector) && !rawSame;

  if (hasAim) flags |= FLAG_HAS_AIM;
  if (hasDir) flags |= FLAG_HAS_DIR;
  if (rawSame) flags |= FLAG_RAW_SAME_AS_DIR;
  if (hasRaw) flags |= FLAG_HAS_RAW;

  if (!hasAim && !hasDir && !hasRaw) return [flags];

  const ax = hasAim && f.aimVector ? round4(f.aimVector.x) : 0;
  const ay = hasAim && f.aimVector ? round4(f.aimVector.y) : 0;
  if (!hasDir && !hasRaw) return [flags, ax, ay];

  const dx = hasDir && f.directMoveVector ? round4(f.directMoveVector.x) : 0;
  const dy = hasDir && f.directMoveVector ? round4(f.directMoveVector.y) : 0;
  if (!hasRaw) return [flags, ax, ay, dx, dy];

  const rx = f.rawMoveVector ? round4(f.rawMoveVector.x) : 0;
  const ry = f.rawMoveVector ? round4(f.rawMoveVector.y) : 0;
  return [flags, ax, ay, dx, dy, rx, ry];
}

export function decodeControlFrame(c: CompactFrame | undefined): PlayerControlFrame {
  if (!c) return neutralControlFrame();
  const flags = c[0] ?? 0;
  const hasAim = (flags & FLAG_HAS_AIM) !== 0;
  const hasDir = (flags & FLAG_HAS_DIR) !== 0;
  const rawSame = (flags & FLAG_RAW_SAME_AS_DIR) !== 0;
  const hasRaw = (flags & FLAG_HAS_RAW) !== 0;

  const aimVector: Vec2 | null = hasAim ? { x: c[1] ?? 0, y: c[2] ?? 0 } : null;
  const directMoveVector: Vec2 | null = hasDir ? { x: c[3] ?? 0, y: c[4] ?? 0 } : null;
  const rawMoveVector: Vec2 | null = rawSame
    ? directMoveVector
      ? { x: directMoveVector.x, y: directMoveVector.y }
      : null
    : hasRaw
      ? { x: c[5] ?? 0, y: c[6] ?? 0 }
      : null;

  return {
    aimVector,
    directMoveVector,
    rawMoveVector,
    moveTaps: 0,
    brakeTaps: 0,
    dashPressed: (flags & FLAG_DASH) !== 0,
    jumpPressed: (flags & FLAG_JUMP_PRESS) !== 0,
    jumpHeld: (flags & FLAG_JUMP_HELD) !== 0,
    meleePressed: (flags & FLAG_MELEE_PRESS) !== 0,
    meleeHeld: (flags & FLAG_MELEE_HELD) !== 0,
    dartPressed: (flags & FLAG_DART_PRESS) !== 0,
    dartHeld: (flags & FLAG_DART_HELD) !== 0,
  };
}

/**
 * Applies a ReplayFile's config, breeds, teams, arena, and deterministic seed onto an
 * existing GameEngine instance (used by the in-game Replay Mode so it shares the live 3D renderer).
 */
export function applyReplayToEngine(engine: GameEngine, replay: ReplayFile): void {
  // Merge onto DEFAULT_CONFIG so older replays missing newly-added fields (e.g. tomeHealPackInstant) never produce NaN.
  engine.config = { ...DEFAULT_CONFIG, ...structuredClone(replay.config) };
  // Keep fixed full-arena broadcast view in replays (purely visual, does not affect determinism)
  engine.config.cameraDynamicEnabled = false;
  engine.roundsToWin = 1;
  engine.roundIntroEnabled = false;
  engine.cancelRoundIntro();
  engine.setRandomArenaRotation(null);
  engine.setTeams([0, 1, 0, 1, 0, 1]);

  for (const teamMeta of replay.teams) {
    for (let i = 0; i < teamMeta.slots.length; i++) {
      const slot = teamMeta.slots[i];
      const breed = teamMeta.breeds[i];
      if (slot !== undefined && breed) {
        engine.setBreed(slot, breed);
      }
    }
  }

  engine.setPlayerCount(6, true);
  // Seed right before setArena -> resetRound so initial spawns match headless runner bit-for-bit!
  engine.setSeed(replay.simSeed);
  engine.setArena(replay.mapId, replay.arenaSize, true);
  engine.paused = false;

  // Label each cat with its team & slot for clean 3D overhead tags
  for (const teamMeta of replay.teams) {
    for (const slot of teamMeta.slots) {
      const p = engine.players[slot];
      if (p) {
        p.name = `${teamMeta.name} #${teamMeta.slots.indexOf(slot) + 1}`;
        engine.setPlayerAi(slot, 'difficult');
      }
    }
  }
}

/**
 * Instantiates and configures a fresh GameEngine identically to how the tournament match runner
 * initializes it, so stepping through `replay.frames` reproduces the match bit-for-bit.
 */
export function createReplayEngine(replay: ReplayFile, sounds: SoundHooks = {}): GameEngine {
  const engine = new GameEngine({ ...DEFAULT_CONFIG, ...structuredClone(replay.config) }, sounds, 6);
  applyReplayToEngine(engine, replay);
  return engine;
}
