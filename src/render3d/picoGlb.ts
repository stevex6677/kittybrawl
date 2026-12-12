import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

/**
 * Scale of pico-anim.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31
 * and BREEDS.pico.scale = 1.06). The v8 mesh is modeled with its ear tips at 0.752 model units,
 * the same height as the earlier pico.glb, so the scale and HP-bar offsets are unchanged.
 */
export const PICO_LOCAL_SCALE = 58;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Pico's flank cleanly on the floor once the KO roll turns him 90 degrees onto his side.
 */
export const PICO_KO_LIFT = 0.165 * PICO_LOCAL_SCALE;

/**
 * Pico v8 (`models/pico-anim.glb`, built in references/cats/pico/blender with the Milky v8
 * pipeline, see docs/cat-keyframe-rig-playbook.md): a Tripo HD v3.5 British Blue mesh generated
 * standing with all four legs apart, on the hand-built standard cat skeleton (bone heat + weight
 * fixes) with keyframed clips. The GLB is already aligned: +X forward, +Y up, +Z = cat's right,
 * head straight, floor at y = 0.
 *
 * - `root` (floor origin) -> `pelvis` -> `spine_01..05` -> `neck_01` -> `neck_02` -> `head`
 *   (`jaw`, `nose`, `ear_01_L/R` -> `ear_02_L/R`); tail `tail_01..07` on the pelvis.
 * - Front legs `front_scapula / upperarm / forearm / paw / toe` on `spine_05`; hind legs
 *   `hind_thigh / shin / foot / toe` on the pelvis. `_L` = cat's left (-Z).
 * - Clips: `sit_idle` (5 s loop), `walk` / `trot` / `gallop` (in-place loops, played back by
 *   distance), `swat_L` / `swat_R` (0.4 s, scrubbed by the scratch progress). Strides are
 *   Milky's scaled by Pico's shorter legs (x0.78).
 */
export const PICO_PROFILE: QuadrupedGlbProfile = {
  id: 'pico',
  modelFile: 'models/pico-anim.glb',
  localScale: PICO_LOCAL_SCALE,
  koLift: PICO_KO_LIFT,
  // Cool blue-grey British Shorthair coat with copper-amber eyes
  albedoLift: [0.9, 0.92, 0.98],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.485,
  // Procedural upright sit, still used while blending into the keyframed `sit_idle` loop
  sitPitch: 0.98,
  sitDrop: 0.245,
  sitHindLift: 0.008,
  sitUpright: {
    frontPawHalfGap: 0.04,
    frontPawAhead: 0.033,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.1,
    tailRadius: 0.2,
    tailFloorY: 0.03,
    tailCenterX: 0.08,
    tailStartDeg: 50,
  },
  koPivotDrop: 0.37,
  noseOffset: [-0.022, 0.029, 0.0],
  clips: {
    sit: 'sit_idle',
    gaits: [
      { name: 'walk', stride: 0.2681, speed: 0.383 },
      { name: 'trot', stride: 0.4239, speed: 1.0174 },
      { name: 'gallop', stride: 0.78, speed: 2.6 },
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
