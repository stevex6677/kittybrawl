import { AiManager } from '../ai';
import { AudioVolumes, SoundEffects } from '../audio';
import { GameEngine } from '../engine';
import {
  aiDifficultyLabel,
  getLocale,
  I18nKey,
  Locale,
  onLocaleChange,
  setLocale,
  t,
  teamName,
} from '../i18n';
import { GestureController } from '../input/gesture';
import { formatKeyCode, InputManager } from '../input/inputManager';
import { BREED_ORDER } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import {
  GROUND_FUR_FADE_SECONDS,
  groundFurSeconds,
  MAX_GROUND_FUR_SECONDS,
  QualityPreset,
  setGroundFurSeconds,
} from '../render3d/prefs';
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from '../storage';
import { AI_DIFFICULTIES, AiDifficulty, CatBreed, DEFAULT_AI_DIFFICULTY, PlayerId, TeamId } from '../types';
import { catSpot, catTag, shapeLineup } from './catShelf';
import { byId, el, setSwitch } from './dom';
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
import { TEAM_COLORS } from './players';
import { GameBooleanKey } from './settingSpecs';
import type { Tutorial } from './tutorial';

const BREEDS_STORAGE_KEY = 'kitty_brawl_breeds_v1';
const TELEMETRY_STORAGE_KEY = 'kitty_brawl_show_telemetry';

/**
 * Pause-menu sections, in nav order (L / R, LB / RB, SL / SR or Q / E cycle through these).
 * Fighters, arena and Human / CPU are chosen before the match (front end), never mid-match.
 */
export const MENU_TABS = ['options', 'controls', 'advanced'] as const;
const MATCH_MENU_TABS = ['match', 'gameplay', 'options', 'controls'] as const;
export type MenuTab = (typeof MENU_TABS)[number] | (typeof MATCH_MENU_TABS)[number];
const MENU_TAB_KEYS: Record<MenuTab, I18nKey> = {
  match: 'menu.tab.match',
  gameplay: 'menu.tab.gameplay',
  controls: 'menu.tab.controls',
  options: 'menu.tab.options',
  advanced: 'menu.tab.advanced',
};

const AUDIO_SLIDERS: [keyof AudioVolumes, I18nKey][] = [
  ['music', 'opt.music'],
  ['sfx', 'opt.sfx'],
  ['voice', 'opt.voice'],
  ['ambience', 'opt.ambience'],
];

/** Gameplay switches surfaced on the Options page (the rest live in Advanced → All Game Settings). */
const GAMEPLAY_TOGGLES: { key: GameBooleanKey; labelKey: I18nKey; subKey: I18nKey }[] = [
  { key: 'skillsEnabled', labelKey: 'opt.skills', subKey: 'opt.skillsSub' },
  { key: 'dashEnabled', labelKey: 'opt.dash', subKey: 'opt.dashSub' },
  { key: 'brakeEnabled', labelKey: 'opt.brake', subKey: 'opt.brakeSub' },
  { key: 'cameraDynamicEnabled', labelKey: 'opt.dynamicCam', subKey: 'opt.dynamicCamSub' },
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
  /** While it is running, the Match page restarts or skips a lesson instead of a round. */
  getTutorial: () => Tutorial;
}

/**
 * Controller-first pause menu. Every control on Controls / Options is a
 * single focus target driven by MenuNavigator (stick / D-pad, A, B, L / R); rarely-changed
 * and mouse-oriented settings live on the Advanced page.
 */
export class PauseMenu {
  private readonly root = byId('pause-menu');
  private readonly tabs = byId('gm-tabs');
  private readonly prompt = byId('gm-prompt');
  private returnFocus: HTMLElement | null = null;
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
  private capturing = false;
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
        if (this.promptOpen()) return this.prompt;
        if (deps.isModalOpen()) return deps.getModalPanel();
        return this.root.querySelector<HTMLElement>('.gm-shell');
      },
      getHomeTarget: () => null,
      getPageRoot: () =>
        this.promptOpen() ? this.prompt : deps.isModalOpen() ? deps.getModalPanel() : this.activePage(),
      getScrollContainer: () => {
        if (this.promptOpen()) return this.prompt.querySelector('div');
        if (deps.isModalOpen()) return deps.getModalPanel()?.querySelector<HTMLElement>('.modal-body') ?? null;
        return this.pages;
      },
      onBack: () => {
        if (this.promptOpen()) this.dismissPrompt();
        else if (deps.isModalOpen()) deps.closeModals();
        else if (!this.panelOnClose && this.tab !== 'match') this.enterTab('match');
        else this.close();
      },
      onCycleTab: (dir) => this.cycleTab(dir),
      onFocusChange: () => this.renderHints(),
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
    byId('btn-skip-lesson').addEventListener('click', () => {
      this.close();
      deps.getTutorial().skipLesson();
    });
    byId('btn-restart').addEventListener('click', () => {
      if (deps.getTutorial().isActive()) {
        this.close();
        deps.getTutorial().restartLesson();
        return;
      }
      this.confirm(t('menu.restartTitle'), t('menu.restartDetail'), t('menu.restartConfirm'), () => {
        this.close();
        engine.resetRound(false);
      });
    });
    byId('btn-quit-main').addEventListener('click', () => {
      if (deps.getTutorial().isActive()) {
        deps.onQuitToMainMenu?.();
        return;
      }
      this.confirm(t('menu.quitTitle'), t('menu.quitDetail'), t('menu.quitConfirm'), () => deps.onQuitToMainMenu?.());
    });

    settings.onChange((change) => {
      if (change === 'layout' && this.open) this.renderOptions();
    });

    this.initAdvanced();
    this.syncStaticCopy();
    this.renderOptions();
    this.renderHints();
    onLocaleChange(() => {
      const focusedId = this.open ? (this.nav.getFocused()?.dataset.navId ?? null) : null;
      this.syncStaticCopy();
      this.renderOptions();
      this.renderTabs();
      if (this.open && this.tab === 'match') this.renderScoreboard();
      this.renderHints();
      if (focusedId && this.open) {
        const target = this.root.querySelector<HTMLElement>(`[data-nav-id="${focusedId}"]`);
        if (target) this.nav.focus(target);
      }
    });
    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
  }

  private syncStaticCopy(): void {
    this.root.querySelector('.gm-shell')?.setAttribute('aria-label', t('menu.aria'));
    const pausedHeading = this.root.querySelector('[data-menu-page="match"] h2');
    if (pausedHeading) pausedHeading.textContent = t('menu.paused');
    byId('btn-resume').textContent = t('menu.resume');
    byId('btn-restart').textContent = t('menu.restartRound');
    byId('btn-quit-main').textContent = t('menu.quitToMain');
    byId('btn-ctrl-cancel-capture').textContent = t('common.cancel');

    const adv = this.root.querySelector<HTMLElement>('[data-menu-page="advanced"]');
    if (adv) {
      const intro = adv.querySelector('.adv-intro');
      if (intro) intro.textContent = t('adv.intro');
      const titles = adv.querySelectorAll<HTMLElement>('.opt-group-title');
      if (titles[0]) titles[0].textContent = t('adv.controllersTitle');
      if (titles[1]) titles[1].textContent = t('adv.gameTuning');
      if (titles[2]) titles[2].textContent = t('adv.developer');
      byId('btn-pair-webhid').textContent = t('adv.pairWebHid');
      byId('btn-reset-bindings').textContent = t('adv.resetBindings');
      const sub = adv.querySelector('.adv-subtitle');
      if (sub) sub.textContent = t('adv.stickGrip');
      const setOptLabel = (btnId: string, labelKey: I18nKey, subKey: I18nKey) => {
        const row = byId(btnId).closest('.opt-row');
        const lbl = row?.querySelector('.opt-label');
        if (lbl) lbl.innerHTML = `${t(labelKey)}<small>${t(subKey)}</small>`;
      };
      setOptLabel('btn-settings', 'adv.allSettings', 'adv.allSettingsSub');
      byId('btn-settings').textContent = t('common.open');
      setOptLabel('btn-telemetry', 'adv.telemetry', 'adv.telemetrySub');
      setOptLabel('btn-test-mode', 'adv.testMode', 'adv.testModeSub');
      setOptLabel('btn-replay-mode', 'adv.replayMode', 'adv.replayModeSub');
      byId('btn-replay-mode').textContent = t('common.open');
    }

    const settingsTitle = document.querySelector('#settings-modal .modal-header h3');
    if (settingsTitle) settingsTitle.textContent = t('settings.title');
    byId('btn-reset-settings').textContent = t('common.resetDefaults');
    byId('btn-close-settings').textContent = t('common.done');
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

  toggle(): void {
    if (this.open) this.close();
    else this.openMenu();
  }

  /**
   * Opens Options / Controls from the main menu: same pages, but no
   * Resume / Restart / Quit, and closing returns to the caller.
   */
  openAsPanel(tab: (typeof MENU_TABS)[number], onClose: () => void): void {
    this.panelOnClose = onClose;
    this.openMenu(tab);
  }

  close(): void {
    if (this.deps.isModalOpen()) this.deps.closeModals();
    this.prompt.classList.add('hidden');
    this.returnFocus = null;
    this.open = false;
    this.nav.setActive(false);
    this.root.classList.add('hidden');
    this.deps.onMenuClose?.();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const panelClose = this.panelOnClose;
    if (panelClose) {
      this.panelOnClose = null;
      panelClose();
      return;
    }
    this.deps.engine.paused = false;
    this.deps.input.inputBlocked = false;
  }

  /** Q/E keys from the global key handler, and L/R on controllers. */
  cycleTab(dir: 1 | -1): void {
    if (this.promptOpen() || this.deps.isModalOpen() || this.deps.input.isCapturing()) return;
    const tabs: readonly MenuTab[] = this.panelOnClose ? MENU_TABS : MATCH_MENU_TABS;
    this.enterTab(tabs[(tabs.indexOf(this.tab) + dir + tabs.length) % tabs.length]);
  }

  private promptOpen(): boolean {
    return !this.prompt.classList.contains('hidden');
  }

  private dismissPrompt(): void {
    this.prompt.classList.add('hidden');
    this.nav.resume();
    if (this.returnFocus?.isConnected) this.nav.focus(this.returnFocus);
    else this.nav.focusFirstIn(this.activePage());
    this.returnFocus = null;
  }

  private showPrompt(title: string, detail: string, buttons: HTMLButtonElement[], grid = false): void {
    this.returnFocus = this.nav.getFocused();
    byId('gm-question').textContent = title;
    byId('gm-detail').textContent = detail;
    const choices = byId('gm-choices');
    choices.classList.toggle('key-grid', grid);
    choices.replaceChildren(...buttons);
    this.prompt.classList.remove('hidden');
    this.prompt.querySelector('div')!.scrollTop = 0;
    this.nav.resume();
    this.nav.focusFirstIn(this.prompt);
  }

  private confirm(title: string, detail: string, label: string, action: () => void): void {
    const cancel = document.createElement('button');
    cancel.textContent = t('common.cancel');
    cancel.onclick = () => this.dismissPrompt();
    const accept = document.createElement('button');
    accept.textContent = label;
    accept.onclick = action;
    this.showPrompt(title, detail, [cancel, accept]);
  }

  /** Gamepad users can edit keyboard layouts without reaching for a keyboard. */
  chooseKey(label: string, current: string, apply: (code: string) => void): void {
    const keys = [
      ...Array.from('QWERTYUIOPASDFGHJKLZXCVBNM', c => 'Key' + c),
      'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
      ...Array.from('1234567890', c => 'Digit' + c),
      'Space', 'Enter', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
      'Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Minus', 'Equal',
    ];
    const buttons = keys.map(code => {
      const btn = document.createElement('button');
      btn.textContent = formatKeyCode(code);
      if (code === current) btn.dataset.navDefault = '';
      btn.onclick = () => {
        this.dismissPrompt();
        apply(code);
      };
      return btn;
    });
    this.showPrompt(label, t('menu.chooseKeyDetail'), buttons, true);
  }

  /** Re-renders the scoreboard (e.g. when AI mode changes externally). */
  refreshScoreboard(): void {
    if (this.open && this.tab === 'match') this.renderScoreboard();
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
    const capturing = this.deps.input.isCapturing();
    if (this.capturing !== capturing) {
      this.capturing = capturing;
      if (capturing) this.nav.getFocused()?.scrollIntoView({ block: 'nearest' });
      this.renderHints();
    }
  }

  private activePage(): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-menu-page="${this.tab}"]`);
  }

  private openMenu(tab: MenuTab = 'match'): void {
    const { engine, input } = this.deps;
    this.open = true;
    engine.paused = true;
    input.inputBlocked = true;
    this.modalWasOpen = false;
    const learning = this.deps.getTutorial().isActive();
    byId('btn-restart').textContent = learning ? 'Restart Lesson' : 'Restart Round';
    byId('btn-skip-lesson').classList.toggle('hidden', !learning);
    this.renderOptions();
    this.renderTabs();
    this.hintMode = this.defaultHintMode();
    this.root.classList.remove('hidden');
    this.menuTip.classList.add('faded');
    this.nav.setActive(true);
    this.enterTab(tab);
  }

  /** Controller glyphs if a human player is on a controller, else keyboard. */
  private defaultHintMode(): HintMode {
    const { input, engine } = this.deps;
    for (const player of engine.players) {
      if (player.isAi) continue;
      const s = input.getPlayerDeviceSummary(player.id);
      if (s.kind === 'gamepad' && s.connected && s.gamepadKind) {
        return { kind: 'gamepad', pad: s.gamepadKind };
      }
    }
    const pad = input.getConnectedGamepads()[0];
    return pad ? { kind: 'gamepad', pad: pad.profile.kind } : { kind: 'keyboard' };
  }

  private renderHints(): void {
    const m = this.hintMode;
    const el = this.nav.getFocused();
    const prompt = this.promptOpen();
    const edit = el?.hasAttribute('data-nav-adjust');
    const slider = el?.classList.contains('nav-slider-row');
    const bind = el?.matches('.ctrl-bind-btn, .ctrl-key-cap');
    const claim = el?.matches('.device-cycle') && m.kind === 'gamepad';
    const action = claim
      ? t('menu.useThisPad')
      : bind
        ? t('common.remap')
        : el?.querySelector('.gm-switch')
          ? t('common.toggle')
          : t('common.select');
    const home = this.tab === 'match';
    const movement = el?.closest('.ctrl-dir-keys, .key-grid') ? '✥' : prompt ? '← →' : '↑ ↓';
    const back = prompt
      ? t('common.cancel')
      : home
        ? t('menu.resume')
        : this.panelOnClose
          ? t('common.close')
          : t('menu.backToMatch');
    this.hints.innerHTML = this.deps.input.isCapturing()
      ? `<span>${hintCap(m, 'menu')} ${t('menu.cancelBinding')}</span>`
      : `
        <span>${movement} ${t('common.move')}</span>
        ${edit ? `<span>← → ${t('common.change')}</span>` : ''}
        ${slider ? '' : `<span>${hintCap(m, 'confirm')} ${action}</span>`}
        <span>${hintCap(m, 'back')}${home && !prompt ? hintCap(m, 'menu') : ''} ${back}</span>
        ${prompt || this.panelOnClose || home ? '' : `<span>${hintCap(m, 'menu')} ${t('menu.resume')}</span>`}
      `;
    this.tabPrevHint.innerHTML = hintCap(m, 'prevTab');
    this.tabNextHint.innerHTML = hintCap(m, 'nextTab');
  }

  private renderTabs(): void {
    const tabs = this.panelOnClose ? MENU_TABS : MATCH_MENU_TABS;
    this.tabs.replaceChildren(...tabs.map(tab => {
      const btn = document.createElement('button');
      btn.dataset.menuTab = tab;
      btn.setAttribute('role', 'tab');
      btn.textContent = !this.panelOnClose && tab === 'options' ? t('menu.tab.audioVideo') : t(MENU_TAB_KEYS[tab]);
      btn.onclick = () => this.enterTab(tab);
      return btn;
    }));
    this.tabPrevHint.onclick = () => this.cycleTab(-1);
    this.tabNextHint.onclick = () => this.cycleTab(1);
  }

  private enterTab(tab: MenuTab): void {
    this.tab = tab;
    for (const btn of this.tabs.children) {
      btn.setAttribute('aria-selected', String(btn.getAttribute('data-menu-tab') === tab));
    }
    this.root.querySelectorAll<HTMLElement>('[data-menu-page]').forEach(page => {
      page.classList.toggle('active', page.dataset.menuPage === tab);
    });
    if (tab === 'match') this.renderScoreboard();
    this.deps.onTabChange?.(tab);
    this.nav.resume();
    this.nav.focusFirstIn(this.activePage());
    this.pages.scrollTop = 0;
    this.renderHints();
  }

  // ---------------------------------------------------------------------------
  // Options page (controller-first)
  // ---------------------------------------------------------------------------

  private renderOptions(): void {
    const { audio, render3d, engine, settings } = this.deps;
    const host = this.optionsBody;
    host.innerHTML = '';

    const general = createGroup(t('opt.general'));
    general.append(
      createChoiceRow<Locale>({
        navId: 'opt-language',
        label: t('common.language'),
        sub: t('common.languageSub'),
        options: [
          { value: 'en', label: 'English' },
          { value: 'zh', label: '简体中文' },
        ],
        value: getLocale(),
        onChange: (next) => {
          setLocale(next, true);
        },
      })
    );

    const sound = createGroup(t('opt.audio'));
    sound.append(
      createToggleRow({
        navId: 'opt-sound',
        label: t('opt.sound'),
        value: !audio.muted,
        onChange: (on) => {
          audio.muted = !on;
          this.renderOptions();
        },
      })
    );
    const volumes = audio.getVolumes();
    for (const [key, labelKey] of AUDIO_SLIDERS) {
      sound.append(
        createSliderRow({
          navId: `opt-vol-${key}`,
          label: t(labelKey),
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

    const gfx = createGroup(t('opt.graphics'));
    if (isFullscreenSupported()) {
      gfx.append(
        createToggleRow({
          navId: 'opt-fullscreen',
          label: t('opt.fullscreen'),
          sub: t('opt.fullscreenSub'),
          value: isFullscreen(),
          onChange: (on) => {
            void setFullscreen(on).then(() => {
              if (on && !isFullscreen()) {
                const hint = host.querySelector('[data-nav-id="opt-fullscreen"] small');
                if (hint) hint.textContent = t('fs.blocked');
              }
            });
          },
        })
      );
    }
    gfx.append(
      createChoiceRow<QualityPreset>({
        navId: 'opt-quality',
        label: t('opt.quality'),
        sub: t('opt.qualitySub'),
        options: [
          { value: 'low', label: t('opt.qualityLow') },
          { value: 'med', label: t('opt.qualityMed') },
          { value: 'high', label: t('opt.qualityHigh') },
        ],
        value: render3d.getQuality(),
        wrap: false,
        onChange: (q) => {
          render3d.setQuality(q);
          this.renderOptions();
        },
      }),
      createSliderRow({
        navId: 'opt-ground-fur',
        label: t('opt.groundFur'),
        sub: t('opt.groundFurSub', { sec: GROUND_FUR_FADE_SECONDS }),
        min: 0,
        max: MAX_GROUND_FUR_SECONDS,
        step: 1,
        value: groundFurSeconds,
        format: (v) => `${v} s`,
        onInput: setGroundFurSeconds,
      })
    );

    const play = createGroup(t('opt.gameplay'));
    const aiPlayers = engine.players.filter((p) => p.isAi);
    if (aiPlayers.length > 0) {
      const currentAiDiff: AiDifficulty = aiPlayers[0].aiDifficulty ?? DEFAULT_AI_DIFFICULTY;
      play.append(
        createChoiceRow<AiDifficulty>({
          navId: 'opt-ai-diff',
          label: t('opt.aiDifficulty'),
          sub: t('opt.aiDifficultySub'),
          options: AI_DIFFICULTIES.map((value) => ({ value, label: aiDifficultyLabel(value) })),
          value: currentAiDiff,
          onChange: (next) => {
            for (const p of aiPlayers) this.deps.ai.setAi(p.id, next);
            this.renderOptions();
          },
        })
      );
    }
    const cfg = engine.config;
    for (const item of GAMEPLAY_TOGGLES) {
      play.append(
        createToggleRow({
          navId: `opt-${item.key}`,
          label: t(item.labelKey),
          sub: t(item.subKey),
          value: cfg[item.key],
          onChange: (on) => settings.setBoolean(item.key, on),
        })
      );
    }
    play.append(
      createSliderRow({
        navId: 'opt-maxHp',
        label: t('opt.maxHp'),
        sub: t('opt.maxHpSub'),
        min: 30,
        max: 300,
        step: 10,
        value: cfg.maxHp,
        format: (v) => `${Math.round(v)} HP`,
        onInput: (v) => settings.setNumber('maxHp', v),
      })
    );

    host.append(general, sound, gfx);
    const gameplay = this.root.querySelector<HTMLElement>('[data-menu-page="gameplay"]')!;
    if (this.panelOnClose) host.append(play);
    else gameplay.replaceChildren(play);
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
    const panel = (name: string, wins: number | null, color: string, cats: typeof engine.players) => {
      const side = el('article', 'fe-side');
      side.style.setProperty('--tc', color);
      const head = el('header');
      head.append(el('h3', undefined, name));
      if (wins !== null) head.append(el('b', 'gm-wins', String(wins)));
      const lineup = el('div', 'fe-lineup');
      lineup.append(
        ...cats.map((p) => {
          const tag = catTag(p.isAi ? t('common.cpu') : `P${p.id + 1}`, p.color, true);
          tag.append(el('small', undefined, p.hp > 0 ? `${Math.ceil(p.hp)} HP` : 'K.O.'));
          const spot = catSpot(engine.breeds[p.id], p.color, [tag]);
          spot.firstElementChild!.classList.add('picked');
          spot.classList.toggle('ko', p.hp <= 0);
          return spot;
        })
      );
      shapeLineup(lineup, cats.length, cats.length > 2 ? 2 : 1);
      side.append(head, lineup);
      return side;
    };
    this.scoreboard.replaceChildren(
      ...(engine.isTeamMode()
        ? ([0, 1] as TeamId[]).map((team) =>
            panel(
              teamName(team),
              engine.teamWins[team],
              TEAM_COLORS[team],
              engine.players.filter((p) => p.team === team)
            )
          )
        : [panel(t('menu.catsCount', { n: engine.players.length }), null, '#653f67', engine.players)])
    );
  }
}
