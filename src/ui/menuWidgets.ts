import { NavActivation } from './menuNav';

/**
 * Controller-friendly menu rows. Each row is a single focus target for MenuNavigator:
 * left/right change the value, A / Enter / click activates. Small ◀ ▶ arrows stay
 * clickable for the mouse.
 */

function onAdjust(el: HTMLElement, fn: (dir: 1 | -1) => void): void {
  el.setAttribute('data-nav-adjust', '');
  el.addEventListener('nav-adjust', (e) => fn((e as CustomEvent<1 | -1>).detail));
}

/** Lets a row react to *which* device pressed A (e.g. "use this controller"). */
export function onNavActivate(el: HTMLElement, fn: (a: NavActivation) => boolean | void): void {
  el.addEventListener('nav-activate', (e) => {
    if (fn((e as CustomEvent<NavActivation>).detail) === true) e.preventDefault();
  });
}

function rowShell(navId: string, label: string, sub?: string): { row: HTMLElement; ctrl: HTMLElement } {
  const row = document.createElement('div');
  row.className = 'opt-row nav-row';
  row.dataset.nav = '';
  row.dataset.navId = navId;
  const lab = document.createElement('div');
  lab.className = 'opt-label';
  lab.textContent = label;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    lab.appendChild(small);
  }
  const ctrl = document.createElement('div');
  ctrl.className = 'opt-ctrl';
  row.append(lab, ctrl);
  return { row, ctrl };
}

function arrow(dir: 1 | -1, onStep: (dir: 1 | -1) => void): HTMLElement {
  const a = document.createElement('span');
  a.className = 'cycle-arrow';
  a.textContent = dir < 0 ? '◀' : '▶';
  a.addEventListener('click', (e) => {
    e.stopPropagation();
    onStep(dir);
  });
  return a;
}

export interface CycleOptions {
  navId: string;
  /** Current value: trusted HTML built by the caller, or a DOM node (e.g. a portrait canvas). */
  valueHtml: string | Node;
  onStep: (dir: 1 | -1) => void;
  /** Click / A. Defaults to stepping forward. */
  onActivate?: () => void;
  className?: string;
  title?: string;
  /** Mark as preferred entry point for the page. */
  isDefault?: boolean;
}

/** Compact `◀ value ▶` selector (used inside fighter slots). */
export function createCycle(opts: CycleOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cycle' + (opts.className ? ` ${opts.className}` : '');
  el.dataset.nav = '';
  el.dataset.navId = opts.navId;
  if (opts.isDefault) el.dataset.navDefault = '';
  if (opts.title) el.title = opts.title;
  const val = document.createElement('span');
  val.className = 'cycle-value';
  if (typeof opts.valueHtml === 'string') val.innerHTML = opts.valueHtml;
  else val.appendChild(opts.valueHtml);
  el.append(arrow(-1, opts.onStep), val, arrow(1, opts.onStep));
  onAdjust(el, opts.onStep);
  el.addEventListener('click', () => (opts.onActivate ? opts.onActivate() : opts.onStep(1)));
  return el;
}

/** On/off row; A, click, or left/right toggles. */
export function createToggleRow(opts: {
  navId: string;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (on: boolean) => void;
}): HTMLElement {
  const { row, ctrl } = rowShell(opts.navId, opts.label, opts.sub);
  const sw = document.createElement('span');
  sw.className = 'gm-switch' + (opts.value ? ' on' : '');
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(opts.value));
  sw.textContent = opts.value ? 'ON' : 'OFF';
  ctrl.appendChild(sw);
  row.addEventListener('click', () => opts.onChange(!opts.value));
  onAdjust(row, (dir) => {
    const want = dir > 0;
    if (want !== opts.value) opts.onChange(want);
  });
  return row;
}

/** Segmented choice row (e.g. Low / Medium / High). */
export function createChoiceRow<T extends string>(opts: {
  navId: string;
  label: string;
  sub?: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** Wrap around at the ends when stepping. */
  wrap?: boolean;
}): HTMLElement {
  const { row, ctrl } = rowShell(opts.navId, opts.label, opts.sub);
  const seg = document.createElement('div');
  seg.className = 'gm-seg';
  const idx = Math.max(0, opts.options.findIndex((o) => o.value === opts.value));
  opts.options.forEach((o) => {
    const b = document.createElement('span');
    b.className = 'gm-seg-opt' + (o.value === opts.value ? ' active' : '');
    b.textContent = o.label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (o.value !== opts.value) opts.onChange(o.value);
    });
    seg.appendChild(b);
  });
  ctrl.appendChild(seg);
  const step = (dir: 1 | -1) => {
    const n = opts.options.length;
    let next = idx + dir;
    if (opts.wrap !== false) next = (next + n) % n;
    else next = Math.max(0, Math.min(n - 1, next));
    if (next !== idx) opts.onChange(opts.options[next].value);
  };
  onAdjust(row, step);
  row.addEventListener('click', () => step(1));
  return row;
}

/** Slider row; left/right step the value, the bar itself stays draggable with the mouse. */
export function createSliderRow(opts: {
  navId: string;
  label: string;
  sub?: string;
  min: number;
  max: number;
  step: number;
  /** Step used by left/right (defaults to `step`). */
  navStep?: number;
  value: number;
  format: (v: number) => string;
  onInput: (v: number) => void;
}): HTMLElement {
  const { row, ctrl } = rowShell(opts.navId, opts.label, opts.sub);
  row.classList.add('nav-slider-row');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(opts.min);
  input.max = String(opts.max);
  input.step = String(opts.step);
  input.value = String(opts.value);
  input.tabIndex = -1;
  const out = document.createElement('span');
  out.className = 'opt-value';
  out.textContent = opts.format(opts.value);
  const apply = () => {
    const v = Number(input.value);
    out.textContent = opts.format(v);
    opts.onInput(v);
  };
  input.addEventListener('input', apply);
  // Keep arrow keys from also nudging a mouse-focused slider
  input.addEventListener('change', () => input.blur());
  onAdjust(row, (dir) => {
    const s = opts.navStep ?? opts.step;
    const v = Math.min(opts.max, Math.max(opts.min, Number(input.value) + dir * s));
    if (v === Number(input.value)) return;
    input.value = String(v);
    apply();
  });
  const nudge = (d: 1 | -1) => row.dispatchEvent(new CustomEvent('nav-adjust', { detail: d }));
  ctrl.append(arrow(-1, nudge), input, out, arrow(1, nudge));
  return row;
}

/** Row with a button-like action on the right; A / click runs it. */
export function createActionRow(opts: {
  navId: string;
  label: string;
  sub?: string;
  action: string;
  onActivate: () => void;
  tone?: 'default' | 'danger' | 'accent';
}): HTMLElement {
  const { row, ctrl } = rowShell(opts.navId, opts.label, opts.sub);
  const b = document.createElement('span');
  b.className = 'gm-btn' + (opts.tone && opts.tone !== 'default' ? ` ${opts.tone}` : '');
  b.textContent = opts.action;
  ctrl.appendChild(b);
  row.addEventListener('click', () => opts.onActivate());
  return row;
}

/** Titled group wrapper used by Options / Advanced. */
export function createGroup(title: string, hint?: string): HTMLElement {
  const g = document.createElement('div');
  g.className = 'opt-group';
  const h = document.createElement('h3');
  h.className = 'opt-group-title';
  h.textContent = title;
  if (hint) {
    const s = document.createElement('span');
    s.className = 'opt-group-hint';
    s.textContent = hint;
    h.appendChild(s);
  }
  g.appendChild(h);
  return g;
}
