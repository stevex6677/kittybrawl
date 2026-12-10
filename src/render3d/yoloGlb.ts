import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of yolo.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.yolo.scale = 1.04). Yolo spans 1.000 model units nose-to-tail-tip along +X,
 * 0.760 units to the ear tips, and 0.856 units to the tail tip (matching Pico/Hana's
 * cobby plush stature with round cheeks and sleek obsidian coat).
 */
export const YOLO_LOCAL_SCALE = 58;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Yolo's plush flank cleanly on the floor once the KO roll turns him 90 degrees onto his side.
 */
export const YOLO_KO_LIFT = 0.185 * YOLO_LOCAL_SCALE;

/**
 * Bone names in yolo.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.0395, 0)` and directly parents `tripoSpine_0`
 *   `(-0.0722, 0.3714)`, both hind legs (`tripo1_Left_Limb_0`, `tripo1_Right_Limb_0`), and
 *   the tail base (`bone_62`), so flexing `tripoSpine_0` / `tripoSpine_1` keeps the hips and tail decoupled.
 * - Spine: `tripoSpine_0` (-0.0722 lumbar) -> `tripoSpine_1` (+0.0527 mid-back) -> `tripoSpine_2`
 *   (+0.1737 chest bridge carrying both front legs and the neck).
 * - Neck / Head / Nose / Ears hang from `tripoSpine_2`:
 *   - `tripoHead_0` (+0.2909, 0.4104 neck) -> `tripoHead_1` -> `tripoHead_2` (+0.3026, 0.5705 skull pivot
 *     carrying all facial & ear bones) -> `tripoHead_7` (+0.4392, 0.4885 centered interior muzzle anchor).
 *   - Left ear (`-Z`): `bone_28` (+0.3455, 0.6603, -0.0996) -> `bone_29` -> `bone_30`.
 *   - Right ear (`+Z`): `bone_7` (+0.3455, 0.6603, +0.0957) -> `bone_8` -> `bone_9`.
 * - Front legs hang symmetrically from `tripoSpine_2` (complete 5-bone chains):
 *   - FL (`-Z`): `bone_44`, `tripo0_Left_Limb_0..3` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `tripoSpine_3`, `tripo0_Right_Limb_0..3` [scapula, shoulder, elbow, wrist, toe]
 *     (Tripo auto-rig labeled the FR scapula `tripoSpine_3`, verified at `(+0.2362, 0.4807, +0.0527)`).
 * - Hind legs hang symmetrically from `tripoRoot` (complete 4-bone chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, paw]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail hangs from `tripoRoot` (complete 7-bone chain from rump base to blunt tip):
 *   - `bone_62` (-0.2089, 0.4416) -> `tripoTail_0..4` -> `bone_68` (-0.3729, 0.7969).
 */
export const YOLO_PROFILE: QuadrupedGlbProfile = {
  id: 'yolo',
  modelFile: 'models/yolo.glb',
  localScale: YOLO_LOCAL_SCALE,
  koLift: YOLO_KO_LIFT,
  rotY: 0,
  // Velvet obsidian-black coat: gentle neutral-cool lift preserves clear cheek/paw contours
  // under ACES Filmic without washing the black coat out to grey, while keeping the golden eyes vivid.
  albedoLift: [1.15, 1.15, 1.18],
  disableMipmaps: true,
  bodyPivotY: 0.37,
  sitFrontReach: 0.21,
  sitDrop: 0.255,
  koPivotDrop: 0.33,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoSpine_1',
    neck: 'tripoHead_0',
    head: 'tripoHead_2',
    nose: 'tripoHead_7',
    earL: 'bone_28',
    earR: 'bone_7',
    tail: [
      'bone_62',
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'bone_68',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: [
        'bone_44',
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
        'tripoSpine_3',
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

export type YoloPoseInputs = QuadrupedPoseInputs;
export type YoloTemplate = QuadrupedGlbTemplate;

export function loadYoloTemplate(customUrl?: string): Promise<YoloTemplate> {
  return loadQuadrupedTemplate(YOLO_PROFILE.modelFile, customUrl);
}

export function parseYoloTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<YoloTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class YoloGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: YoloTemplate) {
    super(YOLO_PROFILE, preloadedTemplate);
  }
}
