import { STANDARD_CAT_SKELETON } from './standardCatSkeleton';
import {
  loadQuadrupedTemplate,
  parseQuadrupedTemplateFromBuffer,
  QuadrupedGlbProfile,
  QuadrupedGlbRig,
  QuadrupedGlbTemplate,
  QuadrupedPoseInputs,
} from './catGlbRig';

// Keep the shoulder height and paw spacing calibrated to the gait clips.
export const MOMO_LOCAL_SCALE = 46;
export const MOMO_KO_LIFT = 0.19 * MOMO_LOCAL_SCALE;

export const MOMO_PROFILE: QuadrupedGlbProfile = {
  id: 'momo',
  modelFile: 'models/momo-anim.glb',
  localScale: MOMO_LOCAL_SCALE,
  koLift: MOMO_KO_LIFT,
  albedoLift: [1.1, 1.11, 1.13],
  roughness: 0.86,
  normalScale: 0.9,
  bodyPivotY: 0.55,
  idleTailPitch: [0.44, 0.21, 0.11, -0.35, -0.58],
  sitPitch: 0.98,
  sitDrop: 0.29,
  sitHindLift: 0.01,
  sitUpright: {
    frontPawHalfGap: 0.068,
    frontPawAhead: 0.035,
    spineCurl: 0.3,
    headDown: 0.2,
    hindForward: 0.12,
    hindBehind: 0.075,
    tailRadius: 0.25,
    tailFloorY: 0.05,
    tailCenterX: 0.1,
    tailStartDeg: 50,
  },
  koPivotDrop: 0.42,
  sleepDrop: 0.204,
  noseOffset: [-0.018, 0.025, 0],
  clips: {
    sit: 'sit_idle',
    sitDown: 'sit_down',
    gaits: [
      { name: 'walk', stride: 0.3125, speed: 0.4464 },
      { name: 'trot', stride: 0.5, speed: 1.2 },
      { name: 'gallop', stride: 0.9333, speed: 3.1111 },
    ],
    swat: { left: 'swat_L', right: 'swat_R' },
  },
  ...STANDARD_CAT_SKELETON,
};

export type MomoPoseInputs = QuadrupedPoseInputs;
export type MomoTemplate = QuadrupedGlbTemplate;

export function loadMomoTemplate(customUrl?: string): Promise<MomoTemplate> {
  return loadQuadrupedTemplate(MOMO_PROFILE.modelFile, customUrl);
}

export function parseMomoTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MomoTemplate> {
  return parseQuadrupedTemplateFromBuffer(arrayBuffer);
}

export class MomoGlbRig extends QuadrupedGlbRig {
  constructor(preloadedTemplate?: MomoTemplate) {
    super(MOMO_PROFILE, preloadedTemplate);
  }
}
