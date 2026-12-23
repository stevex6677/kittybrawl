/**
 * Cat skills: one signature move per cat, unleashed by holding Jump with a full skill meter.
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
  mocha: 'scratcher-rampage',
  hana: 'laser-pointer',
  coco: 'bunny-kick',
  pico: 'zoomies-yowl',
  didi: 'space-heater',
  yolo: 'shadow-clones',
  momo: 'roomba-ride',
};

export const SKILL_NAMES: Record<CatSkillKind, string> = {
  'hairball-storm': 'Hairball Storm',
  'scare-pee': 'Scaredy Pee',
  hissteria: 'Hissteria',
  'scratcher-rampage': 'Scratcher Rampage',
  'laser-pointer': 'Laser Pointer',
  'bunny-kick': 'Bunny Kick',
  'zoomies-yowl': 'Zoomies Yowl',
  'space-heater': 'Space Heater',
  'shadow-clones': 'Shadow Clones',
  'roomba-ride': 'Vacuum Ride',
};

/** The camera pulls back to the whole room only for skills that cover the whole room. */
export function skillWantsFullRoomCamera(kind: CatSkillKind | null): boolean {
  return kind === 'hairball-storm';
}

/** Planted skills lock the caster in place (no moving, no knockback; long channels like Hairball Storm can be Jump-cancelled). */
export function isPlantedSkill(kind: CatSkillKind | null): boolean {
  return (
    kind === 'hairball-storm' ||
    kind === 'hissteria' ||
    kind === 'zoomies-yowl' ||
    kind === 'space-heater'
  );
}

/**
 * Whether a cat is locked in place right now. Planted skills are for their whole length; the
 * Scratcher Rampage only while Mocha stands up and grows, and during the finale slam.
 */
export function isPlantedNow(p: { skillActive: CatSkillKind | null; skillTimer: number; skillDuration: number }): boolean {
  if (p.skillActive === 'scratcher-rampage') {
    return p.skillTimer < SCRATCHER_RAMPAGE.riseEnd || p.skillTimer >= p.skillDuration - SCRATCHER_RAMPAGE.finaleLen;
  }
  if (p.skillActive === 'laser-pointer') return true;
  if (p.skillActive === 'bunny-kick') return true;
  if (p.skillActive === 'roomba-ride') return p.skillTimer < ROOMBA_RIDE.mountEnd;
  return isPlantedSkill(p.skillActive);
}

/**
 * Whether an active skill makes a cat immune to Hana's Laser Pointer.
 * Planted/committed action casts and Mocha's giant Scratcher Rampage stay immune;
 * long passive/aura/mobile states (Maki's Scaredy Pee, Yolo's Shadow Clones,
 * Momo's cruising Vacuum Ride) can still be hooked by the red dot.
 */
export function isSkillImmuneToLaser(p: {
  skillActive: CatSkillKind | null;
  skillTimer: number;
  skillDuration: number;
}): boolean {
  if (!p.skillActive) return false;
  return isPlantedNow(p) || p.skillActive === 'scratcher-rampage';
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
  normalRadius: 38,
  megaRadius: 70,
  /** Incoming damage multiplier while Milky is planted casting Hairball Storm */
  damageTakenScale: 0.7,
  /** Maximum number of random living enemies targeted per aimed drop wave (and mega heave) */
  maxAimedTargets: 3,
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
  puddleGrowTime: 0.35,
  /** Puddle shrinks away over its last seconds */
  dryTime: 2,
  /** Bladder refill: minimum gap between two pees (multi-hit attacks make one puddle) */
  refillTime: 0.7,
  /** Puddle center offset behind Maki (px); 0 = centered directly beneath Maki */
  rearOffset: 0,
  /** Opponent counts as "in" a puddle if its center is within radius + this fraction of its body */
  bodyOverlap: 0.5,
  /** Height band (px) above the puddle surface where paws still touch it */
  heightTolerance: 14,
  /** Movement speed multiplier while standing in pee (30% slow: slippery, soggy paws) */
  soakSlow: 0.7,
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
 * 0.07–0.28  the furious hiss: head thrust forward, fangs out, trembling with rage
 * 0.28–0.40  snappy recovery: mouth shuts, tail flick, straight back into combat
 */
export const HISSTERIA = {
  duration: 0.4,
  blastAt: 0.07,
  hissEnd: 0.28,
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
  const open = sm(0.02, H.blastAt, t) * (1 - sm(H.hissEnd - 0.03, H.hissEnd + 0.06, t));
  // Thrust snaps forward on the blast, then holds a little lower
  const thrust = sm(H.blastAt - 0.03, H.blastAt + 0.04, t) * (0.75 + 0.25 * Math.exp(-(t - H.blastAt) * 12)) *
    (1 - sm(H.hissEnd - 0.03, H.hissEnd + 0.07, t));
  const recover = sm(H.hissEnd, H.hissEnd + 0.05, t) * (1 - sm(H.duration - 0.05, H.duration, t));
  return { puff, open, thrust, recover };
}

/**
 * Mocha's Scratcher Rampage: the gentle giant stands up on his hind legs, grows huge and pulls a
 * cardboard scratcher out from behind his back. While giant he waddles around upright and every
 * Paw swipe is a big two-handed scratcher swing (longer reach, wider arc, huge knockback).
 * He can jump between surfaces and barely gets pushed around. The automatic finale waits for
 * touchdown, snaps the scratcher in half on impact, then shrinks him back down.
 *
 * Timeline (seconds since the cast, `skillTimer`; the finale is relative to `skillDuration`):
 * 0.00–0.45  rear up onto the hind legs (planted)
 * 0.25–0.80  GROW, with a little overshoot wobble; roar at 0.35
 * 0.50–0.95  reach behind the back and pull out the scratcher, rest it on the shoulder
 * 0.95–end-1.35  rampage: upright waddle, scratcher swings
 * finale (1.35 s, planted):
 *   0.00–0.40  heave it overhead
 *   0.42       SLAM: shockwave on the floor, scratcher snaps in half
 *   0.42–0.80  hold the impact pose, staring at the broken stub
 *   0.80–1.20  shrink back down onto all fours
 */
export const SCRATCHER_RAMPAGE = {
  riseEnd: 0.95,
  finaleLen: 1.35,
  slamAt: 0.42,
  slamWindup: 0.05,
  roarAt: 0.35,
  /** Visual size multiplier at full giant */
  growScale: 1.55,
  /** Hitbox radius multiplier at full giant */
  radiusScale: 1.3,
  /** Scratcher swing vs. normal claw swipe */
  swingRange: 145,
  swingAngle: 160,
  swingKnockback: 640,
  swingHitstun: 0.3,
  swingCooldownScale: 1.35,
  /** Upright giant stride keeps full normal walk speed (no slow penalty during Rampage) */
  walkSpeedScale: 1.0,
  /** Fraction of incoming knockback a giant Mocha still takes */
  knockbackTaken: 0.3,
  slamKnockback: 560,
  slamStun: 0.55,
  /** Cats this far above the floor under them (mid-jump) leap over the shockwave */
  slamDodgeHeight: 26,
  /** Visual shockwave length */
  slamWaveTime: 0.55,
} as const;

/** How much taller than usual a cat stands right now (giant + upright Mocha), for overhead UI */
export function overheadHeightScale(p: { skillActive: CatSkillKind | null; skillTimer: number; skillDuration: number }): number {
  if (p.skillActive === 'laser-pointer') {
    // Sitting up on her haunches: a little taller than her usual sit
    return 1 + 0.12 * laserBeats(p.skillTimer, p.skillDuration).sit;
  }
  if (p.skillActive === 'roomba-ride') {
    return 1 + 0.14 * roombaBeats(p.skillTimer, p.skillDuration).mounted;
  }
  if (p.skillActive !== 'scratcher-rampage') return 1;
  const b = rampageBeats(p.skillTimer, p.skillDuration);
  return (1 + (SCRATCHER_RAMPAGE.growScale - 1) * b.grow) * (1 + 0.45 * b.stand);
}

/** 0..1 rig beats of the Scratcher Rampage */
export interface RampageBeats {
  /** Standing upright on the hind legs */
  stand: number;
  /** Giant growth (1 = full `growScale`); briefly overshoots past 1 */
  grow: number;
  /** Reaching behind the back to pull the scratcher out (peaks mid-draw) */
  draw: number;
  /** Scratcher visible in the paws */
  hold: number;
  /** Finale: scratcher heaved overhead */
  raise: number;
  /** Finale: impact pose (snaps in on the slam, holds, then releases) */
  slam: number;
  /** Seconds since the slam (< 0 before it) */
  sinceSlam: number;
  /** Finale: scratcher already snapped in half */
  broken: boolean;
  /** 0..1 mouth wide open (the roar while growing, the yell on the slam) */
  roar: number;
}

export function rampageBeats(t: number, duration: number): RampageBeats {
  const R = SCRATCHER_RAMPAGE;
  const none: RampageBeats = {
    stand: 0, grow: 0, draw: 0, hold: 0, raise: 0, slam: 0, sinceSlam: -1, broken: false, roar: 0,
  };
  if (t < 0 || t >= duration) return none;
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const f = t - (duration - R.finaleLen);
  // Growth: ease in, overshoot to ~1.08, settle
  const g = sm(0.25, 0.7, t);
  const wobble = t > 0.6 && t < 1.0 ? Math.sin(((t - 0.6) / 0.4) * Math.PI) * 0.08 : 0;
  let grow = g + wobble;
  let stand = sm(0, 0.45, t);
  const drawU = Math.min(1, Math.max(0, (t - 0.5) / 0.45));
  const draw = drawU > 0 && drawU < 1 ? Math.sin(drawU * Math.PI) : 0;
  let hold = t >= 0.72 ? 1 : 0;
  let raise = 0;
  let slam = 0;
  let sinceSlam = -1;
  let broken = false;
  let roar = sm(R.roarAt - 0.06, R.roarAt + 0.02, t) * (1 - sm(0.78, 0.92, t));
  if (f >= 0) {
    roar = Math.max(roar, sm(R.slamAt - 0.12, R.slamAt, f) * (1 - sm(R.slamAt + 0.2, R.slamAt + 0.35, f)));
    raise = sm(0, 0.38, f) * (1 - sm(R.slamAt - 0.04, R.slamAt, f));
    slam = sm(R.slamAt - R.slamWindup, R.slamAt, f) * (1 - sm(0.72, 0.95, f));
    sinceSlam = f - R.slamAt;
    broken = f >= R.slamAt;
    const down = sm(0.8, 1.2, f);
    grow *= 1 - down;
    stand *= 1 - down;
    hold = f < 0.95 ? 1 : 0;
  }
  return { stand, grow, draw, hold, raise, slam, sinceSlam, broken, roar };
}

/**
 * Hana's Laser Pointer ("Red Dot"): she sits up on her haunches, clicks on a little laser
 * pointer and steers the red dot around the room with the move stick. Every enemy that sees the
 * dot near them gets HOOKED: pure hunting instinct takes over and they sprint after it, stalking,
 * butt-wiggling and pouncing wherever she drives it — into walls, furniture and puddles.
 *
 * - Hooked cats can't attack, eat, groom, dash or throw; they just chase (a bit faster than a
 *   normal run), rapidly draining their Energy as they exhaust themselves chasing the dot.
 *   Taking a hit from another cat snaps them out of the trance for the rest of the cast.
 * - Slamming into a wall / solid furniture side after a proper run-up = CRASH: damage + a short
 *   daze (stars), which snaps them out of the trance once the daze wears off (immune for the rest
 *   of this cast).
 * - Hooked cats cannot mash free — only a wall crash, taking a hit from another cat, or the
 *   pointer clicking off breaks the trance.
 * - When it ends (time up, Jump pressed, or Hana KO'd) still-hooked cats stand around for a
 *   moment going "where'd it go?" — a free opening for her.
 * - Paw = flick: the dot darts ahead in a quick zip (great for yanking a cat into a wall).
 * - Hana is planted the whole time (takes damage, no knockback); Jump ends it early.
 *
 * Timeline (seconds since the cast, `skillTimer`):
 * 0.00–0.50  sits up, pulls out the pointer and clicks it on (the dot zips out of the tip)
 * 0.50–end   live: steer the dot, hook & crash enemies
 * last 0.35  click: the dot winks out, she drops back onto all fours
 */
export const LASER_POINTER = {
  introEnd: 0.5,
  outroLen: 0.35,
  /** Where the dot first lands in front of her (px) */
  spawnDist: 70,
  /** How quickly the dot reaches the stick's target velocity (1/s) */
  dotAccel: 14,
  /** Flick (Paw): extra burst speed added in the travel direction (px/s), and its cooldown (s) */
  flickSpeed: 1350,
  flickDecay: 9,
  flickCooldown: 0.45,
  /** Height difference (px) across which a cat still notices the dot */
  verticalReach: 140,
  /** Chasing speed vs. a normal run (cats sprint after the dot) */
  chaseSpeedScale: 1.12,
  /** Within this distance the chaser settles onto the dot and starts pouncing (px) */
  pounceRange: 44,
  /** One pounce: butt wiggle then a two-paw slap (s) */
  pounceDur: 0.46,
  /** Pounce slap moment within the pounce (0..1) */
  pounceSlapAt: 0.55,
  /** Pause after a pounce before the next one (s) */
  pounceRest: 0.18,
  /** Distance at which a chaser hops up/down furniture to follow the dot (px) */
  hopRange: 150,
  /** Seconds of uninterrupted sprinting needed before a collision counts as a crash */
  crashRunUp: 0.28,
  /** Fraction of the chase speed lost into the obstacle for a crash */
  crashImpactFrac: 0.5,
  /** Daze after a crash (s): stars, no movement (still hooked) */
  crashDaze: 0.65,
  /** Seconds of free-will after mashing out (can't be hooked again yet) */
  immuneTime: 2.2,
  /** Struggle meter decay per second (it's a mash, not a slow fill) */
  struggleDecay: 0.3,
  /** "Where'd it go?!" look-around after the dot vanishes on still-hooked cats (s) */
  lostTime: 0.75,
  /** How fast the caster turns to keep the pointer on the dot (smoothing rate) */
  turnRate: 9,
  /** Incoming damage multiplier while Hana is planted steering the laser pointer */
  damageTakenScale: 0.85,
} as const;

/** 0..1 rig beats of Hana's Laser Pointer */
export interface LaserBeats {
  /** Sitting up on the haunches holding the pointer */
  sit: number;
  /** Pointer in the paws (drawn during the intro, tucked away in the outro) */
  hold: number;
  /** Dot brightness (clicks on at the end of the intro, winks out at the start of the outro) */
  dot: number;
  /** 0..1 "click" pulse right when the pointer switches on / off */
  click: number;
  /** Live: steering & hooking */
  live: boolean;
}

export function laserBeats(t: number, duration: number): LaserBeats {
  const L = LASER_POINTER;
  if (t < 0 || t >= duration) return { sit: 0, hold: 0, dot: 0, click: 0, live: false };
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const outAt = duration - L.outroLen;
  const sit = sm(0, 0.28, t) * (1 - sm(outAt + 0.1, duration, t));
  const hold = sm(0.12, 0.38, t) * (1 - sm(outAt + 0.05, duration - 0.05, t));
  const dot = sm(L.introEnd - 0.06, L.introEnd, t) * (1 - sm(outAt, outAt + 0.06, t));
  const pulse = (at: number) => Math.max(0, 1 - Math.abs(t - at) / 0.09);
  const click = Math.max(pulse(L.introEnd - 0.04), pulse(outAt));
  return { sit, hold, dot, click, live: t >= L.introEnd && t < outAt };
}

/** 0..1 beats of one hooked cat's pounce (`u` = 0..1 progress through `pounceDur`) */
export function pounceBeats(u: number): { wiggle: number; leap: number; slap: number } {
  if (u < 0 || u >= 1) return { wiggle: 0, leap: 0, slap: 0 };
  const S = LASER_POINTER.pounceSlapAt;
  const sm = (a: number, b: number, x: number) => {
    const v = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return v * v * (3 - 2 * v);
  };
  const wiggle = sm(0, 0.12, u) * (1 - sm(S - 0.14, S - 0.04, u));
  const leap = sm(S - 0.12, S, u) * (1 - sm(S + 0.05, 0.95, u));
  const slap = sm(S - 0.04, S, u) * (1 - sm(S + 0.18, 1, u));
  return { wiggle, leap, slap };
}

/**
 * Coco's Bunny Kick: classic real-cat-fight grapple.
 *
 * Phases (`bunnyKickPhase` / `bunnyKickPhaseTimer`):
 * - `wiggle`  (0.24 s): flat predatory crouch with a rapid cute butt wiggle aimed at the closest enemy
 * - `pounce`  (0.24 s): explosive ballistic pounce arc (front paws stretched wide to grab); tracks
 *                       early flight, commits late so a sharp Dash/Jump can dodge
 * - `kick`    (1.25 s default): rolls onto her back/side, clamps front paws around the opponent's
 *                       torso and jackhammers both hind legs at ~12 Hz into their belly (6 hits)
 * - `launch`  (0.14 s): brief comical coil (`0.08 s`) then double-leg springboard shove sending
 *                       the opponent flying across the room
 * - `whiff`   (0.58 s): missed or nobody in range — flops onto her back and furiously bunny-kicks
 *                       empty air before sheepishly getting up
 * - `recover` (0.34 s): rolls briskly back onto all fours with a fluff shake
 */
export const BUNNY_KICK = {
  wiggleDur: 0.24,
  pounceDur: 0.28,
  launchCoilDur: 0.08,
  launchTotalDur: 0.16,
  whiffDur: 0.4,
  recoverDur: 0.34,
  /** Incoming damage multiplier while Coco is locked in the belly-kick grapple / launch */
  kickDamageTakenScale: 0.5,
  /** Horizontal grab radius on arrival / late pounce (px) */
  grabDist: 52,
  /** Vertical tolerance for latching onto an enemy on furniture or mid-hop (px) */
  grabVerticalTol: 64,
  /** Belly-to-belly spacing between Coco and a normal-sized victim during the grapple (px) */
  grappleSpacing: 52,
  /** Forward lunge distance when nobody is in lock-on range (px) */
  whiffLungeDist: 145,
  /** Peak pounce height above the higher of start/landing elevation (px) */
  pounceArcHeight: 58,
  /** Number of rapid belly-kick damage ticks before the finale shove */
  kickCount: 6,
  /** Fraction of total `bunnyKickDamage` dealt by the finale launch shove */
  finisherDamageShare: 0.34,
  /** Horizontal knockback applied to the victim on the finale double-leg launch */
  launchKnockback: 620,
  /** Upward launch pop (px/s) so the victim tumbles through the air */
  launchVz: 250,
  /** Brief stagger after being launched */
  launchStun: 0.45,
  /** Slight backward rebound on Coco as she kicks the victim away */
  casterRebound: 115,
  /** Height difference (px) across which Coco can lock on and pounce (onto sofas/tables) */
  verticalLockReach: 110,
} as const;

/**
 * Pico's Zoomies Yowl (battle cry): a classic cat-fight standoff yowl that rallies
 * Pico (+30% speed & attack) and all living teammates (+25% speed & attack, +13 instant Energy)
 * into Zoomies Fury.
 *
 * Timeline (seconds since the cast, `skillTimer`):
 * 0.00–0.10  puff & brace: Halloween-cat arch, fur puffs up, airplane ears pin flat, tail bristles
 * 0.10–0.38  yowl beat 1 ("mrroww~"): chin dips low then lifts & swings with feline throat
 *            vibrato, mouth warbles open; sonic ring #1 fires at 0.14 s
 * 0.38–0.46  deep inhale gulp: mouth shuts, shoulders coil down for the big second cry
 * 0.46–0.80  yowl beat 2 ("MRROOOWW!!"): bigger arch, head thrown up & shaking with intense
 *            vibrato; at 0.56 s the 360° fiery rally shockwave erupts and grants Zoomies Fury
 *            to Pico and every living teammate
 * 0.80–0.94  battle-ready drop back onto all fours to charge straight into the fight
 */
export const ZOOMIES_YOWL = {
  duration: 0.5,
  /** When beat 1 sonic ring & callout pop */
  yowl1At: 0.08,
  /** When beat 2 rally burst & team Zoomies Fury buff fire */
  rallyAt: 0.3,
  /** Visual expansion radius (px) of the beat 1 vocal ring */
  wave1Radius: 155,
  /** Visual expansion radius (px) of the beat 2 team-rally shockwave */
  rallyWaveRadius: 310,
  /** Duration of beat 1 / beat 2 visual waves (s) */
  wave1Dur: 0.38,
  rallyWaveDur: 0.6,
  /** Close-range 360° light knockback radius on beat 2 (px) */
  rallyPushRadius: 165,
  /** Horizontal knockback applied to nearby enemies on beat 2 (zero damage) */
  rallyPushKnockback: 380,
  /** Brief stagger on enemies shoved back by the beat 2 battle cry (s) */
  rallyPushFlinch: 0.22,
  /** Vertical reach (px) of the beat 2 close-range shockwave */
  rallyPushVerticalReach: 90,
  /** Instant Energy restored to each living teammate when beat 2 rally fires */
  rallyAllyEnergyRestore: 13,
} as const;

export interface YowlBeats {
  /** 0..1 overall puffed-up fighting stance envelope */
  puff: number;
  /** 0..1 dramatic arched-back Halloween-cat spine curve */
  arch: number;
  /** 0..1 airplane-ear flattening */
  earFlat: number;
  /** 0..1 mouth open amplitude (two distinct rhythmic syllables + throat vibrato) */
  open: number;
  /** -1..+1 throat vibrato oscillation while yowling */
  warble: number;
  /** -1..+1 chin dip on onset (-), head thrown up/back on sustained yowl (+) */
  headLift: number;
  /** -1..+1 menacing cat-fight side-to-side head weave */
  headYaw: number;
  /** 0..1 extra burst recoil right when the rally buff ignites */
  rallyBurst: number;
  /** 0..1 final settle into sprint crouch */
  recover: number;
}

export function yowlBeats(t: number): YowlBeats {
  const Z = ZOOMIES_YOWL;
  const none: YowlBeats = {
    puff: 0, arch: 0, earFlat: 0, open: 0, warble: 0, headLift: 0, headYaw: 0, rallyBurst: 0, recover: 0,
  };
  if (t < 0 || t >= Z.duration) return none;
  // Normalize onto the original 0.94s choreography timeline so all two-syllable beats scale smoothly
  const nt = (t / Z.duration) * 0.94;
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };

  const out = 1 - sm(0.80, 0.94, nt);
  const puff = sm(0, 0.09, nt) * out;
  const earFlat = sm(0.01, 0.09, nt) * (1 - sm(0.79, 0.94, nt));

  // Syllable 1 ("mrroww~"): 0.10..0.38
  const s1 = sm(0.10, 0.14, nt) * (1 - sm(0.33, 0.39, nt));
  const s1u = Math.min(1, Math.max(0, (nt - 0.10) / 0.28));
  // Syllable 2 ("MRROOOWW!!"): 0.46..0.80
  const s2 = sm(0.46, 0.51, nt) * (1 - sm(0.74, 0.81, nt));
  const s2u = Math.min(1, Math.max(0, (nt - 0.46) / 0.34));
  // Inhale coil between the two syllables (0.37..0.47)
  const inhale = sm(0.36, 0.41, nt) * (1 - sm(0.43, 0.47, nt));

  // Classic cat-fight yowl mouth modulation: opens on onset, rounds & warbles on the sustained yowl
  const vib1 = Math.sin((nt - 0.10) * 52) * s1;
  const vib2 = Math.sin((nt - 0.46) * 62) * s2;
  const warble = vib1 * 0.7 + vib2;
  const open = Math.min(
    1,
    s1 * (0.72 + 0.18 * Math.sin(s1u * Math.PI * 2.5) + 0.1 * vib1) +
      s2 * (0.94 + 0.12 * Math.sin(s2u * Math.PI * 3.0) + 0.12 * vib2)
  );

  // Back arches high throughout, dipping briefly on inhale and peaking on beat 2
  const arch = puff * (0.78 - 0.25 * inhale + 0.28 * s2);

  // Head pitch: dips low on onset then throws chin up & back on the sustained yowl, even bigger on beat 2
  const lift1 = s1 * (-0.42 * (1 - sm(0.15, 0.45, s1u)) + 0.62 * sm(0.28, 0.75, s1u));
  const lift2 = s2 * (-0.52 * (1 - sm(0.12, 0.36, s2u)) + 1.0 * sm(0.24, 0.62, s2u));
  const headLift = lift1 + lift2 - 0.32 * inhale;

  // Menacing cat-fight head weave left -> right across the two yowls
  const headYaw =
    s1 * 0.65 * Math.sin(s1u * Math.PI * 1.35) -
    s2 * 0.85 * Math.sin(s2u * Math.PI * 1.6);

  const rallyBurst =
    t >= Z.rallyAt ? Math.exp(-(t - Z.rallyAt) * 14.0) * sm(Z.rallyAt, Z.rallyAt + 0.02, t) : 0;
  const recover = sm(0.79, 0.85, nt) * (1 - sm(0.89, 0.94, nt));

  return { puff, arch, earFlat, open, warble, headLift, headYaw, rallyBurst, recover };
}

/**
 * Yolo's Shadow Clones: the lights dim across the entire room as the black cat melts
 * into the shadows and splits into 3 identical Yolos (real Yolo + 2 AI decoys) shuffled across a
 * tight triangle of smoke puffs so opponents cannot tell which one is real.
 *
 * Each decoy mirrors real Yolo's exact overhead status bar (tag, HP, energy, toy springs, active
 * skill ring) and 3D appearance, prowls independently with flanking AI, and swipes with claws—yet
 * secretly holds only fragile `shadowCloneHp` (default 22 HP). When shattered by damage, a clone
 * detonates into an 80px burst of dark shadow smoke that deals light AOE damage (`shadowClonePopDamage`,
 * default 4 HP) and briefly slows and flinches nearby enemies.
 */
export const SHADOW_CLONES = {
  /** Number of AI decoy clones spawned (total Yolos on screen = 1 + count = 3) */
  cloneCount: 2,
  /** Fade-in time for the full-room shadow dimming (s) */
  dimInTime: 0.32,
  /** Fade-out time when the skill ends or all clones pop (s) */
  dimOutTime: 0.55,
  /** Target triangle scatter radius around cast position when shuffling real + 2 clones (px) */
  splitRadius: 88,
  /** Clone melee knockback multiplier vs. normal swipe knockback */
  cloneKnockbackScale: 0.55,
  /** Clone hitstun inflicted on opponent swipe hit (s) */
  cloneHitstun: 0.14,
  /** Clone swipe cooldown multiplier vs. normal meleeCooldown (1.2 = 0.60s vs real 0.50s) */
  cloneCooldownScale: 1.2,
  /** Duration of the 3D smoke poof VFX on split / peaceful fade (s) */
  poofDuration: 0.52,
  /** Duration of the dramatic burst-smoke VFX when a clone is shattered by damage (s) */
  popPoofDuration: 0.88,
  /** AOE radius (px) of the burst smoke explosion when a clone is shattered */
  popBurstRadius: 80,
  /** Vertical tolerance (px) for enemies caught in a clone's burst smoke */
  popBurstVerticalReach: 72,
  /** Light radial knockback impulse (px/s) from a clone's burst smoke */
  popBurstKnockback: 185,
  /** Brief stagger (s) inflicted on enemies caught in a clone's burst smoke */
  popBurstHitstun: 0.14,
  /** Movement slow duration (s) inflicted on enemies caught in a clone's burst smoke */
  popBurstSlowDuration: 0.35,
  /** Movement speed multiplier while slowed by burst shadow smoke */
  popBurstSlowFactor: 0.72,
} as const;

/** 0..1 room-dimming envelope for Yolo's Shadow Clones at skill time `t` of `duration`. */
export function shadowDimEnvelope(t: number, duration: number): number {
  if (t < 0 || duration <= 0) return 0;
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / Math.max(1e-4, b - a)));
    return u * u * (3 - 2 * u);
  };
  const fadeIn = sm(0, SHADOW_CLONES.dimInTime, t);
  const fadeOut = 1 - sm(Math.max(SHADOW_CLONES.dimInTime, duration - SHADOW_CLONES.dimOutTime), duration, t);
  return fadeIn * fadeOut;
}

/**
 * Didi's Space Heater:
 * Devon Rex cats hate the cold, so Didi sets down a glowing red parabolic mini space heater
 * dish space heater on the floor or furniture in front of her. Didi and all living teammates inside
 * its warm circular zone continuously recover HP and Energy while enemies can freely push in
 * to attack (getting zero warmth benefits).
 *
 * Cast timeline (seconds since cast started, `skillTimer`):
 * 0.00–0.18  chilly shiver & reach down to set the mini space heater in front of Didi
 * 0.18       CLICK! Heater switches on, quartz coils flare cherry-red, warm circle blooms
 * 0.18–0.52  happy cozy perk-up & tail wag, then Didi is free to fight or bask inside the ring
 */
export const SPACE_HEATER = {
  /** Short planted placement animation (s); the heater entity itself lasts `config.spaceHeaterDuration` */
  castDuration: 0.52,
  /** Moment the heater clicks ON and spawns on the ground */
  clickAt: 0.18,
  /** Placement distance in front of Didi along her facing angle (px) */
  placeOffset: 34,
  /** Warm-up ramp from cold coils to full glowing red-orange (s) */
  warmUpTime: 0.55,
  /** Cool-down fade over the heater's final seconds (s) */
  coolDownTime: 0.85,
  /** Ally counts as "inside" if center is within radius + this fraction of body radius */
  bodyOverlap: 0.45,
  /** Vertical tolerance (px) above/below the heater's surface height */
  verticalReach: 64,
  /** Visual warmth pulse interval while an ally is actively regenerating HP or Energy (s) */
  pulseInterval: 0.58,
  /** Max active heaters per caster (casting a new one retires the older one) */
  maxPerOwner: 1,
} as const;

export interface HeaterPlaceBeats {
  /** 0..1 chilly Devon Rex shiver right before switching the heater on */
  shiver: number;
  /** 0..1 forward reach-down to set & click on the space heater */
  reach: number;
  /** 0..1 joyful cozy perk-up hop after the red glow flares on */
  perk: number;
}

export function heaterPlaceBeats(t: number): HeaterPlaceBeats {
  const S = SPACE_HEATER;
  if (t < 0 || t >= S.castDuration) return { shiver: 0, reach: 0, perk: 0 };
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const shiver = sm(0, 0.04, t) * (1 - sm(0.11, S.clickAt, t));
  const reach = sm(0.05, S.clickAt, t) * (1 - sm(S.clickAt + 0.04, 0.34, t));
  const perk = sm(S.clickAt + 0.02, 0.32, t) * (1 - sm(0.40, S.castDuration, t));
  return { shiver, reach, perk };
}

/** 0..1 coil & floor-ring warmth intensity over a Space Heater's lifetime. */
export function spaceHeaterWarmth(timer: number, duration: number): number {
  const S = SPACE_HEATER;
  const up = Math.min(1, Math.max(0, timer / S.warmUpTime));
  const upEase = 1 - Math.pow(1 - up, 2.4);
  const down = Math.min(1, Math.max(0, (duration - timer) / S.coolDownTime));
  return upEase * down;
}

/**
 * Momo's Vacuum Ride: summons a sleek designer robot vacuum and hops regally
 * onto its top deck. While riding, Momo cruises at a fixed multiple of Max Speed (default 1.2×),
 * completely unaffected by low-Energy penalties (for both speed and attack damage) or sticky
 * floor slows (pee puddles / hairballs).
 *
 * Extra details:
 * - Bumper Bonk: colliding with an opponent while cruising deals collision damage and pushes them
 *   aside with knockback (with a brief per-target cooldown) and physically recoils the front bumper.
 * - Auto-Vacuum Cleanup: driving over Maki's pee puddles or hairball splats vacuums them away,
 *   sucks up nearby floor Toy Springs from an expanded radius, and bumps breakable boxes open!
 * - Heavy Motorized Chassis: takes 18% reduced incoming damage and 45% reduced incoming knockback,
 *   cannot jump onto furniture, and slides normally on wet bathroom tiles just like every other cat.
 * - Counterplay: a Water Balloon splash short-circuits the Roomba and ejects Momo early!
 *
 * Timeline (seconds since the cast, `skillTimer`):
 * 0.00–0.42  summon & mount (planted): dock ring blooms, Roomba rises/powers on, Momo hops onto deck
 * 0.42–end-0.36  cruising: fixed speed 1.2× maxSpeed (ignores Energy), bumper bonks, vacuum suction
 * last 0.36  power-down & hop-off: Momo hops back to the floor as the Roomba shrinks into its dock
 */
export const ROOMBA_RIDE = {
  mountEnd: 0.42,
  dismountLen: 0.36,
  /** Deck elevation in cat poseRoot-local units (Momo's paws rest cleanly at this height) */
  deckHeightLocal: 9.8,
  /** Visual radius of the Roomba chassis in cat poseRoot-local units */
  chassisRadiusLocal: 26.5,
  /** Incoming damage multiplier while Momo is riding the Roomba (-18% damage taken) */
  damageTakenScale: 0.82,
  /** Fraction of incoming knockback Momo still takes while anchored on the Roomba */
  knockbackTaken: 0.55,
  /** Minimum cruising speed (px/s) needed for a bumper bonk */
  bumpMinSpeed: 120,
  /** Collision damage dealt by a Roomba bumper bonk */
  bumpDamage: 8,
  /** Horizontal knockback dealt by a Roomba bumper bonk */
  bumpKnockback: 390,
  /** Cooldown between bumper bonks on the same opponent (s) */
  bumpCooldown: 0.85,
  /** Extra suction reach (px) when scooping up grounded Toy Springs */
  springSuctionBonus: 26,
  /** Speed at which driving over a pee puddle dries/vacuums it away (s/s) */
  puddleVacuumRate: 14,
  /** Last seconds where the LED ring pulses amber as a low-battery warning */
  lowBatteryWarn: 2.2,
} as const;

export interface RoombaBeats {
  /** 0..1 Roomba visibility / scale-in & scale-out envelope */
  botScale: number;
  /** 0..1 how settled Momo is on the Roomba deck (0 = floor, 1 = seated on deck) */
  mounted: number;
  /** 0..1 vertical hop arc during mount & dismount */
  hopArc: number;
  /** 0..1 summon / dismiss holographic dock ring intensity */
  dockRing: number;
  /** 0..1 low-battery amber warning in the final seconds */
  lowBattery: number;
}

export function roombaBeats(t: number, duration: number): RoombaBeats {
  const R = ROOMBA_RIDE;
  const none: RoombaBeats = { botScale: 0, mounted: 0, hopArc: 0, dockRing: 0, lowBattery: 0 };
  if (t < 0 || t >= duration) return none;
  const sm = (a: number, b: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const rem = duration - t;

  // Roomba scales in briskly (0..0.24s) with a slight bouncy pop, then scales down over dismountLen
  const inRaw = sm(0, 0.24, t);
  const inBounce = t < 0.34 ? Math.sin(Math.min(1, t / 0.34) * Math.PI) * 0.08 : 0;
  const outFade = sm(0, R.dismountLen * 0.72, rem);
  const botScale = Math.min(1.08, (inRaw + inBounce) * outFade);

  // Momo hops up onto the deck (0.10..0.40s) and hops off (last 0.34..0.06s)
  const mountU = Math.min(1, Math.max(0, (t - 0.08) / (R.mountEnd - 0.08)));
  const dismountU = Math.min(1, Math.max(0, (R.dismountLen - rem) / (R.dismountLen - 0.04)));
  const mounted = sm(0.12, R.mountEnd, t) * (1 - sm(0.06, R.dismountLen, R.dismountLen - rem));
  const hopIn = mountU > 0 && mountU < 1 ? Math.sin(mountU * Math.PI) : 0;
  const hopOut = dismountU > 0 && dismountU < 1 ? Math.sin(dismountU * Math.PI) : 0;
  const hopArc = Math.max(hopIn, hopOut * 0.85);

  const dockIn = sm(0, 0.14, t) * (1 - sm(0.28, 0.55, t));
  const dockOut = sm(0, 0.16, R.dismountLen - rem) * sm(0, 0.14, rem);
  const dockRing = Math.max(dockIn, dockOut);

  const lowBattery =
    rem < R.lowBatteryWarn && rem > R.dismountLen
      ? 1 - (rem - R.dismountLen) / (R.lowBatteryWarn - R.dismountLen)
      : 0;

  return { botScale, mounted, hopArc, dockRing, lowBattery };
}
