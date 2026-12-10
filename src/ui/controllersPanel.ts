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
} from '../input/inputManager';
import { BREEDS } from '../render/cat';
import { InputDeviceSelection, KeyboardBindings, PlayerId } from '../types';
import { byId } from './dom';
import { GameSettings } from './gameSettings';
import { PLAYER_COLORS, PLAYER_IDS } from './players';

type GamepadActionKey = 'jump' | 'melee' | 'dart' | 'dash' | 'brake';

/**
 * Full-page "Controllers" studio inside the Pause Menu:
 * - Live connected hardware dock (Switch Pro, Joy-Con L/R, Dual Joy-Con, Xbox, PS, Keyboards)
 * - Per-player exclusive device selector with automatic zero-conflict swapping
 * - Live stick radar & Joy-Con sideways orientation presets + Stick UP calibration
 * - Context-aware button / key rebinding with Switch-authentic button badges
 */
export class ControllersPanel {
  private readonly devicesDock = byId('ctrl-devices-dock');
  private readonly captureBanner = byId('ctrl-capture-banner');
  private readonly captureText = byId('ctrl-capture-text');
  private readonly decksHost = byId('ctrl-player-decks');

  /** Cached signature of connected pads so DOM only rebuilds when hardware changes. */
  private lastHardwareSig = '';
  /** Live references for 60fps zero-DOM-churn telemetry (stick radar dots & active pills). */
  private liveStickDots = new Map<PlayerId, HTMLElement>();
  private liveBtnReadouts = new Map<PlayerId, HTMLElement>();
  private liveDockTiles = new Map<number, { tile: HTMLElement; liveTag: HTMLElement }>();

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly ai: AiManager,
    settings: GameSettings,
    private readonly onChanged: () => void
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

  /** Called every animation frame while the Controllers page is visible. */
  public updateLive(): void {
    const pads = this.input.getConnectedGamepads();
    const sig = pads.map((p) => `${p.index}:${p.id}`).join('|');
    if (sig !== this.lastHardwareSig) {
      this.render();
      return;
    }

    // Update live dock tile activity glow & pressed buttons
    for (const pad of pads) {
      const refs = this.liveDockTiles.get(pad.index);
      if (!refs) continue;
      refs.tile.classList.toggle('live-active', pad.isActive);
      if (pad.buttonsPressed.length > 0) {
        const names = pad.buttonsPressed
          .slice(0, 3)
          .map((b) => formatButtonForKind(b, pad.profile.kind).short)
          .join(' ');
        refs.liveTag.textContent = names;
        refs.liveTag.classList.add('pressed');
      } else if (Math.hypot(pad.stick.x, pad.stick.y) >= 0.26) {
        refs.liveTag.textContent = 'Stick';
        refs.liveTag.classList.add('pressed');
      } else {
        refs.liveTag.textContent = pad.profile.isSwitch ? 'Switch' : 'Ready';
        refs.liveTag.classList.remove('pressed');
      }
    }

    // Update per-player live stick radar dots & button readouts
    for (const pid of PLAYER_IDS) {
      const dot = this.liveStickDots.get(pid);
      if (dot) {
        const v = this.input.getEffectiveStickForPlayer(pid);
        const mag = Math.hypot(v.x, v.y);
        const clampedX = mag > 1 ? v.x / mag : v.x;
        const clampedY = mag > 1 ? v.y / mag : v.y;
        dot.style.transform = `translate(${(clampedX * 15).toFixed(1)}px, ${(clampedY * 15).toFixed(1)}px)`;
        dot.classList.toggle('active', mag > 0.08);
      }

      const readout = this.liveBtnReadouts.get(pid);
      if (readout) {
        const dev = this.input.getPlayerDevice(pid);
        if (dev.kind === 'gamepad') {
          const pad = pads.find((p) => p.index === dev.gamepadIndex);
          if (pad && pad.buttonsPressed.length > 0) {
            const labels = pad.buttonsPressed
              .slice(0, 3)
              .map((b) => formatButtonForKind(b, pad.profile.kind).short)
              .join(' + ');
            readout.textContent = labels;
            readout.classList.add('active');
          } else {
            readout.textContent = pad ? 'Press to test' : 'Offline';
            readout.classList.remove('active');
          }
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
    this.renderPlayerDecks(pads);
  }

  private renderDevicesDock(pads: ConnectedGamepadInfo[]): void {
    this.devicesDock.innerHTML = '';

    // 1. Always-available keyboard layout tiles
    const kbSpecs: { preset: 'wasd' | 'arrows'; name: string; sub: string }[] = [
      { preset: 'wasd', name: 'Keyboard · WASD', sub: 'WASD + Space / H / F / G' },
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
      slotTag.textContent = pad.index >= 100 ? ' · WebHID' : ` · Slot ${pad.index + 1}`;
      subEl.append(liveTag, slotTag);
      info.append(nameEl, subEl);

      const right = document.createElement('div');
      right.className = 'ctrl-hw-right';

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
      this.liveDockTiles.set(pad.index, { tile, liveTag });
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
              ? 'Standard controllers wake when you <b>press any button</b>. Using a <b>third-party Switch controller</b> (e.g. Lic Pro) on macOS? Click <b>Connect Switch / Bluetooth Pad</b> to link it directly.'
              : 'Pair Switch Joy-Con (L/R), Switch Pro, Xbox, or PlayStation via Bluetooth or USB, then <b>press any button</b>. For third-party Switch pads on macOS, open in <b>Chrome / Edge</b> for direct Bluetooth WebHID support.'
          }</span>
        </div>
      `;
      if (canHid) {
        const pairBtn = document.createElement('button');
        pairBtn.type = 'button';
        pairBtn.className = 'ctrl-pair-btn';
        pairBtn.textContent = '+ Connect Switch / Bluetooth Pad';
        pairBtn.addEventListener('click', () => {
          void this.input.pairSwitchController();
        });
        hint.appendChild(pairBtn);
      }
      this.devicesDock.appendChild(hint);
    }
  }

  private renderPlayerDecks(pads: ConnectedGamepadInfo[]): void {
    this.decksHost.innerHTML = '';
    const bindings = this.input.getBindings();

    for (const pid of PLAYER_IDS) {
      const pb = bindings[pid];
      const dev = pb.device;
      const summary = this.input.getPlayerDeviceSummary(pid);
      const aiDiff = this.ai.getDifficulty(pid);
      const isAi = aiDiff !== null;
      const breed = this.engine.breeds[pid];

      const deck = document.createElement('section');
      deck.className = 'ctrl-deck' + (isAi ? ' is-ai' : '');
      deck.style.setProperty('--pc', PLAYER_COLORS[pid]);

      // --- Deck Header ---
      const head = document.createElement('div');
      head.className = 'ctrl-deck-head';

      const who = document.createElement('div');
      who.className = 'ctrl-deck-who';
      const badge = document.createElement('span');
      badge.className = 'ctrl-player-badge';
      badge.textContent = `P${pid + 1}`;
      const title = document.createElement('div');
      title.className = 'ctrl-deck-title';
      title.innerHTML = `<strong>Player ${pid + 1}</strong><small>${BREEDS[breed].name}${isAi ? ` · 🤖 ${aiDiff === 'easy' ? 'Easy' : 'Smart'} AI` : ''}</small>`;
      who.append(badge, title);

      const headActions = document.createElement('div');
      headActions.className = 'ctrl-deck-actions';

      if (isAi) {
        const humanBtn = document.createElement('button');
        humanBtn.type = 'button';
        humanBtn.className = 'ctrl-mini-btn accent';
        humanBtn.textContent = 'Switch to Human';
        humanBtn.addEventListener('click', () => {
          this.ai.setAi(pid, null);
        });
        headActions.appendChild(humanBtn);
      }

      const claimBtn = document.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'ctrl-mini-btn claim';
      claimBtn.textContent = '⚡ Press Pad to Claim';
      claimBtn.title = 'Click, then press any button on a Switch or game controller to assign it';
      claimBtn.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: Press ANY button on the Switch / game controller you want to use (Esc to cancel)`
        );
        this.input.startCapture(
          (cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'gamepad') {
              if (this.ai.getDifficulty(pid) !== null) {
                this.ai.setAi(pid, null);
              }
              this.input.assignDevice(pid, {
                kind: 'gamepad',
                gamepadIndex: cap.gamepadIndex,
              });
            }
          },
          () => this.hideCaptureBanner()
        );
      });
      headActions.appendChild(claimBtn);

      head.append(who, headActions);
      deck.appendChild(head);

      // --- Device Picker Grid ---
      const pickerLabel = document.createElement('div');
      pickerLabel.className = 'ctrl-section-label';
      pickerLabel.textContent = 'Input Device';
      deck.appendChild(pickerLabel);

      const deviceGrid = document.createElement('div');
      deviceGrid.className = 'ctrl-device-grid';

      const addDeviceOption = (
        optionDevice: InputDeviceSelection,
        svgKind: GamepadKind | 'keyboard-wasd' | 'keyboard-arrows',
        label: string,
        accent: string,
        offline = false
      ) => {
        const owner = this.input.getDeviceOwner(optionDevice);
        const selected = owner === pid;
        const ownedByOther = owner !== null && owner !== pid;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className =
          'ctrl-device-opt' +
          (selected ? ' selected' : '') +
          (offline ? ' offline' : '');
        btn.style.setProperty('--opt-accent', accent);
        btn.setAttribute('aria-pressed', String(selected));

        const swapTag = ownedByOther
          ? `<span class="ctrl-swap-tag" style="--other-pc:${PLAYER_COLORS[owner]}">⇄ P${owner + 1}</span>`
          : selected
            ? `<span class="ctrl-check-tag">✓</span>`
            : '';

        btn.innerHTML = `
          <span class="ctrl-device-opt-icon">${renderDeviceSvg(svgKind, 24)}</span>
          <span class="ctrl-device-opt-label">${label}</span>
          ${swapTag}
        `;
        btn.title = ownedByOther
          ? `Currently used by P${owner + 1} — click to swap devices`
          : `Assign ${label} to Player ${pid + 1}`;
        btn.addEventListener('click', () => {
          this.cancelCapture();
          if (this.ai.getDifficulty(pid) !== null) {
            this.ai.setAi(pid, null);
          }
          this.input.assignDevice(pid, optionDevice);
        });
        deviceGrid.appendChild(btn);
      };

      // Keyboard presets always selectable for every player
      addDeviceOption(
        { kind: 'keyboard', preset: 'wasd' },
        'keyboard-wasd',
        'Keyboard (WASD)',
        '#ffd166'
      );
      addDeviceOption(
        { kind: 'keyboard', preset: 'arrows' },
        'keyboard-arrows',
        'Keyboard (Arrows)',
        '#7dd3fc'
      );

      // Every connected controller
      for (const pad of pads) {
        addDeviceOption(
          {
            kind: 'gamepad',
            gamepadIndex: pad.index,
            preferredId: pad.id,
            preferredName: pad.displayName,
          },
          pad.profile.kind,
          pad.displayName,
          pad.profile.accentColor
        );
      }

      // If this player's saved gamepad is currently offline, show it clearly
      if (dev.kind === 'gamepad' && !summary.connected) {
        addDeviceOption(dev, 'generic', summary.label, '#f59e0b', true);
      }

      deck.appendChild(deviceGrid);

      // --- Live Stick & Orientation Studio (when Gamepad is selected) ---
      if (dev.kind === 'gamepad') {
        const livePad = pads.find((p) => p.index === dev.gamepadIndex);
        const studio = document.createElement('div');
        studio.className = 'ctrl-pad-studio';

        // Stick Radar
        const radar = document.createElement('div');
        radar.className = 'ctrl-stick-radar';
        radar.title = 'Live stick direction (after orientation)';
        const dot = document.createElement('div');
        dot.className = 'ctrl-stick-dot';
        radar.appendChild(dot);
        this.liveStickDots.set(pid, dot);

        // Orientation controls
        const orientWrap = document.createElement('div');
        orientWrap.className = 'ctrl-orient-wrap';

        const orientHead = document.createElement('div');
        orientHead.className = 'ctrl-orient-head';
        const effectiveDeg = livePad
          ? Math.round(
              (this.input.getEffectiveStickRotationRad(pid, livePad.profile) * 180) / Math.PI
            )
          : Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
        const modeText =
          pb.gamepad.stickRotationMode === 'auto'
            ? `Auto (${effectiveDeg}°)`
            : `Manual (${effectiveDeg}°)`;

        const orientTitle = document.createElement('span');
        orientTitle.textContent = `Stick Grip · ${modeText}`;
        const liveReadout = document.createElement('span');
        liveReadout.className = 'ctrl-live-btn-readout';
        liveReadout.textContent = livePad ? 'Press to test' : 'Offline';
        this.liveBtnReadouts.set(pid, liveReadout);
        orientHead.append(orientTitle, liveReadout);

        const orientBtns = document.createElement('div');
        orientBtns.className = 'ctrl-orient-btns';

        const addOrientBtn = (
          label: string,
          titleText: string,
          active: boolean,
          onClick: () => void
        ) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ctrl-orient-btn' + (active ? ' active' : '');
          b.textContent = label;
          b.title = titleText;
          b.addEventListener('click', onClick);
          orientBtns.appendChild(b);
        };

        const isAuto = pb.gamepad.stickRotationMode === 'auto';
        const manualDeg = Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
        addOrientBtn(
          'Auto',
          'Automatically handles Switch Pro, macOS Standard Joy-Con, and raw HID sideways Joy-Con',
          isAuto,
          () => this.input.setGamepadStickRotation(pid, 'auto', 0)
        );
        addOrientBtn(
          '0°',
          'Standard upright stick orientation',
          !isAuto && Math.abs(manualDeg) < 5,
          () => this.input.setGamepadStickRotation(pid, 'manual', 0)
        );
        addOrientBtn(
          '-90°',
          'Sideways Joy-Con (L) manual rotation',
          !isAuto && Math.abs(manualDeg + 90) < 5,
          () => this.input.setGamepadStickRotation(pid, 'manual', -Math.PI / 2)
        );
        addOrientBtn(
          '+90°',
          'Sideways Joy-Con (R) manual rotation',
          !isAuto && Math.abs(manualDeg - 90) < 5,
          () => this.input.setGamepadStickRotation(pid, 'manual', Math.PI / 2)
        );

        const calBtn = document.createElement('button');
        calBtn.type = 'button';
        calBtn.className = 'ctrl-orient-btn cal';
        calBtn.textContent = 'Calibrate UP';
        calBtn.title = 'Push stick UP in the direction you hold your controller';
        calBtn.addEventListener('click', () => {
          this.showCaptureBanner(
            `Player ${pid + 1}: Push and hold the stick UP the way you hold your controller (Esc to cancel)`
          );
          this.input.startStickUpCalibration(
            (gpIdx, raw) => {
              this.hideCaptureBanner();
              const rawAngle = Math.atan2(raw.y, raw.x);
              const offset = -Math.PI / 2 - rawAngle;
              // Snap to nearest 90° if within 18° for crisp cardinal directions
              const snapped =
                Math.abs(((offset * 180) / Math.PI) % 90) < 18 ||
                Math.abs(((offset * 180) / Math.PI) % 90) > 72
                  ? Math.round(offset / (Math.PI / 2)) * (Math.PI / 2)
                  : offset;
              this.input.assignDevice(pid, { kind: 'gamepad', gamepadIndex: gpIdx });
              this.input.setGamepadStickRotation(pid, 'manual', snapped);
            },
            () => this.hideCaptureBanner()
          );
        });
        orientBtns.appendChild(calBtn);

        orientWrap.append(orientHead, orientBtns);
        studio.append(radar, orientWrap);
        deck.appendChild(studio);
      }

      // --- Context-Aware Bindings Table ---
      const bindLabel = document.createElement('div');
      bindLabel.className = 'ctrl-section-label';
      bindLabel.innerHTML =
        dev.kind === 'gamepad'
          ? `<span>${summary.label} Button Map</span><small>Click any button to rebind</small>`
          : `<span>${summary.label} Key Map</span><small>Click any key to rebind</small>`;
      deck.appendChild(bindLabel);

      if (dev.kind === 'gamepad') {
        const kind: GamepadKind = summary.gamepadKind ?? 'switch-pro';
        deck.appendChild(this.buildGamepadBindList(pid, kind, pb.gamepad.jump, pb.gamepad.melee, pb.gamepad.dart, pb.gamepad.dash, pb.gamepad.brake));
      } else {
        deck.appendChild(
          this.buildKeyboardBindList(pid, dev.preset, this.input.getKeyboardPreset(dev.preset))
        );
      }

      this.decksHost.appendChild(deck);
    }
  }

  private buildGamepadBindList(
    pid: PlayerId,
    kind: GamepadKind,
    jumpBtn: number,
    meleeBtn: number,
    dartBtn: number,
    dashBtn: number,
    brakeBtn: number
  ): HTMLElement {
    const list = document.createElement('div');
    list.className = 'ctrl-bind-list';

    const brakeEnabled = this.engine.config.brakeEnabled;
    const isSingleJoyCon = kind === 'joycon-l' || kind === 'joycon-r';

    // Movement info row (non-rebindable stick summary)
    const moveRow = document.createElement('div');
    moveRow.className = 'ctrl-bind-row static';
    moveRow.innerHTML = `
      <span class="ctrl-bind-action">Move (8-way)</span>
      <span class="ctrl-bind-static">${isSingleJoyCon ? 'Analog Stick' : 'Left Stick / D-Pad'}</span>
    `;
    list.appendChild(moveRow);

    const rows: { label: string; key: GamepadActionKey; btnIdx: number; dimmed?: boolean }[] = [
      { label: 'Jump (Furniture)', key: 'jump', btnIdx: jumpBtn },
      { label: 'Paw (Swipe · Hold: Lick / Heal)', key: 'melee', btnIdx: meleeBtn },
      { label: 'Special (Spring · Hold: Skill)', key: 'dart', btnIdx: dartBtn },
      { label: 'Dash', key: 'dash', btnIdx: dashBtn },
    ];
    if (brakeEnabled) {
      rows.push({ label: 'Brake (Tap = Slow)', key: 'brake', btnIdx: brakeBtn });
    }

    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'ctrl-bind-row';

      const name = document.createElement('span');
      name.className = 'ctrl-bind-action';
      name.textContent = row.label;

      const fmt = formatButtonForKind(row.btnIdx, kind);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctrl-rebind-btn';
      btn.innerHTML = `<span class="gp-cap ${fmt.badgeStyle}">${fmt.short}</span><span class="ctrl-rebind-desc">${fmt.label}</span>`;
      btn.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1} [${row.label}]: Press a CONTROLLER button (Esc to cancel)`
        );
        this.input.startCapture(
          (cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'gamepad') {
              this.input.assignDevice(pid, { kind: 'gamepad', gamepadIndex: cap.gamepadIndex }, { rumble: false });
              this.input.rebindGamepadAction(pid, row.key, cap.buttonIndex);
            }
          },
          () => this.hideCaptureBanner()
        );
      });

      item.append(name, btn);
      list.appendChild(item);
    }

    // Pause shortcut note (especially helpful for single Joy-Con L where Pause is Minus "−")
    const pauseRow = document.createElement('div');
    pauseRow.className = 'ctrl-bind-row static';
    const pauseSymbol = kind === 'joycon-l' ? '−' : kind === 'xbox' ? 'Menu' : kind === 'playstation' ? 'Opt' : '+';
    pauseRow.innerHTML = `
      <span class="ctrl-bind-action">Pause Menu</span>
      <span class="ctrl-bind-static"><span class="gp-cap system">${pauseSymbol}</span></span>
    `;
    list.appendChild(pauseRow);

    return list;
  }

  private buildKeyboardBindList(
    pid: PlayerId,
    preset: 'wasd' | 'arrows',
    kb: KeyboardBindings
  ): HTMLElement {
    const list = document.createElement('div');
    list.className = 'ctrl-bind-list';

    const brakeEnabled = this.engine.config.brakeEnabled;

    // Compact 4-way movement row
    const moveRow = document.createElement('div');
    moveRow.className = 'ctrl-bind-row';
    const moveLabel = document.createElement('span');
    moveLabel.className = 'ctrl-bind-action';
    moveLabel.textContent = 'Move (Up / Left / Down / Right)';
    const dirWrap = document.createElement('div');
    dirWrap.className = 'ctrl-dir-keys';

    const dirKeys: { key: keyof KeyboardBindings; hint: string }[] = [
      { key: 'up', hint: 'Move Up' },
      { key: 'left', hint: 'Move Left' },
      { key: 'down', hint: 'Move Down' },
      { key: 'right', hint: 'Move Right' },
    ];
    for (const d of dirKeys) {
      const kBtn = document.createElement('button');
      kBtn.type = 'button';
      kBtn.className = 'ctrl-key-cap';
      kBtn.textContent = formatKeyCode(kb[d.key]);
      kBtn.title = `Click to rebind ${d.hint}`;
      kBtn.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1} [${d.hint}]: Press a KEYBOARD key (Esc to cancel)`
        );
        this.input.startCapture(
          (cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'keyboard') {
              this.input.rebindKeyboardPreset(preset, d.key, cap.code);
            }
          },
          () => this.hideCaptureBanner()
        );
      });
      dirWrap.appendChild(kBtn);
    }
    moveRow.append(moveLabel, dirWrap);
    list.appendChild(moveRow);

    const rows: { label: string; key: keyof KeyboardBindings }[] = [
      { label: 'Jump (Furniture)', key: 'jump' },
      { label: 'Paw (Swipe · Hold: Lick / Heal)', key: 'melee' },
      { label: 'Special (Spring · Hold: Skill)', key: 'dart' },
      { label: 'Dash', key: 'dash' },
    ];
    if (brakeEnabled) {
      rows.push({ label: 'Brake (Tap = Slow)', key: 'brake' });
    }

    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'ctrl-bind-row';

      const name = document.createElement('span');
      name.className = 'ctrl-bind-action';
      name.textContent = row.label;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctrl-key-cap wide';
      btn.textContent = formatKeyCode(kb[row.key]);
      btn.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1} [${row.label}]: Press a KEYBOARD key (Esc to cancel)`
        );
        this.input.startCapture(
          (cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'keyboard') {
              this.input.rebindKeyboardPreset(preset, row.key, cap.code);
            }
          },
          () => this.hideCaptureBanner()
        );
      });

      item.append(name, btn);
      list.appendChild(item);
    }

    return list;
  }
}
