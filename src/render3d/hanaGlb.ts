import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of hana.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * Hana spans 1.000 model units nose-to-tail-tip along +X, 0.712 units to the ear tips,
 * and 0.788 units to the tail tip (matching Milky's 0.710 ear / 0.801 tail at scale 60,
 * and aligning with Maki's 0.751 ear at scale 57).
 */
export const HANA_LOCAL_SCALE = 60;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Hana's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const HANA_KO_LIFT = 0.185 * HANA_LOCAL_SCALE;

/**
 * Bone names in hana.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.021, 0)` and parents `tripoSpine_0`, `tripoTail_0`,
 *   `bone_32` (HL hip socket), and `bone_38` (HR hip socket).
 * - Spine: `tripoSpine_0` (-0.201) -> `tripoSpine_1` (-0.092) -> `tripo0_Right_Limb_0` (+0.037,
 *   thoracic spine mislabeled as a limb) -> `tripoHead_0` (+0.162 chest bridge).
 * - Neck / Head / Nose hang from `tripoHead_0`:
 *   - `tripoHead_1` (+0.256 neck) -> `tripoHead_2` (+0.295 skull base, parent of facial/ear bones)
 *   - `bone_8` (+0.396, 0.443, 0.002 muzzle/nose center).
 * - Front legs hang symmetrically from `tripoHead_0`:
 *   - FL (`-Z`): `bone_16..20` [scapula, shoulder, elbow, wrist, paw] (with extra toe tip `bone_21`)
 *   - FR (`+Z`): `bone_22..26` [scapula, shoulder, elbow, wrist, paw]
 * - Hind legs hang symmetrically from `bone_32` / `bone_38`:
 *   - HL (`-Z`): `tripo0_Left_Limb_0..3` [hip, knee, hock, paw] (with toe tip `tripo0_Left_Limb_4`)
 *   - HR (`+Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, paw] (with toe tip `tripo1_Left_Limb_4`)
 * - Tail: `tripoTail_0..4` (pure tail chain parented to `tripoRoot`).
 */
export const HANA_PROFILE: QuadrupedGlbProfile = {
  id: 'hana',
  modelFile: 'models/hana.glb',
  localScale: HANA_LOCAL_SCALE,
  koLift: HANA_KO_LIFT,
  rotY: 0,
  // Balanced lift so Hana's snow-white ruff & paws stay crisp while keeping orange & black patches rich
  albedoLift: [1.18, 1.18, 1.18],
  disableMipmaps: true,
  faceRound: {
    centerX: 0.35,
    centerY: 0.53,
    neckYBack: 0.465,
    neckYFront: 0.39,
    earFadeY0: 0.615,
    earFadeY1: 0.685,
    headScaleX: 1.24,
    headScaleZ: 0.92,
    radiusY: 0.145,
    radiusZ: 0.18,
    domeForward: 0.068,
    cheekPullback: 0.03,
    muzzleY: 0.47,
    muzzleOffset: -0.032,
    muzzleRadius: 0.075,
  },
  bodyPivotY: 0.38,
  sitDrop: 0.24,
  koPivotDrop: 0.34,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripo0_Right_Limb_0',
    neck: 'tripoHead_1',
    head: 'tripoHead_2',
    nose: 'bone_8',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['bone_16', 'bone_17', 'bone_18', 'bone_19', 'bone_20'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_22', 'bone_23', 'bone_24', 'bone_25', 'bone_26'],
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
        'tripo1_Left_Limb_0',
        'tripo1_Left_Limb_1',
        'tripo1_Left_Limb_2',
        'tripo1_Left_Limb_3',
      ],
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
