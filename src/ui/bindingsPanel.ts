import { GameEngine } from '../engine';
import { formatGamepadButton, formatKeyCode, InputManager } from '../input/inputManager';
import { KeyboardBindings } from '../types';
import { byId } from './dom';
import { GameSettings } from './gameSettings';
import { PLAYER_COLORS, PLAYER_IDS } from './players';

/** Body of the "Controllers & Key Bindings" modal: pad assignment, stick calibration and rebinding. */
export class BindingsPanel {
  private readonly grid = byId('bindings-grid');
  private readonly capturePrompt = byId('capture-prompt');
  private readonly gamepadLiveList = byId('gamepad-live-list');

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    settings: GameSettings,
    /** Called after any binding change (the How to Play page lists the keys). */
    private readonly onBindingsChanged: () => void
  ) {
    // Brake row is dimmed when brake is disabled
    settings.onChange((change) => {
      if (change === 'layout') this.render();
    });
    byId('btn-reset-bindings').addEventListener('click', () => {
      this.cancelCapture();
      this.input.resetToDefaults();
      this.render();
      this.onBindingsChanged();
    });
  }

  /** Stops any in-progress key/button capture and hides its banner. */
  cancelCapture(): void {
    this.input.cancelCapture();
    this.hideCaptureBanner();
  }

  /** Live readout of connected pads (called every frame while the modal is open). */
  updateLivePads(): void {
    const pads = this.input.getConnectedGamepads();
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

  private showCaptureBanner(msg: string): void {
    this.capturePrompt.textContent = msg;
    this.capturePrompt.classList.remove('hidden');
  }

  private hideCaptureBanner(): void {
    this.capturePrompt.classList.add('hidden');
  }

  render(): void {
    this.grid.innerHTML = '';
    const bindings = this.input.getBindings();
    const pads = this.input.getConnectedGamepads();

    for (const pid of PLAYER_IDS) {
      const pb = bindings[pid];
      const card = document.createElement('div');
      card.className = 'player-bind-card';

      const header = document.createElement('h4');
      header.style.color = PLAYER_COLORS[pid];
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
        this.render();
        this.onBindingsChanged();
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
            // A pad drives one player: unassign it from anyone else who had it
            for (const other of PLAYER_IDS) {
              if (other !== pid && next[other].gamepad.gamepadIndex === cap.gamepadIndex) {
                next[other].gamepad.gamepadIndex = null;
              }
            }
            this.input.updateBindings(next);
            this.render();
            this.onBindingsChanged();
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
          this.render();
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
          this.render();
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

      const brakeDisabled = !this.engine.config.brakeEnabled;
      const actionRows: {
        label: string;
        gpKey:
          | 'move'
          | 'brake'
          | 'dash'
          | 'jump'
          | 'melee'
          | 'dart'
          | 'heal'
          | 'dpadUp'
          | 'dpadDown'
          | 'dpadLeft'
          | 'dpadRight';
        kbKey: keyof KeyboardBindings;
        dimmed?: boolean;
      }[] = [
        { label: 'Move Up', gpKey: 'dpadUp', kbKey: 'up' },
        { label: 'Move Down', gpKey: 'dpadDown', kbKey: 'down' },
        { label: 'Move Left', gpKey: 'dpadLeft', kbKey: 'left' },
        { label: 'Move Right', gpKey: 'dpadRight', kbKey: 'right' },
        { label: 'Jump (Tables, Sofas & Beds)', gpKey: 'jump', kbKey: 'jump' },
        { label: 'Paw Swipe (Melee)', gpKey: 'melee', kbKey: 'melee' },
        { label: 'Dash', gpKey: 'dash', kbKey: 'dash' },
        { label: 'Throw Toy Spring (Ranged)', gpKey: 'dart', kbKey: 'dart' },
        { label: 'Heal / Lick Self (Healing Pack)', gpKey: 'heal', kbKey: 'heal' },
        {
          label: brakeDisabled ? 'Brake (Disabled)' : 'Brake (Tap = Slow)',
          gpKey: 'brake',
          kbKey: 'brake',
          dimmed: brakeDisabled,
        },
      ];

      for (const row of actionRows) {
        const tr = document.createElement('tr');
        if (row.dimmed) tr.style.opacity = '0.5';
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
              this.render();
              this.onBindingsChanged();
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
              this.render();
              this.onBindingsChanged();
            }
          });
        });
        tdKb.appendChild(btnKb);

        tr.append(tdName, tdGp, tdKb);
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      card.appendChild(table);
      this.grid.appendChild(card);
    }
  }
}
