import { ArenaMap, RectObstacle } from '../types';

/**
 * 2.5D "three-quarter" camera.
 *
 * World space is the gameplay plane (x right, y down/south) plus a height axis z.
 * Projected space: px = x - z * SKEW, py = y * TILT - z. The camera looks down at the arena
 * from the south, so floors are foreshortened and the south faces of solid
 * objects become visible "front" faces.
 */
export const TILT = 0.72;

/**
 * Horizontal camera offset. The camera sits slightly to the right of the arena,
 * so anything raised by z is drawn shifted left by z * SKEW. That reveals the
 * east side faces of solid objects and makes them read as real 3D blocks.
 * Projected space: px = x - z * SKEW, py = y * TILT - z.
 */
export const SKEW = 0.42;

/** Extra projected space above the north wall for the backdrop (roof tops, bamboo, sky). */
const TOP_EXTRA = 82;
const BOTTOM_EXTRA = 16;
const SIDE_EXTRA = 14;

export interface View {
  /** Pixels per projected unit */
  s: number;
  /** Pixel offset of projected origin */
  ox: number;
  oy: number;
  cw: number;
  ch: number;
  /** Visible projected-space rectangle */
  px0: number;
  py0: number;
  px1: number;
  py1: number;
}

export function computeView(cw: number, ch: number, arena: ArenaMap): View {
  // The north wall's top leans left by up to ~34 * SKEW units
  const x0 = -SIDE_EXTRA - 15;
  const x1 = arena.width + SIDE_EXTRA;
  const y0 = -TOP_EXTRA;
  const y1 = arena.height * TILT + BOTTOM_EXTRA;
  const s = Math.min(cw / (x1 - x0), ch / (y1 - y0));
  const ox = (cw - (x1 - x0) * s) * 0.5 - x0 * s;
  const oy = (ch - (y1 - y0) * s) * 0.5 - y0 * s;
  return {
    s,
    ox,
    oy,
    cw,
    ch,
    px0: -ox / s,
    py0: -oy / s,
    px1: (cw - ox) / s,
    py1: (ch - oy) / s,
  };
}

export type ObstacleRole = 'north' | 'south' | 'side' | 'inner';

export function obstacleRole(obs: RectObstacle, arena: ArenaMap): ObstacleRole {
  if (obs.kind === 'wall' && obs.w >= arena.width - 1) {
    return obs.y <= 0 ? 'north' : 'south';
  }
  if (obs.kind === 'wall' && obs.h >= arena.height - 1) return 'side';
  return 'inner';
}

/** Visual extrusion height (world units) of a solid obstacle. */
export function obstacleHeight(obs: RectObstacle, arena: ArenaMap): number {
  switch (obstacleRole(obs, arena)) {
    case 'north':
      return 34;
    case 'south':
      return 10;
    case 'side':
      return 20;
    default:
      if (obs.kind === 'pillar') return 34;
      if (obs.kind === 'crate') return 20;
      return 22;
  }
}

/** Deterministic PRNG so static art looks identical on every rebuild. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Mix two #rrggbb colors. */
export function mixColor(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

/** Brighten (amt > 0) or darken (amt < 0) a #rrggbb color. */
export function shade(hex: string, amt: number): string {
  return amt >= 0 ? mixColor(hex, '#ffffff', amt) : mixColor(hex, '#000000', -amt);
}

export function hexToRgb(hex: string): string {
  const p = parseHex(hex);
  return `${p[0]},${p[1]},${p[2]}`;
}

function parseHex(hex: string): [number, number, number] {
  if (hex.startsWith('rgb')) {
    const m = hex.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0'];
    return [Number(m[0]), Number(m[1]), Number(m[2])];
  }
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
