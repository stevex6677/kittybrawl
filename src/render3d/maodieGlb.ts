import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of maodie.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * Maodie v3 (photorealistic HD v3.5 rebuild) spans 1.000 model units nose-to-tail along +X,
 * ~0.74 units to the round dome crown, and 0.909 units to the upright ringed tail tip.
 * Scale 55 keeps his dome crown (~40.7) level with the v2 model and beside Milky and Maki.
 */
export const MAODIE_LOCAL_SCALE = 55;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Maodie's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MAODIE_KO_LIFT = 0.19 * MAODIE_LOCAL_SCALE;

/**
 * Bone names in maodie.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates.
 * The GLB faces -Z; `rotY = -PI/2` aligns it to +X forward (+Z = cat's right).
 * - `tripoRoot` sits at floor origin and parents both hind legs, the pelvis `tripoSpine_0`,
 *   the tail base `bone_5 -> bone_6`, and a small belly flap chain (`bone_48..50`, unmapped).
 * - Spine: `tripoSpine_0` (pelvis) -> `tripoSpine_1..4` -> `tripoSpine_5` (chest bridge carrying
 *   both front legs and the neck).
 * - Neck / Head / Nose: `tripoHead_0` (neck) -> `tripoHead_1` -> `tripoHead_2` (chin) ->
 *   `tripoHead_3` (skull) -> `tripoHead_4` (nose tip). The source photo has his head turned ~55°
 *   toward the camera; `headRestYaw = 1.0` straightens it, 70% on the neck and 30% on the skull,
 *   so the head swings back over the chest without a collar seam.
 * - Folded ears have no usable bones (`earL` / `earR` left unmapped).
 * - Front legs (5-bone `[scapula, shoulder, elbow, wrist, paw]` chains; `*_4` toe tips ride along):
 *   - FL (`-Z`): `tripoSpine_6` (mislabeled scapula), `tripo0_Left_Limb_0..3`
 *   - FR (`+Z`): `bone_31` (scapula), `tripo0_Right_Limb_0..3`
 * - Hind legs (complete 4-bone `[hip, knee, hock, paw]` chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3`
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3`
 * - Tail: `tripoTail_0..6` (7-bone upright ringed tail).
 *
 * Tripo HD v3.5 sculpts whiskers as thick white strands even from a whisker-free input; they were
 * cut out of the shipped GLB (see docs/cat-3d-modeling.md, Maodie section).
 */
export const MAODIE_PROFILE: QuadrupedGlbProfile = {
  id: 'maodie',
  modelFile: 'models/maodie.glb',
  localScale: MAODIE_LOCAL_SCALE,
  koLift: MAODIE_KO_LIFT,
  rotY: -Math.PI / 2,
  headRestYaw: 1.0,
  headRestYawNeckShare: 0.7,
  albedoLift: [1.05, 1.05, 1.05],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  bodyPivotY: 0.42,
  // Natural upright sit (chest tall, front paws together, tail wrapped on the floor). His short
  // front legs limit how upright he can sit with the rump resting on the floor.
  sitPitch: 1.02,
  sitDrop: 0.3,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.045,
    frontPawAhead: 0.04,
    hindForward: 0.2,
    spineCurl: 0.12,
    hindBehind: 0.08,
    tailRadius: 0.22,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 60,
  },
  koPivotDrop: 0.34,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_1',
    spine1: 'tripoSpine_3',
    neck: 'tripoHead_0',
    head: 'tripoHead_3',
    nose: 'tripoHead_4',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'tripoTail_5',
      'tripoTail_6',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: [
        'tripoSpine_6',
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
        'bone_31',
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

export type MaodiePoseInputs = QuadrupedPoseInputs;
export type MaodieTemplate = QuadrupedGlbTemplate;

export function loadMaodieTemplate(customUrl?: string): Promise<MaodieTemplate> {
  return loadQuadrupedTemplate(MAODIE_PROFILE.modelFile, customUrl);
}

export function parseMaodieTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MaodieTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MaodieGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MaodieTemplate) {
    super(MAODIE_PROFILE, preloadedTemplate);
  }
}
