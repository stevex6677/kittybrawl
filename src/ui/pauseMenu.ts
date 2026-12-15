import { AiManager } from '../ai';
import { AudioVolumes, SoundEffects } from '../audio';
import { GameEngine } from '../engine';
import { GestureController } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREED_ORDER, BREEDS } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { QualityPreset } from '../render3d/prefs';
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from '../storage';
import { AiDifficulty, CatBreed, PlayerId } from '../types';
import { byId, setSwitch } from './dom';
import {
  isFullscreen,
  isFullscreenSupported,
  onFullscreenChange,
  setFullscreen,
} from './fullscreen';
import { GameSettings } from './gameSettings';
import { Hud } from './hud';
import { hintCap, HintMode, MenuNavigator } from './menuNav';
import {
  createChoiceRow,
  createGroup,
  createSliderRow,
  createToggleRow,
} from './menuWidgets';
import { PLAYER_COLORS, PLAYER_IDS } from './players';
import { GameBooleanKey } from './settingSpecs';

const BREEDS_STORAGE_KEY = 'kitty_brawl_breeds_v1';
const TELEMETRY_STORAGE_KEY = 'kitty_brawl_show_telemetry';
const MENU_TAB_STORAGE_KEY = 'kitty_brawl_menu_tab';

/**
 * Pause-menu sections, in nav order (L / R, LB / RB, SL / SR or Q / E cycle through these).
 * Fighters, arena and Human / CPU are chosen before the match (front end), never mid-match.
 */
export const MENU_TABS = ['options', 'controls', 'advanced'] as const;
const MATCH_MENU_TABS: readonly MenuTab[] = ['options', 'controls'];
export type MenuTab = (typeof MENU_TABS)[number];
const MENU_TAB_TITLES: Record<MenuTab, string> = {
  controls: 'Controls',
  options: 'Options',
  advanced: 'Advanced',
};

const AUDIO_SLIDERS: [keyof AudioVolumes, string][] = [
  ['music', 'Music'],
  ['sfx', 'Effects'],
  ['voice', 'Cat voices'],
  ['ambience', 'Ambience'],
];

/** Gameplay switches surfaced on the Options page (the rest live in Advanced → All Game Settings). */
const GAMEPLAY_TOGGLES: { key: GameBooleanKey; label: string; sub: string }[] = [
  { key: 'skillsEnabled', label: 'Cat Skills', sub: 'Hold Jump to unleash each cat’s signature move' },
  { key: 'dashEnabled', label: 'Dash', sub: 'Quick burst of speed (costs energy)' },
  { key: 'brakeEnabled', label: 'Brake Button', sub: 'Extra button to skid to a stop' },
  { key: 'cameraDynamicEnabled', label: 'Dynamic Camera', sub: 'Zoom & pan to keep every cat in frame' },
];

/** Saved cat choice per player, or null if missing/invalid. */
function loadBreeds(): CatBreed[] | null {
  const parsed = readStorageJson(BREEDS_STORAGE_KEY);
  if (!Array.isArray(parsed) || parsed.length < 2) return null;
  const migrated = parsed.map((b) =>
    b === 'maine-coon'
      ? 'mocha'
      : b === 'ragdoll'
        ? 'coco'
        : b === 'american-shorthair'
          ? 'momo'
          : b
  );
  if (migrated.every((b): b is CatBreed => BREED_ORDER.includes(b as CatBreed))) {
    const used = new Set<CatBreed>();
    return migrated.map((b) => {
      const unique = used.has(b) ? (BREED_ORDER.find((c) => !used.has(c)) ?? b) : b;
      used.add(unique);
      return unique;
    });
  }
  return null;
}

/** Persists every player's cat choice. */
export function saveBreeds(engine: GameEngine): void {
  writeStorageJson(BREEDS_STORAGE_KEY, engine.breeds);
}

function loadTab(): MenuTab | null {
  const saved = readStorage(MENU_TAB_STORAGE_KEY);
  if (saved === 'controllers') return 'controls';
  return saved && (MENU_TABS as readonly string[]).includes(saved) ? (saved as MenuTab) : null;
}

export interface PauseMenuDeps {
  engine: GameEngine;
  input: InputManager;
  audio: SoundEffects;
  gesture: GestureController;
  render3d: Render3DController;
  hud: Hud;
  ai: AiManager;
  settings: GameSettings;
  openModal: (which: 'settings') => void;
  closeModals: () => void;
  isModalOpen: () => boolean;
  isPhoneModalOpen: () => boolean;
  /** Panel of the currently open modal (navigation moves inside it). */
  getModalPanel: () => HTMLElement | null;
  onTabChange?: (tab: MenuTab) => void;
  onMenuClose?: () => void;
  /** Pause menu → "Quit to Main Menu". */
  onQuitToMainMenu?: () => void;
}

/**
 * Controller-first pause menu. Every control on Controls / Options is a
 * single focus target driven by MenuNavigator (stick / D-pad, A, B, L / R); rarely-changed
 * and mouse-oriented settings live on the Advanced page.
 */
export class PauseMenu {
  private readonly root = byId('pause-menu');
  private readonly pageTitle = byId('gm-page-title');
  private readonly tabPrevHint = byId('gm-tab-prev');
  private readonly tabNextHint = byId('gm-tab-next');
  private readonly hints = byId('gm-hints');
  private readonly pages = byId('gm-pages');
  private readonly scoreboard = byId('menu-score');
  private readonly optionsBody = byId('options-body');
  private readonly menuTip = byId('menu-tip');
  private readonly nav: MenuNavigator;

  private open = false;
  private tab: MenuTab = 'options';
  private hintMode: HintMode = { kind: 'keyboard' };
  private modalWasOpen = false;
  private focusBeforeModal: HTMLElement | null = null;
  /** Set while opened from the main menu: no match to resume or restart. */
  private panelOnClose: (() => void) | null = null;

  constructor(private readonly deps: PauseMenuDeps) {
    const { engine, input, settings } = deps;

    const savedBreeds = loadBreeds();
    savedBreeds?.forEach((breed, id) => engine.setBreed(id as PlayerId, breed));

    this.nav = new MenuNavigator(input, {
      getScope: () => {
        if (!this.open || deps.isPhoneModalOpen()) return null;
        if (deps.isModalOpen()) return deps.getModalPanel();
        return this.root.querySelector<HTMLElement>('.gm-shell');
      },
      getHomeTarget: () => (deps.isModalOpen() ? null : this.root.querySelector('.gm-side')),
      getPageRoot: () =>
        deps.isModalOpen() ? deps.getModalPanel() : this.activePage(),
      getScrollContainer: () =>
        deps.isModalOpen()
          ? (deps.getModalPanel()?.querySelector<HTMLElement>('.modal-body') ?? null)
          : this.pages,
      onBack: () => {
        if (deps.isModalOpen()) deps.closeModals();
        else this.close();
      },
      onCycleTab: (dir) => {
        if (deps.isModalOpen()) return;
        this.cycleTab(dir);
      },
      onFocusChange: (el, viaPointer) => {
        if (!viaPointer && el?.dataset.menuTab) {
          const t = el.dataset.menuTab as MenuTab;
          if (t !== this.tab) this.setTab(t);
        }
      },
      onHintModeChange: (mode) => {
        this.hintMode = mode;
        this.renderHints();
      },
    });

    byId('btn-menu').addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.openMenu();
    });
    byId('btn-resume').addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    byId('btn-restart').addEventListener('click', () => {
      engine.resetRound(false);
      this.close();
    });
    byId('btn-quit-main').addEventListener('click', () => deps.onQuitToMainMenu?.());

    settings.onChange((change) => {
      if (change === 'layout' && this.open) this.renderOptions();
    });

    this.initTabs();
    this.initAdvanced();
    this.renderOptions();
    this.renderHints();
    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
  }

  isOpen(): boolean {
    return this.open;
  }

  isPanelMode(): boolean {
    return this.panelOnClose !== null;
  }

  getTab(): MenuTab {
    return this.tab;
  }

  openToTab(tab: MenuTab): void {
    this.setTab(tab);
    if (!this.open) this.openMenu();
  }

  toggle(): void {
    if (this.open) this.close();
    else this.openMenu();
  }

  /**
   * Opens Options / Controls / How to Play from the main menu: same pages, but no
   * Resume / Restart / Quit, and closing returns to the caller.
   */
  openAsPanel(tab: MenuTab, onClose: () => void): void {
    this.panelOnClose = onClose;
    this.root.classList.add('panel-mode');
    this.setTab(tab);
    this.openMenu();
  }

  close(): void {
    if (this.deps.isModalOpen()) this.deps.closeModals();
    this.open = false;
    this.nav.setActive(false);
    this.root.classList.add('hidden');
    this.deps.onMenuClose?.();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const panelClose = this.panelOnClose;
    if (panelClose) {
      this.panelOnClose = null;
      this.root.classList.remove('panel-mode');
      panelClose();
      return;
    }
    this.deps.engine.paused = false;
    this.deps.input.inputBlocked = false;
  }

  /** Q/E keys from the global key handler, and L/R on controllers. */
  cycleTab(dir: 1 | -1): void {
    const tabs = this.panelOnClose ? MENU_TABS : MATCH_MENU_TABS;
    const i = Math.max(0, tabs.indexOf(this.tab));
    this.setTab(tabs[(i + dir + tabs.length) % tabs.length]);
    this.nav.focusFirstIn(this.activePage());
  }

  /** Re-renders the scoreboard (e.g. when AI mode changes externally). */
  refreshScoreboard(): void {
    if (this.open) this.renderScoreboard();
  }

  resumeNavigation(): void {
    this.nav.resume();
  }

  /** Called every frame while open: drives controller navigation. */
  update(): void {
    if (!this.open) return;

    // Modal open/close moves focus into / back out of it
    const modalOpen = this.deps.isModalOpen();
    if (modalOpen !== this.modalWasOpen) {
      this.modalWasOpen = modalOpen;
      if (modalOpen) {
        this.focusBeforeModal = this.nav.getFocused();
        this.nav.focusFirstIn(this.deps.getModalPanel());
      } else {
        this.nav.focus(this.focusBeforeModal?.isConnected ? this.focusBeforeModal : null);
        if (!this.focusBeforeModal?.isConnected) this.nav.focusFirstIn(this.activePage());
      }
    }

    this.nav.update();
  }

  private activePage(): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-menu-page="${this.tab}"]`);
  }

  private openMenu(): void {
    const { engine, input } = this.deps;
    this.open = true;
    engine.paused = true;
    input.inputBlocked = true;
    this.modalWasOpen = false;
    // In-match pause hides Advanced; ensure an allowed tab is active
    if (!this.panelOnClose && !MATCH_MENU_TABS.includes(this.tab)) {
      this.setTab('options');
    }
    this.renderOptions();
    this.renderScoreboard();
    this.hintMode = this.defaultHintMode();
    this.renderHints();
    this.deps.onTabChange?.(this.tab);
    this.root.classList.remove('hidden');
    this.menuTip.classList.add('faded');
    this.nav.setActive(true);
    if (this.panelOnClose) {
      this.nav.focusFirstIn(this.activePage());
    } else {
      // Controller-first pause: start focus on Resume in the sidebar so Resume / Restart / Quit are immediate
      this.nav.focus(byId('btn-resume'));
    }
  }

  /** Controller glyphs if a human player is on a controller, else keyboard. */
  private defaultHintMode(): HintMode {
    const { input } = this.deps;
    for (const pid of PLAYER_IDS) {
      const s = input.getPlayerDeviceSummary(pid);
      if (s.kind === 'gamepad' && s.connected && s.gamepadKind) {
        return { kind: 'gamepad', pad: s.gamepadKind };
      }
    }
    const pad = input.getConnectedGamepads()[0];
    return pad ? { kind: 'gamepad', pad: pad.profile.kind } : { kind: 'keyboard' };
  }

  private renderHints(): void {
    const m = this.hintMode;
    const pad = m.kind === 'gamepad';
    const closeLabel = this.panelOnClose ? 'Close' : 'Resume';
    const move = pad ? '<span class="gp-cap default">✥</span>' : '<kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd>';
    this.hints.innerHTML = `
      <span>${hintCap(m, 'prevTab')}${hintCap(m, 'nextTab')} Tabs</span>
      <span>${move} Move / Change</span>
      <span>${hintCap(m, 'confirm')} Select</span>
      <span>${hintCap(m, 'back')} Back</span>
      <span>${hintCap(m, 'menu')} ${closeLabel}</span>
    `;
    this.tabPrevHint.innerHTML = hintCap(m, 'prevTab');
    this.tabNextHint.innerHTML = hintCap(m, 'nextTab');
  }

  // ---------------------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------------------

  private initTabs(): void {
    this.tab = loadTab() ?? this.tab;
    this.root.querySelectorAll<HTMLButtonElement>('[data-menu-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab(btn.dataset.menuTab as MenuTab);
        this.nav.focusFirstIn(this.activePage());
        btn.blur();
      });
    });
    this.setTab(this.tab);
  }

  setTab(tab: MenuTab): void {
    this.tab = tab;
    this.root.querySelectorAll<HTMLElement>('[data-menu-tab]').forEach((btn) => {
      const on = btn.dataset.menuTab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    this.root.querySelectorAll<HTMLElement>('[data-menu-page]').forEach((page) => {
      page.classList.toggle('active', page.dataset.menuPage === tab);
    });
    this.pageTitle.textContent = MENU_TAB_TITLES[tab];
    this.pages.scrollTop = 0;
    writeStorage(MENU_TAB_STORAGE_KEY, tab);
    this.deps.onTabChange?.(tab);
  }

  // ---------------------------------------------------------------------------
  // Options page (controller-first)
  // ---------------------------------------------------------------------------

  private renderOptions(): void {
    const { audio, render3d, engine, settings } = this.deps;
    const host = this.optionsBody;
    host.innerHTML = '';

    const sound = createGroup('Audio');
    sound.append(
      createToggleRow({
        navId: 'opt-sound',
        label: 'Sound',
        value: !audio.muted,
        onChange: (on) => {
          audio.muted = !on;
          this.renderOptions();
        },
      })
    );
    const volumes = audio.getVolumes();
    for (const [key, label] of AUDIO_SLIDERS) {
      sound.append(
        createSliderRow({
          navId: `opt-vol-${key}`,
          label,
          min: 0,
          max: 100,
          step: 1,
          navStep: 5,
          value: Math.round(volumes[key] * 100),
          format: (v) => `${Math.round(v)}%`,
          onInput: (v) => audio.setVolume(key, v / 100),
        })
      );
    }

    const gfx = createGroup('Graphics');
    if (isFullscreenSupported()) {
      gfx.append(
        createToggleRow({
          navId: 'opt-fullscreen',
          label: 'Fullscreen',
          sub: 'Fill the entire display (F11 or Alt+Enter)',
          value: isFullscreen(),
          onChange: (on) => {
            void setFullscreen(on);
          },
        })
      );
    }
    gfx.append(
      createChoiceRow<QualityPreset>({
        navId: 'opt-quality',
        label: '3D Quality',
        sub: 'Fur shells, shadows & post-FX',
        options: [
          { value: 'low', label: 'Low' },
          { value: 'med', label: 'Medium' },
          { value: 'high', label: 'High' },
        ],
        value: render3d.getQuality(),
        wrap: false,
        onChange: (q) => {
          render3d.setQuality(q);
          this.renderOptions();
        },
      })
    );

    const play = createGroup('Gameplay', 'Fine-tuning lives in Advanced');
    const aiPlayers = engine.players.filter((p) => p.isAi);
    if (aiPlayers.length > 0) {
      const currentAiDiff: AiDifficulty = aiPlayers[0].aiDifficulty ?? 'smart';
      play.append(
        createChoiceRow<AiDifficulty>({
          navId: 'opt-ai-diff',
          label: 'AI Difficulty',
          sub: 'Applies to all CPU cats in this match',
          options: [
            { value: 'easy', label: 'Easy' },
            { value: 'smart', label: 'Smart' },
          ],
          value: currentAiDiff,
          onChange: (next) => {
            for (const p of aiPlayers) this.deps.ai.setAi(p.id, next);
            this.renderOptions();
          },
        })
      );
    }
    const cfg = engine.config;
    for (const t of GAMEPLAY_TOGGLES) {
      play.append(
        createToggleRow({
          navId: `opt-${t.key}`,
          label: t.label,
          sub: t.sub,
          value: cfg[t.key],
          onChange: (on) => settings.setBoolean(t.key, on),
        })
      );
    }
    play.append(
      createSliderRow({
        navId: 'opt-maxHp',
        label: 'Cat Max HP',
        sub: 'Longer or shorter rounds',
        min: 30,
        max: 300,
        step: 10,
        value: cfg.maxHp,
        format: (v) => `${Math.round(v)} HP`,
        onInput: (v) => settings.setNumber('maxHp', v),
      })
    );

    host.append(sound, gfx, play);
  }

  // ---------------------------------------------------------------------------
  // Advanced page (developer switches; controllers part is rendered by ControllersPanel)
  // ---------------------------------------------------------------------------

  private initAdvanced(): void {
    const { hud, openModal, render3d } = this.deps;

    let showTelemetry = readStorage(TELEMETRY_STORAGE_KEY) === '1';
    const btnTelemetry = byId<HTMLButtonElement>('btn-telemetry');
    const applyTelemetry = () => {
      setSwitch(btnTelemetry, showTelemetry);
      hud.setTelemetryVisible(showTelemetry);
    };
    applyTelemetry();
    btnTelemetry.addEventListener('click', () => {
      showTelemetry = !showTelemetry;
      writeStorage(TELEMETRY_STORAGE_KEY, showTelemetry ? '1' : '0');
      applyTelemetry();
    });

    render3d.onChange(() => {
      if (this.open && this.tab === 'options') this.renderOptions();
    });
    onFullscreenChange(() => {
      if (this.open && this.tab === 'options') {
        const focusedId = this.nav.getFocused()?.dataset.navId ?? null;
        this.renderOptions();
        if (focusedId) {
          const el = this.optionsBody.querySelector<HTMLElement>(`[data-nav-id="${focusedId}"]`);
          if (el) this.nav.focus(el);
        }
      }
    });
    byId('btn-settings').addEventListener('click', () => openModal('settings'));
  }

  // ---------------------------------------------------------------------------
  // Scoreboard
  // ---------------------------------------------------------------------------

  private renderScoreboard(): void {
    const { engine } = this.deps;
    this.scoreboard.innerHTML = '';
    engine.players.forEach((p, i) => {
      const chip = document.createElement('div');
      chip.className = 'gm-score-chip';
      chip.style.setProperty('--pc', PLAYER_COLORS[i]);
      chip.title = `${BREEDS[engine.breeds[i]].name}${p.isAi ? ' (AI)' : ''} — ${p.wins} round win${p.wins === 1 ? '' : 's'}`;
      const tag = document.createElement('span');
      tag.className = 'gm-score-tag';
      tag.textContent = p.isAi ? `P${i + 1} AI` : `P${i + 1}`;
      const wins = document.createElement('span');
      wins.className = 'gm-score-wins';
      wins.textContent = String(p.wins);
      chip.append(tag, wins);
      this.scoreboard.appendChild(chip);
    });
  }
}
