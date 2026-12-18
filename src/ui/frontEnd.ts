import { AiManager } from '../ai';
import { ARENA_MAPS, getArenaVariants, LIVING_OPENING, WALL_THICKNESS } from '../arena';
import { SoundEffects } from '../audio';
import { BREED_STATS, getBreedStats } from '../breedStats';
import { GameEngine } from '../engine';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { InputManager, MenuPadState } from '../input/inputManager';
import { BREED_ORDER, BREEDS, drawCatPortrait } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { BREED_SKILLS, SKILL_NAMES } from '../skills';
import { readStorage, writeStorage } from '../storage';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABELS,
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
import { getTeamMemberColor, PLAYER_COLORS, TEAM_COLORS, TEAM_NAMES } from './players';

/**
 * Front end: boot / loading → title ("press any button") → main menu → fighter select →
 * choose teams → stage select → VS splash → match → match results. The pause menu is reused
 * (in a reduced "front-end" mode) for Options and How to Play.
 *
 * The game has a single mode: Red vs Blue team brawl.
 *   1. Fighter select — humans only (no AI yet): join, pick a cat, lock in.
 *   2. Choose Teams — every player moves their card ◀ Red / ▶ Blue and confirms; AI cats can be
 *      added to either side at any time (LB / RB, or “+ AI” which fills the smaller side),
 *      up to 5 cats per team.
 *   3. Stage select → VS → match (Red spawns left, Blue right, no friendly fire).
 */

type Screen = 'boot' | 'title' | 'main' | 'select' | 'teams' | 'stage' | 'vs' | 'results' | 'none';
type MatchMode = 'random-ft5' | 'specific-single';
type StageStep = 'mode' | 'random-size' | 'specific-map' | 'specific-size';

/** Max cats per side in Team Battle (5 v 5). */
const TEAM_MAX = Math.floor(MAX_PLAYERS / 2);
const TOAST_MS = 1800;

const CPU_DIFF_STORAGE_KEY = 'kitty_brawl_cpu_difficulty';
const SIZE_LABELS: Record<ArenaSize, string> = { small: 'Small', large: 'Large' };
const RANDOM = 'random' as const;
type RosterEntry = CatBreed | typeof RANDOM;
const ROSTER: RosterEntry[] = [...BREED_ORDER, RANDOM];

const ASSET_BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const asset = (p: string) => `${ASSET_BASE}${p}`;

/** Every breed now has a 3D model and portrait. */
const MODEL_BREEDS = BREED_ORDER;
const MODEL_FILES = MODEL_BREEDS.map((b) => `models/${b}.glb`);

const CONTROLLER_TIP =
  '🎮 <b>Best with a controller!</b> No gamepad handy? Scan the <b>Phone QR</b> in the menu to turn any phone into a controller.';

const TIPS = [
  CONTROLLER_TIP,
  'Hold <b>Jump</b> when your skill meter glows to unleash your cat’s signature move.',
  'Hold <b>Spring</b> to aim. Release to throw — the stick and the button can be released in any order, and the stick never walks your cat while Spring is held.',
  'Missed Toy Springs land on the floor — anyone can scoop them back up.',
  'Energy spent on <b>Dash</b> charges your skill. Eat treats or kibble to refuel.',
  'Jump onto sofas and tables to dodge — cats at different heights can still hit each other.',
  'Hold <b>Paw</b> away from food to groom yourself — or face a nearby injured teammate to lick them back to health — with a Healing Pack.',
  'Nine Lives halves incoming damage. You can have both a shield and Zoomies Fury.',
  'Springs can bonk their own thrower after a wall bounce. Aim with care!',
];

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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = src;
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
  /** Default false for a clean beginner-friendly roster; toggled via the 📊 Stats button. */
  private showStats = false;
  /** Team lobby: transient hint (“Red team is full”, “Pick a side first”…). */
  private toastTimer = 0;
  /** Floating unlock pill shown outside title/boot if browser autoplay still blocks Web Audio (e.g. gamepad entry). */
  private soundPill: HTMLButtonElement;

  constructor(private readonly deps: FrontEndDeps) {
    this.root = document.getElementById('fe-root') as HTMLElement;
    this.cpuDifficulty = parseAiDifficulty(readStorage(CPU_DIFF_STORAGE_KEY)) ?? DEFAULT_AI_DIFFICULTY;

    this.nav = new MenuNavigator(deps.input, {
      getScope: () =>
        this.deps.menu.isOpen() ||
        this.deps.isPhoneModalOpen() ||
        !['main', 'stage', 'results'].includes(this.screen)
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

    this.screens.set('boot', this.root.querySelector<HTMLElement>('.fe-boot')!);
    this.buildTitle();
    this.buildMain();
    this.buildSelect();
    this.buildTeams();
    this.buildStage();
    this.buildVs();
    this.buildResults();

    this.soundPill = el('button', 'fe-sound-pill hidden', '🔈 Click or press a key to turn on sound');
    this.soundPill.type = 'button';
    this.soundPill.addEventListener('click', () => this.deps.audio.unlock());
    document.body.appendChild(this.soundPill);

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
    return ['boot', 'title', 'main', 'select', 'teams', 'stage'].includes(this.screen);
  }

  /** Target wins for the current match (5 in Random Map, 1 in Specific Map). */
  getRoundsToWin(): number {
    return this.roundsToWin;
  }

  /** The match is decided: the KO screen must not start another round. */
  blocksRoundConfirm(): boolean {
    return this.screen === 'results' || this.resultsAt > 0;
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
    return entry === RANDOM ? 'Random' : BREEDS[entry].name;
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
    if (this.screen === 'title') this.updateTitle(now);
    else if (this.screen === 'select') this.updateSelect(now);
    else if (this.screen === 'teams') this.updateTeams(now);
    else if (this.screen === 'vs') {
      if (now >= this.vsTimer) this.startMatch();
    } else if (this.screen === 'boot') {
      if (now >= this.tipTimer) this.rotateTip(now);
    }
    if (['main', 'stage', 'results'].includes(this.screen)) this.nav.update(now);
  }

  // ---------------------------------------------------------------------------
  // Screen switching
  // ---------------------------------------------------------------------------

  private showScreen(next: Screen): void {
    const prev = this.screen;
    if (prev === 'results' && next !== 'results') {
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

    const navScreens: Screen[] = ['main', 'stage', 'results'];
    this.nav.setActive(navScreens.includes(next));
    if (next === 'main') {
      this.syncingSlots = true;
      try {
        this.deps.input.compactConnectedGamepads();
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
    } else if (next === 'results') {
      this.nav.focusFirstIn(this.screens.get('results')!);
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
      <span>${move} Move</span>
      <span>${hintCap(m, 'confirm')} Select</span>
      <span>${hintCap(m, 'back')} Back</span>`;
    this.root.querySelectorAll<HTMLElement>('.fe-hints[data-auto]').forEach((h) => (h.innerHTML = html));
  }

  // ---------------------------------------------------------------------------
  // Boot / loading
  // ---------------------------------------------------------------------------

  private async boot(): Promise<void> {
    if (this.deps.replayPanel.directEntry) {
      await this.deps.render3d.preload(this.deps.engine);
      this.enterReplayMode();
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
    boot.querySelector('.fe-boot-tip')?.classList.remove('hidden');
    const hasPadAtBoot =
      this.deps.input.getConnectedGamepads().length > 0 ||
      this.deps.input.getConnectedPhoneCount() > 0;
    this.rotateTip(performance.now(), !hasPadAtBoot);

    const tasks: { label: string; weight: number; progress: number }[] = [];
    const track = (label: string, weight: number) => {
      const t = { label, weight, progress: 0 };
      tasks.push(t);
      return (f: number) => {
        t.progress = f;
        const total = tasks.reduce((a, b) => a + b.weight, 0);
        const done = tasks.reduce((a, b) => a + b.weight * b.progress, 0);
        const frac = done / total;
        bar.style.width = `${(frac * 100).toFixed(1)}%`;
        pct.textContent = `${Math.floor(frac * 100)}%`;
        const pending = tasks.find((x) => x.progress < 1);
        status.textContent = pending ? pending.label : 'Ready!';
      };
    };

    const started = performance.now();
    const images = [
      'ui/title-keyart.webp',
      'ui/menu-bg.webp',
      'ui/logo.webp',
      ...ARENA_MAPS.map((m) => `ui/arena-${m.id}.webp`),
      ...MODEL_BREEDS.map((b) => `models/${b}-portrait.png`),
    ];
    const work: Promise<void>[] = [];
    const engineProgress = track('Warming up the 3D engine…', 6);
    work.push(this.deps.render3d.preload(this.deps.engine).then(() => engineProgress(1)));
    for (const file of MODEL_FILES) {
      const name = file.replace('models/', '').replace('.glb', '');
      const p = track(`Grooming ${name[0].toUpperCase()}${name.slice(1)}…`, 3);
      work.push(fetchWithProgress(asset(file), p));
    }
    const art = track('Fluffing the cushions…', 2);
    let artDone = 0;
    work.push(
      ...images.map((src) =>
        preloadImage(asset(src)).then(() => art(++artDone / images.length))
      )
    );
    work.push(fetchWithProgress(asset('audio/music/menu.mp3'), track('Tuning the purr…', 1)));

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
      tip.innerHTML = CONTROLLER_TIP;
    } else {
      const i = Math.floor(Math.random() * TIPS.length);
      tip.innerHTML = TIPS[i];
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
      <div class="fe-press">Press any button</div>
      <div class="fe-pad-hint">🎮 Best with a controller &mdash; no pad? Use your phone! 📱</div>
      <div class="fe-sound-hint hidden">🔈 Click or press a key to turn on sound</div>
      <div class="fe-title-foot"><span>Couch party brawler for 2–10 players</span><span>v0.2.0</span></div>`;
    const fsBtn = el('button', 'fe-fullscreen-btn');
    fsBtn.type = 'button';
    fsBtn.dataset.navSkip = '';
    bindFullscreenButton(fsBtn, { stopPointerDown: true });
    s.appendChild(fsBtn);
    s.addEventListener('pointerdown', () => this.advanceFromTitle());
    this.root.appendChild(s);
    this.screens.set('title', s);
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
          <span class="fe-pad-banner-icons" aria-hidden="true">🎮📱</span>
          <span class="fe-pad-banner-copy">
            <b>Best played with a controller</b>
            <small>Plug in a gamepad, or scan a QR code to use your phone as one.</small>
          </span>
          <span class="fe-pad-banner-cta">Phone QR →</span>
        </button>
      </div>
      <div class="fe-main-foot">
        <div class="fe-devices"></div>
        <div class="fe-hints" data-auto></div>
      </div>`;
    const list = s.querySelector<HTMLElement>('.fe-main-list')!;

    const item = (id: string, icon: string, title: string, sub: string, onClick: () => void) => {
      const b = el('button', 'fe-main-item');
      b.type = 'button';
      b.dataset.navId = id;
      b.innerHTML = `<span class="fe-main-icon">${icon}</span><span class="fe-main-text"><b>${title}</b><small>${sub}</small></span>`;
      b.addEventListener('click', onClick);
      list.appendChild(b);
      return b;
    };

    item('main-play', '⚔️', 'Play', 'Red vs Blue team brawl · 1–10 players, add AI cats to either side', () =>
      this.showScreen('select')
    ).dataset.navDefault = '';

    item('main-options', '⚙️', 'Options', 'Controls, audio, graphics & gameplay', () =>
      this.openMenuPanel('options')
    );
    item('main-controls', '🎮', 'Controls', 'Gamepads, phone controllers & button remapping', () =>
      this.openMenuPanel('controls')
    );

    s.querySelector('.fe-pad-banner')!.addEventListener('click', () => this.deps.openPhoneModal());

    const fsBtn = el('button', 'fe-fullscreen-btn');
    fsBtn.type = 'button';
    fsBtn.dataset.navSkip = '';
    bindFullscreenButton(fsBtn);
    s.appendChild(fsBtn);

    this.root.appendChild(s);
    this.screens.set('main', s);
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
    const qrChip = el(
      'button',
      'fe-device-chip fe-phone-chip',
      `<span>📱 ${phoneCount} Phone${phoneCount === 1 ? '' : 's'} · QR</span>`
    );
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
    }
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

  private buildSelect(): void {
    const s = el('section', 'fe-screen fe-select');
    s.innerHTML = `
      <div class="fe-select-bg"></div>
      <header class="fe-select-head">
        <div class="fe-select-head-left">
          <h2>Choose Your Kitty</h2>
          <span class="fe-select-mode"></span>
        </div>
        <div class="fe-select-tools">
          <span class="fe-slot-counter"></span>
          <span class="fe-ready-counter"></span>
          <button type="button" class="fe-tool-btn" data-action="add-human">+ Player</button>
          <button type="button" class="fe-tool-btn fe-tool-remove" data-action="remove-human" title="Remove human player (down to 1P)">− Player</button>
          <button type="button" class="fe-tool-btn fe-tool-stats" data-action="toggle-stats" aria-pressed="false" title="Toggle detailed cat stats">📊 Stats</button>
          <button type="button" class="fe-tool-btn fe-tool-phone" data-action="phone-qr">📱 Phone QR</button>
        </div>
      </header>
      <div class="fe-roster"></div>
      <div class="fe-ready-bar hidden"><span>Ready to brawl!</span><em></em></div>
      <footer class="fe-select-foot"><span class="fe-select-help"></span></footer>`;
    s.querySelector('.fe-ready-bar')!.addEventListener('click', () => {
      if (this.allLocked()) this.advanceFromSelect();
    });
    s.querySelector('[data-action="add-human"]')!.addEventListener('click', () => {
      this.addPlayer();
    });
    s.querySelector('[data-action="remove-human"]')!.addEventListener('click', () =>
      this.removeHumanSlot()
    );
    s.querySelector('[data-action="toggle-stats"]')!.addEventListener('click', () => {
      this.showStats = !this.showStats;
      this.renderSelect();
    });
    s.querySelector('[data-action="phone-qr"]')!.addEventListener('click', () => this.deps.openPhoneModal());
    this.root.appendChild(s);
    this.screens.set('select', s);
  }

  private renderSelect(): void {
    const s = this.screens.get('select')!;
    const { input } = this.deps;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const phoneCount = input.getConnectedPhoneCount();
    const lockedCount = this.slots.filter((slot) => slot.locked).length;
    const ready = this.allLocked();

    const humanTotal = this.humanCount();
    const cpuTotal = this.slots.length - humanTotal;
    s.querySelector('.fe-select-mode')!.textContent =
      'Red vs Blue · Step 1 of 3: pick your kitty';
    s.querySelector('.fe-slot-counter')!.textContent =
      cpuTotal > 0 ? `${humanTotal}P + ${cpuTotal} CPU` : `${humanTotal}P`;
    const readyCounter = s.querySelector<HTMLElement>('.fe-ready-counter')!;
    readyCounter.textContent = ready
      ? `✓ ${lockedCount} / ${this.slots.length} Ready`
      : `${lockedCount} / ${this.slots.length} Ready`;
    readyCounter.classList.toggle('all-ready', ready);

    const addHumanBtn = s.querySelector<HTMLButtonElement>('[data-action="add-human"]')!;
    const removeHumanBtn = s.querySelector<HTMLButtonElement>('[data-action="remove-human"]')!;
    const statsBtn = s.querySelector<HTMLButtonElement>('[data-action="toggle-stats"]')!;
    const phoneBtn = s.querySelector<HTMLButtonElement>('[data-action="phone-qr"]')!;
    const onPad = this.hintMode.kind === 'gamepad';
    addHumanBtn.innerHTML = `${hintCap(this.hintMode, 'addCpu')} ${onPad ? '+ ' : ''}Player`;
    removeHumanBtn.innerHTML = `${hintCap(this.hintMode, 'removeCpu')} ${onPad ? '− ' : ''}P${humanTotal}`;
    addHumanBtn.title = 'Use a spare controller, WASD or arrows, then pair a phone';
    removeHumanBtn.title = `Remove P${humanTotal}`;
    addHumanBtn.disabled = this.slots.length >= MAX_PLAYERS;
    removeHumanBtn.classList.toggle('hidden', humanTotal <= 1);
    statsBtn.classList.toggle('active', this.showStats);
    statsBtn.setAttribute('aria-pressed', String(this.showStats));
    statsBtn.innerHTML = `${onPad ? hintCap(this.hintMode, 'lb') : '<kbd>Tab</kbd>'} Stats${this.showStats ? ' ✓' : ''}`;
    const hasControllerOrPhone =
      input.getConnectedGamepads().length > 0 || phoneCount > 0;
    phoneBtn.innerHTML = `${onPad ? hintCap(this.hintMode, 'rb') : '<kbd>P</kbd>'} Phones${phoneCount ? ` (${phoneCount})` : ''} · QR`;
    phoneBtn.classList.toggle('recommend-pulse', !hasControllerOrPhone);
    // Roster cards: clean gallery by default, or 3-row detailed view when 📊 Stats is toggled on
    const roster = s.querySelector<HTMLElement>('.fe-roster')!;
    roster.classList.toggle('show-stats', this.showStats);
    roster.innerHTML = '';
    const statBarPct = (mult: number, minMult: number, maxMult: number): number => {
      const t = (mult - minMult) / Math.max(0.01, maxMult - minMult);
      return Math.round(24 + Math.max(0, Math.min(1, t)) * 76);
    };
    const statTier = (mult: number): string =>
      mult >= 1.06 ? ' high' : mult <= 0.94 ? ' low' : '';

    ROSTER.forEach((entry, idx) => {
      const cardSlots: { slot: SlotState; pid: PlayerId }[] = [];
      this.slots.forEach((slot, pid) => {
        const picking = !slot.locked && this.activeSlotFor(slot.pickedBy) === pid;
        if (slot.cursor !== idx || (!picking && !slot.locked)) return;
        cardSlots.push({ slot, pid });
      });
      const ringColor = cardSlots.length > 0 ? PLAYER_COLORS[cardSlots[0].pid] : '#ffd166';

      const card = el('button', 'fe-card' + (entry === RANDOM ? ' random' : ''));
      card.type = 'button';
      if (entry === RANDOM) {
        card.innerHTML =
          '<div class="fe-card-top random-top"><div class="fe-card-random"><span>?</span></div><div class="fe-card-skill">✦ Surprise Cat</div></div>' +
          '<div class="fe-card-foot"><span class="fe-card-name">Random</span></div>';
      } else {
        const profile = BREED_STATS[entry];
        const skill = BREED_SKILLS[entry] ? SKILL_NAMES[BREED_SKILLS[entry]!] : null;
        const art = el('div', 'fe-card-art');
        const cv = el('canvas');
        cv.width = Math.round(320 * dpr);
        cv.height = Math.round(274 * dpr);
        drawCatPortrait(cv, entry, ringColor, '#ffffff', idx * 0.7);
        art.appendChild(cv);

        const top = el('div', 'fe-card-top' + (this.showStats ? ' with-stats' : ''));
        if (this.showStats) {
          const stats = getBreedStats(entry, this.deps.engine.config);
          const left = el('div', 'fe-card-left');
          const statsEl = el('div', 'fe-card-stats');
          const rows: { key: string; label: string; val: number; mult: number; min: number; max: number }[] = [
            { key: 'hp', label: 'HP', val: stats.maxHp, mult: profile.hpMult, min: 0.8, max: 1.3 },
            { key: 'en', label: 'EN', val: stats.maxEnergy, mult: profile.energyMult, min: 0.85, max: 1.3 },
            { key: 'atk', label: 'ATK', val: Math.round(stats.meleeDamage), mult: profile.meleeMult, min: 0.78, max: 1.28 },
            { key: 'spr', label: 'SPR', val: Math.round(stats.springDamage), mult: profile.springMult, min: 0.82, max: 1.32 },
            { key: 'spd', label: 'SPD', val: stats.maxSpeed, mult: profile.speedMult, min: 0.84, max: 1.16 },
          ];
          for (const r of rows) {
            const pct = statBarPct(r.mult, r.min, r.max);
            const tier = statTier(r.mult);
            const row = el(
              'div',
              `fe-stat-row fe-stat-${r.key}${tier}`,
              `<span class="fe-stat-lbl">${r.label}</span>` +
                `<span class="fe-stat-bar"><i class="fe-stat-fill" style="width:${pct}%"></i></span>` +
                `<span class="fe-stat-val">${r.val}</span>`
            );
            statsEl.appendChild(row);
          }

          left.append(statsEl);
          if (skill) {
            left.append(el('div', 'fe-card-skill', `✦ ${skill}`));
          }
          top.append(left, art);
        } else {
          top.append(art);
        }

        const foot = el('div', 'fe-card-foot');
        foot.append(el('span', 'fe-card-name', BREEDS[entry].name));
        card.append(top, foot);
      }

      const tokens = el('div', 'fe-card-tokens');
      cardSlots.forEach(({ slot, pid }) => {
        const device = input.getPlayerDeviceSummary(pid);
        const keys = !slot.locked && device.kind === 'keyboard' ? ` · ${device.shortLabel}` : '';
        const baseLabel = slot.human ? `P${pid + 1}${keys}` : `C${pid + 1}`;
        const label = slot.locked
          ? cardSlots.length === 1
            ? `✓ ${baseLabel} READY${slot.randomPick ? ' 🎲' : ''}`
            : `${baseLabel} ✓`
          : baseLabel;
        const t = el('span', 'fe-token' + (slot.locked ? ' locked' : ''), label);
        t.style.setProperty('--pc', PLAYER_COLORS[pid]);
        if (slot.locked) {
          t.title = `${baseLabel} Ready (click to change)`;
          t.addEventListener('click', (e) => {
            e.stopPropagation();
            slot.locked = false;
            slot.randomPick = false;
            slot.autoCpu = false;
            slot.cursor = Math.max(0, ROSTER.indexOf(slot.breed));
            this.resolveCursorCollisions();
            this.renderSelect();
          });
        }
        tokens.appendChild(t);
      });
      card.appendChild(tokens);

      if (cardSlots.length > 0) {
        card.style.setProperty('--pc', PLAYER_COLORS[cardSlots[0].pid]);
        card.classList.add('hovered');
        if (cardSlots.every(({ slot }) => slot.locked)) {
          card.classList.add('ready');
          if (entry !== RANDOM) card.setAttribute('aria-disabled', 'true');
        }
      }
      card.addEventListener('click', () => this.clickRoster(idx));
      roster.appendChild(card);
    });

    const bar = s.querySelector<HTMLElement>('.fe-ready-bar')!;
    bar.classList.toggle('hidden', !ready);
    bar.querySelector('em')!.innerHTML = `Press ${hintCap(this.hintMode, 'confirm')} to choose teams`;
    const helpEl = s.querySelector<HTMLElement>('.fe-select-help')!;
    const padNudge = !hasControllerOrPhone
      ? `<button type="button" class="fe-help-pad-tip">🎮 Controller recommended — no pad? Scan <b>Phones · QR</b></button> · `
      : '';
    helpEl.innerHTML = `${padNudge}Choose kitty · ${hintCap(this.hintMode, 'confirm')} lock in · ${hintCap(this.hintMode, 'back')} undo / back · AI cats are added on the next screen · New pad/phone? Press <b>A / ✕</b> to join`;
    helpEl.querySelector('.fe-help-pad-tip')?.addEventListener('click', () => {
      this.deps.openPhoneModal();
    });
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

  /** Groups rendered roster cards into visual rows with horizontal centers (supports staggered 4-3-4). */
  private rosterVisualRows(): { idx: number; cx: number }[][] {
    const cards = Array.from(
      this.screens.get('select')!.querySelectorAll<HTMLElement>('.fe-card')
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
      this.toast(`P${pid + 1} is ready — press B to change sides`);
      return;
    }
    let next: TeamId | null = slot.team;
    if (slot.team === null) next = dir < 0 ? 0 : 1;
    else if (slot.team === 0 && dir > 0) next = null;
    else if (slot.team === 1 && dir < 0) next = null;
    if (next === slot.team) return;
    if (next !== null && this.teamCount(next) >= TEAM_MAX) {
      this.toast(`${TEAM_NAMES[next]} team is full (${TEAM_MAX}/${TEAM_MAX})`);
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
        this.toast('Both teams are full');
        return;
      }
      slot.team = pick;
    } else if (!slot.teamReady) {
      slot.teamReady = true;
      if (!this.teamsReady()) {
        if (this.teamCount(0) === 0 || this.teamCount(1) === 0) {
          const empty: TeamId = this.teamCount(0) === 0 ? 0 : 1;
          this.toast(`${TEAM_NAMES[empty]} team needs a cat — add AI or switch sides`);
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
      this.toast(`Lobby is full (${MAX_PLAYERS} cats)`);
      return false;
    }
    if (this.teamCount(team) >= TEAM_MAX) {
      this.toast(`${TEAM_NAMES[team]} team is full (${TEAM_MAX}/${TEAM_MAX})`);
      return false;
    }
    if (!this.pushAutoCpuSlot(team)) {
      this.toast('No free cats left for an AI');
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
      this.toast(team === null ? 'No AI cats to remove' : `No AI on ${TEAM_NAMES[team]} team`);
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
      this.toast('Everyone already confirmed a side');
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
    const s = el('section', 'fe-screen fe-select fe-teams');
    const sideCol = (team: TeamId) => `
      <div class="fe-team-col ${team === 0 ? 'red' : 'blue'}" data-team="${team}" style="--tc:${TEAM_COLORS[team]}">
        <div class="fe-team-head"><b>${TEAM_NAMES[team]} Team</b><span class="fe-team-count"></span></div>
        <div class="fe-team-list"></div>
        <div class="fe-team-ai-row">
          <button type="button" class="fe-team-ai-btn" data-action="add-ai" data-team="${team}"></button>
          <button type="button" class="fe-team-ai-btn minus" data-action="remove-ai" data-team="${team}"></button>
        </div>
      </div>`;
    s.innerHTML = `
      <div class="fe-select-bg"></div>
      <header class="fe-select-head">
        <div class="fe-select-head-left">
          <h2>Choose Teams</h2>
          <span class="fe-select-mode"></span>
        </div>
        <div class="fe-select-tools">
          <span class="fe-ready-counter"></span>
          <button type="button" class="fe-tool-btn" data-action="shuffle" title="Randomly split players who haven't confirmed"></button>
          <button type="button" class="fe-tool-btn fe-tool-diff" data-action="toggle-diff" title="Switch AI difficulty (Easy / Medium / Difficult)"></button>
          <button type="button" class="fe-tool-btn fe-tool-phone" data-action="phone-qr"></button>
        </div>
      </header>
      <div class="fe-teams-board">
        ${sideCol(0)}
        <div class="fe-team-col bench">
          <div class="fe-team-head"><b>Choose a Side</b><span class="fe-team-count"></span></div>
          <div class="fe-team-list"></div>
          <div class="fe-team-bench-hint"></div>
        </div>
        ${sideCol(1)}
      </div>
      <div class="fe-team-toast hidden"></div>
      <div class="fe-ready-bar fe-team-ready hidden"><span>Teams Locked!</span><em></em></div>
      <footer class="fe-select-foot"><span class="fe-select-help"></span></footer>`;

    s.querySelector('.fe-ready-bar')!.addEventListener('click', () => {
      if (this.teamsReady()) this.showScreen('stage');
    });
    s.querySelectorAll<HTMLButtonElement>('[data-action="add-ai"]').forEach((b) =>
      b.addEventListener('click', () => this.addTeamAi(Number(b.dataset.team) as TeamId))
    );
    s.querySelectorAll<HTMLButtonElement>('[data-action="remove-ai"]').forEach((b) =>
      b.addEventListener('click', () => this.removeTeamAi(Number(b.dataset.team) as TeamId))
    );
    s.querySelector('[data-action="shuffle"]')!.addEventListener('click', () => this.shuffleTeams());
    s.querySelector('[data-action="toggle-diff"]')!.addEventListener('click', () => this.toggleCpuDifficulty());
    s.querySelector('[data-action="phone-qr"]')!.addEventListener('click', () => this.deps.openPhoneModal());
    this.root.appendChild(s);
    this.screens.set('teams', s);
  }

  private renderTeams(): void {
    const s = this.screens.get('teams')!;
    const m = this.hintMode;
    const red = this.teamCount(0);
    const blue = this.teamCount(1);
    const humans = this.slots.filter((x) => x.human);
    const readyHumans = humans.filter((x) => x.teamReady && x.team !== null).length;
    const ready = this.teamsReady();
    const diffName = AI_DIFFICULTY_LABELS[this.cpuDifficulty];

    s.querySelector('.fe-select-mode')!.textContent =
      `Red vs Blue · Step 2 of 3: pick a side · ${red} v ${blue}`;
    const counter = s.querySelector<HTMLElement>('.fe-ready-counter')!;
    counter.textContent = `${ready ? '✓ ' : ''}${readyHumans} / ${humans.length} Ready`;
    counter.classList.toggle('all-ready', ready);

    const shuffleCap = m.kind === 'keyboard' ? '<kbd>\\</kbd>' : hintCap(m, 'addCpu');
    s.querySelector<HTMLButtonElement>('[data-action="shuffle"]')!.innerHTML = `${shuffleCap}<span>🔀 Random Teams</span>`;
    const hasAi = this.slots.some((x) => !x.human);
    const diffBtn = s.querySelector<HTMLButtonElement>('[data-action="toggle-diff"]')!;
    // AI difficulty only matters once there is at least one AI cat
    diffBtn.classList.toggle('hidden', !hasAi);
    for (const tier of AI_DIFFICULTIES) diffBtn.classList.toggle(`is-${tier}`, this.cpuDifficulty === tier);
    diffBtn.innerHTML = `${hintCap(m, 'teamDiff')}<span>🤖 AI: ${diffName}</span>`;
    const phoneCount = this.deps.input.getConnectedPhoneCount();
    s.querySelector<HTMLButtonElement>('[data-action="phone-qr"]')!.innerHTML =
      `<kbd>${m.kind === 'gamepad' ? '↑' : 'P'}</kbd> Phones${phoneCount ? ` (${phoneCount})` : ''} · QR`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cols = s.querySelectorAll<HTMLElement>('.fe-team-col');
    const lists = {
      red: cols[0].querySelector<HTMLElement>('.fe-team-list')!,
      bench: cols[1].querySelector<HTMLElement>('.fe-team-list')!,
      blue: cols[2].querySelector<HTMLElement>('.fe-team-list')!,
    };
    Object.values(lists).forEach((l) => (l.innerHTML = ''));

    this.slots.forEach((slot, pid) => {
      const color = this.teamSlotColor(pid);
      const card = el(
        'div',
        'fe-team-card' + (slot.human ? '' : ' ai') + (slot.human && slot.teamReady ? ' ready' : '')
      );
      card.style.setProperty('--pc', color);
      const cv = el('canvas');
      cv.width = Math.round(96 * dpr);
      cv.height = Math.round(82 * dpr);
      drawCatPortrait(cv, slot.breed, color, '#ffffff', pid * 0.7);
      const info = el('div', 'fe-team-card-info');
      const tag = slot.human ? `P${pid + 1}` : 'CPU';
      let status: string;
      if (!slot.human) status = `🤖 ${diffName} AI`;
      else if (slot.team === null) status = `${hintCap(m, 'confirm')} auto-pick · ◀ Red · Blue ▶`;
      else if (slot.teamReady) status = '✓ READY';
      else status = `${hintCap(m, 'confirm')} confirm side`;
      info.innerHTML = `<span class="fe-team-tag">${tag}</span><b></b><small>${status}</small>`;
      info.querySelector('b')!.textContent = BREEDS[slot.breed].name;

      if (slot.human) {
        const left = el('button', 'fe-team-arrow left', '◀');
        const right = el('button', 'fe-team-arrow right', '▶');
        left.type = right.type = 'button';
        left.title = slot.team === 1 ? 'Back to bench' : 'Join Red team';
        right.title = slot.team === 0 ? 'Back to bench' : 'Join Blue team';
        left.disabled = slot.team === 0 || slot.teamReady;
        right.disabled = slot.team === 1 || slot.teamReady;
        left.addEventListener('click', (e) => {
          e.stopPropagation();
          this.moveTeam(pid, -1);
        });
        right.addEventListener('click', (e) => {
          e.stopPropagation();
          this.moveTeam(pid, 1);
        });
        card.addEventListener('click', () => {
          if (slot.teamReady) {
            slot.teamReady = false;
            this.renderTeams();
          } else this.teamConfirm(pid);
        });
        card.append(left, cv, info, right);
      } else {
        const tools = el('div', 'fe-team-ai-tools');
        const reroll = el('button', 'fe-team-mini', '🎲');
        reroll.type = 'button';
        reroll.title = 'Give this AI a different cat';
        reroll.addEventListener('click', () => this.rerollAi(pid));
        const remove = el('button', 'fe-team-mini remove', '✕');
        remove.type = 'button';
        remove.title = 'Remove this AI';
        remove.addEventListener('click', () => this.removeTeamAi(slot.team, pid));
        tools.append(reroll, remove);
        card.append(cv, info, tools);
      }
      (slot.team === 0 ? lists.red : slot.team === 1 ? lists.blue : lists.bench).appendChild(card);
    });

    // Empty-slot placeholders keep each side's capacity readable at a glance
    ([0, 1] as TeamId[]).forEach((team) => {
      const list = team === 0 ? lists.red : lists.blue;
      const n = this.teamCount(team);
      if (n === 0) list.appendChild(el('div', 'fe-team-empty', 'No cats yet'));
      cols[team === 0 ? 0 : 2].querySelector('.fe-team-count')!.textContent = `${n} / ${TEAM_MAX}`;
      const add = cols[team === 0 ? 0 : 2].querySelector<HTMLButtonElement>('[data-action="add-ai"]')!;
      add.innerHTML = `${hintCap(m, team === 0 ? 'lb' : 'rb')}<span>+ Add AI</span>`;
      add.disabled = n >= TEAM_MAX || this.slots.length >= MAX_PLAYERS;
      const rem = cols[team === 0 ? 0 : 2].querySelector<HTMLButtonElement>('[data-action="remove-ai"]')!;
      rem.innerHTML = `${hintCap(m, team === 0 ? 'lt' : 'rt')}<span>− AI</span>`;
      rem.classList.toggle('hidden', !this.slots.some((x) => !x.human && x.team === team));
    });
    const benchN = this.slots.filter((x) => x.team === null).length;
    cols[1].querySelector('.fe-team-count')!.textContent = benchN > 0 ? `${benchN} waiting` : '';
    cols[1].classList.toggle('empty', benchN === 0);
    cols[1].querySelector('.fe-team-bench-hint')!.innerHTML =
      benchN > 0
        ? `Move <b>◀</b> to join Red or <b>▶</b> to join Blue`
        : red === 0 || blue === 0
          ? `Both sides need at least one cat — add AI with ${hintCap(m, red === 0 ? 'lb' : 'rb')}`
          : 'Everyone has picked a side';

    const bar = s.querySelector<HTMLElement>('.fe-ready-bar')!;
    bar.classList.toggle('hidden', !ready);
    const uneven = red !== blue ? ` · ⚠ uneven teams` : '';
    bar.querySelector('span')!.textContent = `Red ${red} vs ${blue} Blue`;
    bar.querySelector('em')!.innerHTML = `Press ${hintCap(m, 'confirm')} to choose game mode${uneven}`;

    const kb = m.kind === 'keyboard';
    s.querySelector('.fe-select-help')!.innerHTML = [
      `${kb ? '← →' : '◀ ▶'} pick side`,
      `${hintCap(m, 'confirm')} confirm`,
      `${hintCap(m, 'back')} undo / back`,
      `${hintCap(m, 'lb')} / ${hintCap(m, 'rb')} +AI Red / Blue · ${hintCap(m, 'lt')} / ${hintCap(m, 'rt')} −AI`,
      `${m.kind === 'keyboard' ? '<kbd>\\</kbd>' : hintCap(m, 'addCpu')} random teams`,
      hasAi ? `${hintCap(m, 'teamDiff')} AI difficulty` : '',
      'New pad/phone? Press <b>A / ✕</b> to join',
    ]
      .filter(Boolean)
      .join(' · ');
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
    const s = el('section', 'fe-screen fe-stage');
    s.innerHTML = `
      <div class="fe-select-bg"></div>
      <header class="fe-select-head"><h2>Choose Game Mode</h2><span class="fe-select-mode"></span></header>
      <div class="fe-stage-grid"></div>
      <div class="fe-stage-opts"></div>
      <footer class="fe-select-foot"><div class="fe-hints" data-auto></div></footer>`;
    this.root.appendChild(s);
    this.screens.set('stage', s);
  }

  private teamMatchupSummary(): string {
    const side = (team: TeamId) =>
      this.slots
        .map((slot, pid) => ({ slot, pid }))
        .filter(({ slot }) => slot.team === team)
        .map(({ slot, pid }) => `${slot.human ? `P${pid + 1}` : 'CPU'} ${BREEDS[slot.breed].name}`)
        .join(', ');
    return `RED: ${side(0)}   vs   BLUE: ${side(1)}`;
  }

  private renderModeSelect(): void {
    this.stageStep = 'mode';
    this.sizePickerFor = null;
    const s = this.screens.get('stage')!;
    s.classList.add('choosing-mode');
    s.classList.remove('choosing-size');
    s.querySelector('h2')!.textContent = 'Choose Game Mode';
    s.querySelector('.fe-select-mode')!.textContent = this.teamMatchupSummary();

    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.replaceChildren();

    const randomCard = el('button', 'fe-stage-card fe-mode-card fe-mode-random');
    randomCard.type = 'button';
    randomCard.dataset.navId = 'mode-random';
    randomCard.dataset.navDefault = '';
    randomCard.innerHTML = `
      <div class="fe-mode-art">
        <span class="fe-mode-icon" aria-hidden="true">🎲</span>
        <div class="fe-mode-pills">
          <span class="fe-mode-pill gold">🏆 First to 5 Wins</span>
          <span class="fe-mode-pill">🔀 New Map Every Round</span>
        </div>
      </div>
      <div class="fe-mode-body">
        <div class="fe-mode-title">Random Map</div>
        <p class="fe-mode-desc">Battle across random stages each round until one team reaches 5 wins. Pick Small or Large map size next.</p>
      </div>`;
    randomCard.addEventListener('click', () => {
      this.matchMode = 'random-ft5';
      this.roundsToWin = 5;
      this.renderRandomSizePicker();
    });

    const specificCard = el('button', 'fe-stage-card fe-mode-card fe-mode-specific');
    specificCard.type = 'button';
    specificCard.dataset.navId = 'mode-specific';
    specificCard.innerHTML = `
      <div class="fe-mode-art">
        <span class="fe-mode-icon" aria-hidden="true">🗺️</span>
        <div class="fe-mode-pills">
          <span class="fe-mode-pill sky">⚡ Single Game</span>
          <span class="fe-mode-pill">🎯 Choose Your Arena</span>
        </div>
      </div>
      <div class="fe-mode-body">
        <div class="fe-mode-title">Specific Map</div>
        <p class="fe-mode-desc">Pick a specific arena and choose Small or Large size for a quick single-round showdown.</p>
      </div>`;
    specificCard.addEventListener('click', () => {
      this.matchMode = 'specific-single';
      this.roundsToWin = 1;
      this.renderSpecificMapPicker();
    });

    grid.append(randomCard, specificCard);
    s.querySelector('.fe-stage-opts')!.replaceChildren();
  }

  private renderRandomSizePicker(): void {
    this.stageStep = 'random-size';
    this.sizePickerFor = null;
    const s = this.screens.get('stage')!;
    s.classList.remove('choosing-mode');
    s.classList.add('choosing-size');
    s.querySelector('h2')!.textContent = 'Choose Map Size';
    s.querySelector('.fe-select-mode')!.textContent = 'Random Map · First to 5 Wins';

    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.replaceChildren();

    const preferredSize: ArenaSize = this.slots.length >= 5 ? 'large' : 'small';
    const sizes: { size: ArenaSize; tag: string; desc: string; boxW: number; boxH: number }[] = [
      {
        size: 'small',
        tag: '1× area',
        desc: 'Compact & fast-paced · great for 2–4 cats',
        boxW: 164,
        boxH: 102,
      },
      {
        size: 'large',
        tag: '~1.8× area',
        desc: 'Spacious arena · great for big team brawls',
        boxW: 224,
        boxH: 140,
      },
    ];

    for (const opt of sizes) {
      const card = el('button', 'fe-stage-card fe-size-card fe-rsize-card');
      card.type = 'button';
      card.dataset.navId = `rsize-${opt.size}`;
      if (opt.size === preferredSize) card.dataset.navDefault = '';
      const bx = (260 - opt.boxW) / 2;
      const by = (176 - opt.boxH) / 2;
      card.innerHTML = `
        <svg aria-hidden="true" viewBox="0 0 260 176">
          <rect x="${bx}" y="${by}" width="${opt.boxW}" height="${opt.boxH}" rx="14"
            fill="rgba(255, 209, 102, 0.16)" stroke="#ffd166" stroke-width="4" stroke-dasharray="10 7"/>
          <text x="130" y="96" text-anchor="middle" font-size="38">🎲</text>
        </svg>
        <div class="fe-stage-name">${SIZE_LABELS[opt.size]} <span>${opt.tag}</span></div>
        <div class="fe-rsize-desc">${opt.desc}</div>`;
      card.addEventListener('click', () => {
        this.deps.engine.setRandomArenaRotation(opt.size);
        const firstArena = this.deps.engine.pickNextRandomArena(opt.size);
        this.showVs(firstArena);
      });
      grid.appendChild(card);
    }

    const back = el('button', 'fe-stage-card fe-size-back', '← Change mode');
    back.type = 'button';
    back.addEventListener('click', () => this.back());
    s.querySelector('.fe-stage-opts')!.replaceChildren(back);
    this.nav.focus(grid.querySelector<HTMLElement>(`[data-nav-id="rsize-${preferredSize}"]`) ?? grid.firstElementChild as HTMLElement);
  }

  private renderSpecificMapPicker(): void {
    this.stageStep = 'specific-map';
    this.sizePickerFor = null;
    const s = this.screens.get('stage')!;
    s.classList.remove('choosing-mode', 'choosing-size');
    s.querySelector('h2')!.textContent = 'Choose a Stage';
    s.querySelector('.fe-select-mode')!.textContent = 'Specific Map · Single Game';

    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.innerHTML = '';
    for (const m of ARENA_MAPS) {
      const card = el('button', 'fe-stage-card' + (m.id === this.deps.engine.arena.id ? ' current' : ''));
      card.type = 'button';
      card.dataset.navId = `stage-${m.id}`;
      card.innerHTML = `<div class="fe-stage-art" style="background-image:url('${asset(`ui/arena-${m.id}.webp`)}')"></div><div class="fe-stage-name"></div>`;
      card.querySelector('.fe-stage-name')!.textContent = m.name;
      const variants = getArenaVariants(m);
      if (variants.length > 1) {
        card.appendChild(el('span', 'fe-size-badge', variants.map(v => SIZE_LABELS[v.size]).join(' / ')));
      }
      card.addEventListener('click', () => this.chooseStage(m));
      grid.appendChild(card);
    }

    const back = el('button', 'fe-stage-card fe-size-back', '← Change mode');
    back.type = 'button';
    back.addEventListener('click', () => this.back());
    s.querySelector('.fe-stage-opts')!.replaceChildren(back);
    const current = grid.querySelector<HTMLElement>(`[data-nav-id="stage-${this.deps.engine.arena.id}"]`);
    this.nav.focus(current ?? (grid.firstElementChild as HTMLElement));
  }

  private chooseStage(base: ArenaMap): void {
    const variants = getArenaVariants(base);
    if (variants.length === 1) {
      this.deps.engine.setRandomArenaRotation(null);
      return this.showVs(base);
    }

    this.stageStep = 'specific-size';
    this.sizePickerFor = base.id;
    const s = this.screens.get('stage')!;
    s.classList.remove('choosing-mode');
    s.classList.add('choosing-size');
    s.querySelector('h2')!.textContent = 'Choose Map Size';
    s.querySelector('.fe-select-mode')!.textContent = `${base.name} · Single Game`;
    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.replaceChildren();

    // Use one world-to-preview scale so the extra floor space is visible.
    const maxWidth = Math.max(...variants.map(v => v.width));
    const maxHeight = Math.max(...variants.map(v => v.height));
    for (const arena of variants) {
      const card = el('button', 'fe-stage-card fe-size-card');
      card.type = 'button';
      card.dataset.navId = `size-${arena.size}`;
      if (arena === this.deps.engine.arena) card.dataset.navDefault = '';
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
      card.innerHTML = `
        <svg aria-hidden="true" viewBox="0 0 ${maxWidth} ${maxHeight}">
          <g transform="translate(${(maxWidth - arena.width) / 2} ${(maxHeight - arena.height) / 2})">
            ${floor}
            ${obstacles}
            ${treehouseExtra}
            ${feederDot}
          </g>
        </svg>
        <div class="fe-stage-name">${SIZE_LABELS[arena.size]} <span>${Number(area.toFixed(2))}× area</span></div>`;
      card.addEventListener('click', () => {
        this.deps.engine.setRandomArenaRotation(null);
        this.showVs(arena);
      });
      grid.appendChild(card);
    }

    const back = el('button', 'fe-stage-card fe-size-back', '← Change stage');
    back.type = 'button';
    back.addEventListener('click', () => this.back());
    s.querySelector('.fe-stage-opts')!.replaceChildren(back);
    this.nav.focusFirstIn(grid);
  }

  // ---------------------------------------------------------------------------
  // VS splash → match
  // ---------------------------------------------------------------------------

  private buildVs(): void {
    const s = el('section', 'fe-screen fe-vs');
    s.innerHTML = `
      <div class="fe-vs-side left"></div>
      <div class="fe-vs-side right"></div>
      <div class="fe-vs-mark">VS</div>
      <div class="fe-vs-stage"></div>`;
    this.root.appendChild(s);
    this.screens.set('vs', s);
  }

  private showVs(arena: ArenaMap): void {
    const { engine } = this.deps;
    const s = this.screens.get('vs')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.applySlotsToEngine();
    engine.setArena(arena.id, arena.size);
    engine.resetRound(true);

    s.classList.add('team');
    {
      // Red fills the left panel, Blue the right: one mini portrait per cat
      (['left', 'right'] as const).forEach((sideName, team) => {
        const host = s.querySelector<HTMLElement>(`.fe-vs-side.${sideName}`)!;
        host.style.setProperty('--pc', TEAM_COLORS[team]);
        host.innerHTML = '';
        const title = el('div', 'fe-vs-team-title', `${TEAM_NAMES[team]} Team`);
        const grid = el('div', 'fe-vs-team-grid');
        const members = engine.players.filter((p) => p.team === team);
        grid.classList.toggle('dense', members.length > 3);
        for (const p of members) {
          const slot = this.slots[p.id];
          const card = el('div', 'fe-vs-team-card');
          card.style.setProperty('--mc', p.color);
          const cv = el('canvas');
          cv.width = Math.round(200 * dpr);
          cv.height = Math.round(172 * dpr);
          drawCatPortrait(cv, p.breed, p.color, p.accentColor, p.id);
          const info = el('div', 'fe-vs-mini-info');
          info.innerHTML = `<span class="fe-vs-tag">${slot?.human ? `P${p.id + 1}` : 'CPU'}</span><b></b>`;
          info.querySelector('b')!.textContent = BREEDS[p.breed].name;
          card.append(cv, info);
          grid.appendChild(card);
        }
        host.append(title, grid);
      });
    }
    s.querySelector('.fe-vs-stage')!.textContent =
      this.matchMode === 'random-ft5'
        ? `Random Map · ${arena.name} (${SIZE_LABELS[arena.size]}) · First to 5`
        : `${arena.name} · ${SIZE_LABELS[arena.size]} · Single Game`;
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
  public enterReplayMode(filename?: string | null): void {
    const { menu, testPanel, input, engine, replayPanel } = this.deps;
    if (menu.isOpen()) menu.close();
    testPanel.setInArena(false);
    this.resultsAt = 0;
    document.body.classList.remove('fe-match-point');
    this.showScreen('none');
    input.inputBlocked = true;
    engine.paused = true;
    void replayPanel.enter(filename);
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
  // Match results
  // ---------------------------------------------------------------------------

  private buildResults(): void {
    const s = el('section', 'fe-screen fe-results');
    s.innerHTML = `
      <div class="fe-results-confetti" aria-hidden="true"></div>
      <div class="fe-results-card">
        <div class="fe-results-crown" aria-hidden="true">👑</div>
        <div class="fe-results-kicker">Match Over</div>
        <div class="fe-results-art"></div>
        <h2 class="fe-results-title"></h2>
        <div class="fe-results-score"></div>
        <div class="fe-results-actions"></div>
        <div class="fe-hints" data-auto></div>
      </div>`;
    const actions = s.querySelector<HTMLElement>('.fe-results-actions')!;
    const add = (id: string, label: string, primary: boolean, fn: () => void) => {
      const b = el('button', 'fe-results-btn' + (primary ? ' primary' : ''), label);
      b.type = 'button';
      b.dataset.navId = id;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    add('res-rematch', '↻ Rematch', true, () => this.rematch());
    add('res-fighters', '🐱 Change Fighters', false, () => {
      this.deps.engine.resetRound(true);
      this.showScreen('select');
    });
    add('res-menu', '🏠 Main Menu', false, () => this.quitToMainMenu());
    this.root.appendChild(s);
    this.screens.set('results', s);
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

  private showResults(winner: PlayerId): void {
    const { engine, audio } = this.deps;
    const s = this.screens.get('results')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const p = engine.players[winner];
    const art = s.querySelector<HTMLElement>('.fe-results-art')!;
    art.innerHTML = '';
    const kicker = s.querySelector<HTMLElement>('.fe-results-kicker')!;
    const effectiveRounds = this.deps.testPanel.isMatchFinishPreviewActive()
      ? Math.max(1, engine.roundsToWin)
      : this.roundsToWin;
    kicker.textContent = effectiveRounds >= 5 ? 'Grand Champion' : 'Match Victory';
    const confettiHost = s.querySelector<HTMLElement>('.fe-results-confetti')!;
    const team = engine.isTeamMode() ? (engine.winnerTeam ?? p.team) : null;
    art.classList.toggle('team', team !== null);
    if (team !== null) {
      // Team Battle: the whole winning side takes the podium
      for (const m of engine.players.filter((pl) => pl.team === team)) {
        const cv = el('canvas');
        cv.width = Math.round(160 * dpr);
        cv.height = Math.round(137 * dpr);
        drawCatPortrait(cv, m.breed, m.color, m.accentColor, m.id);
        art.appendChild(cv);
      }
      s.style.setProperty('--pc', TEAM_COLORS[team]);
      s.querySelector('.fe-results-title')!.textContent = `${TEAM_NAMES[team]} Team wins the match!`;
      const [r, b] = engine.teamWins;
      s.querySelector('.fe-results-score')!.innerHTML =
        `<span style="--pc:${TEAM_COLORS[0]}"><b>RED</b>${r}</span><i>–</i><span style="--pc:${TEAM_COLORS[1]}"><b>BLUE</b>${b}</span>`;
      this.populateResultsConfetti(confettiHost, TEAM_COLORS[team]);
      document.body.classList.remove('fe-match-point');
      audio.setResultsMusic(true);
      engine.paused = true;
      this.deps.input.inputBlocked = true;
      this.showScreen('results');
      return;
    }
    const cv = el('canvas');
    cv.width = Math.round(320 * dpr);
    cv.height = Math.round(274 * dpr);
    drawCatPortrait(cv, p.breed, p.color, p.accentColor, 0);
    art.appendChild(cv);
    s.style.setProperty('--pc', PLAYER_COLORS[winner]);
    const who = p.isAi ? 'CPU' : `P${winner + 1}`;
    s.querySelector('.fe-results-title')!.textContent = `${who} ${BREEDS[p.breed].name} wins the match!`;
    s.querySelector('.fe-results-score')!.innerHTML = engine.players
      .map(
        (pl, i) =>
          `<span style="--pc:${PLAYER_COLORS[i]}"><b>${pl.isAi ? 'CPU' : `P${i + 1}`}</b>${pl.wins}</span>`
      )
      .join('<i>–</i>');
    this.populateResultsConfetti(confettiHost, PLAYER_COLORS[winner]);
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
