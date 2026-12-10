/**
 * Cat skills: one signature move per cat, unleashed by holding Special with a full skill meter.
 * Two styles: "planted" skills (Hairball Storm) root the caster for a few seconds; aura skills
 * (Scaredy Pee) run in the background for a while and the cat keeps fighting as usual.
 * Shared timeline data lives here so the engine (gameplay), the 3D rig (body animation) and the
 * VFX (hairball rain) all agree on when things happen.
 */
import { CatBreed, CatSkillKind } from './types';

export const SKILL_METER_MAX = 100;

/** Which cats have a skill. Cats missing here don't fill a meter yet. */
export const BREED_SKILLS: Partial<Record<CatBreed, CatSkillKind>> = {
  milky: 'hairball-storm',
  maki: 'scare-pee',
  maodie: 'hissteria',
};

export const SKILL_NAMES: Record<CatSkillKind, string> = {
  'hairball-storm': 'Hairball Storm',
  'scare-pee': 'Scaredy Pee',
  hissteria: 'Hissteria',
};

/** The camera pulls back to the whole room only for skills that cover the whole room. */
export function skillWantsFullRoomCamera(kind: CatSkillKind | null): boolean {
  return kind === 'hairball-storm';
}

/** Planted skills lock the caster in place (no moving, no knockback, Special cancels them). */
export function isPlantedSkill(kind: CatSkillKind | null): boolean {
  return kind === 'hairball-storm' || kind === 'hissteria';
}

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

/**
 * Maki's Scaredy Pee: a long nervous aura. Every time Maki gets hit while it's up, he jumps out
 * of his fur and pees on the spot; the puddle hurts opponents standing in it until it dries.
 *
 * Pee beat (seconds since the scare, `peeTimer`):
 * 0.00–0.16  startle: hop straight up, fur puffs, tail shoots up like a bottle brush
 * 0.16–0.95  the squat: hind legs fold, tail up and quivering, stream arcs to the puddle
 * 0.95–1.25  sheepish recovery: shake a hind paw, look away
 */
export const SCARE_PEE = {
  startleEnd: 0.16,
  streamStart: 0.14,
  streamEnd: 0.95,
  poseDuration: 1.25,
  /** Puddle grows from nothing to full size over the stream */
  puddleGrowTime: 0.6,
  /** Puddle shrinks away over its last seconds */
  dryTime: 2.2,
  /** Bladder refill: minimum gap between two pees (multi-hit attacks make one puddle) */
  refillTime: 0.7,
  /** Oldest puddle dries early beyond this many per cat */
  maxPuddles: 6,
  /** Puddle center lands this far behind Maki (px) */
  rearOffset: 20,
  /** Opponent counts as "in" a puddle if its center is within radius + this fraction of its body */
  bodyOverlap: 0.5,
  /** Height band (px) above the puddle surface where paws still touch it */
  heightTolerance: 14,
  /** Movement speed multiplier while standing in pee (slippery, soggy paws) */
  soakSlow: 0.85,
  /** Visible "ow, gross" pulse (flash + droplets) every this many seconds in a puddle */
  stingInterval: 0.5,
  /** Activation startle on cast (seconds of the big jump) */
  castStartle: 0.55,
} as const;

/** 0..1 how full a puddle is at age `t` (grows during the stream, shrinks while drying). */
export function peePuddleSize(t: number, duration: number): number {
  const grow = Math.min(1, Math.max(0, (t - SCARE_PEE.streamStart) / SCARE_PEE.puddleGrowTime));
  const growEase = 1 - (1 - grow) * (1 - grow);
  const dry = Math.min(1, Math.max(0, (duration - t) / SCARE_PEE.dryTime));
  return growEase * (0.35 + 0.65 * dry);
}

/**
 * Maodie's Hissteria: one instant, furious hiss. A 120-degree cone in front of him hits every
 * opponent once (damage + shove + flinch) and scrambles their controls for 6 seconds: every
 * direction is reversed (up is down, left is right). Nothing shortens it.
 *
 * Timeline (seconds since the cast, `skillTimer`):
 * 0.00–0.07  puff: fur explodes, back arches, mouth snaps open
 * 0.07       BLAST: the hit lands, the sound wave leaves his mouth
 * 0.07–0.75  the long hiss: head thrust forward, fangs out, trembling with rage
 * 0.75–1.05  unimpressed recovery: mouth shuts, a slow blink, tail flick
 */
export const HISSTERIA = {
  duration: 1.05,
  blastAt: 0.07,
  hissEnd: 0.75,
  /** Full cone width (degrees) */
  coneDeg: 120,
  /** How long the sound wave takes to sweep out to full radius (visual) */
  waveTime: 0.42,
  knockback: 330,
  /** Brief stagger on the victims */
  flinch: 0.35,
  /** Height difference (px) the hiss still reaches (it's sound, so sofas don't stop it) */
  verticalReach: 110,
} as const;

/** 0..1 hiss pose beats for the rig */
export function hissBeats(t: number): { puff: number; open: number; thrust: number; recover: number } {
  const H = HISSTERIA;
  if (t < 0 || t >= H.duration) return { puff: 0, open: 0, thrust: 0, recover: 0 };
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const off = 1 - sm(H.hissEnd, H.duration, t);
  const puff = sm(0, H.blastAt, t) * off;
  const open = sm(0.02, H.blastAt, t) * (1 - sm(H.hissEnd - 0.05, H.hissEnd + 0.12, t));
  // Thrust snaps forward on the blast, then holds a little lower
  const thrust = sm(H.blastAt - 0.03, H.blastAt + 0.05, t) * (0.75 + 0.25 * Math.exp(-(t - H.blastAt) * 8)) *
    (1 - sm(H.hissEnd - 0.05, H.hissEnd + 0.15, t));
  const recover = sm(H.hissEnd, H.hissEnd + 0.1, t) * (1 - sm(H.duration - 0.12, H.duration, t));
  return { puff, open, thrust, recover };
}
