import { clamp } from './filters';
import { GestureControlConfig } from './gestureTypes';

/**
 * Evaluates the linear-gain + cap walking speed model:
 *   move_speed = min(move_gain * step_frequency, move_speed_max)
 */
export function evaluateWalkMoveSpeed(
  stepFrequencyHz: number,
  moveGain: number,
  moveSpeedMax: number
): number {
  const freq = Math.max(0, stepFrequencyHz);
  const gain = Math.max(0, moveGain);
  const maxSpd = Math.max(1, moveSpeedMax);
  return Math.min(gain * freq, maxSpd);
}

export interface LiveWalkSample {
  stepFrequencyHz: number;
  moveSpeed: number;
  tracked: boolean;
}

/**
 * Interactive Debug Lab & Settings curve visualizer for Walking Control:
 *   move_speed = min(move_gain * step_frequency, move_speed_max)
 *
 * - Plots the linear slope (move_gain) from 0 Hz up to the saturation knee (f_cap = move_speed_max / move_gain)
 *   and the horizontal ceiling at move_speed_max.
 * - Shows a real-time glowing operating dot tracking the player's current (step_frequency, move_speed).
 * - Supports dragging directly on the ramp to tune `move_gain` interactively.
 */
export class WalkCurveChart {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private getConfig: () => GestureControlConfig;
  private onChangeGain?: (nextGain: number) => void;
  private dragging = false;

  constructor(
    canvas: HTMLCanvasElement,
    getConfig: () => GestureControlConfig,
    onChangeGain?: (nextGain: number) => void
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for walk curve chart');
    this.ctx = ctx;
    this.getConfig = getConfig;
    this.onChangeGain = onChangeGain;

    if (onChangeGain) {
      this.bindDragEvents();
    }
  }

  private computeMaxPlotHz(cfg: GestureControlConfig): number {
    const gain = Math.max(1, cfg.moveGain);
    const maxSpd = Math.max(10, cfg.moveSpeedMax);
    const capHz = maxSpd / gain;
    return clamp(Math.ceil((capHz + 0.9) * 2) / 2, 3.5, 6.5);
  }

  private bindDragEvents(): void {
    const updateFromPointer = (clientX: number, clientY: number): void => {
      if (!this.onChangeGain) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 10 || rect.height <= 10) return;

      const cfg = this.getConfig();
      const padL = 36;
      const padR = 12;
      const padT = 22;
      const padB = 20;
      const plotW = Math.max(40, rect.width - padL - padR);
      const plotH = Math.max(30, rect.height - padT - padB);

      const maxHz = this.computeMaxPlotHz(cfg);
      const maxSpd = Math.max(10, cfg.moveSpeedMax);

      const normX = clamp((clientX - rect.left - padL) / plotW, 0.08, 0.96);
      const normY = clamp(1 - (clientY - rect.top - padT) / plotH, 0.1, 1.0);

      const freq = normX * maxHz;
      const speed = normY * maxSpd;
      const rawGain = speed / Math.max(0.15, freq);
      const snappedGain = clamp(Math.round(rawGain / 5) * 5, 20, 400);
      this.onChangeGain(snappedGain);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      updateFromPointer(e.clientX, e.clientY);
    });

    const endDrag = (e: PointerEvent): void => {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  public render(liveSample?: LiveWalkSample | null): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(240, Math.floor((rect.width || 320) * dpr));
    const targetH = Math.max(116, Math.floor((rect.height || 136) * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cfg = this.getConfig();

    const padL = 36 * dpr;
    const padR = 12 * dpr;
    const padT = 22 * dpr;
    const padB = 20 * dpr;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const gain = Math.max(1, cfg.moveGain);
    const maxSpd = Math.max(10, cfg.moveSpeedMax);
    const capHz = maxSpd / gain;
    const maxHz = this.computeMaxPlotHz(cfg);

    ctx.save();
    ctx.fillStyle = '#0b0f18';
    ctx.fillRect(0, 0, w, h);

    // Plot area background & grid
    ctx.fillStyle = '#101624';
    ctx.fillRect(padL, padT, plotW, plotH);

    ctx.strokeStyle = 'rgba(51, 65, 92, 0.45)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const gy = padT + plotH * frac;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }
    for (let hz = 1; hz < maxHz; hz += 1) {
      const gx = padL + (hz / maxHz) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }

    // Saturation knee vertical guide at f_cap = move_speed_max / move_gain
    if (capHz <= maxHz) {
      const capX = padL + (capHz / maxHz) * plotW;
      ctx.fillStyle = 'rgba(128, 237, 153, 0.08)';
      ctx.fillRect(capX, padT, padL + plotW - capX, plotH);

      ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.lineWidth = 1.2 * dpr;
      ctx.beginPath();
      ctx.moveTo(capX, padT);
      ctx.lineTo(capX, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Active piecewise-capped linear curve: min(move_gain * freq, move_speed_max)
    ctx.strokeStyle = '#80ed99';
    ctx.lineWidth = 2.4 * dpr;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    if (capHz <= maxHz) {
      const capX = padL + (capHz / maxHz) * plotW;
      ctx.lineTo(capX, padT);
      ctx.lineTo(padL + plotW, padT);
    } else {
      const endSpd = evaluateWalkMoveSpeed(maxHz, gain, maxSpd);
      const endY = padT + plotH * (1 - endSpd / maxSpd);
      ctx.lineTo(padL + plotW, endY);
    }
    ctx.stroke();

    // Draggable slope handle at midpoint of the rising ramp
    if (this.onChangeGain) {
      const handleHz = Math.min(capHz, maxHz) * 0.55;
      const handleSpd = evaluateWalkMoveSpeed(handleHz, gain, maxSpd);
      const hx = padL + (handleHz / maxHz) * plotW;
      const hy = padT + plotH * (1 - handleSpd / maxSpd);
      ctx.fillStyle = '#0b0f18';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.8 * dpr;
      ctx.beginPath();
      ctx.arc(hx, hy, 4.2 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Plot border
    ctx.strokeStyle = '#26334d';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);

    // Live operating point dot when camera is tracking player
    if (liveSample && liveSample.tracked) {
      const clampedHz = clamp(liveSample.stepFrequencyHz, 0, maxHz);
      const spd = evaluateWalkMoveSpeed(liveSample.stepFrequencyHz, gain, maxSpd);
      const lx = padL + (clampedHz / maxHz) * plotW;
      const ly = padT + plotH * (1 - spd / maxSpd);
      const isCapped = gain * liveSample.stepFrequencyHz >= maxSpd && maxSpd > 0;

      ctx.save();
      ctx.strokeStyle = isCapped
        ? 'rgba(255, 209, 102, 0.5)'
        : 'rgba(128, 237, 153, 0.45)';
      ctx.setLineDash([2 * dpr, 2 * dpr]);
      ctx.beginPath();
      ctx.moveTo(lx, padT + plotH);
      ctx.lineTo(lx, ly);
      ctx.lineTo(padL, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isCapped ? '#ffd166' : '#80ed99';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.8 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Axis & Header Telemetry Labels
    const fontSm = Math.max(9, Math.round(9.5 * dpr));
    ctx.font = `700 ${fontSm}px ui-monospace, SFMono-Regular, Menlo, monospace`;

    ctx.fillStyle = '#80ed99';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `min(${Math.round(gain)} × freq, ${Math.round(maxSpd)}) · cap @ ${capHz.toFixed(2)} Hz`,
      6 * dpr,
      4 * dpr
    );

    // Y-axis max & 0 labels
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(maxSpd)}`, padL - 4 * dpr, padT);
    ctx.textBaseline = 'bottom';
    ctx.fillText('0', padL - 4 * dpr, padT + plotH);

    // X-axis frequency labels
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('0 Hz', padL, h - 3 * dpr);

    ctx.textAlign = 'center';
    if (liveSample && liveSample.tracked && liveSample.stepFrequencyHz > 0.01) {
      const spd = Math.round(
        evaluateWalkMoveSpeed(liveSample.stepFrequencyHz, gain, maxSpd)
      );
      const capped = gain * liveSample.stepFrequencyHz >= maxSpd;
      ctx.fillStyle = capped ? '#ffd166' : '#80ed99';
      ctx.fillText(
        `Live: ${liveSample.stepFrequencyHz.toFixed(2)} Hz → ${spd} px/s${capped ? ' (MAX)' : ''}`,
        padL + plotW * 0.5,
        h - 3 * dpr
      );
    } else if (this.onChangeGain) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.8)';
      ctx.fillText('Drag slope to tune move_gain', padL + plotW * 0.5, h - 3 * dpr);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.fillText(`${maxHz.toFixed(1)} Hz`, padL + plotW, h - 3 * dpr);

    ctx.restore();
  }
}
