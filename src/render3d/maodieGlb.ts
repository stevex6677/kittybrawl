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
 * Maodie spans 1.000 model units nose-to-tail-tip along +X, 0.688 units to the folded-ear dome
 * crown, and 0.869 units to the upright ringed tail tip (vs Milky's 0.710 ear tips / 0.801 tail
 * at scale 60, and Maki's 0.751 / 0.847 at scale 57). Scale 58 aligns Maodie's body volume and
 * head crown height with Milky & Maki.
 */
export const MAODIE_LOCAL_SCALE = 58;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Maodie's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MAODIE_KO_LIFT = 0.178 * MAODIE_LOCAL_SCALE;

/**
 * Bone names in maodie.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates:
 * - `tripoRoot` sits at floor origin `(0, 0.026, 0)` and parents `tripoSpine_0`, `tripo1_Left_Limb_0`,
 *   `tripo1_Right_Limb_0`, and `tripoTail_0`.
 * - Spine / Chest / Head:
 *   - `tripoSpine_0` `(-0.064, 0.393, 0)` -> `tripoHead_0` `(+0.213, 0.417, 0)` (upper-chest bridge
 *     carrying BOTH front legs and `tripoHead_1`) -> `tripoHead_1` `(+0.287, 0.491, 0)` (neck/skull
 *     base carrying all face, folded-ear, eye, and muzzle bones).
 *   - Mapping `spine1 = tripoHead_0` and `neck = head = tripoHead_1` ensures head gaze stabilization
 *     never tilts the front legs, while spine flex naturally rocks the chest.
 *   - `bone_13` sits at the nose tip `(+0.455, 0.503, 0)` (verts `x ∈ [0.490, 0.500]`).
 * - Front legs (4-bone chains omitting terminal toe; paw vertices are skinned to the wrist `*_3`):
 *   - FL (`-Z`): `tripo0_Left_Limb_0..3` [scapula, shoulder, elbow, wrist] + `virtualTipOffset`
 *   - FR (`+Z`): `tripo0_Right_Limb_0..3` [scapula, shoulder, elbow, wrist] + `virtualTipOffset`
 * - Hind legs (complete 4-bone chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` [hip, knee, hock, toe]
 *   - HR (`+Z`): `tripo1_Right_Limb_0..3` [hip, knee, hock, toe]
 * - Tail: `tripoTail_0..3` (base to upright ringed tip).
 */
export const MAODIE_PROFILE: QuadrupedGlbProfile = {
  id: 'maodie',
  modelFile: 'models/maodie.glb',
  localScale: MAODIE_LOCAL_SCALE,
  koLift: MAODIE_KO_LIFT,
  rotY: 0,
  // Warm cream/apricot tabby coat stays crisp and cozy without washing out the pale muzzle & paws
  albedoLift: [1.16, 1.16, 1.16],
  disableMipmaps: true,
  bodyPivotY: 0.39,
  sitFrontReach: 0.20,
  sitDrop: 0.235,
  koPivotDrop: 0.34,
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: 'tripoHead_0',
    neck: 'tripoHead_1',
    head: 'tripoHead_1',
    nose: 'bone_7',
    tail: ['tripoTail_0', 'tripoTail_1', 'tripoTail_2', 'tripoTail_3'],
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
      ],
      virtualTipOffset: [0.05, -0.0497, -0.003],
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
      ],
      virtualTipOffset: [0.05, -0.0497, 0.003],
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
