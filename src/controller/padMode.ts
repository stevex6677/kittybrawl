import { loadPicture } from '../ui/loadPicture';

/** What the phone shows during a match: `pad` = only the buttons, `view` = the game with the buttons on top. */
export type PadMode = 'pad' | 'view';

const TV_PICTURE = '/ui/mobile/pad-mode-tv.webp';
const PHONE_PICTURE = '/ui/mobile/pad-mode-phone.webp';

/** Stick and button diamond of the little drawn phones. */
const keys = (x: number, y: number, dist: number, r: number): string =>
  ([['#3b82f6', 0, -1], ['#22c55e', 0, 1], ['#a05cf5', -1, 0], ['#f03254', 1, 0]] as const)
    .map(([color, dx, dy]) => `<circle cx="${x + dx * dist}" cy="${y + dy * dist}" r="${r}" fill="${color}"/>`)
    .join('');
const stick = (x: number, y: number, r: number): string =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-opacity=".6"/>
   <circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="#fff4de"/>`;

const ART: Record<PadMode, string> = {
  pad: `
    <rect x="104" y="92" width="32" height="12" fill="#1b0f1c"/>
    <rect x="35" y="2" width="170" height="98" rx="6" fill="#1b0f1c" stroke="#fff4de" stroke-opacity=".35"/>
    <image href="${TV_PICTURE}" x="40" y="7" width="160" height="88" preserveAspectRatio="xMidYMid slice"/>
    <rect x="68" y="80" width="104" height="56" rx="9" fill="#1b0f1c" stroke="#fff4de" stroke-width="2"/>
    <rect x="73" y="85" width="94" height="46" rx="5" fill="#653f67"/>
    ${stick(93, 111, 12)}${keys(145, 108, 10.5, 6.5)}`,
  view: `
    <rect x="8" y="10" width="224" height="118" rx="15" fill="#1b0f1c" stroke="#fff4de" stroke-width="2.5"/>
    <image href="${PHONE_PICTURE}" x="16" y="18" width="208" height="102" preserveAspectRatio="xMidYMid slice"/>
    ${stick(46, 94, 17)}<g opacity=".85">${keys(196, 92, 14, 9)}</g>`,
};

/**
 * Asks what the phone should show during a match, and says so before the match starts: until then both
 * modes are the same controller. First time on this phone = a page with two pictures to choose from;
 * after that a card between the stick and the buttons shows the choice and changes it.
 */
export class PadModePicker {
  private readonly page = document.getElementById('pad-choose') as HTMLElement;
  private readonly card = document.getElementById('pad-mode') as HTMLElement;
  private readonly ready: Promise<unknown>;
  private asking = false;

  constructor(
    private readonly options: {
      getMode: () => PadMode;
      /** The player picked one on this phone before. */
      isChosen: () => boolean;
      onPick: (mode: PadMode) => void;
      onOpen: () => void;
    }
  ) {
    for (const el of document.querySelectorAll<SVGElement>('[data-mode-art]')) {
      el.innerHTML = ART[el.dataset.modeArt as PadMode];
    }
    for (const root of [this.page, this.card]) {
      root.addEventListener('click', (e) => {
        const button = (e.target as Element).closest<HTMLElement>('button[data-mode]');
        if (!button) return;
        options.onPick(button.dataset.mode as PadMode);
        this.page.hidden = true;
      });
    }
    this.ready = Promise.all([TV_PICTURE, PHONE_PICTURE].map(loadPicture));
    this.sync();
  }

  /** Call with every update from the big screen. */
  public setPreMatch(preMatch: boolean): void {
    this.asking = preMatch && !this.options.isChosen();
    if (!this.asking) {
      this.page.hidden = true;
      return;
    }
    if (!this.page.hidden) return;
    void this.ready.then(() => {
      if (!this.asking || !this.page.hidden || this.options.isChosen()) return;
      this.page.hidden = false;
      this.options.onOpen();
    });
  }

  public sync(): void {
    const mode = this.options.getMode();
    this.card.dataset.shows = mode;
    document.getElementById('pad-app')!.classList.toggle('view-wanted', mode === 'view');
    for (const button of this.card.querySelectorAll<HTMLElement>('button[data-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
  }
}
