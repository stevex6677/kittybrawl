import { resetConfig, saveConfig } from '../config';
import { GameEngine } from '../engine';
import { GestureController } from '../input/gesture';
import { AutosavePill } from './autosavePill';
import { GameBooleanKey, GameNumericKey } from './settingSpecs';

/**
 * - `values`: numbers changed; controls can update in place.
 * - `layout`: a toggle flipped or settings were reset/reloaded; re-render anything that dims or hides controls.
 */
export type SettingsChange = 'values' | 'layout';

/**
 * Single place that edits and saves GameConfig. Game Settings, the Gesture Lab and
 * the How to Play page subscribe so mirrored controls stay in sync.
 */
export class GameSettings {
  private listeners: ((change: SettingsChange) => void)[] = [];

  constructor(
    private readonly engine: GameEngine,
    private readonly gesture: GestureController,
    private readonly autosave: AutosavePill
  ) {}

  onChange(fn: (change: SettingsChange) => void): void {
    this.listeners.push(fn);
  }

  /** Tells subscribers the config changed from outside (e.g. settings file edited on disk). */
  notify(change: SettingsChange): void {
    for (const fn of this.listeners) fn(change);
  }

  setNumber(key: GameNumericKey, value: number): void {
    const next = { ...this.engine.config, [key]: value };
    this.engine.updateConfig(next);
    saveConfig(next);
    if (key === 'maxSpeed') {
      this.gesture.updateConfig({ moveSpeedMax: value });
    }
    this.autosave.flash();
    this.notify('values');
  }

  setBoolean(key: GameBooleanKey, value: boolean): void {
    const next = { ...this.engine.config, [key]: value };
    this.engine.updateConfig(next);
    saveConfig(next, true);
    this.autosave.flash();
    this.notify('layout');
  }

  reset(): void {
    const fresh = resetConfig();
    this.engine.updateConfig(fresh);
    this.gesture.updateConfig({ moveSpeedMax: fresh.maxSpeed }, { immediate: true });
    this.autosave.flash();
    this.notify('layout');
  }
}
