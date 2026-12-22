import type { CatBreed, DraftPickResult, DraftState } from '../../src/tournament';

/**
 * Cross-map cat valuation (BP).
 * Values combine raw stats, skill ceiling and 3v3 team synergy across the 6-map pool.
 */
const BASE_VALUE: Record<CatBreed, number> = {
  pico: 100, // team-wide +30% damage & speed burst, tanky + huge energy pool
  coco: 98, // 36-dmg grapple + launch + 35% damage reduction while kicking
  maodie: 97, // highest melee dps + 6s control-reversal cone
  maki: 94, // bruiser with puddle DoT / slow aura
  mocha: 86, // giant rampage with huge reach / knockback + AOE slam
  hana: 86, // laser pointer: hooks multiple enemies, drags them into runoff / walls
  didi: 84, // fastest cat + team sustain heater
  yolo: 80, // high burst + shadow clone confusion
  milky: 78, // ranged storm caster, planted & fragile while casting
  momo: 74, // roomba mobility & bump, low damage contribution
};

const FRONTLINE: readonly CatBreed[] = ['pico', 'coco', 'maodie', 'mocha', 'maki'];
const RANGED: readonly CatBreed[] = ['hana', 'didi', 'milky', 'yolo', 'momo'];

/** Small per-map adjustments for single-map drafts (series drafts average over all maps). */
const MAP_ADJUST: Record<string, Partial<Record<CatBreed, number>>> = {
  'living-room': { coco: 2, pico: 2, hana: 1 },
  bedroom: { mocha: 1, maodie: 2, pico: 2 },
  kitchen: { maodie: 2, coco: 2, pico: 2 },
  bathroom: { didi: 3, hana: 1, mocha: -2, maodie: 1 },
  'snow-backyard': { didi: 3, hana: 1, mocha: -1 },
  treehouse: { hana: 3, didi: 1, pico: 2 },
};

function scoreBreed(state: DraftState, breed: CatBreed, picks: readonly CatBreed[]): number {
  let s = BASE_VALUE[breed];
  if (state.mapId !== 'series') {
    s += MAP_ADJUST[state.mapId]?.[breed] ?? 0;
  }
  const hasPico = picks.includes('pico');
  const hasMaodie = picks.includes('maodie');
  const frontCount = picks.filter((p) => FRONTLINE.includes(p)).length;
  const rangedCount = picks.filter((p) => RANGED.includes(p)).length;

  // Pico's Zoomies Yowl amplifies every melee bruiser on the team.
  if (hasPico && FRONTLINE.includes(breed)) s += 6;
  if (hasPico && RANGED.includes(breed)) s += 2;
  // Maodie's hiss sets up easy follow-up kills for melee teammates.
  if (hasMaodie && (breed === 'coco' || breed === 'mocha' || breed === 'pico')) s += 3;
  // Coco + Hana: laser holds enemies still for a guaranteed bunny-kick latch.
  if ((picks.includes('coco') || picks.includes('maodie') || picks.includes('mocha')) && breed === 'hana') s += 3;
  // Team composition balance.
  if (frontCount === 0 && FRONTLINE.includes(breed)) s += 5;
  if (frontCount >= 2 && FRONTLINE.includes(breed)) s -= 3;
  if (rangedCount === 0 && RANGED.includes(breed) && picks.length >= 1) s += 2;
  // Prefer cat pairs whose ultimates stack well together.
  if (picks.includes('coco') && breed === 'pico') s += 2;
  if (picks.includes('pico') && breed === 'coco') s += 2;
  return s;
}

export function chooseBreed(state: DraftState): DraftPickResult {
  const avail = state.availableBreeds;
  if (avail.length === 0) {
    return { breed: 'milky', reason: 'fallback' };
  }
  let best: CatBreed = avail[0];
  let bestScore = -Infinity;
  for (const b of avail) {
    const s = scoreBreed(state, b, state.myPicks);
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }
  let reason = `Core pick (${Math.round(bestScore)})`;
  if (state.myPicks.includes('pico') && FRONTLINE.includes(best)) {
    reason = `Melee bruiser amplified by Pico's Zoomies Yowl`;
  } else if (state.myPicks.includes('coco') && best === 'hana') {
    reason = `Laser Pointer sets up Coco's Bunny Kick`;
  } else if (state.myPicks.length === 0) {
    reason = `Top cross-map priority pick`;
  }
  return { breed: best, reason };
}
