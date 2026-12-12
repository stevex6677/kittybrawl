import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of milky-anim.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * The v8 mesh is modeled with its ear tips at 0.92 model units (like the earlier milky.glb), so the
 * same scale keeps her height beside Maki v2 (43.7) and Momo (43.5).
 */
export const MILKY_LOCAL_SCALE = 47;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.2 * MILKY_LOCAL_SCALE;

/**
 * Milky v8 (`models/milky-anim.glb`, built in references/cats/milky/blender, see
 * docs/cat-3d-modeling.md): a Tripo HD v3.5 mesh generated standing with all four legs apart, on a
 * hand-built standard cat skeleton (bone heat + weight fixes) with keyframed clips. The GLB is
 * already aligned: +X forward, +Y up, +Z = cat's right, head straight, floor at y = 0.
 *
 * - `root` (floor origin) -> `pelvis` -> `spine_01..05` -> `neck_01` -> `neck_02` -> `head`
 *   (`jaw`, `nose`, `ear_01_L/R` -> `ear_02_L/R`); tail `tail_01..07` on the pelvis.
 * - Front legs `front_scapula / upperarm / forearm / paw / toe` on `spine_05`; hind legs
 *   `hind_thigh / shin / foot / toe` on the pelvis. `_L` = cat's left (-Z).
 * - Clips: `sit_idle` (5 s loop), `walk` / `trot` / `gallop` (in-place loops, played back by
 *   distance), `swat_L` / `swat_R` (0.4 s, scrubbed by the scratch progress).
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky-anim.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  // Rich dark charcoal-slate grey mackerel tabby coat matching Milky's real photos
  albedoLift: [0.88, 0.9, 0.94],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.6,
  // Procedural upright sit, still used for the seated Hairball Storm and while blending into the
  // keyframed `sit_idle` loop (which takes over once she has sat down)
  sitPitch: 0.98,
  sitDrop: 0.3,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.05,
    frontPawAhead: 0.04,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.12,
    tailRadius: 0.25,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 50,
  },
  // Hairball Storm is played sitting: front legs straight, neck stretched out level and the head
  // pushed forward
  vomitSit: {},
  koPivotDrop: 0.45,
  noseOffset: [-0.01, 0.035, 0.0],
  clips: {
    sit: 'sit_idle',
    gaits: [
      { name: 'walk', stride: 0.3438, speed: 0.4911 },
      { name: 'trot', stride: 0.5435, speed: 1.3043 },
      { name: 'gallop', stride: 1.0, speed: 3.3333 },
    ],
    swat: { left: 'swat_L', right: 'swat_R' },
  },
  bones: {
    root: 'root',
    spine0: 'spine_02',
    spine1: 'spine_04',
    neck: 'neck_01',
    head: 'head',
    nose: 'nose',
    earL: 'ear_01_L',
    earR: 'ear_01_R',
    tail: ['tail_01', 'tail_02', 'tail_03', 'tail_05', 'tail_07'],
  },
  legDefs: [
    {
      key: 'FL',
      front: true,
      side: -1,
      chain: ['front_scapula_L', 'front_upperarm_L', 'front_forearm_L', 'front_paw_L', 'front_toe_L'],
      offsets: [0, 0, 0],
    },
    {
      key: 'FR',
      front: true,
      side: 1,
      chain: ['front_scapula_R', 'front_upperarm_R', 'front_forearm_R', 'front_paw_R', 'front_toe_R'],
      offsets: [0.5, 0.5, 0.1],
    },
    {
      key: 'HL',
      front: false,
      side: -1,
      chain: ['hind_thigh_L', 'hind_shin_L', 'hind_foot_L', 'hind_toe_L'],
      offsets: [0.75, 0.5, 0.5],
    },
    {
      key: 'HR',
      front: false,
      side: 1,
      chain: ['hind_thigh_R', 'hind_shin_R', 'hind_foot_R', 'hind_toe_R'],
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
