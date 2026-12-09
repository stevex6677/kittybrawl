import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of maki.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * Maki spans 0.998 model units nose-to-tail-tip along +X, 0.751 units to the ear tips,
 * and 0.847 units to the tail tip (vs Milky's 0.710 ear / 0.801 tail at scale 60).
 * Scale 57 aligns Maki's ear & tail height with Milky while keeping Maki slightly fluffier.
 */
export const MAKI_LOCAL_SCALE = 57;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Maki's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MAKI_KO_LIFT = 0.185 * MAKI_LOCAL_SCALE;

/**
 * Bone names in maki.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.016, 0)` and parents `tripo1_Right_Limb_0` (HR)
 *   plus `tripoTail_0` (which is actually the PELVIS at `(-0.205, 0.445, 0)`, carrying
 *   the spine, HL, and the real tail `tripoTail_1..7`!).
 * - Spine: `tripoSpine_0` (-0.127) -> `tripoSpine_1` (-0.049) -> `tripoSpine_2` (+0.029)
 *   -> `tripoSpine_3` (+0.107) -> `tripoHead_0` (+0.193) -> `tripoHead_1` (+0.271 chest bridge).
 * - Front legs hang from `tripoHead_1`:
 *   - FL (`-Z`): `tripo0_Left_Limb_0..4` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `tripo0_Right_Limb_0..4` [scapula, shoulder, elbow, wrist, toe]
 * - Neck / Head / Nose hang from `tripoHead_1`:
 *   - `bone_22` (chest junction) -> `bone_23` (neck) -> `bone_24` (skull base) -> `bone_25` (cranium)
 *   - `bone_26..28` (muzzle/nose tip at `(0.438, 0.488, 0)`).
 * - Hind legs:
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, toe]
 *   - HL (`-Z`): `tripo1_Left_Limb_0..2` [hip, knee, hock] (no leaf toe bone; skinned to hock,
 *     so we synthesize a mirrored virtual toe marker from HR's hock->toe offset).
 * - Tail: `tripoTail_1..7` (never include `tripoTail_0`, which is the pelvis).
 */
export const MAKI_PROFILE: QuadrupedGlbProfile = {
  id: 'maki',
  modelFile: 'models/maki.glb',
  localScale: MAKI_LOCAL_SCALE,
  koLift: MAKI_KO_LIFT,
  rotY: 0,
  // Slightly gentler lift than Milky's 1.32 so Maki's bright white ruff & paws stay soft without blowing out
  albedoLift: [1.18, 1.18, 1.18],
  disableMipmaps: true,
  faceRound: {
    centerX: 0.355,
    centerY: 0.565,
    neckYBack: 0.50,
    neckYFront: 0.42,
    earFadeY0: 0.65,
    earFadeY1: 0.72,
    headScaleX: 1.28,
    headScaleZ: 0.91,
    radiusY: 0.15,
    radiusZ: 0.185,
    domeForward: 0.074,
    cheekPullback: 0.032,
    muzzleY: 0.500,
    muzzleOffset: -0.030,
    muzzleRadius: 0.08,
  },
  bodyPivotY: 0.42,
  sitDrop: 0.24,
  koPivotDrop: 0.36,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoSpine_2',
    neck: 'bone_23',
    head: 'bone_24',
    nose: 'bone_28',
    tail: [
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'tripoTail_5',
      'tripoTail_6',
      'tripoTail_7',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: [
        'tripo0_Left_Limb_0',
        'tripo0_Left_Limb_1',
        'tripo0_Left_Limb_2',
        'tripo0_Left_Limb_3',
        'tripo0_Left_Limb_4',
      ],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: [
        'tripo0_Right_Limb_0',
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
        'tripo0_Right_Limb_4',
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
      ],
      virtualTipOffset: [0.0467, -0.1169, -0.0156],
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

export type MakiPoseInputs = QuadrupedPoseInputs;
export type MakiTemplate = QuadrupedGlbTemplate;

export function loadMakiTemplate(customUrl?: string): Promise<MakiTemplate> {
  return loadQuadrupedTemplate(MAKI_PROFILE.modelFile, customUrl);
}

export function parseMakiTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MakiTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MakiGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MakiTemplate) {
    super(MAKI_PROFILE, preloadedTemplate);
  }
}
