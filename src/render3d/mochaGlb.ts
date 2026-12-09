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
 * and BREEDS.mocha.scale = 1.22). Mocha spans 1.000 model units nose-to-tail-tip along +X,
 * 0.754 units to the lynx ear tips, and 0.835 units to the tail tip (comparable to Maki's
 * 0.751 ear / 0.847 tail at scale 57). Scale 58 gives Mocha a slightly grander Maine Coon
 * gentle-giant presence alongside Milky and Maki.
 */
export const MOCHA_LOCAL_SCALE = 58;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Mocha's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MOCHA_KO_LIFT = 0.175 * MOCHA_LOCAL_SCALE;

/**
 * Bone names in mocha.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.021, 0)` and directly parents the tail (`tripoTail_0..6`),
 *   the real spine (`tripo1_Left_Limb_0..4`), HR (`tripo0_Right_Limb_0..3`), and HL (`tripo1_Right_Limb_0..4`).
 * - Spine: `tripo1_Left_Limb_0` (-0.092) -> `tripo1_Left_Limb_1` (-0.061) -> `tripo1_Left_Limb_2` (-0.033)
 *   -> `tripo1_Left_Limb_3` (+0.057) -> `tripo1_Left_Limb_4` (+0.146) -> `tripoHead_0` (+0.228 chest bridge).
 * - Front legs hang from `tripoHead_0`:
 *   - FL (`-Z`): `tripoSpine_0`, `bone_43..46` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `bone_37..41` [scapula, shoulder, elbow, wrist, toe]
 * - Neck / Head / Nose hang from `tripoHead_0`:
 *   - `tripoHead_1` (lower neck/mane) -> `tripoHead_2` (neck) -> `tripoHead_3` (skull) -> `tripoHead_4` (muzzle/nose).
 * - Hind legs hang from `tripoRoot`:
 *   - HL (`-Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, paw] (`tripo1_Right_Limb_4` is child toe tip)
 *   - HR (`+Z`): `tripo0_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail (`tripoTail_0..6`): pure tail chain from rump base `(-0.197, 0.447)` to plume tip `(-0.381, 0.782)`.
 */
export const MOCHA_PROFILE: QuadrupedGlbProfile = {
  id: 'mocha',
  modelFile: 'models/mocha.glb',
  localScale: MOCHA_LOCAL_SCALE,
  koLift: MOCHA_KO_LIFT,
  rotY: 0,
  // Warm lift between Maki (1.18) and Milky (1.32) so golden-caramel mane glows cleanly without blowing out cream muzzle
  albedoLift: [1.22, 1.22, 1.22],
  disableMipmaps: true,
  faceRound: {
    centerX: 0.355,
    centerY: 0.56,
    neckYBack: 0.49,
    neckYFront: 0.39,
    earFadeY0: 0.64,
    earFadeY1: 0.71,
    headScaleX: 1.15,
    headScaleZ: 0.96,
    radiusY: 0.145,
    radiusZ: 0.215,
    domeForward: 0.056,
    cheekPullback: 0.026,
    muzzleY: 0.474,
    muzzleOffset: -0.064,
    muzzleRadius: 0.052,
  },
  bodyPivotY: 0.41,
  sitDrop: 0.24,
  koPivotDrop: 0.35,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripo1_Left_Limb_0',
    spine1: 'tripo1_Left_Limb_3',
    neck: 'tripoHead_1',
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
      chain: ['tripoSpine_0', 'bone_43', 'bone_44', 'bone_45', 'bone_46'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_37', 'bone_38', 'bone_39', 'bone_40', 'bone_41'],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: [
        'tripo1_Right_Limb_0',
        'tripo1_Right_Limb_1',
        'tripo1_Right_Limb_2',
        'tripo1_Right_Limb_3',
      ],
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: [
        'tripo0_Right_Limb_0',
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
      ],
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
