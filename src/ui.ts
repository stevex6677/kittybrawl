import { ARENA_MAPS } from './arena';
import { SoundEffects } from './audio';
import { resetConfig, saveConfig } from './config';
import { GameEngine } from './engine';
import {
  formatGamepadButton,
  formatKeyCode,
  InputManager,
} from './input/inputManager';
import { themeForArena } from './render/themes';
import { ArenaMap, GameConfig, KeyboardBindings, PlayerId } from './types';

const TELEMETRY_STORAGE_KEY = 'dart_fu_show_telemetry';

interface SliderSpec {
  key: keyof GameConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const SETTING_SECTIONS: { title: string; items: SliderSpec[] }[] = [
  {
    title: 'Movement, Momentum & Braking',
    items: [
      {
        key: 'momentum',
        label: 'Momentum (Coasting Glide)',
        min: 0.05,
        max: 0.98,
        step: 0.01,
      },
      {
        key: 'steeringGrip',
        label: 'Steering Drift Grip (0 = Ice, 20 = Tight)',
        min: 0,
        max: 20,
        step: 0.5,
      },
      {
        key: 'maxSpeed',
        label: 'Max Move Speed',
        min: 180,
        max: 650,
        step: 10,
        unit: ' px/s',
      },
      {
        key: 'maxTapFreq',
        label: 'Tap Rate for Max Speed',
        min: 3,
        max: 14,
        step: 0.5,
        unit: ' Hz',
      },
      {
        key: 'tapImpulse',
        label: 'Speed Boost per Move Tap',
        min: 40,
        max: 240,
        step: 5,
      },
      {
        key: 'brakePower',
        label: 'Brake Strength per Tap',
        min: 30,
        max: 260,
        step: 5,
      },
    ],
  },
  {
    title: 'Dash',
    items: [
      {
        key: 'dashSpeed',
        label: 'Dash Speed',
        min: 450,
        max: 1200,
        step: 25,
        unit: ' px/s',
      },
      {
        key: 'dashDuration',
        label: 'Dash Duration',
        min: 0.08,
        max: 0.35,
        step: 0.01,
        unit: ' s',
      },
      {
        key: 'dashCooldown',
        label: 'Dash Cooldown',
        min: 0.2,
        max: 4.0,
        step: 0.1,
        unit: ' s',
      },
    ],
  },
  {
    title: 'Melee Attack (Range & Angle)',
    items: [
      {
        key: 'meleeDamage',
        label: 'Melee Damage',
        min: 5,
        max: 80,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'meleeCooldown',
        label: 'Melee Cooldown',
        min: 0.1,
        max: 2.5,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'meleeRange',
        label: 'Melee Reach Range',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'meleeAngle',
        label: 'Melee Slash Angle',
        min: 30,
        max: 360,
        step: 5,
        unit: '°',
      },
      {
        key: 'meleeKnockback',
        label: 'Melee Knockback',
        min: 0,
        max: 700,
        step: 20,
      },
    ],
  },
  {
    title: 'Dart Projectiles (Cooldown, Range & Spread Angle)',
    items: [
      {
        key: 'dartDamage',
        label: 'Dart Damage',
        min: 4,
        max: 60,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'dartCooldown',
        label: 'Dart Cooldown',
        min: 0.1,
        max: 3.0,
        step: 0.05,
        unit: ' s',
      },
      {
        key: 'dartRange',
        label: 'Dart Max Range',
        min: 150,
        max: 1100,
        step: 20,
        unit: ' px',
      },
      {
        key: 'dartSpreadAngle',
        label: 'Dart Spread Angle',
        min: 0,
        max: 120,
        step: 2,
        unit: '°',
      },
      {
        key: 'dartCount',
        label: 'Darts per Throw',
        min: 1,
        max: 5,
        step: 1,
      },
      {
        key: 'dartSpeed',
        label: 'Dart Flight Speed',
        min: 300,
        max: 1100,
        step: 20,
        unit: ' px/s',
      },
    ],
  },
  {
    title: 'Health & Map Bombs',
    items: [
      {
        key: 'maxHp',
        label: 'Player Max HP',
        min: 30,
        max: 300,
        step: 10,
        unit: ' HP',
      },
      {
        key: 'bombDamage',
        label: 'Bomb Burst Damage',
        min: 5,
        max: 100,
        step: 1,
        unit: ' HP',
      },
      {
        key: 'bombBlastRadius',
        label: 'Bomb Blast Radius',
        min: 40,
        max: 180,
        step: 4,
        unit: ' px',
      },
      {
        key: 'bombSpawnInterval',
        label: 'Bomb Spawn Interval',
        min: 1.0,
        max: 12.0,
        step: 0.5,
        unit: ' s',
      },
      {
        key: 'maxBombs',
        label: 'Max Bombs on Map',
        min: 0,
        max: 15,
        step: 1,
      },
    ],
  },
];

export class GameUI {
  private engine: GameEngine;
  private input: InputManager;
  private audio: SoundEffects;

  // HUD elements
  private p1HpFill = document.getElementById('p1-hp-fill') as HTMLElement;
  private p2HpFill = document.getElementById('p2-hp-fill') as HTMLElement;
  private p1HpText = document.getElementById('p1-hp-text') as HTMLElement;
  private p2HpText = document.getElementById('p2-hp-text') as HTMLElement;
  private p1Wins = document.getElementById('p1-wins') as HTMLElement;
  private p2Wins = document.getElementById('p2-wins') as HTMLElement;
  private p1Telemetry = document.getElementById('p1-telemetry') as HTMLElement;
  private p2Telemetry = document.getElementById('p2-telemetry') as HTMLElement;
  private p1PadStatus = document.getElementById('p1-pad-status') as HTMLElement;
  private p2PadStatus = document.getElementById('p2-pad-status') as HTMLElement;

  // Overlay & Modals
  private roundOverlay = document.getElementById('round-overlay') as HTMLElement;
  private winnerTitle = document.getElementById('winner-title') as HTMLElement;
  private winnerSubtitle = document.getElementById(
    'winner-subtitle'
  ) as HTMLElement;
  private settingsModal = document.getElementById(
    'settings-modal'
  ) as HTMLElement;
  private settingsBody = document.getElementById('settings-body') as HTMLElement;
  private controlsModal = document.getElementById(
    'controls-modal'
  ) as HTMLElement;
  private gamepadLiveList = document.getElementById(
    'gamepad-live-list'
  ) as HTMLElement;
  private capturePrompt = document.getElementById(
    'capture-prompt'
  ) as HTMLElement;
  private bindingsGrid = document.getElementById('bindings-grid') as HTMLElement;
  private hintBar = document.getElementById('controls-hint-bar') as HTMLElement;
  private pauseMenu = document.getElementById('pause-menu') as HTMLElement;
  private menuScore = document.getElementById('menu-score') as HTMLElement;
  private mapGrid = document.getElementById('map-grid') as HTMLElement;
  private menuTip = document.getElementById('menu-tip') as HTMLElement;
  private stage = document.querySelector('.stage-wrap') as HTMLElement;
  private hpGhost = [
    document.getElementById('p1-hp-ghost') as HTMLElement,
    document.getElementById('p2-hp-ghost') as HTMLElement,
  ];
  private ghostRatio = [1, 1];

  private menuOpen = false;
  private modalOpen = false;
  private showTelemetry = false;
  private controlsModalOpen = false;
  private lastWinnerShown: PlayerId | 'draw' | null = null;

  constructor(engine: GameEngine, input: InputManager, audio: SoundEffects) {
    this.engine = engine;
    this.input = input;
    this.audio = audio;

    this.initToolbar();
    this.initMenu();
    this.initCursorAutoHide();
    this.renderSettingsSliders();
    this.renderBindingsModal();
    this.renderHintBar();
  }

  private initToolbar(): void {
    this.renderMapGrid();

    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this.engine.resetRound(false);
      this.closeMenu();
    });
    document.getElementById('btn-reset-match-menu')?.addEventListener('click', () => {
      this.engine.resetRound(true);
      this.closeMenu();
    });

    document.getElementById('btn-next-round')?.addEventListener('click', () => {
      this.engine.resetRound(false);
    });

    document.getElementById('btn-reset-match')?.addEventListener('click', () => {
      this.engine.resetRound(true);
    });

    const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
    btnMute.addEventListener('click', () => {
      this.audio.muted = !this.audio.muted;
      btnMute.textContent = this.audio.muted ? 'Sound: OFF' : 'Sound: ON';
      btnMute.blur();
    });

    // Settings modal open/close
    document.getElementById('btn-settings')?.addEventListener('click', () => {
      this.openModal('settings');
    });
    document
      .getElementById('btn-close-settings')
      ?.addEventListener('click', () => {
        this.closeModals();
      });
    document
      .getElementById('btn-reset-settings')
      ?.addEventListener('click', () => {
        const fresh = resetConfig();
        this.engine.updateConfig(fresh);
        this.renderSettingsSliders();
      });

    // Controls modal open/close
    document.getElementById('btn-controls')?.addEventListener('click', () => {
      this.openModal('controls');
    });
    document
      .getElementById('btn-close-controls')
      ?.addEventListener('click', () => {
        this.closeModals();
      });
    document
      .getElementById('btn-reset-bindings')
      ?.addEventListener('click', () => {
        this.input.cancelCapture();
        this.capturePrompt.classList.add('hidden');
        this.input.resetToDefaults();
        this.renderBindingsModal();
        this.renderHintBar();
      });

    // Backdrop click to dismiss
    this.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.settingsModal) this.closeModals();
    });
    this.controlsModal.addEventListener('click', (e) => {
      if (e.target === this.controlsModal) this.closeModals();
    });
  }

  private openModal(which: 'settings' | 'controls'): void {
    this.modalOpen = true;
    this.engine.paused = true;
    this.input.inputBlocked = true;
    if (which === 'settings') {
      this.renderSettingsSliders();
      this.settingsModal.classList.remove('hidden');
      this.controlsModal.classList.add('hidden');
      this.controlsModalOpen = false;
    } else {
      this.renderBindingsModal();
      this.controlsModal.classList.remove('hidden');
      this.settingsModal.classList.add('hidden');
      this.controlsModalOpen = true;
    }
  }

  public closeModals(): void {
    this.input.cancelCapture();
    this.capturePrompt.classList.add('hidden');
    this.settingsModal.classList.add('hidden');
    this.controlsModal.classList.add('hidden');
    this.controlsModalOpen = false;
    this.modalOpen = false;
    // Modals are opened from the pause menu: return to it rather than the game
    if (!this.menuOpen) {
      this.engine.paused = false;
      this.input.inputBlocked = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Pause menu
  // ---------------------------------------------------------------------------

  private initMenu(): void {
    document.getElementById('btn-menu')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.openMenu();
    });
    document.getElementById('btn-resume')?.addEventListener('click', () => this.closeMenu());
    this.pauseMenu.addEventListener('click', (e) => {
      if (e.target === this.pauseMenu) this.closeMenu();
    });

    try {
      this.showTelemetry = localStorage.getItem(TELEMETRY_STORAGE_KEY) === '1';
    } catch {
      this.showTelemetry = false;
    }
    const btnTelemetry = document.getElementById('btn-telemetry') as HTMLButtonElement;
    const applyTelemetry = () => {
      btnTelemetry.textContent = `Telemetry: ${this.showTelemetry ? 'ON' : 'OFF'}`;
      this.p1Telemetry.classList.toggle('hidden', !this.showTelemetry);
      this.p2Telemetry.classList.toggle('hidden', !this.showTelemetry);
    };
    applyTelemetry();
    btnTelemetry.addEventListener('click', () => {
      this.showTelemetry = !this.showTelemetry;
      try {
        localStorage.setItem(TELEMETRY_STORAGE_KEY, this.showTelemetry ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      applyTelemetry();
    });

    // Esc toggles the menu (or backs out of a sub-dialog). Registered in the
    // capture phase so it runs before key-binding capture swallows Escape.
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code !== 'Escape' || this.input.isCapturing()) return;
        e.preventDefault();
        if (this.modalOpen) this.closeModals();
        else this.toggleMenu();
      },
      true
    );

    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
  }

  public toggleMenu(): void {
    if (this.modalOpen) return;
    if (this.menuOpen) this.closeMenu();
    else this.openMenu();
  }

  private openMenu(): void {
    this.menuOpen = true;
    this.engine.paused = true;
    this.input.inputBlocked = true;
    this.renderMapGrid();
    this.renderHintBar();
    const [p1, p2] = this.engine.players;
    this.menuScore.textContent = `P1 ${p1.wins} – ${p2.wins} P2`;
    this.pauseMenu.classList.remove('hidden');
    this.menuTip.classList.add('faded');
  }

  private closeMenu(): void {
    if (this.modalOpen) this.closeModals();
    this.menuOpen = false;
    this.pauseMenu.classList.add('hidden');
    this.engine.paused = false;
    this.input.inputBlocked = false;
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  private renderMapGrid(): void {
    this.mapGrid.innerHTML = '';
    for (const m of ARENA_MAPS) {
      const card = document.createElement('button');
      card.className = 'map-card' + (m.id === this.engine.arena.id ? ' active' : '');
      card.appendChild(drawMapPreview(m));
      const name = document.createElement('div');
      name.className = 'map-card-name';
      name.textContent = m.name;
      card.appendChild(name);
      card.addEventListener('click', () => {
        this.engine.setArena(m.id);
        this.closeMenu();
      });
      this.mapGrid.appendChild(card);
    }
  }

  /** Hide the mouse cursor over the arena after a moment of inactivity. */
  private initCursorAutoHide(): void {
    let timer = 0;
    this.stage.addEventListener('mousemove', () => {
      this.stage.classList.remove('cursor-idle');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!this.menuOpen && !this.modalOpen) this.stage.classList.add('cursor-idle');
      }, 1800);
    });
  }

  private renderSettingsSliders(): void {
    this.settingsBody.innerHTML = '';
    const cfg = this.engine.config;

    for (const sec of SETTING_SECTIONS) {
      const card = document.createElement('div');
      card.className = 'settings-section';
      const h4 = document.createElement('h4');
      h4.textContent = sec.title;
      card.appendChild(h4);

      const grid = document.createElement('div');
      grid.className = 'settings-grid';

      for (const spec of sec.items) {
        const item = document.createElement('div');
        item.className = 'setting-item';

        const labelRow = document.createElement('div');
        labelRow.className = 'setting-label-row';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = spec.label;
        const valSpan = document.createElement('span');
        valSpan.className = 'setting-val';
        const formatVal = (v: number) =>
          `${Number.isInteger(spec.step) ? v : v.toFixed(2)}${spec.unit ?? ''}`;
        valSpan.textContent = formatVal(cfg[spec.key]);

        labelRow.append(nameSpan, valSpan);

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = String(spec.min);
        slider.max = String(spec.max);
        slider.step = String(spec.step);
        slider.value = String(cfg[spec.key]);

        slider.addEventListener('input', () => {
          const num = parseFloat(slider.value);
          valSpan.textContent = formatVal(num);
          const next = { ...this.engine.config, [spec.key]: num };
          this.engine.updateConfig(next);
          saveConfig(next);
        });

        item.append(labelRow, slider);
        grid.appendChild(item);
      }

      card.appendChild(grid);
      this.settingsBody.appendChild(card);
    }
  }

  private showCaptureBanner(msg: string): void {
    this.capturePrompt.textContent = msg;
    this.capturePrompt.classList.remove('hidden');
  }

  private hideCaptureBanner(): void {
    this.capturePrompt.classList.add('hidden');
  }

  private renderBindingsModal(): void {
    this.bindingsGrid.innerHTML = '';
    const bindings = this.input.getBindings();
    const pads = this.input.getConnectedGamepads();

    for (const pid of [0, 1] as PlayerId[]) {
      const pb = bindings[pid];
      const card = document.createElement('div');
      card.className = 'player-bind-card';

      const header = document.createElement('h4');
      header.style.color = pid === 0 ? 'var(--p1-color)' : 'var(--p2-color)';
      header.textContent = `Player ${pid + 1} Controls`;
      card.appendChild(header);

      // Controller slot selector + Quick Assign + Sideways Joy-Con Stick Calibration
      const padRow = document.createElement('div');
      padRow.className = 'pad-assign-row';

      const select = document.createElement('select');
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'No Controller (Keyboard Only)';
      select.appendChild(noneOpt);

      // Include slots 0..3 plus any active indices
      const indices = new Set<number>([0, 1, 2, 3, ...pads.map((p) => p.index)]);
      for (const idx of indices) {
        const opt = document.createElement('option');
        opt.value = String(idx);
        const live = pads.find((p) => p.index === idx);
        opt.textContent = live
          ? `Pad #${idx}: ${live.id.slice(0, 26)}`
          : `Pad Slot #${idx} (disconnected)`;
        select.appendChild(opt);
      }
      select.value =
        pb.gamepad.gamepadIndex !== null ? String(pb.gamepad.gamepadIndex) : '';
      select.addEventListener('change', () => {
        const next = structuredClone(this.input.getBindings());
        next[pid].gamepad.gamepadIndex =
          select.value === '' ? null : parseInt(select.value, 10);
        this.input.updateBindings(next);
        this.renderBindingsModal();
        this.renderHintBar();
      });

      const btnJoin = document.createElement('button');
      btnJoin.className = 'btn btn-sm btn-accent';
      btnJoin.textContent = 'Press Pad Btn to Join';
      btnJoin.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: Press any button on the controller you want to use (Esc to cancel)...`
        );
        this.input.startCapture((cap) => {
          this.hideCaptureBanner();
          if (cap.source === 'gamepad') {
            const next = structuredClone(this.input.getBindings());
            next[pid].gamepad.gamepadIndex = cap.gamepadIndex;
            // Unassign from other player if both pointed to the same single pad
            const other: PlayerId = pid === 0 ? 1 : 0;
            if (next[other].gamepad.gamepadIndex === cap.gamepadIndex) {
              next[other].gamepad.gamepadIndex = null;
            }
            this.input.updateBindings(next);
            this.renderBindingsModal();
            this.renderHintBar();
          }
        });
      });

      const rotDeg = Math.round((pb.gamepad.stickRotationRad * 180) / Math.PI);
      const btnCalibrate = document.createElement('button');
      btnCalibrate.className = 'btn btn-sm';
      btnCalibrate.textContent =
        rotDeg === 0
          ? 'Calibrate Stick UP (Joy-Con)'
          : `Stick Rotated (${rotDeg}°) · Recalibrate`;
      btnCalibrate.title =
        'Hold UP on a sideways single Joy-Con stick to automatically align facing directions';
      btnCalibrate.addEventListener('click', () => {
        this.showCaptureBanner(
          `Player ${pid + 1}: Push and hold the stick UP in the way you hold your controller...`
        );
        this.input.startStickUpCalibration((gpIdx, raw) => {
          this.hideCaptureBanner();
          const rawAngle = Math.atan2(raw.y, raw.x);
          // Map rawAngle -> -PI/2 (screen UP)
          const offset = -Math.PI / 2 - rawAngle;
          const next = structuredClone(this.input.getBindings());
          next[pid].gamepad.gamepadIndex = gpIdx;
          next[pid].gamepad.stickRotationRad = offset;
          this.input.updateBindings(next);
          this.renderBindingsModal();
        });
      });

      padRow.append(select, btnJoin, btnCalibrate);
      if (rotDeg !== 0) {
        const btnResetRot = document.createElement('button');
        btnResetRot.className = 'btn btn-sm';
        btnResetRot.textContent = '0°';
        btnResetRot.title = 'Reset stick rotation to 0°';
        btnResetRot.addEventListener('click', () => {
          const next = structuredClone(this.input.getBindings());
          next[pid].gamepad.stickRotationRad = 0;
          this.input.updateBindings(next);
          this.renderBindingsModal();
        });
        padRow.appendChild(btnResetRot);
      }
      card.appendChild(padRow);

      // Action Binding Table (Gamepad + Keyboard)
      const table = document.createElement('table');
      table.className = 'bind-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th>Action</th>
            <th>Controller Button</th>
            <th>Keyboard Key</th>
          </tr>
        </thead>
      `;
      const tbody = document.createElement('tbody');

      const actionRows: {
        label: string;
        gpKey: 'move' | 'brake' | 'dash' | 'melee' | 'dart' | 'dpadUp' | 'dpadDown' | 'dpadLeft' | 'dpadRight';
        kbKey: keyof KeyboardBindings;
      }[] = [
        { label: 'Move (Tap = Speed)', gpKey: 'move', kbKey: 'move' },
        { label: 'Brake (Tap = Slow)', gpKey: 'brake', kbKey: 'brake' },
        { label: 'Dash', gpKey: 'dash', kbKey: 'dash' },
        { label: 'Melee Slash', gpKey: 'melee', kbKey: 'melee' },
        { label: 'Dart Throw', gpKey: 'dart', kbKey: 'dart' },
        { label: 'Face Up', gpKey: 'dpadUp', kbKey: 'up' },
        { label: 'Face Down', gpKey: 'dpadDown', kbKey: 'down' },
        { label: 'Face Left', gpKey: 'dpadLeft', kbKey: 'left' },
        { label: 'Face Right', gpKey: 'dpadRight', kbKey: 'right' },
      ];

      for (const row of actionRows) {
        const tr = document.createElement('tr');
        const tdName = document.createElement('td');
        tdName.textContent = row.label;

        const tdGp = document.createElement('td');
        const btnGp = document.createElement('button');
        btnGp.className = 'btn bind-btn';
        btnGp.textContent = formatGamepadButton(pb.gamepad[row.gpKey]);
        btnGp.addEventListener('click', () => {
          this.showCaptureBanner(
            `Player ${pid + 1} [${row.label}]: Press a CONTROLLER button (or Esc to cancel)...`
          );
          this.input.startCapture((cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'gamepad') {
              const next = structuredClone(this.input.getBindings());
              next[pid].gamepad.gamepadIndex = cap.gamepadIndex;
              next[pid].gamepad[row.gpKey] = cap.buttonIndex;
              this.input.updateBindings(next);
              this.renderBindingsModal();
              this.renderHintBar();
            }
          });
        });
        tdGp.appendChild(btnGp);

        const tdKb = document.createElement('td');
        const btnKb = document.createElement('button');
        btnKb.className = 'btn bind-btn';
        btnKb.textContent = formatKeyCode(pb.keyboard[row.kbKey]);
        btnKb.addEventListener('click', () => {
          this.showCaptureBanner(
            `Player ${pid + 1} [${row.label}]: Press a KEYBOARD key (or Esc to cancel)...`
          );
          this.input.startCapture((cap) => {
            this.hideCaptureBanner();
            if (cap.source === 'keyboard') {
              const next = structuredClone(this.input.getBindings());
              next[pid].keyboard[row.kbKey] = cap.code;
              this.input.updateBindings(next);
              this.renderBindingsModal();
              this.renderHintBar();
            }
          });
        });
        tdKb.appendChild(btnKb);

        tr.append(tdName, tdGp, tdKb);
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      card.appendChild(table);
      this.bindingsGrid.appendChild(card);
    }
  }

  public renderHintBar(): void {
    const [b0, b1] = this.input.getBindings();
    const k = (code: string) => `<kbd>${formatKeyCode(code)}</kbd>`;
    const card = (label: string, cls: string, kb: KeyboardBindings) => `
      <div class="cheat-player ${cls}">
        <h4>${label}</h4>
        <div class="cheat-row"><span>Aim</span><span>${k(kb.up)}${k(kb.left)}${k(kb.down)}${k(kb.right)}</span></div>
        <div class="cheat-row"><span>Move (tap faster = faster)</span><span>${k(kb.move)}</span></div>
        <div class="cheat-row"><span>Brake (tap)</span><span>${k(kb.brake)}</span></div>
        <div class="cheat-row"><span>Dash</span><span>${k(kb.dash)}</span></div>
        <div class="cheat-row"><span>Melee</span><span>${k(kb.melee)}</span></div>
        <div class="cheat-row"><span>Throw dart</span><span>${k(kb.dart)}</span></div>
      </div>`;
    this.hintBar.innerHTML =
      card('Player 1', 'p1', b0.keyboard) +
      card('Player 2', 'p2', b1.keyboard) +
      '<div class="cheat-rule">Aiming never moves you — tap MOVE to run, tap BRAKE to stop. Bombs explode on contact or when hit by a dart.</div>';
  }

  public updateHud(): void {
    const [p1, p2] = this.engine.players;
    const maxHp = this.engine.config.maxHp;

    const r1 = Math.max(0, Math.min(100, (p1.hp / maxHp) * 100));
    const r2 = Math.max(0, Math.min(100, (p2.hp / maxHp) * 100));

    this.p1HpFill.style.width = `${r1}%`;
    this.p2HpFill.style.width = `${r2}%`;
    this.p1HpFill.classList.toggle('low', r1 <= 35);
    this.p2HpFill.classList.toggle('low', r2 <= 35);
    this.p1HpText.textContent = `${Math.ceil(p1.hp)}`;
    this.p2HpText.textContent = `${Math.ceil(p2.hp)}`;

    // Lagging "damage taken" ghost bar
    [r1, r2].forEach((r, i) => {
      const target = r / 100;
      const g = this.ghostRatio[i];
      this.ghostRatio[i] = target >= g ? target : Math.max(target, g - 0.012);
      this.hpGhost[i].style.width = `${this.ghostRatio[i] * 100}%`;
    });

    this.p1Wins.textContent = `${p1.wins}`;
    this.p2Wins.textContent = `${p2.wins}`;

    const s1 = Math.round(Math.hypot(p1.vel.x, p1.vel.y));
    const s2 = Math.round(Math.hypot(p2.vel.x, p2.vel.y));
    this.p1Telemetry.textContent = `Tap: ${p1.currentMoveFreq.toFixed(1)} Hz · Speed: ${s1}`;
    this.p2Telemetry.textContent = `Tap: ${p2.currentMoveFreq.toFixed(1)} Hz · Speed: ${s2}`;

    // Connected controller status badges
    const pads = this.input.getConnectedGamepads();
    const bindings = this.input.getBindings();

    for (const [idx, el] of [
      [0, this.p1PadStatus],
      [1, this.p2PadStatus],
    ] as [PlayerId, HTMLElement][]) {
      const gpIdx = bindings[idx].gamepad.gamepadIndex;
      const connectedPad =
        gpIdx !== null ? pads.find((p) => p.index === gpIdx) : undefined;
      if (connectedPad) {
        el.textContent = `🎮 Pad ${connectedPad.index}`;
        el.classList.add('connected');
      } else {
        el.textContent = '⌨ Keyboard';
        el.classList.remove('connected');
      }
    }

    // Live gamepad debug readout when Controls modal is open
    if (this.controlsModalOpen) {
      if (pads.length === 0) {
        this.gamepadLiveList.innerHTML =
          'No controllers detected yet. Pair Switch Joy-Cons / Pro Controller via Bluetooth or USB, then <strong>press any controller button</strong>.';
      } else {
        this.gamepadLiveList.innerHTML = pads
          .map(
            (p) =>
              `<div class="gamepad-live-item">Pad #${p.index}: ${p.id} — Stick (${p.stick.x.toFixed(
                2
              )}, ${p.stick.y.toFixed(2)}) · Pressed: [${
                p.buttonsPressed.join(', ') || 'none'
              }]</div>`
          )
          .join('');
      }
    }

    // Round Winner Overlay
    if (this.engine.winnerId !== this.lastWinnerShown) {
      this.lastWinnerShown = this.engine.winnerId;
      if (this.engine.winnerId === null) {
        this.roundOverlay.classList.add('hidden');
      } else {
        if (this.engine.winnerId === 'draw') {
          this.winnerTitle.textContent = 'Double KO — Draw!';
          this.winnerTitle.style.color = 'var(--accent)';
        } else if (this.engine.winnerId === 0) {
          this.winnerTitle.textContent = 'Player 1 Wins!';
          this.winnerTitle.style.color = 'var(--p1-color)';
        } else {
          this.winnerTitle.textContent = 'Player 2 Wins!';
          this.winnerTitle.style.color = 'var(--p2-color)';
        }
        this.winnerSubtitle.textContent = `P1 ${p1.wins} – ${p2.wins} P2`;
        this.roundOverlay.classList.remove('hidden');
      }
    }
  }
}

/** Tiny top-down thumbnail of an arena layout, tinted with its theme colors. */
function drawMapPreview(map: ArenaMap): HTMLCanvasElement {
  const theme = themeForArena(map.id);
  const c = document.createElement('canvas');
  const scale = 2;
  c.width = 160 * scale;
  c.height = 120 * scale;
  const g = c.getContext('2d');
  if (!g) return c;
  const k = (160 * scale) / map.width;
  g.scale(k, k * (map.width / map.height) * (120 / 160));

  const bg = g.createLinearGradient(0, 0, map.width, map.height);
  bg.addColorStop(0, theme.floorBase);
  bg.addColorStop(1, theme.floorAlt);
  g.fillStyle = bg;
  g.fillRect(0, 0, map.width, map.height);

  for (const o of map.obstacles) {
    const color =
      o.kind === 'pillar' ? theme.pillarFront : o.kind === 'crate' ? theme.crateFront : theme.wallTop;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(o.x + 8, o.y + 10, o.w, o.h);
    g.fillStyle = color;
    g.fillRect(o.x, o.y, o.w, o.h);
  }

  const colors = ['#ff5964', '#35a7ff'];
  map.spawns.forEach((s, i) => {
    g.fillStyle = colors[i];
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.beginPath();
    g.arc(s.x, s.y, 26, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  });
  return c;
}
