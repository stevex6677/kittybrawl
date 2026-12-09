import { GameEngine, MAX_ENERGY } from '../engine';
import { readStorage, writeStorage } from '../storage';
import { CatBuffKind, PlayerId } from '../types';
import { byId, setSwitch } from './dom';
import { PLAYER_IDS } from './players';

const TEST_MODE_STORAGE_KEY = 'kitty_brawl_test_mode';

/**
 * Floating sandbox bar for playtesting: set a player's HP/energy, grant tomes.
 * Enabled from the pause menu (persisted) or with the `?test=1` URL param.
 */
export class TestModePanel {
  private readonly panel = byId('test-mode-panel');
  private readonly menuSwitch = byId<HTMLButtonElement>('btn-test-mode');
  private readonly tabs = PLAYER_IDS.map((id) => byId<HTMLButtonElement>(`test-tab-p${id + 1}`));
  private readonly btnCollapse = byId<HTMLButtonElement>('btn-test-collapse');
  private readonly btnClose = byId<HTMLButtonElement>('btn-test-close');
  private readonly hpSlider = byId<HTMLInputElement>('test-hp-slider');
  private readonly hpVal = byId('test-hp-val');
  private readonly energySlider = byId<HTMLInputElement>('test-energy-slider');
  private readonly energyVal = byId('test-energy-val');

  private enabled: boolean;
  private collapsed = false;
  private selectedPid: PlayerId = 0;
  private draggingHp = false;
  private draggingEnergy = false;

  constructor(private readonly engine: GameEngine) {
    const urlTest = new URLSearchParams(window.location.search).get('test');
    this.enabled = urlTest === '1' || readStorage(TEST_MODE_STORAGE_KEY) === '1';

    this.menuSwitch.addEventListener('click', () => {
      this.setEnabled(!this.enabled);
      this.menuSwitch.blur();
    });
    this.btnClose.addEventListener('click', () => {
      this.setEnabled(false);
      this.btnClose.blur();
    });
    this.btnCollapse.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      this.applyVisibility();
      this.btnCollapse.blur();
    });
    this.tabs.forEach((tab, id) => {
      tab.addEventListener('click', () => {
        this.selectPlayer(id as PlayerId);
        tab.blur();
      });
    });
    this.bindSliders();
    this.bindQuickActions();
    this.applyVisibility();
  }

  /** Called every frame: mirrors live HP/energy into the sliders unless one is being dragged. */
  update(): void {
    if (this.enabled) this.sync(false);
  }

  private setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    writeStorage(TEST_MODE_STORAGE_KEY, enabled ? '1' : '0');
    this.applyVisibility();
  }

  private applyVisibility(): void {
    setSwitch(this.menuSwitch, this.enabled);
    this.panel.classList.toggle('hidden', !this.enabled);
    this.panel.classList.toggle('collapsed', this.collapsed);
    this.btnCollapse.textContent = this.collapsed ? '▴' : '▾';
    this.sync(true);
  }

  private selectPlayer(pid: PlayerId): void {
    this.selectedPid = pid;
    this.tabs.forEach((tab, id) => tab.classList.toggle('active', id === pid));
    this.sync(true);
  }

  private bindSliders(): void {
    this.bindDragSlider(
      this.hpSlider,
      (dragging) => (this.draggingHp = dragging),
      () => this.draggingHp,
      (val) => {
        this.engine.setPlayerHp(this.selectedPid, val);
        this.hpVal.textContent = `${Math.round(val)}`;
      }
    );
    this.bindDragSlider(
      this.energySlider,
      (dragging) => (this.draggingEnergy = dragging),
      () => this.draggingEnergy,
      (val) => {
        this.engine.setPlayerEnergy(this.selectedPid, val);
        this.energyVal.textContent = `${Math.round(val)}`;
      }
    );
  }

  /** While dragging, live engine values must not overwrite the slider position. */
  private bindDragSlider(
    slider: HTMLInputElement,
    setDragging: (dragging: boolean) => void,
    isDragging: () => boolean,
    onInput: (val: number) => void
  ): void {
    slider.addEventListener('pointerdown', () => setDragging(true));
    slider.addEventListener('input', () => onInput(Number(slider.value)));
    const endDrag = () => {
      if (!isDragging()) return;
      setDragging(false);
      slider.blur();
    };
    slider.addEventListener('change', endDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  private bindQuickActions(): void {
    const onClick = (selector: string, action: (btn: HTMLButtonElement) => void) => {
      this.panel.querySelectorAll<HTMLButtonElement>(selector).forEach((btn) => {
        btn.addEventListener('click', () => {
          action(btn);
          btn.blur();
        });
      });
    };

    // HP presets and decrement
    onClick('[data-test-hp]', (btn) => {
      const raw = btn.dataset.testHp;
      const nextHp = raw === 'max' ? this.engine.config.maxHp : Number(raw ?? 100);
      this.engine.setPlayerHp(this.selectedPid, nextHp);
      this.sync(true);
    });
    onClick('[data-test-hp-delta]', (btn) => {
      const delta = Number(btn.dataset.testHpDelta ?? 0);
      const cur = this.engine.players[this.selectedPid].hp;
      this.engine.setPlayerHp(this.selectedPid, Math.max(1, cur + delta));
      this.sync(true);
    });

    // Energy presets
    onClick('[data-test-energy]', (btn) => {
      this.engine.setPlayerEnergy(this.selectedPid, Number(btn.dataset.testEnergy ?? MAX_ENERGY));
      this.sync(true);
    });

    // Grant a Meowgic Tome buff directly
    onClick('[data-test-tome]', (btn) => {
      const buff = btn.dataset.testTome as CatBuffKind | undefined;
      if (buff) this.engine.grantTomeBuff(this.selectedPid, buff);
    });

    // Drop a physical tome in front of the player / clear buffs & Healing Pack
    onClick('#btn-test-spawn-tome', () => this.engine.spawnTomeNearPlayer(this.selectedPid));
    onClick('#btn-test-clear-buffs', () => this.engine.clearPlayerBuffs(this.selectedPid));
    onClick('#btn-test-fill-skill', () => this.engine.fillSkillMeter(this.selectedPid));
  }

  private sync(force: boolean): void {
    const p = this.engine.players[this.selectedPid];
    const maxHp = String(Math.max(1, Math.round(this.engine.config.maxHp)));
    if (this.hpSlider.max !== maxHp) this.hpSlider.max = maxHp;
    if (force || !this.draggingHp) {
      const hp = Math.round(p.hp);
      this.hpSlider.value = String(hp);
      this.hpVal.textContent = `${hp}`;
    }
    if (force || !this.draggingEnergy) {
      const energy = Math.round(p.energy);
      this.energySlider.value = String(energy);
      this.energyVal.textContent = `${energy}`;
    }
  }
}
