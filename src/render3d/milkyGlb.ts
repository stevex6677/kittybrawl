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
 * after aligning the torso along +X with `rotY = -0.337` (-19.3°), centering it on Z = 0 via
 * `offsetZ = 0.035`, and straightening the head with `headRestYaw = 0.587` (+33.6°) so torso
 * and face both point dead straight along +X (matching Maki v2's HD v3.5 setup):
 * - `tripoRoot` sits at floor origin `(0, 0.025, 0)` and parents `tripoSpine_0` (pelvis, carrying
 *   the spine `tripoSpine_1 -> tripoSpine_2`, the tail `bone_22 -> tripoTail_0..2`, and both hind
 *   legs `bone_26 -> tripo1_Left_Limb_0..3` and `tripo1_Right_Limb_0 -> tripo1_Right_Limb_1..4`).
 * - Spine: lumbar `tripoSpine_1` -> chest bridge `tripoSpine_2` carrying both front legs and
 *   `tripoHead_0`.
 * - Neck / Head / Nose / Ears: `tripoHead_0` (neck) -> `tripoHead_1` (skull pivot straightened by
 *   `headRestYaw`) -> `bone_9` (muzzle/nose); `earL = bone_7`, `earR = bone_8`.
 * - Front legs (4-bone `[shoulder, elbow, wrist, ankle]` chains; the scapulas `tripoSpine_3` /
 *   `bone_16` and child toes `*_Limb_4` ride along):
 *   - FL (`-Z`): `tripo0_Left_Limb_0..3`
 *   - FR (`+Z`): `tripo0_Right_Limb_0..3`
 * - Hind legs (4-bone `[hip, knee, hock, toe]` chains):
 *   - HL (`-Z`): `tripo1_Left_Limb_0..3` (under the haunch bone `bone_26`)
 *   - HR (`+Z`): `tripo1_Right_Limb_1..4` (under the haunch bone `tripo1_Right_Limb_0`). Tripo's
 *     auto-rig left this whole leg on the single bone `tripo1_Right_Limb_0`, so it sat as a stiff
 *     stick; `tripo1_Right_Limb_1..4` were baked into the GLB by mirroring the left chain across
 *     the hind-leg symmetry plane (aligned `z = 0.06`) and copying the mirrored left-leg skin
 *     weights (see docs/cat-3d-modeling.md).
 * - Tail: `tripoTail_0..2` (3-bone upright ringed tail chain, skipping pelvis hub `bone_22`).
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  // Aligns the torso (not just the face) with +X: a least-squares fit of the torso midline from
  // hips to shoulders. The source mesh's body is turned ~9° from its face, so the older face-only
  // alignment (rotY -0.18) left the hips off to one side, which showed badly once she sat up.
  // headRestYaw turns the head back by the same 9° so she still looks straight ahead.
  rotY: -0.337,
  offsetZ: 0.035,
  headRestYaw: 0.587,
  // Rich dark charcoal-slate grey mackerel tabby coat matching Milky's real photos
  // (IMG_2380/2381/2382 & ref_photo_face) with crisp 4K fur relief matching Maki v2.
  albedoLift: [0.88, 0.9, 0.94],
  roughness: 0.86,
  normalScale: 0.9,
  disableMipmaps: true,
  // Auto-rig left 64 front-paw vertices weighted to the hind-left paw bone `tripo1_Left_Limb_3`
  stripRemoteBoneWeights: [{ bone: 'tripo1_Left_Limb_3', maxDistance: 0.22 }],
  // Long, lithe body while walking (the source sculpt is short and stocky): spreads pelvis,
  // lumbar and chest bones 1.6x along the spine, adding ~0.19 model units of waist
  torsoStretch: { bones: ['tripoSpine_0', 'tripoSpine_1', 'tripoSpine_2'], scale: 1.6 },
  bodyPivotY: 0.52,
  // Natural upright sit (chest tall, front paws together, tail wrapped on the floor). Pitch and
  // drop are as upright as her front legs can reach and the rump can sink without skin tearing
  // at the shoulders; the hind lift keeps her flat hind feet from sinking into the floor.
  sitPitch: 0.95,
  sitDrop: 0.34,
  sitHindLift: 0.032,
  sitUpright: {
    frontPawHalfGap: 0.04,
    // Paws just ahead of the shoulders (legs straight and vertical), a curved back, and a slightly
    // lowered head: no puffed-out chest or thrown-back head
    frontPawAhead: 0.04,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.15,
    tailRadius: 0.25,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    // Her tail is short: drop it diagonally to the side so it still reaches around the haunch
    tailStartDeg: 60,
  },
  // Hairball Storm is played sitting: front legs straight, neck stretched out level and the head
  // pushed forward (the rig defaults are tuned on Milky)
  vomitSit: {},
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
      chain: [
        'tripo1_Right_Limb_1',
        'tripo1_Right_Limb_2',
        'tripo1_Right_Limb_3',
        'tripo1_Right_Limb_4',
      ],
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
