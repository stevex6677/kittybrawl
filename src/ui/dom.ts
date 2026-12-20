/** Required element lookup: fails loudly at startup if index.html and the UI code drift apart. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`UI element #${id} is missing from index.html`);
  return el as T;
}

/** On/off switch button (pause menu Options page). */
export function setSwitch(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute('aria-checked', String(on));
  btn.classList.toggle('on', on);
  btn.textContent = on ? 'ON' : 'OFF';
}

/** Formats a slider value with as many decimals as its step needs. */
export function formatStepValue(v: number, step: number, unit = ''): string {
  if (Number.isInteger(step)) return `${Math.round(v)}${unit}`;
  const decimals = String(step).split('.')[1]?.length ?? 0;
  return `${v.toFixed(decimals)}${unit}`;
}

/** "⇄ Synced" pill for settings mirrored between Game Settings and the Gesture Lab. */
export function createSyncedBadge(): HTMLElement {
  const pill = document.createElement('span');
  pill.className = 'synced-setting-pill';
  pill.title = 'Mirrored setting — changing this updates both Gesture Lab and Game Settings';
  pill.textContent = '⇄ Synced';
  return pill;
}

/** A labelled range input row (`.setting-item`) used by Game Settings and the Gesture Lab. */
export interface SliderRow {
  item: HTMLDivElement;
  nameWrap: HTMLSpanElement;
  valSpan: HTMLSpanElement;
  slider: HTMLInputElement;
}

export function createSliderRow(
  label: string,
  spec: { min: number; max: number; step: number },
  value: number,
  valueText: string
): SliderRow {
  const item = document.createElement('div');
  item.className = 'setting-item';

  const labelRow = document.createElement('div');
  labelRow.className = 'setting-label-row';
  const nameWrap = document.createElement('span');
  nameWrap.className = 'setting-name-with-badge';
  const nameSpan = document.createElement('span');
  nameSpan.textContent = label;
  nameWrap.appendChild(nameSpan);

  const valSpan = document.createElement('span');
  valSpan.className = 'setting-val';
  valSpan.textContent = valueText;
  labelRow.append(nameWrap, valSpan);

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = String(spec.min);
  slider.max = String(spec.max);
  slider.step = String(spec.step);
  slider.value = String(value);

  item.append(labelRow, slider);
  return { item, nameWrap, valSpan, slider };
}

/** Creates an element with a class and, optionally, inner HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
