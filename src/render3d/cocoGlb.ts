import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of coco.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.coco.scale = 1.08). Coco spans 1.000 model units nose-to-tail-tip along +X,
 * 0.723 units to the ear tips, and 0.819 units to the tail tip (sitting smoothly between
 * Hana's 0.712 ear / 0.788 tail at scale 60 and Maki's 0.751 ear / 0.847 tail at scale 57).
 */
export const COCO_LOCAL_SCALE = 59;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Coco's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const COCO_KO_LIFT = 0.18 * COCO_LOCAL_SCALE;

/**
 * Bone names in coco.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.013, 0)` and parents `tripoSpine_0` `(0.010, 0.384, -0.002)`,
 *   which is the central pelvis/hub carrying `tripoSpine_1`, HL, HR, and the tail.
 * - Spine: `tripoSpine_1` (+0.119 mid-spine) -> `tripo0_Right_Limb_0` (+0.240 chest bridge carrying
 *   both front legs and neck). Using `tripoSpine_1` as `spine0` keeps hind hips/tail decoupled from
 *   mid-spine flex.
 * - Neck / Head / Nose hang from `tripo0_Right_Limb_0`:
 *   - `bone_4` (+0.267, 0.415) -> `tripoHead_0` (+0.307, 0.454 neck) -> `tripoHead_1` (+0.334, 0.490
 *     skull base, parent of all facial/ear bones) -> `tripoHead_2` (+0.482, 0.470 muzzle/mouth anchor).
 * - Front legs hang symmetrically from `tripo0_Right_Limb_0`:
 *   - FL (`-Z`): `bone_35..39` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `bone_40..44` [scapula, shoulder, elbow, wrist, toe]
 * - Hind legs hang symmetrically from `tripoSpine_0`:
 *   - HL (`-Z`): `tripo0_Left_Limb_0..3` [hip, knee, hock, toe]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, toe]
 * - Tail hangs from `tripoSpine_0`:
 *   - `tripoTail_0` (-0.193, 0.435) -> `tripoTail_1` (-0.322, 0.501) -> `tripoTail_2` (-0.291, 0.689)
 *     -> `tripo1_Left_Limb_0` (-0.416, 0.763 tail tip mislabeled as a hind limb).
 */
export const COCO_PROFILE: QuadrupedGlbProfile = {
  id: 'coco',
  modelFile: 'models/coco.glb',
  localScale: COCO_LOCAL_SCALE,
  koLift: COCO_KO_LIFT,
  rotY: 0,
  // Balanced lift so Coco's snow-white chest ruff, blaze & legs stay bright without highlight blowout
  // while keeping her seal-brown points rich and sapphire-blue eyes luminous
  albedoLift: [1.16, 1.16, 1.16],
  disableMipmaps: true,
  faceRound: {
    centerX: 0.355,
    centerY: 0.55,
    neckYBack: 0.48,
    neckYFront: 0.405,
    earFadeY0: 0.625,
    earFadeY1: 0.695,
    headScaleX: 1.2,
    headScaleZ: 0.94,
    radiusY: 0.145,
    radiusZ: 0.195,
    domeForward: 0.06,
    cheekPullback: 0.028,
    muzzleY: 0.484,
    muzzleOffset: -0.042,
    muzzleRadius: 0.065,
  },
  bodyPivotY: 0.39,
  sitFrontReach: 0.19,
  sitDrop: 0.225,
  koPivotDrop: 0.34,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_1',
    spine1: 'tripo0_Right_Limb_0',
    neck: 'tripoHead_0',
    head: 'tripoHead_1',
    nose: 'bone_19',
    tail: ['tripoTail_0', 'tripoTail_1', 'tripoTail_2', 'tripo1_Left_Limb_0'],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['bone_35', 'bone_36', 'bone_37', 'bone_38', 'bone_39'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_40', 'bone_41', 'bone_42', 'bone_43', 'bone_44'],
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

export type CocoPoseInputs = QuadrupedPoseInputs;
export type CocoTemplate = QuadrupedGlbTemplate;

export function loadCocoTemplate(customUrl?: string): Promise<CocoTemplate> {
  return loadQuadrupedTemplate(COCO_PROFILE.modelFile, customUrl);
}

export function parseCocoTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<CocoTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class CocoGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: CocoTemplate) {
    super(COCO_PROFILE, preloadedTemplate);
  }
}
