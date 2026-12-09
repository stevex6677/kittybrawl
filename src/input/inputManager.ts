import {
  PlayerBindings,
  PlayerControlFrame,
  PlayerId,
  Vec2,
} from '../types';
import { loadBindings, resetBindings, saveBindings } from '../config';

export type RebindCapture =
  | { source: 'keyboard'; code: string }
  | { source: 'gamepad'; gamepadIndex: number; buttonIndex: number };

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  buttonsPressed: number[];
  stick: Vec2;
}

const STICK_DEADZONE = 0.28;
const BUTTON_PRESS_THRESHOLD = 0.45;

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    Space: 'Space',
    Comma: ',',
    Period: '.',
    Slash: '/',
    Semicolon: ';',
    Quote: "'",
    Enter: 'Enter',
  };
  return map[code] ?? code;
}

export function formatGamepadButton(btn: number | null): string {
  if (btn === null) return 'Unbound';
  const standardNames: Record<number, string> = {
    0: 'Btn 0 (B / Cross)',
    1: 'Btn 1 (A / Circle)',
    2: 'Btn 2 (Y / Square)',
    3: 'Btn 3 (X / Triangle)',
    4: 'Btn 4 (L / SL)',
    5: 'Btn 5 (R / SR)',
    6: 'Btn 6 (ZL / LT)',
    7: 'Btn 7 (ZR / RT)',
    8: 'Btn 8 (- / Select)',
    9: 'Btn 9 (+ / Start)',
    10: 'Btn 10 (L-Stick)',
    11: 'Btn 11 (R-Stick)',
    12: 'D-Up (12)',
    13: 'D-Down (13)',
    14: 'D-Left (14)',
    15: 'D-Right (15)',
  };
  return standardNames[btn] ?? `Btn ${btn}`;
}

export class InputManager {
  private bindings: [PlayerBindings, PlayerBindings];
  private heldKeys = new Set<string>();
  private keyTapCounts = new Map<string, number>();
  private prevGamepadButtons = new Map<number, boolean[]>();

  private captureCallback: ((capture: RebindCapture) => void) | null = null;
  private stickCalibrateCallback:
    | ((gamepadIndex: number, rawStick: Vec2) => void)
    | null = null;

  /**
   * Optional hook for camera/gesture input provider.
   * When set and returning a non-null frame, merges seamlessly with controller/keyboard.
   */
  private externalGestureProvider:
    | ((playerId: PlayerId) => PlayerControlFrame | null)
    | null = null;

  private externalConfirmProvider: (() => boolean) | null = null;

  public inputBlocked = false;

  constructor() {
    this.bindings = loadBindings();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private prevMenuButton = new Map<number, boolean>();

  /** Rising edge of any controller's Start/+ button (toggles the pause menu). */
  public pollMenuPressed(): boolean {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pressed = false;
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const down = this.isButtonPressed(gp.buttons[9]);
      if (down && !this.prevMenuButton.get(gp.index)) pressed = true;
      this.prevMenuButton.set(gp.index, down);
    }
    return pressed;
  }

  public getBindings(): [PlayerBindings, PlayerBindings] {
    return this.bindings;
  }

  public updateBindings(next: [PlayerBindings, PlayerBindings]): void {
    this.bindings = next;
    saveBindings(this.bindings);
  }

  public resetToDefaults(): [PlayerBindings, PlayerBindings] {
    this.bindings = resetBindings();
    return this.bindings;
  }

  public setGestureProvider(
    provider: ((playerId: PlayerId) => PlayerControlFrame | null) | null,
    confirmProvider: (() => boolean) | null = null
  ): void {
    this.externalGestureProvider = provider;
    this.externalConfirmProvider = confirmProvider;
  }

  public startCapture(cb: (capture: RebindCapture) => void): void {
    this.captureCallback = cb;
    this.stickCalibrateCallback = null;
  }

  public startStickUpCalibration(
    cb: (gamepadIndex: number, rawStick: Vec2) => void
  ): void {
    this.stickCalibrateCallback = cb;
    this.captureCallback = null;
  }

  public cancelCapture(): void {
    this.captureCallback = null;
    this.stickCalibrateCallback = null;
  }

  public isCapturing(): boolean {
    return (
      this.captureCallback !== null || this.stickCalibrateCallback !== null
    );
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA')
    ) {
      return;
    }

    if (this.captureCallback) {
      e.preventDefault();
      if (e.code === 'Escape') {
        this.cancelCapture();
        return;
      }
      const cb = this.captureCallback;
      this.captureCallback = null;
      cb({ source: 'keyboard', code: e.code });
      return;
    }

    if (this.inputBlocked) return;

    // Prevent arrow keys / space from scrolling the page
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.heldKeys.add(e.code);

    // IMPORTANT: Ignore OS auto-repeat! Holding a button must NOT count as rapid tapping.
    if (!e.repeat) {
      this.keyTapCounts.set(e.code, (this.keyTapCounts.get(e.code) ?? 0) + 1);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.heldKeys.clear();
    this.keyTapCounts.clear();
  };

  public getConnectedGamepads(): ConnectedGamepadInfo[] {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const list: ConnectedGamepadInfo[] = [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const pressed: number[] = [];
      for (let b = 0; b < gp.buttons.length; b++) {
        if (this.isButtonPressed(gp.buttons[b])) {
          pressed.push(b);
        }
      }
      list.push({
        index: gp.index,
        id: gp.id,
        buttonsPressed: pressed,
        stick: this.readRawStick(gp),
      });
    }
    return list;
  }

  private isButtonPressed(btn: GamepadButton | undefined): boolean {
    if (!btn) return false;
    return btn.pressed || btn.value >= BUTTON_PRESS_THRESHOLD;
  }

  /**
   * Reads primary stick (axes 0,1) or POV hat switch (axis 9 on some single Joy-Cons).
   */
  private readRawStick(gp: Gamepad): Vec2 {
    let x = gp.axes[0] ?? 0;
    let y = gp.axes[1] ?? 0;

    // Fallback to POV hat switch (axis 9) used by some Bluetooth Joy-Con drivers
    if (Math.hypot(x, y) < STICK_DEADZONE && gp.axes.length >= 10) {
      const hat = gp.axes[9];
      // Standard HID hat values sit between -1.0 (N) and +1.0 (NW), neutral > 1.1 or ~0
      if (hat >= -1.05 && hat <= 1.05 && Math.abs(hat) > 0.01) {
        // Convert [-1 .. 7/7] clockwise from North: angle = ((hat + 1) * 3.5) * 45 deg from North
        const octant = Math.round(((hat + 1) * 7) / 2);
        const angleFromNorth = (octant * Math.PI) / 4;
        x = Math.sin(angleFromNorth);
        y = -Math.cos(angleFromNorth);
      }
    }

    return { x, y };
  }

  /**
   * Polls both players' control frames and clears per-frame tap counters.
   */
  public pollFrames(): [PlayerControlFrame, PlayerControlFrame] {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];

    // Handle active gamepad capture or stick calibration first
    if (this.captureCallback || this.stickCalibrateCallback) {
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        const prev = this.prevGamepadButtons.get(gp.index) ?? [];

        if (this.captureCallback) {
          for (let b = 0; b < gp.buttons.length; b++) {
            const now = this.isButtonPressed(gp.buttons[b]);
            if (now && !prev[b]) {
              const cb = this.captureCallback;
              this.captureCallback = null;
              this.updatePrevGamepadState(pads);
              this.keyTapCounts.clear();
              cb({ source: 'gamepad', gamepadIndex: gp.index, buttonIndex: b });
              return [this.emptyFrame(), this.emptyFrame()];
            }
          }
        }

        if (this.stickCalibrateCallback) {
          const stick = this.readRawStick(gp);
          if (Math.hypot(stick.x, stick.y) > 0.65) {
            const cb = this.stickCalibrateCallback;
            this.stickCalibrateCallback = null;
            this.updatePrevGamepadState(pads);
            this.keyTapCounts.clear();
            cb(gp.index, stick);
            return [this.emptyFrame(), this.emptyFrame()];
          }
        }
      }
    }

    if (this.inputBlocked) {
      this.updatePrevGamepadState(pads);
      this.keyTapCounts.clear();
      return [this.emptyFrame(), this.emptyFrame()];
    }

    const frame0 = this.buildPlayerFrame(0, pads);
    const frame1 = this.buildPlayerFrame(1, pads);

    this.updatePrevGamepadState(pads);
    this.keyTapCounts.clear();

    return [frame0, frame1];
  }

  public pollAnyConfirmPressed(): boolean {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const prev = this.prevGamepadButtons.get(gp.index) ?? [];
      // Start/+ (9) or face buttons 0/1
      for (const b of [0, 1, 9]) {
        if (this.isButtonPressed(gp.buttons[b]) && !prev[b]) {
          return true;
        }
      }
    }
    if (this.externalConfirmProvider && this.externalConfirmProvider()) {
      return true;
    }
    return (this.keyTapCounts.get('Space') ?? 0) > 0 || (this.keyTapCounts.get('Enter') ?? 0) > 0;
  }

  private updatePrevGamepadState(pads: readonly (Gamepad | null)[]): void {
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (!gp || !gp.connected) continue;
      const next: boolean[] = new Array(gp.buttons.length);
      for (let b = 0; b < gp.buttons.length; b++) {
        next[b] = this.isButtonPressed(gp.buttons[b]);
      }
      this.prevGamepadButtons.set(gp.index, next);
    }
  }

  private buildPlayerFrame(
    playerId: PlayerId,
    pads: readonly (Gamepad | null)[]
  ): PlayerControlFrame {
    const gestureFrame = this.externalGestureProvider
      ? this.externalGestureProvider(playerId)
      : null;

    const bind = this.bindings[playerId];
    const kb = bind.keyboard;
    const gpBind = bind.gamepad;

    let aimX = 0;
    let aimY = 0;

    // 1. Keyboard directional movement & facing (supports 8-way diagonals, e.g. Up+Right = NE)
    if (this.heldKeys.has(kb.left)) aimX -= 1;
    if (this.heldKeys.has(kb.right)) aimX += 1;
    if (this.heldKeys.has(kb.up)) aimY -= 1;
    if (this.heldKeys.has(kb.down)) aimY += 1;

    let moveTaps = this.keyTapCounts.get(kb.move) ?? 0;
    let brakeTaps = this.keyTapCounts.get(kb.brake) ?? 0;
    let dashPressed = (this.keyTapCounts.get(kb.dash) ?? 0) > 0;
    let jumpPressed = (this.keyTapCounts.get(kb.jump) ?? 0) > 0;
    let meleePressed = (this.keyTapCounts.get(kb.melee) ?? 0) > 0;
    let meleeHeld = this.heldKeys.has(kb.melee);
    let dartPressed = (this.keyTapCounts.get(kb.dart) ?? 0) > 0;
    let dartHeld = this.heldKeys.has(kb.dart);

    // 2. Gamepad input
    const gp =
      gpBind.gamepadIndex !== null ? pads[gpBind.gamepadIndex] ?? null : null;
    if (gp && gp.connected) {
      const prev = this.prevGamepadButtons.get(gp.index) ?? [];

      // Check analog stick first
      const rawStick = this.readRawStick(gp);
      const stickMag = Math.hypot(rawStick.x, rawStick.y);
      if (stickMag >= STICK_DEADZONE) {
        const cos = Math.cos(gpBind.stickRotationRad);
        const sin = Math.sin(gpBind.stickRotationRad);
        aimX = rawStick.x * cos - rawStick.y * sin;
        aimY = rawStick.x * sin + rawStick.y * cos;
      } else {
        // Check D-Pad buttons
        let dx = 0;
        let dy = 0;
        if (gpBind.dpadLeft !== null && this.isButtonPressed(gp.buttons[gpBind.dpadLeft])) dx -= 1;
        if (gpBind.dpadRight !== null && this.isButtonPressed(gp.buttons[gpBind.dpadRight])) dx += 1;
        if (gpBind.dpadUp !== null && this.isButtonPressed(gp.buttons[gpBind.dpadUp])) dy -= 1;
        if (gpBind.dpadDown !== null && this.isButtonPressed(gp.buttons[gpBind.dpadDown])) dy += 1;
        if (dx !== 0 || dy !== 0) {
          aimX = dx;
          aimY = dy;
        }
      }

      const justPressed = (btnIdx: number): boolean => {
        if (btnIdx < 0 || btnIdx >= gp.buttons.length) return false;
        return this.isButtonPressed(gp.buttons[btnIdx]) && !prev[btnIdx];
      };

      if (justPressed(gpBind.move)) moveTaps += 1;
      if (justPressed(gpBind.brake)) brakeTaps += 1;
      if (justPressed(gpBind.dash)) dashPressed = true;
      if (justPressed(gpBind.jump)) jumpPressed = true;
      if (justPressed(gpBind.melee)) meleePressed = true;
      if (
        gpBind.melee >= 0 &&
        gpBind.melee < gp.buttons.length &&
        this.isButtonPressed(gp.buttons[gpBind.melee])
      ) {
        meleeHeld = true;
      }
      if (justPressed(gpBind.dart)) dartPressed = true;
      if (
        gpBind.dart >= 0 &&
        gpBind.dart < gp.buttons.length &&
        this.isButtonPressed(gp.buttons[gpBind.dart])
      ) {
        dartHeld = true;
      }
    }

    const aimMag = Math.hypot(aimX, aimY);
    const kbGpAim: Vec2 | null =
      aimMag > 0.01 ? { x: aimX / aimMag, y: aimY / aimMag } : null;

    if (!gestureFrame) {
      return {
        aimVector: kbGpAim,
        directMoveVector: kbGpAim,
        moveTaps,
        brakeTaps,
        dashPressed,
        jumpPressed,
        meleePressed,
        meleeHeld,
        dartPressed,
        dartHeld,
      };
    }

    return {
      aimVector: kbGpAim ?? gestureFrame.aimVector,
      directMoveVector: kbGpAim ?? undefined,
      angularVelocity: kbGpAim ? undefined : gestureFrame.angularVelocity,
      moveTaps: moveTaps + gestureFrame.moveTaps,
      gestureMoveSpeed: gestureFrame.gestureMoveSpeed,
      gestureStepFrequency: gestureFrame.gestureStepFrequency,
      gestureSpeedRatio: gestureFrame.gestureSpeedRatio,
      brakeTaps: brakeTaps + gestureFrame.brakeTaps,
      gestureBrakeRatio: gestureFrame.gestureBrakeRatio,
      dashPressed: dashPressed || gestureFrame.dashPressed,
      jumpPressed: jumpPressed || gestureFrame.jumpPressed,
      meleePressed: meleePressed || gestureFrame.meleePressed,
      meleeHeld: meleeHeld || Boolean(gestureFrame.meleeHeld),
      dartPressed: dartPressed || gestureFrame.dartPressed,
      dartHeld: dartHeld || Boolean(gestureFrame.dartHeld),
    };
  }

  private emptyFrame(): PlayerControlFrame {
    return {
      aimVector: null,
      directMoveVector: null,
      moveTaps: 0,
      brakeTaps: 0,
      dashPressed: false,
      jumpPressed: false,
      meleePressed: false,
      meleeHeld: false,
      dartPressed: false,
      dartHeld: false,
    };
  }
}
