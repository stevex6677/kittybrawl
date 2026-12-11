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
 * Milky v3 (photorealistic HD v3.5 front-3/4 rebuild, matching Maki v2's exact HD pipeline)
 * spans ~0.92 units to the ear tips and 1.00 units to the tail tip (vs Maki v2's 0.892 / 1.000
 * at scale 49). Scale 47 aligns Milky's ear height (43.4) and tail height (47.0) cleanly beside
 * Maki v2 (43.7) and Momo (43.5).
 */
export const MILKY_LOCAL_SCALE = 47;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.195 * MILKY_LOCAL_SCALE;

/**
 * Bone names in milky.glb (Three.js strips the `tripo::` colons), verified by 3D rest coordinates
 * after aligning forward along +X with `rotY = -0.18` (-10.3°), centering on Z = 0 via
 * `offsetZ = 0.055`, and straightening the head with `headRestYaw = 0.43` (+24.6°) so torso,
 * front paws, and face align dead straight along +X (matching Maki v2's HD v3.5 setup):
 * - `tripoRoot` sits at floor origin `(0, 0.025, 0)` and parents `tripoSpine_0` (pelvis, carrying
 *   the spine `tripoSpine_1 -> tripoSpine_2`, the tail `bone_22 -> tripoTail_0..2`, and both hind
 *   legs `bone_26 -> tripo1_Left_Limb_0..3` and `tripo1_Right_Limb_0`).
 * - Spine: lumbar `tripoSpine_1` -> chest bridge `tripoSpine_2` carrying both front legs and
 *   `tripoHead_0`.
 * - Neck / Head / Nose / Ears: `tripoHead_0` (neck) -> `tripoHead_1` (skull pivot straightened by
 *   `headRestYaw`) -> `bone_9` (muzzle/nose); `earL = bone_7`, `earR = bone_8`.
 * - Front legs (complete 5-bone `[scapula, shoulder, elbow, wrist, ankle]` chains with child toe):
 *   - FL (`-Z`): `tripoSpine_3`, `tripo0_Left_Limb_0..3`
 *   - FR (`+Z`): `bone_16`, `tripo0_Right_Limb_0..3`
 * - Hind legs:
 *   - HL (`-Z`): complete 4-bone chain `tripo1_Left_Limb_0..3`
 *   - HR (`+Z`): single hip bone `tripo1_Right_Limb_0` (smooth hip swing/tuck fallback)
 * - Tail: `tripoTail_0..2` (3-bone upright ringed tail chain, skipping pelvis hub `bone_22`).
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  rotY: -0.18,
  offsetZ: 0.055,
  headRestYaw: 0.43,
  // Rich dark charcoal-slate grey mackerel tabby coat matching Milky's real photos
  // (IMG_2380/2381/2382 & ref_photo_face) with crisp 4K fur relief matching Maki v2.
  albedoLift: [0.88, 0.9, 0.94],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  // Auto-rig left 64 front-paw vertices weighted to the hind-left paw bone `tripo1_Left_Limb_3`
  stripRemoteBoneWeights: [{ bone: 'tripo1_Left_Limb_3', maxDistance: 0.22 }],
  bodyPivotY: 0.52,
  sitFrontReach: 0.16,
  sitDrop: 0.26,
  koPivotDrop: 0.4,
  // Pull interior mouth/tongue anchor cleanly inside the snout
  noseOffset: [-0.045, -0.025, 0.0],
  bones: {
    root: 'tripoRoot',
    spine0: 'tripoSpine_1',
    spine1: '',
    neck: 'tripoHead_1',
    head: 'tripoHead_1',
    nose: 'bone_9',
    earL: 'bone_7',
    earR: 'bone_8',
    tail: ['tripoTail_0', 'tripoTail_1', 'tripoTail_2'],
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
      chain: ['tripo1_Right_Limb_0'],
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
