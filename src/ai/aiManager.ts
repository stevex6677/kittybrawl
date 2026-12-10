import { GameEngine } from '../engine';
import { readStorageJson, writeStorageJson } from '../storage';
import { AiDifficulty, PlayerControlFrame, PlayerId } from '../types';
import { CatAiBrain } from './catAi';

const AI_PLAYERS_STORAGE_KEY = 'kitty_brawl_ai_players_v1';

function parseSlotDifficulty(raw: unknown): AiDifficulty | null {
  if (raw === 'easy' || raw === 'smart') return raw;
  // Backward compatibility with earlier boolean format
  if (raw === true) return 'smart';
  return null;
}

function loadAiModes(): [AiDifficulty | null, AiDifficulty | null] {
  const parsed = readStorageJson(AI_PLAYERS_STORAGE_KEY);
  if (Array.isArray(parsed) && parsed.length === 2) {
    return [parseSlotDifficulty(parsed[0]), parseSlotDifficulty(parsed[1])];
  }
  return [null, null];
}

/**
 * Manages which player slots (P1 / P2) are AI-controlled and at which difficulty
 * (`'easy'` or `'smart'`), persists the selection, and drives each AI slot's `CatAiBrain`.
 */
export class AiManager {
  private modes: [AiDifficulty | null, AiDifficulty | null];
  private lastDifficulty: [AiDifficulty, AiDifficulty] = ['smart', 'smart'];
  private readonly brains: [CatAiBrain, CatAiBrain];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly engine: GameEngine) {
    this.modes = loadAiModes();
    this.lastDifficulty = [
      this.modes[0] ?? 'smart',
      this.modes[1] ?? 'smart',
    ];
    this.brains = [
      new CatAiBrain(0, this.lastDifficulty[0]),
      new CatAiBrain(1, this.lastDifficulty[1]),
    ];
    this.syncToEngine();
  }

  public isAi(id: PlayerId): boolean {
    return this.modes[id] !== null;
  }

  public getDifficulty(id: PlayerId): AiDifficulty | null {
    return this.modes[id];
  }

  public getLastDifficulty(id: PlayerId): AiDifficulty {
    return this.lastDifficulty[id];
  }

  public setAi(id: PlayerId, difficulty: AiDifficulty | null): void {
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

  public onChange(cb: () => void): void {
    this.listeners.add(cb);
  }

  /** Replaces human control frames with AI frames for any AI-enabled player slots. */
  public applyFrames(
    frames: [PlayerControlFrame, PlayerControlFrame],
    dt: number
  ): void {
    for (const id of [0, 1] as const) {
      if (this.modes[id] !== null) {
        frames[id] = this.brains[id].buildFrame(this.engine, dt);
      }
    }
  }

  private syncToEngine(): void {
    this.engine.setPlayerAi(0, this.modes[0]);
    this.engine.setPlayerAi(1, this.modes[1]);
  }
}
