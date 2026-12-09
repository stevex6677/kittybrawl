/**
 * Cat skills: one signature move per cat, unleashed by holding Special with a full skill meter.
 * Shared timeline data lives here so the engine (gameplay), the 3D rig (body animation) and the
 * VFX (hairball rain) all agree on when things happen.
 */
import { CatBreed, CatSkillKind } from './types';

export const SKILL_METER_MAX = 100;

/** Which cats have a skill. Cats missing here don't fill a meter yet. */
export const BREED_SKILLS: Partial<Record<CatBreed, CatSkillKind>> = {
  milky: 'hairball-storm',
};

export const SKILL_NAMES: Record<CatSkillKind, string> = {
  'hairball-storm': 'Hairball Storm',
};

export function skillForBreed(breed: CatBreed): CatSkillKind | null {
  return BREED_SKILLS[breed] ?? null;
}

/**
 * Milky's Hairball Storm timeline (seconds since the cast started).
 *
 * 0.0–0.6  warning: freeze, hunch, gulp (opponents' cue)
 * 0.6–4.2  heaving: 8 heaves, speeding up from 0.55 s to 0.40 s apart; each one launches a
 *          hairball up out of the room and the sky answers with more
 * 4.45     the big one: deepest heave, launches the mega hairball(s)
 * 4.45–5.0 smug recovery: head shake, lip lick
 */
export const HAIRBALL_STORM = {
  duration: 5,
  warnEnd: 0.6,
  megaHeave: 4.45,
  /** Aimed drops start/stop (per opponent) */
  aimedStart: 0.9,
  aimedEnd: 4.2,
  normalRadius: 28,
  megaRadius: 55,
  normalKnockback: 90,
  megaKnockback: 260,
  /** Mega hairball falls this much longer than a regular one */
  megaFallFactor: 1.375,
  /** After a hit, a cat ignores further hairballs for this long */
  immuneTime: 0.3,
  slowTime: 0.5,
  slowFactor: 0.85,
  hatTime: 1.3,
  megaHatTime: 1.7,
  megaStun: 0.35,
  /** Ambient hairballs keep this far from recent impacts */
  ambientSpacing: 75,
  splatDuration: 4,
  /** How long a landed hairball sticks around for its bounce animation */
  landedLinger: 0.6,
  oddityChance: 1 / 40,
  /** Milky shuffles backward this far on every heave (px) */
  heaveShuffle: 3,
} as const;

/** Times of the regular heaves (the mega heave comes after). */
export const HAIRBALL_HEAVE_TIMES: readonly number[] = (() => {
  const times: number[] = [];
  let t = HAIRBALL_STORM.warnEnd;
  while (t < 4.25) {
    times.push(t);
    const u = Math.min(1, (t - HAIRBALL_STORM.warnEnd) / 3.6);
    t += 0.55 - 0.15 * u;
  }
  return times;
})();

/** 0..1 intensity of the random rain at storm time `t` (multiplied by the peak rate). */
export function hairballRainEnvelope(t: number): number {
  if (t < HAIRBALL_STORM.warnEnd) return 0;
  if (t < 1.6) return 0.35 + 0.65 * (t - HAIRBALL_STORM.warnEnd);
  if (t < 3.8) return 1;
  if (t < 4.4) return 1 - ((t - 3.8) / 0.6) * 0.7;
  return 0;
}
