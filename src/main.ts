import './style.css';
import { SoundEffects } from './audio';
import { loadConfig } from './config';
import { GameEngine } from './engine';
import { InputManager } from './input/inputManager';
import { ArenaRenderer } from './renderer';
import { GameUI } from './ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const audio = new SoundEffects();
const config = loadConfig();
const input = new InputManager();
const engine = new GameEngine(config, audio);
const renderer = new ArenaRenderer(canvas);
const ui = new GameUI(engine, input, audio);

let lastTimestamp = performance.now();

function loop(now: number): void {
  const rawDt = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  // Clamp delta time so tab-switching never causes huge physics jumps
  const dt = Math.min(0.05, Math.max(0.001, rawDt));

  // Controller Start/+ opens the pause menu (it confirms "next round" on the KO screen instead)
  if (input.pollMenuPressed() && engine.winnerId === null) {
    ui.toggleMenu();
  }

  // Allow starting next round via controller button / Space / Enter when KO overlay is visible
  if (engine.winnerId !== null && !engine.paused) {
    if (input.pollAnyConfirmPressed()) {
      engine.resetRound(false);
    }
  }

  const frames = input.pollFrames();
  engine.step(dt, frames);
  renderer.render(engine);
  ui.updateHud();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
