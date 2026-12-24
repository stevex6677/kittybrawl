import { AiManager } from '../ai';
import { SoundEffects } from '../audio';
import { sanitizeGameConfig } from '../config';
import { GameEngine } from '../engine';
import { t } from '../i18n';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { HardwareNoticeEvent, InputManager } from '../input/inputManager';
import { Render3DController } from '../render3d/controller';
import { onExternalSettingsFileChange } from '../settingsStore';
import { PlayerControlFrame } from '../types';
import { AutosavePill } from './autosavePill';
import { ControllersPanel } from './controllersPanel';
import { FrontEnd } from './frontEnd';
import { byId } from './dom';
import { isFullscreenShortcut, toggleFullscreen } from './fullscreen';
import { GameSettings } from './gameSettings';
import { GestureLab } from './gestureLab';
import { Hud } from './hud';
import { PauseMenu } from './pauseMenu';
import { PhonePairingModal } from './phoneModal';
import { SettingsPanel } from './settingsPanel';
import { TestModePanel } from './testModePanel';
import { ReplayModePanel } from './replayModePanel';

type ModalKind = 'settings';

/**
 * Wires the DOM UI together: HUD, pause menu (including the Controllers studio),
 * settings modal, test mode panel, hardware connection toasts, and gesture lab.
 */
export class GameUI {
  private readonly hud: Hud;
  private readonly menu: PauseMenu;
  private readonly settingsPanel: SettingsPanel;
  private readonly controllersPanel: ControllersPanel;
  private readonly testPanel: TestModePanel;
  private readonly replayPanel: ReplayModePanel;
  private readonly gestureLab: GestureLab;
  private readonly frontEnd: FrontEnd;
  private readonly phoneModal: PhonePairingModal;
  private readonly toastEl = byId('controller-toast');
  private toastTimer = 0;

  private readonly modals: Record<ModalKind, HTMLElement> = {
    settings: byId('settings-modal'),
  };
  private openModalKind: ModalKind | null = null;

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    audio: SoundEffects,
    private readonly gesture: GestureController,
    sandbox: PracticeSandbox,
    render3d: Render3DController,
    ai: AiManager
  ) {
    const autosave = new AutosavePill(byId('debug-autosave-pill'));
    const settings = new GameSettings(engine, gesture, autosave);

    this.hud = new Hud(engine, input, gesture, sandbox, ai, render3d);
    this.phoneModal = new PhonePairingModal(input);
    this.menu = new PauseMenu({
      engine,
      input,
      audio,
      gesture,
      render3d,
      hud: this.hud,
      ai,
      settings,
      openModal: (which) => this.openModal(which),
      closeModals: () => this.closeModals(),
      isPhoneModalOpen: () => this.phoneModal.isOpen(),
      isModalOpen: () => this.openModalKind !== null,
      getModalPanel: () =>
        this.openModalKind
          ? this.modals[this.openModalKind].querySelector<HTMLElement>('.modal-panel')
          : null,
      onTabChange: (tab) => {
        this.controllersPanel?.cancelCapture();
        if (tab === 'controls' || tab === 'advanced') this.controllersPanel?.render();
      },
      onMenuClose: () => {
        this.controllersPanel?.cancelCapture();
      },
      onQuitToMainMenu: () => this.frontEnd.quitToMainMenu(),
      getTutorial: () => this.frontEnd.tutorial,
    });
    this.gestureLab = new GestureLab(engine, input, gesture, sandbox, settings, autosave, {
      isMenuOpen: () => this.menu.isOpen(),
      isModalOpen: () => this.openModalKind !== null || this.phoneModal.isOpen(),
      closeMenu: () => this.menu.close(),
      onHintsChanged: () => undefined,
    });
    this.settingsPanel = new SettingsPanel(byId('settings-body'), engine, settings, () => {
      this.menu.close();
      this.gestureLab.openTuning();
    });
    this.controllersPanel = new ControllersPanel(
      engine,
      input,
      ai,
      settings,
      () => undefined,
      () => !this.menu.isPanelMode(),
      (label, current, apply) => this.menu.chooseKey(label, current, apply)
    );

    ai.onChange(() => {
      this.hud.update();
      this.menu.refreshScoreboard();
    });
    input.onHardwareEvent((ev) => this.showHardwareToast(ev));

    this.testPanel = new TestModePanel(engine, input, ai);
    this.replayPanel = new ReplayModePanel(engine, audio, render3d);
    this.frontEnd = new FrontEnd({
      testPanel: this.testPanel,
      replayPanel: this.replayPanel,
      engine,
      input,
      audio,
      ai,
      render3d,
      menu: this.menu,
      openPhoneModal: () => this.openPhoneModal(),
      isPhoneModalOpen: () => this.phoneModal.isOpen(),
    });
    this.replayPanel.setOnExit(() => this.frontEnd.quitToMainMenu());
    byId('btn-replay-mode').addEventListener('click', () => void this.frontEnd.enterReplayMode());

    this.initModals(settings);
    this.initKeyboardShortcuts();
    this.initCursorAutoHide();
    this.settingsPanel.render();
    this.controllersPanel.render();

    onExternalSettingsFileChange((external) => {
      const prevRotateMode = this.gesture.getConfig().rotateMode;
      if (external.game) {
        this.engine.updateConfig(sanitizeGameConfig(external.game));
      }
      if (external.gesture || external.game) {
        this.gestureLab.applyExternalConfig(external.gesture, prevRotateMode);
      }
      settings.notify('layout');
    });
  }

  public openPhoneModal(): void {
    this.phoneModal.show(() => {
      if (this.menu.isOpen()) this.menu.resumeNavigation();
      else this.frontEnd.resumeNavigation();
    });
  }

  public getPhonePhase(): 'lobby' | 'playing' | 'results' | 'waiting' {
    return this.frontEnd.getPhonePhase();
  }

  public getLobbyBreedName(pid: number): string {
    return this.frontEnd.getLobbyBreedName(pid);
  }

  /** Controller Start/+ (or − on single Joy-Con L), polled by the main loop. */
  toggleMenu(): void {
    if (this.replayPanel.isActive()) return;
    if (this.input.isCapturing()) {
      this.controllersPanel.cancelCapture();
      return;
    }
    if (this.phoneModal.isOpen()) {
      this.phoneModal.close();
      return;
    }
    if (this.openModalKind) this.closeModals();
    else if (this.menu.isOpen()) this.menu.close();
    else if (this.frontEnd.isActive()) this.frontEnd.onMenuButton();
    else this.menu.toggle();
  }

  /** True when the in-page 3v3 AI Replay Mode is active. */
  isReplayModeActive(): boolean {
    return this.replayPanel.isActive();
  }

  /** Until its last lesson the tutorial moves the sparring cat instead of the AI. */
  steerTutorialPartner(frames: PlayerControlFrame[]): void {
    this.frontEnd.tutorial.steerPartner(frames);
  }

  /** Advances replay playback by `dt` seconds. */
  stepReplay(dt: number): void {
    this.replayPanel.step(dt);
  }

  /** A front-end screen or the replay library fully covers the arena (skip 3D loading and rendering). */
  isFrontEndOpaque(): boolean {
    return this.frontEnd.isOpaque() || this.replayPanel.coversArena();
  }

  /** The match is over: the KO screen must not start another round. */
  blocksRoundConfirm(): boolean {
    return this.frontEnd.blocksRoundConfirm();
  }

  /** Called once per frame after the engine steps. */
  updateHud(roundOverElapsedSec = 0): void {
    this.frontEnd.update();
    this.hud.update(roundOverElapsedSec, this.frontEnd.getRoundsToWin());
    if (this.phoneModal.isOpen()) this.phoneModal.update();
    else this.menu.update();
    this.testPanel.update();
    this.gestureLab.update();
    const tab = this.menu.getTab();
    if (this.menu.isOpen() && (tab === 'controls' || tab === 'advanced')) {
      this.controllersPanel.updateLive();
    }
  }

  private showHardwareToast(ev: HardwareNoticeEvent): void {
    let text = '';
    let tone = 'connected';
    if (ev.type === 'reconnected' && ev.assignedTo !== undefined) {
      text = t('toast.reconnected', { name: ev.name, n: ev.assignedTo + 1 });
      tone = 'connected';
    } else if (ev.type === 'connected' && ev.assignedTo !== undefined) {
      text = t('toast.connectedAssigned', { name: ev.name, n: ev.assignedTo + 1 });
      tone = 'connected';
    } else if (ev.type === 'connected') {
      text = t('toast.connectedUnassigned', { name: ev.name });
      tone = 'connected';
    } else {
      text =
        ev.assignedTo !== undefined
          ? t('toast.disconnectedAssigned', { name: ev.name, n: ev.assignedTo + 1 })
          : t('toast.disconnected', { name: ev.name });
      tone = 'disconnected';
    }

    this.toastEl.className = `controller-toast ${tone}`;
    this.toastEl.innerHTML = `
      <span class="controller-toast-icon">${renderDeviceSvg(ev.kind, 22)}</span>
      <span class="controller-toast-text">${text}</span>
    `;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3400);
  }

  private initModals(settings: GameSettings): void {
    byId('btn-close-settings').addEventListener('click', () => this.closeModals());
    byId('btn-reset-settings').addEventListener('click', () => settings.reset());
    // Backdrop click dismisses
    for (const el of Object.values(this.modals)) {
      el.addEventListener('click', (e) => {
        if (e.target === el) this.closeModals();
      });
    }
  }

  private openModal(which: ModalKind): void {
    this.openModalKind = which;
    this.engine.paused = true;
    this.input.inputBlocked = true;
    this.settingsPanel.render();
    for (const [kind, el] of Object.entries(this.modals)) {
      el.classList.toggle('hidden', kind !== which);
    }
  }

  private closeModals(): void {
    for (const el of Object.values(this.modals)) el.classList.add('hidden');
    this.openModalKind = null;
    // Modals opened from the pause menu return to the pause menu rather than unpausing
    if (!this.menu.isOpen()) {
      this.engine.paused = false;
      this.input.inputBlocked = false;
    }
  }

  /**
   * Esc toggles the menu (or backs out of a modal); Q/E switch menu tabs.
   * Arrows / Enter / Backspace are handled by the menu's controller-style navigator.
   * Capture phase so it runs before key-binding capture swallows Escape.
   */
  private initKeyboardShortcuts(): void {
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.input.isCapturing()) return;
        if (isFullscreenShortcut(e)) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) void toggleFullscreen();
          return;
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          if (e.repeat) return;
          if (this.replayPanel.isActive()) this.replayPanel.handleEscape();
          else if (this.phoneModal.isOpen()) this.phoneModal.close();
          else if (this.openModalKind) this.closeModals();
          else if (this.menu.isOpen()) this.menu.close();
          else if (this.frontEnd.isActive()) this.frontEnd.back();
          else this.menu.toggle();
          return;
        }
        const menuActive = this.menu.isOpen() && !this.openModalKind && !this.phoneModal.isOpen();
        if (menuActive && (e.code === 'KeyQ' || e.code === 'KeyE')) {
          e.preventDefault();
          this.menu.cycleTab(e.code === 'KeyQ' ? -1 : 1);
        }
      },
      true
    );
  }

  /** Hide the mouse cursor over the arena after a moment of inactivity. */
  private initCursorAutoHide(): void {
    const stage = document.querySelector('.stage-wrap') as HTMLElement;
    let timer = 0;
    stage.addEventListener('mousemove', () => {
      stage.classList.remove('cursor-idle');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!this.menu.isOpen() && !this.openModalKind) {
          stage.classList.add('cursor-idle');
        }
      }, 1800);
    });
  }
}
