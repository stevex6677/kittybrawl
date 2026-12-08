import './style.css';
import { SoundEffects } from './audio';
import { loadConfig } from './config';
import { GameEngine } from './engine';
import { GestureController, PracticeSandbox } from './input/gesture';
import { InputManager } from './input/inputManager';
import { Render3DController } from './render3d/controller';
import { ArenaRenderer } from './renderer';
import { GameUI } from './ui';

const stage = document.querySelector('.stage-wrap') as HTMLElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const audio = new SoundEffects();
const config = loadConfig();
const input = new InputManager();
const gesture = new GestureController();
const sandbox = new PracticeSandbox();
const engine = new GameEngine(config, audio);
const renderer = new ArenaRenderer(canvas);
const render3d = new Render3DController(stage, canvas, renderer);
const ui = new GameUI(engine, input, audio, gesture, sandbox, render3d);

let lastTimestamp = performance.now();
let roundOverElapsedSec = 0;

input.setGestureProvider(gesture.pollPlayerFrame, () =>
  gesture.pollConfirmGesture(roundOverElapsedSec >= 1.0)
);

function loop(now: number): void {
  const rawDt = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  // Clamp delta time so tab-switching never causes huge physics jumps
  const dt = Math.min(0.05, Math.max(0.001, rawDt));

  // Process new webcam pose frames (non-blocking ~30Hz) & update preview overlay
  gesture.tick(now);

  // Controller Start/+ opens the pause menu (it confirms "next round" on the KO screen instead)
  if (input.pollMenuPressed() && engine.winnerId === null) {
    ui.toggleMenu();
  }

  // Allow starting next round via controller button / Space / Enter / Slash gesture when KO overlay is visible
  if (engine.winnerId !== null && !engine.paused) {
    roundOverElapsedSec += dt;
    if (input.pollAnyConfirmPressed()) {
      roundOverElapsedSec = 0;
      engine.resetRound(false);
    }
  } else {
    roundOverElapsedSec = 0;
    // Clear any stale gesture confirm flags accumulated during active combat
    gesture.pollConfirmGesture(false);
  }

  const frames = input.pollFrames();
  if (gesture.isDebugMode()) {
    const botFrame = sandbox.buildP2BotFrame(engine, dt);
    if (botFrame) {
      frames[1] = botFrame;
    }
  }

  engine.step(dt, frames);
  if (gesture.isDebugMode()) {
    sandbox.applyPostStepOverrides(engine, dt);
  }
  render3d.render(engine);
  ui.updateHud();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
