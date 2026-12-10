import { AiManager } from '../ai';
import { GameEngine } from '../engine';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { PlayerId } from '../types';
import { byId } from './dom';
import { PLAYER_COLORS } from './players';

type GestureStatus = ReturnType<GestureController['getStatus']>;
type GestureSnapshots = ReturnType<GestureController['getSnapshots']>;

/**
 * In-game DOM overlay: compact top-center round score (2–10 players) and the round-over banner.
 * Per-player combat status (HP, energy, springs, skill) lives directly above each cat
 * in `Overlay2DHud` so players never have to look away; buffs & Healing Pack live on the 3D cat.
 */
export class Hud {
  private readonly scoreHost = document.querySelector('#hud .hud-score') as HTMLElement;
  private readonly roundOverlay = byId('round-overlay');
  private readonly winnerTitle = byId('winner-title');
  private readonly winnerSubtitle = byId('winner-subtitle');
  private lastWinnerShown: PlayerId | 'draw' | null = null;
  private lastScoreSig = '';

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
    if (id < 2 && this.cameraOwns(id, status, snaps)) {
      return status.zoneSplit === 'single'
        ? '📷 Cam (Full)'
        : id === 0
          ? '📷 Cam (Left)'
          : '📷 Cam (Right)';
    }

    const summary = this.input.getPlayerDeviceSummary(id);
    if (summary.kind === 'gamepad') {
      const icon = summary.gamepadKind === 'phone' ? '📱' : '🎮';
      return summary.connected ? `${icon} ${summary.shortLabel}` : `⚠ ${summary.shortLabel}`;
    }
    if (summary.kind === 'unassigned') {
      return '— Open';
    }
    return `⌨ ${summary.shortLabel}`;
  }

  update(): void {
    this.updateScoreBar();
    this.updateRoundOverlay();
  }

  private updateScoreBar(): void {
    const players = this.engine.players;
    const sig = players.map((p) => `${p.id}:${p.wins}:${p.hp > 0 ? 1 : 0}`).join('|');
    if (sig === this.lastScoreSig) return;
    this.lastScoreSig = sig;

    if (players.length === 2) {
      this.scoreHost.classList.remove('multi');
      this.scoreHost.innerHTML = `
        <span class="hud-score-tag p1">P1</span>
        <span class="hud-score-p1" id="p1-wins">${players[0].wins}</span>
        <span class="hud-score-sep">:</span>
        <span class="hud-score-p2" id="p2-wins">${players[1].wins}</span>
        <span class="hud-score-tag p2">P2</span>
      `;
      return;
    }

    this.scoreHost.classList.add('multi');
    this.scoreHost.innerHTML = players
      .map((p) => {
        const ko = p.hp <= 0 ? ' ko' : '';
        return `<span class="hud-score-pill${ko}" style="--pc:${PLAYER_COLORS[p.id]}"><i class="hud-score-dot"></i><b>P${p.id + 1}</b><em>${p.wins}</em></span>`;
      })
      .join('');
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
      Boolean(snaps[id]?.tracked)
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
      this.winnerTitle.textContent = players.length > 2 ? 'All Cats Down — Draw!' : 'Double KO — Draw!';
      this.winnerTitle.style.color = 'var(--accent)';
    } else {
      const p = players[winner];
      const diff = p.aiDifficulty;
      const aiSuffix = diff ? (diff === 'easy' ? ' (Easy AI)' : ' (Smart AI)') : '';
      this.winnerTitle.textContent = `P${winner + 1}${aiSuffix} ${BREEDS[p.breed].name} Wins!`;
      this.winnerTitle.style.color = PLAYER_COLORS[winner];
    }

    if (players.length === 2) {
      const p1Tag = players[0].isAi ? 'P1 AI' : 'P1';
      const p2Tag = players[1].isAi ? 'P2 AI' : 'P2';
      this.winnerSubtitle.textContent = `${p1Tag} ${players[0].wins} – ${players[1].wins} ${p2Tag}`;
    } else {
      const ranked = [...players].sort((a, b) => b.wins - a.wins || a.id - b.id);
      this.winnerSubtitle.textContent = ranked
        .map((p) => `${p.isAi ? `P${p.id + 1} AI` : `P${p.id + 1}`} ${p.wins}`)
        .join('  ·  ');
    }
    this.roundOverlay.classList.remove('hidden');
  }
}
