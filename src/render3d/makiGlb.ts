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
 * Maki v2 (photorealistic HD v3.5 rebuild) spans 1.018 model units nose-to-tail along +X,
 * 0.892 units to the ear tips, and 1.000 units to the tail tip (vs Milky's 0.710 ear / 0.801 tail at scale 60).
 * Scale 49 aligns Maki's ear & tail height cleanly with Milky/Mocha while preserving her tall, fluffy stature.
 */
export const MAKI_LOCAL_SCALE = 49;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Maki's flank on the floor once the KO roll has turned him 90 degrees onto his side.
 */
export const MAKI_KO_LIFT = 0.19 * MAKI_LOCAL_SCALE;

/**
 * Bone names in maki.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates
 * after aligning the torso along +X with `rotY = -0.375` (-21.5°) and `offsetZ = 0.033`
 * (coordinates below were measured with an older alignment and are approximate):
 * - `tripoRoot` sits at floor origin `(0, 0.0449, 0)` and parents `tripoHead_0` (actually the PELVIS
 *   at `(-0.283, 0.503, -0.025)`, carrying the spine, tail, and both hind legs).
 * - Spine: `tripoSpine_0` `(+0.029, 0.471, +0.005)` carries both front legs and the neck (`bone_3`).
 * - Neck / Head / Nose: `bone_3` `(+0.276, 0.525, -0.026)` parents both `bone_4 -> bone_5` (skull/muzzle/ears)
 *   and `bone_6 -> bone_7` (fluffy neck/cheek ruff). Mapping `neck = head = bone_3` keeps the head and
 *   cheek ruff moving as one cohesive unit with zero jaw/ruff shear; `nose = bone_5` + `noseOffset`
 *   anchors the licking tongue right inside the muzzle.
 * - Front legs (3-bone `[shoulder, elbow, wrist]` chains with virtual toe tips resting at y ≈ 0):
 *   - FL (`-Z`): `tripoSpine_1` -> `tripo1_Right_Limb_0` -> `tripo1_Right_Limb_1`
 *   - FR (`+Z`): `bone_11` -> `tripo1_Left_Limb_0` -> `tripo1_Left_Limb_1`
 * - Hind legs (complete 4-bone `[hip, knee, hock, toe]` chains):
 *   - HL (`-Z`): `tripo0_Right_Limb_0..3`
 *   - HR (`+Z`): `tripo0_Left_Limb_0..3`
 * - Tail: `tripoTail_0..5` (6-bone feathered plume chain).
 */
export const MAKI_PROFILE: QuadrupedGlbProfile = {
  id: 'maki',
  modelFile: 'models/maki.glb',
  localScale: MAKI_LOCAL_SCALE,
  koLift: MAKI_KO_LIFT,
  // Aligns the torso (not just the face) with +X: a least-squares fit of the torso midline from
  // hips to shoulders. The source mesh's body is turned ~7° from its face, so the older face-only
  // alignment (rotY -0.25) left the hips off to one side, which showed badly once he sat up.
  // headRestYaw turns the head back by the same 7° so he still looks straight ahead.
  rotY: -0.375,
  offsetZ: 0.033,
  headRestYaw: 0.435,
  // Balanced lift so Maki's snow-white shaggy ruff keeps crisp fur-strand relief without blowing out
  albedoLift: [1.10, 1.10, 1.10],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  // Long, lithe body while walking (the source sculpt is short and stocky): spreads the pelvis
  // hub and the mid-spine 1.6x apart, adding ~0.19 model units of waist
  torsoStretch: { bones: ['tripoHead_0', 'tripoSpine_0'], scale: 1.6 },
  bodyPivotY: 0.48,
  // Natural upright sit (chest tall, front paws together, tail wrapped on the floor), as upright
  // as the front legs can reach with the rump resting on the floor
  sitPitch: 1.05,
  sitDrop: 0.32,
  sitHindLift: 0,
  sitUpright: {
    frontPawHalfGap: 0.045,
    frontPawAhead: 0.04,
    hindForward: 0.15,
    hindBehind: 0.07,
    // Curved back: keeps the chest and head forward over the front paws
    spineCurl: 0.35,
    tailRadius: 0.22,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 60,
  },
  koPivotDrop: 0.38,
  backAnchorX: -0.04,
  noseOffset: [0.075, -0.168, -0.018],
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_0',
    spine1: '',
    neck: 'bone_3',
    head: 'bone_3',
    nose: 'bone_5',
    tail: [
      'tripoTail_0',
      'tripoTail_1',
      'tripoTail_2',
      'tripoTail_3',
      'tripoTail_4',
      'tripoTail_5',
    ],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['tripoSpine_1', 'tripo1_Right_Limb_0', 'tripo1_Right_Limb_1'],
      virtualTipOffset: [0.047, -0.075, 0.002],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['bone_11', 'tripo1_Left_Limb_0', 'tripo1_Left_Limb_1'],
      virtualTipOffset: [0.046, -0.079, 0.007],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: [
        'tripo0_Right_Limb_0',
        'tripo0_Right_Limb_1',
        'tripo0_Right_Limb_2',
        'tripo0_Right_Limb_3',
      ],
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: [
        'tripo0_Left_Limb_0',
        'tripo0_Left_Limb_1',
        'tripo0_Left_Limb_2',
        'tripo0_Left_Limb_3',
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
