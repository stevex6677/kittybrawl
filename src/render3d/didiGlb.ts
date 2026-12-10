import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of didi.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.didi.scale = 0.96). Didi spans 1.000 model units nose-to-tail-tip along +X,
 * 0.732 units to her oversized Devon Rex ear tips, and 0.756 units to the upright tail tip.
 */
export const DIDI_LOCAL_SCALE = 59;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Didi's slender Devon Rex flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const DIDI_KO_LIFT = 0.162 * DIDI_LOCAL_SCALE;

/**
 * Bone names in didi.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.033, 0)` and parents `tripoSpine_0` (pelvis hub)
 *   and `tripoTail_0` (rump tail base).
 * - Spine / Chest / Head:
 *   - `tripoSpine_0` `(-0.107, 0.408, -0.002)` -> `tripo0_Left_Limb_0` `(+0.100, 0.411, -0.002)`
 *     (mid-back spine, mislabeled as a limb) -> `tripo0_Left_Limb_1` `(+0.228, 0.415, -0.002)`
 *     (upper-chest bridge carrying both front legs and `tripoHead_0`).
 *   - `tripoHead_0` `(+0.338, 0.517, -0.002)` is the combined neck/skull pivot carrying all facial
 *     bones (`bone_7..19`) and both articulated Devon Rex ears (`tripoHead_1..2` left `-Z`,
 *     `bone_10..11` right `+Z`). Mapping `spine0 = tripo0_Left_Limb_0`, `spine1 = tripo0_Left_Limb_1`,
 *     and `neck = head = tripoHead_0` decouples gaze stabilization from the front legs.
 *   - `bone_14` sits right at the baby-pink nose tip `(+0.486, 0.489, -0.002)` for mouth/tongue placement.
 * - Front legs hang symmetrically from `tripo0_Left_Limb_1` (4-bone chains omitting terminal toe;
 *   white mitten vertices are skinned to `bone_23` / `bone_27` at `y = 0.0522`):
 *   - FL (`-Z`): `bone_20..23` [scapula, shoulder, elbow, wrist] + `virtualTipOffset`
 *   - FR (`+Z`): `bone_24..27` [scapula, shoulder, elbow, wrist] + `virtualTipOffset`
 * - Hind legs hang symmetrically from `tripoSpine_0` (complete 4-bone chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, paw]
 *   - HR (`+Z`): `tripo0_Right_Limb_0..3` [hip, knee, hock, paw]
 * - Tail: `tripoTail_0..4` (`(-0.221, 0.396)` to `(-0.482, 0.728)`). Its unused child `bone_41`
 *   accidentally received stray skin weights on the left ear rim (`~0.81` model units away), so
 *   `stripRemoteBoneWeights` removes `bone_41` influence beyond `0.35` model units and renormalizes.
 */
export const DIDI_PROFILE: QuadrupedGlbProfile = {
  id: 'didi',
  modelFile: 'models/didi.glb',
  localScale: DIDI_LOCAL_SCALE,
  koLift: DIDI_KO_LIFT,
  rotY: 0,
  // Warm espresso-black wavy coat + crisp snow-white blaze, chest bib & mittens: warm lift
  // brings out the subtle wavy chocolate-espresso Devon Rex ripples under ACES Filmic without
  // blowing out the snow-white blaze, chest bib, or four mittens.
  albedoLift: [1.36, 1.32, 1.28],
  disableMipmaps: true,
  stripRemoteBoneWeights: [{ bone: 'bone_41', maxDistance: 0.35 }],
  bodyPivotY: 0.38,
  sitFrontReach: 0.19,
  sitDrop: 0.24,
  koPivotDrop: 0.32,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripo0_Left_Limb_0',
    spine1: 'tripo0_Left_Limb_1',
    neck: 'tripoHead_0',
    head: 'tripoHead_0',
    nose: 'bone_8',
    earL: 'tripoHead_1',
    earR: 'bone_10',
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
      chain: ['bone_20', 'bone_21', 'bone_22', 'bone_23'],
      virtualTipOffset: [0.05, -0.0522, -0.002],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_24', 'bone_25', 'bone_26', 'bone_27'],
      virtualTipOffset: [0.05, -0.0522, 0.002],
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
        'tripo0_Right_Limb_0',
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
      ],
      offsets: [0.25, 0, -0.4],
    },
  ],
};

export type DidiPoseInputs = QuadrupedPoseInputs;
export type DidiTemplate = QuadrupedGlbTemplate;

export function loadDidiTemplate(customUrl?: string): Promise<DidiTemplate> {
  return loadQuadrupedTemplate(DIDI_PROFILE.modelFile, customUrl);
}

export function parseDidiTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<DidiTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class DidiGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: DidiTemplate) {
    super(DIDI_PROFILE, preloadedTemplate);
  }
}
