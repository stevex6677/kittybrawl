import { PosePoint } from './gestureTypes';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function inverseLerp(a: number, b: number, v: number): number {
  if (Math.abs(b - a) < 1e-6) return 0;
  return clamp((v - a) / (b - a), 0, 1);
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes interior joint angle at vertex B (A - B - C) in degrees [0..180] in 3D space.
 */
export function jointAngle3DDeg(a: PosePoint, b: PosePoint, c: PosePoint): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const uz = a.z - b.z;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const vz = c.z - b.z;

  const magU = Math.hypot(ux, uy, uz);
  const magV = Math.hypot(vx, vy, vz);
  if (magU < 1e-5 || magV < 1e-5) return 180;

  const cos = clamp((ux * vx + uy * vy + uz * vz) / (magU * magV), -1, 1);
  return radToDeg(Math.acos(cos));
}

/**
 * Computes interior joint angle at vertex B (A - B - C) in degrees [0..180] in 2D space.
 */
export function jointAngle2DDeg(a: PosePoint, b: PosePoint, c: PosePoint): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;

  const magU = Math.hypot(ux, uy);
  const magV = Math.hypot(vx, vy);
  if (magU < 1e-5 || magV < 1e-5) return 180;

  const cos = clamp((ux * vx + uy * vy) / (magU * magV), -1, 1);
  return radToDeg(Math.acos(cos));
}

/**
 * 1-Euro Filter (Casiez et al., CHI 2012):
 * Eliminates pose jitter at rest while preserving crisp high-speed motion with minimal lag.
 */
export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;

  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev: number | null = null;

  constructor(minCutoff = 1.6, beta = 0.3, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  public filter(x: number, timestampSec: number): number {
    if (this.xPrev === null || this.tPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = timestampSec;
      return x;
    }

    const dt = timestampSec - this.tPrev;
    if (dt <= 1e-5) {
      return this.xPrev;
    }
    this.tPrev = timestampSec;

    // Reset smoothly if tracking dropped for a long gap
    if (dt > 0.6) {
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }

    const dx = (x - this.xPrev) / dt;
    const edx = this.dxPrev + this.alpha(this.dCutoff, dt) * (dx - this.dxPrev);
    this.dxPrev = edx;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const xHat = this.xPrev + this.alpha(cutoff, dt) * (x - this.xPrev);
    this.xPrev = xHat;
    return xHat;
  }
}

export class Point3DFilter {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;
  private fz: OneEuroFilter;

  constructor(minCutoff = 1.7, beta = 0.35) {
    this.fx = new OneEuroFilter(minCutoff, beta);
    this.fy = new OneEuroFilter(minCutoff, beta);
    this.fz = new OneEuroFilter(minCutoff * 0.85, beta * 0.7);
  }

  public reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }

  public filter(pt: PosePoint, tSec: number): PosePoint {
    return {
      x: this.fx.filter(pt.x, tSec),
      y: this.fy.filter(pt.y, tSec),
      z: this.fz.filter(pt.z, tSec),
      visibility: pt.visibility,
    };
  }
}
