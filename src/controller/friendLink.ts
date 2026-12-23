import QRCode from 'qrcode';
import type { GameEngine } from '../engine';
import { type I18nKey, onLocaleChange, t } from '../i18n';
import { PhoneControllerBridge } from '../input/phoneBridge';
import { PHONE_ROOM_PARAM, type PhoneInputState } from '../input/phoneProtocol';
import { ROSTER } from '../landing/content';
import {
  DUO_PARAM, type DuoAction, type DuoRequest, type DuoRoom, nextSeq,
} from '../phoneView/duoProtocol';
import { PhoneViewHost } from '../phoneView/host';
import { button, el } from './phoneGame';

/** Set while a friend can join, so a reloaded page opens the room again. */
const INVITING_KEY = 'kitty_brawl_duo_inviting_v1';

export function wasInviting(): boolean {
  try {
    return sessionStorage.getItem(INVITING_KEY) !== null;
  } catch {
    return false;
  }
}

function setInviting(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(INVITING_KEY, '1');
    else sessionStorage.removeItem(INVITING_KEY);
  } catch {
    // Private mode: a reload then needs a new invitation
  }
}

export interface FriendLinkOptions {
  onChange: () => void;
  onPad: (state: PhoneInputState) => void;
  onAction: (action: DuoAction) => void;
}

/** Host side of a two-phone match: the invitation card, and the line to the friend's phone. */
export class FriendLink {
  public connected = false;
  private bridge: PhoneControllerBridge | null = null;
  private readonly picture = new PhoneViewHost();
  private lastRoom: Omit<DuoRoom, 'type' | 'seq'> | null = null;
  private seq = 0;
  private lastActionSeq = 0;
  private shownUrl = '';

  private readonly cardEl = el('div', 'pad-overlay solo-overlay');
  private readonly qrEl = el('div', 'duo-qr');
  private readonly titleEl = el('div', 'solo-card-title');
  private readonly hintEl = el('p', 'duo-hint');
  private readonly codeEl = el('b', 'duo-code');
  private readonly statusEl = el('p', 'duo-status');
  private readonly shareBtn = button('pm-go', () => void this.share());
  private readonly codeBtn = button('pad-mini-btn', () => this.enterCode());
  private readonly endBtn = button('pad-mini-btn', () => this.end());
  private readonly closeBtn = button('pad-mini-btn', () => (this.cardEl.hidden = true));

  constructor(app: HTMLElement, private readonly options: FriendLinkOptions) {
    const actions = el('div', 'pad-overlay-actions');
    actions.append(this.codeBtn, this.endBtn, this.closeBtn);
    const text = el('div', 'duo-text');
    text.append(this.titleEl, this.hintEl, this.codeEl, this.statusEl, this.shareBtn, actions);
    const card = el('div', 'pad-overlay-card duo-card');
    card.append(this.qrEl, text);
    this.cardEl.append(card);
    this.cardEl.hidden = true;
    app.append(this.cardEl);
    onLocaleChange(() => this.refresh());
    this.openRoom();
  }

  public showCard(): void {
    if (!this.bridge) this.openRoom();
    this.cardEl.hidden = false;
    this.refresh();
  }

  /** Call every frame of a match, and once with `live` false when it is over. */
  public stream(engine: GameEngine, live: boolean): void {
    this.picture.tick(engine, live);
  }

  public sendRoom(room: Omit<DuoRoom, 'type' | 'seq'>): void {
    this.lastRoom = room;
    this.publish();
  }

  private publish(): void {
    if (!this.lastRoom || !this.connected) return;
    this.seq = nextSeq(this.seq);
    this.bridge?.sendToAll({ type: 'room', seq: this.seq, ...this.lastRoom } satisfies DuoRoom);
  }

  private openRoom(): void {
    const bridge = new PhoneControllerBridge({ maxPhones: 1, welcome: { duo: true } });
    this.bridge = bridge;
    setInviting(true);
    bridge.onViewConnection = (conn) => this.picture.addViewer(conn);
    bridge.onPhoneState = (state) => this.options.onPad(state);
    bridge.onPhoneMessage = (msg) => this.onMessage(msg);
    bridge.onChange(() => {
      if (this.bridge !== bridge) return;
      const connected = bridge.getPhoneCount() > 0;
      if (connected !== this.connected) {
        this.connected = connected;
        if (connected) this.cardEl.hidden = true;
        this.options.onChange();
      } else {
        this.publish(); // the same phone came back so fast that nobody noticed it was gone
      }
      this.refresh();
    });
  }

  private onMessage(msg: Record<string, unknown>): void {
    if (msg.type !== 'duo') return;
    const request = msg as unknown as DuoRequest;
    if (request.seq <= this.lastActionSeq) return;
    this.lastActionSeq = request.seq;
    if (request.act === 'pick' && !ROSTER.some((c) => c.id === request.breed)) return;
    this.options.onAction(request);
  }

  private end(): void {
    const { bridge } = this;
    if (!bridge) return;
    this.bridge = null;
    setInviting(false);
    for (const pad of bridge.getVirtualGamepads()) bridge.kickPhone(pad.index);
    window.setTimeout(() => bridge.dispose(), 300); // lets the goodbye out
    this.cardEl.hidden = true;
    if (!this.connected) return;
    this.connected = false;
    this.options.onChange();
  }

  private enterCode(): void {
    const code = window.prompt(t('duo.enterCode'))?.trim().toLowerCase();
    if (!code) return;
    if (!/^[a-z0-9]{4,16}$/.test(code)) {
      window.alert(t('duo.badCode'));
      return;
    }
    setInviting(false);
    window.location.assign(this.joinUrl(code));
  }

  private joinUrl(room: string): string {
    const url = new URL(this.bridge!.getControllerUrl());
    url.searchParams.set(PHONE_ROOM_PARAM, room);
    url.searchParams.set(DUO_PARAM, '1');
    return url.toString();
  }

  /** Share sheet (or the clipboard); both need https, elsewhere the QR code and the room code do. */
  private async share(): Promise<void> {
    if (!this.bridge) return;
    const url = this.joinUrl(this.bridge.getRoomId());
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Kitty Brawl', text: t('duo.shareText'), url });
      } else {
        await navigator.clipboard.writeText(url);
        this.shareBtn.textContent = t('duo.copied');
      }
    } catch {
      // Cancelled or not allowed
    }
  }

  private refresh(): void {
    const { bridge, connected } = this;
    if (!bridge) return;
    const say = (node: HTMLElement, key: I18nKey) => (node.textContent = t(key));
    say(this.titleEl, connected ? 'duo.connected' : 'duo.invite');
    say(this.hintEl, 'duo.inviteHint');
    say(this.shareBtn, 'share' in navigator ? 'duo.share' : 'duo.copy');
    say(this.codeBtn, 'duo.haveCode');
    say(this.endBtn, 'duo.end');
    say(this.closeBtn, 'common.close');
    say(
      this.statusEl,
      bridge.isSignalingReady() ? 'duo.waiting' : bridge.getSignalingError() ? 'duo.offline' : 'duo.preparing'
    );
    this.codeEl.textContent = bridge.getRoomId().toUpperCase();
    this.shareBtn.hidden = connected || !window.isSecureContext;
    for (const node of [this.qrEl, this.hintEl, this.codeEl, this.statusEl, this.codeBtn]) node.hidden = connected;
    this.endBtn.hidden = !connected;

    const url = this.joinUrl(bridge.getRoomId());
    if (url === this.shownUrl) return;
    this.shownUrl = url;
    void QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then((svg) => {
      if (this.shownUrl === url) this.qrEl.innerHTML = svg;
    });
  }
}
