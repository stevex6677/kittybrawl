import QRCode from 'qrcode';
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
  private onCloseCb: (() => void) | null = null;

  constructor(private readonly input: InputManager) {
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'phone-pairing-modal';
    this.backdrop.className = 'modal-backdrop phone-modal-backdrop hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Connect Phone Controllers');

    this.backdrop.innerHTML = `
      <div class="modal-panel phone-modal-panel">
        <header class="modal-header phone-modal-header">
          <div>
            <h3>📱 手机扫码当手柄</h3>
            <p class="phone-modal-sub">支持最多 ${MAX_PLAYERS} 人同屏混连（物理手柄 + 手机）</p>
          </div>
          <button type="button" class="btn btn-icon phone-modal-close" aria-label="Close">✕</button>
        </header>
        <div class="phone-modal-body">
          <div class="phone-modal-qr-col">
            <div class="phone-qr-box" id="phone-qr-host">
              <div class="phone-qr-loading">正在生成二维码…</div>
            </div>
            <div class="phone-url-row">
              <input type="text" readonly class="phone-url-input" id="phone-url-input" value="" />
              <button type="button" class="btn phone-copy-btn" id="phone-copy-btn">复制</button>
            </div>
            <div class="phone-ip-row hidden" id="phone-ip-wrap">
              <label for="phone-ip-select">切换电脑 IP：</label>
              <select id="phone-ip-select" class="phone-ip-select"></select>
            </div>
            <div class="phone-modal-tip">
              手机与电脑连接<strong>同一 Wi-Fi</strong>（或手机开热点给电脑），用相机扫码即可开玩，无需安装 App。两端都需能上网（仅用于建立连接）。
            </div>
          </div>

          <div class="phone-modal-list-col">
            <div class="phone-summary-bar" id="phone-summary-bar"></div>
            <div class="phone-relay-status" id="phone-relay-status"></div>
            <div class="phone-connected-list" id="phone-connected-list"></div>
          </div>
        </div>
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

    this.backdrop.querySelector('.phone-modal-close')!.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.copyBtn.addEventListener('click', async () => {
      const url = this.urlInput.value;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.copyBtn.textContent = '已复制';
        window.setTimeout(() => (this.copyBtn.textContent = '复制'), 1400);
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
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(onClose?: () => void): void {
    this.onCloseCb = onClose ?? null;
    this.open = true;
    this.backdrop.classList.remove('hidden');
    this.renderConnectedList();
    void this.refreshLanInfo();
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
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
    const url = bridge.getControllerUrl(lanHosts.length > 0 ? this.selectedIp : undefined);
    this.urlInput.value = url;

    if (onLoopback && lanHosts.length === 0) {
      this.qrHost.innerHTML =
        '<div class="phone-qr-loading">当前通过 localhost 打开，手机无法访问<br/><small>请用电脑的局域网 IP 或已部署的网址打开游戏后再扫码</small></div>';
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
      this.qrHost.innerHTML = '<div class="phone-qr-loading">二维码生成失败，请复制下方链接</div>';
    }
  }

  private renderConnectedList(): void {
    const pads = this.input.getConnectedGamepads();
    const phones = pads.filter((p) => p.index >= PHONE_VIRTUAL_INDEX_BASE);
    const physical = pads.filter((p) => p.index < PHONE_VIRTUAL_INDEX_BASE);
    const total = Math.min(MAX_PLAYERS, pads.length);

    this.summaryEl.innerHTML = `
      <span>🎮 物理手柄 <b>${physical.length}</b></span>
      <span>📱 手机手柄 <b>${phones.length}</b></span>
      <span>👥 已接入 <b>${total} / ${MAX_PLAYERS}</b></span>
    `;

    const bridge = this.input.getPhoneBridge();
    const ready = bridge.isSignalingReady();
    this.statusEl.className = 'phone-relay-status ' + (ready ? 'ok' : 'err');
    this.statusEl.textContent = ready
      ? `● 手柄房间已就绪（${bridge.getRoomId()}）· 扫码即自动加入`
      : `● ${bridge.getSignalingError() ?? '正在连接握手服务器…'}`;

    this.listEl.innerHTML = '';
    if (pads.length === 0) {
      this.listEl.innerHTML = `
        <div class="phone-empty">
          还没有设备连入。用手机扫描左侧二维码，或按下物理手柄任意键即可加入！
        </div>
      `;
      return;
    }

    for (const pad of pads) {
      const isPhone = pad.index >= PHONE_VIRTUAL_INDEX_BASE;
      const owner = this.input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
      const row = document.createElement('div');
      row.className = 'phone-row' + (isPhone ? ' is-phone' : '');
      const badgeColor = owner !== null ? PLAYER_COLORS[owner] : '#64748b';
      const badgeLabel = owner !== null ? `P${owner + 1}` : '待分配';

      row.innerHTML = `
        <span class="phone-row-badge" style="background:${badgeColor}">${badgeLabel}</span>
        <span class="phone-row-icon">${renderDeviceSvg(pad.profile.kind, 22)}</span>
        <div class="phone-row-info">
          <div class="phone-row-name"></div>
          <div class="phone-row-sub">${isPhone ? '手机手柄' : pad.index >= 100 ? 'WebHID 手柄' : 'USB / 蓝牙手柄'}</div>
        </div>
        <div class="phone-row-actions"></div>
      `;
      row.querySelector('.phone-row-name')!.textContent = pad.displayName;

      const actions = row.querySelector('.phone-row-actions') as HTMLElement;
      if (pad.canRumble) {
        const buzz = document.createElement('button');
        buzz.type = 'button';
        buzz.className = 'ctrl-buzz-btn';
        buzz.title = '震动识别';
        buzz.textContent = '〰';
        buzz.addEventListener('click', () => this.input.buzzGamepad(pad.index));
        actions.appendChild(buzz);
      }
      if (isPhone) {
        const kick = document.createElement('button');
        kick.type = 'button';
        kick.className = 'phone-kick-btn';
        kick.title = '断开该手机';
        kick.textContent = '断开';
        kick.addEventListener('click', () => this.input.getPhoneBridge().kickPhone(pad.index));
        actions.appendChild(kick);
      }

      this.listEl.appendChild(row);
    }
  }
}
