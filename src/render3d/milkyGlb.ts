import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of milky.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * The cute-realistic v4 Smart Mesh P2 model spans 1.000 model units nose-to-tail-tip along +X,
 * 0.719 units from the floor to the ear tips, and 0.818 units to the tail tip (matching Momo's
 * 0.710/0.807 plush-realistic proportions); paws rest flush at y = 0 in the symmetric bind pose.
 */
export const MILKY_LOCAL_SCALE = 60;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.178 * MILKY_LOCAL_SCALE;

/**
 * Bone names in milky.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.036, 0)` and directly parents the lumbar spine
 *   (`tripoSpine_0`), both hind legs (`tripo0_Left_Limb_0`, `tripo1_Right_Limb_0`),
 *   and the tail (`tripoTail_0`).
 * - Spine: lumbar `tripoSpine_0` (-0.072) -> mid-back `tripoSpine_1` (+0.049) -> chest bridge
 *   `tripo0_Right_Limb_0` (+0.170) carrying both front legs and the neck.
 * - Neck / Head / Nose / Ears hang from `tripo0_Right_Limb_0`:
 *   - `tripoHead_0` (+0.285, 0.431 neck) -> `tripoHead_1` -> `tripoHead_2` (+0.295, 0.509 skull
 *     pivot carrying `tripoHead_3` + all facial & ear chains) -> `bone_22` (+0.459, 0.466 mouth/nose).
 *   - Individual 3-bone articulated ears: `earL = bone_10` (-Z chain `bone_10..12`),
 *     `earR = tripoHead_4` (+Z chain `tripoHead_4..6`).
 * - Front legs hang symmetrically from `tripo0_Right_Limb_0` (complete 5-bone chains):
 *   - FL (`-Z`): `bone_25..29` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `bone_30..34` [scapula, shoulder, elbow, wrist, toe]
 * - Hind legs hang symmetrically from `tripoRoot` (complete 4-bone chains):
 *   - HL (`-Z`): `tripo0_Left_Limb_0..3` [hip, knee, hock, paw]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail hangs directly from `tripoRoot` (complete 8-bone chain from rump base to tip):
 *   - `tripoTail_0..6`, `tripo1_Left_Limb_0`.
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  rotY: 0,
  // Rich dark charcoal-slate grey mackerel tabby coat matching Milky's real photos
  // (IMG_2380/2381/2382 & ref_photo_face) with soft velvety realistic fur shading.
  albedoLift: [0.9, 0.91, 0.95],
  roughness: 0.8,
  normalScale: 0.72,
  disableMipmaps: true,
  // Auto-rig left 1 stray left-ear vertex bound 100% to `neutral_bone` at origin; rebind it cleanly to the ear
  stripRemoteBoneWeights: [{ bone: 'neutral_bone', maxDistance: 0.25 }],
  bodyPivotY: 0.36,
  sitFrontReach: 0.2,
  sitDrop: 0.25,
  koPivotDrop: 0.33,
  // Center interior mouth/tongue anchor cleanly inside the snout (0.415, 0.464, 0.000)
  noseOffset: [-0.044, -0.002, 0.002],
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoSpine_1',
    neck: 'tripoHead_0',
    head: 'tripoHead_2',
    nose: 'bone_22',
    earL: 'bone_10',
    earR: 'tripoHead_4',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'tripoTail_5',
      'tripoTail_6',
      'tripo1_Left_Limb_0',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['bone_25', 'bone_26', 'bone_27', 'bone_28', 'bone_29'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_30', 'bone_31', 'bone_32', 'bone_33', 'bone_34'],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: [
        'tripo0_Left_Limb_0',
        'tripo0_Left_Limb_1',
        'tripo0_Left_Limb_2',
        'tripo0_Left_Limb_3',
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

export type MilkyPoseInputs = QuadrupedPoseInputs;
export type MilkyTemplate = QuadrupedGlbTemplate;

export function loadMilkyTemplate(customUrl?: string): Promise<MilkyTemplate> {
  return loadQuadrupedTemplate(MILKY_PROFILE.modelFile, customUrl);
}

export function parseMilkyTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MilkyTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MilkyGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MilkyTemplate) {
    super(MILKY_PROFILE, preloadedTemplate);
  }
}
