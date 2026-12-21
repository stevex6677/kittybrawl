/**
 * Deterministic PRNG (Mulberry32) used by tournament matches and replays so that
 * GameEngine physics & spawns are 100% reproducible independent of Math.random()
 * calls from renderers, audio, or AI agents.
 */
export type RngFn = () => number;

export function createSeededRng(seed: number): RngFn {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mixes a base seed with a string/number salt into a clean uint32 sub-seed. */
export function deriveSeed(baseSeed: number, salt: string | number): number {
  let h = (baseSeed ^ 0x9e3779b9) >>> 0;
  const str = String(salt);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
