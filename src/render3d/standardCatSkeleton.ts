import type { QuadrupedGlbProfile } from './catGlbRig';

// Bone names and procedural leg phases shared by the Blender keyframe rigs.
export const STANDARD_CAT_SKELETON: Pick<QuadrupedGlbProfile, 'bones' | 'legDefs'> = {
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
