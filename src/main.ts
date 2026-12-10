import './style.css';
import './storageMigration'; // must stay first: renames legacy localStorage keys before anything reads them
import { AiManager } from './ai';
import { SoundEffects } from './audio';
import { GESTURE_CONTROL_ENABLED, loadConfig } from './config';
import { GameEngine } from './engine';
import { GestureController, PracticeSandbox } from './input/gesture';
import { InputManager } from './input/inputManager';
import { Render3DController } from './render3d/controller';
import { GameUI } from './ui/gameUI';

const stage = document.querySelector('.stage-wrap') as HTMLElement;

const audio = new SoundEffects();
const config = loadConfig();
const input = new InputManager();
const gesture = new GestureController();
const sandbox = new PracticeSandbox();
const engine = new GameEngine(config, audio);
const ai = new AiManager(engine);
const render3d = new Render3DController(stage, engine);
const ui = new GameUI(engine, input, audio, gesture, sandbox, render3d, ai);

// Dev-only handle for debugging from the console / automated UI checks
if (import.meta.env.DEV) {
  (window as unknown as { __kittyBrawl: unknown }).__kittyBrawl = { engine, input, ai };
}

let lastTimestamp = performance.now();
let roundOverElapsedSec = 0;

if (GESTURE_CONTROL_ENABLED) {
  input.setGestureProvider(gesture.pollPlayerFrame, () =>
    gesture.pollConfirmGesture(roundOverElapsedSec >= 1.0)
  );
}

function loop(now: number): void {
  const rawDt = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  // Clamp delta time so tab-switching never causes huge physics jumps
  const dt = Math.min(0.05, Math.max(0.001, rawDt));

  // Process new webcam pose frames (non-blocking ~30Hz) & update preview overlay
  if (GESTURE_CONTROL_ENABLED) {
    gesture.tick(now);
  }

  // Controller Start/+ opens the pause menu (it confirms "next round" on the KO screen instead)
  if (input.pollMenuPressed() && engine.winnerId === null) {
    ui.toggleMenu();
  }

  // Allow starting next round via controller button / Space / Enter / Slash gesture when KO overlay is visible
  if (engine.winnerId !== null && !engine.paused && !ui.blocksRoundConfirm()) {
    roundOverElapsedSec += dt;
    if (input.pollAnyConfirmPressed()) {
      roundOverElapsedSec = 0;
      engine.resetRound(false);
    }
  } else {
    roundOverElapsedSec = 0;
    // Clear any stale gesture confirm flags accumulated during active combat
    if (GESTURE_CONTROL_ENABLED) {
      gesture.pollConfirmGesture(false);
    }
  }

  const frames = input.pollFrames();
  ai.applyFrames(frames, dt);
  if (GESTURE_CONTROL_ENABLED && gesture.isDebugMode()) {
    const botFrame = sandbox.buildP2BotFrame(engine, dt);
    if (botFrame) {
      frames[1] = botFrame;
    }
  }

  engine.step(dt, frames);
  if (GESTURE_CONTROL_ENABLED && gesture.isDebugMode()) {
    sandbox.applyPostStepOverrides(engine, dt);
  }
  audio.update(engine);
  // Title / menus fully cover the arena; skip drawing it underneath
  if (!ui.isFrontEndOpaque()) render3d.render(engine);
  ui.updateHud();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
