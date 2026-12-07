import { clamp, radToDeg } from './filters';
import { GestureControlConfig } from './gestureTypes';

/**
 * Evaluates the FPV-style exponential rate curve for Rotate 2 (Steering Wheel Hands):
 *   x = clamp((|angle| - deadzone) / (maxAngle - deadzone), 0, 1)
 *   f(x) = (1 - expo) * x + expo * x^power
 *
 * Properties:
 * - Very small deadzone around 0°
 * - Low slope (gain = 1 - expo) at small angles for fine dart aiming
 * - Steep slope (gain = (1 - expo) + expo * power) at large angles for rapid turns
 * - Exact endpoints: f(0) = 0, f(1) = 1.0 (maps to wheelMaxSpeedRad)
 */
export function evaluateWheelNormalizedCurve(
  absAngleDeg: number,
  deadzoneDeg: number,
  maxAngleDeg: number,
  expo: number,
  power: number
): number {
  const dz = clamp(deadzoneDeg, 0, 25);
  const maxA = Math.max(dz + 5, maxAngleDeg);
  if (absAngleDeg <= dz) return 0;

  const x = clamp((absAngleDeg - dz) / (maxA - dz), 0, 1);
  const e = clamp(expo, 0, 1);
  const p = clamp(power, 1.2, 6.0);
  return clamp((1 - e) * x + e * Math.pow(x, p), 0, 1);
}

export function evaluateWheelAngularVelocity(
  wheelAngleDeg: number,
  cfg: GestureControlConfig
): number {
  const maxSpeed = Math.max(0.5, cfg.wheelMaxSpeedRad);
  const ratio = evaluateWheelNormalizedCurve(
    Math.abs(wheelAngleDeg),
    cfg.wheelDeadzoneDeg,
    cfg.wheelMaxAngleDeg,
    cfg.wheelExpo,
    cfg.wheelCurvePower
  );
  if (ratio <= 0) return 0;
  return Math.sign(wheelAngleDeg) * ratio * maxSpeed;
}

export function computeWheelCurveGains(cfg: GestureControlConfig): {
  lowAngleGainMultiplier: number;
  highAngleGainMultiplier: number;
} {
  const e = clamp(cfg.wheelExpo, 0, 1);
  const p = clamp(cfg.wheelCurvePower, 1.2, 6.0);
  return {
    lowAngleGainMultiplier: 1 - e,
    highAngleGainMultiplier: 1 - e + e * p,
  };
}

export interface LiveWheelSample {
  angleDeg: number;
  angularVelocityRad: number;
  engaged: boolean;
}

/**
 * Interactive Betaflight / FPV-style Throttle & Rate Curve Canvas Editor:
 * - Visualizes deadzone, linear reference diagonal, and live exponential curve
 * - Shows a real-time glowing operating dot tracking the player's current hand wheel angle
 * - Supports click-and-drag directly on the curve to bend `wheelExpo` interactively
 */
export class WheelCurveChart {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private getConfig: () => GestureControlConfig;
  private onChangeExpo?: (nextExpo: number) => void;
  private dragging = false;

  constructor(
    canvas: HTMLCanvasElement,
    getConfig: () => GestureControlConfig,
    onChangeExpo?: (nextExpo: number) => void
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for wheel curve chart');
    this.ctx = ctx;
    this.getConfig = getConfig;
    this.onChangeExpo = onChangeExpo;

    if (onChangeExpo) {
      this.bindDragEvents();
    }
  }

  private bindDragEvents(): void {
    const updateFromPointer = (clientX: number, clientY: number): void => {
      if (!this.onChangeExpo) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 10 || rect.height <= 10) return;

      const cfg = this.getConfig();
      const padL = 32;
      const padR = 12;
      const padT = 22;
      const padB = 20;
      const plotW = Math.max(40, rect.width - padL - padR);
      const plotH = Math.max(30, rect.height - padT - padB);

      const maxA = Math.max(cfg.wheelDeadzoneDeg + 5, cfg.wheelMaxAngleDeg);
      const dzFrac = clamp(cfg.wheelDeadzoneDeg / maxA, 0, 0.5);

      const normPlotX = clamp((clientX - rect.left - padL) / plotW, 0, 1);
      const yTarget = clamp(1 - (clientY - rect.top - padT) / plotH, 0, 1);

      // Map normPlotX past deadzone into normalized post-deadzone x in (0.12 .. 0.90)
      const x = clamp((normPlotX - dzFrac) / Math.max(0.1, 1 - dzFrac), 0.14, 0.88);
      const p = clamp(cfg.wheelCurvePower, 1.2, 6.0);
      const denom = x - Math.pow(x, p);
      if (denom > 1e-4) {
        const solvedExpo = clamp((x - yTarget) / denom, 0, 1);
        this.onChangeExpo(Number(solvedExpo.toFixed(2)));
      }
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

  public render(liveSample?: LiveWheelSample | null): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(240, Math.floor((rect.width || 320) * dpr));
    const targetH = Math.max(120, Math.floor((rect.height || 144) * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cfg = this.getConfig();

    const padL = 32 * dpr;
    const padR = 12 * dpr;
    const padT = 22 * dpr;
    const padB = 20 * dpr;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const dz = clamp(cfg.wheelDeadzoneDeg, 0, 25);
    const maxA = Math.max(dz + 5, cfg.wheelMaxAngleDeg);
    const maxSpd = Math.max(0.5, cfg.wheelMaxSpeedRad);
    const maxSpdDeg = Math.round(radToDeg(maxSpd));
    const gains = computeWheelCurveGains(cfg);

    ctx.save();
    ctx.fillStyle = '#0b0f18';
    ctx.fillRect(0, 0, w, h);

    // Plot area background & grid
    ctx.fillStyle = '#101624';
    ctx.fillRect(padL, padT, plotW, plotH);

    ctx.strokeStyle = 'rgba(51, 65, 92, 0.45)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      const gx = padL + plotW * frac;
      const gy = padT + plotH * frac;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Shaded deadzone band on left [0 .. dz]
    const dzPx = (dz / maxA) * plotW;
    if (dzPx > 0.5) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.12)';
      ctx.fillRect(padL, padT, dzPx, plotH);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(padL + dzPx, padT);
      ctx.lineTo(padL + dzPx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Linear reference diagonal (from deadzone edge to top-right max)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    ctx.moveTo(padL + dzPx, padT + plotH);
    ctx.lineTo(padL + plotW, padT);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active FPV Exponential Rate Curve
    ctx.strokeStyle = '#4cc9f0';
    ctx.lineWidth = 2.4 * dpr;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * maxA;
      const normY = evaluateWheelNormalizedCurve(
        ang,
        dz,
        maxA,
        cfg.wheelExpo,
        cfg.wheelCurvePower
      );
      const px = padL + (ang / maxA) * plotW;
      const py = padT + plotH * (1 - normY);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Mid-curve draggable handle pill at x = 0.5 post-deadzone
    if (this.onChangeExpo) {
      const midAng = dz + 0.5 * (maxA - dz);
      const midY = evaluateWheelNormalizedCurve(
        midAng,
        dz,
        maxA,
        cfg.wheelExpo,
        cfg.wheelCurvePower
      );
      const hx = padL + (midAng / maxA) * plotW;
      const hy = padT + plotH * (1 - midY);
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

    // Live operating point dot when camera is tracking hands
    if (liveSample) {
      const absAng = Math.min(maxA, Math.abs(liveSample.angleDeg));
      const normY = evaluateWheelNormalizedCurve(
        absAng,
        dz,
        maxA,
        cfg.wheelExpo,
        cfg.wheelCurvePower
      );
      const lx = padL + (absAng / maxA) * plotW;
      const ly = padT + plotH * (1 - normY);

      ctx.save();
      ctx.strokeStyle = liveSample.engaged
        ? 'rgba(128, 237, 153, 0.45)'
        : 'rgba(148, 163, 184, 0.28)';
      ctx.setLineDash([2 * dpr, 2 * dpr]);
      ctx.beginPath();
      ctx.moveTo(lx, padT + plotH);
      ctx.lineTo(lx, ly);
      ctx.lineTo(padL, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = liveSample.engaged ? '#80ed99' : '#64748b';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.8 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Axis & Header Telemetry Labels
    const fontSm = Math.max(9, Math.round(9.5 * dpr));
    ctx.font = `700 ${fontSm}px ui-monospace, SFMono-Regular, Menlo, monospace`;

    // Top header stats
    ctx.fillStyle = '#4cc9f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      `FPV EXPO ${Math.round(cfg.wheelExpo * 100)}% (p=${cfg.wheelCurvePower.toFixed(1)}) · LowGain ${gains.lowAngleGainMultiplier.toFixed(2)}x → HighGain ${gains.highAngleGainMultiplier.toFixed(2)}x`,
      6 * dpr,
      4 * dpr
    );

    // Y-axis max & 0 labels
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`${maxSpd.toFixed(1)}`, padL - 4 * dpr, padT);
    ctx.textBaseline = 'bottom';
    ctx.fillText('0', padL - 4 * dpr, padT + plotH);

    // X-axis angle labels
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(dz > 0 ? `0° (dz ${dz.toFixed(1)}°)` : '0°', padL, h - 3 * dpr);

    ctx.textAlign = 'center';
    if (liveSample && liveSample.engaged) {
      ctx.fillStyle = '#80ed99';
      const liveDegPerSec = Math.round(radToDeg(Math.abs(liveSample.angularVelocityRad)));
      ctx.fillText(
        `Live: ${Math.abs(liveSample.angleDeg).toFixed(1)}° → ${liveDegPerSec}°/s`,
        padL + plotW * 0.5,
        h - 3 * dpr
      );
    } else if (this.onChangeExpo) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.8)';
      ctx.fillText('Drag curve to shape Expo', padL + plotW * 0.5, h - 3 * dpr);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(maxA)}° (${maxSpdDeg}°/s)`, padL + plotW, h - 3 * dpr);

    ctx.restore();
  }
}
