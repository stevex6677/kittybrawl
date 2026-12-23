import { CatAiBrain } from '../ai/catAi';
import { ARENA_MAPS } from '../arena';
import { loadConfig } from '../config';
import { GameEngine } from '../engine';
import {
  PHONE_BTN_DART,
  PHONE_BTN_DASH,
  PHONE_BTN_JUMP,
  PHONE_BTN_MELEE,
} from '../input/phoneProtocol';
import type { PlayerControlFrame, PlayerId } from '../types';
import type { MatchSetup } from './duoProtocol';

export type MatchPhase = 'playing' | 'round-over' | 'match-over';

/** Best of three: a match takes a few minutes. */
const ROUNDS_TO_WIN = 2;

export const MAX_STEP = 1 / 60;
const NEXT_ROUND_SEC = 3.5;
/** A button skips the wait, but not one still being mashed when the round ended. */
const SKIP_AFTER_SEC = 1;

/** Touch controls of one player. */
export class Pad {
  private x = 0;
  private y = 0;
  private held = 0;
  /** Buttons that went down since the last step, so a tap shorter than one picture still counts. */
  public pressed = 0;

  public set(x: number, y: number, buttons: number): void {
    this.x = x;
    this.y = y;
    this.pressed |= buttons & ~this.held;
    this.held = buttons;
  }

  public frame(): PlayerControlFrame {
    const { x, y, held, pressed } = this;
    const tilt = Math.hypot(x, y);
    const aim = tilt > 0.01 ? { x: x / tilt, y: y / tilt } : null;
    return {
      aimVector: aim,
      directMoveVector: aim,
      rawMoveVector: aim && { x, y },
      moveTaps: 0,
      brakeTaps: 0,
      dashPressed: Boolean(pressed & PHONE_BTN_DASH),
      jumpPressed: Boolean(pressed & PHONE_BTN_JUMP),
      jumpHeld: Boolean(held & PHONE_BTN_JUMP),
      meleePressed: Boolean(pressed & PHONE_BTN_MELEE),
      meleeHeld: Boolean(held & PHONE_BTN_MELEE),
      dartPressed: Boolean(pressed & PHONE_BTN_DART),
      dartHeld: Boolean(held & PHONE_BTN_DART),
      rangedLabel: 'Y',
      pawLabel: 'A',
    };
  }
}

/** A map to play on that is not in `played`. */
export function randomMap(played: readonly string[]): string {
  const fresh = ARENA_MAPS.map((m) => m.id).filter((id) => !played.includes(id));
  return fresh[Math.floor(Math.random() * fresh.length)];
}

/** A whole match running on a phone: one or two people on touch controls, AI cats for everyone else. */
export class PhoneMatch {
  public readonly engine: GameEngine;
  public phase: MatchPhase = 'playing';
  private readonly brains: CatAiBrain[] = [];
  /** The people playing; a player whose phone dropped out is missing here and played by AI. */
  private readonly pads = new Map<PlayerId, Pad>();
  private overFor = 0;
  private played: string[];

  constructor(
    private readonly setup: MatchSetup,
    firstMap: string,
    sounds: ConstructorParameters<typeof GameEngine>[1] = {}
  ) {
    const engine = new GameEngine(loadConfig(), sounds, setup.cats.length);
    this.engine = engine;
    setup.cats.forEach(({ breed, by }, id) => {
      engine.breeds[id] = breed;
      this.brains[id] = new CatAiBrain(id, setup.difficulty);
      this.setPresent(id, by !== 'ai');
    });
    engine.setTeams(setup.cats.map((c) => c.team));
    engine.roundsToWin = ROUNDS_TO_WIN;
    engine.setArena(firstMap, setup.size, true);
    this.played = [firstMap];
    engine.paused = true;
  }

  /** The map is on screen, or the players want a rematch: run the countdown. */
  public start(rematch = false): void {
    this.phase = 'playing';
    this.overFor = 0;
    this.engine.roundIntroEnabled = true;
    this.engine.paused = false; // a paused engine skips the countdown
    if (rematch) this.nextRound(true);
    else this.engine.resetRound(true);
  }

  private nextRound(resetScores: boolean): void {
    const { engine, setup } = this;
    if (setup.arena !== null) {
      engine.nextRound(resetScores);
      return;
    }
    if (this.played.length >= ARENA_MAPS.length) this.played = [engine.arena.id];
    const map = randomMap(this.played);
    this.played.push(map);
    engine.setArena(map, setup.size, resetScores);
  }

  /** AI plays the cat of someone who isn't there. */
  public setPresent(id: PlayerId, present: boolean): void {
    if (present) this.pads.set(id, new Pad());
    else this.pads.delete(id);
    this.engine.setPlayerAi(id, present ? null : this.setup.difficulty);
  }

  public setPad(id: PlayerId, x: number, y: number, buttons: number): void {
    this.pads.get(id)?.set(x, y, buttons);
  }

  public step(dt: number): void {
    const { engine } = this;
    if (engine.paused) {
      this.clearPresses();
      return;
    }
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 0.1));
    for (let i = 0; i < steps; i++) {
      const frames = engine.players.map(
        (p) => this.pads.get(p.id)?.frame() ?? this.brains[p.id].buildFrame(engine, dt / steps)
      );
      engine.step(dt / steps, frames);
      this.followRound(dt / steps);
      this.clearPresses();
    }
  }

  private clearPresses(): void {
    for (const pad of this.pads.values()) pad.pressed = 0;
  }

  private followRound(dt: number): void {
    const { engine } = this;
    if (engine.winnerId === null) {
      this.phase = 'playing';
      this.overFor = 0;
      return;
    }
    this.overFor += dt;
    const finish = engine.dramaticFinish;
    if (finish?.isMatchWin) {
      this.phase = finish.elapsed >= finish.resultsDelaySec ? 'match-over' : 'round-over';
      return;
    }
    this.phase = 'round-over';
    const skip = this.overFor >= SKIP_AFTER_SEC && [...this.pads.values()].some((pad) => pad.pressed);
    if (skip || this.overFor >= NEXT_ROUND_SEC) {
      this.nextRound(false);
    }
  }
}
