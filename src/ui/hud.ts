import { GameEngine, MAX_ENERGY } from '../engine';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { formatKeyCode, InputManager } from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { SKILL_METER_MAX, SKILL_NAMES, skillForBreed } from '../skills';
import { CatBreed, PlayerId } from '../types';
import { byId } from './dom';
import { PLAYER_COLORS, PLAYER_IDS } from './players';

type Player = GameEngine['players'][number];
type GestureStatus = ReturnType<GestureController['getStatus']>;
type GestureSnapshots = ReturnType<GestureController['getSnapshots']>;

/** One player's corner panel (`#p1-…`, `#p2-…` in index.html). */
interface PlayerPanel {
  breed: HTMLElement;
  padStatus: HTMLElement;
  energyFill: HTMLElement;
  energyText: HTMLElement;
  skill: HTMLElement;
  skillFill: HTMLElement;
  skillCharge: HTMLElement;
  skillText: HTMLElement;
  buff: HTMLElement;
  buffFill: HTMLElement;
  buffText: HTMLElement;
  healPack: HTMLElement;
  healPackFill: HTMLElement;
  healPackText: HTMLElement;
  wins: HTMLElement;
  telemetry: HTMLElement;
}

function queryPlayerPanel(id: PlayerId): PlayerPanel {
  const p = `p${id + 1}`;
  return {
    breed: byId(`${p}-breed`),
    padStatus: byId(`${p}-pad-status`),
    energyFill: byId(`${p}-energy-fill`),
    energyText: byId(`${p}-energy-text`),
    skill: byId(`${p}-skill`),
    skillFill: byId(`${p}-skill-fill`),
    skillCharge: byId(`${p}-skill-charge`),
    skillText: byId(`${p}-skill-text`),
    buff: byId(`${p}-buff`),
    buffFill: byId(`${p}-buff-fill`),
    buffText: byId(`${p}-buff-text`),
    healPack: byId(`${p}-healpack`),
    healPackFill: byId(`${p}-healpack-fill`),
    healPackText: byId(`${p}-healpack-text`),
    wins: byId(`${p}-wins`),
    telemetry: byId(`${p}-telemetry`),
  };
}

const clampPct = (v: number) => Math.max(0, Math.min(100, v));

/** In-game overlay: per-player status panels, round score and the round-over banner. */
export class Hud {
  private readonly panels = PLAYER_IDS.map(queryPlayerPanel);
  private readonly roundOverlay = byId('round-overlay');
  private readonly winnerTitle = byId('winner-title');
  private readonly winnerSubtitle = byId('winner-subtitle');
  private lastWinnerShown: PlayerId | 'draw' | null = null;

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly gesture: GestureController,
    private readonly sandbox: PracticeSandbox
  ) {
    byId('btn-next-round').addEventListener('click', () => this.engine.resetRound(false));
    byId('btn-reset-match').addEventListener('click', () => this.engine.resetRound(true));
  }

  setBreedLabel(id: PlayerId, breed: CatBreed): void {
    this.panels[id].breed.textContent = BREEDS[breed].name;
  }

  setTelemetryVisible(visible: boolean): void {
    for (const panel of this.panels) panel.telemetry.classList.toggle('hidden', !visible);
  }

  /** Current input source label for a player, as shown in its HUD panel. */
  inputLabel(id: PlayerId): string {
    return this.panels[id].padStatus.textContent?.trim() || 'Keyboard';
  }

  update(): void {
    const gestureStatus = this.gesture.getStatus();
    const gestureSnaps = this.gesture.getSnapshots();
    for (const id of PLAYER_IDS) {
      const player = this.engine.players[id];
      const panel = this.panels[id];
      this.updateEnergy(player, panel);
      this.updateSkill(player, panel);
      this.updateBuff(player, panel);
      this.updateHealPack(player, panel);
      panel.wins.textContent = `${player.wins}`;
      this.updateTelemetry(player, panel, gestureStatus, gestureSnaps);
      this.updatePadStatus(id, panel, gestureStatus, gestureSnaps);
    }
    this.updateRoundOverlay();
  }

  /** Energy (stamina) bar — HP is shown by the overhead bars in the arena. */
  private updateEnergy(player: Player, panel: PlayerPanel): void {
    const pct = clampPct((player.energy / MAX_ENERGY) * 100);
    panel.energyFill.style.width = `${pct}%`;
    panel.energyFill.classList.toggle('eating', player.isEating);
    panel.energyFill.classList.toggle('low', !player.isEating && pct <= 25);
    panel.energyFill.classList.toggle('mid', !player.isEating && pct > 25 && pct <= 55);
    const powerPct = Math.round(this.engine.getEffectiveStatScale(player) * 100);
    const icon = player.isEating ? '👅' : '⚡';
    panel.energyText.textContent = `${icon} ${Math.round(player.energy)} · ${powerPct}%`;
  }

  /** Skill meter: fills over the round; glows when ready; shows time left while the skill runs. */
  private updateSkill(player: Player, panel: PlayerPanel): void {
    const kind = skillForBreed(player.breed);
    const show = kind !== null && this.engine.config.skillsEnabled;
    panel.skill.classList.toggle('hidden', !show);
    if (!show) return;

    const active = player.skillActive !== null;
    const ready = !active && player.skillMeter >= SKILL_METER_MAX;
    panel.skill.classList.toggle('active', active);
    panel.skill.classList.toggle('ready', ready);
    const name = SKILL_NAMES[kind];
    if (active) {
      const left = Math.max(0, player.skillDuration - player.skillTimer);
      panel.skillFill.style.width = `${clampPct((left / Math.max(0.01, player.skillDuration)) * 100)}%`;
      panel.skillCharge.style.width = '0%';
      panel.skillText.textContent =
        player.skillActive === 'scare-pee'
          ? `💦 ${name} · ${Math.ceil(left)}s`
          : player.skillActive === 'hissteria'
            ? `😾 ${name}!`
            : player.skillActive === 'scratcher-rampage'
              ? `📦 ${name} · ${Math.ceil(left)}s`
              : player.skillActive === 'spotlight-charm'
                ? `💖 ${name} · ${Math.ceil(left)}s`
                : player.skillActive === 'bunny-kick'
                  ? `🐇 ${name}!`
                  : player.skillActive === 'zoomies-yowl'
                    ? `🔥 ${name}!`
                    : `🌀 ${name}!`;
      return;
    }
    panel.skillFill.style.width = `${clampPct((player.skillMeter / SKILL_METER_MAX) * 100)}%`;
    const hold = Math.max(0.05, this.engine.config.skillHoldTime);
    panel.skillCharge.style.width = ready ? `${clampPct((player.skillChargeTimer / hold) * 100)}%` : '0%';
    if (ready) {
      const key = formatKeyCode(this.input.getBindings()[player.id].keyboard.dart);
      panel.skillText.textContent = `✨ ${name} · hold [${key}]`;
    } else {
      panel.skillText.textContent = `🌀 ${Math.floor(player.skillMeter)}%`;
    }
  }

  /** Active Meowgic Tome buff (Zoomies Fury / Nine Lives Shield): icon + draining bar. */
  private updateBuff(player: Player, panel: PlayerPanel): void {
    const hasBuff = player.activeBuff !== null && player.buffTimer > 0 && player.hp > 0;
    panel.buff.classList.toggle('hidden', !hasBuff);
    if (!hasBuff) return;

    const isZoomies = player.activeBuff === 'zoomies';
    panel.buff.classList.toggle('zoomies', isZoomies);
    panel.buff.classList.toggle('nine-lives', !isZoomies);
    panel.buff.classList.toggle('expiring', player.buffTimer <= 3.5);
    const duration = Math.max(0.01, player.buffMaxDuration || 20);
    panel.buffFill.style.width = `${clampPct((player.buffTimer / duration) * 100)}%`;
    panel.buffText.textContent = isZoomies ? '🔥' : '🛡️';
  }

  /** Persistent Healing Pack reserve (never expires until fully used). */
  private updateHealPack(player: Player, panel: PlayerPanel): void {
    const hasPack = player.healPackRemaining > 0.01 && player.hp > 0;
    panel.healPack.classList.toggle('hidden', !hasPack);
    if (!hasPack) return;

    panel.healPack.classList.toggle('healing', player.isHealing);
    const packMax = Math.max(1, player.healPackMax || this.engine.config.tomeHealPackAmount);
    panel.healPackFill.style.width = `${clampPct((player.healPackRemaining / packMax) * 100)}%`;
    const rem = Math.ceil(player.healPackRemaining);
    if (player.isHealing) {
      panel.healPackText.textContent = `👅 +${Math.round(this.engine.config.tomeHealRate)}/s · ${rem}`;
    } else {
      const keyLabel = formatKeyCode(this.input.getBindings()[player.id].keyboard.melee);
      panel.healPackText.textContent = `✚ ${rem} · hold [${keyLabel}]`;
    }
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

  private updateTelemetry(
    player: Player,
    panel: PlayerPanel,
    status: GestureStatus,
    snaps: GestureSnapshots
  ): void {
    const speed = Math.round(Math.hypot(player.vel.x, player.vel.y));
    if (this.cameraOwns(player.id, status, snaps)) {
      const dbg = snaps[player.id].debug;
      panel.telemetry.textContent = `Cadence: ${dbg.rawCadenceHz.toFixed(1)}Hz · Lift: ${Math.round(dbg.stepHeightCm)}cm · Speed: ${speed}`;
      return;
    }
    const cd = player.dashCooldownTimer;
    const dash = this.engine.config.dashEnabled
      ? cd <= 0
        ? ' · Dash: Ready'
        : ` · Dash: ${cd.toFixed(1)}s`
      : '';
    panel.telemetry.textContent = `Speed: ${speed}${dash}`;
  }

  /** Input source badge: practice bot, gesture camera, gamepad or keyboard. */
  private updatePadStatus(
    id: PlayerId,
    panel: PlayerPanel,
    status: GestureStatus,
    snaps: GestureSnapshots
  ): void {
    const el = panel.padStatus;
    if (id === 1 && this.gesture.isDebugMode() && this.sandbox.state.botMode !== 'off') {
      el.textContent =
        this.sandbox.state.botMode === 'dummy' ? '🤖 Bot (Dummy)' : '🤖 Bot (Sparring)';
      el.classList.add('connected');
      return;
    }

    if (this.cameraOwns(id, status, snaps)) {
      el.textContent =
        status.zoneSplit === 'single'
          ? '📷 Cam (Full)'
          : id === 0
            ? '📷 Cam (Left)'
            : '📷 Cam (Right)';
      el.classList.add('connected');
      return;
    }

    const gpIdx = this.input.getBindings()[id].gamepad.gamepadIndex;
    const pad =
      gpIdx !== null
        ? this.input.getConnectedGamepads().find((p) => p.index === gpIdx)
        : undefined;
    el.textContent = pad ? `🎮 Pad ${pad.index}` : '⌨ Keyboard';
    el.classList.toggle('connected', pad !== undefined);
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
      this.winnerTitle.textContent = `P${winner + 1} ${BREEDS[players[winner].breed].name} Wins!`;
      this.winnerTitle.style.color = PLAYER_COLORS[winner];
    }
    this.winnerSubtitle.textContent = `P1 ${players[0].wins} – ${players[1].wins} P2`;
    this.roundOverlay.classList.remove('hidden');
  }
}
