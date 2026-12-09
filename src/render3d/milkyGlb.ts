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
 * The stylized Smart Mesh model spans 1.0 model units nose-to-tail-tip along +X and
 * 0.71 units from the floor to the ear tips; paws rest at y = 0 in the bind pose.
 */
export const MILKY_LOCAL_SCALE = 60;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.17 * MILKY_LOCAL_SCALE;

/**
 * Bone names in milky.glb (Three.js strips the `tripo::` colons).
 *
 * Tripo's quadruped auto-rig mislabels several chains on this mesh, so the names
 * below are mapped by bone position, not by their Tripo label:
 * - `tripo0_Right_Limb_0` is the chest/neck bone that carries BOTH front legs.
 * - `tripo0_Right_Limb_1..5` is the LEFT front leg (scapula, shoulder, elbow, wrist, toe).
 * - `bone_30..34` is the RIGHT front leg.
 * - `tripo0_Left_Limb_0..3` / `tripo1_Right_Limb_0..3` are the left / right hind legs
 *   (hip, knee, hock, toe).
 * - `tripo1_Left_Limb_0` is the tail tip.
 * - Only the right ear is rigged (`tripoHead_2/3`); the left ear is skinned to the skull.
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  rotY: 0,
  albedoLift: [1.32, 1.32, 1.32],
  faceRound: {
    centerX: 0.35,
    centerY: 0.55,
    neckYBack: 0.445,
    neckYFront: 0.385,
    earFadeY0: 0.62,
    earFadeY1: 0.68,
    headScaleX: 1.21,
    headScaleZ: 0.93,
    radiusY: 0.14,
    radiusZ: 0.165,
    domeForward: 0.064,
    cheekPullback: 0.028,
    muzzleY: 0.472,
    muzzleOffset: -0.044,
    muzzleRadius: 0.056,
  },
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoSpine_1',
    neck: 'tripoHead_0',
    head: 'tripoHead_1',
    nose: 'bone_23',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'tripo1_Left_Limb_0',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: [
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
        'tripo0_Right_Limb_4',
        'tripo0_Right_Limb_5',
      ],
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
