import { CatAiBrain } from '../ai/catAi';
import type { SoundEffects } from '../audio';
import { loadConfig } from '../config';
import { GameEngine } from '../engine';
import type { AiDifficulty } from '../types';
import { Tutorial, type TutorialDeps } from '../ui/tutorial';
import { HOST_PLAYER } from './duoProtocol';
import { MAX_STEP, Pad } from './phoneMatch';

/** Touch buttons as the lessons name them, in the colors they have on the screen. */
const TOUCH_CAPS = {
  move: ['stick', 'Stick'],
  jump: ['x', 'X'],
  dash: ['b', 'B'],
  melee: ['a', 'A'],
  dart: ['y', 'Y'],
} as const;

/** "How to Play" from the big screen, on touch controls. */
export class PhoneLessons {
  public readonly engine: GameEngine;
  private readonly tutorial: Tutorial;
  private readonly pad = new Pad();
  private partner: CatAiBrain | null = null;

  constructor(
    audio: SoundEffects,
    options: Pick<TutorialDeps, 'hosts' | 'onFinished'> & {
      project: TutorialDeps['render3d']['projectToStage'];
    }
  ) {
    this.engine = new GameEngine(loadConfig(), audio, 2);
    this.tutorial = new Tutorial({
      engine: this.engine,
      audio,
      input: null,
      touchCap: (control) => {
        const [cls, name] = TOUCH_CAPS[control];
        return `<span class="gp-cap touch-${cls}">${name}</span>`;
      },
      ai: { setTestRoster: (modes) => this.setPartner(modes[1] ?? null) },
      render3d: { projectToStage: options.project },
      hosts: options.hosts,
      onFinished: options.onFinished,
    });
  }

  /** Puts the cats in the practice room, so the picture can load before the first lesson runs. */
  public start(): void {
    this.tutorial.start();
    this.engine.roundsToWin = 1; // the last lesson ends like a match
  }

  public stop(): void {
    this.tutorial.stop();
    this.engine.paused = true;
  }

  public restartLesson(): void {
    this.tutorial.restartLesson();
  }

  /** The game has to run (not paused) for this. */
  public skipLesson(): void {
    this.tutorial.skipLesson();
  }

  public setPad(x: number, y: number, buttons: number): void {
    this.pad.set(x, y, buttons);
  }

  public step(dt: number): void {
    const { engine } = this;
    if (engine.paused) {
      this.pad.pressed = 0;
      return;
    }
    const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 0.1));
    for (let i = 0; i < steps; i++) {
      const frames = engine.players.map((p) =>
        p.id === HOST_PLAYER ? this.pad.frame() : this.partner!.buildFrame(engine, dt / steps)
      );
      this.tutorial.steerPartner(frames);
      engine.step(dt / steps, frames);
      this.pad.pressed = 0;
    }
    this.tutorial.update(performance.now());
  }

  private setPartner(difficulty: AiDifficulty | null): void {
    this.partner = difficulty && new CatAiBrain(1, difficulty);
    this.engine.setPlayerAi(1, difficulty);
  }
}
