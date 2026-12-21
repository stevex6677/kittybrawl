/**
 * Engine constants the lab bots and metrics depend on. Read through a namespace import with
 * fallbacks so the lab still builds against older game versions (`bot@<git-ref>`) that lack them.
 */
import * as engine from '../../src/engine';

const e = engine as unknown as Record<string, number | undefined>;

export const RULES = {
  /** Skill meter gained by breaking a box or knocking off a prop */
  breakSkillGain: e.BREAK_SKILL_GAIN ?? 0,
  /** Skill meter gained per point of Energy eaten */
  foodSkillPerEnergy: e.FOOD_SKILL_PER_ENERGY ?? 0,
  /** Energy fraction at or above which a cat is Well-Fed (Infinity = no such rule) */
  wellFedFrac: e.WELL_FED_FRAC ?? Infinity,
  /** Speed multiplier while Well-Fed */
  wellFedSpeed: e.WELL_FED_SPEED ?? 1,
  /** HP restored per unit of food eaten from the Automatic Feeder (0 = energy only) */
  feederHpPerFood: e.FEEDER_HP_PER_FOOD ?? 0,
  /** Damage dealt to ground enemies when a knocked-off prop shatters on the floor */
  propImpactDamage: e.PUSHABLE_PROP_IMPACT_DAMAGE ?? 0,
};
