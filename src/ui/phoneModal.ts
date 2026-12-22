import { hintCap, HintMode, MenuNavigator } from './menuNav';
import QRCode from 'qrcode';
import { onLocaleChange, t } from '../i18n';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { InputManager } from '../input/inputManager';
import { PHONE_VIRTUAL_INDEX_BASE } from '../input/phoneProtocol';
import { MAX_PLAYERS } from '../types';
import { PLAYER_COLORS } from './players';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Reusable Phone Controller pairing modal.
 * Renders a QR code (client-side) for `controller.html?room=…`, which phones use to
 * dial this page directly over WebRTC. Lets the user copy the URL, buzz/identify
 * phones, and see total connected physical gamepads + phones (up to 10 players).
 *
 * When the page is opened via localhost during `npm run dev`, the QR points at one
 * of the dev machine's LAN IPs instead (baked in by vite.config.js at dev time only).
 */
export class PhonePairingModal {
  private readonly nav: MenuNavigator;
  private readonly backdrop: HTMLElement;
  private readonly qrHost: HTMLElement;
  private readonly urlInput: HTMLInputElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly ipSelectWrap: HTMLElement;
  private readonly ipSelect: HTMLSelectElement;
  private readonly summaryEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private open = false;
  private selectedIp = '';
  private renderedRoom = '';
  private lastHintMode: HintMode = { kind: 'keyboard' };
  private onCloseCb: (() => void) | null = null;

  constructor(private readonly input: InputManager) {
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'phone-pairing-modal';
    this.backdrop.className = 'modal-backdrop phone-modal-backdrop hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', t('phone.modalAria'));

    this.backdrop.innerHTML = `
      <div class="modal-panel phone-modal-panel">
        <header class="modal-header phone-modal-header">
          <div>
            <h3 id="phone-modal-title"></h3>
            <p class="phone-modal-sub" id="phone-modal-sub"></p>
          </div>
          <button type="button" class="btn phone-modal-close" data-nav-default></button>
        </header>
        <div class="phone-modal-body">
          <div class="phone-modal-qr-col">
            <div class="phone-qr-box" id="phone-qr-host">
              <div class="phone-qr-loading"></div>
            </div>
            <div class="phone-url-row">
              <input type="text" readonly class="phone-url-input" id="phone-url-input" value="" />
              <button type="button" class="btn phone-copy-btn" id="phone-copy-btn"></button>
            </div>
            <div class="phone-ip-row hidden" id="phone-ip-wrap">
              <label for="phone-ip-select" id="phone-ip-label"></label>
              <select id="phone-ip-select" data-nav data-nav-adjust class="phone-ip-select"></select>
            </div>
            <div class="phone-modal-tip" id="phone-tip-wifi"></div>
            <div class="phone-modal-tip" id="phone-tip-fullscreen"></div>
          </div>

          <div class="phone-modal-list-col">
            <div class="phone-summary-bar" id="phone-summary-bar"></div>
            <div class="phone-relay-status" id="phone-relay-status"></div>
            <div class="phone-connected-list" id="phone-connected-list"></div>
          </div>
        </div>
        <footer class="phone-nav-hints"></footer>
      </div>
    `;

    document.body.appendChild(this.backdrop);

    this.qrHost = this.backdrop.querySelector('#phone-qr-host') as HTMLElement;
    this.urlInput = this.backdrop.querySelector('#phone-url-input') as HTMLInputElement;
    this.copyBtn = this.backdrop.querySelector('#phone-copy-btn') as HTMLButtonElement;
    this.ipSelectWrap = this.backdrop.querySelector('#phone-ip-wrap') as HTMLElement;
    this.ipSelect = this.backdrop.querySelector('#phone-ip-select') as HTMLSelectElement;
    this.summaryEl = this.backdrop.querySelector('#phone-summary-bar') as HTMLElement;
    this.listEl = this.backdrop.querySelector('#phone-connected-list') as HTMLElement;
    this.statusEl = this.backdrop.querySelector('#phone-relay-status') as HTMLElement;

    const panel = this.backdrop.querySelector<HTMLElement>('.phone-modal-panel')!;
    this.nav = new MenuNavigator(input, {
      getScope: () => this.open ? panel : null,
      getHomeTarget: () => null,
      getPageRoot: () => panel,
      getScrollContainer: () => panel,
      onBack: () => this.close(),
      onCycleTab: () => undefined,
      onHintModeChange: (mode) => this.renderHints(mode),
    });
    const cycleIp = (step: number) => {
      const count = this.ipSelect.options.length;
      if (count < 2) return;
      this.ipSelect.selectedIndex = (this.ipSelect.selectedIndex + step + count) % count;
      this.ipSelect.dispatchEvent(new Event('change'));
    };
    this.ipSelect.addEventListener('nav-adjust', (e) => cycleIp((e as CustomEvent<number>).detail));
    this.ipSelect.addEventListener('nav-activate', (e) => {
      e.preventDefault();
      cycleIp(1);
    });

    this.backdrop.querySelector('.phone-modal-close')!.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.copyBtn.addEventListener('click', async () => {
      const url = this.urlInput.value;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.copyBtn.textContent = t('common.copied');
        window.setTimeout(() => (this.copyBtn.textContent = t('common.copy')), 1400);
      } catch {
        this.urlInput.select();
        document.execCommand('copy');
      }
    });

    this.ipSelect.addEventListener('change', () => {
      this.selectedIp = this.ipSelect.value;
      void this.refreshLanInfo();
    });

    this.input.onChange(() => {
      if (!this.open) return;
      this.renderConnectedList();
      // Room id can be regenerated if the old one was still held by another tab
      if (this.input.getPhoneBridge().getRoomId() !== this.renderedRoom) void this.refreshLanInfo();
    });

    this.syncStaticCopy();
    onLocaleChange(() => {
      this.syncStaticCopy();
      this.renderHints(this.lastHintMode);
      if (this.open) {
        this.renderConnectedList();
        void this.refreshLanInfo();
      }
    });
  }

  private syncStaticCopy(): void {
    this.backdrop.setAttribute('aria-label', t('phone.modalAria'));
    this.backdrop.querySelector('#phone-modal-title')!.textContent = t('phone.title');
    this.backdrop.querySelector('#phone-modal-sub')!.textContent = t('phone.sub', { max: MAX_PLAYERS });
    this.backdrop.querySelector('.phone-modal-close')!.setAttribute('aria-label', t('common.close'));
    this.copyBtn.textContent = t('common.copy');
    this.backdrop.querySelector('#phone-ip-label')!.textContent = t('phone.computerIp');
    this.backdrop.querySelector('#phone-tip-wifi')!.innerHTML = t('phone.tipWifi');
    this.backdrop.querySelector('#phone-tip-fullscreen')!.innerHTML = t('phone.tipFullscreen');
    if (this.renderedRoom) {
      this.backdrop.querySelectorAll('.phone-room-code').forEach((el) => (el.textContent = this.renderedRoom));
    }
    const qrLoading = this.qrHost.querySelector('.phone-qr-loading');
    if (qrLoading && !this.qrHost.querySelector('svg')) qrLoading.textContent = t('phone.generatingQr');
  }

  private renderHints(mode: HintMode): void {
    this.lastHintMode = mode;
    this.backdrop.querySelector('.phone-modal-close')!.innerHTML = `${hintCap(mode, 'back')} ${t('common.back')}`;
    this.backdrop.querySelector('.phone-nav-hints')!.innerHTML =
      `<span>✥ ${t('common.move')}</span><span>${hintCap(mode, 'confirm')} ${t('common.select')}</span><span>${hintCap(mode, 'back')} ${t('common.back')}</span>`;
  }

  public update(): void {
    this.nav.update();
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(onClose?: () => void): void {
    if (this.open) return;
    this.onCloseCb = onClose ?? null;
    this.open = true;
    this.backdrop.classList.remove('hidden');
    const pad = this.input.readMenuPads()[0];
    this.renderHints(pad ? { kind: 'gamepad', pad: pad.kind } : { kind: 'keyboard' });
    this.nav.setActive(true);
    this.nav.resume();
    this.nav.focusFirstIn(this.backdrop);
    this.renderConnectedList();
    void this.refreshLanInfo();
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.nav.setActive(false);
    this.backdrop.classList.add('hidden');
    const cb = this.onCloseCb;
    this.onCloseCb = null;
    cb?.();
  }

  private async refreshLanInfo(): Promise<void> {
    const bridge = this.input.getPhoneBridge();
    const onLoopback = LOOPBACK_HOSTS.has(window.location.hostname);
    const lanHosts = onLoopback ? __DEV_LAN_HOSTS__ : [];

    if (lanHosts.length > 0 && !lanHosts.includes(this.selectedIp)) {
      this.selectedIp = lanHosts[0];
    }

    if (lanHosts.length > 1) {
      this.ipSelectWrap.classList.remove('hidden');
      this.ipSelect.innerHTML = '';
      for (const addr of lanHosts) {
        const opt = document.createElement('option');
        opt.value = addr;
        opt.textContent = addr;
        opt.selected = addr === this.selectedIp;
        this.ipSelect.appendChild(opt);
      }
    } else {
      this.ipSelectWrap.classList.add('hidden');
    }

    this.renderedRoom = bridge.getRoomId();
    this.backdrop.querySelectorAll('.phone-room-code').forEach((el) => (el.textContent = this.renderedRoom));
    const url = bridge.getControllerUrl(lanHosts.length > 0 ? this.selectedIp : undefined);
    this.urlInput.value = url;

    if (onLoopback && lanHosts.length === 0) {
      this.qrHost.innerHTML = `<div class="phone-qr-loading">${t('phone.localhostError')}</div>`;
      return;
    }

    try {
      this.qrHost.innerHTML = await QRCode.toString(url, {
        type: 'svg',
        margin: 1,
        width: 220,
        color: { dark: '#14111d', light: '#ffffff' },
      });
    } catch {
      this.qrHost.innerHTML = `<div class="phone-qr-loading">${t('phone.qrError')}</div>`;
    }
  }

  private renderConnectedList(): void {
    const pads = this.input.getConnectedGamepads();
    const phones = pads.filter((p) => p.index >= PHONE_VIRTUAL_INDEX_BASE);
    const physical = pads.filter((p) => p.index < PHONE_VIRTUAL_INDEX_BASE);
    const total = Math.min(MAX_PLAYERS, pads.length);

    this.summaryEl.innerHTML = `
      <span>${t('phone.summaryGamepads', { n: physical.length })}</span>
      <span>${t('phone.summaryPhones', { n: phones.length })}</span>
      <span>${t('phone.summaryPlayers', { n: total, max: MAX_PLAYERS })}</span>
    `;

    const bridge = this.input.getPhoneBridge();
    const ready = bridge.isSignalingReady();
    this.statusEl.className = 'phone-relay-status ' + (ready ? 'ok' : 'err');
    this.statusEl.textContent = ready
      ? t('phone.roomReady', { room: bridge.getRoomId() })
      : `● ${bridge.getSignalingError() ?? t('phone.connectingServer')}`;

    this.listEl.innerHTML = '';
    if (pads.length === 0) {
      this.listEl.innerHTML = `<div class="phone-empty">${t('phone.empty')}</div>`;
      return;
    }

    for (const pad of pads) {
      const isPhone = pad.index >= PHONE_VIRTUAL_INDEX_BASE;
      const owner = this.input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
      const row = document.createElement('div');
      row.className = 'phone-row' + (isPhone ? ' is-phone' : '');
      const badgeColor = owner !== null ? PLAYER_COLORS[owner] : '#64748b';
      const badgeLabel = owner !== null ? `P${owner + 1}` : t('common.unassigned');

      row.innerHTML = `
        <span class="phone-row-badge" style="background:${badgeColor}">${badgeLabel}</span>
        <span class="phone-row-icon">${renderDeviceSvg(pad.profile.kind, 22)}</span>
        <div class="phone-row-info">
          <div class="phone-row-name"></div>
          <div class="phone-row-sub">${isPhone ? t('phone.subPhone') : pad.index >= 100 ? t('phone.subWebHid') : t('phone.subGamepad')}</div>
        </div>
        <div class="phone-row-actions"></div>
      `;
      row.querySelector('.phone-row-name')!.textContent = pad.displayName;

      const actions = row.querySelector('.phone-row-actions') as HTMLElement;
      if (pad.canRumble) {
        const buzz = document.createElement('button');
        buzz.dataset.navId = `buzz-${pad.index}`;
        buzz.type = 'button';
        buzz.className = 'ctrl-buzz-btn';
        buzz.title = t('phone.buzzTitle');
        buzz.textContent = '〰';
        buzz.addEventListener('click', () => this.input.buzzGamepad(pad.index));
        actions.appendChild(buzz);
      }
      if (isPhone) {
        const kick = document.createElement('button');
        kick.dataset.navId = `kick-${pad.index}`;
        kick.type = 'button';
        kick.className = 'phone-kick-btn';
        kick.title = t('phone.kickTitle');
        kick.textContent = t('phone.kick');
        kick.addEventListener('click', () => this.input.getPhoneBridge().kickPhone(pad.index));
        actions.appendChild(kick);
      }

      this.listEl.appendChild(row);
    }
  }
}
