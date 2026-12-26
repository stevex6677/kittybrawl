import { AiManager } from '../ai';
import { ARENA_MAPS, getArenaVariants, LIVING_OPENING, WALL_THICKNESS } from '../arena';
import { SoundEffects } from '../audio';
import { BREED_STATS, getBreedStats } from '../breedStats';
import { GameEngine } from '../engine';
import {
  aiDifficultyLabel,
  arenaName,
  arenaSizeLabel,
  bootTips,
  controllerTip,
  createLanguageSwitch,
  onLocaleChange,
  skillName,
  t,
  teamName,
} from '../i18n';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { InputManager, MenuPadState } from '../input/inputManager';
import { BREED_ORDER, BREEDS } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { BREED_SKILLS } from '../skills';
import { readStorage, writeStorage } from '../storage';
import {
  AiDifficulty,
  ArenaMap,
  ArenaSize,
  CatBreed,
  DEFAULT_AI_DIFFICULTY,
  InputDeviceSelection,
  KeyboardPresetId,
  MAX_PLAYERS,
  nextAiDifficulty,
  parseAiDifficulty,
  PlayerId,
  TeamId,
} from '../types';
import { bindFullscreenButton, isFullscreenShortcut } from './fullscreen';
import { hintCap, HintMode, MenuNavigator } from './menuNav';
import type { TestModePanel } from './testModePanel';
import type { ReplayModePanel } from './replayModePanel';
import { PauseMenu, saveBreeds } from './pauseMenu';
import { catSpot, catTag, drawSharpPortrait, paintArch, shapeLineup } from './catShelf';
import { el } from './dom';
import { loadPicture } from './loadPicture';
import { getTeamMemberColor, PLAYER_COLORS, TEAM_COLORS } from './players';
import { Tutorial } from './tutorial';

/**
 * Front end: boot / loading → title ("press any button") → main menu → fighter select →
 * choose teams → stage select → VS splash → match → match results. The pause menu is reused
 * (in a reduced "front-end" mode) for Options and Controls. How to Play runs the hands-on
 * `Tutorial` in the arena and ends on its own screen.
 *
 * The game has a single mode: Red vs Blue team brawl.
 *   1. Fighter select — humans only (no AI yet): join, pick a cat, lock in.
 *   2. Choose Teams — every player moves their card ◀ Red / ▶ Blue and confirms; AI cats can be
 *      added to either side at any time (LB / RB, or “+ AI” which fills the smaller side),
 *      up to 5 cats per team.
 *   3. Stage select → VS → match (Red spawns left, Blue right, no friendly fire).
 */

type Screen =
  | 'boot'
  | 'title'
  | 'main'
  | 'select'
  | 'teams'
  | 'stage'
  | 'vs'
  | 'results'
  | 'lessons-done'
  | 'none';
/** Screens driven by the shared focus navigator. */
const NAV_SCREENS: readonly Screen[] = ['main', 'stage', 'results', 'lessons-done'];
type MatchMode = 'random-ft5' | 'specific-single';
type StageStep = 'mode' | 'random-size' | 'specific-map' | 'specific-size';

/** Max cats per side in Team Battle (5 v 5). */
const TEAM_MAX = Math.floor(MAX_PLAYERS / 2);
const TOAST_MS = 1800;
/** How long the menus wait for a controller before offering to connect one by hand. */
const PAIR_HELP_DELAY_MS = 4000;
const PAIR_HELP_SCREENS: readonly Screen[] = ['title', 'main', 'select'];

const CPU_DIFF_STORAGE_KEY = 'kitty_brawl_cpu_difficulty';
const RANDOM = 'random' as const;
type RosterEntry = CatBreed | typeof RANDOM;
const ROSTER: RosterEntry[] = [...BREED_ORDER, RANDOM];

const ASSET_BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const asset = (p: string) => `${ASSET_BASE}${p}`;

const VS_DURATION_MS = 2600;
const RESULTS_DELAY_MS = 3650;

interface SlotState {
  human: boolean;
  /** Player whose controller picks this slot's cat (self for humans, P1 for the CPU). */
  pickedBy: PlayerId;
  cursor: number;
  locked: boolean;
  /** Breed chosen at lock time (resolves Random). */
  breed: CatBreed;
  randomPick: boolean;
  /** True when added via instant `+ CPU` (auto-rolled & ready; skipped by B undo). */
  autoCpu?: boolean;
  /** Team Battle side (null = still on the bench / free-for-all). */
  team: TeamId | null;
  /** Team Battle: the player confirmed their side (AI slots are always ready). */
  teamReady: boolean;
}

export interface FrontEndDeps {
  testPanel: TestModePanel;
  replayPanel: ReplayModePanel;
  engine: GameEngine;
  input: InputManager;
  audio: SoundEffects;
  ai: AiManager;
  render3d: Render3DController;
  menu: PauseMenu;
  openPhoneModal: () => void;
  isPhoneModalOpen: () => boolean;
}

const patchKeys = new WeakMap<HTMLElement, string>();

/** Rebuilds a host's children only when `key` changes, so running animations survive re-renders. */
function patch(host: HTMLElement, key: string, build: () => Node[]): void {
  if (patchKeys.get(host) === key) return;
  patchKeys.set(host, key);
  host.replaceChildren(...build());
}

function setupStepLabels(): [string, string, string] {
  return [t('step.kitty'), t('step.teams'), t('step.stage')];
}

/** Header of the three match-setup screens: title, where you are, and that screen's tools. */
function wallHead(title: string, step: number, tools = ''): string {
  const steps = setupStepLabels().map(
    (name, i) => `<li${i === step ? ' class="on" aria-current="step"' : ''}><b>${i + 1}</b><span>${name}</span></li>`
  );
  return `
      <header class="fe-wall-head">
        <h2>${title}</h2>
        <ol class="fe-steps" aria-label="${t('step.matchSetup')}">${steps.join('')}</ol>
        <div class="fe-wall-tools">${tools}</div>
      </header>`;
}

function syncWallSteps(screen: HTMLElement): void {
  const list = screen.querySelector<HTMLElement>('.fe-steps');
  if (!list) return;
  list.setAttribute('aria-label', t('step.matchSetup'));
  const labels = setupStepLabels();
  list.querySelectorAll<HTMLElement>('li span').forEach((span, i) => {
    if (labels[i]) span.textContent = labels[i];
  });
}

/** Downloads a file into the HTTP cache, reporting 0..1 progress. */
async function fetchWithProgress(url: string, onProgress: (f: number) => void): Promise<void> {
  try {
    const res = await fetch(url);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !total) {
      await res.arrayBuffer();
      onProgress(1);
      return;
    }
    const reader = res.body.getReader();
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      onProgress(Math.min(1, loaded / total));
    }
  } catch {
    // A missing optional asset must never block the game from starting
  }
  onProgress(1);
}

export class FrontEnd {
  private readonly root: HTMLElement;
  private readonly screens = new Map<Screen, HTMLElement>();
  private screen: Screen = 'boot';
  private readonly nav: MenuNavigator;
  public readonly tutorial: Tutorial;
  private hintMode: HintMode = { kind: 'keyboard' };

  private cpuDifficulty: AiDifficulty;
  private matchMode: MatchMode = 'random-ft5';
  private roundsToWin = 5;
  private stageStep: StageStep = 'mode';
  private sizePickerFor: string | null = null;
  private slots: SlotState[] = [];

  /** Raw pad state for the title screen and the per-player fighter select cursors. */
  private padPrev = new Map<number, boolean[]>();
  private readonly waitForNeutral = new Set<number>();
  private padRepeat = new Map<number, { dir: string; next: number }>();
  private keyQueue: KeyboardEvent[] = [];

  private vsTimer = 0;
  private resultsAt = 0;
  private titleReadyAt = 0;
  private leavingTitle = false;
  private tipTimer = 0;
  private menuFocusId: string | null = null;
  private syncingSlots = false;
  /** Default false for a clean beginner-friendly roster; toggled via the Stats button. */
  private showStats = false;
  /** When the menus started seeing no controller (0 = one is connected). */
  private noPadSince = 0;
  private readonly teamSpots = new WeakMap<SlotState, HTMLElement>();
  /** Team lobby: transient hint (“Red team is full”, “Pick a side first”…). */
  private toastTimer = 0;
  private lastResultsWinner: PlayerId | null = null;
  /** Floating unlock pill shown outside title/boot if browser autoplay still blocks Web Audio (e.g. gamepad entry). */
  private soundPill: HTMLButtonElement;

  constructor(private readonly deps: FrontEndDeps) {
    this.root = document.getElementById('fe-root') as HTMLElement;
    this.cpuDifficulty = parseAiDifficulty(readStorage(CPU_DIFF_STORAGE_KEY)) ?? DEFAULT_AI_DIFFICULTY;

    this.nav = new MenuNavigator(deps.input, {
      getScope: () =>
        this.deps.menu.isOpen() ||
        this.deps.isPhoneModalOpen() ||
        !NAV_SCREENS.includes(this.screen)
          ? null
          : (this.screens.get(this.screen) ?? null),
      getHomeTarget: () => null,
      getPageRoot: () => this.screens.get(this.screen) ?? null,
      getScrollContainer: () => null,
      onBack: () => this.back(),
      onCycleTab: () => undefined,
      onHintModeChange: (mode) => {
        this.hintMode = mode;
        this.renderHints();
      },
    });

    this.tutorial = new Tutorial({ ...deps, onFinished: (won) => this.showLessonsDone(won) });

    this.screens.set('boot', this.root.querySelector<HTMLElement>('.fe-boot')!);
    this.buildTitle();
    this.buildMain();
    this.buildSelect();
    this.buildTeams();
    this.buildStage();
    this.buildVs();
    this.buildResults();
    this.buildLessonsDone();

    this.soundPill = el('button', 'fe-sound-pill hidden', t('title.soundHint'));
    this.soundPill.type = 'button';
    this.soundPill.addEventListener('click', () => this.deps.audio.unlock());
    document.body.appendChild(this.soundPill);

    onLocaleChange(() => this.syncLocale());

    window.addEventListener('keydown', this.onKeyDown, true);
    deps.input.onChange(() => {
      if (this.syncingSlots) return;
      if (this.screen === 'select') {
        this.expandSlotsForConnectedPads();
        this.renderSelect();
      }
      if (this.screen === 'teams') this.renderTeams();
      if (this.screen === 'main') this.renderMainFooter();
    });

    document.body.classList.add('fe-active');
    deps.engine.paused = true;
    deps.input.inputBlocked = true;
    void this.boot();
  }

  // ---------------------------------------------------------------------------
  // Public API (GameUI / main loop)
  // ---------------------------------------------------------------------------

  /** True while a front-end screen (not the match) owns the screen. */
  isActive(): boolean {
    return this.screen !== 'none' && this.screen !== 'results';
  }

  /** True when nothing of the 3D scene is visible, so rendering can be skipped. */
  isOpaque(): boolean {
    return ['boot', 'title', 'main', 'select', 'teams', 'stage', 'results', 'lessons-done'].includes(this.screen);
  }

  /** Target wins for the current match (5 in Random Map, 1 in Specific Map). */
  getRoundsToWin(): number {
    return this.roundsToWin;
  }

  /** The match is decided: the KO screen must not start another round. */
  blocksRoundConfirm(): boolean {
    return this.screen === 'results' || this.resultsAt > 0 || this.tutorial.isActive();
  }

  /** Controller + / Start while a front-end screen is showing. */
  onMenuButton(): void {
    this.deps.audio.unlock();
    if (this.screen === 'title') this.advanceFromTitle();
    else if (this.screen === 'select' && this.allLocked()) this.advanceFromSelect();
    else if (this.screen === 'teams' && this.teamsReady()) this.showScreen('stage');
  }

  /** Esc / B: one step back through the flow. */
  back(): void {
    switch (this.screen) {
      case 'main':
        this.showScreen('title');
        break;
      case 'select':
        this.showScreen('main');
        break;
      case 'teams':
        this.showScreen('select');
        break;
      case 'results':
      case 'lessons-done':
        this.quitToMainMenu();
        break;
      case 'stage':
        if (this.stageStep === 'specific-size' && this.sizePickerFor) {
          const id = this.sizePickerFor;
          this.renderSpecificMapPicker();
          this.nav.focus(this.screens.get('stage')!.querySelector(`[data-nav-id="stage-${id}"]`));
        } else if (this.stageStep === 'specific-map') {
          this.renderModeSelect();
          this.nav.focus(this.screens.get('stage')!.querySelector('[data-nav-id="mode-specific"]'));
        } else if (this.stageStep === 'random-size') {
          this.renderModeSelect();
          this.nav.focus(this.screens.get('stage')!.querySelector('[data-nav-id="mode-random"]'));
        } else {
          this.showScreen('teams');
        }
        break;
      default:
        break;
    }
  }

  /** Leaves the match (pause menu "Quit to Main Menu", results screen). */
  quitToMainMenu(): void {
    this.deps.testPanel.clearMatchFinishPreview();
    this.deps.testPanel.setInArena(false);
    const { engine, input, menu, audio } = this.deps;
    if (menu.isOpen()) menu.close();
    this.tutorial.stop();
    audio.setResultsMusic(false);
    this.resultsAt = 0;
    document.body.classList.remove('fe-match-point');
    engine.paused = true;
    engine.setRandomArenaRotation(null);
    engine.resetRound(true);
    input.inputBlocked = true;
    this.showScreen('main');
  }

  /** Public read-only snapshot for pushing live status back to LAN Phone controllers. */
  getPhonePhase(): 'lobby' | 'playing' | 'results' | 'waiting' {
    if (this.screen === 'none') return 'playing';
    if (this.screen === 'select' || this.screen === 'teams' || this.screen === 'stage' || this.screen === 'vs') return 'lobby';
    if (this.screen === 'results') return 'results';
    return 'waiting';
  }

  getLobbyBreedName(pid: PlayerId): string {
    const slot = this.slots[pid];
    if (!slot) return '';
    const entry = slot.locked ? slot.breed : ROSTER[slot.cursor];
    return entry === RANDOM ? t('common.random') : BREEDS[entry].name;
  }

  /** Re-applies localized copy across every front-end screen without disrupting active state. */
  private syncLocale(): void {
    this.soundPill.textContent = t('title.soundHint');
    const boot = this.screens.get('boot');
    if (boot) {
      const tipLbl = boot.querySelector('.fe-boot-tip-label');
      if (tipLbl) tipLbl.textContent = t('boot.tip');
      if (this.screen === 'boot') this.rotateTip(performance.now());
    }
    this.syncTitleCopy();
    this.syncMainCopy();
    this.renderMainFooter();
    this.syncSelectCopy();
    if (this.screen === 'select') this.renderSelect();
    this.syncTeamsCopy();
    if (this.screen === 'teams') this.renderTeams();
    const stage = this.screens.get('stage');
    if (stage) {
      syncWallSteps(stage);
      if (this.screen === 'stage') {
        if (this.stageStep === 'mode') this.renderModeSelect();
        else if (this.stageStep === 'random-size') this.renderRandomSizePicker();
        else if (this.stageStep === 'specific-map') this.renderSpecificMapPicker();
        else if (this.stageStep === 'specific-size' && this.sizePickerFor) {
          const base = ARENA_MAPS.find((m) => m.id === this.sizePickerFor);
          if (base) this.chooseStage(base);
        }
      }
    }
    const vs = this.screens.get('vs');
    if (vs) {
      vs.querySelectorAll<HTMLElement>('.fe-vs-side h2').forEach((h, i) => {
        h.textContent = teamName(i as TeamId);
      });
    }
    this.syncResultsCopy();
    if (this.screen === 'results' && this.lastResultsWinner !== null) {
      this.populateResultsCopy(this.lastResultsWinner);
    }
    this.renderHints();
  }

  resumeNavigation(): void {
    this.nav.resume();
    this.keyQueue = [];
    this.waitForNeutral.clear();
    this.padRepeat.clear();
    this.padPrev.clear();
    for (const pad of this.deps.input.readMenuPads()) {
      this.padPrev.set(pad.index, pad.buttons);
      this.lobbyDirection(pad, true);
    }
  }

  /** Ignore a held stick after changing layers without blocking confirm or back. */
  private lobbyDirection(pad: MenuPadState, entering: boolean) {
    const moved = Math.max(Math.abs(pad.dir.x), Math.abs(pad.dir.y)) >= 0.5;
    if (!moved) this.waitForNeutral.delete(pad.index);
    else if (entering) this.waitForNeutral.add(pad.index);
    return this.waitForNeutral.has(pad.index) ? { x: 0, y: 0 } : pad.dir;
  }

  /** Called every frame from the main loop (after the engine step). */
  update(now = performance.now()): void {
    const { engine } = this.deps;
    this.soundPill.classList.toggle(
      'hidden',
      this.deps.audio.isUnlocked() || this.screen === 'boot' || this.screen === 'title'
    );

    if (this.deps.replayPanel.isActive()) return;
    if (this.tutorial.isActive()) {
      engine.roundsToWin = 1; // the last lesson ends like a match
      this.tutorial.update(now);
      return;
    }
    if (this.screen === 'none') {
      const testEnabled = this.deps.testPanel.isEnabled();
      const testPreview = this.deps.testPanel.isMatchFinishPreviewActive();
      engine.roundsToWin = testEnabled && !testPreview ? 0 : testPreview ? 5 : this.roundsToWin;
      if (testEnabled && !testPreview) {
        if (this.resultsAt) {
          this.resultsAt = 0;
          document.body.classList.remove('fe-match-point');
        }
      } else {
        this.watchForMatchEnd(now);
      }
      return;
    }
    if (this.deps.menu.isOpen() || this.deps.isPhoneModalOpen()) return;

    // Keep the engine frozen behind every front-end screen
    engine.paused = true;
    if (PAIR_HELP_SCREENS.includes(this.screen)) this.updatePairHelp(now);
    if (this.screen === 'title') this.updateTitle(now);
    else if (this.screen === 'select') this.updateSelect(now);
    else if (this.screen === 'teams') this.updateTeams(now);
    else if (this.screen === 'vs') {
      if (now >= this.vsTimer) this.startMatch();
    } else if (this.screen === 'boot') {
      if (now >= this.tipTimer) this.rotateTip(now);
    }
    if (NAV_SCREENS.includes(this.screen)) this.nav.update(now);
  }

  // ---------------------------------------------------------------------------
  // Screen switching
  // ---------------------------------------------------------------------------

  private showScreen(next: Screen): void {
    const prev = this.screen;
    if ((prev === 'results' || prev === 'lessons-done') && next !== prev) {
      this.deps.audio.setResultsMusic(false);
    }
    const focused = this.nav.getFocused();
    if (prev === 'main' && focused) this.menuFocusId = focused.dataset.navId ?? null;
    if (prev === 'boot' || prev === 'title') this.hintMode = this.defaultHintMode();
    this.screen = next;
    for (const [name, node] of this.screens) {
      node.classList.toggle('fe-show', name === next);
    }
    this.root.classList.toggle('hidden', next === 'none');
    document.body.classList.toggle('fe-active', next !== 'none' && next !== 'results');
    document.body.classList.toggle('fe-results', next === 'results');
    this.padPrev.clear();
    this.waitForNeutral.clear();
    this.padRepeat.clear();
    this.keyQueue = [];

    this.nav.setActive(NAV_SCREENS.includes(next));
    if (next === 'main') {
      this.syncingSlots = true;
      try {
        this.deps.input.compactConnectedGamepads();
        this.keepP1OpenForPad();
      } finally {
        this.syncingSlots = false;
      }
      this.renderMainFooter();
      const restore = this.menuFocusId
        ? this.screens.get('main')!.querySelector<HTMLElement>(`[data-nav-id="${this.menuFocusId}"]`)
        : null;
      if (restore) this.nav.focus(restore);
      else this.nav.focusFirstIn(this.screens.get('main')!);
    } else if (next === 'select') {
      // AI slots belong to team selection only. Clear even a former CPU slot
      // that a late-joining human took over before returning to this screen.
      for (let pid = 0; pid < MAX_PLAYERS; pid++) this.deps.ai.setAi(pid, null);
      this.slots = this.slots.filter((slot) => slot.human);
      if (prev === 'results' && this.slots.length > 0) this.reopenTeamLobby();
      else if (prev === 'teams' || prev === 'stage') this.reindexSlots();
      else this.resetSelect();
      this.renderSelect();
    } else if (next === 'teams') {
      this.enterTeams(prev !== 'stage');
    } else if (next === 'stage') {
      this.renderModeSelect();
      const targetId = this.matchMode === 'specific-single' ? 'mode-specific' : 'mode-random';
      const current = this.screens
        .get('stage')!
        .querySelector<HTMLElement>(`[data-nav-id="${targetId}"]`);
      this.nav.focus(current);
    } else if (next === 'title') {
      this.titleReadyAt = performance.now() + 350;
      this.keepP1OpenForPad();
    } else if (next === 'results') {
      this.nav.focusFirstIn(this.screens.get('results')!);
    } else if (next === 'lessons-done') {
      this.nav.focusFirstIn(this.screens.get('lessons-done')!);
    }
    this.renderHints();
  }

  private defaultHintMode(): HintMode {
    const pad = this.deps.input.getConnectedGamepads()[0];
    return pad ? { kind: 'gamepad', pad: pad.profile.kind } : { kind: 'keyboard' };
  }

  private renderHints(): void {
    const m = this.hintMode;
    const move = m.kind === 'gamepad' ? '<span class="gp-cap default">✥</span>' : '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd>';
    const html = `
      <span>${move} ${t('common.move')}</span>
      <span>${hintCap(m, 'confirm')} ${t('common.select')}</span>
      <span>${hintCap(m, 'back')} ${t('common.back')}</span>`;
    this.root.querySelectorAll<HTMLElement>('.fe-hints[data-auto]').forEach((h) => (h.innerHTML = html));
  }

  // ---------------------------------------------------------------------------
  // Boot / loading
  // ---------------------------------------------------------------------------

  private async boot(): Promise<void> {
    if (this.deps.replayPanel.directEntry) {
      const { initialReplayFile, initialReplayTimeSec } = this.deps.replayPanel;
      await this.enterReplayMode(initialReplayFile, initialReplayTimeSec);
      return;
    }
    if (this.deps.testPanel.directEntry) {
      this.deps.testPanel.startSolo();
      await this.deps.render3d.preload(this.deps.engine);
      this.enterArena();
      return;
    }
    const boot = this.screens.get('boot')!;
    const bar = boot.querySelector<HTMLElement>('.fe-boot-bar-fill')!;
    const pct = boot.querySelector<HTMLElement>('.fe-boot-pct')!;
    const status = boot.querySelector<HTMLElement>('.fe-boot-status')!;
    const tipLbl = boot.querySelector<HTMLElement>('.fe-boot-tip-label');
    if (tipLbl) tipLbl.textContent = t('boot.tip');
    status.textContent = t('boot.loading');
    boot.querySelector('.fe-boot-tip')?.classList.remove('hidden');
    const hasPadAtBoot =
      this.deps.input.getConnectedGamepads().length > 0 ||
      this.deps.input.getConnectedPhoneCount() > 0;
    this.rotateTip(performance.now(), !hasPadAtBoot);

    const tasks: { label: () => string; weight: number; progress: number }[] = [];
    const track = (label: () => string, weight: number) => {
      const tEntry = { label, weight, progress: 0 };
      tasks.push(tEntry);
      return (f: number) => {
        tEntry.progress = f;
        const total = tasks.reduce((a, b) => a + b.weight, 0);
        const done = tasks.reduce((a, b) => a + b.weight * b.progress, 0);
        const frac = done / total;
        bar.style.width = `${(frac * 100).toFixed(1)}%`;
        pct.textContent = `${Math.floor(frac * 100)}%`;
        const pending = tasks.find((x) => x.progress < 1);
        status.textContent = pending ? pending.label() : t('boot.ready');
      };
    };

    const started = performance.now();
    const images = [
      'ui/title-keyart.webp',
      'ui/menu-bg.webp',
      'ui/logo.webp',
      'ui/cat-wall.webp',
      'ui/shelf.webp',
      'ui/mystery-box.webp',
      ...ARENA_MAPS.map((m) => `ui/arena-${m.id}.webp`),
      // Only portraits are needed here. The renderer prepares the selected rigs during VS.
      ...BREED_ORDER.map((b) => `models/${b}-portrait.webp`),
    ];
    const work: Promise<void>[] = [];
    const engineProgress = track(() => t('boot.engine'), 6);
    work.push(this.deps.render3d.preload(this.deps.engine).then(() => engineProgress(1)));
    const art = track(() => t('boot.art'), 2);
    let artDone = 0;
    work.push(
      ...images.map((src) =>
        loadPicture(asset(src)).then(() => art(++artDone / images.length))
      )
    );
    work.push(fetchWithProgress(asset('audio/music/menu.mp3'), track(() => t('boot.audio'), 1)));

    await Promise.all(work);
    // Never flash the loading screen; let it read as a deliberate beat
    const minShow = 1400 - (performance.now() - started);
    if (minShow > 0) await new Promise((r) => setTimeout(r, minShow));
    boot.classList.add('fe-boot-done');
    await new Promise((r) => setTimeout(r, 450));
    this.showScreen('title');
  }

  private rotateTip(now: number, preferControllerTip = false): void {
    const tip = this.root.querySelector<HTMLElement>('.fe-boot-tip-text');
    if (!tip) return;
    if (preferControllerTip) {
      tip.innerHTML = controllerTip();
    } else {
      const tips = bootTips();
      const i = Math.floor(Math.random() * tips.length);
      tip.innerHTML = tips[i];
    }
    this.tipTimer = now + 3200;
  }

  // ---------------------------------------------------------------------------
  // Title
  // ---------------------------------------------------------------------------

  private buildTitle(): void {
    const s = el('section', 'fe-screen fe-title');
    s.innerHTML = `
      <div class="fe-art fe-title-art" style="background-image:url('${asset('ui/title-keyart.webp')}')"></div>
      <div class="fe-title-shade"></div>
      <div class="fe-feathers">${'<i></i>'.repeat(10)}</div>
      <img class="fe-title-logo" src="${asset('ui/logo.webp')}" alt="Kitty Brawl" />
      <div class="fe-press"></div>
      <div class="fe-pad-hint"></div>
      <div class="fe-sound-hint hidden"></div>
      <div class="fe-title-foot"><span class="fe-title-tagline"></span><span>v0.2.0</span></div>`;
    const topTools = el('div', 'fe-top-tools');
    const langBtn = createLanguageSwitch({ stopPointerDown: true });
    const fsBtn = el('button', 'fe-fullscreen-btn');
    fsBtn.type = 'button';
    fsBtn.dataset.navSkip = '';
    bindFullscreenButton(fsBtn, { stopPointerDown: true });
    topTools.append(langBtn, fsBtn);
    s.append(topTools, this.createPairHelp());
    s.addEventListener('pointerdown', () => this.advanceFromTitle());
    this.root.appendChild(s);
    this.screens.set('title', s);
    this.syncTitleCopy();
  }

  private syncTitleCopy(): void {
    const s = this.screens.get('title');
    if (!s) return;
    s.querySelector('.fe-press')!.textContent = t('title.pressAny');
    s.querySelector('.fe-pad-hint')!.textContent = t('title.padHint');
    s.querySelector('.fe-sound-hint')!.textContent = t('title.soundHint');
    s.querySelector('.fe-title-tagline')!.textContent = t('title.tagline');
    this.syncPairHelpCopy(s);
  }

  private updateTitle(now: number): void {
    const s = this.screens.get('title')!;
    s.querySelector('.fe-sound-hint')!.classList.toggle('hidden', this.deps.audio.isUnlocked());
    for (const pad of this.deps.input.readMenuPads()) {
      const prev = this.padPrev.get(pad.index);
      this.padPrev.set(pad.index, pad.buttons);
      if (!prev || now < this.titleReadyAt) continue;
      if (pad.buttons.some((b, i) => b && !prev[i])) {
        this.hintMode = { kind: 'gamepad', pad: pad.kind };
        this.advanceFromTitle();
        return;
      }
    }
  }

  private advanceFromTitle(): void {
    if (this.screen !== 'title' || this.leavingTitle || performance.now() < this.titleReadyAt) return;
    this.leavingTitle = true;
    this.deps.audio.unlock();
    this.deps.audio.playStinger('round-start');
    this.screens.get('title')!.classList.add('fe-title-go');
    window.setTimeout(() => {
      this.screens.get('title')!.classList.remove('fe-title-go');
      this.leavingTitle = false;
      this.showScreen('main');
    }, 260);
  }

  // ---------------------------------------------------------------------------
  // Main menu
  // ---------------------------------------------------------------------------

  private buildMain(): void {
    const s = el('section', 'fe-screen fe-main');
    s.innerHTML = `
      <div class="fe-art fe-main-art" style="background-image:url('${asset('ui/menu-bg.webp')}')"></div>
      <div class="fe-main-shade"></div>
      <div class="fe-main-col">
        <img class="fe-main-logo" src="${asset('ui/logo.webp')}" alt="Kitty Brawl" />
        <nav class="fe-main-list"></nav>
        <button type="button" class="fe-pad-banner hidden" data-nav-id="main-pad-banner">
          <span class="fe-pad-banner-copy">
            <b>Best played with a controller</b>
            <small>Plug in a gamepad, or scan a QR code to use your phone as one.</small>
          </span>
          <span class="fe-pad-banner-cta">Show QR</span>
        </button>
      </div>
      <div class="fe-main-foot">
        <div class="fe-devices"></div>
        <div class="fe-hints" data-auto></div>
      </div>`;
    const list = s.querySelector<HTMLElement>('.fe-main-list')!;

    const item = (id: string, onClick: () => void) => {
      const b = el('button', 'fe-main-item');
      b.type = 'button';
      b.dataset.navId = id;
      b.innerHTML = '<b></b><small></small>';
      b.addEventListener('click', onClick);
      list.appendChild(b);
      return b;
    };

    item('main-play', () => this.showScreen('select')).dataset.navDefault = '';
    item('main-tutorial', () => this.startTutorial());
    item('main-options', () => this.openMenuPanel('options'));
    item('main-controls', () => this.openMenuPanel('controls'));

    s.querySelector('.fe-pad-banner')!.addEventListener('click', () => this.deps.openPhoneModal());

    const topTools = el('div', 'fe-top-tools');
    const langBtn = createLanguageSwitch({ navId: 'main-lang' });
    const fsBtn = el('button', 'fe-fullscreen-btn');
    fsBtn.type = 'button';
    fsBtn.dataset.navSkip = '';
    bindFullscreenButton(fsBtn);
    topTools.append(langBtn, fsBtn);
    s.append(topTools, this.createPairHelp());

    this.root.appendChild(s);
    this.screens.set('main', s);
    this.syncMainCopy();
  }

  private syncMainCopy(): void {
    const s = this.screens.get('main');
    if (!s) return;
    const setItem = (id: string, title: string, sub: string) => {
      const btn = s.querySelector<HTMLElement>(`[data-nav-id="${id}"]`);
      if (!btn) return;
      btn.querySelector('b')!.textContent = title;
      btn.querySelector('small')!.textContent = sub;
    };
    setItem('main-play', t('main.play'), t('main.playSub'));
    setItem('main-tutorial', t('main.tutorial'), t('main.tutorialSub'));
    setItem('main-options', t('main.options'), t('main.optionsSub'));
    setItem('main-controls', t('main.controls'), t('main.controlsSub'));
    const banner = s.querySelector('.fe-pad-banner');
    if (banner) {
      banner.querySelector('b')!.textContent = t('main.padBannerTitle');
      banner.querySelector('small')!.textContent = t('main.padBannerSub');
      banner.querySelector('.fe-pad-banner-cta')!.textContent = t('main.padBannerCta');
    }
    this.syncPairHelpCopy(s);
  }

  private renderMainFooter(): void {
    const host = this.screens.get('main')!.querySelector<HTMLElement>('.fe-devices')!;
    host.innerHTML = '';
    const livePads = this.deps.input.getConnectedGamepads();
    const visibleCount = Math.max(2, Math.min(MAX_PLAYERS, livePads.length));
    for (let pid = 0; pid < visibleCount; pid++) {
      const sum = this.deps.input.getPlayerDeviceSummary(pid);
      if (pid >= 2 && sum.kind === 'unassigned') continue;
      const chip = el(
        'span',
        'fe-device-chip' + (sum.kind === 'gamepad' && !sum.connected ? ' offline' : ''),
        `<b style="background:${PLAYER_COLORS[pid]}">P${pid + 1}</b>${renderDeviceSvg(sum.svgKind, 16)}<span></span>`
      );
      chip.querySelector('span')!.textContent = sum.shortLabel;
      host.appendChild(chip);
    }
    const phoneCount = this.deps.input.getConnectedPhoneCount();
    const phoneLabel = phoneCount === 0
      ? t('main.addPhone')
      : phoneCount === 1
        ? t('main.phoneCountOne')
        : t('main.phoneCountMany', { n: phoneCount });
    const qrChip = el('button', 'fe-device-chip fe-phone-chip', `<span>${phoneLabel}</span>`);
    qrChip.dataset.navId = 'main-phone-chip';
    qrChip.type = 'button';
    qrChip.addEventListener('click', () => this.deps.openPhoneModal());
    host.appendChild(qrChip);

    const banner = this.screens.get('main')!.querySelector<HTMLElement>('.fe-pad-banner');
    if (banner) {
      const noPadOrPhone = livePads.length === 0 && phoneCount === 0;
      const wasFocused = banner.classList.contains('nav-focus');
      banner.classList.toggle('hidden', !noPadOrPhone);
      if (!noPadOrPhone && wasFocused) {
        const playBtn = this.screens.get('main')!.querySelector<HTMLElement>('[data-nav-id="main-play"]');
        if (playBtn) this.nav.focus(playBtn);
      }
    }
  }

  private openMenuPanel(tab: 'options' | 'controls'): void {
    this.menuFocusId = this.nav.getFocused()?.dataset.navId ?? null;
    this.nav.setActive(false);
    this.deps.menu.openAsPanel(tab, () => {
      this.deps.input.inputBlocked = true;
      this.showScreen(this.screen === 'none' ? 'main' : this.screen);
    });
  }

  // ---------------------------------------------------------------------------
  // Fighter select (each player drives their own cursor)
  // ---------------------------------------------------------------------------

  private isSlotOccupyingBoard(slotIdx: number): boolean {
    const slot = this.slots[slotIdx];
    if (!slot) return false;
    return slot.locked || this.activeSlotFor(slot.pickedBy) === slotIdx;
  }

  private lockedOwnerOf(breed: CatBreed, excludePid?: PlayerId): PlayerId | null {
    for (let i = 0; i < this.slots.length; i++) {
      if (i === excludePid) continue;
      if (this.slots[i].locked && this.slots[i].breed === breed) return i as PlayerId;
    }
    return null;
  }

  /** Returns the player/CPU slot currently claiming this breed (either locked or active cursor). */
  private occupiedOwnerOf(breed: CatBreed, excludePid?: PlayerId): PlayerId | null {
    for (let i = 0; i < this.slots.length; i++) {
      if (i === excludePid) continue;
      if (!this.isSlotOccupyingBoard(i)) continue;
      const slot = this.slots[i];
      const claimed = slot.locked ? slot.breed : ROSTER[slot.cursor];
      if (claimed === breed) return i as PlayerId;
    }
    return null;
  }

  private isEntryTaken(idx: number, excludePid?: PlayerId): boolean {
    const entry = ROSTER[idx];
    if (!entry || entry === RANDOM) return false;
    return this.occupiedOwnerOf(entry, excludePid) !== null;
  }

  /** Ensures no two players/CPUs occupy the same cat card (locked or unlocked cursor). */
  private resolveCursorCollisions(): void {
    const claimed = new Set<CatBreed>();
    for (const s of this.slots) {
      if (s.locked) claimed.add(s.breed);
    }
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.locked || !this.isSlotOccupyingBoard(i)) continue;
      const entry = ROSTER[s.cursor];
      if (entry !== RANDOM && claimed.has(entry)) {
        s.cursor = this.nextAvailableCursor(s.cursor, 1, i as PlayerId);
      }
      const resolved = ROSTER[s.cursor];
      if (resolved !== RANDOM) claimed.add(resolved);
    }
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.locked || this.isSlotOccupyingBoard(i)) continue;
      const entry = ROSTER[s.cursor];
      if (entry !== RANDOM && claimed.has(entry)) {
        const free = BREED_ORDER.find((b) => !claimed.has(b));
        if (free) s.cursor = Math.max(0, ROSTER.indexOf(free));
      }
      const resolved = ROSTER[s.cursor];
      if (resolved !== RANDOM) claimed.add(resolved);
    }
  }

  private firstAvailableBreed(excludePid?: PlayerId): CatBreed {
    const used = new Set<CatBreed>();
    this.slots.forEach((s, i) => {
      if (i === excludePid) return;
      if (s.locked) used.add(s.breed);
      else {
        const entry = ROSTER[s.cursor];
        if (entry !== RANDOM) used.add(entry);
      }
    });
    return (
      BREED_ORDER.find((b) => !used.has(b)) ??
      BREED_ORDER.find((b) => this.lockedOwnerOf(b, excludePid) === null) ??
      BREED_ORDER[0]
    );
  }

  private nextAvailableCursor(startIdx: number, step: 1 | -1, excludePid?: PlayerId): number {
    const n = ROSTER.length;
    for (let i = 1; i <= n; i++) {
      const idx = (startIdx + step * i + n) % n;
      if (!this.isEntryTaken(idx, excludePid)) return idx;
    }
    return startIdx;
  }

  private createSlot(pid: PlayerId, human: boolean): SlotState {
    const preferred = this.deps.engine.breeds[pid] ?? BREED_ORDER[pid % BREED_ORDER.length];
    const preferredTaken = this.slots.some(
      (s) => (s.locked && s.breed === preferred) || (!s.locked && ROSTER[s.cursor] === preferred)
    );
    const breed = preferredTaken ? this.firstAvailableBreed() : preferred;
    return {
      human,
      pickedBy: human ? pid : 0,
      cursor: Math.max(0, ROSTER.indexOf(breed)),
      locked: false,
      breed,
      randomPick: false,
      team: null,
      teamReady: false,
    };
  }

  private toggleCpuDifficulty(): void {
    this.cpuDifficulty = nextAiDifficulty(this.cpuDifficulty);
    writeStorage(CPU_DIFF_STORAGE_KEY, this.cpuDifficulty);
    // Update every active CPU slot's live AI difficulty
    this.slots.forEach((slot, pid) => {
      if (!slot.human) this.deps.ai.setAi(pid as PlayerId, this.cpuDifficulty);
    });
    if (this.screen === 'select') this.renderSelect();
    if (this.screen === 'teams') this.renderTeams();
  }

  private humanCount(): number {
    return this.slots.filter((s) => s.human).length;
  }

  private lobbyPads = new Set<number>();

  private resetSelect(): void {
    this.slots = [];
    this.lobbyPads.clear();
    this.expandSlotsForConnectedPads();
    if (!this.slots.length) {
      const device = this.deps.input.getPlayerDevice(0);
      this.addHumanSlot(device.kind === 'keyboard' ? device : { kind: 'keyboard', preset: 'wasd' });
      this.keepP1OpenForPad();
    }
  }

  /** While P1 is on the keyboard for lack of a controller, the first one to connect becomes P1. */
  private keepP1OpenForPad(): void {
    const { input } = this.deps;
    if (input.getPlayerDevice(0).kind !== 'keyboard' || input.getConnectedGamepads().length > 0) return;
    // Forget which player an absent controller was last time, or it would come back as P2
    for (let pid = 1; pid < MAX_PLAYERS; pid++) {
      if (input.getPlayerDevice(pid).kind !== 'gamepad') continue;
      input.assignDevice(pid, { kind: 'unassigned' }, { persist: false });
    }
    this.setKeyboardInUse(0, false);
  }

  /** With no controller, P1 starts on the keyboard as a stand-in: the first controller takes it over until P1 locks a cat with it. */
  private setKeyboardInUse(pid: PlayerId, inUse: boolean): void {
    const { input } = this.deps;
    const device = input.getPlayerDevice(pid);
    if (device.kind === 'keyboard') input.assignDevice(pid, device, { pinKeyboard: inUse, persist: false });
  }

  // Only auto-join on connection. A removed pad can stay plugged in until it rejoins.
  private expandSlotsForConnectedPads(): void {
    const pads = this.deps.input.getConnectedGamepads();
    const previous = this.lobbyPads;
    this.lobbyPads = new Set(pads.map((pad) => pad.index));
    for (const pad of pads) {
      if (previous.has(pad.index) || this.humanOwnerOfPad(pad.index) !== null) continue;
      this.joinPad(pad.index, false);
    }
  }

  private addPlayer(): void {
    if (this.slots.length >= MAX_PLAYERS) return;
    const { input } = this.deps;
    const spare = input.getConnectedGamepads().find((pad) => this.humanOwnerOfPad(pad.index) === null);
    if (spare) {
      this.addHumanSlot({ kind: 'gamepad', gamepadIndex: spare.index });
    } else {
      const preset = (['wasd', 'arrows'] as const).find((preset) => {
        const owner = input.getDeviceOwner({ kind: 'keyboard', preset });
        return owner === null || !this.slots[owner]?.human;
      });
      if (!preset) {
        this.deps.openPhoneModal();
        return;
      }
      this.addHumanSlot({ kind: 'keyboard', preset });
    }
    this.renderSelect();
  }

  private reindexSlots(): void {
    this.slots.forEach((s, idx) => {
      s.pickedBy = s.human ? (idx as PlayerId) : 0;
    });
    this.resolveCursorCollisions();
    this.syncSlotCount();
  }

  /** Inserts a new human slot right after existing humans (keeps P1..Ph before CPUs). */
  private addHumanSlot(device: InputDeviceSelection, rumble = true): PlayerId | null {
    if (this.slots.length >= MAX_PLAYERS) return null;
    const insertIdx = this.humanCount() as PlayerId;
    const next = this.createSlot(insertIdx, true);
    this.slots.splice(insertIdx, 0, next);
    this.syncingSlots = true;
    try {
      this.deps.input.assignDevice(insertIdx, device, { rumble });
    } finally {
      this.syncingSlots = false;
    }
    this.reindexSlots();
    return insertIdx;
  }

  /** Removes the last human player (down to 1P). */
  private removeHumanSlot(): void {
    const humans = this.humanCount();
    if (humans <= 1) return;
    const idx = humans - 1; // Human slots always precede CPUs.
    this.slots.splice(idx, 1);
    this.reindexSlots();
    this.renderSelect();
  }

  /** Appends an auto-ready CPU slot without re-rendering (internal helper). */
  private pushAutoCpuSlot(team: TeamId | null = null): boolean {
    if (this.slots.length >= MAX_PLAYERS) return false;
    const pool = BREED_ORDER.filter((b) => this.lockedOwnerOf(b) === null);
    if (pool.length === 0) return false;
    const unhovered = pool.filter((b) => this.occupiedOwnerOf(b) === null);
    const choices = unhovered.length > 0 ? unhovered : pool;
    const breed = choices[Math.floor(Math.random() * choices.length)];
    const cursor = Math.max(0, ROSTER.indexOf(breed));
    const pid = this.slots.length as PlayerId;

    this.slots.push({
      human: false,
      pickedBy: 0,
      cursor,
      locked: true,
      breed,
      randomPick: true,
      autoCpu: true,
      team,
      teamReady: true,
    });
    this.deps.engine.setBreed(pid, breed);
    this.deps.ai.setAi(pid, this.cpuDifficulty);

    this.resolveCursorCollisions();
    return true;
  }

  private syncSlotCount(): void {
    const count = Math.max(2, Math.min(MAX_PLAYERS, this.slots.length));
    this.syncingSlots = true;
    try {
      this.deps.input.setActiveSlotCount(count);
    } finally {
      this.syncingSlots = false;
    }
  }

  private applySlotsToEngine(): void {
    const { engine, ai, input } = this.deps;
    const count = Math.max(2, Math.min(MAX_PLAYERS, this.slots.length));
    input.setActiveSlotCount(count);
    engine.setTeams(this.slots.map((s) => s.team));
    const assigned = new Set<CatBreed>();
    for (let pid = 0; pid < count; pid++) {
      const slot = this.slots[pid];
      if (assigned.has(slot.breed)) {
        slot.breed = BREED_ORDER.find((b) => !assigned.has(b)) ?? slot.breed;
      }
      assigned.add(slot.breed);
      engine.setBreed(pid, slot.breed);
      ai.setAi(pid, slot.human ? null : this.cpuDifficulty);
    }
    for (let pid = count; pid < MAX_PLAYERS; pid++) {
      ai.setAi(pid, null);
    }
    engine.setPlayerCount(count, true);
    ai.syncToEngine();
  }

  private allLocked(): boolean {
    return this.slots.length > 0 && this.slots.every((s) => s.locked);
  }

  /** The slot a player's controller currently picks for (own first, then the CPU it manages). */
  private activeSlotFor(pid: PlayerId): number | null {
    const owned = this.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.pickedBy === pid)
      .sort((a, b) => Number(!a.s.human) - Number(!b.s.human));
    const open = owned.find(({ s }) => !s.locked);
    return open ? open.i : null;
  }

  /** The cat wall: every kitty sits on its own shelf, and players hang their tag on the one they want. */
  private buildSelect(): void {
    const s = el('section', 'fe-screen fe-wall');
    s.innerHTML = `${wallHead(
      t('select.title'),
      0,
      `<button type="button" class="fe-wall-btn" data-action="remove-human"></button>
          <button type="button" class="fe-wall-btn" data-action="add-human"></button>
          <button type="button" class="fe-wall-btn" data-action="toggle-stats" aria-pressed="false"></button>
          <button type="button" class="fe-wall-btn" data-action="phone-qr"></button>`
    )}
      <div class="fe-roster"></div>
      <footer class="fe-wall-foot">
        <div class="fe-hints"></div>
        <div class="fe-wall-notes"></div>
        <button type="button" class="fe-go"></button>
      </footer>`;
    s.querySelector('.fe-go')!.addEventListener('click', () => {
      if (this.allLocked()) this.advanceFromSelect();
    });
    s.querySelector('.fe-go')!.before(this.createPairHelp());
    s.querySelector('[data-action="add-human"]')!.addEventListener('click', () => this.addPlayer());
    s.querySelector('[data-action="remove-human"]')!.addEventListener('click', () => this.removeHumanSlot());
    s.querySelector('[data-action="toggle-stats"]')!.addEventListener('click', () => {
      this.showStats = !this.showStats;
      this.renderSelect();
    });
    s.querySelector('[data-action="phone-qr"]')!.addEventListener('click', () => this.deps.openPhoneModal());

    const roster = s.querySelector<HTMLElement>('.fe-roster')!;
    ROSTER.forEach((entry, idx) => {
      const card = el('button', 'fe-cat' + (entry === RANDOM ? ' random' : ''));
      card.type = 'button';
      card.append(el('span', 'fe-cat-arch'));
      if (entry === RANDOM) {
        const box = el('img', 'fe-cat-img');
        box.src = asset('ui/mystery-box.webp');
        box.alt = '';
        card.append(box);
      } else {
        const cv = el('canvas', 'fe-cat-img');
        cv.width = 260;
        cv.height = 350;
        card.append(cv, el('span', 'fe-cat-stats'));
      }
      const shelf = el('span', 'fe-cat-shelf');
      shelf.append(el('span', 'fe-cat-name', entry === RANDOM ? t('common.random') : BREEDS[entry].name));
      card.append(shelf, el('span', 'fe-cat-tags'));
      card.addEventListener('click', () => this.clickRoster(idx));
      roster.appendChild(card);
    });

    this.root.appendChild(s);
    this.screens.set('select', s);
    this.syncSelectCopy();
    // Drawn once the canvases are in the page: portraits still loading redraw themselves
    ROSTER.forEach((entry, idx) => {
      if (entry === RANDOM) return;
      const cv = roster.children[idx].querySelector('canvas')!;
      drawSharpPortrait(cv, entry, '#ffd166', '#ffffff', idx * 0.7);
    });
  }

  private syncSelectCopy(): void {
    const s = this.screens.get('select');
    if (!s) return;
    s.querySelector('.fe-wall-head h2')!.textContent = t('select.title');
    syncWallSteps(s);
    const randomName = s.querySelector('.fe-cat.random .fe-cat-name');
    if (randomName) randomName.textContent = t('common.random');
    this.syncPairHelpCopy(s);
  }

  private createPairHelp(): HTMLButtonElement {
    const b = el('button', 'fe-pair-help');
    b.type = 'button';
    // The browser only opens its picker for a real click or key, not for a phone's button
    b.dataset.navSkip = '';
    // A press anywhere else on the title page starts the game
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', () => {
      this.deps.audio.unlock();
      void this.deps.input.pairSwitchController();
    });
    return b;
  }

  private syncPairHelpCopy(screen: HTMLElement): void {
    screen.querySelector('.fe-pair-help')!.innerHTML =
      `${renderDeviceSvg('switch-pro', 30)}<span>${t('padHelp.title')}</span><b>${t('padHelp.connect')}</b>`;
  }

  /**
   * The browser can miss a controller that is on (a Joy-Con in its simple report mode, clones),
   * and the page cannot tell that from having none. So with no controller in sight for a while,
   * offer the browser's device picker, which only opens from a click.
   */
  private updatePairHelp(now: number): void {
    const hasPad = this.deps.input.readMenuPads().some((pad) => pad.kind !== 'phone');
    if (hasPad) this.noPadSince = 0;
    else if (!this.noPadSince) this.noPadSince = now;
    const show = !hasPad && this.deps.input.isWebHidSupported() && now - this.noPadSince >= PAIR_HELP_DELAY_MS;
    this.screens.get(this.screen)!.classList.toggle('fe-pair-on', show);
  }

  private renderSelect(): void {
    const s = this.screens.get('select')!;
    const { input } = this.deps;
    const mode = this.hintMode;
    const onPad = mode.kind === 'gamepad';
    const total = this.slots.length;
    const lockedCount = this.slots.filter((slot) => slot.locked).length;
    const ready = this.allLocked();
    const phoneCount = input.getConnectedPhoneCount();
    const hasControllerOrPhone = input.getConnectedGamepads().length > 0 || phoneCount > 0;

    const statsBtn = s.querySelector<HTMLButtonElement>('[data-action="toggle-stats"]')!;
    statsBtn.classList.toggle('active', this.showStats);
    statsBtn.setAttribute('aria-pressed', String(this.showStats));
    statsBtn.innerHTML = `${onPad ? hintCap(mode, 'lb') : '<kbd>Tab</kbd>'} ${t('select.stats')}`;
    const phoneBtn = s.querySelector<HTMLButtonElement>('[data-action="phone-qr"]')!;
    phoneBtn.classList.toggle('nudge', !hasControllerOrPhone);
    phoneBtn.innerHTML = `${onPad ? hintCap(mode, 'rb') : '<kbd>P</kbd>'} ${
      hasControllerOrPhone
        ? `${t('select.phones')}${phoneCount ? ` (${phoneCount})` : ''}`
        : `<span><span class="wide">${t('select.noGamepadPrefix')}</span>${t('select.usePhone')}</span>`
    }`;

    this.renderRoster(s.querySelector<HTMLElement>('.fe-roster')!);

    const humans = this.humanCount();
    const addBtn = s.querySelector<HTMLButtonElement>('[data-action="add-human"]')!;
    addBtn.innerHTML = `${hintCap(mode, 'addCpu')} ${onPad ? '+ ' : ''}${t('select.player')}`;
    addBtn.classList.toggle('hidden', total >= MAX_PLAYERS);
    const removeBtn = s.querySelector<HTMLButtonElement>('[data-action="remove-human"]')!;
    removeBtn.innerHTML = `${hintCap(mode, 'removeCpu')} ${onPad ? '− ' : ''}P${humans}`;
    removeBtn.title = t('select.removePlayer', { n: humans });
    removeBtn.classList.toggle('hidden', humans <= 1);
    const go = s.querySelector<HTMLButtonElement>('.fe-go')!;
    go.disabled = !ready;
    go.classList.toggle('ready', ready);
    go.innerHTML = ready
      ? `<b>${t('select.chooseTeams')}</b>${hintCap(mode, 'confirm')}`
      : total === 1
        ? t('select.title')
        : t('select.readyCount', { locked: lockedCount, total });

    const firstDevice = input.getPlayerDeviceSummary(0);
    const move = onPad
      ? '<span class="gp-cap default">✥</span>'
      : firstDevice.preset === 'arrows'
        ? '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd>'
        : '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>';
    s.querySelector('.fe-wall-foot .fe-hints')!.innerHTML = `
      <span>${move} ${t('common.move')}</span>
      <span>${hintCap(mode, 'confirm')} ${t('select.lockIn')}</span>
      <span>${hintCap(mode, 'back')} ${t('select.undoBack')}</span>`;
    s.querySelector('.fe-wall-notes')!.innerHTML =
      `<span>${t('select.noteJoin')}</span><span>${t('select.noteAiNext')}</span>`;
  }

  /** Updates the shelves in place: who is looking at (or has locked) which cat, plus the stat cards. */
  private renderRoster(roster: HTMLElement): void {
    roster.classList.toggle('show-stats', this.showStats);
    // Keyboard players need to know which keys are theirs; pad players just wiggle the stick
    const keysOf = (pid: PlayerId): string => {
      const device = this.deps.input.getPlayerDeviceSummary(pid);
      return device.kind === 'keyboard' ? device.shortLabel : '';
    };
    ROSTER.forEach((entry, idx) => {
      const card = roster.children[idx] as HTMLElement;
      const here: { slot: SlotState; pid: PlayerId }[] = [];
      this.slots.forEach((slot, pid) => {
        const picking = !slot.locked && this.activeSlotFor(slot.pickedBy) === pid;
        if (slot.cursor === idx && (picking || slot.locked)) here.push({ slot, pid });
      });
      const locked = here.length > 0 && here.every(({ slot }) => slot.locked);
      card.classList.toggle('picked', here.length > 0);
      card.classList.toggle('ready', locked);
      if (locked && entry !== RANDOM) card.setAttribute('aria-disabled', 'true');
      else card.removeAttribute('aria-disabled');
      if (here.length > 0) {
        // Several players can wait on Random together: split its arch into their colors
        paintArch(card, here.map(({ pid }) => PLAYER_COLORS[pid]));
      }

      patch(
        card.querySelector<HTMLElement>('.fe-cat-tags')!,
        here.map(({ slot, pid }) => `${pid}${slot.human}${slot.locked}${keysOf(pid)}`).join('|') + here.length,
        () =>
          here.map(({ slot, pid }) => {
            const who = `${slot.human ? 'P' : 'C'}${pid + 1}`;
            const tag = el('span', 'fe-tag' + (slot.locked ? ' locked' : ''), who);
            if (slot.locked) tag.append(slot.randomPick ? ' 🎲 ✓' : ' ✓');
            else if (here.length === 1 && keysOf(pid)) tag.append(el('small', undefined, keysOf(pid)));
            tag.style.setProperty('--pc', PLAYER_COLORS[pid]);
            if (slot.locked) {
              tag.title = t('select.tagReadyTitle', { who });
              tag.addEventListener('click', (e) => {
                e.stopPropagation();
                this.reopenSlot(slot);
              });
            }
            return tag;
          })
      );

      if (entry !== RANDOM && this.showStats) {
        const html = this.statsHtml(entry);
        patch(card.querySelector<HTMLElement>('.fe-cat-stats')!, html, () => [
          document.createRange().createContextualFragment(html),
        ]);
      }
    });
  }

  private statsHtml(breed: CatBreed): string {
    const profile = BREED_STATS[breed];
    const stats = getBreedStats(breed, this.deps.engine.config);
    const rows: { key: string; label: string; val: number; mult: number; min: number; max: number }[] = [
      { key: 'hp', label: t('select.statHp'), val: stats.maxHp, mult: profile.hpMult, min: 0.8, max: 1.3 },
      { key: 'en', label: t('select.statEn'), val: stats.maxEnergy, mult: profile.energyMult, min: 0.85, max: 1.3 },
      { key: 'atk', label: t('select.statAtk'), val: Math.round(stats.meleeDamage), mult: profile.meleeMult, min: 0.78, max: 1.28 },
      { key: 'spr', label: t('select.statSpr'), val: Math.round(stats.springDamage), mult: profile.springMult, min: 0.82, max: 1.32 },
      { key: 'spd', label: t('select.statSpd'), val: stats.maxSpeed, mult: profile.speedMult, min: 0.84, max: 1.16 },
    ];
    const skill = BREED_SKILLS[breed];
    const bars = rows
      .map((r) => {
        const tVal = Math.max(0, Math.min(1, (r.mult - r.min) / (r.max - r.min)));
        const tier = r.mult >= 1.06 ? ' high' : r.mult <= 0.94 ? ' low' : '';
        return (
          `<span class="fe-stat fe-stat-${r.key}${tier}"><span>${r.label}</span>` +
          `<i><i style="width:${Math.round(24 + tVal * 76)}%"></i></i><b>${r.val}</b></span>`
        );
      })
      .join('');
    return bars + (skill ? `<span class="fe-stat-skill">${skillName(skill)}</span>` : '');
  }

  /** Mouse: clicking a locked tag lets that player choose again. */
  private reopenSlot(slot: SlotState): void {
    slot.locked = false;
    slot.randomPick = false;
    slot.autoCpu = false;
    slot.cursor = Math.max(0, ROSTER.indexOf(slot.breed));
    this.resolveCursorCollisions();
    this.renderSelect();
  }

  private moveCursor(pid: PlayerId, dir: 'left' | 'right' | 'up' | 'down'): void {
    const slotIdx = this.activeSlotFor(pid);
    if (slotIdx === null) return;
    const slot = this.slots[slotIdx];
    let next = slot.cursor;

    if (dir === 'left') {
      next = this.nextAvailableCursor(slot.cursor, -1, slotIdx);
    } else if (dir === 'right') {
      next = this.nextAvailableCursor(slot.cursor, 1, slotIdx);
    } else if (dir === 'up' || dir === 'down') {
      const rows = this.rosterVisualRows();
      const curRowIdx = rows.findIndex((r) => r.some((c) => c.idx === slot.cursor));
      const targetRowIdx = curRowIdx + (dir === 'down' ? 1 : -1);
      if (curRowIdx >= 0 && targetRowIdx >= 0 && targetRowIdx < rows.length) {
        const curCard = rows[curRowIdx].find((c) => c.idx === slot.cursor)!;
        const ranked = [...rows[targetRowIdx]].sort(
          (a, b) => Math.abs(a.cx - curCard.cx) - Math.abs(b.cx - curCard.cx) || a.idx - b.idx
        );
        const found = ranked.find((c) => !this.isEntryTaken(c.idx, slotIdx));
        if (found) next = found.idx;
      }
    }

    if (next === slot.cursor) return;
    slot.cursor = next;
    this.renderSelect();
  }

  /** Groups rendered roster cards into visual rows with horizontal centers (supports staggered 6-5 and 4-3-4). */
  private rosterVisualRows(): { idx: number; cx: number }[][] {
    const cards = Array.from(
      this.screens.get('select')!.querySelectorAll<HTMLElement>('.fe-cat')
    );
    const rows: { top: number; items: { idx: number; cx: number }[] }[] = [];
    cards.forEach((card, idx) => {
      const top = card.offsetTop;
      const cx = card.offsetLeft + card.offsetWidth * 0.5;
      const row = rows.find((r) => Math.abs(r.top - top) < 16);
      if (row) row.items.push({ idx, cx });
      else rows.push({ top, items: [{ idx, cx }] });
    });
    rows.sort((a, b) => a.top - b.top);
    return rows.map((r) => r.items);
  }

  private lockIn(pid: PlayerId): void {
    if (this.allLocked()) {
      this.advanceFromSelect();
      return;
    }
    const slotIdx = this.activeSlotFor(pid);
    if (slotIdx === null) return;
    const slot = this.slots[slotIdx];
    const entry = ROSTER[slot.cursor];

    if (entry !== RANDOM && this.occupiedOwnerOf(entry, slotIdx) !== null) {
      slot.cursor = this.nextAvailableCursor(slot.cursor, 1, slotIdx);
      this.renderSelect();
      return;
    }

    slot.randomPick = entry === RANDOM;
    if (entry === RANDOM) {
      const unoccupied = BREED_ORDER.filter((b) => this.occupiedOwnerOf(b, slotIdx) === null);
      const unlocked = BREED_ORDER.filter((b) => this.lockedOwnerOf(b, slotIdx) === null);
      const pool = unoccupied.length > 0 ? unoccupied : unlocked;
      const picked =
        pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : BREED_ORDER[0];
      slot.breed = picked;
      slot.cursor = Math.max(0, ROSTER.indexOf(picked));
    } else {
      slot.breed = entry;
    }
    slot.locked = true;
    if (slot.human) this.setKeyboardInUse(slotIdx as PlayerId, true);

    this.resolveCursorCollisions();

    this.deps.engine.setBreed(slotIdx as PlayerId, slot.breed);
    saveBreeds(this.deps.engine);
    this.renderSelect();
  }

  private unlock(pid: PlayerId): void {
    // Undo the most recent manual pick this player made (skip auto-rolled +CPU slots)
    const owned = this.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.pickedBy === pid && s.locked && !s.autoCpu)
      .sort((a, b) => Number(a.s.human) - Number(b.s.human));
    if (owned.length === 0) {
      this.back();
      return;
    }
    owned[0].s.locked = false;
    owned[0].s.randomPick = false;
    if (pid === 0 && this.humanCount() === 1) this.setKeyboardInUse(0, false);
    owned[0].s.cursor = Math.max(0, ROSTER.indexOf(owned[0].s.breed));
    this.resolveCursorCollisions();
    this.renderSelect();
  }

  private clickRoster(idx: number): void {
    const entry = ROSTER[idx];
    if (!entry) return;
    if (entry !== RANDOM && this.lockedOwnerOf(entry) !== null) return;

    // Clicking a cat card currently hovered by an unlocked player locks that player in
    if (entry !== RANDOM) {
      const hoveringPid = this.occupiedOwnerOf(entry);
      if (hoveringPid !== null) {
        const slot = this.slots[hoveringPid];
        if (slot && !slot.locked) {
          this.lockIn(slot.pickedBy);
        }
        return;
      }
    }

    // Mouse: picks this unoccupied cat (or Random) for the first player that still has an open slot
    for (let pid = 0; pid < this.slots.length; pid++) {
      if (!this.slots[pid].human) continue;
      const slotIdx = this.activeSlotFor(pid);
      if (slotIdx === null) continue;
      if (this.isEntryTaken(idx, slotIdx)) return;
      this.slots[slotIdx].cursor = idx;
      this.lockIn(pid);
      return;
    }
  }

  /** Reclaims an offline slot, inserts a new human, or replaces a CPU if full. */
  private joinPad(gamepadIndex: number, rumble = true): PlayerId | null {
    const device = { kind: 'gamepad', gamepadIndex } as const;
    for (let pid = 0; pid < this.slots.length; pid++) {
      if (!this.slots[pid]?.human) continue;
      const sum = this.deps.input.getPlayerDeviceSummary(pid);
      if (!sum.connected) {
        this.deps.input.assignDevice(pid, device, { rumble });
        return pid;
      }
    }
    if (this.slots.length < MAX_PLAYERS) {
      return this.addHumanSlot(device, rumble);
    }
    // Lobby full (10/10): replace the last CPU with the joining human player
    for (let i = this.slots.length - 1; i >= 0; i--) {
      if (!this.slots[i].human) {
        this.slots.splice(i, 1);
        return this.addHumanSlot(device, rumble);
      }
    }
    return null;
  }

  private humanOwnerOfPad(index: number): PlayerId | null {
    const owner = this.deps.input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: index });
    return owner !== null && this.slots[owner]?.human ? owner : null;
  }

  private updateSelect(now: number): void {
    const { input } = this.deps;

    for (const pad of input.readMenuPads()) {
      const prev = this.padPrev.get(pad.index);
      this.padPrev.set(pad.index, pad.buttons);
      const stick = this.lobbyDirection(pad, !prev);
      if (!prev) continue;
      const edge = (b: number) => Boolean(pad.buttons[b] && !prev[b]);
      const owner = this.humanOwnerOfPad(pad.index);

      if (owner === null) {
        if (edge(pad.nav.confirm) || edge(pad.nav.addCpu)) {
          this.hintMode = { kind: 'gamepad', pad: pad.kind };
          const target = this.joinPad(pad.index);
          if (target !== null) {
            this.renderSelect();
          }
        } else if (edge(pad.nav.back) && this.slots.every((s) => !s.locked || s.autoCpu)) {
          this.back();
          return;
        }
        continue;
      }

      const anyInput =
        Math.max(Math.abs(stick.x), Math.abs(stick.y)) >= 0.5 ||
        edge(pad.nav.confirm) ||
        edge(pad.nav.back) ||
        edge(pad.nav.addCpu) ||
        edge(pad.nav.removeCpu) ||
        edge(4) ||
        edge(5) ||
        edge(6) ||
        edge(7);
      if (anyInput && (this.hintMode.kind !== 'gamepad' || this.hintMode.pad !== pad.kind)) {
        this.hintMode = { kind: 'gamepad', pad: pad.kind };
        this.renderSelect();
      }

      if (edge(5)) {
        this.deps.openPhoneModal();
        return;
      }
      if (edge(4)) {
        this.showStats = !this.showStats;
        this.renderSelect();
        continue;
      }
      if (edge(pad.nav.addCpu) || edge(pad.nav.removeCpu)) {
        if (edge(pad.nav.addCpu)) this.addPlayer();
        else this.removeHumanSlot();
        if (this.deps.isPhoneModalOpen()) return;
        continue;
      }
      if (edge(pad.nav.confirm)) this.lockIn(owner);
      else if (edge(pad.nav.back)) this.unlock(owner);

      if (this.screen !== 'select') return;
      const ax = stick.x;
      const ay = stick.y;
      const dir =
        Math.max(Math.abs(ax), Math.abs(ay)) < 0.5
          ? null
          : Math.abs(ax) > Math.abs(ay)
            ? ax > 0
              ? 'right'
              : 'left'
            : ay > 0
              ? 'down'
              : 'up';
      const rep = this.padRepeat.get(pad.index);
      if (!dir) this.padRepeat.delete(pad.index);
      else if (!rep || rep.dir !== dir) {
        this.padRepeat.set(pad.index, { dir, next: now + 340 });
        this.moveCursor(owner, dir);
      } else if (now >= rep.next) {
        rep.next = now + 110;
        this.moveCursor(owner, dir);
      }
    }

    // Keyboard players: their own preset's movement / jump / dash keys
    const keys = this.keyQueue;
    this.keyQueue = [];
    for (const e of keys) {
      if (e.code === 'Tab') {
        if (!e.repeat) {
          this.showStats = !this.showStats;
          this.renderSelect();
        }
        continue;
      }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        if (!e.repeat) this.addPlayer();
        if (this.deps.isPhoneModalOpen()) return;
        continue;
      }
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        if (!e.repeat) this.removeHumanSlot();
        continue;
      }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (this.allLocked()) this.advanceFromSelect();
        else {
          const kbPlayer = this.slots.findIndex(
            (slot, pid) =>
              slot.human &&
              input.getPlayerDevice(pid).kind === 'keyboard' &&
              this.activeSlotFor(pid) !== null
          );
          if (kbPlayer >= 0) this.lockIn(kbPlayer);
        }
        continue;
      }
      if (e.code === 'Backspace') {
        if (e.repeat) continue;
        // Same as B on a controller: undo the latest keyboard pick, or step back if there is none
        const lockedKb = this.slots
          .map((slot, pid) => (slot.human && slot.locked && input.getPlayerDevice(pid).kind === 'keyboard' ? pid : -1))
          .filter((pid) => pid >= 0);
        if (lockedKb.length > 0) this.unlock(lockedKb[lockedKb.length - 1]);
        else this.back();
        if (this.screen !== 'select') return;
        continue;
      }
      for (const preset of ['wasd', 'arrows'] as KeyboardPresetId[]) {
        const kb = input.getKeyboardPreset(preset);
        const owner = input.getDeviceOwner({ kind: 'keyboard', preset });
        if (owner === null || !this.slots[owner]?.human) continue;
        if (e.code === kb.left) this.moveCursor(owner, 'left');
        else if (e.code === kb.right) this.moveCursor(owner, 'right');
        else if (e.code === kb.up) this.moveCursor(owner, 'up');
        else if (e.code === kb.down) this.moveCursor(owner, 'down');
        else if (!e.repeat && (e.code === kb.jump || e.code === kb.melee)) this.lockIn(owner);
        else if (!e.repeat && e.code === kb.dash) this.unlock(owner);
        else continue;
        break;
      }
      if (this.screen !== 'select') return;
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || this.deps.isPhoneModalOpen() || isFullscreenShortcut(e)) return;
    if (this.screen === 'title' && !this.deps.menu.isOpen()) {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || e.repeat) return;
      e.preventDefault();
      this.advanceFromTitle();
      return;
    }
    if (
      (this.screen === 'select' || this.screen === 'teams') &&
      !this.deps.menu.isOpen() &&
      !this.deps.isPhoneModalOpen() &&
      !this.deps.input.isCapturing()
    ) {
      if (e.code === 'Escape') return; // GameUI routes Esc to back()
      e.preventDefault();
      this.hintMode = { kind: 'keyboard' };
      if (e.code === 'KeyP') {
        if (!e.repeat) this.deps.openPhoneModal();
        return;
      }
      this.keyQueue.push(e);
    }
  };

  // ---------------------------------------------------------------------------
  // Team Battle: Choose Teams (step 2 of 2, after every human has locked a cat)
  // ---------------------------------------------------------------------------

  /** Fighter select is done: on to the team lobby. */
  private advanceFromSelect(): void {
    if (!this.allLocked()) return;
    this.showScreen('teams');
  }

  /** Change Fighters keeps human teams and controllers but unlocks their picks. */
  private reopenTeamLobby(): void {
    for (const s of this.slots) {
      s.locked = false;
      s.randomPick = false;
      s.teamReady = false;
      s.cursor = Math.max(0, ROSTER.indexOf(s.breed));
    }
    this.reindexSlots();
    this.expandSlotsForConnectedPads();
  }

  private enterTeams(resetReady: boolean): void {
    for (const s of this.slots) {
      if (!s.human) {
        // An AI always belongs to a side; park strays on the smaller team
        if (s.team === null) s.team = this.teamCount(0) <= this.teamCount(1) ? 0 : 1;
        s.teamReady = true;
      } else if (resetReady || s.team === null) {
        s.teamReady = false;
      }
    }
    this.syncSlotCount();
    this.toastTimer = 0;
    this.renderTeams();
  }

  private teamCount(team: TeamId): number {
    return this.slots.filter((s) => s.team === team).length;
  }

  private teamsReady(): boolean {
    if (this.slots.length < 2) return false;
    if (this.teamCount(0) < 1 || this.teamCount(1) < 1) return false;
    return this.slots.every((s) => s.team !== null && (!s.human || s.teamReady));
  }

  /** Color a slot wears in the lobby: its in-match team shade once on a side, else its P# color. */
  private teamSlotColor(pid: number): string {
    const slot = this.slots[pid];
    if (!slot || slot.team === null) return PLAYER_COLORS[pid];
    let idx = 0;
    for (let i = 0; i < pid; i++) if (this.slots[i].team === slot.team) idx++;
    return getTeamMemberColor(slot.team, idx);
  }

  private toast(msg: string): void {
    const t = this.screens.get('teams')?.querySelector<HTMLElement>('.fe-team-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    // Restart the pop animation on repeated messages
    t.classList.remove('pop');
    void t.offsetWidth;
    t.classList.add('pop');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.add('hidden'), TOAST_MS);
  }

  /** ◀ / ▶ on a human card: Bench → Red / Blue, or back to the bench. */
  private moveTeam(pid: PlayerId, dir: -1 | 1): void {
    const slot = this.slots[pid];
    if (!slot?.human) return;
    if (slot.teamReady) {
      this.toast(t('teams.toastReady', { n: pid + 1 }));
      return;
    }
    let next: TeamId | null = slot.team;
    if (slot.team === null) next = dir < 0 ? 0 : 1;
    else if (slot.team === 0 && dir > 0) next = null;
    else if (slot.team === 1 && dir < 0) next = null;
    if (next === slot.team) return;
    if (next !== null && this.teamCount(next) >= TEAM_MAX) {
      this.toast(t('teams.toastFull', { team: teamName(next), max: TEAM_MAX }));
      return;
    }
    slot.team = next;
    this.renderTeams();
  }

  /** A: on the bench → join the smaller side; on a side → ready up; all ready → stage select. */
  private teamConfirm(pid: PlayerId): void {
    if (this.teamsReady()) {
      this.showScreen('stage');
      return;
    }
    const slot = this.slots[pid];
    if (!slot?.human) return;
    if (slot.team === null) {
      const red = this.teamCount(0);
      const blue = this.teamCount(1);
      const target: TeamId = red < blue ? 0 : blue < red ? 1 : 0;
      const pick: TeamId = this.teamCount(target) < TEAM_MAX ? target : target === 0 ? 1 : 0;
      if (this.teamCount(pick) >= TEAM_MAX) {
        this.toast(t('teams.toastBothFull'));
        return;
      }
      slot.team = pick;
    } else if (!slot.teamReady) {
      slot.teamReady = true;
      if (!this.teamsReady()) {
        if (this.teamCount(0) === 0 || this.teamCount(1) === 0) {
          const empty: TeamId = this.teamCount(0) === 0 ? 0 : 1;
          this.toast(t('teams.toastNeedsCat', { team: teamName(empty) }));
        }
      }
    }
    this.renderTeams();
  }

  /** B: un-ready → back to the bench → back to fighter select (re-pick this player's cat). */
  private teamBack(pid: PlayerId): void {
    const slot = this.slots[pid];
    if (!slot?.human) return;
    if (slot.teamReady) slot.teamReady = false;
    else if (slot.team !== null) slot.team = null;
    else {
      slot.locked = false;
      slot.randomPick = false;
      slot.cursor = Math.max(0, ROSTER.indexOf(slot.breed));
      this.resolveCursorCollisions();
      this.showScreen('select');
      return;
    }
    this.renderTeams();
  }

  private addTeamAi(team: TeamId): boolean {
    if (this.slots.length >= MAX_PLAYERS) {
      this.toast(t('teams.toastLobbyFull', { max: MAX_PLAYERS }));
      return false;
    }
    if (this.teamCount(team) >= TEAM_MAX) {
      this.toast(t('teams.toastFull', { team: teamName(team), max: TEAM_MAX }));
      return false;
    }
    if (!this.pushAutoCpuSlot(team)) {
      this.toast(t('teams.toastNoFreeCats'));
      return false;
    }
    this.syncSlotCount();
    this.renderTeams();
    return true;
  }

  private removeTeamAi(team: TeamId | null, slotIdx?: number): void {
    let idx = slotIdx ?? -1;
    if (idx < 0) {
      for (let i = this.slots.length - 1; i >= 0; i--) {
        if (!this.slots[i].human && (team === null || this.slots[i].team === team)) {
          idx = i;
          break;
        }
      }
    }
    if (idx < 0 || this.slots[idx]?.human) {
      this.toast(team === null ? t('teams.toastNoAi') : t('teams.toastNoTeamAi', { team: teamName(team) }));
      return;
    }
    this.slots.splice(idx, 1);
    this.deps.ai.setAi(this.slots.length as PlayerId, null);
    this.reindexSlots();
    this.renderTeams();
  }

  /** Randomly splits every player who hasn't confirmed a side across Red / Blue. */
  private shuffleTeams(): void {
    const free = this.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.human && !s.teamReady);
    if (free.length === 0) {
      this.toast(t('teams.toastAllConfirmed'));
      return;
    }
    for (const { s } of free) s.team = null;
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    for (const { s } of free) {
      const red = this.teamCount(0);
      const blue = this.teamCount(1);
      const pick: TeamId = red < blue ? 0 : blue < red ? 1 : Math.random() < 0.5 ? 0 : 1;
      s.team = this.teamCount(pick) < TEAM_MAX ? pick : pick === 0 ? 1 : 0;
    }
    this.renderTeams();
  }

  /** Swaps an AI's cat for another random unclaimed breed. */
  private rerollAi(slotIdx: number): void {
    const slot = this.slots[slotIdx];
    if (!slot || slot.human) return;
    const pool = BREED_ORDER.filter((b) => b !== slot.breed && this.lockedOwnerOf(b, slotIdx) === null);
    if (pool.length === 0) return;
    const breed = pool[Math.floor(Math.random() * pool.length)];
    slot.breed = breed;
    slot.cursor = Math.max(0, ROSTER.indexOf(breed));
    this.deps.engine.setBreed(slotIdx as PlayerId, breed);
    this.renderTeams();
  }

  private buildTeams(): void {
    const s = el('section', 'fe-screen fe-wall fe-teams');
    const side = (team: TeamId) => `
        <section class="fe-side ${team === 0 ? 'red' : 'blue'}" data-team="${team}" style="--tc:${TEAM_COLORS[team]}">
          <header>
            <h3>${teamName(team)}</h3>
            <div class="fe-side-ai">
              <button type="button" class="fe-wall-btn" data-action="add-ai"></button>
              <button type="button" class="fe-wall-btn" data-action="remove-ai"></button>
            </div>
          </header>
          <div class="fe-lineup"></div>
          <button type="button" class="fe-side-empty" data-action="add-ai"><b>+</b><span>${t('teams.addAiCard')}</span></button>
        </section>`;
    s.innerHTML = `${wallHead(
      t('teams.title'),
      1,
      `<button type="button" class="fe-wall-btn" data-action="shuffle"></button>
          <button type="button" class="fe-wall-btn" data-action="toggle-diff"></button>
          <button type="button" class="fe-wall-btn" data-action="phone-qr"></button>`
    )}
      <div class="fe-teams-board">
        ${side(0)}
        <section class="fe-bench">
          <div class="fe-lineup"></div>
          <div class="fe-bench-score"></div>
        </section>
        ${side(1)}
      </div>
      <div class="fe-team-toast hidden" role="status"></div>
      <footer class="fe-wall-foot">
        <div class="fe-hints"></div>
        <div class="fe-wall-notes"></div>
        <button type="button" class="fe-go"></button>
      </footer>`;

    s.querySelector('.fe-go')!.addEventListener('click', () => {
      if (this.teamsReady()) this.showScreen('stage');
    });
    s.querySelectorAll<HTMLElement>('.fe-side').forEach((node) => {
      const team = Number(node.dataset.team) as TeamId;
      node
        .querySelectorAll('[data-action="add-ai"]')
        .forEach((b) => b.addEventListener('click', () => this.addTeamAi(team)));
      node.querySelector('[data-action="remove-ai"]')!.addEventListener('click', () => this.removeTeamAi(team));
    });
    s.querySelector('[data-action="shuffle"]')!.addEventListener('click', () => this.shuffleTeams());
    s.querySelector('[data-action="toggle-diff"]')!.addEventListener('click', () => this.toggleCpuDifficulty());
    s.querySelector('[data-action="phone-qr"]')!.addEventListener('click', () => this.deps.openPhoneModal());
    this.root.appendChild(s);
    this.screens.set('teams', s);
    this.syncTeamsCopy();
  }

  private syncTeamsCopy(): void {
    const s = this.screens.get('teams');
    if (!s) return;
    s.querySelector('.fe-wall-head h2')!.textContent = t('teams.title');
    syncWallSteps(s);
    s.querySelector<HTMLElement>('[data-action="shuffle"]')!.title = t('teams.shuffleTitle');
    s.querySelector<HTMLElement>('[data-action="toggle-diff"]')!.title = t('teams.aiDiffTitle');
    s.querySelector<HTMLElement>('[data-action="phone-qr"]')!.title = t('teams.phoneTitle');
    s.querySelectorAll<HTMLElement>('.fe-side').forEach((node) => {
      const team = Number(node.dataset.team) as TeamId;
      node.querySelector('h3')!.textContent = teamName(team);
      const emptySpan = node.querySelector('.fe-side-empty span');
      if (emptySpan) emptySpan.textContent = t('teams.addAiCard');
    });
  }

  /** The cat element for a lobby slot. It is kept while the slot lives, so it can hop between sides. */
  private teamSpot(slot: SlotState): HTMLElement {
    const known = this.teamSpots.get(slot);
    const look = `${slot.breed}:${slot.human}`;
    if (known?.dataset.look === look) return known;
    const spot = catSpot(slot.breed, '#ffffff');
    spot.dataset.look = look;
    const cat = spot.querySelector<HTMLElement>('.fe-cat')!;
    const pid = () => this.slots.indexOf(slot);
    const button = (cls: string, text: string, title: string, fn: () => void) => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.title = title;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };
    if (slot.human) {
      cat.append(
        button('fe-cat-move left', '◀', t('teams.moveLeft'), () => this.moveTeam(pid(), -1)),
        button('fe-cat-move right', '▶', t('teams.moveRight'), () => this.moveTeam(pid(), 1))
      );
      cat.addEventListener('click', () => {
        if (slot.teamReady) {
          slot.teamReady = false;
          this.renderTeams();
        } else this.teamConfirm(pid());
      });
    } else {
      const tools = el('span', 'fe-cat-tools');
      tools.append(
        button('', '🎲', t('teams.rerollAi'), () => this.rerollAi(pid())),
        button('', '✕', t('teams.removeThisAi'), () => this.removeTeamAi(slot.team, pid()))
      );
      cat.append(tools);
    }
    this.teamSpots.set(slot, spot);
    return spot;
  }

  private renderTeams(): void {
    const s = this.screens.get('teams')!;
    const m = this.hintMode;
    const onPad = m.kind === 'gamepad';
    const counts = [this.teamCount(0), this.teamCount(1)];
    const [red, blue] = counts;
    const humans = this.slots.filter((x) => x.human);
    const readyHumans = humans.filter((x) => x.teamReady && x.team !== null).length;
    const benched = this.slots.filter((x) => x.team === null).length;
    const ready = this.teamsReady();
    const hasAi = this.slots.some((x) => !x.human);

    s.querySelector('[data-action="shuffle"]')!.innerHTML =
      `${onPad ? hintCap(m, 'addCpu') : '<kbd>\\</kbd>'} ${t('teams.shuffle')}`;
    const diffBtn = s.querySelector<HTMLButtonElement>('[data-action="toggle-diff"]')!;
    // AI difficulty only matters once there is at least one AI cat
    diffBtn.classList.toggle('hidden', !hasAi);
    diffBtn.innerHTML = `${hintCap(m, 'teamDiff')} ${t('teams.aiDiff', { diff: aiDifficultyLabel(this.cpuDifficulty) })}`;
    const phoneCount = this.deps.input.getConnectedPhoneCount();
    s.querySelector('[data-action="phone-qr"]')!.innerHTML =
      `<kbd>${onPad ? '↑' : 'P'}</kbd> ${t('select.phones')}${phoneCount ? ` (${phoneCount})` : ''}`;

    const sides = [...s.querySelectorAll<HTMLElement>('.fe-side')];
    const bench = s.querySelector<HTMLElement>('.fe-bench')!;
    const lineup = (host: HTMLElement) => host.querySelector<HTMLElement>('.fe-lineup')!;

    const catOf = (slot: SlotState) => this.teamSpots.get(slot)?.querySelector<HTMLElement>('.fe-cat');
    const before = new Map(this.slots.map((slot) => [slot, catOf(slot)?.getBoundingClientRect()]));
    const groups: HTMLElement[][] = [[], [], []];
    this.slots.forEach((slot, pid) => {
      const spot = this.teamSpot(slot);
      const cat = spot.querySelector<HTMLElement>('.fe-cat')!;
      const color = this.teamSlotColor(pid);
      const locked = !slot.human || (slot.teamReady && slot.team !== null);
      cat.classList.toggle('picked', slot.team !== null);
      cat.classList.toggle('ready', slot.human && locked);
      cat.classList.toggle('benched', slot.team === null);
      paintArch(cat, [color]);
      const device = this.deps.input.getPlayerDeviceSummary(pid);
      const keys = slot.human && !locked && device.kind === 'keyboard' ? device.shortLabel : '';
      const cpuText = t('common.cpu');
      patch(cat.querySelector<HTMLElement>('.fe-cat-tags')!, `${pid}${color}${locked}${keys}${cpuText}`, () => {
        const tag = catTag(slot.human ? `P${pid + 1}${locked ? ' ✓' : ''}` : cpuText, color, locked);
        if (keys) tag.append(el('small', undefined, keys));
        return [tag];
      });
      if (slot.human) {
        cat.querySelector('.fe-cat-move.left')!.classList.toggle('hidden', locked || slot.team === 0);
        cat.querySelector('.fe-cat-move.right')!.classList.toggle('hidden', locked || slot.team === 1);
      }
      groups[slot.team ?? 2].push(spot);
    });
    [...sides, bench].forEach((host, i) => {
      const list = lineup(host);
      const group = groups[i];
      if (group.length !== list.children.length || group.some((spot, k) => list.children[k] !== spot)) {
        list.replaceChildren(...group);
      }
      const n = group.length;
      const rows = host === bench ? (n < 2 ? 1 : n < 7 ? 2 : 3) : n < 3 ? 1 : 2;
      shapeLineup(list, n, rows);
      host.classList.toggle('empty', n === 0);
    });
    s.querySelector('.fe-teams-board')!.classList.toggle('crowded', benched > 4);
    this.hopMovedCats(before, catOf);

    sides.forEach((node, team) => {
      const full = counts[team] >= TEAM_MAX || this.slots.length >= MAX_PLAYERS;
      const add = node.querySelector<HTMLButtonElement>('header [data-action="add-ai"]')!;
      add.innerHTML = `${hintCap(m, team === 0 ? 'lb' : 'rb')} ${t('teams.addAi')}`;
      add.disabled = full;
      const remove = node.querySelector<HTMLButtonElement>('[data-action="remove-ai"]')!;
      remove.innerHTML = `${hintCap(m, team === 0 ? 'lt' : 'rt')} ${t('teams.removeAi')}`;
      remove.classList.toggle('hidden', !this.slots.some((x) => !x.human && x.team === team));
    });
    s.querySelector('.fe-bench-score')!.innerHTML = `<b>${red}</b><i>vs</i><b>${blue}</b>`;

    const go = s.querySelector<HTMLButtonElement>('.fe-go')!;
    go.disabled = !ready;
    go.classList.toggle('ready', ready);
    const emptySide = benched === 0 ? counts.indexOf(0) : -1;
    go.innerHTML = ready
      ? `<b>${t('teams.chooseStage')}</b>${hintCap(m, 'confirm')}`
      : emptySide >= 0
        ? t('teams.needsCat', { team: teamName(emptySide as TeamId) })
        : t('select.readyCount', { locked: readyHumans, total: humans.length });

    s.querySelector('.fe-wall-foot .fe-hints')!.innerHTML = `
      <span>${onPad ? '<span class="gp-cap default">◀ ▶</span>' : '<kbd>←</kbd><kbd>→</kbd>'} ${t('teams.pickSide')}</span>
      <span>${hintCap(m, 'confirm')} ${t('teams.ready')}</span>
      <span>${hintCap(m, 'back')} ${t('select.undoBack')}</span>`;
    s.querySelector('.fe-wall-notes')!.innerHTML =
      benched === 0 && red !== blue && red > 0 && blue > 0
        ? `<span>${t('teams.uneven', { red, blue })}</span>`
        : `<span>${t('select.noteJoin')}</span>`;
  }

  /** Cats glide from where they stood to their new shelf instead of jumping there. */
  private hopMovedCats(
    before: Map<SlotState, DOMRect | undefined>,
    catOf: (slot: SlotState) => HTMLElement | null | undefined
  ): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [slot, from] of before) {
      const cat = catOf(slot);
      if (!cat || !from?.width) continue;
      cat.getAnimations().forEach((a) => a.cancel());
      const to = cat.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (!to.width || Math.hypot(dx, dy) < 2) continue;
      cat.animate(
        [
          { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.2, 1.1, 0.3, 1)' }
      );
    }
  }

  private updateTeams(now: number): void {
    const { input } = this.deps;
    for (const pad of input.readMenuPads()) {
      const prev = this.padPrev.get(pad.index);
      this.padPrev.set(pad.index, pad.buttons);
      const stick = this.lobbyDirection(pad, !prev);
      if (!prev) continue;
      const edge = (b: number) => Boolean(pad.buttons[b] && !prev[b]);
      const owner = this.humanOwnerOfPad(pad.index);
      const anyEdge = pad.buttons.some((b, i) => b && !prev[i]);
      if ((anyEdge || Math.max(Math.abs(stick.x), Math.abs(stick.y)) >= 0.5) && (this.hintMode.kind !== 'gamepad' || this.hintMode.pad !== pad.kind)) {
        this.hintMode = { kind: 'gamepad', pad: pad.kind };
        this.renderTeams();
      }

      if (owner === null) {
        // A late joiner first needs a cat: hop back to fighter select with their new slot
        if (edge(pad.nav.confirm)) {
          const humansBefore = this.humanCount();
          const target = this.joinPad(pad.index);
          if (target !== null) {
            if (this.humanCount() > humansBefore || !this.slots[target]?.locked) {
              this.showScreen('select');
              return;
            }
            this.renderTeams();
          }
        }
        continue;
      }

      if (edge(pad.nav.back)) this.teamBack(owner);
      else if (edge(pad.nav.confirm)) this.teamConfirm(owner);
      else if (stick.y < -0.65 && Math.abs(stick.x) < 0.4) {
        this.deps.openPhoneModal();
        return;
      }
      else if (edge(4)) this.addTeamAi(0);
      else if (edge(5)) this.addTeamAi(1);
      else if (edge(6)) this.removeTeamAi(0);
      else if (edge(7)) this.removeTeamAi(1);
      else if (edge(pad.nav.addCpu)) this.shuffleTeams();
      else if (edge(pad.nav.removeCpu) && this.slots.some((x) => !x.human)) this.toggleCpuDifficulty();
      if (this.screen !== 'teams') return;

      // Horizontal flick moves this player's card one column (no auto-repeat)
      const ax = stick.x;
      const dir = Math.abs(ax) >= 0.5 && Math.abs(ax) > Math.abs(stick.y) ? (ax > 0 ? 'right' : 'left') : null;
      const rep = this.padRepeat.get(pad.index);
      if (!dir) this.padRepeat.delete(pad.index);
      else if (!rep || rep.dir !== dir) {
        this.padRepeat.set(pad.index, { dir, next: now });
        this.moveTeam(owner, dir === 'left' ? -1 : 1);
      }
    }

    const keys = this.keyQueue;
    this.keyQueue = [];
    for (const e of keys) {
      if (e.repeat) continue;
      if (e.code === 'Tab') {
        if (this.slots.some((x) => !x.human)) this.toggleCpuDifficulty();
      }
      else if (e.code === 'BracketLeft') (e.shiftKey ? this.removeTeamAi(0) : this.addTeamAi(0));
      else if (e.code === 'BracketRight') (e.shiftKey ? this.removeTeamAi(1) : this.addTeamAi(1));
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.removeTeamAi(null);
      else if (e.code === 'Backslash') this.shuffleTeams();
      else if (e.code === 'Backspace') this.back();
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (this.teamsReady()) this.showScreen('stage');
        else {
          const kbPlayer = this.slots.findIndex(
            (slot, pid) => slot.human && input.getPlayerDevice(pid).kind === 'keyboard' && !slot.teamReady
          );
          if (kbPlayer >= 0) this.teamConfirm(kbPlayer);
        }
      } else {
        for (const preset of ['wasd', 'arrows'] as KeyboardPresetId[]) {
          const kb = input.getKeyboardPreset(preset);
          const owner = input.getDeviceOwner({ kind: 'keyboard', preset });
          if (owner === null || !this.slots[owner]?.human) continue;
          if (e.code === kb.left) this.moveTeam(owner, -1);
          else if (e.code === kb.right) this.moveTeam(owner, 1);
          else if (e.code === kb.jump || e.code === kb.melee) this.teamConfirm(owner);
          else if (e.code === kb.dash) this.teamBack(owner);
          else continue;
          break;
        }
      }
      if (this.screen !== 'teams') return;
    }
  }

  // ---------------------------------------------------------------------------
  // Game Mode & Stage select
  // ---------------------------------------------------------------------------

  private buildStage(): void {
    const s = el('section', 'fe-screen fe-wall fe-stage');
    s.innerHTML = `${wallHead(t('stage.chooseMode'), 2, '<span class="fe-stage-note"></span>')}
      <div class="fe-stage-grid"></div>
      <footer class="fe-wall-foot">
        <div class="fe-hints" data-auto></div>
        <button type="button" class="fe-wall-btn fe-stage-back" data-nav-id="stage-back"></button>
      </footer>`;
    s.querySelector('.fe-stage-back')!.addEventListener('click', () => this.back());
    this.root.appendChild(s);
    this.screens.set('stage', s);
  }

  /** Switches the stage screen to one of its steps and returns the emptied wall to fill. */
  private openStageStep(step: StageStep, title: string, note: string, back: string): HTMLElement {
    this.stageStep = step;
    this.sizePickerFor = null;
    const s = this.screens.get('stage')!;
    s.dataset.step = step;
    s.querySelector('h2')!.textContent = title;
    s.querySelector('.fe-stage-note')!.textContent = note;
    s.querySelector('.fe-stage-back')!.textContent = `← ${back}`;
    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.replaceChildren();
    return grid;
  }

  /** A choice that stands on its own named shelf: a game mode, a framed map or a floor plan. */
  private addPick(
    grid: HTMLElement,
    opts: { id: string; cls: string; art: string; name: string; aside?: string; note?: string; onPick: () => void }
  ): HTMLButtonElement {
    const spot = el('div', 'fe-spot');
    const pick = el('button', `fe-pick ${opts.cls}`);
    pick.type = 'button';
    pick.dataset.navId = opts.id;
    pick.innerHTML = `
      <span class="fe-pick-art">${opts.art}</span>
      <span class="fe-cat-shelf"><span class="fe-cat-name"></span></span>`;
    const name = pick.querySelector('.fe-cat-name')!;
    name.append(el('span', undefined, opts.name));
    if (opts.aside) name.append(el('small', undefined, opts.aside));
    if (opts.note) pick.append(el('span', 'fe-pick-note', opts.note));
    pick.addEventListener('click', opts.onPick);
    spot.append(pick);
    grid.append(spot);
    return pick;
  }

  private renderModeSelect(): void {
    const grid = this.openStageStep(
      'mode',
      t('stage.chooseMode'),
      t('stage.matchupNote', { red: this.teamCount(0), blue: this.teamCount(1) }),
      t('step.teams')
    );
    const photo = (m: ArenaMap) =>
      `<i class="fe-photo" style="background-image:url('${asset(`ui/arena-${m.id}.webp`)}')"></i>`;
    const last = ARENA_MAPS.find((m) => m.id === this.deps.engine.arena.id) ?? ARENA_MAPS[0];
    const others = ARENA_MAPS.filter((m) => m !== last);

    this.addPick(grid, {
      id: 'mode-random',
      cls: 'fe-mode-random',
      art: `<span class="fe-cat-arch"></span>${others.slice(0, 4).map(photo).join('')}<img src="${asset('ui/mystery-box.webp')}" alt="" />`,
      name: t('stage.randomMap'),
      note: t('stage.randomMapNote'),
      onPick: () => {
        this.matchMode = 'random-ft5';
        this.roundsToWin = 5;
        this.renderRandomSizePicker();
      },
    }).dataset.navDefault = '';
    const specific = this.addPick(grid, {
      id: 'mode-specific',
      cls: 'fe-mode-specific',
      art: `<span class="fe-cat-arch"></span>${photo(last)}<canvas width="520" height="700"></canvas>`,
      name: t('stage.specificMap'),
      note: t('stage.specificMapNote'),
      onPick: () => {
        this.matchMode = 'specific-single';
        this.roundsToWin = 1;
        this.renderSpecificMapPicker();
      },
    });
    const picker = this.slots.find((slot) => slot.human) ?? this.slots[0];
    drawSharpPortrait(specific.querySelector('canvas')!, picker.breed, '#ffd166', '#ffffff');
  }

  private renderRandomSizePicker(): void {
    const grid = this.openStageStep(
      'random-size',
      t('stage.chooseSize'),
      t('stage.randomSizeNote'),
      t('stage.gameMode')
    );
    const preferredSize: ArenaSize = this.slots.length >= 5 ? 'large' : 'small';
    const sizes: { size: ArenaSize; area: string; note: string; w: number; h: number }[] = [
      { size: 'small', area: t('stage.smallArea'), note: t('stage.smallNote'), w: 164, h: 102 },
      { size: 'large', area: t('stage.largeArea'), note: t('stage.largeNote'), w: 224, h: 140 },
    ];
    for (const { size, area, note, w, h } of sizes) {
      const pick = this.addPick(grid, {
        id: `rsize-${size}`,
        cls: 'fe-plan',
        art: `
          <svg aria-hidden="true" viewBox="0 0 260 176">
            <rect x="${(260 - w) / 2}" y="${(176 - h) / 2}" width="${w}" height="${h}" rx="12"
              fill="#f3d9a2" stroke="#8a4b22" stroke-width="4" stroke-dasharray="10 7"/>
            <image href="${asset('ui/mystery-box.webp')}" x="95" y="46" width="70" height="84"/>
          </svg>`,
        name: arenaSizeLabel(size),
        aside: area,
        note,
        onPick: () => {
          this.deps.engine.setRandomArenaRotation(size);
          this.showVs(this.deps.engine.pickNextRandomArena(size));
        },
      });
      if (size === preferredSize) {
        pick.dataset.navDefault = '';
        this.nav.focus(pick);
      }
    }
  }

  private renderSpecificMapPicker(): void {
    const grid = this.openStageStep(
      'specific-map',
      t('stage.chooseStage'),
      t('stage.singleGame'),
      t('stage.gameMode')
    );
    const current = this.deps.engine.arena.id;
    for (const m of ARENA_MAPS) {
      const pick = this.addPick(grid, {
        id: `stage-${m.id}`,
        cls: 'fe-map',
        art: `<i class="fe-photo" style="background-image:url('${asset(`ui/arena-${m.id}.webp`)}')"></i>`,
        name: arenaName(m.id, m.name),
        onPick: () => this.chooseStage(m),
      });
      if (m.id === current) {
        pick.append(el('span', 'fe-pick-last', t('stage.lastPlayed')));
        this.nav.focus(pick);
      }
    }
  }

  private chooseStage(base: ArenaMap): void {
    const variants = getArenaVariants(base);
    if (variants.length === 1) {
      this.deps.engine.setRandomArenaRotation(null);
      return this.showVs(base);
    }

    const grid = this.openStageStep(
      'specific-size',
      t('stage.chooseSize'),
      t('stage.specificSizeNote', { name: arenaName(base.id, base.name) }),
      t('stage.stages')
    );
    this.sizePickerFor = base.id;

    // Use one world-to-preview scale so the extra floor space is visible.
    const maxWidth = Math.max(...variants.map(v => v.width));
    const maxHeight = Math.max(...variants.map(v => v.height));
    for (const arena of variants) {
      const area = arena.width * arena.height / (base.width * base.height);
      // Draw solid armrests over the jumpable seats they overlap.
      const openSouth = !!arena.openSouth;
      const edge = WALL_THICKNESS;
      const opening = arena.wallFraction !== undefined ? arena.height * arena.wallFraction : LIVING_OPENING;
      const bottom = arena.height - edge;
      const right = arena.width - edge;
      const perimeter = arena.waterpark
        ? `M${edge} ${edge} H${right} V${bottom} H${edge} Z`
        : openSouth
          ? `M${edge} ${opening} V${bottom} H${right} V${opening}`
          : `M${edge} ${opening} V${bottom} M${right} ${opening} V${bottom}`;
      const floorFill = arena.waterpark
        ? '#45c5de'
        : arena.bath
          ? '#b5ede8'
          : arena.treehouse
            ? '#82be5a'
            : arena.snowBackyard
              ? '#eaf4fd'
              : arena.backyard
                ? '#94d36e'
                : '#ffdaaa';
      const waterparkDocks = arena.waterpark
        ? (() => {
            const wp = arena.waterpark!;
            const pool = wp.waterfallPool;
            const wh = wp.whirlpool;
            const docksSvg = wp.docks
              .map(
                (d) =>
                  `<rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" rx="12" fill="#d89d60" stroke="${d.side === 0 ? '#ef5350' : '#3490ef'}" stroke-width="10"/>`
              )
              .join('');
            const rampsSvg = wp.ramps
              .map((r) => {
                const cy = r.y + r.h * 0.5;
                const x1 = r.side === 'left' ? r.x + r.w * 0.28 : r.x + r.w * 0.72;
                const x2 = r.side === 'left' ? r.x + r.w * 0.72 : r.x + r.w * 0.28;
                const tip = r.side === 'left' ? 28 : -28;
                return (
                  `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="16" fill="#22d3ee" stroke="#e0faff" stroke-width="8"/>` +
                  `<path d="M${x1} ${cy} H${x2} M${x2 - tip} ${cy - 26} L${x2} ${cy} L${x2 - tip} ${cy + 26}" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`
                );
              })
              .join('');
            const poolSvg = pool
              ? `<rect x="${pool.x}" y="${pool.y}" width="${pool.w}" height="${pool.h}" rx="20" fill="#18a8c7" stroke="#9b9182" stroke-width="12"/>` +
                `<line x1="${pool.x + 14}" y1="${pool.dropEdgeY}" x2="${pool.x + pool.w - 14}" y2="${pool.dropEdgeY}" stroke="#ffffff" stroke-width="18" stroke-dasharray="28 16" stroke-linecap="round"/>`
              : '';
            const whirlpoolSvg = wh
              ? (() => {
                  const ducks = Array.from({ length: wh.duckCount }, (_, i) => {
                    const a = -Math.PI * 0.5 + (i / wh.duckCount) * Math.PI * 2;
                    const dx = wh.center.x + Math.cos(a) * wh.midRadius;
                    const dy = wh.center.y + Math.sin(a) * wh.midRadius;
                    return `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${wh.duckRadius}" fill="#ffd60a" stroke="#ff6b2b" stroke-width="10"/>`;
                  }).join('');
                  return (
                    `<circle cx="${wh.center.x}" cy="${wh.center.y}" r="${wh.outerRadius}" fill="#1496c2" fill-opacity="0.52" stroke="#baf7ff" stroke-width="10" stroke-dasharray="36 22"/>` +
                    `<circle cx="${wh.center.x}" cy="${wh.center.y}" r="${wh.midRadius}" fill="#0c6da0" fill-opacity="0.45" stroke="#e0fbff" stroke-width="8" stroke-dasharray="28 24"/>` +
                    `<circle cx="${wh.center.x}" cy="${wh.center.y}" r="${wh.innerRadius}" fill="#074473" fill-opacity="0.72" stroke="#67e8f9" stroke-width="10"/>` +
                    `<circle cx="${wh.center.x}" cy="${wh.center.y}" r="${wh.eyeRadius}" fill="#032240" stroke="#ffffff" stroke-width="12"/>` +
                    ducks
                  );
                })()
              : '';
            const rapidsSvg = wp.rapids
              .map((r) => {
                const cy = r.y + r.h * 0.5;
                const dir = r.dirX >= 0 ? 1 : -1;
                const cx = r.x + r.w * 0.5;
                return (
                  `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="24" fill="#67e8f9" fill-opacity="0.48" stroke="#cffafe" stroke-width="6"/>` +
                  [-220, 0, 220]
                    .map(
                      (off) =>
                        `<path d="M${cx + off - dir * 24} ${cy - 22} L${cx + off + dir * 20} ${cy} L${cx + off - dir * 24} ${cy + 22}" fill="none" stroke="#ffffff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`
                    )
                    .join('')
                );
              })
              .join('');
            return docksSvg + whirlpoolSvg + rapidsSvg + rampsSvg + poolSvg;
          })()
        : '';
      const backyardDeck = arena.backyard
        ? `<rect x="${edge}" y="${edge}" width="${right - edge}" height="${arena.backyard.deckDepth - edge}" fill="#d89d60"/>` +
          arena.backyard.sprinklers
            .map(
              (sp) =>
                `<circle cx="${sp.pos.x}" cy="${sp.pos.y}" r="${sp.range}" fill="#32dfff28" stroke="#32dfff" stroke-width="6" stroke-dasharray="18 12"/>` +
                `<circle cx="${sp.pos.x}" cy="${sp.pos.y}" r="18" fill="#1aa7c8"/>`
            )
            .join('')
        : arena.snowBackyard
          ? `<rect x="${edge}" y="${edge}" width="${right - edge}" height="${arena.snowBackyard.deckDepth - edge}" fill="#c8894e"/>` +
            `<rect x="${edge}" y="${arena.snowBackyard.deckDepth}" width="${arena.snowBackyard.sideDeckWidth}" height="${arena.snowBackyard.sideDeckBottom - arena.snowBackyard.deckDepth}" fill="#c8894e"/>` +
            `<rect x="${right - arena.snowBackyard.sideDeckWidth}" y="${arena.snowBackyard.deckDepth}" width="${arena.snowBackyard.sideDeckWidth}" height="${arena.snowBackyard.sideDeckBottom - arena.snowBackyard.deckDepth}" fill="#c8894e"/>` +
            `<circle cx="${arena.snowBackyard.grillHeatPos.x}" cy="${arena.snowBackyard.grillHeatPos.y}" r="${arena.snowBackyard.heatRadius}" fill="#6e655f" stroke="#ffb347" stroke-width="7" stroke-dasharray="18 12"/>`
          : '';
      const solidWallPath = arena.waterpark
        ? ''
        : `<path d="M${edge} ${opening} V${edge} H${right} V${opening} ${openSouth ? '' : `M${edge} ${bottom} H${right}`}"
            fill="none" stroke="#654667" stroke-width="18"/>`;
      const treehouseExtra = arena.treehouse
        ? arena.treehouse.seesaws
            .map((ss) => {
              const dx = Math.cos(ss.angle) * ss.armLength;
              const dy = Math.sin(ss.angle) * ss.armLength;
              return (
                `<line x1="${ss.pivot.x - dx}" y1="${ss.pivot.y - dy}" x2="${ss.pivot.x + dx}" y2="${ss.pivot.y + dy}" stroke="#b87638" stroke-width="26" stroke-linecap="round"/>` +
                `<circle cx="${ss.pivot.x - dx}" cy="${ss.pivot.y - dy}" r="18" fill="#ff7847"/>` +
                `<circle cx="${ss.pivot.x + dx}" cy="${ss.pivot.y + dy}" r="18" fill="#79f0a4"/>`
              );
            })
            .join('')
        : '';
      const floor = `
        <path d="M${edge} ${edge} H${right} V${bottom} H${edge} Z" fill="${floorFill}"/>
        ${waterparkDocks}
        ${backyardDeck}
        ${arena.bath?.mats.map(m=>`<rect x="${m.x-m.w/2}" y="${m.y-m.h/2}" width="${m.w}" height="${m.h}" rx="20" fill="#ffc18b"/>`).join('') ?? ''}
        ${solidWallPath}
        <path d="${perimeter}" fill="none" stroke="${arena.waterpark ? '#ff7038' : '#ffbf55'}" stroke-width="${arena.waterpark ? 12 : 10}" stroke-dasharray="22 14"/>`;
      const obstacles = arena.obstacles
        .filter(o => o.prop)
        .sort((a, b) => Number(!!b.jumpable) - Number(!!a.jumpable))
        .map(o => {
          const fill = o.prop === 'sea-buoy'
            ? '#e85245'
            : o.prop === 'sea-float'
              ? '#ff9f1c'
              : o.prop === 'sea-reef' || o.prop === 'sea-wall'
                ? '#8c8376'
              : o.passUnder
                ? '#d9a466'
                : o.trampolineOnly
                  ? '#c97e42'
                  : o.jumpable
                    ? '#52c6bd'
                    : '#654667';
          const rot = o.angle
            ? ` transform="rotate(${((o.angle * 180) / Math.PI).toFixed(2)} ${(o.x + o.w / 2).toFixed(1)} ${(o.y + o.h / 2).toFixed(1)})"`
            : '';
          return o.shape === 'ellipse'
            ? `<ellipse cx="${o.x + o.w / 2}" cy="${o.y + o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" fill="${fill}"/>`
            : `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="${o.prop === 'sea-wall' ? 18 : 8}" fill="${fill}"${rot}/>`;
        }).join('');
      const feederDot = arena.feeder && !arena.waterpark
        ? `<circle cx="${arena.feeder.pos.x}" cy="${arena.feeder.pos.y}" r="24" fill="#db7841"/>`
        : '';
      const pick = this.addPick(grid, {
        id: `size-${arena.size}`,
        cls: 'fe-plan',
        art: `
        <svg aria-hidden="true" viewBox="0 0 ${maxWidth} ${maxHeight}">
          <g transform="translate(${(maxWidth - arena.width) / 2} ${(maxHeight - arena.height) / 2})">
            ${floor}
            ${obstacles}
            ${treehouseExtra}
            ${feederDot}
          </g>
        </svg>`,
        name: arenaSizeLabel(arena.size),
        aside: t('stage.areaMult', { area: Number(area.toFixed(2)) }),
        onPick: () => {
          this.deps.engine.setRandomArenaRotation(null);
          this.showVs(arena);
        },
      });
      if (arena === this.deps.engine.arena) pick.dataset.navDefault = '';
    }
    this.nav.focusFirstIn(grid);
  }

  // ---------------------------------------------------------------------------
  // VS splash → match
  // ---------------------------------------------------------------------------

  private buildVs(): void {
    const s = el('section', 'fe-screen fe-wall fe-vs');
    s.innerHTML = `
      ${(['left', 'right'] as const)
        .map(
          (side, team) => `
      <section class="fe-vs-side ${side}" style="--tc:${TEAM_COLORS[team]}">
        <h2>${teamName(team as TeamId)}</h2>
        <div class="fe-lineup"></div>
      </section>`
        )
        .join('')}
      <div class="fe-vs-mark">VS</div>
      <div class="fe-vs-stage"><i class="fe-photo"></i><b></b><small></small></div>`;
    this.root.appendChild(s);
    this.screens.set('vs', s);
  }

  private showVs(arena: ArenaMap): void {
    const { engine } = this.deps;
    const s = this.screens.get('vs')!;
    this.applySlotsToEngine();
    engine.setArena(arena.id, arena.size);
    engine.resetRound(true);

    s.querySelectorAll<HTMLElement>('.fe-vs-side .fe-lineup').forEach((lineup, team) => {
      const members = engine.players.filter((p) => p.team === team);
      lineup.replaceChildren(
        ...members.map((p) => {
          const tag = catTag(this.slots[p.id]?.human ? `P${p.id + 1}` : t('common.cpu'), p.color, true);
          const spot = catSpot(p.breed, p.color, [tag]);
          spot.firstElementChild!.classList.add('picked');
          return spot;
        })
      );
      shapeLineup(lineup, members.length, members.length > 2 ? 2 : 1);
    });
    const stage = s.querySelector<HTMLElement>('.fe-vs-stage')!;
    stage.querySelector<HTMLElement>('.fe-photo')!.style.backgroundImage = `url('${asset(`ui/arena-${arena.id}.webp`)}')`;
    stage.querySelector('b')!.textContent = arenaName(arena.id, arena.name);
    stage.querySelector('small')!.textContent =
      `${arenaSizeLabel(arena.size)} · ${this.matchMode === 'random-ft5' ? t('vs.firstTo5') : t('vs.singleGame')}`;
    this.vsTimer = performance.now() + VS_DURATION_MS;
    this.showScreen('vs');
  }

  private startMatch(): void {
    this.deps.engine.roundsToWin = this.deps.testPanel.isEnabled() ? 0 : this.roundsToWin;
    this.deps.audio.preloadVictoryMusic();
    this.enterArena();
    this.deps.engine.resetRound(true);
  }

  /** Enters in-page 3v3 AI Replay Mode (like Test Mode, mouse/keyboard driven). */
  public async enterReplayMode(filename: string | null = null, atSec: number | null = null): Promise<void> {
    const { menu, testPanel, input, engine, replayPanel } = this.deps;
    // The page before stays up while a linked match downloads, so nothing shows in between
    const replay = filename ? await replayPanel.fetchReplayFile(filename) : null;
    if (menu.isOpen()) menu.close();
    testPanel.setInArena(false);
    this.resultsAt = 0;
    document.body.classList.remove('fe-match-point');
    this.showScreen('none');
    input.inputBlocked = true;
    engine.paused = true;
    replayPanel.enter(replay, filename, atSec);
  }

  private enterArena(): void {
    this.deps.testPanel.setInArena(true);
    const isTest = this.deps.testPanel.isEnabled();
    this.deps.engine.roundsToWin = isTest ? 0 : this.roundsToWin;
    this.deps.engine.roundIntroEnabled = !isTest;
    this.deps.engine.paused = false;
    this.deps.input.inputBlocked = false;
    this.resultsAt = 0;
    this.showScreen('none');
  }

  // ---------------------------------------------------------------------------
  // How to Play
  // ---------------------------------------------------------------------------

  private startTutorial(): void {
    const { engine, input, testPanel } = this.deps;
    testPanel.setInArena(false);
    this.resultsAt = 0;
    this.tutorial.start();
    engine.paused = false;
    input.inputBlocked = false;
    this.showScreen('none');
  }

  private buildLessonsDone(): void {
    const s = el('section', 'fe-screen fe-wall fe-results fe-lessons-done');
    s.innerHTML = `
      <header>
        <p class="fe-results-kicker">How to Play</p>
        <h2 class="fe-results-title"></h2>
      </header>
      <div class="fe-lessons-body">
        <div class="fe-lineup"></div>
        <div class="fe-lessons-notes">
          <h3>Handy in a real match</h3>
          <ul>
            <li><b>Healing Pack</b> Hold Paw away from food to groom your health back.</li>
            <li><b>Teammate down?</b> Stand beside them to lick them awake.</li>
            <li><b>Your cat</b> Each one has its own strengths and skill.</li>
            <li><b>The room</b> Every map has its own toys and hazards. Explore!</li>
          </ul>
        </div>
      </div>
      <footer class="fe-wall-foot">
        <div class="fe-hints" data-auto></div>
        <div class="fe-results-actions"></div>
      </footer>`;
    const actions = s.querySelector<HTMLElement>('.fe-results-actions')!;
    const add = (id: string, label: string, primary: boolean, fn: () => void) => {
      const b = el('button', primary ? 'fe-go ready' : 'fe-wall-btn', label);
      b.type = 'button';
      b.dataset.navId = id;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    add('lessons-play', '<b>Play</b>', true, () => this.showScreen('select'));
    add('lessons-again', 'Practice again', false, () => this.startTutorial());
    add('lessons-menu', 'Main menu', false, () => this.quitToMainMenu());
    this.root.appendChild(s);
    this.screens.set('lessons-done', s);
  }

  private showLessonsDone(won: boolean): void {
    const { engine, input, audio } = this.deps;
    const student = engine.players[0];
    const spot = catSpot(student.breed, student.color, [catTag('P1', student.color, true)]);
    spot.firstElementChild!.classList.add('picked', 'ready');
    const s = this.screens.get('lessons-done')!;
    s.querySelector('.fe-results-title')!.textContent = won ? 'You did it!' : 'Ready to play!';
    const lineup = s.querySelector<HTMLElement>('.fe-lineup')!;
    lineup.replaceChildren(spot);
    shapeLineup(lineup, 1, 1);

    this.tutorial.stop();
    engine.paused = true;
    engine.resetRound(true);
    input.inputBlocked = true;
    this.showScreen('lessons-done');
    audio.setResultsMusic(won);
  }

  // ---------------------------------------------------------------------------
  // Match results
  // ---------------------------------------------------------------------------

  private buildResults(): void {
    const s = el('section', 'fe-screen fe-wall fe-results');
    s.innerHTML = `
      <div class="fe-results-confetti" aria-hidden="true"></div>
      <header>
        <p class="fe-results-kicker"></p>
        <h2 class="fe-results-title"></h2>
        <div class="fe-results-score"></div>
      </header>
      <div class="fe-lineup"></div>
      <footer class="fe-wall-foot">
        <div class="fe-hints" data-auto></div>
        <div class="fe-results-actions"></div>
      </footer>`;
    const actions = s.querySelector<HTMLElement>('.fe-results-actions')!;
    const add = (id: string, label: string, primary: boolean, fn: () => void) => {
      const b = el('button', primary ? 'fe-go ready' : 'fe-wall-btn', label);
      b.type = 'button';
      b.dataset.navId = id;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    add('res-rematch', `<b>${t('results.rematch')}</b>`, true, () => this.rematch());
    add('res-fighters', t('results.changeCats'), false, () => {
      this.deps.engine.resetRound(true);
      this.showScreen('select');
    });
    add('res-menu', t('results.mainMenu'), false, () => this.quitToMainMenu());
    this.root.appendChild(s);
    this.screens.set('results', s);
  }

  private syncResultsCopy(): void {
    const s = this.screens.get('results');
    if (!s) return;
    const rematch = s.querySelector('[data-nav-id="res-rematch"]');
    if (rematch) rematch.innerHTML = `<b>${t('results.rematch')}</b>`;
    const fighters = s.querySelector('[data-nav-id="res-fighters"]');
    if (fighters) fighters.textContent = t('results.changeCats');
    const menu = s.querySelector('[data-nav-id="res-menu"]');
    if (menu) menu.textContent = t('results.mainMenu');
  }

  private populateResultsConfetti(container: HTMLElement, accentColor: string): void {
    const colors = ['#ffd166', '#ff6b6b', '#4cc9f0', '#a7f3d0', '#f472b6', '#ffffff', accentColor];
    container.replaceChildren();
    for (let i = 0; i < 42; i++) {
      const piece = document.createElement('i');
      piece.className = 'fe-confetti-piece';
      piece.style.setProperty('--cx', `${(Math.random() * 100).toFixed(1)}%`);
      piece.style.setProperty('--cd', `${(Math.random() * 2.8).toFixed(2)}s`);
      piece.style.setProperty('--ct', `${(2.8 + Math.random() * 2.4).toFixed(2)}s`);
      piece.style.setProperty('--cr', `${Math.round(Math.random() * 360)}deg`);
      piece.style.setProperty('--cc', colors[i % colors.length]);
      piece.style.setProperty('--cs', `${(0.75 + Math.random() * 0.7).toFixed(2)}`);
      container.appendChild(piece);
    }
  }

  private watchForMatchEnd(now: number): void {
    const { engine } = this.deps;
    const w = engine.winnerId;
    if (w === null || w === 'draw') {
      this.resultsAt = 0;
      return;
    }
    const targetWins = this.deps.testPanel.isMatchFinishPreviewActive()
      ? Math.max(1, engine.roundsToWin)
      : this.roundsToWin;
    if (engine.players[w].wins < targetWins) return;
    if (this.resultsAt === 0) {
      const delayMs = engine.dramaticFinish?.isMatchWin
        ? engine.dramaticFinish.resultsDelaySec * 1000
        : RESULTS_DELAY_MS;
      this.resultsAt = now + delayMs;
      document.body.classList.add('fe-match-point');
      this.deps.audio.preloadVictoryMusic();
      return;
    }
    const ready = engine.dramaticFinish?.isMatchWin
      ? engine.dramaticFinish.elapsed >= engine.dramaticFinish.resultsDelaySec
      : now >= this.resultsAt;
    if (ready) this.showResults(w);
  }

  private populateResultsCopy(winner: PlayerId): void {
    const { engine } = this.deps;
    const s = this.screens.get('results')!;
    const p = engine.players[winner];
    const effectiveRounds = this.deps.testPanel.isMatchFinishPreviewActive()
      ? Math.max(1, engine.roundsToWin)
      : this.roundsToWin;
    s.querySelector('.fe-results-kicker')!.textContent =
      effectiveRounds >= 5 ? t('results.grandChampion') : t('results.matchVictory');
    const team = engine.isTeamMode() ? (engine.winnerTeam ?? p.team) : null;
    const nameOf = (pl: (typeof engine.players)[number]) => (pl.isAi ? t('common.cpu') : `P${pl.id + 1}`);
    const winners = team === null ? [p] : engine.players.filter((pl) => pl.team === team);
    const accent = team === null ? PLAYER_COLORS[winner] : TEAM_COLORS[team];

    s.querySelector('.fe-results-title')!.textContent =
      team === null
        ? t('results.catWins', { who: nameOf(p), breed: BREEDS[p.breed].name })
        : t('results.teamWins', { team: teamName(team) });
    const scores =
      team === null
        ? engine.players.map((pl) => ({ who: nameOf(pl), wins: pl.wins, color: PLAYER_COLORS[pl.id] }))
        : engine.teamWins.map((wins, idx) => ({ who: teamName(idx as TeamId), wins, color: TEAM_COLORS[idx] }));
    s.querySelector('.fe-results-score')!.innerHTML = scores
      .map(({ who, wins, color }) => `<span style="--pc:${color}">${who}<b>${wins}</b></span>`)
      .join('');

    const lineup = s.querySelector<HTMLElement>('.fe-lineup')!;
    lineup.replaceChildren(
      ...winners.map((pl) => {
        const color = team === null ? accent : pl.color;
        const spot = catSpot(pl.breed, color, [catTag(nameOf(pl), color, true)]);
        spot.firstElementChild!.classList.add('picked', 'ready');
        return spot;
      })
    );
    shapeLineup(lineup, winners.length, 1);
  }

  private showResults(winner: PlayerId): void {
    const { engine, audio } = this.deps;
    this.lastResultsWinner = winner;
    const s = this.screens.get('results')!;
    const p = engine.players[winner];
    const team = engine.isTeamMode() ? (engine.winnerTeam ?? p.team) : null;
    const accent = team === null ? PLAYER_COLORS[winner] : TEAM_COLORS[team];
    this.populateResultsCopy(winner);

    this.populateResultsConfetti(s.querySelector<HTMLElement>('.fe-results-confetti')!, accent);
    document.body.classList.remove('fe-match-point');
    audio.setResultsMusic(true);
    engine.paused = true;
    this.deps.input.inputBlocked = true;
    this.showScreen('results');
  }

  private rematch(): void {
    const { engine, input, audio } = this.deps;
    audio.setResultsMusic(false);
    this.deps.testPanel.clearMatchFinishPreview();
    const isTest = this.deps.testPanel.isEnabled();
    engine.roundsToWin = isTest ? 0 : this.roundsToWin;
    engine.roundIntroEnabled = !isTest;
    engine.paused = false;
    engine.nextRound(true);
    input.inputBlocked = false;
    this.resultsAt = 0;
    this.showScreen('none');
  }
}
