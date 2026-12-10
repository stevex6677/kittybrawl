import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of momo.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.momo.scale = 1.02). Momo spans 1.000 model units nose-to-tail-tip along +X,
 * 0.710 units to the ear tips, and 0.807 units to the tail tip (matching Milky's proportions
 * with classic American Shorthair plush cheeks and sturdy chest).
 */
export const MOMO_LOCAL_SCALE = 60;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Momo's flank cleanly on the floor once the KO roll turns him 90 degrees onto his side.
 */
export const MOMO_KO_LIFT = 0.178 * MOMO_LOCAL_SCALE;

/**
 * Bone names in momo.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.035, 0)` and directly parents the lumbar spine
 *   (`tripoSpine_0`), both hind legs (`tripo1_Left/Right_Limb_0`), and the tail (`tripoTail_0`).
 * - Spine: `tripoSpine_0` (-0.088 lumbar) -> `tripoSpine_1` (+0.029 mid-back) -> `tripoSpine_2`
 *   (+0.146 chest bridge carrying both front legs and the neck). Mapping `spine0 = tripoSpine_0`
 *   and `spine1 = tripoSpine_1` yields a clean S-curve decoupled from the hind legs and tail.
 * - Neck / Head / Nose hang from `tripoSpine_2`:
 *   - `tripoHead_0` (+0.256, 0.359 neck) -> `tripoHead_1` (+0.255, 0.358) -> `tripoHead_2`
 *     (+0.295, 0.499 skull pivot carrying all facial & ear bones) -> `bone_18` (+0.478, 0.491, +0.014
 *     nose-bridge anchor for the licking tongue).
 *   - Individual ears: `earL = bone_22` (-0.100 Z), `earR = tripoHead_3` (+0.080 Z).
 * - Front legs hang symmetrically from `tripoSpine_2` (complete 5-bone chains):
 *   - FL (`-Z`): `tripoSpine_3` (scapula) -> `tripo0_Left_Limb_0..3` [shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `bone_33` (scapula) -> `tripo0_Right_Limb_0..3` [shoulder, elbow, wrist, toe]
 * - Hind legs hang symmetrically from `tripoRoot` (complete 4-bone chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, paw]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail hangs directly from `tripoRoot` (complete 6-bone chain from rump base to tip):
 *   - `tripoTail_0..4` -> `bone_51` (tip `-0.342, 0.726`).
 */
export const MOMO_PROFILE: QuadrupedGlbProfile = {
  id: 'momo',
  modelFile: 'models/momo.glb',
  localScale: MOMO_LOCAL_SCALE,
  koLift: MOMO_KO_LIFT,
  rotY: 0,
  // Crisp silver-white American Shorthair coat with bold charcoal classic tabby swirls:
  // gentle albedo lift keeps the frosty silver chest & white paws bright under ACES Filmic
  // without washing out the high-contrast charcoal bull's-eye markings or sage-green eyes.
  albedoLift: [1.12, 1.12, 1.12],
  disableMipmaps: true,
  bodyPivotY: 0.36,
  sitFrontReach: 0.2,
  sitDrop: 0.25,
  koPivotDrop: 0.33,
  // Pull mouth/tongue anchor inside the snout (0.430, 0.476, 0.000) matching Milky/Pico
  noseOffset: [-0.048, -0.015, -0.014],
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoSpine_1',
    neck: 'tripoHead_0',
    head: 'tripoHead_2',
    nose: 'bone_18',
    earL: 'bone_22',
    earR: 'tripoHead_3',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'bone_51',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: [
        'tripoSpine_3',
        'tripo0_Left_Limb_0',
        'tripo0_Left_Limb_1',
        'tripo0_Left_Limb_2',
        'tripo0_Left_Limb_3',
      ],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: [
        'bone_33',
        'tripo0_Right_Limb_0',
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
      ],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: [
        'tripo1_Left_Limb_0',
        'tripo1_Left_Limb_1',
        'tripo1_Left_Limb_2',
        'tripo1_Left_Limb_3',
      ],
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: [
        'tripo1_Right_Limb_0',
        'tripo1_Right_Limb_1',
        'tripo1_Right_Limb_2',
        'tripo1_Right_Limb_3',
      ],
      offsets: [0.25, 0, -0.4],
    },
  ],
};

export type MomoPoseInputs = QuadrupedPoseInputs;
export type MomoTemplate = QuadrupedGlbTemplate;

export function loadMomoTemplate(customUrl?: string): Promise<MomoTemplate> {
  return loadQuadrupedTemplate(MOMO_PROFILE.modelFile, customUrl);
}

export function parseMomoTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MomoTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MomoGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MomoTemplate) {
    super(MOMO_PROFILE, preloadedTemplate);
  }
}
