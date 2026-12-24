import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { VIEW_CONNECTION_KIND, type ViewMessage } from '../phoneView/protocol';
import type { PhoneGameView, PhoneGameViewOptions } from '../phoneView/view';
import { type I18nKey, onLocaleChange, t } from '../i18n';
import type { MapCover } from '../ui/mapCover';

/**
 * Only the buttons, or the game with the buttons on top: a phone is a plain controller unless its player
 * asks for the game (see padMode.ts).
 * The 3D code is only downloaded then. Any trouble (slow phone, lost graphics, crashed tab) falls back
 * to the plain controller, which keeps working throughout on its own connection.
 */
const MODE_KEY = 'kitty_brawl_pad_game_view_v2'; // v1 was set by a button few players understood
/** Set while the 3D view runs. Still there on page load = the browser killed the page for memory. */
const RUNNING_KEY = 'kitty_brawl_pad_view_running_v1';
const NOTICE_MS = 6000;
const REDIAL_MS = 1500;

export interface GameViewLinkOptions {
  app: HTMLElement;
  stage: HTMLElement;
  button: HTMLButtonElement;
  stats: HTMLButtonElement;
  notice: HTMLElement;
  getPlayerId: () => number | null;
  onToggle: (shown: boolean) => void;
  /** The player, or trouble with the picture, changed what the phone shows during a match. */
  onWanted?: () => void;
  clientId: string;
  /** The friend's phone is the only other screen: the picture is always on and comes with sound. */
  always?: Pick<PhoneGameViewOptions, 'sounds' | 'onFrame' | 'onLoading'> & { onShown: (shown: boolean) => void };
}

export class GameViewLink {
  private wanted: boolean;
  private chosen: boolean;
  private view: PhoneGameView | null = null;
  /** Hides the picture while the next map loads. */
  private cover: MapCover | null = null;
  private loading: Promise<PhoneGameView> | null = null;
  private conn: DataConnection | null = null;
  private dial: (() => DataConnection) | null = null;
  private redialTimer = 0;
  private noticeTimer = 0;
  /** The page is being closed or reloaded. */
  private leaving = false;

  constructor(private readonly options: GameViewLinkOptions) {
    const saved = localStorageGet(MODE_KEY);
    this.chosen = saved !== null;
    this.wanted = options.always !== undefined || saved === '1';
    if (sessionStorageTake(RUNNING_KEY) && this.wanted && !options.always) {
      this.setWanted(false);
      this.notify('pad.viewCrashed');
    }
    // A normal reload or tab close is not a crash
    window.addEventListener('pagehide', () => {
      this.leaving = true;
      sessionStorageTake(RUNNING_KEY);
    });
    window.addEventListener('pageshow', () => (this.leaving = false));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.wanted) this.open();
    });
    options.button.addEventListener('click', () => {
      this.setWanted(!this.wanted);
    });
    options.stats.addEventListener('click', () => this.view?.toggleFps());
    onLocaleChange(() => this.syncButton());
    this.syncButton();
  }

  public isWanted(): boolean {
    return this.wanted;
  }

  /** Picked on this phone before, now or in an earlier match. */
  public isChosen(): boolean {
    return this.chosen;
  }

  /** The controller link is up (again): open the picture next to it if the player wants one. */
  public attach(peer: Peer, hostPeerId: string): void {
    this.closeConnection();
    this.dial = () =>
      peer.connect(hostPeerId, {
        serialization: 'raw',
        reliable: true,
        metadata: { kind: VIEW_CONNECTION_KIND, clientId: this.options.clientId },
      });
    if (this.wanted) this.open();
  }

  /** Stops drawing while another screen hides the picture. */
  public setCovered(covered: boolean): void {
    if (this.view) this.view.covered = covered;
  }

  public detach(): void {
    this.dial = null;
    this.closeConnection();
  }

  /** Falls back to the plain controller, or tries again where that would leave the player blind. */
  private giveUp(key: I18nKey): void {
    if (this.options.always) {
      this.unload();
      this.redialSoon();
    } else {
      this.setWanted(false);
    }
    this.notify(key);
  }

  private redialSoon(): void {
    window.clearTimeout(this.redialTimer);
    this.redialTimer = window.setTimeout(() => this.wanted && this.open(), REDIAL_MS);
  }

  public setWanted(wanted: boolean): void {
    this.wanted = wanted;
    this.chosen = true;
    this.options.notice.hidden = true;
    localStorageSet(MODE_KEY, wanted ? '1' : '0');
    this.syncButton();
    if (wanted) {
      this.open();
      return;
    }
    this.unload();
  }

  private unload(): void {
    this.closeConnection();
    this.view?.dispose();
    this.view = null;
    this.loading = null;
    sessionStorageTake(RUNNING_KEY);
  }

  private syncButton(): void {
    const { button } = this.options;
    button.textContent = t(this.wanted ? 'pad.viewOff' : 'pad.viewOn');
    this.options.onWanted?.();
  }

  private loadView(): Promise<PhoneGameView> {
    this.loading ??= Promise.all([
      import('../phoneView/view'),
      import('../ui/mapCover'),
      import('../ui/loadPicture'),
      import('./pictures'),
    ]).then(([{ PhoneGameView }, { MapCover }, { loadPicture }, { mapPhoto, MAP_PHOTOS }]) => {
      const { stage, stats, getPlayerId } = this.options;
      if (!this.options.always) {
        for (const photo of MAP_PHOTOS) void loadPicture(photo);
        this.cover = new MapCover(mapPhoto);
      }
      const view = new PhoneGameView({
        stage,
        getPlayerId,
        onShown: (shown) => this.setShown(shown),
        onLoading: this.options.always?.onLoading ?? ((progress, map) => this.coverMap(progress, map)),
        onStats: (text) => (stats.textContent = text),
        onFailed: (reason) => {
          // Browsers also take the graphics of a page that is closing or in the background: not a
          // fault of this phone, so the view comes back with the page
          if (reason === 'lost' && (this.leaving || document.hidden)) {
            this.unload();
            return;
          }
          this.giveUp(
            this.options.always
              ? 'duo.pictureBack'
              : ({ slow: 'pad.viewSlow', lost: 'pad.viewCrashed', load: 'pad.viewLoadFailed' } as const)[reason]
          );
        },
        neverGiveUp: this.options.always !== undefined,
        ...(this.options.always && { sounds: this.options.always.sounds, onFrame: this.options.always.onFrame }),
      });
      // The cats and one map, while the big screen is still in its menus
      view.prepare().catch(() => {});
      return view;
    });
    return this.loading;
  }

  private coverMap(progress: number | null, map: string): void {
    if (progress === null) this.cover!.el.remove();
    else if (this.options.app.classList.contains('game-view')) {
      this.cover!.set(map, progress);
      if (!this.cover!.el.isConnected) this.options.stage.append(this.cover!.el);
    }
  }

  private open(): void {
    if (!this.dial || this.conn) return;
    const conn = this.dial();
    this.conn = conn;
    // Messages wait here while the 3D code downloads. Order matters: they are changes, not pictures.
    let ready: Promise<PhoneGameView | null> = this.loadView().catch(() => {
      this.loading = null;
      if (this.conn === conn) {
        this.giveUp('pad.viewLoadFailed');
      }
      return null;
    });
    conn.on('data', (raw) => {
      ready = ready.then((view) => {
        if (!view || this.conn !== conn) return view;
        this.view = view;
        const msg = JSON.parse(raw as string) as ViewMessage;
        if (msg.k === 'key') sessionStorageSet(RUNNING_KEY, '1');
        view.receive(msg);
        return view;
      });
    });
    const gone = () => {
      if (this.conn !== conn) return;
      this.closeConnection();
      this.redialSoon();
    };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  private closeConnection(): void {
    window.clearTimeout(this.redialTimer);
    const old = this.conn;
    this.conn = null;
    old?.close();
    this.view?.receive({ k: 'off' });
    this.setShown(false);
  }

  private setShown(shown: boolean): void {
    const { classList } = this.options.app;
    const changed = classList.contains('game-view') !== shown;
    classList.toggle('game-view', shown);
    if (!shown) this.cover?.el.remove();
    if (!shown) sessionStorageTake(RUNNING_KEY);
    if (changed) this.options.onToggle(shown);
    this.options.always?.onShown(shown);
  }

  private notify(key: I18nKey): void {
    const { notice } = this.options;
    notice.textContent = t(key);
    notice.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (notice.hidden = true), NOTICE_MS);
  }
}

// Storage can be blocked (private mode); the view then simply isn't remembered
function localStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function localStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function sessionStorageSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

/** Removes the entry and says whether it was there. */
function sessionStorageTake(key: string): boolean {
  try {
    const had = sessionStorage.getItem(key) !== null;
    sessionStorage.removeItem(key);
    return had;
  } catch {
    return false;
  }
}
