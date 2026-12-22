import { STANDARD_CAT_SKELETON } from './standardCatSkeleton';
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
 * The v10 mesh is modeled with its ear tips at 0.92 model units (like the earlier milky.glb), so the
 * same scale keeps her height beside Maki v2 (43.7) and Momo (43.5).
 */
export const MILKY_LOCAL_SCALE = 47;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank cleanly on the floor once the KO roll turns her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.2 * MILKY_LOCAL_SCALE;

/**
 * Milky v10 (`models/milky-anim.glb`, built in references/cats/milky/v10, see
 * docs/cat-3d-modeling.md §3c): a Tripo HD v3.5 multiview mesh generated standing with all four legs
 * apart, its face matched to the owner's photo, on a hand-built standard cat skeleton (bone heat + weight fixes) with keyframed clips. The GLB is
 * already aligned: +X forward, +Y up, +Z = cat's right, head straight, floor at y = 0.
 *
 * - `root` (floor origin) -> `pelvis` -> `spine_01..05` -> `neck_01` -> `neck_02` -> `head`
 *   (`jaw`, `nose`, `ear_01_L/R` -> `ear_02_L/R`); tail `tail_01..07` on the pelvis.
 * - Front legs `front_scapula / upperarm / forearm / paw / toe` on `spine_05`; hind legs
 *   `hind_thigh / shin / foot / toe` on the pelvis. `_L` = cat's left (-Z).
 * - Clips: `sit_down` (0.45 s, scrubbed in both directions), `sit_idle` (5 s loop),
 *   `walk` / `trot` / `gallop` (in-place loops, played back by distance),
 *   `swat_L` / `swat_R` (0.4 s, scrubbed by the scratch progress).
 */
export const MILKY_PROFILE: QuadrupedGlbProfile = {
  id: 'milky',
  modelFile: 'models/milky-anim.glb',
  localScale: MILKY_LOCAL_SCALE,
  koLift: MILKY_KO_LIFT,
  // The GLB's coat is already lifted for the arena light; this only cools it to slate grey
  albedoLift: [1.02, 1.07, 1.13],
  roughness: 0.86,
  useRoughnessMap: true,
  normalScale: 0.8,
  bodyPivotY: 0.6,
  // Keep the procedural Hairball Storm and grooming poses close to the baked sit
  // (0.383 pelvis drop, wrists 0.06 either side of center).
  sitPitch: 0.98,
  sitDrop: 0.38,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.06,
    frontPawAhead: 0.04,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.105,
    hindBehind: 0.075,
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
    sitDown: 'sit_down',
    gaits: [
      { name: 'walk', stride: 0.3438, speed: 0.4911 },
      { name: 'trot', stride: 0.5435, speed: 1.3043 },
      { name: 'gallop', stride: 1.0, speed: 3.3333 },
    ],
    swat: { left: 'swat_L', right: 'swat_R' },
  },
  ...STANDARD_CAT_SKELETON,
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
