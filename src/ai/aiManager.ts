import { GameEngine } from '../engine';
import { readStorageJson, writeStorageJson } from '../storage';
import { AiDifficulty, MAX_PLAYERS, PlayerControlFrame, PlayerId } from '../types';
import { CatAiBrain } from './catAi';

const AI_PLAYERS_STORAGE_KEY = 'kitty_brawl_ai_players_v1';

function parseSlotDifficulty(raw: unknown): AiDifficulty | null {
  if (raw === 'easy' || raw === 'smart') return raw;
  // Backward compatibility with earlier boolean format
  if (raw === true) return 'smart';
  return null;
}

function loadAiModes(): (AiDifficulty | null)[] {
  const parsed = readStorageJson(AI_PLAYERS_STORAGE_KEY);
  const modes: (AiDifficulty | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  if (Array.isArray(parsed)) {
    const len = Math.min(parsed.length, MAX_PLAYERS);
    for (let i = 0; i < len; i++) {
      modes[i] = parseSlotDifficulty(parsed[i]);
    }
  }
  return modes;
}

/**
 * Manages which player slots (P1..P10) are AI-controlled and at which difficulty
 * (`'easy'` or `'smart'`), persists the selection, and drives each AI slot's `CatAiBrain`.
 */
export class AiManager {
  private modes: (AiDifficulty | null)[];
  private lastDifficulty: AiDifficulty[];
  private readonly brains: CatAiBrain[];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly engine: GameEngine) {
    this.modes = loadAiModes();
    this.lastDifficulty = this.modes.map((m) => m ?? 'smart');
    this.brains = Array.from(
      { length: MAX_PLAYERS },
      (_, id) => new CatAiBrain(id, this.lastDifficulty[id])
    );
    this.syncToEngine();
  }

  public isAi(id: PlayerId): boolean {
    return (this.modes[id] ?? null) !== null;
  }

  public getDifficulty(id: PlayerId): AiDifficulty | null {
    return this.modes[id] ?? null;
  }

  public getLastDifficulty(id: PlayerId): AiDifficulty {
    return this.lastDifficulty[id] ?? 'smart';
  }

  public setAi(id: PlayerId, difficulty: AiDifficulty | null): void {
    if (id < 0 || id >= MAX_PLAYERS) return;
    if (this.modes[id] === difficulty) return;
    const wasAi = this.modes[id] !== null;
    this.modes[id] = difficulty;
    if (difficulty !== null) {
      this.lastDifficulty[id] = difficulty;
      this.brains[id].setDifficulty(difficulty);
      if (!wasAi) this.brains[id].reset();
    }
    this.syncToEngine();
    writeStorageJson(AI_PLAYERS_STORAGE_KEY, this.modes);
    for (const cb of this.listeners) cb();
  }

  /** Replace all sandbox slots together without saving them as normal match preferences. */
  public setTestRoster(modes: (AiDifficulty | null)[]): void {
    this.modes = this.modes.map((_, id) => modes[id] ?? null);
    this.modes.forEach((difficulty, id) => {
      if (!difficulty) return;
      this.lastDifficulty[id] = difficulty;
      this.brains[id].setDifficulty(difficulty);
      this.brains[id].reset();
    });
    this.syncToEngine();
    for (const cb of this.listeners) cb();
  }

  public onChange(cb: () => void): void {
    this.listeners.add(cb);
  }

  /** Replaces human control frames with AI frames for any AI-enabled active player slots. */
  public applyFrames(frames: PlayerControlFrame[], dt: number): void {
    const count = Math.min(frames.length, this.engine.players.length, MAX_PLAYERS);
    for (let id = 0; id < count; id++) {
      if (this.modes[id] !== null) {
        frames[id] = this.brains[id].buildFrame(this.engine, dt);
      }
    }
  }

  public syncToEngine(): void {
    const count = this.engine.players.length;
    for (let id = 0; id < count; id++) {
      this.engine.setPlayerAi(id, this.modes[id] ?? null);
    }
  }
}
