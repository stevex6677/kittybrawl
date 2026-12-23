import './replayModePanel.css';
import { normalizeArenaId } from '../arena';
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

interface ReplayTeamStatSummary {
  aliveCount: number;
  remainingHpFraction: number;
  totalDamageDealt: number;
  totalHealingDone: number;
  totalRevivesCompleted: number;
  totalSkillsCast: number;
}

interface ReplayListItem {
  filename: string;
  season?: string | null;
  stage?: string | null;
  matchLabel?: string | null;
  matchId: string;
  createdAt: string;
  seed?: number | null;
  mapId: string;
  mapName: string;
  durationSec: number;
  winnerTeam: 0 | 1 | null;
  winnerAgentId?: string | null;
  reason: string;
  bannedBreeds?: string[];
  teams: ReplayFile['teams'];
  teamStats?: ReplayTeamStatSummary[];
}

const STANDALONE_SEASON_ID = '__standalone__';

function getItemSeason(item: ReplayListItem): string {
  if (item.season) return item.season;
  const parts = item.filename.split('/');
  return parts.length >= 2 ? parts[0] : STANDALONE_SEASON_ID;
}

function getItemStage(item: ReplayListItem): string | null {
  if (item.stage) return item.stage;
  const parts = item.filename.split('/');
  return parts.length >= 3 ? parts[1] : null;
}

function getItemMatchLabel(item: ReplayListItem): string | null {
  if (item.matchLabel) return item.matchLabel;
  const parts = item.filename.split('/');
  return parts.length >= 4 ? parts.slice(2, -1).join('/') : null;
}

function formatSeasonLabel(seasonId: string): string {
  if (seasonId === STANDALONE_SEASON_ID) return 'Loose Replays';
  const shortSeason = /^s(?:eason)?[-_]?(\d+)$/i.exec(seasonId);
  if (shortSeason) return `Season ${shortSeason[1]}`;
  // Strip leading ISO timestamp prefix from legacy run folders (e.g. 2026-12-23T03-56-25_regular-s2-4ai)
  const stamped = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}_(.+)$/.exec(seasonId);
  if (stamped) return stamped[1];
  return seasonId;
}

function formatStageLabel(stageId: string): string {
  const norm = stageId.replace(/^\d+[-_]+/, '').toLowerCase();
  if (norm === 'qualifiers' || norm === 'qualifier' || norm === 'groups') return 'Qualifiers';
  if (norm === 'quarterfinals' || norm === 'quarterfinal' || norm === 'qf' || norm === 'ro8') return 'Quarterfinals';
  if (norm === 'semifinals' || norm === 'semifinal' || norm === 'sf' || norm === 'ro4') return 'Semifinals';
  if (norm === 'third-place' || norm === 'third' || norm === 'bronze' || norm === '3rd-place') return '3rd Place';
  if (norm === 'finals' || norm === 'final' || norm === 'grand-final') return 'Grand Final';
  return norm
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatStageBadge(item: ReplayListItem, includeSeason: boolean): string | null {
  const season = getItemSeason(item);
  const stage = getItemStage(item);
  const matchLabel = getItemMatchLabel(item);
  const parts: string[] = [];
  if (includeSeason && season !== STANDALONE_SEASON_ID) {
    parts.push(formatSeasonLabel(season));
  }
  if (stage) {
    const shortMatch = matchLabel ? matchLabel.split('_')[0] : '';
    const useShort = shortMatch && /^(qf|sf)\d+$|^third$|^final$/i.test(shortMatch);
    parts.push(useShort ? shortMatch.toUpperCase() : formatStageLabel(stage));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

type SortMode =
  | 'newest'
  | 'closest'
  | 'shortest'
  | 'longest'
  | 'revives'
  | 'ults'
  | 'damage';

type SideFilter = 'all' | 'red' | 'blue';

const PAGE_SIZE = 30;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

/**
 * In-page 3v3 AI Tournament Replay Viewer modeled after TestModePanel.
 * Reuses the main game's live GameEngine, Render3DController, and SoundEffects directly
 * on the main webpage with mouse + keyboard controls (no gamepad navigation needed).
 */
interface RosterCardRefs {
  slot: number;
  card: HTMLElement;
  tag: HTMLElement;
  hpFill: HTMLElement;
  enFill: HTMLElement;
  skFill: HTMLElement;
  lastKey: string;
}

export class ReplayModePanel {
  public readonly directEntry: boolean;
  public readonly initialReplayFile: string | null;
  public readonly initialReplayTimeSec: number | null;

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
  private readonly btnCopyId: HTMLButtonElement;
  private readonly btnDraftCopyId: HTMLButtonElement;
  private readonly btnResultCopyId: HTMLButtonElement;
  private readonly toastEl: HTMLElement;
  private readonly fileInput: HTMLInputElement;

  private readonly btnDrawer: HTMLButtonElement;
  private readonly btnPrevMatch: HTMLButtonElement;
  private readonly btnNextMatch: HTMLButtonElement;
  private readonly btnResultNext: HTMLButtonElement;
  private readonly drawerModal: HTMLElement;
  private readonly libCountBadgeEl: HTMLElement;
  private readonly btnLibRandom: HTMLButtonElement;
  private readonly btnLibReset: HTMLButtonElement;
  private readonly seasonFilterLineEl: HTMLElement;
  private readonly seasonFilterRow: HTMLElement;
  private readonly stageFilterLineEl: HTMLElement;
  private readonly stageFilterRow: HTMLElement;
  private readonly teamFilterRow: HTMLElement;
  private readonly outcomeFilterRow: HTMLElement;
  private readonly mapFilterRow: HTMLElement;
  private readonly breedSelectEl: HTMLSelectElement;
  private readonly reasonSelectEl: HTMLSelectElement;
  private readonly sortSelectEl: HTMLSelectElement;
  private readonly searchInputEl: HTMLInputElement;
  private readonly summaryStripEl: HTMLElement;
  private readonly replayListEl: HTMLElement;
  private readonly paginationEl: HTMLElement;

  private cachedReplayItems: ReplayListItem[] = [];
  private filteredReplayItems: ReplayListItem[] = [];
  private teamNamesById = new Map<string, string>();
  private currentReplayFilename: string | null = null;
  private currentReplayIsServerFile = false;
  private toastTimer: number | null = null;

  private activeSeasonFilter = 'all';
  private activeStageFilter = 'all';
  private selectedTeams: string[] = [];
  private winnerFilter = 'all';
  private sideFilter: SideFilter = 'all';
  private activeMapFilter = 'all';
  private activeBreedFilter = 'all';
  private activeReasonFilter = 'all';
  private sortMode: SortMode = 'newest';
  private searchQuery = '';
  private currentPage = 0;

  private readonly draftModal: HTMLElement;
  private readonly draftTitleEl: HTMLElement;
  private readonly draftSubtitleEl: HTMLElement;
  private readonly draftBansEl: HTMLElement;
  private readonly draftPicksEl: HTMLElement;
  private readonly resultModal: HTMLElement;
  private readonly resultBannerEl: HTMLElement;
  private readonly resultSubEl: HTMLElement;
  private readonly resultWarnEl: HTMLElement;
  private readonly resultStatsEl: HTMLElement;

  private active = false;
  private currentReplay: ReplayFile | null = null;
  private currentTick = 0;
  private playing = false;
  private playbackSpeed = 1;
  private accumSec = 0;
  private resultShown = false;
  private hudTickCounter = 0;
  private rosterCards: RosterCardRefs[] = [];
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
          <div class="rm-nav-cluster">
            <button class="rm-btn rm-btn-icon" data-rm="btn-prev-match" type="button" title="Previous match in filter" disabled>◀</button>
            <button class="rm-btn rm-btn-library" data-rm="btn-drawer" type="button">📂 Replays</button>
            <button class="rm-btn rm-btn-icon" data-rm="btn-next-match" type="button" title="Next match in filter" disabled>▶</button>
          </div>
          <button class="rm-btn" data-rm="btn-draft" type="button">BP Draft</button>
          <button class="rm-btn rm-btn-copy" data-rm="btn-copy-id" type="button" title="Copy replay ID (C)" disabled>📋 Copy ID</button>
          <label class="rm-btn rm-file-btn">
            Open JSON
            <input data-rm="file-input" type="file" accept=".json" hidden />
          </label>
          <button class="rm-btn" data-rm="btn-mute" type="button">🔊 Sound</button>
          <button class="rm-btn rm-btn-exit" data-rm="btn-exit" type="button">Exit</button>
        </div>
      </header>

      <div class="rm-toast hidden" data-rm="toast" role="status" aria-live="polite"></div>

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
        <div class="rm-modal-card rm-library-card">
          <div class="rm-lib-header">
            <div class="rm-lib-title-group">
              <h2>3v3 AI Replay Library</h2>
              <span class="rm-count-badge" data-rm="lib-count">0 matches</span>
            </div>
            <div class="rm-modal-head-actions">
              <button class="rm-btn rm-btn-accent" data-rm="btn-lib-random" type="button" title="Watch a random match from current filter">🎲 Random</button>
              <button class="rm-btn rm-btn-ghost hidden" data-rm="btn-lib-reset" type="button">↺ Clear Filters</button>
              <button class="rm-btn" data-rm="btn-refresh" type="button">↻ Refresh</button>
              <button class="rm-btn" data-rm="btn-close-drawer" type="button">✕</button>
            </div>
          </div>

          <div class="rm-filter-studio">
            <div class="rm-filter-line" data-rm="season-filter-line">
              <div class="rm-filter-label"><span>SEASON</span></div>
              <div class="rm-chip-group" data-rm="season-filters"></div>
            </div>

            <div class="rm-filter-line hidden" data-rm="stage-filter-line">
              <div class="rm-filter-label"><span>STAGE</span></div>
              <div class="rm-chip-group" data-rm="stage-filters"></div>
            </div>

            <div class="rm-filter-line">
              <div class="rm-filter-label">
                <span>TEAMS</span>
                <span class="rm-filter-hint">pick 1, or 2 for H2H</span>
              </div>
              <div class="rm-chip-group" data-rm="team-filters"></div>
            </div>

            <div class="rm-filter-line">
              <div class="rm-filter-label"><span>RESULT</span></div>
              <div class="rm-chip-group" data-rm="outcome-filters"></div>
            </div>

            <div class="rm-filter-line">
              <div class="rm-filter-label"><span>MAP</span></div>
              <div class="rm-chip-group" data-rm="map-filters"></div>
            </div>

            <div class="rm-toolbar-row">
              <label class="rm-select-wrap">
                <span class="rm-select-tag">Cat</span>
                <select class="rm-select" data-rm="breed-select">
                  <option value="all">Any Cat</option>
                </select>
              </label>

              <label class="rm-select-wrap">
                <span class="rm-select-tag">Finish</span>
                <select class="rm-select" data-rm="reason-select">
                  <option value="all">Any Finish</option>
                  <option value="ko">KO Only</option>
                  <option value="timeout">Timeout Only</option>
                  <option value="draw">Draw Only</option>
                </select>
              </label>

              <label class="rm-select-wrap">
                <span class="rm-select-tag">Sort</span>
                <select class="rm-select" data-rm="sort-select">
                  <option value="newest">Newest First</option>
                  <option value="closest">🔥 Closest Finish</option>
                  <option value="shortest">⚡ Shortest (Fast KO)</option>
                  <option value="longest">⏳ Longest Battle</option>
                  <option value="revives">♻ Most Revives</option>
                  <option value="ults">✨ Most Ults</option>
                  <option value="damage">💥 Highest Damage</option>
                </select>
              </label>

              <div class="rm-search-wrap">
                <span class="rm-search-icon">🔍</span>
                <input
                  class="rm-search-input"
                  data-rm="search-input"
                  type="search"
                  placeholder="Search team, cat, map, seed..."
                  autocomplete="off"
                />
              </div>
            </div>
          </div>

          <div class="rm-summary-strip" data-rm="summary-strip"></div>

          <div class="rm-replay-scroll">
            <div class="rm-replay-list" data-rm="replay-list"></div>
          </div>

          <div class="rm-lib-footer" data-rm="lib-pagination"></div>
        </div>
      </div>

      <div class="rm-modal-backdrop hidden" data-rm="draft-modal">
        <div class="rm-modal-card">
          <div class="rm-modal-head">
            <div>
              <h2 data-rm="draft-title">3v3 Snake Draft</h2>
              <p class="rm-sub" data-rm="draft-sub"></p>
            </div>
            <div class="rm-modal-head-actions">
              <button class="rm-btn rm-btn-copy" data-rm="btn-draft-copy-id" type="button" title="Copy replay filename">📋 Copy ID</button>
              <button class="rm-btn" data-rm="btn-close-draft" type="button">✕</button>
            </div>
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
          <div class="rm-result-warn hidden" data-rm="result-warn"></div>
          <div class="rm-result-stats" data-rm="result-stats"></div>
          <div class="rm-modal-foot rm-result-foot">
            <button class="rm-tr-btn" data-rm="btn-result-library" type="button">📂 Library</button>
            <button class="rm-tr-btn" data-rm="btn-result-draft" type="button">BP Draft</button>
            <button class="rm-tr-btn rm-btn-copy" data-rm="btn-result-copy-id" type="button" title="Copy replay filename">📋 Copy ID</button>
            <button class="rm-tr-btn" data-rm="btn-result-replay" type="button">⟲ Watch Again</button>
            <button class="rm-tr-btn rm-tr-primary" data-rm="btn-result-next" type="button">Next Match ▶</button>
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
    this.btnCopyId = q<HTMLButtonElement>('btn-copy-id');
    this.btnDraftCopyId = q<HTMLButtonElement>('btn-draft-copy-id');
    this.btnResultCopyId = q<HTMLButtonElement>('btn-result-copy-id');
    this.toastEl = q('toast');
    this.fileInput = q<HTMLInputElement>('file-input');

    this.btnDrawer = q<HTMLButtonElement>('btn-drawer');
    this.btnPrevMatch = q<HTMLButtonElement>('btn-prev-match');
    this.btnNextMatch = q<HTMLButtonElement>('btn-next-match');
    this.btnResultNext = q<HTMLButtonElement>('btn-result-next');
    this.drawerModal = q('drawer-modal');
    this.libCountBadgeEl = q('lib-count');
    this.btnLibRandom = q<HTMLButtonElement>('btn-lib-random');
    this.btnLibReset = q<HTMLButtonElement>('btn-lib-reset');
    this.seasonFilterLineEl = q('season-filter-line');
    this.seasonFilterRow = q('season-filters');
    this.stageFilterLineEl = q('stage-filter-line');
    this.stageFilterRow = q('stage-filters');
    this.teamFilterRow = q('team-filters');
    this.outcomeFilterRow = q('outcome-filters');
    this.mapFilterRow = q('map-filters');
    this.breedSelectEl = q<HTMLSelectElement>('breed-select');
    this.reasonSelectEl = q<HTMLSelectElement>('reason-select');
    this.sortSelectEl = q<HTMLSelectElement>('sort-select');
    this.searchInputEl = q<HTMLInputElement>('search-input');
    this.summaryStripEl = q('summary-strip');
    this.replayListEl = q('replay-list');
    this.paginationEl = q('lib-pagination');

    this.draftModal = q('draft-modal');
    this.draftTitleEl = q('draft-title');
    this.draftSubtitleEl = q('draft-sub');
    this.draftBansEl = q('draft-bans');
    this.draftPicksEl = q('draft-picks');
    this.resultModal = q('result-modal');
    this.resultBannerEl = q('result-banner');
    this.resultSubEl = q('result-sub');
    this.resultWarnEl = q('result-warn');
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
      this.render3d.setForceEnglishCover(true);
      document.body.classList.add('replay-mode-active');
      this.root.classList.remove('hidden');
      this.syncMuteButton();
    }

    const targetFile = filename ?? this.initialReplayFile;
    if (targetFile) {
      const data = await this.fetchReplayFile(targetFile);
      if (data) {
        this.currentReplayFilename = targetFile;
        this.currentReplayIsServerFile = true;
        const jumpSec = filename ? null : this.initialReplayTimeSec;
        this.loadReplay(data, jumpSec === null, false);
        if (jumpSec !== null && data.dt > 0) {
          this.seekToTick(Math.round(jumpSec / data.dt));
        }
        void this.refreshReplayDrawer(false);
        return;
      }
    }

    // No specific file requested: load latest match into the 3D background and open the full Replay Library
    await this.refreshReplayDrawer(true);
    if (this.cachedReplayItems.length > 0) {
      const firstFile = this.cachedReplayItems[0].filename;
      const latest = await this.fetchReplayFile(firstFile);
      if (latest) {
        this.currentReplayFilename = firstFile;
        this.currentReplayIsServerFile = true;
        this.loadReplay(latest, false, false);
        this.renderLibraryRows();
        this.updateMatchNavButtons();
      }
    }
    this.drawerModal.classList.remove('hidden');
  }

  public exit(): void {
    if (!this.active) return;
    this.active = false;
    this.render3d.setForceEnglishCover(false);
    this.playing = false;
    this.currentReplay = null;
    this.currentReplayFilename = null;
    this.currentReplayIsServerFile = false;
    this.btnCopyId.disabled = true;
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

    const stepDt = this.currentReplay.dt;
    let stepsThisFrame = 0;

    // Phase-lock 1x playback on ~60Hz displays to eliminate 0-step / 2-step rAF cadence jitter
    if (
      this.playbackSpeed === 1 &&
      realDt >= stepDt * 0.78 &&
      realDt <= stepDt * 1.25 &&
      this.accumSec < stepDt * 0.5
    ) {
      if (this.currentTick < this.currentReplay.frames.length) {
        const frames = this.currentReplay.frames[this.currentTick].map((c) => decodeControlFrame(c));
        this.engine.step(stepDt, frames);
        this.currentTick++;
        stepsThisFrame = 1;
      }
      this.accumSec = 0;
    } else {
      this.accumSec += realDt * this.playbackSpeed;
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
    }

    if (stepsThisFrame > 0) {
      this.scrubSlider.value = String(this.currentTick);
      this.clockCurEl.textContent = this.formatClock(this.currentTick * stepDt);
      this.hudTickCounter++;
      if (this.hudTickCounter % 2 === 0 || this.currentTick >= this.currentReplay.frames.length) {
        this.updateRosters();
      }
    }

    if (this.currentTick >= this.currentReplay.frames.length) {
      this.playing = false;
      this.updatePlayButton();
      if (!this.resultShown) {
        this.resultShown = true;
        this.updateMatchNavButtons();
        this.updateDriftWarning();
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
      this.updateRosters();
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

    this.btnDrawer.addEventListener('click', () => {
      this.playing = false;
      this.updatePlayButton();
      this.drawerModal.classList.remove('hidden');
      if (this.cachedReplayItems.length === 0) {
        void this.refreshReplayDrawer(true);
      } else {
        this.renderLibraryUI();
      }
    });

    this.btnPrevMatch.addEventListener('click', () => void this.stepMatchInFilter(-1));
    this.btnNextMatch.addEventListener('click', () => void this.stepMatchInFilter(1));
    this.btnResultNext.addEventListener('click', () => void this.stepMatchInFilter(1));

    q('btn-close-drawer').addEventListener('click', () => this.drawerModal.classList.add('hidden'));
    q('btn-refresh').addEventListener('click', () => void this.refreshReplayDrawer(true));

    this.btnLibRandom.addEventListener('click', () => {
      if (this.filteredReplayItems.length === 0) return;
      const pool =
        this.filteredReplayItems.length > 1
          ? this.filteredReplayItems.filter((it) => it.filename !== this.currentReplayFilename)
          : this.filteredReplayItems;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) void this.openReplayItem(pick, false, true);
    });

    this.btnLibReset.addEventListener('click', () => {
      this.activeSeasonFilter = 'all';
      this.activeStageFilter = 'all';
      this.selectedTeams = [];
      this.winnerFilter = 'all';
      this.sideFilter = 'all';
      this.activeMapFilter = 'all';
      this.activeBreedFilter = 'all';
      this.activeReasonFilter = 'all';
      this.sortMode = 'newest';
      this.searchQuery = '';
      this.currentPage = 0;
      this.breedSelectEl.value = 'all';
      this.reasonSelectEl.value = 'all';
      this.sortSelectEl.value = 'newest';
      this.searchInputEl.value = '';
      this.renderLibraryUI();
    });

    this.breedSelectEl.addEventListener('change', () => {
      this.activeBreedFilter = this.breedSelectEl.value;
      this.currentPage = 0;
      this.renderLibraryUI();
    });

    this.reasonSelectEl.addEventListener('change', () => {
      this.activeReasonFilter = this.reasonSelectEl.value;
      this.currentPage = 0;
      this.renderLibraryUI();
    });

    this.sortSelectEl.addEventListener('change', () => {
      this.sortMode = this.sortSelectEl.value as SortMode;
      this.currentPage = 0;
      this.renderLibraryUI();
    });

    this.searchInputEl.addEventListener('input', () => {
      this.searchQuery = this.searchInputEl.value.trim().toLowerCase();
      this.currentPage = 0;
      this.renderLibraryUI();
    });

    // Click backdrop to dismiss modals
    for (const modal of [this.drawerModal, this.draftModal, this.resultModal]) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    }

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

    q('btn-result-library').addEventListener('click', () => {
      this.resultModal.classList.add('hidden');
      this.drawerModal.classList.remove('hidden');
      this.renderLibraryUI();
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

    this.btnCopyId.addEventListener('click', () => {
      void this.copyCurrentReplayRef(true, this.btnCopyId);
    });
    this.btnDraftCopyId.addEventListener('click', () => {
      void this.copyCurrentReplayRef(false, this.btnDraftCopyId);
    });
    this.btnResultCopyId.addEventListener('click', () => {
      void this.copyCurrentReplayRef(false, this.btnResultCopyId);
    });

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
          this.currentReplayFilename = f.name;
          this.currentReplayIsServerFile = false;
          this.loadReplay(parsed, true, false);
        }
      } catch (err) {
        console.error('Failed to parse replay file:', err);
      } finally {
        this.fileInput.value = '';
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (!this.drawerModal.classList.contains('hidden')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!this.draftModal.classList.contains('hidden')) {
          q('btn-start-watch').click();
        } else {
          this.btnPlay.click();
        }
      } else if (e.code === 'KeyR') {
        this.btnRestart.click();
      } else if (e.code === 'KeyC' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void this.copyCurrentReplayRef(true, this.btnCopyId);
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

  private teamLabel(teamId: string): string {
    return this.teamNamesById.get(teamId) ?? teamId;
  }

  private shortMapLabel(mapId: string, fallbackName: string): string {
    const mapLabels: Record<string, string> = {
      'living-room': 'Living Room',
      bedroom: 'Bedroom',
      kitchen: 'Kitchen',
      bathroom: 'Bathroom',
      'snow-backyard': 'Snow Backyard',
      treehouse: 'Treehouse',
    };
    return mapLabels[normalizeArenaId(mapId)] ?? fallbackName;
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

  private showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, 2400);
  }

  private flashCopiedButton(btn: HTMLButtonElement, copiedLabel = '✓ Copied!'): void {
    const orig = btn.dataset.origLabel ?? btn.textContent ?? '📋 Copy ID';
    btn.dataset.origLabel = orig;
    btn.textContent = copiedLabel;
    btn.classList.add('copied');
    const prevTimer = Number(btn.dataset.copyTimer ?? 0);
    if (prevTimer) window.clearTimeout(prevTimer);
    const id = window.setTimeout(() => {
      btn.textContent = orig;
      btn.classList.remove('copied');
      delete btn.dataset.copyTimer;
    }, 1500);
    btn.dataset.copyTimer = String(id);
  }

  private formatReplayRef(includeCurrentTime: boolean): string | null {
    const replay = this.currentReplay;
    if (!replay) return null;
    const base = this.currentReplayFilename || replay.matchId;
    if (
      includeCurrentTime &&
      this.currentTick > 0 &&
      this.currentTick < replay.frames.length
    ) {
      const sec = (this.currentTick * replay.dt).toFixed(1);
      return `${base} @ ${sec}s`;
    }
    return base;
  }

  private async copyCurrentReplayRef(
    includeCurrentTime: boolean,
    triggerBtn?: HTMLButtonElement
  ): Promise<void> {
    const ref = this.formatReplayRef(includeCurrentTime);
    if (!ref) return;
    const ok = await copyTextToClipboard(ref);
    if (ok) {
      if (triggerBtn) this.flashCopiedButton(triggerBtn);
      this.showToast(`Copied: ${ref}`);
    } else {
      window.prompt('Copy replay ID:', ref);
    }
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

  private syncCopyButtonState(): void {
    const replay = this.currentReplay;
    const base = this.currentReplayFilename || replay?.matchId || '';
    const shortId = shortReplayId(this.currentReplayFilename, replay?.matchId);
    this.btnCopyId.disabled = !replay;
    const label = shortId ? `📋 #${shortId}` : '📋 Copy ID';
    if (!this.btnCopyId.classList.contains('copied')) {
      this.btnCopyId.textContent = label;
    }
    this.btnCopyId.dataset.origLabel = label;
    this.btnCopyId.title = replay
      ? `Copy replay ID (key C — includes current timestamp when mid-match)\n${base}`
      : 'Copy replay ID';
  }

  private async openReplayItem(
    item: ReplayListItem,
    showDraft: boolean,
    autoPlay: boolean
  ): Promise<void> {
    const data = await this.fetchReplayFile(item.filename);
    if (!data) return;
    this.currentReplayFilename = item.filename;
    this.currentReplayIsServerFile = true;
    this.loadReplay(data, showDraft, autoPlay);
    this.updateMatchNavButtons();
  }

  private async stepMatchInFilter(delta: -1 | 1): Promise<void> {
    if (this.filteredReplayItems.length === 0) return;
    const idx = this.filteredReplayItems.findIndex(
      (it) => it.filename === this.currentReplayFilename
    );
    const nextIdx = idx < 0 ? 0 : idx + delta;
    if (nextIdx < 0 || nextIdx >= this.filteredReplayItems.length) return;
    const target = this.filteredReplayItems[nextIdx];
    await this.openReplayItem(target, false, true);
  }

  private updateMatchNavButtons(): void {
    const list = this.filteredReplayItems;
    const idx = list.findIndex((it) => it.filename === this.currentReplayFilename);
    const prev = idx > 0 ? list[idx - 1] : null;
    const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

    this.btnPrevMatch.disabled = !prev;
    this.btnNextMatch.disabled = !next;
    this.btnResultNext.classList.toggle('hidden', !next);

    this.btnPrevMatch.title = prev
      ? `Prev: ${prev.teams[0]?.name ?? 'RED'} vs ${prev.teams[1]?.name ?? 'BLUE'} (${this.shortMapLabel(prev.mapId, prev.mapName)})`
      : 'No previous match in filter';
    this.btnNextMatch.title = next
      ? `Next: ${next.teams[0]?.name ?? 'RED'} vs ${next.teams[1]?.name ?? 'BLUE'} (${this.shortMapLabel(next.mapId, next.mapName)})`
      : 'No next match in filter';
  }

  private loadReplay(replay: ReplayFile, showDraft: boolean, autoPlay = false): void {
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
    this.mountRosters();
    this.updateRosters();
    this.render3d.render(this.engine);

    this.drawerModal.classList.add('hidden');
    this.resultModal.classList.add('hidden');
    this.draftModal.classList.toggle('hidden', !showDraft);

    if (autoPlay && !showDraft) {
      this.audio.unlock();
      this.playing = true;
    }
    this.syncCopyButtonState();
    this.syncUrlReplayParam();
    this.updatePlayButton();
    this.updateMatchNavButtons();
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
    this.updateRosters();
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
      chip.innerHTML = `<img src="/models/${breed}-portrait.webp" alt="${breed}" /><span>✕ ${escapeHtml(this.breedLabel(breed))}</span>`;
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
      header.innerHTML = `<span class="rm-badge">${teamIdx === 0 ? 'RED' : 'BLUE'}</span><span>${escapeHtml(teamMeta.name)}</span>`;
      col.appendChild(header);

      const teamSteps = replay.draft.steps.filter((s) => s.team === teamIdx);
      for (const step of teamSteps) {
        const card = document.createElement('div');
        card.className = `rm-pick-card ${side}`;
        card.innerHTML = `
          <img src="/models/${step.breed}-portrait.webp" alt="${step.breed}" />
          <div class="rm-pick-info">
            <div class="rm-pick-title">${escapeHtml(this.breedLabel(step.breed))} <span class="rm-pick-order">#${step.step + 1}</span></div>
            ${step.reason ? `<div class="rm-pick-reason" title="${escapeHtml(step.reason)}">${escapeHtml(step.reason)}</div>` : ''}
          </div>
        `;
        col.appendChild(card);
      }

      this.draftPicksEl.appendChild(col);
    }
  }

  /** Warns when playback ended differently from the recorded match. */
  private updateDriftWarning(): void {
    const replay = this.currentReplay;
    if (!replay) return;
    const drifted = replay.summary.cats.some(
      (c) => Math.abs(Math.max(0, this.engine.players[c.playerId]?.hp ?? 0) - c.finalHp) > 0.1
    );
    this.resultWarnEl.textContent = drifted
      ? '⚠ This playback ended differently from the recorded match. The result below is the recorded one.'
      : '';
    this.resultWarnEl.classList.toggle('hidden', !drifted);
  }

  private renderResultModal(replay: ReplayFile): void {
    this.resultWarnEl.classList.add('hidden');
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
            <strong>${t.team === 0 ? 'RED' : 'BLUE'} · ${escapeHtml(t.agentName)}</strong><br />
            Alive: ${t.aliveCount}/3 (${Math.round(t.remainingHpFraction * 100)}% HP)<br />
            Damage Dealt: ${Math.round(t.totalDamageDealt)}<br />
            Healing Done: ${Math.round(t.totalHealingDone)}<br />
            Revives: ${t.totalRevivesCompleted} · Ults: ${t.totalSkillsCast}
          </div>
        `;
      })
      .join('');
  }

  /** Builds the 6 cat roster cards once per replay to avoid per-frame DOM/image thrashing. */
  private mountRosters(): void {
    this.rosterCards = [];
    this.rosterRedEl.innerHTML = '';
    this.rosterBlueEl.innerHTML = '';
    if (!this.currentReplay) return;

    const buildSide = (container: HTMLElement, team: 0 | 1) => {
      const slots = this.currentReplay!.teams[team].slots;
      const side = team === 0 ? 'red' : 'blue';
      for (const slot of slots) {
        const p = this.engine.players[slot];
        if (!p) continue;
        const card = document.createElement('div');
        card.className = `rm-cat-card ${side}`;
        card.innerHTML = `
          <img class="rm-cat-avatar" src="/models/${p.breed}-portrait.webp" alt="${p.breed}" />
          <div class="rm-cat-meta">
            <div class="rm-cat-top">
              <span class="rm-cat-breed">${escapeHtml(this.breedLabel(p.breed))}</span>
              <span class="rm-cat-tag"></span>
            </div>
            <div class="rm-bar-track"><div class="rm-bar-fill rm-bar-hp"></div></div>
            <div class="rm-bar-track thin"><div class="rm-bar-fill rm-bar-energy"></div></div>
            <div class="rm-bar-track thin"><div class="rm-bar-fill rm-bar-skill"></div></div>
          </div>
        `;
        container.appendChild(card);
        this.rosterCards.push({
          slot,
          card,
          tag: card.querySelector('.rm-cat-tag') as HTMLElement,
          hpFill: card.querySelector('.rm-bar-hp') as HTMLElement,
          enFill: card.querySelector('.rm-bar-energy') as HTMLElement,
          skFill: card.querySelector('.rm-bar-skill') as HTMLElement,
          lastKey: '',
        });
      }
    };

    buildSide(this.rosterRedEl, 0);
    buildSide(this.rosterBlueEl, 1);
  }

  /** Lightweight in-place bar/status update (zero DOM allocation). */
  private updateRosters(): void {
    if (!this.currentReplay) return;
    for (const ref of this.rosterCards) {
      const p = this.engine.players[ref.slot];
      if (!p) continue;
      const hpPct = Math.round(Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100)));
      const enPct = Math.round(Math.max(0, Math.min(100, (p.energy / Math.max(1, p.maxEnergy)) * 100)));
      const skPct = Math.round(Math.max(0, Math.min(100, (p.skillMeter / SKILL_METER_MAX) * 100)));
      const ko = p.hp <= 0;
      const revPct = ko && p.reviveProgress > 0 ? Math.round(p.reviveProgress * 100) : 0;
      const ult = !ko && p.skillActive !== null;
      const hpInt = Math.ceil(Math.max(0, p.hp));

      const key = `${hpInt}|${hpPct}|${enPct}|${skPct}|${ko ? 1 : 0}|${revPct}|${ult ? 1 : 0}`;
      if (key === ref.lastKey) continue;
      ref.lastKey = key;

      ref.card.classList.toggle('ko', ko);
      ref.hpFill.style.width = `${hpPct}%`;
      ref.hpFill.classList.toggle('low', hpPct < 30);
      ref.enFill.style.width = `${enPct}%`;
      ref.skFill.style.width = `${skPct}%`;

      if (ko && revPct > 0) {
        ref.tag.textContent = `REV ${revPct}%`;
        ref.tag.className = 'rm-cat-tag revive';
      } else if (ko) {
        ref.tag.textContent = 'KO';
        ref.tag.className = 'rm-cat-tag ko';
      } else if (ult) {
        ref.tag.textContent = 'ULT';
        ref.tag.className = 'rm-cat-tag ult';
      } else {
        ref.tag.textContent = `${hpInt} HP`;
        ref.tag.className = 'rm-cat-tag';
      }
    }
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

  private getWinnerId(item: ReplayListItem): string | null {
    if (item.winnerAgentId) return item.winnerAgentId;
    if (item.winnerTeam === 0) return item.teams[0]?.id ?? null;
    if (item.winnerTeam === 1) return item.teams[1]?.id ?? null;
    return null;
  }

  private hasActiveFilters(): boolean {
    return (
      this.activeSeasonFilter !== 'all' ||
      this.activeStageFilter !== 'all' ||
      this.selectedTeams.length > 0 ||
      this.winnerFilter !== 'all' ||
      this.sideFilter !== 'all' ||
      this.activeMapFilter !== 'all' ||
      this.activeBreedFilter !== 'all' ||
      this.activeReasonFilter !== 'all' ||
      this.sortMode !== 'newest' ||
      this.searchQuery.length > 0
    );
  }

  private matchesFilters(
    item: ReplayListItem,
    options: {
      ignoreSeason?: boolean;
      ignoreStage?: boolean;
      ignoreTeams?: boolean;
      ignoreMap?: boolean;
      ignoreOutcome?: boolean;
    } = {}
  ): boolean {
    // 0. Season & Stage filter
    if (!options.ignoreSeason && this.activeSeasonFilter !== 'all') {
      if (getItemSeason(item) !== this.activeSeasonFilter) return false;
    }
    if (!options.ignoreStage && this.activeStageFilter !== 'all') {
      if (getItemStage(item) !== this.activeStageFilter) return false;
    }

    const redId = item.teams[0]?.id ?? '';
    const blueId = item.teams[1]?.id ?? '';
    const winnerId = this.getWinnerId(item);

    // 1. Team / H2H filter
    if (!options.ignoreTeams) {
      if (this.selectedTeams.length === 1) {
        const t1 = this.selectedTeams[0];
        if (redId !== t1 && blueId !== t1) return false;
        if (this.sideFilter === 'red' && redId !== t1) return false;
        if (this.sideFilter === 'blue' && blueId !== t1) return false;
      } else if (this.selectedTeams.length === 2) {
        const [t1, t2] = this.selectedTeams;
        const isPair =
          (redId === t1 && blueId === t2) || (redId === t2 && blueId === t1);
        if (!isPair) return false;
        if (this.sideFilter === 'red' && redId !== t1) return false;
        if (this.sideFilter === 'blue' && blueId !== t1) return false;
      }
    }

    // 2. Outcome / Winner filter
    if (!options.ignoreOutcome && this.winnerFilter !== 'all') {
      if (this.winnerFilter === 'draw') {
        if (item.winnerTeam !== null) return false;
      } else if (this.selectedTeams.length === 1) {
        const t1 = this.selectedTeams[0];
        if (this.winnerFilter === 'win' && winnerId !== t1) return false;
        if (this.winnerFilter === 'loss' && (winnerId === null || winnerId === t1)) return false;
      } else if (this.selectedTeams.length === 2) {
        if (this.winnerFilter === 'teamA' && winnerId !== this.selectedTeams[0]) return false;
        if (this.winnerFilter === 'teamB' && winnerId !== this.selectedTeams[1]) return false;
      } else {
        // 0 teams selected: winnerFilter is a specific teamId
        if (winnerId !== this.winnerFilter) return false;
      }
    }

    // 3. Map filter
    if (!options.ignoreMap && this.activeMapFilter !== 'all') {
      if (normalizeArenaId(item.mapId) !== this.activeMapFilter) return false;
    }

    // 4. Breed filter
    if (this.activeBreedFilter !== 'all') {
      const hasBreed =
        item.teams[0]?.breeds?.includes(this.activeBreedFilter as never) ||
        item.teams[1]?.breeds?.includes(this.activeBreedFilter as never);
      if (!hasBreed) return false;
    }

    // 5. Finish reason filter
    if (this.activeReasonFilter !== 'all') {
      if (this.activeReasonFilter === 'draw') {
        if (item.winnerTeam !== null && item.reason !== 'draw') return false;
      } else if (item.reason !== this.activeReasonFilter) {
        return false;
      }
    }

    // 6. Free-text search
    if (this.searchQuery) {
      const q = this.searchQuery;
      const stage = getItemStage(item);
      const season = getItemSeason(item);
      const haystack = [
        season !== STANDALONE_SEASON_ID ? season : '',
        season !== STANDALONE_SEASON_ID ? formatSeasonLabel(season) : '',
        stage ?? '',
        stage ? formatStageLabel(stage) : '',
        getItemMatchLabel(item) ?? '',
        item.teams[0]?.id ?? '',
        item.teams[0]?.name ?? '',
        item.teams[1]?.id ?? '',
        item.teams[1]?.name ?? '',
        ...(item.teams[0]?.breeds ?? []),
        ...(item.teams[1]?.breeds ?? []),
        item.mapId,
        item.mapName,
        item.reason,
        item.seed != null ? String(item.seed) : '',
        item.matchId ?? '',
        item.filename,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  }

  private closenessScore(item: ReplayListItem): number {
    // Lower score = closer, more intense match
    if (item.winnerTeam === null) return -1;
    const stats = item.teamStats;
    if (!stats || stats.length < 2) {
      return item.reason === 'timeout' ? 10 : 100 - Math.min(90, item.durationSec);
    }
    const winSt = stats[item.winnerTeam];
    const loseSt = stats[1 - item.winnerTeam];
    const aliveDiff = Math.max(0, (winSt?.aliveCount ?? 3) - (loseSt?.aliveCount ?? 0));
    const hpDiff = Math.max(
      0,
      (winSt?.remainingHpFraction ?? 1) - (loseSt?.remainingHpFraction ?? 0)
    );
    return aliveDiff * 10 + hpDiff * 10 - (item.reason === 'timeout' ? 2 : 0);
  }

  private totalRevives(item: ReplayListItem): number {
    return (
      (item.teamStats?.[0]?.totalRevivesCompleted ?? 0) +
      (item.teamStats?.[1]?.totalRevivesCompleted ?? 0)
    );
  }

  private totalUlts(item: ReplayListItem): number {
    return (
      (item.teamStats?.[0]?.totalSkillsCast ?? 0) +
      (item.teamStats?.[1]?.totalSkillsCast ?? 0)
    );
  }

  private totalDamage(item: ReplayListItem): number {
    return (
      (item.teamStats?.[0]?.totalDamageDealt ?? 0) +
      (item.teamStats?.[1]?.totalDamageDealt ?? 0)
    );
  }

  private sortItems(items: ReplayListItem[]): ReplayListItem[] {
    if (this.sortMode === 'newest') return items;
    const copy = [...items];
    switch (this.sortMode) {
      case 'closest':
        copy.sort((a, b) => this.closenessScore(a) - this.closenessScore(b) || b.durationSec - a.durationSec);
        break;
      case 'shortest':
        copy.sort((a, b) => a.durationSec - b.durationSec);
        break;
      case 'longest':
        copy.sort((a, b) => b.durationSec - a.durationSec);
        break;
      case 'revives':
        copy.sort((a, b) => this.totalRevives(b) - this.totalRevives(a) || b.durationSec - a.durationSec);
        break;
      case 'ults':
        copy.sort((a, b) => this.totalUlts(b) - this.totalUlts(a) || b.durationSec - a.durationSec);
        break;
      case 'damage':
        copy.sort((a, b) => this.totalDamage(b) - this.totalDamage(a));
        break;
    }
    return copy;
  }

  private async refreshReplayDrawer(renderUi = true): Promise<void> {
    if (renderUi) {
      this.replayListEl.innerHTML = '<div class="rm-empty">Loading saved replays...</div>';
    }
    const items = await this.fetchReplayList();
    this.cachedReplayItems = items;

    // Collect canonical team names & available breeds
    this.teamNamesById.clear();
    const breedSet = new Set<string>();
    for (const it of items) {
      for (const t of it.teams) {
        if (t?.id && !this.teamNamesById.has(t.id)) {
          this.teamNamesById.set(t.id, t.name || t.id);
        }
        for (const b of t?.breeds ?? []) breedSet.add(b);
      }
    }

    // Prune stale team selections if replays changed
    this.selectedTeams = this.selectedTeams.filter((id) => this.teamNamesById.has(id));

    // Populate breed dropdown
    const prevBreed = this.activeBreedFilter;
    const sortedBreeds = Array.from(breedSet).sort((a, b) =>
      this.breedLabel(a).localeCompare(this.breedLabel(b))
    );
    this.breedSelectEl.innerHTML = '<option value="all">Any Cat</option>';
    for (const b of sortedBreeds) {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = this.breedLabel(b);
      this.breedSelectEl.appendChild(opt);
    }
    if (prevBreed !== 'all' && breedSet.has(prevBreed)) {
      this.breedSelectEl.value = prevBreed;
    } else {
      this.activeBreedFilter = 'all';
      this.breedSelectEl.value = 'all';
    }

    this.btnDrawer.textContent = `📂 Replays (${items.length})`;
    this.filteredReplayItems = this.sortItems(
      this.cachedReplayItems.filter((it) => this.matchesFilters(it))
    );
    this.updateMatchNavButtons();

    if (!renderUi) return;
    this.renderLibraryUI();
  }

  private toggleTeamSelection(teamId: string): void {
    const idx = this.selectedTeams.indexOf(teamId);
    if (idx >= 0) {
      this.selectedTeams.splice(idx, 1);
    } else if (this.selectedTeams.length < 2) {
      this.selectedTeams.push(teamId);
    } else {
      // Replace 2nd team so switching H2H opponent takes 1 click
      this.selectedTeams = [this.selectedTeams[0], teamId];
    }
    this.winnerFilter = 'all';
    this.sideFilter = 'all';
    this.currentPage = 0;
    this.renderLibraryUI();
  }

  private renderLibraryUI(): void {
    this.filteredReplayItems = this.sortItems(
      this.cachedReplayItems.filter((it) => this.matchesFilters(it))
    );
    const totalPages = Math.max(1, Math.ceil(this.filteredReplayItems.length / PAGE_SIZE));
    if (this.currentPage >= totalPages) this.currentPage = totalPages - 1;

    const total = this.cachedReplayItems.length;
    const shown = this.filteredReplayItems.length;
    this.libCountBadgeEl.textContent =
      shown === total ? `${total} matches` : `${shown} / ${total} matches`;
    this.btnLibRandom.disabled = shown === 0;
    this.btnLibReset.classList.toggle('hidden', !this.hasActiveFilters());

    this.renderSeasonFilters();
    this.renderStageFilters();
    this.renderTeamFilters();
    this.renderOutcomeFilters();
    this.renderMapFilters();
    this.renderSummaryStrip();
    this.renderLibraryRows();
    this.updateMatchNavButtons();
  }

  private renderSeasonFilters(): void {
    const seasonCounts = new Map<string, number>();
    for (const it of this.cachedReplayItems) {
      const s = getItemSeason(it);
      seasonCounts.set(s, (seasonCounts.get(s) ?? 0) + 1);
    }

    if (this.activeSeasonFilter !== 'all' && !seasonCounts.has(this.activeSeasonFilter)) {
      this.activeSeasonFilter = 'all';
    }

    const seasons = Array.from(seasonCounts.keys()).sort((a, b) => {
      if (a === STANDALONE_SEASON_ID) return 1;
      if (b === STANDALONE_SEASON_ID) return -1;
      return b.localeCompare(a);
    });

    this.seasonFilterLineEl.classList.toggle('hidden', seasons.length === 0);
    this.seasonFilterRow.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `rm-chip ${this.activeSeasonFilter === 'all' ? 'active' : ''}`;
    allBtn.innerHTML = `All Seasons <span class="rm-chip-count">${this.cachedReplayItems.length}</span>`;
    allBtn.addEventListener('click', () => {
      this.activeSeasonFilter = 'all';
      this.activeStageFilter = 'all';
      this.currentPage = 0;
      this.renderLibraryUI();
    });
    this.seasonFilterRow.appendChild(allBtn);

    for (const sid of seasons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `rm-chip ${this.activeSeasonFilter === sid ? 'active' : ''}`;
      btn.title = sid === STANDALONE_SEASON_ID ? 'tournament/replays/' : sid;
      btn.innerHTML = `${escapeHtml(formatSeasonLabel(sid))} <span class="rm-chip-count">${seasonCounts.get(sid) ?? 0}</span>`;
      btn.addEventListener('click', () => {
        if (this.activeSeasonFilter === sid) {
          this.activeSeasonFilter = 'all';
        } else {
          this.activeSeasonFilter = sid;
        }
        // Reset stage filter if the newly selected season doesn't contain it
        if (this.activeStageFilter !== 'all') {
          const stillExists = this.cachedReplayItems.some(
            (it) =>
              (this.activeSeasonFilter === 'all' || getItemSeason(it) === this.activeSeasonFilter) &&
              getItemStage(it) === this.activeStageFilter
          );
          if (!stillExists) this.activeStageFilter = 'all';
        }
        this.currentPage = 0;
        this.renderLibraryUI();
      });
      this.seasonFilterRow.appendChild(btn);
    }
  }

  private renderStageFilters(): void {
    const stageCounts = new Map<string, number>();
    let scopedTotal = 0;
    for (const it of this.cachedReplayItems) {
      if (this.activeSeasonFilter !== 'all' && getItemSeason(it) !== this.activeSeasonFilter) {
        continue;
      }
      scopedTotal++;
      const st = getItemStage(it);
      if (st) stageCounts.set(st, (stageCounts.get(st) ?? 0) + 1);
    }

    if (this.activeStageFilter !== 'all' && !stageCounts.has(this.activeStageFilter)) {
      this.activeStageFilter = 'all';
    }

    const stages = Array.from(stageCounts.keys()).sort((a, b) => a.localeCompare(b));
    this.stageFilterLineEl.classList.toggle('hidden', stages.length === 0);
    this.stageFilterRow.innerHTML = '';
    if (stages.length === 0) return;

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `rm-chip ${this.activeStageFilter === 'all' ? 'active' : ''}`;
    allBtn.innerHTML = `All Stages <span class="rm-chip-count">${scopedTotal}</span>`;
    allBtn.addEventListener('click', () => {
      this.activeStageFilter = 'all';
      this.currentPage = 0;
      this.renderLibraryUI();
    });
    this.stageFilterRow.appendChild(allBtn);

    for (const st of stages) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `rm-chip ${this.activeStageFilter === st ? 'active' : ''}`;
      btn.title = st;
      btn.innerHTML = `${escapeHtml(formatStageLabel(st))} <span class="rm-chip-count">${stageCounts.get(st) ?? 0}</span>`;
      btn.addEventListener('click', () => {
        this.activeStageFilter = this.activeStageFilter === st ? 'all' : st;
        this.currentPage = 0;
        this.renderLibraryUI();
      });
      this.stageFilterRow.appendChild(btn);
    }
  }

  private renderTeamFilters(): void {
    const teamCounts = new Map<string, number>();
    let scopedTotal = 0;
    for (const it of this.cachedReplayItems) {
      if (!this.matchesFilters(it, { ignoreTeams: true, ignoreOutcome: true, ignoreMap: true })) {
        continue;
      }
      scopedTotal++;
      const seen = new Set<string>();
      for (const t of it.teams) {
        if (!t?.id || seen.has(t.id)) continue;
        seen.add(t.id);
        teamCounts.set(t.id, (teamCounts.get(t.id) ?? 0) + 1);
      }
    }
    for (const tid of this.selectedTeams) {
      if (!teamCounts.has(tid)) teamCounts.set(tid, 0);
    }
    const teams = Array.from(teamCounts.keys()).sort((a, b) =>
      this.teamLabel(a).localeCompare(this.teamLabel(b))
    );

    this.teamFilterRow.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `rm-chip ${this.selectedTeams.length === 0 ? 'active' : ''}`;
    allBtn.innerHTML = `All <span class="rm-chip-count">${scopedTotal}</span>`;
    allBtn.addEventListener('click', () => {
      this.selectedTeams = [];
      this.winnerFilter = 'all';
      this.sideFilter = 'all';
      this.currentPage = 0;
      this.renderLibraryUI();
    });
    this.teamFilterRow.appendChild(allBtn);

    for (const tid of teams) {
      const selIdx = this.selectedTeams.indexOf(tid);
      const btn = document.createElement('button');
      btn.type = 'button';
      const activeClass = selIdx === 0 ? 'active-team-a' : selIdx === 1 ? 'active-team-b' : '';
      btn.className = `rm-chip ${activeClass}`;
      const label = this.teamLabel(tid);
      const subTag = label.toLowerCase() !== tid.toLowerCase() ? ` <span class="rm-chip-id">${escapeHtml(tid)}</span>` : '';
      const slotBadge =
        selIdx === 0
          ? '<span class="rm-slot-dot a">A</span>'
          : selIdx === 1
            ? '<span class="rm-slot-dot b">B</span>'
            : '';
      btn.innerHTML = `${slotBadge}${escapeHtml(label)}${subTag} <span class="rm-chip-count">${teamCounts.get(tid) ?? 0}</span>`;
      btn.addEventListener('click', () => this.toggleTeamSelection(tid));
      this.teamFilterRow.appendChild(btn);
    }
  }

  private renderOutcomeFilters(): void {
    this.outcomeFilterRow.innerHTML = '';

    const addPill = (
      label: string,
      value: string,
      extraClass = ''
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `rm-chip ${extraClass} ${this.winnerFilter === value ? 'active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        this.winnerFilter = value;
        this.currentPage = 0;
        this.renderLibraryUI();
      });
      this.outcomeFilterRow.appendChild(btn);
    };

    if (this.selectedTeams.length === 0) {
      addPill('All', 'all');
      const teams = Array.from(this.teamNamesById.keys()).sort((a, b) =>
        this.teamLabel(a).localeCompare(this.teamLabel(b))
      );
      for (const tid of teams) {
        addPill(`🏆 ${this.teamLabel(tid)} Won`, tid);
      }
      addPill('🤝 Draw', 'draw');
    } else if (this.selectedTeams.length === 1) {
      const t1Name = this.teamLabel(this.selectedTeams[0]);
      addPill('All', 'all');
      addPill(`🏆 ${t1Name} Won`, 'win', 'rm-chip-win');
      addPill(`💀 ${t1Name} Lost`, 'loss', 'rm-chip-loss');
      addPill('🤝 Draw', 'draw');
    } else {
      const t1Name = this.teamLabel(this.selectedTeams[0]);
      const t2Name = this.teamLabel(this.selectedTeams[1]);
      addPill('All', 'all');
      addPill(`🏆 ${t1Name} Won`, 'teamA', 'rm-chip-win');
      addPill(`🏆 ${t2Name} Won`, 'teamB', 'rm-chip-b');
      addPill('🤝 Draw', 'draw');
    }

    // Side toggle when at least 1 team is selected
    if (this.selectedTeams.length >= 1) {
      const sep = document.createElement('span');
      sep.className = 'rm-chip-sep';
      this.outcomeFilterRow.appendChild(sep);

      const t1Name = this.teamLabel(this.selectedTeams[0]);
      const sides: Array<{ id: SideFilter; label: string; cls: string }> = [
        { id: 'all', label: 'Any Side', cls: '' },
        { id: 'red', label: `${t1Name} Red`, cls: 'rm-chip-red' },
        { id: 'blue', label: `${t1Name} Blue`, cls: 'rm-chip-blue' },
      ];
      for (const s of sides) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `rm-chip rm-chip-side ${s.cls} ${this.sideFilter === s.id ? 'active' : ''}`;
        btn.textContent = s.label;
        btn.addEventListener('click', () => {
          this.sideFilter = s.id;
          this.currentPage = 0;
          this.renderLibraryUI();
        });
        this.outcomeFilterRow.appendChild(btn);
      }
    }
  }

  private renderMapFilters(): void {
    const allMaps = new Map<string, string>();
    const contextCounts = new Map<string, number>();
    let contextTotal = 0;

    for (const it of this.cachedReplayItems) {
      const normalizedMapId = normalizeArenaId(it.mapId);
      if (!allMaps.has(normalizedMapId)) allMaps.set(normalizedMapId, it.mapName);
      if (this.matchesFilters(it, { ignoreMap: true })) {
        contextTotal++;
        contextCounts.set(normalizedMapId, (contextCounts.get(normalizedMapId) ?? 0) + 1);
      }
    }

    const mapOrder = ['living-room', 'bedroom', 'kitchen', 'bathroom', 'snow-backyard', 'treehouse'];
    const mapIds = Array.from(allMaps.keys()).sort((a, b) => {
      const ia = mapOrder.indexOf(a);
      const ib = mapOrder.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });

    if (this.activeMapFilter !== 'all' && !allMaps.has(this.activeMapFilter)) {
      this.activeMapFilter = 'all';
    }

    this.mapFilterRow.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `rm-chip ${this.activeMapFilter === 'all' ? 'active' : ''}`;
    allBtn.innerHTML = `All Maps <span class="rm-chip-count">${contextTotal}</span>`;
    allBtn.addEventListener('click', () => {
      this.activeMapFilter = 'all';
      this.currentPage = 0;
      this.renderLibraryUI();
    });
    this.mapFilterRow.appendChild(allBtn);

    for (const m of mapIds) {
      const count = contextCounts.get(m) ?? 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `rm-chip ${this.activeMapFilter === m ? 'active' : ''} ${count === 0 ? 'dim' : ''}`;
      const label = this.shortMapLabel(m, allMaps.get(m) ?? m);
      btn.innerHTML = `${escapeHtml(label)} <span class="rm-chip-count">${count}</span>`;
      btn.addEventListener('click', () => {
        this.activeMapFilter = m;
        this.currentPage = 0;
        this.renderLibraryUI();
      });
      this.mapFilterRow.appendChild(btn);
    }
  }

  private renderSummaryStrip(): void {
    const contextMatches = this.cachedReplayItems.filter((it) =>
      this.matchesFilters(it, { ignoreOutcome: true })
    );

    if (contextMatches.length === 0) {
      this.summaryStripEl.innerHTML = '';
      this.summaryStripEl.classList.add('hidden');
      return;
    }
    this.summaryStripEl.classList.remove('hidden');

    const avgDur =
      contextMatches.reduce((acc, it) => acc + it.durationSec, 0) / contextMatches.length;

    if (this.selectedTeams.length === 2) {
      const [tA, tB] = this.selectedTeams;
      let winsA = 0;
      let winsB = 0;
      let draws = 0;
      for (const it of contextMatches) {
        const w = this.getWinnerId(it);
        if (w === tA) winsA++;
        else if (w === tB) winsB++;
        else draws++;
      }
      const n = contextMatches.length;
      const pctA = (winsA / n) * 100;
      const pctB = (winsB / n) * 100;
      const drawNote = draws > 0 ? ` · ${draws}D` : '';

      this.summaryStripEl.innerHTML = `
        <div class="rm-h2h-bar-wrap">
          <div class="rm-h2h-side a">
            <span class="rm-h2h-name">${escapeHtml(this.teamLabel(tA))}</span>
            <span class="rm-h2h-score">${winsA}W <small>(${pctA.toFixed(1)}%)</small></span>
          </div>
          <div class="rm-h2h-meter-col">
            <div class="rm-h2h-meter">
              <div class="rm-h2h-fill a" style="width:${pctA.toFixed(1)}%"></div>
              <div class="rm-h2h-fill b" style="width:${pctB.toFixed(1)}%"></div>
            </div>
            <div class="rm-h2h-meta">${n} H2H games${drawNote} · Avg ${avgDur.toFixed(1)}s</div>
          </div>
          <div class="rm-h2h-side b">
            <span class="rm-h2h-score"><small>(${pctB.toFixed(1)}%)</small> ${winsB}W</span>
            <span class="rm-h2h-name">${escapeHtml(this.teamLabel(tB))}</span>
          </div>
        </div>
      `;
      return;
    }

    if (this.selectedTeams.length === 1) {
      const t1 = this.selectedTeams[0];
      let wins = 0;
      let losses = 0;
      let draws = 0;
      let hpSum = 0;
      let hpCount = 0;
      for (const it of contextMatches) {
        const w = this.getWinnerId(it);
        if (w === t1) wins++;
        else if (w === null) draws++;
        else losses++;
        const sideIdx = it.teams[0]?.id === t1 ? 0 : 1;
        const st = it.teamStats?.[sideIdx];
        if (st) {
          hpSum += st.remainingHpFraction;
          hpCount++;
        }
      }
      const wr = (wins / contextMatches.length) * 100;
      const avgHp = hpCount > 0 ? Math.round((hpSum / hpCount) * 100) : null;

      this.summaryStripEl.innerHTML = `
        <div class="rm-team-summary">
          <span class="rm-h2h-name">${escapeHtml(this.teamLabel(t1))}</span>
          <span class="rm-summary-stat good">${wins}W</span>
          <span class="rm-summary-sep">-</span>
          <span class="rm-summary-stat bad">${losses}L</span>
          ${draws > 0 ? `<span class="rm-summary-sep">-</span><span class="rm-summary-stat">${draws}D</span>` : ''}
          <span class="rm-summary-pill">${wr.toFixed(1)}% WR</span>
          <span class="rm-summary-muted">Avg ${avgDur.toFixed(1)}s${avgHp !== null ? ` · Avg HP Left ${avgHp}%` : ''}</span>
        </div>
      `;
      return;
    }

    // 0 teams selected: show clickable Quick H2H matchup shortcuts
    const pairMap = new Map<
      string,
      { a: string; b: string; winsA: number; winsB: number; draws: number; total: number }
    >();
    for (const it of contextMatches) {
      const id0 = it.teams[0]?.id;
      const id1 = it.teams[1]?.id;
      if (!id0 || !id1) continue;
      const [a, b] = id0 < id1 ? [id0, id1] : [id1, id0];
      const key = `${a}::${b}`;
      let rec = pairMap.get(key);
      if (!rec) {
        rec = { a, b, winsA: 0, winsB: 0, draws: 0, total: 0 };
        pairMap.set(key, rec);
      }
      rec.total++;
      const w = this.getWinnerId(it);
      if (w === a) rec.winsA++;
      else if (w === b) rec.winsB++;
      else rec.draws++;
    }

    const pairs = Array.from(pairMap.values())
      .sort((x, y) => y.total - x.total)
      .slice(0, 6);

    this.summaryStripEl.innerHTML = '';
    const row = document.createElement('div');
    row.className = 'rm-quick-h2h-row';

    const label = document.createElement('span');
    label.className = 'rm-quick-h2h-label';
    label.textContent = 'QUICK H2H';
    row.appendChild(label);

    for (const p of pairs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rm-quick-h2h-btn';
      const drawTxt = p.draws > 0 ? `-${p.draws}D` : '';
      btn.innerHTML = `
        <span>${escapeHtml(this.teamLabel(p.a))}</span>
        <strong class="rm-quick-h2h-score">${p.winsA}–${p.winsB}${drawTxt}</strong>
        <span>${escapeHtml(this.teamLabel(p.b))}</span>
      `;
      btn.addEventListener('click', () => {
        this.selectedTeams = [p.a, p.b];
        this.winnerFilter = 'all';
        this.sideFilter = 'all';
        this.currentPage = 0;
        this.renderLibraryUI();
      });
      row.appendChild(btn);
    }

    this.summaryStripEl.appendChild(row);
  }

  private renderLibraryRows(): void {
    const filtered = this.filteredReplayItems;
    const total = filtered.length;

    if (total === 0) {
      this.replayListEl.innerHTML =
        this.cachedReplayItems.length === 0
          ? '<div class="rm-empty">No saved replays found in <code>tournament/replays/</code>.<br/>Run <code>npm run tournament:match -- --save-replay</code> or click <b>Open JSON</b>.</div>'
          : '<div class="rm-empty">No matches fit the current filters.<br/>Try clearing a team, map, or cat filter above.</div>';
      this.paginationEl.innerHTML = '';
      return;
    }

    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(this.currentPage, totalPages - 1);
    const startIdx = page * PAGE_SIZE;
    const endIdx = Math.min(total, startIdx + PAGE_SIZE);
    const slice = filtered.slice(startIdx, endIdx);

    this.replayListEl.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const item of slice) {
      const redTeam = item.teams[0];
      const blueTeam = item.teams[1];
      const redName = redTeam?.name ?? 'RED';
      const blueName = blueTeam?.name ?? 'BLUE';
      const redWon = item.winnerTeam === 0;
      const blueWon = item.winnerTeam === 1;
      const isCurrent = item.filename === this.currentReplayFilename;

      const redSt = item.teamStats?.[0];
      const blueSt = item.teamStats?.[1];

      const formatTeamSub = (st?: ReplayTeamStatSummary): string => {
        if (!st) return '';
        if (st.aliveCount === 0) return `0/3 · KO`;
        return `${st.aliveCount}/3 alive · ${Math.round(st.remainingHpFraction * 100)}% HP`;
      };

      const redIcons = (redTeam?.breeds ?? [])
        .map(
          (b) =>
            `<img class="rm-mini-avatar" loading="lazy" src="/models/${b}-portrait.webp" alt="${b}" title="${escapeHtml(this.breedLabel(b))}" />`
        )
        .join('');
      const blueIcons = (blueTeam?.breeds ?? [])
        .map(
          (b) =>
            `<img class="rm-mini-avatar" loading="lazy" src="/models/${b}-portrait.webp" alt="${b}" title="${escapeHtml(this.breedLabel(b))}" />`
        )
        .join('');

      // Highlights
      const tags: string[] = [];
      const winSt = item.winnerTeam !== null ? item.teamStats?.[item.winnerTeam] : undefined;
      const isClutch =
        item.reason === 'timeout' ||
        item.winnerTeam === null ||
        (winSt !== undefined && winSt.aliveCount === 1 && winSt.remainingHpFraction <= 0.22);
      if (isClutch) tags.push('<span class="rm-tag clutch">🔥 Clutch</span>');
      const revives = this.totalRevives(item);
      if (revives > 0) tags.push(`<span class="rm-tag rev">♻ ${revives}</span>`);
      const ults = this.totalUlts(item);
      if (ults >= 6) tags.push(`<span class="rm-tag ult">✨ ${ults}</span>`);

      const cardShortId = shortReplayId(item.filename, item.matchId);
      const stageBadge = formatStageBadge(item, this.activeSeasonFilter === 'all');
      const card = document.createElement('div');
      card.className = `rm-match-card ${isCurrent ? 'current' : ''}`;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.innerHTML = `
        <div class="rm-mc-side red ${redWon ? 'winner' : blueWon ? 'loser' : ''}">
          <div class="rm-mc-team-row">
            <span class="rm-mc-dot red"></span>
            <span class="rm-mc-team-name">${redWon ? '👑 ' : ''}${escapeHtml(redName)}</span>
          </div>
          <div class="rm-mc-avatars">${redIcons}</div>
          ${redSt ? `<div class="rm-mc-stat">${formatTeamSub(redSt)}</div>` : ''}
        </div>

        <div class="rm-mc-center">
          <div class="rm-mc-map-row">
            ${stageBadge ? `<span class="rm-stage-pill" title="${escapeHtml(item.filename)}">${escapeHtml(stageBadge)}</span>` : ''}
            <span class="rm-map-pill">${escapeHtml(this.shortMapLabel(item.mapId, item.mapName))}</span>
            ${cardShortId ? `<span class="rm-mc-id" title="${escapeHtml(item.filename)}">#${escapeHtml(cardShortId)}</span>` : ''}
            ${isCurrent ? '<span class="rm-now-pill">WATCHING</span>' : ''}
          </div>
          <div class="rm-mc-meta">${item.durationSec.toFixed(1)}s · ${escapeHtml(item.reason.toUpperCase())}</div>
          ${tags.length > 0 ? `<div class="rm-mc-tags">${tags.join('')}</div>` : ''}
        </div>

        <div class="rm-mc-side blue ${blueWon ? 'winner' : redWon ? 'loser' : ''}">
          <div class="rm-mc-team-row">
            <span class="rm-mc-team-name">${blueWon ? '👑 ' : ''}${escapeHtml(blueName)}</span>
            <span class="rm-mc-dot blue"></span>
          </div>
          <div class="rm-mc-avatars">${blueIcons}</div>
          ${blueSt ? `<div class="rm-mc-stat">${formatTeamSub(blueSt)}</div>` : ''}
        </div>

        <div class="rm-mc-actions">
          <button class="rm-mc-btn rm-mc-play" data-act="play" type="button" title="Watch immediately in 3D">▶ Play</button>
          <div class="rm-mc-sub-actions">
            <button class="rm-mc-btn rm-mc-bp" data-act="bp" type="button" title="Inspect BP draft first">BP</button>
            <button class="rm-mc-btn rm-mc-copy" data-act="copy" type="button" title="Copy replay filename:\n${escapeHtml(item.filename)}">📋</button>
          </div>
        </div>
      `;

      card.addEventListener('click', (e) => {
        const copyBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act="copy"]');
        if (copyBtn) {
          e.stopPropagation();
          void copyTextToClipboard(item.filename).then((ok) => {
            if (ok) {
              this.flashCopiedButton(copyBtn, '✓');
              this.showToast(`Copied: ${item.filename}`);
            } else {
              window.prompt('Copy replay ID:', item.filename);
            }
          });
          return;
        }
        const bpBtn = (e.target as HTMLElement).closest('[data-act="bp"]');
        if (bpBtn) {
          void this.openReplayItem(item, true, false);
        } else {
          void this.openReplayItem(item, false, true);
        }
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void this.openReplayItem(item, false, true);
        }
      });

      frag.appendChild(card);
    }

    this.replayListEl.appendChild(frag);
    this.renderPagination(startIdx + 1, endIdx, total, page, totalPages);
  }

  private renderPagination(
    from: number,
    to: number,
    total: number,
    page: number,
    totalPages: number
  ): void {
    this.paginationEl.innerHTML = `
      <span class="rm-page-info">Showing <strong>${from}–${to}</strong> of <strong>${total}</strong> matches</span>
      <div class="rm-page-controls">
        <button class="rm-btn rm-page-btn" data-page="first" type="button" ${page <= 0 ? 'disabled' : ''}>«</button>
        <button class="rm-btn rm-page-btn" data-page="prev" type="button" ${page <= 0 ? 'disabled' : ''}>◀ Prev</button>
        <span class="rm-page-num">Page ${page + 1} / ${totalPages}</span>
        <button class="rm-btn rm-page-btn" data-page="next" type="button" ${page >= totalPages - 1 ? 'disabled' : ''}>Next ▶</button>
        <button class="rm-btn rm-page-btn" data-page="last" type="button" ${page >= totalPages - 1 ? 'disabled' : ''}>»</button>
      </div>
    `;

    const scrollContainer = this.replayListEl.parentElement;
    const goTo = (nextPage: number) => {
      this.currentPage = Math.max(0, Math.min(totalPages - 1, nextPage));
      this.renderLibraryRows();
      if (scrollContainer) scrollContainer.scrollTop = 0;
    };

    this.paginationEl.querySelector('[data-page="first"]')?.addEventListener('click', () => goTo(0));
    this.paginationEl.querySelector('[data-page="prev"]')?.addEventListener('click', () => goTo(page - 1));
    this.paginationEl.querySelector('[data-page="next"]')?.addEventListener('click', () => goTo(page + 1));
    this.paginationEl.querySelector('[data-page="last"]')?.addEventListener('click', () => goTo(totalPages - 1));
  }
}
