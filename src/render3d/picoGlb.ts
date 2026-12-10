import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of pico.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.pico.scale = 1.06). Pico spans 1.000 model units nose-to-tail-tip along +X,
 * 0.752 units to the ear tips, and 0.834 units to the tail tip (matching Coco/Hana's
 * medium-plush stature with stockier British Shorthair cheeks and chest).
 */
export const PICO_LOCAL_SCALE = 58;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Pico's chubby flank cleanly on the floor once the KO roll turns him 90 degrees onto his side.
 */
export const PICO_KO_LIFT = 0.185 * PICO_LOCAL_SCALE;

/**
 * Bone names in pico.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.013, 0)` and parents `tripoSpine_0` `(-0.194, 0.342, -0.002)`,
 *   the pelvis hub carrying the spine, both hind legs, the tail, and belly bones (`bone_47..50`).
 * - Spine: `tripoSpine_1` (-0.092 lumbar) -> `tripoSpine_2` (+0.057 mid-back) -> `tripoHead_0`
 *   (+0.205 chest bridge carrying both front legs and neck). Using `tripoSpine_1` / `tripoSpine_2`
 *   keeps hind hips and tail decoupled from mid-spine flex while preserving a smooth S-curve.
 * - Neck / Head / Nose hang from `tripoHead_0`:
 *   - `tripoHead_1` (+0.322, 0.477 neck) -> `tripoHead_2` (+0.322, 0.551 skull pivot carrying all
 *     facial & ear bones `tripoHead_3..5`, `bone_20..28`) -> `tripoHead_5` (+0.443, 0.505 muzzle/mouth anchor).
 * - Front legs hang symmetrically from `tripoHead_0` (complete 5-bone chains):
 *   - FL (`-Z`): `tripo0_Left_Limb_0..4` [scapula, shoulder, elbow, wrist, toe]
 *   - FR (`+Z`): `tripo0_Right_Limb_0..4` [scapula, shoulder, elbow, wrist, toe]
 * - Hind legs hang symmetrically from `tripoSpine_0` (4-bone chains; `*_4` is child toe tip):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, paw]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail hangs from `tripoSpine_0` (complete 7-bone chain from rump base to blunt tip):
 *   - `bone_40` (-0.232, 0.423) -> `bone_41` (-0.291, 0.458) -> `tripoTail_0..4` (tip `-0.396, 0.786`).
 */
export const PICO_PROFILE: QuadrupedGlbProfile = {
  id: 'pico',
  modelFile: 'models/pico.glb',
  localScale: PICO_LOCAL_SCALE,
  koLift: PICO_KO_LIFT,
  rotY: 0,
  // Rich cool blue-grey British Shorthair tone: pico.glb's basecolor is already bright, so a
  // gentle cool slate multiplier keeps his blue-grey coat rich and unmistakable under ACES Filmic
  // without washing him out to pale silver, while keeping his copper-amber eyes warm and vivid
  albedoLift: [0.86, 0.9, 0.98],
  disableMipmaps: true,
  bodyPivotY: 0.36,
  sitFrontReach: 0.21,
  sitDrop: 0.265,
  koPivotDrop: 0.33,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_1',
    spine1: 'tripoSpine_2',
    neck: 'tripoHead_1',
    head: 'tripoHead_2',
    nose: 'tripoHead_5',
    earL: 'bone_28',
    earR: 'bone_27',
    tail: [
      'bone_40',
      'bone_41',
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

export type PicoPoseInputs = QuadrupedPoseInputs;
export type PicoTemplate = QuadrupedGlbTemplate;

export function loadPicoTemplate(customUrl?: string): Promise<PicoTemplate> {
  return loadQuadrupedTemplate(PICO_PROFILE.modelFile, customUrl);
}

export function parsePicoTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<PicoTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class PicoGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: PicoTemplate) {
    super(PICO_PROFILE, preloadedTemplate);
  }
}
