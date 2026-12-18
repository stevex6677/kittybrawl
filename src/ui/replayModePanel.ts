import './replayModePanel.css';
import type { SoundEffects } from '../audio';
import type { GameEngine } from '../engine';
import { BREEDS } from '../render/cat';
import type { Render3DController } from '../render3d/controller';
import { SKILL_METER_MAX } from '../skills';
import {
  applyReplayToEngine,
  decodeControlFrame,
  type ReplayFile,
} from '../tournament';
import type { GameConfig } from '../types';

interface ReplayListItem {
  filename: string;
  matchId: string;
  createdAt: string;
  mapId: string;
  mapName: string;
  durationSec: number;
  winnerTeam: 0 | 1 | null;
  reason: string;
  teams: ReplayFile['teams'];
}

export function isReplayModeUrl(url: URL): boolean {
  const shortcut = /^replay(?:%20|[ +_-])?(?:mode)?$/i;
  const path = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  return (
    shortcut.test(path) ||
    shortcut.test(url.hash.slice(1)) ||
    url.searchParams.has('replay')
  );
}

export function getReplayFileParam(url: URL): string | null {
  const raw = url.searchParams.get('replay');
  if (!raw || raw === '1' || raw === 'true') return null;
  return raw;
}

/**
 * In-page 3v3 AI Tournament Replay Viewer modeled after TestModePanel.
 * Reuses the main game's live GameEngine, Render3DController, and SoundEffects directly
 * on the main webpage with mouse + keyboard controls (no gamepad navigation needed).
 */
export class ReplayModePanel {
  public readonly directEntry: boolean;
  public readonly initialReplayFile: string | null;

  private readonly root: HTMLElement;
  private readonly redNameEl: HTMLElement;
  private readonly blueNameEl: HTMLElement;
  private readonly mapNameEl: HTMLElement;
  private readonly clockCurEl: HTMLElement;
  private readonly clockTotalEl: HTMLElement;
  private readonly statusPillEl: HTMLElement;
  private readonly rosterRedEl: HTMLElement;
  private readonly rosterBlueEl: HTMLElement;

  private readonly btnPlay: HTMLButtonElement;
  private readonly btnRestart: HTMLButtonElement;
  private readonly btnStepBack: HTMLButtonElement;
  private readonly btnStepFwd: HTMLButtonElement;
  private readonly scrubSlider: HTMLInputElement;
  private readonly speedGroup: HTMLElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly fileInput: HTMLInputElement;

  private readonly drawerModal: HTMLElement;
  private readonly replayListEl: HTMLElement;
  private readonly draftModal: HTMLElement;
  private readonly draftTitleEl: HTMLElement;
  private readonly draftSubtitleEl: HTMLElement;
  private readonly draftBansEl: HTMLElement;
  private readonly draftPicksEl: HTMLElement;
  private readonly resultModal: HTMLElement;
  private readonly resultBannerEl: HTMLElement;
  private readonly resultSubEl: HTMLElement;
  private readonly resultStatsEl: HTMLElement;

  private active = false;
  private currentReplay: ReplayFile | null = null;
  private currentTick = 0;
  private playing = false;
  private playbackSpeed = 1;
  private accumSec = 0;
  private resultShown = false;
  private hudTickCounter = 0;
  private savedConfig: GameConfig | null = null;
  private savedMuted = false;
  private onExitCallback: (() => void) | null = null;

  constructor(
    private readonly engine: GameEngine,
    private readonly audio: SoundEffects,
    private readonly render3d: Render3DController
  ) {
    const url = new URL(window.location.href);
    this.directEntry = isReplayModeUrl(url);
    this.initialReplayFile = getReplayFileParam(url);

    this.root = document.createElement('div');
    this.root.id = 'replay-mode-root';
    this.root.className = 'rm-root hidden';
    this.root.innerHTML = `
      <header class="rm-top-bar">
        <div class="rm-team rm-team-red">
          <span class="rm-badge">RED</span>
          <span class="rm-team-name" data-rm="red-name">—</span>
        </div>

        <div class="rm-center">
          <div class="rm-map-label" data-rm="map-name">AI Replay Mode</div>
          <div class="rm-clock-row">
            <span data-rm="clock-cur">00:00.0</span>
            <span class="rm-clock-sep">/</span>
            <span data-rm="clock-total">00:00.0</span>
            <span class="rm-status-pill" data-rm="status">IDLE</span>
          </div>
        </div>

        <div class="rm-team rm-team-blue">
          <span class="rm-team-name" data-rm="blue-name">—</span>
          <span class="rm-badge">BLUE</span>
        </div>

        <div class="rm-actions">
          <button class="rm-btn" data-rm="btn-drawer" type="button">Replays</button>
          <button class="rm-btn" data-rm="btn-draft" type="button">BP Draft</button>
          <label class="rm-btn rm-file-btn">
            Open JSON
            <input data-rm="file-input" type="file" accept=".json" hidden />
          </label>
          <button class="rm-btn" data-rm="btn-mute" type="button">🔊 Sound</button>
          <button class="rm-btn rm-btn-exit" data-rm="btn-exit" type="button">Exit</button>
        </div>
      </header>

      <aside class="rm-roster rm-roster-red" data-rm="roster-red"></aside>
      <aside class="rm-roster rm-roster-blue" data-rm="roster-blue"></aside>

      <footer class="rm-transport">
        <button class="rm-tr-btn rm-tr-primary" data-rm="btn-play" type="button">▶ Play</button>
        <button class="rm-tr-btn" data-rm="btn-restart" type="button" title="Restart (R)">⟲</button>
        <button class="rm-tr-btn" data-rm="btn-step-back" type="button" title="Step -10 frames">◀</button>
        <button class="rm-tr-btn" data-rm="btn-step-fwd" type="button" title="Step +10 frames">▶</button>
        <input class="rm-scrub" data-rm="scrub" type="range" min="0" max="0" value="0" step="1" />
        <div class="rm-speed-group" data-rm="speeds">
          <button class="rm-sp-btn" data-speed="0.25" type="button">0.25x</button>
          <button class="rm-sp-btn" data-speed="0.5" type="button">0.5x</button>
          <button class="rm-sp-btn active" data-speed="1" type="button">1x</button>
          <button class="rm-sp-btn" data-speed="2" type="button">2x</button>
          <button class="rm-sp-btn" data-speed="4" type="button">4x</button>
        </div>
      </footer>

      <div class="rm-modal-backdrop hidden" data-rm="drawer-modal">
        <div class="rm-modal-card">
          <div class="rm-modal-head">
            <h2>Saved 3v3 AI Replays</h2>
            <div class="rm-modal-head-actions">
              <button class="rm-btn" data-rm="btn-refresh" type="button">Refresh</button>
              <button class="rm-btn" data-rm="btn-close-drawer" type="button">✕</button>
            </div>
          </div>
          <div class="rm-replay-list" data-rm="replay-list"></div>
        </div>
      </div>

      <div class="rm-modal-backdrop hidden" data-rm="draft-modal">
        <div class="rm-modal-card">
          <div class="rm-modal-head">
            <div>
              <h2 data-rm="draft-title">3v3 Snake Draft</h2>
              <p class="rm-sub" data-rm="draft-sub"></p>
            </div>
            <button class="rm-btn" data-rm="btn-close-draft" type="button">✕</button>
          </div>
          <div class="rm-section-label">RANDOMLY BANNED (3)</div>
          <div class="rm-ban-row" data-rm="draft-bans"></div>
          <div class="rm-section-label">TEAM LINEUPS</div>
          <div class="rm-draft-teams" data-rm="draft-picks"></div>
          <div class="rm-modal-foot">
            <button class="rm-tr-btn rm-tr-primary" data-rm="btn-start-watch" type="button">▶ Watch 3D Match</button>
          </div>
        </div>
      </div>

      <div class="rm-modal-backdrop hidden" data-rm="result-modal">
        <div class="rm-modal-card rm-result-card">
          <div class="rm-result-banner" data-rm="result-banner"></div>
          <div class="rm-sub" data-rm="result-sub"></div>
          <div class="rm-result-stats" data-rm="result-stats"></div>
          <div class="rm-modal-foot">
            <button class="rm-tr-btn rm-tr-primary" data-rm="btn-result-replay" type="button">⟲ Watch Again</button>
            <button class="rm-tr-btn" data-rm="btn-result-draft" type="button">View BP Draft</button>
            <button class="rm-tr-btn" data-rm="btn-result-close" type="button">Close</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(this.root);

    const q = <T extends HTMLElement>(name: string) =>
      this.root.querySelector<T>(`[data-rm="${name}"]`)!;

    this.redNameEl = q('red-name');
    this.blueNameEl = q('blue-name');
    this.mapNameEl = q('map-name');
    this.clockCurEl = q('clock-cur');
    this.clockTotalEl = q('clock-total');
    this.statusPillEl = q('status');
    this.rosterRedEl = q('roster-red');
    this.rosterBlueEl = q('roster-blue');

    this.btnPlay = q<HTMLButtonElement>('btn-play');
    this.btnRestart = q<HTMLButtonElement>('btn-restart');
    this.btnStepBack = q<HTMLButtonElement>('btn-step-back');
    this.btnStepFwd = q<HTMLButtonElement>('btn-step-fwd');
    this.scrubSlider = q<HTMLInputElement>('scrub');
    this.speedGroup = q('speeds');
    this.btnMute = q<HTMLButtonElement>('btn-mute');
    this.fileInput = q<HTMLInputElement>('file-input');

    this.drawerModal = q('drawer-modal');
    this.replayListEl = q('replay-list');
    this.draftModal = q('draft-modal');
    this.draftTitleEl = q('draft-title');
    this.draftSubtitleEl = q('draft-sub');
    this.draftBansEl = q('draft-bans');
    this.draftPicksEl = q('draft-picks');
    this.resultModal = q('result-modal');
    this.resultBannerEl = q('result-banner');
    this.resultSubEl = q('result-sub');
    this.resultStatsEl = q('result-stats');

    this.bindEvents(q);
  }

  public setOnExit(cb: () => void): void {
    this.onExitCallback = cb;
  }

  public isActive(): boolean {
    return this.active;
  }

  /** Closes any open replay modal first; otherwise exits Replay Mode back to Main Menu. */
  public handleEscape(): void {
    if (!this.active) return;
    if (!this.drawerModal.classList.contains('hidden')) {
      this.drawerModal.classList.add('hidden');
    } else if (!this.draftModal.classList.contains('hidden')) {
      this.draftModal.classList.add('hidden');
    } else if (!this.resultModal.classList.contains('hidden')) {
      this.resultModal.classList.add('hidden');
    } else {
      this.exit();
    }
  }

  public async enter(filename?: string | null): Promise<void> {
    if (!this.active) {
      this.savedConfig = structuredClone(this.engine.config);
      this.savedMuted = this.audio.muted;
      this.active = true;
      document.body.classList.add('replay-mode-active');
      this.root.classList.remove('hidden');
      this.syncMuteButton();
    }

    const targetFile = filename ?? this.initialReplayFile;
    if (targetFile) {
      const data = await this.fetchReplayFile(targetFile);
      if (data) {
        this.loadReplay(data, true);
        return;
      }
    }

    const list = await this.fetchReplayList();
    if (list.length > 0) {
      const latest = await this.fetchReplayFile(list[0].filename);
      if (latest) {
        this.loadReplay(latest, true);
        return;
      }
    }

    this.drawerModal.classList.remove('hidden');
    await this.refreshReplayDrawer();
  }

  public exit(): void {
    if (!this.active) return;
    this.active = false;
    this.playing = false;
    this.currentReplay = null;
    document.body.classList.remove('replay-mode-active');
    this.root.classList.add('hidden');
    this.drawerModal.classList.add('hidden');
    this.draftModal.classList.add('hidden');
    this.resultModal.classList.add('hidden');

    // Restore engine RNG and config for normal matches
    this.engine.setRng(Math.random);
    if (this.savedConfig) {
      this.engine.config = structuredClone(this.savedConfig);
      this.savedConfig = null;
    }
    this.audio.muted = this.savedMuted;
    this.engine.paused = true;

    this.onExitCallback?.();
  }

  /** Driven by main.ts requestAnimationFrame loop whenever Replay Mode is active. */
  public step(realDt: number): void {
    if (!this.active || !this.currentReplay || !this.playing) return;

    this.accumSec += realDt * this.playbackSpeed;
    const stepDt = this.currentReplay.dt;
    let stepsThisFrame = 0;
    const maxStepsPerFrame = Math.max(8, Math.ceil(this.playbackSpeed * 4));

    while (
      this.accumSec >= stepDt &&
      this.currentTick < this.currentReplay.frames.length &&
      stepsThisFrame < maxStepsPerFrame
    ) {
      const frames = this.currentReplay.frames[this.currentTick].map((c) => decodeControlFrame(c));
      this.engine.step(stepDt, frames);
      this.currentTick++;
      this.accumSec -= stepDt;
      stepsThisFrame++;
    }

    if (stepsThisFrame > 0) {
      this.scrubSlider.value = String(this.currentTick);
      this.clockCurEl.textContent = this.formatClock(this.currentTick * stepDt);
      this.hudTickCounter++;
      if (this.hudTickCounter % 2 === 0 || this.currentTick >= this.currentReplay.frames.length) {
        this.renderRosters();
      }
    }

    if (this.currentTick >= this.currentReplay.frames.length) {
      this.playing = false;
      this.updatePlayButton();
      if (!this.resultShown) {
        this.resultShown = true;
        this.resultModal.classList.remove('hidden');
      }
    }
  }

  private bindEvents(q: <T extends HTMLElement>(name: string) => T): void {
    this.btnPlay.addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.audio.unlock();
      if (this.currentTick >= this.currentReplay.frames.length) {
        this.seekToTick(0);
      }
      this.draftModal.classList.add('hidden');
      this.resultModal.classList.add('hidden');
      this.playing = !this.playing;
      this.updatePlayButton();
    });

    this.btnRestart.addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.audio.unlock();
      this.resultModal.classList.add('hidden');
      this.seekToTick(0);
      this.playing = true;
      this.updatePlayButton();
    });

    this.btnStepBack.addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.playing = false;
      this.seekToTick(this.currentTick - 10);
    });

    this.btnStepFwd.addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.playing = false;
      const target = Math.min(this.currentReplay.frames.length, this.currentTick + 10);
      const prevMute = this.audio.muted;
      this.audio.muted = true;
      while (this.currentTick < target) {
        const frames = this.currentReplay.frames[this.currentTick].map((c) => decodeControlFrame(c));
        this.engine.step(this.currentReplay.dt, frames);
        this.currentTick++;
      }
      this.audio.muted = prevMute;
      this.scrubSlider.value = String(this.currentTick);
      this.clockCurEl.textContent = this.formatClock(this.currentTick * this.currentReplay.dt);
      this.renderRosters();
      this.render3d.render(this.engine);
      this.updatePlayButton();
    });

    this.scrubSlider.addEventListener('input', () => {
      if (!this.currentReplay) return;
      this.playing = false;
      this.seekToTick(Number(this.scrubSlider.value));
    });

    this.speedGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.rm-sp-btn');
      if (!btn) return;
      this.playbackSpeed = Number(btn.dataset.speed ?? 1);
      this.speedGroup
        .querySelectorAll('.rm-sp-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      this.updatePlayButton();
    });

    q('btn-drawer').addEventListener('click', () => {
      this.playing = false;
      this.updatePlayButton();
      this.drawerModal.classList.remove('hidden');
      void this.refreshReplayDrawer();
    });
    q('btn-close-drawer').addEventListener('click', () => this.drawerModal.classList.add('hidden'));
    q('btn-refresh').addEventListener('click', () => void this.refreshReplayDrawer());

    q('btn-draft').addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.playing = false;
      this.updatePlayButton();
      this.draftModal.classList.remove('hidden');
    });
    q('btn-close-draft').addEventListener('click', () => this.draftModal.classList.add('hidden'));
    q('btn-start-watch').addEventListener('click', () => {
      if (!this.currentReplay) return;
      this.audio.unlock();
      this.draftModal.classList.add('hidden');
      if (this.currentTick >= this.currentReplay.frames.length) this.seekToTick(0);
      this.playing = true;
      this.updatePlayButton();
    });

    q('btn-result-replay').addEventListener('click', () => {
      this.resultModal.classList.add('hidden');
      this.seekToTick(0);
      this.playing = true;
      this.updatePlayButton();
    });
    q('btn-result-draft').addEventListener('click', () => {
      this.resultModal.classList.add('hidden');
      this.draftModal.classList.remove('hidden');
    });
    q('btn-result-close').addEventListener('click', () => this.resultModal.classList.add('hidden'));

    this.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.muted = !this.audio.muted;
      this.syncMuteButton();
    });

    q('btn-exit').addEventListener('click', () => this.exit());

    this.fileInput.addEventListener('change', async () => {
      const f = this.fileInput.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text()) as ReplayFile;
        if (parsed.version === 1 && Array.isArray(parsed.frames)) {
          this.loadReplay(parsed, true);
        }
      } catch (err) {
        console.error('Failed to parse replay file:', err);
      } finally {
        this.fileInput.value = '';
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!this.draftModal.classList.contains('hidden')) {
          q('btn-start-watch').click();
        } else {
          this.btnPlay.click();
        }
      } else if (e.code === 'KeyR') {
        this.btnRestart.click();
      } else if (e.code === 'ArrowRight') {
        this.btnStepFwd.click();
      } else if (e.code === 'ArrowLeft') {
        this.btnStepBack.click();
      }
    });
  }

  private syncMuteButton(): void {
    this.btnMute.textContent = this.audio.muted ? '🔇 Muted' : '🔊 Sound';
  }

  private formatClock(sec: number): string {
    const s = Math.max(0, sec);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
  }

  private breedLabel(breed: string): string {
    return BREEDS[breed as keyof typeof BREEDS]?.name ?? breed;
  }

  private updatePlayButton(): void {
    this.btnPlay.textContent = this.playing ? '⏸ Pause' : '▶ Play';
    if (!this.currentReplay) {
      this.statusPillEl.textContent = 'IDLE';
      this.statusPillEl.className = 'rm-status-pill';
    } else if (this.currentTick >= this.currentReplay.frames.length) {
      this.statusPillEl.textContent = 'FINISHED';
      this.statusPillEl.className = 'rm-status-pill done';
    } else if (this.playing) {
      this.statusPillEl.textContent = `PLAYING ${this.playbackSpeed}x`;
      this.statusPillEl.className = 'rm-status-pill live';
    } else {
      this.statusPillEl.textContent = 'PAUSED';
      this.statusPillEl.className = 'rm-status-pill';
    }
  }

  private loadReplay(replay: ReplayFile, showDraft: boolean): void {
    this.currentReplay = replay;
    this.playing = false;
    this.resultShown = false;
    this.currentTick = 0;
    this.accumSec = 0;

    this.redNameEl.textContent = replay.teams[0].name;
    this.blueNameEl.textContent = replay.teams[1].name;
    this.mapNameEl.textContent = `${replay.mapName} (${replay.mapId})`;
    this.clockTotalEl.textContent = this.formatClock(replay.frames.length * replay.dt);
    this.clockCurEl.textContent = this.formatClock(0);
    this.scrubSlider.max = String(replay.frames.length);
    this.scrubSlider.value = '0';

    const prevMute = this.audio.muted;
    this.audio.muted = true;
    applyReplayToEngine(this.engine, replay);
    this.audio.muted = prevMute;

    this.renderDraftModal(replay);
    this.renderResultModal(replay);
    this.renderRosters();
    this.render3d.render(this.engine);
    this.updatePlayButton();

    this.drawerModal.classList.add('hidden');
    this.resultModal.classList.add('hidden');
    this.draftModal.classList.toggle('hidden', !showDraft);
  }

  private seekToTick(targetTick: number): void {
    if (!this.currentReplay) return;
    const clamped = Math.max(0, Math.min(this.currentReplay.frames.length, Math.floor(targetTick)));
    const prevMute = this.audio.muted;
    this.audio.muted = true;
    applyReplayToEngine(this.engine, this.currentReplay);
    for (let i = 0; i < clamped; i++) {
      const frames = this.currentReplay.frames[i].map((c) => decodeControlFrame(c));
      this.engine.step(this.currentReplay.dt, frames);
    }
    this.audio.muted = prevMute;

    this.currentTick = clamped;
    this.accumSec = 0;
    this.resultShown = clamped >= this.currentReplay.frames.length;
    this.scrubSlider.value = String(this.currentTick);
    this.clockCurEl.textContent = this.formatClock(this.currentTick * this.currentReplay.dt);
    this.renderRosters();
    this.render3d.render(this.engine);
    this.updatePlayButton();
  }

  private renderDraftModal(replay: ReplayFile): void {
    this.draftTitleEl.textContent = `${replay.mapName} · 3v3 Snake Draft`;
    const firstMeta = replay.teams[replay.draft.firstPickTeam];
    this.draftSubtitleEl.textContent = `${replay.teams[0].name} (RED) vs ${replay.teams[1].name} (BLUE) · First Pick: ${firstMeta.name} · Seed ${replay.seed}`;

    this.draftBansEl.innerHTML = '';
    for (const breed of replay.draft.bannedBreeds) {
      const chip = document.createElement('div');
      chip.className = 'rm-ban-chip';
      chip.innerHTML = `<img src="/models/${breed}-portrait.png" alt="${breed}" /><span>✕ ${this.breedLabel(breed)}</span>`;
      this.draftBansEl.appendChild(chip);
    }

    this.draftPicksEl.innerHTML = '';
    for (const teamIdx of [0, 1] as const) {
      const teamMeta = replay.teams[teamIdx];
      const side = teamIdx === 0 ? 'red' : 'blue';
      const col = document.createElement('div');
      col.className = `rm-draft-col ${side}`;

      const header = document.createElement('div');
      header.className = `rm-draft-col-head ${side}`;
      header.innerHTML = `<span class="rm-badge">${teamIdx === 0 ? 'RED' : 'BLUE'}</span><span>${teamMeta.name}</span>`;
      col.appendChild(header);

      const teamSteps = replay.draft.steps.filter((s) => s.team === teamIdx);
      for (const step of teamSteps) {
        const card = document.createElement('div');
        card.className = `rm-pick-card ${side}`;
        card.innerHTML = `
          <img src="/models/${step.breed}-portrait.png" alt="${step.breed}" />
          <div class="rm-pick-info">
            <div class="rm-pick-title">${this.breedLabel(step.breed)} <span class="rm-pick-order">#${step.step + 1}</span></div>
            ${step.reason ? `<div class="rm-pick-reason" title="${step.reason}">${step.reason}</div>` : ''}
          </div>
        `;
        col.appendChild(card);
      }

      this.draftPicksEl.appendChild(col);
    }
  }

  private renderResultModal(replay: ReplayFile): void {
    const s = replay.summary;
    if (s.winnerTeam === 0) {
      this.resultBannerEl.textContent = `🏆 RED WINS · ${s.teams[0].agentName}`;
      this.resultBannerEl.className = 'rm-result-banner red';
    } else if (s.winnerTeam === 1) {
      this.resultBannerEl.textContent = `🏆 BLUE WINS · ${s.teams[1].agentName}`;
      this.resultBannerEl.className = 'rm-result-banner blue';
    } else {
      this.resultBannerEl.textContent = '🤝 DRAW';
      this.resultBannerEl.className = 'rm-result-banner draw';
    }
    this.resultSubEl.textContent = `${s.mapName} · Ended by ${s.reason.toUpperCase()} in ${s.durationSec.toFixed(1)}s (${s.ticks} ticks)`;

    this.resultStatsEl.innerHTML = s.teams
      .map((t) => {
        const side = t.team === 0 ? 'red' : 'blue';
        return `
          <div class="rm-result-box ${side}">
            <strong>${t.team === 0 ? 'RED' : 'BLUE'} · ${t.agentName}</strong><br />
            Alive: ${t.aliveCount}/3 (${Math.round(t.remainingHpFraction * 100)}% HP)<br />
            Damage Dealt: ${Math.round(t.totalDamageDealt)}<br />
            Healing Done: ${Math.round(t.totalHealingDone)}<br />
            Revives: ${t.totalRevivesCompleted} · Ults: ${t.totalSkillsCast}
          </div>
        `;
      })
      .join('');
  }

  private renderRosters(): void {
    if (!this.currentReplay) {
      this.rosterRedEl.innerHTML = '';
      this.rosterBlueEl.innerHTML = '';
      return;
    }

    const buildSide = (container: HTMLElement, team: 0 | 1) => {
      const slots = this.currentReplay!.teams[team].slots;
      const side = team === 0 ? 'red' : 'blue';
      container.innerHTML = slots
        .map((slot) => {
          const p = this.engine.players[slot];
          if (!p) return '';
          const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
          const enPct = Math.max(0, Math.min(100, (p.energy / Math.max(1, p.maxEnergy)) * 100));
          const skPct = Math.max(0, Math.min(100, (p.skillMeter / SKILL_METER_MAX) * 100));
          const ko = p.hp <= 0;
          let tagHtml = `<span class="rm-cat-tag">${Math.ceil(Math.max(0, p.hp))} HP</span>`;
          if (ko && p.reviveProgress > 0) {
            tagHtml = `<span class="rm-cat-tag revive">REV ${Math.round(p.reviveProgress * 100)}%</span>`;
          } else if (ko) {
            tagHtml = `<span class="rm-cat-tag ko">KO</span>`;
          } else if (p.skillActive) {
            tagHtml = `<span class="rm-cat-tag ult">ULT</span>`;
          }

          return `
            <div class="rm-cat-card ${side} ${ko ? 'ko' : ''}">
              <img class="rm-cat-avatar" src="/models/${p.breed}-portrait.png" alt="${p.breed}" />
              <div class="rm-cat-meta">
                <div class="rm-cat-top">
                  <span class="rm-cat-breed">${this.breedLabel(p.breed)}</span>
                  ${tagHtml}
                </div>
                <div class="rm-bar-track"><div class="rm-bar-fill rm-bar-hp ${hpPct < 30 ? 'low' : ''}" style="width:${hpPct.toFixed(1)}%"></div></div>
                <div class="rm-bar-track thin"><div class="rm-bar-fill rm-bar-energy" style="width:${enPct.toFixed(1)}%"></div></div>
                <div class="rm-bar-track thin"><div class="rm-bar-fill rm-bar-skill" style="width:${skPct.toFixed(1)}%"></div></div>
              </div>
            </div>
          `;
        })
        .join('');
    };

    buildSide(this.rosterRedEl, 0);
    buildSide(this.rosterBlueEl, 1);
  }

  private async fetchReplayList(): Promise<ReplayListItem[]> {
    try {
      const res = await fetch('/__api/replays');
      if (!res.ok) return [];
      return (await res.json()) as ReplayListItem[];
    } catch {
      return [];
    }
  }

  private async fetchReplayFile(filename: string): Promise<ReplayFile | null> {
    try {
      const res = await fetch(`/__api/replays/${encodeURIComponent(filename)}`);
      if (!res.ok) return null;
      return (await res.json()) as ReplayFile;
    } catch {
      return null;
    }
  }

  private async refreshReplayDrawer(): Promise<void> {
    this.replayListEl.innerHTML = '<div class="rm-empty">Loading saved replays...</div>';
    const items = await this.fetchReplayList();
    if (items.length === 0) {
      this.replayListEl.innerHTML =
        '<div class="rm-empty">No saved replays found in <code>tournament/replays/</code>.<br/>Run <code>npm run tournament:match -- --save-replay</code> or click <b>Open JSON</b>.</div>';
      return;
    }

    this.replayListEl.innerHTML = '';
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rm-replay-item';
      const red = item.teams[0]?.name ?? 'RED';
      const blue = item.teams[1]?.name ?? 'BLUE';
      const winTag =
        item.winnerTeam === 0
          ? `RED (${red}) won`
          : item.winnerTeam === 1
            ? `BLUE (${blue}) won`
            : 'Draw';
      btn.innerHTML = `
        <div>
          <div class="rm-replay-title">${red} vs ${blue}</div>
          <div class="rm-replay-meta">${item.mapName} · ${item.durationSec.toFixed(1)}s · ${winTag} (${item.reason})</div>
        </div>
        <div class="rm-replay-meta">${item.createdAt.slice(0, 19).replace('T', ' ')}</div>
      `;
      btn.addEventListener('click', async () => {
        const data = await this.fetchReplayFile(item.filename);
        if (data) this.loadReplay(data, true);
      });
      this.replayListEl.appendChild(btn);
    }
  }
}
