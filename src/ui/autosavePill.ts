const idleText = (): string =>
  import.meta.env.DEV ? 'config/settings.json ✓' : 'In-memory';

/** Gesture Lab pill that briefly flashes whenever a setting is saved. */
export class AutosavePill {
  private timer: number | null = null;

  constructor(private readonly el: HTMLElement) {
    this.el.textContent = idleText();
  }

  flash(): void {
    this.el.textContent = import.meta.env.DEV ? 'Saved to config ✓' : 'Updated ✓';
    this.el.classList.add('flash');
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.el.classList.remove('flash');
      this.el.textContent = idleText();
      this.timer = null;
    }, 650);
  }
}
