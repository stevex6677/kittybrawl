import { STANDARD_CAT_SKELETON } from './standardCatSkeleton';
import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

// Preserve Yolo’s ear height (0.760 × 58) with the new 0.920-unit mesh.
export const YOLO_LOCAL_SCALE = 48;
export const YOLO_KO_LIFT = 0.205 * YOLO_LOCAL_SCALE;

export const YOLO_PROFILE: QuadrupedGlbProfile = {
  id: 'yolo',
  modelFile: 'models/yolo-anim.glb',
  localScale: YOLO_LOCAL_SCALE,
  koLift: YOLO_KO_LIFT,
  // Preserve detail in the black coat under the arena lights.
  albedoLift: [0.87, 0.9, 0.96],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.6,
  sitPitch: 0.98,
  sitDrop: 0.306,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.053,
    frontPawAhead: 0.04,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.12,
    hindBehind: 0.075,
    tailRadius: 0.25,
    tailFloorY: 0.075,
    tailCenterX: 0.1,
    tailStartDeg: 50,
  },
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

export type YoloPoseInputs = QuadrupedPoseInputs;
export type YoloTemplate = QuadrupedGlbTemplate;

export function loadYoloTemplate(customUrl?: string): Promise<YoloTemplate> {
  return loadQuadrupedTemplate(YOLO_PROFILE.modelFile, customUrl);
}

export function parseYoloTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<YoloTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class YoloGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: YoloTemplate) {
    super(YOLO_PROFILE, preloadedTemplate);
  }
}
