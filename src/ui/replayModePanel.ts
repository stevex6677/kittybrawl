import './replayModePanel.css';
import type { SoundEffects } from '../audio';
import { normalizeArenaId } from '../arena';
import type { GameEngine } from '../engine';
import type { Render3DController } from '../render3d/controller';
import { SKILL_METER_MAX } from '../skills';
import {
  applyReplayToEngine,
  decodeControlFrame,
  type ReplayFile,
} from '../tournament';
import type { GameConfig } from '../types';
import { isFullscreenSupported, toggleFullscreen } from './fullscreen';
import { setPhoneLandscape } from './phoneLandscape';
import { catPicture, mapPicture } from './pictures';
import { breedLabel, escapeHtml, mapLabel, ReplayLibrary, type ReplayListItem } from './replayLibrary';
import { scanReplayMoments, type ReplayMoment } from './replayMoments';
import { fetchReplayData, fetchReplayIndex, getMainSiteUrl, isArchiveBuild, isReplayModeUrl } from './replaySource';
import { isPhone } from '../device';

export function getReplayFileParam(url: URL): string | null {
  const raw = url.searchParams.get('replay');
  if (!raw || raw === '1' || raw === 'true') return null;
  return raw;
}

export function getReplayTimeParam(url: URL): number | null {
  const raw = url.searchParams.get('t');
  if (!raw) return null;
  const sec = Number(raw);
  return Number.isFinite(sec) && sec > 0 ? sec : null;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function shortReplayId(filename: string | null, matchId?: string | null): string {
  if (filename) {
    const m = filename.match(/_([a-zA-Z0-9-]+)\.replay\.json$/);
    if (m) return m[1].slice(-8);
  }
  if (matchId) return matchId.slice(-8);
  return '';
}

const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  play: icon('<path class="solid" d="M7 4.5v15l12.5-7.5z"/>'),
  pause: icon('<path class="solid" d="M6 4.5h4.4v15H6zM13.6 4.5H18v15h-4.4z"/>'),
  restart: icon('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 3.8v4.4h4.4"/>'),
  back: icon('<path d="m14.5 5-7 7 7 7"/>'),
  prev: icon('<path d="M6 5v14"/><path class="solid" d="M19 5v14L8.5 12z"/>'),
  next: icon('<path d="M18 5v14"/><path class="solid" d="M5 5v14l10.5-7z"/>'),
  copy: icon('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 5.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2"/>'),
  sound: icon('<path class="solid" d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="waves" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="cross" d="m16 9.5 5 5m0-5-5 5"/>'),
  full: icon('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>'),
  close: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
};

const SPEEDS = [0.25, 0.5, 1, 2, 4];
const SKIP_SEC = 5;
/** Clicking a moment on the timeline starts this long before it. */
const LEAD_IN_SEC = 2.5;
const IDLE_SEC = 2.5;
/** Width of the timeline's thumb, as in replayModePanel.css */
const THUMB_PX = 18;
const FINISH_IDLE_SEC = 0.3;

type ViewerState = 'empty' | 'paused' | 'playing' | 'finish' | 'done';

const clock = (sec: number, tenths = false): string => {
  const s = Math.max(0, tenths ? Math.floor(sec * 10 + 1e-6) / 10 : Math.floor(sec + 1e-6));
  const rem = s % 60;
  return `${Math.floor(s / 60)}:${tenths ? rem.toFixed(1).padStart(4, '0') : String(rem).padStart(2, '0')}`;
};

/** A cat still standing never reads as 0. */
const health = (hp: number) => Math.max(1, Math.round(hp));

const face = (breed: string) =>
  `<span class="rm-face" style="background-image:url('${catPicture(breed)}')"></span>`;

/** One cat on the scoreboard. */
interface CatRefs {
  slot: number;
  el: HTMLElement;
  tag: HTMLElement;
  lastKey: string;
}

/**
 * In-page 3v3 AI Tournament Replay Viewer modeled after TestModePanel.
 * Reuses the main game's live GameEngine, Render3DController, and SoundEffects directly
 * on the main webpage with mouse + keyboard controls (no gamepad navigation needed).
 */
export class ReplayModePanel {
  public readonly directEntry: boolean;
  public readonly initialReplayFile: string | null;
  public readonly initialReplayTimeSec: number | null;

  private readonly root: HTMLElement;
  private readonly teamEls: [HTMLElement, HTMLElement];
  private readonly mapNameEl: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly clockCurEl: HTMLElement;
  private readonly clockTotalEl: HTMLElement;

  private readonly controlsEl: HTMLElement;
  private readonly timelineEl: HTMLElement;
  private readonly momentsEl: HTMLElement;
  private readonly scrubSlider: HTMLInputElement;
  private readonly btnPlay: HTMLButtonElement;
  private readonly speedGroup: HTMLElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly btnCopyId: HTMLButtonElement;
  private readonly copyLabelEl: HTMLElement;
  private readonly btnPrevMatch: HTMLButtonElement;
  private readonly btnNextMatch: HTMLButtonElement;
  private readonly queuePosEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly fileInput: HTMLInputElement;

  private readonly draftModal: HTMLElement;
  private readonly draftBodyEl: HTMLElement;
  private readonly resultModal: HTMLElement;
  private readonly resultBodyEl: HTMLElement;
  private readonly resultWarnEl: HTMLElement;
  private readonly btnResultNext: HTMLButtonElement;
  private readonly library: ReplayLibrary;

  /** The list the loaded match was picked from; Prev / Next walk through it. */
  private queue: ReplayListItem[] = [];
  private currentReplayFilename: string | null = null;
  private currentReplayIsServerFile = false;
  private openSeq = 0;
  private toastTimer: number | null = null;

  private active = false;
  private currentReplay: ReplayFile | null = null;
  private currentTick = 0;
  private playing = false;
  private playbackSpeed = 1;
  private accumSec = 0;
  private resultShown = false;
  private hudTickCounter = 0;
  private catRefs: CatRefs[] = [];
  private cancelScan: (() => void) | null = null;
  /** While the timeline is dragged: at most one seek per frame, and playback holds. */
  private scrubbing = false;
  private pendingSeek: number | null = null;
  /** Time since the last mouse or key input. Counted in step(), so loading a map does not add to it. */
  private idleSec = 0;
  private pointerOnControls = false;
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
    this.initialReplayTimeSec = getReplayTimeParam(url);

    this.root = document.createElement('div');
    this.root.id = 'replay-mode-root';
    this.root.className = 'rm-root hidden';
    this.root.dataset.state = 'empty';
    this.root.innerHTML = `
      <header class="rm-board">
        <section class="rm-team red" data-rm="team-red"></section>
        <div class="rm-clock">
          <strong data-rm="clock">0:00</strong>
          <span data-rm="map-name"></span>
        </div>
        <section class="rm-team blue" data-rm="team-blue"></section>
      </header>

      <footer class="rm-controls" data-rm="controls">
        <div class="rm-timeline-row">
          <span class="rm-time" data-rm="clock-cur">0:00.0</span>
          <div class="rm-timeline" data-rm="timeline">
            <input data-rm="scrub" type="range" min="0" max="0" value="0" step="1" aria-label="Position in the match" />
            <div data-rm="moments"></div>
          </div>
          <span class="rm-time" data-rm="clock-total">0:00</span>
        </div>
        <div class="rm-control-row">
          <div class="rm-group">
            <button class="rm-btn" data-rm="btn-library" type="button" title="All replays (Esc)">${ICONS.back}Replays</button>
            <button class="rm-btn icon" data-rm="btn-prev-match" type="button" aria-label="Previous match" disabled>${ICONS.prev}</button>
            <span class="rm-queue-pos" data-rm="queue-pos"></span>
            <button class="rm-btn icon" data-rm="btn-next-match" type="button" aria-label="Next match" disabled>${ICONS.next}</button>
          </div>
          <div class="rm-group center">
            <button class="rm-btn icon rm-restart" data-rm="btn-restart" type="button" aria-label="Restart" title="Restart (R)">${ICONS.restart}</button>
            <button class="rm-btn icon" data-rm="btn-skip-back" type="button" aria-label="Back ${SKIP_SEC} seconds" title="Back ${SKIP_SEC} seconds (←)">−${SKIP_SEC}s</button>
            <button class="rm-play" data-rm="btn-play" type="button">${ICONS.play}${ICONS.pause}</button>
            <button class="rm-btn icon" data-rm="btn-skip-fwd" type="button" aria-label="Forward ${SKIP_SEC} seconds" title="Forward ${SKIP_SEC} seconds (→)">+${SKIP_SEC}s</button>
            <div class="rm-speeds" data-rm="speeds" role="group" aria-label="Speed" title="Speed (↑ ↓)">
              ${SPEEDS.map((s) => `<button data-speed="${s}" aria-pressed="${s === 1}" type="button">${String(s).replace(/^0/, '')}×</button>`).join('')}
            </div>
          </div>
          <div class="rm-group end">
            <button class="rm-btn" data-rm="btn-draft" type="button">Draft</button>
            <button class="rm-btn rm-copy" data-rm="btn-copy-id" type="button" disabled>${ICONS.copy}<span data-rm="copy-label"></span></button>
            <button class="rm-btn icon rm-mute" data-rm="btn-mute" type="button" aria-label="Mute" title="Mute (M)">${ICONS.sound}</button>
            <button class="rm-btn icon rm-full" data-rm="btn-full" type="button" aria-label="Full screen" title="Full screen">${ICONS.full}</button>
          </div>
        </div>
      </footer>

      <div class="rm-toast hidden" data-rm="toast" role="status" aria-live="polite"></div>
      <input data-rm="file-input" type="file" accept=".json" hidden />

      <div class="rm-modal hidden" data-rm="draft-modal">
        <div class="rm-card" role="dialog" aria-label="Draft">
          <button class="rm-btn icon rm-close" data-rm="btn-close-draft" type="button" aria-label="Close">${ICONS.close}</button>
          <div data-rm="draft-body"></div>
          <div class="rm-card-foot">
            <button class="rm-btn gold" data-rm="btn-start-watch" type="button">${ICONS.play}Watch match</button>
          </div>
        </div>
      </div>

      <div class="rm-modal hidden" data-rm="result-modal">
        <div class="rm-card" role="dialog" aria-label="Result">
          <button class="rm-btn icon rm-close" data-rm="btn-result-close" type="button" aria-label="Close">${ICONS.close}</button>
          <div data-rm="result-body"></div>
          <p class="rm-warn hidden" data-rm="result-warn">This playback ended differently from the recorded match. The result shown is the recorded one.</p>
          <div class="rm-card-foot">
            <button class="rm-btn" data-rm="btn-result-library" type="button">${ICONS.back}Replays</button>
            <button class="rm-btn" data-rm="btn-result-draft" type="button">Draft</button>
            <button class="rm-btn" data-rm="btn-result-replay" type="button">${ICONS.restart}Watch again</button>
            <button class="rm-btn gold" data-rm="btn-result-next" type="button">Next match${ICONS.next}</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(this.root);

    const q = <T extends HTMLElement>(name: string) =>
      this.root.querySelector<T>(`[data-rm="${name}"]`)!;

    this.teamEls = [q('team-red'), q('team-blue')];
    this.mapNameEl = q('map-name');
    this.clockEl = q('clock');
    this.clockCurEl = q('clock-cur');
    this.clockTotalEl = q('clock-total');
    this.controlsEl = q('controls');
    this.timelineEl = q('timeline');
    this.momentsEl = q('moments');
    this.scrubSlider = q<HTMLInputElement>('scrub');
    this.btnPlay = q<HTMLButtonElement>('btn-play');
    this.speedGroup = q('speeds');
    this.btnMute = q<HTMLButtonElement>('btn-mute');
    this.btnCopyId = q<HTMLButtonElement>('btn-copy-id');
    this.copyLabelEl = q('copy-label');
    this.btnPrevMatch = q<HTMLButtonElement>('btn-prev-match');
    this.btnNextMatch = q<HTMLButtonElement>('btn-next-match');
    this.queuePosEl = q('queue-pos');
    this.toastEl = q('toast');
    this.fileInput = q<HTMLInputElement>('file-input');
    this.draftModal = q('draft-modal');
    this.draftBodyEl = q('draft-body');
    this.resultModal = q('result-modal');
    this.resultBodyEl = q('result-body');
    this.resultWarnEl = q('result-warn');
    this.btnResultNext = q<HTMLButtonElement>('btn-result-next');

    this.library = new ReplayLibrary({
      open: (item, queue, showDraft) => {
        this.queue = queue;
        void this.openReplayItem(item, showDraft, !showDraft);
      },
      openFile: () => this.fileInput.click(),
      resume: () => this.library.hide(),
      exit: () => this.exit(),
    });
    this.root.appendChild(this.library.root);

    this.bindEvents(q);
  }

  public setOnExit(cb: () => void): void {
    this.onExitCallback = cb;
  }

  public isActive(): boolean {
    return this.active;
  }

  /** One level up: dialog, then match, then the library's own levels, then out to the Main Menu. */
  public handleEscape(): void {
    if (!this.active) return;
    if (this.library.isOpen) {
      if (!this.library.back()) this.exit();
    } else if (!this.draftModal.classList.contains('hidden')) {
      this.draftModal.classList.add('hidden');
    } else if (!this.resultModal.classList.contains('hidden')) {
      this.resultModal.classList.add('hidden');
    } else {
      this.openLibrary();
    }
  }

  /** The library covers the whole screen: no match is on show, so no map should load or draw. */
  public coversArena(): boolean {
    return this.active && (this.library.isOpen || !this.currentReplay);
  }

  /** Opens the given match, or the library when there is none. */
  public enter(replay: ReplayFile | null, filename: string | null, atSec: number | null): void {
    if (!this.active) {
      this.savedConfig = structuredClone(this.engine.config);
      this.savedMuted = this.audio.muted;
      this.active = true;
      this.render3d.setForceEnglishCover(true);
      document.body.classList.add('replay-mode-active');
      this.root.classList.remove('hidden');
      setPhoneLandscape(true);
      this.syncMute();
    }

    if (!replay) {
      this.openLibrary();
      return;
    }
    this.currentReplayFilename = filename;
    this.currentReplayIsServerFile = true;
    this.loadReplay(replay, atSec === null, false);
    if (atSec !== null && replay.dt > 0) this.seekToTick(Math.round(atSec / replay.dt));
    void this.refreshLibrary();
  }

  private openLibrary(): void {
    this.setPlaying(false);
    this.resultModal.classList.add('hidden');
    this.library.setCurrent(this.currentReplayFilename);
    this.library.show();
    void this.refreshLibrary();
  }

  public exit(): void {
    if (!this.active) return;
    if (isArchiveBuild()) {
      window.location.href = getMainSiteUrl();
      return;
    }
    // The game behind the replays has no touch controls
    if (isPhone()) {
      window.location.href = '/#tournament';
      return;
    }
    this.active = false;
    this.render3d.setForceEnglishCover(false);
    this.cancelScan?.();
    this.playing = false;
    this.currentReplay = null;
    this.currentReplayFilename = null;
    this.currentReplayIsServerFile = false;
    this.syncState();
    document.body.classList.remove('replay-mode-active');
    this.root.classList.remove('idle');
    this.root.classList.add('hidden');
    this.library.hide();
    this.draftModal.classList.add('hidden');
    this.resultModal.classList.add('hidden');

    // Restore engine RNG and config for normal matches
    this.engine.setRng(Math.random);
    if (this.savedConfig) {
      this.engine.config = structuredClone(this.savedConfig);
      this.savedConfig = null;
    }
    this.audio.muted = this.savedMuted;
    this.audio.setMediaPlayback(false);
    setPhoneLandscape(false);
    this.engine.paused = true;

    this.onExitCallback?.();
  }

  // --- Playback --------------------------------------------------------------

  /** Driven by main.ts requestAnimationFrame loop whenever Replay Mode is active. */
  public step(realDt: number): void {
    if (!this.active || !this.currentReplay) return;
    this.updateIdle(realDt);
    if (this.pendingSeek !== null) {
      this.seekToTick(this.pendingSeek);
      this.pendingSeek = null;
    }
    if (!this.playing || this.scrubbing) return;

    if (this.isKoFinishPending()) {
      // Real time at any playback speed: this is the same slow-motion KO a live match ends on
      this.engine.step(realDt, []);
      if (!this.isKoFinishPending()) this.showResult();
      return;
    }

    const stepDt = this.currentReplay.dt;
    const total = this.currentReplay.frames.length;
    let steps = 0;

    // Phase-lock 1x playback on ~60Hz displays to eliminate 0-step / 2-step rAF cadence jitter
    if (
      this.playbackSpeed === 1 &&
      realDt >= stepDt * 0.78 &&
      realDt <= stepDt * 1.25 &&
      this.accumSec < stepDt * 0.5
    ) {
      steps = 1;
      this.accumSec = 0;
    } else {
      this.accumSec += realDt * this.playbackSpeed;
      const maxStepsPerFrame = Math.max(8, Math.ceil(this.playbackSpeed * 4));
      while (this.accumSec >= stepDt && steps < maxStepsPerFrame) {
        this.accumSec -= stepDt;
        steps++;
      }
    }

    steps = Math.min(steps, total - this.currentTick);
    if (steps > 0) {
      this.advance(steps);
      this.syncPosition();
      this.hudTickCounter++;
      if (this.hudTickCounter % 2 === 0 || this.currentTick >= total) this.updateBoard();
    }

    if (this.currentTick >= total) {
      if (this.isKoFinishPending()) this.syncState();
      else this.showResult();
    }
  }

  /** Feeds the next recorded frames to the engine. */
  private advance(ticks: number): void {
    const { frames, dt } = this.currentReplay!;
    for (let i = 0; i < ticks; i++) {
      this.engine.step(dt, frames[this.currentTick].map((c) => decodeControlFrame(c)));
      this.currentTick++;
    }
  }

  /**
   * Recordings stop on the deciding KO, before the engine has played its slow-motion finish.
   * True from there until the moment a live match would open its results. Timeouts have no finish.
   */
  private isKoFinishPending(): boolean {
    const finish = this.engine.dramaticFinish;
    return (
      this.currentReplay !== null &&
      this.currentTick >= this.currentReplay.frames.length &&
      !this.resultShown &&
      finish !== null &&
      finish.elapsed < finish.resultsDelaySec
    );
  }

  private showResult(): void {
    this.resultShown = true;
    this.updateMatchNavButtons();
    this.updateDriftWarning();
    this.resultModal.classList.remove('hidden');
    this.setPlaying(false);
  }

  private setPlaying(playing: boolean): void {
    this.playing = playing && this.currentReplay !== null;
    if (this.playing) {
      this.audio.unlock();
      this.draftModal.classList.add('hidden');
      this.resultModal.classList.add('hidden');
      if (this.resultShown) this.seekToTick(0);
    }
    this.idleSec = 0;
    this.syncState();
  }

  private seekToTick(targetTick: number): void {
    const replay = this.currentReplay;
    if (!replay) return;
    const total = replay.frames.length;
    const target = Math.max(0, Math.min(total, Math.floor(targetTick)));
    const prevMute = this.audio.muted;
    this.audio.muted = true;
    // Forward seeks carry on from here; anything else replays the match from the start
    if (target < this.currentTick || this.currentTick >= total) {
      applyReplayToEngine(this.engine, replay);
      this.currentTick = 0;
    }
    this.advance(target - this.currentTick);
    this.audio.muted = prevMute;

    this.accumSec = 0;
    this.resultShown = false;
    this.resultModal.classList.add('hidden');
    this.syncPosition();
    this.updateBoard();
    this.render3d.render(this.engine);
    this.syncState();
  }

  private skip(seconds: number): void {
    if (!this.currentReplay) return;
    this.seekToTick(this.currentTick + Math.round(seconds / this.currentReplay.dt));
  }

  private stepFrames(ticks: number): void {
    this.setPlaying(false);
    this.seekToTick(this.currentTick + ticks);
  }

  private restart(): void {
    if (!this.currentReplay) return;
    this.seekToTick(0);
    this.setPlaying(true);
  }

  private setSpeed(speed: number): void {
    this.playbackSpeed = speed;
    for (const btn of this.speedGroup.querySelectorAll<HTMLElement>('[data-speed]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === speed));
    }
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.muted = !this.audio.muted;
    this.syncMute();
  }

  // --- Input -----------------------------------------------------------------

  private bindEvents(q: <T extends HTMLElement>(name: string) => T): void {
    const click = (name: string, run: () => void) => q(name).addEventListener('click', run);
    const togglePlay = () => this.setPlaying(!this.playing);
    const showDraft = () => {
      if (!this.currentReplay) return;
      this.setPlaying(false);
      this.resultModal.classList.add('hidden');
      this.draftModal.classList.remove('hidden');
    };

    click('btn-play', togglePlay);
    click('btn-restart', () => this.restart());
    click('btn-skip-back', () => this.skip(-SKIP_SEC));
    click('btn-skip-fwd', () => this.skip(SKIP_SEC));
    click('btn-library', () => this.openLibrary());
    click('btn-prev-match', () => void this.stepMatch(-1));
    click('btn-next-match', () => void this.stepMatch(1));
    click('btn-draft', showDraft);
    click('btn-copy-id', () => void this.copyCurrentReplayRef());
    click('btn-mute', () => this.toggleMute());
    click('btn-full', () => void toggleFullscreen());
    q('btn-full').hidden = !isFullscreenSupported();

    click('btn-close-draft', () => this.draftModal.classList.add('hidden'));
    click('btn-start-watch', () => this.setPlaying(true));
    click('btn-result-close', () => this.resultModal.classList.add('hidden'));
    click('btn-result-library', () => this.openLibrary());
    click('btn-result-draft', showDraft);
    click('btn-result-replay', () => this.restart());
    click('btn-result-next', () => void this.stepMatch(1));

    // Click backdrop to dismiss modals
    for (const modal of [this.draftModal, this.resultModal]) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    }

    this.speedGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]');
      if (btn) this.setSpeed(Number(btn.dataset.speed));
    });

    this.scrubSlider.addEventListener('input', () => {
      this.scrubbing = true;
      this.pendingSeek = Number(this.scrubSlider.value);
    });
    // Fires once the timeline is let go; playback carries on if it was running
    this.scrubSlider.addEventListener('change', () => {
      this.scrubbing = false;
    });

    this.bindTurnedTimeline();

    this.momentsEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tick]');
      if (!btn || !this.currentReplay) return;
      this.seekToTick(Number(btn.dataset.tick) - LEAD_IN_SEC / this.currentReplay.dt);
      this.setPlaying(true);
    });

    // Media sound would otherwise play on while the phone is locked; the match itself stops there
    document.addEventListener('visibilitychange', () => {
      if (this.active) this.audio.sleep(document.hidden);
    });

    const wake = () => (this.idleSec = 0);
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    this.controlsEl.addEventListener('pointerenter', (e) => (this.pointerOnControls = e.pointerType === 'mouse'));
    this.controlsEl.addEventListener('pointerleave', () => (this.pointerOnControls = false));

    this.fileInput.addEventListener('change', async () => {
      const f = this.fileInput.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text()) as ReplayFile;
        if (parsed.version !== 1 || !Array.isArray(parsed.frames)) throw new Error('Not a version 1 replay');
        this.queue = [];
        this.currentReplayFilename = f.name;
        this.currentReplayIsServerFile = false;
        this.loadReplay(parsed, true, false);
      } catch (err) {
        console.error('Failed to parse replay file:', err);
        this.showToast('That file is not a replay');
      } finally {
        this.fileInput.value = '';
      }
    });

    const keys: Record<string, () => void> = {
      Space: togglePlay,
      KeyR: () => this.restart(),
      KeyM: () => this.toggleMute(),
      KeyC: () => void this.copyCurrentReplayRef(),
      ArrowLeft: () => this.skip(-SKIP_SEC),
      ArrowRight: () => this.skip(SKIP_SEC),
      ArrowUp: () => this.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(this.playbackSpeed) + 1)]),
      ArrowDown: () => this.setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(this.playbackSpeed) - 1)]),
      Comma: () => this.stepFrames(-1),
      Period: () => this.stepFrames(1),
    };
    window.addEventListener('keydown', (e) => {
      if (!this.active || !this.currentReplay || this.library.isOpen) return;
      wake();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const run = keys[e.code];
      if (!run) return;
      e.preventDefault();
      run();
    });
  }

  /** Sliders ignore a finger moving along them once CSS has turned the page, so place the thumb by hand there. */
  private bindTurnedTimeline(): void {
    const slider = this.scrubSlider;
    const isTurned = () => {
      const box = slider.getBoundingClientRect();
      return box.height > box.width;
    };
    const follow = (e: PointerEvent) => {
      const box = slider.getBoundingClientRect();
      const half = THUMB_PX / 2;
      const share = (e.clientY - box.top - half) / Math.max(1, box.height - THUMB_PX);
      slider.value = String(Math.round(Math.max(0, Math.min(1, share)) * Number(slider.max)));
      slider.dispatchEvent(new Event('input'));
    };
    let finger: number | null = null;
    slider.addEventListener('touchstart', (e) => isTurned() && e.preventDefault(), { passive: false });
    slider.addEventListener('pointerdown', (e) => {
      if (finger !== null || !isTurned()) return;
      e.preventDefault();
      finger = e.pointerId;
      slider.setPointerCapture(finger);
      follow(e);
    });
    slider.addEventListener('pointermove', (e) => {
      if (e.pointerId === finger) follow(e);
    });
    // Also fires when the browser takes the touch away
    slider.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId !== finger) return;
      finger = null;
      slider.dispatchEvent(new Event('change'));
    });
  }

  // --- Status ----------------------------------------------------------------

  /** The controls and the mouse pointer step aside while a match is being watched. */
  private updateIdle(realDt: number): void {
    this.idleSec += realDt;
    // The final KO gets the whole screen, even with the pointer resting on the controls
    const idle = this.isKoFinishPending() ? this.idleSec > FINISH_IDLE_SEC : this.idleSec > IDLE_SEC && !this.pointerOnControls;
    this.root.classList.toggle('idle', this.playing && !this.scrubbing && idle);
  }

  private syncState(): void {
    let state: ViewerState = 'paused';
    if (!this.currentReplay) state = 'empty';
    else if (this.resultShown) state = 'done';
    else if (this.playing) state = this.isKoFinishPending() ? 'finish' : 'playing';
    this.root.dataset.state = state;
    const label = this.playing ? 'Pause' : 'Play';
    this.btnPlay.setAttribute('aria-label', label);
    this.btnPlay.title = `${label} (Space)`;
  }

  private syncPosition(): void {
    const { dt, frames } = this.currentReplay!;
    const sec = this.currentTick * dt;
    this.clockEl.textContent = clock(sec);
    this.clockCurEl.textContent = clock(sec, true);
    if (!this.scrubbing) this.scrubSlider.value = String(this.currentTick);
    this.timelineEl.style.setProperty('--at', String(this.currentTick / Math.max(1, frames.length)));
  }

  private syncMute(): void {
    this.audio.setMediaPlayback(!this.audio.muted);
    this.btnMute.setAttribute('aria-pressed', String(this.audio.muted));
  }

  private showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, 2400);
  }

  /** The replay's file name, plus the current time when stopped partway through. */
  private formatReplayRef(): string | null {
    const replay = this.currentReplay;
    if (!replay) return null;
    const base = this.currentReplayFilename || replay.matchId;
    const midMatch = this.currentTick > 0 && this.currentTick < replay.frames.length;
    return midMatch ? `${base} @ ${(this.currentTick * replay.dt).toFixed(1)}s` : base;
  }

  private async copyCurrentReplayRef(): Promise<void> {
    const ref = this.formatReplayRef();
    if (!ref) return;
    if (await copyTextToClipboard(ref)) this.showToast(`Copied ${ref}`);
    else window.prompt('Copy replay ID:', ref);
  }

  private syncUrlReplayParam(): void {
    if (!this.currentReplayIsServerFile || !this.currentReplayFilename) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('replay', this.currentReplayFilename);
      url.searchParams.delete('t');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history API errors
    }
  }

  // --- Matches ---------------------------------------------------------------

  private async openReplayItem(
    item: ReplayListItem,
    showDraft: boolean,
    autoPlay: boolean
  ): Promise<void> {
    const seq = ++this.openSeq;
    const loadingTimer = window.setTimeout(() => {
      if (seq === this.openSeq) this.showToast('Loading replay…');
    }, 300);
    const data = await this.fetchReplayFile(item.filename);
    window.clearTimeout(loadingTimer);
    if (seq !== this.openSeq) return;
    if (!data) {
      this.showToast('Could not load replay');
      return;
    }
    this.currentReplayFilename = item.filename;
    this.currentReplayIsServerFile = true;
    this.loadReplay(data, showDraft, autoPlay);
  }

  private async stepMatch(delta: -1 | 1): Promise<void> {
    const idx = this.queueIndex();
    const target = idx < 0 ? undefined : this.queue[idx + delta];
    if (target) await this.openReplayItem(target, false, true);
  }

  private queueIndex(): number {
    return this.queue.findIndex((it) => it.filename === this.currentReplayFilename);
  }

  private updateMatchNavButtons(): void {
    const idx = this.queueIndex();
    const prev = idx > 0 ? this.queue[idx - 1] : undefined;
    const next = idx >= 0 ? this.queue[idx + 1] : undefined;
    const describe = (it: ReplayListItem) => `${it.teams[0].name} vs ${it.teams[1].name}, ${mapLabel(it)}`;

    this.queuePosEl.textContent = idx < 0 ? '' : `${idx + 1} / ${this.queue.length}`;
    this.btnPrevMatch.disabled = !prev;
    this.btnNextMatch.disabled = !next;
    this.btnResultNext.classList.toggle('hidden', !next);
    this.btnPrevMatch.title = prev ? `Previous match: ${describe(prev)}` : 'No previous match in this list';
    this.btnNextMatch.title = next ? `Next match: ${describe(next)}` : 'No next match in this list';
  }

  private loadReplay(replay: ReplayFile, showDraft: boolean, autoPlay = false): void {
    this.currentReplay = replay;
    this.playing = false;
    this.resultShown = false;
    this.currentTick = 0;
    this.accumSec = 0;
    this.pendingSeek = null;
    this.scrubbing = false;

    this.mapNameEl.textContent = replay.mapName;
    this.clockTotalEl.textContent = clock(replay.frames.length * replay.dt);
    this.scrubSlider.max = String(replay.frames.length);

    const prevMute = this.audio.muted;
    this.audio.muted = true;
    applyReplayToEngine(this.engine, replay);
    this.audio.muted = prevMute;

    this.syncPosition();
    this.renderDraft(replay);
    this.renderResult(replay);
    this.mountBoard(replay);
    this.updateBoard();
    this.render3d.render(this.engine);

    this.momentsEl.innerHTML = '';
    this.cancelScan?.();
    this.cancelScan = scanReplayMoments(replay, (moments) => this.renderMoments(replay, moments));

    this.library.setCurrent(this.currentReplayFilename);
    this.library.hide();
    this.resultModal.classList.add('hidden');
    this.draftModal.classList.toggle('hidden', !showDraft);

    const shortId = shortReplayId(this.currentReplayFilename, replay.matchId);
    this.btnCopyId.disabled = false;
    this.copyLabelEl.textContent = shortId ? `#${shortId}` : 'Copy ID';
    this.btnCopyId.title = `Copy replay ID, with the time when partway through (C)\n${this.currentReplayFilename ?? replay.matchId}`;

    this.syncUrlReplayParam();
    this.updateMatchNavButtons();
    this.setPlaying(autoPlay && !showDraft);
  }

  // --- Scoreboard and timeline -------------------------------------------------

  /** Builds the scoreboard once per replay so updates only touch style values. */
  private mountBoard(replay: ReplayFile): void {
    this.catRefs = [];
    for (const team of [0, 1] as const) {
      const el = this.teamEls[team];
      el.innerHTML = `<h2>${escapeHtml(replay.teams[team].name)}</h2><div class="rm-cats"></div>`;
      for (const slot of replay.teams[team].slots) {
        const p = this.engine.players[slot];
        if (!p) continue;
        const cat = document.createElement('div');
        cat.className = 'rm-cat';
        cat.innerHTML = `
          <span class="rm-ring">${face(p.breed)}</span>
          <div class="rm-cat-info">
            <b>${escapeHtml(breedLabel(p.breed))}</b><span class="rm-cat-tag"></span>
            <i class="rm-hp"><i class="lag"></i><i class="now"></i></i>
            <i class="rm-energy"><i class="now"></i></i>
          </div>`;
        el.lastElementChild!.appendChild(cat);
        this.catRefs.push({ slot, el: cat, tag: cat.querySelector('.rm-cat-tag')!, lastKey: '' });
      }
    }
  }

  private updateBoard(): void {
    for (const ref of this.catRefs) {
      const p = this.engine.players[ref.slot];
      if (!p) continue;
      const ko = p.hp <= 0;
      const reviving = ko && p.reviveProgress > 0;
      const casting = !ko && p.skillActive !== null;
      const share = (value: number, max: number) =>
        Math.round(Math.max(0, Math.min(1, value / Math.max(1, max))) * 100) / 100;
      const hp = reviving ? share(p.reviveProgress * 100, 100) : share(p.hp, p.maxHp);
      const energy = share(p.energy, p.maxEnergy);
      const skill = share(p.skillMeter, SKILL_METER_MAX);
      const label = reviving ? 'Reviving' : ko ? 'KO' : casting ? 'Ultimate' : String(health(p.hp));

      const key = `${label}|${hp}|${energy}|${skill}`;
      if (key === ref.lastKey) continue;
      ref.lastKey = key;

      ref.tag.textContent = label;
      ref.el.style.setProperty('--hp', String(hp));
      ref.el.style.setProperty('--energy', String(energy));
      ref.el.style.setProperty('--skill', String(casting ? 1 : skill));
      ref.el.classList.toggle('ko', ko);
      ref.el.classList.toggle('reviving', reviving);
      ref.el.classList.toggle('casting', casting);
      ref.el.classList.toggle('low', !ko && hp < 0.3);
    }
  }

  private renderMoments(replay: ReplayFile, moments: ReplayMoment[]): void {
    const total = Math.max(1, replay.frames.length);
    this.momentsEl.innerHTML = moments
      .map(({ kind, tick, slot }) => {
        const team = replay.teams[0].slots.includes(slot) ? 0 : 1;
        const breed = replay.teams[team].breeds[replay.teams[team].slots.indexOf(slot)];
        const at = `--x:${(tick / total).toFixed(4)}`;
        const side = team === 0 ? 'red' : 'blue';
        const event = { ko: 'KO', revive: 'revived', ult: 'ultimate' }[kind];
        const what = `${breedLabel(breed)} ${event} at ${clock(tick * replay.dt)}`;
        if (kind === 'ult') return `<i class="rm-ult ${side}" style="${at}" title="${escapeHtml(what)}"></i>`;
        return `<button class="rm-moment ${kind} ${side}" style="${at}" data-tick="${tick}" type="button" title="${escapeHtml(what)}" aria-label="${escapeHtml(what)}">${face(breed)}</button>`;
      })
      .join('');
  }

  // --- Draft and result cards ----------------------------------------------------

  /** Both squads standing in their arena, with a caption under each cat. */
  private lineup(replay: ReplayFile, caption: (team: 0 | 1, i: number) => string, loser: 0 | 1 | null): string {
    const squad = (team: 0 | 1) => `
      <div class="rm-squad ${team === 0 ? 'red' : 'blue'} ${loser === team ? 'lost' : ''}">
        <h3>${escapeHtml(replay.teams[team].name)}</h3>
        ${replay.teams[team].breeds
          .map(
            (breed, i) => `
          <figure>
            <img src="${catPicture(breed)}" alt="" />
            <figcaption><b>${escapeHtml(breedLabel(breed))}</b>${caption(team, i)}</figcaption>
          </figure>`
          )
          .join('')}
      </div>`;
    return `<div class="rm-lineup" style="--art:url('${mapPicture(normalizeArenaId(replay.mapId))}')">${squad(0)}${squad(1)}</div>`;
  }

  private renderDraft(replay: ReplayFile): void {
    const { bannedBreeds, firstPickTeam, steps } = replay.draft;
    const caption = (team: 0 | 1, i: number) => {
      const breed = replay.teams[team].breeds[i];
      const pick = steps.find((s) => s.team === team && s.breed === breed);
      if (!pick) return '';
      return `<span class="rm-pick">Pick ${pick.step + 1}</span>${pick.reason ? `<small>${escapeHtml(pick.reason)}</small>` : ''}`;
    };
    this.draftBodyEl.innerHTML = `
      <header><h2>The draft</h2><p>${escapeHtml(replay.mapName)}. ${escapeHtml(replay.teams[firstPickTeam].name)} picked first.</p></header>
      ${this.lineup(replay, caption, null)}
      <div class="rm-bans"><span>Banned at random</span>${bannedBreeds
        .map((b) => `<span class="rm-ban">${face(b)}${escapeHtml(breedLabel(b))}</span>`)
        .join('')}</div>
    `;
  }

  private renderResult(replay: ReplayFile): void {
    const s = replay.summary;
    const [red, blue] = s.teams;
    const winner = s.winnerTeam;
    const how =
      s.reason === 'timeout' ? `Time ran out after ${clock(s.durationSec)}` : `Won by KO in ${clock(s.durationSec)}`;
    const caption = (team: 0 | 1, i: number) => {
      const hp = s.cats.find((c) => c.playerId === replay.teams[team].slots[i])?.finalHp ?? 0;
      return `<span>${hp > 0 ? `${health(hp)} health left` : 'KO'}</span>`;
    };
    const rows: [string, number, number][] = [
      ['Damage', red.totalDamageDealt, blue.totalDamageDealt],
      ['Healing', red.totalHealingDone, blue.totalHealingDone],
      ['Revives', red.totalRevivesCompleted, blue.totalRevivesCompleted],
      ['Ultimates', red.totalSkillsCast, blue.totalSkillsCast],
    ];
    const title = winner === null ? 'Draw' : `${replay.teams[winner].name} wins`;
    this.resultBodyEl.innerHTML = `
      <header><h2 class="${winner === null ? '' : winner === 0 ? 'red' : 'blue'}">${escapeHtml(title)}</h2>
        <p>${winner === null ? `Nobody won in ${clock(s.durationSec)}` : how}, ${escapeHtml(replay.mapName)}</p></header>
      ${this.lineup(replay, caption, winner === null ? null : winner === 0 ? 1 : 0)}
      <dl class="rm-stats">${rows
        .map(
          ([name, a, b]) => `
        <div style="--a:${a / Math.max(1, a, b)};--b:${b / Math.max(1, a, b)}">
          <dd>${Math.round(a)}</dd><i class="red"></i><dt>${name}</dt><i class="blue"></i><dd>${Math.round(b)}</dd>
        </div>`
        )
        .join('')}</dl>
    `;
  }

  /** Warns when playback ended differently from the recorded match. */
  private updateDriftWarning(): void {
    const drifted = this.currentReplay!.summary.cats.some(
      (c) => Math.abs(Math.max(0, this.engine.players[c.playerId]?.hp ?? 0) - c.finalHp) > 0.1
    );
    this.resultWarnEl.classList.toggle('hidden', !drifted);
  }

  // --- Files -----------------------------------------------------------------

  private async fetchReplayList(): Promise<ReplayListItem[]> {
    return fetchReplayIndex();
  }

  public async fetchReplayFile(filename: string): Promise<ReplayFile | null> {
    return fetchReplayData(filename);
  }

  /** Re-reads the list, so matches saved while the page is open show up. */
  private async refreshLibrary(): Promise<void> {
    this.library.setItems(await this.fetchReplayList());
    // Opened from a link: step through the other matches between the same two teams
    const current = this.currentReplayFilename ? this.library.find(this.currentReplayFilename) : undefined;
    if (current && this.queue.length === 0) {
      this.queue = this.library.matchupQueue(current);
      this.updateMatchNavButtons();
    }
  }
}
