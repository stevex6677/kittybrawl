import { AiManager } from '../ai';
import { GameEngine } from '../engine';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { PlayerId } from '../types';
import { byId } from './dom';
import { PLAYER_COLORS, PLAYER_IDS } from './players';

type GestureStatus = ReturnType<GestureController['getStatus']>;
type GestureSnapshots = ReturnType<GestureController['getSnapshots']>;

/**
 * In-game DOM overlay: compact top-center round score and the round-over banner.
 * Per-player combat status (HP, energy, springs, skill) lives directly above each cat
 * in `Overlay2DHud` so players never have to look away; buffs & Healing Pack live on the 3D cat.
 */
export class Hud {
  private readonly wins = PLAYER_IDS.map((id) => byId(`p${id + 1}-wins`));
  private readonly roundOverlay = byId('round-overlay');
  private readonly winnerTitle = byId('winner-title');
  private readonly winnerSubtitle = byId('winner-subtitle');
  private lastWinnerShown: PlayerId | 'draw' | null = null;

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly gesture: GestureController,
    private readonly sandbox: PracticeSandbox,
    private readonly ai: AiManager,
    private readonly render3d: Render3DController
  ) {
    byId('btn-next-round').addEventListener('click', () => this.engine.resetRound(false));
    byId('btn-reset-match').addEventListener('click', () => this.engine.resetRound(true));
  }

  setTelemetryVisible(visible: boolean): void {
    this.render3d.setTelemetryVisible(visible);
  }

  /** Current input source label for a player (used in the Pause Menu player slots). */
  inputLabel(id: PlayerId): string {
    if (id === 1 && this.gesture.isDebugMode() && this.sandbox.state.botMode !== 'off') {
      return this.sandbox.state.botMode === 'dummy' ? '🤖 Bot (Dummy)' : '🤖 Bot (Sparring)';
    }

    const aiDiff = this.ai.getDifficulty(id);
    if (aiDiff !== null) {
      return aiDiff === 'easy' ? '🤖 Easy' : '🤖 Smart';
    }

    const status = this.gesture.getStatus();
    const snaps = this.gesture.getSnapshots();
    if (this.cameraOwns(id, status, snaps)) {
      return status.zoneSplit === 'single'
        ? '📷 Cam (Full)'
        : id === 0
          ? '📷 Cam (Left)'
          : '📷 Cam (Right)';
    }

    const gpIdx = this.input.getBindings()[id].gamepad.gamepadIndex;
    const pad =
      gpIdx !== null
        ? this.input.getConnectedGamepads().find((p) => p.index === gpIdx)
        : undefined;
    return pad ? `🎮 Pad ${pad.index}` : '⌨ Keyboard';
  }

  update(): void {
    for (const id of PLAYER_IDS) {
      this.wins[id].textContent = `${this.engine.players[id].wins}`;
    }
    this.updateRoundOverlay();
  }

  /** Whether the gesture camera currently drives this player. */
  private cameraOwns(
    id: PlayerId,
    status: GestureStatus,
    snaps: GestureSnapshots
  ): status is Extract<GestureStatus, { state: 'active' }> {
    return (
      status.state === 'active' &&
      (id === 0 || status.zoneSplit === 'split') &&
      snaps[id].tracked
    );
  }

  private updateRoundOverlay(): void {
    const winner = this.engine.winnerId;
    if (winner === this.lastWinnerShown) return;
    this.lastWinnerShown = winner;
    if (winner === null) {
      this.roundOverlay.classList.add('hidden');
      return;
    }
    const players = this.engine.players;
    if (winner === 'draw') {
      this.winnerTitle.textContent = 'Double KO — Draw!';
      this.winnerTitle.style.color = 'var(--accent)';
    } else {
      const diff = players[winner].aiDifficulty;
      const aiSuffix = diff ? (diff === 'easy' ? ' (Easy AI)' : ' (Smart AI)') : '';
      this.winnerTitle.textContent = `P${winner + 1}${aiSuffix} ${BREEDS[players[winner].breed].name} Wins!`;
      this.winnerTitle.style.color = PLAYER_COLORS[winner];
    }
    const p1Tag = players[0].isAi ? 'P1 AI' : 'P1';
    const p2Tag = players[1].isAi ? 'P2 AI' : 'P2';
    this.winnerSubtitle.textContent = `${p1Tag} ${players[0].wins} – ${players[1].wins} ${p2Tag}`;
    this.roundOverlay.classList.remove('hidden');
  }
}
