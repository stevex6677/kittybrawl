import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of didi-anim.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * The v8 mesh is modeled with its ear tips at 0.92 model units (like Milky v8), so 47 keeps her
 * in-game ear height (43.2 local units) the same as the old stylized didi.glb (0.732 x 59).
 */
export const DIDI_LOCAL_SCALE = 47;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Didi's slender Devon Rex flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const DIDI_KO_LIFT = 0.19 * DIDI_LOCAL_SCALE;

/**
 * Didi v8 (`models/didi-anim.glb`, built in references/cats/didi/blender with the Milky v8 pipeline, see
 * docs/cat-3d-modeling.md §10b): a photorealistic Tripo HD v3.5 mesh generated standing with all four legs
 * apart, whiskers cut and the forequarter straightened in Blender, on the standard hand-built cat skeleton
 * (bone heat + weight fixes) with keyframed clips. The GLB is already aligned: +X forward, +Y up,
 * +Z = cat's right, head straight, floor at y = 0.
 *
 * - `root` (floor origin) -> `pelvis` -> `spine_01..05` -> `neck_01` -> `neck_02` -> `head`
 *   (`jaw`, `nose`, `ear_01_L/R` -> `ear_02_L/R`, wide capsules for the big Devon Rex ears); tail
 *   `tail_01..07` on the pelvis.
 * - Front legs `front_scapula / upperarm / forearm / paw / toe` on `spine_05`; hind legs
 *   `hind_thigh / shin / foot / toe` on the pelvis. `_L` = cat's left (-Z).
 * - Clips: `sit_idle` (5 s loop), `walk` / `trot` / `gallop` (in-place loops, played back by
 *   distance), `swat_L` / `swat_R` (0.4 s, scrubbed by the scratch progress).
 */
export const DIDI_PROFILE: QuadrupedGlbProfile = {
  id: 'didi',
  modelFile: 'models/didi-anim.glb',
  localScale: DIDI_LOCAL_SCALE,
  koLift: DIDI_KO_LIFT,
  // Dark espresso-brown wavy rex coat with crisp white blaze, bib and mittens
  albedoLift: [0.94, 0.92, 0.94],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.6,
  // Procedural upright sit, still used while blending into the keyframed `sit_idle` loop (which
  // takes over once she has sat down)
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
    tailFloorY: 0.03,
    tailCenterX: 0.1,
    tailStartDeg: 50,
  },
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
