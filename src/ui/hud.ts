import { AiManager } from '../ai';
import { GameEngine } from '../engine';
import { aiDifficultyLabel, isZh, onLocaleChange, t, teamName } from '../i18n';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { PlayerId } from '../types';
import { catSpot, catTag } from './catShelf';
import { byId } from './dom';
import { bindFullscreenButton } from './fullscreen';
import { PLAYER_COLORS, TEAM_COLORS } from './players';

type GestureStatus = ReturnType<GestureController['getStatus']>;
type GestureSnapshots = ReturnType<GestureController['getSnapshots']>;

/** Let the KO blow & knockback breathe before sweeping in the round-over banner (s). */
export const ROUND_BANNER_DELAY_SEC = 0.85;
/** Total anti-misclick grace period from KO until Next Round accepts confirm presses (s). */
export const ROUND_CONFIRM_UNLOCK_SEC = 2.2;

/**
 * In-game DOM overlay: compact top-center round score (2–10 players) and the round-over banner.
 * Per-player combat status (HP, energy, springs, skill) lives directly above each cat
 * in `Overlay2DHud` so players never have to look away; buffs & Healing Pack live on the 3D cat.
 */
export class Hud {
  private readonly scoreHost = document.querySelector('#hud .hud-score') as HTMLElement;
  private readonly roundOverlay = byId('round-overlay');
  private readonly roundCard = byId('round-card');
  private readonly roundKicker = byId('round-kicker');
  private readonly roundPortraits = byId('round-portraits');
  private readonly winnerTitle = byId('winner-title');
  private readonly winnerSubtitle = byId('winner-subtitle');
  private readonly btnNextRound = byId<HTMLButtonElement>('btn-next-round');
  private readonly roundNextFill = byId('round-next-fill');
  private lastWinnerShown: PlayerId | 'draw' | null = null;
  private lastRoundsToWin = 5;
  private roundBannerPopulated = false;
  private roundConfirmUnlocked = false;
  private lastScoreSig = '';

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly gesture: GestureController,
    private readonly sandbox: PracticeSandbox,
    private readonly ai: AiManager,
    private readonly render3d: Render3DController
  ) {
    this.btnNextRound.addEventListener('click', () => {
      if (!this.roundConfirmUnlocked) return;
      this.btnNextRound.blur();
      this.engine.nextRound(false);
    });
    bindFullscreenButton(byId<HTMLButtonElement>('btn-fullscreen'), { compact: true });
    this.syncStaticLabels();
    onLocaleChange(() => {
      this.syncStaticLabels();
      this.lastScoreSig = '';
      this.updateScoreBar();
      if (this.roundBannerPopulated && this.lastWinnerShown !== null) {
        this.populateRoundCard(this.lastWinnerShown, this.lastRoundsToWin);
      }
    });
  }

  private syncStaticLabels(): void {
    const btnMenu = byId<HTMLButtonElement>('btn-menu');
    btnMenu.title = t('hud.menuTitle');
    btnMenu.innerHTML = `<span class="hud-menu-icon">&#9776;</span> ${t('hud.menu')} <kbd>Esc</kbd>`;
    const nextLabel = this.btnNextRound.querySelector('.round-next-label');
    if (nextLabel) {
      nextLabel.innerHTML = `${t('hud.nextRound')} <kbd>Space</kbd> <span class="round-next-pad">A</span>`;
    }
    const menuTip = document.getElementById('menu-tip');
    if (menuTip) menuTip.innerHTML = t('hud.menuTip');
  }

  setTelemetryVisible(visible: boolean): void {
    this.render3d.setTelemetryVisible(visible);
  }

  /** Current input source label for a player (used in the Pause Menu player slots). */
  inputLabel(id: PlayerId): string {
    if (id === 1 && this.gesture.isDebugMode() && this.sandbox.state.botMode !== 'off') {
      return this.sandbox.state.botMode === 'dummy' ? t('hud.botDummy') : t('hud.botSparring');
    }

    const aiDiff = this.ai.getDifficulty(id);
    if (aiDiff !== null) {
      return `🤖 ${aiDifficultyLabel(aiDiff)}`;
    }

    const status = this.gesture.getStatus();
    const snaps = this.gesture.getSnapshots();
    if (id < 2 && this.cameraOwns(id, status, snaps)) {
      return status.zoneSplit === 'single'
        ? t('hud.camFull')
        : id === 0
          ? t('hud.camLeft')
          : t('hud.camRight');
    }

    const summary = this.input.getPlayerDeviceSummary(id);
    if (summary.kind === 'gamepad') {
      const icon = summary.gamepadKind === 'phone' ? '📱' : '🎮';
      return summary.connected ? `${icon} ${summary.shortLabel}` : `⚠ ${summary.shortLabel}`;
    }
    if (summary.kind === 'unassigned') {
      return t('hud.open');
    }
    return `⌨ ${summary.shortLabel}`;
  }

  update(roundOverElapsedSec = 0, roundsToWin = 5): void {
    this.lastRoundsToWin = roundsToWin;
    this.updateScoreBar();
    this.updateRoundOverlay(roundOverElapsedSec, roundsToWin);
  }

  private updateScoreBar(): void {
    const players = this.engine.players;
    const teamMode = this.engine.isTeamMode();
    const sig =
      (teamMode ? `T${this.engine.teamWins.join(':')}|` : '') +
      players
        .map((p) => `${p.id}:${p.wins}:${p.hp > 0 ? 1 : p.revivedById !== null ? 2 : 0}`)
        .join('|');
    if (sig === this.lastScoreSig) return;
    this.lastScoreSig = sig;

    if (teamMode) {
      // Team Battle: RED n : n BLUE with a pip per cat (dimmed when KO'd, pulsing gold while being revived)
      this.scoreHost.classList.remove('multi');
      const pips = (team: 0 | 1) =>
        players
          .filter((p) => p.team === team)
          .map((p) => {
            const cls = p.hp > 0 ? '' : p.revivedById !== null ? ' ko reviving' : ' ko';
            return `<i class="hud-team-pip${cls}" style="--pc:${p.color}"></i>`;
          })
          .join('');
      const [red, blue] = this.engine.teamWins;
      const redLabel = isZh() ? teamName(0) : 'RED';
      const blueLabel = isZh() ? teamName(1) : 'BLUE';
      this.scoreHost.innerHTML = `
        <span class="hud-team-pips">${pips(0)}</span>
        <span class="hud-score-tag" style="background:${TEAM_COLORS[0]}">${redLabel}</span>
        <span class="hud-score-p1">${red}</span>
        <span class="hud-score-sep">:</span>
        <span class="hud-score-p2">${blue}</span>
        <span class="hud-score-tag" style="background:${TEAM_COLORS[1]}">${blueLabel}</span>
        <span class="hud-team-pips">${pips(1)}</span>
      `;
      return;
    }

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

  private updateRoundOverlay(roundOverElapsedSec: number, roundsToWin: number): void {
    const winner = this.engine.winnerId;
    if (winner === null) {
      if (this.lastWinnerShown !== null || this.roundBannerPopulated) {
        this.lastWinnerShown = null;
        this.roundBannerPopulated = false;
        this.roundConfirmUnlocked = false;
        this.roundOverlay.classList.add('hidden');
        this.btnNextRound.disabled = true;
        this.btnNextRound.classList.add('locked');
        this.btnNextRound.classList.remove('ready');
        this.roundNextFill.style.transform = 'scaleX(0)';
      }
      return;
    }

    if (winner !== this.lastWinnerShown) {
      this.lastWinnerShown = winner;
      this.roundBannerPopulated = false;
      this.roundConfirmUnlocked = false;
      this.roundOverlay.classList.add('hidden');
    }

    // Let the dramatic KO moment play out before revealing the banner
    if (roundOverElapsedSec < ROUND_BANNER_DELAY_SEC) return;

    if (!this.roundBannerPopulated) {
      this.roundBannerPopulated = true;
      this.populateRoundCard(winner, roundsToWin);
      this.roundOverlay.classList.remove('hidden');
    }

    // Smoothly fill the anti-misclick unlock bar across [ROUND_BANNER_DELAY_SEC .. ROUND_CONFIRM_UNLOCK_SEC]
    const lockSpan = Math.max(0.05, ROUND_CONFIRM_UNLOCK_SEC - ROUND_BANNER_DELAY_SEC);
    const progress = Math.max(0, Math.min(1, (roundOverElapsedSec - ROUND_BANNER_DELAY_SEC) / lockSpan));
    this.roundNextFill.style.transform = `scaleX(${progress.toFixed(4)})`;

    const unlocked = roundOverElapsedSec >= ROUND_CONFIRM_UNLOCK_SEC;
    if (unlocked !== this.roundConfirmUnlocked) {
      this.roundConfirmUnlocked = unlocked;
      this.btnNextRound.disabled = !unlocked;
      this.btnNextRound.classList.toggle('locked', !unlocked);
      this.btnNextRound.classList.toggle('ready', unlocked);
    }
  }

  private populateRoundCard(winner: PlayerId | 'draw', roundsToWin: number): void {
    const players = this.engine.players;
    const showWinners = (cats: typeof players) => {
      this.roundPortraits.style.setProperty('--cols', String(cats.length));
      this.roundPortraits.replaceChildren(
        ...cats.map((p) => {
          const spot = catSpot(p.breed, p.color, [catTag(p.isAi ? t('common.cpu') : `P${p.id + 1}`, p.color, true)]);
          spot.firstElementChild!.classList.add('picked');
          spot.classList.toggle('ko', p.hp <= 0);
          return spot;
        })
      );
    };
    showWinners([]);

    const renderPips = (wins: number, target: number, color: string, newest: boolean) => {
      if (target <= 1) return '';
      const count = Math.max(target, wins);
      return `<span class="round-pips">${Array.from({ length: count }, (_, i) => {
        const lit = i < wins;
        const fresh = newest && i === wins - 1;
        return `<i class="round-pip${lit ? ' lit' : ''}${fresh ? ' fresh' : ''}" style="--pc:${color}"></i>`;
      }).join('')}</span>`;
    };

    if (this.engine.isTeamMode()) {
      const [red, blue] = this.engine.teamWins;
      if (winner === 'draw') {
        this.roundCard.style.setProperty('--win-color', '#ffd166');
        this.roundKicker.textContent = t('hud.doubleKo');
        this.winnerTitle.textContent = t('hud.drawRound');
      } else {
        const team = this.engine.winnerTeam ?? 0;
        const teamColor = TEAM_COLORS[team];
        this.roundCard.style.setProperty('--win-color', teamColor);
        this.roundKicker.textContent = t('hud.ko');
        this.winnerTitle.textContent = t('hud.teamWins', { team: teamName(team) });

        showWinners(players.filter((p) => p.team === team));
      }

      const wonTeam = winner === 'draw' ? null : (this.engine.winnerTeam ?? 0);
      this.winnerSubtitle.innerHTML = `
        <div class="round-team-side red">
          <span class="round-team-badge" style="--pc:${TEAM_COLORS[0]}">${teamName(0)}</span>
          ${renderPips(red, roundsToWin, TEAM_COLORS[0], wonTeam === 0)}
          <strong class="round-team-num">${red}</strong>
        </div>
        <div class="round-team-side blue">
          <strong class="round-team-num">${blue}</strong>
          ${renderPips(blue, roundsToWin, TEAM_COLORS[1], wonTeam === 1)}
          <span class="round-team-badge" style="--pc:${TEAM_COLORS[1]}">${teamName(1)}</span>
        </div>`;
      return;
    }

    if (winner === 'draw') {
      this.roundCard.style.setProperty('--win-color', '#ffd166');
      this.roundKicker.textContent = t('hud.doubleKo');
      this.winnerTitle.textContent = players.length > 2 ? t('hud.allDownDraw') : t('hud.drawRound');
    } else {
      const p = players[winner];
      const diff = p.aiDifficulty;
      const aiSuffix = diff ? t('hud.aiSuffix', { diff: aiDifficultyLabel(diff) }) : '';
      this.roundCard.style.setProperty('--win-color', PLAYER_COLORS[winner]);
      this.roundKicker.textContent = t('hud.ko');
      this.winnerTitle.textContent = t('hud.playerWins', { n: winner + 1, ai: aiSuffix, breed: BREEDS[p.breed].name });
      showWinners([p]);
    }

    const ranked = [...players].sort((a, b) => b.wins - a.wins || a.id - b.id);
    this.winnerSubtitle.innerHTML = ranked
      .map(
        (p) =>
          `<span class="round-ffa-chip" style="--pc:${PLAYER_COLORS[p.id]}"><b>${p.isAi ? `P${p.id + 1} AI` : `P${p.id + 1}`}</b><em>${p.wins}</em></span>`
      )
      .join('');
  }
}
