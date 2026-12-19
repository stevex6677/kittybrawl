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
 * Scale of coco-anim.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31 and
 * BREEDS.coco.scale = 1.08). The v9 mesh is modeled with its ear tips at 0.92 model units (like
 * Milky v8), so 46.4 keeps the in-game height of the earlier coco.glb (ear tips 0.723 x 59).
 */
export const COCO_LOCAL_SCALE = 46.4;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Coco's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const COCO_KO_LIFT = 0.21 * COCO_LOCAL_SCALE;

/**
 * Coco v9 (`models/coco-anim.glb`, built in references/cats/coco/blender with the Milky v8 pipeline,
 * see docs/cat-3d-modeling.md §8b): a Tripo HD v3.5 seal-bicolor Ragdoll with a warm fawn chest ruff
 * (not a white bib, so she reads differently from Maki), generated standing with all four legs
 * apart, on the hand-built standard cat skeleton with keyframed clips. The GLB is already aligned:
 * +X forward, +Y up, +Z = cat's right, head straight, floor at y = 0.
 *
 * - `root` (floor origin) -> `pelvis` -> `spine_01..05` -> `neck_01` -> `neck_02` -> `head`
 *   (`jaw`, `nose`, `ear_01_L/R` -> `ear_02_L/R`); tail `tail_01..07` on the pelvis.
 * - Front legs `front_scapula / upperarm / forearm / paw / toe` on `spine_05`; hind legs
 *   `hind_thigh / shin / foot / toe` on the pelvis. `_L` = cat's left (-Z).
 * - Clips: `sit_idle` (5 s loop), `walk` / `trot` / `gallop` (in-place loops, played back by
 *   distance), `swat_L` / `swat_R` (0.4 s, scrubbed by the scratch progress).
 * - The plume lifts in the rest pose and curls around the right haunch in sit_idle.
 */
export const COCO_PROFILE: QuadrupedGlbProfile = {
  id: 'coco',
  modelFile: 'models/coco-anim.glb',
  localScale: COCO_LOCAL_SCALE,
  koLift: COCO_KO_LIFT,
  // Her knees reach forward under the middle of the bag: strap her in front of them
  packStrapX: [5.2, -0.2],
  albedoLift: [1.0, 1.0, 1.0],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.6,
  // Procedural upright sit, still used while blending into the keyframed `sit_idle` loop
  sitPitch: 0.84,
  sitDrop: 0.3,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.05,
    frontPawAhead: 0.04,
    spineCurl: 0.45,
    headDown: 0.2,
    hindForward: 0.12,
    tailRadius: 0.25,
    tailFloorY: 0.035,
    tailCenterX: 0.1,
    tailStartDeg: 50,
  },
  koPivotDrop: 0.45,
  sleepDrop: 0.26,
  // Bunny Kick rolls her about the high body pivot; drop the rolled torso onto the floor
  bunnyRollDrop: 0.3,
  noseOffset: [-0.076, -0.009, 0.0],
  clips: {
    sit: 'sit_idle',
    gaits: [
      { name: 'walk', stride: 0.3438, speed: 0.4911 },
      { name: 'trot', stride: 0.5435, speed: 1.3043 },
      { name: 'gallop', stride: 1.0, speed: 3.3333 },
    ],
    swat: { left: 'swat_L', right: 'swat_R' },
  },
  ...STANDARD_CAT_SKELETON,
};

export type CocoPoseInputs = QuadrupedPoseInputs;
export type CocoTemplate = QuadrupedGlbTemplate;

export function loadCocoTemplate(customUrl?: string): Promise<CocoTemplate> {
  return loadQuadrupedTemplate(COCO_PROFILE.modelFile, customUrl);
}

export function parseCocoTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<CocoTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class CocoGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: CocoTemplate) {
    super(COCO_PROFILE, preloadedTemplate);
  }
}
