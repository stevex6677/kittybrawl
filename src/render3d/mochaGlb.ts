import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of mocha.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.mocha.scale = 1.22). Mocha v2 (photorealistic HD v3.5 rebuild) spans ~1.0 model
 * units nose-to-tail along +X, ~0.90 units to the lynx ear tips, and 1.000 units to the curled
 * plume tip. Scale 49 matches Maki v2 (also 49), so the two big long-haired cats stand level.
 */
export const MOCHA_LOCAL_SCALE = 49;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Mocha's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MOCHA_KO_LIFT = 0.19 * MOCHA_LOCAL_SCALE;

/**
 * Bone names in mocha.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates
 * after aligning the torso with +X (`rotY = -1.043`, `offsetZ = 0.046`; the GLB faces about -Z,
 * turned ~27° toward +X, like the front-3/4 concept photo):
 * - `tripoRoot` sits at the floor origin and parents the pelvis `tripo0_Left_Limb_0`.
 * - Spine (mislabeled as a limb): `tripo0_Left_Limb_0` (pelvis, carries both hind legs and the tail)
 *   -> `tripo0_Left_Limb_1` (lumbar) -> `tripo0_Left_Limb_2` (mid-back) -> `tripo0_Left_Limb_3`
 *   (chest bridge carrying both front legs and the neck).
 * - Neck / Head / Nose: `tripoHead_0` (neck root) -> `tripoHead_1` (skull, all face vertices),
 *   `bone_22` (muzzle anchor, no vertices). The concept photo has his head turned ~45° toward the
 *   camera (his right); `headRestYaw` straightens it, split between neck and skull.
 * - Ears: `bone_21` (left, -Z) and `tripoHead_2` (right, +Z).
 * - Front legs (5-bone `[scapula, shoulder, elbow, wrist, toe]` chains):
 *   - FL (`-Z`): `tripoSpine_0`, `tripoSpine_1`, `bone_10..12`
 *   - FR (`+Z`): `bone_13..17`
 * - Hind legs (4-bone `[hip, knee, hock, toe]` chains), both under the pelvis. Tripo stopped at the hock, so
 *   the toe bones `hind_toe_L` / `hind_toe_R` were baked in: without them a flat seated foot shows its pads.
 *   - HL (`-Z`): `tripo0_Right_Limb_0..2` (re-parented from `tripoRoot` to the pelvis in the GLB)
 *   - HR (`+Z`): `bone_26`, `bone_27`, `tripo1_Right_Limb_hock` (Tripo gave this leg a single
 *     knee-to-paw bone; the hock bone and its weights were baked into the GLB)
 * - Tail: `tripoTail_0..2` (3-bone curled plume).
 *
 * Tripo HD v3.5 sculpts whiskers as thick strands even from a whisker-free input; they were cut
 * out of the shipped GLB (see docs/cat-3d-modeling.md, Mocha section).
 */
export const MOCHA_PROFILE: QuadrupedGlbProfile = {
  id: 'mocha',
  modelFile: 'models/mocha.glb',
  localScale: MOCHA_LOCAL_SCALE,
  koLift: MOCHA_KO_LIFT,
  rotY: -1.043,
  offsetZ: 0.046,
  headRestYaw: 0.74,
  headRestYawNeckShare: 0,
  albedoLift: [1.05, 1.05, 1.05],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  // Long, lithe body while walking (the source sculpt is short and stocky)
  torsoStretch: { bones: ['tripo0_Left_Limb_0', 'tripo0_Left_Limb_1', 'tripo0_Left_Limb_2'], scale: 1.5 },
  bodyPivotY: 0.48,
  sitPitch: 1.02,
  sitDrop: 0.38,
  sitHindLift: 0.018,
  sitUpright: {
    frontPawHalfGap: 0.045,
    frontPawAhead: 0.105,
    hindForward: 0.15,
    hindBehind: 0.07,
    seatMidZ: 0.008,
    hindPawHalfGap: 0.12,
    kneeOut: 0.35,
    spineCurl: 0.33,
    tailRadius: 0.24,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 60,
  },
  koPivotDrop: 0.38,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripo0_Left_Limb_1',
    spine1: 'tripo0_Left_Limb_2',
    neck: 'tripoHead_0',
    head: 'tripoHead_1',
    nose: 'bone_22',
    earL: 'bone_21',
    earR: 'tripoHead_2',
    tail: ['tripoTail_0', 'tripoTail_1', 'tripoTail_2'],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['tripoSpine_0', 'tripoSpine_1', 'bone_10', 'bone_11', 'bone_12'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_13', 'bone_14', 'bone_15', 'bone_16', 'bone_17'],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: ['tripo0_Right_Limb_0', 'tripo0_Right_Limb_1', 'tripo0_Right_Limb_2', 'hind_toe_L'],
      sitFlexScale: 0.78,
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: ['bone_26', 'bone_27', 'tripo1_Right_Limb_hock', 'hind_toe_R'],
      sitFlexScale: 0.78,
      offsets: [0.25, 0, -0.4],
    },
  ],
};

export type MochaPoseInputs = QuadrupedPoseInputs;
export type MochaTemplate = QuadrupedGlbTemplate;

export function loadMochaTemplate(customUrl?: string): Promise<MochaTemplate> {
  return loadQuadrupedTemplate(MOCHA_PROFILE.modelFile, customUrl);
}

export function parseMochaTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MochaTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MochaGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MochaTemplate) {
    super(MOCHA_PROFILE, preloadedTemplate);
  }
}
