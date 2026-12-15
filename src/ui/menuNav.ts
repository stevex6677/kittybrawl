import { formatButtonForKind, GamepadKind, getMenuNavButtons } from '../input/gamepadProfiles';
import { InputManager, MenuPadState } from '../input/inputManager';
import { isFullscreenShortcut } from './fullscreen';

/**
 * Controller-first focus navigation for menus.
 *
 * Focus moves spatially between visible navigable elements (stick / D-pad / arrow keys),
 * A / Enter activates, B / Backspace backs out, L / R (LB / RB, SL / SR) switch tabs.
 *
 * Markup contract:
 * - Navigable: `button`, `input[type=range|checkbox]`, or any element with `data-nav`.
 *   Children of a `[data-nav]` element are not separately navigable (composite widgets).
 * - `data-nav-skip`: never focus this element (mouse-only controls).
 * - `data-nav-id`: stable id, so focus survives a re-render of the same control.
 * - `data-nav-adjust`: left/right change the value instead of moving focus; the element
 *   receives a `nav-adjust` CustomEvent with `detail` = -1 | 1. Bare range inputs step natively.
 * - `data-nav-home`: tab-list entries; B from page content returns to the active one.
 * - `data-nav-zone`: up/down never leave the enclosing zone (e.g. side nav vs page).
 * - `data-nav-default`: preferred element when entering a page.
 * - `nav-activate` CustomEvent (cancelable, `detail` = NavActivation) fires before the
 *   element is clicked; call preventDefault() to handle it yourself.
 */

export type NavDir = 'up' | 'down' | 'left' | 'right';

export type NavSource = { kind: 'gamepad'; index: number } | { kind: 'keyboard' };

export interface NavActivation {
  source: NavSource;
}

export interface MenuNavHost {
  /** Element whose descendants are navigable right now (menu shell, or an open modal). */
  getScope(): HTMLElement | null;
  /** Elements inside the scope that act as the "parent level" (tab list); B returns here. */
  getHomeTarget(): HTMLElement | null;
  /** Default target when entering the current page (e.g. after a tab switch). */
  getPageRoot(): HTMLElement | null;
  /** Scroll container for pages without focusable content. */
  getScrollContainer(): HTMLElement | null;
  /** B / Backspace with focus already on the home level (or nothing to return to). */
  onBack(): void;
  onCycleTab(dir: 1 | -1): void;
  /** Called when the input method changes so button hints can be redrawn. */
  onHintModeChange?(mode: HintMode): void;
  /** `viaPointer` is true when the mouse hovered the element (not a deliberate controller move). */
  onFocusChange?(el: HTMLElement | null, viaPointer: boolean): void;
}

/** Which glyph set the on-screen hints should use. */
export type HintMode = { kind: 'keyboard' } | { kind: 'gamepad'; pad: GamepadKind };

const NAV_SELECTOR =
  'button, [data-nav], input[type="range"], input[type="checkbox"]';

const REPEAT_DELAY_MS = 340;
const REPEAT_RATE_MS = 95;
const STICK_THRESHOLD = 0.5;

function isVisible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden';
}

function isNavigable(el: HTMLElement, scope: HTMLElement): boolean {
  if (el.hasAttribute('data-nav-skip')) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.closest('[data-nav-skip]')) return false;
  // Children of a composite navigable widget are handled by that widget.
  const parentNav = el.parentElement?.closest('[data-nav]');
  if (parentNav && scope.contains(parentNav)) return false;
  return isVisible(el);
}

/** Picks the closest candidate in a direction: edge gap along the axis + weighted cross-axis offset. */
function findInDirection(
  from: DOMRect,
  candidates: HTMLElement[],
  dir: NavDir
): HTMLElement | null {
  const fcx = from.left + from.width / 2;
  const fcy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let gap: number;
    let cross: number;
    let overlap: boolean;

    if (dir === 'right' || dir === 'left') {
      if (dir === 'right' ? cx <= fcx + 1 || r.right <= from.right - 1 : cx >= fcx - 1 || r.left >= from.left + 1) {
        continue;
      }
      gap = dir === 'right' ? r.left - from.right : from.left - r.right;
      overlap = r.top < from.bottom - 2 && r.bottom > from.top + 2;
      cross = overlap ? 0 : Math.abs(cy - fcy);
    } else {
      if (dir === 'down' ? cy <= fcy + 1 || r.bottom <= from.bottom - 1 : cy >= fcy - 1 || r.top >= from.top + 1) {
        continue;
      }
      gap = dir === 'down' ? r.top - from.bottom : from.top - r.bottom;
      overlap = r.left < from.right - 2 && r.right > from.left + 2;
      cross = overlap ? Math.abs(cx - fcx) * 0.15 : Math.abs(cx - fcx);
    }

    const score = Math.max(0, gap) + cross * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export class MenuNavigator {
  private focused: HTMLElement | null = null;
  private focusedId: string | null = null;
  private padPrev = new Map<number, boolean[]>();
  private held: { key: string; next: number } | null = null;
  private wasBlocked = true;
  private readonly waitForNeutral = new Set<number>();
  private hintKey = '';
  private pointerMode = false;
  private active = false;

  constructor(
    private readonly input: InputManager,
    private readonly host: MenuNavHost
  ) {
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('mousemove', this.onPointerMove, { passive: true });
  }

  /** Enable/disable (e.g. while the menu is closed). Re-enabling ignores buttons already held. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.waitForNeutral.clear();
    this.hintKey = '';
    this.padPrev.clear();
    this.held = null;
    this.wasBlocked = true;
    if (!on) this.setFocus(null);
    else this.showFocus();
  }

  /** Keep focus, but consume buttons still down when an overlay gives control back. */
  resume(): void {
    this.padPrev.clear();
    this.held = null;
    this.wasBlocked = false;
    this.hintKey = '';
    this.waitForNeutral.clear();
    for (const pad of this.input.readMenuPads()) {
      this.padPrev.set(pad.index, pad.buttons);
      if (Math.max(Math.abs(pad.dir.x), Math.abs(pad.dir.y)) >= STICK_THRESHOLD) {
        this.waitForNeutral.add(pad.index);
      }
    }
    this.showFocus();
  }

  getFocused(): HTMLElement | null {
    return this.focused;
  }

  /** Moves focus to an element (or the best default in `container`). */
  focus(el: HTMLElement | null, opts: { scroll?: boolean } = {}): void {
    this.setFocus(el, opts.scroll ?? true);
  }

  /** Focus the preferred element of a container (data-nav-default, else first navigable). */
  focusFirstIn(container: HTMLElement | null): void {
    const scope = this.host.getScope();
    if (!scope || !container) return;
    const items = this.collect(scope).filter((el) => container.contains(el));
    const preferred =
      items.find((el) => el.hasAttribute('data-nav-default')) ?? items[0] ?? null;
    this.setFocus(preferred);
  }

  /** Call every frame while the menu is open. */
  update(now = performance.now()): void {
    if (!this.active) return;
    const scope = this.host.getScope();
    if (!scope) return;

    // Re-acquire focus after a re-render replaced the focused element
    if (this.focused && (!this.focused.isConnected || !scope.contains(this.focused) || !isVisible(this.focused))) {
      const replacement = this.focusedId
        ? scope.querySelector<HTMLElement>(`[data-nav-id="${CSS.escape(this.focusedId)}"]`)
        : null;
      if (replacement && isNavigable(replacement, scope)) {
        this.setFocus(replacement, false);
      } else {
        this.focused = null;
        this.focusFirstIn(this.host.getPageRoot() ?? scope);
      }
    }

    const pads = this.input.readMenuPads();
    const blocked = this.input.isCapturing();
    if (blocked || this.wasBlocked) {
      // While (and right after) a rebind capture, record state only, so the press that
      // completed the capture does not also activate the focused control.
      for (const p of pads) this.padPrev.set(p.index, p.buttons);
      this.held = null;
      this.wasBlocked = blocked;
      return;
    }

    let dirKey: NavDir | null = null;
    let dirSource: MenuPadState | null = null;
    let scroll = 0;
    // Consume every pad's edges, but only act once per frame, even if two players confirm together.
    let handled = false;
    for (const pad of pads) {
      const prev = this.padPrev.get(pad.index);
      this.padPrev.set(pad.index, pad.buttons);
      if (!prev || handled) continue;
      const edge = (b: number) => Boolean(pad.buttons[b] && !prev[b]);
      const anyEdge = pad.buttons.some((v, i) => v && !prev[i]);
      const moved = Math.abs(pad.dir.x) >= STICK_THRESHOLD || Math.abs(pad.dir.y) >= STICK_THRESHOLD;
      if (!moved) this.waitForNeutral.delete(pad.index);
      if (anyEdge || moved) this.setHintMode({ kind: 'gamepad', pad: pad.kind });

      if (edge(pad.nav.back) || edge(pad.nav.confirm)) {
        if (edge(pad.nav.back)) this.back();
        else this.activate({ kind: 'gamepad', index: pad.index });
        if (!this.active || this.host.getScope() !== scope) return;
        handled = true;
        continue;
      }
      if (edge(4) || edge(5)) {
        this.showFocus();
        this.host.onCycleTab(edge(4) ? -1 : 1);
        handled = true;
        continue;
      }
      if (this.waitForNeutral.has(pad.index)) continue;

      if (!dirKey && moved) {
        dirSource = pad;
        dirKey =
          Math.abs(pad.dir.x) > Math.abs(pad.dir.y)
            ? pad.dir.x > 0
              ? 'right'
              : 'left'
            : pad.dir.y > 0
              ? 'down'
              : 'up';
      }
      if (pad.scroll !== 0) scroll = pad.scroll;
    }

    if (handled) return;

    // Stick / D-pad auto-repeat
    if (dirKey && dirSource) {
      const key = `${dirSource.index}:${dirKey}`;
      if (!this.held || this.held.key !== key) {
        this.held = { key, next: now + REPEAT_DELAY_MS };
        this.move(dirKey);
      } else if (now >= this.held.next) {
        this.held.next = now + REPEAT_RATE_MS;
        this.move(dirKey);
      }
    } else {
      this.held = null;
    }

    if (scroll !== 0) {
      this.host.getScrollContainer()?.scrollBy({ top: scroll * 14 });
    }
  }

  // ---------------------------------------------------------------------------

  private collect(scope: HTMLElement): HTMLElement[] {
    return Array.from(scope.querySelectorAll<HTMLElement>(NAV_SELECTOR)).filter((el) =>
      isNavigable(el, scope)
    );
  }

  private setFocus(el: HTMLElement | null, scroll = true, viaPointer = false): void {
    if (this.focused === el) return;
    this.focused?.classList.remove('nav-focus');
    this.focused = el;
    this.focusedId = el?.dataset.navId ?? null;
    if (el) {
      el.classList.add('nav-focus');
      if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    this.host.onFocusChange?.(el, viaPointer);
  }

  private showFocus(): void {
    if (this.pointerMode) {
      this.pointerMode = false;
      this.host.getScope()?.closest('[data-nav-root]')?.classList.remove('nav-pointer');
    }
  }

  private move(dir: NavDir): void {
    const scope = this.host.getScope();
    if (!scope) return;
    this.showFocus();

    const cur = this.focused;
    if (!cur) {
      this.focusFirstIn(this.host.getPageRoot() ?? scope);
      return;
    }

    if ((dir === 'left' || dir === 'right') && this.adjust(cur, dir === 'right' ? 1 : -1)) {
      return;
    }

    // Up/down stay inside the current zone (side nav vs page) so the bottom of a page doesn't
    // jump into the side bar; left/right may cross zones.
    const zone = cur.closest('[data-nav-zone]');
    const candidates = this.collect(scope).filter(
      (e) => e !== cur && (dir === 'left' || dir === 'right' || e.closest('[data-nav-zone]') === zone)
    );
    const next = findInDirection(cur.getBoundingClientRect(), candidates, dir);
    if (next) {
      this.setFocus(next);
    } else if ((dir === 'up' || dir === 'down') && zone?.hasAttribute('data-nav-wrap')) {
      const zoneItems = this.collect(scope).filter((e) => e.closest('[data-nav-zone]') === zone);
      if (zoneItems.length > 1) {
        this.setFocus(dir === 'up' ? zoneItems[zoneItems.length - 1] : zoneItems[0]);
      }
    } else if (dir === 'up' || dir === 'down') {
      // Nothing further: scroll long pages (How to Play) instead
      this.host.getScrollContainer()?.scrollBy({ top: dir === 'down' ? 120 : -120, behavior: 'smooth' });
    }
  }

  /** Returns true if the element consumed a left/right adjustment. */
  private adjust(el: HTMLElement, dir: 1 | -1): boolean {
    if (el instanceof HTMLInputElement && el.type === 'range') {
      const min = Number(el.min || 0);
      const max = Number(el.max || 100);
      const base = Number(el.step) || 1;
      // Coarse steps (~40 per sweep) for fine-grained sliders, snapped to the slider's own step
      const step = Math.max(base, Math.round((max - min) / 40 / base) * base);
      const next = Math.min(max, Math.max(min, Number(el.value) + dir * step));
      if (next !== Number(el.value)) {
        el.value = String(next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }
    if (el.hasAttribute('data-nav-adjust')) {
      el.dispatchEvent(new CustomEvent('nav-adjust', { detail: dir }));
      return true;
    }
    return false;
  }

  private activate(source: NavSource): void {
    const el = this.focused;
    this.showFocus();
    if (!el) {
      this.focusFirstIn(this.host.getPageRoot() ?? this.host.getScope());
      return;
    }
    const ev = new CustomEvent<NavActivation>('nav-activate', {
      detail: { source },
      cancelable: true,
    });
    if (el.dispatchEvent(ev)) el.click();
    if (this.input.isCapturing()) this.wasBlocked = true;
  }

  private back(): void {
    this.showFocus();
    const home = this.host.getHomeTarget();
    if (home && this.focused && !home.contains(this.focused)) {
      const target =
        home.querySelector<HTMLElement>('.active[data-nav-home], [data-nav-home].active') ??
        home.querySelector<HTMLElement>('[data-nav-home]');
      if (target) {
        this.setFocus(target);
        return;
      }
    }
    this.host.onBack();
  }

  private setHintMode(mode: HintMode): void {
    const key = mode.kind === 'gamepad' ? `gp:${mode.pad}` : 'kb';
    if (key === this.hintKey) return;
    this.hintKey = key;
    this.host.onHintModeChange?.(mode);
  }

  private onPointerMove = (e: MouseEvent): void => {
    if (!this.active || (e.movementX === 0 && e.movementY === 0)) return;
    if (!this.pointerMode) {
      this.pointerMode = true;
      this.host.getScope()?.closest('[data-nav-root]')?.classList.add('nav-pointer');
    }
    // Hovering a control makes it the focus, so a controller continues from there
    const scope = this.host.getScope();
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(NAV_SELECTOR);
    if (scope && target && scope.contains(target)) {
      const owner = target.parentElement?.closest<HTMLElement>('[data-nav]');
      const el = owner && scope.contains(owner) ? owner : target;
      if (isNavigable(el, scope)) this.setFocus(el, false, true);
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active || this.input.isCapturing() || e.defaultPrevented || isFullscreenShortcut(e)) return;
    if (!this.host.getScope()) return;
    const map: Record<string, NavDir> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const dir = map[e.code];
    if (dir) {
      e.preventDefault();
      this.setHintMode({ kind: 'keyboard' });
      this.move(dir);
      return;
    }
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
      e.preventDefault();
      // Prevent the browser from also "clicking" whatever the mouse last focused
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.setHintMode({ kind: 'keyboard' });
      if (!e.repeat) this.activate({ kind: 'keyboard' });
      return;
    }
    if (e.code === 'Backspace') {
      e.preventDefault();
      this.setHintMode({ kind: 'keyboard' });
      if (!e.repeat) this.back();
    }
  };
}

export type HintAction =
  | 'confirm'
  | 'back'
  | 'prevTab'
  | 'nextTab'
  | 'menu'
  | 'addCpu'
  | 'removeCpu'
  | 'aiDiff'
  /** Team Battle lobby: shoulder / trigger shortcuts and the AI difficulty face button */
  | 'lb'
  | 'rb'
  | 'lt'
  | 'rt'
  | 'teamDiff';

/** Renders a small button glyph for on-screen hints. */
export function hintCap(
  mode: HintMode,
  action: HintAction
): string {
  if (mode.kind === 'keyboard') {
    const keys: Record<typeof action, string> = {
      confirm: 'Enter',
      back: 'Backspace',
      prevTab: 'Q',
      nextTab: 'E',
      menu: 'Esc',
      addCpu: '+',
      removeCpu: '−',
      aiDiff: 'Tab',
      lb: '[',
      rb: ']',
      lt: '⇧[',
      rt: '⇧]',
      teamDiff: 'Tab',
    };
    return `<kbd>${keys[action]}</kbd>`;
  }
  const nav = getMenuNavButtons(mode.pad);
  const btn =
    action === 'confirm'
      ? nav.confirm
      : action === 'back'
        ? nav.back
        : action === 'addCpu'
          ? nav.addCpu
          : action === 'removeCpu'
            ? nav.removeCpu
            : action === 'teamDiff'
              ? nav.removeCpu
            : action === 'lb'
              ? 4
            : action === 'rb'
              ? 5
            : action === 'lt'
              ? 6
            : action === 'rt'
              ? 7
            : action === 'aiDiff'
              ? 6
              : action === 'prevTab'
                ? 4
                : action === 'nextTab'
                  ? 5
                  : mode.pad === 'joycon-l'
                    ? 8
                    : 9;
  const fmt = formatButtonForKind(btn, mode.pad);
  return `<span class="gp-cap ${fmt.badgeStyle}">${fmt.short}</span>`;
}
