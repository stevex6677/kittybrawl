import { GESTURE_CONTROL_ENABLED } from '../config';
import { GameEngine } from '../engine';
import { createSliderRow, createSyncedBadge, formatStepValue } from './dom';
import { GameSettings } from './gameSettings';
import { GameNumericKey, SETTING_SECTIONS } from './settingSpecs';

interface BoundSlider {
  slider: HTMLInputElement;
  valSpan: HTMLElement;
  format: (v: number) => string;
}

/** Body of the "Game Settings (Live Tunable)" modal. */
export class SettingsPanel {
  private sliders = new Map<GameNumericKey, BoundSlider>();

  constructor(
    private readonly host: HTMLElement,
    private readonly engine: GameEngine,
    private readonly settings: GameSettings,
    /** Shown as a callout when gesture control is enabled. */
    private readonly openGestureTuning: () => void
  ) {
    settings.onChange((change) => {
      if (change === 'layout') this.render();
      else this.syncValues();
    });
  }

  /** Updates slider positions and labels without rebuilding the DOM (keeps an active drag alive). */
  syncValues(): void {
    const cfg = this.engine.config;
    for (const [key, b] of this.sliders) {
      b.slider.value = String(cfg[key]);
      b.valSpan.textContent = b.format(cfg[key]);
    }
  }

  render(): void {
    this.host.innerHTML = '';
    this.sliders.clear();
    const cfg = this.engine.config;

    for (const sec of SETTING_SECTIONS) {
      const card = document.createElement('div');
      card.className = 'settings-section';
      const h4 = document.createElement('h4');
      h4.textContent = sec.title;
      card.appendChild(h4);

      const grid = document.createElement('div');
      grid.className = 'settings-grid';

      const toggle = sec.toggle;
      if (toggle) {
        const toggleItem = document.createElement('div');
        toggleItem.className = 'setting-item';
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = toggle.label;
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = cfg[toggle.key];
        check.addEventListener('change', () => {
          this.settings.setBoolean(toggle.key, check.checked);
        });
        toggleLabel.append(nameSpan, check);
        toggleItem.appendChild(toggleLabel);
        grid.appendChild(toggleItem);
      }

      for (const spec of sec.items) {
        const format = (v: number) => formatStepValue(v, spec.step, spec.unit);
        const row = createSliderRow(spec.label, spec, cfg[spec.key], format(cfg[spec.key]));
        const dimmed =
          toggle !== undefined &&
          !cfg[toggle.key] &&
          (toggle.dims === 'all' || toggle.dims.includes(spec.key));
        if (dimmed) row.item.style.opacity = '0.45';
        if (GESTURE_CONTROL_ENABLED && spec.key === 'maxSpeed') {
          row.nameWrap.appendChild(createSyncedBadge());
        }

        this.sliders.set(spec.key, { slider: row.slider, valSpan: row.valSpan, format });
        row.slider.addEventListener('input', () => {
          this.settings.setNumber(spec.key, parseFloat(row.slider.value));
        });
        grid.appendChild(row.item);
      }

      card.appendChild(grid);
      this.host.appendChild(card);
    }

    if (GESTURE_CONTROL_ENABLED) {
      // Compact cross-link directing webcam gesture tuning to the live Gesture Lab dock
      const callout = document.createElement('div');
      callout.className = 'settings-gesture-callout';
      const textWrap = document.createElement('div');
      textWrap.className = 'settings-gesture-callout-text';
      textWrap.innerHTML = `
        <strong>Webcam Gesture Controls</strong>
        <span>Tune pose thresholds, walk &amp; steering curves, sensitivities, and practice bot live alongside the camera preview.</span>
      `;
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-debug';
      openBtn.textContent = 'Open Gesture Tuning →';
      openBtn.addEventListener('click', this.openGestureTuning);
      callout.append(textWrap, openBtn);
      this.host.appendChild(callout);
    }
  }
}
