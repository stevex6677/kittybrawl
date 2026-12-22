import './style.css';
import './storageMigration'; // must stay first: renames legacy localStorage keys before anything reads them
import { AiManager } from './ai';
import { SoundEffects } from './audio';
import { waterCharge } from './bathroom';
import { GESTURE_CONTROL_ENABLED, loadConfig } from './config';
import { GameEngine } from './engine';
import { GestureController, PracticeSandbox } from './input/gesture';
import { InputManager } from './input/inputManager';
import { PHONE_VIRTUAL_INDEX_BASE } from './input/phoneProtocol';
import { BREEDS } from './render/cat';
import { Render3DController } from './render3d/controller';
import { isScreenGateActive } from './screenGate';
import { SKILL_METER_MAX } from './skills';
import { MAX_PLAYERS } from './types';
import { GameUI } from './ui/gameUI';
import { ROUND_CONFIRM_UNLOCK_SEC } from './ui/hud';
import { getPlayerColor } from './ui/players';
import { getNearestDockForKayak, isSoloKayak, WATERPARK, waterParkGunCharge } from './waterpark';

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
const prevPlayerHp: number[] = Array.from({ length: MAX_PLAYERS }, () => config.maxHp);

function syncPhoneFeedback(): void {
  const bridge = input.getPhoneBridge();
  if (bridge.getPhoneCount() === 0) return;

  const phase = ui.getPhonePhase();
  const phonePads = bridge.getVirtualGamepads();

  for (const pad of phonePads) {
    const owner = input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
    if (owner === null) {
      bridge.sendFeedback(pad.index, {
        playerId: null,
        playerLabel: `Phone ${pad.index - PHONE_VIRTUAL_INDEX_BASE + 1}`,
        color: '#38bdf8',
        breedName: '',
        hp: 100,
        maxHp: 100,
        skillMeter: 0,
        skillReady: false,
        alive: true,
        phase: 'waiting',
      });
      continue;
    }

    const p = engine.players[owner];
    const color = getPlayerColor(owner);
    const breedName =
      phase === 'lobby'
        ? ui.getLobbyBreedName(owner) || (p ? BREEDS[p.breed].name : '')
        : p
          ? BREEDS[p.breed].name
          : '';
    const hp = p ? p.hp : engine.config.maxHp;
    const maxHp = p ? p.maxHp : engine.config.maxHp;
    const skillMeter = p ? p.skillMeter : 0;
    const skillReady = Boolean(
      p &&
        !engine.arena.waterpark &&
        engine.config.skillsEnabled &&
        !p.skillActive &&
        p.skillMeter >= SKILL_METER_MAX - 0.1
    );
    const alive = p ? p.hp > 0 : true;

    const wpBoat =
      phase === 'playing' && engine.arena.waterpark && p?.waterpark && p.waterpark.kayakId !== null
        ? engine.kayaks.find((k) => k.id === p.waterpark!.kayakId) ?? null
        : null;
    const waterParkSeat =
      phase === 'playing' && engine.arena.waterpark && p?.waterpark
        ? wpBoat
          ? isSoloKayak(wpBoat)
            ? 'solo'
            : (p.waterpark.seat ?? 'driver')
          : 'dock'
        : undefined;
    const canDisembark = Boolean(wpBoat && getNearestDockForKayak(engine.arena, wpBoat));
    const wpCanFire = Boolean(wpBoat && (waterParkSeat === 'gunner' || waterParkSeat === 'solo'));
    const wpGunWater = wpCanFire && wpBoat ? wpBoat.gunWater : undefined;
    const wpGunReady =
      Boolean(
        wpCanFire &&
          wpBoat &&
          p &&
          wpBoat.gunWater >= WATERPARK.gun.power.cost &&
          waterParkGunCharge(p, wpBoat) >= 1
      );

    bridge.sendFeedback(pad.index, {
      playerId: owner,
      playerLabel: `P${owner + 1}`,
      color,
      breedName,
      hp,
      maxHp,
      skillMeter,
      skillReady,
      water:
        phase === 'playing' && p?.bath
          ? p.springs
          : wpGunWater,
      waterReady:
        (phase === 'playing' && !!p && waterCharge(p) === 1) || wpGunReady,
      snowballs: phase === 'playing' && p?.snowBackyard ? p.springs : undefined,
      snowPack: phase === 'playing' && Boolean(p?.snowBackyard?.onSnow && p.springs < 5),
      waterParkSeat,
      canDisembark,
      alive,
      phase,
    });
  }

  // Trigger brief haptic rumble on a player's phone when their cat takes damage during combat
  if (phase === 'playing' && !engine.paused) {
    for (const p of engine.players) {
      const prev = prevPlayerHp[p.id] ?? p.hp;
      if (prev - p.hp >= 2) {
        const dev = input.getPlayerDevice(p.id);
        if (dev.kind === 'gamepad' && dev.gamepadIndex >= PHONE_VIRTUAL_INDEX_BASE) {
          const isKo = p.hp <= 0;
          bridge.sendRumble(dev.gamepadIndex, isKo ? 220 : 70, isKo ? 0.9 : 0.4, isKo ? 1.0 : 0.65);
        }
      }
      prevPlayerHp[p.id] = p.hp;
    }
  } else {
    for (const p of engine.players) {
      prevPlayerHp[p.id] = p.hp;
    }
  }
}

if (GESTURE_CONTROL_ENABLED) {
  input.setGestureProvider(gesture.pollPlayerFrame, () =>
    gesture.pollConfirmGesture(roundOverElapsedSec >= 1.0)
  );
}

function loop(now: number): void {
  if (isScreenGateActive()) {
    lastTimestamp = performance.now();
    requestAnimationFrame(loop);
    return;
  }

  const rawDt = (now - lastTimestamp) / 1000;
  lastTimestamp = now;
  // Clamp delta time so tab-switching never causes huge physics jumps
  const dt = Math.min(0.05, Math.max(0.001, rawDt));

  // Never consume countdown, input, AI or replay time behind the loading page.
  if (!ui.isFrontEndOpaque() && render3d.waitForScene(engine)) {
    lastTimestamp = performance.now();
    requestAnimationFrame(loop);
    return;
  }

  // In-page 3v3 AI Replay Mode drives engine deterministically from recorded control frames
  if (ui.isReplayModeActive()) {
    ui.stepReplay(dt);
    audio.update(engine);
    render3d.render(engine);
    requestAnimationFrame(loop);
    return;
  }

  // Process new webcam pose frames (non-blocking ~30Hz) & update preview overlay
  if (GESTURE_CONTROL_ENABLED) {
    gesture.tick(now);
  }

  // Controller Start/+ opens the pause menu (it confirms "next round" on the KO screen instead)
  if (input.pollMenuPressed() && engine.winnerId === null) {
    ui.toggleMenu();
  }

  // Allow starting next round via controller button / Space / Enter / Slash gesture after the anti-misclick grace period
  if (engine.winnerId !== null && !engine.paused && !ui.blocksRoundConfirm()) {
    roundOverElapsedSec += dt;
    if (roundOverElapsedSec >= ROUND_CONFIRM_UNLOCK_SEC && input.pollAnyConfirmPressed()) {
      roundOverElapsedSec = 0;
      engine.nextRound(false);
    }
  } else {
    roundOverElapsedSec = 0;
    // Clear any stale gesture confirm flags accumulated during active combat
    if (GESTURE_CONTROL_ENABLED) {
      gesture.pollConfirmGesture(false);
    }
  }

  const frames = input.pollFrames(engine.playerCount);
  ai.applyFrames(frames, dt);
  ui.steerTutorialPartner(frames);
  if (GESTURE_CONTROL_ENABLED && gesture.isDebugMode()) {
    const botFrame = sandbox.buildP2BotFrame(engine, dt);
    if (botFrame && frames.length > 1) {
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
  ui.updateHud(roundOverElapsedSec);
  syncPhoneFeedback();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
