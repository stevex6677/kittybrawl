import { AiManager } from '../ai';
import { ARENA_MAPS } from '../arena';
import { SoundEffects } from '../audio';
import { GameEngine } from '../engine';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { formatKeyCode, InputManager } from '../input/inputManager';
import { BREED_ORDER, BREEDS, drawCatPortrait } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { BREED_SKILLS, SKILL_NAMES } from '../skills';
import { readStorage, writeStorage } from '../storage';
import { AiDifficulty, CatBreed, KeyboardPresetId, MAX_PLAYERS, PlayerId } from '../types';
import { hintCap, HintMode, MenuNavigator } from './menuNav';
import { createCycle, onNavActivate } from './menuWidgets';
import { PauseMenu, saveBreeds } from './pauseMenu';
import { getPlayerAccentColor, getPlayerColor, PLAYER_COLORS } from './players';

/**
 * Front end: boot / loading → title ("press any button") → main menu → fighter select →
 * stage select → VS splash → match → match results. The pause menu is reused (in a
 * reduced "front-end" mode) for Options and How to Play.
 */

type Screen = 'boot' | 'title' | 'main' | 'select' | 'stage' | 'vs' | 'results' | 'none';
type Mode = 'versus' | 'cpu';

const ROUNDS_STORAGE_KEY = 'kitty_brawl_rounds_to_win';
const CPU_DIFF_STORAGE_KEY = 'kitty_brawl_cpu_difficulty';
const ROUND_OPTIONS = [1, 2, 3, 5];
const RANDOM = 'random' as const;
type RosterEntry = CatBreed | typeof RANDOM;
const ROSTER: RosterEntry[] = [...BREED_ORDER, RANDOM];

const ASSET_BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const asset = (p: string) => `${ASSET_BASE}${p}`;

/** Every breed now has a 3D model and portrait. */
const MODEL_BREEDS = BREED_ORDER;
const MODEL_FILES = MODEL_BREEDS.map((b) => `models/${b}.glb`);

const TIPS = [
  'Hold <b>Special</b> when your skill meter glows to unleash your cat’s signature move.',
  'Missed Toy Springs land on the floor — anyone can scoop them back up.',
  'Energy drains over time. Rip open treat sticks or raid the Auto Feeder to refuel.',
  'Jump onto sofas and tables to dodge — cats at different heights can still hit each other.',
  'Hold <b>Paw</b> away from food to groom yourself back to health with a Healing Pack.',
  'Break mystery boxes for Meowgic Tomes: Zoomies Fury, Nine Lives or a Healing Pack.',
  'Springs can bonk their own thrower after a wall bounce. Aim with care!',
];

const VS_DURATION_MS = 2600;
const RESULTS_DELAY_MS = 2600;

interface SlotState {
  human: boolean;
  /** Player whose controller picks this slot's cat (self for humans, P1 for the CPU). */
  pickedBy: PlayerId;
  cursor: number;
  locked: boolean;
  /** Breed chosen at lock time (resolves Random). */
  breed: CatBreed;
  randomPick: boolean;
}

export interface FrontEndDeps {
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

  private mode: Mode = 'versus';
  private cpuDifficulty: AiDifficulty;
  private roundsToWin: number;
  private arenaId: string;
  private slots: SlotState[] = [];

  /** Raw pad state for the title screen and the per-player fighter select cursors. */
  private padPrev = new Map<number, boolean[]>();
  private padRepeat = new Map<number, { dir: string; next: number }>();
  private keyQueue: KeyboardEvent[] = [];

  private vsTimer = 0;
  private resultsAt = 0;
  private titleReadyAt = 0;
  private leavingTitle = false;
  private tipTimer = 0;
  private menuFocusId: string | null = null;

  constructor(private readonly deps: FrontEndDeps) {
    this.root = document.getElementById('fe-root') as HTMLElement;
    this.cpuDifficulty = readStorage(CPU_DIFF_STORAGE_KEY) === 'easy' ? 'easy' : 'smart';
    const savedRounds = Number(readStorage(ROUNDS_STORAGE_KEY));
    this.roundsToWin = ROUND_OPTIONS.includes(savedRounds) ? savedRounds : 3;
    this.arenaId = deps.engine.arena.id;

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
    this.buildStage();
    this.buildVs();
    this.buildResults();

    window.addEventListener('keydown', this.onKeyDown, true);
    deps.input.onChange(() => {
      if (this.screen === 'select') {
        this.expandSlotsForConnectedPads();
        this.renderSelect();
      }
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
    return ['boot', 'title', 'main', 'select', 'stage'].includes(this.screen);
  }

  /** The match is decided: the KO screen must not start another round. */
  blocksRoundConfirm(): boolean {
    return this.screen === 'results' || this.resultsAt > 0;
  }

  /** Controller + / Start while a front-end screen is showing. */
  onMenuButton(): void {
    if (this.screen === 'title') this.advanceFromTitle();
    else if (this.screen === 'select' && this.allLocked()) this.showScreen('stage');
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
      case 'stage':
        this.showScreen('select');
        break;
      default:
        break;
    }
  }

  /** Leaves the match (pause menu "Quit to Main Menu", results screen). */
  quitToMainMenu(): void {
    const { engine, input, menu } = this.deps;
    if (menu.isOpen()) menu.close();
    this.resultsAt = 0;
    engine.resetRound(true);
    engine.paused = true;
    input.inputBlocked = true;
    this.showScreen('main');
  }

  /** Public read-only snapshot for pushing live status back to LAN Phone controllers. */
  getPhonePhase(): 'lobby' | 'playing' | 'results' | 'waiting' {
    if (this.screen === 'none') return 'playing';
    if (this.screen === 'select' || this.screen === 'stage' || this.screen === 'vs') return 'lobby';
    if (this.screen === 'results') return 'results';
    return 'waiting';
  }

  getLobbyBreedName(pid: PlayerId): string {
    const slot = this.slots[pid];
    if (!slot) return '';
    const entry = slot.locked ? slot.breed : ROSTER[slot.cursor];
    return entry === RANDOM ? 'Random' : BREEDS[entry].name;
  }

  /** Called every frame from the main loop (after the engine step). */
  update(now = performance.now()): void {
    const { engine } = this.deps;

    if (this.screen === 'none') {
      this.watchForMatchEnd(now);
      return;
    }
    if (this.deps.menu.isOpen() || this.deps.isPhoneModalOpen()) return;

    // Keep the engine frozen behind every front-end screen
    engine.paused = true;
    if (this.screen === 'title') this.updateTitle(now);
    else if (this.screen === 'select') this.updateSelect(now);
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
    const focused = this.nav.getFocused();
    if (prev === 'main' && focused) this.menuFocusId = focused.dataset.navId ?? null;
    this.screen = next;
    for (const [name, node] of this.screens) {
      node.classList.toggle('fe-show', name === next);
    }
    this.root.classList.toggle('hidden', next === 'none');
    document.body.classList.toggle('fe-active', next !== 'none' && next !== 'results');
    document.body.classList.toggle('fe-results', next === 'results');
    this.padPrev.clear();
    this.padRepeat.clear();
    this.keyQueue = [];

    const navScreens: Screen[] = ['main', 'stage', 'results'];
    this.nav.setActive(navScreens.includes(next));
    if (next === 'main') {
      this.renderMainFooter();
      const restore = this.menuFocusId
        ? this.screens.get('main')!.querySelector<HTMLElement>(`[data-nav-id="${this.menuFocusId}"]`)
        : null;
      if (restore) this.nav.focus(restore);
      else this.nav.focusFirstIn(this.screens.get('main')!);
    } else if (next === 'select') {
      if (prev !== 'stage') this.resetSelect();
      this.renderSelect();
    } else if (next === 'stage') {
      this.renderStage();
      const current = this.screens
        .get('stage')!
        .querySelector<HTMLElement>(`[data-nav-id="stage-${this.arenaId}"]`);
      this.nav.focus(current);
    } else if (next === 'title') {
      this.titleReadyAt = performance.now() + 350;
    } else if (next === 'results') {
      this.nav.focusFirstIn(this.screens.get('results')!);
    }
    this.hintMode = this.defaultHintMode();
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
    const boot = this.screens.get('boot')!;
    const bar = boot.querySelector<HTMLElement>('.fe-boot-bar-fill')!;
    const pct = boot.querySelector<HTMLElement>('.fe-boot-pct')!;
    const status = boot.querySelector<HTMLElement>('.fe-boot-status')!;
    boot.querySelector('.fe-boot-tip')?.classList.remove('hidden');
    this.rotateTip(performance.now());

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

  private rotateTip(now: number): void {
    const tip = this.root.querySelector<HTMLElement>('.fe-boot-tip-text');
    if (!tip) return;
    const i = Math.floor(Math.random() * TIPS.length);
    tip.innerHTML = TIPS[i];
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
      <div class="fe-sound-hint hidden">🔈 Click or press a key to turn on sound</div>
      <div class="fe-title-foot"><span>Couch party brawler for 2–10 players</span><span>v0.2.0</span></div>`;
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

    item('main-versus', '⚔️', 'Party Versus', 'Brawl 2–10 players with gamepads & phones', () => this.startSetup('versus')).dataset.navDefault = '';

    // vs Computer: ◀ ▶ picks difficulty, A starts
    const cpu = item('main-cpu', '🤖', 'vs Computer', '', () => this.startSetup('cpu'));
    cpu.setAttribute('data-nav-adjust', '');
    const diff = el('span', 'fe-main-diff');
    cpu.appendChild(diff);
    const renderDiff = () => {
      cpu.querySelector('small')!.textContent = 'Practice against a CPU cat';
      diff.innerHTML = `<i data-d="-1">◀</i><span>${this.cpuDifficulty === 'easy' ? 'Easy' : 'Smart'}</span><i data-d="1">▶</i>`;
    };
    const flip = () => {
      this.cpuDifficulty = this.cpuDifficulty === 'easy' ? 'smart' : 'easy';
      writeStorage(CPU_DIFF_STORAGE_KEY, this.cpuDifficulty);
      renderDiff();
    };
    cpu.addEventListener('nav-adjust', flip);
    diff.addEventListener('click', (e) => {
      e.stopPropagation();
      flip();
    });
    renderDiff();

    item('main-phones', '📱', 'Phone Controllers', 'Scan LAN QR code to join (up to 10 players)', () =>
      this.deps.openPhoneModal()
    );
    item('main-options', '⚙️', 'Options', 'Controls, audio, graphics & gameplay', () =>
      this.openMenuPanel('options')
    );
    item('main-controls', '🎮', 'Controls', 'Assign controllers & remap buttons', () =>
      this.openMenuPanel('controls')
    );
    item('main-howto', '📖', 'How to Play', 'Moves, skills & items', () => this.openMenuPanel('howto'));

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
    qrChip.type = 'button';
    qrChip.addEventListener('click', () => this.deps.openPhoneModal());
    host.appendChild(qrChip);
  }

  private openMenuPanel(tab: 'options' | 'controls' | 'howto'): void {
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

  private startSetup(mode: Mode): void {
    this.mode = mode;
    const { ai } = this.deps;
    for (let pid = 0; pid < MAX_PLAYERS; pid++) {
      ai.setAi(pid, mode === 'cpu' && pid === 1 ? this.cpuDifficulty : null);
    }
    this.showScreen('select');
  }

  private createSlot(pid: PlayerId, human: boolean): SlotState {
    const breed = this.deps.engine.breeds[pid] ?? BREED_ORDER[pid % BREED_ORDER.length];
    return {
      human,
      pickedBy: human ? pid : 0,
      cursor: Math.max(0, ROSTER.indexOf(breed)),
      locked: false,
      breed,
      randomPick: false,
    };
  }

  private resetSelect(): void {
    const livePads = this.deps.input.getConnectedGamepads();
    const desiredCount =
      this.mode === 'versus'
        ? Math.max(2, Math.min(MAX_PLAYERS, livePads.length))
        : 2;
    this.slots = Array.from({ length: desiredCount }, (_, pid) =>
      this.createSlot(pid, !(this.mode === 'cpu' && pid === 1))
    );
    this.expandSlotsForConnectedPads();
    this.syncSlotCount();
  }

  /** Automatically adds human slots (up to 10) whenever a connected gamepad/phone owns a higher slot. */
  private expandSlotsForConnectedPads(): void {
    const livePads = this.deps.input.getConnectedGamepads();
    let maxOwned = this.slots.length - 1;
    for (const pad of livePads) {
      const owner = this.deps.input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
      if (owner !== null && owner > maxOwned && owner < MAX_PLAYERS) {
        maxOwned = owner;
      }
    }
    while (this.slots.length <= maxOwned && this.slots.length < MAX_PLAYERS) {
      this.slots.push(this.createSlot(this.slots.length, true));
    }
    this.syncSlotCount();
  }

  private addSlot(human: boolean): void {
    if (this.slots.length >= MAX_PLAYERS) return;
    const pid = this.slots.length;
    this.slots.push(this.createSlot(pid, human));
    this.syncSlotCount();
    this.renderSelect();
  }

  private removeSlot(pid: PlayerId): void {
    if (this.slots.length <= 2 || pid < 0 || pid >= this.slots.length) return;
    this.slots.splice(pid, 1);
    // Re-index pickedBy for human slots after removal
    this.slots.forEach((s, idx) => {
      s.pickedBy = s.human ? idx : 0;
    });
    this.syncSlotCount();
    this.renderSelect();
  }

  private toggleSlotHuman(pid: PlayerId): void {
    const slot = this.slots[pid];
    if (!slot || pid === 0) return;
    slot.human = !slot.human;
    slot.pickedBy = slot.human ? pid : 0;
    slot.locked = false;
    this.deps.ai.setAi(pid, slot.human ? null : this.cpuDifficulty);
    this.renderSelect();
  }

  private syncSlotCount(): void {
    const count = Math.max(2, Math.min(MAX_PLAYERS, this.slots.length));
    this.deps.input.setActiveSlotCount(count);
  }

  private applySlotsToEngine(): void {
    const { engine, ai, input } = this.deps;
    const count = Math.max(2, Math.min(MAX_PLAYERS, this.slots.length));
    input.setActiveSlotCount(count);
    for (let pid = 0; pid < count; pid++) {
      const slot = this.slots[pid];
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
          <h2>Choose Your Fighter</h2>
          <span class="fe-select-mode"></span>
        </div>
        <div class="fe-select-tools">
          <span class="fe-slot-counter"></span>
          <button type="button" class="fe-tool-btn" data-action="add-human">+ Player</button>
          <button type="button" class="fe-tool-btn" data-action="add-cpu">+ CPU</button>
          <button type="button" class="fe-tool-btn fe-tool-phone" data-action="phone-qr">📱 Phone QR</button>
        </div>
      </header>
      <div class="fe-roster"></div>
      <div class="fe-panels"></div>
      <div class="fe-ready-bar hidden"><span>Ready to brawl!</span><em></em></div>
      <footer class="fe-select-foot"><span class="fe-select-help"></span></footer>`;
    s.querySelector('.fe-ready-bar')!.addEventListener('click', () => {
      if (this.allLocked()) this.showScreen('stage');
    });
    s.querySelector('[data-action="add-human"]')!.addEventListener('click', () => this.addSlot(true));
    s.querySelector('[data-action="add-cpu"]')!.addEventListener('click', () => this.addSlot(false));
    s.querySelector('[data-action="phone-qr"]')!.addEventListener('click', () => this.deps.openPhoneModal());
    this.root.appendChild(s);
    this.screens.set('select', s);
  }

  private renderSelect(): void {
    const s = this.screens.get('select')!;
    const { input } = this.deps;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const isMulti = this.slots.length > 2;
    const phoneCount = input.getConnectedPhoneCount();

    s.querySelector('.fe-select-mode')!.textContent =
      this.mode === 'versus'
        ? `${isMulti ? `${this.slots.length}-Cat Brawl` : 'Versus'} · First to ${this.roundsToWin}`
        : `vs Computer (${this.cpuDifficulty === 'easy' ? 'Easy' : 'Smart'}) · First to ${this.roundsToWin}`;
    s.querySelector('.fe-slot-counter')!.textContent = `${this.slots.length} / ${MAX_PLAYERS} Cats`;
    const addHumanBtn = s.querySelector<HTMLButtonElement>('[data-action="add-human"]')!;
    const addCpuBtn = s.querySelector<HTMLButtonElement>('[data-action="add-cpu"]')!;
    const phoneBtn = s.querySelector<HTMLButtonElement>('[data-action="phone-qr"]')!;
    addHumanBtn.disabled = this.slots.length >= MAX_PLAYERS;
    addCpuBtn.disabled = this.slots.length >= MAX_PLAYERS;
    phoneBtn.textContent = phoneCount > 0 ? `📱 Phones (${phoneCount}) · QR` : '📱 Connect Phones (QR)';

    // Roster cards with player cursor tokens
    const roster = s.querySelector<HTMLElement>('.fe-roster')!;
    roster.innerHTML = '';
    ROSTER.forEach((entry, idx) => {
      const card = el('button', 'fe-card' + (entry === RANDOM ? ' random' : ''));
      card.type = 'button';
      if (entry === RANDOM) {
        card.innerHTML = '<div class="fe-card-art fe-card-random">?</div><div class="fe-card-name">Random</div>';
      } else {
        const art = el('div', 'fe-card-art');
        const cv = el('canvas');
        cv.width = Math.round(150 * dpr);
        cv.height = Math.round(128 * dpr);
        drawCatPortrait(cv, entry, '#ffd166', '#ffffff', idx * 0.7);
        art.appendChild(cv);
        card.append(art, el('div', 'fe-card-name', BREEDS[entry].name));
      }
      const tokens = el('div', 'fe-card-tokens');
      this.slots.forEach((slot, pid) => {
        const picking = !slot.locked && this.activeSlotFor(slot.pickedBy) === pid;
        if (slot.cursor !== idx || (!picking && !slot.locked)) return;
        const t = el('span', 'fe-token' + (slot.locked ? ' locked' : ''), slot.human ? `P${pid + 1}` : `C${pid + 1}`);
        t.style.setProperty('--pc', PLAYER_COLORS[pid]);
        tokens.appendChild(t);
      });
      card.appendChild(tokens);
      if (tokens.childElementCount > 0) {
        const first = this.slots.findIndex(
          (slot, pid) => slot.cursor === idx && (slot.locked || this.activeSlotFor(slot.pickedBy) === pid)
        );
        card.style.setProperty('--pc', PLAYER_COLORS[first]);
        card.classList.add('hovered');
      }
      card.addEventListener('click', () => this.clickRoster(idx));
      roster.appendChild(card);
    });

    // Player panels (2-column hero for 2P; responsive compact grid for 3–10P)
    const panels = s.querySelector<HTMLElement>('.fe-panels')!;
    panels.classList.toggle('multi', isMulti);
    panels.dataset.count = String(this.slots.length);
    panels.innerHTML = '';
    this.slots.forEach((slot, i) => {
      const pid = i as PlayerId;
      const entry = slot.locked ? slot.breed : ROSTER[slot.cursor];
      const breed: CatBreed | null = entry === RANDOM ? null : entry;
      const p = el('div', 'fe-panel' + (slot.locked ? ' locked' : '') + (slot.human ? '' : ' cpu'));
      p.style.setProperty('--pc', PLAYER_COLORS[pid]);
      const tag = slot.human ? `P${pid + 1}` : `CPU ${pid + 1}`;
      const art = el('div', 'fe-panel-art');
      if (breed) {
        const cv = el('canvas');
        cv.width = Math.round((isMulti ? 180 : 300) * dpr);
        cv.height = Math.round((isMulti ? 154 : 256) * dpr);
        drawCatPortrait(cv, breed, getPlayerColor(pid), getPlayerAccentColor(pid), pid * 1.3);
        art.appendChild(cv);
      } else {
        art.appendChild(el('div', 'fe-panel-random', '?'));
      }
      const skill = breed && BREED_SKILLS[breed] ? SKILL_NAMES[BREED_SKILLS[breed]!] : null;
      const info = el('div', 'fe-panel-info');
      info.innerHTML = `
        <div class="fe-panel-head-row">
          <div class="fe-panel-tag">${tag}</div>
          <div class="fe-panel-mini-actions"></div>
        </div>
        <div class="fe-panel-name"></div>
        <div class="fe-panel-skill">${skill ? `✦ ${skill}` : breed ? 'No signature skill yet' : 'Leave it to fate!'}</div>
        <div class="fe-panel-blurb"></div>
        <div class="fe-panel-device"></div>`;
      info.querySelector('.fe-panel-name')!.textContent =
        breed ? BREEDS[breed].name + (slot.randomPick ? ' 🎲' : '') : 'Random';
      info.querySelector('.fe-panel-blurb')!.textContent = breed ? BREEDS[breed].blurb : '';

      const miniActions = info.querySelector<HTMLElement>('.fe-panel-mini-actions')!;
      if (pid > 0) {
        const modeBtn = el('button', 'fe-mini-pill', slot.human ? 'CPU' : 'Human');
        modeBtn.type = 'button';
        modeBtn.title = slot.human ? 'Switch slot to CPU' : 'Switch slot to Human';
        modeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleSlotHuman(pid);
        });
        miniActions.appendChild(modeBtn);
      }
      if (this.slots.length > 2) {
        const rmBtn = el('button', 'fe-mini-pill fe-mini-remove', '×');
        rmBtn.type = 'button';
        rmBtn.title = `Remove P${pid + 1}`;
        rmBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.removeSlot(pid);
        });
        miniActions.appendChild(rmBtn);
      }

      const devHost = info.querySelector<HTMLElement>('.fe-panel-device')!;
      if (slot.human) {
        const sum = input.getPlayerDeviceSummary(pid);
        devHost.innerHTML = `${renderDeviceSvg(sum.svgKind, 15)}<span></span>`;
        devHost.querySelector('span')!.textContent =
          sum.kind === 'unassigned'
            ? 'Press A on pad/phone'
            : sum.connected
              ? isMulti
                ? sum.shortLabel
                : sum.label
              : `${sum.shortLabel} (offline)`;
      } else {
        devHost.textContent = 'Picked by P1';
      }
      p.append(art, info);
      if (slot.locked) p.appendChild(el('div', 'fe-panel-stamp', 'READY'));
      else if (!isMulti) p.appendChild(el('div', 'fe-panel-help', this.panelHelp(pid, slot)));
      panels.appendChild(p);
    });

    const ready = this.allLocked();
    const bar = s.querySelector<HTMLElement>('.fe-ready-bar')!;
    bar.classList.toggle('hidden', !ready);
    bar.querySelector('em')!.innerHTML = `Press ${hintCap(this.hintMode, 'confirm')} to choose a stage`;
    s.querySelector('.fe-select-help')!.innerHTML =
      `Up to ${MAX_PLAYERS} players (gamepads + LAN phones) · New pad/phone? Press <b>A / ✕</b> to join · <kbd>Esc</kbd> / <b>B</b> back`;
  }

  /** "◀ ▶ choose · A lock in" using the glyphs of that player's own device. */
  private panelHelp(pid: PlayerId, slot: SlotState): string {
    const { input } = this.deps;
    const owner = slot.pickedBy;
    if (!slot.human && this.activeSlotFor(owner) !== pid) return 'Waiting for P1…';
    const dev = input.getPlayerDevice(owner);
    if (dev.kind === 'keyboard') {
      const kb = input.getKeyboardPreset(dev.preset);
      return `<kbd>${formatKeyCode(kb.left)}</kbd><kbd>${formatKeyCode(kb.right)}</kbd> choose · <kbd>${formatKeyCode(kb.jump)}</kbd> lock in · <kbd>${formatKeyCode(kb.dash)}</kbd> back`;
    }
    const sum = input.getPlayerDeviceSummary(owner);
    const mode: HintMode = sum.gamepadKind ? { kind: 'gamepad', pad: sum.gamepadKind } : this.hintMode;
    return `<span class="gp-cap default">✥</span> choose · ${hintCap(mode, 'confirm')} lock in · ${hintCap(mode, 'back')} back`;
  }

  private moveCursor(pid: PlayerId, dir: 'left' | 'right' | 'up' | 'down'): void {
    const slotIdx = this.activeSlotFor(pid);
    if (slotIdx === null) return;
    const slot = this.slots[slotIdx];
    const cols = this.rosterColumns();
    const n = ROSTER.length;
    let next = slot.cursor;
    if (dir === 'left') next = (slot.cursor - 1 + n) % n;
    if (dir === 'right') next = (slot.cursor + 1) % n;
    if (dir === 'up' && slot.cursor - cols >= 0) next = slot.cursor - cols;
    if (dir === 'down' && slot.cursor + cols < n) next = slot.cursor + cols;
    if (next === slot.cursor) return;
    slot.cursor = next;
    this.renderSelect();
  }

  private rosterColumns(): number {
    const cards = this.screens.get('select')!.querySelectorAll<HTMLElement>('.fe-card');
    if (cards.length < 2) return 1;
    const top = cards[0].offsetTop;
    let cols = 0;
    for (const c of cards) {
      if (c.offsetTop !== top) break;
      cols++;
    }
    return Math.max(1, cols);
  }

  private lockIn(pid: PlayerId): void {
    if (this.allLocked()) {
      this.showScreen('stage');
      return;
    }
    const slotIdx = this.activeSlotFor(pid);
    if (slotIdx === null) return;
    const slot = this.slots[slotIdx];
    const entry = ROSTER[slot.cursor];
    slot.randomPick = entry === RANDOM;
    slot.breed = entry === RANDOM ? BREED_ORDER[Math.floor(Math.random() * BREED_ORDER.length)] : entry;
    slot.locked = true;
    this.deps.engine.setBreed(slotIdx as PlayerId, slot.breed);
    saveBreeds(this.deps.engine);
    this.renderSelect();
  }

  private unlock(pid: PlayerId): void {
    // Undo the most recent pick this player made (the CPU's first, then their own)
    const owned = this.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.pickedBy === pid && s.locked)
      .sort((a, b) => Number(a.s.human) - Number(b.s.human));
    if (owned.length === 0) {
      this.back();
      return;
    }
    owned[0].s.locked = false;
    this.renderSelect();
  }

  private clickRoster(idx: number): void {
    // Mouse: picks for the first player that still has an open slot
    for (let pid = 0; pid < this.slots.length; pid++) {
      if (!this.slots[pid].human) continue;
      const slotIdx = this.activeSlotFor(pid);
      if (slotIdx === null) continue;
      this.slots[slotIdx].cursor = idx;
      this.lockIn(pid);
      return;
    }
  }

  /** First human slot not on a live controller, or auto-creates a new slot up to MAX_PLAYERS. */
  private joinTarget(): PlayerId | null {
    for (let pid = 0; pid < this.slots.length; pid++) {
      if (!this.slots[pid]?.human) continue;
      const sum = this.deps.input.getPlayerDeviceSummary(pid);
      if (sum.kind !== 'gamepad' || !sum.connected) return pid;
    }
    if (this.slots.length < MAX_PLAYERS) {
      const nextPid = this.slots.length;
      this.slots.push(this.createSlot(nextPid, true));
      this.syncSlotCount();
      return nextPid;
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
      if (!prev) continue;
      const edge = (b: number) => Boolean(pad.buttons[b] && !prev[b]);
      const owner = this.humanOwnerOfPad(pad.index);

      if (owner === null) {
        if (edge(pad.nav.confirm)) {
          const target = this.joinTarget();
          if (target !== null) input.assignDevice(target, { kind: 'gamepad', gamepadIndex: pad.index });
        } else if (edge(pad.nav.back) && this.slots.every((s) => !s.locked)) {
          this.back();
          return;
        }
        continue;
      }

      if (edge(pad.nav.confirm)) this.lockIn(owner);
      else if (edge(pad.nav.back)) {
        this.unlock(owner);
        if (this.screen !== 'select') return;
      }

      const ax = pad.dir.x;
      const ay = pad.dir.y;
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
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (this.allLocked()) this.showScreen('stage');
        else {
          const kbPlayer = this.slots.findIndex(
            (slot, pid) => slot.human && input.getPlayerDevice(pid).kind === 'keyboard'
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
    if (this.screen === 'title' && !this.deps.menu.isOpen()) {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || e.repeat) return;
      e.preventDefault();
      this.advanceFromTitle();
      return;
    }
    if (this.screen === 'select' && !this.deps.menu.isOpen() && !this.deps.isPhoneModalOpen() && !this.deps.input.isCapturing()) {
      if (e.code === 'Escape') return; // GameUI routes Esc to back()
      e.preventDefault();
      this.hintMode = { kind: 'keyboard' };
      this.keyQueue.push(e);
    }
  };

  // ---------------------------------------------------------------------------
  // Stage select
  // ---------------------------------------------------------------------------

  private buildStage(): void {
    const s = el('section', 'fe-screen fe-stage');
    s.innerHTML = `
      <div class="fe-select-bg"></div>
      <header class="fe-select-head"><h2>Choose a Stage</h2><span class="fe-select-mode"></span></header>
      <div class="fe-stage-grid"></div>
      <div class="fe-stage-opts"></div>
      <footer class="fe-select-foot"><div class="fe-hints" data-auto></div></footer>`;
    this.root.appendChild(s);
    this.screens.set('stage', s);
  }

  private renderStage(): void {
    const s = this.screens.get('stage')!;
    const grid = s.querySelector<HTMLElement>('.fe-stage-grid')!;
    grid.innerHTML = '';
    for (const m of ARENA_MAPS) {
      const card = el('button', 'fe-stage-card' + (m.id === this.arenaId ? ' current' : ''));
      card.type = 'button';
      card.dataset.navId = `stage-${m.id}`;
      card.innerHTML = `<div class="fe-stage-art" style="background-image:url('${asset(`ui/arena-${m.id}.webp`)}')"></div><div class="fe-stage-name"></div>`;
      card.querySelector('.fe-stage-name')!.textContent = m.name;
      card.addEventListener('click', () => {
        this.arenaId = m.id;
        this.showVs();
      });
      grid.appendChild(card);
    }
    const random = el('button', 'fe-stage-card random');
    random.type = 'button';
    random.dataset.navId = 'stage-random';
    random.innerHTML = '<div class="fe-stage-art fe-stage-random">🎲</div><div class="fe-stage-name">Random Stage</div>';
    random.addEventListener('click', () => {
      this.arenaId = ARENA_MAPS[Math.floor(Math.random() * ARENA_MAPS.length)].id;
      this.showVs();
    });
    grid.appendChild(random);

    const opts = s.querySelector<HTMLElement>('.fe-stage-opts')!;
    opts.innerHTML = '';
    const label = el('span', 'fe-stage-opt-label', 'Match length');
    const cycle = createCycle({
      navId: 'stage-rounds',
      className: 'fe-rounds',
      valueHtml: `First to <b>${this.roundsToWin}</b> win${this.roundsToWin === 1 ? '' : 's'}`,
      onStep: (dir) => {
        const i = ROUND_OPTIONS.indexOf(this.roundsToWin);
        this.roundsToWin = ROUND_OPTIONS[Math.max(0, Math.min(ROUND_OPTIONS.length - 1, i + dir))];
        writeStorage(ROUNDS_STORAGE_KEY, String(this.roundsToWin));
        this.renderStage();
      },
    });
    onNavActivate(cycle, () => {
      // A on the match-length row does nothing surprising; ◀ ▶ changes it
      return true;
    });
    opts.append(label, cycle);
    s.querySelector('.fe-select-mode')!.textContent = this.slots
      .map((slot, pid) => `${slot.human ? `P${pid + 1}` : 'CPU'} ${BREEDS[slot.breed].name}`)
      .join('  vs  ');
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
      <div class="fe-vs-multi-wrap hidden">
        <div class="fe-vs-multi-title"></div>
        <div class="fe-vs-multi-grid"></div>
      </div>
      <div class="fe-vs-stage"></div>`;
    this.root.appendChild(s);
    this.screens.set('vs', s);
  }

  private showVs(): void {
    const { engine } = this.deps;
    const s = this.screens.get('vs')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.applySlotsToEngine();
    engine.setArena(this.arenaId);
    engine.resetRound(true);

    const isMulti = this.slots.length > 2;
    s.classList.toggle('multi', isMulti);
    const multiWrap = s.querySelector<HTMLElement>('.fe-vs-multi-wrap')!;
    multiWrap.classList.toggle('hidden', !isMulti);

    if (!isMulti) {
      (['left', 'right'] as const).forEach((side, i) => {
        const pid = i as PlayerId;
        const slot = this.slots[pid];
        const host = s.querySelector<HTMLElement>(`.fe-vs-side.${side}`)!;
        host.style.setProperty('--pc', PLAYER_COLORS[pid]);
        host.innerHTML = '';
        const cv = el('canvas');
        cv.width = Math.round(420 * dpr);
        cv.height = Math.round(360 * dpr);
        drawCatPortrait(cv, slot.breed, engine.players[pid].color, engine.players[pid].accentColor, pid);
        const skill = BREED_SKILLS[slot.breed];
        const info = el('div', 'fe-vs-info');
        info.innerHTML = `<span class="fe-vs-tag">${slot.human ? `P${pid + 1}` : 'CPU'}</span><b></b><small>${skill ? `✦ ${SKILL_NAMES[skill]}` : ''}</small>`;
        info.querySelector('b')!.textContent = BREEDS[slot.breed].name;
        host.append(cv, info);
      });
    } else {
      multiWrap.querySelector('.fe-vs-multi-title')!.textContent = `${this.slots.length}-CAT FREE-FOR-ALL!`;
      const grid = multiWrap.querySelector<HTMLElement>('.fe-vs-multi-grid')!;
      grid.innerHTML = '';
      this.slots.forEach((slot, pid) => {
        const card = el('div', 'fe-vs-mini-card');
        card.style.setProperty('--pc', PLAYER_COLORS[pid]);
        const cv = el('canvas');
        cv.width = Math.round(180 * dpr);
        cv.height = Math.round(154 * dpr);
        drawCatPortrait(cv, slot.breed, engine.players[pid].color, engine.players[pid].accentColor, pid);
        const info = el('div', 'fe-vs-mini-info');
        info.innerHTML = `<span class="fe-vs-tag">${slot.human ? `P${pid + 1}` : `CPU ${pid + 1}`}</span><b></b>`;
        info.querySelector('b')!.textContent = BREEDS[slot.breed].name;
        card.append(cv, info);
        grid.appendChild(card);
      });
    }
    const arena = ARENA_MAPS.find((m) => m.id === this.arenaId);
    s.querySelector('.fe-vs-stage')!.textContent = `${arena?.name ?? ''} · First to ${this.roundsToWin}`;
    this.vsTimer = performance.now() + VS_DURATION_MS;
    this.showScreen('vs');
  }

  private startMatch(): void {
    const { engine, input } = this.deps;
    engine.resetRound(true);
    engine.paused = false;
    input.inputBlocked = false;
    this.resultsAt = 0;
    this.showScreen('none');
  }

  // ---------------------------------------------------------------------------
  // Match results
  // ---------------------------------------------------------------------------

  private buildResults(): void {
    const s = el('section', 'fe-screen fe-results');
    s.innerHTML = `
      <div class="fe-results-card">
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

  private watchForMatchEnd(now: number): void {
    const { engine } = this.deps;
    const w = engine.winnerId;
    if (w === null || w === 'draw') {
      this.resultsAt = 0;
      return;
    }
    if (engine.players[w].wins < this.roundsToWin) return;
    if (this.resultsAt === 0) {
      this.resultsAt = now + RESULTS_DELAY_MS;
      document.body.classList.add('fe-match-point');
      return;
    }
    if (now >= this.resultsAt) this.showResults(w);
  }

  private showResults(winner: PlayerId): void {
    const { engine, audio } = this.deps;
    const s = this.screens.get('results')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const p = engine.players[winner];
    const art = s.querySelector<HTMLElement>('.fe-results-art')!;
    art.innerHTML = '';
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
    document.body.classList.remove('fe-match-point');
    audio.playStinger('match-win');
    engine.paused = true;
    this.deps.input.inputBlocked = true;
    this.showScreen('results');
  }

  private rematch(): void {
    const { engine, input } = this.deps;
    engine.resetRound(true);
    engine.paused = false;
    input.inputBlocked = false;
    this.resultsAt = 0;
    this.showScreen('none');
  }
}
