import { AiManager } from '../ai';
import { SoundEffects } from '../audio';
import { sanitizeGameConfig } from '../config';
import { GameEngine } from '../engine';
import { GestureController, PracticeSandbox } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { Render3DController } from '../render3d/controller';
import { onExternalSettingsFileChange } from '../settingsStore';
import { AutosavePill } from './autosavePill';
import { BindingsPanel } from './bindingsPanel';
import { byId } from './dom';
import { GameSettings } from './gameSettings';
import { GestureLab } from './gestureLab';
import { Hud } from './hud';
import { PauseMenu } from './pauseMenu';
import { SettingsPanel } from './settingsPanel';
import { TestModePanel } from './testModePanel';

type ModalKind = 'settings' | 'controls';

/**
 * Wires the DOM UI together: HUD, pause menu, settings/bindings modals, test mode
 * panel and gesture lab. Owns pause/modal state and the global keyboard shortcuts.
 */
export class GameUI {
  private readonly hud: Hud;
  private readonly menu: PauseMenu;
  private readonly settingsPanel: SettingsPanel;
  private readonly bindingsPanel: BindingsPanel;
  private readonly testPanel: TestModePanel;
  private readonly gestureLab: GestureLab;

  private readonly modals: Record<ModalKind, HTMLElement> = {
    settings: byId('settings-modal'),
    controls: byId('controls-modal'),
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
    this.testPanel = new TestModePanel(engine);
    this.menu = new PauseMenu({
      engine,
      input,
      audio,
      gesture,
      render3d,
      hud: this.hud,
      ai,
      openModal: (which) => this.openModal(which),
      closeModals: () => this.closeModals(),
      isModalOpen: () => this.openModalKind !== null,
    });
    this.gestureLab = new GestureLab(engine, input, gesture, sandbox, settings, autosave, {
      isMenuOpen: () => this.menu.isOpen(),
      isModalOpen: () => this.openModalKind !== null,
      closeMenu: () => this.menu.close(),
      onHintsChanged: () => this.menu.refreshHowTo(),
    });
    this.settingsPanel = new SettingsPanel(byId('settings-body'), engine, settings, () => {
      this.menu.close();
      this.gestureLab.openTuning();
    });
    this.bindingsPanel = new BindingsPanel(engine, input, settings, () => this.menu.refreshHowTo());
    settings.onChange(() => this.menu.refreshHowTo());
    ai.onChange(() => {
      this.hud.update();
      this.menu.refreshHowTo();
    });

    this.initModals(settings);
    this.initKeyboardShortcuts();
    this.initCursorAutoHide();
    this.settingsPanel.render();
    this.bindingsPanel.render();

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

  /** Controller Start/+ (polled by the main loop). */
  toggleMenu(): void {
    this.menu.toggle();
  }

  /** Called once per frame after the engine steps. */
  updateHud(): void {
    this.hud.update();
    this.menu.update();
    this.testPanel.update();
    this.gestureLab.update();
    if (this.openModalKind === 'controls') this.bindingsPanel.updateLivePads();
  }

  private initModals(settings: GameSettings): void {
    byId('btn-close-settings').addEventListener('click', () => this.closeModals());
    byId('btn-close-controls').addEventListener('click', () => this.closeModals());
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
    if (which === 'settings') this.settingsPanel.render();
    else this.bindingsPanel.render();
    for (const [kind, el] of Object.entries(this.modals)) {
      el.classList.toggle('hidden', kind !== which);
    }
  }

  private closeModals(): void {
    this.bindingsPanel.cancelCapture();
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
   * Capture phase so it runs before key-binding capture swallows Escape.
   */
  private initKeyboardShortcuts(): void {
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.input.isCapturing()) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          if (this.openModalKind) this.closeModals();
          else this.menu.toggle();
          return;
        }
        const menuActive = this.menu.isOpen() && !this.openModalKind;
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
