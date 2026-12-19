import { AiManager } from '../ai';
import { GameEngine } from '../engine';
import {
  formatButtonForKind,
  GamepadKind,
  renderDeviceSvg,
} from '../input/gamepadProfiles';
import {
  ConnectedGamepadInfo,
  formatKeyCode,
  InputManager,
  SPLIT_JOYCON_INDEX_BASE,
} from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { AI_DIFFICULTIES, AI_DIFFICULTY_LABELS, AiDifficulty, KeyboardBindings, PlayerId } from '../types';
import { PHONE_VIRTUAL_INDEX_BASE } from '../input/phoneProtocol';
import { createDeviceCycle } from './deviceChoices';
import { byId } from './dom';
import { GameSettings } from './gameSettings';
import { createChoiceRow, createCycle, onNavActivate } from './menuWidgets';
import { PLAYER_COLORS } from './players';

type GamepadActionKey = 'jump' | 'melee' | 'dart' | 'dash' | 'brake';

const ACTION_ROWS: { label: string; key: GamepadActionKey & keyof KeyboardBindings }[] = [
  { label: 'Jump · hold for skill', key: 'jump' },
  { label: 'Paw · swipe / pick up, hold to lick', key: 'melee' },
  { label: 'Spring · throw / drop pan, hold to aim', key: 'dart' },
  { label: 'Dash', key: 'dash' },
  { label: 'Brake', key: 'brake' },
];

/**
 * Controls page + the controller part of the Advanced page.
 * - Controls (controller-first): per player input device and button map. Select a row and
 *   press the new button to rebind; A on the device row takes the controller you're holding.
 * - Advanced: connected hardware (identify by rumble, Bluetooth pairing), stick grip
 *   orientation & calibration, reset all bindings.
 */
export class ControllersPanel {
  private readonly devicesDock = byId('ctrl-devices-dock');
  private readonly gripList = byId('ctrl-grip-list');
  private readonly captureBanner = byId('ctrl-capture-banner');
  private readonly captureText = byId('ctrl-capture-text');
  private readonly decksHost = byId('ctrl-player-decks');

  private selectedPlayer: PlayerId = 0;
  /** Cached signature of connected pads so DOM only rebuilds when hardware changes. */
  private lastHardwareSig = '';
  /** Live references for per-frame telemetry without DOM churn (stick radar dots & pressed buttons). */
  private liveStickDots = new Map<PlayerId, HTMLElement>();
  private liveBtnReadouts = new Map<PlayerId, HTMLElement>();
  private liveDockTiles = new Map<
    number,
    { tile: HTMLElement; liveTag: HTMLElement; batteryTag: HTMLElement }
  >();

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly ai: AiManager,
    settings: GameSettings,
    private readonly onChanged: () => void,
    private readonly isInMatch: () => boolean,
    private readonly chooseKey: (label: string, current: string, apply: (code: string) => void) => void
  ) {
    settings.onChange((change) => {
      if (change === 'layout') this.render();
    });
    input.onChange(() => {
      this.render();
      this.onChanged();
    });
    ai.onChange(() => this.render());

    byId('btn-ctrl-cancel-capture').addEventListener('click', () => {
      this.cancelCapture();
    });
    const btnPairHid = byId('btn-pair-webhid');
    if (this.input.isWebHidSupported()) {
      btnPairHid.classList.remove('hidden');
      btnPairHid.addEventListener('click', () => {
        void this.input.pairSwitchController();
      });
    }
    const btnSplitJoyCon = byId('btn-split-joycon');
    const syncSplitBtn = () => {
      const on = this.input.getSplitDualJoyCon();
      btnSplitJoyCon.textContent = `Split Joy-Con (L+R): ${on ? 'ON' : 'OFF'}`;
      btnSplitJoyCon.title = on
        ? 'Automatically splits each macOS-merged Joy-Con (L+R) into two sideways single Joy-Cons'
        : 'Uses each Joy-Con (L+R) pair as one combined two-hand controller';
    };
    syncSplitBtn();
    btnSplitJoyCon.addEventListener('click', () => {
      this.cancelCapture();
      this.input.setSplitDualJoyCon(!this.input.getSplitDualJoyCon());
      syncSplitBtn();
    });
    byId('btn-reset-bindings').addEventListener('click', () => {
      this.cancelCapture();
      this.input.resetToDefaults();
      this.render();
      this.onChanged();
    });
  }

  public cancelCapture(): void {
    this.input.cancelCapture();
    this.hideCaptureBanner();
  }

  private showCaptureBanner(msg: string): void {
    this.captureText.textContent = msg;
    this.captureBanner.classList.remove('hidden');
  }

  private hideCaptureBanner(): void {
    this.captureBanner.classList.add('hidden');
  }

  /** Called every animation frame while the Controls or Advanced page is visible. */
  public updateLive(): void {
    const pads = this.input.getConnectedGamepads();
    const sig = pads.map((p) => `${p.index}:${p.id}`).join('|');
    if (sig !== this.lastHardwareSig) {
      this.render();
      return;
    }

    for (const pad of pads) {
      const refs = this.liveDockTiles.get(pad.index);
      if (!refs) continue;
      refs.tile.classList.toggle('live-active', pad.isActive);
      if (pad.buttonsPressed.length > 0) {
        refs.liveTag.textContent = pad.buttonsPressed
          .slice(0, 3)
          .map((b) => formatButtonForKind(b, pad.profile.kind).short)
          .join(' ');
        refs.liveTag.classList.add('pressed');
      } else if (Math.hypot(pad.stick.x, pad.stick.y) >= 0.26) {
        refs.liveTag.textContent = 'Stick';
        refs.liveTag.classList.add('pressed');
      } else {
        refs.liveTag.textContent = pad.profile.isSwitch ? 'Switch' : 'Ready';
        refs.liveTag.classList.remove('pressed');
      }
      if (pad.battery) {
        refs.batteryTag.hidden = false;
        refs.batteryTag.textContent = `${pad.battery.charging ? '⚡' : '🔋'}${pad.battery.percent}%`;
        refs.batteryTag.className =
          'ctrl-battery-pill' +
          (pad.battery.charging
            ? ' charging'
            : pad.battery.level <= 1
              ? ' low'
              : pad.battery.level === 2
                ? ' mid'
                : '');
        refs.batteryTag.title = `Battery: ${pad.battery.label} (~${pad.battery.percent}%)${pad.battery.charging ? ' · Charging' : ''}`;
      } else {
        refs.batteryTag.hidden = true;
      }
    }

    for (const p of this.engine.players) {
      const pid = p.id;
      const dot = this.liveStickDots.get(pid);
      if (dot) {
        const v = this.input.getEffectiveStickForPlayer(pid);
        const mag = Math.hypot(v.x, v.y);
        const cx = mag > 1 ? v.x / mag : v.x;
        const cy = mag > 1 ? v.y / mag : v.y;
        dot.style.transform = `translate(${(cx * 15).toFixed(1)}px, ${(cy * 15).toFixed(1)}px)`;
        dot.classList.toggle('active', mag > 0.08);
      }

      const readout = this.liveBtnReadouts.get(pid);
      if (readout) {
        const dev = this.input.getPlayerDevice(pid);
        const pad = dev.kind === 'gamepad' ? pads.find((p) => p.index === dev.gamepadIndex) : undefined;
        if (pad && pad.buttonsPressed.length > 0) {
          readout.textContent = pad.buttonsPressed
            .slice(0, 3)
            .map((b) => formatButtonForKind(b, pad.profile.kind).short)
            .join(' + ');
          readout.classList.add('active');
        } else {
          readout.textContent = pad ? 'Connected' : dev.kind === 'gamepad' ? 'Offline' : '';
          readout.classList.remove('active');
        }
      }
    }
  }

  public render(): void {
    const pads = this.input.getConnectedGamepads();
    this.lastHardwareSig = pads.map((p) => `${p.index}:${p.id}`).join('|');
    this.liveStickDots.clear();
    this.liveBtnReadouts.clear();
    this.liveDockTiles.clear();

    this.renderDevicesDock(pads);
    this.renderGripList(pads);
    this.renderPlayerDecks(pads);
  }

  private renderDevicesDock(pads: ConnectedGamepadInfo[]): void {
    this.devicesDock.innerHTML = '';

    // 1. Always-available keyboard layout tiles
    const kbSpecs: { preset: 'wasd' | 'arrows'; name: string; sub: string }[] = [
      { preset: 'wasd', name: 'Keyboard · WASD', sub: 'WASD + T / H / F / G' },
      { preset: 'arrows', name: 'Keyboard · Arrows', sub: 'Arrows + Shift / K / L / J' },
    ];

    for (const kb of kbSpecs) {
      const owner = this.input.getDeviceOwner({ kind: 'keyboard', preset: kb.preset });
      const tile = document.createElement('div');
      tile.className = 'ctrl-hw-tile' + (owner !== null ? ' assigned' : '');
      if (owner !== null) tile.style.setProperty('--owner-color', PLAYER_COLORS[owner]);

      const ownerBadge =
        owner !== null
          ? `<span class="ctrl-owner-pill" style="--pc:${PLAYER_COLORS[owner]}">P${owner + 1}</span>`
          : `<span class="ctrl-owner-pill idle">Free</span>`;

      tile.innerHTML = `
        <div class="ctrl-hw-icon">${renderDeviceSvg(kb.preset === 'wasd' ? 'keyboard-wasd' : 'keyboard-arrows', 30)}</div>
        <div class="ctrl-hw-info">
          <div class="ctrl-hw-name">${kb.name}</div>
          <div class="ctrl-hw-sub">${kb.sub}</div>
        </div>
        ${ownerBadge}
      `;
      this.devicesDock.appendChild(tile);
    }

    // 2. Connected Switch & gamepad hardware tiles
    for (const pad of pads) {
      const owner = this.input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
      const tile = document.createElement('div');
      tile.className =
        'ctrl-hw-tile is-gamepad' +
        (pad.profile.isSwitch ? ' is-switch' : '') +
        (owner !== null ? ' assigned' : '');
      tile.style.setProperty('--hw-accent', pad.profile.accentColor);
      if (owner !== null) tile.style.setProperty('--owner-color', PLAYER_COLORS[owner]);

      const iconDiv = document.createElement('div');
      iconDiv.className = 'ctrl-hw-icon';
      iconDiv.innerHTML = renderDeviceSvg(pad.profile.kind, 32);

      const info = document.createElement('div');
      info.className = 'ctrl-hw-info';
      const nameEl = document.createElement('div');
      nameEl.className = 'ctrl-hw-name';
      nameEl.textContent = pad.displayName;
      const subEl = document.createElement('div');
      subEl.className = 'ctrl-hw-sub';
      const liveTag = document.createElement('span');
      liveTag.className = 'ctrl-live-tag';
      liveTag.textContent = pad.profile.isSwitch ? 'Switch' : 'Ready';
      const slotTag = document.createElement('span');
      slotTag.textContent =
        pad.index >= PHONE_VIRTUAL_INDEX_BASE
          ? ' · LAN Phone'
          : pad.index >= 100
            ? ' · WebHID'
            : pad.index >= SPLIT_JOYCON_INDEX_BASE
              ? ' · Split'
              : ` · Slot ${pad.index + 1}`;
      subEl.append(liveTag, slotTag);
      info.append(nameEl, subEl);

      const right = document.createElement('div');
      right.className = 'ctrl-hw-right';

      const batteryTag = document.createElement('span');
      batteryTag.className = 'ctrl-battery-pill';
      if (pad.battery) {
        batteryTag.textContent = `${pad.battery.charging ? '⚡' : '🔋'}${pad.battery.percent}%`;
        if (pad.battery.charging) batteryTag.classList.add('charging');
        else if (pad.battery.level <= 1) batteryTag.classList.add('low');
        else if (pad.battery.level === 2) batteryTag.classList.add('mid');
        batteryTag.title = `Battery: ${pad.battery.label} (~${pad.battery.percent}%)${pad.battery.charging ? ' · Charging' : ''}`;
      } else {
        batteryTag.hidden = true;
      }
      right.appendChild(batteryTag);

      if (pad.canRumble) {
        const buzzBtn = document.createElement('button');
        buzzBtn.type = 'button';
        buzzBtn.className = 'ctrl-buzz-btn';
        buzzBtn.title = `Vibrate ${pad.displayName} to identify it`;
        buzzBtn.textContent = '〰';
        buzzBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.input.buzzGamepad(pad.index);
          buzzBtn.classList.remove('buzzing');
          void buzzBtn.offsetWidth;
          buzzBtn.classList.add('buzzing');
        });
        right.appendChild(buzzBtn);
      }

      const ownerPill = document.createElement('span');
      ownerPill.className = 'ctrl-owner-pill' + (owner === null ? ' idle' : '');
      if (owner !== null) {
        ownerPill.style.setProperty('--pc', PLAYER_COLORS[owner]);
        ownerPill.textContent = `P${owner + 1}`;
      } else {
        ownerPill.textContent = 'Free';
      }
      right.appendChild(ownerPill);

      tile.append(iconDiv, info, right);
      this.devicesDock.appendChild(tile);
      this.liveDockTiles.set(pad.index, { tile, liveTag, batteryTag });
    }

    // 3. Friendly pairing guide when no physical controllers are connected yet
    if (pads.length === 0) {
      const canHid = this.input.isWebHidSupported();
      const hint = document.createElement('div');
      hint.className = 'ctrl-hw-empty';
      hint.innerHTML = `
        <div class="ctrl-hw-empty-icons">
          ${renderDeviceSvg('joycon-l', 28)}
          ${renderDeviceSvg('switch-pro', 30)}
          ${renderDeviceSvg('joycon-r', 28)}
        </div>
        <div class="ctrl-hw-empty-text">
          <strong>No Switch / Gamepad detected yet</strong>
          <span>${
            canHid
              ? 'Standard controllers wake when you <b>press any button</b>. Using a <b>third-party Switch controller</b> (e.g. Lic Pro) on macOS? Click <b>Connect Switch / Bluetooth Pad</b> above to link it directly.'
              : 'Pair Switch Joy-Con (L/R), Switch Pro, Xbox, or PlayStation via Bluetooth or USB, then <b>press any button</b>. For third-party Switch pads on macOS, open in <b>Chrome / Edge</b> for direct Bluetooth WebHID support.'
          }</span>
        </div>
      `;
      this.devicesDock.appendChild(hint);
    }
  }

  // ---------------------------------------------------------------------------
  // Controls page: one deck per player
  // ---------------------------------------------------------------------------

  private renderPlayerDecks(pads: ConnectedGamepadInfo[]): void {
    this.decksHost.innerHTML = '';
    const players = this.engine.players.filter(p => !this.isInMatch() || !this.ai.getDifficulty(p.id));
    const index = Math.max(0, players.findIndex(p => p.id === this.selectedPlayer));
    const player = players[index];
    if (!player) {
      this.decksHost.textContent = 'No human players in this match.';
      return;
    }
    this.selectedPlayer = player.id;
    if (players.length > 1) {
      const selector = createCycle({
        navId: 'ctrl-player',
        className: 'ctrl-player-select',
        valueHtml: players.map(p =>
          `<span style="--pc:${PLAYER_COLORS[p.id]}" class="${p === player ? 'selected' : ''}">P${p.id + 1}</span>`
        ).join(''),
        onStep: dir => {
          this.selectedPlayer = players[(index + dir + players.length) % players.length].id;
          this.render();
        },
      });
      this.decksHost.appendChild(selector);
    }
    this.renderDeck(player.id, pads);
  }

  private renderDeck(pid: PlayerId, pads: ConnectedGamepadInfo[]): void {
    const dev = this.input.getPlayerDevice(pid);
    if (pads.length === 0) {
      const tip = document.createElement('div');
      tip.className = 'ctrl-no-pad-tip';
      tip.innerHTML = `${renderDeviceSvg('switch-pro', 22)}<span>No controller detected — press any button on a controller to wake it.</span>`;
      this.decksHost.appendChild(tip);
    }

    const summary = this.input.getPlayerDeviceSummary(pid);
    const aiDiff = this.ai.getDifficulty(pid);
    const breed = this.engine.breeds[pid];

    const deck = document.createElement('section');
    deck.className = 'ctrl-deck' + (aiDiff ? ' is-ai' : '');
    deck.style.setProperty('--pc', PLAYER_COLORS[pid]);

    const head = document.createElement('div');
    head.className = 'ctrl-deck-head';
    head.innerHTML = `
      <div class="ctrl-deck-who">
        <span class="ctrl-player-badge">P${pid + 1}</span>
        <div class="ctrl-deck-title"><strong>Player ${pid + 1}</strong><small>${BREEDS[breed].name}${aiDiff ? ` · 🤖 ${AI_DIFFICULTY_LABELS[aiDiff]} AI` : ''}</small></div>
      </div>`;
    const readout = document.createElement('span');
    readout.className = 'ctrl-live-btn-readout';
    head.appendChild(readout);
    if (dev.kind === 'gamepad') this.liveBtnReadouts.set(pid, readout);
    deck.appendChild(head);

    if (aiDiff) {
      deck.append(
        createChoiceRow<AiDifficulty>({
          navId: `ctrl-${pid}-ai-diff`,
          label: 'AI Difficulty',
          sub: 'Computer-controlled for this match',
          options: AI_DIFFICULTIES.map((value) => ({ value, label: AI_DIFFICULTY_LABELS[value] })),
          value: aiDiff,
          onChange: (next) => {
            this.ai.setAi(pid, next);
            this.render();
          },
        })
      );
      this.decksHost.appendChild(deck);
      return;
    }

    // Input device: ◀ ▶ cycles, A on a controller takes that controller
    const devRow = document.createElement('div');
    devRow.className = 'ctrl-bind-row ctrl-device-row';
    const devLabel = document.createElement('span');
    devLabel.className = 'ctrl-bind-action';
    devLabel.innerHTML = 'Input device<small>Use left / right or confirm with your controller</small>';
    devRow.append(
      devLabel,
      createDeviceCycle({ input: this.input, ai: this.ai, pid, navId: `ctrl-${pid}-device` })
    );
    deck.appendChild(devRow);

    if (dev.kind === 'unassigned') {
      const note = document.createElement('div');
      note.className = 'ctrl-ai-note';
      note.textContent = 'No controller assigned yet — connect a phone/gamepad or use ◀ ▶ above.';
      deck.appendChild(note);
      this.decksHost.appendChild(deck);
      return;
    }

    const label = document.createElement('div');
    label.className = 'ctrl-section-label';
    label.innerHTML =
      dev.kind === 'gamepad'
        ? '<span>Button Map</span><small>Select an action, then press the new button</small>'
        : '<span>Key Map</span><small>Select an action to change its key</small>';
    deck.appendChild(label);

    if (dev.kind === 'gamepad') {
      deck.appendChild(this.buildGamepadBindList(pid, summary.gamepadKind ?? 'switch-pro'));
      const livePad = pads.find((p) => p.index === dev.gamepadIndex);
      if (livePad?.canRumble) {
        const buzz = document.createElement('button');
        buzz.type = 'button';
        buzz.className = 'ctrl-row-btn';
        buzz.dataset.navId = `ctrl-${pid}-buzz`;
        buzz.textContent = '〰 Identify (rumble)';
        buzz.addEventListener('click', () => this.input.buzzGamepad(livePad.index));
        deck.appendChild(buzz);
      }
    } else {
      deck.appendChild(this.buildKeyboardBindList(pid, dev.preset, this.input.getKeyboardPreset(dev.preset)));
    }

    this.decksHost.appendChild(deck);
  }

  private visibleActions(): typeof ACTION_ROWS {
    const brakeEnabled = this.engine.config.brakeEnabled;
    return ACTION_ROWS.filter((r) => r.key !== 'brake' || brakeEnabled);
  }

  private buildGamepadBindList(pid: PlayerId, kind: GamepadKind): HTMLElement {
    const list = document.createElement('div');
    list.className = 'ctrl-bind-list';
    const gp = this.input.getBindings()[pid].gamepad;
    const isSingleJoyCon = kind === 'joycon-l' || kind === 'joycon-r';

    const moveRow = document.createElement('div');
    moveRow.className = 'ctrl-bind-row static';
    moveRow.innerHTML = `
      <span class="ctrl-bind-action">Move</span>
      <span class="ctrl-bind-static">${isSingleJoyCon ? 'Stick' : 'Left Stick / D-Pad'}</span>`;
    list.appendChild(moveRow);

    for (const row of this.visibleActions()) {
      const fmt = formatButtonForKind(gp[row.key], kind);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctrl-bind-row ctrl-bind-btn';
      btn.dataset.navId = `ctrl-${pid}-bind-${row.key}`;
      btn.innerHTML = `
        <span class="ctrl-bind-action"></span>
        <span class="ctrl-rebind-btn"><span class="gp-cap ${fmt.badgeStyle}">${fmt.short}</span><span class="ctrl-rebind-desc">${fmt.label}</span></span>`;
      btn.querySelector('.ctrl-bind-action')!.textContent = row.label;
      btn.addEventListener('click', () => {
        this.showCaptureBanner(`Player ${pid + 1} · ${row.label}: press the new controller button`);
        btn.classList.add('capturing');
        this.input.startCapture(
          (cap) => {
            this.hideCaptureBanner();
            btn.classList.remove('capturing');
            if (cap.source === 'gamepad') {
              this.input.assignDevice(pid, { kind: 'gamepad', gamepadIndex: cap.gamepadIndex }, { rumble: false });
              this.input.rebindGamepadAction(pid, row.key, cap.buttonIndex);
            }
          },
          () => {
            this.hideCaptureBanner();
            btn.classList.remove('capturing');
          }
        );
      });
      list.appendChild(btn);
    }

    const pauseSymbol = kind === 'joycon-l' ? '−' : kind === 'xbox' ? 'Menu' : kind === 'playstation' ? 'Opt' : '+';
    const pauseRow = document.createElement('div');
    pauseRow.className = 'ctrl-bind-row static';
    pauseRow.innerHTML = `
      <span class="ctrl-bind-action">Pause Menu</span>
      <span class="ctrl-bind-static"><span class="gp-cap system">${pauseSymbol}</span></span>`;
    list.appendChild(pauseRow);
    return list;
  }

  private startKeyCapture(btn: HTMLElement, msg: string, preset: 'wasd' | 'arrows', key: keyof KeyboardBindings): void {
    this.showCaptureBanner(msg);
    btn.classList.add('capturing');
    this.input.startCapture(
      (cap) => {
        this.hideCaptureBanner();
        btn.classList.remove('capturing');
        if (cap.source === 'keyboard') this.input.rebindKeyboardPreset(preset, key, cap.code);
      },
      () => {
        this.hideCaptureBanner();
        btn.classList.remove('capturing');
      }
    );
  }

  private buildKeyboardBindList(pid: PlayerId, preset: 'wasd' | 'arrows', kb: KeyboardBindings): HTMLElement {
    const list = document.createElement('div');
    list.className = 'ctrl-bind-list';

    const moveRow = document.createElement('div');
    moveRow.className = 'ctrl-bind-row';
    const moveLabel = document.createElement('span');
    moveLabel.className = 'ctrl-bind-action';
    moveLabel.textContent = 'Move (Up / Left / Down / Right)';
    const dirWrap = document.createElement('div');
    dirWrap.className = 'ctrl-dir-keys';
    for (const d of ['up', 'left', 'down', 'right'] as const) {
      const kBtn = document.createElement('button');
      kBtn.type = 'button';
      kBtn.className = 'ctrl-key-cap';
      kBtn.dataset.navId = `ctrl-${pid}-key-${d}`;
      kBtn.textContent = formatKeyCode(kb[d]);
      kBtn.title = `Rebind Move ${d}`;
      kBtn.addEventListener('click', () =>
        this.startKeyCapture(kBtn, `Player ${pid + 1} · Move ${d}: press a keyboard key (Esc to cancel)`, preset, d)
      );
      onNavActivate(kBtn, ({ source }) => {
        if (source.kind !== 'gamepad') return false;
        this.chooseKey(`Move ${d}`, kb[d], code => this.input.rebindKeyboardPreset(preset, d, code));
        return true;
      });
      dirWrap.appendChild(kBtn);
    }
    moveRow.append(moveLabel, dirWrap);
    list.appendChild(moveRow);

    for (const row of this.visibleActions()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctrl-bind-row ctrl-bind-btn';
      btn.dataset.navId = `ctrl-${pid}-key-${row.key}`;
      btn.innerHTML = '<span class="ctrl-bind-action"></span><span class="ctrl-key-cap wide"></span>';
      btn.querySelector('.ctrl-bind-action')!.textContent = row.label;
      btn.querySelector('.ctrl-key-cap')!.textContent = formatKeyCode(kb[row.key]);
      btn.addEventListener('click', () =>
        this.startKeyCapture(btn, `Player ${pid + 1} · ${row.label}: press a keyboard key (Esc to cancel)`, preset, row.key)
      );
      onNavActivate(btn, ({ source }) => {
        if (source.kind !== 'gamepad') return false;
        this.chooseKey(row.label, kb[row.key], code => this.input.rebindKeyboardPreset(preset, row.key, code));
        return true;
      });
      list.appendChild(btn);
    }
    return list;
  }

  // ---------------------------------------------------------------------------
  // Advanced: stick grip orientation & calibration
  // ---------------------------------------------------------------------------

  private renderGripList(pads: ConnectedGamepadInfo[]): void {
    this.gripList.innerHTML = '';
    const bindings = this.input.getBindings();
    let any = false;

    for (const p of this.engine.players) {
      const pid = p.id;
      const pb = bindings[pid];
      const dev = pb.device;
      if (dev.kind !== 'gamepad' || this.ai.getDifficulty(pid) !== null) continue;
      any = true;
      const livePad = pads.find((p) => p.index === dev.gamepadIndex);

      const row = document.createElement('div');
      row.className = 'ctrl-pad-studio';
      row.style.setProperty('--pc', PLAYER_COLORS[pid]);

      const radar = document.createElement('div');
      radar.className = 'ctrl-stick-radar';
      radar.title = 'Live stick direction (after orientation)';
      const dot = document.createElement('div');
      dot.className = 'ctrl-stick-dot';
      radar.appendChild(dot);
      this.liveStickDots.set(pid, dot);

      const wrap = document.createElement('div');
      wrap.className = 'ctrl-orient-wrap';
      const effectiveDeg = livePad
        ? Math.round((this.input.getEffectiveStickRotationRad(pid, livePad.profile) * 180) / Math.PI)
        : Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
      const isAuto = pb.gamepad.stickRotationMode === 'auto';
      const headEl = document.createElement('div');
      headEl.className = 'ctrl-orient-head';
      headEl.innerHTML = `<span><b class="ctrl-grip-badge">P${pid + 1}</b> ${this.input.getPlayerDeviceSummary(pid).label} · Grip ${isAuto ? 'Auto' : 'Manual'} (${effectiveDeg}°)</span>`;

      const btns = document.createElement('div');
      btns.className = 'ctrl-orient-btns';
      const manualDeg = Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
      const addBtn = (label: string, title: string, active: boolean, onClick: () => void) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ctrl-orient-btn' + (active ? ' active' : '');
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', onClick);
        btns.appendChild(b);
      };
      addBtn('Auto', 'Handles Switch Pro, standard Joy-Con and raw sideways Joy-Con automatically', isAuto, () =>
        this.input.setGamepadStickRotation(pid, 'auto', 0)
      );
      addBtn('0°', 'Upright stick', !isAuto && Math.abs(manualDeg) < 5, () =>
        this.input.setGamepadStickRotation(pid, 'manual', 0)
      );
      addBtn('-90°', 'Sideways Joy-Con (L)', !isAuto && Math.abs(manualDeg + 90) < 5, () =>
        this.input.setGamepadStickRotation(pid, 'manual', -Math.PI / 2)
      );
      addBtn('+90°', 'Sideways Joy-Con (R)', !isAuto && Math.abs(manualDeg - 90) < 5, () =>
        this.input.setGamepadStickRotation(pid, 'manual', Math.PI / 2)
      );
      addBtn('Calibrate UP', 'Push the stick UP the way you hold the controller', false, () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: push and hold the stick UP the way you hold your controller (Esc to cancel)`
        );
        this.input.startStickUpCalibration(
          (gpIdx, raw) => {
            this.hideCaptureBanner();
            const offset = -Math.PI / 2 - Math.atan2(raw.y, raw.x);
            // Snap to the nearest 90° when within 18° for crisp cardinal directions
            const rem = Math.abs(((offset * 180) / Math.PI) % 90);
            const snapped = rem < 18 || rem > 72 ? Math.round(offset / (Math.PI / 2)) * (Math.PI / 2) : offset;
            this.input.assignDevice(pid, { kind: 'gamepad', gamepadIndex: gpIdx });
            this.input.setGamepadStickRotation(pid, 'manual', snapped);
          },
          () => this.hideCaptureBanner()
        );
      });

      wrap.append(headEl, btns);
      row.append(radar, wrap);
      this.gripList.appendChild(row);
    }

    if (!any) {
      const empty = document.createElement('div');
      empty.className = 'adv-empty';
      empty.textContent = 'Assign a controller to a player to adjust its stick grip.';
      this.gripList.appendChild(empty);
    }
  }
}
