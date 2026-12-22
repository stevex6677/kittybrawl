import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of hana.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.hana.scale = 1.05). Hana v2 (photorealistic HD v3.5 rebuild) spans ~1.0 model
 * units nose-to-tail along +X, ~0.91 units to the ear tips, and 1.000 units to the raised
 * plume tip. Scale 47 keeps her ear height (~42.8) level with the v1 model.
 */
export const HANA_LOCAL_SCALE = 47;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Hana's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const HANA_KO_LIFT = 0.19 * HANA_LOCAL_SCALE;

/**
 * Bone names in hana.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates
 * after aligning with +X (`rotY = -1.05`, `offsetZ = 0.044`: torso fit -1.14 plus 5° so the head sits over the chest; the GLB faces about -Z,
 * turned toward +X like the front-3/4 concept photo):
 * - `tripoRoot` sits at the floor origin and parents the pelvis `tripoSpine_0`.
 * - Spine: `tripoSpine_0` (pelvis, carries both hind legs and the tail) -> `tripoSpine_1` (mid-back)
 *   -> `tripoSpine_2` (chest bridge carrying both front legs and the neck).
 * - Neck / Head: `tripoHead_0` (neck) -> `tripoHead_1` (skull, all face vertices). There is no nose
 *   bone; `noseOffset` puts the mouth anchor just inside the muzzle. The concept photo has her head
 *   turned ~40° toward the camera (her right); `headRestYaw` straightens it on the skull. The GLB's
 *   head was evened out and moved onto the body midline for this exact yaw (docs, Hana section).
 * - Ears: `tripoHead_2` (left, -Z) and `bone_7` (right, +Z).
 * - Front legs (5-bone `[scapula, shoulder, elbow, wrist, paw]` chains):
 *   - FL (`-Z`): `bone_8`, `tripo0_Left_Limb_0..3`
 *   - FR (`+Z`): `tripoSpine_3` (mislabeled scapula), `tripo0_Right_Limb_0..3`
 * - Hind legs (4-bone `[hip, knee, hock, paw]` chains; `*_3` toe tips ride along):
 *   - HL (`-Z`): `bone_18`, `tripo1_Left_Limb_0..2`
 *   - HR (`+Z`): `bone_23`, `tripo1_Right_Limb_0..2`
 * - Tail: `tripoTail_0..2` (3-bone raised plume).
 *
 * Tripo HD v3.5 sculpts whiskers as thick strands even from a whisker-free input; they were cut
 * out of the shipped GLB (see docs/cat-3d-modeling.md, Hana section).
 */
export const HANA_PROFILE: QuadrupedGlbProfile = {
  id: 'hana',
  modelFile: 'models/hana.glb',
  localScale: HANA_LOCAL_SCALE,
  koLift: HANA_KO_LIFT,
  rotY: -1.05,
  offsetZ: 0.044,
  headRestYaw: 0.601,
  headRestYawNeckShare: 0.3,
  albedoLift: [1.05, 1.05, 1.05],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  // Long, lithe body while walking (the source sculpt is short and stocky)
  torsoStretch: { bones: ['tripoSpine_0', 'tripoSpine_1'], scale: 1.5 },
  bodyPivotY: 0.45,
  sitPitch: 0.95,
  sitDrop: 0.39,
  sitHindLift: 0,
  sitUpright: {
    frontPawHalfGap: 0.045,
    frontPawAhead: 0.04,
    hindForward: 0.15,
    scapDrop: 1.0,
    hindBehind: 0.09,
    spineCurl: 0.33,
    tailRadius: 0.24,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 60,
  },
  koPivotDrop: 0.36,
  noseOffset: [0.11, -0.075, 0.007],
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_1',
    spine1: '',
    neck: 'tripoHead_0',
    head: 'tripoHead_1',
    nose: 'tripoHead_1',
    earL: 'tripoHead_2',
    earR: 'bone_7',
    tail: ['tripoTail_0', 'tripoTail_1', 'tripoTail_2'],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['bone_8', 'tripo0_Left_Limb_0', 'tripo0_Left_Limb_1', 'tripo0_Left_Limb_2', 'tripo0_Left_Limb_3'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['tripoSpine_3', 'tripo0_Right_Limb_0', 'tripo0_Right_Limb_1', 'tripo0_Right_Limb_2', 'tripo0_Right_Limb_3'],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: ['bone_18', 'tripo1_Left_Limb_0', 'tripo1_Left_Limb_1', 'tripo1_Left_Limb_2'],
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: ['bone_23', 'tripo1_Right_Limb_0', 'tripo1_Right_Limb_1', 'tripo1_Right_Limb_2'],
      offsets: [0.25, 0, -0.4],
    },
  ],
};

export type HanaPoseInputs = QuadrupedPoseInputs;
export type HanaTemplate = QuadrupedGlbTemplate;

export function loadHanaTemplate(customUrl?: string): Promise<HanaTemplate> {
  return loadQuadrupedTemplate(HANA_PROFILE.modelFile, customUrl);
}

export function parseHanaTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<HanaTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class HanaGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: HanaTemplate) {
    super(HANA_PROFILE, preloadedTemplate);
  }
}
